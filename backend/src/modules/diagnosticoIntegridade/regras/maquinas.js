/** Regras de integridade das MÁQUINAS (D-PROD-702): medidor e abastecimento repetido. */
import { Prisma } from '@prisma/client';

/** @type {readonly import('../catalogoRegras.js').RegraSql[]} */
export const REGRAS_MAQUINAS = Object.freeze([
  {
    codigo: 'MAQ-001', gravidade: 'MEDIA',
    regra: 'o medidor do bem só anda para a frente: nenhuma leitura é menor que a maior de um dia anterior, juntando cadastro, abastecimento, atividade, diário e manutenção (a de vários dias vale desde a conclusão para as leituras depois dela, e desde o começo para as de antes)',
    recomendacao: 'Confira o horímetro ou o quilômetro lançado e corrija o registro que está errado.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH pontos AS (
        SELECT 'BemPatrimonial' AS entidade, b.id, b.empresa_id, b.id AS bem_id, b.medidor_tipo, b.medidor_data_leitura AS data, b.medidor_leitura_atual AS ini, b.medidor_leitura_atual AS fim
          FROM "BemPatrimonial" b WHERE b.cliente_id = ${cli} AND b.medidor_tipo IN ('HORIMETRO', 'ODOMETRO', 'CICLOS') AND b.medidor_leitura_atual IS NOT NULL AND b.medidor_data_leitura IS NOT NULL
        UNION ALL
        SELECT 'AbastecimentoBem', a.id, a.empresa_id, a.bem_id, a.medidor_tipo, a.data_operacional, a.medidor_leitura, a.medidor_leitura FROM "AbastecimentoBem" a WHERE a.cliente_id = ${cli} AND a.status = 'CONFIRMADO' AND a.medidor_leitura IS NOT NULL
        UNION ALL
        SELECT 'ApontamentoAtividadeMaquina', m.id, m.empresa_id, m.bem_id, m.medidor_tipo, ap.data, m.leitura_inicial, m.leitura_final
          FROM "ApontamentoAtividadeMaquina" m JOIN "ApontamentoAtividade" ap ON ap.cliente_id = m.cliente_id AND ap.id = m.apontamento_atividade_id
         WHERE m.cliente_id = ${cli} AND m.excluido_em IS NULL AND ap.excluido_em IS NULL AND m.leitura_final IS NOT NULL
        UNION ALL
        SELECT 'DiarioMaquina', d.id, d.empresa_id, d.bem_id, b.medidor_tipo, d.data, COALESCE(d.horimetro_inicial, d.horimetro_final, d.leitura), COALESCE(d.horimetro_final, d.leitura, d.horimetro_inicial)
          FROM "DiarioMaquina" d JOIN "BemPatrimonial" b ON b.cliente_id = d.cliente_id AND b.id = d.bem_id
         WHERE d.cliente_id = ${cli} AND d.excluido_em IS NULL AND COALESCE(d.horimetro_inicial, d.horimetro_final, d.leitura) IS NOT NULL
        UNION ALL
        -- a manutenção pode durar vários dias e a leitura é de um dia qualquer dela: conta para as de depois só na conclusão (fim)
        -- e é comparada com as de antes do começo (ini), como a série do medidor faz na gravação (abastecimentoMedidor.js)
        SELECT 'ManutencaoBem', n.id, n.empresa_id, n.bem_id, n.medidor_tipo, dia.data, dia.ini, dia.fim FROM "ManutencaoBem" n
         CROSS JOIN LATERAL (VALUES (n.data, n.leitura, NULL::numeric), (COALESCE(n.data_conclusao, n.data), NULL::numeric, n.leitura)) dia(data, ini, fim)
         WHERE n.cliente_id = ${cli} AND n.excluido_em IS NULL AND n.leitura IS NOT NULL AND n.medidor_tipo IS NOT NULL
      ), s AS (
        SELECT p.*, max(p.fim) OVER (PARTITION BY p.bem_id, p.medidor_tipo ORDER BY p.data RANGE BETWEEN UNBOUNDED PRECEDING AND INTERVAL '1 day' PRECEDING) AS maior_antes FROM pontos p
      ), x AS (
        SELECT s.entidade || ':' || s.id AS chave, s.empresa_id, s.entidade, s.id AS registro_id, 'leitura_menor_que_a_anterior' AS motivo, jsonb_build_object('minimo', s.maior_antes) AS esperado,
               jsonb_build_object('leitura', s.ini, 'data', s.data, 'bem_id', s.bem_id, 'medidor_tipo', s.medidor_tipo) AS encontrado FROM s WHERE s.ini < s.maior_antes
      )`,
  },
  {
    codigo: 'MAQ-002', gravidade: 'INFORMATIVA', certeza: 'possivel',
    regra: 'o mesmo abastecimento (bem, dia e litros) não está ao mesmo tempo em Patrimônio e no diário da máquina, que baixariam o combustível duas vezes',
    recomendacao: 'Pode ser o mesmo abastecimento lançado nos dois lugares, com o combustível baixado duas vezes. Exclua um deles.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH x AS (
        SELECT a.id AS chave, a.empresa_id, 'AbastecimentoBem' AS entidade, a.id AS registro_id, 'mesmo_abastecimento_no_diario' AS motivo, jsonb_build_object('registros', 1) AS esperado,
               jsonb_build_object('diarios', array_agg(d.id ORDER BY d.id), 'bem_id', a.bem_id, 'data', a.data_operacional, 'quantidade', a.quantidade) AS encontrado
          FROM "AbastecimentoBem" a JOIN "DiarioMaquina" d ON d.cliente_id = a.cliente_id AND d.bem_id = a.bem_id AND d.data = a.data_operacional AND d.litros = a.quantidade AND d.tipo = 'abastecimento' AND d.excluido_em IS NULL
         WHERE a.cliente_id = ${cli} AND a.status = 'CONFIRMADO' GROUP BY a.id, a.empresa_id, a.bem_id, a.data_operacional, a.quantidade
      )`,
  },
]);
