/**
 * D-PROD-817 — os comentários num registro: o serviço (com o armazém em memória) e a tela de verdade sobre ele. Dados inventados.
 */
import 'fake-indexeddb/auto';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { criarServidorDoStudio } from '../apoio/servidorDoStudio.js';

const estado = vi.hoisted(() => ({ largura: 1280, conta: 'cli-1', rede: true, semResposta: false }));
vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: estado.conta, user: { id: 'u1', nome: 'Dono' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({
  .../** @type {any} */ (await importOriginal()), getCachedUser: () => ({ id: 'u1', login: 'dono', mak_studio: true, administrador_fazenda: true }),
  getCurrentUser: vi.fn(async () => ({ login: 'dono', cliente_id: estado.conta, role: 'admin' })), carregarPermissaoEfetiva: vi.fn(async () => null),
}));
vi.mock('@/services/empresaService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), listEmpresas: async () => [{ id: 'emp-1', apelido: 'Demonstração', fuso_horario: 'America/Cuiaba' }] }));

const pessoa = (id, rotulo, mais = {}) => ({ usuario: { id, rotulo }, construtor: [], ...mais });
const OUTROS = [pessoa('u2', 'Ana'), pessoa('u3', 'Bruno'), pessoa('u4', 'Sem acesso', { acoesDoModulo: () => [] })];
let servidor; let backend; let n = 0;
const montarServidor = (o = {}) => { servidor = criarServidorDoStudio({ outros: OUTROS, ...o }); };
beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear(); window.sessionStorage.clear();
  Object.assign(estado, { largura: 1280, rede: true, semResposta: false, conta: `cli-${Math.random().toString(36).slice(2, 9)}` });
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
    const r = (await servidor.responder(req)) ?? undefined;
    // O servidor gravou, mas a resposta se perdeu no caminho.
    if (estado.semResposta && req.method === 'POST' && req.path.endsWith('/comentarios')) { estado.semResposta = false; throw new TypeError('Failed to fetch'); }
    return r;
  });
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const documento = { formato: 1, tipo: 'modulo', nome: 'Encomenda', categoria: 'outros', titulo: ['c_cliente'], campos: [{ id: 'c_cliente', tipo: 'texto_curto', rotulo: 'Cliente' }], fluxo: { confirmacao: true } };
const semear = async (ate = 'todos') => (await servidor.semear({ pecas: [{ chave: 'modulo', documento }], ate, alterado_em: '2026-11-16T12:00:00.000Z' }))[0];
const op = () => `coment-${(n += 1)}-${Math.random()}`;
const EU = () => servidor.EU;
const outro = (id) => ({ ...EU(), ...OUTROS.find((x) => x.usuario.id === id) });
const onde = (modulo_id, ambiente = 'real') => ({ modulo_id, empresa_id: 'emp-1', ambiente });
const lancar = async (id, c_cliente, ambiente = 'real') => (await servidor.registros.executar(EU(), { operation_id: op(), acao: 'criar', ...onde(id, ambiente), versao_definicao: 1, registro_id: crypto.randomUUID(), valores: { c_cliente } })).registro;
const comentar = (quem, id, registro_id, texto, mais = {}) => servidor.comentarios.comentar(quem, { operation_id: op(), ...onde(id), registro_id, texto, ...mais });
const listar = (quem, id, registro_id, mais = {}) => servidor.comentarios.listar(quem, { ...onde(id), registro_id, ...mais });
const recusa = (codigo) => expect.objectContaining({ codigo });

