/**
 * D-PROD-296 — transferência entre depósitos sem internet e o saldo do
 * aparelho descontando o que espera envio.
 *
 * Cadeia real `suplementacaoEstoqueService → motor → fila (IndexedDB em
 * memória) → comando → nativeHttpClient`, com `fetch` substituído.
 */

import 'fake-indexeddb/auto';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const API = 'https://backend.exemplo.invalido';
const EMP = 'emp-1';
const PRODUTO = { id: 'prod-1', nome_produto: 'SAL', unidade_medida: 'KG' };

const respostaJson = (status, corpo) => ({
  ok: status >= 200 && status < 300,
  status,
  text: async () => (corpo === undefined ? '' : JSON.stringify(corpo)),
});

const lotes = () => [
  { id: 'l-antigo', empresa_id: EMP, produto_id: 'prod-1', local_estoque_id: 'galpao', status: 'Disponivel', quantidade_disponivel: 60, custo_unitario: 2, data_documento: '2026-01-01', numero_documento: 'NF1' },
  { id: 'l-novo', empresa_id: EMP, produto_id: 'prod-1', local_estoque_id: 'galpao', status: 'Disponivel', quantidade_disponivel: 40, custo_unitario: 3, data_documento: '2026-02-01', numero_documento: 'NF2' },
];

let online = true;
/** O motor de cada teste: o módulo é recarregado a cada um, e o anterior continua vivo com o envio que agendou. */
let motorDoTeste = null;

const carregar = async () => {
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.sintetico', { lembrar: true });
  (await import('@/lib/offline/offlineTenant')).setOfflineTenant('cli_1');
  const motor = await import('@/lib/offline/sincronizacao/motorDeSincronizacao');
  motorDoTeste = motor;
  motor.definirSessaoDaFila({ cliente_id: 'cli_1', usuario_id: 'usr_1' });
  const estoque = await import('@/services/suplementacaoEstoqueService');
  const visao = await import('@/services/estoqueAguardandoEnvioService');
  return { motor, estoque, visao };
};

const transferir = (estoque, extra = {}) =>
  estoque.registrarTransferenciaEntreLocais({
    empresaId: EMP, produto: PRODUTO, quantidade: 70,
    localOrigemId: 'galpao', localOrigemNome: 'GALPÃO', localDestinoId: 'deposito-2', localDestinoNome: 'DEPÓSITO 2',
    lotesNota: lotes(), dataMovimentacao: '2026-11-20', ...extra,
  });

beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv('VITE_MAIKE_API_URL', API);
  window.sessionStorage.clear();
  window.localStorage.clear();
  online = true;
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });
  await new Promise((r) => {
    const pedido = indexedDB.deleteDatabase('maike_fila_envio');
    pedido.onsuccess = pedido.onerror = pedido.onblocked = () => r(undefined);
  });
});

