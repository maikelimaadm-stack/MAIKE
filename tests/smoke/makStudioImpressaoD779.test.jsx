/** D-PROD-779 — imprimir um registro: a ficha com o que a pessoa vê, as imagens que há no aparelho e o aviso de teste. Página, fila e porta reais. */
import 'fake-indexeddb/auto';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { criarServidorDoStudio } from '../apoio/servidorDoStudio.js';

const estado = vi.hoisted(() => ({ rede: true, largura: 1280, conta: 'cli-1', app: false }));
vi.mock('@/config/runtimeConfig', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), isAppNativo: () => estado.app }));
vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: estado.conta, user: { id: 'u1', nome: 'Dono' } }) }));
// A chave do servidor vem do usuário da sessão guardado no aparelho, não do AuthContext.
vi.mock('@/services/sessionService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), getCachedUser: () => ({ id: 'u1', login: 'dono', mak_studio: true, administrador_fazenda: true }) }));
vi.mock('@/services/empresaService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), listEmpresas: async () => [{ id: 'emp-1', nome: 'Fazenda Boa Vista', apelido: 'Demonstração', fuso_horario: 'America/Cuiaba' }] }));

const cadastros = {
  usuario: { u2: { id: 'u2', rotulo: 'Maria Lima', ativo: true, dados: {}, listas: {} }, u1: { id: 'u1', rotulo: 'Dono', ativo: true, dados: {}, listas: {} } },
};
let servidor; let backend; let id; let motor; let n = 0;

beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear(); window.sessionStorage.clear();
  estado.app = false; estado.rede = true; estado.largura = 1280; estado.conta = `cli-${Math.random().toString(36).slice(2, 9)}`;
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => estado.rede });
  window.matchMedia = /** @type {any} */ ((q) => {
    const [min, max] = [/min-width:\s*(\d+)/.exec(q)?.[1], /max-width:\s*(\d+)/.exec(q)?.[1]];
    return { matches: (!min || estado.largura >= Number(min)) && (!max || estado.largura <= Number(max)) && Boolean(min || max), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} };
  });
  window.print = vi.fn();
  Element.prototype.scrollIntoView = vi.fn();
  URL.createObjectURL = vi.fn(() => 'blob:foto'); URL.revokeObjectURL = vi.fn();
  window.localStorage.setItem('empresa_selecionada_id', 'emp-1');
  window.localStorage.setItem('empresa_selecionada_cliente_id', estado.conta);
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.teste', { lembrar: true });
  (await import('@/lib/offline/offlineTenant')).setOfflineTenant(estado.conta);
  motor = await import('@/lib/offline/sincronizacao/motorDeSincronizacao');
  motor.configurarMotorDeSincronizacao({ porta: (await import('@/lib/offline/sincronizacao/filaDeEnvio')).criarFilaEmMemoria(), online: () => estado.rede, sorteio: () => 0 });
  motor.definirSessaoDaFila({ cliente_id: estado.conta, usuario_id: 'u1' });
  servidor = criarServidorDoStudio({ cadastros });
  backend = instalarBackendFake(async (req) => { if (!estado.rede) throw new TypeError('Failed to fetch'); return (await servidor.responder(req)) ?? undefined; });
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const clicar = (el) => act(async () => { fireEvent.click(el); });
const abrirTela = async (endereco = `/modulocriado?m=${id}`) => {
  const { default: ModuloCriado } = await import('@/pages/ModuloCriado');
  const { default: ConfirmacaoHost } = await import('@/components/common/MaikeAvisosHost');
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, networkMode: 'always' } } });
  await act(async () => { render(<MemoryRouter initialEntries={[endereco]}><QueryClientProvider client={cliente}><ModuloCriado /><ConfirmacaoHost /></QueryClientProvider></MemoryRouter>); });
};
const cairInternet = () => act(async () => { estado.rede = false; window.dispatchEvent(new Event('offline')); });
const linhaDe = async (texto) => (await screen.findByText(texto)).closest('tr');
const abrirLinha = async (texto) => { const linha = await linhaDe(texto); await act(async () => { fireEvent.doubleClick(linha); }); };
/** Publica para todos um módulo escrito aqui. */
const modulo = async (o) => { [id] = await servidor.semear({ pecas: [{ chave: 'm', documento: { formato: 1, tipo: 'modulo', nome: 'Visita', nome_plural: 'Visitas', categoria: 'operacao', titulo: [], ...o } }], ate: 'todos', alterado_em: '2026-11-16T12:00:00.000Z' }); return id; };
const gravar = (valores, o = {}) => servidor.registros.executar(servidor.EU, { operation_id: `c-${(n += 1)}`, acao: 'criar', modulo_id: id, versao_definicao: 1, empresa_id: 'emp-1', ambiente: 'real', registro_id: crypto.randomUUID(), valores, ...o });
const botao = async (nome) => clicar((await screen.findAllByRole('button', { name: nome }))[0]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(301, 9)]).toString('base64');
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(296, 7)]).toString('base64');
const imagem = (mime, conteudo) => { const arquivo_id = crypto.randomUUID(); return { valor: { arquivo_id, nome: 'x', mime, tamanho: Buffer.from(conteudo, 'base64').length }, arquivo: { arquivo_id, mime, conteudo } }; };
const ENTREGA = {
  nome: 'Entrega', nome_plural: 'Entregas', grupos_acesso: [{ id: 'g_custo', nome: 'Custo' }],
  campos: [
    { id: 'c_nome', tipo: 'texto_curto', rotulo: 'Nome' }, { id: 'c_dia', tipo: 'data', rotulo: 'Dia' }, { id: 'c_volta', tipo: 'sim_nao', rotulo: 'Volta' },
    { id: 'c_quando_volta', tipo: 'data', rotulo: 'Dia da volta', visivel_se: { campo: 'c_volta', op: 'igual', valor: true } },
    { id: 'c_custo', tipo: 'monetario', rotulo: 'Custo do frete', grupo_acesso: 'g_custo' }, { id: 'c_gps', tipo: 'gps', rotulo: 'Lugar' }, { id: 'c_obs', tipo: 'observacoes', rotulo: 'Recado' },
    { id: 'c_itens', tipo: 'subtabela', rotulo: 'Produtos', campos: [{ id: 'i_prod', tipo: 'texto_curto', rotulo: 'Produto' }, { id: 'i_valor', tipo: 'monetario', rotulo: 'Valor' }] },
    { id: 'c_total', tipo: 'totalizador', rotulo: 'Total dos produtos', grandeza: 'dinheiro', total: { itens: 'c_itens', campo: 'i_valor', operacao: 'soma' } },
    { id: 'c_fotos', tipo: 'foto', rotulo: 'Fotos', limite: 3 }, { id: 'c_ass', tipo: 'assinatura', rotulo: 'Quem recebeu' },
  ],
  telas: { formulario: { secoes: [{ id: 's_dados', rotulo: 'Dados', grupos: [['c_nome'], ['c_dia'], ['c_volta'], ['c_quando_volta'], ['c_custo'], ['c_gps'], ['c_obs']] }, { id: 's_carga', rotulo: 'Carga', grupos: [['c_itens'], ['c_total'], ['c_fotos'], ['c_ass']] }] }, listagem: { colunas: [{ campo: 'c_nome' }] } },
};
const lancar = async (o = {}) => {
  const [foto, assinatura] = [imagem('image/jpeg', JPG), imagem('image/png', PNG)];
  const { registro } = await gravar({
    c_nome: 'Ana', c_dia: '2026-11-15', c_volta: false, c_custo: '90', c_gps: { lat: -13.1, lng: -55.2 }, c_obs: 'linha 1\nlinha 2',
    c_itens: [{ linha_id: 'a', valores: { i_prod: 'Sal', i_valor: '10' } }, { linha_id: 'b', valores: { i_prod: 'Ração', i_valor: '1200.5' } }], c_fotos: [foto.valor], c_ass: [assinatura.valor],
  }, { arquivos: [foto.arquivo, assinatura.arquivo], ...o });
  return registro;
};
/** Pelo menu do Base1, o mesmo Imprimir dos outros cadastros. */
const imprimir = async () => {
  const mais = (await screen.findAllByRole('button', { name: /Mais/ }))[0];
  await act(async () => { fireEvent.pointerDown(mais, { button: 0, ctrlKey: false }); fireEvent.click(mais); });
  await clicar(await screen.findByRole('menuitem', { name: 'Imprimir' }));
};
const ficha = () => screen.findByTestId('ficha-do-registro');

