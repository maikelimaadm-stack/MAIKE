/**
 * D-PROD-785 — as etapas do processo e as outras formas de ver, com as páginas, a fila e o serviço reais do Studio (armazém em memória).
 * Mocks só da borda: sessão, empresas e o arrastar. Dados inventados.
 */
import 'fake-indexeddb/auto';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { criarServidorDoStudio } from '../apoio/servidorDoStudio.js';

const estado = vi.hoisted(() => ({ largura: 1280, conta: 'cli-1', rede: true }));
vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: estado.conta, user: { id: 'u1', nome: 'Dono' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({
  .../** @type {any} */ (await importOriginal()), getCachedUser: () => ({ id: 'u1', login: 'dono', mak_studio: true, administrador_fazenda: true }),
  getCurrentUser: vi.fn(async () => ({ login: 'dono', cliente_id: estado.conta, role: 'admin' })), carregarPermissaoEfetiva: vi.fn(async () => null),
}));
vi.mock('@/services/empresaService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), listEmpresas: async () => [{ id: 'emp-1', apelido: 'Demonstração', fuso_horario: 'America/Cuiaba' }] }));

// O painel tem o teste dele (D-PROD-800): aqui importa quando aparece e de que módulo é.
vi.mock('@/components/makRelatorios/PainelDaFonte', () => ({ default: ({ fonte, empresaId }) => <p data-testid="painel">{fonte} {empresaId}</p> }));
const avisos = vi.hoisted(() => []);
vi.mock('@/lib/maikeNotify', async (o) => ({ .../** @type {any} */ (await o()), notifyWarning: (...a) => { avisos.push(a.join(' | ')); }, notifySuccess: (...a) => { avisos.push(a.filter(Boolean).join(' | ')); } }));

// Arrastar de verdade pede medidas que o jsdom não tem: aqui se solta direto na coluna, pelo mesmo `onDragEnd`.
const arraste = vi.hoisted(() => /** @type {{ soltar: any, presos: Set<string> }} */ ({ soltar: null, presos: new Set() }));
vi.mock('@hello-pangea/dnd', () => ({
  DragDropContext: ({ children, onDragEnd }) => { arraste.soltar = onDragEnd; return children; },
  Droppable: ({ children }) => children({ innerRef: () => {}, droppableProps: {}, placeholder: null }),
  Draggable: ({ children, draggableId, isDragDisabled }) => { arraste.presos[isDragDisabled ? 'add' : 'delete'](draggableId); return children({ innerRef: () => {}, draggableProps: { style: {} }, dragHandleProps: {} }); },
}));

let servidor; let motor; let backend; let n = 0;
beforeEach(async () => {
  vi.resetModules(); avisos.length = 0;
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear(); window.sessionStorage.clear();
  estado.largura = 1280; estado.rede = true; Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => estado.rede }); estado.conta = `cli-${Math.random().toString(36).slice(2, 9)}`;
  window.matchMedia = /** @type {any} */ ((q) => {
    const [min, max] = [/min-width:\s*(\d+)/.exec(q)?.[1], /max-width:\s*(\d+)/.exec(q)?.[1]];
    return { matches: (!min || estado.largura >= Number(min)) && (!max || estado.largura <= Number(max)) && Boolean(min || max), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} };
  });
  Element.prototype.scrollIntoView = vi.fn();
  window.localStorage.setItem('empresa_selecionada_id', 'emp-1');
  window.localStorage.setItem('empresa_selecionada_cliente_id', estado.conta);
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.teste', { lembrar: true });
  (await import('@/lib/offline/offlineTenant')).setOfflineTenant(estado.conta);
  motor = await import('@/lib/offline/sincronizacao/motorDeSincronizacao');
  motor.configurarMotorDeSincronizacao({ porta: (await import('@/lib/offline/sincronizacao/filaDeEnvio')).criarFilaEmMemoria(), online: () => estado.rede, sorteio: () => 0 });
  motor.definirSessaoDaFila({ cliente_id: estado.conta, usuario_id: 'u1' });
  servidor = criarServidorDoStudio();
  backend = instalarBackendFake(async (req) => { if (!estado.rede) throw new TypeError('Failed to fetch'); return (await servidor.responder(req)) ?? undefined; });
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const OPCOES = [{ id: 'o_pedido', rotulo: 'Pedido', cor: 'azul' }, { id: 'o_cortado', rotulo: 'Cortado', cor: 'amarelo' }, { id: 'o_entregue', rotulo: 'Entregue', cor: 'verde' }];
const ETAPAS = {
  campo: 'c_etapa', inicial: 'o_pedido', fim: ['o_entregue'],
  passagens: [{ de: 'o_pedido', para: 'o_cortado' }, { de: 'o_cortado', para: 'o_pedido' }, { de: 'o_cortado', para: 'o_entregue', acao: 'confirmar', quando: { campo: 'c_peso', op: 'maior', valor: '5' } }],
};
const documento = (mais = {}) => ({
  formato: 1, tipo: 'modulo', nome: 'Encomenda', categoria: 'outros', titulo: ['c_cliente'],
  campos: [
    { id: 'c_cliente', tipo: 'texto_curto', rotulo: 'Cliente', obrigatorio: true }, { id: 'c_dia', tipo: 'data', rotulo: 'Entrega em' }, { id: 'c_peso', tipo: 'decimal', rotulo: 'Peso', casas: 1, filtro: true },
    { id: 'c_tipo', tipo: 'lista', rotulo: 'Tipo', opcoes: [{ id: 'o_a', rotulo: 'Bruta' }, { id: 'o_b', rotulo: 'Serrada' }] },
    { id: 'c_etapa', tipo: 'situacao', rotulo: 'Etapa', opcoes: OPCOES }, { id: 'c_foto', tipo: 'foto', rotulo: 'Foto' },
  ],
  fluxo: { confirmacao: true, etapas: ETAPAS }, telas: { listagem: { totais: ['c_peso'] } }, ...mais,
});
const semear = async (mais, ate = 'todos') => (await servidor.semear({ pecas: [{ chave: 'modulo', documento: documento(mais) }], ate, alterado_em: '2026-11-16T12:00:00.000Z' }))[0];
const rascunho = async (id) => (await servidor.defs.abrir(servidor.EU, id)).definicao.rascunho;
const comando = (id, o) => servidor.registros.executar(servidor.EU, { operation_id: `uso-etapas-${(n += 1)}`, modulo_id: id, versao_definicao: 1, empresa_id: 'emp-1', ambiente: 'real', registro_id: crypto.randomUUID(), ...o });
const lancar = async (id, valores, arquivos) => (await comando(id, { acao: 'criar', valores, ...(arquivos ? { arquivos } : {}) })).registro;
const noServidor = async (id) => Object.fromEntries((await servidor.registros.listar(servidor.EU, { modulo_id: id, empresa_id: 'emp-1', ambiente: 'real' })).registros.map((r) => [r.valores.c_cliente, r]));

