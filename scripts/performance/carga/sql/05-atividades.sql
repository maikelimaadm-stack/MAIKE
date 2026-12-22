-- Atividades: apontamentos (12%), planejamentos, tarefas (2%) e histórico de tarefa (5%), cocho (5%).
\set ON_ERROR_STOP on
SET client_min_messages = warning;
DO $$ BEGIN PERFORM setseed(0.42); END $$;
CREATE UNLOGGED TABLE gerador.pr AS SELECT i,gerador.quando(i,n) AS quando,v.e,v.c,v.empresa_id,v.cliente_id,1+floor(random()*45)::int AS a FROM (SELECT greatest(n_mov*12/1000,1) AS n,vagas FROM gerador.param) q CROSS JOIN LATERAL generate_series(1,n) i JOIN gerador.vaga v ON v.vaga=i%q.vagas;
INSERT INTO "ProcessoArea"(id,cliente_id,empresa_id,area_id,area_nome,modelo_processo_id,modelo_processo_nome,data_inicio,area_trabalhada_ha,situacao,"createdAt","updatedAt")
SELECT gerador.id('pra',i),cliente_id,empresa_id,gerador.id('are',(e-1)*45+a),'Pasto '||a,gerador.id('mod',c),'Reforma de pasto',quando::date,20,'CONCLUIDO',quando,quando FROM gerador.pr;
ANALYZE "ProcessoArea";
INSERT INTO "ProcessoAreaEtapa"(id,cliente_id,processo_area_id,ordem,tipo_atividade_id,tipo_atividade_nome,situacao,"createdAt","updatedAt")
SELECT gerador.id('pet',i*4+o),cliente_id,gerador.id('pra',i),o,gerador.id('tat',(c-1)*4+o),'Atividade '||o,'CONCLUIDA',quando,quando FROM gerador.pr, generate_series(1,4) o;
CREATE UNLOGGED TABLE gerador.ap AS SELECT (r.i-1)*10+x AS i,r.i AS proc,((x-1)%4)+1 AS o,r.quando+x*interval '1 day' AS quando,r.e,r.c,r.empresa_id,r.cliente_id FROM gerador.pr r, generate_series(1,10) x;
ANALYZE "ProcessoAreaEtapa";
INSERT INTO "ApontamentoAtividade"(id,cliente_id,empresa_id,processo_area_etapa_id,data,quantidade,medido_em,usuario_id,usuario_nome,"createdAt","updatedAt")
SELECT gerador.id('apo',i),cliente_id,empresa_id,gerador.id('pet',proc*4+o),quando::date,5,'HA',gerador.id('usr',c),'Usuário',quando,quando FROM gerador.ap;
ANALYZE "ApontamentoAtividade";
INSERT INTO "ApontamentoAtividadeMaquina"(id,cliente_id,empresa_id,apontamento_atividade_id,ordem,bem_id,medidor_tipo,leitura_inicial,leitura_final,uso,custo_unitario,"updatedAt")
SELECT gerador.id('apm',i),cliente_id,empresa_id,gerador.id('apo',i),1,gerador.id('bem',(e-1)*15+(i%15)+1),'HORIMETRO',i,i+5,5,80,now() FROM gerador.ap WHERE i%2=0;
INSERT INTO "ApontamentoAtividadeMaoObra"(id,cliente_id,empresa_id,apontamento_atividade_id,ordem,parceiro_id,unidade,quantidade,custo_unitario,"updatedAt")
SELECT gerador.id('apo',i),cliente_id,empresa_id,gerador.id('apo',i),1,gerador.id('for',(e-1)*30+(i%30)+1),'HORA',8,20,now() FROM gerador.ap WHERE i%3=0;
-- Uma saída de produto ligada ao apontamento da mesma fazenda (os dois numerados na mesma ordem).
INSERT INTO "ApontamentoAtividadeProduto"(id,cliente_id,empresa_id,apontamento_atividade_id,ordem,produto_id,local_estoque_id,unidade,quantidade,fator,quantidade_estoque,movimentacao_estoque_id,"updatedAt")
SELECT gerador.id('app',m.n),a.cliente_id,a.empresa_id,gerador.id('apo',a.i),1,gerador.id('prd',(m.e-1)*60+m.p),gerador.id('loc',(m.c-1)*3+m.l),'KG',10,1,10,gerador.id('mov',m.n),now()
  FROM (SELECT *,row_number() OVER (PARTITION BY e ORDER BY i) r FROM gerador.ap) a JOIN (SELECT *,row_number() OVER (PARTITION BY e ORDER BY n) r FROM gerador.me WHERE fonte='ativ') m ON m.e=a.e AND m.r=a.r;