describe('a ficha de um registro', () => {
  it('traz a fazenda, o número, a situação, as partes, os itens com total, as imagens e quem lançou', async () => {
    await modulo(ENTREGA);
    await lancar();
    await abrirTela();
    await abrirLinha('Ana');
    await imprimir();
    const f = await ficha();
    for (const x of ['FAZENDA BOA VISTA', 'Entrega nº 1', 'Situação: Aberto', 'Lançado por Dono em', 'Dados', 'Carga', '15/11/2026', 'R$ 90,00', '-13.1, -55.2', 'Não']) expect(f).toHaveTextContent(x);
    // A condição não vale: o campo não sai no papel.
    expect(f).not.toHaveTextContent('Dia da volta');
    expect(f).not.toHaveTextContent('TESTE');
    const itens = within(f).getByTestId('ficha-c_itens');
    for (const x of ['2 itens', 'Sal', 'R$ 1.200,50', 'Total dos produtos', 'R$ 1.210,50']) expect(itens).toHaveTextContent(x);
    expect([...f.querySelectorAll('.mk-ficha__imagens img')].map((x) => x.getAttribute('src'))).toEqual([`data:image/jpeg;base64,${JPG}`, `data:image/png;base64,${PNG}`]);
    await waitFor(() => expect(window.print).toHaveBeenCalledTimes(1));
    expect(document.body).toHaveClass('er-imprimindo');
    await act(async () => { window.dispatchEvent(new Event('afterprint')); });
    expect(screen.queryByTestId('ficha-do-registro')).toBeNull();
    expect(document.body).not.toHaveClass('er-imprimindo');
  });
  it('lançado por outra pessoa: o servidor diz o nome', async () => {
    await modulo(ENTREGA);
    const r = await lancar();
    // A lista e o servidor passam a dizer que foi a Maria.
    const responder = servidor.responder;
    servidor.responder = async (req) => {
      const x = await responder(req);
      if (req.path === `/studio/registros/${r.id}`) return { status: 200, body: { ...x.body, lancado_por: 'Maria Lima' } };
      return x && JSON.parse(JSON.stringify(x).replaceAll('"criado_por":"u1"', '"criado_por":"u2"'));
    };
    await abrirTela();
    await abrirLinha('Ana');
    await imprimir();
    expect(await ficha()).toHaveTextContent('Lançado por Maria Lima em');
  });
  it('o serviço diz quem lançou pelo cadastro de usuários', async () => {
    await modulo(ENTREGA);
    const r = await lancar();
    expect((await servidor.registros.ler(servidor.EU, { modulo_id: id, empresa_id: 'emp-1', ambiente: 'real', registro_id: r.id })).lancado_por).toBe('Dono');
  });
  it('sem internet, sai com o que há no aparelho e diz o que falta', async () => {
    await modulo(ENTREGA);
    await lancar();
    await abrirTela();
    await linhaDe('Ana');
    await cairInternet();
    await abrirLinha('Ana');
    await imprimir();
    const f = await ficha();
    for (const x of ['Entrega nº 1', '1 foto não está neste aparelho.', 'Assinado, mas a assinatura não está neste aparelho.', 'R$ 1.210,50']) expect(f).toHaveTextContent(x);
    await waitFor(() => expect(window.print).toHaveBeenCalledTimes(1));
  });
  it('em teste, TESTE sai bem visível', async () => {
    await modulo(ENTREGA);
    await lancar({ ambiente: 'teste' });
    await abrirTela(`/modulocriado?m=${id}&teste=1`);
    await abrirLinha('Ana');
    await imprimir();
    await ficha();
    expect(screen.getByTestId('ficha-teste')).toHaveTextContent('TESTE');
  });
  it('na lista, o Imprimir continua sendo o da lista; no aplicativo do aparelho, não aparece', async () => {
    await modulo(ENTREGA);
    await lancar();
    await abrirTela();
    await linhaDe('Ana');
    await imprimir();
    expect(await screen.findByTestId('relatorio-cadastro-folha')).toHaveTextContent('Ana');
    expect(screen.queryByTestId('ficha-do-registro')).toBeNull();
    cleanup();
    estado.app = true;
    await abrirTela();
    await abrirLinha('Ana');
    const mais = screen.queryAllByRole('button', { name: /Mais/ })[0];
    if (mais) await act(async () => { fireEvent.pointerDown(mais, { button: 0, ctrlKey: false }); fireEvent.click(mais); });
    expect(screen.queryByRole('menuitem', { name: 'Imprimir' })).toBeNull();
  });
});

