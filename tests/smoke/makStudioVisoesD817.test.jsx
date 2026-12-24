/**
 * D-PROD-817 — as visões guardadas: o documento fechado, o serviço (com o armazém em memória) e a tela de verdade sobre ele. Dados inventados.
 */
import 'fake-indexeddb/auto';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { criarServidorDoStudio } from '../apoio/servidorDoStudio.js';
import { conferirVisao } from '../../compartilhado/makStudio/visoesGuardadas.js';
import { filtrosNaTela, visaoParaGuardar } from '@/domain/makStudio/visaoGuardada';

const estado = vi.hoisted(() => ({ largura: 1280, conta: 'cli-1', rede: true }));
const avisos = vi.hoisted(() => []);
vi.mock('@/lib/maikeNotify', async (o) => ({ .../** @type {any} */ (await o()), notifyWarning: (...a) => { avisos.push(a.join(' | ')); }, notifySuccess: (...a) => { avisos.push(a.join(' | ')); } }));
vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: estado.conta, user: { id: 'u1', nome: 'Dono' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({
  .../** @type {any} */ (await importOriginal()), getCachedUser: () => ({ id: 'u1', login: 'dono', mak_studio: true, administrador_fazenda: true }),
  getCurrentUser: vi.fn(async () => ({ login: 'dono', cliente_id: estado.conta, role: 'admin' })), carregarPermissaoEfetiva: vi.fn(async () => null),
}));
vi.mock('@/services/empresaService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), listEmpresas: async () => [{ id: 'emp-1', apelido: 'Demonstração', fuso_horario: 'America/Cuiaba' }] }));

// A Ana usa o módulo, mas não configura nem vê o grupo "Valores"; o Beto configura.
const OUTROS = [
  { usuario: { id: 'u2', rotulo: 'Ana' }, construtor: [], gruposDoModulo: () => ({}) },
  { usuario: { id: 'u3', rotulo: 'Beto' }, construtor: ['visualizar', 'configurar'] },
  { usuario: { id: 'u4', rotulo: 'Sem acesso' }, construtor: [], acoesDoModulo: () => [] },
];
let servidor; let backend; let n = 0;
const montarServidor = (o = {}) => { servidor = criarServidorDoStudio({ outros: OUTROS, ...o }); };
beforeEach(async () => {
  vi.resetModules(); avisos.length = 0;
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear(); window.sessionStorage.clear();
  Object.assign(estado, { largura: 1280, rede: true, conta: `cli-${Math.random().toString(36).slice(2, 9)}` });
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => estado.rede });
  window.matchMedia = /** @type {any} */ ((q) => {
    const [min, max] = [/min-width:\s*(\d+)/.exec(q)?.[1], /max-width:\s*(\d+)/.exec(q)?.[1]];
    return { matches: (!min || estado.largura >= Number(min)) && (!max || estado.largura <= Number(max)) && Boolean(min || max), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} };
  });
  Element.prototype.scrollIntoView = vi.fn();
  window.localStorage.setItem('empresa_selecionada_id', 'emp-1');
  window.localStorage.setItem('empresa_selecionada_cliente_id', estado.conta);
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.teste', { lembrar: true });
  (await import('@/lib/offline/offlineTenant')).setOfflineTenant(estado.conta);
  const motor = await import('@/lib/offline/sincronizacao/motorDeSincronizacao');
  motor.configurarMotorDeSincronizacao({ porta: (await import('@/lib/offline/sincronizacao/filaDeEnvio')).criarFilaEmMemoria(), online: () => estado.rede, sorteio: () => 0 });
  motor.definirSessaoDaFila({ cliente_id: estado.conta, usuario_id: 'u1' });
  montarServidor();
  backend = instalarBackendFake(async (req) => {
    if (!estado.rede) throw new TypeError('Failed to fetch');
    return (await servidor.responder(req)) ?? undefined;
  });
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const documento = {
  formato: 1, tipo: 'modulo', nome: 'Carga', categoria: 'outros', titulo: ['c_motorista'], telas: { listagem: { filtros_rapidos: ['c_especie'] } }, grupos_acesso: [{ id: 'g_valores', nome: 'Valores' }],
  campos: [
    { id: 'c_dia', tipo: 'data', rotulo: 'Dia' },
    { id: 'c_motorista', tipo: 'texto_curto', rotulo: 'Motorista' },
    { id: 'c_especie', tipo: 'lista', rotulo: 'Espécie', filtro: true, opcoes: [{ id: 'o_pinus', rotulo: 'Pinus' }, { id: 'o_teca', rotulo: 'Teca' }] },
    { id: 'c_peso', tipo: 'decimal', rotulo: 'Peso', casas: 1 },
    { id: 'c_custo', tipo: 'monetario', rotulo: 'Custo', grupo_acesso: 'g_valores' },
  ],
};
const semear = async () => (await servidor.semear({ pecas: [{ chave: 'modulo', documento }], ate: 'todos', alterado_em: '2026-11-16T12:00:00.000Z' }))[0];
const op = () => `visao-${(n += 1)}-${Math.random()}`;
const EU = () => servidor.EU;
const outro = (id) => ({ ...EU(), ...OUTROS.find((x) => x.usuario.id === id) });
const onde = (modulo_id, ambiente = 'real', empresa_id = 'emp-1') => ({ modulo_id, empresa_id, ambiente });
const lancar = async (id, valores) => servidor.registros.executar(EU(), { operation_id: op(), acao: 'criar', ...onde(id), versao_definicao: 1, registro_id: crypto.randomUUID(), valores });
const criar = async (quem, id, nome, dados = {}, mais = {}) => (await servidor.visoes.criar(quem, { operation_id: op(), ...onde(id), nome, dados, ...mais })).visao;
const listar = (quem, id, ...o) => servidor.visoes.listar(quem, onde(id, ...o));
const recusa = (codigo) => expect.objectContaining({ codigo });
const TECA = { campo: 'c_especie', op: '', v1: '', v2: '', valores: ['o_teca'] };
const CUSTO = { campo: 'c_custo', op: 'mai', v1: '100', v2: '', valores: null };

