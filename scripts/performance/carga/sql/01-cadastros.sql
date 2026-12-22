\set ON_ERROR_STOP on
SET client_min_messages = warning;
DO $$ BEGIN PERFORM setseed(0.42); END $$;
INSERT INTO "Cliente"(id,codigo,nome,"updatedAt",sessao_epoca) SELECT gerador.id('cli',c),'perf-'||c,'Cliente perf '||c,now(),0 FROM generate_series(1,:n_cli) c;
INSERT INTO "Empresa"(id,cliente_id,apelido,nome,numero_empresa,fuso_horario,"updatedAt",cidade,estado)
SELECT empresa_id,cliente_id,'Fazenda '||e,'Fazenda perf '||e,e,'America/Cuiaba',now(),'Cidade '||e,'MT' FROM gerador.empresa;
INSERT INTO "Usuario"(id,cliente_id,nome,login,senha_hash,papel_tenant,sessao_epoca,"createdAt","updatedAt")
SELECT gerador.id('usr',u),gerador.id('cli',((u-1)%:n_cli)+1),'Usuário '||u,'usuario'||u||'@perf.local','$2b$10$'||left(md5(u::text)||md5('x'||u),53),
       CASE WHEN u<=:n_cli THEN 'administrador' ELSE 'usuario' END,0,timestamp '2023-12-01'+u*interval '1 minute',now() FROM generate_series(1,:n_usr) u;
INSERT INTO "Permissao"(id,cliente_id,user_email,user_nome,modulos_permitidos,permissoes_telas,mapa_geral_permissoes,"updatedAt")
SELECT gerador.id('per',u),gerador.id('cli',((u-1)%:n_cli)+1),'usuario'||u||'@perf.local','Usuário '||u,ARRAY['mapa','manejo','suporte-mapa','gestao-rural','patrimonio'],
       (SELECT jsonb_agg(jsonb_build_object('tela_id','tela-'||t,'visualizar',true,'novo',true,'salvar',true,'editar',true,'excluir',false,'importar',false,'exportar',true)) FROM generate_series(1,30) t),
       '{"mover_lotes":true,"pesar_lotes":true}',now() FROM generate_series(1,:n_usr) u;
INSERT INTO "Setor"(id,cliente_id,empresa_id,numero_setor,nome,"updatedAt")
SELECT gerador.id('set',(e-1)*5+s),cliente_id,empresa_id,((e-1)*5+s)::text,'Retiro '||s,now() FROM gerador.empresa, generate_series(1,5) s;
INSERT INTO "AreaPastagem"(id,cliente_id,empresa_id,setor_id,setor_nome,numero_area,nome,tamanho_hectares,capacidade_maxima,tipo_pastagem,coordenadas,"createdAt","updatedAt")
SELECT gerador.id('are',(e-1)*45+a),cliente_id,empresa_id,gerador.id('set',(e-1)*5+((a-1)%5)+1),'Retiro '||((a-1)%5)+1,((e-1)*45+a)::text,'Pasto '||a,20+a,80,'BRACHIARIA BRIZANTHA CV. MARANDU',
       (SELECT jsonb_agg(jsonb_build_object('lat',round((-15.6-e*0.01-a*0.001-0.002*sin(p))::numeric,14),'lng',round((-56.1-e*0.01+0.002*cos(p))::numeric,14))) FROM generate_series(1,20) p),
       timestamp '2023-12-01'+((e-1)*45+a)*interval '1 second',now()
  FROM gerador.empresa, generate_series(1,45) a;
