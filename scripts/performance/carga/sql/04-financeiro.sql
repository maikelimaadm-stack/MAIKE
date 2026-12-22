-- Lançamentos financeiros (10%), 1 a 3 parcelas e 1 a 2 itens.
\set ON_ERROR_STOP on
SET client_min_messages = warning;
DO $$ BEGIN PERFORM setseed(0.42); END $$;
CREATE UNLOGGED TABLE gerador.fi AS SELECT i,gerador.quando(i,n) AS quando,v.e,v.c,v.empresa_id,v.cliente_id,CASE WHEN i%5=0 THEN 'RECEBER' ELSE 'PAGAR' END AS direcao,(i%3)+1 AS parcelas,(e-1)*30+1+floor(random()*30)::int AS f
  FROM (SELECT n_mov/10 AS n,vagas FROM gerador.param) q CROSS JOIN LATERAL generate_series(1,n) i JOIN gerador.vaga v ON v.vaga=i%q.vagas;
INSERT INTO "OperacaoFinanceira"(id,cliente_id,empresa_id,numero,status,direcao,conteudo,condicao,parceiro_id,parceiro_nome,descricao,documento_referencia,documento_chave_ativa,data_emissao,data_operacional,moeda,moeda_casas,valor_bruto,valor_total,rateio_modo,confirmado_em,criado_por_usuario_id,"createdAt","updatedAt")
SELECT gerador.id('ope',i),cliente_id,empresa_id,i::text,'CONFIRMADO',direcao,'COM_PRODUTOS','PARCELADO',gerador.id('for',f),'Parceiro','Compra de insumo','NF'||i,'NF'||i,quando::date,quando::date,'BRL',2,300,300,'VALOR',quando,gerador.id('usr',c),quando,quando FROM gerador.fi;
ANALYZE "OperacaoFinanceira";
INSERT INTO "TituloFinanceiro"(id,cliente_id,empresa_id,operacao_id,direcao,parceiro_id,numero_parcela,total_parcelas,vencimento,moeda,valor,valor_liquidado,status,"createdAt","updatedAt")
SELECT gerador.id('tit',i*3+p),cliente_id,empresa_id,gerador.id('ope',i),direcao,gerador.id('for',f),p,parcelas,(quando+p*interval '30 days')::date,'BRL',300.0/parcelas,CASE WHEN quando<timestamp '2026-10-01' THEN 300.0/parcelas ELSE 0 END,CASE WHEN quando<timestamp '2026-10-01' THEN 'QUITADO' ELSE 'ABERTO' END,quando,quando FROM gerador.fi, LATERAL generate_series(1,parcelas) p;
INSERT INTO "OperacaoFinanceiraItem"(id,cliente_id,empresa_id,operacao_id,ordem,tipo_item,produto_id,produto_nome,local_estoque_id,unidade,quantidade,fator_kg,quantidade_estoque,valor_unitario,valor_total,valor_liquido,"createdAt","updatedAt")
SELECT gerador.id('ite',i*2+o),cliente_id,empresa_id,gerador.id('ope',i),o,'MERCADORIA',gerador.id('prd',(e-1)*60+2+((i+o)%58)),'Produto',gerador.id('loc',(c-1)*3+1),'KG',30,1,30,5,150,150,quando,quando FROM gerador.fi, generate_series(1,2) o;
