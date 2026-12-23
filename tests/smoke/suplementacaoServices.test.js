/**
 * Services de suplementação (P1.4).
 *
 * Migração de fronteira, não reescrita de domínio: o que se prova aqui é que o
 * I/O saiu dos arquivos `Utils` sem mudar o resultado — FIFO, baixa,
 * transferência pareada, fechamento e reabertura de período.
 *
 * D-PROD-161 (MAIKE-ESTOQUE-P0-01, F3): a reversão pelo navegador (por custo,
 * com PATCH/POST/DELETE genéricos de lote e movimento e PATCH de
 * `estoque_atual`) foi cortada — as três funções falham fechadas SEM I/O (SR) —
 * e a API da suplementação perdeu as escritas genéricas de estoque. O mock
 * abaixo espelha a API real (SM), então nenhum service pode voltar a usá-las.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const suplementacao = {
  listEventos: vi.fn(), filterEventos: vi.fn(), createEvento: vi.fn(), updateEvento: vi.fn(), deleteEvento: vi.fn(),
  listLotesSuplementacao: vi.fn(), bulkCreateLotesSuplementacao: vi.fn(),
  updateLoteSuplementacao: vi.fn(), deleteLoteSuplementacao: vi.fn(),
  listMovimentacoesEstoque: vi.fn(),
  listLotesNota: vi.fn(), filterLotesNota: vi.fn(),
  listProdutos: vi.fn(),
  listLotesRebanho: vi.fn(), listMovimentacoesPecuarias: vi.fn(),
  listAreas: vi.fn(), listPontosSuplementacao: vi.fn(),
  MOVIMENTACAO_RECENTE_ORDER: '-created_date',
  MOVIMENTACAO_RECENTE_LIMIT: 200,
};

vi.mock('@/apis/suplementacao', () => suplementacao);

const comandosEstoque = {
  comandoSaidaSuplementacao: vi.fn(),
  comandoTransferenciaEntreLocais: vi.fn(),
};

vi.mock('@/apis/movimentacoes-estoque', async (importOriginal) => ({
  ...(await importOriginal()),
  ...comandosEstoque,
}));

const comandosSuplementacao = { comandoLancamentoComLotes: vi.fn() };

vi.mock('@/apis/suplementacao-eventos', async (importOriginal) => ({
  ...(await importOriginal()),
  ...comandosSuplementacao,
}));

const estoqueSvc = await import('@/services/suplementacaoEstoqueService');
const historicoSvc = await import('@/services/suplementacaoHistoricoService');
const supSvc = await import('@/services/suplementacaoService');
const puros = await import('@/components/suplementacao/estoqueSuplementacaoUtils');
const consumo = await import('@/components/utils/consumoUtils');
const { API_ERROR_CODES, hasApiErrorCode } = await import('@/apis/_core/ApiError');
/** A API REAL (sem o mock), para provar que o mock a espelha e que as escritas genéricas saíram. */
const apiReal = await vi.importActual('@/apis/suplementacao');

/** Toda função mockada que foi chamada (API da suplementação e comandos). */
const chamadasDeApi = () =>
  Object.entries({ ...suplementacao, ...comandosEstoque, ...comandosSuplementacao })
    .filter(([, fn]) => fn?.mock?.calls?.length)
    .map(([nome]) => nome);

const EMPRESA = 'emp-1';
const PRODUTO = {
  id: 'prod-1', nome_produto: 'MILHO', estoque_atual: 100, preco_custo: 2,
  unidade_medida: 'KG', local_estoque: 'GALPÃO',
};

/** Dois lotes no mesmo local, com datas que definem a ordem FIFO. */
const lotesNota = () => [
  { id: 'lote-antigo', empresa_id: EMPRESA, produto_id: 'prod-1', local_estoque_id: 'loc-1', status: 'Disponivel', quantidade_disponivel: 60, custo_unitario: 2, data_documento: '2026-01-01', numero_documento: 'NF1' },
  { id: 'lote-novo', empresa_id: EMPRESA, produto_id: 'prod-1', local_estoque_id: 'loc-1', status: 'Disponivel', quantidade_disponivel: 40, custo_unitario: 3, data_documento: '2026-02-01', numero_documento: 'NF2' },
];