describe('o serviço', () => {
  it('quem vê o registro lê e escreve; o registro não muda de versão nem de valor, e o histórico dele também não', async () => {
    const id = await semear();
    const r = await lancar(id, 'Ana');
    await comentar(outro('u2'), id, r.id, '  Falta a nota.  ');
    const { comentario } = await comentar(EU(), id, r.id, 'Já pedi.', { marcados: ['u2', 'u2'] });
    expect(comentario).toMatchObject({ autor: { id: 'u1', nome: 'Dono' }, texto: 'Já pedi.', marcados: [{ id: 'u2', nome: 'Ana' }], meu: true, apagado: false });
    expect((await listar(outro('u2'), id, r.id)).comentarios.map((c) => [c.autor.nome, c.texto, c.meu])).toEqual([['Dono', 'Já pedi.', false], ['Ana', 'Falta a nota.', true]]);
    const depois = (await servidor.registros.ler(EU(), { ...onde(id), registro_id: r.id })).registro;
    expect(depois).toEqual(r);
    expect((await servidor.registros.historico(EU(), { ...onde(id), registro_id: r.id })).passos.map((p) => p.feito)).toEqual(['criar']);
    await expect(listar(outro('u4'), id, r.id)).rejects.toEqual(recusa('sem_permissao'));
    await expect(comentar(outro('u4'), id, r.id, 'oi')).rejects.toEqual(recusa('sem_permissao'));
  });
  it('registro confirmado também se comenta; vazio, comprido, com controle ou marcando quem não vê o módulo, não', async () => {
    const id = await semear();
    const r = await lancar(id, 'Ana');
    await servidor.registros.executar(EU(), { operation_id: op(), acao: 'confirmar', ...onde(id), versao_definicao: 1, registro_id: r.id, versao_registro: 1 });
    await comentar(EU(), id, r.id, 'x'.repeat(2000));
    await expect(comentar(EU(), id, r.id, ' \n ')).rejects.toEqual(recusa('falta_texto'));
    await expect(comentar(EU(), id, r.id, 'x'.repeat(2001))).rejects.toEqual(recusa('comentario_invalido'));
    await expect(comentar(EU(), id, r.id, 'a\u0000b')).rejects.toEqual(recusa('comentario_invalido'));
    for (const marcados of [['u4'], ['u1'], ['nao-existe']]) await expect(comentar(EU(), id, r.id, 'oi', { marcados })).rejects.toEqual(recusa('pessoa_sem_acesso'));
    expect((await servidor.comentarios.pessoas(EU(), onde(id))).map((p) => p.nome)).toEqual(['Ana', 'Bruno']);
    expect((await listar(EU(), id, r.id)).comentarios).toHaveLength(1);
  });
  it('repetir o mesmo envio não duplica; só o autor apaga, e a linha fica sem o texto', async () => {
    const id = await semear();
    const r = await lancar(id, 'Ana');
    const pedido = { operation_id: op(), ...onde(id), registro_id: r.id, texto: 'uma vez', marcados: ['u3'] };
    const primeiro = await servidor.comentarios.comentar(EU(), pedido);
    expect(await servidor.comentarios.comentar(EU(), pedido)).toMatchObject({ repetido: true, comentario: { id: primeiro.comentario.id } });
    const apagar = (quem) => servidor.comentarios.apagar(quem, { operation_id: op(), ...onde(id), registro_id: r.id, comentario_id: primeiro.comentario.id });
    await expect(apagar(outro('u2'))).rejects.toEqual(recusa('so_o_autor_apaga'));
    await apagar(EU()); await apagar(EU());
    const { comentarios } = await listar(outro('u3'), id, r.id);
    expect(comentarios).toEqual([expect.objectContaining({ apagado: true, texto: null, marcados: [], autor: { id: 'u1', nome: 'Dono' } })]);
    // Nem a linha nem a trilha do sistema guardam o que se escreveu.
    const { comentarios: guardados, trilha } = servidor.armazem.ver('cli-1');
    expect(guardados).toHaveLength(1);
    expect(JSON.stringify([guardados, trilha])).not.toContain('uma vez');
    const outroRegistro = await lancar(id, 'Bruno');
    await expect(servidor.comentarios.apagar(EU(), { operation_id: op(), ...onde(id), registro_id: outroRegistro.id, comentario_id: primeiro.comentario.id })).rejects.toEqual(recusa('nao_encontrado'));
  });
  it('vem em páginas; teste e real não se misturam; quem foi marcado é avisado só no real', async () => {
    const id = await semear();
    const [r, deTeste] = [await lancar(id, 'Ana'), await lancar(id, 'Ana', 'teste')];
    for (let i = 1; i <= 5; i += 1) await comentar(EU(), id, r.id, `c${i}`);
    const p1 = await listar(EU(), id, r.id, { limite: 3 });
    const p2 = await listar(EU(), id, r.id, { limite: 3, cursor: p1.proximo });
    expect([p1.comentarios.map((c) => c.texto), p2.comentarios.map((c) => c.texto), p2.proximo]).toEqual([['c5', 'c4', 'c3'], ['c2', 'c1'], null]);
    // Em teste, a Ana não testa: não vê o registro, e por isso não se marca.
    await expect(comentar(EU(), id, deTeste.id, 'no teste', { ambiente: 'teste', marcados: ['u2'] })).rejects.toEqual(recusa('pessoa_sem_acesso'));
    await comentar(EU(), id, deTeste.id, 'no teste', { ambiente: 'teste' });
    await expect(listar(EU(), id, deTeste.id)).rejects.toEqual(recusa('nao_encontrado'));
    await expect(comentar(EU(), id, r.id, 'oi', { ambiente: 'teste' })).rejects.toEqual(recusa('nao_encontrado'));
    await comentar(EU(), id, r.id, 'veja', { marcados: ['u2'] });
    expect(servidor.armazem.ver('cli-1').avisos).toEqual([expect.objectContaining({ pessoas: ['u2'], titulo: 'Dono marcou você num comentário', texto: 'Encomenda nº 1: Ana' })]);
  });
});

const clicar = (el) => act(async () => { fireEvent.click(el); });
const abrirRegistro = async (id, nome = 'Ana', endereco = `/modulocriado?m=${id}`) => {
  const { default: Pagina } = await import('@/pages/ModuloCriado');
  const { default: ConfirmacaoHost } = await import('@/components/common/MaikeAvisosHost');
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, networkMode: 'always' } } });
  await act(async () => { render(<MemoryRouter initialEntries={[endereco]}><QueryClientProvider client={cliente}><Pagina /><ConfirmacaoHost /></QueryClientProvider></MemoryRouter>); });
  const achado = (await screen.findAllByText(nome))[0];
  await act(async () => { if (estado.largura < 640) fireEvent.doubleClick(screen.getAllByTestId('uso-linha-celular')[0]); else fireEvent.doubleClick(achado.closest('tr')); });
  await screen.findByTestId('uso-formulario');
};
const escrever = (texto) => act(async () => { fireEvent.change(screen.getByRole('textbox', { name: 'Escrever um comentário' }), { target: { value: texto } }); });
const linhas = () => screen.queryAllByTestId('uso-comentario');

