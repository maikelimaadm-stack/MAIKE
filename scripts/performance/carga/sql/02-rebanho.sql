-- Rebanho por POSIÇÃO (pasto × categoria × lote), com quantidade: nunca animal individual.
\set ON_ERROR_STOP on
SET client_min_messages = warning;
DO $$ BEGIN PERFORM setseed(0.42); END $$;
INSERT INTO "PosicaoRebanho"(id,cliente_id,empresa_id,area_id,chave_identidade,nome,categoria,categoria_manejo_id,categoria_manejo_nome,sexo,lote_operacional_id,"updatedAt")
SELECT gerador.id('pos',(e-1)*135+(a-1)*3+k),cliente_id,empresa_id,gerador.id('are',(e-1)*45+a),
       '["pc","'||(ARRAY['BEZERRO','GARROTE','VACA'])[k]||'","MACHO","'||gerador.id('cat',(e-1)*3+k)||'",null,"'||gerador.id('lop',(e-1)*20+((a+k)%20)+1)||'"]',
       'Pasto '||a||' · '||(ARRAY['Bezerro','Garrote','Vaca'])[k],(ARRAY['Bezerro','Garrote','Vaca'])[k],gerador.id('cat',(e-1)*3+k),(ARRAY['Bezerro','Garrote','Vaca'])[k],
       (ARRAY['Macho','Macho','Fêmea'])[k],gerador.id('lop',(e-1)*20+((a+k)%20)+1),now()
  FROM gerador.empresa, generate_series(1,45) a, generate_series(1,3) k;
-- Fatos do rebanho = 15% das movimentações. A 1ª entrada de cada posição leva o rebanho todo; depois, manejo.
CREATE UNLOGGED TABLE gerador.ev AS
WITH base AS (SELECT count(*)::int*135 AS ini, greatest((SELECT n_mov FROM gerador.param)*15/100, count(*)::int*135) AS n FROM gerador.empresa)
SELECT i, CASE WHEN i<=ini THEN 'ENTRADA' WHEN i%20<12 THEN 'TRANSFERENCIA' WHEN i%20<17 THEN 'PESAGEM' WHEN i%20<19 THEN 'MORTE' ELSE 'ENTRADA' END AS tipo,
       v.e, v.empresa_id, v.cliente_id, CASE WHEN i<=ini THEN timestamp '2023-12-21' + i*interval '1 second' ELSE gerador.quando(i-ini,n-ini) END AS quando,
       CASE WHEN i<=ini THEN ((i-1)%135)+1 ELSE 1+floor(random()*135)::int END AS p1, 1+floor(random()*135)::int AS p2, i<=ini AS inicial
  FROM base, LATERAL generate_series(1,n) i
  JOIN LATERAL (SELECT * FROM gerador.vaga g WHERE g.vaga = CASE WHEN i<=ini THEN NULL ELSE i%(SELECT vagas FROM gerador.param) END
                UNION ALL SELECT 0,e2.e,e2.c,e2.empresa_id,e2.cliente_id FROM gerador.empresa e2 WHERE i<=ini AND e2.e=((i-1)/135)+1) v ON true;
ANALYZE gerador.ev;
-- Uma entrada de animais (origem) para cada 7 fatos ENTRADA.
INSERT INTO "CADANIMAIS"(id,cliente_id,empresa_id,numero_entrada,data_entrada,tipo,fornecedor_nome,sistema_produtivo,area_destino_id,"createdAt","updatedAt")
SELECT gerador.id('ent',(e-1)*20+o),cliente_id,empresa_id,((e-1)*20+o)::text,date '2023-12-21','Compra','Parceiro '||o,'Recria',gerador.id('are',(e-1)*45+o),timestamp '2023-12-21',now() FROM gerador.empresa, generate_series(1,20) o;
INSERT INTO "EventoRebanho"(id,cliente_id,empresa_id,tipo,data_operacional,registrado_em,operation_id,movimentacao_id,dados,"createdAt","updatedAt")
SELECT gerador.id('evt',i),cliente_id,empresa_id,tipo,quando::date,quando,'perf-op-'||i,gerador.id('mma',i),
       jsonb_build_object('modelo','pasto_categoria','observacoes','lançado no mapa','area_destino_nome','Pasto '||p2,
         'itens',jsonb_build_array(jsonb_build_object('origem_posicao_id',gerador.id('pos',(e-1)*135+p1),'destino_posicao_id',gerador.id('pos',(e-1)*135+p2),'quantidade',2,'area_origem_nome','Pasto '||p1,'nome','Pasto · Garrote','categoria','Garrote',
           'origens',jsonb_build_array(jsonb_build_object('origem_id',gerador.id('ent',(e-1)*20+1),'quantidade',2)))),
         'pesos_derivados',CASE WHEN tipo='TRANSFERENCIA' THEN jsonb_build_array(jsonb_build_object('destino_posicao_id',gerador.id('pos',(e-1)*135+p2),'entradas',jsonb_build_array(jsonb_build_object('q',2,'posicao_id',gerador.id('pos',(e-1)*135+p1),'peso_informado',null)))) ELSE '[]'::jsonb END),
       quando,quando FROM gerador.ev;
