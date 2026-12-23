/**
 * Segunda volta de revisão do uso dos módulos criados no MAK Studio: o que se perdia, ou aparecia errado, ao usar com e sem internet.
 * Página, motor Base1, cópia, fila e porta reais, com o serviço real do Studio por trás (armazém em memória). Mocks só da borda. Dados inventados.
 */
import 'fake-indexeddb/auto';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { criarServidorDoStudio } from '../apoio/servidorDoStudio.js';

const estado = vi.hoisted(() => ({ rede: true, largura: 1280, conta: 'cli-1' }));
vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: estado.conta, user: { id: 'u1', nome: 'Dono' } }) }));
// A chave do servidor vem do usuário da sessão guardado no aparelho, não do AuthContext.
vi.mock('@/services/sessionService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), getCachedUser: () => ({ id: 'u1', login: 'dono', mak_studio: true, administrador_fazenda: true }) }));
vi.mock('@/services/empresaService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), listEmpresas: async () => [{ id: 'emp-1', apelido: 'Demonstração', fuso_horario: 'America/Cuiaba' }] }));

// A foto demora a ficar pronta no celular: aqui, quem diz quando é o teste.
const foto = vi.hoisted(() => /** @type {{ pronta: null|(() => void), demora: boolean }} */ ({ pronta: null, demora: false }));
vi.mock('@/lib/imagens/reduzirFoto', () => ({ reduzirFoto: (f) => (foto.demora ? new Promise((r) => { foto.pronta = () => r(f); }) : Promise.resolve(f)) }));

const cadastros = { produto: { p1: { id: 'p1', rotulo: 'Produto 001', ativo: true, dados: { unidade: 'KG' }, listas: {} } } };
let servidor; let backend; let id; let motor; let n = 0;

beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear(); window.sessionStorage.clear();
  foto.pronta = null; foto.demora = false;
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
  motor = await import('@/lib/offline/sincronizacao/motorDeSincronizacao');
  motor.configurarMotorDeSincronizacao({ porta: (await import('@/lib/offline/sincronizacao/filaDeEnvio')).criarFilaEmMemoria(), online: () => estado.rede, sorteio: () => 0 });
  motor.definirSessaoDaFila({ cliente_id: estado.conta, usuario_id: 'u1' });
  servidor = criarServidorDoStudio({ cadastros });
  backend = instalarBackendFake(async (req) => { if (!estado.rede) throw new TypeError('Failed to fetch'); return (await servidor.responder(req)) ?? undefined; });
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const clicar = (el) => act(async () => { fireEvent.click(el); });
const abrirTela = async () => {
  const { default: ModuloCriado } = await import('@/pages/ModuloCriado');
  const { default: ConfirmacaoHost } = await import('@/components/common/MaikeAvisosHost');
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, networkMode: 'always' } } });
  await act(async () => { render(<MemoryRouter initialEntries={[`/modulocriado?m=${id}`]}><QueryClientProvider client={cliente}><ModuloCriado /><ConfirmacaoHost /></QueryClientProvider></MemoryRouter>); });
};
const cairInternet = () => act(async () => { estado.rede = false; window.dispatchEvent(new Event('offline')); });
const gravados = () => backend.chamadas.filter((c) => c.method === 'POST' && c.path === '/studio/registros');
const linhaDe = async (texto) => (await screen.findByText(texto)).closest('tr');
const abrirLinha = async (texto) => { const linha = await linhaDe(texto); await act(async () => { fireEvent.doubleClick(linha); }); };
const digitar = (rotulo, valor) => act(async () => { const c = screen.getByLabelText(rotulo, { exact: false, selector: 'input' }); fireEvent.focus(c); fireEvent.change(c, { target: { value: valor } }); fireEvent.blur(c); });
const enviar = () => act(async () => { fireEvent.submit(screen.getByTestId('uso-formulario')); });

