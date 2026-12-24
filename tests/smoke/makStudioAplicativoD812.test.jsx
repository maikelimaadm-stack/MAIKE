/**
 * D-PROD-812 — o aplicativo com cara própria: o início, montar pela tela, o menu, o ponto no mapa e o código lido. Páginas, cópia, fila e porta reais,
 * com o serviço real do Studio por trás (armazém em memória). Dados inventados.
 */
import 'fake-indexeddb/auto';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { irParaParte } from '../apoio/telasDoStudio.js';
import { criarServidorDoStudio } from '../apoio/servidorDoStudio.js';

const estado = vi.hoisted(() => ({ rede: true, largura: 1280, conta: 'cli-1', admin: true, plataforma: 'web', conexao: /** @type {string|undefined} */ (undefined) }));
vi.mock('@/lib/nativo/plataforma', () => ({ ehAppNativo: () => false, ehIos: () => estado.plataforma === 'ios', ehAndroid: () => estado.plataforma === 'android' }));
vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: estado.conta, user: { id: 'u1', nome: 'Dono' } }) }));
// A chave do servidor vem do usuário da sessão guardado no aparelho, não do AuthContext.
vi.mock('@/services/sessionService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), getCachedUser: () => ({ id: 'u1', login: 'dono', mak_studio: true, administrador_fazenda: estado.admin }), permissaoEfetivaGuardada: () => null }));
vi.mock('@/services/empresaService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), listEmpresas: async () => [{ id: 'emp-1', apelido: 'Demonstração', fuso_horario: 'America/Cuiaba' }] }));

const cadastros = {};
let servidor; let backend; let motor; let cliente; let n = 0;

beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear(); window.sessionStorage.clear();
  estado.rede = true; estado.largura = 1280; estado.admin = true; estado.plataforma = 'web'; estado.conexao = undefined;
  Object.defineProperty(window.navigator, 'connection', { configurable: true, get: () => (estado.conexao ? { type: estado.conexao } : undefined) }); estado.conta = `cli-${Math.random().toString(36).slice(2, 9)}`;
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
  servidor = criarServidorDoStudio({ cadastros, agora: new Date().toISOString() });
  backend = instalarBackendFake(async (req) => { if (!estado.rede) throw new TypeError('Failed to fetch'); return (await servidor.responder(req)) ?? undefined; });
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const clicar = (el) => act(async () => { fireEvent.click(el); });
const Endereco = () => { const ir = useNavigate(); const l = useLocation(); return <><output data-testid="endereco">{`${l.pathname}${l.search}`}</output><button type="button" data-testid="voltar-do-aparelho" onClick={() => ir(-1)} /></>; };
const Rota = ({ uso: Uso, studio: Studio }) => { const { pathname } = useLocation(); return pathname.startsWith('/makstudio') ? <Studio /> : pathname.startsWith('/modulocriado') ? <Uso /> : <div>outra tela</div>; };
const abrir = async (endereco) => {
  const [{ default: Uso }, { default: Studio }, { default: ConfirmacaoHost }] = await Promise.all([import('@/pages/ModuloCriado'), import('@/pages/MakStudio'), import('@/components/common/MaikeAvisosHost')]);
  cliente = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, networkMode: 'always' } } });
  await act(async () => { render(<MemoryRouter initialEntries={[endereco]}><QueryClientProvider client={cliente}><Rota uso={Uso} studio={Studio} /><Endereco /><ConfirmacaoHost /></QueryClientProvider></MemoryRouter>); });
};
const endereco = () => screen.getByTestId('endereco').textContent;
const texto = (testId) => screen.getByTestId(testId).textContent;
const cair = () => act(async () => { estado.rede = false; window.dispatchEvent(new Event('offline')); });
const op = () => `d801-${(n += 1)}-operacao`;
const lido = async (id) => (await servidor.defs.abrir(servidor.EU, id)).definicao;
const modulo = (nome, plural, mais = {}) => ({
  formato: 1, tipo: 'modulo', nome, nome_plural: plural, titulo: ['c_nome'],
  campos: [{ id: 'c_nome', tipo: 'texto_curto', rotulo: 'Nome', obrigatorio: true }, { id: 'c_peso', tipo: 'inteiro', rotulo: 'Peso', filtro: true }],
  telas: { listagem: { colunas: [{ campo: 'c_nome' }, { campo: 'c_peso' }], totais: ['c_peso'] } }, fluxo: { confirmacao: true, aprovacao: { sempre: true } }, ...mais,
});
const publicar = async (documento, ate = 'todos') => (await servidor.semear({ pecas: [{ chave: 'm', documento }], ate, alterado_em: '2026-11-16T12:00:00.000Z' }))[0];
const aplicativo = (itens, mais = {}) => ({ formato: 1, tipo: 'aplicativo', nome: 'Trabalho no campo', descricao: 'Para a equipe', icone: 'patrimonio', itens, acoes_rapidas: [{ id: 'q_nova', item: itens[0].id, acao: 'novo' }], plataformas: ['web', 'android'], funcionamento: 'hibrido', ...mais });
const gravar = async (modulo_id, valores, acoes = []) => {
  const registro_id = crypto.randomUUID();
  const comum = { modulo_id, versao_definicao: 1, empresa_id: 'emp-1', ambiente: 'real', registro_id };
  await servidor.registros.executar(servidor.EU, { ...comum, operation_id: op(), acao: 'criar', valores });
  for (const [i, acao] of acoes.entries()) await servidor.registros.executar(servidor.EU, { ...comum, operation_id: op(), acao, versao_registro: i + 1 });
  return registro_id;
};
/** Duas saídas hoje (uma espera aprovação), nenhuma visita, e o Mapa. */
const montar = async (mais = {}, doModulo = {}) => {
  const saidas = await publicar(modulo('Saída de madeira', 'Saídas de madeira', doModulo));
  const visitas = await publicar(modulo('Visita', 'Visitas'));
  const app = await publicar(aplicativo([{ id: 'a_saidas', modulo: saidas }, { id: 'a_visitas', modulo: visitas }, { id: 'a_mapa', tela: 'MapaGeral' }], mais));
  await gravar(saidas, { c_nome: 'Ana', c_peso: '10' }, ['confirmar']);
  await gravar(saidas, { c_nome: 'Bia', c_peso: '5' });
  return { saidas, visitas, app };
};
const lancar = async (nome) => {
  const campo = await screen.findByLabelText('Nome', { exact: false, selector: 'input' });
  await act(async () => { fireEvent.change(campo, { target: { value: nome } }); });
  await act(async () => { fireEvent.submit(screen.getByTestId('uso-formulario')); });
};