describe('o que cada pessoa vê', () => {
  it('campo de grupo que a pessoa não tem não sai no papel, nem o total que vem dele', async () => {
    const { fichaDoRegistro } = await import('@/domain/makStudio/fichaDoRegistro');
    const def = { formato: 1, tipo: 'modulo', ...ENTREGA, campos: ENTREGA.campos.map((c) => (c.id === 'c_total' ? { ...c, grupo_acesso: 'g_custo' } : c)) };
    const registro = { id: 'r', numero: null, situacao: 'cancelado', motivo: 'Engano', _estado: 'local', valores: { c_nome: 'Ana', c_itens: [{ linha_id: 'a', valores: { i_prod: 'Sal', i_valor: '10' } }] } };
    const tudo = (grupos) => JSON.stringify(fichaDoRegistro(def, registro, { hoje: '2026-11-16', agora: '2026-11-16T13:00:00.000Z', usuario: { id: 'u1', rotulo: 'Dono' }, grupos }, 'real'));
    expect(tudo(null)).toContain('Custo do frete');
    expect(tudo(null)).toContain('Total dos produtos');
    expect(tudo({})).not.toContain('Custo do frete');
    expect(tudo({})).not.toContain('Total dos produtos');
    expect(fichaDoRegistro(def, registro, { hoje: '2026-11-16', agora: '2026-11-16T13:00:00.000Z', grupos: null }, 'real')).toMatchObject({ titulo: 'Entrega (ainda sem número)', situacao: 'No aparelho', motivo: 'Engano', teste: false });
  });
});
