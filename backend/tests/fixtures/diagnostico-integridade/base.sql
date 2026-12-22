-- D-PROD-702: apoio dos casos das regras de integridade. Roda dentro da transação do teste, que é sempre desfeita.
-- fx.ins insere a partir de um JSON: coluna ausente usa o DEFAULT. Dados sintéticos.
CREATE SCHEMA fx;
CREATE FUNCTION fx.ins(tabela text, j jsonb) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE cols text; reg text := format('public.%I', tabela);
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name=tabela AND column_name='updatedAt') AND NOT j ? 'updatedAt' THEN
    j := j || jsonb_build_object('updatedAt', now()::timestamp);
  END IF;
  SELECT string_agg(format('%I', k), ',') INTO cols FROM jsonb_object_keys(j) k;
  EXECUTE format('INSERT INTO %s (%s) SELECT %s FROM jsonb_populate_record(NULL::%s, $1)', reg, cols, cols, reg) USING j;
END $f$;
CREATE FUNCTION fx.base(c text) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE e text;
BEGIN
  PERFORM fx.ins('Cliente', jsonb_build_object('id', c, 'codigo', c, 'nome', c));
  PERFORM fx.ins('Usuario', jsonb_build_object('id', c||'_u', 'cliente_id', c, 'nome','U','login', c||'_u','senha_hash','x'));
  PERFORM fx.ins('LocalEstoque', jsonb_build_object('id', c||'_l', 'cliente_id', c, 'numero_local','1','nome','Deposito'));
  PERFORM fx.ins('LocalEstoque', jsonb_build_object('id', c||'_l2', 'cliente_id', c, 'numero_local','2','nome','Deposito 2'));
  FOREACH e IN ARRAY ARRAY['_e1','_e2'] LOOP
    PERFORM fx.ins('Empresa', jsonb_build_object('id', c||e, 'cliente_id', c, 'apelido', e, 'nome', e, 'numero_empresa', CASE e WHEN '_e1' THEN 1 ELSE 2 END));
    PERFORM fx.ins('Setor', jsonb_build_object('id', c||e||'_s', 'cliente_id', c, 'empresa_id', c||e, 'numero_setor', '1'||e,'nome','Setor'));
    PERFORM fx.ins('AreaPastagem', jsonb_build_object('id', c||e||'_a', 'cliente_id', c, 'empresa_id', c||e, 'setor_id', c||e||'_s', 'setor_nome','Setor','numero_area', '1'||e,'nome','Pasto 1','tamanho_hectares',10));
    PERFORM fx.ins('AreaPastagem', jsonb_build_object('id', c||e||'_a2', 'cliente_id', c, 'empresa_id', c||e, 'setor_id', c||e||'_s', 'setor_nome','Setor','numero_area', '2'||e,'nome','Pasto 2','tamanho_hectares',20));
    PERFORM fx.ins('Produto', jsonb_build_object('id', c||e||'_p', 'cliente_id', c, 'empresa_id', c||e, 'numero_produto', '1'||e,'nome_produto','Diesel','unidade_principal_estoque','L'));
    PERFORM fx.ins('Produto', jsonb_build_object('id', c||e||'_p2', 'cliente_id', c, 'empresa_id', c||e, 'numero_produto', '2'||e,'nome_produto','Sal','unidade_principal_estoque','KG'));
    PERFORM fx.ins('Fornecedor', jsonb_build_object('id', c||e||'_f', 'cliente_id', c, 'empresa_id', c||e, 'numero_cadastro', '1'||e,'tipo_pessoa','PJ','nome','Fornecedor'));
    PERFORM fx.ins('Fornecedor', jsonb_build_object('id', c||e||'_f2', 'cliente_id', c, 'empresa_id', c||e, 'numero_cadastro', '2'||e,'tipo_pessoa','PF','nome','Operador'));
  END LOOP;