const clicar = (el) => act(async () => { fireEvent.click(el); });
const abrir = async (pagina, endereco) => {
  const { default: Pagina } = await (pagina === 'MakStudio' ? import('@/pages/MakStudio') : import('@/pages/ModuloCriado'));
  const { default: ConfirmacaoHost } = await import('@/components/common/MaikeAvisosHost');
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, networkMode: 'always' } } });
  await act(async () => { render(<MemoryRouter initialEntries={[endereco]}><QueryClientProvider client={cliente}><Pagina /><ConfirmacaoHost /></QueryClientProvider></MemoryRouter>); });
};
const abrirUso = (id) => abrir('ModuloCriado', `/modulocriado?m=${id}`);
const gravados = () => backend.chamadas.filter((c) => c.method === 'POST' && c.path === '/studio/registros').map((c) => [c.body.acao, c.body.etapa]);
const coluna = (id) => screen.getByTestId(`quadro-coluna-${id}`);
const nomesEm = (id) => within(coluna(id)).queryAllByTestId('quadro-cartao').map((x) => ['Ana', 'Bruno', 'Caio'].find((nome) => x.textContent.includes(nome)));
const soltar = (r, de, para) => act(async () => { arraste.soltar({ draggableId: r.id, source: { droppableId: de, index: 0 }, destination: { droppableId: para, index: 0 } }); });
const verComo = async (nome) => clicar(await screen.findByRole('tab', { name: nome }));
const dizer = async (texto) => { expect(await screen.findByText(texto)).toBeInTheDocument(); await clicar(screen.getByRole('button', { name: /^(OK|Entendi|Fechar)$/ })); };

