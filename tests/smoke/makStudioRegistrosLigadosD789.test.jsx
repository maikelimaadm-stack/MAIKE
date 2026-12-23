/**
 * D-PROD-789 — no uso dos módulos criados: registros ligados, abrir pela ligação, duplicar, histórico e exportar. Página, motor Base1,
 * cópia, fila e porta reais do aplicativo, com o serviço real do Studio por trás. Mocks só da borda: sessão e empresas. Dados inventados.
 */
import 'fake-indexeddb/auto';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { criarServidorDoStudio } from '../apoio/servidorDoStudio.js';

const estado = vi.hoisted(() => ({ rede: true, largura: 1280, conta: 'cli-1' }));
vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: estado.conta, user: { id: 'u1', nome: 'Dono' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), getCachedUser: () => ({ id: 'u1', login: 'dono', mak_studio: true, administrador_fazenda: true }) }));
vi.mock('@/services/empresaService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), listEmpresas: async () => [{ id: 'emp-1', apelido: 'Demonstração', fuso_horario: 'America/Cuiaba' }] }));

const cadastros = {
  parceiro: { c1: { id: 'c1', rotulo: 'Carlos Souza', ativo: true, dados: {}, listas: {} }, c2: { id: 'c2', rotulo: 'Rita Lima', ativo: true, dados: {}, listas: {} } },
  usuario: { u1: { id: 'u1', rotulo: 'Dono', ativo: true, dados: {}, listas: {} } },
};
const TODAS = ['visualizar', 'novo', 'editar', 'excluir', 'confirmar', 'cancelar', 'aprovar', 'exportar'];
const TALHAO = { nome: 'Talhão', nome_plural: 'Talhões', titulo: ['c_nome'], campos: [{ id: 'c_nome', tipo: 'texto_curto', rotulo: 'Nome', obrigatorio: true }, { id: 'c_area', tipo: 'area', rotulo: 'Área (ha)', unidade: 'ha' }] };
const aplicacao = (talhao, multiplo = false) => ({
  nome: 'Aplicação', nome_plural: 'Aplicações', titulo: ['c_produto'], fluxo: { confirmacao: true, aprovacao: { sempre: true } }, grupos_acesso: [{ id: 'g_v', nome: 'Valores' }],
  campos: [
    { id: 'c_produto', tipo: 'texto_curto', rotulo: 'Produto', obrigatorio: true },
    { id: 'c_talhao', tipo: 'vinculo', alvo: `modulo:${talhao}`, rotulo: 'Talhão', ...(multiplo ? { multiplo: true } : {}) },
    { id: 'c_litros', tipo: 'decimal', rotulo: 'Litros', casas: 1, filtro: true },
    { id: 'c_custo', tipo: 'monetario', rotulo: 'Custo', grupo_acesso: 'g_v', filtro: true },
    { id: 'c_resp', tipo: 'vinculo', alvo: 'parceiro', rotulo: 'Responsável' },
  ],
  telas: { listagem: { totais: ['c_litros', 'c_custo'], colunas: [{ campo: 'c_produto' }, { campo: 'c_talhao' }, { campo: 'c_litros' }, { campo: 'c_custo' }] } },
});
let servidor; let backend; let n = 0;
const op = () => `lig-${(n += 1)}`;
/** Publica para todos um módulo escrito aqui. */
const modulo = async (o) => (await servidor.semear({ pecas: [{ chave: 'm', documento: { formato: 1, tipo: 'modulo', categoria: 'operacao', ...o } }], ate: 'todos', alterado_em: '2026-11-16T12:00:00.000Z' }))[0];
const comando = async (modulo_id, o) => (await servidor.registros.executar(servidor.EU, { operation_id: op(), modulo_id, versao_definicao: 1, empresa_id: 'emp-1', ambiente: 'real', registro_id: crypto.randomUUID(), ...o })).registro;
const criar = (modulo_id, valores) => comando(modulo_id, { acao: 'criar', valores });
const agir = (modulo_id, r, acao, o = {}) => comando(modulo_id, { acao, registro_id: r.id, versao_registro: r.versao, ...o });

beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear(); window.sessionStorage.clear();
  estado.rede = true; estado.largura = 1280; estado.conta = `cli-${Math.random().toString(36).slice(2, 9)}`;
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => estado.rede });
  window.matchMedia = /** @type {any} */ ((q) => {
    const [min, max] = [/min-width:\s*(\d+)/.exec(q)?.[1], /max-width:\s*(\d+)/.exec(q)?.[1]];
    return { matches: (!min || estado.largura >= Number(min)) && (!max || estado.largura <= Number(max)) && Boolean(min || max), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} };
  });
  Element.prototype.scrollIntoView = vi.fn();
  URL.createObjectURL = vi.fn(() => 'blob:foto'); URL.revokeObjectURL = vi.fn();
  window.localStorage.setItem('empresa_selecionada_id', 'emp-1');
  window.localStorage.setItem('empresa_selecionada_cliente_id', estado.conta);
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.teste', { lembrar: true });
  (await import('@/lib/offline/offlineTenant')).setOfflineTenant(estado.conta);
  const motor = await import('@/lib/offline/sincronizacao/motorDeSincronizacao');
  motor.configurarMotorDeSincronizacao({ porta: (await import('@/lib/offline/sincronizacao/filaDeEnvio')).criarFilaEmMemoria(), online: () => estado.rede, sorteio: () => 0 });
  motor.definirSessaoDaFila({ cliente_id: estado.conta, usuario_id: 'u1' });
  servidor = criarServidorDoStudio({ cadastros });
  servidor.EU.acoesDoModulo = () => TODAS; servidor.EU.gruposDoModulo = () => null;
  backend = instalarBackendFake(async (req) => { if (!estado.rede) throw new TypeError('Failed to fetch'); return (await servidor.responder(req)) ?? undefined; });
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const clicar = (el) => act(async () => { fireEvent.click(el); });
let onde = '';
const Endereco = () => { onde = useLocation().search; return null; };
const abrirTela = async (id) => {
  const { default: ModuloCriado } = await import('@/pages/ModuloCriado');
  const { default: ConfirmacaoHost } = await import('@/components/common/MaikeAvisosHost');
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, networkMode: 'always' } } });
  await act(async () => { render(<MemoryRouter initialEntries={[`/modulocriado?m=${id}`]}><QueryClientProvider client={cliente}><ModuloCriado /><Endereco /><ConfirmacaoHost /></QueryClientProvider></MemoryRouter>); });
};
const abrirLinha = async (texto) => { const linha = (await screen.findAllByText(texto)).map((x) => x.closest('tr')).filter(Boolean).at(-1); await act(async () => { fireEvent.doubleClick(linha); }); };
const cairInternet = () => act(async () => { estado.rede = false; window.dispatchEvent(new Event('offline')); });
const digitar = (rotulo, valor) => act(async () => { const c = screen.getByLabelText(rotulo, { selector: 'input' }); fireEvent.focus(c); fireEvent.change(c, { target: { value: valor } }); fireEvent.blur(c); });
const enviar = () => act(async () => { fireEvent.submit(screen.getByTestId('uso-formulario')); });
const cartao = (modulo_id, campo = 'c_talhao') => screen.findByTestId(`uso-ligados-${modulo_id}-${campo}`);
const gravados = () => backend.chamadas.filter((c) => c.method === 'POST' && c.path === '/studio/registros');
const valorDe = (rotulo) => /** @type {any} */ (screen.getByLabelText(rotulo, { exact: false, selector: 'input,button' }));