afterEach(() => {
  // Sem dono, o motor não envia nada: o envio agendado por este teste não dispara dentro do seguinte.
  motorDoTeste?.definirSessaoDaFila(null);
  motorDoTeste = null;
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('D-PROD-296 — saldo do aparelho com o que espera envio (regra pura)', () => {
  it('ET-01 a saída consome os lotes da origem em FIFO e a entrada vira lote do destino', async () => {
    const { aplicarMovimentosAosLotes } = await import('@/services/estoqueAguardandoEnvioService');
    const originais = lotes();
    const r = aplicarMovimentosAosLotes(originais, [
      { operationId: 'op-1', empresa_id: EMP, produto_id: 'prod-1', quantidade: 70, local_origem_id: 'galpao', local_destino_id: 'deposito-2', data: '2026-11-20' },
    ]);
    expect(r.find((l) => l.id === 'l-antigo').quantidade_disponivel).toBe(0);
    expect(r.find((l) => l.id === 'l-novo').quantidade_disponivel).toBe(30);
    expect(r.find((l) => l.id === 'aguardando:op-1')).toMatchObject({ local_estoque_id: 'deposito-2', quantidade_disponivel: 70, _aguardandoEnvio: true, status: 'Disponivel' });
    expect(originais[0].quantidade_disponivel).toBe(60); // a lista recebida não muda
  });
});

describe('D-PROD-296 — transferência entre depósitos sem internet', () => {
  it('ET-02 com internet: vai direto ao comando, com operation_id', async () => {
    const { estoque } = await carregar();
    const fetchMock = vi.fn().mockResolvedValue(respostaJson(201, { committed: true, movimentacao_saida: { id: 'ms' }, movimentacao_entrada: { id: 'me' } }));
    vi.stubGlobal('fetch', fetchMock);
    const r = await transferir(estoque);
    expect(r.aguardandoEnvio).toBe(false);
    expect(r.movimentacaoSaida).toEqual({ id: 'ms' });
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(`${API}/api/native/movimentacoes-estoque/comandos/transferencia-locais`);
    expect(JSON.parse(init.body)).toMatchObject({ empresa_id: EMP, quantidade: 70, local_origem_id: 'galpao', operation_id: expect.any(String) });
  });

  it('ET-03 sem internet: fica no aparelho; o saldo já mostra a saída e a entrada; sobe depois com o mesmo código', async () => {
    const { estoque, visao, motor } = await carregar();
    online = false;
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const r = await transferir(estoque);
    expect(r.aguardandoEnvio).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();

    const visto = await visao.comEstoqueAguardandoEnvio(lotes());
    const saldo = (local) => visto.filter((l) => l.local_estoque_id === local).reduce((t, l) => t + l.quantidade_disponivel, 0);
    expect(saldo('galpao')).toBe(30);
    expect(saldo('deposito-2')).toBe(70);

    online = true;
    fetchMock.mockResolvedValue(respostaJson(201, { committed: true }));
    await motor.sincronizar();
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).operation_id).toBe(r.operation_id);
    // Chegou ao servidor: o aparelho não aplica mais (o servidor já tem).
    const depois = await visao.comEstoqueAguardandoEnvio(lotes());
    expect(depois).toEqual(lotes());
  });

  it('ET-04 o saldo do aparelho barra a 2ª transferência que não cabe mais (antes de guardar)', async () => {
    const { estoque, visao } = await carregar();
    online = false;
    vi.stubGlobal('fetch', vi.fn());
    await transferir(estoque);
    const lotesDoAparelho = await visao.comEstoqueAguardandoEnvio(lotes());
    await expect(transferir(estoque, { quantidade: 50, lotesNota: lotesDoAparelho })).rejects.toBeTruthy();
  });

  it('ET-05 reenviar o MESMO código (a tela tentou de novo) não guarda duas vezes', async () => {
    const { estoque, motor } = await carregar();
    // Conta própria: o IndexedDB em memória pode guardar itens de outro caso.
    motor.definirSessaoDaFila({ cliente_id: 'cli_et05', usuario_id: 'usr_et05' });
    online = false;
    vi.stubGlobal('fetch', vi.fn());
    const a = await transferir(estoque, { operationId: 'transf-abc-12345' });
    const b = await transferir(estoque, { operationId: 'transf-abc-12345' });
    expect([a.aguardandoEnvio, b.aguardandoEnvio]).toEqual([true, true]);
    expect((await motor.resumoDaFila()).aguardando).toBe(1);
  });

  it('ET-06 D-PROD-298: a transferência que não subiu aparece no depósito, edita (mesmo código) e exclui', async () => {
    const { estoque, motor } = await carregar();
    motor.definirSessaoDaFila({ cliente_id: 'cli_et06', usuario_id: 'usr_et06' });
    online = false;
    vi.stubGlobal('fetch', vi.fn());
    const r = await transferir(estoque, { operationId: 'transf-et06-0001', observacoes: 'levei de caminhonete' });
    const [item] = await estoque.transferenciasAguardandoDoLocal('deposito-2');
    expect(item).toMatchObject({ operationId: 'transf-et06-0001', direcao: 'entrada', quantidade: 70, observacoes: 'levei de caminhonete' });
    expect((await estoque.transferenciasAguardandoDoLocal('galpao'))[0].direcao).toBe('saida');

    await estoque.transferenciaAguardandoPodeEditar(r.operation_id);
    await transferir(estoque, { quantidade: 40, operationId: r.operation_id, edicao: r.operation_id });
    const [editado] = await estoque.transferenciasAguardandoDoLocal('deposito-2');
    expect(editado).toMatchObject({ operationId: 'transf-et06-0001', quantidade: 40 });
    expect((await motor.resumoDaFila()).aguardando).toBe(1);

    await estoque.descartarTransferenciaAguardando(r.operation_id);
    expect(await estoque.transferenciasAguardandoDoLocal('deposito-2')).toEqual([]);
  });

  it('ET-07 D-PROD-298: excluir SEM internet a transferência que já está no servidor: some do histórico, o saldo volta; sobe depois', async () => {
    const { estoque, motor } = await carregar();
    motor.definirSessaoDaFila({ cliente_id: 'cli_et07', usuario_id: 'usr_et07' });
    const visao = await import('@/services/estoqueAguardandoEnvioService');
    const canc = await import('@/services/cancelamentosAguardandoService');
    const saida = { id: 'ms-1', empresa_id: EMP, produto_id: 'prod-1', quantidade: 30, local_estoque_origem: 'galpao', local_estoque_destino: 'deposito-2', movimentacao_grupo_id: 'g1', tipo_detalhado: 'transferencia_enviada', status: 'Ativa' };
    const entrada = { ...saida, id: 'me-1', tipo_detalhado: 'transferencia_recebida' };
    online = false;
    const fetchMock = vi.fn().mockResolvedValue(respostaJson(201, { committed: true }));
    vi.stubGlobal('fetch', fetchMock);
    const r = await estoque.cancelarTransferenciaSemInternet({ movimento: saida, empresaId: EMP, motivo: 'Lançada errada', operationId: 'op-canct-0001' });
    expect(r.estado).toBe('aguardando');
    expect((await canc.comTransferenciasCanceladasAguardando([saida, entrada])).map((m) => m.status)).toEqual(['Estornada', 'Estornada']);
    const lotes = await visao.comEstoqueAguardandoEnvio([
      { id: 'l-dep', empresa_id: EMP, produto_id: 'prod-1', local_estoque_id: 'deposito-2', status: 'Disponivel', quantidade_disponivel: 30, data_documento: '2026-11-01' },
    ]);
    const saldo = (local) => lotes.filter((l) => l.local_estoque_id === local).reduce((t, l) => t + l.quantidade_disponivel, 0);
    expect([saldo('deposito-2'), saldo('galpao')]).toEqual([0, 30]);

    online = true;
    await motor.sincronizar();
    const [url, init] = fetchMock.mock.calls.find((c) => String(c[0]).includes('/cancelar-transferencia'));
    expect(url).toBe(`${API}/api/native/movimentacoes-estoque/ms-1/cancelar-transferencia`);
    expect(JSON.parse(init.body)).toMatchObject({ empresa_id: EMP, operation_id: 'op-canct-0001', motivo: 'Lançada errada' });
  });
});


