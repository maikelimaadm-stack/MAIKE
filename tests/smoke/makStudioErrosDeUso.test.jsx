/**
 * D-PROD-787 — preencher, listar e buscar num módulo criado no MAK Studio: página, motor Base1, cópia, fila e porta reais do
 * aplicativo, com o serviço real do Studio por trás (armazém em memória). Mocks só da borda: sessão e empresas. Dados inventados.
 */
import 'fake-indexeddb/auto';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { criarServidorDoStudio } from '../apoio/servidorDoStudio.js';

const estado = vi.hoisted(() => ({ conta: 'cli-1' }));
vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: estado.conta, user: { id: 'u1', nome: 'Dono' } }) }));
// A chave do servidor vem do usuário da sessão guardado no aparelho, não do AuthContext.
vi.mock('@/services/sessionService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), getCachedUser: () => ({ id: 'u1', login: 'dono', mak_studio: true, administrador_fazenda: true }) }));
vi.mock('@/services/empresaService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), listEmpresas: async () => [{ id: 'emp-1', apelido: 'Demonstração', fuso_horario: 'America/Cuiaba' }] }));

const cadastros = {
  produto: Object.fromEntries(Array.from({ length: 260 }, (_, i) => [`p${i}`, { id: `p${i}`, rotulo: `Produto ${String(i).padStart(3, '0')}`, ativo: true, dados: {}, listas: {} }])),
  parceiro: { c1: { id: 'c1', rotulo: 'Carlos Souza', ativo: true, dados: {}, listas: {} } },
  usuario: { u1: { id: 'u1', rotulo: 'Dono', ativo: true, dados: {}, listas: {} } },
};
const CARGA = { c_data: '2026-11-15', c_responsavel: { id: 'u1', rotulo: 'Dono' }, c_motorista: { id: 'c1', rotulo: 'Carlos Souza' }, c_especie: 'o_eucalipto', c_quantidade: '36.5', c_preco: '250', c_destino: 'Serraria Central' };
let servidor; let backend; let id; let n = 0;
const lancar = (valores) => servidor.registros.executar(servidor.EU, { operation_id: `semente-uso-${(n += 1)}`, acao: 'criar', modulo_id: id, versao_definicao: 1, empresa_id: 'emp-1', ambiente: 'real', registro_id: crypto.randomUUID(), valores: { ...CARGA, ...valores } });

beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear(); window.sessionStorage.clear();
  estado.conta = `cli-${Math.random().toString(36).slice(2, 9)}`;
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => true });
  window.matchMedia = /** @type {any} */ ((q) => {
    const [min, max] = [/min-width:\s*(\d+)/.exec(q)?.[1], /max-width:\s*(\d+)/.exec(q)?.[1]];
    return { matches: (!min || 1280 >= Number(min)) && (!max || 1280 <= Number(max)) && Boolean(min || max), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} };
  });
  Element.prototype.scrollIntoView = vi.fn();
  URL.createObjectURL = vi.fn(() => 'blob:foto'); URL.revokeObjectURL = vi.fn();
  window.localStorage.setItem('empresa_selecionada_id', 'emp-1');
  window.localStorage.setItem('empresa_selecionada_cliente_id', estado.conta);
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.teste', { lembrar: true });
  (await import('@/lib/offline/offlineTenant')).setOfflineTenant(estado.conta);
  const motor = await import('@/lib/offline/sincronizacao/motorDeSincronizacao');
  motor.configurarMotorDeSincronizacao({ porta: (await import('@/lib/offline/sincronizacao/filaDeEnvio')).criarFilaEmMemoria(), online: () => true, sorteio: () => 0 });
  motor.definirSessaoDaFila({ cliente_id: estado.conta, usuario_id: 'u1' });
  servidor = criarServidorDoStudio({ cadastros });
  [id] = await servidor.semear({ pecas: servidor.doModelo('saida-de-madeira'), ate: 'todos', alterado_em: '2026-11-16T12:00:00.000Z' });
  backend = instalarBackendFake(async (req) => { return (await servidor.responder(req)) ?? undefined; });
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const clicar = (el) => act(async () => { fireEvent.click(el); });
let clienteAberto; let desenhos = 0;
const contar = () => { desenhos += 1; };
const abrirTela = async (endereco = `/modulocriado?m=${id}`) => {
  const { default: ModuloCriado } = await import('@/pages/ModuloCriado');
  const { default: ConfirmacaoHost } = await import('@/components/common/MaikeAvisosHost');
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, networkMode: 'always' } } });
  clienteAberto = cliente;
  await act(async () => { render(<MemoryRouter initialEntries={[endereco]}><QueryClientProvider client={cliente}><React.Profiler id="tela" onRender={contar}><ModuloCriado /></React.Profiler><ConfirmacaoHost /></QueryClientProvider></MemoryRouter>); });
};
const gravados = () => backend.chamadas.filter((c) => c.method === 'POST' && c.path === '/studio/registros');
const linhaDe = async (texto) => (await screen.findByText(texto)).closest('tr');
const digitar = (rotulo, valor) => act(async () => { const c = screen.getByLabelText(rotulo, { exact: false, selector: 'input' }); fireEvent.focus(c); fireEvent.change(c, { target: { value: valor } }); fireEvent.blur(c); });
const enviar = () => act(async () => { fireEvent.submit(screen.getByTestId('uso-formulario')); });
const escolher = async (testId, opcao) => { await clicar(await screen.findByTestId(testId)); await clicar(await screen.findByRole('option', { name: opcao })); };

