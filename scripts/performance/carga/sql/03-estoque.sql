-- Estoque (25%), abastecimento (6%) e saídas de produto das atividades (metade dos 12%).
\set ON_ERROR_STOP on
SET client_min_messages = warning;
DO $$ BEGIN PERFORM setseed(0.42); END $$;
CREATE UNLOGGED TABLE gerador.me AS
WITH q AS (SELECT n_mov*25/100 AS ne, n_mov*6/100 AS na, n_mov*6/100 AS nt, vagas FROM gerador.param), t AS (
  SELECT 'manual'::text AS fonte, i AS k, gerador.quando(i,ne) AS quando, i%vagas AS vg, CASE WHEN i%4=0 THEN 'Entrada' ELSE 'Saída' END AS tipo, 2+floor(random()*59)::int AS p, 1+(i%2) AS l FROM q, LATERAL generate_series(1,ne) i
  UNION ALL SELECT 'abast', i, gerador.quando(i,na), i%vagas, 'Saída', 1, 3 FROM q, LATERAL generate_series(1,na) i
  UNION ALL SELECT 'ativ', i, gerador.quando(i,nt), i%vagas, 'Saída', 2+floor(random()*59)::int, 1 FROM q, LATERAL generate_series(1,nt) i)
SELECT row_number() OVER (ORDER BY t.quando,t.fonte,t.k)::int AS n, t.*, v.e,v.c,v.empresa_id,v.cliente_id FROM t JOIN gerador.vaga v ON v.vaga=t.vg;
CREATE INDEX ON gerador.me (fonte,k); ANALYZE gerador.me;
INSERT INTO "MovimentacaoEstoque"(id,cliente_id,empresa_id,numero_movimentacao,tipo_movimentacao,tipo_detalhado,data_movimentacao,produto_id,produto_nome,produto_codigo,quantidade,unidade_medida,valor_unitario,valor_total,
  local_estoque_origem,local_origem,local_estoque_destino,local_destino,saldo_antes,saldo_depois,custo_medio_antes,custo_medio_depois,origem_sistema,lancamento_origem_id,motivo_movimentacao,lotes_consumidos,"createdAt","updatedAt")
SELECT gerador.id('mov',n),cliente_id,empresa_id,(row_number() OVER (PARTITION BY c ORDER BY n))::text,tipo,CASE tipo WHEN 'Entrada' THEN 'entrada_manual' ELSE 'saida' END,quando,gerador.id('prd',(e-1)*60+p),'Produto '||p,'P'||p,
       10,'KG',5,50,CASE WHEN tipo='Saída' THEN gerador.id('loc',(c-1)*3+l) END,CASE WHEN tipo='Saída' THEN 'Depósito' END,CASE WHEN tipo='Entrada' THEN gerador.id('loc',(c-1)*3+l) END,CASE WHEN tipo='Entrada' THEN 'Depósito' END,
       100,110,5,5,CASE fonte WHEN 'abast' THEN 'abastecimento_patrimonio' WHEN 'ativ' THEN 'apontamento_atividade' ELSE CASE tipo WHEN 'Entrada' THEN 'entrada_estoque' ELSE 'saida_estoque' END END,
       CASE WHEN fonte='manual' THEN gerador.id('doc',n/2) END,'Uso na fazenda',
       CASE WHEN tipo='Saída' THEN jsonb_build_array(jsonb_build_object('lote_id',gerador.id('cam',n-1),'quantidade','10.0000','custo_unitario','5.00000000')) END,quando,quando FROM gerador.me;
-- Pares excluídos: 1% das saídas manuais estornadas.
INSERT INTO "MovimentacaoEstoque"(id,cliente_id,empresa_id,numero_movimentacao,tipo_movimentacao,tipo_detalhado,data_movimentacao,produto_id,produto_nome,quantidade,unidade_medida,local_estoque_destino,origem_sistema,movimento_pai_id,"createdAt","updatedAt")
SELECT gerador.id('mov',90000000+n),cliente_id,empresa_id,'E'||n,'Entrada','estorno_saida',quando,gerador.id('prd',(e-1)*60+p),'Produto '||p,10,'KG',gerador.id('loc',(c-1)*3+l),'saida_estoque',gerador.id('mov',n),quando,quando FROM gerador.me WHERE fonte='manual' AND tipo='Saída' AND k%100=1;
ANALYZE "MovimentacaoEstoque";
UPDATE "MovimentacaoEstoque" o SET status='Estornada' FROM gerador.me m WHERE m.fonte='manual' AND m.tipo='Saída' AND m.k%100=1 AND o.id=gerador.id('mov',m.n);
-- Camadas: uma por entrada; só as 3 últimas de cada produto × depósito têm saldo, o resto está Esgotado.
INSERT INTO "EstoqueLoteNota"(id,cliente_id,empresa_id,produto_id,produto_nome,local_estoque_id,custo_unitario,quantidade_entrada,quantidade_disponivel,movimentacao_entrada_id,status,data_documento,"createdAt","updatedAt")
SELECT gerador.id('cam',n),cliente_id,empresa_id,gerador.id('prd',(e-1)*60+p),'Produto '||p,gerador.id('loc',(c-1)*3+l),5,40,CASE WHEN r<=3 THEN 30 ELSE 0 END,gerador.id('mov',n),CASE WHEN r<=3 THEN 'Disponivel' ELSE 'Esgotado' END,quando::date,quando,quando
  FROM (SELECT *, row_number() OVER (PARTITION BY e,p,l ORDER BY n DESC) r FROM gerador.me WHERE tipo='Entrada') x;
ANALYZE "MovimentacaoEstoque";
INSERT INTO "AbastecimentoBem"(id,cliente_id,empresa_id,numero,status,bem_id,tanque_id,produto_id,local_estoque_id,data_operacional,quantidade,unidade,custo_total,custo_unitario,medidor_tipo,medidor_unidade,medidor_leitura,medidor_origem,operation_id,movimentacao_estoque_id,criado_por_usuario_id,"createdAt","updatedAt")
SELECT gerador.id('aba',k),cliente_id,empresa_id,k::text,'CONFIRMADO',gerador.id('bem',(e-1)*15+(k/7)%15+1),gerador.id('tan',(e-1)*15+(k/7)%15+1),gerador.id('prd',(e-1)*60+1),gerador.id('loc',(c-1)*3+3),quando::date,60,'L',360,6,'HORIMETRO','h',k%9000,'ABASTECIMENTO','perf-aba-'||k,gerador.id('mov',n),gerador.id('usr',c),quando,quando FROM gerador.me WHERE fonte='abast';