describe('o documento da visão', () => {
  it('só as chaves da lista fechada, cada uma no seu formato', () => {
    const inteira = { busca: 'ana', filtros: [TECA, CUSTO], ordem: { campo: 'c_peso', direcao: 'asc' }, colunas: ['c_motorista', '_situacao', 'c_custo'], forma: { modo: 'quadro', campo: 'c_especie' } };
    expect(conferirVisao(documento, null, inteira)).toEqual({ ok: true, dados: inteira, fora: 0 });
    expect(conferirVisao(documento, null, {})).toEqual({ ok: true, dados: {}, fora: 0 });
    for (const ruim of [
      null, [], 'x', { sql: 'select 1' }, { busca: 1 }, { busca: 'x'.repeat(101) }, { busca: 'a\u0000' }, { filtros: {} }, { filtros: [{ ...TECA, op: 'eval' }] }, { filtros: [{ ...TECA, extra: 1 }] }, { filtros: [TECA, TECA] },
      { filtros: [{ ...TECA, valores: [] }] }, { filtros: [{ ...TECA, valores: null }] }, { filtros: [{ ...TECA, valores: [{ $gt: 1 }] }] }, { filtros: [{ ...TECA, valores: Array.from({ length: 501 }, (_, i) => String(i)) }] },
      { ordem: { campo: 'c_peso', direcao: 'desc; drop table' } }, { ordem: 'c_peso' }, { colunas: [] }, { colunas: ['c_dia', 'c_dia'] }, { colunas: [1] }, { forma: { modo: 'mapa' } }, { forma: { modo: 'quadro' } }, { forma: { modo: 'tabela', campo: 'c_dia' } },
    ]) expect(conferirVisao(documento, null, ruim), JSON.stringify(ruim)?.slice(0, 80)).toEqual({ ok: false });
  });
  it('o campo retirado e o que a pessoa não vê saem de tudo; só se diz quantos são', () => {
    const dados = { filtros: [TECA, CUSTO], ordem: { campo: 'c_custo', direcao: 'asc' }, colunas: ['c_custo', 'c_sumiu', 'c_motorista'], forma: { modo: 'quadro', campo: 'c_especie' } };
    const r = conferirVisao(documento, {}, dados);
    expect(r).toEqual({ ok: true, dados: { filtros: [TECA], colunas: ['c_motorista'], forma: dados.forma }, fora: 2 });
    expect(JSON.stringify(r)).not.toMatch(/custo|sumiu/i);
    // Sobrando nada, abre como o módulo abre.
    expect(conferirVisao(documento, {}, { colunas: ['c_custo'], forma: { modo: 'calendario', campo: 'c_custo' } })).toEqual({ ok: true, dados: {}, fora: 1 });
  });
  it('guarda o código da opção, o número com ponto e o dia ISO, e devolve o texto da tela', () => {
    const colunas = [{ id: 'c_especie' }, { id: 'c_peso', filterKind: 'num' }, { id: 'c_dia', filterKind: 'data' }, { id: '_situacao' }];
    const linhas = [{ situacao: 'aberto', valores: { c_especie: 'o_teca', c_peso: '1009.5', c_dia: '2026-11-10' } }];
    const filtros = {
      c_especie: { op: '', v1: '', v2: '', valores: new Set(['Teca', '']) }, c_peso: { op: 'entre', v1: '1.009,5', v2: '2000', valores: null },
      c_dia: { op: 'maie', v1: '10/11/2026', v2: '', valores: null }, _situacao: { op: '', v1: '', v2: '', valores: new Set(['Confirmado']) },
    };
    const d = visaoParaGuardar(documento, colunas, { busca: ' ana ', linhas, forma: { modo: 'tabela' }, estado: { filtros, ordem: { key: 'c_peso', direction: 'desc' }, colunas: ['c_dia', 'c_peso'] } });
    expect(d).toEqual({
      busca: 'ana', forma: { modo: 'tabela' }, ordem: { campo: 'c_peso', direcao: 'desc' }, colunas: ['c_dia', 'c_peso'],
      filtros: [{ ...TECA, valores: ['o_teca', ''] }, { campo: 'c_peso', op: 'entre', v1: '1009.5', v2: '2000', valores: null }, { campo: 'c_dia', op: 'maie', v1: '2026-11-10', v2: '', valores: null }, { campo: '_situacao', op: '', v1: '', v2: '', valores: ['confirmado'] }],
    });
    expect(conferirVisao(documento, null, d)).toEqual({ ok: true, dados: d, fora: 0 });
    const volta = filtrosNaTela(documento, colunas, d.filtros);
    expect(volta.c_especie).toEqual(filtros.c_especie);
    expect(volta.c_dia).toEqual(filtros.c_dia);
    expect(volta._situacao).toEqual(filtros._situacao);
    expect(volta.c_peso).toMatchObject({ op: 'entre', v1: '1009,5', v2: '2000' });
  });
});

