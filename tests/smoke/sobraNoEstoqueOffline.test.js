/**
 * D-PROD-443 — cocho, fatia 6: a sobra devolvida ao depósito no estoque que o APARELHO mostra (o que espera envio).
 *
 * O servidor faz a devolução (Entrada `devolucao_suplementacao`) no local e no produto da baixa do lançamento
 * anterior, e o cancelamento a desfaz. Sem internet, o aparelho prevê:
 *  SE-1 anterior ainda na fila, com baixa: a devolução entra no local da baixa dele; o comando que sobe NÃO leva a
 *       previsão (o corpo é o de sempre);
 *  SE-2 anterior no servidor, com o movimento da baixa na cópia do mapa: o local e o produto do movimento;
 *  SE-3 anterior no servidor, baixa fora da cópia: o palpite (produto do anterior + local do depósito do cocho);
 *  SE-4 anterior sem baixa, ou nada devolvido: nenhuma previsão (o payload é o de sempre);
 *  SE-5 o cancelamento sem internet do lançamento que devolveu: o saldo volta a baixa e tira a devolução.
 */

import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const API = 'https://backend.exemplo.invalido';
const EMP = 'emp-1';

const respostaJson = (status, corpo) => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => (corpo === undefined ? '' : JSON.stringify(corpo)),
});

let online = true;

const lote = (local = 'galpao', qtd = 100) => ({ id: `nf-${local}`, empresa_id: EMP, produto_id: 'prod-1', local_estoque_id: local, status: 'Disponivel', quantidade_disponivel: qtd, data_documento: '2026-01-01' });

/** Servidor falso: deduplica os comandos pelo operation_id. */
const servidor = () => {
  const s = { chamadas: /** @type {Array<{metodo: string, caminho: string, corpo: any}>} */ ([]), n: 0 };
  s.fetch = vi.fn(async (url, init = {}) => {
    const metodo = init.method || 'GET';
    const caminho = String(url).replace(`${API}/api/native`, '').split('?')[0];
    const corpo = init.body ? JSON.parse(init.body) : undefined;
    s.chamadas.push({ metodo, caminho, corpo });
    if (metodo === 'POST' && caminho === '/movimentacoes-estoque/comandos/saida-suplementacao') {
      return respostaJson(201, { committed: true, movimentacao: { id: `mov-${++s.n}`, valor_unitario: 2, quantidade: corpo.quantidade }, avisos: [] });
    }
    if (metodo === 'POST' && caminho === '/suplementacao-eventos/comandos/lancamento-com-lotes') {
      return respostaJson(201, { committed: true, evento: { ...corpo.evento, id: `ev-${++s.n}` }, devolucao: null });
    }
    if (metodo === 'GET') return respostaJson(200, []);
    return respostaJson(200, { committed: true });
  });
  return s;
};

let motorDoTeste = null;
/** @param {any[]|null} movimentosNaCopia a cópia de movimentações do mapa (null: a real) */
const carregar = async (movimentosNaCopia = null) => {
  if (movimentosNaCopia) {
    vi.doMock('@/services/mapaCacheService', async (importOriginal) => ({
      ...(await importOriginal()),
      getMapaCachedData: vi.fn(async (chave) => (chave === 'movimentacaoEstoque' ? movimentosNaCopia : [])),
    }));
  }
  const usuario = `usr_${Math.random().toString(36).slice(2, 8)}`;
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.sintetico', { lembrar: true });
  const cliente = `cli_${usuario}`;
  (await import('@/lib/offline/offlineTenant')).setOfflineTenant(cliente);
  const motor = await import('@/lib/offline/sincronizacao/motorDeSincronizacao');
  motorDoTeste = motor;
  motor.definirSessaoDaFila({ cliente_id: cliente, usuario_id: usuario });
  const sup = await import('@/services/suplementacaoService');
  const estoque = await import('@/services/estoqueAguardandoEnvioService');
  const cancelamento = await import('@/services/suplementacaoCancelamentoService');
  return { motor, sup, estoque, cancelamento };
};

const saidaCorpo = (quantidade, dia) => ({
  empresa_id: EMP, produto_id: 'prod-1', local_origem_id: 'galpao', local_origem_nome: 'GALPÃO', quantidade,
  area_id: 'a1', area_nome: 'PASTO 1', deposito_id: 'dep-1', ponto_suplementacao_id: 'c1', data_movimentacao: dia,
  observacoes: 'Saída automática para o cocho COCHO 1',
});
const evento = (quantidade, dia, extra = {}) => ({ empresa_id: EMP, ponto_suplementacao_id: 'c1', ponto_nome: 'COCHO 1', produto_id: 'prod-1', data_lancamento: dia, quantidade_total_kg: quantidade, sobra_kg: 0, ...extra });
/** A sobra do lançamento: mediu 40, descartou 20 (molhado), devolveu 10, ficam 10. */
const SOBRA = { sobra_medida_kg: 40, sobra_descartada_kg: 20, sobra_motivo_descarte: 'MOLHADO', sobra_devolvida_estoque_kg: 10, sobra_kg: 10 };

