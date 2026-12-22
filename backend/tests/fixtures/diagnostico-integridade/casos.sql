-- D-PROD-702: um caso certo (`_ok`) e os violados de cada regra. `{c}` vira o cliente (A e B, com os mesmos dados).
-- `caso:` a regra; `espera:` os registros que ela tem de achar no cliente A, sem o prefixo dele.

-- caso: ATV-001
-- espera: mq_presa d_baixa d_solto d_sumiu
SELECT fx.frota('{c}'); SELECT fx.apont('{c}','{c}_ap_ok'); SELECT fx.apont('{c}','{c}_ap_x','{"excluido_em":"2026-12-02T12:00:00"}');
SELECT fx.maqserv('{c}','{c}_mq_ok','{c}_ap_ok'); SELECT fx.diario('{c}','{c}_d_ok','{c}_mq_ok','{c}_ap_ok'); SELECT fx.maqserv('{c}','{c}_mq_saiu_ok','{c}_ap_x','{"ativo":false,"saiu_em":"2026-12-02T12:00:00"}');
SELECT fx.maqserv('{c}','{c}_mq_presa','{c}_ap_x'); SELECT fx.diario('{c}','{c}_d_baixa','{c}_mq_presa','{c}_ap_x'); SELECT fx.mov('{c}','{c}_m1','Saída','processo_area','{c}_d_baixa',4,5); SELECT fx.dprod('{c}','{c}_dp','{c}_d_baixa','{c}_ap_x',4,'{c}_m1');
SELECT fx.diario('{c}','{c}_d_solto','{c}_mq_presa','{c}_ap_x'); SELECT fx.diario('{c}','{c}_d_excl_ok','{c}_mq_presa','{c}_ap_x','{"excluido_em":"2026-12-02T12:00:00"}'); SELECT fx.diario('{c}','{c}_d_sumiu','{c}_mq_ok','nada');

-- caso: ATV-002
-- espera: pr_maior et_soma ap_maior ap_outra
SELECT fx.frota('{c}'); SELECT fx.ins('ModeloProcesso','{"id":"{c}_mp","cliente_id":"{c}","nome":"M"}');
SELECT fx.ins('ProcessoArea', jsonb_build_object('id','{c}_'||i,'cliente_id','{c}','empresa_id','{c}_e1','area_id','{c}_e1_'||a,'area_nome','P','modelo_processo_id','{c}_mp','modelo_processo_nome','M','data_inicio','2026-12-01','area_trabalhada_ha',h)) FROM (VALUES ('pr_ok','a',10),('pr_maior','a2',21)) v(i,a,h);
SELECT fx.ins('ProcessoAreaEtapa', jsonb_build_object('id','{c}_'||i,'cliente_id','{c}','processo_area_id','{c}_pr_ok','ordem',n,'tipo_atividade_id','{c}_ta','tipo_atividade_nome','R')) FROM (VALUES ('et_ok',1),('et_soma',2)) v(i,n);
SELECT fx.apont('{c}','{c}_ae'||n,jsonb_build_object('processo_area_etapa_id','{c}_'||e,'quantidade',q,'area_id',NULL,'area_nome',NULL,'tipo_atividade_id',NULL,'tipo_atividade_nome',NULL)) FROM (VALUES (1,'et_ok',6),(2,'et_ok',4),(3,'et_soma',6),(4,'et_soma',5)) v(n,e,q);
SELECT fx.apont('{c}','{c}_ap_ok','{"quantidade":10}'); SELECT fx.apont('{c}','{c}_ap_maior','{"quantidade":10.5}'); SELECT fx.apont('{c}','{c}_ap_un_ok','{"quantidade":500,"medido_em":"KM"}'); SELECT fx.apont('{c}','{c}_ap_outra','{"area_id":"{c}_e2_a"}');

-- caso: ATV-003
-- espera: ap2
SELECT fx.frota('{c}'); SELECT fx.apont('{c}','{c}_ap1','{"createdAt":"2026-12-01T12:00:00"}'); SELECT fx.apont('{c}','{c}_ap2','{"createdAt":"2026-12-01T12:00:20"}');
SELECT fx.apont('{c}','{c}_ap3_ok','{"createdAt":"2026-12-01T12:00:30","quantidade":6}'); SELECT fx.apont('{c}','{c}_ap4_ok','{"createdAt":"2026-12-01T18:00:00"}');

-- caso: ATV-004
-- espera: d_serv mq_pasto
SELECT fx.frota('{c}'); SELECT fx.apont('{c}','{c}_ap1'); SELECT fx.apont('{c}','{c}_ap2'); SELECT fx.maqserv('{c}','{c}_mq_ok','{c}_ap1'); SELECT fx.diario('{c}','{c}_d_ok','{c}_mq_ok','{c}_ap1');
SELECT fx.diario('{c}','{c}_d_serv','{c}_mq_ok','{c}_ap2'); SELECT fx.maqserv('{c}','{c}_mq_pasto','{c}_ap2','{"area_id":"{c}_e1_a2"}');

-- caso: EST-001
-- espera: it_qtd si_dep si_doc si_prod
SELECT fx.ins('MotivoSaidaEstoque', '{"id":"{c}_ms","cliente_id":"{c}","nome":"Uso","chave":"uso"}');
-- bons: compra e saída coerentes
SELECT fx.mov('{c}','{c}_m1','Entrada','operacao_financeira','{c}_op1',10,5); SELECT fx.op('{c}','{c}_op1','PAGAR','CONFIRMADO',50); SELECT fx.opitem('{c}','{c}_it_ok','{c}_op1',10,5,'{c}_m1');
SELECT fx.saida('{c}','{c}_s1'); SELECT fx.mov('{c}','{c}_m2','Saída','saida_estoque','{c}_s1',4,5); SELECT fx.saidaitem('{c}','{c}_si_ok','{c}_s1',4,5,'{c}_m2');
-- violados: quantidade, depósito, documento e produto
SELECT fx.mov('{c}','{c}_m3','Entrada','operacao_financeira','{c}_op3',9,5); SELECT fx.op('{c}','{c}_op3','PAGAR','CONFIRMADO',50); SELECT fx.opitem('{c}','{c}_it_qtd','{c}_op3',10,5,'{c}_m3');
SELECT fx.saida('{c}','{c}_s2'); SELECT fx.mov('{c}','{c}_m4','Saída','saida_estoque','{c}_s2',4,5,'{"local_estoque_origem":"{c}_l2"}'); SELECT fx.saidaitem('{c}','{c}_si_dep','{c}_s2',4,5,'{c}_m4');
SELECT fx.saida('{c}','{c}_s3'); SELECT fx.mov('{c}','{c}_m5','Saída','saida_estoque','outro',4,5); SELECT fx.saidaitem('{c}','{c}_si_doc','{c}_s3',4,5,'{c}_m5');
SELECT fx.saida('{c}','{c}_s4'); SELECT fx.mov('{c}','{c}_m6','Saída','saida_estoque','{c}_s4',4,5,'{"produto_id":"{c}_e1_p2"}'); SELECT fx.saidaitem('{c}','{c}_si_prod','{c}_s4',4,5,'{c}_m6');

