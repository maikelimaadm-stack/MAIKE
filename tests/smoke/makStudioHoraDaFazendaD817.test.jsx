/**
 * D-PROD-817 — dia e hora no relógio da fazenda aberta, e não no do aparelho: a lista, o campo e o que se grava. Dados inventados.
 */
import 'fake-indexeddb/auto';
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { API_FAKE, instalarBackendFake } from './fixtures/gestaoBackendFake.js';
import { criarServidorDoStudio } from '../apoio/servidorDoStudio.js';
import { doCampoDeInstante, horaDaFazenda, paraOCampoDeInstante, usarFusoDoStudio } from '@/domain/makStudio/horaDaFazenda';

const estado = vi.hoisted(() => ({ largura: 1280, conta: 'cli-1', rede: true, empresas: /** @type {any} */ (null) }));
vi.mock('@/lib/AuthContext', () => ({ useAuth: () => ({ clienteId: estado.conta, user: { id: 'u1', nome: 'Dono' } }) }));
vi.mock('@/services/sessionService', async (importOriginal) => ({
  .../** @type {any} */ (await importOriginal()), getCachedUser: () => ({ id: 'u1', login: 'dono', mak_studio: true, administrador_fazenda: true }),
  getCurrentUser: vi.fn(async () => ({ login: 'dono', cliente_id: estado.conta, role: 'admin' })), carregarPermissaoEfetiva: vi.fn(async () => null),
}));
vi.mock('@/services/empresaService', async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), listEmpresas: async () => { await estado.empresas; return [{ id: 'emp-1', apelido: 'Demonstração', fuso_horario: 'Asia/Tokyo' }]; } }));

let servidor; let backend; let n = 0;
const montarServidor = (o = {}) => { servidor = criarServidorDoStudio(o); };
beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv('VITE_MAIKE_API_URL', API_FAKE);
  window.localStorage.clear(); window.sessionStorage.clear();
  Object.assign(estado, { largura: 1280, rede: true, conta: `cli-${Math.random().toString(36).slice(2, 9)}` });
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
    return (await servidor.responder(req)) ?? undefined;
  });
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

const documento = {
  formato: 1, tipo: 'modulo', nome: 'Visita', categoria: 'outros', titulo: ['c_quem'],
  campos: [{ id: 'c_quem', tipo: 'texto_curto', rotulo: 'Quem' }, { id: 'c_quando', tipo: 'data_hora', rotulo: 'Quando' }],
};
const abrir = async (id, mais = '') => {
  const { default: Pagina } = await import('@/pages/ModuloCriado');
  const cliente = new QueryClient({ defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, networkMode: 'always' } } });
  render(<MemoryRouter initialEntries={[`/modulocriado?m=${id}${mais}`]}><QueryClientProvider client={cliente}><Pagina /></QueryClientProvider></MemoryRouter>);
};
const semear = async () => (await servidor.semear({ pecas: [{ chave: 'modulo', documento }], ate: 'todos', alterado_em: '2026-11-16T12:00:00.000Z' }))[0];

describe('as contas', () => {
  afterEach(() => usarFusoDoStudio(null));
  it('mostra, leva ao campo e traz de volta no fuso da fazenda; vazio ou torto não vira hora', () => {
    usarFusoDoStudio('Asia/Tokyo');
    expect(horaDaFazenda(new Date('2026-11-16T20:30:00.000Z'))).toMatch(/^17\/11\/2026,? 05:30$/);
    expect(paraOCampoDeInstante('2026-11-16T20:30:00.000Z')).toBe('2026-11-17T05:30');
    expect(doCampoDeInstante('2026-11-17T05:30')).toBe('2026-11-16T20:30:00.000Z');
    expect([paraOCampoDeInstante(null), paraOCampoDeInstante('x'), doCampoDeInstante(''), doCampoDeInstante('x')]).toEqual(['', '', null, null]);
  });
  it('ida e volta em todas as horas do ano em que o relógio muda, e meia-noite é 00', () => {
    usarFusoDoStudio('America/New_York');
    for (let ms = Date.UTC(2026, 0, 1); ms < Date.UTC(2027, 0, 1); ms += 3600000) {
      const naTela = paraOCampoDeInstante(new Date(ms).toISOString());
      expect(paraOCampoDeInstante(doCampoDeInstante(naTela))).toBe(naTela);
    }
    expect(paraOCampoDeInstante('2026-01-01T05:00:00.000Z')).toBe('2026-01-01T00:00');
  });
  it('fuso que o aparelho não conhece, ou nenhum: vale o do aparelho', () => {
    const d = new Date(2026, 10, 16, 9, 5);
    for (const fuso of ['Terra/Do_Nunca', null, undefined, '']) {
      usarFusoDoStudio(fuso);
      expect(paraOCampoDeInstante(d.toISOString())).toBe('2026-11-16T09:05');
      expect(doCampoDeInstante('2026-11-16T09:05')).toBe(d.toISOString());
    }
  });
});

describe('na tela', () => {
  it('a lista mostra a hora da fazenda, também quando o fuso dela chega depois da lista', async () => {
    const id = await semear();
    await servidor.registros.executar(servidor.EU, { operation_id: 'hora-1', acao: 'criar', modulo_id: id, empresa_id: 'emp-1', ambiente: 'real', versao_definicao: 1, registro_id: crypto.randomUUID(), valores: { c_quem: 'Ana', c_quando: '2026-11-16T20:30:00.000Z' } });
    let chegar = () => {};
    estado.empresas = new Promise((r) => { chegar = () => r(undefined); });
    await abrir(id);
    await screen.findAllByText(/Ana/);
    expect(screen.queryByText(/17\/11\/2026,? 05:30/)).toBeNull();
    chegar();
    expect(await screen.findByText(/17\/11\/2026,? 05:30/)).toBeTruthy();
  });
  it('o que se digita no campo é gravado como a hora de lá', async () => {
    const id = await semear();
    await abrir(id, '&lancar=1');
    const campo = await screen.findByLabelText(/Quando/);
    fireEvent.change(campo, { target: { value: '2026-11-17T05:30' } });
    expect(campo).toHaveProperty('value', '2026-11-17T05:30');
    fireEvent.click(screen.getAllByRole('button', { name: /^Salvar/ })[0]);
    await waitFor(() => expect(Object.values(servidor.armazem.ver('cli-1').registros).map((/** @type {any} */ r) => r.valores.c_quando)).toEqual(['2026-11-16T20:30:00.000Z']));
  });
});