describe('registros ligados', () => {
  let talhao; let apl; let t1; let t2;
  const montar = async (multiplo = false) => {
    talhao = await modulo(TALHAO); apl = await modulo(aplicacao(talhao, multiplo));
    t1 = await criar(talhao, { c_nome: 'Talhão Norte', c_area: '12' }); t2 = await criar(talhao, { c_nome: 'Talhão Sul' });
  };
  const liga = (...t) => t.map((x) => ({ id: x.id, rotulo: x.titulo }));

  it('mostra quem aponta para ele, com a quantidade e as somas do servidor, abre um e volta', async () => {
    await montar();
    for (let i = 1; i <= 7; i += 1) await criar(apl, { c_produto: `Adubo ${i}`, c_talhao: liga(t1)[0], c_litros: `${i}.5`, c_custo: '10' });
    await criar(apl, { c_produto: 'De outro', c_talhao: liga(t2)[0], c_litros: '100' });
    await abrirTela(talhao);
    await abrirLinha('Talhão Norte');
    const c = await cartao(apl);
    await waitFor(() => expect(c).toHaveTextContent('7 registros · Litros 31,5 · Custo R$ 70,00'));
    expect(within(c).getAllByTestId('uso-ligado')).toHaveLength(5);
    expect(c).not.toHaveTextContent('De outro');
    await clicar(within(c).getByTestId('uso-ligados-mais'));
    await waitFor(() => expect(within(c).getAllByTestId('uso-ligado')).toHaveLength(7));
    await clicar(within(c).getByRole('button', { name: 'Abrir Adubo 3' }));
    // A ligação, no registro aberto, leva ao outro; o endereço volta a ser o da lista.
    const ligacao = await screen.findByTestId('uso-c_talhao');
    expect(ligacao.tagName).toBe('BUTTON');
    expect(ligacao).toHaveTextContent('Talhão Norte');
    await waitFor(() => expect(onde).toBe(`?m=${apl}`));
    await clicar(screen.getByTestId('uso-voltar-ao-ligado'));
    expect(await cartao(apl)).toBeInTheDocument();
    expect(valorDe('Nome').value).toBe('Talhão Norte');
    await waitFor(() => expect(onde).toBe(`?m=${talhao}`));
  });

  it('incluir abre o outro módulo já ligado; ao salvar, volta e o novo está na lista', async () => {
    await montar();
    await abrirTela(talhao);
    await abrirLinha('Talhão Norte');
    const c = await cartao(apl);
    await waitFor(() => expect(c).toHaveTextContent('Nenhuma aplicação por aqui ainda'));
    await clicar(within(c).getByTestId('uso-incluir-ligado'));
    await waitFor(() => expect(screen.getByTestId('uso-c_talhao')).toHaveTextContent('Talhão Norte'));
    await digitar('Produto', 'Calcário');
    await enviar();
    await waitFor(() => expect(gravados()).toHaveLength(1));
    expect(gravados()[0].body.valores.c_talhao).toEqual(liga(t1)[0]);
    const outra = await cartao(apl);
    await waitFor(() => expect(outra).toHaveTextContent('Calcário'));
    // Desistir também volta.
    await clicar(within(outra).getByTestId('uso-incluir-ligado'));
    await screen.findByTestId('uso-c_talhao');
    await clicar(screen.getAllByRole('button', { name: /Cancelar/ })[0]);
    expect(await cartao(apl)).toBeInTheDocument();
    expect(gravados()).toHaveLength(1);
  });

  it('vale para o campo de várias escolhas: aparece nos dois, inclui como lista e deixa escolher qual abrir', async () => {
    await montar(true);
    await criar(apl, { c_produto: 'Nos dois', c_talhao: liga(t1, t2), c_litros: '2' });
    await abrirTela(talhao);
    await abrirLinha('Talhão Sul');
    const c = await cartao(apl);
    await waitFor(() => expect(c).toHaveTextContent('Nos dois'));
    await clicar(within(c).getByRole('button', { name: 'Abrir Nos dois' }));
    await clicar(await screen.findByTestId('uso-c_talhao'));
    await clicar(await screen.findByRole('option', { name: /Talhão Norte/ }));
    await waitFor(() => expect(valorDe('Nome').value).toBe('Talhão Norte'));
    await clicar(within(await cartao(apl)).getByTestId('uso-incluir-ligado'));
    await screen.findByTestId('uso-formulario');
    await digitar('Produto', 'Novo');
    await enviar();
    await waitFor(() => expect(gravados()[0]?.body.valores.c_talhao).toEqual(liga(t1)));
  });

  it('sem acesso ao outro módulo, nada dele aparece; sem ver o custo, a soma do custo não aparece; sem poder criar, não há Incluir', async () => {
    await montar();
    await criar(apl, { c_produto: 'Adubo', c_talhao: liga(t1)[0], c_litros: '3', c_custo: '999' });
    servidor.EU.acoesDoModulo = (/** @type {string} */ id) => (id === apl ? ['visualizar'] : TODAS);
    servidor.EU.gruposDoModulo = () => ({});
    await abrirTela(talhao);
    await abrirLinha('Talhão Norte');
    const c = await cartao(apl);
    await waitFor(() => expect(c).toHaveTextContent('1 registro · Litros 3,0'));
    expect(c).not.toHaveTextContent(/Custo|999/);
    expect(within(c).queryByTestId('uso-incluir-ligado')).toBeNull();
    cleanup();
    servidor.EU.acoesDoModulo = (/** @type {string} */ id) => (id === apl ? [] : TODAS);
    await abrirTela(talhao);
    await abrirLinha('Talhão Norte');
    expect(await screen.findByTestId('uso-historico')).toBeInTheDocument();
    expect(screen.queryByTestId(`uso-ligados-${apl}-c_talhao`)).toBeNull();
  });
  it('sem poder abrir o outro módulo, a ligação é só texto', async () => {
    await montar();
    await criar(apl, { c_produto: 'Adubo', c_talhao: liga(t1)[0] });
    servidor.EU.acoesDoModulo = (/** @type {string} */ id) => (id === talhao ? [] : TODAS);
    await abrirTela(apl);
    await abrirLinha('Adubo');
    expect((await screen.findByTestId('uso-c_talhao')).tagName).toBe('INPUT');
  });

  it('sem internet: vale o que está no aparelho, incluir guarda aqui e aparece; o histórico diz que precisa de internet', async () => {
    await montar();
    await criar(apl, { c_produto: 'Adubo', c_talhao: liga(t1)[0], c_litros: '3' });
    await abrirTela(talhao);
    await abrirLinha('Talhão Norte');
    await waitFor(async () => expect(await cartao(apl)).toHaveTextContent('Adubo'));
    await waitFor(() => expect(backend.chamadas.some((c) => c.path.includes(`/${apl}/`))).toBe(true));
    await cairInternet();
    await waitFor(async () => expect(await cartao(apl)).toHaveTextContent('1 registro · Litros 3,0'));
    await clicar(within(await cartao(apl)).getByTestId('uso-incluir-ligado'));
    await screen.findByTestId('uso-c_talhao');
    await digitar('Produto', 'Sem sinal');
    await digitar('Litros', '4');
    await enviar();
    await waitFor(async () => expect(await cartao(apl)).toHaveTextContent('2 registros · Litros 7,0'));
    expect(await cartao(apl)).toHaveTextContent('Sem sinal');
    // O que ficou na fila deste teste não sobe no meio do seguinte.
    (await import('@/lib/offline/sincronizacao/motorDeSincronizacao')).definirSessaoDaFila(null);
    await clicar(screen.getByTestId('uso-ver-historico'));
    expect(screen.getByTestId('uso-historico')).toHaveTextContent('O histórico só aparece com internet.');
  });

  it('no celular: a ligação é uma linha que abre, e o que foi excluído depois é dito', async () => {
    await montar();
    await criar(apl, { c_produto: 'Adubo', c_talhao: liga(t1)[0] });
    estado.largura = 390;
    await abrirTela(apl);
    const naLista = await screen.findByTestId('uso-linha-celular');
    await act(async () => { fireEvent.doubleClick(naLista); });
    const linha = await screen.findByTestId('uso-c_talhao');
    await agir(talhao, t1, 'excluir');
    await clicar(linha.closest('button') ?? linha.querySelector('button') ?? linha);
    expect(await screen.findByText('Ele foi excluído ou não está liberado para você.')).toBeInTheDocument();
  });

  it('um módulo que aponta para ele mesmo abre o outro registro na mesma tela', async () => {
    const [so] = await servidor.semear({ pecas: [{ chave: 'm', documento: { formato: 1, tipo: 'modulo', categoria: 'operacao', ...TALHAO } }], ate: 'todos', alterado_em: '2026-11-16T12:00:00.000Z' });
    const versao = async () => (await servidor.defs.abrir(servidor.EU, so)).definicao.versao;
    await servidor.defs.alterar(servidor.EU, { operation_id: `${op()}-oito`, id: so, versao: await versao(), alteracoes: [{ op: 'adicionar_campo', campo: { id: 'c_pai', tipo: 'vinculo', alvo: `modulo:${so}`, rotulo: 'Faz parte de' } }] });
    for (const para of ['teste', 'todos']) await servidor.defs.publicar(servidor.EU, { operation_id: `${op()}-oito`, id: so, versao: await versao(), para });
    const pai = await criar(so, { c_nome: 'Pai' });
    await comando(so, { acao: 'criar', versao_definicao: 2, valores: { c_nome: 'Filho', c_pai: { id: pai.id, rotulo: 'Pai' } } });
    await abrirTela(so);
    await abrirLinha('Pai');
    await waitFor(async () => expect(await cartao(so, 'c_pai')).toHaveTextContent('Filho'));
    await clicar(within(await cartao(so, 'c_pai')).getByRole('button', { name: 'Abrir Filho' }));
    await waitFor(() => expect(valorDe('Nome').value).toBe('Filho'));
    await clicar(screen.getByTestId('uso-voltar-ao-ligado'));
    await waitFor(() => expect(valorDe('Nome').value).toBe('Pai'));
  });
});

