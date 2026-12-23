/**
 * D-PROD-296 — lançamento de suplementação no cocho sem internet.
 *
 * Cadeia real `suplementacaoService.registrarLancamentoDoCocho → motor → fila
 * (IndexedDB em memória) → comandos → nativeHttpClient`, com `fetch`
 * substituído por um servidor falso (roteado por método + caminho).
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

/**
 * Servidor falso: deduplica os comandos pelo operation_id, como o de verdade. A baixa (`saida`) vem dentro do lançamento e
 * só fica se ele entra; a que já estava gravada (app antigo, em dois pedidos: `baixaDoAppAntigo`) não se repete, continua
 * na recusa (`details.baixa_gravada`) e volta ao depósito com `devolver-baixa`.
 */
const servidor = () => {
  const s = {
    chamadas: /** @type {Array<{metodo: string, caminho: string, corpo: any}>} */ ([]),
    eventos: [{ id: 'ev-1', empresa_id: EMP, ponto_suplementacao_id: 'c1', data_lancamento: '2026-11-10', quantidade_total_kg: 100, sobra_kg: 0, total_cabecas_afetadas: 50, dias_periodo: null }],
    baixas: new Map(),
    lancamentos: new Map(),
    falharLancamento: /** @type {null | 'rede' | string} */ (null),
    detalhesDaRecusa: /** @type {any} */ ({}),
    /** D-PROD-300: avisos que a baixa devolve (lote vencido). */
    avisosDaBaixa: /** @type {any[]} */ ([]),
    /** D-PROD-307: quantas vezes o fechamento do período anterior devolve erro interno. */
    falharFechamento: 0,
    /** D-PROD-437: quantas vezes o comando do lançamento (com o fechamento dentro) devolve erro interno. */
    falharComando: 0,
    /** D-PROD-437: a leitura dos lançamentos (preparo do fechamento) sem rede. */
    falharLeituraEventos: false,
    /** D-PROD-437: lotes do período (SuplementacaoLote) que o servidor devolve. */
    lotesSupl: /** @type {any[]} */ ([]),
    /** O motivo com que o servidor recusa devolver a baixa. */
    recusarDevolucao: /** @type {null | 'rede' | { code: string, details: any }} */ (null),
    /** O app antigo já tinha mandado a baixa sozinha com este código. */
    baixaDoAppAntigo: (/** @type {string} */ operationId, quantidade = 80) => s.baixas.set(operationId, { id: `mov-${s.baixas.size + 1}`, valor_unitario: 2.5, quantidade }),
  };
  s.fetch = vi.fn(async (url, init = {}) => {
    const metodo = init.method || 'GET';
    const caminho = String(url).replace(`${API}/api/native`, '').split('?')[0];
    const corpo = init.body ? JSON.parse(init.body) : undefined;
    s.chamadas.push({ metodo, caminho, corpo });
    if (metodo === 'POST' && caminho === '/suplementacao-eventos/comandos/devolver-baixa') {
      if (s.recusarDevolucao === 'rede') throw new TypeError('Failed to fetch');
      if (s.recusarDevolucao) return respostaJson(409, { message: 'recusado', ...s.recusarDevolucao });
      s.baixas.delete(corpo.operation_id);
      return respostaJson(201, { committed: true });
    }
    if (metodo === 'POST' && caminho === '/suplementacao-eventos/comandos/lancamento-com-lotes') {
      if (s.falharLancamento === 'rede') {
        s.falharLancamento = null;
        throw new TypeError('Failed to fetch');
      }
      const baixaAnterior = s.baixas.get(corpo.operation_id);
      if (s.falharLancamento) {
        return respostaJson(409, {
          code: s.falharLancamento,
          message: 'o cocho mudou',
          details: { ...s.detalhesDaRecusa, ...(baixaAnterior ? { baixa_gravada: { movimentacao_id: baixaAnterior.id, quantidade: baixaAnterior.quantidade } } : {}) },
        });
      }
      if (s.falharComando) {
        s.falharComando -= 1;
        return respostaJson(500, { code: 'INTERNAL_ERROR', message: 'erro interno' });
      }
      if (s.lancamentos.has(corpo.operation_id)) {
        // Replay: o fechamento é ignorado (como no servidor de verdade).
        return respostaJson(201, { committed: true, replay: true, evento: s.lancamentos.get(corpo.operation_id), fechamento: 'nenhum' });
      }
      if (corpo.saida && !baixaAnterior) s.baixas.set(corpo.operation_id, { id: `mov-${s.baixas.size + 1}`, valor_unitario: 2.5, quantidade: corpo.saida.quantidade });
      const baixa = corpo.saida ? s.baixas.get(corpo.operation_id) : null;
      const ev = { ...corpo.evento, ...(baixa ? { movimentacao_estoque_id: baixa.id, custo_unitario_kg: baixa.valor_unitario } : {}), id: `ev-${s.eventos.length + 1}`, dias_periodo: null };
      s.eventos.push(ev);
      s.lancamentos.set(corpo.operation_id, ev);
      // D-PROD-437: o fechamento do anterior na MESMA gravação; a origem quem põe é o servidor.
      let fechamento = 'nenhum';
      const fa = corpo.fechamento_anterior;
      if (fa) {
        const anterior = s.eventos.find((e) => e.id === fa.evento_id);
        if (anterior.dias_periodo !== null && anterior.dias_periodo !== undefined) {
          fechamento = 'ja_fechado';
        } else {
          Object.assign(anterior, fa.patch_evento, { fechado_por_tipo: 'lancamento', fechado_por_evento_id: ev.id });
          for (const { id, patch } of fa.patches_lote) Object.assign(s.lotesSupl.find((l) => l.id === id), patch);
          fechamento = 'feito';
        }
      }
      return respostaJson(201, { committed: true, evento: ev, fechamento, ...(baixa ? { saida: { movimentacao: baixa, rateio: [], avisos: s.avisosDaBaixa } } : {}) });
    }
    if (metodo === 'PATCH' && caminho.startsWith('/suplementacao-eventos/')) {
      if (s.falharFechamento) {
        s.falharFechamento -= 1;
        return respostaJson(500, { code: 'INTERNAL_ERROR', message: 'erro interno' });
      }
      const id = caminho.split('/').pop();
      const ev = s.eventos.find((e) => e.id === id);
      Object.assign(ev, corpo);
      return respostaJson(200, ev);
    }
    if (metodo === 'GET' && caminho.startsWith('/suplementacao-eventos') && s.falharLeituraEventos) throw new TypeError('Failed to fetch');
    if (metodo === 'GET' && caminho === '/suplementacao-eventos') return respostaJson(200, s.eventos);
    if (metodo === 'GET' && caminho === '/suplementacao-lotes') return respostaJson(200, s.lotesSupl);
    if (metodo === 'GET') return respostaJson(200, []);
    return respostaJson(200, {});
  });
  return s;
};