describe('a tela', () => {
  for (const largura of [1280, 390]) it(`em ${largura} px: escreve, marca alguém, mostra o texto como texto e apaga o seu`, async () => {
    estado.largura = largura;
    const id = await semear();
    const r = await lancar(id, 'Ana');
    await comentar(outro('u2'), id, r.id, 'Falta a nota.');
    await abrirRegistro(id);
    const cartao = await screen.findByTestId('uso-comentarios');
    expect(await within(cartao).findByText('Falta a nota.')).toBeInTheDocument();
    expect(screen.getByTestId('uso-comentar')).toBeDisabled();
    await escrever('<b>Já pedi</b>\nchega amanhã');
    await clicar(await within(cartao).findByRole('combobox', { name: 'Marcar pessoas' }));
    // No celular é a folha de opções; no computador, a janela de marcar.
    const naJanela = (nome) => (largura < 640 ? screen.queryByRole('option', { name: nome }) : screen.queryByLabelText(nome));
    await waitFor(() => expect(naJanela('Bruno')).not.toBeNull());
    expect(naJanela('Sem acesso')).toBeNull();
    await clicar(naJanela('Bruno'));
    if (largura < 640) await clicar(screen.getByRole('button', { name: 'Concluir' }));
    await clicar(screen.getByTestId('uso-comentar'));
    await waitFor(() => expect(linhas()).toHaveLength(2));
    expect(linhas()[0]).toHaveTextContent('<b>Já pedi</b>');
    expect(linhas()[0]).toHaveTextContent('Marcou: Bruno');
    expect(linhas()[0].querySelector('b')).toHaveTextContent('Dono');
    expect(screen.getByRole('textbox', { name: 'Escrever um comentário' })).toHaveValue('');
    // O da Ana não tem menu: só ela o apaga.
    expect(within(linhas()[1]).queryByRole('button')).toBeNull();
    await clicar(within(linhas()[0]).getByRole('button', { name: 'Opções do comentário' }));
    await clicar(await screen.findByRole('menuitem', { name: 'Apagar' }));
    await clicar(await screen.findByRole('button', { name: 'Apagar' }));
    await waitFor(() => expect(linhas()[0]).toHaveTextContent('Comentário apagado'));
    expect(linhas()[0]).not.toHaveTextContent('Já pedi');
    expect(linhas()).toHaveLength(2);
  });
  it('a resposta se perde: o texto fica, e mandar de novo não duplica', async () => {
    const id = await semear();
    const r = await lancar(id, 'Ana');
    await abrirRegistro(id);
    await screen.findByText('Nenhum comentário ainda.');
    await escrever('uma vez só');
    estado.semResposta = true;
    await clicar(screen.getByTestId('uso-comentar'));
    expect((await screen.findAllByText('O comentário não foi enviado')).length).toBeGreaterThan(0);
    await clicar(screen.getByRole('button', { name: /^(OK|Entendi|Fechar)$/ }));
    expect(screen.getByRole('textbox', { name: 'Escrever um comentário' })).toHaveValue('uma vez só');
    await clicar(screen.getByTestId('uso-comentar'));
    await waitFor(() => expect(linhas()).toHaveLength(1));
    expect((await listar(EU(), id, r.id)).comentarios).toHaveLength(1);
  });
  it('sem internet, diz que comentar precisa dela; o que já se leu continua à vista', async () => {
    const id = await semear();
    const r = await lancar(id, 'Ana');
    await comentar(EU(), id, r.id, 'Falta a nota.');
    await abrirRegistro(id);
    await screen.findByText('Falta a nota.');
    await act(async () => { estado.rede = false; window.dispatchEvent(new Event('offline')); });
    expect(await screen.findByText('Comentar precisa de internet.')).toBeInTheDocument();
    expect(screen.getByText('Falta a nota.')).toBeInTheDocument();
    expect(screen.queryByTestId('uso-comentar')).toBeNull();
    expect(within(linhas()[0]).queryByRole('button')).toBeNull();
  });
  it('banco sem a tabela: o cartão não aparece, e o registro e o histórico seguem', async () => {
    montarServidor({ semTabelas: true });
    const id = await semear();
    const r = await lancar(id, 'Ana');
    await abrirRegistro(id);
    await waitFor(() => expect(backend.chamadas.some((c) => c.path === `/studio/registros/${r.id}/comentarios`)).toBe(true));
    await act(async () => {});
    expect(screen.queryByTestId('uso-comentarios')).toBeNull();
    expect(screen.getByTestId('uso-historico')).toBeInTheDocument();
    await expect(comentar(EU(), id, r.id, 'oi')).rejects.toEqual(recusa('comentarios_sem_banco'));
  });
});