const QUEM = { empresa_id: 'emp-1', ambiente: 'real', hoje: '2026-11-16', usuario: { id: 'u1', rotulo: 'Dono' } };
/** Publica para todos um módulo escrito aqui. */
const modulo = async (o) => { [id] = await servidor.semear({ pecas: [{ chave: 'm', documento: { formato: 1, tipo: 'modulo', nome: 'Visita', nome_plural: 'Visitas', categoria: 'operacao', titulo: [], ...o } }], ate: 'todos', alterado_em: '2026-11-16T12:00:00.000Z' }); return id; };
const gravar = (valores) => servidor.registros.executar(servidor.EU, { operation_id: `c-${(n += 1)}`, acao: 'criar', modulo_id: id, versao_definicao: 1, empresa_id: 'emp-1', ambiente: 'real', registro_id: crypto.randomUUID(), valores });
const botao = async (nome) => clicar((await screen.findAllByRole('button', { name: nome }))[0]);
const pausa = (ms) => act(async () => { await new Promise((r) => { setTimeout(r, ms); }); });
const TEXTO = (cid, rotulo, o = {}) => ({ id: cid, tipo: 'texto_curto', rotulo, ...o });

const editar = () => botao(/^(Editar|Alterar)/);
const campo = (rotulo) => screen.getByLabelText(rotulo, { exact: false, selector: 'input' });
/** Fechou a edição e a lista foi relida. */
const salvou = async () => { await waitFor(() => expect(campo('Nome').readOnly).toBe(true)); await pausa(400); };
const VISITA = { campos: [TEXTO('c_nome', 'Nome', { obrigatorio: true }), TEXTO('c_obs', 'Recado')], titulo: ['c_nome'], telas: { listagem: { colunas: [{ campo: 'c_nome' }, { campo: 'c_obs' }] } } };
const noServidor = async () => (await servidor.registros.listar(servidor.EU, { modulo_id: id, empresa_id: 'emp-1', ambiente: 'real' })).registros;
const voltarInternet = () => act(async () => { estado.rede = true; window.dispatchEvent(new Event('online')); await motor.sincronizar(); });
/** O aparelho guarda só os últimos 90 dias: a cópia não traz este registro, e o servidor traz. */
const foraDaCopia = () => { backend = instalarBackendFake(async (req) => { if (!estado.rede) throw new TypeError('Failed to fetch'); if (req.path.startsWith('/studio/aparelho/')) return { status: 200, body: [] }; return (await servidor.responder(req)) ?? undefined; }); };

describe('mudar sem internet', () => {
  it('um registro antigo, fora do que o aparelho guarda, continua inteiro na tela e se corrige de novo', async () => {
    await modulo(VISITA);
    await gravar({ c_nome: 'Ana', c_obs: 'Primeiro' });
    foraDaCopia();
    await abrirTela();
    await abrirLinha('Ana');
    await cairInternet();
    await editar();
    await digitar('Recado', 'Segundo');
    await enviar();
    await salvou();
    expect(campo('Recado')).toHaveValue('Segundo');
    expect(campo('Nome')).toHaveValue('Ana');
    await editar();
    await digitar('Recado', 'Terceiro');
    await enviar();
    await salvou();
    expect(campo('Recado')).toHaveValue('Terceiro');
    await voltarInternet();
    await waitFor(async () => expect((await noServidor()).map((r) => r.valores)).toEqual([{ c_nome: 'Ana', c_obs: 'Terceiro' }]));
  });
  it('com uma busca feita, o registro que deixa de casar com ela mostra o que acabou de ser salvo', async () => {
    await modulo({ ...VISITA, offline: { dados: { recorte: 'empresa', dias: null } } });
    await gravar({ c_nome: 'Ana', c_obs: 'Primeiro' });
    await abrirTela();
    await linhaDe('Ana');
    await botao('Abrir pesquisa');
    const busca = screen.getByRole('search').querySelector('input');
    await act(async () => { fireEvent.change(busca, { target: { value: 'ana' } }); });
    await act(async () => { fireEvent.keyDown(busca, { key: 'Enter' }); });
    await abrirLinha('Ana');
    await cairInternet();
    await editar();
    await digitar('Nome', 'Bia');
    await enviar();
    await salvou();
    expect(campo('Nome')).toHaveValue('Bia');
    await voltarInternet();
    await waitFor(async () => expect((await noServidor())[0].valores.c_nome).toBe('Bia'));
  });
});

