/**
 * D-PROD-881 — campos criados no MAK Studio na Entrada de animais: a tabela, a entrada nova, a edição e a entrada que já teve
 * movimentação, em que só eles mudam. A página, o serviço e a porta são os reais; o servidor é de mentira.
 */
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { criarServidorDoStudio } from '../apoio/servidorDoStudio.js';

const estado = vi.hoisted(() => ({ studio: true, aviso: vi.fn(), sucesso: vi.fn() }));
vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: 'cli-1', user: { id: 'u1', nome: 'Dono' } }) }));
vi.mock('@/services/sessionService', async (orig) => {
  const eu = () => ({ id: 'u1', login: 'dono', cliente_id: 'cli-1', administrador_fazenda: true, mak_studio: estado.studio });
  return { .../** @type {any} */ (await orig()), getCachedUser: eu, getCurrentUser: vi.fn(async () => eu()), carregarPermissaoEfetiva: vi.fn(async () => null) };
});
vi.mock('@/services/mapaCacheService', async (orig) => ({ .../** @type {any} */ (await orig()), refreshMapaCacheEntry: vi.fn(async () => []) }));
vi.mock('@/components/common/RegistroAnexosDialog', () => ({ default: () => null }));
vi.mock('@/lib/maikeNotify', async (orig) => ({ .../** @type {any} */ (await orig()), notifyWarning: estado.aviso, notifySuccess: estado.sucesso }));
vi.mock('@/hooks/useSetorAreas', () => {
  const areas = [{ id: 'a1', nome: 'PASTO A', setor_id: 's1' }];
  return { default: () => ({ setores: [{ id: 's1', nome: 'SETOR 1' }], areas, getAreasBySetor: () => areas }) };
});

const CAMPOS = [
  { id: 'c_viagem', tipo: 'texto_curto', rotulo: 'Número da viagem' },
  { id: 'c_rastreado', tipo: 'lista', rotulo: 'Rastreado', opcoes: [{ id: 'o_sim', rotulo: 'Sim' }, { id: 'o_nao', rotulo: 'Não' }] },
];
const entrada = (/** @type {string} */ id, /** @type {any} */ mais = {}) => ({
  id, numero_entrada: id.slice(1), rotulo: `Compra ${id}`, origem: 'COMPRA', tipo: 'Compra', empresa_id: 'emp-1', quantidade_entrada: 40, peso_entrada_kg: 300, data_entrada: '2026-10-25',
  categoria_entrada: 'BOI', setor_id: 's1', setor_nome: 'SETOR 1', area_destino_id: 'a1', area_destino_nome: 'PASTO A', sistema_produtivo: 'CORTE', campos_personalizados: {},
  linhas: [{ id: `li-${id}`, categoria: 'BOI', sexo: 'Macho', cabecas: 40, peso_medio_kg: 300 }], created_date: '2026-10-25T10:00:00.000Z', updated_date: '2026-11-05T10:00:00.000Z', ...mais,
});
/** @type {any[]} */ let lotes;
/** @type {Record<string, any>} */ let extras;
/** @type {ReturnType<typeof criarServidorDoStudio>} */ let servidor;
/** @type {any} */ let backend;
let comMovimento = /** @type {string[]} */ ([]);
beforeEach(async () => {
  estado.studio = true;
  estado.aviso.mockClear(); estado.sucesso.mockClear();
  vi.resetModules();
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear();
  window.sessionStorage.clear();
  window.localStorage.setItem('empresa_selecionada_id', 'emp-1');
  window.localStorage.setItem('empresa_selecionada_cliente_id', 'cli-1');
  window.matchMedia = /** @type {any} */ ((/** @type {string} */ q) => {
    const [min, max] = [/min-width:\s*(\d+)/.exec(q)?.[1], /max-width:\s*(\d+)/.exec(q)?.[1]];
    return { matches: (!min || 1280 >= Number(min)) && (!max || 1280 <= Number(max)) && Boolean(min || max), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, dispatchEvent: () => false };
  });
  Element.prototype.scrollIntoView = vi.fn();
  const { setNativeToken } = await import('@/lib/auth/nativeTokenStorage');
  setNativeToken('jwt.teste');
  lotes = [entrada('l9'), entrada('l8')];
  extras = { l9: { c_viagem: 'VIAGEM 12', c_rastreado: 'o_sim' } };
  comMovimento = [];
  servidor = criarServidorDoStudio();
  const deLotes = servidor.lancamentoComExtras('entrada_animais', '/lotes', async (req) => {
    if (req.path === '/lotes' && req.method === 'GET') return { status: 200, body: lotes };
    if (req.path === '/lotes' && req.method === 'POST') { const novo = entrada('l10', { ...req.body, id: req.body.id ?? 'l10' }); lotes.push(novo); return { status: 201, body: novo }; }
    const id = /^\/lotes\/(l\d+)$/.exec(req.path)?.[1];
    if (id && req.method === 'PATCH') return { status: 200, body: Object.assign(lotes.find((l) => l.id === id), req.body) };
    const daCorrecao = /^\/lotes\/(l\d+)\/(elegibilidade-correcao-entrada|correcao-entrada)$/.exec(req.path);
    if (daCorrecao) return { status: 200, body: daCorrecao[2] === 'correcao-entrada' ? { lote: lotes.find((l) => l.id === daCorrecao[1]) } : { lote_id: daCorrecao[1], elegivel: !comMovimento.includes(daCorrecao[1]), motivo: comMovimento.includes(daCorrecao[1]) ? 'movimentacao_ativa' : null } };
    return null;
  }, extras);
  backend = instalarBackendFake(async (req) => {
    const r = (await servidor.responder(req)) ?? (await deLotes(req));
    if (r) return r;
    if (req.path.startsWith('/movimentacoes-mapa') && !req.path.includes('/historico')) return { status: 200, body: comMovimento.map((lote_id) => ({ id: `m-${lote_id}`, empresa_id: 'emp-1', lote_id })) };
    return req.path.includes('/mudancas') ? undefined : { status: 200, body: [] };
  });
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); });