describe('o início do aplicativo', () => {
  it('mostra os itens, o que espera aprovação, os números do dia e o atalho que já abre o lançamento', async () => {
    const { saidas, app } = await montar();
    await abrir(`/modulocriado?a=${app}`);
    expect(await screen.findByRole('heading', { name: 'Trabalho no campo' })).toBeInTheDocument();
    await waitFor(() => expect(texto('inicio-item-a_saidas')).toBe('Saídas de madeira1 espera aprovação'));
    expect(texto('inicio-item-a_visitas')).toBe('VisitasNada pendente');
    expect(texto('inicio-item-a_mapa')).toBe('Mapa Geral');
    expect(texto('inicio-hoje')).toContain('2 saídas · Peso: 15');
    expect(texto('inicio-hoje')).not.toContain('Visitas');
    expect(texto('uso-envio')).toBe('Tudo enviado.');
    await clicar(screen.getByRole('button', { name: 'Nova saída' }));
    expect(await screen.findByTestId('uso-formulario')).toBeInTheDocument();
    expect(endereco()).toBe(`/modulocriado?m=${saidas}&a=${app}`);
  });

  it('sem internet abre do aparelho, lança pelo atalho e diz o que falta subir; com sinal, sobe uma vez só', async () => {
    const { app } = await montar();
    await abrir(`/modulocriado?a=${app}`);
    await screen.findByText('Tudo enviado.');
    cleanup();
    await cair();
    await abrir(`/modulocriado?a=${app}`);
    await waitFor(() => expect(texto('uso-envio')).toBe('Sem internet. Tudo enviado.'));
    expect(texto('inicio-hoje')).toContain('2 saídas');
    await clicar(screen.getByRole('button', { name: 'Nova saída' }));
    await lancar('Caio');
    cleanup();
    await abrir(`/modulocriado?a=${app}`);
    await waitFor(() => expect(texto('inicio-item-a_saidas')).toBe('Saídas de madeira1 a enviar · 1 espera aprovação'));
    expect(texto('uso-envio')).toBe('Sem internet. 1 registro sobe quando o sinal voltar.');
    expect(texto('inicio-hoje')).toContain('3 saídas');
    await act(async () => { estado.rede = true; window.dispatchEvent(new Event('online')); await motor.sincronizar(); });
    await waitFor(() => expect(texto('uso-envio')).toBe('Tudo enviado.'), { timeout: 5000 });
    expect(backend.chamadas.filter((c) => c.method === 'POST' && c.path === '/studio/registros' && c.body?.valores?.c_nome === 'Caio')).toHaveLength(1);
  });

  it('só quem tem acesso: sem permissão, a tela do sistema e o atalho de lançar não aparecem', async () => {
    const { app } = await montar({ acoes_rapidas: [{ id: 'q_nova', item: 'a_saidas', acao: 'novo' }, { id: 'q_mapa', item: 'a_mapa', acao: 'abrir' }] });
    estado.admin = false;
    servidor.EU.acoesDoModulo = () => ['visualizar'];
    try {
      await abrir(`/modulocriado?a=${app}`);
      await screen.findByTestId('inicio-item-a_saidas');
      expect(screen.queryByTestId('inicio-item-a_mapa')).toBeNull();
      expect(screen.queryAllByTestId(/^inicio-atalho-/)).toEqual([]);
    } finally { servidor.EU.acoesDoModulo = () => ['visualizar', 'novo', 'editar', 'excluir', 'confirmar', 'cancelar', 'aprovar']; }
  });

  it('em plataforma que não foi marcada, o endereço diz que não está disponível', async () => {
    const { app } = await montar();
    estado.plataforma = 'ios';
    await abrir(`/modulocriado?a=${app}`);
    expect(await screen.findByText('Este aplicativo não está disponível para você nesta fazenda ou neste aparelho.')).toBeInTheDocument();
  });

  it('com "Abre primeiro", a primeira vez vai direto ao módulo, e o Voltar traz o início', async () => {
    const { visitas, app } = await montar({ tela_inicial: 'a_visitas' });
    await abrir(`/modulocriado?a=${app}`);
    await waitFor(() => expect(endereco()).toBe(`/modulocriado?m=${visitas}&a=${app}`));
    await clicar(screen.getByTestId('voltar-do-aparelho'));
    expect(await screen.findByTestId('inicio-do-aplicativo')).toBeInTheDocument();
    expect(endereco()).toBe(`/modulocriado?a=${app}`);
  });

  it('o que só sobe quando a pessoa manda tem o botão no início e na lista do módulo', async () => {
    const { saidas, app } = await montar({}, { offline: { sincronizar: 'manual' } });
    await abrir(`/modulocriado?m=${saidas}&a=${app}&lancar=1`);
    await lancar('Caio');
    const { quandoSobe } = await import('@/domain/makStudio/aplicativoNaTela');
    expect([{ espera: 'pessoa' }, { espera: 'wifi' }, { fotos_depois: 1 }, {}].map(quandoSobe)).toEqual(['Sobe quando você tocar em Enviar agora.', 'Sobe quando o aparelho estiver no Wi-Fi.', 'Os arquivos sobem quando o aparelho estiver no Wi-Fi.', 'Sobe quando o sinal voltar.']);
    await waitFor(() => expect(texto('uso-envio')).toContain('1 registro espera você tocar em Enviar agora.'));
    cleanup();
    await abrir(`/modulocriado?a=${app}`);
    await waitFor(() => expect(texto('uso-envio')).toContain('1 registro espera você tocar em Enviar agora.'));
    await clicar(screen.getByTestId('uso-enviar-agora'));
    await waitFor(() => expect(texto('uso-envio')).toBe('Tudo enviado.'), { timeout: 5000 });
  });
});