INSERT INTO "LoteOperacional"(id,cliente_id,empresa_id,nome,nome_normalizado,"updatedAt")
SELECT gerador.id('lop',(e-1)*20+l),cliente_id,empresa_id,'LOTE '||l,'LOTE '||l,now() FROM gerador.empresa, generate_series(1,20) l;
INSERT INTO "CADCURVAGANHO"(id,cliente_id,empresa_id,nome,gmd_jan,gmd_fev,gmd_mar,gmd_abr,gmd_mai,gmd_jun,gmd_jul,gmd_ago,gmd_set,gmd_out,gmd_nov,gmd_dez,"updatedAt")
SELECT gerador.id('cur',e),cliente_id,empresa_id,'Curva',.6,.6,.6,.5,.4,.2,.1,.1,.2,.4,.6,.6,now() FROM gerador.empresa;
INSERT INTO "CADCATEGORIA"(id,cliente_id,empresa_id,nome,sexo,curva_ganho_id,peso_objetivo_kg,"updatedAt")
SELECT gerador.id('cat',(e-1)*3+k),cliente_id,empresa_id,(ARRAY['Bezerro','Garrote','Vaca'])[k],(ARRAY['Macho','Macho','Fêmea'])[k],gerador.id('cur',e),480,now() FROM gerador.empresa, generate_series(1,3) k;
INSERT INTO "RebanhoLedgerAtivacao"(id,cliente_id,empresa_id,data_corte,modo,"updatedAt") SELECT gerador.id('atv',e),cliente_id,empresa_id,'2023-12-21','entradas',now() FROM gerador.empresa;
INSERT INTO "LocalEstoque"(id,cliente_id,numero_local,nome,"updatedAt") SELECT gerador.id('loc',(c-1)*3+l),gerador.id('cli',c),l::text,(ARRAY['Depósito central','Galpão','Tanque diesel'])[l],now() FROM generate_series(1,:n_cli) c, generate_series(1,3) l;
INSERT INTO "Produto"(id,cliente_id,empresa_id,numero_produto,nome_produto,codigo_interno,categoria,unidade_medida,unidade_principal_estoque,"updatedAt")
SELECT gerador.id('prd',(e-1)*60+p),cliente_id,empresa_id,((e-1)*60+p)::text,CASE WHEN p=1 THEN 'Óleo diesel S10' ELSE 'Produto '||lpad(p::text,3,'0') END,'P'||p,'Categoria '||(p%6),CASE WHEN p=1 THEN 'L' ELSE 'KG' END,CASE WHEN p=1 THEN 'L' ELSE 'KG' END,now() FROM gerador.empresa, generate_series(1,60) p;
INSERT INTO "Fornecedor"(id,cliente_id,empresa_id,numero_cadastro,tipo_pessoa,nome,tipos,"updatedAt")
SELECT gerador.id('for',(e-1)*30+f),cliente_id,empresa_id,((e-1)*30+f)::text,'Pessoa Jurídica','Parceiro '||f,ARRAY['fornecedor'],now() FROM gerador.empresa, generate_series(1,30) f;
INSERT INTO "PerfilFinanceiroEmpresa"(id,cliente_id,empresa_id,pais,moeda,locale,"updatedAt") SELECT gerador.id('pfi',e),cliente_id,empresa_id,'BR','BRL','pt-BR',now() FROM gerador.empresa;
INSERT INTO "GrupoAtividade"(id,cliente_id,nome_grupo,"updatedAt") SELECT gerador.id('gru',c),gerador.id('cli',c),'Geral',now() FROM generate_series(1,:n_cli) c;
INSERT INTO "TipoTarefa"(id,cliente_id,nome_tipo,grupo_atividade_id,grupo_atividade_nome,"updatedAt") SELECT gerador.id('tta',c),gerador.id('cli',c),'Cerca',gerador.id('gru',c),'Geral',now() FROM generate_series(1,:n_cli) c;
INSERT INTO "TipoAtividade"(id,cliente_id,nome,grupo_atividade_id,grupo_atividade_nome,pede_produto,pede_maquina,pede_mao_de_obra,"updatedAt")
SELECT gerador.id('tat',(c-1)*4+t),gerador.id('cli',c),'Atividade '||t,gerador.id('gru',c),'Geral',true,true,true,now() FROM generate_series(1,:n_cli) c, generate_series(1,4) t;
INSERT INTO "ModeloProcesso"(id,cliente_id,nome,"updatedAt") SELECT gerador.id('mod',c),gerador.id('cli',c),'Reforma de pasto',now() FROM generate_series(1,:n_cli) c;
INSERT INTO "FamiliaPatrimonial"(id,cliente_id,codigo,nome,natureza,"updatedAt") SELECT gerador.id('fam',c),gerador.id('cli',c),'TRATORES','Tratores','MAQUINA',now() FROM generate_series(1,:n_cli) c;
INSERT INTO "TipoPatrimonial"(id,cliente_id,familia_id,codigo,nome,"updatedAt") SELECT gerador.id('tpa',c),gerador.id('cli',c),gerador.id('fam',c),'TRATOR','Trator',now() FROM generate_series(1,:n_cli) c;
INSERT INTO "BemPatrimonial"(id,cliente_id,empresa_id,numero,nome,natureza,familia_id,tipo_id,medidor_tipo,medidor_unidade,medidor_leitura_inicial,medidor_leitura_atual,medidor_data_leitura,medidor_origem,"updatedAt")
SELECT gerador.id('bem',(e-1)*15+b),cliente_id,empresa_id,((e-1)*15+b)::text,'Trator '||b,'MAQUINA',gerador.id('fam',c),gerador.id('tpa',c),'HORIMETRO','h',0,5000,'2026-01-01','CADASTRO_INICIAL',now() FROM gerador.empresa, generate_series(1,15) b;
INSERT INTO "TanqueBem"(id,cliente_id,bem_id,identificador,capacidade_litros,"updatedAt") SELECT gerador.id('tan',(e-1)*15+b),cliente_id,gerador.id('bem',(e-1)*15+b),'Principal',200,now() FROM gerador.empresa, generate_series(1,15) b;
INSERT INTO "TanqueBemProduto"(id,cliente_id,tanque_id,produto_id,"updatedAt") SELECT gerador.id('tpr',(e-1)*15+b),cliente_id,gerador.id('tan',(e-1)*15+b),gerador.id('prd',(e-1)*60+1),now() FROM gerador.empresa, generate_series(1,15) b;
INSERT INTO "ConfiguracaoIcone"(id,cliente_id,tipo_entidade,categoria,icone_url,cor_padrao,"updatedAt")
SELECT gerador.id('ico',(c-1)*40+i),gerador.id('cli',c),'Lote','Categoria '||i,'https://exemplo.local/storage/v1/object/public/catalogo/'||md5(i::text)||'.svg','#336699',now() FROM generate_series(1,:n_cli) c, generate_series(1,40) i;
INSERT INTO "PontoSuplementacao"(id,cliente_id,empresa_id,numero_ponto,nome_ponto,area_vinculada_id,area_vinculada_ids,coordenadas,"updatedAt")
SELECT gerador.id('pon',(e-1)*20+p),cliente_id,empresa_id,((e-1)*20+p)::text,'Cocho '||p,gerador.id('are',(e-1)*45+p),ARRAY[gerador.id('are',(e-1)*45+p)],'{"lat":-15.6,"lng":-56.1}',now() FROM gerador.empresa, generate_series(1,20) p;