-- caso: EST-002
-- espera: ab_cita ap_x dp_orfao it_x mi_x si_x
SELECT fx.ins('MotivoSaidaEstoque', '{"id":"{c}_ms","cliente_id":"{c}","nome":"Uso","chave":"uso"}'); SELECT fx.frota('{c}');
-- bons: em vigor; cancelada com estorno; linha de atividade trocada (estorno na linha); diário excluído com estorno
SELECT fx.mov('{c}','{c}_m1','Entrada','operacao_financeira','{c}_op1',10,5); SELECT fx.op('{c}','{c}_op1','PAGAR','CONFIRMADO',50); SELECT fx.opitem('{c}','{c}_it_ok','{c}_op1',10,5,'{c}_m1');
SELECT fx.par('{c}','{c}_m2','Entrada','operacao_financeira','{c}_op2',10,5); SELECT fx.op('{c}','{c}_op2','PAGAR','CANCELADO',50); SELECT fx.opitem('{c}','{c}_it_canc_ok','{c}_op2',10,5,'{c}_m2','{"movimentacao_estorno_id":"{c}_m2e"}');
SELECT fx.apont('{c}','{c}_ap1'); SELECT fx.par('{c}','{c}_m3','Saída','processo_area','{c}_ap1',2,5); SELECT fx.approd('{c}','{c}_ap_ok','{c}_ap1',2,'{c}_m3','{"movimentacao_estorno_id":"{c}_m3e"}');
SELECT fx.maqserv('{c}','{c}_maq','{c}_ap1'); SELECT fx.diario('{c}','{c}_d1','{c}_maq','{c}_ap1','{"excluido_em":"2026-12-02T12:00:00"}');
SELECT fx.par('{c}','{c}_m4','Saída','processo_area','{c}_d1',2,5); SELECT fx.dprod('{c}','{c}_dp_ok','{c}_d1','{c}_ap1',2,'{c}_m4','{"movimentacao_estorno_id":"{c}_m4e","excluido_em":"2026-12-02T12:00:00"}');
-- violados
SELECT fx.mov('{c}','{c}_m5','Entrada','operacao_financeira','{c}_op3',10,5); SELECT fx.op('{c}','{c}_op3','PAGAR','CANCELADO',50); SELECT fx.opitem('{c}','{c}_it_x','{c}_op3',10,5,'{c}_m5'); -- cancelada, estoque continua
SELECT fx.saida('{c}','{c}_s1'); SELECT fx.par('{c}','{c}_m6','Saída','saida_estoque','{c}_s1',4,5); SELECT fx.saidaitem('{c}','{c}_si_x','{c}_s1',4,5,'{c}_m6'); -- saída em vigor com movimento estornado
SELECT fx.mov('{c}','{c}_m7','Saída','abastecimento_patrimonio','{c}_ab_cita',4,5); SELECT fx.par('{c}','{c}_mz','Saída','x','x',4,5);
SELECT fx.abast('{c}','{c}_ab_cita',4,5,'{c}_m7',NULL,'{"status":"CANCELADO","cancelado_em":"2026-12-02T12:00:00","motivo_cancelamento":"erro","movimentacao_estorno_id":"{c}_mze"}'); -- cancelado citando estorno de outro movimento
SELECT fx.apont('{c}','{c}_ap2','{"excluido_em":"2026-12-02T12:00:00"}'); SELECT fx.mov('{c}','{c}_m8','Saída','processo_area','{c}_ap2',2,5); SELECT fx.approd('{c}','{c}_ap_x','{c}_ap2',2,'{c}_m8'); -- atividade excluída sem devolver
SELECT fx.diario('{c}','{c}_d2','{c}_maq','{c}_ap1','{"excluido_em":"2026-12-02T12:00:00"}'); SELECT fx.mov('{c}','{c}_m9','Saída','processo_area','{c}_d2',2,5);
SELECT fx.dprod('{c}','{c}_dp_orfao','{c}_d2','{c}_ap1',2,'{c}_m9','{"movimentacao_estorno_id":"nao_existe","excluido_em":"2026-12-02T12:00:00"}'); -- estorno sem FK apontando para nada
SELECT fx.manut('{c}','{c}_mt'); SELECT fx.par('{c}','{c}_ma','Saída','processo_area','{c}_mt',1,5); SELECT fx.manutitem('{c}','{c}_mi_x','{c}_mt',1,'{c}_ma','{"movimentacao_estorno_id":"{c}_mae"}'); -- peça em vigor com estorno

-- caso: EST-003
-- espera: m_orfao m_dobro
SELECT fx.ins('MotivoSaidaEstoque', '{"id":"{c}_ms","cliente_id":"{c}","nome":"Uso","chave":"uso"}'); SELECT fx.frota('{c}');
SELECT fx.saida('{c}','{c}_s1'); SELECT fx.mov('{c}','{c}_m_ok','Saída','saida_estoque','{c}_s1',4,5); SELECT fx.saidaitem('{c}','{c}_si_ok','{c}_s1',4,5,'{c}_m_ok');
SELECT fx.par('{c}','{c}_m_par_ok','Saída','saida_estoque','{c}_s1',4,5); -- linha removida na edição: o par estornado fica sem linha e está certo
SELECT fx.mov('{c}','{c}_m_dep_ok','Saída','deposito','grupo',4,5); -- transferência não é documento com linha
SELECT fx.mov('{c}','{c}_m_orfao','Saída','processo_area','{c}_sumiu',4,5);
SELECT fx.apont('{c}','{c}_ap1'); SELECT fx.mov('{c}','{c}_m_dobro','Saída','processo_area','{c}_ap1',2,5); SELECT fx.approd('{c}','{c}_ap_1','{c}_ap1',2,'{c}_m_dobro');
SELECT fx.manut('{c}','{c}_mt'); SELECT fx.manutitem('{c}','{c}_mi','{c}_mt',2,'{c}_m_dobro');

-- caso: EST-004
-- espera: en_x it_x
-- entrada com desconto, acréscimo e frete; compra com despesa cobrada fora do documento (D-PROD-672)
SELECT fx.ins('EntradaEstoque','{"id":"{c}_e","cliente_id":"{c}","empresa_id":"{c}_e1","numero":"1","status":"CONFIRMADA","motivo":"ENTRADA","revisao":1,"data_entrada":"2026-12-01","desconto_geral_tipo":"VALOR","desconto_geral_informado":2,"valor_desconto_geral":2}');
SELECT fx.mov('{c}','{c}_m6','Entrada','entrada_estoque','{c}_e',10,5.2); SELECT fx.mov('{c}','{c}_m7','Entrada','entrada_estoque','{c}_e',10,5.5);
SELECT fx.ins('EstoqueLoteNota', jsonb_build_object('id','{c}_lt'||n,'cliente_id','{c}','empresa_id','{c}_e1','produto_id','{c}_e1_p','local_estoque_id','{c}_l','custo_unitario',5.5,'quantidade_entrada',10,'quantidade_disponivel',10)) FROM generate_series(1,2) n;
SELECT fx.ins('EntradaEstoqueItem', jsonb_build_object('id','{c}_en_'||x,'cliente_id','{c}','empresa_id','{c}_e1','entrada_id','{c}_e','ordem',n,'produto_id','{c}_e1_p','local_estoque_id','{c}_l','unidade','L','quantidade',10,'fator_kg',1,'quantidade_estoque',10,'custo_unitario',5,'custo_kg',5.2,'valor_total',50,'valor_desconto',4,'valor_acrescimo',1,'custo_despesas',5,'estoque_lote_nota_id','{c}_lt'||n,'movimentacao_estoque_id',m,'revisao_inicio',1)) FROM (VALUES ('ok',1,'{c}_m6'),('x',2,'{c}_m7')) v(x,n,m);
SELECT fx.op('{c}','{c}_op1','PAGAR','CONFIRMADO',50); SELECT fx.mov('{c}','{c}_m1','Entrada','operacao_financeira','{c}_op1',10,5.7); SELECT fx.opitem('{c}','{c}_it_ok','{c}_op1',10,5,'{c}_m1','{"valor_despesas_externas":7}');
SELECT fx.op('{c}','{c}_op2','PAGAR','CONFIRMADO',50); SELECT fx.mov('{c}','{c}_m2','Entrada','operacao_financeira','{c}_op2',10,5); SELECT fx.opitem('{c}','{c}_it_x','{c}_op2',10,5,'{c}_m2','{"valor_despesas_externas":7}');