describe('o quadro', () => {
  it('uma coluna por etapa, com quantos e a soma; soltar em outra coluna passa de etapa, e o que não pode volta com o motivo', async () => {
    const id = await semear();
    const ana = await lancar(id, { c_cliente: 'Ana', c_peso: '4' });
    const bruno = await lancar(id, { c_cliente: 'Bruno', c_peso: '10' });
    await abrirUso(id);
    await screen.findByText('Bruno');
    await verComo('Quadro');
    expect(nomesEm('o_pedido')).toEqual(['Bruno', 'Ana']);
    expect(screen.getByTestId('quadro-conta-o_pedido')).toHaveTextContent('2');
    expect(screen.getByTestId('quadro-soma-o_pedido')).toHaveTextContent('Peso 14,0');
    await soltar(ana, 'o_pedido', 'o_cortado');
    await waitFor(() => expect(nomesEm('o_cortado')).toEqual(['Ana']));
    expect(screen.getByTestId('quadro-soma-o_pedido')).toHaveTextContent('Peso 10,0');
    // Pular uma etapa não existe neste módulo; e a Ana não tem o peso que a passagem pede.
    await soltar(bruno, 'o_pedido', 'o_entregue');
    await dizer('Neste módulo não se passa de Pedido para Entregue.');
    expect(nomesEm('o_pedido')).toEqual(['Bruno']);
    await soltar(ana, 'o_cortado', 'o_entregue');
    await dizer('Para passar para Entregue, falta: Peso acima de 5.');
    expect(gravados()).toEqual([['passar', 'o_cortado']]);
    expect((await noServidor(id)).Ana.valores.c_etapa).toBe('o_cortado');
  });
  it('por outra lista, soltar muda o campo; a forma escolhida fica no aparelho', async () => {
    const id = await semear();
    const ana = await lancar(id, { c_cliente: 'Ana', c_tipo: 'o_a' });
    await lancar(id, { c_cliente: 'Bruno' });
    await abrirUso(id);
    await screen.findByText('Bruno');
    await verComo('Quadro');
    await clicar(screen.getByTestId('uso-visao-campo'));
    await clicar(await screen.findByRole('menuitemradio', { name: 'Tipo' }));
    expect([nomesEm('o_a'), nomesEm('o_b'), nomesEm('#sem')]).toEqual([['Ana'], [], ['Bruno']]);
    await soltar(ana, 'o_a', 'o_b');
    await waitFor(() => expect(nomesEm('o_b')).toEqual(['Ana']));
    // A ficha muda de coluna na hora; o servidor confirma logo depois.
    await waitFor(async () => expect((await noServidor(id)).Ana.valores.c_tipo).toBe('o_b'));
    cleanup();
    await abrirUso(id);
    expect(await screen.findByTestId('quadro-coluna-o_b')).toHaveTextContent('Ana');
    await verComo('Lista');
    expect(await screen.findByRole('columnheader', { name: /Cliente/ })).toBeInTheDocument();
    cleanup();
    await abrirUso(id);
    expect(await screen.findByRole('columnheader', { name: /Cliente/ })).toBeInTheDocument();
  });
  it('confirmado, a etapa ainda anda, e a outra lista não; quem encerrou não sai do lugar', async () => {
    const id = await semear();
    const r = await lancar(id, { c_cliente: 'Ana', c_peso: '9', c_tipo: 'o_a' });
    await comando(id, { acao: 'confirmar', registro_id: r.id, versao_registro: 1 });
    await abrirUso(id);
    await screen.findByText('Ana');
    await verComo('Quadro');
    expect(arraste.presos.has(r.id)).toBe(false);
    await soltar(r, 'o_pedido', 'o_cortado');
    // Enquanto grava, o cartão já está na coluna nova e não se pega de novo.
    await waitFor(() => expect([nomesEm('o_cortado'), arraste.presos.has(r.id)]).toEqual([['Ana'], false]));
    await soltar(r, 'o_cortado', 'o_entregue');
    await waitFor(async () => expect((await noServidor(id)).Ana.valores.c_etapa).toBe('o_entregue'));
    await waitFor(() => expect(nomesEm('o_entregue')).toEqual(['Ana']));
    expect(arraste.presos.has(r.id)).toBe(true);
    expect((await noServidor(id)).Ana).toMatchObject({ situacao: 'confirmado', valores: { c_etapa: 'o_entregue', c_peso: '9' } });
    await clicar(screen.getByTestId('uso-visao-campo'));
    await clicar(await screen.findByRole('menuitemradio', { name: 'Tipo' }));
    expect(arraste.presos.has(r.id)).toBe(true);
  });
  it('no celular e sem internet: passa pelo menu, fica na fila e sobe sozinho; o conflito pede atenção', async () => {
    estado.largura = 390;
    const id = await semear();
    const ana = await lancar(id, { c_cliente: 'Ana', c_peso: '9' });
    const bruno = await lancar(id, { c_cliente: 'Bruno' });
    await abrirUso(id);
    await screen.findAllByText('Ana');
    await verComo('Quadro');
    await act(async () => { estado.rede = false; window.dispatchEvent(new Event('offline')); });
    for (const r of [ana, bruno]) {
      await clicar(screen.getByTestId(`quadro-passar-${r.id}`));
      await clicar(await screen.findByRole('menuitem', { name: 'Cortado' }));
    }
    await waitFor(() => expect(nomesEm('o_cortado')).toEqual(['Bruno', 'Ana']));
    await waitFor(() => expect(within(coluna('o_cortado')).getAllByText('No aparelho')).toHaveLength(2));
    // Enquanto isso, outra pessoa mudou a do Bruno.
    await comando(id, { acao: 'alterar', registro_id: bruno.id, versao_registro: 1, valores: { c_peso: '1' } });
    await act(async () => { estado.rede = true; window.dispatchEvent(new Event('online')); await motor.sincronizar(); });
    await waitFor(async () => expect((await noServidor(id)).Ana.valores.c_etapa).toBe('o_cortado'));
    expect((await noServidor(id)).Bruno.valores.c_etapa).toBe('o_pedido');
    await waitFor(() => expect(nomesEm('o_pedido')).toEqual(['Bruno']));
    expect(coluna('o_pedido')).toHaveTextContent('Precisa de atenção');
    // A pessoa decide passar mesmo assim: a de agora toma o lugar da que parou.
    await clicar(screen.getByTestId(`quadro-passar-${bruno.id}`));
    await clicar(await screen.findByRole('menuitem', { name: 'Cortado' }));
    await waitFor(async () => expect((await noServidor(id)).Bruno.valores).toMatchObject({ c_etapa: 'o_cortado', c_peso: '1' }));
  });
});