describe('duplicar', () => {
  it('abre um novo já preenchido, com a data de hoje, sem a opção desligada nem o cadastro inativo, e diz o que saiu', async () => {
    const DOC = { nome: 'Visita', nome_plural: 'Visitas', titulo: ['c_nota'], campos: [
      { id: 'c_n', tipo: 'numero_automatico', rotulo: 'Número' }, { id: 'c_dia', tipo: 'data', rotulo: 'Dia', padrao: 'hoje' }, { id: 'c_outro', tipo: 'data', rotulo: 'Retorno' },
      { id: 'c_nota', tipo: 'texto_curto', rotulo: 'Nota' }, { id: 'c_quem', tipo: 'vinculo', alvo: 'parceiro', rotulo: 'Quem' }, { id: 'c_foto', tipo: 'foto', rotulo: 'Foto' },
    ] };
    const id = await modulo(DOC);
    await criar(id, { c_dia: '2026-01-05', c_outro: '2026-02-06', c_nota: 'Primeira', c_quem: { id: 'c2', rotulo: 'Rita Lima' } });
    cadastros.parceiro.c2.ativo = false;
    try {
      await abrirTela(id);
      await abrirLinha('Primeira');
      await clicar((await screen.findAllByRole('button', { name: 'Duplicar' }))[0]);
      expect(await screen.findByTestId('uso-nao-copiados')).toHaveTextContent('Não serve mais e não foi copiado: Quem. Escolha de novo.');
      await enviar();
      await waitFor(() => expect(gravados()).toHaveLength(1));
    } finally { cadastros.parceiro.c2.ativo = true; }
    const { acao, valores, registro_id } = gravados()[0].body;
    expect(acao).toBe('criar');
    expect(valores).toMatchObject({ c_nota: 'Primeira', c_outro: '2026-02-06', c_quem: null });
    expect(valores.c_dia).not.toBe('2026-01-05');
    expect(valores).not.toHaveProperty('c_foto');
    const { registros } = await servidor.registros.listar(servidor.EU, { modulo_id: id, empresa_id: 'emp-1', ambiente: 'real' });
    expect(registros.map((r) => r.numero)).toEqual([2, 1]);
    expect(registros[0].id).toBe(registro_id);
  });
  it('quem não pode criar não tem Duplicar', async () => {
    const id = await modulo(TALHAO);
    await criar(id, { c_nome: 'Só vejo' });
    servidor.EU.acoesDoModulo = () => ['visualizar', 'editar'];
    await abrirTela(id);
    await abrirLinha('Só vejo');
    await screen.findByTestId('uso-historico');
    expect(screen.queryByRole('button', { name: 'Duplicar' })).toBeNull();
  });
});