/** Publica para todos um módulo escrito aqui. */
const modulo = async (o) => { [id] = await servidor.semear({ pecas: [{ chave: 'm', documento: { formato: 1, tipo: 'modulo', nome: 'Visita', nome_plural: 'Visitas', categoria: 'operacao', titulo: [], ...o } }], ate: 'todos', alterado_em: '2026-11-16T12:00:00.000Z' }); return id; };
const gravar = (valores) => servidor.registros.executar(servidor.EU, { operation_id: `c-${(n += 1)}`, acao: 'criar', modulo_id: id, versao_definicao: 1, empresa_id: 'emp-1', ambiente: 'real', registro_id: crypto.randomUUID(), valores });
const botao = async (nome) => clicar((await screen.findAllByRole('button', { name: nome }))[0]);
const pausa = (ms) => act(async () => { await new Promise((r) => { setTimeout(r, ms); }); });
const alertas = () => [...document.querySelectorAll('[role="alert"], .mg-b1-field-msg, [role="alertdialog"]')].map((x) => x.textContent).filter(Boolean);
const TEXTO = (cid, rotulo, o = {}) => ({ id: cid, tipo: 'texto_curto', rotulo, ...o });

describe('formulário', () => {
  it('o valor errado num campo que a condição escondeu depois não impede de salvar', async () => {
    await modulo({ campos: [
      TEXTO('c_nome', 'Nome'), { id: 'c_tipo', tipo: 'lista', rotulo: 'Tipo', opcoes: [{ id: 'o_peso', rotulo: 'Peso' }, { id: 'o_outro', rotulo: 'Outro' }] },
      { id: 'c_kg', tipo: 'quantidade', rotulo: 'Quilos', visivel_se: { campo: 'c_tipo', op: 'igual', valor: 'o_peso' } },
    ] });
    await abrirTela(`/modulocriado?m=${id}`);
    await botao('Nova visita');
    await digitar('Nome', 'Ana');
    await escolher('previa-c_tipo', /peso/i);
    await digitar('Quilos', '12kg');
    await escolher('previa-c_tipo', /outro/i);
    expect(screen.queryByLabelText('Quilos', { exact: false, selector: 'input' })).toBeNull();
    await enviar();
    await waitFor(() => expect(gravados()).toHaveLength(1));
    expect(alertas()).toEqual([]);
  });
  it('lista de itens obrigatória e vazia: a tela diz o que falta', async () => {
    await modulo({ campos: [TEXTO('c_nome', 'Nome'), { id: 'c_itens', tipo: 'subtabela', rotulo: 'Produtos usados', obrigatorio: true, campos: [TEXTO('i_nome', 'Item')] }] });
    await abrirTela(`/modulocriado?m=${id}`);
    await botao('Nova visita');
    await digitar('Nome', 'Ana');
    await enviar();
    await pausa(50);
    expect(gravados()).toHaveLength(0);
    expect(screen.getByTestId('uso-registro').textContent).toMatch(/Produtos usados é obrigatório/);
  });
  it('regra que recusa sem apontar campo: a mensagem dela aparece no topo', async () => {
    await modulo({ campos: [TEXTO('c_nome', 'Nome'), { id: 'c_q', tipo: 'quantidade', rotulo: 'Quantidade' }], regras: [{ id: 'r_muito', quando: { campo: 'c_q', op: 'maior', valor: '10' }, entao: 'recusar', mensagem: 'Passa do limite do dia' }] });
    await abrirTela(`/modulocriado?m=${id}`);
    await botao('Nova visita');
    await digitar('Quantidade', '20');
    await enviar();
    await pausa(50);
    expect(gravados()).toHaveLength(0);
    expect(document.body.textContent).toContain('Passa do limite do dia');
  });
  it('módulo publicado de novo sem um campo já preenchido: a tela avisa e salva o resto', async () => {
    await modulo({ campos: [TEXTO('c_nome', 'Nome'), TEXTO('c_obs', 'Recado')] });
    await abrirTela(`/modulocriado?m=${id}`);
    await botao('Nova visita');
    await digitar('Nome', 'Ana');
    await digitar('Recado', 'oi');
    let v = (await servidor.defs.abrir(servidor.EU, id)).definicao.versao;
    ({ definicao: { versao: v } } = await servidor.defs.alterar(servidor.EU, { operation_id: 'rep-1', id, versao: v, alteracoes: [{ op: 'remover_campo', campo: 'c_obs' }] }));
    ({ definicao: { versao: v } } = await servidor.defs.publicar(servidor.EU, { operation_id: 'rep-2', id, versao: v, para: 'teste' }));
    await servidor.defs.publicar(servidor.EU, { operation_id: 'rep-3', id, versao: v, para: 'todos' });
    await act(async () => { await clienteAberto.invalidateQueries(); });
    await waitFor(() => expect(screen.queryByLabelText('Recado', { exact: false, selector: 'input' })).toBeNull());
    expect(screen.getByTestId('uso-campos-que-sairam')).toHaveTextContent('O campo Recado não existe mais.');
    await enviar();
    await waitFor(() => expect(gravados()).toHaveLength(1));
    expect(alertas()).toEqual([]);
  });
  it('número negativo com vírgula é aceito onde o tipo aceita negativo', async () => {
    await modulo({ campos: [{ id: 'c_t', tipo: 'decimal', rotulo: 'Temperatura' }] });
    await abrirTela(`/modulocriado?m=${id}`);
    await botao('Nova visita');
    await digitar('Temperatura', '-3,5');
    await enviar();
    await waitFor(() => expect(gravados()[0]?.body.valores).toEqual({ c_t: '-3.5' }));
    expect(alertas()).toEqual([]);
  });
  it('cadastro grande, de marcar vários: a pesquisa alcança todos, e um toque põe ou tira', async () => {
    await modulo({ campos: [{ id: 'c_p', tipo: 'vinculo', alvo: 'produto', multiplo: true, rotulo: 'Produtos' }] });
    await abrirTela(`/modulocriado?m=${id}`);
    await botao('Nova visita');
    const c = await screen.findByTestId('uso-c_p');
    const pesquisar = async (texto) => { await clicar(c); const campo = await screen.findByPlaceholderText(/Pesquisar/); await act(async () => { fireEvent.change(campo, { target: { value: texto } }); }); };
    await pesquisar('Produto 255');
    await clicar(await screen.findByRole('option', { name: /Produto 255/ }));
    await pesquisar('Produto 001');
    await clicar(await screen.findByRole('option', { name: /Produto 001/ }));
    expect(screen.getByTestId('uso-c_p')).toHaveTextContent('Produto 255, Produto 001');
    await clicar(screen.getByTestId('uso-c_p'));
    await clicar(await screen.findByRole('option', { name: /Produto 255.*Escolhido/ }));
    await enviar();
    await waitFor(() => expect(gravados()[0]?.body.valores).toEqual({ c_p: [{ id: 'p1', rotulo: 'Produto 001' }] }));
  });
  it('hora com padrão "agora" começa com a hora da fazenda', async () => {
    await modulo({ campos: [TEXTO('c_nome', 'Nome'), { id: 'c_h', tipo: 'hora', rotulo: 'Chegada', padrao: 'agora' }] });
    vi.useFakeTimers({ now: new Date('2026-11-16T13:05:00.000Z'), toFake: ['Date'] });
    try {
      await abrirTela(`/modulocriado?m=${id}`);
      await botao('Nova visita');
      await digitar('Nome', 'Ana');
      await enviar();
      await waitFor(() => expect(gravados()).toHaveLength(1));
    } finally { vi.useRealTimers(); }
    // Em Cuiabá, quatro horas a menos.
    expect(gravados()[0].body.valores.c_h).toBe('09:05');
  });
});

