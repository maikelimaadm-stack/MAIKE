/**
 * Manejo de lote iniciado pelo mapa (P1.2).
 *
 * `DetalhesLote.jsx` tem 1.289 linhas de interface. Aqui se testa o que saiu
 * dela — a orquestração e a regra —, não a árvore de componentes.
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';

const lotesApi = {
  listLotes: vi.fn(), createLote: vi.fn(), updateLote: vi.fn(), deleteMovimentacao: vi.fn(),
  listMovimentacoes: vi.fn(), listTodasMovimentacoes: vi.fn(),
  createSuplementacaoEvento: vi.fn(), bulkCreateSuplementacaoLote: vi.fn(),
};
vi.mock('@/apis/lotes', () => lotesApi);
vi.mock('@/apis/estoque', () => ({ filterProdutos: vi.fn().mockResolvedValue([]) }));

/** Provider sintético: nenhuma chamada real de SDK sai daqui. */
const provider = { bulkCreateSuplementacaoLote: vi.fn() };
vi.mock('@/apis/_providers/base44Provider.js', () => ({ lotesProvider: provider }));

/**
 * Fonte sem comentários.
 *
 * As asserções abaixo falam sobre **código**. Um comentário que cita `window`
 * para explicar que o módulo não o usa não pode reprovar o teste — seria o
 * próprio texto explicativo virando falso positivo.
 */
const codigoDe = async (rel) =>
  (await import('node:fs'))
    .readFileSync(rel, 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');

const service = await import('@/services/loteManejoService');
const { API_ERROR_CODES } = await import('@/apis/_core/ApiError');

beforeEach(() => {
  vi.clearAllMocks();
});

describe('código morto do rebanho (sem chamador) fora do app', () => {
  it('o service não grava movimento solto nem valida ordem temporal no navegador', () => {
    for (const nome of [
      'criarMovimentacao', 'validarOrdemTemporalLote', 'validarOrdemTemporalLotes', 'validarSemRegistrosPosteriores',
      'listarLotesDaEmpresa', 'listarTodosLotes', 'listarMovimentacoes', 'buscarLoteDoHistorico',
      'consultarCancelamentoMovimentacao', 'erroOperacaoParcial',
    ]) {
      expect(service[nome], nome).toBeUndefined();
    }
  });

  it('a API de lotes não expõe mais o POST solto do movimento nem as leituras sem chamador', async () => {
    const api = await vi.importActual('@/apis/lotes/lotesApi.js');
    for (const nome of [
      'createMovimentacao', 'filterLotes', 'filterMovimentacoes', 'filterSuplementacaoLotes',
      'consultarElegibilidadeCancelamento', 'buscarLotePorIdServidor',
    ]) {
      expect(api[nome], nome).toBeUndefined();
    }
  });

  it('as decisões do manejo pelo navegador (saldo no cabeçalho) saíram do domínio', async () => {
    const dominio = await import('@/domain/lotes/movimentacaoLote');
    for (const nome of [
      'encontrarLoteDestinoCompativel', 'modoDaMovimentacao', 'saldoEStatusDaOrigem', 'quantidadeAplicavel',
      'categoriaDoFilhote', 'encontrarLoteFilhote', 'pesoAplicavel', 'ganhoDePeso',
    ]) {
      expect(dominio[nome], nome).toBeUndefined();
    }
    const { existsSync } = await import('node:fs');
    expect(existsSync('src/domain/lotes/ordemTemporal.js')).toBe(false);
  });
});

describe('DL — operações compostas', () => {
  it('DL8/DL10 — etapa 3C (D-PROD-413): o manejo não atualiza o cadastro da entrada (o saldo é dos grupos no ledger)', () => {
    expect(service.atualizarLote).toBeUndefined();
  });

  it('DL9 — o manejo do mapa não cria lote de destino (Lote é só o cadastro de entrada)', async () => {
    expect(service.criarLote).toBeUndefined();
    expect(service.registrarManejoLote).toBeUndefined();
    expect(lotesApi.createLote).not.toHaveBeenCalled();
  });

  /**
   * A guarda de argumento mora na **API**, não no service — por isso o teste
   * usa o módulo real (`importActual`), com o provider substituído. Cobrar o
   * service aqui só provaria que o dublê devolve o que o dublê foi mandado
   * devolver.
   */
  it('bulkCreate exige lista não vazia e não chega ao provider', async () => {
    const api = await vi.importActual('@/apis/lotes/lotesApi.js');
    await expect(api.bulkCreateSuplementacaoLote([])).rejects.toMatchObject({
      code: API_ERROR_CODES.INVALID_ARGUMENT,
    });
    expect(provider.bulkCreateSuplementacaoLote).not.toHaveBeenCalled();
  });

  it('o service delega a suplementação em lote sem reimplementar a guarda', async () => {
    lotesApi.bulkCreateSuplementacaoLote.mockResolvedValue([{ id: 's1' }]);
    const registros = [{ lote_id: 'l1' }];
    expect(await service.registrarSuplementacaoEmLote(registros)).toEqual([{ id: 's1' }]);
    expect(lotesApi.bulkCreateSuplementacaoLote).toHaveBeenCalledWith(registros);
  });

  it('DL16 — DetalhesLote não fala entities, auth nem provider', async () => {
    const fonte = await codigoDe('src/components/mapa/DetalhesLote.jsx');
    expect(fonte).not.toMatch(/base44|@\/api\/entities|@\/api\/base44Client|\bUser\.me\b/);
    expect(fonte).not.toMatch(/@\/apis\/[a-z]+\/[A-Za-z]/);
  });

  it('DetalhesLote usa a regra de domínio em vez de reimplementá-la', async () => {
    const fonte = await codigoDe('src/components/mapa/DetalhesLote.jsx');
    expect(fonte).toContain('@/domain/lotes/movimentacaoLote');
    // O saldo da origem não é mais conta do navegador (é dos grupos, no servidor).
    expect(fonte).not.toMatch(/quantidade_cabecas \|\| 0\) - (qtdRemover|quantidadeMover)/);
  });

  it('o service não conhece React Query nem toast', async () => {
    const fonte = await codigoDe('src/services/loteManejoService.js');
    expect(fonte).not.toMatch(/@tanstack\/react-query|sonner|queryClient/);
  });
});
