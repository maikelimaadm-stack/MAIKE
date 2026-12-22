/**
 * Regras de integridade do ESTOQUE (D-PROD-702). Saldo, lote, fatia, par de estorno e transferência são da
 * reconciliação (`adaptadores/reconciliacaoEstoque.js`); custo médio, do replay (`adaptadores/custoMedio.js`). Aqui só o
 * que ninguém conferia: documento × movimento, valor, despesas, cocho e nota repetida.
 */
import { Prisma } from '@prisma/client';

import { ORIGENS_COM_LINHA, linhasDeDocumento } from './linhasDeDocumento.js';

/** @type {readonly import('../catalogoRegras.js').RegraSql[]} */
export const REGRAS_ESTOQUE = Object.freeze([
  {
    codigo: 'EST-001', gravidade: 'ALTA', gravidadePorMotivo: { deposito: 'MEDIA', documento_de_origem: 'MEDIA', movimento_inexistente: 'ALTA', produto: 'ALTA', empresa: 'ALTA', quantidade: 'ALTA', sentido: 'ALTA' },
    regra: 'a linha do documento e o movimento que ela cita têm o mesmo produto, empresa, depósito, sentido, origem, documento e quantidade',
    recomendacao: 'Abra o documento e o movimento, confira com o papel e corrija pela tela do documento (editar ou excluir e lançar de novo).',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH linhas AS (${linhasDeDocumento(cli)}), x AS (
        SELECT l.entidade || ':' || l.id AS chave, l.empresa_id, l.entidade, l.id AS registro_id,
               concat_ws(',', CASE WHEN m.id IS NULL THEN 'movimento_inexistente' END, CASE WHEN m.produto_id <> l.produto_id THEN 'produto' END, CASE WHEN m.empresa_id <> l.empresa_id THEN 'empresa' END,
                 CASE WHEN m.quantidade <> l.quantidade THEN 'quantidade' END, CASE WHEN m.tipo_movimentacao <> l.sentido THEN 'sentido' END,
                 CASE WHEN m.id IS NOT NULL AND (CASE l.sentido WHEN 'Entrada' THEN m.local_estoque_destino ELSE m.local_estoque_origem END) IS DISTINCT FROM l.local_estoque_id THEN 'deposito' END,
                 CASE WHEN m.id IS NOT NULL AND (m.origem_sistema IS DISTINCT FROM l.origem OR m.lancamento_origem_id IS DISTINCT FROM l.documento_id) THEN 'documento_de_origem' END) AS motivo,
               jsonb_build_object('quantidade', l.quantidade, 'produto_id', l.produto_id, 'local_estoque_id', l.local_estoque_id, 'sentido', l.sentido, 'documento_id', l.documento_id) AS esperado,
               jsonb_build_object('movimento_id', l.mov_id, 'quantidade', m.quantidade, 'produto_id', m.produto_id, 'local_estoque_id', COALESCE(m.local_estoque_destino, m.local_estoque_origem), 'sentido', m.tipo_movimentacao, 'documento_id', m.lancamento_origem_id) AS encontrado
          FROM linhas l LEFT JOIN "MovimentacaoEstoque" m ON m.cliente_id = ${cli} AND m.id = l.mov_id
      )`,
  },
  {
    codigo: 'EST-002', gravidade: 'CRITICA',
    regra: 'documento em vigor tem a baixa/entrada ativa e sem estorno; documento cancelado, excluído ou linha trocada tem o movimento estornado pelo estorno que a linha cita',
    recomendacao: 'O saldo do produto não acompanha o documento. Confira o saldo físico e relate o problema com o código do registro: não faça ajuste por cima antes de saber a causa.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH linhas AS (${linhasDeDocumento(cli)}), x AS (
        SELECT l.entidade || ':' || l.id AS chave, l.empresa_id, l.entidade, l.id AS registro_id,
               CASE WHEN l.vigente AND l.estorno_id IS NOT NULL THEN 'vigente_com_estorno'
                    WHEN l.vigente AND (m.status IS DISTINCT FROM 'Ativa' OR m.movimento_filho_id IS NOT NULL) THEN 'vigente_com_movimento_estornado'
                    WHEN NOT l.vigente AND l.estorno_id IS NULL THEN 'encerrado_sem_estorno'
                    WHEN NOT l.vigente AND (m.status IS DISTINCT FROM 'Estornada' OR m.movimento_filho_id IS DISTINCT FROM l.estorno_id) THEN 'estorno_nao_e_do_movimento' END AS motivo,
               jsonb_build_object('situacao', CASE WHEN l.vigente THEN 'em vigor' ELSE 'encerrado' END, 'movimento', CASE WHEN l.vigente THEN 'Ativa' ELSE 'Estornada' END, 'estorno_id', l.estorno_id) AS esperado,
               jsonb_build_object('movimento_id', l.mov_id, 'movimento', m.status, 'estorno_id', m.movimento_filho_id, 'documento_id', l.documento_id) AS encontrado
          FROM linhas l LEFT JOIN "MovimentacaoEstoque" m ON m.cliente_id = ${cli} AND m.id = l.mov_id
      )`,
  },
  {
    codigo: 'EST-003', gravidade: 'ALTA',
    regra: 'todo movimento ativo nascido de um documento é citado por exatamente uma linha de documento',
    recomendacao: 'Este movimento mexe no saldo sem um documento que o explique (ou com dois). Confira a origem dele antes de qualquer ajuste de inventário.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH linhas AS (${linhasDeDocumento(cli)}), citados AS (SELECT mov_id, count(*) AS n, array_agg(entidade || ':' || id ORDER BY entidade, id) AS linhas FROM linhas GROUP BY mov_id), x AS (
        SELECT m.id AS chave, m.empresa_id, 'MovimentacaoEstoque' AS entidade, m.id AS registro_id,
               CASE WHEN c.mov_id IS NULL THEN 'sem_linha_de_documento' ELSE 'citado_por_mais_de_uma_linha' END AS motivo,
               jsonb_build_object('linhas', 1) AS esperado,
               jsonb_build_object('linhas', COALESCE(c.n, 0), 'citado_por', c.linhas, 'origem', m.origem_sistema, 'documento_id', m.lancamento_origem_id, 'quantidade', m.quantidade) AS encontrado
          FROM "MovimentacaoEstoque" m LEFT JOIN citados c ON c.mov_id = m.id
         WHERE m.cliente_id = ${cli} AND m.movimento_pai_id IS NULL
           AND ((c.mov_id IS NULL AND m.status = 'Ativa' AND m.origem_sistema IN (${Prisma.join([...ORIGENS_COM_LINHA])})) OR c.n > 1)
      )`,
  },
  {
    codigo: 'EST-004', gravidade: 'MEDIA',
    regra: 'o valor gravado no documento é o valor do movimento (saída, ajuste, abastecimento; entrada = bruto − desconto + acréscimo + despesas; compra = líquido + despesas externas). Venda não entra: o movimento leva o custo, não o preço',
    recomendacao: 'O custo do estoque e o valor do documento não são o mesmo. Edite o documento pela tela para refazer o custo e confira de novo.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH linhas AS (${linhasDeDocumento(cli)}), x AS (
        SELECT l.entidade || ':' || l.id AS chave, l.empresa_id, l.entidade, l.id AS registro_id, 'valor_do_documento_difere_do_movimento' AS motivo,
               jsonb_build_object('valor_total', l.valor) AS esperado, jsonb_build_object('movimento_id', m.id, 'valor_total', m.valor_total, 'diferenca', m.valor_total - l.valor) AS encontrado
          FROM linhas l JOIN "MovimentacaoEstoque" m ON m.cliente_id = ${cli} AND m.id = l.mov_id
         WHERE l.valor IS NOT NULL AND m.valor_total IS DISTINCT FROM round(l.valor, 4)
      )`,
  },
  {
    codigo: 'EST-005', gravidade: 'MEDIA',
    regra: 'no movimento: quantidade positiva, valor total = quantidade × custo unitário (tolerância do arredondamento de 4 casas do unitário) e saldo depois = saldo antes ± quantidade',
    recomendacao: 'Confira a quantidade e o custo deste movimento no documento que o criou.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH x AS (
        SELECT m.id AS chave, m.empresa_id, 'MovimentacaoEstoque' AS entidade, m.id AS registro_id,
               concat_ws(',', CASE WHEN m.quantidade <= 0 THEN 'quantidade_nao_positiva' END,
                 CASE WHEN abs(m.valor_total - m.quantidade * m.valor_unitario) > abs(m.quantidade) * 0.00005 + 0.0001 THEN 'valor_total_x_unitario' END,
                 CASE WHEN m.valor_total < 0 OR m.valor_unitario < 0 THEN 'valor_negativo' END,
                 CASE WHEN m.saldo_depois <> m.saldo_antes + CASE m.tipo_movimentacao WHEN 'Entrada' THEN m.quantidade ELSE -m.quantidade END THEN 'saldo_depois_incoerente' END) AS motivo,
               jsonb_build_object('valor_total', round(m.quantidade * m.valor_unitario, 4), 'saldo_depois', m.saldo_antes + CASE m.tipo_movimentacao WHEN 'Entrada' THEN m.quantidade ELSE -m.quantidade END) AS esperado,
               jsonb_build_object('quantidade', m.quantidade, 'valor_unitario', m.valor_unitario, 'valor_total', m.valor_total, 'saldo_antes', m.saldo_antes, 'saldo_depois', m.saldo_depois) AS encontrado
          FROM "MovimentacaoEstoque" m WHERE m.cliente_id = ${cli} AND m.tipo_movimentacao IN ('Entrada', 'Saída')
      )`,
  },
  {
    codigo: 'EST-006', gravidade: 'ALTA',
    regra: 'lançamento de cocho em vigor cita uma baixa (e uma devolução) ativa e só dele; cancelado, estornada; e toda baixa de suplementação com mais de 1 dia tem o lançamento (a tela grava em dois pedidos: baixa e depois lançamento). O do cancelado pode ter saído com o produto excluído (D-PROD-772)',
    recomendacao: 'Confira no cocho se a baixa foi mesmo usada. Se foi, faça o lançamento que falta; se não foi, cancele pela tela do cocho.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH ev AS (
        SELECT e.id, e.empresa_id, COALESCE(e.dados->>'situacao', '') = 'cancelado' AS cancelado, v.papel, v.sentido, v.mov_id
          FROM "SuplementacaoEvento" e
          CROSS JOIN LATERAL (VALUES ('saida', 'Saída', NULLIF(e.dados->>'movimentacao_estoque_id', '')), ('devolucao', 'Entrada', NULLIF(e.dados->>'devolucao_movimentacao_id', ''))) v(papel, sentido, mov_id)
         WHERE e.cliente_id = ${cli} AND v.mov_id IS NOT NULL
      ), x AS (
        SELECT 'SuplementacaoEvento:' || ev.id || ':' || ev.papel AS chave, ev.empresa_id, 'SuplementacaoEvento' AS entidade, ev.id AS registro_id,
               concat_ws(',', CASE WHEN m.id IS NULL AND NOT ev.cancelado THEN 'movimento_inexistente' END, CASE WHEN m.empresa_id <> ev.empresa_id THEN 'empresa' END, CASE WHEN m.tipo_movimentacao <> ev.sentido THEN 'sentido' END,
                 CASE WHEN m.id IS NOT NULL AND NOT ev.cancelado AND (m.status <> 'Ativa' OR m.movimento_filho_id IS NOT NULL) THEN 'em_vigor_com_movimento_estornado' END,
                 CASE WHEN ev.cancelado AND m.status = 'Ativa' THEN 'cancelado_sem_estorno' END,
                 CASE WHEN NOT ev.cancelado AND count(*) FILTER (WHERE NOT ev.cancelado) OVER (PARTITION BY ev.mov_id) > 1 THEN 'movimento_citado_duas_vezes' END) AS motivo,
               jsonb_build_object('movimento', CASE WHEN ev.cancelado THEN 'Estornada' ELSE 'Ativa' END) AS esperado,
               jsonb_build_object('papel', ev.papel, 'movimento_id', ev.mov_id, 'movimento', m.status, 'sentido', m.tipo_movimentacao) AS encontrado
          FROM ev LEFT JOIN "MovimentacaoEstoque" m ON m.cliente_id = ${cli} AND m.id = ev.mov_id
        UNION ALL
        SELECT 'MovimentacaoEstoque:' || m.id, m.empresa_id, 'MovimentacaoEstoque', m.id, 'baixa_sem_lancamento_de_cocho', jsonb_build_object('lancamentos', 1),
               jsonb_build_object('lancamentos', 0, 'quantidade', m.quantidade, 'produto_id', m.produto_id, 'ponto_suplementacao_id', m.ponto_suplementacao_id, 'criado_em', m."createdAt")
          FROM "MovimentacaoEstoque" m
         WHERE m.cliente_id = ${cli} AND m.origem_sistema = 'suplementacao' AND m.tipo_detalhado = 'saida_suplementacao' AND m.status = 'Ativa' AND m.movimento_pai_id IS NULL
           AND m."createdAt" < (now() AT TIME ZONE 'UTC') - interval '1 day' AND NOT EXISTS (SELECT 1 FROM ev WHERE ev.mov_id = m.id)
      )`,
  },
  {
    codigo: 'EST-007', gravidade: 'INFORMATIVA', certeza: 'possivel',
    regra: 'o mesmo documento do mesmo fornecedor, na mesma fazenda, só entra uma vez no estoque, somando a entrada manual e a compra do Financeiro que mexe no estoque. A compra ligada a uma entrada (ou só no financeiro) é a mesma nota de propósito e não conta',
    recomendacao: 'Pode ser a mesma nota lançada duas vezes. Compare os dois documentos e exclua o que estiver sobrando.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH docs AS (
        SELECT 'EntradaEstoque' AS entidade, e.id, e.empresa_id, e.fornecedor_id AS parceiro_id, upper(btrim(e.documento_numero)) AS documento, e.numero
          FROM "EntradaEstoque" e WHERE e.cliente_id = ${cli} AND e.status = 'CONFIRMADA' AND btrim(COALESCE(e.documento_numero, '')) <> ''
        UNION ALL
        SELECT 'OperacaoFinanceira', o.id, o.empresa_id, o.parceiro_id, upper(btrim(o.documento_referencia)), o.numero
          FROM "OperacaoFinanceira" o WHERE o.cliente_id = ${cli} AND o.status = 'CONFIRMADO' AND o.direcao = 'PAGAR' AND btrim(COALESCE(o.documento_referencia, '')) <> ''
           AND COALESCE(o.efeito_estoque, 'GERA') = 'GERA' AND EXISTS (SELECT 1 FROM "OperacaoFinanceiraItem" i WHERE i.cliente_id = o.cliente_id AND i.operacao_id = o.id AND i.tipo_item = 'MERCADORIA')
      ), x AS (
        SELECT d.entidade || ':' || d.id AS chave, d.empresa_id, d.entidade, d.id AS registro_id, CASE WHEN count(*) OVER w > 1 THEN 'documento_repetido' END AS motivo, jsonb_build_object('documentos', 1) AS esperado,
               jsonb_build_object('documentos', count(*) OVER w, 'documento', d.documento, 'numeros', array_agg(d.entidade || ' ' || d.numero) OVER w) AS encontrado
          FROM docs d WINDOW w AS (PARTITION BY d.empresa_id, d.parceiro_id, d.documento)
      )`,
  },
  {
    codigo: 'EST-008', gravidade: 'MEDIA',
    regra: 'na entrada manual confirmada, a parte das despesas posta no custo das linhas em vigor soma exatamente as despesas da entrada (frete, seguro…); e linha com custo zero não recebe nem perde valor',
    recomendacao: 'Abra a entrada, confira as despesas (frete, seguro e outras) e salve de novo para refazer o custo das linhas.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH d AS (SELECT entrada_id, sum(valor) AS despesas FROM "EntradaEstoqueDespesa" WHERE cliente_id = ${cli} GROUP BY entrada_id),
      i AS (SELECT entrada_id, sum(COALESCE(custo_despesas, 0)) AS rateado FROM "EntradaEstoqueItem" WHERE cliente_id = ${cli} AND revisao_fim IS NULL GROUP BY entrada_id), x AS (
        SELECT e.id AS chave, e.empresa_id, 'EntradaEstoque' AS entidade, e.id AS registro_id, 'despesas_x_custo_das_linhas' AS motivo, jsonb_build_object('despesas', COALESCE(d.despesas, 0)) AS esperado, jsonb_build_object('no_custo_das_linhas', COALESCE(i.rateado, 0), 'numero', e.numero) AS encontrado
          FROM "EntradaEstoque" e LEFT JOIN d ON d.entrada_id = e.id LEFT JOIN i ON i.entrada_id = e.id
         WHERE e.cliente_id = ${cli} AND e.status = 'CONFIRMADA' AND COALESCE(d.despesas, 0) <> COALESCE(i.rateado, 0)
      )`,
  },
]);