describe('montar o aplicativo', () => {
  const daAba = async (id) => { await abrir(`/makstudio?definicao=${id}`); await irParaParte('Aplicativo'); };
  const parou = () => waitFor(() => expect(screen.getAllByRole('switch')[0]).toBeEnabled());
  const escolher = async (rotulo, opcao) => { await clicar(screen.getByRole('combobox', { name: rotulo })); await clicar(await screen.findByRole('option', { name: opcao })); await parou(); };
  const noMenu = async (de, item) => { await clicar(screen.getByRole('button', { name: `Opções de ${de}` })); await clicar(await screen.findByRole('menuitem', { name: item })); await parou(); };

  it('do módulo com aplicativo ao aplicativo de dois módulos: incluir, ordenar, atalho, ícone, nome, prévia e teste', async () => {
    const visitas = await publicar(modulo('Visita', 'Visitas'));
    const [saidas, app] = await servidor.semear({ pecas: [{ chave: 'm', documento: modulo('Saída', 'Saídas') }, { chave: 'a', documento: aplicativo([{ id: 'a_principal', modulo: 'modelo:m', rotulo: 'Saídas' }], { nome: 'Saída', tela_inicial: 'a_principal' }) }], ate: 'todos', alterado_em: '2026-11-16T12:00:00.000Z' });
    await daAba(saidas);
    expect(screen.queryByTestId('studio-previa-do-inicio')).toBeNull();
    expect(screen.getByText(/Com um item só, quem usa abre direto o módulo/)).toBeInTheDocument();
    await escolher('Incluir módulo ou tela', 'Visita');
    // Com dois módulos, o aplicativo tem a própria linha: quem montava vai junto.
    await waitFor(() => expect(endereco()).toBe(`/makstudio?definicao=${app}`));
    expect(await screen.findByTestId('studio-previa-do-inicio')).toHaveTextContent('Visita');
    expect((await lido(app)).rascunho).toMatchObject({ itens: [{ id: 'a_principal' }, { modulo: visitas }] });
    expect((await lido(app)).rascunho).not.toHaveProperty('tela_inicial');
    await escolher('Incluir módulo ou tela', 'Mapa Geral');
    await noMenu('Mapa Geral', 'Subir');
    await noMenu('Visita', 'Subir');
    expect(within(screen.getByTestId('studio-aplicativo-itens')).getAllByTestId(/^studio-item-/).map((x) => x.querySelector('b').textContent)).toEqual(['Saídas', 'Visita', 'Mapa Geral']);
    await clicar(screen.getByRole('switch', { name: 'Lançar em Visita' })); await parou();
    await escolher('Ícone', 'Patrimônio e Frota');
    await escolher('Abre primeiro', 'Visita');
    await act(async () => { const c = screen.getByTestId('studio-aplicativo-nome'); fireEvent.change(c, { target: { value: 'Dia a dia' } }); fireEvent.blur(c); });
    await waitFor(async () => expect((await lido(app)).rascunho).toMatchObject({ nome: 'Dia a dia', icone: 'patrimonio', acoes_rapidas: [{ item: 'a_principal', acao: 'novo' }, { acao: 'novo' }] }));
    await clicar(screen.getByRole('switch', { name: 'Fotos e documentos só no Wi-Fi' })); await parou();
    await escolher('Quando enviar', 'Só quando a pessoa tocar em Enviar agora');
    expect((await lido(app)).rascunho.offline).toEqual({ arquivos_so_wifi: true, sincronizar: 'manual' });
    await clicar(screen.getByTestId('studio-testar'));
    await waitFor(() => expect(endereco()).toContain(`a=${app}&teste=1`));
  });

  it('retirar até sobrar um módulo volta para a linha dele', async () => {
    const { saidas, visitas } = await montar();
    const app = await publicar(aplicativo([{ id: 'a_v', modulo: visitas }, { id: 'a_s', modulo: saidas }]), 'teste');
    await abrir(`/makstudio?definicao=${app}`);
    await screen.findByTestId('studio-aplicativo-itens');
    await clicar(screen.getByRole('button', { name: 'Opções de Saída de madeira' }));
    await clicar(await screen.findByRole('menuitem', { name: 'Retirar' }));
    await waitFor(() => expect(endereco()).toBe(`/makstudio?definicao=${visitas}`));
  });

  it('o que fica no aparelho: quem, por quantos dias, e as fotos só no Wi-Fi', async () => {
    const id = await publicar(modulo('Visita', 'Visitas'));
    await daAba(id);
    await escolher('O que fica no aparelho', 'Só os que a pessoa lançou');
    await escolher('Por quanto tempo', 'Últimos 7 dias');
    await clicar(screen.getByRole('switch', { name: 'Fotos e documentos só no Wi-Fi' })); await parou();
    expect((await lido(id)).rascunho.offline).toEqual({ dados: { recorte: 'usuario', dias: 7 }, arquivos_so_wifi: true });
    await escolher('Por quanto tempo', 'Sem limite de dias');
    expect((await lido(id)).rascunho.offline.dados).toEqual({ recorte: 'usuario', dias: null });
  });
});