CREATE UNLOGGED TABLE gerador.ta AS SELECT i,gerador.quando(i,n) AS quando,v.e,v.c,v.empresa_id,v.cliente_id FROM (SELECT greatest(n_mov*2/100,1) AS n,vagas FROM gerador.param) q CROSS JOIN LATERAL generate_series(1,n) i JOIN gerador.vaga v ON v.vaga=i%q.vagas;
INSERT INTO "LancamentoTarefa"(id,cliente_id,empresa_id,titulo,descricao,tipo,tipo_tarefa_id,tipo_tarefa_nome,status,area_id,area_nome,responsavel,"createdAt","updatedAt")
SELECT gerador.id('tar',i),cliente_id,empresa_id,'Arrumar cerca '||i,'Trecho com arame solto','Manutenção',gerador.id('tta',c),'Cerca',CASE WHEN i%10=0 THEN 'Pendente' ELSE 'Concluída' END,gerador.id('are',(e-1)*45+(i%45)+1),'Pasto','Usuário',quando,quando FROM gerador.ta;
ANALYZE "LancamentoTarefa";
INSERT INTO "HistoricoLancamentoTarefa"(id,cliente_id,empresa_id,tarefa_id,titulo_tarefa,evento,data_evento,status,"createdAt","updatedAt")
SELECT gerador.id('hta',i*3+h),cliente_id,empresa_id,gerador.id('tar',i),'Arrumar cerca '||i,(ARRAY['criada','iniciada','concluida'])[h],quando+h*interval '1 hour','Concluída',quando,quando FROM gerador.ta, generate_series(1,3) h;
CREATE UNLOGGED TABLE gerador.co AS SELECT i,gerador.quando(i,n) AS quando,v.e,v.c,v.empresa_id,v.cliente_id,(e-1)*20+1+floor(random()*20)::int AS p FROM (SELECT n_mov*5/100 AS n,vagas FROM gerador.param) q CROSS JOIN LATERAL generate_series(1,n) i JOIN gerador.vaga v ON v.vaga=i%q.vagas;
INSERT INTO "SuplementacaoEvento"(id,cliente_id,empresa_id,dados,"createdAt","updatedAt")
SELECT gerador.id('sup',i),cliente_id,empresa_id,jsonb_build_object('ponto_suplementacao_id',gerador.id('pon',p),'area_id',gerador.id('are',(e-1)*45+((p-1)%20)+1),'area_ids',jsonb_build_array(gerador.id('are',(e-1)*45+((p-1)%20)+1)),'produto_nome','Sal mineral','quantidade_kg',60,'data_lancamento',to_char(quando,'YYYY-MM-DD'),'situacao','ativo','lotes',jsonb_build_array(jsonb_build_object('posicao_id',gerador.id('pos',(e-1)*135+1),'cabecas',30))),quando,quando FROM gerador.co;
INSERT INTO "LEITURACOCHO"(id,cliente_id,empresa_id,ponto_suplementacao_id,data_leitura,escore,estrutura,"createdAt","updatedAt") SELECT gerador.id('lco',i),cliente_id,empresa_id,gerador.id('pon',p),quando::date,'ADEQUADO','BOA',quando,quando FROM gerador.co WHERE i%2=0;
-- Rateio do cocho: 3 linhas por lançamento (o que cada grupo consumiu).
INSERT INTO "SuplementacaoLote"(id,cliente_id,empresa_id,dados,"createdAt","updatedAt")
SELECT gerador.id('slo',i*3+k),cliente_id,empresa_id,jsonb_build_object('suplementacao_evento_id',gerador.id('sup',i),'posicao_id',gerador.id('pos',(e-1)*135+((p-1)%20)*3+k),'cabecas',30,'quantidade_kg',20,'passagem_chave','l:'||gerador.id('slo',i*3+k),'passagem_de',to_char(quando,'YYYY-MM-DD'),'situacao','ativo'),quando,quando FROM gerador.co, generate_series(1,3) k;