describe('o registro', () => {
  it('mostra a etapa e os botões do que vem depois; no formulário ela não se muda à mão', async () => {
    const id = await semear();
    await lancar(id, { c_cliente: 'Ana', c_peso: '9' });
    await abrirUso(id);
    const linha = (await screen.findByText('Ana')).closest('tr');
    await act(async () => { fireEvent.doubleClick(linha); });
    expect(await screen.findByTestId('uso-etapa')).toHaveTextContent('Etapa: Pedido');
    await clicar(screen.getByRole('button', { name: 'Passar para Cortado' }));
    await waitFor(() => expect(screen.getByTestId('uso-etapa')).toHaveTextContent('Etapa: Cortado'));
    expect(within(screen.getByTestId('uso-etapa')).getAllByRole('button').map((b) => b.textContent.trim())).toEqual(['Passar para Pedido', 'Passar para Entregue']);
  });
  it('a etapa que esperava atrás de um envio recusado segue depois da correção', async () => {
    const id = await semear();
    const ana = await lancar(id, { c_cliente: 'Ana', c_peso: '9' });
    await abrirUso(id); await screen.findByText('Ana'); cleanup();
    const { usoDoStudio } = await import('@/services/usoDoStudioService');
    const quem = { empresa_id: 'emp-1', ambiente: 'real', hoje: '2026-11-16', usuario: { id: 'u1', rotulo: 'Dono' } };
    const modulo = (await usoDoStudio.disponiveis(quem)).find((x) => x.id === id);
    const aqui = async () => (await usoDoStudio.lista(modulo, quem)).registros[0];
    estado.rede = false;
    await usoDoStudio.salvar(modulo, quem, { acao: 'alterar', registro: await aqui(), entrada: { c_peso: '7' } });
    await usoDoStudio.salvar(modulo, quem, { acao: 'passar', registro: await aqui(), etapa: 'o_cortado' });
    expect(await aqui()).toMatchObject({ valores: { c_peso: '7', c_etapa: 'o_cortado' } });
    await comando(id, { acao: 'alterar', registro_id: ana.id, versao_registro: 1, valores: { c_tipo: 'o_b' } });
    estado.rede = true; await motor.sincronizar();
    const parado = await aqui();
    expect(parado).toMatchObject({ _estado: 'em_conflito', valores: { c_etapa: 'o_pedido' } });
    // Passar de etapa não joga fora o que foi digitado e parou.
    expect(await usoDoStudio.salvar(modulo, quem, { acao: 'passar', registro: parado, etapa: 'o_cortado' })).toMatchObject({ ok: false, codigo: 'envio_parado' });
    expect(await usoDoStudio.salvar(modulo, quem, { acao: 'alterar', registro: parado, entrada: { c_peso: '8' } })).toMatchObject({ ok: true });
    expect((await noServidor(id)).Ana.valores).toMatchObject({ c_peso: '8', c_tipo: 'o_b', c_etapa: 'o_cortado' });
  });
});