describe('o menu', () => {
  it('o aplicativo entra com mais de um item ou atalho, na plataforma marcada, em grupo separado dos módulos', async () => {
    const { noMenu } = await import('@/domain/makStudio/aplicativoNoMenu');
    const { DEFAULT_MENU, comModulosCriados, urlDoCriado } = await import('@/lib/menuConfig');
    const m = { id: 'd1', tipo: 'modulo', documento: { nome: 'Saída' } };
    const app = (id, itens, atalhos, plataformas = ['web']) => ({ id, tipo: 'aplicativo', documento: { nome: 'Saída', itens, acoes_rapidas: atalhos, plataformas } });
    const todos = [m, app('um', [1], [1]), app('dois', [1, 2], []), app('atalhos', [1], [1, 2]), app('celular', [1, 2], [], ['android']), { id: 'x', tipo: 'extensao', documento: {} }];
    expect(noMenu(todos, 'web').map((d) => d.id)).toEqual(['d1', 'dois', 'atalhos']);
    expect(noMenu(todos, 'android').map((d) => d.id)).toEqual(['d1', 'celular']);
    const grupo = comModulosCriados(DEFAULT_MENU, noMenu(todos, 'web')).find((x) => x.id === 'modulos-criados');
    expect(grupo.submenu.map((x) => [x.secao, x.url])).toEqual([['Aplicativos', 'ModuloCriado?a=dois'], ['Aplicativos', 'ModuloCriado?a=atalhos'], ['Módulos', 'ModuloCriado?m=d1']]);
    expect(comModulosCriados(DEFAULT_MENU, [m]).find((x) => x.id === 'modulos-criados').submenu[0]).not.toHaveProperty('secao');
    expect(['m=d1&a=dois', 'a=dois', ''].map((q) => urlDoCriado(new URLSearchParams(q)))).toEqual(['ModuloCriado?m=d1', 'ModuloCriado?a=dois', null]);
  });
});