END $f$;
-- movimento do estoque (Entrada/Saída) com valor coerente
CREATE FUNCTION fx.mov(c text, id text, tipo text, origem text, doc text, q numeric, vu numeric, extra jsonb DEFAULT '{}') RETURNS void LANGUAGE sql AS $f$
  SELECT fx.ins('MovimentacaoEstoque', jsonb_build_object('id', id, 'cliente_id', c, 'empresa_id', c||'_e1', 'numero_movimentacao', id, 'tipo_movimentacao', tipo,
    'data_movimentacao', '2026-12-01T12:00:00', 'produto_id', c||'_e1_p', 'quantidade', q, 'unidade_medida','L','valor_unitario', vu, 'valor_total', round(q*vu,4),
    'saldo_antes', 100, 'saldo_depois', CASE tipo WHEN 'Entrada' THEN 100+q ELSE 100-q END,
    'status','Ativa','origem_sistema',origem,'lancamento_origem_id',doc,
    CASE tipo WHEN 'Entrada' THEN 'local_estoque_destino' ELSE 'local_estoque_origem' END, c||'_l') || extra) $f$;
-- compra confirmada (documento, mercadoria, movimento) coerente; "extra" muda o item
CREATE FUNCTION fx.op(c text, id text, dir text, st text, total numeric, extra jsonb DEFAULT '{}') RETURNS void LANGUAGE sql AS $f$
  SELECT fx.ins('OperacaoFinanceira', jsonb_build_object('id', id, 'cliente_id', c, 'empresa_id', c||'_e1','numero', id,'status', st,'direcao', dir,'conteudo','COM_PRODUTOS','condicao','AVISTA',
    'parceiro_id', c||'_e1_f','parceiro_nome','F','data_emissao','2026-12-01','data_operacional','2026-12-01','moeda','BRL','moeda_casas',2,'valor_bruto', total,'valor_total', total,'rateio_modo','VALOR')
    || CASE st WHEN 'CONFIRMADO' THEN '{"confirmado_em":"2026-12-01T12:00:00"}'::jsonb WHEN 'CANCELADO' THEN '{"cancelado_em":"2026-12-02T12:00:00","motivo_cancelamento":"erro"}'::jsonb ELSE '{}'::jsonb END || extra) $f$;
CREATE FUNCTION fx.opitem(c text, id text, op text, q numeric, vu numeric, mov text, extra jsonb DEFAULT '{}') RETURNS void LANGUAGE sql AS $f$
  SELECT fx.ins('OperacaoFinanceiraItem', jsonb_build_object('id', id,'cliente_id', c,'empresa_id', c||'_e1','operacao_id', op,'ordem',1,'tipo_item','MERCADORIA','produto_id', c||'_e1_p','produto_nome','Diesel',
    'local_estoque_id', c||'_l','unidade','L','quantidade', q,'fator_kg',1,'quantidade_estoque', q,'valor_unitario', vu,'valor_total', q*vu,'valor_liquido', q*vu,'movimentacao_estoque_id', mov) || extra) $f$;
CREATE FUNCTION fx.saida(c text, id text, st text DEFAULT 'CONFIRMADA') RETURNS void LANGUAGE sql AS $f$
  SELECT fx.ins('SaidaEstoque', jsonb_build_object('id', id,'cliente_id', c,'empresa_id', c||'_e1','numero', id,'status', st,'motivo_id', c||'_ms','data_saida','2026-12-01','confirmada_em','2026-12-01T12:00:00') || CASE st WHEN 'EXCLUIDA' THEN '{"excluida_em":"2026-12-02T12:00:00"}'::jsonb ELSE '{}'::jsonb END) $f$;
CREATE FUNCTION fx.saidaitem(c text, id text, saida text, q numeric, vu numeric, mov text, extra jsonb DEFAULT '{}') RETURNS void LANGUAGE sql AS $f$
  SELECT fx.ins('SaidaEstoqueItem', jsonb_build_object('id', id,'cliente_id', c,'empresa_id', c||'_e1','saida_id', saida,'ordem',1,'produto_id', c||'_e1_p','local_estoque_id', c||'_l','unidade','L','quantidade', q,'fator_kg',1,
    'quantidade_estoque', q,'custo_unitario', vu,'valor_total', round(q*vu,4),'movimentacao_estoque_id', mov) || extra) $f$;