beforeEach(() => {
  vi.clearAllMocks();
  for (const fn of Object.values(suplementacao)) {
    if (typeof fn?.mockResolvedValue === 'function') fn.mockResolvedValue([]);
  }
  suplementacao.createEvento.mockImplementation(async (d) => ({ id: 'evt-1', ...d }));
  comandosEstoque.comandoSaidaSuplementacao.mockImplementation(async (body) => ({
    committed: true,
    operation_id: body.operation_id,
    movimentacao: { id: 'mov-saida', tipo_movimentacao: 'Saída', ...body },
    rateio: [
      { lote_id: 'lote-antigo', quantidade_consumida: 60 },
      { lote_id: 'lote-novo', quantidade_consumida: 20 },
    ],
  }));
  comandosEstoque.comandoTransferenciaEntreLocais.mockImplementation(async (body) => ({
    committed: true,
    operation_id: body.operation_id,
    movimentacao_saida: { id: 'mov-Saída', tipo_movimentacao: 'Saída' },
    movimentacao_entrada: { id: 'mov-Entrada', tipo_movimentacao: 'Entrada', movimento_pai_id: 'mov-Saída' },
    rateio: [
      { numero_documento: 'NF1', quantidade_consumida: 60, custo_unitario: 2 },
      { numero_documento: 'NF2', quantidade_consumida: 10, custo_unitario: 3 },
    ],
  }));
  comandosSuplementacao.comandoLancamentoComLotes.mockImplementation(async ({ evento }) => ({
    committed: true,
    evento: { id: 'evt-1', ...evento },
  }));
});

// ── Cálculo puro ──────────────────────────────────────────────────────────

describe('SF — FIFO puro', () => {
  it('SF1 — consome o lote mais antigo primeiro e pondera o custo', () => {
    const r = puros.calcularRateioFIFO({ lotesNota: lotesNota(), produtoId: 'prod-1', localEstoqueId: 'loc-1', quantidade: 80 });
    expect(r.sucesso).toBe(true);
    expect(r.rateio.map((i) => [i.lote_id, i.quantidade_consumida])).toEqual([
      ['lote-antigo', 60], ['lote-novo', 20],
    ]);
    // (60×2 + 20×3) / 80
    expect(r.custoMedioPonderado).toBeCloseTo(2.25, 6);
  });

  it('SF2 — quantidade acima do saldo recusa com mensagem de domínio', () => {
    const r = puros.calcularRateioFIFO({ lotesNota: lotesNota(), produtoId: 'prod-1', localEstoqueId: 'loc-1', quantidade: 500 });
    expect(r.sucesso).toBe(false);
    expect(r.erro).toMatch(/Saldo insuficiente/);
    expect(r.rateio).toEqual([]);
  });

  it('SF3 — lote sem data válida bloqueia o FIFO em vez de adivinhar a ordem', () => {
    const r = puros.calcularRateioFIFO({
      lotesNota: [{ id: 'x', produto_id: 'prod-1', local_estoque_id: 'loc-1', quantidade_disponivel: 10, data_documento: 'não é data' }],
      produtoId: 'prod-1', localEstoqueId: 'loc-1', quantidade: 5,
    });
    expect(r.sucesso).toBe(false);
    expect(r.erro).toMatch(/sem data válida/);
  });

  it('SF4 — a validação reúne rateio, divergência e saldo negativo', () => {
    const ok = puros.validarBaixaFIFO({ lotesNota: lotesNota(), produto: PRODUTO, localEstoqueId: 'loc-1', quantidade: 10 });
    expect(ok.ok).toBe(true);
    expect(ok.saldoAntes).toBe(100);

    const semLote = puros.validarBaixaFIFO({ lotesNota: [], produto: PRODUTO, localEstoqueId: 'loc-1', quantidade: 10 });
    expect(semLote.ok).toBe(false);
    expect(semLote.motivo).toBe('rateio_inviavel');
  });

  it('SF5 — divergência entre lotes e cadastro é detectada', () => {
    const r = puros.conferirDivergenciaEstoque({ lotesNota: lotesNota(), produtoId: 'prod-1', localEstoqueId: 'loc-1', saldoProduto: 90 });
    expect(r.saldoLotes).toBe(100);
    expect(r.inconsistente).toBe(true);
  });

  it('SF6 — o número de movimentação é max + 1 sobre a lista recebida', () => {
    expect(puros.proximoNumeroDeMovimentacao([{ numero_movimentacao: '7' }, { numero_movimentacao: '19' }])).toBe(20);
    expect(puros.proximoNumeroDeMovimentacao([])).toBe(1);
  });
});