-- caso: EST-004
-- espera: it_x si_x en_x
SELECT fx.ins('MotivoSaidaEstoque', '{"id":"{c}_ms","cliente_id":"{c}","nome":"Uso","chave":"uso"}');
SELECT fx.saida('{c}','{c}_s1'); SELECT fx.mov('{c}','{c}_m1','Saída','saida_estoque','{c}_s1',4,5); SELECT fx.saidaitem('{c}','{c}_si_ok','{c}_s1',4,5,'{c}_m1');
SELECT fx.saida('{c}','{c}_s2'); SELECT fx.mov('{c}','{c}_m2','Saída','saida_estoque','{c}_s2',4,5.01); SELECT fx.saidaitem('{c}','{c}_si_x','{c}_s2',4,5,'{c}_m2');
SELECT fx.mov('{c}','{c}_m3','Entrada','operacao_financeira','{c}_op1',10,4.8); SELECT fx.op('{c}','{c}_op1','PAGAR','CONFIRMADO',48,'{"valor_bruto":50,"valor_desconto":2}'); SELECT fx.opitem('{c}','{c}_it_ok','{c}_op1',10,5,'{c}_m3','{"valor_desconto_rateado":2,"valor_liquido":48}');
SELECT fx.mov('{c}','{c}_m4','Entrada','operacao_financeira','{c}_op2',10,5); SELECT fx.op('{c}','{c}_op2','PAGAR','CONFIRMADO',48,'{"valor_bruto":50,"valor_desconto":2}'); SELECT fx.opitem('{c}','{c}_it_x','{c}_op2',10,5,'{c}_m4','{"valor_desconto_rateado":2,"valor_liquido":48}');
SELECT fx.mov('{c}','{c}_m5','Saída','operacao_financeira','{c}_op3',10,3); SELECT fx.op('{c}','{c}_op3','RECEBER','CONFIRMADO',50); SELECT fx.opitem('{c}','{c}_it_venda_ok','{c}_op3',10,5,'{c}_m5'); -- venda: preço ≠ custo é normal
-- entrada manual com frete
SELECT fx.ins('EntradaEstoque','{"id":"{c}_e","cliente_id":"{c}","empresa_id":"{c}_e1","numero":"1","status":"CONFIRMADA","motivo":"ENTRADA","revisao":1,"data_entrada":"2026-12-01"}');
SELECT fx.mov('{c}','{c}_m6','Entrada','entrada_estoque','{c}_e',10,5.5); SELECT fx.mov('{c}','{c}_m7','Entrada','entrada_estoque','{c}_e',10,5);
SELECT fx.ins('EstoqueLoteNota', jsonb_build_object('id','{c}_lt'||n,'cliente_id','{c}','empresa_id','{c}_e1','produto_id','{c}_e1_p','local_estoque_id','{c}_l','custo_unitario',5.5,'quantidade_entrada',10,'quantidade_disponivel',10)) FROM generate_series(1,2) n;
SELECT fx.ins('EntradaEstoqueItem', jsonb_build_object('id','{c}_en_'||x,'cliente_id','{c}','empresa_id','{c}_e1','entrada_id','{c}_e','ordem',n,'produto_id','{c}_e1_p','local_estoque_id','{c}_l','unidade','L','quantidade',10,'fator_kg',1,'quantidade_estoque',10,'custo_unitario',5,'custo_kg',5.5,'valor_total',50,'custo_despesas',5,'estoque_lote_nota_id','{c}_lt'||n,'movimentacao_estoque_id',m,'revisao_inicio',1)) FROM (VALUES ('ok',1,'{c}_m6'),('x',2,'{c}_m7')) v(x,n,m);

-- caso: EST-005
-- espera: m_valor m_neg m_saldo
SELECT fx.mov('{c}','{c}_m_ok','Saída','saida_estoque','x',4,5);
SELECT fx.mov('{c}','{c}_m_arred_ok','Saída','saida_estoque','x',3000,1.3333,'{"valor_total":4000}'); -- 4000/3000 = 1,3333 (4 casas): dentro da tolerância
SELECT fx.mov('{c}','{c}_m_valor','Saída','saida_estoque','x',4,5,'{"valor_total":25}');
SELECT fx.mov('{c}','{c}_m_neg','Saída','saida_estoque','x',-4,5);
SELECT fx.mov('{c}','{c}_m_saldo','Entrada','entrada_estoque','x',4,5,'{"saldo_depois":100}');

-- caso: EST-006
-- espera: ev_est ev_canc ev_dup1 ev_dup2 m_solta ev_sumiu
SELECT fx.mov('{c}','{c}_m1','Saída','suplementacao','op1',30,2,'{"tipo_detalhado":"saida_suplementacao","createdAt":"2026-12-01T12:00:00"}'); SELECT fx.par('{c}','{c}_m2','Saída','suplementacao','op2',30,2); SELECT fx.par('{c}','{c}_m3','Saída','suplementacao','op3',30,2);
SELECT fx.mov('{c}','{c}_m4','Saída','suplementacao','op4',30,2,'{"tipo_detalhado":"saida_suplementacao","createdAt":"2026-12-01T12:00:00"}'); SELECT fx.mov('{c}','{c}_m5','Saída','suplementacao','op5',30,2,'{"tipo_detalhado":"saida_suplementacao","createdAt":"2026-12-01T12:00:00"}');
SELECT fx.mov('{c}','{c}_m_solta','Saída','suplementacao','op6',30,2,'{"tipo_detalhado":"saida_suplementacao","createdAt":"2026-12-01T12:00:00"}'); -- 1º pedido gravou, 2º nunca chegou
SELECT fx.mov('{c}','{c}_m_agora_ok','Saída','suplementacao','op7',30,2,'{"tipo_detalhado":"saida_suplementacao"}'); -- acabou de sair: ainda pode chegar
SELECT fx.ins('SuplementacaoEvento', jsonb_build_object('id','{c}_'||i,'cliente_id','{c}','empresa_id','{c}_e1','dados',d::jsonb)) FROM (VALUES
 ('ev_ok','{"movimentacao_estoque_id":"{c}_m1"}'),('ev_canc_ok','{"movimentacao_estoque_id":"{c}_m2","situacao":"cancelado"}'),('ev_sem_mov_ok','{}'),
 ('ev_est','{"movimentacao_estoque_id":"{c}_m3"}'),('ev_canc','{"movimentacao_estoque_id":"{c}_m4","situacao":"cancelado"}'),
 ('ev_dup1','{"movimentacao_estoque_id":"{c}_m5"}'),('ev_dup2','{"movimentacao_estoque_id":"{c}_m5"}'),('ev_sumiu','{"movimentacao_estoque_id":"nada"}')) v(i,d);

-- caso: EST-007
-- espera: e1a e1b op1
SELECT fx.ins('EntradaEstoque', jsonb_build_object('id','{c}_'||i,'cliente_id','{c}','empresa_id','{c}_e1','numero',i,'status',s,'motivo','ENTRADA','revisao',1,'data_entrada','2026-12-01','fornecedor_id','{c}_e1_'||f,'documento_numero',d) || CASE s WHEN 'EXCLUIDA' THEN '{"excluida_em":"2026-12-02T12:00:00","excluida_de":"CONFIRMADA"}'::jsonb ELSE '{}'::jsonb END)
  FROM (VALUES ('e1a','CONFIRMADA','f','NF 10'),('e1b','CONFIRMADA','f','nf 10 '),('e_excl_ok','EXCLUIDA','f','NF 10'),('e_outro_ok','CONFIRMADA','f2','NF 10'),('e_ligada_ok','CONFIRMADA','f','NF 11'),('e_so_fin_ok','CONFIRMADA','f','NF 12'),('e_sem_prod_ok','CONFIRMADA','f','NF 13'),('e_sem_ok','CONFIRMADA','f',NULL)) v(i,s,f,d);
SELECT fx.op('{c}','{c}_op1','PAGAR','CONFIRMADO',50,'{"documento_referencia":"NF 10","documento_chave_ativa":"NF 10"}'); SELECT fx.opitem('{c}','{c}_it0','{c}_op1',10,5,NULL);
-- a compra ligada à entrada, a só financeira e a sem produto levam o mesmo número de propósito
SELECT fx.op('{c}','{c}_op_'||n||'_ok','PAGAR','CONFIRMADO',50,jsonb_build_object('documento_referencia','NF 1'||n,'documento_chave_ativa','NF 1'||n) || x::jsonb) FROM (VALUES (1,'{"efeito_estoque":"VINCULADO"}'),(2,'{"efeito_estoque":"NENHUM"}'),(3,'{"conteudo":"SEM_PRODUTOS","data_operacional":null}')) v(n,x);
SELECT fx.opitem('{c}','{c}_it'||n,'{c}_op_'||n||'_ok',10,5,NULL) FROM generate_series(1,2) n;

