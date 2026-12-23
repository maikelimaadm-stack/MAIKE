/**
 * D-PROD-567 (auditoria 07, itens 8, 9, 11, 12 e 13):
 *  - nome do usuário: `/auth/contexto` traz `nome`, o usuário atual e a sessão guardada no aparelho também;
 *  - "Sair" espera o envio no máximo alguns segundos e não abre duas conferências;
 *  - a fila de envio mostra aviso quando uma ação falha (antes a promessa falhava muda);
 *  - "Botões do menu mobile" fica escondido;
 *  - o login da permissão é normalizado no servidor (entrada e consulta, sem migração).
 */
import React from 'react';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, within, act, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';

const API = 'https://backend.exemplo.invalido';

describe('nome do usuário', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv('VITE_MAIKE_API_URL', API);
    window.sessionStorage.clear();
    window.localStorage.clear();
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('o usuário atual traz o nome do contexto em nome e full_name', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ cliente_id: 'c1', usuario_id: 'u1', login: 'maria', nome: 'Maria Souza', administrador_fazenda: false }),
    })));
    const { setNativeToken } = await import('@/lib/auth/nativeTokenStorage');
    setNativeToken('token');
    const { obterUsuarioAtualLegado } = await import('@/apis/session/nativeSessionApi');
    const usuario = await obterUsuarioAtualLegado();
    expect(usuario).toMatchObject({ login: 'maria', nome: 'Maria Souza', full_name: 'Maria Souza' });
  });

  it('a sessão guardada no aparelho lembra o nome (e continua igual sem ele)', async () => {
    const { lembrarSessaoOffline, lerSessaoOffline } = await import('@/lib/auth/sessaoOfflineLocal');
    lembrarSessaoOffline({ cliente_id: 'c1', usuario_id: 'u1', login: 'maria', nome: ' Maria Souza ' });
    expect(lerSessaoOffline()).toEqual({ cliente_id: 'c1', usuario_id: 'u1', login: 'maria', nome: 'Maria Souza' });
    lembrarSessaoOffline({ cliente_id: 'c1', usuario_id: 'u1', login: 'maria' });
    expect(lerSessaoOffline()).toEqual({ cliente_id: 'c1', usuario_id: 'u1', login: 'maria' });
  });

  it('/auth/contexto devolve o nome relido do banco', () => {
    const rotas = readFileSync('backend/src/modules/auth/authRoutes.js', 'utf8');
    const trecho = rotas.slice(rotas.indexOf("app.get('/auth/contexto'"));
    expect(trecho).toMatch(/nome: conta\.nome/);
    const repo = readFileSync('backend/src/modules/auth/authRepository.js', 'utf8');
    expect(repo).toMatch(/select: \{ papel_tenant: true, nome: true \}/);
  });
});

describe('Sair: espera curta e um toque só', () => {
  it('a espera do envio ao sair é de no máximo 10 s', async () => {
    const { ESPERA_DO_ENVIO_AO_SAIR_MS } = await import('@/services/sairComPendencias');
    expect(ESPERA_DO_ENVIO_AO_SAIR_MS).toBeLessThanOrEqual(10_000);
  });

  it('o Layout ignora toques repetidos enquanto confere a fila e avisa que está enviando', () => {
    const layout = readFileSync('src/Layout.jsx', 'utf8');
    expect(layout).toMatch(/if \(saindoRef\.current\) return;/);
    expect(layout).toMatch(/Enviando registros antes de sair…/);
  });
});