// ── Baixa e transferência ─────────────────────────────────────────────────

describe('SB — baixa de suplementação', () => {
  it('SB1 — delega ao comando transacional do backend', async () => {
    const r = await estoqueSvc.registrarSaidaSuplementacao({
      empresaId: EMPRESA, produto: PRODUTO, quantidade: 80,
      localOrigemId: 'loc-1', localOrigemNome: 'GALPÃO', lotesNota: lotesNota(),
      dataMovimentacao: '2026-03-01', operationId: 'op-test-sb1',
    });

    expect(comandosEstoque.comandoSaidaSuplementacao).toHaveBeenCalledWith(
      expect.objectContaining({
        operation_id: 'op-test-sb1',
        empresa_id: EMPRESA,
        produto_id: 'prod-1',
        quantidade: 80,
      })
    );
    // D-PROD-161: o caminho genérico nem existe mais na API; só o comando escreve.
    expect(apiReal.createMovimentacaoEstoque).toBeUndefined();
    expect(chamadasDeApi()).toEqual(['comandoSaidaSuplementacao']);
    expect(r.committed).toBe(true);
    expect(r.rateio).toHaveLength(2);
  });

  it('SB2 — a observação carrega o rateio FIFO no payload do comando', async () => {
    await estoqueSvc.registrarSaidaSuplementacao({
      empresaId: EMPRESA, produto: PRODUTO, quantidade: 10,
      localOrigemId: 'loc-1', localOrigemNome: 'GALPÃO', lotesNota: lotesNota(), observacoes: 'obs',
    });
    const payload = comandosEstoque.comandoSaidaSuplementacao.mock.calls[0][0];
    expect(payload.observacoes).toContain('[RATEIO_FIFO]');
    expect(payload.observacoes).toContain('NF1');
  });

  it('SB3 — saldo insuficiente recusa antes de qualquer escrita', async () => {
    await expect(
      estoqueSvc.registrarSaidaSuplementacao({
        empresaId: EMPRESA, produto: PRODUTO, quantidade: 5000,
        localOrigemId: 'loc-1', localOrigemNome: 'GALPÃO', lotesNota: lotesNota(),
      })
    ).rejects.toSatisfy((erro) => hasApiErrorCode(erro, API_ERROR_CODES.INVALID_ARGUMENT));
    // nenhuma escrita: nem o comando (D-PROD-161: o genérico não existe mais)
    expect(comandosEstoque.comandoSaidaSuplementacao).not.toHaveBeenCalled();
    expect(chamadasDeApi()).toEqual([]);
  });

  it('SB4 — falha de rede no comando propaga (sem sucesso parcial local)', async () => {
    comandosEstoque.comandoSaidaSuplementacao.mockRejectedValue(new Error('rede'));
    await expect(
      estoqueSvc.registrarSaidaSuplementacao({
        empresaId: EMPRESA, produto: PRODUTO, quantidade: 10,
        localOrigemId: 'loc-1', localOrigemNome: 'GALPÃO', lotesNota: lotesNota(),
      })
    ).rejects.toThrow('rede');
  });
});

