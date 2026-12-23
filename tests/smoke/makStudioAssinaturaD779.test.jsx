/** D-PROD-779 — o campo Assinatura: assinar com o dedo, gravar, ver de novo, limpar e assinar sem internet. Página, fila e porta reais. */
import 'fake-indexeddb/auto';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import * as S from '../../compartilhado/makStudio/index.js';
import { TIPOS_DA_EXTENSAO } from '../../compartilhado/makStudio/extensao.js';
import { CATALOGO_DO_MAIKE as catalogo } from '../../compartilhado/makStudio/hospedeiro/maike.js';
import { criarServidorDoStudio } from '../apoio/servidorDoStudio.js';

const estado = vi.hoisted(() => ({ rede: true, largura: 1280, conta: 'cli-1' }));
vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: estado.conta, user: { id: 'u1', nome: 'Dono' } }) }));
// A chave do servidor vem do usuário da sessão guardado no aparelho, não do AuthContext.
vi.mock('@/services/sessionService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), getCachedUser: () => ({ id: 'u1', login: 'dono', mak_studio: true, administrador_fazenda: true }) }));
vi.mock('@/services/empresaService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), listEmpresas: async () => [{ id: 'emp-1', apelido: 'Demonstração', fuso_horario: 'America/Cuiaba' }] }));

const cadastros = {
  usuario: { u2: { id: 'u2', rotulo: 'Maria Lima', ativo: true, dados: {}, listas: {} }, u1: { id: 'u1', rotulo: 'Dono', ativo: true, dados: {}, listas: {} } },
};
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(301, 9)]).toString('base64');
let papel; let servidor; let backend; let id; let motor; let n = 0;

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
  motor = await import('@/lib/offline/sincronizacao/motorDeSincronizacao');
  motor.configurarMotorDeSincronizacao({ porta: (await import('@/lib/offline/sincronizacao/filaDeEnvio')).criarFilaEmMemoria(), online: () => estado.rede, sorteio: () => 0 });
  motor.definirSessaoDaFila({ cliente_id: estado.conta, usuario_id: 'u1' });
  servidor = criarServidorDoStudio({ cadastros });
  // O jsdom não desenha: aqui conta o que se pediu ao quadro; o PNG é de mentira, com o começo de um PNG de verdade.
  papel = { fillRect: vi.fn(), beginPath: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(), stroke: vi.fn() };
  HTMLCanvasElement.prototype.getContext = /** @type {any} */ (vi.fn(() => papel));
  HTMLCanvasElement.prototype.toDataURL = vi.fn(() => `data:image/png;base64,${PNG}`);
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
const digitar = (rotulo, valor) => act(async () => { const c = screen.getByLabelText(rotulo, { exact: false, selector: 'input' }); fireEvent.focus(c); fireEvent.change(c, { target: { value: valor } }); fireEvent.blur(c); });
const enviar = () => act(async () => { fireEvent.submit(screen.getByTestId('uso-formulario')); });

const QUEM = { empresa_id: 'emp-1', ambiente: 'real', hoje: '2026-11-16', usuario: { id: 'u1', rotulo: 'Dono' } };
/** Publica para todos um módulo escrito aqui. */
const modulo = async (o) => { [id] = await servidor.semear({ pecas: [{ chave: 'm', documento: { formato: 1, tipo: 'modulo', nome: 'Visita', nome_plural: 'Visitas', categoria: 'operacao', titulo: [], ...o } }], ate: 'todos', alterado_em: '2026-11-16T12:00:00.000Z' }); return id; };
const gravar = (valores, o = {}) => servidor.registros.executar(servidor.EU, { operation_id: `c-${(n += 1)}`, acao: 'criar', modulo_id: id, versao_definicao: 1, empresa_id: 'emp-1', ambiente: 'real', registro_id: crypto.randomUUID(), valores, ...o });
const botao = async (nome) => clicar((await screen.findAllByRole('button', { name: nome }))[0]);
const editar = () => botao('Editar');
const campo = (rotulo) => screen.getByLabelText(rotulo, { exact: false, selector: 'input' });

