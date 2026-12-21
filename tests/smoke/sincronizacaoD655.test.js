import { describe, expect, it, vi } from 'vitest';
import { estadoDaSincronizacao, ESTADOS_DA_SINCRONIZACAO, TEXTO_DO_ESTADO } from '@/lib/offline/estadoDaSincronizacao';
import { apagarCopiasDoAparelho, podeApagarCopias, PEDIDO_APAGAR_COPIAS } from '@/lib/offline/apagarCopiasDoAparelho';
import { categoriasVisiveis } from '@/lib/configuracoes/categorias';
import fs from 'node:fs';

const fila = (extra = {}) => ({ aguardando: 0, atencao: 0, enviando: false, itens: [], outrosAguardando: 0, carregado: true, ...extra });

describe('D-PROD-655 — estado único da sincronização', () => {
  it('cada estado tem texto', () => {
    for (const e of ESTADOS_DA_SINCRONIZACAO) expect(TEXTO_DO_ESTADO[e]).toBeTruthy();
  });

  it('ordem de urgência: sessão vencida > offline > enviando > conflito > erro > aguardando > sincronizado > online', () => {
    const vencido = { estado: 'pendente', ultimo_erro: { codigo: 'SESSAO_VENCIDA', falha: 'sessao' } };
    const falhou = { estado: 'pendente', ultimo_erro: { codigo: 'ERRO' } };
    expect(estadoDaSincronizacao({ online: false, fila: fila({ aguardando: 1, itens: [vencido] }) }).estado).toBe('sessao-vencida');
    expect(estadoDaSincronizacao({ online: false, fila: fila({ aguardando: 2 }) })).toMatchObject({ estado: 'offline', quantos: 2 });
    expect(estadoDaSincronizacao({ online: true, fila: fila({ aguardando: 1, enviando: true, atencao: 1 }) }).estado).toBe('sincronizando');
    expect(estadoDaSincronizacao({ online: true, fila: fila({ atencao: 3, aguardando: 1, itens: [falhou] }) })).toMatchObject({ estado: 'conflito', quantos: 3 });
    expect(estadoDaSincronizacao({ online: true, fila: fila({ aguardando: 1, itens: [falhou] }) }).estado).toBe('erro');
    expect(estadoDaSincronizacao({ online: true, fila: fila({ aguardando: 1, outrosAguardando: 2 }) })).toMatchObject({ estado: 'aguardando', quantos: 3 });
    expect(estadoDaSincronizacao({ online: true, fila: fila() }).estado).toBe('sincronizado');
    expect(estadoDaSincronizacao({ online: true, fila: null }).estado).toBe('online');
  });
});

describe('D-PROD-655 — apagar cópias do aparelho', () => {
  it('só com internet e fila vazia', () => {
    expect(podeApagarCopias({ online: false, naoEnviados: 0 }).pode).toBe(false);
    expect(podeApagarCopias({ online: true, naoEnviados: 2 })).toMatchObject({ pode: false });
    expect(podeApagarCopias({ online: true, naoEnviados: 2 }).motivo).toMatch(/2 registros aguardam/);
    expect(podeApagarCopias({ online: true, naoEnviados: 0 })).toEqual({ pode: true, motivo: null });
    expect(PEDIDO_APAGAR_COPIAS.perigo).toBe(true);
  });

  it('apaga cópias da conta e da empresa, nunca a fila', async () => {
    const chamadas = [];
    const ok = await apagarCopiasDoAparelho({
      tenant: 'c1',
      empresaId: 'e1',
      esquecerDadosOffline: (t) => chamadas.push(['dados', t]),
      esquecerCacheDoTenant: async (t) => { chamadas.push(['tenant', t]); },
      esquecerCacheDaEmpresa: async (e) => { chamadas.push(['empresa', e]); },
      limparLeituras: () => chamadas.push(['leituras']),
    });
    expect(ok).toBe(true);
    expect(chamadas).toEqual([['dados', 'c1'], ['tenant', 'c1'], ['empresa', 'e1'], ['leituras']]);
    const fonte = fs.readFileSync('src/lib/offline/apagarCopiasDoAparelho.js', 'utf8');
    expect(fonte).not.toMatch(/import .*fila|descartarDaFila|filaDeEnvio/i);
  });

  it('sem conta não faz nada', async () => {
    const limpar = vi.fn();
    const ok = await apagarCopiasDoAparelho({ tenant: null, empresaId: 'e1', esquecerDadosOffline: limpar, esquecerCacheDoTenant: limpar, esquecerCacheDaEmpresa: limpar, limparLeituras: limpar });
    expect(ok).toBe(false);
    expect(limpar).not.toHaveBeenCalled();
  });

  it('Configurações mostra o estado e a linha só vira ação quando pode', () => {
    const base = { administrador: false, temaPreferencia: 'system', versao: null };
    const linhas = (ctx) => categoriasVisiveis({ ...base, ...ctx }).find((c) => c.categoria.id === 'sincronizacao').linhas;
    const comFila = linhas({ naoEnviados: 1, online: true, estadoSincronizacao: { estado: 'aguardando', texto: 'Aguardando envio', quantos: 1 } });
    expect(comFila.find((l) => l.id === 'sincronizacao').sub).toBe('Aguardando envio (1)');
    expect(comFila.find((l) => l.id === 'apagar-copias').tipo).toBe('info');
    const outros = linhas({ naoEnviados: 0, naoEnviadosNoAparelho: 1, online: true });
    expect(outros.find((l) => l.id === 'apagar-copias').tipo).toBe('info');
    const vazio = linhas({ naoEnviados: 0, online: true });
    expect(vazio.find((l) => l.id === 'apagar-copias').tipo).toBe('acao');
  });
});