describe('ST — transferência entre locais', () => {
  it('ST1 — delega transferência pareada ao comando transacional', async () => {
    const r = await estoqueSvc.registrarTransferenciaEntreLocais({
      empresaId: EMPRESA, produto: PRODUTO, quantidade: 70,
      localOrigemId: 'loc-1', localOrigemNome: 'GALPÃO',
      localDestinoId: 'loc-2', localDestinoNome: 'COCHO', lotesNota: lotesNota(),
    });

    expect(comandosEstoque.comandoTransferenciaEntreLocais).toHaveBeenCalledWith(
      expect.objectContaining({ empresa_id: EMPRESA, quantidade: 70 })
    );
    expect(apiReal.createMovimentacaoEstoque).toBeUndefined();
    expect(chamadasDeApi()).toEqual(['comandoTransferenciaEntreLocais']);
    expect(r.movimentacaoSaida?.id).toBe('mov-Saída');
    expect(r.rateio).toHaveLength(2);
  });

  it('ST2 — sem lote no local recusa antes do comando (sem SALDO-INICIAL silencioso)', async () => {
    await expect(
      estoqueSvc.registrarTransferenciaEntreLocais({
        empresaId: EMPRESA, produto: PRODUTO, quantidade: 10,
        localOrigemId: 'loc-1', localOrigemNome: 'GALPÃO',
        localDestinoId: 'loc-2', localDestinoNome: 'COCHO', lotesNota: [],
      })
    ).rejects.toSatisfy((erro) => hasApiErrorCode(erro, API_ERROR_CODES.INVALID_ARGUMENT));
    expect(comandosEstoque.comandoTransferenciaEntreLocais).not.toHaveBeenCalled();
  });
});

// ── Reversão ──────────────────────────────────────────────────────────────

describe('SM — o mock espelha a API real da suplementação', () => {
  it('SM1 — mesmas exportações (nenhum service usa nome que a API não tem)', () => {
    expect(Object.keys(suplementacao).sort()).toEqual(Object.keys(apiReal).sort());
  });

  it('SM2 — sem escrita genérica de movimento, lote ou estoque_atual (D-PROD-161)', () => {
    for (const nome of ['createMovimentacaoEstoque', 'updateMovimentacaoEstoque', 'deleteMovimentacaoEstoque', 'createLoteNota', 'updateLoteNota', 'deleteLoteNota', 'updateProduto']) {
      expect(apiReal[nome], nome).toBeUndefined();
    }
  });
});

/**
 * D-PROD-161 (F3): antes, a reversão restaurava por custo (PATCH/POST de lote),
 * reescrevia `estoque_atual` e apagava movimentos e lotes com chamadas
 * genéricas, sem transação (já suspensa na UI, D-PROD-94a). Agora as três
 * funções mantêm a assinatura e rejeitam com ApiError SEM NENHUMA chamada —
 * nem de leitura. O estorno de verdade virá do motor (P1).
 */
const suspenso = (operacao) => (erro) =>
  hasApiErrorCode(erro, API_ERROR_CODES.OPERATION_FAILED)
  && erro.operation === operacao
  && erro.details?.motivo === 'estorno_suspenso_motor_unico';