-- caso: EST-008
-- espera: e_x
SELECT fx.ins('EntradaEstoque', jsonb_build_object('id','{c}_'||i,'cliente_id','{c}','empresa_id','{c}_e1','numero',i,'status','CONFIRMADA','motivo','ENTRADA','revisao',2,'data_entrada','2026-12-01')) FROM (VALUES ('e_ok'),('e_sem_ok'),('e_x')) v(i);
SELECT fx.mov('{c}','{c}_m'||n,'Entrada','entrada_estoque','x',10,5) FROM generate_series(1,5) n; SELECT fx.mov('{c}','{c}_me','Saída','entrada_estoque','x',10,5);
SELECT fx.ins('EstoqueLoteNota', jsonb_build_object('id','{c}_lt'||n,'cliente_id','{c}','empresa_id','{c}_e1','produto_id','{c}_e1_p','local_estoque_id','{c}_l','custo_unitario',5,'quantidade_entrada',10,'quantidade_disponivel',10)) FROM generate_series(1,5) n;
SELECT fx.ins('EntradaEstoqueItem', jsonb_build_object('id','{c}_ei'||n,'cliente_id','{c}','empresa_id','{c}_e1','entrada_id','{c}_'||e,'ordem',o,'produto_id','{c}_e1_p','local_estoque_id','{c}_l','unidade','L','quantidade',10,'fator_kg',1,'quantidade_estoque',10,'custo_unitario',5,'custo_kg',5,'valor_total',50,'custo_despesas',d,'estoque_lote_nota_id','{c}_lt'||n,'movimentacao_estoque_id','{c}_m'||n,'revisao_inicio',1) || x::jsonb)
  FROM (VALUES (1,'e_ok',1,3.33,'{}'),(2,'e_ok',2,6.67,'{}'),(3,'e_ok',3,9,'{"revisao_fim":1,"movimentacao_estorno_id":"{c}_me"}'),(4,'e_sem_ok',1,NULL,'{}'),(5,'e_x',1,9.99,'{}')) v(n,e,o,d,x);
SELECT fx.ins('EntradaEstoqueDespesa', jsonb_build_object('id','{c}_ed'||n,'cliente_id','{c}','empresa_id','{c}_e1','entrada_id','{c}_'||e,'ordem',1,'tipo','FRETE','valor',10,'criterio','VALOR')) FROM (VALUES (1,'e_ok'),(2,'e_x')) v(n,e);

-- caso: FIN-001
-- espera: op_soma op_num op_sem
SELECT fx.op('{c}','{c}_op_ok','PAGAR','CONFIRMADO',100); SELECT fx.tit('{c}','{c}_t1','{c}_op_ok',1,3,33.33); SELECT fx.tit('{c}','{c}_t2','{c}_op_ok',2,3,33.33); SELECT fx.tit('{c}','{c}_t3','{c}_op_ok',3,3,33.34);
SELECT fx.op('{c}','{c}_op_rasc_ok','PAGAR','RASCUNHO',100);
SELECT fx.op('{c}','{c}_op_soma','PAGAR','CONFIRMADO',100); SELECT fx.tit('{c}','{c}_t4','{c}_op_soma',1,2,50); SELECT fx.tit('{c}','{c}_t5','{c}_op_soma',2,2,49.99);
SELECT fx.op('{c}','{c}_op_num','PAGAR','CONFIRMADO',100); SELECT fx.tit('{c}','{c}_t6','{c}_op_num',1,3,50); SELECT fx.tit('{c}','{c}_t7','{c}_op_num',3,3,50);
SELECT fx.op('{c}','{c}_op_sem','PAGAR','CONFIRMADO',100);

-- caso: FIN-002
-- espera: op_geral op_item op_duas op_nada op_alheio
SELECT fx.nat('{c}'); SELECT fx.mov('{c}','{c}_m'||n,'Entrada','operacao_financeira','x',10,5) FROM generate_series(1,6) n;
SELECT fx.op('{c}','{c}_op_ok','PAGAR','CONFIRMADO',50); SELECT fx.rat('{c}','{c}_op_ok',1,20); SELECT fx.rat('{c}','{c}_op_ok',2,30);
SELECT fx.op('{c}','{c}_op_item_ok','PAGAR','CONFIRMADO',50,'{"rateio_escopo":"POR_ITEM"}'); SELECT fx.opitem('{c}','{c}_i1','{c}_op_item_ok',10,5,'{c}_m1'); SELECT fx.ratitem('{c}','{c}_op_item_ok','{c}_i1',1,25); SELECT fx.ratitem('{c}','{c}_op_item_ok','{c}_i1',2,25);
SELECT fx.op('{c}','{c}_op_geral','PAGAR','CONFIRMADO',50); SELECT fx.rat('{c}','{c}_op_geral',1,49);
SELECT fx.op('{c}','{c}_op_nada','PAGAR','CONFIRMADO',50);
SELECT fx.op('{c}','{c}_op_item','PAGAR','CONFIRMADO',50,'{"rateio_escopo":"POR_ITEM"}'); SELECT fx.opitem('{c}','{c}_i2','{c}_op_item',10,5,'{c}_m2'); SELECT fx.ratitem('{c}','{c}_op_item','{c}_i2',1,40);
SELECT fx.op('{c}','{c}_op_duas','PAGAR','CONFIRMADO',50,'{"rateio_escopo":"POR_ITEM"}'); SELECT fx.opitem('{c}','{c}_i3','{c}_op_duas',10,5,'{c}_m3'); SELECT fx.ratitem('{c}','{c}_op_duas','{c}_i3',1,50); SELECT fx.rat('{c}','{c}_op_duas',1,50);
SELECT fx.op('{c}','{c}_op_alheio','PAGAR','CONFIRMADO',50); SELECT fx.rat('{c}','{c}_op_alheio',1,50); SELECT fx.ratitem('{c}','{c}_op_alheio','{c}_i2',3,5);

-- caso: FIN-003
-- espera: op_liq op_desc op_sem
SELECT fx.mov('{c}','{c}_m'||n,'Entrada','operacao_financeira','x',10,5) FROM generate_series(1,6) n;
SELECT fx.op('{c}','{c}_op_ok','PAGAR','CONFIRMADO',48,'{"valor_bruto":50,"valor_desconto":2}'); SELECT fx.opitem('{c}','{c}_i1','{c}_op_ok',10,5,'{c}_m1','{"valor_desconto_rateado":2,"valor_liquido":48}');
SELECT fx.op('{c}','{c}_op_simples_ok','PAGAR','CONFIRMADO',70,'{"conteudo":"SEM_PRODUTOS","data_operacional":null}');
SELECT fx.op('{c}','{c}_op_liq','PAGAR','CONFIRMADO',60); SELECT fx.opitem('{c}','{c}_i2','{c}_op_liq',10,5,'{c}_m2');
SELECT fx.op('{c}','{c}_op_desc','PAGAR','CONFIRMADO',50); SELECT fx.opitem('{c}','{c}_i3','{c}_op_desc',10,5,'{c}_m3','{"valor_desconto_rateado":2,"valor_acrescimo_rateado":2}');
SELECT fx.op('{c}','{c}_op_sem','PAGAR','CONFIRMADO',60);

-- caso: FIN-004
-- espera: i_total i_casas
SELECT fx.op('{c}','{c}_op','PAGAR','CONFIRMADO',50);
SELECT fx.opitem('{c}','{c}_i_ok','{c}_op',3,3.333333,NULL,'{"valor_total":10,"valor_liquido":10}');
SELECT fx.opitem('{c}','{c}_i_total','{c}_op',10,5,NULL,'{"ordem":2,"valor_total":51,"valor_liquido":51}');
SELECT fx.opitem('{c}','{c}_i_casas','{c}_op',3,3.333333,NULL,'{"ordem":3,"valor_total":10,"valor_desconto_rateado":0.0001,"valor_liquido":9.9999}');

-- caso: FIN-005
-- espera: t_falta t_sobra t_maior
SELECT fx.op('{c}','{c}_op','PAGAR','CONFIRMADO',500);
SELECT fx.tit('{c}','{c}_t_ok','{c}_op',1,5,100,'{"status":"PARCIAL","valor_liquidado":40}'); SELECT fx.liq('{c}','{c}_l1','{c}_t_ok',40); SELECT fx.liq('{c}','{c}_l2','{c}_t_ok',30,true);
SELECT fx.tit('{c}','{c}_t_aberto_ok','{c}_op',2,5,100);
SELECT fx.tit('{c}','{c}_t_falta','{c}_op',3,5,100,'{"status":"QUITADO","valor_liquidado":100}'); SELECT fx.liq('{c}','{c}_l3','{c}_t_falta',100,true); -- estornada, mas segue quitado
SELECT fx.tit('{c}','{c}_t_sobra','{c}_op',4,5,100); SELECT fx.liq('{c}','{c}_l4','{c}_t_sobra',25); -- baixa que não entrou no título
SELECT fx.tit('{c}','{c}_t_maior','{c}_op',5,5,100,'{"status":"QUITADO","valor_liquidado":100}'); SELECT fx.liq('{c}','{c}_l5','{c}_t_maior',100); SELECT fx.liq('{c}','{c}_l6','{c}_t_maior',100); -- pago duas vezes