const semear = (campos = CAMPOS) => servidor.semearExtensao('entrada_animais', 'Entrada de animais', campos);
const montar = async () => {
  const { default: CadastroLotes } = await import('@/pages/CadastroLotes');
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><CadastroLotes /></QueryClientProvider>);
  await screen.findByText('Compra l9');
};
const cabecalhos = () => screen.getAllByRole('columnheader').map((x) => x.textContent?.replace(/\W+$/, ''));
const clicar = (/** @type {any} */ el) => act(async () => { fireEvent.click(el); });
const escrever = (/** @type {any} */ el, /** @type {string} */ value) => act(async () => { fireEvent.change(el, { target: { value } }); });
const abrir = (/** @type {string} */ id) => act(async () => { fireEvent.doubleClick(screen.getByText(`Compra ${id}`)); });
const editar = () => clicar(screen.getByRole('button', { name: /Editar/ }));
const campo = async (/** @type {string} */ rotulo) => within(await screen.findByTestId('mais-campos')).getByLabelText(rotulo);
const salvar = () => act(async () => { fireEvent.submit(/** @type {any} */ (document.getElementById('formulario-lote-base1'))); });
const enviados = (/** @type {string} */ metodo, caminho = '/lotes') => backend.chamadas.filter((/** @type {any} */ c) => c.method === metodo && c.path.startsWith(caminho)).map((/** @type {any} */ c) => c.body);