describe('ponto no mapa e código lido', () => {
  const comPonto = () => publicar(modulo('Visita', 'Visitas', { campos: [{ id: 'c_nome', tipo: 'texto_curto', rotulo: 'Nome', obrigatorio: true }, { id: 'c_ponto', tipo: 'ponto_geografico', rotulo: 'Porteira' }, { id: 'c_codigo', tipo: 'codigo_lido', rotulo: 'Etiqueta' }], telas: {} }));
  const digitar = (testId, v) => act(async () => { const c = screen.getByTestId(testId); fireEvent.change(c, { target: { value: v } }); fireEvent.blur(c); });
  it('a coordenada se digita ou vem do aparelho, abre no mapa, e a pela metade é recusada', async () => {
    const id = await comPonto();
    Object.defineProperty(window.navigator, 'geolocation', { configurable: true, value: { getCurrentPosition: (certo) => certo({ coords: { latitude: -10.5, longitude: -50.25, accuracy: 6 }, timestamp: Date.now() }) } });
    await abrir(`/modulocriado?m=${id}&lancar=1`);
    await screen.findByTestId('uso-c_ponto');
    await digitar('uso-c_ponto', '-15,601');
    await act(async () => { fireEvent.change(screen.getByLabelText('Nome', { exact: false, selector: 'input' }), { target: { value: 'Ana' } }); });
    await act(async () => { fireEvent.submit(screen.getByTestId('uso-formulario')); });
    await waitFor(() => expect(screen.getAllByRole('alert').map((x) => x.textContent).join(' ')).toMatch(/posição|Porteira/i));
    await digitar('uso-c_ponto', '-15,601; -56,097');
    expect(screen.getByTestId('uso-c_ponto')).toHaveValue('-15.601, -56.097');
    expect(screen.getByTestId('uso-c_ponto-mapa')).toHaveAttribute('href', 'https://www.google.com/maps/search/?api=1&query=-15.601,-56.097');
    await clicar(screen.getByTestId('uso-c_ponto-marcar'));
    expect(screen.getByTestId('uso-c_ponto')).toHaveValue('-10.5, -50.25');
    await digitar('uso-c_codigo', 'https://exemplo.com/A1');
    await act(async () => { fireEvent.submit(screen.getByTestId('uso-formulario')); });
    await waitFor(async () => expect((await servidor.registros.listar(servidor.EU, { modulo_id: id, empresa_id: 'emp-1', ambiente: 'real' })).registros).toMatchObject([{ valores: { c_ponto: { lat: -10.5, lng: -50.25, precisao_m: 6 }, c_codigo: 'https://exemplo.com/A1' } }]));
  });
  it('com leitor no navegador, a câmera preenche o código; sem ele, só se digita', async () => {
    const id = await comPonto();
    await abrir(`/modulocriado?m=${id}&lancar=1`);
    await screen.findByTestId('uso-c_codigo');
    expect(screen.queryByTestId('uso-c_codigo-ler')).toBeNull();
    cleanup();
    let achados = [];
    vi.stubGlobal('BarcodeDetector', class { detect() { return Promise.resolve(achados); } });
    vi.stubGlobal('createImageBitmap', async () => ({}));
    await abrir(`/modulocriado?m=${id}&lancar=1`);
    const tirar = () => act(async () => { fireEvent.change(screen.getByTestId('uso-c_codigo-foto'), { target: { files: [new File(['x'], 'c.jpg', { type: 'image/jpeg' })] } }); });
    await screen.findByTestId('uso-c_codigo-ler');
    await tirar();
    expect((await screen.findAllByText('O código não foi lido')).length).toBeGreaterThan(0);
    achados = [{ rawValue: ' 7891000\n100103 ' }];
    await tirar();
    await waitFor(() => expect(screen.getByTestId('uso-c_codigo')).toHaveValue('7891000 100103'));
  });
  it('lê a coordenada do jeito que se escreve, e abre o aplicativo de mapas de cada aparelho', async () => {
    const { enderecoNoMapa, lerCoordenada } = await import('@/domain/makStudio/ponto');
    const v = { lat: -15.601, lng: -56.097 };
    for (const x of ['-15.601,-56.097', '-15.601, -56.097', '−15,601 −56,097', '-15,601;-56,097']) expect([x, lerCoordenada(x)]).toEqual([x, v]);
    for (const x of ['15,60', '-15.601', '95, 10', '10, 190', 'aqui']) expect([x, lerCoordenada(x)]).toEqual([x, null]);
    expect(enderecoNoMapa(v, 'ios')).toBe('maps://?q=-15.601,-56.097');
    expect(enderecoNoMapa(v, 'android')).toBe('geo:-15.601,-56.097?q=-15.601,-56.097');
  });
});
