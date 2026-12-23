/**
 * D-PROD-443 (cocho, fatia 6) — a sobra que o abastecimento TIROU do cocho, no estoque e no custo.
 *
 * O lançamento conta o que se fez com a sobra encontrada (D-PROD-437): `sobra_descartada_kg` (com o motivo) e
 * `sobra_devolvida_estoque_kg`. Aqui, na MESMA transação do lançamento (trava do cocho já tomada, o anterior já
 * conferido como o último ATIVO do cocho), o servidor:
 *
 *  - DEVOLUÇÃO: a quantidade devolvida volta ao depósito de onde o produto do ciclo anterior saiu (a baixa do
 *    lançamento anterior, provada pelo servidor: Saída `suplementacao` ativa, do cocho). É uma Entrada
 *    `devolucao_suplementacao` com o MESMO `lancamento_origem_id` (a operation_id do lançamento), na data do
 *    abastecimento, ao custo do ciclo anterior. Sem essa baixa (cocho sem depósito, ou o anterior lançado sem
 *    depósito) → só registra (`devolucao_situacao = 'sem_deposito'`). O cancelamento desfaz a entrada junto.
 *  - PERDA: o descarte não movimenta depósito (o produto já saiu na baixa anterior). Fica no lançamento como perda,
 *    fora do consumo e do custo por cabeça: kg, motivo (`sobra_motivo_descarte`) e custo pelo custo do ciclo anterior.
 *
 * Custo do ciclo anterior (o mesmo número para a perda e para a devolução): o custo/kg da baixa do lançamento
 * anterior (`valor_unitario` do movimento, a verdade do estoque); sem baixa, o `custo_unitario_kg` gravado no
 * anterior; sem nenhum, null (a perda fica só em kg; a devolução, sem depósito, não precisa de custo).
 *
 * As camadas de custo da sobra (D-PROD-212) já encolhem pelo que saiu: o ciclo novo herda só `sobra_kg` (o que FICA),
 * e `camadasDaSobraHerdada` reduz as camadas do fechamento anterior na proporção. Nada muda nelas aqui.
 *
 * Campos que só o servidor grava no lançamento (reservados no corpo): ver `CAMPOS_DA_SOBRA_NO_ESTOQUE`.
 */
import { registrarEvento } from '../auditoria/auditService.js';
import { comoPublico as movimentoPublico } from '../movimentacoesEstoque/movimentacaoEstoqueService.js';
import { aplicarDevolucaoSuplementacao, numerarMovimentos, ORIGEM_SUPLEMENTACAO } from '../estoqueFisico/estoqueFisicoMotor.js';
import { unidadeEstoqueEfetiva } from '../produtos/produtoUnidadesConversao.js';
import { CAMPOS_RESERVADOS_SUPLEMENTACAO, diaDoLancamento, textoOuNulo } from './suplementacaoCocho.js';

/** Os campos que o servidor grava no lançamento (reservados no corpo: `CAMPOS_RESERVADOS_SUPLEMENTACAO`). */
export const CAMPOS_DA_SOBRA_NO_ESTOQUE = Object.freeze(CAMPOS_RESERVADOS_SUPLEMENTACAO.filter((c) => c.startsWith('perda_') || c.startsWith('devolucao_')));

export const DEVOLUCAO_NO_DEPOSITO = 'deposito';
export const DEVOLUCAO_SEM_DEPOSITO = 'sem_deposito';

/** Tamanho do texto do motivo do movimento (coluna). */
const LIMITE_MOTIVO = 255;

/** @param {unknown} v */
const kgPositivo = (v) => {
  const n = Number(v);
  return v !== null && v !== undefined && v !== '' && Number.isFinite(n) && n > 0 ? n : 0;
};

/** @param {number} n */
const quatroCasas = (n) => Number(n.toFixed(4));

/** @param {unknown} v */
const custoValido = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

/**
 * A baixa do lançamento anterior, provada pelo servidor: Saída `suplementacao` ATIVA do cocho, citada pelo anterior.
 * Sem ela → null (o anterior não baixou de depósito nenhum, ou a baixa foi estornada).
 * @param {any} tx @param {string} cli @param {string} empresaId @param {string} ponto @param {any} anterior
 */
const baixaDoAnterior = async (tx, cli, empresaId, ponto, anterior) => {
  const id = textoOuNulo(anterior?.dados?.movimentacao_estoque_id);
  if (!id) return null;
  const m = await tx.movimentacaoEstoque.findUnique({ where: { cliente_id_id: { cliente_id: cli, id } } });
  const valida = m && m.empresa_id === empresaId && m.tipo_movimentacao === 'Saída' && m.origem_sistema === ORIGEM_SUPLEMENTACAO
    && m.tipo_detalhado === 'suplementacao' && (m.ponto_suplementacao_id ?? null) === ponto && m.status === 'Ativa'
    && typeof m.local_estoque_origem === 'string' && m.local_estoque_origem && !m.local_estoque_destino;
  return valida ? m : null;
};

/**
 * O custo/kg do ciclo anterior: o da baixa (verdade do estoque) → o gravado no anterior → null.
 * @param {any} baixa @param {any} anterior
 * @returns {number|null}
 */
export const custoDoCicloAnterior = (baixa, anterior) => custoValido(baixa?.valor_unitario) ?? custoValido(anterior?.dados?.custo_unitario_kg);