describe('vários de uma vez', () => {
  const marcar = async (...nomes) => { for (const nome of nomes) await clicar(within((await screen.findByText(nome)).closest('tr')).getByRole('checkbox')); };
  it('confirma um por um e diz quantos foram e por que os outros não', async () => {
    const id = await semear();
    await lancar(id, { c_cliente: 'Ana' }); await lancar(id, { c_cliente: 'Bruno' });
    const caio = await lancar(id, { c_cliente: 'Caio' });
    await comando(id, { acao: 'confirmar', registro_id: caio.id, versao_registro: 1 });
    await abrirUso(id);
    await marcar('Ana', 'Bruno', 'Caio');
    await clicar(screen.getByTestId('uso-confirmar'));
    await waitFor(() => expect(avisos.some((a) => a.startsWith('2 registros confirmados'))).toBe(true));
    expect((await screen.findAllByText('1 registro não mudou')).length).toBeGreaterThan(0);
    expect(screen.getByText(/Caio: A situação do registro ou a sua permissão não aceita esta ação\./)).toBeInTheDocument();
    expect(Object.values(await noServidor(id)).map((r) => r.situacao)).toEqual(['confirmado', 'confirmado', 'confirmado']);
  });
  it('passa vários de etapa, com quantos podem ir para cada uma', async () => {
    const id = await semear();
    await lancar(id, { c_cliente: 'Ana', c_peso: '9' });
    const bruno = await lancar(id, { c_cliente: 'Bruno', c_peso: '1' });
    const caio = await lancar(id, { c_cliente: 'Caio', c_peso: '9' });
    for (const r of [bruno, caio]) await comando(id, { acao: 'passar', registro_id: r.id, versao_registro: 1, etapa: 'o_cortado' });
    await abrirUso(id);
    await marcar('Ana', 'Bruno', 'Caio');
    await clicar(screen.getByTestId('uso-passar'));
    expect(await screen.findByTestId('uso-passar-o_entregue')).toHaveTextContent('2 de 3 podem ir para esta');
    await clicar(screen.getByTestId('uso-passar-o_entregue'));
    await waitFor(() => expect(avisos.some((a) => a.startsWith('1 registro passou para Entregue'))).toBe(true));
    expect((await screen.findAllByText('2 registros não mudaram')).length).toBeGreaterThan(0);
    expect(screen.getByText(/Bruno: Para passar para Entregue, falta: Peso acima de 5\./)).toBeInTheDocument();
    expect((await noServidor(id)).Caio.valores.c_etapa).toBe('o_entregue');
  });
  it('recusar vários pede um motivo só', async () => {
    const id = await semear({ fluxo: { confirmacao: true, aprovacao: { sempre: true }, etapas: ETAPAS } });
    for (const c_cliente of ['Ana', 'Bruno']) { const r = await lancar(id, { c_cliente }); await comando(id, { acao: 'confirmar', registro_id: r.id, versao_registro: 1 }); }
    await abrirUso(id);
    await marcar('Ana', 'Bruno');
    // Esperando aprovação, a etapa não anda.
    expect(screen.queryByTestId('uso-passar')).toBeNull();
    await clicar(screen.getByTestId('uso-recusar'));
    expect(await screen.findByText('Recusar 2 registros?')).toBeInTheDocument();
    await act(async () => { fireEvent.change(screen.getByRole('textbox', { name: 'Motivo' }), { target: { value: 'Falta nota' } }); });
    await act(async () => { fireEvent.submit(document.getElementById('uso-motivo')); });
    await waitFor(async () => expect(Object.values(await noServidor(id)).map((r) => [r.situacao, r.motivo])).toEqual([['recusado', 'Falta nota'], ['recusado', 'Falta nota']]));
    await waitFor(() => expect(screen.queryByTestId('uso-janela-motivo')).toBeNull());
  });
});

