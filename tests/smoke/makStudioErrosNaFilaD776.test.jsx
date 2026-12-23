/** D-PROD-776 — o envio que o servidor recusou: a lista pede atenção, e a correção leva junto o que já tinha sido digitado. Página, fila e porta reais. */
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
vi.mock('@/services/sessionService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), getCachedUser: () => ({ id: 'u1', login: 'dono', mak_studio: true, administrador_fazenda: true }) }));
vi.mock('@/services/empresaService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), listEmpresas: async () => [{ id: 'emp-1', apelido: 'Demonstração', fuso_horario: 'America/Cuiaba' }] }));

const cadastros = {
  produto: { ...Object.fromEntries(Array.from({ length: 260 }, (_, i) => [`p${i}`, { id: `p${i}`, rotulo: `Produto ${String(i).padStart(3, '0')}`, ativo: true, dados: { unidade: i ? 'KG' : 'L' }, listas: {} }])) },
  parceiro: { j1: { id: 'j1', rotulo: 'João Pereira', ativo: true, dados: {}, listas: {} }, c1: { id: 'c1', rotulo: 'Carlos Souza', ativo: true, dados: {}, listas: {} } },
  bem_patrimonial: { v2: { id: 'v2', rotulo: 'Caminhão 02', ativo: true, dados: { placa: 'ABC1D23' }, listas: {} } },
  usuario: { u1: { id: 'u1', rotulo: 'Dono', ativo: true, dados: {}, listas: {} } },
};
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
const TEXTO = (cid, rotulo, o = {}) => ({ id: cid, tipo: 'texto_curto', rotulo, ...o });

const novoSemInternet = async (nome = 'Ana') => { await botao('Nova visita'); await digitar('Nome', nome); await enviar(); await linhaDe(nome); };
const voltarInternet = () => act(async () => { estado.rede = true; window.dispatchEvent(new Event('online')); await motor.sincronizar(); });
const VISITA = { campos: [TEXTO('c_nome', 'Nome'), TEXTO('c_obs', 'Recado')], telas: { listagem: { colunas: [{ campo: 'c_nome' }, { campo: 'c_obs' }] } } };
const abrirVisita = async () => { await modulo(VISITA); };
const servico = async () => { const { usoDoStudio } = await import('@/services/usoDoStudioService'); return { usoDoStudio, m: (await usoDoStudio.disponiveis(QUEM)).find((x) => x.id === id) }; };

describe('versão e fila', () => {
  it('criado e corrigido sem internet, e o servidor recusa o lançamento: a lista pede atenção em vez de dizer que vai subir', async () => {
    await abrirVisita();
    backend = instalarBackendFake(async (req) => {
      if (!estado.rede) throw new TypeError('Failed to fetch');
      if (req.method === 'POST') return { status: 400, body: { code: 'REQUEST_VALIDATION_FAILED', message: 'não serve', details: { motivo: 'registro_invalido' }, request_id: 'r' } };
      return (await servidor.responder(req)) ?? undefined;
    });
    await abrirTela(`/modulocriado?m=${id}`);
    await screen.findAllByRole('button', { name: 'Nova visita' });
    await pausa(300);
    await cairInternet();
    await novoSemInternet();
    await abrirLinha('Ana');
    await editar();
    await digitar('Recado', 'corrigido');
    await enviar();
    await pausa(300);
    await voltarInternet();
    await pausa(600);
    cleanup();
    const { usoDoStudio, m } = await servico();
    const [r] = (await usoDoStudio.lista(m, QUEM)).registros;
    // Com o motivo à vista, a pessoa consegue corrigir pela tela.
    const corrigir = await usoDoStudio.salvar(m, QUEM, { acao: 'alterar', registro: r, entrada: { c_nome: 'Certo' } });
    const fila = (await motor.registrosDoAparelhoDoTipo('studio.registro')).map((i) => [i.payload.acao, i.estado]);
    expect({ estado: r._estado, corrigir: corrigir.estado ?? corrigir.codigo, fila }).toEqual({ estado: 'rejeitado', corrigir: 'registro_invalido', fila: [['criar', 'atencao']] });
  });
  it('mudança recusada de dois campos: corrigir um não joga fora o outro', async () => {
    await abrirVisita();
    await gravar({ c_nome: 'Ana', c_obs: 'a' });
    const { usoDoStudio, m } = await servico();
    const [antes] = (await usoDoStudio.lista(m, QUEM)).registros;
    let recusar = true;
    backend = instalarBackendFake(async (req) => {
      if (!estado.rede) throw new TypeError('Failed to fetch');
      if (recusar && req.method === 'POST') return { status: 400, body: { code: 'REQUEST_VALIDATION_FAILED', message: 'o recado não serve', details: { motivo: 'registro_invalido' }, request_id: 'r' } };
      return (await servidor.responder(req)) ?? undefined;
    });
    estado.rede = false;
    await usoDoStudio.salvar(m, QUEM, { acao: 'alterar', registro: antes, entrada: { c_nome: 'Ana Maria', c_obs: 'ruim' } });
    estado.rede = true;
    await motor.sincronizar();
    recusar = false;
    const [parado] = (await usoDoStudio.lista(m, QUEM)).registros;
    expect(parado._estado).toBe('rejeitado');
    // A lista mostra o que o servidor tem; o formulário volta com o que a pessoa digitou.
    expect(parado.valores.c_nome).toBe('Ana');
    await abrirTela(`/modulocriado?m=${id}`);
    await abrirLinha('Ana');
    await editar();
    expect([campo('Nome').value, campo('Recado').value]).toEqual(['Ana Maria', 'ruim']);
    cleanup();
    const r = await usoDoStudio.salvar(m, QUEM, { acao: 'alterar', registro: parado, entrada: { c_obs: 'bom' } });
    expect(r.registro.valores).toMatchObject({ c_nome: 'Ana Maria', c_obs: 'bom' });
  });
});
