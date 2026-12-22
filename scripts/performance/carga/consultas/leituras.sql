-- Leituras quentes do servidor, em SQL, para medir índice e volume (medir-consultas.mjs).
-- Bloco: `-- @nome (observação)` e a consulta. Marcadores `:cli:`, `:emp:`, `:area:`, `:pos:`, `:ponto:`, `:sup:`, `:usr:` e
-- `:login:` são trocados por valores sintéticos da fazenda 1. A forma é a das consultas do backend, sem o Prisma no meio.
-- @sessao toda requisição (app.js autenticar)
SELECT u.id FROM "Usuario" u JOIN "Cliente" c ON c.id=u.cliente_id WHERE u.id=:usr: AND u.cliente_id=:cli: AND u.ativo AND coalesce(u.sessao_epoca,0)=0 AND c.ativo AND coalesce(c.sessao_epoca,0)=0 LIMIT 1
-- @permissao_da_pessoa
SELECT * FROM "Permissao" WHERE cliente_id=:cli: AND user_email=:login:
-- @permissoes_lista
SELECT * FROM "Permissao" WHERE cliente_id=:cli: ORDER BY "createdAt" DESC, id DESC
-- @icones_lista
SELECT * FROM "ConfiguracaoIcone" WHERE cliente_id=:cli: ORDER BY "createdAt", id
-- @posicoes_1_lista
SELECT p.*,a.nome,l.nome FROM "PosicaoRebanho" p JOIN "AreaPastagem" a ON a.cliente_id=p.cliente_id AND a.id=p.area_id LEFT JOIN "LoteOperacional" l ON l.cliente_id=p.cliente_id AND l.id=p.lote_operacional_id WHERE p.cliente_id=:cli: AND p.empresa_id=:emp: AND p.chave_identidade LIKE '["pc",%' AND p.quantidade_cabecas>0
-- @posicoes_2_origens
SELECT x.posicao_id, x.origem_id, SUM(x.delta)::int AS saldo, l.data_entrada, l.numero_entrada, l.tipo, l.fornecedor_nome, l.cidade_origem, l.estado_origem, l.sistema_produtivo FROM "PartidaRebanho" x LEFT JOIN "CADANIMAIS" l ON l.cliente_id = x.cliente_id AND l.id = x.origem_id WHERE x.cliente_id = :cli: AND x.posicao_id = ANY(:pos:::text[]) AND x.ativa GROUP BY x.posicao_id, x.origem_id, l.data_entrada, l.numero_entrada, l.tipo, l.fornecedor_nome, l.cidade_origem, l.estado_origem, l.sistema_produtivo HAVING SUM(x.delta) > 0
-- @posicoes_3_ocupacao
WITH por_dia AS (SELECT posicao_id, data_operacional AS dia, SUM(delta)::int AS s FROM "PartidaRebanho" WHERE cliente_id = :cli: AND posicao_id = ANY(:pos:::text[]) AND ativa GROUP BY posicao_id, data_operacional), acumulado AS (SELECT posicao_id, dia, (SUM(s) OVER (PARTITION BY posicao_id ORDER BY dia))::int AS saldo FROM por_dia), viradas AS (SELECT posicao_id, dia, saldo, LAG(saldo, 1, 0) OVER (PARTITION BY posicao_id ORDER BY dia) AS antes FROM acumulado) SELECT DISTINCT ON (posicao_id) posicao_id, dia FROM viradas WHERE antes <= 0 AND saldo > 0 ORDER BY posicao_id, dia DESC
-- @posicoes_4_projetor_pesos
SELECT id,posicao_id,evento_id,data_operacional,peso_medio_kg,medido,"createdAt" FROM "PesoRebanho" WHERE cliente_id=:cli: AND empresa_id=:emp: AND ativa
-- @posicoes_5_projetor_partidas
SELECT posicao_id,evento_id,data_operacional,delta FROM "PartidaRebanho" WHERE cliente_id=:cli: AND empresa_id=:emp: AND ativa
-- @posicoes_6_projetor_eventos
SELECT e.id, e.tipo, e.data_operacional, e.registrado_em, e.dados -> 'pesos_derivados' AS pesos_derivados FROM "EventoRebanho" e WHERE e.cliente_id = :cli: AND e.empresa_id = :emp:
-- @saldos_na_data (a tela Início chama 7 vezes)
SELECT p.id AS posicao_id, p.area_id, a.nome AS area_nome, p.nome, p.lote_operacional_id, lo.nome, p.categoria, p.sexo, COALESCE((SELECT SUM(x.delta) FROM "PartidaRebanho" x WHERE x.cliente_id = p.cliente_id AND x.posicao_id = p.id AND x.ativa AND x.data_operacional <= '2026-12-10'::date), 0)::int AS saldo, (SELECT w.peso_medio_kg FROM "PesoRebanho" w WHERE w.cliente_id = p.cliente_id AND w.posicao_id = p.id AND w.ativa AND w.data_operacional <= '2026-12-10'::date ORDER BY w.data_operacional DESC, w."createdAt" DESC, w.id DESC LIMIT 1) AS peso FROM "PosicaoRebanho" p JOIN "AreaPastagem" a ON a.cliente_id = p.cliente_id AND a.id = p.area_id LEFT JOIN "LoteOperacional" lo ON lo.cliente_id = p.cliente_id AND lo.empresa_id = p.empresa_id AND lo.id = p.lote_operacional_id WHERE p.cliente_id = :cli: AND p.empresa_id = :emp: ORDER BY p.area_id, p.id
-- @ocupacao_por_pasto
WITH por_dia AS (SELECT p.area_id, pr.data_operacional AS dia, SUM(pr.delta)::int AS delta FROM "PartidaRebanho" pr JOIN "PosicaoRebanho" p ON p.cliente_id = pr.cliente_id AND p.empresa_id = pr.empresa_id AND p.id = pr.posicao_id WHERE pr.cliente_id = :cli: AND pr.empresa_id = :emp: AND pr.ativa = true GROUP BY p.area_id, pr.data_operacional), saldos AS (SELECT area_id, dia, SUM(delta) OVER (PARTITION BY area_id ORDER BY dia) AS saldo FROM por_dia) SELECT area_id, ((array_agg(saldo ORDER BY dia DESC))[1])::int AS saldo, MAX(dia) FILTER (WHERE saldo <= 0) AS ultima_saida FROM saldos GROUP BY area_id
-- @areas_lista
SELECT * FROM "AreaPastagem" WHERE cliente_id=:cli: ORDER BY "createdAt", id
-- @areas_gado
SELECT p.area_id, p.quantidade_cabecas::float8, p.peso_medio_kg::float8 FROM "PosicaoRebanho" p JOIN "AreaPastagem" a ON a.cliente_id = p.cliente_id AND a.id = p.area_id AND a.empresa_id = p.empresa_id WHERE p.cliente_id = :cli: AND p.quantidade_cabecas > 0
-- @mudancas_cocho_1a_pagina (primeira sincronização)
SELECT * FROM "SuplementacaoEvento" WHERE cliente_id=:cli: ORDER BY "updatedAt", id LIMIT 501
-- @mudancas_cocho_desde
SELECT * FROM "SuplementacaoEvento" WHERE cliente_id=:cli: AND "updatedAt">='2026-12-15' ORDER BY "updatedAt", id LIMIT 501
-- @mudancas_exclusoes
SELECT entidade_id FROM "AuditLog" WHERE cliente_id=:cli: AND entidade='SuplementacaoEvento' AND acao='delete' AND "createdAt">='2026-12-15' ORDER BY "createdAt", id LIMIT 5001
-- @mudancas_tarefas_desde
SELECT * FROM "LancamentoTarefa" WHERE cliente_id=:cli: AND "updatedAt">='2026-12-15' ORDER BY "updatedAt", id LIMIT 501
-- @cocho_lista_inteira (GET /suplementacao-eventos sem limite, carga de abertura)
SELECT * FROM "SuplementacaoEvento" WHERE cliente_id=:cli: ORDER BY "createdAt" DESC, id DESC
-- @movmapa_limit500 (carga de abertura: /movimentacoes-mapa?limit=500)
SELECT * FROM "MovimentacaoMapa" WHERE cliente_id=:cli: ORDER BY "createdAt" DESC, id DESC LIMIT 500
-- @historico_pagina
SELECT h.id, h.dados, h."createdAt", to_char(h.h_dia, 'YYYY-MM-DD') FROM (SELECT m.id, m.dados, m."createdAt", x.dia AS h_dia, CASE WHEN x.dia IS NULL THEN 0 ELSE 1 END AS h_tem, COALESCE(x.dia, DATE '0001-01-01') AS h_dia_ord, COALESCE(ev.registrado_em, m."createdAt") AS h_registrado FROM "MovimentacaoMapa" m LEFT JOIN "EventoRebanho" ev ON ev.id = m.dados->'efeito_servidor'->>'evento_id' AND ev.cliente_id = m.cliente_id AND ev.empresa_id = m.empresa_id AND ev.movimentacao_id = m.id CROSS JOIN LATERAL (SELECT COALESCE(ev.data_operacional, CASE WHEN m.dados->>'data_movimentacao' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}($|T)' AND pg_input_is_valid(left(m.dados->>'data_movimentacao', 10), 'date') THEN left(m.dados->>'data_movimentacao', 10)::date END) AS dia) x WHERE m.cliente_id=:cli: AND m.empresa_id=:emp:) h ORDER BY h.h_tem DESC, h.h_dia_ord DESC, h.h_registrado DESC, h."createdAt" DESC, h.id COLLATE "C" DESC LIMIT 101
-- @historico_contagem
SELECT COUNT(*)::int FROM "MovimentacaoMapa" m WHERE m.cliente_id=:cli: AND m.empresa_id=:emp:
-- @historico_da_area
SELECT COUNT(*)::int FROM "MovimentacaoMapa" m WHERE m.cliente_id=:cli: AND m.empresa_id=:emp: AND (m.dados->>'area_origem_id' = :area: OR m.dados->>'area_destino_id' = :area: OR m.dados->>'area_id' = :area:)
-- @estoque_saldo_pagina
SELECT g.produto_id, g.local_id, g.quantidade, g.valor, p.nome_produto, l.nome FROM (SELECT c.produto_id, c.local_estoque_id AS local_id, SUM(c.quantidade_disponivel) AS quantidade, SUM(c.quantidade_disponivel * c.custo_unitario) AS valor, COUNT(*) FILTER (WHERE c.quantidade_disponivel > 0) AS camadas FROM "EstoqueLoteNota" c WHERE c.cliente_id = :cli: AND c.empresa_id = :emp: AND c.status IN ('Disponivel', 'Esgotado') GROUP BY c.produto_id, c.local_estoque_id HAVING SUM(c.quantidade_disponivel) > 0) g JOIN "Produto" p ON p.cliente_id = :cli: AND p.id = g.produto_id JOIN "LocalEstoque" l ON l.cliente_id = :cli: AND l.id = g.local_id ORDER BY p.nome_produto, l.nome, g.produto_id, g.local_id LIMIT 51
-- @estoque_relatorio_atual
SELECT c.produto_id, SUM(c.quantidade_disponivel) AS quantidade, SUM(c.quantidade_disponivel * c.custo_unitario) AS valor, p.numero_produto, p.codigo_interno, p.nome_produto, p.categoria, p.unidade_principal_estoque FROM "EstoqueLoteNota" c JOIN "Produto" p ON p.cliente_id = :cli: AND p.id = c.produto_id JOIN "LocalEstoque" l ON l.cliente_id = :cli: AND l.id = c.local_estoque_id WHERE c.cliente_id = :cli: AND c.empresa_id = :emp: AND c.status IN ('Disponivel', 'Esgotado') GROUP BY c.produto_id, p.numero_produto, p.codigo_interno, p.nome_produto, p.categoria, p.unidade_principal_estoque ORDER BY p.nome_produto, c.produto_id LIMIT 5001
-- @estoque_movimentos_contagem
WITH pares AS MATERIALIZED (SELECT o.id AS o_id, e.id AS e_id FROM "MovimentacaoEstoque" e JOIN "MovimentacaoEstoque" o ON o.cliente_id = e.cliente_id AND o.id = e.movimento_pai_id AND o.status = 'Estornada' AND o.empresa_id = e.empresa_id AND o.produto_id = e.produto_id WHERE e.cliente_id = :cli: AND e.empresa_id = :emp: AND left(COALESCE(e.tipo_detalhado, ''), 8) = 'estorno_') SELECT COUNT(*)::int FROM "MovimentacaoEstoque" m LEFT JOIN "Produto" p ON p.cliente_id = m.cliente_id AND p.id = m.produto_id WHERE m.cliente_id = :cli: AND m.empresa_id = :emp: AND m.id NOT IN (SELECT o_id FROM pares UNION ALL SELECT e_id FROM pares)
-- @estoque_movimentos_pagina
WITH pares AS MATERIALIZED (SELECT o.id AS o_id, e.id AS e_id FROM "MovimentacaoEstoque" e JOIN "MovimentacaoEstoque" o ON o.cliente_id = e.cliente_id AND o.id = e.movimento_pai_id AND o.status = 'Estornada' AND o.empresa_id = e.empresa_id AND o.produto_id = e.produto_id WHERE e.cliente_id = :cli: AND e.empresa_id = :emp: AND left(COALESCE(e.tipo_detalhado, ''), 8) = 'estorno_') SELECT m.id, m.numero_movimentacao, m.data_movimentacao, p.nome_produto, m.quantidade, m.valor_total FROM "MovimentacaoEstoque" m LEFT JOIN "Produto" p ON p.cliente_id = m.cliente_id AND p.id = m.produto_id WHERE m.cliente_id = :cli: AND m.empresa_id = :emp: AND m.id NOT IN (SELECT o_id FROM pares UNION ALL SELECT e_id FROM pares) ORDER BY m.data_movimentacao DESC, m.id DESC LIMIT 51
-- @estoque_documentos_pagina (aba Movimentos por documento)
WITH pares AS MATERIALIZED (SELECT o.id AS o_id, e.id AS e_id FROM "MovimentacaoEstoque" e JOIN "MovimentacaoEstoque" o ON o.cliente_id = e.cliente_id AND o.id = e.movimento_pai_id AND o.status = 'Estornada' AND o.empresa_id = e.empresa_id AND o.produto_id = e.produto_id WHERE e.cliente_id = :cli: AND e.empresa_id = :emp: AND left(COALESCE(e.tipo_detalhado, ''), 8) = 'estorno_'), base AS (SELECT m.id, m.data_movimentacao, CASE WHEN m.origem_sistema IN ('entrada_estoque','saida_estoque','ajuste_estoque') AND m.lancamento_origem_id IS NOT NULL THEN m.origem_sistema || ':' || m.lancamento_origem_id WHEN m.tipo_detalhado IN ('transferencia_enviada', 'transferencia_recebida') AND m.lancamento_origem_id IS NOT NULL THEN 'trf:' || m.lancamento_origem_id WHEN m.tipo_detalhado = 'transferencia_enviada' THEN 'trf:' || m.id WHEN m.tipo_detalhado = 'transferencia_recebida' AND m.movimento_pai_id IS NOT NULL THEN 'trf:' || m.movimento_pai_id ELSE 'mov:' || m.id END AS chave, TRUE AS passa FROM "MovimentacaoEstoque" m LEFT JOIN "Produto" p ON p.cliente_id = m.cliente_id AND p.id = m.produto_id WHERE m.cliente_id = :cli: AND m.empresa_id = :emp: AND m.id NOT IN (SELECT o_id FROM pares UNION ALL SELECT e_id FROM pares)), docs AS (SELECT chave, MAX(data_movimentacao) AS data FROM base GROUP BY chave HAVING bool_or(passa)) SELECT d.chave, d.data FROM docs d ORDER BY d.data DESC, d.chave DESC LIMIT 51
-- @avisos
SELECT id,modulo,titulo,texto,automacao_id,"createdAt" FROM "AvisoInterno" WHERE cliente_id=:cli: AND empresa_id=:emp: AND modulo IN ('estoque','rebanho','tarefas') ORDER BY "createdAt" DESC, id DESC LIMIT 50
-- @historico_tarefa_500
SELECT * FROM "HistoricoLancamentoTarefa" WHERE cliente_id=:cli: ORDER BY data_evento DESC, id DESC LIMIT 500
-- @tarefas_lista_inteira (GET /lancamentos-tarefa)
SELECT t.*,(SELECT count(*) FROM "ComentarioTarefa" c WHERE c.cliente_id=t.cliente_id AND c.tarefa_id=t.id),(SELECT count(*) FROM "AnexoTarefa" c WHERE c.cliente_id=t.cliente_id AND c.tarefa_id=t.id) FROM "LancamentoTarefa" t WHERE cliente_id=:cli: ORDER BY "updatedAt" DESC, id DESC
-- @financeiro_contagem
SELECT count(*) FROM "OperacaoFinanceira" WHERE cliente_id=:cli: AND empresa_id=:emp: AND excluido_em IS NULL AND retificado_em IS NULL
-- @financeiro_pagina
SELECT * FROM "OperacaoFinanceira" WHERE cliente_id=:cli: AND empresa_id=:emp: AND excluido_em IS NULL AND retificado_em IS NULL ORDER BY "createdAt" DESC, id DESC LIMIT 51
-- @abastecimento_contagem
SELECT count(*) FROM "AbastecimentoBem" WHERE cliente_id=:cli: AND empresa_id=:emp:
-- @abastecimento_pagina
SELECT * FROM "AbastecimentoBem" WHERE cliente_id=:cli: AND empresa_id=:emp: ORDER BY "createdAt" DESC, id DESC LIMIT 51
-- @abastecimento_totais
SELECT unidade,sum(quantidade),count(*) FROM "AbastecimentoBem" WHERE cliente_id=:cli: AND empresa_id=:emp: AND status='CONFIRMADO' GROUP BY unidade
-- @processos_1_cabecalho (GET /processos-area, sem limite)
SELECT * FROM "ProcessoArea" WHERE cliente_id=:cli: AND empresa_id=:emp: ORDER BY data_inicio DESC, area_nome, id
-- @processos_2_etapas
SELECT * FROM "ProcessoAreaEtapa" WHERE cliente_id=:cli: AND processo_area_id IN (SELECT id FROM "ProcessoArea" WHERE cliente_id=:cli: AND empresa_id=:emp:) ORDER BY ordem
-- @processos_3_apontamentos
SELECT a.* FROM "ApontamentoAtividade" a WHERE a.cliente_id=:cli: AND a.excluido_em IS NULL AND a.processo_area_etapa_id IN (SELECT e.id FROM "ProcessoAreaEtapa" e JOIN "ProcessoArea" p ON p.id=e.processo_area_id WHERE p.cliente_id=:cli: AND p.empresa_id=:emp:) ORDER BY a.data,a."createdAt",a.id
-- @auditoria_da_pessoa
SELECT count(*) FROM "AuditLog" WHERE cliente_id=:cli: AND "createdAt">='2026-12-01'
-- @historico_pagina_da_area
SELECT m.id,m.dados FROM "MovimentacaoMapa" m WHERE m.cliente_id=:cli: AND m.empresa_id=:emp: AND (m.dados->>'area_origem_id' = :area: OR m.dados->>'area_destino_id' = :area: OR m.dados->>'area_id' = :area:) ORDER BY "createdAt" DESC LIMIT 101
-- @fk_trava_area (a trava dos comandos do rebanho)
SELECT id FROM "AreaPastagem" WHERE cliente_id=:cli: AND id=:area:
-- @manejo_cochos_da_area (3x por transferência, com a área travada)
SELECT DISTINCT dados->>'ponto_suplementacao_id' AS id, empresa_id FROM "SuplementacaoEvento" WHERE cliente_id = :cli: AND COALESCE(dados->>'situacao', '') <> 'cancelado' AND COALESCE(dados->>'ponto_suplementacao_id', '') <> '' AND ((jsonb_typeof(dados->'area_ids') = 'array' AND dados->'area_ids' ?| ARRAY[:area:]) OR dados->>'area_id' = ANY(ARRAY[:area:]))
-- @manejo_lancamentos_do_cocho (2x por transferência, com a área travada)
SELECT id, cliente_id, empresa_id, dados, "createdAt", "updatedAt" FROM "SuplementacaoEvento" WHERE cliente_id = :cli: AND dados->>'ponto_suplementacao_id' = ANY(ARRAY[:ponto:]) AND COALESCE(dados->>'situacao', '') <> 'cancelado'
-- @manejo_linhas_do_lancamento (1+ vez por cocho, com a área travada)
SELECT id, cliente_id, empresa_id, dados, "createdAt", "updatedAt" FROM "SuplementacaoLote" WHERE cliente_id = :cli: AND dados->>'suplementacao_evento_id' = :sup: AND COALESCE(dados->>'situacao', '') <> 'cancelado' ORDER BY id
-- @cocho_lista_rateios_inteira (GET /suplementacao-lotes sem limite)
SELECT * FROM "SuplementacaoLote" WHERE cliente_id=:cli: ORDER BY "createdAt" DESC, id DESC