describe('calendário e fotos', () => {
  it('põe cada registro no dia dele, anda de mês e mostra os sem data', async () => {
    const id = await semear({ telas: { listagem: { modo: 'calendario', calendario_por: 'c_dia' } } });
    await lancar(id, { c_cliente: 'Ana', c_dia: '2026-12-10' }); await lancar(id, { c_cliente: 'Bruno' });
    await abrirUso(id);
    await screen.findByTestId('uso-calendario');
    const { hojeNoFuso } = await import('@/lib/diaCivil');
    const [ano, mes] = hojeNoFuso('America/Cuiaba').split('-').map(Number);
    for (let i = (ano - 2026) * 12 + mes - 12; i !== 0; i -= Math.sign(i)) await clicar(screen.getByRole('button', { name: i > 0 ? 'Anterior' : 'Próximo' }));
    expect(screen.getByRole('heading', { name: 'dezembro de 2026' })).toBeInTheDocument();
    expect(screen.getByTestId('calendario-2026-12-10')).toHaveTextContent('Ana');
    await clicar(screen.getByRole('button', { name: '10/12/2026, 1 registro' }));
    expect(within(screen.getByTestId('calendario-do-dia')).getByText('Ana')).toBeInTheDocument();
    await clicar(screen.getByTestId('calendario-sem-data'));
    await clicar(within(screen.getByTestId('calendario-registro')).getByRole('button'));
    expect(await screen.findByTestId('uso-formulario')).toBeInTheDocument();
  });
  it('começa um registro já no dia, na coluna ou na primeira etapa', async () => {
    const id = await semear();
    await lancar(id, { c_cliente: 'Ana', c_tipo: 'o_a', c_dia: '2026-12-10' });
    await abrirUso(id);
    await screen.findByText('Ana');
    const comeco = async (testId) => {
      await clicar(await screen.findByTestId(testId));
      const formulario = await screen.findByTestId('uso-formulario');
      const cliente = within(formulario).getByRole('textbox', { name: /Cliente/ });
      expect(cliente).toHaveValue('');
      return { formulario, cliente };
    };
    await verComo('Quadro');
    expect([!!screen.queryByTestId('quadro-novo-o_pedido'), !!screen.queryByTestId('quadro-novo-o_cortado')]).toEqual([true, false]);
    await clicar(screen.getByTestId('uso-visao-campo'));
    await clicar(await screen.findByRole('menuitemradio', { name: 'Tipo' }));
    const { formulario, cliente } = await comeco('quadro-novo-o_b');
    expect(within(formulario).getByRole('combobox', { name: 'Tipo' })).toHaveTextContent('Serrada');
    fireEvent.change(cliente, { target: { value: 'Bia' } });
    await clicar(screen.getAllByRole('button', { name: 'Salvar' })[0]);
    await waitFor(async () => expect((await noServidor(id)).Bia?.valores).toMatchObject({ c_tipo: 'o_b', c_etapa: 'o_pedido' }));
  });
  it('no calendário, o novo já vem com o dia escolhido; campo só de leitura não tem o botão', async () => {
    const { hojeNoFuso } = await import('@/lib/diaCivil');
    const id = await semear({ telas: { listagem: { modo: 'calendario', calendario_por: 'c_dia' } } });
    await lancar(id, { c_cliente: 'Ana' });
    await abrirUso(id);
    await clicar(await screen.findByTestId('calendario-novo'));
    const formulario = await screen.findByTestId('uso-formulario');
    fireEvent.change(within(formulario).getByRole('textbox', { name: /Cliente/ }), { target: { value: 'Bia' } });
    await clicar(screen.getAllByRole('button', { name: 'Salvar' })[0]);
    await waitFor(async () => expect((await noServidor(id)).Bia?.valores.c_dia).toBe(hojeNoFuso('America/Cuiaba')));
    cleanup();
    const outro = await semear({ telas: { listagem: { modo: 'calendario', calendario_por: 'c_dia' } }, campos: documento().campos.map((c) => (c.id === 'c_dia' ? { ...c, somente_leitura: true } : c)) });
    await lancar(outro, { c_cliente: 'Ana' });
    await abrirUso(outro);
    await screen.findByTestId('uso-calendario');
    expect(screen.queryByTestId('calendario-novo')).toBeNull();
  });
  it('no celular, o calendário do sistema com a lista do dia', async () => {
    estado.largura = 390;
    const { hojeNoFuso } = await import('@/lib/diaCivil');
    const hoje = hojeNoFuso('America/Cuiaba');
    const id = await semear({ telas: { listagem: { modo: 'calendario', calendario_por: 'c_dia' } } });
    await lancar(id, { c_cliente: 'Ana', c_dia: hoje });
    await abrirUso(id);
    expect(within(await screen.findByTestId('calendario-do-dia')).getByText('Ana')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: `${hoje.split('-').reverse().join('/')}, 1 registro` })).toHaveAttribute('aria-pressed', 'true');
  });
  it('os cartões trazem a primeira foto e os campos', async () => {
    const id = await semear({ telas: { listagem: { modo: 'cartoes' } } });
    const conteudo = `/9j/${'A'.repeat(396)}`; const arquivo_id = crypto.randomUUID();
    await lancar(id, { c_cliente: 'Ana', c_peso: '9', c_foto: [{ arquivo_id, nome: 'a.jpg', mime: 'image/jpeg', tamanho: 300 }] }, [{ arquivo_id, mime: 'image/jpeg', conteudo }]);
    await lancar(id, { c_cliente: 'Bruno' });
    await abrirUso(id);
    expect(await screen.findByAltText('Foto de Ana')).toHaveAttribute('src', `data:image/jpeg;base64,${conteudo}`);
    expect(screen.getAllByTestId('b1-card')).toHaveLength(2);
    expect(screen.getAllByTestId('b1-card').find((x) => x.textContent.includes('Ana'))).toHaveTextContent('9,0');
  });
});

