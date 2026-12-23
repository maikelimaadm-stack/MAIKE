/**
 * D-PROD-787 — salvar, confirmar, excluir e enviar num módulo criado no MAK Studio: página, motor Base1, cópia, fila e porta reais do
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

const estado = vi.hoisted(() => ({ rede: true, largura: 1280, conta: 'cli-1' }));
vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: estado.conta, user: { id: 'u1', nome: 'Dono' } }) }));
// A chave do servidor vem do usuário da sessão guardado no aparelho, não do AuthContext.
vi.mock('@/services/sessionService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), getCachedUser: () => ({ id: 'u1', login: 'dono', mak_studio: true, administrador_fazenda: true }) }));
vi.mock('@/services/empresaService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), listEmpresas: async () => [{ id: 'emp-1', apelido: 'Demonstração', fuso_horario: 'America/Cuiaba' }] }));

const cadastros = { produto: { p1: { id: 'p1', rotulo: 'Produto 001', ativo: true, dados: { unidade: 'KG' }, listas: {} } } };
let servidor; let backend; let id; let motor; let n = 0;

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

const novoSemInternet = async () => { await botao('Nova visita'); await digitar('Nome', 'Ana'); await enviar(); await linhaDe('Ana'); };
const voltarInternet = () => act(async () => { estado.rede = true; window.dispatchEvent(new Event('online')); await motor.sincronizar(); });
const VISITA = { campos: [TEXTO('c_nome', 'Nome'), TEXTO('c_obs', 'Recado')], telas: { listagem: { colunas: [{ campo: 'c_nome' }, { campo: 'c_obs' }] } } };
const servico = async () => { const { usoDoStudio } = await import('@/services/usoDoStudioService'); return { usoDoStudio, m: (await usoDoStudio.disponiveis(QUEM)).find((x) => x.id === id) }; };

describe('versão e fila', () => {
  it('no celular com sinal fraco, tocar duas vezes em Confirmar não deixa o registro pedindo atenção', async () => {
    estado.largura = 390;
    await modulo({ ...VISITA, fluxo: { confirmacao: true } });
    await gravar({ c_nome: 'Ana' });
    backend = instalarBackendFake(async (req) => {
      if (req.method === 'POST') await new Promise((r) => { setTimeout(r, 400); });
      return (await servidor.responder(req)) ?? undefined;
    });
    await abrirTela();
    const [linha] = await screen.findAllByTestId('uso-linha-celular');
    await clicar(linha);
    const confirmar = () => [...document.querySelectorAll('.mk-dial__item')].find((x) => /^Confirmar/.test(x.textContent));
    await waitFor(() => expect(confirmar()).toBeTruthy());
    await clicar(confirmar());
    await pausa(100);
    const segundo = confirmar();
    if (segundo && !segundo.disabled) await clicar(segundo);
    await pausa(800);
    await act(async () => { await motor.sincronizar(); });
    await pausa(600);
    const fila = (await motor.registrosDoAparelhoDoTipo('studio.registro')).map((i) => [i.payload.acao, i.estado]);
    expect(fila).toEqual([['confirmar', 'enviado']]);
  });
  it('o sinal volta com a edição aberta: salvar é aceito, sem dizer que outra pessoa mudou', async () => {
    await modulo(VISITA);
    await abrirTela();
    await screen.findAllByRole('button', { name: 'Nova visita' });
    await pausa(300);
    await cairInternet();
    await novoSemInternet();
    await abrirLinha('Ana');
    await botao('Editar');
    await digitar('Recado', 'chegou bem');
    await voltarInternet();
    await pausa(600);
    await enviar();
    await waitFor(() => expect(gravados()).toHaveLength(2));
    expect(document.body.textContent).not.toMatch(/mudado por outra pessoa/i);
    expect(gravados().map((c) => [c.body.acao, c.body.versao_registro])).toEqual([['criar', undefined], ['alterar', 1]]);
  });
  it('o envio é recusado com a edição aberta: salvar corrige o mesmo lançamento, com tudo o que já tinha sido digitado', async () => {
    await modulo(VISITA);
    let recusar = true;
    backend = instalarBackendFake(async (req) => {
      if (!estado.rede) throw new TypeError('Failed to fetch');
      if (recusar && req.method === 'POST') return { status: 400, body: { code: 'REQUEST_VALIDATION_FAILED', message: 'não serve', details: { motivo: 'registro_invalido' }, request_id: 'r' } };
      return (await servidor.responder(req)) ?? undefined;
    });
    await abrirTela();
    await screen.findAllByRole('button', { name: 'Nova visita' });
    await pausa(300);
    await cairInternet();
    await novoSemInternet();
    await abrirLinha('Ana');
    await botao('Editar');
    await digitar('Recado', 'agora serve');
    await voltarInternet();
    await pausa(600);
    recusar = false;
    await enviar();
    await waitFor(() => expect(gravados().at(-1).body).toMatchObject({ acao: 'criar', valores: { c_nome: 'Ana', c_obs: 'agora serve' } }));
    await waitFor(async () => expect((await motor.registrosDoAparelhoDoTipo('studio.registro')).map((i) => i.estado)).toEqual(['enviado']));
  });
  it('exportar só funciona para quem tem a permissão', async () => {
    await modulo(VISITA);
    await gravar({ c_nome: 'Ana' });
    const exportar = async () => {
      await abrirTela();
      await linhaDe('Ana');
      await botao('Mais opções');
      return screen.findByRole('menuitem', { name: 'Exportar (CSV)' });
    };
    expect(await exportar()).toBeDisabled();
    cleanup();
    // O administrador tem todas as ações do módulo.
    const { acoesDoModulo } = servidor.EU;
    servidor.EU.acoesDoModulo = () => [...acoesDoModulo(), 'exportar'];
    try { expect(await exportar()).toBeEnabled(); } finally { servidor.EU.acoesDoModulo = acoesDoModulo; }
  });
  it('excluir vários: um que falha não segura os outros, e a tela diz qual ficou', async () => {
    await modulo(VISITA);
    for (const c_nome of ['Ana', 'Beto', 'Caio']) await gravar({ c_nome });
    const { usoDoStudio, m } = await servico();
    const ruim = (await usoDoStudio.lista(m, QUEM)).registros.find((r) => r.valores.c_nome === 'Caio').id;
    backend = instalarBackendFake(async (req) => {
      if (req.method === 'POST' && req.body.registro_id === ruim) return { status: 409, body: { code: 'PLATAFORMA_CONFLITO', message: 'este registro foi mudado por outra pessoa', details: { motivo: 'registro_desatualizado' }, request_id: 'r' } };
      return (await servidor.responder(req)) ?? undefined;
    });
    await abrirTela();
    await linhaDe('Ana');
    await clicar(document.querySelector('thead [role="checkbox"], thead input[type="checkbox"]'));
    await botao('Excluir (3)');
    await clicar((await screen.findAllByRole('button', { name: 'Excluir' })).at(-1));
    await waitFor(() => expect(gravados()).toHaveLength(3));
    await waitFor(() => expect(document.body.textContent).toMatch(/1 registro não foi excluído.*Visita 3: Este registro foi mudado por outra pessoa\./));
    expect([...document.querySelectorAll('tbody tr')].map((x) => /Ana|Beto|Caio/.exec(x.textContent)?.[0]).filter(Boolean)).toEqual(['Caio']);
  });
  it('excluído por outra pessoa, o registro que eu lancei há pouco some daqui', async () => {
    await modulo({ ...VISITA, offline: { dados: { recorte: 'empresa', dias: null } } });
    const { usoDoStudio, m } = await servico();
    const r = await usoDoStudio.salvar(m, QUEM, { acao: 'criar', entrada: { c_nome: 'Ana' } });
    await servidor.registros.executar(servidor.EU, { operation_id: 'outra-9', acao: 'excluir', modulo_id: id, versao_definicao: 1, empresa_id: 'emp-1', ambiente: 'real', registro_id: r.registro_id, versao_registro: 1 });
    expect((await usoDoStudio.lista(m, QUEM)).registros).toEqual([]);
  });
});

describe('contagem', () => {
  it('a lista cortada diz quantos existem de verdade, e não quantos couberam', async () => {
    await modulo(VISITA);
    for (const c_nome of ['Ana', 'Beto', 'Caio']) await gravar({ c_nome });
    const { usoDoStudio, m } = await servico();
    // A tela usa esta quantidade no rodapé quando a lista passa do que cabe nela.
    expect((await usoDoStudio.lista(m, QUEM, { em: 'servidor', limite: 2 })).quantidade).toBe(3);
  });
});

describe('cópias do cadastro', () => {
  const COPIA = { campos: [{ id: 'c_tem', tipo: 'sim_nao', rotulo: 'Usou produto' }, { id: 'c_p', tipo: 'vinculo', alvo: 'produto', rotulo: 'Produto', visivel_se: { campo: 'c_tem', op: 'igual', valor: true } }, { id: 'c_u', tipo: 'texto_curto', rotulo: 'Unidade', somente_leitura: true, copiado_de: { vinculo: 'c_p', dado: 'unidade' } }] };
  it('condição que esconde o cadastro também limpa o que veio dele', async () => {
    await modulo(COPIA);
    const { usoDoStudio, m } = await servico();
    const r = await usoDoStudio.salvar(m, QUEM, { acao: 'criar', entrada: { c_tem: true, c_p: { id: 'p1', rotulo: 'Produto 001' } }, copias: { c_u: 'KG' } });
    const depois = await usoDoStudio.salvar(m, QUEM, { acao: 'alterar', registro: r.registro, entrada: { c_tem: false } });
    expect(depois.registro.valores).toMatchObject({ c_p: null, c_u: null });
  });
  it('trocar a máquina limpa o combustível e também a unidade que veio dele', async () => {
    const { escolherCadastro } = await import('../../compartilhado/makStudio/tela.js');
    const def = { campos: [{ id: 'c_m', tipo: 'vinculo', alvo: 'bem_patrimonial', rotulo: 'Máquina' }, { id: 'c_c', tipo: 'vinculo', alvo: 'produto', rotulo: 'Combustível', restrito_por: { vinculo: 'c_m', lista: 'combustiveis' } }, { id: 'c_u', tipo: 'texto_curto', rotulo: 'Unidade', somente_leitura: true, copiado_de: { vinculo: 'c_c', dado: 'unidade' } }] };
    const r = escolherCadastro(def, 'c_m', { id: 'v9', rotulo: 'Trator', listas: { combustiveis: ['p2'] } }, { c_m: { id: 'v2' }, c_c: { id: 'p0' }, c_u: 'L' });
    expect(r).toEqual({ entrada: { c_m: { id: 'v9', rotulo: 'Trator' }, c_c: null }, copias: { c_u: null } });
  });
});
