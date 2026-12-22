/**
 * Regras de integridade da PECUÁRIA (D-PROD-702). Só leem o ledger do rebanho. Posição × partidas, saldo negativo por dia
 * e conservação da fazenda são de `verificarLedger` (adaptador `diagnosticoIntegridade/adaptadores/ledgerRebanho.js`); aqui, por
 * evento e por entrada. Mora neste módulo porque só ele cita as partidas e os pesos (`gate:rebanho-ssot`).
 */
import { Prisma } from '@prisma/client';

/** @type {readonly import('../diagnosticoIntegridade/catalogoRegras.js').RegraSql[]} */
export const REGRAS_PECUARIA = Object.freeze([
  {
    codigo: 'PEC-001', gravidade: 'CRITICA',
    regra: 'transferência, mudança de categoria e junção conservam cabeças: no evento em vigor, a soma das partidas é zero, no total e por entrada de origem',
    recomendacao: 'O manejo sumiu com cabeças ou criou cabeças. Confira a contagem no pasto e cancele o manejo pela tela para refazer.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH s AS (
        SELECT p.evento_id, p.origem_id, sum(p.delta) AS saldo, sum(p.delta) FILTER (WHERE p.delta < 0) AS sairam, sum(p.delta) FILTER (WHERE p.delta > 0) AS entraram
          FROM "PartidaRebanho" p WHERE p.cliente_id = ${cli} AND p.ativa GROUP BY p.evento_id, p.origem_id
      ), x AS (
        SELECT e.id AS chave, e.empresa_id, 'EventoRebanho' AS entidade, e.id AS registro_id, CASE WHEN sum(s.saldo) <> 0 THEN 'nao_conserva_total' ELSE 'nao_conserva_por_origem' END AS motivo,
               jsonb_build_object('soma', 0) AS esperado,
               jsonb_build_object('tipo', e.tipo, 'data', e.data_operacional, 'soma', sum(s.saldo), 'sairam', sum(s.sairam), 'entraram', sum(s.entraram), 'origens', jsonb_agg(jsonb_build_object('origem_id', s.origem_id, 'saldo', s.saldo)) FILTER (WHERE s.saldo <> 0)) AS encontrado
          FROM "EventoRebanho" e JOIN s ON s.evento_id = e.id
         WHERE e.cliente_id = ${cli} AND e.situacao = 'ativo' AND e.tipo IN ('TRANSFERENCIA', 'MUDANCA_CATEGORIA', 'JUNCAO')
         GROUP BY e.id, e.empresa_id, e.tipo, e.data_operacional HAVING bool_or(s.saldo <> 0)
      )`,
  },
  {
    codigo: 'PEC-002', gravidade: 'ALTA',
    regra: 'sinal e data da partida seguem o evento: entrada e nascimento só somam (nascimento não reduz a matriz e só entra na origem criada por ele); morte e abate só baixam; pesagem não tem partida; mesma data',
    recomendacao: 'Confira o manejo que gerou esta partida e cancele pela tela para refazer, se estiver errado.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH x AS (
        SELECT p.id AS chave, p.empresa_id, 'PartidaRebanho' AS entidade, p.id AS registro_id,
               concat_ws(',', CASE WHEN e.tipo = 'NASCIMENTO' AND p.delta < 0 THEN 'nascimento_reduz_matriz' WHEN e.tipo = 'ENTRADA' AND p.delta < 0 THEN 'entrada_negativa' WHEN e.tipo IN ('MORTE', 'ABATE') AND p.delta > 0 THEN 'baixa_positiva' WHEN e.tipo = 'PESAGEM' THEN 'pesagem_com_cabecas' END,
                 CASE WHEN e.tipo = 'NASCIMENTO' AND c.nascimento_evento_id IS DISTINCT FROM e.id THEN 'origem_nao_e_do_nascimento' END, CASE WHEN p.data_operacional <> e.data_operacional THEN 'data_diferente_do_evento' END) AS motivo,
               jsonb_build_object('tipo', e.tipo, 'data', e.data_operacional) AS esperado,
               jsonb_build_object('delta', p.delta, 'data', p.data_operacional, 'posicao_id', p.posicao_id, 'origem_id', p.origem_id, 'evento_id', e.id) AS encontrado
          FROM "PartidaRebanho" p JOIN "EventoRebanho" e ON e.cliente_id = p.cliente_id AND e.id = p.evento_id LEFT JOIN "CADANIMAIS" c ON c.cliente_id = p.cliente_id AND c.id = p.origem_id
         WHERE p.cliente_id = ${cli} AND p.ativa AND e.situacao = 'ativo'
      )`,
  },
  {
    codigo: 'PEC-003', gravidade: 'CRITICA', gravidadePorMotivo: { em_vigor_sem_partida: 'MEDIA' },
    regra: 'evento cancelado não tem partida nem peso em vigor; evento em vigor que tem partidas tem ao menos uma em vigor (exceto saldo de abertura e ativação agregada, em que a exclusão de uma entrada desativa só as dela)',
    recomendacao: 'Confira o manejo no histórico do rebanho: a situação dele e o efeito nas cabeças não combinam.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH p AS (SELECT evento_id, count(*) AS n, count(*) FILTER (WHERE ativa) AS vivas, sum(delta) FILTER (WHERE ativa) AS saldo FROM "PartidaRebanho" WHERE cliente_id = ${cli} GROUP BY evento_id),
      w AS (SELECT evento_id, count(*) FILTER (WHERE ativa) AS vivos FROM "PesoRebanho" WHERE cliente_id = ${cli} GROUP BY evento_id), x AS (
        SELECT e.id AS chave, e.empresa_id, 'EventoRebanho' AS entidade, e.id AS registro_id,
               concat_ws(',', CASE WHEN e.situacao = 'cancelado' AND p.vivas > 0 THEN 'cancelado_com_partida_em_vigor' END, CASE WHEN e.situacao = 'cancelado' AND w.vivos > 0 THEN 'cancelado_com_peso_em_vigor' END,
                 CASE WHEN e.situacao = 'ativo' AND p.n > 0 AND p.vivas = 0 AND e.tipo <> 'SALDO_ABERTURA' AND NOT (e.tipo = 'ENTRADA' AND e.dados ? 'ativacao') THEN 'em_vigor_sem_partida' END) AS motivo,
               jsonb_build_object('situacao', e.situacao, 'partidas_em_vigor', CASE WHEN e.situacao = 'cancelado' THEN 0 ELSE p.n END) AS esperado,
               jsonb_build_object('tipo', e.tipo, 'partidas_em_vigor', COALESCE(p.vivas, 0), 'cabecas', p.saldo, 'pesos_em_vigor', COALESCE(w.vivos, 0)) AS encontrado
          FROM "EventoRebanho" e LEFT JOIN p ON p.evento_id = e.id LEFT JOIN w ON w.evento_id = e.id WHERE e.cliente_id = ${cli}
      )`,
  },
  {
    codigo: 'PEC-004', gravidade: 'ALTA',
    regra: 'o grupo de animais está em pasto e lote da mesma fazenda (a FK só exige o mesmo cliente)',
    recomendacao: 'Mova o grupo para um pasto e um lote da mesma fazenda.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH x AS (
        SELECT p.id AS chave, p.empresa_id, 'PosicaoRebanho' AS entidade, p.id AS registro_id,
               concat_ws(',', CASE WHEN a.empresa_id <> p.empresa_id THEN 'pasto_de_outra_fazenda' END, CASE WHEN l.empresa_id <> p.empresa_id THEN 'lote_de_outra_fazenda' END) AS motivo,
               jsonb_build_object('empresa_id', p.empresa_id) AS esperado,
               jsonb_build_object('area_id', p.area_id, 'area_empresa_id', a.empresa_id, 'lote_operacional_id', p.lote_operacional_id, 'lote_empresa_id', l.empresa_id, 'cabecas', p.quantidade_cabecas) AS encontrado
          FROM "PosicaoRebanho" p JOIN "AreaPastagem" a ON a.cliente_id = p.cliente_id AND a.id = p.area_id LEFT JOIN "LoteOperacional" l ON l.cliente_id = p.cliente_id AND l.id = p.lote_operacional_id
         WHERE p.cliente_id = ${cli}
      )`,
  },
  {
    codigo: 'PEC-005', gravidade: 'MEDIA',
    regra: 'o evento em vigor aponta para a movimentação do histórico que existe, e ela aponta de volta para ele (os dois lados sem FK)',
    recomendacao: 'O histórico do mapa e o rebanho contam histórias diferentes sobre este manejo. Confira os dois antes de cancelar.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH x AS (
        SELECT 'EventoRebanho:' || e.id AS chave, e.empresa_id, 'EventoRebanho' AS entidade, e.id AS registro_id, CASE WHEN m.id IS NULL THEN 'movimentacao_inexistente' ELSE 'movimentacao_de_outro_evento' END AS motivo,
               jsonb_build_object('movimentacao_id', e.movimentacao_id, 'evento_id', e.id) AS esperado, jsonb_build_object('movimentacao_id', m.id, 'evento_id', m.dados->'efeito_servidor'->>'evento_id', 'tipo', e.tipo) AS encontrado
          FROM "EventoRebanho" e LEFT JOIN "MovimentacaoMapa" m ON m.cliente_id = e.cliente_id AND m.id = e.movimentacao_id
         WHERE e.cliente_id = ${cli} AND e.situacao = 'ativo' AND e.movimentacao_id IS NOT NULL AND (m.id IS NULL OR m.dados->'efeito_servidor'->>'evento_id' IS DISTINCT FROM e.id)
        UNION ALL
        SELECT 'MovimentacaoMapa:' || m.id, m.empresa_id, 'MovimentacaoMapa', m.id, CASE WHEN e.id IS NULL THEN 'evento_inexistente' ELSE 'movimentacao_de_evento_cancelado' END,
               jsonb_build_object('evento_id', m.dados->'efeito_servidor'->>'evento_id', 'situacao', 'ativo'), jsonb_build_object('evento_id', e.id, 'situacao', e.situacao)
          FROM "MovimentacaoMapa" m LEFT JOIN "EventoRebanho" e ON e.cliente_id = m.cliente_id AND e.id = m.dados->'efeito_servidor'->>'evento_id'
         WHERE m.cliente_id = ${cli} AND m.dados->'efeito_servidor'->>'evento_id' IS NOT NULL AND (e.id IS NULL OR (e.situacao = 'cancelado' AND COALESCE(m.dados->>'situacao', '') <> 'cancelado'))
      )`,
  },
  {
    codigo: 'PEC-006', gravidade: 'CRITICA',
    regra: 'as cabeças das linhas da entrada de animais (ou da origem do nascimento) são as que o evento dela pôs no pasto; entrada excluída não deixa cabeça em vigor. Entrada anterior à ativação do ledger (só saldo de abertura) não é comparada',
    recomendacao: 'Confira as cabeças da entrada de animais e corrija a entrada pela tela.',
    consulta: (/** @type {string} */ cli) => Prisma.sql`WITH l AS (SELECT entrada_id, sum(cabecas) AS cabecas FROM "CADANIMAISLINHA" WHERE cliente_id = ${cli} GROUP BY entrada_id),
      p AS (
        SELECT p.origem_id, sum(p.delta) FILTER (WHERE (e.tipo = 'ENTRADA' AND e.dados->>'lote_id' = p.origem_id) OR (e.tipo = 'NASCIMENTO')) AS do_evento,
               count(*) FILTER (WHERE (e.tipo = 'ENTRADA' AND e.dados->>'lote_id' = p.origem_id) OR e.tipo = 'NASCIMENTO') AS n, sum(p.delta) AS saldo
          FROM "PartidaRebanho" p JOIN "EventoRebanho" e ON e.cliente_id = p.cliente_id AND e.id = p.evento_id WHERE p.cliente_id = ${cli} AND p.ativa GROUP BY p.origem_id
      ), x AS (
        SELECT c.id AS chave, c.empresa_id, 'CADANIMAIS' AS entidade, c.id AS registro_id, CASE WHEN c.excluido_em IS NOT NULL THEN 'entrada_excluida_com_cabecas' ELSE 'cabecas_da_entrada_x_rebanho' END AS motivo,
               jsonb_build_object('cabecas', CASE WHEN c.excluido_em IS NOT NULL THEN 0 ELSE COALESCE(l.cabecas, 0) END) AS esperado, jsonb_build_object('cabecas', p.do_evento, 'saldo_da_origem', p.saldo, 'tipo', c.tipo, 'numero_entrada', c.numero_entrada) AS encontrado
          FROM "CADANIMAIS" c JOIN p ON p.origem_id = c.id LEFT JOIN l ON l.entrada_id = c.id
         WHERE c.cliente_id = ${cli} AND ((c.excluido_em IS NOT NULL AND p.saldo <> 0) OR (c.excluido_em IS NULL AND p.n > 0 AND p.do_evento <> COALESCE(l.cabecas, 0)))
      )`,
  },
]);