const pausa = (ms) => act(async () => { await new Promise((r) => { setTimeout(r, ms); }); });
const voltarInternet = () => act(async () => { estado.rede = true; window.dispatchEvent(new Event('online')); await motor.sincronizar(); });
const gravados = () => backend.chamadas.filter((c) => c.method === 'POST' && c.path === '/studio/registros');
const ASSINATURA = { id: 'c_ass', tipo: 'assinatura', rotulo: 'Quem recebeu', obrigatorio: true };
const ENTREGA = { nome: 'Entrega', nome_plural: 'Entregas', campos: [{ id: 'c_nome', tipo: 'texto_curto', rotulo: 'Nome' }, ASSINATURA], telas: { listagem: { colunas: [{ campo: 'c_nome' }, { campo: 'c_ass' }] } } };
/** Um risco no quadro, de um ponto a outro. */
const riscar = (pontos, quadro = screen.getByTestId('uso-c_ass-quadro')) => act(async () => {
  const toque = (tipo, [x, y]) => { const e = new MouseEvent(tipo, { bubbles: true, cancelable: true, clientX: x, clientY: y }); Object.defineProperty(e, 'pointerId', { value: 7 }); quadro.dispatchEvent(e); };
  toque('pointerdown', pontos[0]);
  for (const p of pontos.slice(1)) toque('pointermove', p);
  toque('pointerup', pontos.at(-1));
});
const assinar = async () => { await clicar(await screen.findByTestId('uso-c_ass-assinar')); await riscar([[10, 10], [200, 80], [300, 40]]); await clicar(screen.getByTestId('uso-c_ass-pronto')); };
const nova = async () => { await abrirTela(`/modulocriado?m=${await modulo(ENTREGA)}`); await botao('Nova entrega'); };

describe('o tipo', () => {
  it('publica, aceita um PNG só, e fica fora de item de lista e de cadastro existente', () => {
    const def = { ...S.moduloVazio('Entrega'), campos: [ASSINATURA] };
    expect(S.conferirDefinicao(def, { catalogo }).problemas).toEqual([]);
    const uma = { arquivo_id: 'a1', nome: 'assinatura.png', mime: 'image/png', tamanho: 300 };
    expect(S.lerValor(ASSINATURA, [uma])).toMatchObject({ ok: true });
    expect(S.lerValor(ASSINATURA, [uma, { ...uma, arquivo_id: 'a2' }])).toMatchObject({ ok: false, codigo: 'quantidade' });
    expect(S.lerValor({ ...ASSINATURA, limite: 3 }, [uma, { ...uma, arquivo_id: 'a2' }])).toMatchObject({ ok: false, codigo: 'quantidade' });
    expect(S.lerValor(ASSINATURA, [{ ...uma, mime: 'image/jpeg' }])).toMatchObject({ ok: false, codigo: 'arquivo' });
    const naLista = { ...def, campos: [{ id: 'c_itens', tipo: 'subtabela', rotulo: 'Itens', campos: [ASSINATURA] }] };
    expect(S.conferirDefinicao(naLista, { catalogo }).ok).toBe(false);
    expect(TIPOS_DA_EXTENSAO).not.toContain('assinatura');
    expect(S.CONSTRUTOR_DO_MODULO.simular(def, { hoje: '2026-12-23' }).some((l) => l.rotulo === 'Recusaria')).toBe(false);
  });
  it('o nome sugere o tipo, mas "Data da assinatura" continua data', async () => {
    const { comoNasce } = await import('../../compartilhado/makStudio/simulado/palavras.js');
    expect(comoNasce('Assinatura do motorista')).toEqual({ tipo: 'assinatura' });
    expect(comoNasce('Data da assinatura').tipo).toBe('data');
  });
});