-- caso: FIN-006
-- espera: t_canc t_prev t_dir t_baixa
SELECT fx.op('{c}','{c}_op1','PAGAR','CONFIRMADO',50); SELECT fx.tit('{c}','{c}_t_ok','{c}_op1',1,1,50);
SELECT fx.op('{c}','{c}_op2','PAGAR','CANCELADO',50); SELECT fx.tit('{c}','{c}_t_canc_ok','{c}_op2',1,1,50,'{"status":"CANCELADO"}');
SELECT fx.op('{c}','{c}_op3','PAGAR','CANCELADO',50); SELECT fx.tit('{c}','{c}_t_canc','{c}_op3',1,1,50);
SELECT fx.op('{c}','{c}_op4','PAGAR','CONFIRMADO',50); SELECT fx.tit('{c}','{c}_t_prev','{c}_op4',1,1,50,'{"status":"PREVISTO"}');
SELECT fx.op('{c}','{c}_op5','PAGAR','CONFIRMADO',50); SELECT fx.tit('{c}','{c}_t_dir','{c}_op5',1,1,50,'{"direcao":"RECEBER"}');
SELECT fx.op('{c}','{c}_op6','PAGAR','CANCELADO',50); SELECT fx.tit('{c}','{c}_t_baixa','{c}_op6',1,1,50,'{"status":"CANCELADO"}'); SELECT fx.liq('{c}','{c}_l1','{c}_t_baixa',50);

-- caso: FIN-007
-- espera: i_sem i_lote i_rasc i_lig i_nenhum
SELECT fx.mov('{c}','{c}_m'||n,'Entrada','operacao_financeira','x',10,5) FROM generate_series(1,6) n;
SELECT fx.ins('EstoqueLoteNota', '{"id":"{c}_lt","cliente_id":"{c}","empresa_id":"{c}_e1","produto_id":"{c}_e1_p","local_estoque_id":"{c}_l","custo_unitario":5,"quantidade_entrada":10,"quantidade_disponivel":10}');
SELECT fx.op('{c}','{c}_op1','PAGAR','CONFIRMADO',50); SELECT fx.opitem('{c}','{c}_i_ok','{c}_op1',10,5,'{c}_m1','{"estoque_lote_nota_id":"{c}_lt"}');
SELECT fx.op('{c}','{c}_op2','PAGAR','RASCUNHO',50); SELECT fx.opitem('{c}','{c}_i_rasc_ok','{c}_op2',10,5,NULL);
SELECT fx.op('{c}','{c}_op3','PAGAR','CONFIRMADO',50); SELECT fx.opitem('{c}','{c}_i_sem','{c}_op3',10,5,NULL);
SELECT fx.op('{c}','{c}_op4','PAGAR','CONFIRMADO',50); SELECT fx.opitem('{c}','{c}_i_lote','{c}_op4',10,5,'{c}_m2');
SELECT fx.op('{c}','{c}_op5','PAGAR','RASCUNHO',50); SELECT fx.opitem('{c}','{c}_i_rasc','{c}_op5',10,5,'{c}_m3');
SELECT fx.op('{c}','{c}_op6','RECEBER','CONFIRMADO',50); SELECT fx.opitem('{c}','{c}_i_venda_ok','{c}_op6',10,5,'{c}_m4');
-- ligado a um documento do Estoque ou só no financeiro: sem movimento está certo; com movimento, baixou duas vezes
SELECT fx.op('{c}','{c}_op7','PAGAR','CONFIRMADO',50,'{"efeito_estoque":"VINCULADO"}'); SELECT fx.opitem('{c}','{c}_i_lig_ok','{c}_op7',10,5,NULL); SELECT fx.opitem('{c}','{c}_i_lig','{c}_op7',10,5,'{c}_m5','{"ordem":2}');
SELECT fx.op('{c}','{c}_op8','PAGAR','CONFIRMADO',50,'{"efeito_estoque":"NENHUM"}'); SELECT fx.opitem('{c}','{c}_i_nenhum_ok','{c}_op8',10,5,NULL); SELECT fx.opitem('{c}','{c}_i_nenhum','{c}_op8',10,5,'{c}_m6','{"ordem":2}');

-- caso: FIN-008
-- espera: c_sumiu c_excl c_subst c_dup1 c_dup2
SELECT fx.op('{c}','{c}_op'||n,'PAGAR','CONFIRMADO',50) FROM generate_series(1,4) n;
SELECT fx.op('{c}','{c}_op5','PAGAR','CANCELADO',50); SELECT fx.op('{c}','{c}_op6','PAGAR','CANCELADO',50,'{"retificado_em":"2026-12-02T12:00:00"}'); SELECT fx.op('{c}','{c}_op7','PAGAR','CANCELADO',50);
SELECT fx.entrada('{c}','{c}_c_ok','{"operacao_financeira_id":"{c}_op1"}'); SELECT fx.entrada('{c}','{c}_c_sem_ok');
SELECT fx.entrada('{c}','{c}_c_excl_ok','{"operacao_financeira_id":"{c}_op5","excluido_em":"2026-12-02T12:00:00"}'); SELECT fx.entrada('{c}','{c}_c_canc_ok','{"operacao_financeira_id":"{c}_op7"}'); -- conta cancelada pelo usuário: permitido
SELECT fx.entrada('{c}','{c}_c_sumiu','{"operacao_financeira_id":"nada"}'); SELECT fx.entrada('{c}','{c}_c_excl','{"operacao_financeira_id":"{c}_op2","excluido_em":"2026-12-02T12:00:00"}');
SELECT fx.entrada('{c}','{c}_c_subst','{"operacao_financeira_id":"{c}_op6"}'); SELECT fx.entrada('{c}','{c}_c_dup1','{"operacao_financeira_id":"{c}_op3"}'); SELECT fx.entrada('{c}','{c}_c_dup2','{"operacao_financeira_id":"{c}_op3"}');

-- caso: FIN-009
-- espera: op2
SELECT fx.op('{c}','{c}_op1','PAGAR','CONFIRMADO',50,'{"createdAt":"2026-12-01T12:00:00"}'); SELECT fx.op('{c}','{c}_op2','PAGAR','CONFIRMADO',50,'{"createdAt":"2026-12-01T12:00:40"}');
SELECT fx.op('{c}','{c}_op3_ok','PAGAR','CONFIRMADO',50,'{"createdAt":"2026-12-01T15:00:00"}'); SELECT fx.op('{c}','{c}_op4_ok','PAGAR','CONFIRMADO',51,'{"createdAt":"2026-12-01T12:00:30"}');
SELECT fx.op('{c}','{c}_op5_ok','PAGAR','CONFIRMADO',50,'{"createdAt":"2026-12-01T12:00:50","documento_referencia":"9","documento_chave_ativa":"9"}');

-- caso: FIN-010
-- espera: op_desp op_desc
SELECT fx.mov('{c}','{c}_m'||n,'Entrada','operacao_financeira','x',10,5) FROM generate_series(1,3) n;
SELECT fx.op('{c}','{c}_op_antiga_ok','PAGAR','CONFIRMADO',48,'{"valor_bruto":50,"valor_desconto":2,"conteudo":"SEM_PRODUTOS","data_operacional":null}');
SELECT fx.op('{c}','{c}_op_ok','PAGAR','CONFIRMADO',56,'{"valor_bruto":50,"valor_desconto":4,"valor_acrescimo":10,"valor_desconto_geral":3,"valor_acrescimo_geral":0,"valor_despesas_documento":10,"valor_despesas_externas":7}');
SELECT fx.opitem('{c}','{c}_i1','{c}_op_ok',10,5,'{c}_m1','{"valor_desconto_rateado":4,"valor_acrescimo_rateado":10,"valor_liquido":56,"valor_desconto_item":1,"valor_despesas_documento":10,"valor_despesas_externas":7}');
SELECT fx.ins('OperacaoFinanceiraDespesa', jsonb_build_object('id','{c}_d'||n,'cliente_id','{c}','empresa_id','{c}_e1','operacao_id','{c}_'||o,'ordem',n,'tipo','FRETE','valor',v,'criterio','VALOR','cobranca',c)) FROM (VALUES (1,'op_ok',10,'NESTE_DOCUMENTO'),(2,'op_ok',7,'FORA_DO_DOCUMENTO')) x(n,o,v,c);
SELECT fx.op('{c}','{c}_op_desp','PAGAR','CONFIRMADO',50,'{"valor_despesas_externas":7}'); SELECT fx.opitem('{c}','{c}_i2','{c}_op_desp',10,5,'{c}_m2','{"valor_despesas_externas":7}'); -- lista de despesas sumiu
SELECT fx.op('{c}','{c}_op_desc','PAGAR','CONFIRMADO',48,'{"valor_bruto":50,"valor_desconto":2,"valor_desconto_geral":1}'); SELECT fx.opitem('{c}','{c}_i3','{c}_op_desc',10,5,'{c}_m3','{"valor_desconto_rateado":2,"valor_liquido":48}');

