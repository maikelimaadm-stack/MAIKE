/**
 * Base comum de EST-001 a EST-004: cada linha de documento que move estoque, com o movimento e o estorno que ela cita.
 *
 * Colunas: `entidade`, `id`, `empresa_id`, `documento_id`, `produto_id`, `local_estoque_id`, `quantidade` (na unidade de
 * estoque), `sentido` e `origem` esperados do movimento, `mov_id`, `estorno_id`, `vigente` (a linha ainda vale: o movimento
 * tem de estar ativo) e `valor` (o que o movimento tem de valer; nulo = não se compara: a venda leva o custo, não o preço).
 *
 * O custo da compra é o líquido mais as despesas cobradas fora do documento; o da entrada manual, bruto − desconto +
 * acréscimo + despesas rateadas (D-PROD-672). O lançamento ligado a um documento do Estoque, ou só no financeiro, não tem
 * movimento e fica de fora daqui (FIN-007 e FIN-011).
 */
import { Prisma } from '@prisma/client';

import {
  ORIGEM_ABASTECIMENTO, ORIGEM_AJUSTE_ESTOQUE, ORIGEM_PROCESSO_AREA, ORIGEM_SAIDA_ESTOQUE, ORIGEM_SISTEMA, ORIGENS_DOCUMENTADAS, ehOrigemEntradaDocumentada,
} from '../../estoqueFisico/estoqueFisicoMotor.js';

/** A origem da entrada manual vem do motor, que é quem a escreve (P7, D-PROD-257: ela não é citada fora dele). */
const ORIGEM_DA_ENTRADA = ORIGENS_DOCUMENTADAS.find(ehOrigemEntradaDocumentada);
/** As origens cujo movimento é citado por uma linha de documento. */
export const ORIGENS_COM_LINHA = Object.freeze([ORIGEM_SISTEMA, ORIGEM_ABASTECIMENTO, ...ORIGENS_DOCUMENTADAS]);