describe('aprovar com uma mudança minha parada', () => {
  it('não joga fora o que foi digitado: diz onde resolver, e nada sobe', async () => {
    await modulo({ ...VISITA, fluxo: { confirmacao: true, aprovacao: { quando: { campo: 'c_nome', op: 'nao_vazio' } } } });
    const { registro } = await gravar({ c_nome: 'Ana', c_obs: 'Primeiro' });
    await abrirTela();
    await abrirLinha('Ana');
    await cairInternet();
    await editar();
    await digitar('Recado', 'Segundo');
    await enviar();
    await salvou();
    await servidor.registros.executar(servidor.EU, { operation_id: 'de-outro', acao: 'confirmar', modulo_id: id, versao_definicao: 1, empresa_id: 'emp-1', ambiente: 'real', registro_id: registro.id, versao_registro: 1 });
    await voltarInternet();
    await pausa(400);
    const antes = gravados().length;
    const aprovar = screen.queryAllByRole('button', { name: 'Aprovar' });
    expect(aprovar.length).toBeGreaterThan(0);
    await clicar(aprovar[0]);
    expect(await screen.findByText(/Resolva em Sincronização/)).toBeInTheDocument();
    expect(gravados()).toHaveLength(antes);
    expect((await noServidor())[0]).toMatchObject({ situacao: 'aguardando_aprovacao', valores: { c_obs: 'Primeiro' } });
    expect((await motor.resumoDaFila()).itens).toMatchObject([{ estado: 'atencao' }]);
  });
});

describe('salvar enquanto algo ainda chega', () => {
  const FOTO = { campos: [TEXTO('c_nome', 'Nome', { obrigatorio: true }), { id: 'c_foto', tipo: 'foto', rotulo: 'Foto', limite: 2 }, { id: 'c_onde', tipo: 'gps', rotulo: 'Onde' }], titulo: ['c_nome'] };
  const arquivo = (nome) => new File([new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3])], nome, { type: 'image/jpeg' });
  it('a foto que o celular ainda está preparando vai junto, em vez de sumir', async () => {
    await modulo(FOTO);
    await abrirTela();
    await botao('Nova visita');
    await digitar('Nome', 'Ana');
    foto.demora = true;
    await act(async () => { fireEvent.change(screen.getByTestId('uso-c_foto-arquivo'), { target: { files: [arquivo('a.jpg')] } }); });
    await enviar();
    await pausa(50);
    expect(gravados()).toHaveLength(0);
    await act(async () => { foto.pronta?.(); });
    await waitFor(() => expect(gravados()).toHaveLength(1));
    expect(gravados()[0].body.valores.c_foto).toHaveLength(1);
    expect(gravados()[0].body.arquivos).toHaveLength(1);
  });
  it('a posição que o celular ainda está marcando vai junto', async () => {
    let marcou;
    Object.defineProperty(window.navigator, 'geolocation', { configurable: true, value: { getCurrentPosition: (ok) => { marcou = ok; } } });
    await modulo(FOTO);
    await abrirTela();
    await botao('Nova visita');
    await digitar('Nome', 'Ana');
    await clicar(screen.getByTestId('uso-c_onde'));
    await enviar();
    await pausa(50);
    expect(gravados()).toHaveLength(0);
    await act(async () => { marcou({ coords: { latitude: -15.6, longitude: -56.1, accuracy: 6 }, timestamp: 1790000000000 }); });
    await waitFor(() => expect(gravados()).toHaveLength(1));
    expect(gravados()[0].body.valores.c_onde).toMatchObject({ lat: -15.6, lng: -56.1 });
  });
  it('fotos escolhidas além do limite: a tela diz que não entraram', async () => {
    await modulo(FOTO);
    await abrirTela();
    await botao('Nova visita');
    await act(async () => { fireEvent.change(screen.getByTestId('uso-c_foto-arquivo'), { target: { files: [arquivo('a.jpg'), arquivo('b.jpg'), arquivo('c.jpg')] } }); });
    expect(await screen.findByText('Foto aceita até 2 fotos.')).toBeInTheDocument();
  });
});