describe('D-PROD-301 — o que espera envio aparece no histórico do depósito', () => {
  it('ET-08 a transferência sem internet aparece nas duas pontas com "aguardando envio" e sai quando sobe', async () => {
    const { estoque, motor } = await carregar();
    motor.definirSessaoDaFila({ cliente_id: 'cli_et08', usuario_id: 'usr_et08' });
    (await import('@/lib/offline/offlineTenant')).setOfflineTenant('cli_et08');
    const { movimentacoesDoHistoricoDeposito } = await import('@/components/suplementacao/HistoricoDepositoSuplementacao');
    const { getMapaCachedData } = await import('@/services/mapaCacheService');
    online = false;
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const r = await transferir(estoque, { operationId: 'transf-et08-0001', observacoes: 'carreta' });

    const movs = await getMapaCachedData('movimentacaoEstoque', EMP);
    const noGalpao = movimentacoesDoHistoricoDeposito(movs, { empresaId: EMP, localEstoqueId: 'galpao' });
    const noDeposito = movimentacoesDoHistoricoDeposito(movs, { empresaId: EMP, localEstoqueId: 'deposito-2' });
    expect(noGalpao).toHaveLength(1);
    expect(noGalpao[0]).toMatchObject({ tipo_detalhado: 'transferencia_enviada', quantidade: 70, _aguardandoEnvio: true, observacoes: 'carreta', local_destino: 'DEPÓSITO 2' });
    expect(noDeposito).toHaveLength(1);
    expect(noDeposito[0]).toMatchObject({ tipo_detalhado: 'transferencia_recebida', _aguardandoEnvio: true, local_origem: 'GALPÃO' });

    online = true;
    fetchMock.mockResolvedValue(respostaJson(201, { committed: true }));
    await motor.sincronizar();
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).operation_id).toBe(r.operation_id);
    const depois = await getMapaCachedData('movimentacaoEstoque', EMP);
    expect(depois.filter((m) => m._aguardandoEnvio)).toEqual([]);
  });
});