/** Motor do teste em curso: no fim, sai da sessão (um envio agendado que dispare depois não sobe nada). */
let motorDoTeste = null;
const carregar = async () => {
  (await import('@/lib/auth/nativeTokenStorage')).setNativeToken('jwt.sintetico', { lembrar: true });
  // D-PROD-350: o dono da fila é a conta (não mais a pessoa): cada teste usa uma conta própria, para não ver o que
  // sobrou do anterior no mesmo banco do aparelho.
  const cliente = `cli_${Math.random().toString(36).slice(2, 8)}`;
  (await import('@/lib/offline/offlineTenant')).setOfflineTenant(cliente);
  const motor = await import('@/lib/offline/sincronizacao/motorDeSincronizacao');
  motorDoTeste = motor;
  motor.definirSessaoDaFila({ cliente_id: cliente, usuario_id: 'usr_1' });
  const sup = await import('@/services/suplementacaoService');
  const estoque = await import('@/services/estoqueAguardandoEnvioService');
  const aguardando = await import('@/services/lancamentoCochoAguardandoService');
  return { motor, sup: { ...sup, ...aguardando }, estoque };
};

const saidaCorpo = () => ({
  empresa_id: EMP, produto_id: 'prod-1', local_origem_id: 'galpao', local_origem_nome: 'GALPÃO', quantidade: 80,
  area_id: 'a1', area_nome: 'PASTO 1', deposito_id: 'dep-1', ponto_suplementacao_id: 'c1', data_movimentacao: '2026-11-12',
  observacoes: 'Saída automática para o cocho COCHO 1\n[RATEIO_FIFO] NF1: 80.000 kg',
});
const evento = (extra = {}) => ({ empresa_id: EMP, ponto_suplementacao_id: 'c1', ponto_nome: 'COCHO 1', data_lancamento: '2026-11-12', quantidade_total_kg: 80, sobra_kg: 0, ...extra });
const fechamento = () => ({ diasPeriodo: 2, sobraInicial: 0, sobraFinal: 5, sobraInformada: true, compartilhado: false });

beforeEach(async () => {
  vi.resetModules();
  vi.stubEnv('VITE_MAIKE_API_URL', API);
  window.sessionStorage.clear();
  window.localStorage.clear();
  online = true;
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });
});