CREATE UNLOGGED TABLE gerador.pt AS
SELECT i,e,empresa_id,cliente_id,quando,p1 AS p,(p1%20)+1 AS o, CASE WHEN inicial THEN greatest(:n_cab/(:n_emp*135),1) ELSE 6 END AS delta FROM gerador.ev WHERE tipo='ENTRADA'
UNION ALL SELECT i,e,empresa_id,cliente_id,quando,p1,(p1%20)+1,-1 FROM gerador.ev WHERE tipo='MORTE'
UNION ALL SELECT i,e,empresa_id,cliente_id,quando,p1,(p1%20)+1,-1 FROM gerador.ev WHERE tipo='TRANSFERENCIA' AND p1<>p2
UNION ALL SELECT i,e,empresa_id,cliente_id,quando,p2,(p1%20)+1, 1 FROM gerador.ev WHERE tipo='TRANSFERENCIA' AND p1<>p2;
ANALYZE "EventoRebanho"; ANALYZE "PosicaoRebanho"; ANALYZE "CADANIMAIS";
INSERT INTO "PartidaRebanho"(id,cliente_id,empresa_id,evento_id,posicao_id,origem_id,data_operacional,delta,"createdAt","updatedAt")
SELECT gerador.id('par',row_number() OVER (ORDER BY i,delta)),cliente_id,empresa_id,gerador.id('evt',i),gerador.id('pos',(e-1)*135+p),gerador.id('ent',(e-1)*20+o),quando::date,delta,quando,quando FROM gerador.pt;
INSERT INTO "PesoRebanho"(id,cliente_id,empresa_id,evento_id,posicao_id,data_operacional,peso_medio_kg,medido,"createdAt","updatedAt")
SELECT gerador.id('pes',i),cliente_id,empresa_id,gerador.id('evt',i),gerador.id('pos',(e-1)*135+CASE WHEN tipo='TRANSFERENCIA' THEN p2 ELSE p1 END),quando::date,round((250+random()*200)::numeric,4),tipo='PESAGEM',quando,quando FROM gerador.ev WHERE tipo<>'MORTE';
ANALYZE "PartidaRebanho"; ANALYZE "PosicaoRebanho";
UPDATE "PosicaoRebanho" p SET quantidade_cabecas=greatest(s.q,0), peso_medio_kg=320 FROM (SELECT posicao_id,sum(delta)::int q FROM "PartidaRebanho" GROUP BY 1) s WHERE s.posicao_id=p.id;
INSERT INTO "MovimentacaoMapa"(id,cliente_id,empresa_id,dados,"createdAt","updatedAt")
SELECT gerador.id('mma',i),cliente_id,empresa_id,
       jsonb_build_object('tipo',CASE tipo WHEN 'TRANSFERENCIA' THEN 'Transferência de Área' WHEN 'MORTE' THEN 'Morte' WHEN 'PESAGEM' THEN 'Pesagem' ELSE 'Entrada' END,
         'lote','Pasto '||p1||' · Garrote','lote_id',gerador.id('pos',(e-1)*135+p1),'lote_ids',jsonb_build_array(gerador.id('pos',(e-1)*135+p1),gerador.id('pos',(e-1)*135+p2),gerador.id('ent',(e-1)*20+1)),
         'quantidade_animais',2,'data_movimentacao',to_char(quando,'YYYY-MM-DD'),'area_origem_id',gerador.id('are',(e-1)*45+((p1-1)/3)+1),'area_origem_nome','Pasto '||p1,'area_destino_id',gerador.id('are',(e-1)*45+((p2-1)/3)+1),'area_destino_nome','Pasto '||p2,
         'categoria_animal','Garrote','linhas',jsonb_build_array(jsonb_build_object('origem_posicao_id',gerador.id('pos',(e-1)*135+p1),'destino_posicao_id',gerador.id('pos',(e-1)*135+p2),'quantidade',2,'nome','Pasto · Garrote')),
         'efeito_servidor',jsonb_build_object('comando','rebanho_ledger','evento_id',gerador.id('evt',i),'operation_id','perf-op-'||i,'registrado_em',quando)),quando,quando FROM gerador.ev;