describe('o serviço', () => {
  it('a minha é só minha; a de todos, só quem configura grava, muda ou apaga', async () => {
    const id = await semear();
    await criar(outro('u2'), id, 'Da Ana');
    const todos = await criar(EU(), id, 'De todos', { colunas: ['c_motorista', 'c_custo'], filtros: [CUSTO] }, { de_todos: true });
    await expect(criar(outro('u2'), id, 'Para todos', {}, { de_todos: true })).rejects.toEqual(recusa('sem_permissao'));
    const daAna = await listar(outro('u2'), id);
    expect(daAna).toMatchObject({ disponivel: true, para_todos: false });
    expect(daAna.visoes.map((v) => [v.nome, v.de_todos, v.pode_mudar, v.fora])).toEqual([['Da Ana', false, true, 0], ['De todos', true, false, 1]]);
    // O campo restrito não aparece nem pelo nome de dentro.
    expect(JSON.stringify(daAna)).not.toMatch(/custo/i);
    const [minhas, doBeto] = [await listar(EU(), id), await listar(outro('u3'), id)];
    expect(minhas.visoes.map((v) => v.nome)).toEqual(['De todos']);
    expect(doBeto).toMatchObject({ para_todos: true, visoes: [{ nome: 'De todos', pode_mudar: true, fora: 0 }] });
    const [mudar, apagar] = [(quem, v, mais) => servidor.visoes.alterar(quem, { operation_id: op(), ...onde(id), visao_id: v.id, versao: v.versao, ...mais }), (quem, v) => servidor.visoes.apagar(quem, { operation_id: op(), ...onde(id), visao_id: v.id, versao: v.versao })];
    for (const pedido of [mudar(outro('u2'), todos, { nome: 'x' }), apagar(outro('u2'), todos)]) await expect(pedido).rejects.toEqual(recusa('sem_permissao'));
    // A de outra pessoa nem existe, também para quem configura.
    for (const pedido of [mudar(EU(), daAna.visoes[0], { nome: 'x' }), apagar(EU(), daAna.visoes[0])]) await expect(pedido).rejects.toEqual(recusa('nao_encontrado'));
    const nova = (await mudar(outro('u3'), todos, { nome: 'Para todos', dados: { busca: 'ana' } })).visao;
    expect(nova).toMatchObject({ nome: 'Para todos', versao: 2, dados: { busca: 'ana' } });
    await expect(mudar(EU(), todos, { nome: 'Velha' })).rejects.toEqual(recusa('visao_desatualizada'));
    await apagar(EU(), nova);
    expect((await listar(EU(), id)).visoes).toEqual([]);
    await expect(listar(outro('u4'), id)).rejects.toEqual(recusa('sem_permissao'));
  });
  it('nome repetido, sem nome, formato errado e a 31ª são recusados; repetir o envio não duplica; teste e real separados', async () => {
    const id = await semear();
    const pedido = { operation_id: op(), ...onde(id), nome: ' Só  teca ', dados: { filtros: [TECA] } };
    expect((await servidor.visoes.criar(EU(), pedido)).visao.nome).toBe('Só teca');
    expect((await servidor.visoes.criar(EU(), pedido)).repetido).toBe(true);
    expect((await listar(EU(), id)).visoes).toHaveLength(1);
    expect((await listar(EU(), id, 'teste')).visoes).toEqual([]);
    expect((await listar(EU(), id, 'real', 'emp-2')).visoes).toEqual([]);
    await expect(criar(EU(), id, 'so TECA')).rejects.toEqual(recusa('nome_em_uso'));
    await expect(criar(EU(), id, '  ')).rejects.toEqual(recusa('falta_nome'));
    await expect(criar(EU(), id, 'x', { script: 'alert(1)' })).rejects.toEqual(recusa('visao_invalida'));
    for (let i = 2; i <= 30; i += 1) await criar(EU(), id, `v${i}`);
    await expect(criar(EU(), id, 'v31')).rejects.toEqual(recusa('visoes_demais'));
    // O limite é de cada pessoa.
    await criar(outro('u2'), id, 'v31');
  });
});