/**
 * O lote do fabricante da última fatia da baixa anterior (produto com controle de lote): a devolução volta com ele.
 * @param {any} tx @param {string} cli @param {any} baixa
 */
const loteDaBaixa = async (tx, cli, baixa) => {
  const fatias = Array.isArray(baixa?.lotes_consumidos) ? baixa.lotes_consumidos : [];
  const ultima = fatias.at(-1);
  const id = textoOuNulo(ultima?.lote_id);
  if (!id) return undefined;
  const camada = await tx.estoqueLoteNota.findFirst({ where: { cliente_id: cli, id }, select: { lote_fabricante: true, data_validade: true } });
  if (!camada?.lote_fabricante) return undefined;
  return { fabricante: camada.lote_fabricante, validade: camada.data_validade ? new Date(camada.data_validade).toISOString().slice(0, 10) : null };
};

/**
 * Registra a perda e faz a devolução do lançamento novo (antes de gravá-lo). Devolve os campos que o servidor junta
 * ao documento do lançamento ({} quando nada saiu do cocho) e o movimento da devolução (ou null).
 * @param {any} tx @param {{ auth: any, requestId?: string }} contexto
 * @param {{ cli: string, empresaId: string, ponto: string|null, anterior: any, evento: Record<string, any>, operationKey: string }} a
 * @returns {Promise<{ campos: Record<string, unknown>, movimento: any|null }>}
 */
export const registrarSobraNoEstoque = async (tx, contexto, { cli, empresaId, ponto, anterior, evento, operationKey }) => {
  const descartada = kgPositivo(evento.sobra_descartada_kg);
  const devolvida = kgPositivo(evento.sobra_devolvida_estoque_kg);
  if (!descartada && !devolvida) return { campos: {}, movimento: null };

  const baixa = ponto && anterior ? await baixaDoAnterior(tx, cli, empresaId, ponto, anterior) : null;
  const custoKg = anterior ? custoDoCicloAnterior(baixa, anterior) : null;
  /** @type {Record<string, unknown>} */
  const campos = {};

  if (descartada) {
    campos.perda_descarte_kg = descartada;
    campos.perda_custo_kg = custoKg;
    campos.perda_valor = custoKg === null ? null : quatroCasas(descartada * custoKg);
    campos.perda_ciclo_evento_id = anterior?.id ?? null;
  }

  let movimento = null;
  if (devolvida) {
    const dia = diaDoLancamento(evento.data_lancamento);
    const produto = baixa
      ? await tx.produto.findFirst({ where: { cliente_id: cli, empresa_id: empresaId, id: baixa.produto_id } })
      : null;
    const unidade = produto ? unidadeEstoqueEfetiva(produto) : null;
    if (baixa && produto && (unidade === 'KG' || unidade === 'L') && /^\d{4}-\d{2}-\d{2}$/.test(dia)) {
      const nomeCocho = textoOuNulo(evento.ponto_nome) ?? 'cocho';
      const r = await aplicarDevolucaoSuplementacao(tx, contexto, {
        empresaId,
        produto,
        local: { id: baixa.local_estoque_origem, nome: baixa.local_origem ?? null },
        // Em texto: o motor não aceita número com casas (12,5 kg ou R$ 2,10/kg viravam erro interno e nada era gravado).
        quantidadeKg: String(devolvida),
        custoUnitarioKg: String(custoKg ?? 0),
        dia,
        operacaoId: operationKey,
        pontoSuplementacaoId: /** @type {string} */ (ponto),
        motivo: [...`Devolução da sobra do cocho ${nomeCocho}`].slice(0, LIMITE_MOTIVO).join(''),
        lote: await loteDaBaixa(tx, cli, baixa),
      });
      movimento = r.movimento;
      campos.devolucao_situacao = DEVOLUCAO_NO_DEPOSITO;
      campos.devolucao_movimentacao_id = movimento.id;
      campos.devolucao_custo_kg = custoKg ?? 0;
      campos.devolucao_valor = quatroCasas(devolvida * (custoKg ?? 0));
    } else {
      campos.devolucao_situacao = DEVOLUCAO_SEM_DEPOSITO;
      campos.devolucao_movimentacao_id = null;
      campos.devolucao_custo_kg = custoKg;
      campos.devolucao_valor = custoKg === null ? null : quatroCasas(devolvida * custoKg);
    }
  }
  return { campos, movimento };
};

/**
 * No FIM da transação do lançamento: numera o movimento da devolução (a sequência única de movimentos, como toda
 * escrita do motor) e o audita. Devolve o movimento numerado (ou null).
 * @param {any} tx @param {any} contexto @param {string} cli @param {any} movimento
 */
export const numerarEAuditarDevolucao = async (tx, contexto, cli, movimento) => {
  if (!movimento) return null;
  await numerarMovimentos(tx, cli, [movimento.id]);
  const numerado = await tx.movimentacaoEstoque.findUnique({ where: { cliente_id_id: { cliente_id: cli, id: movimento.id } } });
  await registrarEvento(contexto, { acao: 'create', entidade: 'MovimentacaoEstoque', entidadeId: numerado.id, dadosNovos: movimentoPublico(numerado) }, tx);
  return numerado;
};
