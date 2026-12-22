/**
 * D-PROD-744 — a tela de usar um módulo criado, de ponta a ponta: página, motor Base1, cópia, fila e porta reais do
 * aplicativo, com o serviço real do Studio por trás (armazém em memória). Mocks só da borda: sessão e empresas. Dados inventados.
 */
import 'fake-indexeddb/auto';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { criarServidorDoStudio } from '../apoio/servidorDoStudio.js';

const estado = vi.hoisted(() => ({ rede: true, largura: 1280, conta: 'cli-1' }));
vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: estado.conta, user: { id: 'u1', nome: 'Dono' } }) }));
// A chave do servidor vem do usuário da sessão guardado no aparelho, não do AuthContext.
vi.mock('@/services/sessionService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), getCachedUser: () => ({ id: 'u1', login: 'dono', mak_studio: true }) }));
vi.mock('@/services/empresaService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), listEmpresas: async () => [{ id: 'emp-1', apelido: 'Demonstração', fuso_horario: 'America/Cuiaba' }] }));

const cadastros = {
  parceiro: { j1: { id: 'j1', rotulo: 'João Pereira', ativo: true, dados: {}, listas: {} }, c1: { id: 'c1', rotulo: 'Carlos Souza', ativo: true, dados: {}, listas: {} } },
  bem_patrimonial: { v2: { id: 'v2', rotulo: 'Caminhão 02', ativo: true, dados: { placa: 'ABC1D23' }, listas: {} } },
  usuario: { u1: { id: 'u1', rotulo: 'Dono', ativo: true, dados: {}, listas: {} } },
};
const CARGA = { c_data: '2026-11-15', c_responsavel: { id: 'u1', rotulo: 'Dono' }, c_motorista: { id: 'c1', rotulo: 'Carlos Souza' }, c_especie: 'o_eucalipto', c_quantidade: '36.5', c_preco: '250', c_destino: 'Serraria Central' };
let servidor; let backend; let id; let motor; let n = 0;
const lancar = (valores) => servidor.registros.executar(servidor.EU, { operation_id: `semente-uso-${(n += 1)}`, acao: 'criar', modulo_id: id, versao_definicao: 1, empresa_id: 'emp-1', ambiente: 'real', registro_id: crypto.randomUUID(), valores: { ...CARGA, ...valores } });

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
  [id] = await servidor.semear({ pecas: servidor.doModelo('saida-de-madeira'), ate: 'todos', alterado_em: '2026-11-16T12:00:00.000Z' });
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
const gravados = () => backend.chamadas.filter((c) => c.method === 'POST' && c.path === '/studio/registros');
const linhaDe = async (texto) => (await screen.findByText(texto)).closest('tr');
const abrirLinha = async (texto) => { const linha = await linhaDe(texto); await act(async () => { fireEvent.doubleClick(linha); }); };
const digitar = (rotulo, valor) => act(async () => { const c = screen.getByLabelText(rotulo, { exact: false, selector: 'input' }); fireEvent.focus(c); fireEvent.change(c, { target: { value: valor } }); fireEvent.blur(c); });
const enviar = () => act(async () => { fireEvent.submit(screen.getByTestId('uso-formulario')); });
const guia = (nome) => clicar(screen.getByRole('tab', { name: nome }));
const escolher = async (testId, opcao) => { await clicar(await screen.findByTestId(testId)); await clicar(await screen.findByRole(estado.largura < 768 && testId.startsWith('previa') ? 'menuitemradio' : 'option', { name: opcao })); };

describe('a lista', () => {
  it('mostra o que foi lançado, com a situação, a contagem e os totais do módulo', async () => {
    await lancar({}); await lancar({ c_quantidade: '12', c_preco: '780', c_especie: 'o_teca', c_destino: 'Madeireira Sul' });
    await abrirTela();
    const linha = await linhaDe('Madeireira Sul');
    for (const x of ['15/11/2026', 'Carlos Souza', 'Teca', '12,000', 'R$ 9.360,00', 'Aberto']) expect(linha).toHaveTextContent(x);
    expect(await screen.findByText('2 saídas')).toBeInTheDocument();
    await waitFor(() => expect(document.querySelector('.b1-sum__extra')).toHaveTextContent('Quantidade 48,500 m³'));
    expect(document.querySelector('.b1-sum__extra')).toHaveTextContent('Valor total R$ 18.485,00');
    expect(screen.getByRole('button', { name: 'Nova saída' })).toBeInTheDocument();
    expect(gravados()).toEqual([]);
  });
  it('módulo que a pessoa não usa: diz isso e não consulta registros', async () => {
    await abrirTela('/modulocriado?m=outro');
    expect(await screen.findByText('Este módulo não está disponível para você nesta fazenda.')).toBeInTheDocument();
    expect(backend.chamadas.some((c) => c.path.includes('registros'))).toBe(false);
  });
});

describe('lançar', () => {
  it('cobra o obrigatório na guia dele, escolhe do cadastro, faz a conta, avisa da aprovação e grava', async () => {
    await abrirTela();
    await clicar(await screen.findByRole('button', { name: 'Nova saída' }));
    await enviar();
    expect(gravados()).toEqual([]);
    expect(screen.getAllByRole('alert').length).toBeGreaterThan(0);
    await escolher('previa-c_especie', /eucalipto/i);
    await digitar('Quantidade', '42,5');
    await digitar('Destino', 'Serraria Central');
    await guia(/Transporte/);
    await escolher('uso-c_motorista', 'João Pereira');
    await escolher('uso-c_veiculo', 'Caminhão 02');
    expect(screen.getByDisplayValue('ABC1D23')).toBeInTheDocument();
    await guia(/Valores/);
    await digitar('Valor por m³', '250');
    expect(screen.getByDisplayValue('R$ 10.625,00')).toBeInTheDocument();
    expect(screen.getByTestId('uso-aprovacao')).toHaveTextContent('Ao confirmar, fica esperando a aprovação de quem pode aprovar.');
    await enviar();
    await waitFor(() => expect(gravados()).toHaveLength(1));
    const linha = await linhaDe('João Pereira');
    expect(linha).toHaveTextContent('R$ 10.625,00');
    // O total e a placa são contas do módulo: a tela não os manda.
    expect(gravados()[0].body.valores).not.toHaveProperty('c_total');
  });
  it('confirmar acima do limite espera aprovação; recusar pede o motivo', async () => {
    await lancar({ c_quantidade: '42.5' });
    await abrirTela();
    await abrirLinha('Serraria Central');
    await clicar(await screen.findByTestId('uso-confirmar'));
    await clicar(await screen.findByTestId('uso-recusar'));
    const janela = await screen.findByTestId('uso-janela-motivo');
    await act(async () => { fireEvent.submit(janela.querySelector('form')); });
    expect(within(janela).getByRole('alert')).toHaveTextContent('Escreva o motivo.');
    await act(async () => { fireEvent.change(janela.querySelector('textarea, input'), { target: { value: 'Volume errado' } }); });
    await act(async () => { fireEvent.submit(janela.querySelector('form')); });
    expect(await screen.findByText('Motivo: Volume errado')).toBeInTheDocument();
    expect(gravados().map((c) => c.body.acao)).toEqual(['confirmar', 'recusar']);
  });
  it('a foto escolhida vai junto e a posição do aparelho fica marcada', async () => {
    Object.defineProperty(window.navigator, 'geolocation', { configurable: true, value: { getCurrentPosition: (ok) => ok({ coords: { latitude: -13.1, longitude: -55.2, accuracy: 6.2 }, timestamp: Date.now() }) } });
    await lancar({});
    await abrirTela();
    await abrirLinha('Serraria Central');
    await clicar(await screen.findByRole('button', { name: 'Editar' }));
    await guia(/Foto e posição/);
    const foto = new File([new Uint8Array([0xff, 0xd8, 0xff, 0xe0, ...Array(296).fill(7)])], 'carga.jpg', { type: 'image/jpeg' });
    await act(async () => { fireEvent.change(screen.getByTestId('uso-c_foto-arquivo'), { target: { files: [foto] } }); });
    expect(await screen.findByText('1 de 3')).toBeInTheDocument();
    await clicar(screen.getByTestId('uso-c_posicao'));
    expect(screen.getByTestId('uso-c_posicao')).toHaveTextContent('Marcada, a 6 m');
    await enviar();
    await waitFor(() => expect(gravados()).toHaveLength(1));
    const { valores, arquivos } = gravados()[0].body;
    expect(arquivos).toHaveLength(1);
    expect(valores.c_foto[0].arquivo_id).toBe(arquivos[0].arquivo_id);
    expect(valores.c_posicao).toMatchObject({ lat: -13.1, lng: -55.2 });
  });
});

describe('no celular, sem internet', () => {
  it('lista o que está no aparelho, guarda o que se lança e sobe quando o sinal volta', async () => {
    estado.largura = 390;
    await lancar({});
    await abrirTela();
    expect((await screen.findAllByTestId('uso-linha-celular'))[0]).toHaveTextContent('15/11 · Eucalipto · 36,500 m³');
    await waitFor(() => expect(backend.chamadas.some((c) => c.path === '/studio/opcoes' && c.query.campo_id === 'c_motorista')).toBe(true));
    await cairInternet();
    expect(await screen.findByTestId('uso-sem-internet')).toHaveTextContent('Sem internet. O que você lançar fica guardado no aparelho');
    await clicar(screen.getAllByRole('button', { name: 'Nova saída' })[0]);
    await escolher('previa-c_especie', /pinus/i);
    await digitar('Quantidade', '30');
    await digitar('Destino', 'Cerâmica Boa Vista');
    await escolher('uso-c_motorista', 'João Pereira');
    await digitar('Valor por m³', '180');
    await enviar();
    await waitFor(() => expect(screen.getByTestId('uso-sem-internet')).toHaveTextContent('1 saída guardada no aparelho'));
    expect(screen.getAllByTestId('uso-linha-celular')[0]).toHaveTextContent('Cerâmica Boa Vista');
    expect(screen.getAllByTestId('uso-linha-celular')[0]).toHaveTextContent('No aparelho');
    expect(gravados()).toEqual([]);
    await act(async () => { estado.rede = true; window.dispatchEvent(new Event('online')); await motor.sincronizar(); });
    await waitFor(() => expect(gravados()).toHaveLength(1));
    await waitFor(() => expect(screen.getAllByTestId('uso-linha-celular')[0]).not.toHaveTextContent('No aparelho'));
  });
});
