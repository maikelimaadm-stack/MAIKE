/**
 * D-PROD-691 — bebedouro, atividade, diário da máquina, manutenção (com peças) e abastecimento sem internet.
 *
 * Cadeia real `serviço → porta → motor → fila (IndexedDB em memória) → nativeHttpClient`, com `fetch` trocado por um
 * servidor falso que, como o de verdade, reconhece o `operation_id` repetido.
 */
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const API = 'https://backend.exemplo.invalido';
const EMP = 'emp-1';
const respostaJson = (/** @type {number} */ status, /** @type {any} */ corpo) => ({
  ok: status < 300, status, headers: new Headers({ 'content-type': 'application/json' }), text: async () => JSON.stringify(corpo),
});

let online = true;
/** @type {any} */
let motorDoTeste = null;
let conta = '';

const servidor = () => {
  const s = {
    /** @type {Array<{ metodo: string, caminho: string, corpo: any }>} */ chamadas: [],
    /** @type {Map<string, any>} */ gravados: new Map(),
    /** @type {Record<string, any>} */ leituras: {},
    perderResposta: 0,
    fetch: vi.fn(),
  };
  s.fetch = vi.fn(async (url, init = {}) => {
    const metodo = init.method || 'GET';
    const inteiro = String(url).replace(`${API}/api/native`, '');
    const caminho = inteiro.split('?')[0];
    const corpo = init.body ? JSON.parse(init.body) : undefined;
    s.chamadas.push({ metodo, caminho: metodo === 'GET' ? inteiro : caminho, corpo });
    if (metodo === 'GET') return respostaJson(200, s.leituras[inteiro] ?? s.leituras[caminho] ?? []);
    const codigo = corpo?.operation_id;
    if (codigo && !s.gravados.has(codigo)) s.gravados.set(codigo, { id: `srv-${s.gravados.size + 1}`, ...corpo });
    if (s.perderResposta) {
      s.perderResposta -= 1;
      throw new TypeError('Failed to fetch');
    }
    return respostaJson(201, codigo ? s.gravados.get(codigo) : { ok: true });
  });
  vi.stubGlobal('fetch', s.fetch);
  return s;
};