describe('assinar', () => {
  it('quadro vazio e toque sem querer não valem: o obrigatório cobra; assinado, sobe um PNG e aparece no registro aberto', async () => {
    await nova();
    await digitar('Nome', 'Ana');
    await clicar(screen.getByTestId('uso-c_ass-assinar'));
    await riscar([[10, 10], [12, 11]]);
    await clicar(screen.getByTestId('uso-c_ass-pronto'));
    await enviar();
    expect(gravados()).toEqual([]);
    expect(screen.getByTestId('uso-c_ass')).toHaveTextContent('Quem recebeu é obrigatório');
    await assinar();
    expect(await screen.findByTestId('uso-c_ass-imagem')).toHaveAttribute('src', `data:image/png;base64,${PNG}`);
    await enviar();
    await waitFor(() => expect(gravados()).toHaveLength(1));
    const { valores, arquivos } = gravados()[0].body;
    expect(arquivos).toEqual([{ arquivo_id: valores.c_ass[0].arquivo_id, mime: 'image/png', conteudo: PNG }]);
    // Na lista, só diz que está assinado.
    expect(await linhaDe('Ana')).toHaveTextContent('Assinado');
    await abrirLinha('Ana');
    expect(await screen.findByTestId('uso-c_ass-imagem')).toHaveAttribute('alt', 'Quem recebeu');
    expect(screen.queryByTestId('uso-c_ass-assinar')).toBeNull();
  });
  it('quem salva sem tocar em "Pronto" não perde a assinatura; pelo teclado, Delete limpa', async () => {
    await nova();
    await digitar('Nome', 'Bia');
    await clicar(screen.getByTestId('uso-c_ass-assinar'));
    const quadro = screen.getByTestId('uso-c_ass-quadro');
    expect(quadro).toHaveFocus();
    expect(quadro).toHaveAccessibleName(/^Quem recebeu: quadro para assinar/);
    await riscar([[10, 10], [200, 80]]);
    await act(async () => { fireEvent.keyDown(quadro, { key: 'Delete' }); });
    await enviar();
    expect(gravados()).toEqual([]);
    await riscar([[10, 10], [200, 80]]);
    await enviar();
    await waitFor(() => expect(gravados()).toHaveLength(1));
    expect(gravados()[0].body.arquivos).toHaveLength(1);
  });
  it('um segundo dedo não risca por cima do primeiro', async () => {
    await nova();
    await clicar(screen.getByTestId('uso-c_ass-assinar'));
    const quadro = screen.getByTestId('uso-c_ass-quadro');
    const toque = (tipo, dedo, x) => act(async () => { const e = new MouseEvent(tipo, { bubbles: true, clientX: x, clientY: 5 }); Object.defineProperty(e, 'pointerId', { value: dedo }); quadro.dispatchEvent(e); });
    await toque('pointerdown', 1, 10);
    const antes = papel.stroke.mock.calls.length;
    await toque('pointerdown', 2, 400);
    await toque('pointermove', 2, 500);
    expect(papel.stroke).toHaveBeenCalledTimes(antes);
    await toque('pointermove', 1, 60);
    expect(papel.stroke).toHaveBeenCalledTimes(antes + 1);
  });
  it('no celular, sem internet: fica no aparelho, aparece no registro e sobe inteira com o sinal', async () => {
    estado.largura = 390;
    await abrirTela(`/modulocriado?m=${await modulo(ENTREGA)}`);
    await screen.findAllByRole('button', { name: 'Nova entrega' });
    await pausa(300);
    await cairInternet();
    await botao('Nova entrega');
    await digitar('Nome', 'Caio');
    await assinar();
    await enviar();
    const linha = await screen.findByTestId('uso-linha-celular');
    expect(gravados()).toEqual([]);
    await act(async () => { fireEvent.doubleClick(linha); });
    expect(await screen.findByTestId('uso-c_ass-imagem')).toHaveAttribute('src', `data:image/png;base64,${PNG}`);
    await voltarInternet();
    await waitFor(() => expect(gravados()).toHaveLength(1));
    expect(gravados()[0].body.arquivos[0]).toMatchObject({ mime: 'image/png', conteudo: PNG });
  });
  it('assinatura que não está ao alcance é dita, e não some', async () => {
    await modulo(ENTREGA);
    const arquivo_id = crypto.randomUUID();
    await gravar({ c_nome: 'Davi', c_ass: [{ arquivo_id, nome: 'assinatura.png', mime: 'image/png', tamanho: Buffer.from(PNG, 'base64').length }] }, { arquivos: [{ arquivo_id, mime: 'image/png', conteudo: PNG }] });
    await abrirTela(`/modulocriado?m=${id}`);
    await linhaDe('Davi');
    await cairInternet();
    await abrirLinha('Davi');
    expect(await screen.findByText(/não está neste aparelho/)).toBeInTheDocument();
  });
});
