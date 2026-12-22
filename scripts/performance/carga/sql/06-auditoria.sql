-- AuditLog (20%), ~4 KB por linha (medido em produção: 4,8 KB), número global e avisos.
\set ON_ERROR_STOP on
SET client_min_messages = warning;
DO $$ BEGIN PERFORM setseed(0.42); END $$;
INSERT INTO "AuditLog"(id,cliente_id,usuario_id,acao,entidade,entidade_id,dados_anteriores,dados_novos,request_id,"createdAt","updatedAt")
SELECT gerador.id('aud',i),v.cliente_id,gerador.id('usr',v.c),CASE WHEN i%30=0 THEN 'delete' WHEN i%3=0 THEN 'update' ELSE 'create' END,
       (ARRAY['PosicaoRebanho','MovimentacaoMapa','EventoRebanho','MovimentacaoEstoque','AreaPastagem','LancamentoTarefa','OperacaoFinanceira','SuplementacaoEvento','EntradaAnimais','PontoSuplementacao'])[1+(i*7)%10],gerador.id('ref',i),
       CASE WHEN i%3=0 THEN j.d END,j.d,'req-'||i,gerador.quando(i,n),gerador.quando(i,n)
  FROM (SELECT n_mov*20/100 AS n,vagas FROM gerador.param) q CROSS JOIN LATERAL generate_series(1,n) i JOIN gerador.vaga v ON v.vaga=i%q.vagas,
       LATERAL (SELECT jsonb_object_agg('campo_'||k,md5(i::text||k)) AS d FROM generate_series(1,52) k) j;
INSERT INTO registro_global(id,cliente_id,id_global,entidade,registro_id,request_id,"createdAt","updatedAt")
SELECT gerador.id('rgl',i),cliente_id,row_number() OVER (PARTITION BY cliente_id ORDER BY i),'EventoRebanho',gerador.id('evt',i),'req-'||i,quando,quando FROM gerador.ev;
INSERT INTO "AvisoInterno"(id,cliente_id,empresa_id,modulo,titulo,texto,chave,"createdAt","updatedAt")
SELECT gerador.id('avi',i),v.cliente_id,v.empresa_id,(ARRAY['estoque','rebanho','tarefas'])[1+i%3],'Aviso','Texto do aviso','perf-'||i,gerador.quando(i,n),now() FROM (SELECT greatest(n_mov/100,1) AS n,vagas FROM gerador.param) q CROSS JOIN LATERAL generate_series(1,n) i JOIN gerador.vaga v ON v.vaga=i%q.vagas;
