/** Regras de integridade das ATIVIDADES (D-PROD-702): diário e máquina presos, hectares, repetição e cópias. */
import { Prisma } from '@prisma/client';

/** @type {readonly import('../catalogoRegras.js').RegraSql[]} */
export const REGRAS_ATIVIDADES = Object.freeze([
  {
    codigo: 'ATV-001', gravidade: 'MEDIA', gravidadePorMotivo: { diario_com_baixa_presa: 'ALTA' },
    regra: 'atividade excluída não deixa máquina ativa nem diário em vigor preso a ela (sem a atividade, o diário não pode mais ser corrigido nem excluído e a baixa não volta)',
    recomendacao: 'O registro ficou preso numa atividade excluída e não pode mais ser corrigido pela tela. Relate o problema com o código do registro.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH x AS (
        SELECT 'MaquinaServico:' || m.id AS chave, m.empresa_id, 'MaquinaServico' AS entidade, m.id AS registro_id, 'maquina_ativa_em_atividade_excluida' AS motivo, jsonb_build_object('ativo', false) AS esperado,
               jsonb_build_object('ativo', true, 'servico_id', m.servico_id, 'bem_id', m.bem_id, 'excluida_em', s.excluido_em) AS encontrado
          FROM "MaquinaServico" m JOIN "ApontamentoAtividade" s ON s.cliente_id = m.cliente_id AND s.id = m.servico_id WHERE m.cliente_id = ${cli} AND m.ativo AND s.excluido_em IS NOT NULL
        UNION ALL
        SELECT 'DiarioMaquina:' || d.id, d.empresa_id, 'DiarioMaquina', d.id, CASE WHEN count(p.id) > 0 THEN 'diario_com_baixa_presa' ELSE 'diario_em_atividade_excluida' END, jsonb_build_object('atividade', 'em vigor'),
               jsonb_build_object('servico_id', d.servico_id, 'atividade', CASE WHEN s.id IS NULL THEN 'inexistente' ELSE 'excluida' END, 'produtos_em_vigor', count(p.id), 'quantidade_estoque', sum(p.quantidade_estoque))
          FROM "DiarioMaquina" d LEFT JOIN "ApontamentoAtividade" s ON s.cliente_id = d.cliente_id AND s.id = d.servico_id
          LEFT JOIN "DiarioMaquinaProduto" p ON p.cliente_id = d.cliente_id AND p.diario_maquina_id = d.id AND p.excluido_em IS NULL
         WHERE d.cliente_id = ${cli} AND d.excluido_em IS NULL AND (s.id IS NULL OR s.excluido_em IS NOT NULL) GROUP BY d.id, d.empresa_id, d.servico_id, s.id
      )`,
  },
  {
    codigo: 'ATV-002', gravidade: 'MEDIA',
    regra: 'área trabalhada do processo ≤ tamanho do pasto; hectares lançados numa etapa ≤ área trabalhada; hectares da atividade avulsa ≤ pasto; e a atividade está num pasto da mesma fazenda (a tela confere na gravação, o tamanho do pasto pode mudar depois)',
    recomendacao: 'Confira os hectares lançados e o tamanho do pasto.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH x AS (
        SELECT 'ProcessoArea:' || p.id AS chave, p.empresa_id, 'ProcessoArea' AS entidade, p.id AS registro_id, concat_ws(',', CASE WHEN p.area_trabalhada_ha > a.tamanho_hectares THEN 'area_trabalhada_maior_que_o_pasto' END, CASE WHEN a.empresa_id <> p.empresa_id THEN 'pasto_de_outra_fazenda' END) AS motivo,
               jsonb_build_object('maximo_ha', a.tamanho_hectares, 'empresa_id', p.empresa_id) AS esperado, jsonb_build_object('area_trabalhada_ha', p.area_trabalhada_ha, 'area_id', a.id, 'empresa_id', a.empresa_id) AS encontrado
          FROM "ProcessoArea" p JOIN "AreaPastagem" a ON a.cliente_id = p.cliente_id AND a.id = p.area_id WHERE p.cliente_id = ${cli} AND p.situacao <> 'CANCELADO'
        UNION ALL
        SELECT 'ProcessoAreaEtapa:' || e.id, p.empresa_id, 'ProcessoAreaEtapa', e.id, 'lancado_maior_que_a_area_trabalhada', jsonb_build_object('maximo_ha', p.area_trabalhada_ha), jsonb_build_object('lancado_ha', sum(t.quantidade), 'lancamentos', count(*), 'processo_area_id', p.id)
          FROM "ProcessoAreaEtapa" e JOIN "ProcessoArea" p ON p.cliente_id = e.cliente_id AND p.id = e.processo_area_id JOIN "ApontamentoAtividade" t ON t.cliente_id = e.cliente_id AND t.processo_area_etapa_id = e.id
         WHERE e.cliente_id = ${cli} AND p.situacao <> 'CANCELADO' AND t.excluido_em IS NULL AND t.medido_em = 'HA' GROUP BY e.id, p.id, p.empresa_id, p.area_trabalhada_ha HAVING sum(t.quantidade) > p.area_trabalhada_ha
        UNION ALL
        SELECT 'ApontamentoAtividade:' || t.id, t.empresa_id, 'ApontamentoAtividade', t.id, concat_ws(',', CASE WHEN t.medido_em = 'HA' AND t.quantidade > a.tamanho_hectares THEN 'lancado_maior_que_o_pasto' END, CASE WHEN a.empresa_id <> t.empresa_id THEN 'pasto_de_outra_fazenda' END),
               jsonb_build_object('maximo_ha', a.tamanho_hectares, 'empresa_id', t.empresa_id), jsonb_build_object('quantidade', t.quantidade, 'medido_em', t.medido_em, 'area_id', a.id, 'empresa_id', a.empresa_id)
          FROM "ApontamentoAtividade" t JOIN "AreaPastagem" a ON a.cliente_id = t.cliente_id AND a.id = t.area_id WHERE t.cliente_id = ${cli} AND t.excluido_em IS NULL
      )`,
  },
  {
    codigo: 'ATV-003', gravidade: 'INFORMATIVA', certeza: 'possivel',
    regra: 'duas atividades iguais (etapa ou pasto/centro + tipo, dia, quantidade, operador) criadas com menos de 10 minutos de diferença: sem produto, máquina ou mão de obra o lançamento não leva operation_id e o reenvio duplica',
    recomendacao: 'Pode ser a mesma atividade gravada duas vezes. Compare as duas e exclua a que estiver sobrando.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH s AS (
        SELECT t.*, lag(t.id) OVER w AS anterior, t."createdAt" - lag(t."createdAt") OVER w AS intervalo FROM "ApontamentoAtividade" t WHERE t.cliente_id = ${cli} AND t.excluido_em IS NULL
        WINDOW w AS (PARTITION BY t.empresa_id, t.processo_area_etapa_id, t.area_id, t.centro_custo_id, t.tipo_atividade_id, t.data, t.quantidade, t.medido_em, t.operador_id ORDER BY t."createdAt", t.id)
      ), x AS (
        SELECT s.id AS chave, s.empresa_id, 'ApontamentoAtividade' AS entidade, s.id AS registro_id, 'igual_ao_anterior' AS motivo, jsonb_build_object('iguais', 0) AS esperado,
               jsonb_build_object('igual_a', s.anterior, 'segundos', extract(epoch FROM s.intervalo)::int, 'data', s.data, 'quantidade', s.quantidade, 'medido_em', s.medido_em) AS encontrado
          FROM s WHERE s.intervalo < interval '10 minutes'
      )`,
  },
  {
    codigo: 'ATV-004', gravidade: 'BAIXA',
    regra: 'o diário copia o serviço e o bem da máquina dele, e a máquina copia o pasto e o tipo do serviço (cópias em texto, sem FK)',
    recomendacao: 'A cópia guardada no diário ou na máquina está diferente da atividade. Só afeta relatório; relate o problema com o código do registro.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH x AS (
        SELECT 'DiarioMaquina:' || d.id AS chave, d.empresa_id, 'DiarioMaquina' AS entidade, d.id AS registro_id, concat_ws(',', CASE WHEN d.servico_id <> m.servico_id THEN 'servico' END, CASE WHEN d.bem_id <> m.bem_id THEN 'bem' END) AS motivo,
               jsonb_build_object('servico_id', m.servico_id, 'bem_id', m.bem_id) AS esperado, jsonb_build_object('servico_id', d.servico_id, 'bem_id', d.bem_id, 'maquina_servico_id', m.id) AS encontrado
          FROM "DiarioMaquina" d JOIN "MaquinaServico" m ON m.cliente_id = d.cliente_id AND m.id = d.maquina_servico_id WHERE d.cliente_id = ${cli} AND d.excluido_em IS NULL
        UNION ALL
        SELECT 'MaquinaServico:' || m.id, m.empresa_id, 'MaquinaServico', m.id, CASE WHEN m.area_id IS DISTINCT FROM COALESCE(s.area_id, p.area_id) THEN 'pasto' ELSE '' END,
               jsonb_build_object('area_id', COALESCE(s.area_id, p.area_id)), jsonb_build_object('area_id', m.area_id, 'servico_id', m.servico_id)
          FROM "MaquinaServico" m JOIN "ApontamentoAtividade" s ON s.cliente_id = m.cliente_id AND s.id = m.servico_id
          LEFT JOIN "ProcessoAreaEtapa" e ON e.cliente_id = s.cliente_id AND e.id = s.processo_area_etapa_id LEFT JOIN "ProcessoArea" p ON p.cliente_id = e.cliente_id AND p.id = e.processo_area_id
         WHERE m.cliente_id = ${cli} AND m.ativo
      )`,
  },
]);