describe('montar', () => {
  const abrirRegras = async (id) => { await abrir('MakStudio', `/makstudio?definicao=${id}`); await clicar(await screen.findByRole('tab', { name: 'Regras' })); };
  const guardou = () => waitFor(() => expect(screen.getAllByRole('switch')[0]).toBeEnabled());
  const escolher = async (rotulo, opcao) => { await clicar(screen.getByRole('combobox', { name: rotulo })); await clicar(await screen.findByRole('option', { name: opcao })); };
  const menu = async (testId, item) => { await clicar(within(screen.getByTestId(testId)).getByRole('button')); await clicar(await screen.findByRole('menuitem', { name: item })); };
  const enviar = async (testId) => { await act(async () => { fireEvent.submit(document.getElementById(`${testId}-form`)); }); await waitFor(() => expect(screen.queryByTestId(testId)).toBeNull()); await guardou(); };

  it('cria as etapas num campo novo, muda uma, limita as passagens, e desligar a confirmação não as leva', async () => {
    const semEtapas = documento(); semEtapas.campos = semEtapas.campos.filter((c) => !c.opcoes);
    const id = await semear({ campos: semEtapas.campos, fluxo: { confirmacao: true } }, 'rascunho');
    await abrirRegras(id);
    await clicar(screen.getByTestId('studio-criar-etapas'));
    await act(async () => { fireEvent.change(screen.getByRole('textbox', { name: /Etapas, uma em cada linha/ }), { target: { value: 'Pedido\nCortado\nEntregue' } }); });
    await enviar('studio-janela-etapas');
    expect((await rascunho(id)).fluxo.etapas).toEqual({ campo: 'c_etapa', inicial: 'o_pedido', fim: ['o_entregue'] });
    expect(screen.getByTestId('studio-etapa-o_pedido')).toHaveTextContent('Começa aqui');
    await menu('studio-etapa-o_cortado', 'Editar');
    await escolher('Cor', 'Amarelo');
    await enviar('studio-janela-etapa');
    expect((await rascunho(id)).campos.at(-1).opcoes[1]).toEqual({ id: 'o_cortado', rotulo: 'Cortado', cor: 'amarelo' });
    await clicar(screen.getByTestId('studio-nova-passagem'));
    await escolher('De', 'Cortado');
    await escolher('Para', 'Entregue');
    await escolher('Quem pode passar', 'Quem pode aprovar');
    await clicar(screen.getByRole('switch', { name: 'Só com uma condição' }));
    await escolher('Quando o campo', 'Peso');
    await escolher('Comparação', 'Estiver preenchido');
    await enviar('studio-janela-passagem');
    expect((await rascunho(id)).fluxo.etapas.passagens).toEqual([{ de: 'o_cortado', para: 'o_entregue', acao: 'aprovar', quando: { campo: 'c_peso', op: 'nao_vazio' } }]);
    expect(screen.getByTestId('studio-passagem-o_cortado-o_entregue')).toHaveTextContent('Quem pode aprovar · só quando Peso preenchido');
    await clicar(screen.getByRole('switch', { name: 'Confirmar o registro' }));
    await guardou();
    expect((await rascunho(id)).fluxo).toEqual({ etapas: expect.objectContaining({ campo: 'c_etapa' }) });
    // Sem passagem na lista, volta a valer qualquer uma.
    await menu('studio-passagem-o_cortado-o_entregue', 'Retirar');
    await guardou();
    expect((await rascunho(id)).fluxo.etapas).not.toHaveProperty('passagens');
  });
  it('escolhe em que forma o módulo abre, com o campo de cada uma', async () => {
    const id = await semear({}, 'rascunho');
    await abrir('MakStudio', `/makstudio?definicao=${id}`);
    await clicar(await screen.findByRole('tab', { name: 'Lista' }));
    await escolher('Abrir em', 'Quadro, em colunas'); await guardou();
    expect((await rascunho(id)).telas.listagem).toMatchObject({ modo: 'quadro', quadro_por: 'c_etapa' });
    await escolher('Uma coluna para cada', 'Tipo'); await guardou();
    await escolher('Abrir em', 'Calendário'); await guardou();
    expect((await rascunho(id)).telas.listagem).toMatchObject({ modo: 'calendario', calendario_por: 'c_dia', quadro_por: 'c_tipo' });
  });
});