const abrirApp = async () => {
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.sintetico', { lembrar: true });
  (await import('@/lib/offline/offlineTenant')).setOfflineTenant(conta);
  const motor = await import('@/lib/offline/sincronizacao/motorDeSincronizacao');
  motorDoTeste = motor;
  motor.definirSessaoDaFila({ cliente_id: conta, usuario_id: 'usr_1' });
  return motor;
};
const escritas = (/** @type {ReturnType<typeof servidor>} */ s) => s.chamadas.filter((c) => c.metodo !== 'GET');

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('VITE_MAIKE_API_URL', API);
  window.localStorage.clear();
  window.sessionStorage.clear();
  online = true;
  conta = `cli_${Math.random().toString(36).slice(2, 8)}`;
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });
});
afterEach(() => {
  motorDoTeste?.definirSessaoDaFila(null);
  motorDoTeste = null;
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('D-PROD-691 — bebedouro', () => {
  const lancamento = { empresa_id: EMP, bebedouro_id: 'b1', bebedouro_nome: 'NORTE', tipo_lancamento: 'Limpeza', responsavel: 'Fulano', data_lancamento: '2026-12-20' };

  it('BSI-01 sem internet fica no aparelho e aparece na linha do tempo; ao voltar sobe na ordem, com o mesmo código, e avisa as telas', async () => {
    const s = servidor();
    const motor = await abrirApp();
    const svc = await import('@/services/bebedouroDataService');
    online = false;
    expect(await svc.criarHistorico(lancamento)).toMatchObject({ _aguardando: true });
    await svc.criarHistorico({ ...lancamento, tipo_lancamento: 'Inspeção' });
    const lista = await svc.listarHistorico(EMP, 'b1');
    expect(lista.map((h) => [h.tipo_lancamento, h._aguardando])).toEqual([['Inspeção', true], ['Limpeza', true]]);
    expect(escritas(s)).toEqual([]);

    const avisos = /** @type {string[]} */ ([]);
    const ouvir = (/** @type {any} */ e) => avisos.push(...(e.detail?.consultas ?? []));
    window.addEventListener(motor.EVENTO_FILA_DE_ENVIO, ouvir);
    online = true;
    expect(await motor.sincronizar()).toMatchObject({ aguardando: 0, atencao: 0 });
    window.removeEventListener(motor.EVENTO_FILA_DE_ENVIO, ouvir);
    expect(escritas(s).map((c) => c.corpo.tipo_lancamento)).toEqual(['Limpeza', 'Inspeção']);
    expect(new Set(escritas(s).map((c) => c.corpo.operation_id)).size).toBe(2);
    expect(avisos).toContain('bebedouro-historico');
  });

  it('BSI-02 excluir o que ainda não subiu tira da fila: nada vai para o servidor', async () => {
    const s = servidor();
    const motor = await abrirApp();
    const svc = await import('@/services/bebedouroDataService');
    online = false;
    await svc.criarHistorico(lancamento);
    const [item] = await svc.listarHistorico(EMP, 'b1');
    await svc.excluirHistorico(item.id);
    expect(await svc.listarHistorico(EMP, 'b1')).toEqual([]);
    online = true;
    await motor.sincronizar();
    expect(escritas(s)).toEqual([]);
  });

  it('BSI-03 a resposta se perde no caminho: o reenvio usa o mesmo código e o servidor não grava duas vezes', async () => {
    const s = servidor();
    const motor = await abrirApp();
    const svc = await import('@/services/bebedouroDataService');
    s.perderResposta = 1;
    expect(await svc.criarHistorico(lancamento)).toMatchObject({ _aguardando: true });
    await motor.liberarEsperaDeRede();
    await motor.sincronizar();
    expect(escritas(s)).toHaveLength(2);
    expect(s.gravados.size).toBe(1);
  });
});

describe('D-PROD-691 — atividade, diário e manutenção', () => {
  it('ASI-01 atividade sem planejamento, com produto e máquina: espera no aparelho e sobe sem os nomes da tela', async () => {
    const s = servidor();
    const motor = await abrirApp();
    const api = await import('@/apis/tarefas');
    online = false;
    const r = await api.lancarAtividadeAvulsa({
      empresa_id: EMP, tipo_atividade_id: 'tipo-1', area_id: 'a1', data: '2026-12-20', operation_id: 'op-atividade-1',
      produtos: [{ produto_id: 'p1', local_estoque_id: 'd1', quantidade: '5' }], tela: { empresa_id: EMP, tipo_nome: 'ROÇADA', onde_nome: 'PASTO 1', nomes: { p1: 'SAL' } },
    });
    expect(r).toEqual({ _aguardando: true });
    expect((await motor.resumoDaFila()).itens[0].rotulo).toBe('ROÇADA · PASTO 1 · 20/12/2026');
    online = true;
    await motor.sincronizar();
    const [envio] = escritas(s);
    expect(envio).toMatchObject({ metodo: 'POST', caminho: '/processos-area/avulsos', corpo: { operation_id: 'op-atividade-1', tipo_atividade_id: 'tipo-1' } });
    expect(envio.corpo).not.toHaveProperty('tela');
  });

  it('ASI-02 troca de implemento no diário: sobe o registro e depois troca na máquina do serviço', async () => {
    const s = servidor();
    const motor = await abrirApp();
    const svc = await import('@/services/maquinasServicoService');
    online = false;
    const r = await svc.lancarDiaDaMaquina({ maquina_servico_id: 'ms1', tipo: 'troca_implemento', data: '2026-12-20', implemento_bem_id: 'imp-2', operation_id: 'diario-teste-1', tela: { empresa_id: EMP, bem_nome: 'TRATOR' } });
    expect(r).toEqual({ _aguardando: true });
    online = true;
    await motor.sincronizar();
    expect(escritas(s).map((c) => [c.metodo, c.corpo.implemento_bem_id])).toEqual([['POST', 'imp-2'], ['PATCH', 'imp-2']]);
    expect(escritas(s)[0].corpo).not.toHaveProperty('tela');
  });

  it('ASI-03 a recusa de uma manutenção (peça sem saldo) não segura as outras e fica com o motivo', async () => {
    const s = servidor();
    const motor = await abrirApp();
    const svc = await import('@/services/manutencaoBemService');
    online = false;
    const base = { empresa_id: EMP, bem_id: 'bem-1', tipo: 'CORRETIVA', data_abertura: '2026-12-20', tela: { bem_nome: 'TRATOR' } };
    await svc.lancarManutencaoDoBem({ ...base, descricao: 'TROCA DE FILTRO', operation_id: 'manut-teste-1', pecas: [{ produto_id: 'p1', local_estoque_id: 'd1', quantidade: '2' }] });
    await svc.lancarManutencaoDoBem({ ...base, descricao: 'LAVAGEM', operation_id: 'manut-teste-2' });
    online = true;
    const normal = s.fetch.getMockImplementation();
    s.fetch.mockImplementation(async (url, init) =>
      init?.body?.includes('manut-teste-1') ? respostaJson(409, { code: 'ESTOQUE_SALDO_INSUFICIENTE', message: 'sem saldo' }) : /** @type {any} */ (normal)(url, init));
    expect(await motor.sincronizar()).toMatchObject({ aguardando: 0, atencao: 1 });
    expect([...s.gravados.keys()]).toEqual(['manut-teste-2']);
  });
});

describe('D-PROD-691 — abastecimento', () => {
  const form = {
    bem: { id: 'bem-1', codigo_frota: 'TP-02', nome: 'Trator' }, tanque_id: 't1', produto: { id: 'p1', nome: 'DIESEL S10', unidade_principal_estoque: 'L', tanques: [{ id: 't1' }] },
    local_estoque_id: 'd1', data_operacional: '2026-12-20', quantidade: '80', tanque_cheio: false,
  };

  it('CSI-01 sem internet: guarda sem a revisão, aparece primeiro na lista e sobe com o corpo da confirmação', async () => {
    const s = servidor();
    const motor = await abrirApp();
    const svc = await import('@/services/abastecimentoService');
    s.leituras['/patrimonio-abastecimentos'] = { items: [{ id: 'ab-1', status: 'CONFIRMADO', numero: '7' }], limit: 100, has_more: false, next_cursor: null };
    await svc.listarAbastecimentosPagina(EMP, { limit: 100 });
    online = false;
    expect(await svc.guardarAbastecimentoNoAparelho(EMP, form)).toEqual({ _aguardando: true });
    const pagina = await svc.listarAbastecimentosPagina(EMP, { limit: 100 });
    expect(pagina.items.map((/** @type {any} */ i) => i.status)).toEqual(['AGUARDANDO', 'CONFIRMADO']);
    expect(pagina.items[0]).toMatchObject({ bem: { nome: 'Trator' }, produto: { nome: 'DIESEL S10' }, quantidade: '80', unidade: 'L' });
    online = true;
    await motor.sincronizar();
    expect(escritas(s)).toHaveLength(1);
    expect(escritas(s)[0]).toMatchObject({ metodo: 'POST', caminho: '/patrimonio-abastecimentos', corpo: { empresa_id: EMP, bem_id: 'bem-1', quantidade: '80' } });
    expect(escritas(s)[0].corpo.operation_id).toBeTruthy();
  });

  it('CSI-02 a baixa de dados guarda o que o formulário lê de cada máquina e de cada produto', async () => {
    const s = servidor();
    await abrirApp();
    s.leituras['/patrimonio-abastecimentos-opcoes/bens'] = { itens: [{ id: 'bem-1' }], has_more: false, next_cursor: null };
    s.leituras['/patrimonio-abastecimentos-opcoes/produtos-do-bem'] = { bem: { id: 'bem-1' }, itens: [{ produto: { id: 'p1', nome: 'DIESEL' }, tanques: [] }], has_more: false, next_cursor: null };
    s.leituras['/patrimonio-abastecimentos-opcoes/locais'] = { itens: [{ id: 'd1', nome: 'GALPÃO' }] };
    const { baixarLeiturasDasTelas } = await import('@/apis/offline');
    await baixarLeiturasDasTelas(EMP);
    const svc = await import('@/services/abastecimentoService');
    online = false;
    s.fetch.mockClear();
    const bens = /** @type {any} */ (await svc.listarOpcoesAbastecimento('bens', EMP, { limit: 50, uso: 'formulario' }));
    expect(bens.itens.map((/** @type {any} */ b) => b.id)).toEqual(['bem-1']);
    expect((await svc.listarProdutosDoBem(EMP, 'bem-1', { limit: 50, q: 'die' })).itens).toHaveLength(1);
    expect((await svc.listarProdutosDoBem(EMP, 'bem-1', { limit: 50, q: 'arla' })).itens).toHaveLength(0);
    expect((/** @type {any} */ (await svc.listarOpcoesAbastecimento('locais', EMP, { produtoId: 'p1' }))).itens[0].id).toBe('d1');
  });
});

describe('D-PROD-691 — muitos dias e muitos registros', () => {
  it.each([7, 15])('DIAS-01 %i dias sem internet e o app atualizado no meio: nada se perde nem duplica', async (dias) => {
    const s = servidor();
    let motor = await abrirApp();
    const svc = await import('@/services/bebedouroDataService');
    online = false;
    const agora = Date.now();
    const relogio = vi.spyOn(Date, 'now');
    for (let d = 0; d < dias; d += 1) {
      relogio.mockReturnValue(agora + d * 86_400_000);
      await svc.criarHistorico({ empresa_id: EMP, bebedouro_id: `b${d % 3}`, tipo_lancamento: 'Inspeção', responsavel: 'Fulano', descricao: `dia ${d}` });
    }
    // O app fecha, atualiza e abre de novo: os módulos são outros, a fila do aparelho é a mesma.
    motor.definirSessaoDaFila(null);
    vi.resetModules();
    motor = await abrirApp();
    const { prepararTiposDeEnvio } = await import('@/lib/offline/sincronizacao/gatilhosDeSincronizacao');
    expect((await motor.resumoDaFila()).aguardando).toBe(dias);
    online = true;
    await prepararTiposDeEnvio();
    expect(await motor.sincronizar()).toMatchObject({ aguardando: 0, atencao: 0 });
    expect(escritas(s).map((c) => c.corpo.descricao)).toEqual(Array.from({ length: dias }, (_, d) => `dia ${d}`));
  });

  it('VOL-01 5.000 registros, com a rede caindo no meio: retoma de onde parou, sem duplicar e na ordem', async () => {
    const motor = await import('@/lib/offline/sincronizacao/motorDeSincronizacao');
    const { criarFilaEmMemoria } = await import('@/lib/offline/sincronizacao/filaDeEnvio');
    const { ApiError, API_ERROR_CODES } = await import('@/apis/_core/ApiError');
    let relogio = Date.parse('2026-12-01T12:00:00Z');
    const fila = criarFilaEmMemoria();
    motor.configurarMotorDeSincronizacao({ porta: fila, agora: () => relogio, online: () => online, sorteio: () => 1 });
    motor.definirSessaoDaFila({ cliente_id: 'c', usuario_id: 'u' });
    const gravados = /** @type {Map<string, number>} */ (new Map());
    let chamadas = 0;
    motor.registrarTipoDeEnvio({
      tipo: 'teste.volume', versao: 1, offline: true, independente: true,
      enviar: async (/** @type {any} */ p, /** @type {any} */ { operationId }) => {
        chamadas += 1;
        if (!gravados.has(operationId)) gravados.set(operationId, p.n);
        // A resposta do 2.500º se perde DEPOIS de o servidor gravar.
        if (chamadas === 2500) throw new ApiError(API_ERROR_CODES.PROVIDER_UNAVAILABLE, { operation: 't', resource: 'T' });
        return { id: p.n };
      },
    });
    online = false;
    await motor.enviarOuGuardar('teste.volume', { n: 0 });
    const [modelo] = await fila.listar();
    for (let n = 1; n < 5000; n += 1) await fila.gravar({ ...modelo, id: `op-${String(n).padStart(5, '0')}`, payload: { n }, sequencia: modelo.sequencia + n });
    online = true;
    expect(await motor.sincronizar()).toMatchObject({ aguardando: 2501 });
    relogio += 3_600_000;
    expect(await motor.sincronizar()).toMatchObject({ aguardando: 0, atencao: 0 });
    expect(chamadas).toBe(5001);
    expect([...gravados.values()]).toEqual(Array.from({ length: 5000 }, (_, n) => n));
  }, 60_000);

  it('VOL-02 a espera depois da queda de rede é sorteada, nunca maior que a de antes', async () => {
    const motor = await import('@/lib/offline/sincronizacao/motorDeSincronizacao');
    const { criarFilaEmMemoria } = await import('@/lib/offline/sincronizacao/filaDeEnvio');
    const { ApiError, API_ERROR_CODES } = await import('@/apis/_core/ApiError');
    const esperas = [];
    for (const sorteio of [0, 1]) {
      const fila = criarFilaEmMemoria();
      motor.configurarMotorDeSincronizacao({ porta: fila, agora: () => 1_000, online: () => true, sorteio: () => sorteio });
      motor.definirSessaoDaFila({ cliente_id: 'c', usuario_id: 'u' });
      motor.registrarTipoDeEnvio({ tipo: 'teste.espera', versao: 1, offline: true, enviar: async () => { throw new ApiError(API_ERROR_CODES.PROVIDER_UNAVAILABLE, { operation: 't', resource: 'T' }); } });
      await motor.enviarOuGuardar('teste.espera', {});
      await motor.sincronizar();
      esperas.push((await fila.listar())[0].proxima_tentativa_em - 1_000);
    }
    expect(esperas[1]).toBe(Math.round(esperas[0] * 0.7));
  });
});