describe('D-PROD-310 — a unidade de conversão na transferência sem internet', () => {
  it('ET-09 a fila guarda a unidade e a quantidade digitada (aditivas), a edição reabre nelas e o envio sobe igual', async () => {
    const { estoque, motor } = await carregar();
    // Fila só deste teste: a limpeza do beforeEach pode ser bloqueada por uma conexão aberta de um teste anterior, e um
    // item que sobrou dele (mesmo depósito) seguraria estes na ordem por recurso. D-PROD-350: o dono da fila é a CONTA
    // (não mais a pessoa), então este teste usa uma conta própria, como o ET-05 a ET-08.
    motor.definirSessaoDaFila({ cliente_id: 'cli_et09', usuario_id: 'usr_et09' });
    (await import('@/lib/offline/offlineTenant')).setOfflineTenant('cli_et09');
    online = false;
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const r = await transferir(estoque, { quantidade: 50, unidadeLancamento: 'SACO', quantidadeLancamento: '2' });
    expect(r.aguardandoEnvio).toBe(true);
    const item = (await estoque.transferenciasAguardandoDoLocal('galpao')).find((t) => t.operationId === r.operation_id);
    expect(item).toMatchObject({ quantidade: 50, unidade_lancamento: 'SACO', quantidade_lancamento: '2' });
    // Sem unidade: nada novo no registro.
    const s = await transferir(estoque, { quantidade: 10 });
    const semUnidade = (await estoque.transferenciasAguardandoDoLocal('galpao')).find((t) => t.operationId === s.operation_id);
    expect(semUnidade).toMatchObject({ unidade_lancamento: null, quantidade_lancamento: null });
    // D-PROD-313: o histórico do depósito (o que espera envio) também mostra a digitada, nas duas pernas.
    const { movimentacoesAguardandoEnvio } = await import('@/services/historicoAguardandoEnvioService');
    const pendentes = await movimentacoesAguardandoEnvio();
    const pernas = pendentes.filter((m) => m._operationId === r.operation_id);
    expect(pernas.map((m) => [m.tipo_detalhado, m.unidade_lancamento, m.quantidade_lancamento])).toEqual([
      ['transferencia_enviada', 'SACO', '2'], ['transferencia_recebida', 'SACO', '2'],
    ]);
    expect(pendentes.filter((m) => m._operationId === s.operation_id).every((m) => m.unidade_lancamento === null && m.quantidade_lancamento === null)).toBe(true);
    online = true;
    fetchMock.mockResolvedValue(respostaJson(201, { committed: true }));
    await motor.sincronizar();
    const corpos = fetchMock.mock.calls.map((c) => JSON.parse(c[1].body));
    expect(corpos.find((c) => c.operation_id === r.operation_id)).toMatchObject({ quantidade: 50, unidade_lancamento: 'SACO', quantidade_lancamento: '2' });
    expect(corpos.find((c) => c.operation_id === s.operation_id)).not.toHaveProperty('unidade_lancamento');
  });
});