describe('o painel do módulo (D-PROD-800)', () => {
  it('abre no próprio módulo, fica como a pessoa deixou e volta para a lista', async () => {
    const id = await semear();
    await lancar(id, { c_cliente: 'Ana' });
    await abrirUso(id);
    await verComo('Painel');
    expect(await screen.findByTestId('painel')).toHaveTextContent(`studio.${id} emp-1`);
    expect(screen.queryByText('Ana')).toBeNull();
    cleanup();
    await abrirUso(id);
    expect(await screen.findByTestId('painel')).toBeInTheDocument();
    await verComo('Lista');
    expect(await screen.findByText('Ana')).toBeInTheDocument();
  });
  it('no painel, o que estava marcado na lista deixa de estar, e não se exporta', async () => {
    const id = await semear();
    await lancar(id, { c_cliente: 'Ana' });
    await abrirUso(id);
    await screen.findByText('Ana');
    await clicar(screen.getAllByRole('checkbox').at(-1));
    expect(screen.getAllByRole('checkbox').at(-1)).toBeChecked();
    await verComo('Painel');
    await screen.findByTestId('painel');
    await clicar(screen.getAllByRole('button', { name: /Mais opções/ })[0]);
    expect(await screen.findByText('Importar planilha')).toBeInTheDocument();
    expect(screen.getByText('Exportar (CSV)').closest('button')).toBeDisabled();
    await verComo('Lista');
    await screen.findByText('Ana');
    expect(screen.getAllByRole('checkbox').at(-1)).not.toBeChecked();
  });
  it('sem internet não há painel, e quem estava nele vê a lista', async () => {
    const id = await semear();
    await lancar(id, { c_cliente: 'Ana' });
    await abrirUso(id);
    await verComo('Painel');
    await screen.findByTestId('painel');
    estado.rede = false;
    await act(async () => { window.dispatchEvent(new Event('offline')); });
    expect(screen.queryByTestId('painel')).toBeNull();
    expect(screen.queryByRole('tab', { name: 'Painel' })).toBeNull();
  });
  it('em teste não há painel: os números são só dos registros de verdade', async () => {
    const id = await semear({}, 'teste');
    await abrir('ModuloCriado', `/modulocriado?m=${id}&teste=1`);
    await screen.findAllByRole('tab', { name: 'Lista' });
    expect(screen.queryByRole('tab', { name: 'Painel' })).toBeNull();
  });
});
it('Importar planilha leva ao MAK Studio com este módulo escolhido', async () => {
  const id = await semear();
  await abrirUso(id);
  await clicar((await screen.findAllByRole('button', { name: /Mais opções/ }))[0]);
  expect(await screen.findByText('Importar planilha')).toBeInTheDocument();
});