const clicar = (el) => act(async () => { fireEvent.click(el); });
const comTres = async () => {
  const id = await semear();
  await lancar(id, { c_dia: '2026-11-10', c_motorista: 'Bruno', c_especie: 'o_teca', c_peso: '9' });
  await lancar(id, { c_dia: '2026-11-12', c_motorista: 'Ana', c_especie: 'o_pinus', c_peso: '100.5' });
  await lancar(id, { c_dia: '2026-11-11', c_motorista: 'Caio', c_especie: 'o_teca', c_peso: '20' });
  return id;
};
const abrirTela = async (id) => {
  const { default: Pagina } = await import('@/pages/ModuloCriado');
  const { default: ConfirmacaoHost } = await import('@/components/common/MaikeAvisosHost');
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, networkMode: 'always' } } });
  await act(async () => { render(<MemoryRouter initialEntries={[`/modulocriado?m=${id}`]}><QueryClientProvider client={cliente}><Pagina /><ConfirmacaoHost /></QueryClientProvider></MemoryRouter>); });
  await screen.findAllByText(/Bruno/);
};
const linhas = () => screen.queryAllByTestId(estado.largura < 640 ? 'uso-linha-celular' : 'b1-row').map((x) => ['Ana', 'Bruno', 'Caio'].find((nome) => x.textContent.includes(nome)));
const cabecalhos = () => screen.getAllByRole('columnheader').map((x) => x.textContent.trim()).filter(Boolean);
const filtrarTeca = async () => {
  await clicar(within(screen.getByTestId('b1-filtros-rapidos')).getByRole('button', { name: 'Espécie' }));
  await clicar((await screen.findAllByRole('option', { name: /Teca/ })).at(-1));
  await clicar(screen.getByRole('button', { name: 'Aplicar' }));
};
const maisOpcoes = async (item) => { await clicar(screen.getAllByRole('button', { name: 'Mais opções' })[0]); await clicar(await screen.findByRole('menuitem', { name: item })); };
const menu = async (item) => { await clicar(screen.getByRole('button', { name: 'Opções das visões' })); await clicar(await screen.findByRole('menuitem', { name: item })); };
const darNome = async (nome) => {
  const janela = await screen.findByTestId('uso-janela-visao');
  await act(async () => { fireEvent.change(janela.querySelector('input:not([type="checkbox"])'), { target: { value: nome } }); });
  await act(async () => { fireEvent.submit(janela.querySelector('form')); });
};
const aba = (nome) => screen.findByRole('tab', { name: nome });