describe('ordem da lista', () => {
  const nomes = () => screen.getAllByText(/^(Ana|Bia|Caio)$/).map((x) => x.textContent);
  for (const [tipo, valores] of [['data', ['2026-11-20', null, '2026-11-18']], ['decimal', ['5', null, '-3']]]) {
    it(`do menor para o maior, quem está sem preencher fica no fim, como no servidor (${tipo})`, async () => {
      await modulo({ campos: [TEXTO('c_nome', 'Nome'), { id: 'c_v', tipo, rotulo: 'Valor', filtro: true }], titulo: ['c_nome'], telas: { listagem: { colunas: [{ campo: 'c_nome' }, { campo: 'c_v' }], ordem: { campo: 'c_v', direcao: 'asc' } } } });
      for (const [i, n2] of ['Ana', 'Bia', 'Caio'].entries()) await gravar({ c_nome: n2, ...(valores[i] === null ? {} : { c_v: valores[i] }) });
      await abrirTela();
      await screen.findByText('Bia');
      expect(nomes()).toEqual(['Caio', 'Ana', 'Bia']);
    });
  }
});

describe('imprimir a lista', () => {
  it('sai como a lista está: só as linhas filtradas e as colunas que a pessoa deixou à vista', async () => {
    window.print = vi.fn();
    await modulo({ ...VISITA, campos: [...VISITA.campos, { id: 'c_tipo', tipo: 'lista', rotulo: 'Tipo', filtro: true, opcoes: [{ id: 'o_a', rotulo: 'Urgente' }, { id: 'o_b', rotulo: 'Comum' }] }], telas: { listagem: { filtros_rapidos: ['c_tipo'], colunas: [{ campo: 'c_nome' }, { campo: 'c_obs' }, { campo: 'c_tipo' }] } } });
    await gravar({ c_nome: 'Ana', c_obs: 'Um', c_tipo: 'o_a' }); await gravar({ c_nome: 'Bia', c_obs: 'Dois', c_tipo: 'o_b' });
    const { chaveDasColunas } = await import('@/domain/makStudio/lista');
    const { listaDoModulo } = await import('../../compartilhado/makStudio/tela.js');
    const { persistCadastroBase1ColumnPrefs } = await import('@/lib/cadastroBase1ColumnPrefs');
    const [d] = await servidor.defs.disponiveis(servidor.EU, { empresa_id: 'emp-1', ambiente: 'real' });
    persistCadastroBase1ColumnPrefs(chaveDasColunas(id, listaDoModulo(d.documento, d.grupos)), { columnWidths: {}, colunasOrdem: ['c_tipo', 'c_nome', 'c_obs', '_situacao'], colunasVisiveis: ['c_tipo', 'c_nome'], frozenCount: 0, autoFitKeys: new Set() });
    await abrirTela();
    await linhaDe('Bia');
    await clicar(screen.getAllByRole('button', { name: /^Tipo/ })[0]);
    await clicar((await screen.findAllByText('Comum')).at(-1));
    const aplicar = screen.queryByRole('button', { name: /Aplicar/ });
    if (aplicar) await clicar(aplicar);
    await waitFor(() => expect(screen.queryByText('Ana')).toBeNull());
    await botao('Mais opções');
    await clicar(await screen.findByRole('menuitem', { name: /Imprimir/ }));
    const folha = await screen.findByTestId('relatorio-cadastro-folha');
    expect([...folha.querySelectorAll('tr')].map((l) => [...l.children].map((x) => x.textContent)).filter((l) => l.length > 1)).toEqual([['Tipo', 'Nome'], ['Comum', 'Bia']]);
  });
});

describe('começar pela coluna do quadro', () => {
  it('campo que uma condição ainda esconde não oferece o "+": o registro nasceria fora da coluna, sem aviso', async () => {
    const com = (o) => ({ ...VISITA, campos: [...VISITA.campos, { id: 'c_l', tipo: 'sim_nao', rotulo: 'Tem tipo', ...o }, { id: 'c_tipo', tipo: 'lista', rotulo: 'Tipo', visivel_se: { campo: 'c_l', op: 'igual', valor: true }, opcoes: [{ id: 'o_a', rotulo: 'Urgente' }, { id: 'o_b', rotulo: 'Comum' }] }] });
    const mais = async (o) => { await modulo(com(o)); await gravar({ c_nome: 'Ana', c_l: true, c_tipo: 'o_a' }); await abrirTela(); await linhaDe('Ana'); await clicar(await screen.findByRole('tab', { name: 'Quadro' })); return screen.queryByTestId('quadro-novo-o_b') !== null; };
    expect(await mais({})).toBe(false);
    cleanup();
    expect(await mais({ padrao: true })).toBe(true);
  });
});