describe('histórico', () => {
  it('diz quem fez, o que mudou de quê para quê e o motivo; quem não vê o custo não vê a mudança dele', async () => {
    const talhao = await modulo(TALHAO); const apl = await modulo(aplicacao(talhao));
    let r = await criar(apl, { c_produto: 'Adubo', c_litros: '3', c_custo: '10' });
    r = await agir(apl, r, 'alterar', { valores: { c_litros: '4.5', c_custo: '777' } });
    r = await agir(apl, r, 'confirmar');
    await agir(apl, r, 'recusar', { motivo: 'Dose errada' });
    await abrirTela(apl);
    await abrirLinha('Adubo');
    expect(backend.chamadas.some((c) => c.path.endsWith('/historico'))).toBe(false);
    await clicar(await screen.findByTestId('uso-ver-historico'));
    const passos = (await screen.findAllByTestId('uso-passo')).map((x) => x.textContent?.replace(/\u00a0/g, ' '));
    expect(passos.map((x) => x?.slice(0, x.search(/\d/)))).toEqual(['Dono recusou', 'Dono confirmou e pediu aprovação', 'Dono mudou', 'Dono criou']);
    expect(passos[0]).toContain('Motivo: Dose errada');
    expect(passos[2]).toContain('Litros: 3,0 → 4,5');
    expect(passos[2]).toContain('Custo: R$ 10,00 → R$ 777,00');
    cleanup();
    servidor.EU.gruposDoModulo = () => ({});
    await abrirTela(apl);
    await abrirLinha('Adubo');
    await clicar(await screen.findByTestId('uso-ver-historico'));
    await screen.findAllByTestId('uso-passo');
    expect(screen.getByTestId('uso-historico')).toHaveTextContent('Litros: 3,0 → 4,5');
    expect(screen.getByTestId('uso-historico')).not.toHaveTextContent(/Custo|777/);
  });
});