-- caso: MAQ-001
-- espera: mt_volta ab_volta ab_depois_dos_dias mt_dias_volta
SELECT fx.frota('{c}');
SELECT fx.mov('{c}','{c}_m'||n,'Saída','abastecimento_patrimonio','x',4,5) FROM generate_series(1,6) n;
SELECT fx.abast('{c}','{c}_ab_ok',4,5,'{c}_m1',110,'{"data_operacional":"2026-12-01"}'); SELECT fx.abast('{c}','{c}_ab_dia_ok',4,5,'{c}_m2',109,'{"data_operacional":"2026-12-01"}'); -- mesmo dia, ordem desconhecida: não acusa
SELECT fx.apont('{c}','{c}_ap1','{"data":"2026-12-03"}'); SELECT fx.ins('ApontamentoAtividadeMaquina','{"id":"{c}_am_ok","cliente_id":"{c}","empresa_id":"{c}_e1","apontamento_atividade_id":"{c}_ap1","ordem":1,"bem_id":"{c}_bem","medidor_tipo":"HORIMETRO","medidor_unidade":"h","leitura_inicial":110,"leitura_final":120,"uso":10}');
SELECT fx.manut('{c}','{c}_mt_volta','{"data":"2026-12-04","leitura":115,"medidor_tipo":"HORIMETRO","medidor_unidade":"h"}');
SELECT fx.manut('{c}','{c}_mt_ok','{"data":"2026-12-04","leitura":121,"medidor_tipo":"HORIMETRO","medidor_unidade":"h"}');
SELECT fx.abast('{c}','{c}_ab_volta',4,5,'{c}_m3',119,'{"data_operacional":"2026-12-05"}');
-- manutenção de vários dias: a leitura vale no começo para trás e na conclusão para a frente; o que foi lançado no meio dela não é acusado
SELECT fx.abast('{c}','{c}_ab_no_meio_maior_ok',4,5,'{c}_m4',210,'{"data_operacional":"2026-12-12"}');
SELECT fx.manut('{c}','{c}_mt_dias_ok','{"data":"2026-12-10","data_conclusao":"2026-12-14","situacao":"CONCLUIDA","leitura":200,"medidor_tipo":"HORIMETRO","medidor_unidade":"h"}');
SELECT fx.manut('{c}','{c}_mt_dias2_ok','{"data":"2026-12-20","data_conclusao":"2026-12-24","situacao":"CONCLUIDA","leitura":300,"medidor_tipo":"HORIMETRO","medidor_unidade":"h"}');
SELECT fx.abast('{c}','{c}_ab_no_meio_menor_ok',4,5,'{c}_m5',290,'{"data_operacional":"2026-12-22"}');
SELECT fx.abast('{c}','{c}_ab_depois_dos_dias',4,5,'{c}_m6',295,'{"data_operacional":"2026-12-25"}');
SELECT fx.manut('{c}','{c}_mt_dias_volta','{"data":"2026-12-28","data_conclusao":"2026-12-30","situacao":"CONCLUIDA","leitura":299,"medidor_tipo":"HORIMETRO","medidor_unidade":"h"}');
SELECT fx.manut('{c}','{c}_mt_excl_ok','{"data":"2026-12-06","leitura":1,"medidor_tipo":"HORIMETRO","medidor_unidade":"h","excluido_em":"2026-12-07T12:00:00"}');

-- caso: MAQ-002
-- espera: ab_dobro
SELECT fx.frota('{c}'); SELECT fx.mov('{c}','{c}_m'||n,'Saída','abastecimento_patrimonio','x',40,5) FROM generate_series(1,2) n;
SELECT fx.abast('{c}','{c}_ab_dobro',40,5,'{c}_m1'); SELECT fx.abast('{c}','{c}_ab_ok',30,5,'{c}_m2');
SELECT fx.apont('{c}','{c}_ap1'); SELECT fx.maqserv('{c}','{c}_mq','{c}_ap1'); SELECT fx.diario('{c}','{c}_d1','{c}_mq','{c}_ap1','{"tipo":"abastecimento","litros":40}'); SELECT fx.diario('{c}','{c}_d2','{c}_mq','{c}_ap1','{"tipo":"abastecimento","litros":31}');

-- caso: PEC-001
-- espera: ev_perde ev_troca
SELECT fx.entrada('{c}','{c}_o1'); SELECT fx.entrada('{c}','{c}_o2'); SELECT fx.pos('{c}','{c}_p1'); SELECT fx.pos('{c}','{c}_p2');
SELECT fx.evt('{c}','{c}_ev_ok','TRANSFERENCIA'); SELECT fx.part('{c}','{c}_a1','{c}_ev_ok','{c}_p1','{c}_o1',-10); SELECT fx.part('{c}','{c}_a2','{c}_ev_ok','{c}_p2','{c}_o1',10);
SELECT fx.evt('{c}','{c}_ev_morte_ok','MORTE'); SELECT fx.part('{c}','{c}_a3','{c}_ev_morte_ok','{c}_p1','{c}_o1',-1);
SELECT fx.evt('{c}','{c}_ev_canc_ok','TRANSFERENCIA','{"situacao":"cancelado","cancelado_em":"2026-12-02T12:00:00"}'); SELECT fx.part('{c}','{c}_a4','{c}_ev_canc_ok','{c}_p1','{c}_o1',-3,'{"ativa":false}');
SELECT fx.evt('{c}','{c}_ev_perde','TRANSFERENCIA'); SELECT fx.part('{c}','{c}_a5','{c}_ev_perde','{c}_p1','{c}_o1',-10); SELECT fx.part('{c}','{c}_a6','{c}_ev_perde','{c}_p2','{c}_o1',9);
SELECT fx.evt('{c}','{c}_ev_troca','MUDANCA_CATEGORIA'); SELECT fx.part('{c}','{c}_a7','{c}_ev_troca','{c}_p1','{c}_o1',-5); SELECT fx.part('{c}','{c}_a8','{c}_ev_troca','{c}_p2','{c}_o2',5);

-- caso: PEC-002
-- espera: b_matriz b_morte b_peso b_data
SELECT fx.entrada('{c}','{c}_o1'); SELECT fx.pos('{c}','{c}_p1'); SELECT fx.pos('{c}','{c}_p2');
SELECT fx.evt('{c}','{c}_nasc','NASCIMENTO'); SELECT fx.entrada('{c}','{c}_onasc','{"tipo":"NASCIMENTO","nascimento_evento_id":"{c}_nasc"}');
SELECT fx.part('{c}','{c}_b_ok','{c}_nasc','{c}_p2','{c}_onasc',4); SELECT fx.part('{c}','{c}_b_matriz','{c}_nasc','{c}_p1','{c}_o1',-4);
SELECT fx.evt('{c}','{c}_mor','MORTE'); SELECT fx.part('{c}','{c}_b_morte_ok','{c}_mor','{c}_p1','{c}_o1',-1); SELECT fx.part('{c}','{c}_b_morte','{c}_mor','{c}_p2','{c}_o1',1);
SELECT fx.evt('{c}','{c}_pes','PESAGEM'); SELECT fx.part('{c}','{c}_b_peso','{c}_pes','{c}_p1','{c}_o1',1);
SELECT fx.evt('{c}','{c}_ent','ENTRADA'); SELECT fx.part('{c}','{c}_b_data','{c}_ent','{c}_p1','{c}_o1',10,'{"data_operacional":"2026-12-03"}');