afterEach(() => {
  // D-PROD-308: um envio agendado por este teste não pode disparar no seguinte (com o servidor
  // falso do seguinte) e subir o que sobrou deste.
  motorDoTeste?.definirSessaoDaFila(null);
  motorDoTeste = null;
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('D-PROD-296 — lançamento do cocho pelo motor', () => {
  it('LCO-01 sem internet: fica no aparelho, aparece como o último do cocho, o anterior aparece fechado e o saldo já desconta a baixa', async () => {
    const srv = servidor();
    vi.stubGlobal('fetch', srv.fetch);
    const { sup, estoque } = await carregar();
    online = false;
    const r = await sup.registrarLancamentoDoCocho(
      { saida: saidaCorpo(), evento: evento(), lotes: [{ lote_id: 'l1' }], eventoAnterior: srv.eventos[0], fechamento: fechamento() },
      { operationId: 'op-lanc-0001', rotulo: 'Lançamento · COCHO 1' }
    );
    expect(r.aguardandoEnvio).toBe(true);
    expect(srv.fetch).not.toHaveBeenCalled();

    const lista = await sup.comLancamentosAguardandoEnvio([{ ...srv.eventos[0] }], EMP, 'c1');
    expect(lista[0]).toMatchObject({ id: 'aguardando:op-lanc-0001', _aguardandoEnvio: true, data_lancamento: '2026-11-12' });
    expect(lista[1]).toMatchObject({ id: 'ev-1', dias_periodo: 2, _fechamentoAguardando: true });

    const lotes = await estoque.comEstoqueAguardandoEnvio([
      { id: 'nf1', empresa_id: EMP, produto_id: 'prod-1', local_estoque_id: 'galpao', status: 'Disponivel', quantidade_disponivel: 100, data_documento: '2026-01-01' },
    ]);
    expect(lotes[0].quantidade_disponivel).toBe(20);

    // D-PROD-301: a baixa aparece no histórico do depósito, com "aguardando envio".
    const { movimentacoesAguardandoEnvio } = await import('@/services/historicoAguardandoEnvioService');
    const [baixa] = await movimentacoesAguardandoEnvio(EMP);
    expect(baixa).toMatchObject({ id: 'aguardando:op-lanc-0001:baixa', tipo_detalhado: 'suplementacao', quantidade: 80, local_estoque_origem: 'galpao', _aguardandoEnvio: true });
  });

  it('LCO-02 ao voltar a internet: UM pedido só, com a baixa e o fechamento (D-PROD-437) DENTRO do lançamento', async () => {
    const srv = servidor();
    vi.stubGlobal('fetch', srv.fetch);
    const { sup, motor } = await carregar();
    online = false;
    await sup.registrarLancamentoDoCocho(
      { saida: saidaCorpo(), evento: evento(), lotes: [{ lote_id: 'l1' }], eventoAnterior: srv.eventos[0], fechamento: fechamento() },
      { operationId: 'op-lanc-0002' }
    );
    online = true;
    const resumo = await motor.sincronizar();
    expect(resumo).toMatchObject({ aguardando: 0, atencao: 0 });

    const escritas = srv.chamadas.filter((c) => c.metodo !== 'GET');
    expect(escritas).toHaveLength(1);
    expect(escritas[0]).toMatchObject({ caminho: '/suplementacao-eventos/comandos/lancamento-com-lotes', corpo: { operation_id: 'op-lanc-0002', evento_anterior_id: 'ev-1' } });
    expect(escritas[0].corpo.saida).toEqual(saidaCorpo());
    // A movimentação e o custo dela quem põe no evento é o servidor.
    expect(escritas[0].corpo.evento).not.toHaveProperty('movimentacao_estoque_id');
    expect(escritas[0].corpo.evento).not.toHaveProperty('custo_unitario_kg');
    expect(srv.eventos[1]).toMatchObject({ movimentacao_estoque_id: 'mov-1', custo_unitario_kg: 2.5 });
    // D-PROD-437: o fechamento do anterior vai no comando, sem a origem (quem põe é o servidor) — nenhum PATCH depois.
    expect(escritas[0].corpo.fechamento_anterior).toMatchObject({ evento_id: 'ev-1', patch_evento: { dias_periodo: 2, sobra_kg: 5 }, patches_lote: [] });
    expect(escritas[0].corpo.fechamento_anterior.patch_evento).not.toHaveProperty('fechado_por_tipo');
    expect(escritas[0].corpo.fechamento_anterior.patch_evento).not.toHaveProperty('fechado_por_evento_id');
    expect(srv.eventos[0]).toMatchObject({ dias_periodo: 2, fechado_por_tipo: 'lancamento', fechado_por_evento_id: 'ev-2' });
  });

  it('LCO-03 dois lançamentos no mesmo cocho sem internet: o 2º cita o 1º e sai depois dele, com o id que o servidor deu', async () => {
    const srv = servidor();
    vi.stubGlobal('fetch', srv.fetch);
    const { sup, motor } = await carregar();
    online = false;
    const primeiro = await sup.registrarLancamentoDoCocho(
      { saida: null, evento: evento(), lotes: [], eventoAnterior: srv.eventos[0], fechamento: fechamento() },
      { operationId: 'op-lanc-0003' }
    );
    const [ultimo] = await sup.comLancamentosAguardandoEnvio([{ ...srv.eventos[0] }], EMP, 'c1');
    expect(ultimo.id).toBe(primeiro.evento.id);
    await sup.registrarLancamentoDoCocho(
      { saida: null, evento: evento({ data_lancamento: '2026-11-14' }), lotes: [], eventoAnterior: ultimo, fechamento: fechamento() },
      { operationId: 'op-lanc-0004' }
    );
    online = true;
    await motor.sincronizar();
    const lancamentos = srv.chamadas.filter((c) => c.caminho === '/suplementacao-eventos/comandos/lancamento-com-lotes');
    expect(lancamentos.map((c) => c.corpo.operation_id)).toEqual(['op-lanc-0003', 'op-lanc-0004']);
    expect(lancamentos[1].corpo.evento_anterior_id).toBe('ev-2');
    // D-PROD-437: a referência ao 1º (ainda na fila quando o 2º foi feito) vira o id real também no fechamento.
    expect(lancamentos[1].corpo.fechamento_anterior.evento_id).toBe('ev-2');
    expect(srv.chamadas.some((c) => c.metodo === 'PATCH')).toBe(false);
    expect(srv.eventos.find((e) => e.id === 'ev-2')).toMatchObject({ dias_periodo: 2, fechado_por_evento_id: 'ev-3' });
  });

  it('LCO-04 a rede cai no envio: nada baixou, continua na fila; o reenvio repete o MESMO código e baixa uma vez só', async () => {
    const srv = servidor();
    vi.stubGlobal('fetch', srv.fetch);
    const { sup, motor } = await carregar();
    online = false;
    await sup.registrarLancamentoDoCocho(
      { saida: saidaCorpo(), evento: evento(), lotes: [], eventoAnterior: null, fechamento: null },
      { operationId: 'op-lanc-0005' }
    );
    online = true;
    srv.falharLancamento = 'rede';
    expect((await motor.sincronizar()).aguardando).toBe(1);
    expect(srv.baixas.size).toBe(0);
    const fila = await motor.resumoDaFila();
    // ainda dentro da espera: avança o relógio do item
    expect(fila.itens[0].confirmando).toBe(true);
    await motor.tentarDeNovo('op-lanc-0005');
    await motor.sincronizar();
    expect(srv.baixas.size).toBe(1);
    expect(srv.lancamentos.size).toBe(1);
    expect(srv.chamadas.filter((c) => c.metodo === 'POST').map((c) => c.corpo.operation_id)).toEqual(['op-lanc-0005', 'op-lanc-0005']);
  });

  it('LCO-05 o servidor recusa o lançamento: o estoque NÃO baixa, a lista diz o que fazer e o registro ainda se edita e se exclui', async () => {
    const srv = servidor();
    vi.stubGlobal('fetch', srv.fetch);
    const { sup, motor } = await carregar();
    online = false;
    const r = await sup.registrarLancamentoDoCocho(
      { saida: saidaCorpo(), evento: evento(), lotes: [], eventoAnterior: srv.eventos[0], fechamento: null },
      { operationId: 'op-lanc-0006' }
    );
    online = true;
    srv.falharLancamento = 'LANCAMENTO_DESATUALIZADO';
    const resumo = await motor.sincronizar();
    expect(resumo.atencao).toBe(1);
    expect(resumo.itens[0].ultimo_erro.codigo).toBe('LANCAMENTO_DESATUALIZADO');
    expect(resumo.itens[0].ultimo_erro.mensagem).toMatch(/Nada foi gravado e o estoque não baixou/);
    expect(resumo.itens[0].progresso?.saida_feita).toBeUndefined();
    expect(srv.baixas.size).toBe(0);
    expect((await sup.lancamentoAguardandoParaEditar(r.evento)).payload.saida.quantidade).toBe(80);
    await sup.excluirLancamentoAguardando(r.evento);
    expect((await motor.resumoDaFila()).atencao).toBe(0);
    expect(srv.chamadas.some((c) => c.caminho.endsWith('/devolver-baixa'))).toBe(false);
  });

  it('LCO-05b data anterior ao último abastecimento: a lista diz a data e que o estoque não baixou', async () => {
    const srv = servidor();
    vi.stubGlobal('fetch', srv.fetch);
    const { sup, motor } = await carregar();
    online = false;
    await sup.registrarLancamentoDoCocho(
      { saida: saidaCorpo(), evento: evento(), lotes: [], eventoAnterior: null, fechamento: null },
      { operationId: 'op-lanc-005b' }
    );
    online = true;
    srv.falharLancamento = 'DATA_ANTERIOR_AO_ULTIMO_ABASTECIMENTO';
    srv.detalhesDaRecusa = { ultima_data: '2026-11-20' };
    const resumo = await motor.sincronizar();
    expect(resumo.itens[0].ultimo_erro.mensagem).toMatch(/20\/11\/2026.*Nada foi gravado e o estoque não baixou/);
  });

  it('LCO-06 fila do app antigo (baixa já gravada) e o cocho mudou: "Tentar de novo" liga ao lançamento atual e conclui SEM baixar de novo', async () => {
    const srv = servidor();
    vi.stubGlobal('fetch', srv.fetch);
    const { sup, motor } = await carregar();
    online = false;
    const { evento: _e } = await sup.registrarLancamentoDoCocho(
      { saida: saidaCorpo(), evento: evento({ data_lancamento: '2026-11-14' }), lotes: [], eventoAnterior: srv.eventos[0], fechamento: { ...fechamento(), dataFim: '2026-11-14' } },
      { operationId: 'op-lanc-0007' }
    );
    srv.baixaDoAppAntigo('op-lanc-0007');
    // Outra pessoa lançou no mesmo cocho (ev-2, dia 12) e o servidor passa a recusar o anterior antigo.
    srv.eventos.push({ id: 'ev-2', empresa_id: EMP, ponto_suplementacao_id: 'c1', data_lancamento: '2026-11-12', quantidade_total_kg: 60, sobra_kg: 3, dias_periodo: null, createdAt: '2026-11-12T10:00:00Z' });
    srv.falharLancamento = 'LANCAMENTO_DESATUALIZADO';
    online = true;
    let resumo = await motor.sincronizar();
    expect(resumo.atencao).toBe(1);
    expect(resumo.itens[0].ultimo_erro.mensagem).toMatch(/baixa no estoque já foi feita/);
    expect(resumo.itens[0].progresso.saida_feita.quantidade).toBe(80);
    expect(srv.baixas.size).toBe(1);

    srv.falharLancamento = null;
    expect(await motor.tentarDeNovo('op-lanc-0007')).toBe(true);
    resumo = await motor.sincronizar();
    expect(resumo).toMatchObject({ aguardando: 0, atencao: 0 });
    expect(srv.baixas.size).toBe(1); // a mesma baixa, não uma segunda
    const lancado = srv.chamadas.filter((c) => c.caminho === '/suplementacao-eventos/comandos/lancamento-com-lotes').pop();
    expect(lancado.corpo.evento_anterior_id).toBe('ev-2');
    // D-PROD-437: o fechamento refeito (do ev-2) vai dentro do comando reenviado.
    expect(lancado.corpo.fechamento_anterior).toMatchObject({ evento_id: 'ev-2', patch_evento: { dias_periodo: 2 } });
    expect(srv.chamadas.some((c) => c.metodo === 'PATCH')).toBe(false);
    expect(srv.eventos.find((e) => e.id === 'ev-2')).toMatchObject({ fechado_por_tipo: 'lancamento', dias_periodo: 2 });
  });

  it('LCO-07 o que já tentou subir não é descontado de novo no saldo do aparelho (o servidor já pode ter)', async () => {
    const srv = servidor();
    vi.stubGlobal('fetch', srv.fetch);
    const { sup, motor, estoque } = await carregar();
    online = false;
    await sup.registrarLancamentoDoCocho(
      { saida: saidaCorpo(), evento: evento(), lotes: [], eventoAnterior: null, fechamento: null },
      { operationId: 'op-lanc-0008' }
    );
    srv.baixaDoAppAntigo('op-lanc-0008');
    online = true;
    srv.falharLancamento = 'LANCAMENTO_DESATUALIZADO';
    await motor.sincronizar(); // baixa gravada no servidor (app antigo), lançamento recusado
    // O servidor já mostra 20 kg (100 - 80): o aparelho NÃO tira os 80 de novo.
    const lotes = await estoque.comEstoqueAguardandoEnvio([
      { id: 'nf1', empresa_id: EMP, produto_id: 'prod-1', local_estoque_id: 'galpao', status: 'Disponivel', quantidade_disponivel: 20, data_documento: '2026-01-01' },
    ]);
    expect(lotes[0].quantidade_disponivel).toBe(20);
  });

  it('LCO-08 D-PROD-298: editar o lançamento que não subiu troca na fila (mesmo código); o saldo do formulário não desconta ele mesmo; excluir tira do aparelho', async () => {
    const srv = servidor();
    vi.stubGlobal('fetch', srv.fetch);
    const { sup, motor, estoque } = await carregar();
    online = false;
    const r = await sup.registrarLancamentoDoCocho(
      { saida: saidaCorpo(), evento: evento(), lotes: [], eventoAnterior: srv.eventos[0], fechamento: fechamento() },
      { operationId: 'op-lanc-0009' }
    );
    const edicao = await sup.lancamentoAguardandoParaEditar(r.evento);
    expect(edicao.payload.saida.quantidade).toBe(80);
    const lote = [{ id: 'nf1', empresa_id: EMP, produto_id: 'prod-1', local_estoque_id: 'galpao', status: 'Disponivel', quantidade_disponivel: 100, data_documento: '2026-01-01' }];
    expect((await estoque.comEstoqueAguardandoEnvio(lote))[0].quantidade_disponivel).toBe(20);
    expect((await estoque.comEstoqueAguardandoEnvio(lote, { ignorar: 'op-lanc-0009' }))[0].quantidade_disponivel).toBe(100);

    await sup.alterarLancamentoDoCocho('op-lanc-0009', { saida: { ...saidaCorpo(), quantidade: 50 }, evento: evento({ quantidade_total_kg: 50 }), lotes: [], eventoAnterior: srv.eventos[0], fechamento: fechamento() });
    expect((await estoque.comEstoqueAguardandoEnvio(lote))[0].quantidade_disponivel).toBe(50);
    expect((await motor.resumoDaFila()).aguardando).toBe(1);

    await sup.excluirLancamentoAguardando(r.evento);
    expect((await motor.resumoDaFila()).aguardando).toBe(0);
    expect(srv.fetch).not.toHaveBeenCalled();
  });

  it('LCO-09 D-PROD-298: o que já tentou subir não abre para edição nem se exclui', async () => {
    const srv = servidor();
    vi.stubGlobal('fetch', srv.fetch);
    const { sup } = await carregar();
    srv.falharLancamento = 'rede';
    const r = await sup.registrarLancamentoDoCocho(
      { saida: saidaCorpo(), evento: evento(), lotes: [], eventoAnterior: null, fechamento: null },
      { operationId: 'op-lanc-0010' }
    );
    expect(r.aguardandoEnvio).toBe(true);
    await expect(sup.lancamentoAguardandoParaEditar(r.evento)).rejects.toThrow(/baixa deste lançamento já foi feita|sendo enviado/);
    await expect(sup.excluirLancamentoAguardando(r.evento)).rejects.toThrow(/sendo enviado/);
  });

  it('LCO-11 D-PROD-298: excluir SEM internet o lançamento que já está no servidor: some, o anterior reabre, o estoque volta; sobe depois com o mesmo código', async () => {
    const srv = servidor();
    vi.stubGlobal('fetch', srv.fetch);
    const { sup, motor, estoque } = await carregar();
    const canc = await import('@/services/suplementacaoCancelamentoService');
    const mapa = await import('@/services/mapaCacheService');
    const lancado = { id: 'ev-9', empresa_id: EMP, ponto_suplementacao_id: 'c1', ponto_nome: 'COCHO 1', data_lancamento: '2026-11-12', movimentacao_estoque_id: 'mov-9', dias_periodo: null };
    const anterior = { ...srv.eventos[0], dias_periodo: 2, fechado_por_evento_id: 'ev-9' };
    await mapa.updateMapaCachedData('movimentacaoEstoque', EMP, [{ id: 'mov-9', empresa_id: EMP, produto_id: 'prod-1', local_estoque_origem: 'galpao', quantidade: 80 }]);
    online = false;
    const r = await canc.cancelarLancamentoCochoSemInternet({ evento: lancado, motivo: 'Lançado errado', operationId: 'op-canc-0001' });
    expect(r.estado).toBe('aguardando');

    const lista = await sup.comLancamentosAguardandoEnvio([lancado, anterior], EMP, 'c1');
    expect(lista.map((e) => e.id)).toEqual(['ev-1']);
    expect(lista[0]).toMatchObject({ dias_periodo: null, _reabertoAguardando: true });
    const lotes = await estoque.comEstoqueAguardandoEnvio([{ id: 'nf1', empresa_id: EMP, produto_id: 'prod-1', local_estoque_id: 'galpao', status: 'Disponivel', quantidade_disponivel: 20, data_documento: '2026-01-01' }]);
    expect(lotes.filter((l) => l.local_estoque_id === 'galpao').reduce((t, l) => t + l.quantidade_disponivel, 0)).toBe(100);

    online = true;
    await motor.sincronizar();
    const envio = srv.chamadas.find((c) => c.caminho === '/suplementacao-eventos/ev-9/cancelamento');
    expect(envio.corpo).toMatchObject({ empresa_id: EMP, operation_id: 'op-canc-0001', motivo: 'Lançado errado' });
    expect((await motor.resumoDaFila()).aguardando).toBe(0);
  });

  it('LCO-12 revisão: o anterior de um lançamento em edição é o que ele já cita (nunca o próprio dependente)', async () => {
    const srv = servidor();
    vi.stubGlobal('fetch', srv.fetch);
    const { sup } = await carregar();
    online = false;
    const primeiro = await sup.registrarLancamentoDoCocho(
      { saida: null, evento: evento(), lotes: [], eventoAnterior: srv.eventos[0], fechamento: fechamento() },
      { operationId: 'op-lanc-0012' }
    );
    const [ultimo] = await sup.comLancamentosAguardandoEnvio([{ ...srv.eventos[0] }], EMP, 'c1');
    await sup.registrarLancamentoDoCocho(
      { saida: null, evento: evento({ data_lancamento: '2026-11-14' }), lotes: [], eventoAnterior: ultimo, fechamento: fechamento() },
      { operationId: 'op-lanc-0013' }
    );
    // D-PROD-311: o 1º não se edita enquanto o 2º (feito em cima dele) está na fila.
    await expect(sup.lancamentoAguardandoParaEditar(primeiro.evento)).rejects.toThrow(/Só o último lançamento deste cocho/);
    const edicao2 = await sup.lancamentoAguardandoParaEditar({ _operationId: 'op-lanc-0013' });
    expect(sup.idDoAnteriorCitado(edicao2.payload.evento_anterior_id)).toBe('aguardando:op-lanc-0012');
  });

  it('LCO-13 revisão: excluir da fila o cancelamento feito sem internet devolve o lançamento à tela (nada fica gravado no cache)', async () => {
    const srv = servidor();
    vi.stubGlobal('fetch', srv.fetch);
    const { motor } = await carregar();
    const canc = await import('@/services/suplementacaoCancelamentoService');
    const mapa = await import('@/services/mapaCacheService');
    const lancado = { id: 'ev-20', empresa_id: EMP, ponto_suplementacao_id: 'c1', data_lancamento: '2026-11-12', dias_periodo: null };
    const anterior = { ...srv.eventos[0], dias_periodo: 2, fechado_por_evento_id: 'ev-20' };
    await mapa.updateMapaCachedData('eventosSuplementacao', EMP, [lancado, anterior]);
    online = false;
    const r = await canc.cancelarLancamentoCochoSemInternet({ evento: lancado, motivo: 'x', operationId: 'op-canc-0020' });
    let visto = await mapa.getMapaCachedData('eventosSuplementacao', EMP);
    expect(visto.map((e) => e.id)).toEqual(['ev-1']);
    expect(await motor.descartarDaFila(r.operationId)).toBe(true);
    visto = await mapa.getMapaCachedData('eventosSuplementacao', EMP);
    expect(visto.map((e) => e.id).sort()).toEqual(['ev-1', 'ev-20']);
    expect(visto.find((e) => e.id === 'ev-1').dias_periodo).toBe(2);
  });

  it('LCO-14 com internet e produto com lote (D-PROD-300): a escolha dos lotes vai na baixa (dentro do lançamento) e o aviso de vencido volta no resultado', async () => {
    const srv = servidor();
    srv.avisosDaBaixa = [{ tipo: 'lote_vencido', lote: 'VELHO', validade: '2026-11-01' }];
    vi.stubGlobal('fetch', srv.fetch);
    const { sup } = await carregar();
    const lotes = [{ estoque_lote_nota_id: 'cA', quantidade: '80' }];
    const r = await sup.registrarLancamentoDoCocho(
      { saida: { ...saidaCorpo(), lotes }, evento: evento(), lotes: [{ lote_id: 'l1' }], eventoAnterior: null, fechamento: null },
      { operationId: 'op-lanc-0014' }
    );
    expect(r.aguardandoEnvio).toBe(false);
    expect(r.avisos).toEqual(srv.avisosDaBaixa);
    // A baixa DESTE registro: um registro que outro caso deixou guardado sem internet
    // (o motor dele continua vivo depois do `resetModules`) pode subir por este servidor.
    const baixa = srv.chamadas.find(
      (c) => c.caminho === '/suplementacao-eventos/comandos/lancamento-com-lotes' && c.corpo?.operation_id === 'op-lanc-0014'
    );
    expect(baixa?.corpo).toMatchObject({ operation_id: 'op-lanc-0014', saida: { lotes } });
  });

  it('LCO-15 D-PROD-307/437: erro passageiro do servidor no comando (com o fechamento dentro) não dá o lançamento como enviado — fica na fila e grava tudo junto depois', async () => {
    const srv = servidor();
    srv.falharComando = 1;
    vi.stubGlobal('fetch', srv.fetch);
    const { sup, motor } = await carregar();
    const r = await sup.registrarLancamentoDoCocho(
      { saida: saidaCorpo(), evento: evento(), lotes: [{ lote_id: 'l1' }], eventoAnterior: srv.eventos[0], fechamento: fechamento() },
      { operationId: 'op-lanc-0015' }
    );
    // Com internet: o comando falhou de passagem → nem a baixa, nem o lançamento, nem o fechamento; na fila (não perdido).
    expect(srv.baixas.size).toBe(0);
    expect(r.aguardandoEnvio).toBe(true);
    expect(srv.lancamentos.size).toBe(0);
    expect(srv.eventos[0].dias_periodo).toBeNull();
    expect((await motor.resumoDaFila()).aguardando).toBe(1);

    // A próxima passada termina: baixa uma vez, grava o lançamento e fecha o período anterior na mesma gravação.
    await motor.tentarDeNovo?.('op-lanc-0015');
    await motor.sincronizar();
    expect(srv.baixas.size).toBe(1);
    expect(srv.lancamentos.size).toBe(1);
    expect(srv.eventos[0]).toMatchObject({ fechado_por_evento_id: 'ev-2' });
    expect(srv.chamadas.some((c) => c.metodo === 'PATCH')).toBe(false);
    expect((await motor.resumoDaFila()).aguardando).toBe(0);
  });
});

describe('D-PROD-310 — a unidade de conversão no lançamento do cocho sem internet', () => {
  it('LCO-16 o corpo da baixa (montado pela tela) leva a unidade e a quantidade digitada; a fila guarda e sobe IGUAL (campos aditivos), a visão do aparelho desconta em kg', async () => {
    const srv = servidor();
    vi.stubGlobal('fetch', srv.fetch);
    const { sup, motor, estoque } = await carregar();
    const { montarCorpoDaSaidaSuplementacao } = await import('@/services/suplementacaoEstoqueService');
    const lotesNota = [{ id: 'nf1', empresa_id: EMP, produto_id: 'prod-1', local_estoque_id: 'galpao', status: 'Disponivel', quantidade_disponivel: 100, data_documento: '2026-01-01' }];
    const corpo = montarCorpoDaSaidaSuplementacao({
      empresaId: EMP, produto: { id: 'prod-1' }, quantidade: 75, localOrigemId: 'galpao', localOrigemNome: 'GALPÃO', lotesNota,
      dataMovimentacao: '2026-11-12', unidadeLancamento: 'SACO', quantidadeLancamento: '3',
    });
    expect(corpo).toMatchObject({ quantidade: 75, unidade_lancamento: 'SACO', quantidade_lancamento: '3' });
    // Sem unidade: o corpo de sempre (nenhuma chave nova).
    const semUnidade = montarCorpoDaSaidaSuplementacao({ empresaId: EMP, produto: { id: 'prod-1' }, quantidade: 75, localOrigemId: 'galpao', lotesNota });
    expect(semUnidade).not.toHaveProperty('unidade_lancamento');
    expect(semUnidade).not.toHaveProperty('quantidade_lancamento');

    online = false;
    await sup.registrarLancamentoDoCocho(
      { saida: { ...corpo, ponto_suplementacao_id: 'c1' }, evento: evento({ quantidade_total_kg: 75, unidade_lancamento: 'SACO', quantidade_lancamento: 3 }), lotes: [], eventoAnterior: srv.eventos[0], fechamento: fechamento() },
      { operationId: 'op-lanc-ucl1' }
    );
    const registro = await motor.registroNaFila('op-lanc-ucl1');
    expect(registro.payload.saida).toMatchObject({ quantidade: 75, unidade_lancamento: 'SACO', quantidade_lancamento: '3' });
    const vistos = await estoque.comEstoqueAguardandoEnvio(lotesNota);
    expect(vistos[0].quantidade_disponivel).toBe(25);

    online = true;
    await motor.sincronizar();
    const comando = srv.chamadas.find((c) => c.caminho === '/suplementacao-eventos/comandos/lancamento-com-lotes');
    expect(comando.corpo).toMatchObject({ operation_id: 'op-lanc-ucl1', saida: { quantidade: 75, unidade_lancamento: 'SACO', quantidade_lancamento: '3' } });
  });
});


describe('D-PROD-437 — o fechamento do período anterior dentro do comando do lançamento', () => {
  it('LCO-17 com internet e anterior aberto: o comando leva `fechamento_anterior` (evento e lotes do anterior) e nada é gravado por PATCH', async () => {
    const srv = servidor();
    srv.lotesSupl = [
      { id: 'ls-1', empresa_id: EMP, suplementacao_evento_id: 'ev-1', lote_id: 'l1', cabecas_na_area: 30, peso_consumo_lote: 30, percentual_consumo_lote: 0.6, data_lancamento: '2026-11-10' },
      { id: 'ls-2', empresa_id: EMP, suplementacao_evento_id: 'ev-1', lote_id: 'l2', cabecas_na_area: 20, peso_consumo_lote: 20, percentual_consumo_lote: 0.4, data_lancamento: '2026-11-10' },
      { id: 'ls-9', empresa_id: EMP, suplementacao_evento_id: 'ev-outro', lote_id: 'l9' },
    ];
    vi.stubGlobal('fetch', srv.fetch);
    const { sup } = await carregar();
    const r = await sup.registrarLancamentoDoCocho(
      { saida: saidaCorpo(), evento: evento(), lotes: [{ lote_id: 'l1' }], eventoAnterior: srv.eventos[0], fechamento: fechamento() },
      { operationId: 'op-lanc-0017' }
    );
    expect(r).toMatchObject({ aguardandoEnvio: false, fechamento: 'feito' });
    const escritas = srv.chamadas.filter((c) => c.metodo !== 'GET');
    expect(escritas.map((c) => c.caminho)).toEqual(['/suplementacao-eventos/comandos/lancamento-com-lotes']);
    const fa = escritas[0].corpo.fechamento_anterior;
    expect(fa).toMatchObject({ evento_id: 'ev-1', patch_evento: { dias_periodo: 2, sobra_kg: 5 } });
    expect(escritas[0].corpo.evento_anterior_id).toBe(fa.evento_id);
    expect(fa.patches_lote.map((l) => l.id).sort()).toEqual(['ls-1', 'ls-2']);
    expect(fa.patches_lote.every((l) => l.patch && typeof l.patch === 'object')).toBe(true);
    // Nenhum updateEvento/updateLoteSuplementacao (PATCH) antes ou depois do comando.
    expect(srv.chamadas.some((c) => c.metodo === 'PATCH')).toBe(false);
    expect(srv.eventos[0]).toMatchObject({ dias_periodo: 2, fechado_por_evento_id: 'ev-2' });
  });

  it('LCO-18 anterior já fechado no servidor: o comando vai SEM `fechamento_anterior` e o resultado diz "ja_fechado"', async () => {
    const srv = servidor();
    Object.assign(srv.eventos[0], { dias_periodo: 3, fechado_por_tipo: 'movimentacao_gado' });
    vi.stubGlobal('fetch', srv.fetch);
    const { sup } = await carregar();
    const r = await sup.registrarLancamentoDoCocho(
      { saida: null, evento: evento(), lotes: [], eventoAnterior: { ...srv.eventos[0], dias_periodo: null }, fechamento: fechamento() },
      { operationId: 'op-lanc-0018' }
    );
    expect(r).toMatchObject({ aguardandoEnvio: false, fechamento: 'ja_fechado' });
    const comando = srv.chamadas.find((c) => c.caminho === '/suplementacao-eventos/comandos/lancamento-com-lotes');
    expect(comando.corpo.evento_anterior_id).toBe('ev-1');
    expect(comando.corpo).not.toHaveProperty('fechamento_anterior');
    expect(srv.eventos[0]).toMatchObject({ dias_periodo: 3, fechado_por_tipo: 'movimentacao_gado' });
    expect(srv.chamadas.some((c) => c.metodo === 'PATCH')).toBe(false);
  });

  it('LCO-19 sem rede na preparação do fechamento: nada é gravado (nem a baixa) e o lançamento fica na fila', async () => {
    const srv = servidor();
    srv.falharLeituraEventos = true;
    vi.stubGlobal('fetch', srv.fetch);
    const { sup, motor } = await carregar();
    const r = await sup.registrarLancamentoDoCocho(
      { saida: saidaCorpo(), evento: evento(), lotes: [], eventoAnterior: srv.eventos[0], fechamento: fechamento() },
      { operationId: 'op-lanc-0019' }
    );
    expect(r.aguardandoEnvio).toBe(true);
    expect(srv.chamadas.filter((c) => c.metodo !== 'GET')).toEqual([]);
    expect(srv.baixas.size).toBe(0);
    expect(srv.lancamentos.size).toBe(0);
    const registro = await motor.registroNaFila('op-lanc-0019');
    expect(registro?.progresso?.saida_feita).toBeUndefined();

    // A rede volta: baixa e lançamento com o fechamento dentro.
    srv.falharLeituraEventos = false;
    await motor.tentarDeNovo?.('op-lanc-0019');
    await motor.sincronizar();
    expect(srv.baixas.size).toBe(1);
    expect(srv.lancamentos.size).toBe(1);
    expect(srv.eventos[0]).toMatchObject({ dias_periodo: 2, fechado_por_evento_id: 'ev-2' });
  });

  it('LCO-20 os campos novos da sobra (evento) passam intactos pela fila, pelo "aguardando envio" e chegam ao comando', async () => {
    const srv = servidor();
    vi.stubGlobal('fetch', srv.fetch);
    const { sup, motor } = await carregar();
    const camposNovos = {
      sobra_medida_kg: 12,
      sobra_descartada_kg: 2,
      sobra_motivo_descarte: 'MOLHADO',
      sobra_devolvida_estoque_kg: 1,
      sobra_kg: 9,
      cocho_precisa: 'LIMPAR',
      dias_ate_voltar: 3,
      quantidade_sugerida_kg: 90,
    };
    online = false;
    const r = await sup.registrarLancamentoDoCocho(
      { saida: null, evento: evento(camposNovos), lotes: [], eventoAnterior: srv.eventos[0], fechamento: { ...fechamento(), sobraFinal: 9 } },
      { operationId: 'op-lanc-0020' }
    );
    expect(r.evento).toMatchObject(camposNovos);
    expect((await motor.registroNaFila('op-lanc-0020')).payload.evento).toMatchObject(camposNovos);
    const [aguardando] = await sup.comLancamentosAguardandoEnvio([{ ...srv.eventos[0] }], EMP, 'c1');
    expect(aguardando).toMatchObject({ id: 'aguardando:op-lanc-0020', _aguardandoEnvio: true, ...camposNovos });

    online = true;
    await motor.sincronizar();
    const comando = srv.chamadas.find((c) => c.caminho === '/suplementacao-eventos/comandos/lancamento-com-lotes');
    expect(comando.corpo.evento).toMatchObject(camposNovos);
    // D-PROD-439: o fechamento do anterior leva a sobra MEDIDA (12), nunca a que fica (9) — mesmo que o
    // fechamento guardado na fila tenha vindo com a que fica.
    expect(comando.corpo.fechamento_anterior.patch_evento.sobra_kg).toBe(12);
    expect(comando.corpo.fechamento_anterior.patch_evento.sobra_informada).toBe(true);
  });

  it('LCO-21 cocho vazio: `vazio_dias` passa pela fila e chega ao comando', async () => {
    const srv = servidor();
    vi.stubGlobal('fetch', srv.fetch);
    const { sup, motor } = await carregar();
    online = false;
    await sup.registrarLancamentoDoCocho(
      { saida: null, evento: evento({ sobra_medida_kg: 0, vazio_dias: 2, cocho_precisa: 'NADA' }), lotes: [], eventoAnterior: null, fechamento: null },
      { operationId: 'op-lanc-0021' }
    );
    online = true;
    await motor.sincronizar();
    const comando = srv.chamadas.find((c) => c.caminho === '/suplementacao-eventos/comandos/lancamento-com-lotes');
    expect(comando.corpo.evento).toMatchObject({ sobra_medida_kg: 0, vazio_dias: 2, cocho_precisa: 'NADA' });
    expect(comando.corpo).not.toHaveProperty('fechamento_anterior');
  });

  it('LCO-22 D-PROD-439 "Tentar de novo" (o cocho mudou): o fechamento refeito usa a sobra MEDIDA do lançamento (E4: 40, não 10)', async () => {
    const srv = servidor();
    vi.stubGlobal('fetch', srv.fetch);
    const { sup, motor } = await carregar();
    online = false;
    // E4: medida 40, descartou 30 (MOLHADO), fica 10. O fechamento guardado veio com a que fica.
    const e4 = { sobra_medida_kg: 40, sobra_descartada_kg: 30, sobra_motivo_descarte: 'MOLHADO', sobra_kg: 10 };
    await sup.registrarLancamentoDoCocho(
      { saida: null, evento: evento({ data_lancamento: '2026-11-14', ...e4 }), lotes: [], eventoAnterior: srv.eventos[0], fechamento: { ...fechamento(), sobraFinal: 10, dataFim: '2026-11-14' } },
      { operationId: 'op-lanc-0022' }
    );
    srv.eventos.push({ id: 'ev-2', empresa_id: EMP, ponto_suplementacao_id: 'c1', data_lancamento: '2026-11-12', quantidade_total_kg: 300, sobra_kg: 0, total_cabecas_afetadas: 50, dias_periodo: null, createdAt: '2026-11-12T10:00:00Z' });
    srv.falharLancamento = 'LANCAMENTO_DESATUALIZADO';
    online = true;
    expect((await motor.sincronizar()).atencao).toBe(1);

    srv.falharLancamento = null;
    expect(await motor.tentarDeNovo('op-lanc-0022')).toBe(true);
    await motor.sincronizar();
    const lancado = srv.chamadas.filter((c) => c.caminho === '/suplementacao-eventos/comandos/lancamento-com-lotes').pop();
    expect(lancado.corpo.evento_anterior_id).toBe('ev-2');
    expect(lancado.corpo.evento).toMatchObject(e4);
    // Base 300 − medida 40 = 260 consumidos (e não 290); o ciclo novo começa com os 10 que ficaram.
    expect(lancado.corpo.fechamento_anterior.patch_evento).toMatchObject({ dias_periodo: 2, sobra_kg: 40, sobra_informada: true });
    expect(lancado.corpo.fechamento_anterior.patch_evento.consumo_diario_grupo_kg * 2).toBeCloseTo(260, 6);
  });
});

describe('excluir da fila o lançamento recusado cuja baixa o app antigo já tinha gravado', () => {
  /** Um registro em "Precisa de atenção" com a baixa no servidor. */
  const recusadoComBaixa = async (/** @type {string} */ operationId) => {
    const srv = servidor();
    vi.stubGlobal('fetch', srv.fetch);
    const { sup, motor } = await carregar();
    const fila = await import('@/services/sincronizacaoService');
    online = false;
    const r = await sup.registrarLancamentoDoCocho(
      { saida: saidaCorpo(), evento: evento(), lotes: [], eventoAnterior: null, fechamento: null },
      { operationId }
    );
    srv.baixaDoAppAntigo(operationId);
    srv.falharLancamento = 'LANCAMENTO_DESATUALIZADO';
    online = true;
    expect((await motor.sincronizar()).atencao).toBe(1);
    return { srv, sup, motor, fila, evento: r.evento };
  };
  const devolucoes = (/** @type {any} */ srv) => srv.chamadas.filter((/** @type {any} */ c) => c.caminho === '/suplementacao-eventos/comandos/devolver-baixa');

  it('LCO-23 devolve a baixa ao depósito e só então tira o registro; a tela é avisada para reler o estoque', async () => {
    const { srv, motor, fila } = await recusadoComBaixa('op-lanc-0023');
    const [item] = (await fila.lerFilaDeEnvio()).itens;
    expect(item.avisoAoExcluir).toMatch(/80 kg no estoque já foi feita\. Ao excluir, ela volta ao depósito/);
    const releu = vi.fn();
    window.addEventListener('atualizar-mapa', releu);
    await fila.descartarRegistroNaoEnviado(item.id);
    window.removeEventListener('atualizar-mapa', releu);
    expect(devolucoes(srv).map((c) => c.corpo)).toEqual([{ empresa_id: EMP, operation_id: 'op-lanc-0023' }]);
    expect(srv.baixas.size).toBe(0);
    expect(releu.mock.calls[0][0].detail.cacheKeys).toContain('estoqueLotes');
    expect((await motor.resumoDaFila()).atencao).toBe(0);
  });

  it('LCO-24 o servidor não pode devolver (há registro depois no depósito): o registro fica, com o motivo; "Excluir assim mesmo" tira sem devolver', async () => {
    const { srv, motor, fila } = await recusadoComBaixa('op-lanc-0024');
    srv.recusarDevolucao = { code: 'ESTOQUE_EXCLUSAO_REGISTRO_POSTERIOR', details: { data: '2026-11-13' } };
    await expect(fila.descartarRegistroNaoEnviado('op-lanc-0024')).rejects.toMatchObject({ code: 'BAIXA_NAO_DEVOLVIDA', quantidade: 80 });
    expect((await motor.resumoDaFila()).atencao).toBe(1);
    await fila.descartarRegistroNaoEnviado('op-lanc-0024', { semDevolverBaixa: true });
    expect((await motor.resumoDaFila()).atencao).toBe(0);
    expect(devolucoes(srv)).toHaveLength(1);
  });

  it('LCO-25 sem rede na devolução: nada sai da fila (para tentar depois)', async () => {
    const { srv, motor, fila } = await recusadoComBaixa('op-lanc-0025');
    srv.recusarDevolucao = 'rede';
    const erro = await fila.descartarRegistroNaoEnviado('op-lanc-0025').catch((/** @type {any} */ e) => e);
    expect(erro).toBeInstanceOf(Error);
    expect(erro.code).not.toBe('BAIXA_NAO_DEVOLVIDA');
    expect((await motor.resumoDaFila()).atencao).toBe(1);
  });

  it.each(['sem_baixa', 'movimento_estornado', 'lancamento_gravado'])('LCO-26 nada a devolver (%s): só tira da fila', async (reason) => {
    const { srv, motor, fila } = await recusadoComBaixa(`op-lanc-26-${reason}`);
    srv.recusarDevolucao = { code: 'SUPLEMENTACAO_CANCELAMENTO_BLOQUEADO', details: { reason } };
    await fila.descartarRegistroNaoEnviado(`op-lanc-26-${reason}`);
    expect((await motor.resumoDaFila()).atencao).toBe(0);
  });

  it('LCO-27 na tela do cocho, excluir continua mandando para Sincronização (é lá que a baixa volta)', async () => {
    const { sup, evento: ev, srv } = await recusadoComBaixa('op-lanc-0027');
    await expect(sup.excluirLancamentoAguardando(ev)).rejects.toThrow(/exclua lá: o estoque volta ao depósito/);
    expect(devolucoes(srv)).toHaveLength(0);
  });
});