describe('exportar', () => {
  /** @type {any[]} */ let partes = [];
  beforeEach(() => { partes = []; const Original = Blob; vi.stubGlobal('Blob', class extends Original { constructor(/** @type {any[]} */ p, /** @type {any} */ o) { super(p, o); if (o?.type?.startsWith('text/csv')) partes = p; } }); HTMLAnchorElement.prototype.click = vi.fn(); });
  const planilha = () => String(partes[0]).replace(/^\ufeff/, '').split('\n').map((l) => l.split(';').map((x) => x.slice(1, -1).replace(/\u00a0/g, ' ')));
  const exportar = async () => {
    await clicar((await screen.findAllByRole('button', { name: 'Mais opções' }))[0]);
    await clicar(await screen.findByRole('menuitem', { name: 'Exportar (CSV)' }));
  };
  const DOC = {
    nome: 'Entrega', nome_plural: 'Entregas', titulo: ['c_nome'], grupos_acesso: [{ id: 'g_v', nome: 'Valores' }],
    campos: [
      { id: 'c_nome', tipo: 'texto_curto', rotulo: 'Nome' },
      { id: 'c_etapa', tipo: 'lista', rotulo: 'Etapa', filtro: true, opcoes: [{ id: 'o_a', rotulo: 'Pedido' }, { id: 'o_b', rotulo: 'Entregue' }] },
      { id: 'c_itens', tipo: 'subtabela', rotulo: 'Itens', campos: [{ id: 'i_q', tipo: 'decimal', rotulo: 'Quantidade', casas: 1 }] },
      { id: 'c_total', tipo: 'totalizador', rotulo: 'Total', casas: 1, total: { itens: 'c_itens', campo: 'i_q' } },
      { id: 'c_custo', tipo: 'monetario', rotulo: 'Custo', grupo_acesso: 'g_v' },
    ],
    telas: { listagem: { filtros_rapidos: ['c_etapa'], colunas: [{ campo: 'c_nome' }, { campo: 'c_etapa' }, { campo: 'c_total' }, { campo: 'c_custo' }] } },
    fluxo: { etapas: { campo: 'c_etapa', inicial: 'o_a' } },
  };
  it('sai como a lista está: colunas escolhidas na ordem delas, linhas filtradas, etapa e soma dos itens; sem o campo restrito', async () => {
    const id = await modulo(DOC);
    const linhas = [{ linha_id: 'l1', valores: { i_q: '1.5' } }, { linha_id: 'l2', valores: { i_q: '2' } }];
    await criar(id, { c_nome: 'Ana', c_itens: linhas, c_custo: '5' });
    const b = await criar(id, { c_nome: 'Beto', c_itens: [linhas[0]] });
    await agir(id, b, 'passar', { etapa: 'o_b' });
    await abrirTela(id);
    await screen.findByText('Ana');
    await exportar();
    expect(planilha()).toEqual([['Nome', 'Etapa', 'Total', 'Custo', 'Situação'], ['Beto', 'Entregue', '1,5', '', 'Aberto'], ['Ana', 'Pedido', '3,5', 'R$ 5,00', 'Aberto']]);
    cleanup();
    // A pessoa escondeu a situação e pôs o total na frente; sem o grupo, o custo nem existe.
    servidor.EU.gruposDoModulo = () => ({});
    const { chaveDasColunas } = await import('@/domain/makStudio/lista');
    const { listaDoModulo } = await import('../../compartilhado/makStudio/tela.js');
    const { persistCadastroBase1ColumnPrefs } = await import('@/lib/cadastroBase1ColumnPrefs');
    const [d] = await servidor.defs.disponiveis(servidor.EU, { empresa_id: 'emp-1', ambiente: 'real' });
    persistCadastroBase1ColumnPrefs(chaveDasColunas(id, listaDoModulo(d.documento, d.grupos)), { columnWidths: {}, colunasOrdem: ['c_total', 'c_nome', 'c_etapa', '_situacao'], colunasVisiveis: ['c_total', 'c_nome', 'c_etapa'], frozenCount: 0, autoFitKeys: new Set() });
    await abrirTela(id);
    await screen.findByText('Ana');
    await clicar(screen.getAllByRole('button', { name: /^Etapa/ })[0]);
    await clicar((await screen.findAllByText('Entregue')).at(-1));
    const aplicar = screen.queryByRole('button', { name: /Aplicar/ });
    if (aplicar) await clicar(aplicar);
    await waitFor(() => expect(screen.queryByText('Ana')).toBeNull());
    await exportar();
    expect(planilha()).toEqual([['Total', 'Nome', 'Etapa'], ['1,5', 'Beto', 'Entregue']]);
  });
});