/** @param {string} cli */
export const linhasDeDocumento = (cli) => Prisma.sql`
  SELECT 'OperacaoFinanceiraItem' AS entidade, i.id, i.empresa_id, i.operacao_id AS documento_id, i.produto_id, i.local_estoque_id, i.quantidade_estoque AS quantidade,
         CASE o.direcao WHEN 'PAGAR' THEN 'Entrada' ELSE 'Saída' END AS sentido, ${ORIGEM_SISTEMA}::text AS origem,
         i.movimentacao_estoque_id AS mov_id, i.movimentacao_estorno_id AS estorno_id, o.status = 'CONFIRMADO' AS vigente,
         CASE WHEN o.direcao = 'PAGAR' THEN i.valor_liquido + COALESCE(i.valor_despesas_externas, 0) END AS valor
    FROM "OperacaoFinanceiraItem" i JOIN "OperacaoFinanceira" o ON o.cliente_id = i.cliente_id AND o.id = i.operacao_id
   WHERE i.cliente_id = ${cli} AND i.movimentacao_estoque_id IS NOT NULL
  UNION ALL
  SELECT 'EntradaEstoqueItem', i.id, i.empresa_id, i.entrada_id, i.produto_id, i.local_estoque_id, i.quantidade_estoque, 'Entrada', ${ORIGEM_DA_ENTRADA}::text,
         i.movimentacao_estoque_id, i.movimentacao_estorno_id, d.status = 'CONFIRMADA' AND i.revisao_fim IS NULL,
         i.valor_total - COALESCE(i.valor_desconto, 0) + COALESCE(i.valor_acrescimo, 0) + COALESCE(i.custo_despesas, 0)
    FROM "EntradaEstoqueItem" i JOIN "EntradaEstoque" d ON d.cliente_id = i.cliente_id AND d.id = i.entrada_id
   WHERE i.cliente_id = ${cli} AND i.movimentacao_estoque_id IS NOT NULL
  UNION ALL
  SELECT 'SaidaEstoqueItem', i.id, i.empresa_id, i.saida_id, i.produto_id, i.local_estoque_id, i.quantidade_estoque, 'Saída', ${ORIGEM_SAIDA_ESTOQUE}::text,
         i.movimentacao_estoque_id, i.movimentacao_estorno_id, d.status = 'CONFIRMADA', i.valor_total
    FROM "SaidaEstoqueItem" i JOIN "SaidaEstoque" d ON d.cliente_id = i.cliente_id AND d.id = i.saida_id
   WHERE i.cliente_id = ${cli}
  UNION ALL
  SELECT 'AjusteEstoqueItem', i.id, i.empresa_id, i.ajuste_id, i.produto_id, i.local_estoque_id, abs(i.diferenca), CASE i.tipo WHEN 'SOBRA' THEN 'Entrada' ELSE 'Saída' END, ${ORIGEM_AJUSTE_ESTOQUE}::text,
         i.movimentacao_estoque_id, i.movimentacao_estorno_id, d.status = 'CONFIRMADA', i.valor_total
    FROM "AjusteEstoqueItem" i JOIN "AjusteEstoque" d ON d.cliente_id = i.cliente_id AND d.id = i.ajuste_id
   WHERE i.cliente_id = ${cli} AND i.movimentacao_estoque_id IS NOT NULL
  UNION ALL
  -- a versão anterior de um abastecimento corrigido (D-PROD-760) guarda a saída antiga, que nasceu no registro vivo
  SELECT 'AbastecimentoBem', b.id, b.empresa_id, COALESCE(b.versao_de_id, b.id), b.produto_id, b.local_estoque_id, b.quantidade, 'Saída', ${ORIGEM_ABASTECIMENTO}::text,
         b.movimentacao_estoque_id, b.movimentacao_estorno_id, b.status = 'CONFIRMADO', b.custo_total
    FROM "AbastecimentoBem" b WHERE b.cliente_id = ${cli} AND b.movimentacao_estoque_id IS NOT NULL
  UNION ALL
  SELECT 'ManutencaoBemItem', i.id, i.empresa_id, i.manutencao_id, i.produto_id, i.local_estoque_id, i.quantidade_estoque, 'Saída', ${ORIGEM_PROCESSO_AREA}::text,
         i.movimentacao_estoque_id, i.movimentacao_estorno_id, i.excluido_em IS NULL AND d.excluido_em IS NULL, NULL
    FROM "ManutencaoBemItem" i JOIN "ManutencaoBem" d ON d.cliente_id = i.cliente_id AND d.id = i.manutencao_id
   WHERE i.cliente_id = ${cli}
  UNION ALL
  -- a linha trocada na edição fica só com o estorno; a atividade excluída exige estorno em toda linha
  SELECT 'ApontamentoAtividadeProduto', i.id, i.empresa_id, i.apontamento_atividade_id, i.produto_id, i.local_estoque_id, i.quantidade_estoque, 'Saída', ${ORIGEM_PROCESSO_AREA}::text,
         i.movimentacao_estoque_id, i.movimentacao_estorno_id, d.excluido_em IS NULL AND i.movimentacao_estorno_id IS NULL, NULL
    FROM "ApontamentoAtividadeProduto" i JOIN "ApontamentoAtividade" d ON d.cliente_id = i.cliente_id AND d.id = i.apontamento_atividade_id
   WHERE i.cliente_id = ${cli}
  UNION ALL
  SELECT 'DiarioMaquinaProduto', i.id, i.empresa_id, i.diario_maquina_id, i.produto_id, i.local_estoque_id, i.quantidade_estoque, 'Saída', ${ORIGEM_PROCESSO_AREA}::text,
         i.movimentacao_estoque_id, i.movimentacao_estorno_id, i.excluido_em IS NULL AND d.excluido_em IS NULL, NULL
    FROM "DiarioMaquinaProduto" i JOIN "DiarioMaquina" d ON d.cliente_id = i.cliente_id AND d.id = i.diario_maquina_id
   WHERE i.cliente_id = ${cli}`;