describe('campos criados na Entrada de animais', () => {
  it('sem o Studio ligado, a tela é a de antes', async () => {
    estado.studio = false;
    await semear();
    await montar();
    expect(cabecalhos().join()).not.toContain('viagem');
    await abrir('l9');
    expect(screen.queryByRole('tab', { name: 'Mais campos' })).toBeNull();
  });

  it('viram colunas no fim da tabela, com o total ainda debaixo da coluna dele', async () => {
    await semear();
    await montar();
    await waitFor(() => expect(cabecalhos().slice(-2)).toEqual(['Número da viagem', 'Rastreado']));
    const linha = screen.getByText('Compra l9').closest('tr');
    expect(linha).toHaveTextContent('VIAGEM 12');
    expect(linha).toHaveTextContent('Sim');
    // O de escolha já começa na faixa dos filtros, com os da tela.
    expect(document.querySelector('.b1-fr')).toHaveTextContent(/Sexo.*Rastreado/);
    const doTotal = [...document.querySelectorAll('tfoot td')].findIndex((td) => td.textContent === '80');
    const daQtd = [...document.querySelectorAll('thead th')].findIndex((th) => /Qtd\. entrada/.test(th.textContent ?? ''));
    expect(doTotal).toBe(daQtd);
  });

  it('mudar só o campo criado manda só ele, sem pedir o motivo da correção', async () => {
    await semear();
    await montar();
    await screen.findByText('VIAGEM 12');
    await abrir('l9');
    await editar();
    await escrever(await campo('Número da viagem'), 'VIAGEM 13');
    await salvar();
    await waitFor(() => expect(enviados('PATCH')).toHaveLength(1));
    expect(enviados('PATCH')[0]).toEqual({ extras: { c_viagem: 'VIAGEM 13' }, extras_versao: 1, versao_esperada: '2026-11-05T10:00:00.000Z' });
    expect(enviados('POST', '/lotes/l9/correcao-entrada')).toHaveLength(0);
    await waitFor(() => expect(extras.l9).toMatchObject({ c_viagem: 'VIAGEM 13', c_rastreado: 'o_sim' }));
  });

  it('na entrada que já teve movimentação, só os campos criados abrem para edição', async () => {
    comMovimento = ['l9'];
    await semear();
    await montar();
    await screen.findByText('VIAGEM 12');
    await abrir('l9');
    await editar();
    expect(await screen.findByTestId('entrada-so-mais-campos')).toHaveTextContent('Só os campos de Mais campos podem mudar.');
    expect(screen.getByRole('tab', { name: 'Mais campos' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByLabelText('Motivo da correção')).toBeNull();
    await escrever(await campo('Número da viagem'), 'VIAGEM 20');
    await salvar();
    await waitFor(() => expect(enviados('PATCH')).toHaveLength(1));
    expect(Object.keys(enviados('PATCH')[0]).sort()).toEqual(['extras', 'extras_versao', 'versao_esperada']);
  });

  it('sem campo criado, a entrada com movimentação continua fechada', async () => {
    comMovimento = ['l9'];
    await montar();
    await abrir('l9');
    await editar();
    expect(estado.aviso).toHaveBeenCalledWith('Entrada com histórico', expect.anything());
  });

  it('corrigindo a entrada junto, vão os dois no mesmo comando', async () => {
    await semear();
    await montar();
    await screen.findByText('VIAGEM 12');
    await abrir('l9');
    await editar();
    await screen.findByLabelText('Motivo da correção');
    const obs = document.querySelector('#b1-panel-observacoes textarea');
    await escrever(obs, 'CONFERIDO');
    await escrever(screen.getByLabelText('Motivo da correção'), 'faltou anotar');
    await escrever(await campo('Número da viagem'), 'VIAGEM 14');
    await salvar();
    await waitFor(() => expect(enviados('POST', '/lotes/l9/correcao-entrada')).toHaveLength(1));
    expect(enviados('POST', '/lotes/l9/correcao-entrada')[0]).toMatchObject({ campos: { observacoes: 'CONFERIDO' }, motivo: 'faltou anotar', extras: { c_viagem: 'VIAGEM 14' }, extras_versao: 1 });
    expect(enviados('PATCH')).toHaveLength(0);
  });

  it('o obrigatório vazio fica vermelho e não grava', async () => {
    await semear([{ ...CAMPOS[0], obrigatorio: true }]);
    extras.l9 = {};
    await montar();
    await abrir('l9');
    await editar();
    await campo('Número da viagem');
    await salvar();
    await waitFor(() => expect(screen.getByTestId('mais-campos').querySelector('.is-invalid')).not.toBeNull());
    expect(enviados('PATCH')).toHaveLength(0);
  });

  it('a entrada nova leva os campos; publicar outra versão muda a assinatura da lista', async () => {
    const { corpoDeEnvio } = await import('@/apis/lotes/loteNativePort');
    expect(corpoDeEnvio({ nome: 'X', extras: { c_viagem: '1' }, extras_versao: 2 }, ['extras', 'extras_versao'])).toEqual({ extras: { c_viagem: '1' }, extras_versao: 2 });
    const { criarLote } = await import('@/services/loteCadastroService');
    await semear();
    await criarLote({ tipo: 'Compra', extras: { c_viagem: 'VIAGEM 30' }, extras_versao: 1 }, { empresaId: 'emp-1' });
    expect(enviados('POST')[0]).toMatchObject({ empresa_id: 'emp-1', tipo: 'Compra', extras: { c_viagem: 'VIAGEM 30' }, extras_versao: 1 });
  });
});