describe('fila de envio: falha não fica muda', () => {
  afterEach(() => {
    vi.doUnmock('@/hooks/useFilaDeEnvio');
    vi.doUnmock('@/services/sincronizacaoService');
    vi.doUnmock('@/lib/maikeConfirmar');
    vi.doUnmock('@/lib/maikeNotify');
  });

  it('"Tentar de novo" que falha e a conferência de dependentes que falha mostram aviso', async () => {
    vi.resetModules();
    const notifyError = vi.fn();
    const recarregar = vi.fn();
    const item = {
      id: 'cad-1', origem: 'cadastro', tipo: 'cadastro', rotulo: 'Cadastro X', estado: 'atencao', criado_em: '2026-12-01T10:00:00.000Z',
      tentativas: 1, ultimaTentativaEm: null, podeTentar: true, avisoAoExcluir: null, detalhes: [], confirmando: false, progresso: {}, ultimo_erro: null, motivo: 'recusado',
    };
    vi.doMock('@/hooks/useFilaDeEnvio', () => ({ useFilaDeEnvio: () => ({ aguardando: 0, atencao: 1, enviando: false, itens: [item], outrosAguardando: 0, carregado: true, recarregar }) }));
    vi.doMock('@/services/sincronizacaoService', () => ({
      enviarAgora: vi.fn(),
      tentarEnviarDeNovo: vi.fn(async () => { throw new Error('falhou'); }),
      descartarRegistroNaoEnviado: vi.fn(),
      dependentesDoRegistro: vi.fn(async () => { throw new Error('falhou'); }),
    }));
    vi.doMock('@/lib/maikeConfirmar', () => ({ confirmar: vi.fn(async () => true) }));
    vi.doMock('@/lib/maikeNotify', () => ({ notifyError }));
    const { default: FilaDeEnvio } = await import('@/components/offline/FilaDeEnvio');
    render(<FilaDeEnvio />);
    const linha = within(screen.getByRole('list', { name: 'Precisa de atenção' })).getAllByRole('listitem')[0];
    fireEvent.click(within(linha).getByRole('button', { name: /Ver detalhes$/ }));
    await act(async () => { fireEvent.click(within(linha).getByRole('button', { name: 'Tentar de novo' })); });
    await waitFor(() => expect(notifyError).toHaveBeenCalledTimes(1));
    expect(recarregar).toHaveBeenCalled();
    await act(async () => { fireEvent.click(within(linha).getByRole('button', { name: 'Excluir' })); });
    await waitFor(() => expect(notifyError).toHaveBeenCalledTimes(2));
    expect(notifyError.mock.calls[1][0]).toBe('Não foi possível excluir agora');
  });
});

describe('"Botões do menu mobile" escondido', () => {
  it('a seção fica desligada no código (o campo continua guardado)', () => {
    const fonte = readFileSync('src/components/usuarios/ConfiguracaoPermissoesTelas.jsx', 'utf8');
    expect(fonte).toMatch(/const BOTOES_DO_MENU_MOBILE_LIGADOS = false;/);
    expect(fonte).toMatch(/\{BOTOES_DO_MENU_MOBILE_LIGADOS && modulesAtivos\.length > 0 &&/);
  });
});

describe('login da permissão normalizado no servidor', () => {
  it('aparado e em minúsculas; o que não é texto volta como veio', async () => {
    const { normalizarLoginDaPermissao } = await import('../../backend/src/shared/auth/loginDaPermissao.js');
    expect(normalizarLoginDaPermissao('  Joao.Silva ')).toBe('joao.silva');
    expect(normalizarLoginDaPermissao(null)).toBe(null);
    expect(normalizarLoginDaPermissao(42)).toBe(42);
  });

  it('entrada (criar/atualizar), lista própria, autorização e elegibilidade usam o login normalizado', () => {
    const servico = readFileSync('backend/src/modules/permissoes/permissaoService.js', 'utf8');
    expect(servico).toMatch(/dados\.user_email = normalizarLoginDaPermissao\(dados\.user_email\)/);
    expect(servico).toMatch(/normalizarLoginDaPermissao\(r\.user_email\) === normalizarLoginDaPermissao\(auth\.login\)/);
    const autorizacao = readFileSync('backend/src/shared/auth/autorizacaoTela.js', 'utf8');
    expect(autorizacao).toMatch(/user_email: igualSemCaixa\(/);
    expect(readFileSync('backend/src/shared/prisma/textoIgual.js', 'utf8')).toMatch(/mode: 'insensitive'/);
    const usuarios = readFileSync('backend/src/modules/usuarios/usuarioService.js', 'utf8');
    expect(usuarios).toMatch(/normalizarLoginDaPermissao\(p\.user_email\)/);
  });
});
