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
import { menuDoItem } from '../apoio/telasDoStudio.js';
import { criarServidorDoStudio } from '../apoio/servidorDoStudio.js';

const estado = vi.hoisted(() => ({ rede: true, largura: 1280, conta: 'cli-1' }));
vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: estado.conta, user: { id: 'u1', nome: 'Dono' } }) }));
// A chave do servidor vem do usuário da sessão guardado no aparelho, não do AuthContext.
vi.mock('@/services/sessionService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), getCachedUser: () => ({ id: 'u1', login: 'dono', mak_studio: true, administrador_fazenda: true }) }));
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

describe('vindo do Testar', () => {
  it('abre o lançamento novo uma vez só, em teste, e deixa voltar ao MAK Studio', async () => {
    const [outro] = await servidor.semear({ pecas: servidor.doModelo('checklist-de-maquinas'), ate: 'teste', alterado_em: '2026-11-16T12:00:00.000Z' });
    await abrirTela(`/modulocriado?m=${outro}&teste=1&lancar=1`);
    expect(await screen.findByTestId('uso-formulario')).toBeInTheDocument();
    expect(screen.getAllByTestId('uso-em-teste')[0]).toHaveTextContent('não entra nos registros de verdade');
    await clicar(screen.getAllByRole('button', { name: /Cancelar/ })[0]);
    await waitFor(() => expect(screen.queryByTestId('uso-formulario')).toBeNull());
    expect(screen.getByTestId('uso-voltar-ao-studio')).toBeInTheDocument();
  });
});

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
    await waitFor(() => expect(screen.queryByTestId('uso-formulario')).toBeNull());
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
    // No computador, "Marcar" ocupa o campo: o nome fica em cima dele, e não atravessado.
    expect(screen.getByTestId('uso-c_posicao')).toHaveTextContent('Marcar');
    expect(screen.getByTestId('uso-c_posicao').closest('.mg-field')).toHaveClass('mg-has-value');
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

describe('o que a revisão da tela achou', () => {
  const recusarPelaTela = async (motivo) => {
    await clicar(await screen.findByTestId('uso-recusar'));
    const janela = await screen.findByTestId('uso-janela-motivo');
    await act(async () => { fireEvent.change(janela.querySelector('textarea, input'), { target: { value: motivo } }); });
    await act(async () => { fireEvent.submit(janela.querySelector('form')); });
    await screen.findByText(`Motivo: ${motivo}`);
  };
  const editar = async () => clicar(await screen.findByRole('button', { name: 'Editar' }));
  const campo = (rotulo) => screen.getByLabelText(rotulo, { exact: false, selector: 'input' });

  it('confirmar, recusar e corrigir sem fechar: a edição parte da versão de agora', async () => {
    await lancar({ c_quantidade: '42.5' });
    await abrirTela();
    await abrirLinha('Serraria Central');
    await clicar(await screen.findByTestId('uso-confirmar'));
    await recusarPelaTela('Volume errado');
    await editar();
    expect(campo('Quantidade').readOnly).toBe(false);
    await digitar('Quantidade', '10');
    await enviar();
    await waitFor(() => expect(gravados().map((c) => [c.body.acao, c.body.versao_registro])).toEqual([['confirmar', 1], ['recusar', 2], ['alterar', 3]]));
    await waitFor(() => expect(screen.getByLabelText('Quantidade', { exact: false, selector: 'input' })).toHaveValue('10,000'));
  });
  it('sem internet, editar de novo mostra o que acabou de ser salvo', async () => {
    await lancar({});
    await abrirTela();
    await abrirLinha('Serraria Central');
    await cairInternet();
    await editar();
    await digitar('Destino', 'Outro Lugar');
    await enviar();
    await waitFor(() => expect(campo('Destino')).toHaveValue('Outro Lugar'));
    await editar();
    expect(campo('Destino')).toHaveValue('Outro Lugar');
  });
  it('o que o servidor recusou continua na lista com internet; corrigido, sobe no lugar do recusado', async () => {
    let recusar = true;
    backend = instalarBackendFake(async (req) => {
      if (!estado.rede) throw new TypeError('Failed to fetch');
      if (recusar && req.method === 'POST' && req.path === '/studio/registros') return { status: 400, body: { code: 'REQUEST_VALIDATION_FAILED', message: 'o destino não serve', details: { motivo: 'registro_invalido' }, request_id: 'r' } };
      return (await servidor.responder(req)) ?? undefined;
    });
    estado.largura = 390;
    await lancar({});
    await abrirTela();
    await screen.findAllByTestId('uso-linha-celular');
    await waitFor(() => expect(backend.chamadas.some((c) => c.path === '/studio/opcoes' && c.query.campo_id === 'c_motorista')).toBe(true));
    await cairInternet();
    await clicar(screen.getAllByRole('button', { name: 'Nova saída' })[0]);
    await escolher('previa-c_especie', /pinus/i);
    await digitar('Quantidade', '30');
    await digitar('Destino', 'Ruim');
    await escolher('uso-c_motorista', 'João Pereira');
    await digitar('Valor por m³', '180');
    await enviar();
    await waitFor(() => expect(screen.getAllByTestId('uso-linha-celular')).toHaveLength(2));
    await act(async () => { estado.rede = true; window.dispatchEvent(new Event('online')); await motor.sincronizar(); });
    const linhas = () => screen.getAllByTestId('uso-linha-celular');
    await waitFor(() => expect(linhas()[0]).toHaveTextContent('Precisa de atenção'));
    expect(linhas()[0]).toHaveTextContent('Ruim');
    // Daqui em diante é só o serviço: com a tela montada, a fila a atualizaria 200 ms depois, no meio do teste.
    cleanup();
    const { usoDoStudio } = await import('@/services/usoDoStudioService');
    const quem = { empresa_id: 'emp-1', ambiente: 'real', hoje: '2026-11-16', usuario: { id: 'u1', rotulo: 'Dono' } };
    const modulo = (await usoDoStudio.disponiveis(quem)).find((x) => x.id === id);
    for (const em of ['aparelho', 'servidor']) expect((await usoDoStudio.lista(modulo, quem, { em })).registros.map((r) => r._estado)).toEqual(['rejeitado', 'sincronizado']);
    // A busca não deixa passar um que não serve.
    expect((await usoDoStudio.lista(modulo, quem, { em: 'servidor', busca: 'Serraria' })).registros).toHaveLength(1);
    const parado = (await usoDoStudio.lista(modulo, quem)).registros[0];
    expect(await usoDoStudio.salvar(modulo, quem, { acao: 'confirmar', registro: parado })).toMatchObject({ ok: false, codigo: 'envio_parado' });
    // Ainda recusado: a tela recebe o motivo na hora, e o lançamento continua aqui.
    expect(await usoDoStudio.salvar(modulo, quem, { acao: 'alterar', registro: parado, entrada: { c_destino: 'Pior' } })).toMatchObject({ ok: false, mensagem: expect.stringMatching(/o destino não serve/i) });
    recusar = false;
    expect(await usoDoStudio.salvar(modulo, quem, { acao: 'alterar', registro: parado, entrada: { c_destino: 'Bom' } })).toMatchObject({ ok: true, estado: 'enviado', registro: { numero: 2, valores: { c_destino: 'Bom', c_quantidade: '30' } } });
    expect(gravados().at(-1).body).toMatchObject({ acao: 'criar', registro_id: parado.id });
    expect((await motor.registrosDoAparelhoDoTipo('studio.registro')).filter((i) => i.estado !== 'enviado')).toEqual([]);
  });
  it('o recusado que nunca existiu no servidor pode ser excluído', async () => {
    backend = instalarBackendFake(async (req) => {
      if (!estado.rede) throw new TypeError('Failed to fetch');
      if (req.method === 'POST') return { status: 400, body: { code: 'REQUEST_VALIDATION_FAILED', message: 'não serve', details: { motivo: 'registro_invalido' }, request_id: 'r' } };
      return (await servidor.responder(req)) ?? undefined;
    });
    await abrirTela();
    await screen.findByRole('button', { name: 'Nova saída' });
    const { usoDoStudio } = await import('@/services/usoDoStudioService');
    const quem = { empresa_id: 'emp-1', ambiente: 'real', hoje: '2026-11-16', usuario: { id: 'u1', rotulo: 'Dono' } };
    cleanup();
    const modulo = (await usoDoStudio.disponiveis(quem)).find((x) => x.id === id);
    estado.rede = false;
    await act(async () => { await usoDoStudio.salvar(modulo, quem, { acao: 'criar', entrada: CARGA }); });
    await act(async () => { estado.rede = true; window.dispatchEvent(new Event('online')); await motor.sincronizar(); });
    const [parado] = (await usoDoStudio.lista(modulo, quem)).registros;
    expect(parado._estado).toBe('rejeitado');
    await act(async () => { expect(await usoDoStudio.salvar(modulo, quem, { acao: 'excluir', registro: parado })).toMatchObject({ ok: true }); });
    expect((await usoDoStudio.lista(modulo, quem)).registros).toEqual([]);
    expect(await motor.registrosDoAparelhoDoTipo('studio.registro')).toEqual([]);
  });
  it('em teste, a lista e o registro dizem que não é de verdade', async () => {
    await abrirTela(`/modulocriado?m=${id}&teste=1`);
    expect(await screen.findByTestId('uso-em-teste')).toHaveTextContent('não entra nos registros de verdade');
    await clicar(await screen.findByRole('button', { name: 'Nova saída' }));
    await screen.findByTestId('uso-registro');
    // Uma vez só: com o registro aberto, o aviso continua no topo.
    expect(screen.getAllByTestId('uso-em-teste')).toHaveLength(1);
  });
  it('sem resposta e sem cópia, a lista diz que não carregou, em vez de "nenhuma saída"', async () => {
    backend = instalarBackendFake(async (req) => { if (/\/studio\/(aparelho|registros)/.test(req.path)) throw new TypeError('Failed to fetch'); return (await servidor.responder(req)) ?? undefined; });
    await abrirTela();
    expect(await screen.findByText(/Não foi possível carregar a lista/)).toBeInTheDocument();
  });
  it('aberta sem internet e sem cópia, a tela diz que não abriu e volta sozinha com o sinal', async () => {
    await lancar({});
    estado.rede = false;
    await abrirTela();
    expect(await screen.findByText(/Não foi possível abrir/)).toBeInTheDocument();
    await act(async () => { estado.rede = true; window.dispatchEvent(new Event('online')); });
    expect(await linhaDe('Serraria Central')).toBeInTheDocument();
  });
  it('acima do que cabe na lista, a contagem é a do servidor e a tela avisa', async () => {
    const { registro } = await lancar({});
    const itens = Array.from({ length: 2300 }, (_, i) => ({ ...registro, id: crypto.randomUUID(), numero: 2300 - i }));
    backend = instalarBackendFake(async (req) => {
      if (/^\/studio\/aparelho\/.*\/registros$/.test(req.path)) return { status: 200, body: itens };
      if (req.path === '/studio/registros' && req.method === 'GET') { const de = Number(req.query.get('cursor') ?? 0); return { status: 200, body: { registros: itens.slice(de, de + 200), proximo: de + 200 < itens.length ? String(de + 200) : null, quantidade: itens.length, totais: {} } }; }
      return (await servidor.responder(req)) ?? undefined;
    });
    await abrirTela();
    expect(await screen.findByTestId('uso-recado', undefined, { timeout: 15000 })).toHaveTextContent('Aqui estão os 2.000 registros mais novos');
    expect(await screen.findByText(/^2\.300 saídas$/)).toBeInTheDocument();
  }, 30000);
  it('no checklist, o item a mais pode ser tirado, e "não" se responde sem ligar e desligar', async () => {
    [id] = await servidor.semear({ pecas: servidor.doModelo('checklist-de-maquinas'), ate: 'todos', alterado_em: '2026-11-16T12:00:00.000Z' });
    await abrirTela(`/modulocriado?m=${id}`);
    await clicar((await screen.findAllByRole('button', { name: /^Novo checklist/ }))[0]);
    await guia(/Verificações/);
    const quantos = () => screen.queryAllByRole('button', { name: /^Opções do item/ }).length;
    const antes = quantos();
    await clicar(screen.getByRole('button', { name: 'Item' }));
    expect(quantos()).toBe(antes + 1);
    await menuDoItem(antes + 1, 'Tirar');
    expect(quantos()).toBe(antes);
    expect(screen.queryByRole('switch', { name: 'Está certo' })).toBeNull();
    const [resposta] = screen.getAllByRole('combobox', { name: 'Está certo' });
    await clicar(resposta);
    await clicar(await screen.findByRole('option', { name: 'Não' }));
    expect(screen.getAllByRole('combobox', { name: 'Está certo' })[0]).toHaveTextContent('Não');
  });
  it('módulo sem nenhum campo à vista: abre e diz isso, em vez de quebrar', async () => {
    const documento = { ...servidor.doModelo('saida-de-madeira')[0].documento, nome: 'Visita', nome_plural: 'Visitas', campos: [{ id: 'c_nome', tipo: 'texto_curto', rotulo: 'Nome', visivel: false }], titulo: [], telas: {}, regras: [], integracoes: [], grupos_acesso: [], fluxo: {} };
    [id] = await servidor.semear({ pecas: [{ chave: 'v', documento }], ate: 'todos', alterado_em: '2026-11-16T12:00:00.000Z' });
    await abrirTela(`/modulocriado?m=${id}`);
    await clicar((await screen.findAllByRole('button', { name: /^Nov[ao] visita/ }))[0]);
    expect(await screen.findByTestId('uso-formulario')).toHaveTextContent('Nenhum campo deste módulo está liberado para você.');
  });
  it('período e data com hora se leem na lista e no registro', async () => {
    const { valorNaTela } = await import('@/domain/makStudio/textosDoStudio');
    expect(valorNaTela({ tipo: 'periodo' }, { de: '2026-12-01', ate: '2026-12-10' })).toBe('01/12/2026 – 10/12/2026');
    expect(valorNaTela({ tipo: 'data_hora' }, '2026-12-22T18:00:00.000Z')).toMatch(/^\d{2}\/12\/2026,? \d{2}:00/);
  });
});