-- caso: PEC-003
-- espera: ev_canc ev_canc_peso ev_morto
SELECT fx.entrada('{c}','{c}_o1'); SELECT fx.pos('{c}','{c}_p1');
SELECT fx.evt('{c}','{c}_ev_ok','MORTE'); SELECT fx.part('{c}','{c}_c1','{c}_ev_ok','{c}_p1','{c}_o1',-1);
SELECT fx.evt('{c}','{c}_ev_canc_ok','MORTE','{"situacao":"cancelado","cancelado_em":"2026-12-02T12:00:00"}'); SELECT fx.part('{c}','{c}_c2','{c}_ev_canc_ok','{c}_p1','{c}_o1',-1,'{"ativa":false}');
SELECT fx.evt('{c}','{c}_ev_ab_ok','SALDO_ABERTURA'); SELECT fx.part('{c}','{c}_c3','{c}_ev_ab_ok','{c}_p1','{c}_o1',5,'{"ativa":false}');
SELECT fx.evt('{c}','{c}_ev_canc','MORTE','{"situacao":"cancelado","cancelado_em":"2026-12-02T12:00:00"}'); SELECT fx.part('{c}','{c}_c4','{c}_ev_canc','{c}_p1','{c}_o1',-1);
SELECT fx.evt('{c}','{c}_ev_canc_peso','PESAGEM','{"situacao":"cancelado","cancelado_em":"2026-12-02T12:00:00"}'); SELECT fx.ins('PesoRebanho','{"id":"{c}_w1","cliente_id":"{c}","empresa_id":"{c}_e1","evento_id":"{c}_ev_canc_peso","posicao_id":"{c}_p1","data_operacional":"2026-12-01","peso_medio_kg":300}');
SELECT fx.evt('{c}','{c}_ev_morto','MORTE'); SELECT fx.part('{c}','{c}_c5','{c}_ev_morto','{c}_p1','{c}_o1',-1,'{"ativa":false}');

-- caso: PEC-004
-- espera: p_area p_lote
SELECT fx.ins('LoteOperacional','{"id":"{c}_lo2","cliente_id":"{c}","empresa_id":"{c}_e2","nome":"L","nome_normalizado":"l"}');
SELECT fx.pos('{c}','{c}_p_ok'); SELECT fx.pos('{c}','{c}_p_area','{"area_id":"{c}_e2_a"}'); SELECT fx.pos('{c}','{c}_p_lote','{"lote_operacional_id":"{c}_lo2"}');

-- caso: PEC-005
-- espera: ev_sumiu ev_outro mv_orfa mv_canc
SELECT fx.ins('MovimentacaoMapa', jsonb_build_object('id','{c}_'||i,'cliente_id','{c}','empresa_id','{c}_e1','dados',d::jsonb)) FROM (VALUES ('mv1','{"efeito_servidor":{"evento_id":"{c}_ev_ok"}}'),('mv_antiga_ok','{}'),('mv_orfa','{"efeito_servidor":{"evento_id":"nada"}}'),('mv_canc','{"efeito_servidor":{"evento_id":"{c}_ev_canc"}}')) v(i,d);
SELECT fx.evt('{c}','{c}_ev_ok','MORTE','{"movimentacao_id":"{c}_mv1"}'); SELECT fx.evt('{c}','{c}_ev_ent_ok','ENTRADA');
SELECT fx.evt('{c}','{c}_ev_sumiu','MORTE','{"movimentacao_id":"nada"}'); SELECT fx.evt('{c}','{c}_ev_outro','MORTE','{"movimentacao_id":"{c}_mv1"}');
SELECT fx.evt('{c}','{c}_ev_canc','MORTE','{"movimentacao_id":"{c}_mv_canc","situacao":"cancelado","cancelado_em":"2026-12-02T12:00:00"}');

-- caso: PEC-006
-- espera: o_dif o_excl
SELECT fx.pos('{c}','{c}_p1');
SELECT fx.entrada('{c}','{c}_o_ok'); SELECT fx.linhaent('{c}','{c}_o_ok',0,30); SELECT fx.linhaent('{c}','{c}_o_ok',1,20); SELECT fx.evt('{c}','{c}_e1x','ENTRADA','{"dados":{"lote_id":"{c}_o_ok"}}'); SELECT fx.part('{c}','{c}_d1','{c}_e1x','{c}_p1','{c}_o_ok',50);
SELECT fx.evt('{c}','{c}_mor','MORTE'); SELECT fx.part('{c}','{c}_d2','{c}_mor','{c}_p1','{c}_o_ok',-2);
SELECT fx.entrada('{c}','{c}_o_antiga_ok'); SELECT fx.linhaent('{c}','{c}_o_antiga_ok',0,30); SELECT fx.evt('{c}','{c}_ab','SALDO_ABERTURA'); SELECT fx.part('{c}','{c}_d3','{c}_ab','{c}_p1','{c}_o_antiga_ok',25);
SELECT fx.entrada('{c}','{c}_o_dif'); SELECT fx.linhaent('{c}','{c}_o_dif',0,30); SELECT fx.evt('{c}','{c}_e2x','ENTRADA','{"dados":{"lote_id":"{c}_o_dif"}}'); SELECT fx.part('{c}','{c}_d4','{c}_e2x','{c}_p1','{c}_o_dif',29);
SELECT fx.entrada('{c}','{c}_o_excl','{"excluido_em":"2026-12-02T12:00:00"}'); SELECT fx.linhaent('{c}','{c}_o_excl',0,5); SELECT fx.part('{c}','{c}_d5','{c}_ab','{c}_p1','{c}_o_excl',5);

-- caso: TRV-001
-- espera: s_x ev_x ma_x
SELECT fx.ins('Setor','{"id":"{c}_s_x","cliente_id":"{c}","empresa_id":"nao_existe","numero_setor":"9","nome":"S"}');
SELECT fx.ins('EventoSanitario','{"id":"{c}_ev_ok","cliente_id":"{c}","empresa_id":"{c}_e1","dados":{}}'); SELECT fx.ins('EventoSanitario','{"id":"{c}_ev_x","cliente_id":"{c}","empresa_id":"Z","dados":{}}');
SELECT fx.ins('Marca', jsonb_build_object('id','{c}_ma_x','cliente_id','{c}','empresa_id', CASE '{c}' WHEN 'A' THEN 'B_e1' ELSE 'A_e1' END,'nome','M','numero_marca','1')); -- fazenda de outro cliente

-- caso: TRV-002
-- espera: c_forn ps_dep doc ps_cocho
SELECT fx.entrada('{c}','{c}_c_ok','{"fornecedor_id":"{c}_e1_f"}'); SELECT fx.entrada('{c}','{c}_c_forn','{"fornecedor_id":"sumiu"}'); SELECT fx.entrada('{c}','{c}_c_excl_ok','{"fornecedor_id":"sumiu","excluido_em":"2026-12-02T12:00:00"}');
SELECT fx.ins('PontoSuplementacao', jsonb_build_object('id','{c}_ps_dep','cliente_id','{c}','empresa_id','{c}_e1','nome_ponto','C','numero_ponto','1','local_estoque_id','sumiu')); SELECT fx.pos('{c}','{c}_p1');
SELECT fx.ins('AplicacaoMedicamento','{"id":"{c}_doc_ok","cliente_id":"{c}","empresa_id":"{c}_e1","dados":{"posicao_id":"{c}_p1"}}'); SELECT fx.ins('AplicacaoMedicamento','{"id":"{c}_doc","cliente_id":"{c}","empresa_id":"{c}_e1","dados":{"posicao_id":"sumiu"}}');
-- o depósito do cocho é outro ponto; o documento de conhecimento que substitui um excluído guarda o id de propósito
SELECT fx.ins('PontoSuplementacao', jsonb_build_object('id','{c}_'||i,'cliente_id','{c}','empresa_id','{c}_e1','nome_ponto',i,'numero_ponto',i,'categoria_ponto',t,'deposito_origem_id',d)) FROM (VALUES ('ps_d_ok','DEPOSITO',NULL),('ps_c_ok','COCHO','{c}_ps_d_ok'),('ps_cocho','COCHO','{c}_l')) v(i,t,d);

-- caso: TRV-003
-- espera: ar_x op_x c_x od_x
SELECT fx.ins('AreaPastagem','{"id":"{c}_ar_x","cliente_id":"{c}","empresa_id":"{c}_e1","setor_id":"{c}_e2_s","setor_nome":"S","numero_area":"77","nome":"X","tamanho_hectares":1}');
SELECT fx.op('{c}','{c}_op_ok','PAGAR','CONFIRMADO',50); SELECT fx.op('{c}','{c}_op_x','PAGAR','CONFIRMADO',50,'{"parceiro_id":"{c}_e2_f"}'); SELECT fx.entrada('{c}','{c}_c_x','{"area_destino_id":"{c}_e2_a"}');
SELECT fx.ins('OperacaoFinanceiraDespesa', jsonb_build_object('id','{c}_'||i,'cliente_id','{c}','empresa_id','{c}_e1','operacao_id','{c}_op_ok','ordem',n,'tipo','FRETE','valor',1,'criterio','VALOR','cobranca','FORA_DO_DOCUMENTO','fornecedor_id',f)) FROM (VALUES ('od_ok',1,'{c}_e1_f'),('od_x',2,'{c}_e2_f')) v(i,n,f);