describe('idioma', () => {
  it('o aviso de campo obrigatório sai no idioma da pessoa', async () => {
    await modulo({ campos: [TEXTO('c_nome', 'Name', { obrigatorio: true })] });
    const { assumirIdioma } = await import('@/lib/i18n/estado');
    assumirIdioma('en-US', { studio: { falhaObrigatorio: '{{campo}} is required' } });
    await abrirTela(`/modulocriado?m=${id}`);
    await clicar((await screen.findAllByRole('button', { name: /visita$/i }))[0]);
    await enviar();
    expect((await screen.findAllByRole('alert')).map((x) => x.textContent)).toEqual(['Name is required']);
    assumirIdioma('pt-BR', null);
  });
});

describe('lista e busca', () => {
  const buscar = async (texto) => {
    await botao('Abrir pesquisa');
    const i = screen.getByRole('search').querySelector('input');
    await act(async () => { fireEvent.focus(i); fireEvent.change(i, { target: { value: texto } }); });
    return i;
  };
  /** Fora do `act`: com o laço de hoje, ele nunca terminaria. */
  const escolherSugestao = async (texto, nome) => {
    const abas = await buscar(texto);
    expect(abas).toBeInTheDocument();
    const sugestao = await screen.findByRole('option', { name: nome });
    globalThis.IS_REACT_ACT_ENVIRONMENT = false;
    try {
      sugestao.click();
      await new Promise((r) => { setTimeout(r, 1500); });
      const antes = desenhos;
      await new Promise((r) => { setTimeout(r, 1000); });
      const linhas = [...document.querySelectorAll('tbody tr')].map((x) => x.textContent).filter((x) => /Serraria|Cerâmica/.test(x)).length;
      return { desenhosParado: desenhos - antes, linhas };
    } finally { cleanup(); globalThis.IS_REACT_ACT_ENVIRONMENT = true; }
  };
  it('depois de tocar numa sugestão da busca, a tela para de se redesenhar', async () => {
    await lancar({}); await lancar({ c_destino: 'Cerâmica' });
    await abrirTela();
    await linhaDe('Serraria Central');
    expect((await escolherSugestao('serraria', /Serraria Central/)).desenhosParado).toBeLessThan(5);
  });
  it('tocar numa sugestão da busca mostra aquele registro', async () => {
    await lancar({}); await lancar({ c_destino: 'Cerâmica' });
    await abrirTela();
    await linhaDe('Serraria Central');
    expect((await escolherSugestao('serraria', /Serraria Central/)).linhas).toBe(1);
  });
  it('o que a busca sugere, o Enter também acha: num módulo sem campo marcado para busca, e só os marcados quando há', async () => {
    const enter = async (i) => { await act(async () => { fireEvent.keyDown(i, { key: 'Enter' }); }); await pausa(300); };
    const naLista = (texto) => screen.queryAllByText(texto).some((x) => x.closest('tr'));
    // A espécie não está marcada para busca neste modelo: não é sugerida, e o Enter não a promete.
    await lancar({});
    await abrirTela();
    await linhaDe('Serraria Central');
    await enter(await buscar('eucalipto'));
    expect(screen.queryAllByRole('option')).toHaveLength(0);
    expect(naLista('Serraria Central')).toBe(false);
    cleanup();
    await modulo({ campos: [TEXTO('c_nome', 'Nome'), TEXTO('c_obs', 'Recado')] });
    await gravar({ c_nome: 'João', c_obs: 'chegou bem' }); await gravar({ c_nome: 'Beto', c_obs: 'faltou' });
    await abrirTela(`/modulocriado?m=${id}`);
    await linhaDe('João');
    const i = await buscar('bem joao');
    expect(await screen.findAllByRole('option')).toHaveLength(1);
    await enter(i);
    expect([naLista('João'), naLista('Beto')]).toEqual([true, false]);
  });
  it('sem ordem escolhida, o mais novo vem primeiro', async () => {
    await modulo({ campos: [TEXTO('c_nome', 'Nome')] });
    for (const c_nome of ['Zeca', 'Ana', 'Beto']) await gravar({ c_nome });
    await abrirTela(`/modulocriado?m=${id}`);
    await linhaDe('Zeca');
    expect([...document.querySelectorAll('tbody tr')].map((x) => /Zeca|Ana|Beto/.exec(x.textContent)?.[0]).filter(Boolean)).toEqual(['Beto', 'Ana', 'Zeca']);
  });
});