-- frota, atividades e diário
CREATE FUNCTION fx.frota(c text) RETURNS void LANGUAGE plpgsql AS $f$ DECLARE e text;
BEGIN
  PERFORM fx.ins('FamiliaPatrimonial', jsonb_build_object('id',c||'_fam','cliente_id',c,'codigo','MAQ','nome','Máquinas','natureza','MAQUINA'));
  PERFORM fx.ins('TipoPatrimonial', jsonb_build_object('id',c||'_tp','cliente_id',c,'familia_id',c||'_fam','codigo','TRA','nome','Trator'));
  PERFORM fx.ins('GrupoAtividade', jsonb_build_object('id',c||'_ga','cliente_id',c,'nome_grupo','G'));
  PERFORM fx.ins('TipoAtividade', jsonb_build_object('id',c||'_ta','cliente_id',c,'nome','Roçada','grupo_atividade_id',c||'_ga','grupo_atividade_nome','G'));
  PERFORM fx.ins('BemPatrimonial', jsonb_build_object('id',c||'_bem','cliente_id',c,'empresa_id',c||'_e1','numero','1','nome','Trator','natureza','MAQUINA','familia_id',c||'_fam','tipo_id',c||'_tp',
    'medidor_tipo','HORIMETRO','medidor_unidade','h','medidor_leitura_inicial',100,'medidor_leitura_atual',100,'medidor_data_leitura','2026-11-01','medidor_origem','CADASTRO_INICIAL'));
  PERFORM fx.ins('TanqueBem', jsonb_build_object('id',c||'_tq','cliente_id',c,'bem_id',c||'_bem','identificador','1','capacidade_litros',200));
  PERFORM fx.ins('TanqueBemProduto', jsonb_build_object('id',c||'_tqp','cliente_id',c,'tanque_id',c||'_tq','produto_id',c||'_e1_p'));
END $f$;
CREATE FUNCTION fx.abast(c text, id text, q numeric, vu numeric, mov text, leit numeric DEFAULT NULL, extra jsonb DEFAULT '{}') RETURNS void LANGUAGE sql AS $f$
  SELECT fx.ins('AbastecimentoBem', jsonb_build_object('id',id,'cliente_id',c,'empresa_id',c||'_e1','numero',id,'status','CONFIRMADO','bem_id',c||'_bem','tanque_id',c||'_tq','produto_id',c||'_e1_p','local_estoque_id',c||'_l',
    'data_operacional','2026-12-01','quantidade',q,'unidade','L','custo_total',round(q*vu,4),'custo_unitario',vu,'medidor_tipo',CASE WHEN leit IS NULL THEN 'SEM_MEDIDOR' ELSE 'HORIMETRO' END,'operation_id',id||'_opid_x','movimentacao_estoque_id',mov,'origem','ESTOQUE')
    || CASE WHEN leit IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('medidor_leitura',leit,'medidor_unidade','h','medidor_origem','ABASTECIMENTO') END || extra) $f$;
CREATE FUNCTION fx.apont(c text, id text, extra jsonb DEFAULT '{}') RETURNS void LANGUAGE sql AS $f$
  SELECT fx.ins('ApontamentoAtividade', jsonb_build_object('id',id,'cliente_id',c,'empresa_id',c||'_e1','data','2026-12-01','quantidade',5,'medido_em','HA','usuario_id',c||'_u','usuario_nome','U','area_id',c||'_e1_a','area_nome','Pasto 1',
    'tipo_atividade_id',c||'_ta','tipo_atividade_nome','Roçada') || extra) $f$;
CREATE FUNCTION fx.approd(c text, id text, ap text, q numeric, mov text, extra jsonb DEFAULT '{}') RETURNS void LANGUAGE sql AS $f$
  SELECT fx.ins('ApontamentoAtividadeProduto', jsonb_build_object('id',id,'cliente_id',c,'empresa_id',c||'_e1','apontamento_atividade_id',ap,'ordem',1,'produto_id',c||'_e1_p','local_estoque_id',c||'_l','unidade','L','quantidade',q,'fator',1,'quantidade_estoque',q,'movimentacao_estoque_id',mov) || extra) $f$;