-- caso: TRV-004
-- espera: id_presa id_semresp
SELECT fx.ins('OperacaoIdempotente', jsonb_build_object('id','{c}_'||i,'cliente_id','{c}','operation_key','k'||i,'tipo_operacao','t','fingerprint',i,'status',s,'response_json',r::jsonb,'createdAt',d)) FROM (VALUES
 ('id_ok','committed','{}','2026-12-01T12:00:00'),('id_presa','processing',NULL,'2026-12-01T12:00:00'),('id_semresp','committed',NULL,'2026-12-01T12:00:00'),('id_desf_ok','desfeito',NULL,'2026-12-01T12:00:00'),('id_agora_ok','processing',NULL,(now() at time zone 'UTC')::text)) v(i,s,r,d);

-- caso: TRV-005
-- espera: g_ev_x g_hist_x g_x
SELECT fx.pos('{c}','{c}_p1'); SELECT fx.evt('{c}','{c}_ev','MORTE');
SELECT fx.ins('registro_global', jsonb_build_object('id','{c}_'||i,'cliente_id','{c}','id_global',n,'entidade',e,'registro_id','{c}_'||r,'request_id','r')) FROM (VALUES ('g_ok',1,'EventoRebanho','ev'),('g_excl_ok',2,'MovimentacaoMapa','apagada'),('g_x',3,'MovimentacaoMapa','sumiu'),('g_ev_ok',4,'EventoRebanho','ev_apagado'),('g_ev_x',5,'EventoRebanho','ev_sumiu'),('g_rasc_ok',6,'OperacaoFinanceira','rascunho'),('g_hist_ok',7,'HistoricoLancamentoTarefa','hist'),('g_hist_x',8,'HistoricoLancamentoTarefa','hist_so')) v(i,n,e,r);
SELECT fx.ins('AuditLog','{"id":"{c}_al","cliente_id":"{c}","acao":"delete","entidade":"MovimentacaoMapa","entidade_id":"{c}_apagada","request_id":"r"}');
SELECT fx.ins('AuditLog','{"id":"{c}_al4","cliente_id":"{c}","acao":"create","entidade":"HistoricoLancamentoTarefa","entidade_id":"{c}_hist","dados_novos":{"tarefa_id":"{c}_tarefa"},"request_id":"r"}');
SELECT fx.ins('AuditLog','{"id":"{c}_al5","cliente_id":"{c}","acao":"delete","entidade":"LancamentoTarefa","entidade_id":"{c}_tarefa","request_id":"r"}');
SELECT fx.ins('AuditLog','{"id":"{c}_al6","cliente_id":"{c}","acao":"create","entidade":"HistoricoLancamentoTarefa","entidade_id":"{c}_hist_so","dados_novos":{"tarefa_id":"{c}_tarefa_viva"},"request_id":"r"}');
SELECT fx.ins('AuditLog','{"id":"{c}_al3","cliente_id":"{c}","acao":"operacao_financeira.descartar","entidade":"OperacaoFinanceira","entidade_id":"{c}_rascunho","request_id":"r"}');
SELECT fx.ins('AuditLog','{"id":"{c}_al2","cliente_id":"{c}","acao":"exclusao_definitiva","entidade":"MovimentacaoMapa","entidade_id":"{c}_apagada2","dados_anteriores":{"evento_id":"{c}_ev_apagado"},"request_id":"r"}');

-- caso: TRV-006
-- espera: ev_sem
SELECT fx.ins('registro_global','{"id":"{c}_g","cliente_id":"{c}","id_global":1,"entidade":"EventoRebanho","registro_id":"{c}_ev_ok","request_id":"r","createdAt":"2026-12-01T12:00:00"}');
SELECT fx.ins('AuditLog', jsonb_build_object('id','{c}_'||i||a,'cliente_id','{c}','acao',a,'entidade',e,'entidade_id','{c}_'||i,'request_id','r','createdAt',d)) FROM (VALUES ('ev_antigo_ok','create','EventoRebanho','2026-11-01T12:00:00'),('ev_ok','create','EventoRebanho','2026-12-02T12:00:00'),('ev_sem','create','EventoRebanho','2026-12-02T12:00:00'),('setor_ok','create','Setor','2026-12-02T12:00:00'),('ev_sem','update','EventoRebanho','2026-12-03T12:00:00')) v(i,a,e,d);

-- caso: TRV-007
-- espera: r2
SELECT fx.ins('OperacaoIdempotente', jsonb_build_object('id','{c}_'||i,'cliente_id','{c}','operation_key','k'||i,'tipo_operacao',t,'fingerprint',f,'status','committed','response_json','{}'::jsonb,'createdAt',d)) FROM (VALUES
 ('r1','t','f','2026-12-01T12:00:00'),('r2','t','f','2026-12-01T12:01:00'),('r3_ok','t','g','2026-12-01T12:01:30'),('r4_ok','t','f','2026-12-01T18:00:00'),('r5_ok','u','f','2026-12-01T12:01:00')) v(i,t,f,d);

-- caso: TRV-008
-- espera: ta_aband ta_venc
SELECT fx.ins('TarefaAssistente', jsonb_build_object('id','{c}_'||i,'cliente_id','{c}','empresa_id','{c}_e1','usuario_id','{c}_u','tipo','t','estado',e,'chave',i,'lease_ate',l,'prazo_em',p)) FROM (VALUES
 ('ta_ok','concluida',NULL,'2026-12-01T12:00:00'),('ta_aband','executando','2026-12-01T12:00:00','2099-01-01T00:00:00'),('ta_venc','pendente',NULL,'2026-12-01T12:00:00'),('ta_viva_ok','executando','2099-01-01T00:00:00','2099-01-01T00:00:00')) v(i,e,l,p);

-- caso: FIN-011
-- espera: op_sem op_dois en_sumiu en_canc en_solto en_forn sa_dir
SELECT fx.ins('MotivoSaidaEstoque', '{"id":"{c}_ms","cliente_id":"{c}","nome":"Uso","chave":"uso"}');
SELECT fx.op('{c}','{c}_'||i,d,s,50,jsonb_build_object('efeito_estoque',e)) FROM (VALUES ('op_ok','PAGAR','CONFIRMADO','VINCULADO'),('op_venda_ok','RECEBER','CONFIRMADO','VINCULADO'),('op_gera_ok','PAGAR','CONFIRMADO','GERA'),
 ('op_sem','PAGAR','CONFIRMADO','VINCULADO'),('op_dois','PAGAR','CONFIRMADO','VINCULADO'),('op_canc_ok','PAGAR','CANCELADO','VINCULADO'),('op_forn_ok','PAGAR','CONFIRMADO','VINCULADO')) v(i,d,s,e);
SELECT fx.ins('EntradaEstoque', jsonb_build_object('id','{c}_'||i,'cliente_id','{c}','empresa_id','{c}_e1','numero',i,'status','CONFIRMADA','motivo','ENTRADA','revisao',1,'data_entrada','2026-12-01','operacao_financeira_id',o,'fornecedor_id',f)) FROM (VALUES
 ('en_ok','{c}_op_ok','{c}_e1_f'),('en_livre_ok',NULL,NULL),('en_d1_ok','{c}_op_dois',NULL),('en_d2_ok','{c}_op_dois',NULL),('en_sumiu','nada',NULL),('en_canc','{c}_op_canc_ok',NULL),('en_solto','{c}_op_gera_ok',NULL),('en_forn','{c}_op_forn_ok','{c}_e1_f2')) v(i,o,f);
SELECT fx.saida('{c}','{c}_sa_ok'); UPDATE "SaidaEstoque" SET operacao_financeira_id = '{c}_op_venda_ok' WHERE id = '{c}_sa_ok';
SELECT fx.saida('{c}','{c}_sa_dir'); UPDATE "SaidaEstoque" SET operacao_financeira_id = '{c}_op_gera_ok' WHERE id = '{c}_sa_dir';
