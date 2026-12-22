/**
 * Regras de integridade do FINANCEIRO (D-PROD-702). Só somam e comparam o que está gravado: nenhuma conta financeira é
 * refeita aqui (a conta é de `financeiro/valoresAquisicao.js` e `operacaoFinanceiraPlano.js`). O que o banco já recusa
 * (líquido = bruto − desconto + acréscimo, baixa acima do título, parcela repetida) não vira regra.
 */
import { Prisma } from '@prisma/client';

/** @type {readonly import('../catalogoRegras.js').RegraSql[]} */
export const REGRAS_FINANCEIRO = Object.freeze([
  {
    codigo: 'FIN-001', gravidade: 'CRITICA',
    regra: 'a soma das parcelas é o valor total do lançamento; numeração 1..n e total de parcelas iguais à quantidade de títulos',
    recomendacao: 'O que será pago ou recebido não é o valor do lançamento. Confira as parcelas e retifique o lançamento pela tela.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH t AS (
        SELECT operacao_id, count(*) AS n, sum(valor) AS soma, min(numero_parcela) AS menor, max(numero_parcela) AS maior, min(total_parcelas) AS tp_min, max(total_parcelas) AS tp_max
          FROM "TituloFinanceiro" WHERE cliente_id = ${cli} GROUP BY operacao_id
      ), x AS (
        SELECT o.id AS chave, o.empresa_id, 'OperacaoFinanceira' AS entidade, o.id AS registro_id,
               concat_ws(',', CASE WHEN t.operacao_id IS NULL THEN 'sem_titulo' END, CASE WHEN t.soma <> o.valor_total THEN 'soma_das_parcelas' END,
                 CASE WHEN t.menor <> 1 OR t.maior <> t.n OR t.tp_min <> t.n OR t.tp_max <> t.n THEN 'numeracao_das_parcelas' END) AS motivo,
               jsonb_build_object('soma', o.valor_total, 'parcelas', t.n) AS esperado, jsonb_build_object('soma', COALESCE(t.soma, 0), 'parcelas', t.n, 'total_parcelas', t.tp_max, 'status', o.status) AS encontrado
          FROM "OperacaoFinanceira" o LEFT JOIN t ON t.operacao_id = o.id
         WHERE o.cliente_id = ${cli} AND NOT (o.status = 'RASCUNHO' AND t.operacao_id IS NULL)
      )`,
  },
  {
    codigo: 'FIN-002', gravidade: 'ALTA',
    regra: 'rateio geral soma o valor total; rateio por item soma o valor líquido de cada item; o documento usa só uma das duas formas',
    recomendacao: 'Os relatórios por natureza e centro ficam errados. Retifique o lançamento conferindo o rateio.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH g AS (SELECT operacao_id, sum(valor) AS soma FROM "OperacaoFinanceiraRateio" WHERE cliente_id = ${cli} GROUP BY operacao_id),
      i AS (
        SELECT it.operacao_id, count(*) FILTER (WHERE r.soma IS DISTINCT FROM it.valor_liquido) AS itens_ruins, count(r.soma) AS itens_com, sum(r.soma) AS soma
          FROM "OperacaoFinanceiraItem" it LEFT JOIN (SELECT item_id, sum(valor) AS soma FROM "OperacaoFinanceiraItemRateio" WHERE cliente_id = ${cli} GROUP BY item_id) r ON r.item_id = it.id
         WHERE it.cliente_id = ${cli} GROUP BY it.operacao_id
      ), cruzado AS (
        SELECT DISTINCT r.operacao_id FROM "OperacaoFinanceiraItemRateio" r JOIN "OperacaoFinanceiraItem" it ON it.cliente_id = r.cliente_id AND it.id = r.item_id
         WHERE r.cliente_id = ${cli} AND it.operacao_id <> r.operacao_id
      ), x AS (
        SELECT o.id AS chave, o.empresa_id, 'OperacaoFinanceira' AS entidade, o.id AS registro_id,
               concat_ws(',', CASE WHEN o.rateio_escopo IS DISTINCT FROM 'POR_ITEM' AND g.soma IS DISTINCT FROM o.valor_total THEN 'rateio_geral_soma' END,
                 CASE WHEN o.rateio_escopo = 'POR_ITEM' AND COALESCE(i.itens_ruins, 1) > 0 THEN 'rateio_do_item_soma' END,
                 CASE WHEN g.soma IS NOT NULL AND i.itens_com > 0 THEN 'as_duas_formas' END, CASE WHEN c.operacao_id IS NOT NULL THEN 'item_de_outro_documento' END) AS motivo,
               jsonb_build_object('valor_total', o.valor_total) AS esperado, jsonb_build_object('escopo', COALESCE(o.rateio_escopo, 'GERAL'), 'geral', g.soma, 'por_item', i.soma, 'itens_divergentes', i.itens_ruins) AS encontrado
          FROM "OperacaoFinanceira" o LEFT JOIN g ON g.operacao_id = o.id LEFT JOIN i ON i.operacao_id = o.id LEFT JOIN cruzado c ON c.operacao_id = o.id
         WHERE o.cliente_id = ${cli} AND o.status <> 'RASCUNHO'
      )`,
  },
  {
    codigo: 'FIN-003', gravidade: 'ALTA',
    regra: 'com itens, a soma dos itens fecha com o cabeçalho: bruto, desconto, acréscimo e líquido (vale também com as linhas de desconto/acréscimo/despesa da PR #759, que continuam somando no cabeçalho). O excluído e a versão substituída ficam de fora: as linhas deles podem ter saído com o produto excluído (D-PROD-772)',
    recomendacao: 'Confira os itens, o desconto e o acréscimo do lançamento e retifique pela tela.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH i AS (
        SELECT operacao_id, count(*) AS n, sum(valor_total) AS bruto, sum(valor_desconto_rateado) AS desconto, sum(valor_acrescimo_rateado) AS acrescimo, sum(valor_liquido) AS liquido
          FROM "OperacaoFinanceiraItem" WHERE cliente_id = ${cli} GROUP BY operacao_id
      ), x AS (
        SELECT o.id AS chave, o.empresa_id, 'OperacaoFinanceira' AS entidade, o.id AS registro_id,
               concat_ws(',', CASE WHEN i.n IS NULL AND o.conteudo = 'COM_PRODUTOS' THEN 'sem_itens' END, CASE WHEN i.bruto <> o.valor_bruto THEN 'bruto' END, CASE WHEN i.desconto <> o.valor_desconto THEN 'desconto' END,
                 CASE WHEN i.acrescimo <> o.valor_acrescimo THEN 'acrescimo' END, CASE WHEN i.liquido <> o.valor_total THEN 'liquido' END) AS motivo,
               jsonb_build_object('bruto', o.valor_bruto, 'desconto', o.valor_desconto, 'acrescimo', o.valor_acrescimo, 'liquido', o.valor_total) AS esperado,
               jsonb_build_object('bruto', i.bruto, 'desconto', i.desconto, 'acrescimo', i.acrescimo, 'liquido', i.liquido, 'itens', COALESCE(i.n, 0)) AS encontrado
          FROM "OperacaoFinanceira" o LEFT JOIN i ON i.operacao_id = o.id WHERE o.cliente_id = ${cli} AND o.status <> 'RASCUNHO' AND o.excluido_em IS NULL AND o.retificado_em IS NULL
      )`,
  },
  {
    codigo: 'FIN-004', gravidade: 'MEDIA',
    regra: 'no item, total = quantidade × valor unitário arredondado nas casas da moeda; e nenhum valor do lançamento tem mais casas do que a moeda',
    recomendacao: 'Confira a quantidade e o preço do item e retifique o lançamento pela tela.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH x AS (
        SELECT i.id AS chave, i.empresa_id, 'OperacaoFinanceiraItem' AS entidade, i.id AS registro_id,
               concat_ws(',', CASE WHEN i.valor_total <> round(i.quantidade * i.valor_unitario, o.moeda_casas) THEN 'total_x_unitario' END,
                 CASE WHEN i.valor_total <> round(i.valor_total, o.moeda_casas) OR i.valor_liquido <> round(i.valor_liquido, o.moeda_casas) THEN 'casas_da_moeda' END) AS motivo,
               jsonb_build_object('valor_total', round(i.quantidade * i.valor_unitario, o.moeda_casas), 'casas', o.moeda_casas) AS esperado,
               jsonb_build_object('valor_total', i.valor_total, 'valor_liquido', i.valor_liquido, 'quantidade', i.quantidade, 'valor_unitario', i.valor_unitario, 'operacao_id', i.operacao_id) AS encontrado
          FROM "OperacaoFinanceiraItem" i JOIN "OperacaoFinanceira" o ON o.cliente_id = i.cliente_id AND o.id = i.operacao_id WHERE i.cliente_id = ${cli}
      )`,
  },
  {
    codigo: 'FIN-005', gravidade: 'CRITICA',
    regra: 'o valor baixado do título é a soma das baixas sem estorno (o banco já garante valor_liquidado entre 0 e o valor, e a situação coerente com ele; não garante que as baixas existam)',
    recomendacao: 'Compare as baixas da parcela com o extrato. Se houver baixa repetida, estorne a repetida pela tela.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH l AS (
        SELECT li.titulo_id, sum(li.valor) FILTER (WHERE es.id IS NULL) AS ativo, count(*) FILTER (WHERE es.id IS NULL) AS baixas
          FROM "LiquidacaoFinanceira" li LEFT JOIN "LiquidacaoFinanceiraEstorno" es ON es.cliente_id = li.cliente_id AND es.liquidacao_id = li.id
         WHERE li.cliente_id = ${cli} GROUP BY li.titulo_id
      ), x AS (
        SELECT t.id AS chave, t.empresa_id, 'TituloFinanceiro' AS entidade, t.id AS registro_id, CASE WHEN COALESCE(l.ativo, 0) > t.valor THEN 'baixas_maiores_que_o_titulo' ELSE 'valor_baixado_difere_das_baixas' END AS motivo,
               jsonb_build_object('valor_liquidado', COALESCE(l.ativo, 0)) AS esperado, jsonb_build_object('valor_liquidado', t.valor_liquidado, 'baixas_ativas', COALESCE(l.baixas, 0), 'valor', t.valor, 'status', t.status) AS encontrado
          FROM "TituloFinanceiro" t LEFT JOIN l ON l.titulo_id = t.id WHERE t.cliente_id = ${cli} AND t.valor_liquidado <> COALESCE(l.ativo, 0)
      )`,
  },
  {
    codigo: 'FIN-006', gravidade: 'ALTA',
    regra: 'título acompanha o lançamento: rascunho → previsto; confirmado → aberto/parcial/quitado; cancelado → cancelado (sem baixa ativa); mesma direção, parceiro e moeda',
    recomendacao: 'A parcela não acompanha o lançamento. Confira o lançamento e as baixas dele antes de pagar ou receber.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH x AS (
        SELECT t.id AS chave, t.empresa_id, 'TituloFinanceiro' AS entidade, t.id AS registro_id,
               concat_ws(',', CASE WHEN (o.status = 'RASCUNHO' AND t.status <> 'PREVISTO') OR (o.status = 'CONFIRMADO' AND t.status NOT IN ('ABERTO', 'PARCIAL', 'QUITADO')) OR (o.status = 'CANCELADO' AND t.status <> 'CANCELADO') THEN 'situacao' END,
                 CASE WHEN o.status = 'CANCELADO' AND EXISTS (SELECT 1 FROM "LiquidacaoFinanceira" li WHERE li.cliente_id = t.cliente_id AND li.titulo_id = t.id
                   AND NOT EXISTS (SELECT 1 FROM "LiquidacaoFinanceiraEstorno" es WHERE es.cliente_id = li.cliente_id AND es.liquidacao_id = li.id)) THEN 'baixa_ativa_em_cancelado' END,
                 CASE WHEN t.direcao <> o.direcao THEN 'direcao' END, CASE WHEN t.parceiro_id <> o.parceiro_id THEN 'parceiro' END, CASE WHEN t.moeda <> o.moeda THEN 'moeda' END) AS motivo,
               jsonb_build_object('lancamento', o.status, 'direcao', o.direcao, 'parceiro_id', o.parceiro_id, 'moeda', o.moeda) AS esperado,
               jsonb_build_object('titulo', t.status, 'direcao', t.direcao, 'parceiro_id', t.parceiro_id, 'moeda', t.moeda, 'operacao_id', o.id) AS encontrado
          FROM "TituloFinanceiro" t JOIN "OperacaoFinanceira" o ON o.cliente_id = t.cliente_id AND o.id = t.operacao_id WHERE t.cliente_id = ${cli}
      )`,
  },
  {
    codigo: 'FIN-007', gravidade: 'CRITICA',
    regra: 'mercadoria de lançamento confirmado que gera estoque tem movimento (compra: e o lote que ela criou); de rascunho, de lançamento ligado a um documento do Estoque ou só no financeiro, não tem',
    recomendacao: 'A mercadoria deste lançamento não bate com o que ele fez no estoque. Confira o saldo do produto e relate o problema com o código do registro.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH x AS (
        SELECT i.id AS chave, i.empresa_id, 'OperacaoFinanceiraItem' AS entidade, i.id AS registro_id,
               CASE WHEN o.status = 'RASCUNHO' THEN 'rascunho_com_movimento' WHEN COALESCE(o.efeito_estoque, 'GERA') <> 'GERA' THEN 'sem_efeito_no_estoque_com_movimento' WHEN i.movimentacao_estoque_id IS NULL THEN 'confirmado_sem_movimento' ELSE 'compra_sem_lote' END AS motivo,
               jsonb_build_object('movimento', o.status = 'CONFIRMADO' AND COALESCE(o.efeito_estoque, 'GERA') = 'GERA', 'lote', o.status = 'CONFIRMADO' AND o.direcao = 'PAGAR' AND COALESCE(o.efeito_estoque, 'GERA') = 'GERA') AS esperado,
               jsonb_build_object('efeito_estoque', o.efeito_estoque, 'movimento_id', i.movimentacao_estoque_id, 'lote_id', i.estoque_lote_nota_id, 'quantidade_estoque', i.quantidade_estoque, 'operacao_id', o.id) AS encontrado
          FROM "OperacaoFinanceiraItem" i JOIN "OperacaoFinanceira" o ON o.cliente_id = i.cliente_id AND o.id = i.operacao_id
         WHERE i.cliente_id = ${cli} AND i.tipo_item = 'MERCADORIA'
           AND ((o.status = 'CONFIRMADO' AND COALESCE(o.efeito_estoque, 'GERA') = 'GERA' AND (i.movimentacao_estoque_id IS NULL OR (o.direcao = 'PAGAR' AND i.estoque_lote_nota_id IS NULL))) OR ((o.status = 'RASCUNHO' OR (o.status = 'CONFIRMADO' AND COALESCE(o.efeito_estoque, 'GERA') <> 'GERA')) AND i.movimentacao_estoque_id IS NOT NULL))
      )`,
  },
  {
    codigo: 'FIN-008', gravidade: 'ALTA',
    regra: 'a conta a pagar da compra de animais (CADANIMAIS.operacao_financeira_id, sem FK) existe, é a pagar, da mesma fazenda, e está em vigor enquanto a entrada está; entrada excluída não deixa conta em vigor; uma conta por entrada',
    recomendacao: 'Confira a entrada de animais e a conta a pagar dela: se a conta foi refeita, a entrada precisa apontar para a nova.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH x AS (
        SELECT c.id AS chave, c.empresa_id, 'CADANIMAIS' AS entidade, c.id AS registro_id,
               concat_ws(',', CASE WHEN o.id IS NULL THEN 'conta_inexistente' END, CASE WHEN o.empresa_id <> c.empresa_id THEN 'empresa' END, CASE WHEN o.direcao <> 'PAGAR' THEN 'direcao' END,
                 CASE WHEN c.excluido_em IS NOT NULL AND o.status <> 'CANCELADO' THEN 'entrada_excluida_com_conta_em_vigor' END,
                 CASE WHEN c.excluido_em IS NULL AND o.status = 'CANCELADO' AND o.retificado_em IS NOT NULL THEN 'conta_substituida_por_outra' END,
                 CASE WHEN count(*) OVER (PARTITION BY c.operacao_financeira_id) > 1 THEN 'conta_de_mais_de_uma_entrada' END) AS motivo,
               jsonb_build_object('conta', CASE WHEN c.excluido_em IS NULL THEN 'em vigor' ELSE 'cancelada' END, 'direcao', 'PAGAR', 'empresa_id', c.empresa_id) AS esperado,
               jsonb_build_object('operacao_financeira_id', c.operacao_financeira_id, 'status', o.status, 'retificado_em', o.retificado_em, 'direcao', o.direcao, 'empresa_id', o.empresa_id, 'valor', o.valor_total) AS encontrado
          FROM "CADANIMAIS" c LEFT JOIN "OperacaoFinanceira" o ON o.cliente_id = c.cliente_id AND o.id = c.operacao_financeira_id
         WHERE c.cliente_id = ${cli} AND c.operacao_financeira_id IS NOT NULL
      )`,
  },
  {
    codigo: 'FIN-009', gravidade: 'INFORMATIVA', certeza: 'possivel',
    regra: 'dois lançamentos em vigor, sem número de documento, com o mesmo parceiro, direção, data, valor e parcelas na mesma fazenda, criados com menos de 10 minutos de diferença (com número, o banco já impede)',
    recomendacao: 'Pode ser o mesmo lançamento gravado duas vezes. Compare os dois e cancele o que estiver sobrando.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH o AS (
        SELECT o.id, o.empresa_id, o.numero, o."createdAt", lag(o.id) OVER w AS anterior, o."createdAt" - lag(o."createdAt") OVER w AS intervalo, o.valor_total, o.data_emissao, o.parceiro_id
          FROM "OperacaoFinanceira" o WHERE o.cliente_id = ${cli} AND o.status = 'CONFIRMADO' AND btrim(COALESCE(o.documento_referencia, '')) = ''
        WINDOW w AS (PARTITION BY o.empresa_id, o.direcao, o.parceiro_id, o.data_emissao, o.moeda, o.valor_total, o.condicao ORDER BY o."createdAt", o.id)
      ), x AS (
        SELECT o.id AS chave, o.empresa_id, 'OperacaoFinanceira' AS entidade, o.id AS registro_id, 'igual_ao_anterior' AS motivo, jsonb_build_object('iguais', 0) AS esperado,
               jsonb_build_object('igual_a', o.anterior, 'segundos', extract(epoch FROM o.intervalo)::int, 'valor_total', o.valor_total, 'parceiro_id', o.parceiro_id) AS encontrado
          FROM o WHERE o.intervalo < interval '10 minutes'
      )`,
  },
  {
    codigo: 'FIN-010', gravidade: 'ALTA',
    regra: 'as despesas do lançamento somam o cabeçalho e as linhas (cobradas no documento e fora dele), e o ajuste geral mais os das linhas somam o desconto e o acréscimo do cabeçalho',
    recomendacao: 'Confira as despesas, o desconto e o acréscimo do lançamento e retifique pela tela.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH d AS (
        SELECT operacao_id, sum(valor) FILTER (WHERE cobranca = 'NESTE_DOCUMENTO') AS doc, sum(valor) FILTER (WHERE cobranca = 'FORA_DO_DOCUMENTO') AS fora FROM "OperacaoFinanceiraDespesa" WHERE cliente_id = ${cli} GROUP BY operacao_id
      ), i AS (
        SELECT operacao_id, sum(COALESCE(valor_despesas_documento, 0)) AS doc, sum(COALESCE(valor_despesas_externas, 0)) AS fora, sum(COALESCE(valor_desconto_item, 0)) AS desconto, sum(COALESCE(valor_acrescimo_item, 0)) AS acrescimo
          FROM "OperacaoFinanceiraItem" WHERE cliente_id = ${cli} GROUP BY operacao_id
      ), x AS (
        SELECT o.id AS chave, o.empresa_id, 'OperacaoFinanceira' AS entidade, o.id AS registro_id,
               concat_ws(',', CASE WHEN COALESCE(d.doc, 0) <> COALESCE(o.valor_despesas_documento, 0) OR COALESCE(i.doc, 0) <> COALESCE(o.valor_despesas_documento, 0) THEN 'despesas_do_documento' END,
                 CASE WHEN COALESCE(d.fora, 0) <> COALESCE(o.valor_despesas_externas, 0) OR COALESCE(i.fora, 0) <> COALESCE(o.valor_despesas_externas, 0) THEN 'despesas_de_fora' END,
                 CASE WHEN o.valor_desconto_geral IS NOT NULL AND o.valor_desconto_geral + COALESCE(i.desconto, 0) <> o.valor_desconto THEN 'desconto_geral_mais_linhas' END,
                 CASE WHEN o.valor_acrescimo_geral IS NOT NULL AND o.valor_acrescimo_geral + COALESCE(i.acrescimo, 0) + COALESCE(o.valor_despesas_documento, 0) <> o.valor_acrescimo THEN 'acrescimo_geral_mais_linhas' END) AS motivo,
               jsonb_build_object('despesas_documento', COALESCE(o.valor_despesas_documento, 0), 'despesas_externas', COALESCE(o.valor_despesas_externas, 0), 'desconto', o.valor_desconto, 'acrescimo', o.valor_acrescimo) AS esperado,
               jsonb_build_object('lista_documento', COALESCE(d.doc, 0), 'lista_fora', COALESCE(d.fora, 0), 'linhas_documento', COALESCE(i.doc, 0), 'linhas_fora', COALESCE(i.fora, 0), 'desconto_geral', o.valor_desconto_geral, 'acrescimo_geral', o.valor_acrescimo_geral) AS encontrado
          FROM "OperacaoFinanceira" o LEFT JOIN d ON d.operacao_id = o.id LEFT JOIN i ON i.operacao_id = o.id WHERE o.cliente_id = ${cli} AND o.status <> 'RASCUNHO'
      )`,
  },
  {
    codigo: 'FIN-011', gravidade: 'ALTA', gravidadePorMotivo: { parceiro: 'MEDIA' },
    regra: 'lançamento ligado ao Estoque tem exatamente uma entrada (compra) ou saída (venda) em vigor apontando para ele, da mesma fazenda; e o documento do Estoque só aponta para lançamento que existe, está confirmado e se declara ligado',
    recomendacao: 'Desligue e ligue de novo o lançamento ao documento certo do Estoque, pela tela do lançamento.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH d AS (
        SELECT 'EntradaEstoque' AS entidade, e.id, e.empresa_id, 'PAGAR' AS direcao, e.status, e.fornecedor_id, e.operacao_financeira_id FROM "EntradaEstoque" e WHERE e.cliente_id = ${cli} AND e.operacao_financeira_id IS NOT NULL
        UNION ALL
        SELECT 'SaidaEstoque', s.id, s.empresa_id, 'RECEBER', s.status, NULL, s.operacao_financeira_id FROM "SaidaEstoque" s WHERE s.cliente_id = ${cli} AND s.operacao_financeira_id IS NOT NULL
      ), n AS (SELECT operacao_financeira_id, count(*) FILTER (WHERE status = 'CONFIRMADA') AS em_vigor, count(*) AS todos FROM d GROUP BY operacao_financeira_id), x AS (
        SELECT 'OperacaoFinanceira:' || o.id AS chave, o.empresa_id, 'OperacaoFinanceira' AS entidade, o.id AS registro_id, CASE WHEN COALESCE(n.em_vigor, 0) = 0 THEN 'ligado_sem_documento' ELSE 'ligado_a_mais_de_um_documento' END AS motivo,
               jsonb_build_object('documentos_em_vigor', 1) AS esperado, jsonb_build_object('documentos_em_vigor', COALESCE(n.em_vigor, 0), 'documentos', COALESCE(n.todos, 0), 'direcao', o.direcao) AS encontrado
          FROM "OperacaoFinanceira" o LEFT JOIN n ON n.operacao_financeira_id = o.id
         WHERE o.cliente_id = ${cli} AND o.status = 'CONFIRMADO' AND o.efeito_estoque = 'VINCULADO' AND COALESCE(n.em_vigor, 0) <> 1
        UNION ALL
        SELECT d.entidade || ':' || d.id, d.empresa_id, d.entidade, d.id,
               concat_ws(',', CASE WHEN o.id IS NULL THEN 'lancamento_inexistente' END, CASE WHEN o.empresa_id <> d.empresa_id THEN 'empresa' END, CASE WHEN o.direcao <> d.direcao THEN 'direcao' END,
                 CASE WHEN o.status <> 'CONFIRMADO' THEN 'lancamento_nao_confirmado' WHEN o.efeito_estoque IS DISTINCT FROM 'VINCULADO' AND o.id IS NOT NULL THEN 'lancamento_nao_se_diz_ligado' END,
                 CASE WHEN d.fornecedor_id <> o.parceiro_id THEN 'parceiro' END),
               jsonb_build_object('lancamento', 'CONFIRMADO', 'efeito_estoque', 'VINCULADO', 'direcao', d.direcao), jsonb_build_object('operacao_financeira_id', d.operacao_financeira_id, 'lancamento', o.status, 'efeito_estoque', o.efeito_estoque, 'direcao', o.direcao, 'empresa_id', o.empresa_id)
          FROM d LEFT JOIN "OperacaoFinanceira" o ON o.cliente_id = ${cli} AND o.id = d.operacao_financeira_id
      )`,
  },
]);