CREATE FUNCTION fx.maqserv(c text, id text, serv text, extra jsonb DEFAULT '{}') RETURNS void LANGUAGE sql AS $f$
  SELECT fx.ins('MaquinaServico', jsonb_build_object('id',id,'cliente_id',c,'empresa_id',c||'_e1','servico_id',serv,'area_id',c||'_e1_a','area_nome','Pasto 1','tipo_atividade_id',c||'_ta','tipo_atividade_nome','Roçada','bem_id',c||'_bem','operador_id',c||'_e1_f2','operador_nome','O','usuario_id',c||'_u','usuario_nome','U') || extra) $f$;
CREATE FUNCTION fx.diario(c text, id text, maq text, serv text, extra jsonb DEFAULT '{}') RETURNS void LANGUAGE sql AS $f$
  SELECT fx.ins('DiarioMaquina', jsonb_build_object('id',id,'cliente_id',c,'empresa_id',c||'_e1','maquina_servico_id',maq,'servico_id',serv,'bem_id',c||'_bem','tipo','dia','data','2026-12-01','operador_id',c||'_e1_f2','operador_nome','O','operation_id',id||'_opid_x','usuario_id',c||'_u','usuario_nome','U') || extra) $f$;
CREATE FUNCTION fx.dprod(c text, id text, dia text, serv text, q numeric, mov text, extra jsonb DEFAULT '{}') RETURNS void LANGUAGE sql AS $f$
  SELECT fx.ins('DiarioMaquinaProduto', jsonb_build_object('id',id,'cliente_id',c,'empresa_id',c||'_e1','diario_maquina_id',dia,'servico_id',serv,'ordem',1,'produto_id',c||'_e1_p','local_estoque_id',c||'_l','unidade','L','quantidade',q,'fator',1,'quantidade_estoque',q,'movimentacao_estoque_id',mov) || extra) $f$;
CREATE FUNCTION fx.manut(c text, id text, extra jsonb DEFAULT '{}') RETURNS void LANGUAGE sql AS $f$
  SELECT fx.ins('ManutencaoBem', jsonb_build_object('id',id,'cliente_id',c,'empresa_id',c||'_e1','bem_id',c||'_bem','tipo','CORRETIVA','descricao','Troca','data','2026-12-01','situacao','ABERTA','operation_id',id||'_opid_x','usuario_id',c||'_u','usuario_nome','U') || extra) $f$;
CREATE FUNCTION fx.manutitem(c text, id text, man text, q numeric, mov text, extra jsonb DEFAULT '{}') RETURNS void LANGUAGE sql AS $f$
  SELECT fx.ins('ManutencaoBemItem', jsonb_build_object('id',id,'cliente_id',c,'empresa_id',c||'_e1','manutencao_id',man,'ordem',1,'produto_id',c||'_e1_p','local_estoque_id',c||'_l','unidade','L','quantidade',q,'fator',1,'quantidade_estoque',q,'movimentacao_estoque_id',mov) || extra) $f$;
-- par movimento + estorno do motor
CREATE FUNCTION fx.par(c text, id text, tipo text, origem text, doc text, q numeric, vu numeric) RETURNS void LANGUAGE sql AS $f$
  SELECT fx.mov(c, id, tipo, origem, doc, q, vu, jsonb_build_object('status','Estornada','movimento_filho_id', id||'e'));
  SELECT fx.mov(c, id||'e', CASE tipo WHEN 'Entrada' THEN 'Saída' ELSE 'Entrada' END, origem, doc, q, vu, jsonb_build_object('movimento_pai_id', id)) $f$;
CREATE FUNCTION fx.tit(c text, id text, op text, n int, tot int, v numeric, extra jsonb DEFAULT '{}') RETURNS void LANGUAGE sql AS $f$
  SELECT fx.ins('TituloFinanceiro', jsonb_build_object('id',id,'cliente_id',c,'empresa_id',c||'_e1','operacao_id',op,'direcao','PAGAR','parceiro_id',c||'_e1_f','numero_parcela',n,'total_parcelas',tot,'vencimento','2026-12-20','moeda','BRL','valor',v,'status','ABERTO') || extra) $f$;