describe('SR — reversão pelo navegador: fail-closed sem I/O', () => {
  it('SR1 — restauração com lote de custo compatível: rejeita sem ler nem escrever', async () => {
    suplementacao.listLotesNota.mockResolvedValue([
      { id: 'l1', produto_id: 'prod-1', local_estoque_id: 'loc-1', custo_unitario: 2, quantidade_disponivel: 5 },
    ]);
    suplementacao.listProdutos.mockResolvedValue([{ id: 'prod-1', estoque_atual: 50 }]);

    await expect(historicoSvc.restaurarEstoqueNoLocal({
      empresaId: EMPRESA, produtoId: 'prod-1', produtoNome: 'MILHO', quantidade: 10,
      localEstoqueId: 'loc-1', localEstoqueNome: 'GALPÃO', custoUnitario: 2,
    })).rejects.toSatisfy(suspenso('restaurarEstoqueNoLocal'));

    expect(chamadasDeApi()).toEqual([]);
  });

  it('SR2 — restauração sem custo compatível: rejeita sem criar lote REVERSAO', async () => {
    suplementacao.listLotesNota.mockResolvedValue([
      { id: 'l1', produto_id: 'prod-1', local_estoque_id: 'loc-1', custo_unitario: 9, quantidade_disponivel: 5 },
    ]);
    await expect(historicoSvc.restaurarEstoqueNoLocal({
      empresaId: EMPRESA, produtoId: 'prod-1', produtoNome: 'MILHO', quantidade: 10,
      localEstoqueId: 'loc-1', localEstoqueNome: 'GALPÃO', custoUnitario: 2,
    })).rejects.toSatisfy(suspenso('restaurarEstoqueNoLocal'));
    expect(chamadasDeApi()).toEqual([]);
  });

  it('SR3 — excluir evento: rejeita sem apagar lotes, sem reabrir período, sem reverter estoque e sem apagar o evento', async () => {
    const evento = { id: 'e2', empresa_id: EMPRESA, ponto_suplementacao_id: 'p1', movimentacao_estoque_id: 'mov-9', data_lancamento: '2026-03-01' };
    suplementacao.listLotesSuplementacao.mockResolvedValue([
      { id: 'sl1', suplementacao_evento_id: 'e2' },
      { id: 'sl0', suplementacao_evento_id: 'e1' },
    ]);
    suplementacao.listEventos.mockResolvedValue([
      evento,
      { id: 'e1', empresa_id: EMPRESA, ponto_suplementacao_id: 'p1', data_lancamento: '2026-02-01' },
    ]);
    suplementacao.listMovimentacoesEstoque.mockResolvedValue([
      { id: 'mov-9', produto_id: 'prod-1', quantidade: 10, local_estoque_origem: 'loc-1', local_origem: 'GALPÃO', valor_unitario: 2 },
    ]);

    await expect(historicoSvc.excluirEventoSuplementacaoComReversao({
      evento, ponto: { deposito_origem_id: 'd1' },
    })).rejects.toSatisfy(suspenso('excluirEventoSuplementacaoComReversao'));

    expect(suplementacao.deleteLoteSuplementacao).not.toHaveBeenCalled();
    expect(suplementacao.updateEvento).not.toHaveBeenCalled();
    expect(suplementacao.deleteEvento).not.toHaveBeenCalled();
    expect(chamadasDeApi()).toEqual([]);
  });

  it('SR4 — sem etapa concluída: nunca há operação parcial (nada é tentado)', async () => {
    const evento = { id: 'e2', empresa_id: EMPRESA, ponto_suplementacao_id: 'p1' };
    suplementacao.listLotesSuplementacao.mockResolvedValue([{ id: 'sl1', suplementacao_evento_id: 'e2' }]);
    suplementacao.listEventos.mockRejectedValue(new Error('rede'));

    const erro = await historicoSvc.excluirEventoSuplementacaoComReversao({ evento, ponto: {} }).then(() => null, (e) => e);
    expect(suspenso('excluirEventoSuplementacaoComReversao')(erro)).toBe(true);
    expect(erro.details).toEqual({ motivo: 'estorno_suspenso_motor_unico' }); // sem `etapas`: nenhuma concluída
    expect(chamadasDeApi()).toEqual([]);
  });

  it('SR5 — transferência: rejeita sem apagar lotes do destino, sem devolver à origem e sem apagar movimentos', async () => {
    const entrada = {
      id: 'mov-in', tipo_movimentacao: 'Entrada', movimento_pai_id: 'mov-out',
      empresa_id: EMPRESA, produto_id: 'prod-1', produto_nome: 'MILHO',
      local_estoque_origem: 'loc-1', local_origem: 'GALPÃO', quantidade: 50, valor_unitario: 2,
    };
    suplementacao.listMovimentacoesEstoque.mockResolvedValue([
      entrada, { id: 'mov-out', tipo_movimentacao: 'Saída', movimento_filho_id: 'mov-in' },
    ]);
    suplementacao.listLotesNota.mockResolvedValue([
      { id: 'dest-1', movimentacao_entrada_id: 'mov-in', custo_unitario: 2, quantidade_disponivel: 20 },
      { id: 'orig-1', produto_id: 'prod-1', local_estoque_id: 'loc-1', custo_unitario: 2, quantidade_disponivel: 5 },
    ]);

    await expect(historicoSvc.excluirTransferenciaDeposito({ movimentacao: entrada }))
      .rejects.toSatisfy(suspenso('excluirTransferenciaDeposito'));
    expect(chamadasDeApi()).toEqual([]);
  });

  it('SR6 — transferência sem entrada localizada: a mesma recusa, sem nem listar', async () => {
    suplementacao.listMovimentacoesEstoque.mockResolvedValue([]);
    await expect(
      historicoSvc.excluirTransferenciaDeposito({ movimentacao: { id: 'x', tipo_movimentacao: 'Saída' } })
    ).rejects.toSatisfy(suspenso('excluirTransferenciaDeposito'));
    expect(suplementacao.listMovimentacoesEstoque).not.toHaveBeenCalled();
  });
});