/** Lança sem internet (fica no aparelho). */
const lancarSemInternet = async (sup, operationId, dados) => {
  online = false;
  const r = await sup.registrarLancamentoDoCocho({ lotes: [], fechamento: null, ...dados }, { operationId });
  expect(r.aguardandoEnvio).toBe(true);
  return r;
};

const payloadNaFila = async (motor, operationId) =>
  (await motor.registrosDoAparelhoDoTipo('cocho.lancamento')).find((r) => r.operationId === operationId)?.payload;

const saldo = (lotes, local = 'galpao') => lotes.filter((l) => l.local_estoque_id === local).reduce((t, l) => t + l.quantidade_disponivel, 0);

beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv('VITE_MAIKE_API_URL', API);
  window.sessionStorage.clear();
  window.localStorage.clear();
  online = true;
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });
});

afterEach(() => {
  motorDoTeste?.definirSessaoDaFila(null);
  motorDoTeste = null;
  vi.doUnmock('@/services/mapaCacheService');
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('D-PROD-443 — a devolução da sobra no estoque que espera envio', () => {
  it('SE-1 anterior ainda na fila: a devolução entra no local da baixa dele; o comando não leva a previsão', async () => {
    const srv = servidor();
    vi.stubGlobal('fetch', srv.fetch);
    const { sup, estoque, motor } = await carregar();
    const r1 = await lancarSemInternet(sup, 'op-se1-0001', { saida: saidaCorpo(80, '2026-11-10'), evento: evento(80, '2026-11-10'), eventoAnterior: null });
    expect(r1.evento._baixaAguardando).toEqual({ produto_id: 'prod-1', local_id: 'galpao' });
    await lancarSemInternet(sup, 'op-se1-0002', { saida: saidaCorpo(15, '2026-11-12'), evento: evento(15, '2026-11-12', SOBRA), eventoAnterior: r1.evento, localDepositoId: 'outro' });
    expect((await payloadNaFila(motor, 'op-se1-0002')).devolucao_previa).toEqual({ produto_id: 'prod-1', local_id: 'galpao', quantidade: 10, data: '2026-11-12' });
    // 100 − 80 − 15 + 10 (a sobra devolvida; o descarte não volta).
    expect(saldo(await estoque.comEstoqueAguardandoEnvio([lote()], { copiaDe: null }))).toBe(15);

    online = true;
    expect((await motor.sincronizar()).aguardando).toBe(0);
    const comandos = srv.chamadas.filter((c) => c.caminho === '/suplementacao-eventos/comandos/lancamento-com-lotes');
    expect(comandos).toHaveLength(2);
    for (const c of comandos) {
      expect(Object.keys(c.corpo).every((k) => ['operation_id', 'evento', 'lotes', 'evento_anterior_id', 'fechamento_anterior'].includes(k))).toBe(true);
      expect(c.corpo.evento.devolucao_previa).toBeUndefined();
    }
  });

  it('SE-2 anterior no servidor, baixa na cópia do mapa: o local e o produto do movimento', async () => {
    vi.stubGlobal('fetch', servidor().fetch);
    const { sup, estoque, motor } = await carregar([{ id: 'mov-b', produto_id: 'prod-1', local_estoque_origem: 'galpao-b', quantidade: 80 }]);
    const anterior = { id: 'ev-1', empresa_id: EMP, ponto_suplementacao_id: 'c1', produto_id: 'prod-x', movimentacao_estoque_id: 'mov-b' };
    await lancarSemInternet(sup, 'op-se2-0001', { saida: null, evento: evento(0, '2026-11-12', SOBRA), eventoAnterior: anterior, localDepositoId: 'galpao' });
    expect((await payloadNaFila(motor, 'op-se2-0001')).devolucao_previa).toEqual({ produto_id: 'prod-1', local_id: 'galpao-b', quantidade: 10, data: '2026-11-12' });
    const lotes = await estoque.comEstoqueAguardandoEnvio([lote()], { copiaDe: null });
    expect([saldo(lotes), saldo(lotes, 'galpao-b')]).toEqual([100, 10]);
    expect(lotes.find((l) => l.local_estoque_id === 'galpao-b')).toMatchObject({ produto_id: 'prod-1', _aguardandoEnvio: true });
  });

  it('SE-3 anterior no servidor, baixa fora da cópia: o palpite (produto do anterior + depósito do cocho)', async () => {
    vi.stubGlobal('fetch', servidor().fetch);
    const { sup, motor } = await carregar([{ id: 'mov-outro', produto_id: 'prod-9', local_estoque_origem: 'x' }]);
    const anterior = { id: 'ev-1', empresa_id: EMP, ponto_suplementacao_id: 'c1', produto_id: 'prod-1', movimentacao_estoque_id: 'mov-b' };
    await lancarSemInternet(sup, 'op-se3-0001', { saida: null, evento: evento(0, '2026-11-12', SOBRA), eventoAnterior: anterior, localDepositoId: 'galpao' });
    expect((await payloadNaFila(motor, 'op-se3-0001')).devolucao_previa).toEqual({ produto_id: 'prod-1', local_id: 'galpao', quantidade: 10, data: '2026-11-12' });
    // Sem o local do depósito, nada de palpite.
    await lancarSemInternet(sup, 'op-se3-0002', { saida: null, evento: evento(0, '2026-11-13', SOBRA), eventoAnterior: anterior });
    expect(await payloadNaFila(motor, 'op-se3-0002')).not.toHaveProperty('devolucao_previa');
  });

  it('SE-4 anterior sem baixa, anterior na fila sem baixa, ou nada devolvido: nenhuma previsão', async () => {
    vi.stubGlobal('fetch', servidor().fetch);
    const { sup, motor } = await carregar([]);
    const semBaixa = { id: 'ev-1', empresa_id: EMP, produto_id: 'prod-1', movimentacao_estoque_id: null };
    await lancarSemInternet(sup, 'op-se4-0001', { saida: null, evento: evento(0, '2026-11-12', SOBRA), eventoAnterior: semBaixa, localDepositoId: 'galpao' });
    const naFilaSemBaixa = { id: 'aguardando:op-x', _aguardandoEnvio: true, _operationId: 'op-x', produto_id: 'prod-1' };
    expect(await sup.devolucaoPreviaDoLancamento({ evento: evento(0, '2026-11-12', SOBRA), eventoAnterior: naFilaSemBaixa, localDepositoId: 'galpao' })).toBeNull();
    const comBaixa = { ...semBaixa, movimentacao_estoque_id: 'mov-b' };
    await lancarSemInternet(sup, 'op-se4-0002', { saida: null, evento: evento(0, '2026-11-13', { ...SOBRA, sobra_devolvida_estoque_kg: 0 }), eventoAnterior: comBaixa, localDepositoId: 'galpao' });
    await lancarSemInternet(sup, 'op-se4-0003', { saida: null, evento: evento(0, '2026-11-14', SOBRA), eventoAnterior: null, localDepositoId: 'galpao' });
    for (const op of ['op-se4-0001', 'op-se4-0002', 'op-se4-0003']) expect(await payloadNaFila(motor, op)).not.toHaveProperty('devolucao_previa');
  });

  it('SE-5 cancelamento sem internet do lançamento que devolveu: volta a baixa e sai a devolução', async () => {
    vi.stubGlobal('fetch', servidor().fetch);
    const { cancelamento, estoque, motor } = await carregar([
      { id: 'mov-baixa', produto_id: 'prod-1', local_estoque_origem: 'galpao', quantidade: 30, data_movimentacao: '2026-11-12' },
      { id: 'mov-dev', produto_id: 'prod-1', local_estoque_destino: 'galpao-b', quantidade: '10.0000', data_movimentacao: '2026-11-12' },
    ]);
    online = false;
    const ev = { id: 'ev-2', empresa_id: EMP, ponto_suplementacao_id: 'c1', ponto_nome: 'COCHO 1', movimentacao_estoque_id: 'mov-baixa', devolucao_movimentacao_id: 'mov-dev', sobra_devolvida_estoque_kg: 10 };
    const r = await cancelamento.cancelarLancamentoCochoSemInternet({ evento: ev, motivo: 'errado', operationId: 'op-se5-0001' });
    expect(r.estado).toBe('aguardando');
    const lotes = await estoque.comEstoqueAguardandoEnvio([lote('galpao', 70), lote('galpao-b', 10)], { copiaDe: null });
    expect([saldo(lotes), saldo(lotes, 'galpao-b')]).toEqual([100, 0]);
    // Sem a devolução na cópia: só a baixa volta (a devolução sai quando o cancelamento subir).
    const semDev = await cancelamento.cancelarLancamentoCochoSemInternet({ evento: { ...ev, id: 'ev-3', devolucao_movimentacao_id: 'mov-nao' }, motivo: 'errado', operationId: 'op-se5-0002' });
    expect(semDev.estado).toBe('aguardando');
    const payloads = Object.fromEntries((await motor.registrosDoAparelhoDoTipo('cocho.cancelamento')).map((x) => [x.operationId, x.payload]));
    expect(payloads['op-se5-0001'].estorno_devolucao).toEqual({ produto_id: 'prod-1', local_id: 'galpao-b', quantidade: 10, data: '2026-11-12' });
    expect(payloads['op-se5-0002']).not.toHaveProperty('estorno_devolucao');
  });
});