describe('a tela', () => {
  for (const largura of [1280, 390]) it(`em ${largura} px: guarda como está, volta num toque, renomeia, atualiza e apaga`, async () => {
    estado.largura = largura;
    const id = await comTres();
    await abrirTela(id);
    expect(screen.queryByTestId('uso-visoes-guardadas')).toBeNull();
    await filtrarTeca();
    await waitFor(() => expect(linhas()).toEqual(['Caio', 'Bruno']));
    await maisOpcoes('Guardar esta visão');
    await darNome('Só teca');
    expect(await aba('Só teca')).toHaveAttribute('aria-selected', 'true');
    expect((await listar(EU(), id)).visoes[0]).toMatchObject({ de_todos: false, dados: { filtros: [TECA], forma: { modo: 'tabela' } } });
    await menu('Ver como o módulo abre');
    await waitFor(() => expect(linhas()).toEqual(['Caio', 'Ana', 'Bruno']));
    expect(await aba('Só teca')).toHaveAttribute('aria-selected', 'false');
    // Sem uma aberta, não há o que mudar nem apagar.
    await clicar(screen.getByRole('button', { name: 'Opções das visões' }));
    expect(screen.queryByRole('menuitem', { name: 'Apagar' })).toBeNull();
    await act(async () => { fireEvent.keyDown(document.activeElement, { key: 'Escape' }); });
    await clicar(await aba('Só teca'));
    await waitFor(() => expect(linhas()).toEqual(['Caio', 'Bruno']));
    await menu('Renomear');
    await darNome('Teca do mês');
    await aba('Teca do mês');
    await clicar(await screen.findByRole('button', { name: 'Tirar filtro de Espécie' }));
    await waitFor(() => expect(linhas()).toHaveLength(3));
    await menu('Atualizar com o que está na tela');
    await waitFor(async () => expect((await listar(EU(), id)).visoes[0]).toMatchObject({ nome: 'Teca do mês', versao: 3 }));
    expect((await listar(EU(), id)).visoes[0].dados.filtros).toBeUndefined();
    await menu('Apagar');
    await clicar(await screen.findByRole('button', { name: 'Apagar' }));
    await waitFor(() => expect(screen.queryByTestId('uso-visoes-guardadas')).toBeNull());
    expect(linhas()).toHaveLength(3);
  });
  it('volta com a busca, a ordem, as colunas e a forma; de uma para a outra não sobra nada da anterior', async () => {
    const id = await comTres();
    await criar(EU(), id, 'A lista', { busca: 'teca', ordem: { campo: 'c_peso', direcao: 'asc' }, colunas: ['c_peso', 'c_motorista'] }, { de_todos: true });
    await criar(EU(), id, 'Em cartões', { filtros: [TECA], forma: { modo: 'cartoes' } });
    await criar(EU(), id, 'O quadro', { forma: { modo: 'quadro', campo: 'c_especie' } });
    await abrirTela(id);
    await clicar(await aba('A lista'));
    await waitFor(() => expect(cabecalhos()).toEqual(['Peso', 'Motorista']));
    await waitFor(() => expect(linhas()).toEqual(['Bruno', 'Caio']));
    await clicar(await aba('Em cartões'));
    await waitFor(() => expect(screen.getAllByTestId('b1-card')).toHaveLength(2));
    await clicar(await aba('O quadro'));
    await waitFor(() => expect(within(screen.getByTestId('uso-visoes')).getByRole('tab', { name: 'Quadro' })).toHaveAttribute('aria-selected', 'true'));
    expect(screen.getAllByText(/Ana|Bruno|Caio/).length).toBeGreaterThanOrEqual(3);
    await menu('Ver como o módulo abre');
    await waitFor(() => expect(cabecalhos()).toEqual(['Dia', 'Motorista', 'Espécie', 'Peso', 'Custo', 'Situação']));
  });
  it('um campo que saiu do módulo: a visão abre sem ele e diz isso, sem o nome', async () => {
    const id = await comTres();
    await criar(EU(), id, 'Antiga', { ordem: { campo: 'c_peso', direcao: 'asc' }, colunas: ['c_motorista', 'c_peso'] });
    const versao = async () => (await servidor.defs.abrir(EU(), id)).definicao.versao;
    await servidor.defs.alterar(EU(), { operation_id: op(), id, versao: await versao(), alteracoes: [{ op: 'remover_campo', campo: 'c_peso' }] });
    for (const para of ['teste', 'todos']) await servidor.defs.publicar(EU(), { operation_id: op(), id, versao: await versao(), para });
    await abrirTela(id);
    await clicar(await aba('Antiga'));
    await waitFor(() => expect(cabecalhos()).toEqual(['Motorista']));
    expect(avisos).toEqual(['Atenção | Esta visão usava 1 campo que saiu da lista ou que você não vê. Ela abriu sem ele.']);
    expect(linhas()).toEqual(['Caio', 'Ana', 'Bruno']);
  });
  it('para todos: a chave só aparece para quem configura; a recusa do servidor é dita e a janela fica', async () => {
    const id = await comTres();
    await criar(EU(), id, 'Já existe');
    await abrirTela(id);
    await aba('Já existe');
    await menu('Guardar esta visão');
    await darNome('');
    expect(screen.getByRole('alert')).toHaveTextContent('Diga o nome da visão.');
    await clicar(screen.getByRole('switch', { name: /Para todos que usam este módulo/ }));
    await darNome('já EXISTE');
    expect((await screen.findAllByText('A visão não foi guardada')).length).toBeGreaterThan(0);
    await clicar(screen.getByRole('button', { name: /^(OK|Entendi)$/ }));
    await darNome('Da fazenda');
    await aba('Da fazenda');
    expect((await listar(outro('u2'), id)).visoes.map((v) => v.nome)).toEqual(['Da fazenda']);
  });
  it('sem internet ou sem a tabela no banco, a lista funciona como antes e nada disso aparece', async () => {
    montarServidor({ semTabelas: true });
    const id = await comTres();
    await abrirTela(id);
    await waitFor(() => expect(backend.chamadas.some((c) => c.path === '/studio/visoes')).toBe(true));
    await act(async () => {});
    expect(screen.queryByTestId('uso-visoes-guardadas')).toBeNull();
    await clicar(screen.getAllByRole('button', { name: 'Mais opções' })[0]);
    expect(screen.queryByRole('menuitem', { name: 'Guardar esta visão' })).toBeNull();
    expect(linhas()).toHaveLength(3);
    await expect(criar(EU(), id, 'x')).rejects.toEqual(recusa('visoes_sem_banco'));
    cleanup();
    montarServidor();
    const outroModulo = await comTres();
    await criar(EU(), outroModulo, 'Minha');
    await abrirTela(outroModulo);
    await aba('Minha');
    await act(async () => { estado.rede = false; window.dispatchEvent(new Event('offline')); });
    await waitFor(() => expect(screen.queryByTestId('uso-visoes-guardadas')).toBeNull());
    expect(linhas()).toHaveLength(3);
  });
});