// ── Período ───────────────────────────────────────────────────────────────

describe('SP — fechamento e reabertura de período', () => {
  it('SP1 — consumo é fornecido − sobra final + sobra inicial', () => {
    const r = consumo.calcularConsumo({ fornecido: 100, sobraFinal: 10, sobraInicial: 5, diasPeriodo: 5, totalCabecas: 10 });
    expect(r.consumoTotal).toBe(95);
    expect(r.consumoDiarioGrupo).toBe(19);
    expect(r.consumoPorCabecaDia).toBe(1.9);
  });

  it('SP2 — o fechamento grava o evento e depois cada lote', async () => {
    const evento = { id: 'e1', quantidade_total_kg: 100, total_cabecas_afetadas: 10, sobra_kg: 0, data_lancamento: '2026-03-01' };
    suplementacao.listLotesSuplementacao.mockResolvedValue([
      { id: 'sl1', suplementacao_evento_id: 'e1', lote_id: 'l1', cabecas_na_area: 10 },
    ]);

    const progresso = [];
    const r = await supSvc.fecharPeriodoSuplementacao({
      evento, diasPeriodo: 5, sobraFinal: 10, sobraInicial: 0, onProgress: (m) => progresso.push(m),
    });

    expect(suplementacao.updateEvento).toHaveBeenCalledWith('e1', {
      sobra_kg: 10, dias_periodo: 5, consumo_diario_grupo_kg: 18,
      // D-PROD-438: os dias de consumo (sem cocho vazio, os 5 do calendário).
      dias_consumo: 5,
      // D-PROD-206: o fechamento do consumo. Sem esperado no evento → sem referência; sem custo; faixa padrão;
      // sem `sobraInformada` não se sabe se a sobra foi medida (null).
      consumo_g_cab_dia: 1800, consumo_real_pv_percentual: null, consumo_esperado_pv_percentual: null,
      consumo_relacao_esperado: null, farol_consumo: 'sem_referencia', farol_consumo_motivo: 'sem_esperado',
      faixa_tolerancia_aplicada: 15, sobra_informada: null, custo_unitario_kg: null, custo_total_periodo: null, custo_cab_dia: null,
      // D-PROD-210: a base do consumo aplicada (evento sem base = PV) e a meta em gramas (só na base G).
      base_consumo_aplicada: 'PV', consumo_esperado_g_cab_dia: null,
      // D-PROD-212: sem lote que consuma (o lote do teste não tem %PV nem esperado) o peso médio do período fica
      // aproximado ("sem_lotes"); sem custo, nada da sobra herdada.
      peso_medio_periodo_kg: null, peso_medio_periodo_aproximado: true, peso_medio_periodo_motivo: 'sem_lotes',
      consumo_esperado_fechamento_kg_dia: null,
      sobra_herdada_kg: null, custo_sobra_herdada_kg: null, custo_sobra_aproximado: null, sobra_final_camadas: null,
    });
    expect(suplementacao.updateLoteSuplementacao).toHaveBeenCalledWith('sl1', expect.objectContaining({
      dias_periodo: 5, percentual_consumo_lote: 1,
    }));
    expect(progresso).toEqual(['Atualizando lotes do período...']);
    expect(r.consumoTotal).toBe(90);
  });

  it('SP2b — evento sem data de lançamento cai no rateio simples, sem estourar', async () => {
    suplementacao.listLotesSuplementacao.mockResolvedValue([
      { id: 'sl1', suplementacao_evento_id: 'e1', lote_id: 'l1', cabecas_na_area: 10 },
    ]);
    const r = await supSvc.fecharPeriodoSuplementacao({
      evento: { id: 'e1', quantidade_total_kg: 100, total_cabecas_afetadas: 10 },
      diasPeriodo: 5, sobraFinal: 10, sobraInicial: 0,
    });
    expect(r.consumoTotal).toBe(90);
    expect(suplementacao.updateLoteSuplementacao).toHaveBeenCalled();
  });

  it('SP3 — reabrir remove as métricas do evento e de cada lote', async () => {
    await supSvc.reabrirPeriodoSuplementacao({
      eventoId: 'e1',
      lotesSupl: [{ id: 'sl1', suplementacao_evento_id: 'e1' }, { id: 'sl2', suplementacao_evento_id: 'e2' }],
    });
    expect(suplementacao.updateEvento).toHaveBeenCalledWith('e1', {
      dias_periodo: null, consumo_diario_grupo_kg: null,
      // D-PROD-438: e os dias de consumo.
      dias_consumo: null,
      // D-PROD-206: a reabertura limpa o fechamento do consumo (o custo/kg do lançamento fica).
      consumo_g_cab_dia: null, consumo_real_pv_percentual: null, consumo_esperado_pv_percentual: null, consumo_relacao_esperado: null,
      farol_consumo: null, farol_consumo_motivo: null, faixa_tolerancia_aplicada: null, base_consumo_aplicada: null, sobra_informada: null,
      custo_total_periodo: null, custo_cab_dia: null,
      // D-PROD-212: e o peso médio do período e o custo da sobra herdada.
      peso_medio_periodo_kg: null, peso_medio_periodo_aproximado: null, peso_medio_periodo_motivo: null,
      consumo_esperado_fechamento_kg_dia: null,
      sobra_herdada_kg: null, custo_sobra_herdada_kg: null, custo_sobra_aproximado: null, sobra_final_camadas: null,
      // O animal-dia das passagens (divisor do g/cab/dia, do %PV e do custo por cabeça/dia).
      animal_dias_periodo: null,
    });
    expect(suplementacao.updateLoteSuplementacao).toHaveBeenCalledTimes(1);
    expect(suplementacao.updateLoteSuplementacao).toHaveBeenCalledWith('sl1', {
      dias_periodo: null, consumo_unitario_dia: null,
      consumo_por_cabeca_dia_kg: null, consumo_total_lote_periodo_kg: null,
    });
  });

  it('SP4 — o lançamento usa comando transacional evento + lotes', async () => {
    await supSvc.registrarLancamento({
      evento: { empresa_id: EMPRESA, ponto_suplementacao_id: 'p1' },
      lotes: [{ lote_id: 'l1', empresa_id: EMPRESA }, { lote_id: 'l2', empresa_id: EMPRESA }],
    });
    expect(comandosSuplementacao.comandoLancamentoComLotes).toHaveBeenCalledWith(
      expect.objectContaining({
        evento: expect.objectContaining({ ponto_suplementacao_id: 'p1' }),
        lotes: expect.any(Array),
      })
    );
    expect(suplementacao.createEvento).not.toHaveBeenCalled();
  });

  it('SP5 — lançamento sem lotes ainda envia comando com array vazio', async () => {
    await supSvc.registrarLancamento({ evento: { empresa_id: EMPRESA }, lotes: [] });
    expect(comandosSuplementacao.comandoLancamentoComLotes).toHaveBeenCalledWith(
      expect.objectContaining({ lotes: [] })
    );
  });

  it('SP6 — o último evento do ponto vem do filtro ordenado, com limite 1', async () => {
    suplementacao.filterEventos.mockResolvedValue([{ id: 'e9' }]);
    expect(await supSvc.ultimoEventoDoPonto({ empresaId: EMPRESA, pontoId: 'p1' })).toEqual({ id: 'e9' });
    expect(suplementacao.filterEventos).toHaveBeenCalledWith(
      { empresa_id: EMPRESA, ponto_suplementacao_id: 'p1' },
      { order: '-data_lancamento', limit: 1 }
    );
  });
});