CREATE FUNCTION fx.nat(c text) RETURNS void LANGUAGE sql AS $f$
  SELECT fx.ins('NaturezaFinanceira', jsonb_build_object('id',c||'_nat','cliente_id',c,'empresa_id',c||'_e1','numero','1','tipo','DESPESA','nome','Geral')) $f$;
CREATE FUNCTION fx.rat(c text, op text, n int, v numeric) RETURNS void LANGUAGE sql AS $f$
  SELECT fx.ins('OperacaoFinanceiraRateio', jsonb_build_object('id',op||'_r'||n,'cliente_id',c,'empresa_id',c||'_e1','operacao_id',op,'operacao_direcao','PAGAR','ordem',n,'natureza_id',c||'_nat','natureza_tipo','DESPESA','natureza_nome','Geral','valor',v)) $f$;
CREATE FUNCTION fx.ratitem(c text, op text, it text, n int, v numeric) RETURNS void LANGUAGE sql AS $f$
  SELECT fx.ins('OperacaoFinanceiraItemRateio', jsonb_build_object('id',it||'_ri'||n,'cliente_id',c,'empresa_id',c||'_e1','operacao_id',op,'operacao_direcao','PAGAR','item_id',it,'ordem',n,'natureza_id',c||'_nat','natureza_tipo','DESPESA','natureza_nome','Geral','valor',v)) $f$;
CREATE FUNCTION fx.liq(c text, id text, t text, v numeric, est boolean DEFAULT false) RETURNS void LANGUAGE plpgsql AS $f$ BEGIN
  PERFORM fx.ins('LiquidacaoFinanceira', jsonb_build_object('id',id,'cliente_id',c,'empresa_id',c||'_e1','titulo_id',t,'valor',v,'data','2026-12-05','metodo','PIX'));
  IF est THEN PERFORM fx.ins('LiquidacaoFinanceiraEstorno', jsonb_build_object('id',id||'_es','cliente_id',c,'empresa_id',c||'_e1','titulo_id',t,'liquidacao_id',id,'data','2026-12-06','motivo','errei')); END IF; END $f$;
CREATE FUNCTION fx.entrada(c text, id text, extra jsonb DEFAULT '{}') RETURNS void LANGUAGE sql AS $f$
  SELECT fx.ins('CADANIMAIS', jsonb_build_object('id',id,'cliente_id',c,'empresa_id',c||'_e1','numero_entrada',id,'tipo','COMPRA','data_entrada','2026-12-01','area_destino_id',c||'_e1_a') || extra) $f$;
CREATE FUNCTION fx.pos(c text, id text, extra jsonb DEFAULT '{}') RETURNS void LANGUAGE sql AS $f$
  SELECT fx.ins('PosicaoRebanho', jsonb_build_object('id',id,'cliente_id',c,'empresa_id',c||'_e1','area_id',c||'_e1_a','chave_identidade',id,'nome',id,'categoria','Vaca','sexo','Femea') || extra) $f$;
CREATE FUNCTION fx.evt(c text, id text, tipo text, extra jsonb DEFAULT '{}') RETURNS void LANGUAGE sql AS $f$
  SELECT fx.ins('EventoRebanho', jsonb_build_object('id',id,'cliente_id',c,'empresa_id',c||'_e1','tipo',tipo,'data_operacional','2026-12-01','operation_id',id) || extra) $f$;
CREATE FUNCTION fx.part(c text, id text, ev text, pos text, ori text, d int, extra jsonb DEFAULT '{}') RETURNS void LANGUAGE sql AS $f$
  SELECT fx.ins('PartidaRebanho', jsonb_build_object('id',id,'cliente_id',c,'empresa_id',c||'_e1','evento_id',ev,'posicao_id',pos,'origem_id',ori,'data_operacional','2026-12-01','delta',d) || extra) $f$;
CREATE FUNCTION fx.linhaent(c text, ent text, n int, cab int) RETURNS void LANGUAGE sql AS $f$
  SELECT fx.ins('CADANIMAISLINHA', jsonb_build_object('id',ent||'_l'||n,'cliente_id',c,'empresa_id',c||'_e1','entrada_id',ent,'ordem',n,'categoria','Vaca','cabecas',cab)) $f$;
