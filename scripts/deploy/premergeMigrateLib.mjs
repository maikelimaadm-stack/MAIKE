/**
 * PR174-R6/R7 (D-PROD-107) — prova EXPAND da release e conferência do alvo.
 *
 * R7: a classificação é uma ALLOWLIST FECHADA. Padrão = RECUSAR.
 *  1. Manifesto pinado: só as migrations listadas em MIGRATIONS_APROVADAS, com o
 *     SHA-256 exato do arquivo (o mesmo checksum que o Prisma grava em
 *     `_prisma_migrations`). Arquivo novo fora da lista ou byte diferente → recusa.
 *     A pinagem só PRENDE o conteúdo auditado; a segurança vem da conferência
 *     estrutural abaixo, que roda sempre (trocar o manifesto não "aprova" nada).
 *  2. Conferência estrutural, instrução por instrução, aceitando SOMENTE:
 *     - CREATE TABLE "<nova>" (…)
 *     - CREATE INDEX "<n>" ON "<qualquer>"(…)          (não-único)
 *     - CREATE UNIQUE INDEX "<n>" ON "<nova>"(…)
 *     - ALTER TABLE "<nova>" ADD CONSTRAINT … FOREIGN KEY|CHECK …
 *     - ALTER TABLE "<nova>" DROP CONSTRAINT "<n>"
 *     - ALTER TABLE "<nova>" ADD COLUMN …
 *     - ALTER TABLE "<antiga>" ADD COLUMN "<c>" <tipo>  (anulável, sem DEFAULT volátil)
 *     - ALTER TABLE "<antiga>" ADD CONSTRAINT … FOREIGN KEY ("cliente_id", "<coluna nova>") REFERENCES "<nova>"…
 *     - DO $$ … $$ cujo corpo normalizado tem hash na lista DO_RLS_APROVADOS e
 *       só cita tabelas novas (RLS/policies das tabelas novas).
 *     Qualquer outra coisa (CREATE OR REPLACE FUNCTION/VIEW, TRIGGER, GRANT,
 *     REVOKE, COPY, INSERT, SELECT, UPDATE, DELETE, TRUNCATE, DROP, RENAME,
 *     ALTER COLUMN, CHECK/UNIQUE em tabela antiga, DO desconhecido) → violação.
 *  3. Modo CONTRACT (D-PROD-162; exceção FECHADA aprovada pelo proprietário à
 *     D-PROD-72 item 3 e à D-PROD-107 R7): só para o NOME de migration listado
 *     em MIGRATIONS_CONTRACT_APROVADAS (que também está no manifesto). Recorte
 *     prévio, com conteúdo pinado: a PRIMEIRA instrução é a guarda `DO $$ … $$`
 *     com hash pinado (e só cita as tabelas removidas, as criadas no resto e os
 *     literais listados); depois EXATAMENTE os DROP TABLE da lista, na ordem;
 *     depois EXATAMENTE as instruções `alter_antigas` (texto pinado), na ordem
 *     (alargamento de CHECK na D-PROD-162; DROP COLUMN na D-PROD-183, sem DROP TABLE;
 *     na D-PROD-187, DROP CONSTRAINT e DROP INDEX do vínculo com o ícone, DROP
 *     COLUMN e os RENAME da tabela CategoriaManejo → CADCATEGORIA e dos seus
 *     índices/constraints — todos pinados letra por letra: RENAME continua
 *     PROIBIDO no caminho EXPAND, só existe como texto pinado de uma entrada;
 *     na D-PROD-194, só o DROP TABLE da tabela VAZIA que o resto recria; na D-PROD-195,
 *     coluna nova NOT NULL com a ligação dos registros existentes, UNIQUE em tabela
 *     antiga e FK composta entre duas tabelas antigas, todos pinados letra por letra; na
 *     D-PROD-197, sem DROP nenhum, as 18 instruções ADITIVAS em TipoAtividade que a
 *     allowlist EXPAND recusa em tabela antiga — 13 ADD COLUMN, 8 delas NOT NULL
 *     DEFAULT false, 3 FKs para tabelas antigas e 2 CHECKs; na D-PROD-209, sem DROP
 *     nenhum, só o DROP CONSTRAINT e o ADD CONSTRAINT do mesmo CHECK de Fornecedor,
 *     com TERCEIRIZADO no lugar de TAREFEIRO; na D-PROD-210, sem DROP TABLE, as 7
 *     instruções nas 3 tabelas VAZIAS das Formulações (a coluna base_consumo NOT NULL
 *     DEFAULT, o %PV padrão anulável, a coluna g_cab_dia e os CHECKs trocados); na
 *     D-PROD-211, sem DROP TABLE, as 18
 *     instruções em AbastecimentoBem — 7 ADD COLUMN, 2 delas NOT NULL DEFAULT, 2 DROP
 *     NOT NULL, o UPDATE do centro de custo vindo do bem, o CHECK de status recriado,
 *     3 CHECKs novos e 3 FKs compostas para tabelas antigas; na D-PROD-217, sem DROP
 *     TABLE e sem resto, as 3 instruções do reforço — o UNIQUE (cliente_id, empresa_id,
 *     atividade_id, id) em AtividadeApontamento e a FK do apontamento de AbastecimentoBem
 *     recriada com o mesmo nome, agora com a atividade).
 *     Formato CONVERSÃO (D-PROD-200; a entrada tem `conversao` não vazia): os dados
 *     das tabelas que saem vão para as que entram ANTES do DROP. A ordem passa a ser
 *     guarda → `alter_antigas` (na D-PROD-200, nenhuma) → RESTO pela allowlist EXPAND
 *     (as tabelas novas, criadas no próprio resto) → EXATAMENTE as instruções
 *     `conversao` pinadas, na ordem (na D-PROD-200, o INSERT … SELECT de
 *     ApontamentoAtividade para Atividade, o de ApontamentoAtividade para
 *     AtividadeApontamento e o UPDATE que passa o contador de EntidadeCodigoSequencia
 *     para a entidade Atividade) → EXATAMENTE os DROP TABLE de `drop`, na ordem
 *     (filhas primeiro), como as ÚLTIMAS instruções do arquivo. A cauda (conversão +
 *     DROP) é casada de trás para frente sobre as últimas peças não vazias, porque o
 *     resto tem blocos DO com ';'. DML ou DROP no resto, conversão faltando, trocada
 *     de ordem ou alterada, DROP antes da conversão ou qualquer instrução depois dos
 *     DROP → recusa (SQL_NAO_RECONHECIDO no resto; CONTRACT_CONVERSAO_FORA_DO_CONTRATO
 *     ou CONTRACT_DROP_FORA_DO_CONTRATO na cauda). DML continua PROIBIDO no caminho
 *     EXPAND: só existe como texto pinado da cauda de uma entrada. As entradas sem
 *     `conversao` (as seis anteriores) seguem o formato de sempre, igual.
 *     Cauda SEM conversão (D-PROD-208; a entrada tem `drop_no_fim: true` e nenhuma
 *     `conversao`): guarda → `alter_antigas` → RESTO pela allowlist EXPAND → os DROP
 *     TABLE de `drop` como as ÚLTIMAS instruções. Serve à tabela que sai mas ainda é
 *     referenciada por uma FK que só cai nos `alter_antigas` (na D-PROD-208, a FK da
 *     linha de mão de obra para "Funcionario"). Mesma casagem de trás para frente.
 *     O RESTO do arquivo passa pela allowlist EXPAND acima, tratando como novas
 *     só as tabelas criadas no próprio resto. A allowlist EXPAND não afrouxa:
 *     o mesmo SQL com outro nome é recusado. A release com CONTRACT tem de ser
 *     isolada e autorizada pela decisão exata (`--contract D-PROD-162`), e o
 *     runner oficial (`run-migrations.mjs`) recusa aplicar um CONTRACT pendente
 *     no alvo remoto sem `MIGRATION_CONTRACT_AUTORIZADO` igual à decisão.
 *  4. Conferência do alvo (somente leitura): `_prisma_migrations` × arquivos
 *     locais — extra, checksum divergente, parcial ou pendência fora do
 *     manifesto → PREMERGE_MIGRATIONS_NAO_COMPROVADAS.
 */
import { createHash } from 'node:crypto';

export const MIGRATIONS_APROVADAS = Object.freeze({
  '20261102200000_rebanho_ledger_posicoes': 'df9d713887e68fad75231b23ef4e9d6f0e4750cd67be19036d6a4bfc57c47919',
  '20261103100000_rebanho_ledger_r1_manejos': 'fcab7bd9737408c4f2783161b1a95515b590e91924e4c91c3b1a9f68dc72feb1',
  // D-PROD-122 (S1/H1): Empresa.fuso_horario anulável, sem DEFAULT.
  '20261104200000_empresa_fuso_horario': 'bb2c1cb63cbc1324b6ab9c7d9141f51dfd2418374c8badb9cfe82fe3d4f29017',
  // D-PROD-143 (S04-P1): Cliente/Usuario.sessao_epoca INTEGER anuláveis, sem DEFAULT.
  '20261106200000_s04_p1_sessao_epoca': '52cb8de740a20cf020f82115422425063e09d0d1dc5da5e5b7dc416346a2646c',
  // D-PROD-144 (S04-P2): Usuario.troca_senha_pendente BOOLEAN anulável, sem DEFAULT.
  '20261107200000_s04_p2_troca_senha_inicial': '1236460b8daf00784a4a44b80f611701749a29f0f5e2294844d297ee594d87fb',
  // D-PROD-146 (Gestão P1): CentroCusto, CentroResultado e CentroCustoResultado — só tabelas novas.
  '20261107300000_gestao_p1_centros_custo_resultado': 'e29855b2367e0a6c684c058578cd0783831e6380b16ef5202801dd7a7f1cecf5',
  // D-PROD-153 (Gestão P2): NaturezaFinanceira — só tabela nova.
  '20261108100000_gestao_p2_naturezas_financeiras': 'db299e1d3543769ed46f07ee174521d3ea75b2990b94181012eecdafb9462f04',
  // D-PROD-155 (Gestão P3-01): Central Única de Lançamentos — só as 8 tabelas novas.
  '20261109100000_gestao_p3_01_central_lancamentos': 'bb89f4e090b94a8510971996668f552abdfa98f54248bf6e32ffbb4a451dc18a',
  // D-PROD-156 (Gestão P3-02): OperacaoFinanceira.rateio_escopo anulável, sem DEFAULT + tabela nova OperacaoFinanceiraItemRateio.
  '20261109200000_gestao_p3_02_rateio_por_item': 'df4d1ab29144d551793bb2fe43616d60bed86b87f10ec044d1cae2552076f4a0',
  // D-PROD-158 (Gestão P3-03; o comentário dentro do migration.sql, já aplicado, diz D-PROD-157 e fica imutável): OperacaoFinanceira.excluido_em e .retificado_em anuláveis, sem DEFAULT + tabela nova OperacaoFinanceiraEvento.
  '20261109300000_gestao_p3_03_editar_excluir': '3f3af00edaffcce8ab0b64336029a93341bfbaba26c847e32e1d2658e4df890b',
  // D-PROD-157 (Patrimônio P1-01): cadastros de inventário (catálogos, bens, medições, tanques e o vínculo
  // combustível × produto por empresa, R2) — só as 10 tabelas novas.
  '20261110100000_patrimonio_p1_01_cadastros': 'b8818ba8f16528580b7ba6053b0c89f07f0d4fd434955f4b9c5830a62ffd64dc',
  // D-PROD-159 (Patrimônio P1-02): ConversaoCombustivelProduto, AbastecimentoBem e AbastecimentoBemConsumoLote — só tabelas novas.
  '20261110200000_patrimonio_p1_02_abastecimentos': '20f8f9609a8e09f123dac0ed7ba87747069b26ad07411e843481ffec59b15fba',
  // D-PROD-162 (Patrimônio SIMPLIFICA-01): CONTRACT aprovado pelo proprietário — apaga as 13 tabelas do Patrimônio, alarga 2 CHECKs de OperacaoFinanceiraItem (L) e cria as 7 novas.
  '20261110300000_patrimonio_simplifica': '787d6d118939c6eca4e3c3f45bf94a4f94d1f1625cbfb2ea2102b190ad944222',
  // D-PROD-182: TipoAtividade (cadastro de tipos de atividade) — só tabela nova.
  '20261113100000_tipo_atividade_cadastro': '5a0ded9c62f108c818c5796c2fe9d116faaceaf62bc4da6312562ec74d3a724e',
  // D-PROD-183: CONTRACT aprovado pelo proprietário — DROP COLUMN das 4 colunas dormentes de TipoTarefa (D-PROD-181).
  '20261113200000_tipo_tarefa_drop_colunas': '47409bb1a7d371efe89fffba753ae292aec6f95e1ba7845d35dff74371136c17',
  // D-PROD-185 (MAIKE-ESTOQUE-P1-03, M7): EXPAND só de índices não-únicos em tabelas antigas (LC-2 e keyset de movimentos).
  '20261113300000_estoque_p1_03_indices': '5d91e751e4e924f94154ddaad603203e0d21ebc0e84fd242c6a2108ea6d28565',
  // D-PROD-188: CADESTACOES (cadastro de Estações da fazenda) — só tabela nova.
  '20261113400000_cadestacoes_cadastro': '5d295863216619103ac9e645229edb9d3ffa25a06774097df3429b5358dc90f7',
  // D-PROD-187: CONTRACT aprovado pelo proprietário — DROP COLUMN das 15 colunas dormentes de CategoriaManejo (D-PROD-186)
  // e do vínculo com o ícone oficial (FK e índice), e tabela física renomeada para CADCATEGORIA.
  '20261113500000_categoria_manejo_cadcategoria': '83ca58a07439a1cf4e12671fd5f6b89bf62be2aef7ff64112cca6f1418d37e1c',
  // D-PROD-189: CADCURVAGANHO (cadastro de Curvas de Ganho de Peso) — só tabela nova.
  '20261113600000_cadcurvaganho_cadastro': '137f93f26f2f5edd3feeaeae21ff363d2746fbdb93b729efe75935c631e96ac6',
  // D-PROD-190 (Fatia C): ApontamentoAtividade (execução de uma atividade) — só tabela nova.
  '20261113700000_apontamento_atividade': 'a9735833d64b5ebd50d35b12e6eaaa20e1d70bbad6defc131db1dd50e5fab75e',
  // D-PROD-193 (Fatia D do apontamento): ApontamentoAtividadeItem e ApontamentoAtividadeItemConsumoLote — só tabelas novas.
  '20261113800000_apontamento_atividade_item': '866dc9944772afb08ee851dd653d62db73dccfa5e152f611f2205c3eb594533c',
  // D-PROD-194: CONTRACT aprovado pelo proprietário — CADCURVAGANHO VAZIA sai e volta com os 12 GMD mensais.
  '20261114100000_cadcurvaganho_mensal': 'a18b2845815a637398ccd8d1e0f9cbcbad1bab8e8b628e988d26cf09c302953c',
  // D-PROD-195: CONTRACT aprovado pelo proprietário — curva de ganho obrigatória na Categoria de Manejo, da mesma fazenda.
  '20261114200000_cadcategoria_curva_ganho': 'b509ee754722f5e9f70938f2c17ddbe253734c7c86e0aecb55498a37d44e68fb',
  // D-PROD-197: CONTRACT aprovado pelo proprietário — TipoAtividade ganha 5 padrões anuláveis, 8 flags NOT NULL
  // DEFAULT false, 3 FKs (centros e unidade) e 2 CHECKs; mudança aditiva, sem DROP.
  '20261114300000_tipo_atividade_defaults': 'b65d4f08de5f587cd69b893bcb2626df5cc775e1f4ca5b68fdaac863aab55dbf',
  // D-PROD-198: EXPAND — peso objetivo (kg) opcional na Categoria de Manejo (uma coluna anulável em CADCATEGORIA).
  '20261114400000_cadcategoria_peso_objetivo': 'd44f80701c8936b62a8213f68fecb912a846c2a646f6cae79133964b653fb1a9',
  // D-PROD-200: CONTRACT aprovado pelo proprietário — a atividade vira cabeçalho: Atividade e AtividadeApontamento
  // novas, cada ApontamentoAtividade convertido nas duas (conversão pinada) e as 3 tabelas antigas apagadas no fim.
  '20261114500000_atividade_cabecalho': 'c288cf47c1bbb1de1b25295ffc57c37185c2ce1060e092eec7088d9d501f1feb',
  // D-PROD-202 (Fatia 3): EXPAND — linhas de produto e de máquina do apontamento: AtividadeApontamentoProduto,
  // AtividadeApontamentoProdutoConsumoLote e AtividadeApontamentoMaquina novas, e duas colunas anuláveis sem DEFAULT
  // (BemPatrimonial.custo_uso_unitario e TipoPatrimonial.salto_maximo_medidor). Nenhum dado migrado.
  '20261114600000_atividade_linhas_produto_maquina': 'e374c81d448711894a19825e319ed0d760128c9b77a02953647e4cf7a09a5489',
  // D-PROD-203: EXPAND — Formulações de suplemento (CADFORMULACAO, CADFORMULACAOINGREDIENTE e CADFORMULACAOREGRA), só tabelas novas.
  '20261114700000_cadformulacao': '96f3f3641815960335ddd5321896258a4114a42f62f46448ae53a35907784524',
  // D-PROD-205: EXPAND — Leitura de cocho (LEITURACOCHO), só tabela nova.
  '20261115100000_leitura_cocho': 'f31cb0b8dace187b3b7bc76d6b989c0b6f2f0cd96c623834efcd23c0a9bcd1a1',
  // D-PROD-206: EXPAND — faixa de tolerância do farol de consumo na Formulação (uma coluna anulável em CADFORMULACAO).
  '20261115200000_formulacao_faixa_tolerancia': 'bb8be379c241341e1ba45a7d7da8258aef77d5f4e089db302c8d655608d58e4c',
  // D-PROD-207 (Fatia 4): EXPAND — mão de obra e serviço de terceiro do apontamento: Funcionario, Servico,
  // AtividadeApontamentoMaoObra e AtividadeApontamentoServico novas. Nenhuma coluna em tabela antiga; nenhum dado migrado.
  '20261115900000_atividade_mao_obra_servico': '79f139a0ea5b55253db522f00af78dd4e252529ee259da59ada7b4932dad0725',
  // D-PROD-208 (ajuste da Fatia 4): CONTRACT aprovado pelo proprietário — o funcionário vira papel do parceiro (4 colunas
  // anuláveis em Fornecedor), a linha de mão de obra aponta para o parceiro (parceiro_id e origem NOT NULL, tabela vazia)
  // e a tabela Funcionario, VAZIA, sai no fim. A guarda aborta se Funcionario ou AtividadeApontamentoMaoObra tiverem linha.
  '20261116000000_mao_obra_parceiro': '65a8a4eb8abc7b44e24d3121605a375fee34ea88968bffe875c53b30e9cf9dd0',
  // D-PROD-209: CONTRACT aprovado pelo proprietário — o tipo do funcionário passa a ser Mensalista, Diarista ou
  // Terceirizado: o CHECK "Fornecedor_funcionario_check" volta igual, com TERCEIRIZADO no lugar de TAREFEIRO. A guarda
  // aborta se algum parceiro tiver funcionario_tipo = TAREFEIRO. Nenhuma coluna, índice, tabela ou dado muda.
  '20261116100000_funcionario_tipo_terceirizado': '44dd42d800de7b5db034af1c42e0b0425f18666b5e73d260ed599d95d73adab6',
  // D-PROD-210: CONTRACT aprovado pelo proprietário — base do consumo na Formulação (% do peso vivo ou g/cab/dia):
  // coluna NOT NULL DEFAULT 'PV', %PV padrão anulável, CHECK por base e regra em gramas; as 3 tabelas VAZIAS.
  '20261116200000_formulacao_base_consumo': 'a8c42eeb8c1fc7667833213d2d87c5a7dffd460ad1dea279ab6d5338732c3171',
  // D-PROD-211: CONTRACT aprovado pelo proprietário (Fatia 5) — o abastecimento ligado à atividade: AbastecimentoBem ganha
  // origem (ESTOQUE | EXTERNO), o vínculo com o apontamento e a atividade, o snapshot do centro de custo (o das linhas
  // existentes vem do bem), da leitura anterior, do delta e do intervalo confiável; local e movimento passam a anuláveis;
  // o CHECK de status é recriado e entram 3 CHECKs, 3 FKs e 3 índices. Nenhuma tabela criada ou apagada.
  '20261116300000_abastecimento_atividade': '6dfc825cb908c28e903e66b25d16f2628db5da2cb50b9af73c6f1711b7faa436',
  // D-PROD-215: EXPAND — Cadastro de Culturas (CADCULTURAS), só tabela nova.
  '20261116500000_cadculturas': '37a71c46f138f457022fbab8316d645eb4f39a6e2a3ddfe4c8a3394e19665715',
  // D-PROD-216: CONTRACT aditiva — a Área ligada à Cultura (coluna anulável, UNIQUE em CADCULTURAS e FK composta).
  '20261117000000_area_cultura': 'e7fd7ee674a8cadff6c4b9fc9ee496e04d9157b19f231e97bff1abb758d8ff26',
  // D-PROD-217: CONTRACT aprovado pelo proprietário ("pode fazer o reforço no banco") — o apontamento do abastecimento
  // tem de ser DA atividade gravada nele: UNIQUE (cliente_id, empresa_id, atividade_id, id) em AtividadeApontamento e a
  // FK "AbastecimentoBem_apontamento_fkey" recriada com 4 colunas. A guarda aborta se algum abastecimento apontar para
  // um apontamento de outra atividade. Nenhuma coluna, tabela ou dado muda.
  '20261117100000_abastecimento_fk_apontamento_atividade': '1ee8d5a3c3dd64e59d27459bd51224795b69f691c7358088fd5bbec375561c0e',
  // D-PROD-219: EXPAND — Medição de Forragem (MEDICAOFORRAGEM), só tabela nova.
  '20261117200000_medicao_forragem': '66f5fb51b3d2c92419bd8d2320f33b7c632b03edf29a0b598686622e92e7b62f',
  // D-PROD-223: EXPAND — dias de descanso da cultura (CADCULTURAS.dias_descanso) e os parâmetros próprios
  // do pasto (AreaPastagem.altura_entrada_cm, altura_saida_cm e dias_descanso); 4 colunas anuláveis, sem CHECK.
  '20261117300000_descanso_e_alturas_por_area': 'c391e4b0c28dbefdafa8d0819d948efde952bf8ee5adc20ff58aa930239b477e',
  // D-PROD-249: CONTRACT (formato CONVERSÃO, sem DROP) — várias áreas por atividade: tabela nova AtividadeArea, a coluna
  // anulável AtividadeApontamento.atividade_area_id, o backfill (cada atividade com área ganha a área nº 1 e os
  // lançamentos dela passam a ser dessa área) e a FK composta (cliente_id, empresa_id, atividade_id, atividade_area_id).
  '20261118100000_atividade_areas': '098f0d06d45922886f64cb4e2f4bd00644dac26b833e8020feeed2632d31ec06',
  // D-PROD-257: EXPAND — Entradas do Estoque (EntradaEstoque, EntradaEstoqueItem e EntradaEstoqueEvento), só tabelas novas.
  '20261119100000_estoque_entradas': '1bcac655c22be083610f46ca00959aa85b731511bf44b213554761cac0e522d0',
  // D-PROD-259: CONTRACT aprovado pelo proprietário — o motivo da Entrada vem de um cadastro (MotivoEntradaEstoque) e a
  // Entrada ganha fornecedor, centros e, por produto, lote do fabricante e validade. Só com as 3 tabelas das Entradas vazias.
  '20261119200000_estoque_entradas_motivos': 'ebb37b6886e71847c61eaab28e1c90a7c29069f6e3924055dfb65e7adf101c25',
  // D-PROD-264: EXPAND — saída manual do Estoque (MotivoSaidaEstoque, SaidaEstoque, SaidaEstoqueItem e
  // SaidaEstoqueEvento), só tabelas novas.
  '20261120100000_estoque_saidas': '3cc70cddeb743261344ea1641f2e81e6294ed31d077fbef812f55444888114e0',
  // D-PROD-265: CONTRACT aditivo — a data de término do registro de campo (AtividadeApontamento.data_termino DATE, anulável,
  // sem DEFAULT, e o CHECK término >= início). Só é CONTRACT porque a allowlist EXPAND recusa DATE e CHECK em tabela antiga.
  '20261120200000_apontamento_data_termino': 'a1f8a13c782cfc4fe3d3050749ebb0663eb943d039231db0490ce89fea90c84b',
  // D-PROD-272: EXPAND — ajuste de inventário do Estoque (AjusteEstoque, AjusteEstoqueItem e AjusteEstoqueEvento),
  // só tabelas novas.
  '20261120300000_estoque_ajustes': 'ac836ddf1b4830c4cd73ca1894e9925a77a8ea6c2bda735ad1859c830f26ccc9',
  // MAIKE-ENTREGA2 (D-PROD-274): EXPAND — campos de cada tipo na Nova realização: 5 colunas anuláveis sem DEFAULT em tabelas
  // antigas (Atividade.local, AtividadeApontamento.numero_receituario, AtividadeApontamentoProduto.vc_percentual,
  // Produto.carencia_dias e TipoAtividade.alvo) e a tabela nova AtividadePlantio (capim plantado, 1 para 1 com a atividade).
  '20261121100000_atividade_campos_por_tipo': '9e6487ffddb92a35945c675c1924f363c3396e97dac52e56e8d3c94c20a32a58',
  // MAIKE-ENTREGA3 (D-PROD-276): EXPAND — a reforma de pastagem como agrupador: a coluna anulável sem DEFAULT
  // Atividade.planejamento_id (com o índice não-único e a FK (cliente_id, planejamento_id) → Planejamento) e as tabelas
  // novas Planejamento e PlanejamentoArea (com os CHECKs delas e o RLS).
  '20261122100000_reforma_planejamento': '27f16e1d44df673e97a62ef2122199c94d8d6adcdd07d006180ef0f90b873a10',
  // MAIKE-TIPO-IMPLEMENTO-PRODUTO (D-PROD-279): EXPAND — o produto do implemento: 4 colunas anuláveis sem DEFAULT em tabela
  // antiga (TipoPatrimonial.usa_produto, forma_produto, capacidade e capacidade_unidade); sem CHECK (a API confere).
  '20261124100000_tipo_implemento_produto': 'a18362400ec4345487bca6bb4b6c94c62991cb120bb36786448a46c39a64ae45',
  // MAIKE-ESTOQUE-CONTROLE-LOTE (D-PROD-282): CONTRACT condicionado e ADITIVO — Produto.controla_lote e
  // Produto.controla_validade (BOOLEAN NOT NULL DEFAULT false, CHECK "validade só com lote"), EstoqueLoteNota.lote_fabricante
  // e EstoqueLoteNota.data_validade (anuláveis, sem DEFAULT) e o índice tenant-first do FEFO. Sem DROP, sem DML.
  '20261124200000_estoque_controle_lote': 'b6b33b0ebb35f44d91d7b3766525a51e839d68348aca78388fd26ab2645948fc',
  // MAIKE-INSUMO-POR-JATO (D-PROD-283): EXPAND — o número do jato na linha de insumo: 1 coluna anulável sem DEFAULT em
  // tabela antiga (AtividadeApontamentoProduto.jato); sem CHECK (a API confere 1..999).
  '20261125100000_insumo_por_jato': '725a8c5ac873ad19d0c191cd7c2f303dc84ef97170b74c0bb2133479c76d3551',
  // MAIKE-PRODUTO-UNIDADES-CONVERSAO (D-PROD-288): CONTRACT condicionado, formato CONVERSÃO sem DROP — tabela nova
  // ProdutoUnidadeConversao (sigla, MULTIPLICA|DIVIDE, fator, uso compra/venda, código de barras, exclusão lógica), os 5
  // CHECKs de unidade das linhas de lançamento alargados, 2 colunas anuláveis na Formulação e a cópia pinada do
  // peso_por_saco_kg (conversão SACO) e do consumo mínimo/máximo do produto para a formulação.
  '20261125200000_produto_unidades_conversao': '779347bf9780ecb391dc76e64048601e6adcad449b5b868a44811def12be863b',
  // MAIKE-BEM-IMPLEMENTO-PRODUTO (D-PROD-297): EXPAND — o produto do implemento no próprio bem: 4 colunas anuláveis sem
  // DEFAULT em tabela antiga (BemPatrimonial.usa_produto, forma_produto, capacidade e capacidade_unidade); sem CHECK (a API
  // confere: só implemento, por jato, capacidade > 0 e até 100.000, L | KG).
  '20261126100000_bem_implemento_produto': '330d9318d1658720ffd0871eff4577d7367e5fca58d765fb50b7ab0dde6defbe',
  // MAIKE-UNIDADE-CONVERTIDA (D-PROD-310): EXPAND — a quantidade digitada numa unidade de conversão do produto no cocho,
  // na transferência e na linha de produto da atividade: 6 colunas anuláveis sem DEFAULT em 2 tabelas antigas
  // (MovimentacaoEstoque e AtividadeApontamentoProduto: unidade_lancamento, quantidade_lancamento e fator_lancamento);
  // sem CHECK (a API confere: conversão ativa do próprio produto; a quantidade do movimento fica na unidade de estoque).
  '20261126200000_unidade_convertida_lancamentos': '3644b7fd9aef0362ecfb8584904aaee6c3844cd1ca981c9691c3db8a1ccbf169',
  // MAIKE-SINCRONIZACAO-INDICES (D-PROD-315): EXPAND — os 5 índices não-únicos da sincronização incremental, tenant
  // primeiro: (cliente_id, updatedAt, id) em Lote, PontoSuplementacao, LEITURACOCHO e SuplementacaoEvento, e
  // (cliente_id, entidade, acao, createdAt, id) em AuditLog; nenhuma tabela, coluna, constraint ou dado muda.
  '20261126300000_sincronizacao_incremental_indices': 'a1cdcd2f6f4b21499f5d1b1b5a905abeb1ef84e426d85c460bb03a8edb5ffc3c',
  // MAIKE-DIARIO-MAQUINA (D-PROD-323): EXPAND — a mistura no implemento (AtividadeMistura, AtividadeMisturaItem e
  // AtividadeMisturaMovimento, só tabelas novas, com RLS) e 4 colunas anuláveis sem DEFAULT em tabelas antigas
  // (Produto.quantidade_padrao e quantidade_padrao_unidade; AtividadeApontamentoProduto.mistura_id e volume_aplicado).
  // Sem DROP, sem ALTER COLUMN, sem DML; a baixa de estoque não está aqui (passa pelo estoqueFisicoMotor).
  '20261127100000_diario_maquina': 'b1896a7c2d350fe31a313563f97192bd961db4c9b905b235bbecced90bfc0aeb',
  // MAIKE-ESTOQUE-UNIDADE-CADASTRO (D-PROD-371): CONTRACT condicionado, formato de sempre (sem DROP TABLE, sem resto e
  // sem DML) — os 6 CHECKs de unidade recriados mais largos, com o mesmo nome: a sigla da conversão pode ser KG, L ou UN;
  // as linhas de entrada, saída, ajuste, item do financeiro (mercadoria) e linha de produto da atividade aceitam qualquer
  // unidade não vazia (a unidade de estoque é a do cadastro de Unidades). O serviço do financeiro continua só em UN.
  '20261127200000_estoque_unidade_cadastro': 'f9719220fd738d6a522fa0c0967c77dcde0dd6fa498d9ef31744b2387878a77f',
  // D-PROD-383: o domínio das atividades sai (CONTRACT: 16 DROP TABLE e o vínculo em AbastecimentoBem).
  '20261128100000_remover_atividades': 'ea08ab3db62c39d402cbfe53ddd6524dff22c0036bf7d3dd2b2c4eba45736139',
  // MAIKE-TAREFAS-PADRAO-CAMPO (D-PROD-392, fatia 2): EXPAND — as tarefas no padrão de campo: 3 tabelas novas com RLS
  // (TarefaResponsavel, ComentarioTarefa e AnexoTarefa, FK composta para a tarefa, CASCADE) e 5 colunas anuláveis sem
  // DEFAULT em tabelas antigas (LancamentoTarefa.hora_prevista, trabalhado_segundos e em_andamento_desde;
  // HistoricoLancamentoTarefa.autor_id e autor_nome). Sem DROP, sem ALTER COLUMN, sem DML; a cópia dos responsáveis
  // antigos é o script de dados scripts/ops/tarefas-responsaveis-dados.mjs.
  '20261130200000_tarefas_padrao_campo': '4c4b47208b9e37ad728c12f55c1f46170cce09b4714dfdb15a66a28628c196fd',
  // Rebanho por pasto × categoria, etapa 2: EXPAND — a tabela nova CADANIMAISLINHA (linhas da entrada de animais) e 8
  // colunas anuláveis da compra em Lote.
  '20261201100000_entrada_animais_linhas': '0b15862d085c60833bdbea25b71fe524db72382e836892914a1ec49922e87f39',
  // Rebanho por pasto × categoria, etapa 3A: EXPAND — 3 tabelas novas com RLS (RebanhoMigracaoModelo,
  // RebanhoPosicaoMigrada e RebanhoMigracaoItem: a migração por fazenda e a volta), 7 colunas anuláveis sem DEFAULT em
  // tabelas antigas (PartidaRebanho.origem_id; RebanhoLedgerAtivacao.modelo, modelo_ativado_em e
  // modelo_ativado_por_usuario_id; PosicaoRebanho.identificador_desde, DATE; Lote.nascimento_evento_id) e 3 índices
  // não únicos nelas. Sem FK, UNIQUE, CHECK ou DEFAULT em tabela antiga; sem DML.
  '20261202100000_rebanho_modelo_pasto_categoria': '2b5e34d81081c5664ca08635b6d5511ca3a605e5abc855c687496033efb265b0',
  // D-PROD-411 (etapa 3B-2): CONTRACT — CADANIMAIS e limpeza do banco (entrada em MIGRATIONS_CONTRACT_APROVADAS).
  '20261203100000_rebanho_cadanimais_contract': '8d7b442ed35e8bcd8a66ed249aff0aa5079c8380c3492bb087495f0faecbd485',
  // D-PROD-413 (etapa 3C): CONTRACT — sai o saldo e o nome do cabeçalho da entrada e o lote da tarefa (entrada em MIGRATIONS_CONTRACT_APROVADAS).
  '20261204100000_rebanho_cadanimais_cabecalho_contract': '7953afced1792d00879da9d9e7fa1b6009efbc2e06ba733913ad05c5ce960c2e',
  // D-PROD-415 (etapa 3D): CONTRACT — os nomes do plano nas colunas da entrada (numero_entrada, tipo, area_destino_*),
  // com o índice único e a FK renomeados; nada apagado (entrada em MIGRATIONS_CONTRACT_APROVADAS).
  '20261205100000_rebanho_cadanimais_renomes_contract': '87fae5a710d21d02ba916644ff2941f1af150074ea4ff528192a4a048c722185',
  // D-PROD-437 (cocho, fatia 1): EXPAND — 5 colunas anuláveis, sem DEFAULT, na LEITURACOCHO (sobra estimada e esperada,
  // desvio, motivo do desvio e o que o cocho precisa). Nenhum ALTER COLUMN, CHECK, DROP ou DML.
  '20261206100000_leitura_cocho_sobra': '323e6faab3786cb214dc9537195a5af94767e189bbce917c7bee9ffa944e1b2f',
  // D-PROD-438 (cocho, fatia 2): EXPAND — 1 coluna anulável, sem DEFAULT, na PosicaoRebanho (o fator de consumo do
  // grupo, aprendido no fechamento do ciclo do cocho). Nenhum ALTER COLUMN, CHECK, DROP ou DML.
  '20261207100000_posicao_rebanho_fator_consumo': '2d6ec9875b1b099a1968f8e5a8b1329ecc327085c9f8b803e1d2c60ddfb1ea89',
  // ATIVIDADES-A (Tipo de atividade): EXPAND — a tabela nova TipoAtividade (recomeço depois da D-PROD-383), com RLS,
  // índices tenant-first e 3 CHECKs nela; no TipoTarefa antigo, 2 colunas anuláveis sem DEFAULT ("Gera atividade"),
  // o índice não único e a FK composta (cliente_id, tipo_atividade_id) para a tabela nova, ON DELETE RESTRICT.
  '20261208100000_tipo_atividade_cadastro': '262a31e7b1f1ba0ecd65a0af63e0c3aa3b63304cd67634e0eaed58aa8b54d43d',
  // D-PROD-442 (cocho, fatia 5b): CONTRACT — sai a coluna "acesso" da LEITURACOCHO, com o CHECK dela; nada mais muda
  // (entrada em MIGRATIONS_CONTRACT_APROVADAS).
  '20261209100000_leitura_cocho_acesso_contract': '1c07e99df30c30ff96526145db1fd43ec58f20704f130209accc8ac9a122d340',
  // MAIKE-UA-FORRAGEM: EXPAND — 16 colunas anuláveis, sem DEFAULT, em 3 tabelas antigas: o jeito de calcular a UA da
  // fazenda (Empresa.ua_modelo e ua_percentual_pv), a UA por cabeça da categoria (CADCATEGORIA.ua_cabeca) e a forragem
  // da cultura (CADCULTURAS.kg_ms_por_cm e crescimento_jan … crescimento_dez). Nenhum ALTER COLUMN, CHECK, DROP ou DML.
  '20261210100000_ua_forragem': 'd0f90b0e0b714694d3e96262389c781fb6af9ecc119930132bac43af4000dacb',
  // ATIVIDADES-B (Modelo de processo): EXPAND — 2 tabelas novas, ModeloProcesso e ModeloProcessoEtapa, com RLS, índices
  // tenant-first e 4 CHECKs nelas; a etapa aponta para o modelo (FK composta ON DELETE CASCADE) e para o TipoAtividade
  // (FK composta ON DELETE RESTRICT). Nenhuma tabela antiga muda.
  '20261211100000_modelo_processo_cadastro': '4d5d92e4cc32b513a7883d37c2e534bef937f1a691e4f5c6f9630079cfcae34f',
  // ATIVIDADES-C (Processo na área): EXPAND — 2 tabelas novas, ProcessoArea e ProcessoAreaEtapa, com RLS, índices
  // tenant-first, o índice único PARCIAL (1 processo ABERTO por área) e 3 CHECKs nelas; o processo aponta para a área,
  // o modelo e a empresa e a etapa para o TipoAtividade (FKs compostas ON DELETE RESTRICT); a etapa aponta para o
  // processo (FK composta ON DELETE CASCADE). Nenhuma tabela antiga muda.
  '20261212100000_processo_area': '558ef3f0561da82072cd53191e10a9d82c19e9ca15f7715ba31a90b938e7b1ce',
  // ATIVIDADES-D (Lançar a etapa): EXPAND — 3 colunas novas na ProcessoAreaEtapa (situacao, data_conclusao e motivo_pulo)
  // e a tabela nova ApontamentoAtividade, com RLS, índices tenant-first e 1 CHECK nela; o apontamento aponta para a
  // empresa e para a etapa (FKs compostas ON DELETE RESTRICT). Nenhuma coluna antiga muda. O bloco DO do RLS tem o
  // mesmo corpo e a mesma lista de uma tabela já pinados (o RLS da ApontamentoAtividade antiga, D-PROD-190).
  '20261213100000_apontamento_atividade': '6f510c33a771a20a0b24a99f1ff937fe7c1e70a4c5da538b16014fb7e07b29b7',
  // ATIVIDADES-E1 (Produtos na atividade): EXPAND — 3 tabelas novas (ModeloProcessoEtapaProduto, ProcessoAreaEtapaProduto
  // e ApontamentoAtividadeProduto), com RLS, índices tenant-first e 3 CHECKs nelas; FKs compostas para tabelas antigas
  // (produto, depósito, etapa, apontamento e movimento do estoque). Em tabela antiga, só a coluna nova anulável
  // "excluido_em" na ApontamentoAtividade (a exclusão lógica do apontamento que já baixou estoque).
  '20261214100000_atividades_produtos': '3d47e5b42f69728f65efd1b8e6bb9b3e9abcc10f508872c13c0952e8d7d1d77f',
  // ATIVIDADES-E2 (Máquina e mão de obra no lançamento): EXPAND — 2 tabelas novas (ApontamentoAtividadeMaquina e
  // ApontamentoAtividadeMaoObra), com RLS, índices tenant-first e 4 CHECKs nelas; FKs compostas para tabelas antigas
  // (apontamento, bem patrimonial pela fazenda, parceiro). Nenhuma coluna em tabela antiga.
  '20261215100000_atividades_maquina_mao_de_obra': 'e2445c700f5d37d9f718d037df6e2ccefd6115555e3b7ea0d5de891747abec4e',
  // MAIKE-SITUACAO-CAPIM: EXPAND — 3 colunas anuláveis, sem DEFAULT, no CADCULTURAS (o crescimento do capim verde, mais
  // ou menos e seco: crescimento_aguas, crescimento_transicao e crescimento_seca). Nenhum ALTER COLUMN, CHECK, DROP ou DML.
  '20261216100000_cultura_situacao': '5a26f37b341f6ded351624e4dec182ba69f16ab9a5a1be011ffcf867d2808596',
  // MAIKE-EXCLUIR-CONTA: EXPAND — 2 colunas anuláveis, sem DEFAULT, uma em cada tabela antiga ("Usuario"."excluido_em" e
  // "Cliente"."excluido_em"). Nenhum ALTER COLUMN, CHECK, DROP, índice ou DML.
  '20261217100000_excluir_conta': '0218b63db1d93e348e3b9dbb4e950d767183566809924bdb975de3fc71a49cab',
  // MAIKE-DONO-ORGANIZACAO: EXPAND — 1 coluna anulável, sem DEFAULT e sem FK, na tabela antiga ("Cliente"."dono_usuario_id").
  // Nenhum ALTER COLUMN, CHECK, DROP, índice ou DML (o dono efetivo, enquanto NULL, é resolvido no service).
  '20261217200000_dono_organizacao': '27fbccd775a77802d3e38ee52af1425628a574c60c2d7fd9acf33b4722f84913',
  // MAIKE-ID-GLOBAL (o número de cada lançamento por organização): EXPAND — 1 tabela nova, "registro_global", com RLS,
  // 2 uniques e 1 índice tenant-first e 1 CHECK (número positivo); FKs para o Cliente e, composta pelo tenant, para o
  // Usuario. Nenhuma tabela antiga muda.
  '20261218100000_registro_global': 'b8df7723cd7db8bb724b7814a73de19b2e6cd9ad083018999353965913cf5558',
  // D-PROD-531: CONTRACT aditiva aprovada pelo proprietário ("Pode aplicar") — o lançamento AVULSO de atividade: a etapa
  // e a quantidade do apontamento anuláveis, 4 colunas anuláveis (pasto e tipo), 2 FKs compostas para tabelas antigas, o
  // CHECK etapa OU (pasto + tipo) e 2 índices. Nenhuma coluna removida, nenhuma tabela criada ou apagada, nenhum DML.
  '20261219100000_atividades_avulsa': '18ec8661c2c704c95ada504fff678bd5eacb280ba5ec1ef8dab8ba84c54919aa',
  // D-PROD-552: CONTRACT que só alarga, aprovada pelo proprietário ("Pode mudar o banco") — as 10 colunas de custo
  // unitário do estoque de DECIMAL(14,4) para DECIMAL(18,8), para o total digitado na entrada ser gravado exato. Nenhuma
  // coluna removida, renomeada ou criada, nenhuma tabela criada ou apagada, nenhum DML.
  '20261220100000_estoque_custo_oito_casas': '67cdd4027ba2b46f6e5420580b4af4ddceb9c2b2645d4467346251d1240f3b74',
  // D-PROD-560: CONTRACT aditiva (aplicar só com o GO escrito do proprietário) — o lançamento avulso "Sem áreas" (2 colunas
  // anuláveis do centro de custo no apontamento, a FK composta pela fazenda e o CHECK etapa OU avulso trocado) e a máquina
  // lançada sem horas (as 3 leituras anuláveis e o CHECK das leituras trocado), mais 1 índice. Nenhuma coluna removida,
  // nenhuma tabela criada ou apagada, nenhum DML.
  '20261221100000_atividades_sem_areas': '07c88c1572ee3f20a470bc92963912126fced9b6224b4ecb7680e837129d7d1b',
  // D-PROD-574: CONTRACT que só afrouxa (aplicar só com o GO escrito do proprietário) — saem os 2 índices únicos do par
  // produto+depósito da linha da entrada e da saída, para o mesmo produto vir em várias linhas. Nenhuma coluna, tabela,
  // constraint ou linha muda, nenhum DML.
  '20261223100000_estoque_linhas_repetidas': 'd25ffc2ad9ade2ddb4c31e6716c484a21d7bcdff72b46317b3bab91bb39b2797',
  // D-PROD-576: EXPAND (aplicar só com o GO escrito do proprietário) — o rateio de custo na entrada do Estoque: 1 tabela
  // nova, "EntradaEstoqueDespesa", com RLS, 2 uniques e 1 índice tenant-first, 1 CHECK e FKs para o Cliente, a entrada e o
  // Fornecedor; e 1 coluna anulável, sem DEFAULT, em tabela antiga ("EntradaEstoqueItem"."custo_despesas"). Nenhum DML.
  '20261224100000_estoque_entrada_despesas': '549f1b949a613a9955d97409ec3adb50119ec3d39d66390504dc08cc3b278674',
  // D-PROD-575 (MAIKE-REBANHO-LOTES-01): EXPAND — tabela nova LoteOperacional (com RLS, índices tenant-first e CHECK
  // de nome não vazio) e 3 colunas anuláveis sem DEFAULT (Empresa.visualizacao_rebanho, PosicaoRebanho.lote_operacional_id
  // e CADANIMAIS.lote_operacional_id) com índices não-únicos e FKs compostas para LoteOperacional. Nenhum dado alterado.
  '20261225100000_lote_operacional_independente': '253883ec2c75720a9df0d3fc136b1619536ced1e940841a23da53a0d48b431fe',
  // D-PROD-578: EXPAND (aplicar só com o GO escrito do proprietário) — o ponto de reposição por depósito: 1 tabela nova,
  // "ProdutoReposicaoLocal", com RLS, 2 uniques e 1 índice tenant-first, 1 CHECK e FKs para o Cliente, o Produto e o
  // LocalEstoque. Nenhuma coluna em tabela antiga, nenhum DML.
  '20261226100000_estoque_reposicao_local': '6cc5c3eb4a328bd2694742ece701e71490ba9876ce89f4d611a75bd6784650f7',
  // D-PROD-591: EXPAND (aplicar só com o GO escrito do proprietário) — automações do MAK IA: 2 tabelas novas,
  // "Automacao" e "AvisoInterno", com RLS, uniques e índices tenant-first, 3 CHECKs e FKs para o Cliente e entre si
  // (aviso -> automação; o serviço solta o vínculo antes de excluir). Nenhuma coluna em tabela antiga, nenhum DML.
  '20261227100000_mak_automacoes': '7fb447dc2617f085c012fc62a9b9c23cd004e88771589df9f47b1aaf4a5797bc',
  // D-PROD-592: EXPAND (aplicar só com o GO escrito do proprietário) — base de conhecimento e anotações do MAK IA:
  // 2 tabelas novas, "DocumentoConhecimento" e "MemoriaAssistente", com RLS, uniques e índices tenant-first, 4 CHECKs
  // e FKs para o Cliente. Nenhuma coluna em tabela antiga, nenhum DML.
  '20261228100000_mak_conhecimento': 'e5cf50b664e81e95ec14de3d99db23b307f4fc704fa45ef68f36cc8bba9610d5',
  // D-PROD-608: CONTRACT aditiva (aplicar só com o GO escrito do proprietário) — máquinas do serviço: 4 tabelas novas,
  // "MaquinaServico", "DiarioMaquina", "DiarioMaquinaProduto" e "ServicoConcluido", com RLS, uniques e índices
  // tenant-first, CHECKs e FKs compostas RESTRICT; 7 colunas anuláveis sem DEFAULT em tabelas antigas
  // ("ApontamentoAtividade": operador_id, operador_nome; "ApontamentoAtividadeMaquina": operador_id, operador_nome,
  // servico_tipo_id, servico_nome, area_feita), com 3 FKs para tabelas antigas e 1 CHECK pinados. Nenhuma coluna antiga
  // muda, nenhum DROP, nenhum DML.
  '20261229100000_maquinas_do_servico': '75d94ef52420ebc1d3fc26a6098372ded386ddcff0c17f2fa72aaf4eb5772082',
  // D-PROD-623: EXPAND (aplicar só com o GO escrito do proprietário) — a conversa do MAK IA guardada no servidor: 1 tabela
  // nova, "ConversaAssistente", com RLS, 2 uniques tenant-first (uma conversa por pessoa e fazenda), 1 CHECK (as
  // mensagens são uma lista JSON) e a FK para o Cliente. Nenhuma coluna em tabela antiga, nenhum DML.
  '20261230100000_mak_conversa': 'b4e201dc164a418d0e4f1283324a0fe1ef9cc1b36e4f0ac846d412123dd307ea',
  // D-PROD-627: EXPAND (aplicar só com o GO escrito do proprietário) — vigência dos POPs do MAK IA (P4): 7 colunas
  // anuláveis, sem DEFAULT, em "DocumentoConhecimento" (situação, validade, aprovação, revogação, substituição). Nenhuma
  // tabela nova, nenhum CHECK, nenhum DROP, nenhum DML.
  '20261231100000_mak_pops_vigencia': '374d23f4a5bd760f32d7998f56190a16f7ec2fa8aa4e29e1213a86d8b1126905',
  // D-PROD-629: EXPAND (aplicar só com o GO escrito do proprietário) — tarefas longas do MAK IA (P6): tabela nova
  // "TarefaAssistente" com RLS, 2 uniques tenant-first (id e chave contra repetição), 1 índice, 2 CHECKs (estado da
  // lista, parâmetros como objeto JSON) e a FK para o Cliente. Nenhuma coluna em tabela antiga, nenhum DML.
  '20270101100000_mak_tarefas': '0653e3831e55931f12d410d67d4d2cfb6e17f34abc8d026c4e8c4c78816d2d44',
  // D-PROD-644: EXPAND (aplicar só com o GO escrito do proprietário) — manutenção do bem: 3 tabelas novas,
  // "PlanoManutencaoBem", "ManutencaoBem" e "ManutencaoBemItem", com RLS, uniques e índices tenant-first, CHECKs e FKs
  // compostas RESTRICT para tabelas antigas; 5 colunas anuláveis sem DEFAULT em tabelas antigas ("DiarioMaquina":
  // excluido_em, excluido_por_id, excluido_por_nome; "DiarioMaquinaProduto": movimentacao_estorno_id, excluido_em) e 1
  // índice não único. Nenhum DROP, RENAME, ALTER COLUMN ou DML.
  '20270103100000_manutencao_bem': 'fd220ea04f3aac1a1e74d51be4829bb86702af8dd4056159ef485d47a6daed65',
  // D-PROD-672: EXPAND (aplicar só com o GO escrito do proprietário) — valores da compra na Central de Lançamentos:
  // tabela nova "OperacaoFinanceiraDespesa" (despesas de aquisição) com RLS, 2 uniques e 2 índices tenant-first, 1 CHECK
  // e FKs compostas RESTRICT (Cliente, OperacaoFinanceira, Fornecedor); 16 colunas anuláveis sem DEFAULT em 2 tabelas
  // antigas ("OperacaoFinanceira": desconto_tipo, desconto_percentual, acrescimo_tipo, acrescimo_percentual,
  // valor_desconto_geral, valor_acrescimo_geral, valor_despesas_documento, valor_despesas_externas;
  // "OperacaoFinanceiraItem": desconto_tipo, desconto_informado, valor_desconto_item, acrescimo_tipo,
  // acrescimo_informado, valor_acrescimo_item, valor_despesas_documento, valor_despesas_externas). Nenhum CHECK em
  // tabela antiga, DROP, RENAME, ALTER COLUMN ou DML.
  '20270104100000_financeiro_valores_aquisicao': '9c477f9e816225c07dce0599f73bc3e4fe12a1f1655d0889909a14bceccae355',
  // D-PROD-672: EXPAND (aplicar só com o GO escrito do proprietário) — desconto e acréscimo na entrada do Estoque: 12
  // colunas anuláveis sem DEFAULT em 2 tabelas antigas ("EntradaEstoqueItem": desconto_tipo, desconto_informado,
  // valor_desconto, acrescimo_tipo, acrescimo_informado, valor_acrescimo; "EntradaEstoque": desconto_geral_tipo,
  // desconto_geral_informado, valor_desconto_geral, acrescimo_geral_tipo, acrescimo_geral_informado,
  // valor_acrescimo_geral). Nenhuma tabela nova, índice, CHECK, DROP, RENAME, ALTER COLUMN ou DML.
  '20270104110000_estoque_entrada_ajustes': '7f21ec09d468d629465c531470bbdd312bb2c6173c8b0e977907d9d86abf0e4e',
  // D-PROD-671: EXPAND (aplicar só com o GO escrito do proprietário) — vínculos Estoque × Financeiro: 6 colunas
  // anuláveis sem DEFAULT em 3 tabelas antigas ("OperacaoFinanceira": efeito_estoque; "EntradaEstoque": documento_chave,
  // operacao_financeira_id; "SaidaEstoque": documento_chave, documento_numero, operacao_financeira_id) e 4 índices NÃO
  // únicos tenant-first. Nenhuma tabela nova, UNIQUE, CHECK, FK, DROP, RENAME, ALTER COLUMN ou DML.
  '20270105100000_estoque_financeiro_vinculos': 'aa0a2b56ac3d27f4040d64b0538876fa2f7e0d1eb3f91315fef79c28cbc0944e',
  // D-PROD-673: EXPAND (aplicar só pela permissão do proprietário) — lote do fabricante e validade na linha do lançamento
  // da Central: 2 colunas anuláveis sem DEFAULT em "OperacaoFinanceiraItem". Nenhuma tabela nova, índice, UNIQUE,
  // CHECK, FK, DROP, RENAME, ALTER COLUMN ou DML.
  '20270106100000_financeiro_item_lote': '4b00f6d8e9b2435954f17c0e33a58abaf419eb04dc8f31709fe59b675563666b',
  // D-PROD-679: CONTRACT que só alarga (aplicar só pela permissão do proprietário) — os 3 custos de máquina de
  // DECIMAL(14,2) para DECIMAL(16,4) ("DiarioMaquina".custo, "ManutencaoBem".valor_mao_de_obra e valor_terceiro), para a
  // moeda de três casas. Nenhuma coluna removida, renomeada ou criada, nenhuma tabela criada ou apagada, nenhum DML.
  '20270107100000_custos_maquina_quatro_casas': '369ba9e8deb3b375e641ffef1cdf087d748e299742205950635d4633c9967fdf',
  // D-PROD-703: CONTRACT aditiva (aplicar só pela permissão do proprietário) — a trilha de auditoria só cresce (o papel do
  // servidor perde UPDATE, DELETE e TRUNCATE em 4 tabelas de registro), 4 colunas anuláveis em "AuditLog", 2 em
  // "PlanoManutencaoBem" e 5 índices não únicos, tenant primeiro (R10). Nada é apagado nem reescrito; nenhum DML.
  '20270107110000_rastreabilidade_e_indices': 'bdd48cb01d1a965bb9790d099c55a2b666100bd983fe56765f9296b348c99f21',
  // D-PROD-730: EXPAND (aplicar só pela liberação do proprietário) — a lixeira de 30 dias: tabela nova "ItemLixeira", com
  // RLS, 1 unique e 2 índices tenant-first, 3 CHECKs e FK RESTRICT para o Cliente. Nenhuma coluna em tabela antiga,
  // DROP, RENAME, ALTER COLUMN ou DML: nada é apagado nem reescrito.
  '20270108100000_lixeira': '36be6b906e88f2f3a4df86b417035841ed64465b0ad0d896314b96636b9ee7ec',
  // D-PROD-760: CONTRACT aditiva (aplicar só pela liberação do proprietário) — o abastecimento único: 9 colunas anuláveis em
  // "AbastecimentoBem" (a atividade, o responsável, o setor, a área e a versão anterior), o tanque e a leitura do medidor
  // deixam de ser obrigatórios, a observação vai a 2000 caracteres, 6 FKs RESTRICT e 6 índices não únicos pelo cliente.
  // Nada é apagado nem reescrito; nenhum DML.
  '20270109100000_abastecimento_unico': 'e8e4cb800a63077a0914beda3574f69463cfcde93d3652c4ea6007b6971bb6e1',
  // D-PROD-731: CONTRACT aditiva (aplicar só pela liberação do proprietário) — as automações com condição: 14 colunas
  // com padrão ou anuláveis e 3 CHECKs em "Automacao" e "AvisoInterno" (o da ação só alarga) e 6 tabelas novas: a base
  // de definições (D-PROD-740) e as 4 das automações. Nenhuma linha muda; nada é apagado.
  '20270125100000_automacoes_com_condicao': 'df867f4f9fede9dd2bd73c97076c074ad432099f493b8b65aa0e9eaacce6723a',
  // D-PROD-732 e D-PROD-733: EXPAND (aplicar só pela liberação do proprietário) — o importador de planilhas e o relatório
  // guardado: tabelas novas "Importacao", "ImportacaoLinha", "ModeloDeImportacao" e "RelatorioSalvo", com RLS, uniques e
  // índices tenant-first, 6 CHECKs e FKs RESTRICT. Nenhuma coluna em tabela antiga, DROP, RENAME, ALTER COLUMN ou DML.
  '20270130100000_relatorios_e_importador': '4d2d49a17a90efcbd45aaf1547016fa9656607ee0f5861d8ffab1ea3ec43a07c',
  // D-PROD-741: EXPAND (aplicar só pela liberação do proprietário) — os registros do MAK Studio: tabelas novas
  // "RegistroStudio", "RegistroStudioIndice", "RegistroStudioEfeito" e "RegistroStudioArquivo", com RLS, 5 uniques e 9
  // índices tenant-first (4 parciais), 5 CHECKs, 6 FKs RESTRICT (Cliente, Empresa e Definicao) e 3 CASCADE das filhas para
  // o registro, sempre com o cliente junto. Nenhuma coluna em tabela antiga, DROP, RENAME, ALTER COLUMN ou DML.
  '20270201100000_studio_registros': '6654172b5e5fbe4483c3b2768462278fdc8c0aeb4a6217a92d7e7f5bff452ca3',
  // D-PROD-755 e D-PROD-756: EXPAND (aplicar só pela liberação do proprietário) — os documentos e os canais do MAK IA: tabelas novas
  // "DocumentoAssistente", "VinculoCanal", "CodigoCanal", "MensagemCanal", "EnvioCanal" e "PropostaCanal", com RLS, uniques e
  // índices tenant-first (4 índices parciais, sem o cliente na frente: 2 garantem uma identidade por pessoa no sistema inteiro
  // e 2 são da passada da fila), 8 CHECKs e 8 FKs RESTRICT. Nenhuma coluna em tabela antiga, DROP, RENAME, ALTER COLUMN ou DML.
  '20270202100000_mak_documentos_e_canais': '1372e47ed725e8950464bfb39ffdd05d35a97ed419223fe0d3a054dec12b7747',
  // D-PROD-748: EXPAND (aplicar só pela liberação do proprietário) — os campos a mais dos cadastros: a coluna anulável "extras"
  // (JSONB, sem DEFAULT) em BemPatrimonial, Fornecedor, LocalEstoque, Produto e Setor. Nenhuma tabela, índice, CHECK, FK,
  // DROP, RENAME, ALTER COLUMN ou DML; nenhuma linha existente muda.
  '20270203100000_campos_extras_nos_cadastros': '4c6bf90a31e1e10a17b2a785fcb4d5aa863077e76ffdc0e726579a37d1e5a20b',
  // D-PROD-817: EXPAND (aplicar só pela liberação do proprietário) — os comentários num registro do MAK Studio: a tabela nova
  // "RegistroStudioComentario", com RLS, 1 unique e 1 índice tenant-first, 1 CHECK, 1 FK RESTRICT (Cliente) e 1 CASCADE para o
  // registro, com o cliente e a empresa junto. Nenhuma coluna em tabela antiga, DROP, RENAME, ALTER COLUMN ou DML.
  '20270204100000_studio_comentarios': '1d5a7401e6a82922973d38f66c15ae6ddede8b05ea515b9fbaa0d1899e96e19f',
  // D-PROD-817: EXPAND (aplicar só pela liberação do proprietário) — as visões guardadas do MAK Studio: a tabela nova "VisaoStudio",
  // com RLS, 1 unique e 1 índice tenant-first, 2 CHECKs, 2 FKs RESTRICT (Cliente e Definicao) e 1 CASCADE (Empresa). Nada em tabela antiga.
  '20270204110000_studio_visoes': '5fe96eace25d7e55f117d6862e94ce0c01d9abdb2c45f02ca86bb749c0bc212e',
  // D-PROD-818: CONTRACT que só ALARGA (entrada em MIGRATIONS_CONTRACT_APROVADAS; aplicar só pela liberação do proprietário) — PDF e
  // planilha num campo do MAK Studio: "mime" de 32 para 100 letras e o CHECK do arquivo recriado com os três tipos novos.
  '20270204120000_studio_documentos': 'd53854560054c561d42f097cbf753e8e4dfc4d21932a1fa2d13e5aa7dc248063',
  // D-PROD-869: CONTRACT que só ACRESCENTA (entrada em MIGRATIONS_CONTRACT_APROVADAS; aplicar só pela liberação do proprietário) — o que um
  // registro do MAK Studio lançou em outro módulo: duas colunas anuláveis e o CHECK do modo recriado aceitando também o de verdade.
  '20270204130000_studio_efeito_real': 'f481e64b2a918d9ee8e6c77b176d261d30ca7f95457ed763abd5796932948e63',
  // D-PROD-870: CONTRACT que só ACRESCENTA (entrada em MIGRATIONS_CONTRACT_APROVADAS; aplicar só pela liberação do proprietário) — o usuário
  // responsável pela manutenção: uma coluna anulável em ManutencaoBem, a FK para o usuário da mesma conta e o índice dela.
  '20270204140000_manutencao_responsavel': 'eecc2a2072f222c0014038a6a3701e49591f490642cbc96a5551d1f9166419a3',
  // MAK Studio: EXPAND (aplicar só pela liberação do proprietário) — os campos a mais dos lançamentos: a coluna anulável "extras",
  // sem DEFAULT, em AbastecimentoBem, ApontamentoAtividade e CADANIMAIS, uma migration por tabela.
  '20270205100000_campos_extras_no_abastecimento': '550fab10e33ec26266fefab1915d27624cfdd47181db927a7374c07c62e80637',
  '20270205110000_campos_extras_na_atividade': 'f45143d724424aea6445b3b049fe249d5ec4804a6c5afe3822d82635544c582e',
  '20270205120000_campos_extras_na_entrada_de_animais': '13db9aadc2993be9a1b8df616a405aa6fcbd3155a85cd378d74aff67f2d6f52c',
});
/** Blocos DO auditados (RLS das tabelas novas): sha256 do corpo sem comentários e com espaços normalizados. */
export const DO_RLS_APROVADOS = Object.freeze([
  // D-PROD-817 (comentários e visões guardadas do MAK Studio): RLS/REVOKE de cada tabela nova (mesmo corpo, lista nova).
  '8a9efc635b84cfcd8aa039519ce4f0118c77ba1fd2d28d84fd5801c80607e34f',
  '0c883a30d2315a4e3c40e3259d37d0858b4ad9c51344e626a95a8e412d037c4d',
  // D-PROD-755 e D-PROD-756 (documentos e canais do MAK IA): RLS/REVOKE das 6 tabelas novas (mesmo corpo, lista nova).
  '5b80893092d27d696bac243526a39fe5642d7c9376ede341e1356685fbae6f0b',
  // D-PROD-741 (registros do MAK Studio): RLS/REVOKE das tabelas novas RegistroStudio, RegistroStudioIndice, RegistroStudioEfeito e RegistroStudioArquivo (mesmo corpo, lista nova).
  '1b059c872627b4d8d26f7507fbcb4fdfd7c581bf76c7b3db735b08c772e17b4a',
  // D-PROD-732 e D-PROD-733 (relatórios e importador): RLS/REVOKE das 4 tabelas novas (mesmo corpo, lista nova).
  '259f5e26807eff3074f373fc790261ec96b2507ea07e84cfe6ee6b06dc514a4d',
  // D-PROD-740 (definições): RLS/REVOKE das tabelas novas Definicao e DefinicaoVersao (mesmo corpo, lista nova).
  '9c042f0930e2d4db146e1f6789c7d2216651d81e75d3cf9ed4517e54a69ceb5e',
  // D-PROD-731 (automações com condição): RLS/REVOKE das 4 tabelas novas (mesmo corpo, lista nova).
  '74c447f00b5c6809fcc41f884ef6e551847ef39eb379475f8c343fdc71a41779',
  // D-PROD-730 (lixeira): RLS/REVOKE da tabela nova ItemLixeira (mesmo corpo, lista nova).
  'eb4b2b808365b18dd0bd048378fcc3d13bb04530e36bdb1153e235c90b8c66e4',
  // D-PROD-672 (valores da compra na Central): RLS/REVOKE da tabela nova OperacaoFinanceiraDespesa (mesmo corpo, lista nova).
  '22b9fe5c6278f614437d2e313723db2732f56db8afd964ea32cd37e35f76d5f5',
  // D-PROD-644 (manutenção do bem): RLS/REVOKE das tabelas novas PlanoManutencaoBem, ManutencaoBem e ManutencaoBemItem (mesmo corpo, lista nova).
  '378341df29ac16585c939ddd50e72341fb2f934931ca10d4d472729ea627dc59',
  // D-PROD-629 (tarefas longas do MAK IA): RLS/REVOKE da tabela nova TarefaAssistente (mesmo corpo, lista nova).
  'ebff89f79412a4d779027469ee1a352325c609826914415c2e0c7018bde750be',
  // D-PROD-623 (conversa do MAK IA no servidor): RLS/REVOKE da tabela nova ConversaAssistente (mesmo corpo, lista nova).
  'ac0aa69edf193dbde0a8f1a4cd56df39a6e0c275f5addf7fe21e3f979be46006',
  // D-PROD-608 (máquinas do serviço): RLS/REVOKE das tabelas novas MaquinaServico, DiarioMaquina, DiarioMaquinaProduto e ServicoConcluido (mesmo corpo, lista nova).
  'b34196e0c4927b8bbd15ccea3afee73f8caefc68b224a105faa62a40622d9cef',
  // D-PROD-592 (conhecimento do MAK IA): RLS/REVOKE das tabelas novas DocumentoConhecimento e MemoriaAssistente (mesmo corpo, lista nova).
  '21bdda28286c1f2dd0dc12bf7abdcb60216ba7c4b2c882a935b90ea9ed760a08',
  // D-PROD-591 (automações do MAK IA): RLS/REVOKE das tabelas novas Automacao e AvisoInterno (mesmo corpo, lista nova).
  'fa96e0673d845c36f0eeecf3b2f1e4923c315be7d4159045d9818ba7d4d891fd',
  // D-PROD-578 (ponto de reposição por depósito): RLS/REVOKE da tabela nova ProdutoReposicaoLocal (mesmo corpo, lista nova).
  '5cc663ff521789068ff414f635d0ce5ae7ce53e389b576f78afe40864a5ea9fb',
  // D-PROD-576 (rateio de custo na entrada): RLS/REVOKE da tabela nova EntradaEstoqueDespesa (mesmo corpo, lista nova).
  'ae31de9c1c5f3a4bff0adb9ef10410ea333651bade3fb343a5da0ba86c2d414b',
  // D-PROD-575 (MAIKE-REBANHO-LOTES-01): RLS/REVOKE da tabela nova LoteOperacional (mesmo corpo, lista nova).
  '3cc126f9bc255b9394ef978491ae3cb358edda068bdeb2258c9ef54f6726e5a4',
  // MAIKE-ID-GLOBAL: RLS/REVOKE da tabela nova registro_global (mesmo corpo, lista nova).
  'a8dfa2a7cb8bb81da8990a1477e060edb3f1c7a97ed1d766d4e87db1627fd836',
  // ATIVIDADES-E2 (Máquina e mão de obra no lançamento): RLS/REVOKE das 2 tabelas novas (mesmo corpo, lista nova).
  '2b0c5a1b086f7434286ab5763c3362ca84d413581f03fd1da20bcbca41e292cf',
  // ATIVIDADES-E1 (Produtos na atividade): RLS/REVOKE das 3 tabelas novas de produtos (mesmo corpo, lista nova).
  '80cc8cafa4aaeeed1e8256c1f176c9e3f80a71550f970292d3f845510d141ff7',
  // ATIVIDADES-C (Processo na área): RLS/REVOKE das 2 tabelas novas ProcessoArea e ProcessoAreaEtapa (mesmo corpo, lista nova).
  'c71b7cd92cdbae410f0a55987236305362903f04db5e27a0fec1837d849944d4',
  // ATIVIDADES-B (Modelo de processo): RLS/REVOKE das 2 tabelas novas ModeloProcesso e ModeloProcessoEtapa (mesmo corpo, lista nova).
  '3bb127570182d72b65a3fdda49f2e8c57631f9198bd8fb7691efc0b282875dab',
  // Rebanho por pasto × categoria, etapa 3A: RLS/REVOKE das 3 tabelas novas da migração do modelo (mesmo corpo, lista nova).
  'd7a1ba418a768c7d3f9c26b8b5824cefbed096b5c8f5bc1a56045a9fbeeaa335',
  // Rebanho por pasto × categoria, etapa 2: RLS/REVOKE da tabela nova CADANIMAISLINHA (mesmo corpo, lista nova).
  'fcecc490998d652a803fd6ceb0fd9d4bc2782a8a40ef9c02c36f54ef2f80b54d',
  // MAIKE-TAREFAS-PADRAO-CAMPO (D-PROD-392): RLS/REVOKE das 3 tabelas novas das tarefas (mesmo corpo, lista nova).
  '5b97dc7ca6130629045022fa63afdcaea3a49152fbbd8b64885370ce9306246c',
  // MAIKE-DIARIO-MAQUINA (D-PROD-323): RLS/REVOKE das 3 tabelas novas da mistura (mesmo corpo, lista nova).
  'aad031e709582b5873e4a1bf3e8c6461f5d22aa1d74f2f2a5fef8a83d8514b02',
  'b38a85816a49d2b3335e6a1bfa1098ed86ac38cc6d7e0b0bd1db979e97f770fd',
  'e6e0a232e9b893ae8bf24387e3455f89256930eef2aed29d7ac96130f4c62ae9',
  // D-PROD-146: RLS/REVOKE das três tabelas de Gestão P1 (mesmo corpo, lista nova).
  '62795ad42ff36406e413e54a16a6ee43abe93318ee4155967f57120b031d2aa3',
  // D-PROD-153: RLS/REVOKE de NaturezaFinanceira (mesmo corpo, lista nova).
  'a532c9847a550d4b19015b8b3c2914b79fffdb6ae0e259438d5133c738e416a1',
  // D-PROD-155: RLS/REVOKE das 8 tabelas da Central Única de Lançamentos (mesmo corpo, lista nova).
  '0289125dfdf6df7bccc8ca070208a4c9d1bf948fad1b341ae4d443e9f13ab4fe',
  // D-PROD-156: RLS/REVOKE de OperacaoFinanceiraItemRateio (mesmo corpo, lista nova).
  'dc05126cd737c77090c54fc04cd6f7d2ac0b7613168f13fb944a7477ca7bd576',
  // D-PROD-158 (Gestão P3-03): RLS/REVOKE de OperacaoFinanceiraEvento (mesmo corpo, lista nova).
  '20c6f9ca6b880dc26efea49c4eaaa2bf3e9b3bc43dcdd7b6a6bcaee6ff899ec9',
  // D-PROD-157 (Patrimônio P1-01): RLS/REVOKE das 10 tabelas de Patrimônio e Frota (mesmo corpo, lista nova).
  '01dbf9ae4875444fa77082d37e1b71da655f217ecc25cc95a4d1b8a4a108a0a3',
  // D-PROD-159 (Patrimônio P1-02): RLS/REVOKE das 3 tabelas de abastecimento (mesmo corpo, lista nova).
  'ac1d201b0ef75b629d018b8c3c98354eb9453d752ab5e62ee4c3edb23c14bddd',
  // D-PROD-162: RLS/REVOKE das 7 tabelas do Patrimônio simplificado (mesmo corpo, lista nova).
  '6fc88d930cdbc5038bb4d604abefb9e04d993e6e776bb851369b697a8f966a7e',
  // D-PROD-182: RLS/REVOKE de TipoAtividade (mesmo corpo, lista nova).
  '4c0ed7d900541fbd626b844308762e316a793c07dfe3fcad65118facef8f94e5',
  // D-PROD-188: RLS/REVOKE de CADESTACOES (mesmo corpo, lista nova).
  '10d6c749779b4a22ea4d7fbbdf7455da1c618b7a4981bbcf10c14391b4056f5f',
  // D-PROD-189: RLS/REVOKE de CADCURVAGANHO (mesmo corpo, lista nova).
  'eaafebfa75191f2e77bd59d6a6ecf6af2c33ee86c536c39fe2b0e881cf1680a7',
  // D-PROD-190 (Fatia C): RLS/REVOKE de ApontamentoAtividade (mesmo corpo, lista nova).
  '5da2c547f176a4c49841f52ce19922b9f7c3150d3b1851cdc8e0554e408f1867',
  // D-PROD-193: RLS/REVOKE das 2 tabelas de itens do apontamento (mesmo corpo, lista nova).
  '7aaa176ccec3645fe0730b5aaedee8882b1a276e3912f3360c8d0d2c1b67f710',
  // D-PROD-200: RLS/REVOKE de Atividade e AtividadeApontamento (mesmo corpo, lista nova).
  '8f0b1b5ccc478778e1f9aeb94945e9bfde631f4accb12a55abb09e944cc5b98c',
  // D-PROD-202 (Fatia 3): RLS/REVOKE das 3 tabelas das linhas de produto e de máquina (mesmo corpo, lista nova).
  '3991bb1cbddf3772bf580b1bf35de71580b77725d20e77c0d6df7d8a1f2e95d8',
  // D-PROD-203: RLS/REVOKE das 3 tabelas de Formulações (mesmo corpo, lista nova).
  'b04af24e7e13859c210fa6d93193be060fac3ea2f2fa90cc99f41d0ed028bfd6',
  // D-PROD-205: RLS/REVOKE da LEITURACOCHO (mesmo corpo, lista nova).
  '60149f94e07596da2c93471f82110e6f37b5f014bcf721c1dc366a2d4b4bcce8',
  // D-PROD-207 (Fatia 4): RLS/REVOKE das 4 tabelas de mão de obra e serviço (mesmo corpo, lista nova).
  '16d2680d97d675bf0bd429eaee3ebe4caf5813473c43b9564698aa15c28f8403',
  // D-PROD-215: RLS/REVOKE da CADCULTURAS (mesmo corpo, lista nova).
  'cd8830aa244ba849ca957e7d480606bcd38e093e95e028b3e31973611784ea7b',
  // D-PROD-219: RLS/REVOKE da MEDICAOFORRAGEM (mesmo corpo, lista nova).
  'b2d54fa5991b7a8200801a2cb5613fed353c1f1756d740268c27d3feadf92718',
  // D-PROD-249: RLS/REVOKE da AtividadeArea (mesmo corpo, lista nova).
  '7121f5a6d09747d8c3479411ef0be47cc92eb9a11cf59865429134b18fdd6984',
  // D-PROD-257: RLS/REVOKE das 3 tabelas das Entradas do Estoque (mesmo corpo, lista nova).
  '23ec8ff0a47da59896a7d918c156d0b654d251fdecb1e0ea15eb3451ef7d66df',
  // D-PROD-259: RLS/REVOKE do cadastro de motivos de entrada (mesmo corpo, lista nova).
  '82d403a361510ea74e0216379f21912e5a4b68493eac13786fbbb9334f8c0f70',
  // D-PROD-264: RLS/REVOKE das 4 tabelas da saída manual do Estoque (mesmo corpo, lista nova).
  'c0806122464b767913dd451fb066b803fb13451923a10b75462fc96038feffe3',
  // D-PROD-272: RLS/REVOKE das 3 tabelas do ajuste de inventário (mesmo corpo, lista nova).
  '4825a207a444b5b3bff8ac669e4e6e4a4db95d5aebd68986125bc8db00094fb8',
  // D-PROD-274: RLS/REVOKE da AtividadePlantio (mesmo corpo, lista nova).
  'e47bfde02699052ca52f4c6c750e9f28aec247d1fcaf5c2c308a05e006799765',
  // D-PROD-276: RLS/REVOKE do Planejamento e da PlanejamentoArea (mesmo corpo, lista nova).
  '3dd03bb8d852888ae7f058ec6eb8c6304f93d3dcdb3f4e946d03413a5565c654',
  // D-PROD-288: RLS/REVOKE da ProdutoUnidadeConversao (mesmo corpo, lista nova).
  '6518df2877f62ef12dac0f111dbe514254272d7086e8c3d252be96fd66a683af',
]);

/**
 * D-PROD-162: migrations CONTRACT aprovadas pelo proprietário (exceção à D-PROD-72/D-PROD-107). Fechado: nova entrada
 * exige decisão. Na ordem: D-PROD-162, D-PROD-183, D-PROD-187, D-PROD-194, D-PROD-195, D-PROD-197,
 * D-PROD-200 (a primeira no formato CONVERSÃO: campo `conversao`, opcional; sem ele, o formato de sempre), D-PROD-208
 * (a primeira com `drop_no_fim` sem conversão: a cauda são só os DROP, depois dos `alter_antigas` e do resto),
 * D-PROD-209 (formato de sempre: só a troca de um CHECK em tabela antiga, sem DROP TABLE e sem resto), D-PROD-210
 * (formato de sempre: a base do consumo nas 3 tabelas VAZIAS das Formulações, sem DROP TABLE e sem resto), D-PROD-211
 * (formato de sempre: colunas, NOT NULL, backfill, CHECKs e FKs pinados em tabela antiga; no resto, só índices),
 * D-PROD-216 (formato de sempre: a coluna, o UNIQUE e a FK aditivos da Área ligada à Cultura; no resto, só o índice) e
 * D-PROD-217 (formato de sempre: o UNIQUE e a FK recriada do reforço, pinados em tabelas antigas, sem DROP TABLE e sem
 * resto) e D-PROD-249 (formato CONVERSÃO sem DROP: a coluna nova em tabela antiga, a tabela nova no resto e, na cauda,
 * o backfill e a FK composta para a tabela nova, que só existe depois do resto) e D-PROD-259 (formato de sempre: CHECKs
 * trocados, colunas e FKs para tabelas antigas pinados nas Entradas VAZIAS; no resto, a tabela nova dos motivos, a coluna
 * e a FK para ela e os índices), D-PROD-265 (formato de sempre, aditivo: a data de término e o CHECK no apontamento),
 * D-PROD-282 (formato de sempre, aditivo: o controle de lote), D-PROD-288 (formato CONVERSÃO sem DROP: as unidades de
 * conversão, os CHECKs de unidade alargados e a cópia na cauda), D-PROD-371 (formato de sempre, sem DROP TABLE e sem
 * resto: os 6 CHECKs de unidade alargados) e D-PROD-383 (a segunda com `drop_no_fim` sem conversão, como a D-PROD-208:
 * depois das 7 instruções em AbastecimentoBem, os 16 DROP TABLE das atividades no fim; sem resto) e D-PROD-411 (formato de
 * sempre, sem resto: os 3 DROP TABLE do rastreio da migração do rebanho e as 37 instruções da etapa 3B-2 — backfill das
 * linhas, DELETE das posições antigas, RENAME Lote → CADANIMAIS, DROP COLUMN, NOT NULL, UNIQUE, FK e CHECK) e D-PROD-413
 * (formato de sempre, sem DROP TABLE e sem resto: a ativação das fazendas vazias, a FK, os 3 índices e as 10 colunas
 * do saldo e do nome do cabeçalho da entrada; a FK, o índice e as 2 colunas de lote da tarefa) e D-PROD-415 (formato
 * de sempre, sem DROP e sem resto: os RENAME das 4 colunas da entrada para os nomes do plano, do índice único do número
 * e da FK da área) e D-PROD-442 (formato de sempre, sem DROP TABLE e sem resto: o CHECK e a coluna "acesso" da leitura
 * de cocho) e D-PROD-531 (formato de sempre, aditivo: o lançamento avulso de atividade; no resto, só os 2 índices) e
 * D-PROD-552 (formato de sempre, sem DROP TABLE e sem resto: o custo do estoque com 8 casas) e D-PROD-560 (formato de
 * sempre, aditivo: o lançamento sem áreas e a máquina sem horas; no resto, só o índice) e D-PROD-574 (formato de sempre,
 * sem DROP TABLE e sem resto: os 2 DROP INDEX do par da entrada e da saída) e D-PROD-608 (formato de sempre, aditivo: as
 * 7 colunas, as 3 FKs e o CHECK das máquinas do serviço em tabela antiga; no resto, as 4 tabelas novas e os índices) e
 * D-PROD-703 (formato de sempre, aditivo: o bloco pinado tira do papel do servidor UPDATE, DELETE e TRUNCATE nas 4 tabelas de
 * registro; sem `alter_antigas`; no resto, 5 índices não únicos e 6 colunas anuláveis).
 * D-PROD-731 (formato de sempre, aditivo: as 14 colunas, os 3 CHECKs, o UNIQUE e o índice parcial das automações com
 * condição em 2 tabelas antigas; no resto, as 6 tabelas novas).
 * D-PROD-818 (formato de sempre, só alarga: o tipo do arquivo e o CHECK dele nos registros do MAK Studio; sem resto).
 * D-PROD-869 (formato de sempre, só acrescenta: duas colunas e o CHECK do efeito nos registros do MAK Studio; sem resto).
 * D-PROD-870 (formato de sempre, só acrescenta: uma coluna e a FK dela na manutenção; o resto é o índice).
 * São trinta e seis.
 */
export const MIGRATIONS_CONTRACT_APROVADAS = Object.freeze({
  '20261110300000_patrimonio_simplifica': Object.freeze({
    decisao: 'D-PROD-162',
    guarda_sha256: '28d6c422968d961bbecd40459a7e6a337f36b9d66c121982f9c295065c149046',
    drop: Object.freeze(['AbastecimentoBemConsumoLote', 'AbastecimentoBem', 'ConversaoCombustivelProduto', 'TipoCombustivelProduto',
      'TanqueBemCombustivel', 'TanqueBem', 'MedicaoBem', 'BemPatrimonial', 'TipoPatrimonialPerfil', 'TipoPatrimonial',
      'FamiliaPatrimonial', 'PerfilMedicao', 'TipoCombustivel']),
    literais_guarda: Object.freeze(['CONFIRMADO']),
    // Únicas instruções permitidas em tabela antiga: só ALARGAM os 2 CHECKs da P3-01 (:355, :361) para aceitar 'L' (D1).
    // Texto normalizado (espaços colapsados, sem o ';'), conferido na ordem, logo depois dos DROP.
    alter_antigas: Object.freeze([
      'ALTER TABLE "OperacaoFinanceiraItem" DROP CONSTRAINT "OperacaoFinanceiraItem_unidade_check"',
      'ALTER TABLE "OperacaoFinanceiraItem" ADD CONSTRAINT "OperacaoFinanceiraItem_unidade_check" CHECK ("unidade" IN (\'KG\', \'SACO\', \'UN\', \'L\'))',
      'ALTER TABLE "OperacaoFinanceiraItem" DROP CONSTRAINT "OperacaoFinanceiraItem_forma_check"',
      'ALTER TABLE "OperacaoFinanceiraItem" ADD CONSTRAINT "OperacaoFinanceiraItem_forma_check" CHECK (("tipo_item" = \'MERCADORIA\' AND "produto_id" IS NOT NULL AND "local_estoque_id" IS NOT NULL AND "unidade" IN (\'KG\', \'SACO\', \'L\') AND "fator_kg" IS NOT NULL AND "fator_kg" > 0 AND "quantidade_estoque" IS NOT NULL AND "quantidade_estoque" > 0) OR ("tipo_item" = \'SERVICO\' AND "produto_id" IS NULL AND "local_estoque_id" IS NULL AND "descricao" IS NOT NULL AND "unidade" = \'UN\' AND "fator_kg" IS NULL AND "quantidade_estoque" IS NULL AND "movimentacao_estoque_id" IS NULL AND "estoque_lote_nota_id" IS NULL AND "movimentacao_estorno_id" IS NULL))',
    ]),
  }),
  // D-PROD-183: remoção física das 4 colunas dormentes de TipoTarefa (saíram do cadastro na D-PROD-181).
  // Sem DROP TABLE e sem tabela nova: depois da guarda, EXATAMENTE os 4 DROP COLUMN, nesta ordem
  // (texto pinado; CASCADE, IF EXISTS, outra coluna ou outra tabela → CONTRACT_ALTER_FORA_DO_CONTRATO).
  '20261113200000_tipo_tarefa_drop_colunas': Object.freeze({
    decisao: 'D-PROD-183',
    guarda_sha256: '35e1a698b0567bf07f9e99943f7181a3a6ee8b1e03ea2ff423a939e755984878',
    drop: Object.freeze([]),
    literais_guarda: Object.freeze(['TipoTarefa']),
    alter_antigas: Object.freeze([
      'ALTER TABLE "TipoTarefa" DROP COLUMN "exige_area"',
      'ALTER TABLE "TipoTarefa" DROP COLUMN "pode_ter_produto"',
      'ALTER TABLE "TipoTarefa" DROP COLUMN "pode_ter_maquina"',
      'ALTER TABLE "TipoTarefa" DROP COLUMN "pode_ter_implemento"',
    ]),
  }),
  // D-PROD-187: remoção física das 15 colunas dormentes de CategoriaManejo (saíram do cadastro na D-PROD-186) e do
  // vínculo com o ícone oficial (emenda do proprietário), e o nome físico novo da tabela, CADCATEGORIA (o model Prisma
  // continua CategoriaManejo, com @@map). Sem DROP TABLE e sem tabela nova: depois da guarda, EXATAMENTE as 23
  // instruções abaixo, nesta ordem (texto pinado; CASCADE, IF EXISTS, RENAME para outro nome, RENAME COLUMN, outra
  // coluna ou outra tabela → CONTRACT_ALTER_FORA_DO_CONTRATO). A guarda só cita CategoriaManejo e CADCATEGORIA.
  '20261113500000_categoria_manejo_cadcategoria': Object.freeze({
    decisao: 'D-PROD-187',
    guarda_sha256: '0efa2ef32dd4faf3d2419896521a6a62552f89c1af8d151b6cf1eb2495c3e384',
    drop: Object.freeze([]),
    literais_guarda: Object.freeze(['CategoriaManejo', 'CADCATEGORIA']),
    alter_antigas: Object.freeze([
      'ALTER TABLE "CategoriaManejo" DROP CONSTRAINT "CategoriaManejo_catalogo_categoria_visual_id_fkey"',
      'DROP INDEX "CategoriaManejo_cliente_id_catalogo_categoria_visual_id_idx"',
      'ALTER TABLE "CategoriaManejo" DROP COLUMN "raca"',
      'ALTER TABLE "CategoriaManejo" DROP COLUMN "categoria_oficial"',
      'ALTER TABLE "CategoriaManejo" DROP COLUMN "ganho_peso_anual_kg"',
      'ALTER TABLE "CategoriaManejo" DROP COLUMN "gmd_janeiro"',
      'ALTER TABLE "CategoriaManejo" DROP COLUMN "gmd_fevereiro"',
      'ALTER TABLE "CategoriaManejo" DROP COLUMN "gmd_marco"',
      'ALTER TABLE "CategoriaManejo" DROP COLUMN "gmd_abril"',
      'ALTER TABLE "CategoriaManejo" DROP COLUMN "gmd_maio"',
      'ALTER TABLE "CategoriaManejo" DROP COLUMN "gmd_junho"',
      'ALTER TABLE "CategoriaManejo" DROP COLUMN "gmd_julho"',
      'ALTER TABLE "CategoriaManejo" DROP COLUMN "gmd_agosto"',
      'ALTER TABLE "CategoriaManejo" DROP COLUMN "gmd_setembro"',
      'ALTER TABLE "CategoriaManejo" DROP COLUMN "gmd_outubro"',
      'ALTER TABLE "CategoriaManejo" DROP COLUMN "gmd_novembro"',
      'ALTER TABLE "CategoriaManejo" DROP COLUMN "gmd_dezembro"',
      'ALTER TABLE "CategoriaManejo" DROP COLUMN "catalogo_categoria_visual_id"',
      'ALTER TABLE "CategoriaManejo" RENAME TO "CADCATEGORIA"',
      'ALTER TABLE "CADCATEGORIA" RENAME CONSTRAINT "CategoriaManejo_pkey" TO "CADCATEGORIA_pkey"',
      'ALTER INDEX "CategoriaManejo_cliente_id_id_key" RENAME TO "CADCATEGORIA_cliente_id_id_key"',
      'ALTER INDEX "CategoriaManejo_cliente_id_empresa_id_idx" RENAME TO "CADCATEGORIA_cliente_id_empresa_id_idx"',
      'ALTER TABLE "CADCATEGORIA" RENAME CONSTRAINT "CategoriaManejo_cliente_id_fkey" TO "CADCATEGORIA_cliente_id_fkey"',
    ]),
  }),
  // D-PROD-194: a Curva de Ganho passa de 3 GMD por estação para 12 GMD mensais. A guarda só
  // aceita CADCURVAGANHO VAZIA, com as 3 colunas por estação; depois dela, EXATAMENTE o
  // DROP TABLE "CADCURVAGANHO" e, no resto, a mesma tabela recriada (allowlist EXPAND),
  // com o RLS de corpo já aprovado na D-PROD-189. Nenhuma outra tabela é tocada.
  '20261114100000_cadcurvaganho_mensal': Object.freeze({
    decisao: 'D-PROD-194',
    guarda_sha256: '3cd5adc49d6e0cab0e155b190d7c095a419b7ddbb0ef617bc5000bc9bdfb0b6d',
    drop: Object.freeze(['CADCURVAGANHO']),
    literais_guarda: Object.freeze([]),
    alter_antigas: Object.freeze([]),
  }),
  // D-PROD-195: a Categoria de Manejo ganha a curva de ganho OBRIGATÓRIA, da mesma fazenda. A guarda exige
  // exatamente uma 'CURVA PADRÃO' em cada fazenda com categoria; depois dela, EXATAMENTE as 5 instruções abaixo
  // (texto pinado: a coluna, a ligação das categorias existentes à CURVA PADRÃO da fazenda, o NOT NULL, o UNIQUE
  // (cliente_id, empresa_id, id) que a FK composta exige em CADCURVAGANHO e a FK). No resto, só o índice não-único.
  '20261114200000_cadcategoria_curva_ganho': Object.freeze({
    decisao: 'D-PROD-195',
    guarda_sha256: '292d2446635c3178f10af0d24c33df0d92513f3725efb1ed2059ccc713cb63a8',
    drop: Object.freeze([]),
    literais_guarda: Object.freeze(['CADCATEGORIA', 'CADCURVAGANHO']),
    alter_antigas: Object.freeze([
      'ALTER TABLE "CADCATEGORIA" ADD COLUMN "curva_ganho_id" VARCHAR(64)',
      'UPDATE "CADCATEGORIA" AS c SET "curva_ganho_id" = k."id" FROM "CADCURVAGANHO" AS k WHERE k."cliente_id" = c."cliente_id" AND k."empresa_id" = c."empresa_id" AND k."nome" = \'CURVA PADRÃO\'',
      'ALTER TABLE "CADCATEGORIA" ALTER COLUMN "curva_ganho_id" SET NOT NULL',
      'CREATE UNIQUE INDEX "CADCURVAGANHO_cliente_id_empresa_id_id_key" ON "CADCURVAGANHO"("cliente_id", "empresa_id", "id")',
      'ALTER TABLE "CADCATEGORIA" ADD CONSTRAINT "CADCATEGORIA_cliente_id_empresa_id_curva_ganho_id_fkey" FOREIGN KEY ("cliente_id", "empresa_id", "curva_ganho_id") REFERENCES "CADCURVAGANHO"("cliente_id", "empresa_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE',
    ]),
  }),
  // D-PROD-197: o Tipo de Atividade ganha os padrões e as flags. A mudança é ADITIVA: nenhuma linha muda de valor,
  // nenhuma coluna existente é tocada, nenhuma tabela é criada ou apagada, nenhum DROP. Só é CONTRACT porque a allowlist
  // EXPAND recusa, em tabela antiga, coluna NOT NULL DEFAULT (as 8 flags), FK para tabela ANTIGA (CentroCusto,
  // CentroResultado e UnidadeMedida) e CHECK — o mesmo caminho dos alargamentos de CHECK da D-PROD-162. Depois da
  // guarda, EXATAMENTE as 18 instruções abaixo, nesta ordem: 13 ADD COLUMN (5 anuláveis sem DEFAULT e as 8 flags), 3 FKs
  // compostas pelo tenant com RESTRICT e 2 CHECKs (texto pinado: outro tipo, NULL/DEFAULT trocado, outra coluna, outra
  // tabela ou alvo, SET NULL/CASCADE, NOT VALID, CHECK diferente, uma a mais na sequência, faltando ou fora de ordem →
  // CONTRACT_ALTER_FORA_DO_CONTRATO). O resto são os 3 CREATE INDEX não-únicos pela allowlist EXPAND, que continua
  // recusando UNIQUE, ALTER COLUMN, DML e qualquer outra coisa em TipoAtividade. A guarda só cita TipoAtividade e os
  // três alvos das FKs. As 13 colunas aparecem em `contract[].colunas_adicionadas` e as 5 constraints em
  // `constraints_adicionadas` (não em `colunas_novas_em_tabelas_antigas`, que é do caminho EXPAND e libera FK para
  // tabela nova, nem em `constraints_alargadas`: nada aqui alarga constraint existente).
  '20261114300000_tipo_atividade_defaults': Object.freeze({
    decisao: 'D-PROD-197',
    guarda_sha256: 'e15780190baf9494f20535c2e3ced21eb20ea6b8f362eeac0b2477dcf6dab3b0',
    drop: Object.freeze([]),
    literais_guarda: Object.freeze(['TipoAtividade', 'CentroCusto', 'CentroResultado', 'UnidadeMedida']),
    alter_antigas: Object.freeze([
      'ALTER TABLE "TipoAtividade" ADD COLUMN "categoria" VARCHAR(24)',
      'ALTER TABLE "TipoAtividade" ADD COLUMN "centro_custo_padrao_id" VARCHAR(64)',
      'ALTER TABLE "TipoAtividade" ADD COLUMN "centro_resultado_padrao_id" VARCHAR(64)',
      'ALTER TABLE "TipoAtividade" ADD COLUMN "unidade_producao_id" VARCHAR(64)',
      'ALTER TABLE "TipoAtividade" ADD COLUMN "coeficiente_padrao" DECIMAL(14,4)',
      'ALTER TABLE "TipoAtividade" ADD COLUMN "exige_area" BOOLEAN NOT NULL DEFAULT false',
      'ALTER TABLE "TipoAtividade" ADD COLUMN "exige_safra" BOOLEAN NOT NULL DEFAULT false',
      'ALTER TABLE "TipoAtividade" ADD COLUMN "exige_maquina" BOOLEAN NOT NULL DEFAULT false',
      'ALTER TABLE "TipoAtividade" ADD COLUMN "permite_implemento" BOOLEAN NOT NULL DEFAULT false',
      'ALTER TABLE "TipoAtividade" ADD COLUMN "permite_produto" BOOLEAN NOT NULL DEFAULT false',
      'ALTER TABLE "TipoAtividade" ADD COLUMN "permite_servico" BOOLEAN NOT NULL DEFAULT false',
      'ALTER TABLE "TipoAtividade" ADD COLUMN "permite_mao_obra" BOOLEAN NOT NULL DEFAULT false',
      'ALTER TABLE "TipoAtividade" ADD COLUMN "exige_producao" BOOLEAN NOT NULL DEFAULT false',
      'ALTER TABLE "TipoAtividade" ADD CONSTRAINT "TipoAtividade_cliente_id_centro_custo_padrao_id_fkey" FOREIGN KEY ("cliente_id", "centro_custo_padrao_id") REFERENCES "CentroCusto"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE',
      'ALTER TABLE "TipoAtividade" ADD CONSTRAINT "TipoAtividade_cliente_id_centro_resultado_padrao_id_fkey" FOREIGN KEY ("cliente_id", "centro_resultado_padrao_id") REFERENCES "CentroResultado"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE',
      'ALTER TABLE "TipoAtividade" ADD CONSTRAINT "TipoAtividade_cliente_id_unidade_producao_id_fkey" FOREIGN KEY ("cliente_id", "unidade_producao_id") REFERENCES "UnidadeMedida"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE',
      'ALTER TABLE "TipoAtividade" ADD CONSTRAINT "TipoAtividade_categoria_check" CHECK ("categoria" IN (\'PREPARO_SOLO\', \'PLANTIO\', \'TRATO_CULTURAL\', \'APLICACAO\', \'COLHEITA\', \'PASTAGEM\', \'BENFEITORIA\', \'MANEJO_ANIMAL\', \'OUTROS\'))',
      'ALTER TABLE "TipoAtividade" ADD CONSTRAINT "TipoAtividade_coeficiente_padrao_check" CHECK ("coeficiente_padrao" > 0)',
    ]),
  }),
  // D-PROD-200: a atividade vira CABEÇALHO e o apontamento de hoje vira FILHO dela. Formato CONVERSÃO: a guarda (hash
  // pinado) confere as 3 tabelas antigas e as trava em ACCESS EXCLUSIVE antes de conferir os itens de custo e as fatias
  // FIFO vazios, os campos sem lugar no modelo novo vazios, os status e o contador; nenhuma instrução em tabela antiga
  // logo depois dela; no resto, Atividade e AtividadeApontamento pela allowlist EXPAND (CREATE TABLE, índices, CHECKs,
  // FKs e o RLS de corpo novo); depois EXATAMENTE as 3 instruções `conversao` (texto pinado: cada linha antiga vira
  // uma Atividade, com id 'atv_' || id antigo e o mesmo número, e um AtividadeApontamento filho com o mesmo id; o
  // contador passa para a entidade Atividade) e, por ÚLTIMO, EXATAMENTE os 3 DROP TABLE, filhas primeiro. A guarda só
  // cita as 3 removidas, as 2 criadas no resto e os literais abaixo. As 3 instruções aparecem em `contract[].conversoes`.
  '20261114500000_atividade_cabecalho': Object.freeze({
    decisao: 'D-PROD-200',
    guarda_sha256: '6d192b5423d728d425d20d4a98d28335b7617a6261ae96999162a71578856f64',
    drop: Object.freeze(['ApontamentoAtividadeItemConsumoLote', 'ApontamentoAtividadeItem', 'ApontamentoAtividade']),
    literais_guarda: Object.freeze(['CONFIRMADO', 'CANCELADO', 'EntidadeCodigoSequencia']),
    alter_antigas: Object.freeze([]),
    conversao: Object.freeze([
      [
        'INSERT INTO "Atividade" ("id", "cliente_id", "empresa_id", "numero", "nome", "tipo_atividade_id", "tipo_atividade_nome",',
        '"grupo_atividade_id", "grupo_atividade_nome", "area_id", "setor_id", "setor_nome", "bem_id", "safra_ciclo",',
        '"centro_custo_id", "centro_resultado_id", "unidade_producao_id", "unidade_producao_sigla", "data_inicio",',
        '"area_executada", "quantidade_produzida", "lancamento_tarefa_id", "status", "cancelada_em",',
        '"cancelado_por_usuario_id", "motivo_cancelamento", "criado_por_usuario_id", "versao", "createdAt", "updatedAt")',
        'SELECT \'atv_\' || a."id", a."cliente_id", a."empresa_id", a."numero",',
        'left(a."tipo_atividade_nome" || \' (apontamento nº \' || a."numero" || \')\', 120), a."tipo_atividade_id",',
        'a."tipo_atividade_nome", a."grupo_atividade_id", a."grupo_atividade_nome", a."area_id", ar."setor_id",',
        'ar."setor_nome", a."bem_id", a."safra_ciclo", a."centro_custo_id", a."centro_resultado_id", NULL,',
        'a."unidade_producao", a."data_operacional", NULL,',
        'CASE WHEN a."status" = \'CONFIRMADO\' THEN a."quantidade_produzida" END, a."lancamento_tarefa_id",',
        'CASE WHEN a."status" = \'CANCELADO\' THEN \'CANCELADA\' ELSE \'ABERTA\' END, a."cancelado_em",',
        'a."cancelado_por_usuario_id", a."motivo_cancelamento", a."criado_por_usuario_id", 1, a."createdAt", a."updatedAt"',
        'FROM "ApontamentoAtividade" AS a',
        'LEFT JOIN "AreaPastagem" AS ar ON ar."cliente_id" = a."cliente_id" AND ar."id" = a."area_id"',
      ].join(' '),
      [
        'INSERT INTO "AtividadeApontamento" ("id", "cliente_id", "empresa_id", "atividade_id", "data_operacional", "turno",',
        '"sequencia", "operador_usuario_id", "area_executada_dia", "quantidade_produzida_dia", "observacao", "origem",',
        '"status", "cancelado_em", "cancelado_por_usuario_id", "motivo_cancelamento", "criado_por_usuario_id", "versao",',
        '"createdAt", "updatedAt")',
        'SELECT a."id", a."cliente_id", a."empresa_id", \'atv_\' || a."id", a."data_operacional", NULL, 1,',
        'a."operador_usuario_id", NULL, a."quantidade_produzida", a."observacao", \'WEB\', a."status", a."cancelado_em",',
        'a."cancelado_por_usuario_id", a."motivo_cancelamento", a."criado_por_usuario_id", a."versao", a."createdAt",',
        'a."updatedAt"',
        'FROM "ApontamentoAtividade" AS a',
      ].join(' '),
      'UPDATE "EntidadeCodigoSequencia" SET "entidade" = \'Atividade\', "updatedAt" = CURRENT_TIMESTAMP WHERE "entidade" = \'ApontamentoAtividade\'',
    ]),
  }),
  // D-PROD-208: o funcionário deixa de ser cadastro próprio e vira PAPEL do parceiro; a linha de mão de obra aponta para o
  // parceiro (funcionário ou terceiro). CONTRACT condicionado a tabelas VAZIAS: a guarda (hash pinado) confere o estado
  // da Fatia 4 e trava Funcionario e AtividadeApontamentoMaoObra em ACCESS EXCLUSIVE antes de conferir que as duas estão
  // vazias. Depois dela, EXATAMENTE as 12 instruções abaixo, nesta ordem (texto pinado): sai o vínculo com o funcionário
  // (FK, índice e coluna), entram parceiro_id e origem NOT NULL sem DEFAULT (só porque a tabela está vazia), as 4 colunas
  // anuláveis do papel em Fornecedor, os 2 CHECKs e a FK composta pelo tenant, RESTRICT, para Fornecedor (tabela antiga).
  // No resto, só o índice não-único da FK nova (allowlist EXPAND). `drop_no_fim`: o DROP TABLE "Funcionario" é a ÚLTIMA
  // instrução (no início ele falharia: a FK da linha de mão de obra ainda o referencia). Nenhuma conversão: não há dado.
  // A guarda só cita a removida, as duas tabelas antigas tocadas e nenhum outro literal.
  '20261116000000_mao_obra_parceiro': Object.freeze({
    decisao: 'D-PROD-208',
    guarda_sha256: '9ec960b559bb4173342ed76302c828b04b207f07381f5f39b74aea606751d387',
    drop: Object.freeze(['Funcionario']),
    drop_no_fim: true,
    literais_guarda: Object.freeze(['AtividadeApontamentoMaoObra', 'Fornecedor']),
    alter_antigas: Object.freeze([
      'ALTER TABLE "AtividadeApontamentoMaoObra" DROP CONSTRAINT "AtividadeApontamentoMaoObra_funcionario_fkey"',
      'DROP INDEX "AtividadeApontamentoMaoObra_cliente_id_empresa_id_funcionar_idx"',
      'ALTER TABLE "AtividadeApontamentoMaoObra" DROP COLUMN "funcionario_id"',
      'ALTER TABLE "AtividadeApontamentoMaoObra" ADD COLUMN "parceiro_id" VARCHAR(64) NOT NULL',
      'ALTER TABLE "AtividadeApontamentoMaoObra" ADD COLUMN "origem" VARCHAR(12) NOT NULL',
      'ALTER TABLE "Fornecedor" ADD COLUMN "funcionario_tipo" VARCHAR(16)',
      'ALTER TABLE "Fornecedor" ADD COLUMN "funcionario_cargo" VARCHAR(120)',
      'ALTER TABLE "Fornecedor" ADD COLUMN "funcionario_custo_hora" DECIMAL(14,4)',
      'ALTER TABLE "Fornecedor" ADD COLUMN "funcionario_custo_diaria" DECIMAL(14,4)',
      'ALTER TABLE "Fornecedor" ADD CONSTRAINT "Fornecedor_funcionario_check" CHECK (("funcionario_tipo" IS NULL OR "funcionario_tipo" IN (\'MENSALISTA\', \'DIARISTA\', \'TAREFEIRO\')) AND ("funcionario_custo_hora" IS NULL OR "funcionario_custo_hora" >= 0) AND ("funcionario_custo_diaria" IS NULL OR "funcionario_custo_diaria" >= 0))',
      'ALTER TABLE "AtividadeApontamentoMaoObra" ADD CONSTRAINT "AtividadeApontamentoMaoObra_origem_check" CHECK ("origem" IN (\'FUNCIONARIO\', \'TERCEIRO\'))',
      'ALTER TABLE "AtividadeApontamentoMaoObra" ADD CONSTRAINT "AtividadeApontamentoMaoObra_parceiro_fkey" FOREIGN KEY ("cliente_id", "parceiro_id") REFERENCES "Fornecedor"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE',
    ]),
  }),
  // D-PROD-209: o tipo do funcionário passa a ser Mensalista, Diarista ou Terceirizado. Sem DROP TABLE e sem tabela nova:
  // depois da guarda (hash pinado; confere que "Fornecedor" existe e que o CHECK ainda tem TAREFEIRO e trava "Fornecedor"
  // em ACCESS EXCLUSIVE antes de conferir que nenhum parceiro tem funcionario_tipo = TAREFEIRO), EXATAMENTE as 2
  // instruções abaixo, nesta ordem (texto pinado): sai o CHECK e volta igual, com TERCEIRIZADO no lugar de TAREFEIRO
  // (o descritor o declara em `constraints_alargadas`: mesmo nome, recriado). Resto vazio. A guarda só cita "Fornecedor"
  // e o valor que sai, 'TAREFEIRO'.
  '20261116100000_funcionario_tipo_terceirizado': Object.freeze({
    decisao: 'D-PROD-209',
    guarda_sha256: '93612d85d6cc9ec3c39b9586619deedb8db72e5198d1ab64fa3ee9d8e911cca9',
    drop: Object.freeze([]),
    literais_guarda: Object.freeze(['Fornecedor', 'TAREFEIRO']),
    alter_antigas: Object.freeze([
      'ALTER TABLE "Fornecedor" DROP CONSTRAINT "Fornecedor_funcionario_check"',
      'ALTER TABLE "Fornecedor" ADD CONSTRAINT "Fornecedor_funcionario_check" CHECK (("funcionario_tipo" IS NULL OR "funcionario_tipo" IN (\'MENSALISTA\', \'DIARISTA\', \'TERCEIRIZADO\')) AND ("funcionario_custo_hora" IS NULL OR "funcionario_custo_hora" >= 0) AND ("funcionario_custo_diaria" IS NULL OR "funcionario_custo_diaria" >= 0))',
    ]),
  }),
  // D-PROD-210: a Formulação ganha a BASE DO CONSUMO — % do peso vivo (PV) ou gramas por cabeça por dia (G_CAB_DIA), uma
  // por formulação, sem mistura. É CONTRACT porque a allowlist EXPAND recusa, em tabela antiga, coluna NOT NULL DEFAULT,
  // ALTER COLUMN, DROP CONSTRAINT e CHECK. A guarda (hash pinado) trava as 3 tabelas de Formulações e exige as 3 VAZIAS
  // (o proprietário autorizou: "os dados eram só teste"; em produção estavam com 0 linhas) — nenhum dado é migrado.
  // Depois dela, EXATAMENTE as 7 instruções abaixo, nesta ordem (texto pinado): a coluna base_consumo, o %PV padrão
  // anulável, o CHECK do %PV padrão trocado pelo CHECK por base, a coluna g_cab_dia da regra e o CHECK da forma da
  // regra recriado (consome com %PV OU com gramas, nunca os dois). Não há resto. A guarda só cita as 3 tabelas.
  '20261116200000_formulacao_base_consumo': Object.freeze({
    decisao: 'D-PROD-210',
    guarda_sha256: 'a66ff13e8427efbe7d434d286459a0354e8331b10a1c5afd9953b83464184819',
    drop: Object.freeze([]),
    literais_guarda: Object.freeze(['CADFORMULACAO', 'CADFORMULACAOINGREDIENTE', 'CADFORMULACAOREGRA']),
    alter_antigas: Object.freeze([
      'ALTER TABLE "CADFORMULACAO" ADD COLUMN "base_consumo" VARCHAR(16) NOT NULL DEFAULT \'PV\'',
      'ALTER TABLE "CADFORMULACAO" ALTER COLUMN "percentual_pv_padrao" DROP NOT NULL',
      'ALTER TABLE "CADFORMULACAO" DROP CONSTRAINT "CADFORMULACAO_percentual_pv_padrao_check"',
      'ALTER TABLE "CADFORMULACAO" ADD CONSTRAINT "CADFORMULACAO_base_consumo_check" CHECK (("base_consumo" = \'PV\' AND "percentual_pv_padrao" IS NOT NULL AND "percentual_pv_padrao" > 0 AND "percentual_pv_padrao" <= 5) OR ("base_consumo" = \'G_CAB_DIA\' AND "percentual_pv_padrao" IS NULL AND "consumo_objetivo_g_cab_dia" IS NOT NULL AND "consumo_objetivo_g_cab_dia" > 0))',
      'ALTER TABLE "CADFORMULACAOREGRA" ADD COLUMN "g_cab_dia" DECIMAL(10,2)',
      'ALTER TABLE "CADFORMULACAOREGRA" DROP CONSTRAINT "CADFORMULACAOREGRA_forma_check"',
      'ALTER TABLE "CADFORMULACAOREGRA" ADD CONSTRAINT "CADFORMULACAOREGRA_forma_check" CHECK (("consome" = false AND "percentual_pv" IS NULL AND "g_cab_dia" IS NULL) OR ("consome" = true AND "percentual_pv" IS NOT NULL AND "percentual_pv" > 0 AND "percentual_pv" <= 5 AND "g_cab_dia" IS NULL) OR ("consome" = true AND "percentual_pv" IS NULL AND "g_cab_dia" IS NOT NULL AND "g_cab_dia" > 0))',
    ]),
  }),
  // D-PROD-211 (Fatia 5): o abastecimento ligado à atividade. Sem DROP TABLE e sem tabela nova: depois da guarda (hash
  // pinado; confere que as 5 tabelas existem, que nenhuma coluna nova existe, que local e movimento ainda são NOT NULL,
  // que o CHECK de status ainda é o antigo e que os 3 CHECKs novos não existem, e trava "AbastecimentoBem" em ACCESS
  // EXCLUSIVE), EXATAMENTE as 18 instruções abaixo, nesta ordem (texto pinado): 7 ADD COLUMN (origem NOT NULL DEFAULT
  // 'ESTOQUE' e intervalo_confiavel NOT NULL DEFAULT false; as outras 5 anuláveis, sem DEFAULT), os 2 DROP NOT NULL, o
  // UPDATE que traz o centro de custo do bem para as linhas existentes, o CHECK de status recriado (o estorno exigido só
  // na origem ESTOQUE; o descritor o declara em `constraints_alargadas`), os 3 CHECKs novos (origem, apontamento ⇒
  // atividade, leitura anterior/delta/intervalo) e as 3 FKs compostas pelo tenant e pela empresa, RESTRICT. O resto são
  // os 3 CREATE INDEX não-únicos pela allowlist EXPAND, que continua recusando UNIQUE, ALTER COLUMN, DML e qualquer outra
  // coisa em AbastecimentoBem. A guarda só cita as 5 tabelas.
  '20261116300000_abastecimento_atividade': Object.freeze({
    decisao: 'D-PROD-211',
    guarda_sha256: '3f5a3a37959e571e3d2ee68cd2ec87e15138aa1b59903db0f13dbe4c90b502fa',
    drop: Object.freeze([]),
    literais_guarda: Object.freeze(['AbastecimentoBem', 'Atividade', 'AtividadeApontamento', 'CentroCusto', 'BemPatrimonial']),
    alter_antigas: Object.freeze([
      'ALTER TABLE "AbastecimentoBem" ADD COLUMN "origem" VARCHAR(8) NOT NULL DEFAULT \'ESTOQUE\'',
      'ALTER TABLE "AbastecimentoBem" ADD COLUMN "atividade_id" VARCHAR(64)',
      'ALTER TABLE "AbastecimentoBem" ADD COLUMN "apontamento_id" VARCHAR(64)',
      'ALTER TABLE "AbastecimentoBem" ADD COLUMN "centro_custo_id" VARCHAR(64)',
      'ALTER TABLE "AbastecimentoBem" ADD COLUMN "medidor_leitura_anterior" DECIMAL(14,4)',
      'ALTER TABLE "AbastecimentoBem" ADD COLUMN "medidor_delta" DECIMAL(14,4)',
      'ALTER TABLE "AbastecimentoBem" ADD COLUMN "intervalo_confiavel" BOOLEAN NOT NULL DEFAULT false',
      'ALTER TABLE "AbastecimentoBem" ALTER COLUMN "local_estoque_id" DROP NOT NULL',
      'ALTER TABLE "AbastecimentoBem" ALTER COLUMN "movimentacao_estoque_id" DROP NOT NULL',
      'UPDATE "AbastecimentoBem" AS a SET "centro_custo_id" = b."centro_custo_id" FROM "BemPatrimonial" AS b WHERE b."cliente_id" = a."cliente_id" AND b."empresa_id" = a."empresa_id" AND b."id" = a."bem_id" AND b."centro_custo_id" IS NOT NULL',
      'ALTER TABLE "AbastecimentoBem" DROP CONSTRAINT "AbastecimentoBem_status_check"',
      'ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_status_check" CHECK (("status" = \'CONFIRMADO\' AND "movimentacao_estorno_id" IS NULL AND "cancelado_em" IS NULL AND "cancelado_por_usuario_id" IS NULL AND "motivo_cancelamento" IS NULL) OR ("status" = \'CANCELADO\' AND ("origem" = \'EXTERNO\' OR "movimentacao_estorno_id" IS NOT NULL) AND "cancelado_em" IS NOT NULL AND "motivo_cancelamento" IS NOT NULL AND char_length(btrim("motivo_cancelamento")) >= 3))',
      'ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_origem_check" CHECK (("origem" = \'ESTOQUE\' AND "local_estoque_id" IS NOT NULL AND "movimentacao_estoque_id" IS NOT NULL) OR ("origem" = \'EXTERNO\' AND "local_estoque_id" IS NULL AND "movimentacao_estoque_id" IS NULL AND "movimentacao_estorno_id" IS NULL))',
      'ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_atividade_check" CHECK ("apontamento_id" IS NULL OR "atividade_id" IS NOT NULL)',
      'ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_intervalo_check" CHECK ((("medidor_leitura_anterior" IS NULL AND "medidor_delta" IS NULL) OR ("medidor_leitura_anterior" IS NOT NULL AND "medidor_delta" IS NOT NULL AND "medidor_tipo" IN (\'HORIMETRO\', \'ODOMETRO\', \'CICLOS\') AND "medidor_leitura_anterior" >= 0 AND "medidor_delta" = "medidor_leitura" - "medidor_leitura_anterior")) AND ("intervalo_confiavel" = false OR ("medidor_leitura_anterior" IS NOT NULL AND "medidor_delta" IS NOT NULL AND "medidor_delta" > 0)))',
      'ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_atividade_fkey" FOREIGN KEY ("cliente_id", "empresa_id", "atividade_id") REFERENCES "Atividade"("cliente_id", "empresa_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE',
      'ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_apontamento_fkey" FOREIGN KEY ("cliente_id", "empresa_id", "apontamento_id") REFERENCES "AtividadeApontamento"("cliente_id", "empresa_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE',
      'ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_centro_custo_fkey" FOREIGN KEY ("cliente_id", "empresa_id", "centro_custo_id") REFERENCES "CentroCusto"("cliente_id", "empresa_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE',
    ]),
  }),
  // D-PROD-216: a Área do mapa ligada à Cultura da mesma fazenda. A mudança é ADITIVA: nenhuma linha muda de valor,
  // nenhuma coluna existente é tocada, nenhuma tabela é criada ou apagada, nenhum DROP. Só é CONTRACT porque a allowlist
  // EXPAND recusa UNIQUE em tabela antiga e FK de tabela antiga para tabela ANTIGA (como na D-PROD-195 e na D-PROD-197).
  // Depois da guarda (hash pinado; confere que as 2 tabelas existem, que a coluna, o UNIQUE e a FK novos não existem, e
  // trava "AreaPastagem" em ACCESS EXCLUSIVE), EXATAMENTE as 3 instruções abaixo, nesta ordem (texto pinado): a coluna
  // anulável sem DEFAULT, o UNIQUE (cliente_id, empresa_id, id) que a FK composta exige em CADCULTURAS e a FK composta
  // pelo tenant e pela empresa, RESTRICT. O resto é o CREATE INDEX não-único pela allowlist EXPAND, que continua
  // recusando DML, ALTER COLUMN e qualquer outra coisa. A guarda só cita AreaPastagem e CADCULTURAS. O vínculo das áreas
  // existentes (DML) NÃO está aqui: é um passo de dados separado, com aprovação própria (runbook da D-PROD-216).
  '20261117000000_area_cultura': Object.freeze({
    decisao: 'D-PROD-216',
    guarda_sha256: 'e60b6bdc95568ba28c0406649d95cd76da6a2394dc3bdfdb1daf06a6469f3da6',
    drop: Object.freeze([]),
    literais_guarda: Object.freeze(['AreaPastagem', 'CADCULTURAS']),
    alter_antigas: Object.freeze([
      'ALTER TABLE "AreaPastagem" ADD COLUMN "cultura_id" VARCHAR(64)',
      'CREATE UNIQUE INDEX "CADCULTURAS_cliente_id_empresa_id_id_key" ON "CADCULTURAS"("cliente_id", "empresa_id", "id")',
      'ALTER TABLE "AreaPastagem" ADD CONSTRAINT "AreaPastagem_cliente_id_empresa_id_cultura_id_fkey" FOREIGN KEY ("cliente_id", "empresa_id", "cultura_id") REFERENCES "CADCULTURAS"("cliente_id", "empresa_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE',
    ]),
  }),
  // D-PROD-217 (reforço da D-PROD-211): o apontamento do abastecimento tem de ser da atividade gravada nele. Sem DROP
  // TABLE, sem tabela nova e sem resto: depois da guarda (hash pinado; confere que as 2 tabelas existem, que a FK
  // "AbastecimentoBem_apontamento_fkey" ainda é a de 3 colunas para "AtividadeApontamento", que o CHECK
  // "AbastecimentoBem_atividade_check" existe e que o UNIQUE novo não; trava "AtividadeApontamento" e depois
  // "AbastecimentoBem" em ACCESS EXCLUSIVE e aborta se algum abastecimento apontar para um apontamento de
  // outra atividade), EXATAMENTE as 3 instruções abaixo, nesta ordem (texto pinado): o UNIQUE (cliente_id, empresa_id,
  // atividade_id, id) em "AtividadeApontamento" (o alvo que a FK composta exige; a allowlist EXPAND recusa UNIQUE em
  // tabela antiga), o DROP da FK de 3 colunas e o ADD da FK de 4 colunas com o MESMO nome (o descritor a declara em
  // `constraints_alargadas`: recriada), RESTRICT. A guarda só cita as 2 tabelas.
  '20261117100000_abastecimento_fk_apontamento_atividade': Object.freeze({
    decisao: 'D-PROD-217',
    guarda_sha256: '8982f86da78ebc1e09700c71ca5f2da2f34c9a8d5a6d45f948b9d88e779eef7c',
    drop: Object.freeze([]),
    literais_guarda: Object.freeze(['AbastecimentoBem', 'AtividadeApontamento']),
    alter_antigas: Object.freeze([
      'CREATE UNIQUE INDEX "AtividadeApontamento_empresa_atividade_id_key" ON "AtividadeApontamento"("cliente_id", "empresa_id", "atividade_id", "id")',
      'ALTER TABLE "AbastecimentoBem" DROP CONSTRAINT "AbastecimentoBem_apontamento_fkey"',
      'ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_apontamento_fkey" FOREIGN KEY ("cliente_id", "empresa_id", "atividade_id", "apontamento_id") REFERENCES "AtividadeApontamento"("cliente_id", "empresa_id", "atividade_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE',
    ]),
  }),
  // D-PROD-249: várias áreas por atividade. Formato CONVERSÃO (como a D-PROD-200), SEM DROP: depois da guarda (hash
  // pinado; confere que as 3 tabelas existem, que a tabela e a coluna novas não existem e que o alvo (cliente_id,
  // empresa_id, id) de "Atividade" existe; trava "AreaPastagem" em SHARE ROW EXCLUSIVE e "Atividade" e
  // "AtividadeApontamento" em ACCESS EXCLUSIVE, na ordem do app, e aborta se houver atividade CONCLUIDA com área sem
  // data de conclusão), EXATAMENTE a instrução `alter_antigas` (a coluna anulável, sem DEFAULT, em
  // "AtividadeApontamento"); no resto, pela allowlist EXPAND, a tabela nova "AtividadeArea" (índices, FKs, CHECKs e o RLS
  // de corpo novo) e o índice não-único da coluna nova; e, por ÚLTIMO, EXATAMENTE as 3 instruções `conversao` (texto
  // pinado): o INSERT … SELECT que dá a cada atividade com área a área nº 1 (id 'ara_' || id da atividade, a área
  // planejada, o setor e o autor dela; já começada: início = o da atividade, o 1º lançamento ou o dia da criação;
  // CONCLUIDA com a data se a atividade está concluída, senão EM_ANDAMENTO), o UPDATE que
  // liga os lançamentos dessas atividades a essa área e a FK composta (cliente_id, empresa_id, atividade_id,
  // atividade_area_id) → "AtividadeArea", RESTRICT — na cauda porque a tabela referenciada só existe depois do resto e
  // porque assim ela valida o que o backfill gravou (a allowlist EXPAND só aceita a FK de 2 colunas para tabela nova).
  // A guarda só cita as 3 tabelas antigas, a criada no resto e o status 'CONCLUIDA'.
  '20261118100000_atividade_areas': Object.freeze({
    decisao: 'D-PROD-249',
    guarda_sha256: '0afbc9bb3eab69cdbe52452425b0829c74c68398d44fc81781e70b8c4800ab7e',
    drop: Object.freeze([]),
    literais_guarda: Object.freeze(['AreaPastagem', 'Atividade', 'AtividadeApontamento', 'CONCLUIDA']),
    alter_antigas: Object.freeze(['ALTER TABLE "AtividadeApontamento" ADD COLUMN "atividade_area_id" VARCHAR(64)']),
    conversao: Object.freeze([
      [
        'INSERT INTO "AtividadeArea" ("id", "cliente_id", "empresa_id", "atividade_id", "area_id", "setor_id",',
        '"setor_nome", "area_planejada", "status", "data_inicio", "data_conclusao", "ordem", "criado_por_usuario_id",',
        '"versao", "createdAt", "updatedAt") SELECT \'ara_\' || a."id", a."cliente_id", a."empresa_id", a."id",',
        'a."area_id", a."setor_id", a."setor_nome", a."area_planejada", CASE WHEN a."status" = \'CONCLUIDA\' THEN',
        '\'CONCLUIDA\' ELSE \'EM_ANDAMENTO\' END, CASE WHEN a."status" = \'CONCLUIDA\' THEN LEAST(COALESCE(a."data_inicio",',
        '(SELECT MIN(p."data_operacional") FROM "AtividadeApontamento" AS p WHERE p."cliente_id" = a."cliente_id" AND',
        'p."empresa_id" = a."empresa_id" AND p."atividade_id" = a."id"), CAST(a."createdAt" AS DATE)),',
        'a."data_conclusao") ELSE COALESCE(a."data_inicio", (SELECT MIN(p."data_operacional") FROM "AtividadeApontamento"',
        'AS p WHERE p."cliente_id" = a."cliente_id" AND p."empresa_id" = a."empresa_id" AND p."atividade_id" = a."id"),',
        'CAST(a."createdAt" AS DATE)) END, CASE WHEN a."status" = \'CONCLUIDA\' THEN a."data_conclusao" END, 1,',
        'a."criado_por_usuario_id", 1, a."createdAt", CURRENT_TIMESTAMP FROM "Atividade" AS a WHERE a."area_id" IS NOT',
        'NULL',
      ].join(' '),
      [
        'UPDATE "AtividadeApontamento" AS p SET "atividade_area_id" = aa."id" FROM "AtividadeArea" AS aa',
        'WHERE aa."cliente_id" = p."cliente_id" AND aa."empresa_id" = p."empresa_id" AND aa."atividade_id" = p."atividade_id"',
      ].join(' '),
      [
        'ALTER TABLE "AtividadeApontamento" ADD CONSTRAINT "AtividadeApontamento_atividade_area_fkey" FOREIGN KEY ("cliente_id",',
        '"empresa_id", "atividade_id", "atividade_area_id") REFERENCES "AtividadeArea"("cliente_id", "empresa_id", "atividade_id",',
        '"id") ON DELETE RESTRICT ON UPDATE CASCADE',
      ].join(' '),
    ]),
  }),
  // D-PROD-259: a Entrada do Estoque com motivo de cadastro, fornecedor, centros, lote e validade. Depois da guarda (hash
  // pinado; confere que as 3 tabelas das Entradas e os 3 alvos existem, que a tabela, as colunas e as constraints novas não
  // existem, que os 2 CHECKs antigos existem e os UNIQUEs alvo também; trava as 3 tabelas em ACCESS EXCLUSIVE e aborta se
  // alguma tiver linha), EXATAMENTE as 12 instruções abaixo, nesta ordem (texto pinado): os 2 DROP CONSTRAINT, o CHECK do
  // motivo recriado com as 2 naturezas (o descritor o declara em `constraints_alargadas`), as 5 colunas anuláveis sem DEFAULT
  // (a data de validade é DATE, que a allowlist EXPAND não aceita em tabela antiga), as 3 FKs compostas para tabelas antigas,
  // RESTRICT, e o CHECK "implantação sem fornecedor". O resto, pela allowlist EXPAND: a tabela nova "MotivoEntradaEstoque"
  // (índices, CHECKs, FK do cliente e o RLS de corpo aprovado), a coluna "motivo_id" e a FK dela para a tabela nova, e os 4
  // índices não-únicos. A guarda só cita as 6 tabelas e a criada no resto.
  '20261119200000_estoque_entradas_motivos': Object.freeze({
    decisao: 'D-PROD-259',
    guarda_sha256: 'a6db1e3e10a7cef99976c687b88c46ad7555528a3bbcce9a41fed61ac841a0b1',
    drop: Object.freeze([]),
    literais_guarda: Object.freeze(['EntradaEstoque', 'EntradaEstoqueItem', 'EntradaEstoqueEvento', 'Fornecedor', 'CentroCusto', 'CentroResultado']),
    alter_antigas: Object.freeze([
      'ALTER TABLE "EntradaEstoque" DROP CONSTRAINT "EntradaEstoque_justificativa_check"',
      'ALTER TABLE "EntradaEstoque" DROP CONSTRAINT "EntradaEstoque_motivo_check"',
      'ALTER TABLE "EntradaEstoque" ADD CONSTRAINT "EntradaEstoque_motivo_check" CHECK ("motivo" IN (\'SALDO_IMPLANTACAO\', \'ENTRADA\'))',
      'ALTER TABLE "EntradaEstoque" ADD COLUMN "fornecedor_id" VARCHAR(64)',
      'ALTER TABLE "EntradaEstoque" ADD COLUMN "centro_custo_id" VARCHAR(64)',
      'ALTER TABLE "EntradaEstoque" ADD COLUMN "centro_resultado_id" VARCHAR(64)',
      'ALTER TABLE "EntradaEstoqueItem" ADD COLUMN "lote_fabricante" VARCHAR(64)',
      'ALTER TABLE "EntradaEstoqueItem" ADD COLUMN "data_validade" DATE',
      'ALTER TABLE "EntradaEstoque" ADD CONSTRAINT "EntradaEstoque_fornecedor_fkey" FOREIGN KEY ("cliente_id", "fornecedor_id") REFERENCES "Fornecedor"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE',
      'ALTER TABLE "EntradaEstoque" ADD CONSTRAINT "EntradaEstoque_centro_custo_fkey" FOREIGN KEY ("cliente_id", "empresa_id", "centro_custo_id") REFERENCES "CentroCusto"("cliente_id", "empresa_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE',
      'ALTER TABLE "EntradaEstoque" ADD CONSTRAINT "EntradaEstoque_centro_resultado_fkey" FOREIGN KEY ("cliente_id", "empresa_id", "centro_resultado_id") REFERENCES "CentroResultado"("cliente_id", "empresa_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE',
      'ALTER TABLE "EntradaEstoque" ADD CONSTRAINT "EntradaEstoque_fornecedor_check" CHECK ("motivo" <> \'SALDO_IMPLANTACAO\' OR "fornecedor_id" IS NULL)',
    ]),
  }),  // D-PROD-265: a data de término do registro de campo ("Nova realização": Data de início e Data de término). A mudança é
  // ADITIVA: nenhuma linha muda de valor, nenhuma coluna existente é tocada, nenhuma tabela é criada ou apagada, nenhum
  // DROP. Só é CONTRACT porque a allowlist EXPAND recusa coluna DATE e CHECK em tabela antiga (como na D-PROD-216 e na
  // D-PROD-259). Depois da guarda (hash pinado; confere que "AtividadeApontamento" existe e que a coluna e o CHECK novos
  // não existem, e trava a tabela em ACCESS EXCLUSIVE), EXATAMENTE as 2 instruções abaixo, nesta ordem (texto pinado): a
  // coluna anulável sem DEFAULT e o CHECK (término vazio ou >= data_operacional). Sem resto. A guarda só cita a tabela.
  '20261120200000_apontamento_data_termino': Object.freeze({
    decisao: 'D-PROD-265',
    guarda_sha256: '5518e0acb080aab98bd066d026d328d3cec549c763de6ad86ddd3f5d1735a4b4',
    drop: Object.freeze([]),
    literais_guarda: Object.freeze(['AtividadeApontamento']),
    alter_antigas: Object.freeze([
      'ALTER TABLE "AtividadeApontamento" ADD COLUMN "data_termino" DATE',
      'ALTER TABLE "AtividadeApontamento" ADD CONSTRAINT "AtividadeApontamento_data_termino_check" CHECK ("data_termino" IS NULL OR "data_termino" >= "data_operacional")',
    ]),
  }),
  // D-PROD-282: o controle de lote por produto. A mudança é ADITIVA: nenhuma linha muda de valor, nenhuma coluna existente
  // é tocada, nenhuma tabela é criada ou apagada, nenhum DROP, nenhum DML. Só é CONTRACT porque a allowlist EXPAND recusa,
  // em tabela antiga, coluna NOT NULL DEFAULT, coluna DATE e CHECK (como na D-PROD-197, na D-PROD-259 e na D-PROD-265).
  // Depois da guarda (hash pinado; confere que "Produto" e "EstoqueLoteNota" existem e que as 4 colunas, o CHECK e o índice
  // novos não existem, e trava as duas tabelas em ACCESS EXCLUSIVE), EXATAMENTE as 5 instruções abaixo, nesta ordem (texto
  // pinado): os 2 Sim/Não NOT NULL DEFAULT false, o CHECK "validade só com lote" e as 2 colunas anuláveis sem DEFAULT da
  // camada. O resto, pela allowlist EXPAND: o índice não-único do FEFO. A guarda só cita as 2 tabelas.
  '20261124200000_estoque_controle_lote': Object.freeze({
    decisao: 'D-PROD-282',
    guarda_sha256: '98e741eef93fcd2931fdea5ae8838c24fd842b89e161df32a6e4b66621c588fc',
    drop: Object.freeze([]),
    literais_guarda: Object.freeze(['Produto', 'EstoqueLoteNota']),
    alter_antigas: Object.freeze([
      'ALTER TABLE "Produto" ADD COLUMN "controla_lote" BOOLEAN NOT NULL DEFAULT false',
      'ALTER TABLE "Produto" ADD COLUMN "controla_validade" BOOLEAN NOT NULL DEFAULT false',
      'ALTER TABLE "Produto" ADD CONSTRAINT "Produto_controla_validade_check" CHECK ("controla_validade" = false OR "controla_lote" = true)',
      'ALTER TABLE "EstoqueLoteNota" ADD COLUMN "lote_fabricante" VARCHAR(64)',
      'ALTER TABLE "EstoqueLoteNota" ADD COLUMN "data_validade" DATE',
    ]),
  }),
  // D-PROD-288: as unidades de conversão do produto. Formato CONVERSÃO sem DROP (como a D-PROD-249): depois da guarda
  // (hash pinado; confere que as 6 tabelas existem, que a tabela e as 2 colunas novas não existem e que os 5 CHECKs de
  // unidade existem; trava as 6 tabelas em ACCESS EXCLUSIVE), EXATAMENTE as 10 instruções abaixo, nesta ordem (texto
  // pinado): os 5 CHECKs de unidade apagados e recriados mais largos (o descritor os declara em `constraints_alargadas`;
  // a unidade passa a ser texto não vazio, menos UN fora do serviço). O resto, pela allowlist EXPAND: a tabela nova
  // "ProdutoUnidadeConversao" (índices, o único parcial entre as não excluídas, CHECKs, FKs e o RLS de corpo aprovado) e as
  // 2 colunas anuláveis de "CADFORMULACAO". E, por ÚLTIMO, EXATAMENTE as 2 instruções `conversao`: o INSERT … SELECT do
  // peso por saco (conversão SACO multiplica) e o UPDATE do consumo mínimo/máximo da formulação. A guarda só cita as 6
  // tabelas antigas e a criada no resto.
  '20261125200000_produto_unidades_conversao': Object.freeze({
    decisao: 'D-PROD-288',
    guarda_sha256: '86df7d20db22e4ae2596dba4c29788fa60537d41e6e4cfa35d68171266fd0ff8',
    drop: Object.freeze([]),
    literais_guarda: Object.freeze(['Produto', 'CADFORMULACAO', 'EntradaEstoqueItem', 'SaidaEstoqueItem', 'AjusteEstoqueItem', 'OperacaoFinanceiraItem']),
    alter_antigas: Object.freeze([
      'ALTER TABLE "EntradaEstoqueItem" DROP CONSTRAINT "EntradaEstoqueItem_unidade_check"',
      'ALTER TABLE "EntradaEstoqueItem" ADD CONSTRAINT "EntradaEstoqueItem_unidade_check" CHECK (char_length(btrim("unidade")) > 0 AND "unidade" <> \'UN\')',
      'ALTER TABLE "SaidaEstoqueItem" DROP CONSTRAINT "SaidaEstoqueItem_unidade_check"',
      'ALTER TABLE "SaidaEstoqueItem" ADD CONSTRAINT "SaidaEstoqueItem_unidade_check" CHECK (char_length(btrim("unidade")) > 0 AND "unidade" <> \'UN\')',
      'ALTER TABLE "AjusteEstoqueItem" DROP CONSTRAINT "AjusteEstoqueItem_unidade_check"',
      'ALTER TABLE "AjusteEstoqueItem" ADD CONSTRAINT "AjusteEstoqueItem_unidade_check" CHECK (char_length(btrim("unidade")) > 0 AND "unidade" <> \'UN\')',
      'ALTER TABLE "OperacaoFinanceiraItem" DROP CONSTRAINT "OperacaoFinanceiraItem_unidade_check"',
      'ALTER TABLE "OperacaoFinanceiraItem" ADD CONSTRAINT "OperacaoFinanceiraItem_unidade_check" CHECK (char_length(btrim("unidade")) > 0)',
      'ALTER TABLE "OperacaoFinanceiraItem" DROP CONSTRAINT "OperacaoFinanceiraItem_forma_check"',
      'ALTER TABLE "OperacaoFinanceiraItem" ADD CONSTRAINT "OperacaoFinanceiraItem_forma_check" CHECK (("tipo_item" = \'MERCADORIA\' AND "produto_id" IS NOT NULL AND "local_estoque_id" IS NOT NULL AND "unidade" <> \'UN\' AND "fator_kg" IS NOT NULL AND "fator_kg" > 0 AND "quantidade_estoque" IS NOT NULL AND "quantidade_estoque" > 0) OR ("tipo_item" = \'SERVICO\' AND "produto_id" IS NULL AND "local_estoque_id" IS NULL AND "descricao" IS NOT NULL AND "unidade" = \'UN\' AND "fator_kg" IS NULL AND "quantidade_estoque" IS NULL AND "movimentacao_estoque_id" IS NULL AND "estoque_lote_nota_id" IS NULL AND "movimentacao_estorno_id" IS NULL))',
    ]),
    conversao: Object.freeze([
      'INSERT INTO "ProdutoUnidadeConversao" ("id", "cliente_id", "produto_id", "sigla", "operacao", "fator", "uso_compra", "uso_venda", "ativa", "ordem", "createdAt", "updatedAt") SELECT \'puc_\' || p."id", p."cliente_id", p."id", \'SACO\', \'MULTIPLICA\', p."peso_por_saco_kg", true, true, true, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP FROM "Produto" AS p WHERE p."peso_por_saco_kg" IS NOT NULL AND p."peso_por_saco_kg" > 0 AND p."unidade_principal_estoque" <> \'L\'',
      'UPDATE "CADFORMULACAO" AS f SET "consumo_minimo_pv" = p."consumo_minimo_pv", "consumo_maximo_pv" = p."consumo_maximo_pv" FROM "Produto" AS p WHERE p."cliente_id" = f."cliente_id" AND p."id" = f."produto_id" AND (p."consumo_minimo_pv" IS NOT NULL OR p."consumo_maximo_pv" IS NOT NULL)',
    ]),
  }),
  // D-PROD-371: o estoque na unidade do cadastro do produto. Formato de sempre, sem DROP TABLE e sem resto (como a
  // D-PROD-209): depois da guarda (hash pinado; confere que as 6 tabelas existem e que os 6 CHECKs estão no formato
  // anterior — com UN, ou com KG na linha de produto da atividade —, e trava as 6 tabelas em ACCESS EXCLUSIVE),
  // EXATAMENTE as 12 instruções abaixo, nesta ordem (texto pinado): cada CHECK apagado e recriado mais largo, com o mesmo
  // nome (o descritor os declara em `constraints_alargadas`). Nenhuma coluna, tabela ou dado muda. A guarda só cita as 6
  // tabelas e os literais UN e KG.
  '20261127200000_estoque_unidade_cadastro': Object.freeze({
    decisao: 'D-PROD-371',
    guarda_sha256: '8d78338bcd424a644f78ea2a2bc2e506a71af7c57b23c87cf60271224b7a9af7',
    drop: Object.freeze([]),
    literais_guarda: Object.freeze(['ProdutoUnidadeConversao', 'EntradaEstoqueItem', 'SaidaEstoqueItem', 'AjusteEstoqueItem', 'OperacaoFinanceiraItem', 'AtividadeApontamentoProduto', 'UN', 'KG']),
    alter_antigas: Object.freeze([
      'ALTER TABLE "ProdutoUnidadeConversao" DROP CONSTRAINT "ProdutoUnidadeConversao_sigla_check"',
      'ALTER TABLE "ProdutoUnidadeConversao" ADD CONSTRAINT "ProdutoUnidadeConversao_sigla_check" CHECK (char_length("sigla") > 0 AND "sigla" = upper(btrim("sigla")))',
      'ALTER TABLE "EntradaEstoqueItem" DROP CONSTRAINT "EntradaEstoqueItem_unidade_check"',
      'ALTER TABLE "EntradaEstoqueItem" ADD CONSTRAINT "EntradaEstoqueItem_unidade_check" CHECK (char_length(btrim("unidade")) > 0)',
      'ALTER TABLE "SaidaEstoqueItem" DROP CONSTRAINT "SaidaEstoqueItem_unidade_check"',
      'ALTER TABLE "SaidaEstoqueItem" ADD CONSTRAINT "SaidaEstoqueItem_unidade_check" CHECK (char_length(btrim("unidade")) > 0)',
      'ALTER TABLE "AjusteEstoqueItem" DROP CONSTRAINT "AjusteEstoqueItem_unidade_check"',
      'ALTER TABLE "AjusteEstoqueItem" ADD CONSTRAINT "AjusteEstoqueItem_unidade_check" CHECK (char_length(btrim("unidade")) > 0)',
      'ALTER TABLE "OperacaoFinanceiraItem" DROP CONSTRAINT "OperacaoFinanceiraItem_forma_check"',
      'ALTER TABLE "OperacaoFinanceiraItem" ADD CONSTRAINT "OperacaoFinanceiraItem_forma_check" CHECK (("tipo_item" = \'MERCADORIA\' AND "produto_id" IS NOT NULL AND "local_estoque_id" IS NOT NULL AND "fator_kg" IS NOT NULL AND "fator_kg" > 0 AND "quantidade_estoque" IS NOT NULL AND "quantidade_estoque" > 0) OR ("tipo_item" = \'SERVICO\' AND "produto_id" IS NULL AND "local_estoque_id" IS NULL AND "descricao" IS NOT NULL AND "unidade" = \'UN\' AND "fator_kg" IS NULL AND "quantidade_estoque" IS NULL AND "movimentacao_estoque_id" IS NULL AND "estoque_lote_nota_id" IS NULL AND "movimentacao_estorno_id" IS NULL))',
      'ALTER TABLE "AtividadeApontamentoProduto" DROP CONSTRAINT "AtividadeApontamentoProduto_valores_check"',
      'ALTER TABLE "AtividadeApontamentoProduto" ADD CONSTRAINT "AtividadeApontamentoProduto_valores_check" CHECK ("quantidade" > 0 AND "custo_unitario" >= 0 AND "custo_total" >= 0 AND ("dose_ha" IS NULL OR "dose_ha" >= 0) AND "ordem" >= 1 AND char_length(btrim("unidade")) > 0)',
    ]),
  }),
  // D-PROD-383: o domínio das atividades sai para recomeçar do zero (decisão do proprietário, 2026-11-28). Formato
  // `drop_no_fim` (como a D-PROD-208): depois da guarda (hash pinado; as 16 tabelas existem, AbastecimentoBem ainda tem
  // as 2 colunas e nenhuma linha ligada a atividade, dono, impressão das contagens aprovada no GO, nenhuma FK, visão,
  // gatilho, política ou publicação de fora), EXATAMENTE as 7 instruções em AbastecimentoBem abaixo (o CHECK, as 2 FKs
  // para as tabelas que saem, os 2 índices e as 2 colunas) e, por último, os 16 DROP TABLE, nesta ordem (filhas antes das
  // mães). Sem resto: nada é criado. A guarda só cita as 16 tabelas e AbastecimentoBem.
  '20261128100000_remover_atividades': Object.freeze({
    decisao: 'D-PROD-383',
    guarda_sha256: 'ca4075a5b4e6fa90b0c17ae3d66135b0cabe06773aebf38e80d2ab6b899dfa53',
    drop: Object.freeze(['AtividadePlantio', 'AtividadeApontamentoProdutoConsumoLote', 'AtividadeApontamentoMaquina', 'AtividadeApontamentoMaoObra',
      'AtividadeApontamentoServico', 'AtividadeMisturaItem', 'AtividadeMisturaMovimento', 'PlanejamentoArea', 'AtividadeApontamentoProduto', 'Servico',
      'AtividadeMistura', 'AtividadeApontamento', 'AtividadeArea', 'Atividade', 'TipoAtividade', 'Planejamento']),
    drop_no_fim: true,
    literais_guarda: Object.freeze(['AbastecimentoBem']),
    alter_antigas: Object.freeze([
      'ALTER TABLE "AbastecimentoBem" DROP CONSTRAINT "AbastecimentoBem_atividade_check"',
      'ALTER TABLE "AbastecimentoBem" DROP CONSTRAINT "AbastecimentoBem_apontamento_fkey"',
      'ALTER TABLE "AbastecimentoBem" DROP CONSTRAINT "AbastecimentoBem_atividade_fkey"',
      'DROP INDEX "AbastecimentoBem_apontamento_idx"',
      'DROP INDEX "AbastecimentoBem_atividade_idx"',
      'ALTER TABLE "AbastecimentoBem" DROP COLUMN "apontamento_id"',
      'ALTER TABLE "AbastecimentoBem" DROP COLUMN "atividade_id"',
    ]),
  }),
  // >>> D-PROD-411 (gerado do texto pinado da migration)
  // D-PROD-411 (rebanho por pasto × categoria, etapa 3B-2): CADANIMAIS e limpeza do banco. Formato de sempre (como a
  // D-PROD-187 e a D-PROD-195), sem resto: depois da guarda (hash pinado; as tabelas existem, CADANIMAIS e os nomes novos
  // estão livres, as colunas que saem existem, origem_id e modelo ainda anuláveis, nenhuma rotina cita "Lote" nem o
  // rastreio; trava as 10 tabelas em ACCESS EXCLUSIVE; aborta se alguma ativação não é 'pasto_categoria', se alguma
  // partida não tem origem ou tem origem que não é entrada da mesma fazenda, se alguma posição antiga tem cabeças,
  // partida ou peso ativos ou tarefa, se algum grupo tem lote_entrada_id/numero_lote/linhagem, se alguma entrada que vai
  // ganhar a linha não tem fazenda ou se a soma das linhas difere de quantidade_entrada), EXATAMENTE os 3 DROP TABLE do
  // rastreio da migração da etapa 3A (filhas antes da mãe) e as 37 instruções abaixo, nesta ordem (texto pinado): o
  // backfill de uma linha (ordem 0, id 'linha_' || id) por entrada com cabeças e sem linha; os DELETE dos pesos, das
  // partidas (inativos) e das posições antigas (chave fora de ["pc",); a FK, o índice e as 3 colunas antigas da posição;
  // o RENAME "Lote" → "CADANIMAIS" com a pkey, as 4 FKs e os 9 índices; o DROP das 7 colunas da entrada que as linhas
  // guardam; o UNIQUE (cliente_id, empresa_id, id) e a FK composta da origem da partida, com o NOT NULL; e o modelo
  // NOT NULL DEFAULT 'pasto_categoria' com o CHECK. RENAME, DML e DROP continuam PROIBIDOS no caminho EXPAND: só existem
  // como texto pinado desta entrada. A guarda só cita as 10 tabelas, "Empresa" e "CADANIMAIS".
  '20261203100000_rebanho_cadanimais_contract': Object.freeze({
    decisao: 'D-PROD-411',
    guarda_sha256: '1621bedcbf25e429ceb03715cbb08362067f6f9a2d71533d0c2ca53f4f1272bc',
    drop: Object.freeze(['RebanhoMigracaoItem', 'RebanhoPosicaoMigrada', 'RebanhoMigracaoModelo']),
    literais_guarda: Object.freeze(['Lote', 'CADANIMAISLINHA', 'PosicaoRebanho', 'PartidaRebanho', 'PesoRebanho', 'RebanhoLedgerAtivacao', 'LancamentoTarefa', 'Empresa', 'CADANIMAIS']),
    alter_antigas: Object.freeze([
      'INSERT INTO "CADANIMAISLINHA" ("id", "cliente_id", "empresa_id", "entrada_id", "ordem", "categoria", "sexo", "categoria_manejo_id", "categoria_manejo_nome", "cabecas", "peso_medio_kg", "peso_origem_medio_kg", "raca", "idade_media_meses", "sistema_produtivo", "createdAt", "updatedAt") SELECT \'linha_\' || l."id", l."cliente_id", l."empresa_id", l."id", 0, coalesce(l."categoria_entrada", l."categoria", \'\'), l."sexo", coalesce(l."categoria_manejo_entrada_id", l."categoria_manejo_id"), coalesce(l."categoria_manejo_entrada_nome", l."categoria_manejo_nome"), l."quantidade_entrada", CASE WHEN coalesce(l."peso_entrada_kg", l."peso_medio_kg") > 0 THEN coalesce(l."peso_entrada_kg", l."peso_medio_kg") END, NULL, l."raca_predominante", l."idade_media_meses", l."sistema_produtivo", l."createdAt", l."createdAt" FROM "Lote" AS l WHERE l."quantidade_entrada" > 0 AND NOT EXISTS (SELECT 1 FROM "CADANIMAISLINHA" AS x WHERE x."cliente_id" = l."cliente_id" AND x."entrada_id" = l."id")',
      'DELETE FROM "PesoRebanho" AS w USING "PosicaoRebanho" AS p WHERE p."cliente_id" = w."cliente_id" AND p."id" = w."posicao_id" AND left(p."chave_identidade", 6) <> \'["pc",\'',
      'DELETE FROM "PartidaRebanho" AS x USING "PosicaoRebanho" AS p WHERE p."cliente_id" = x."cliente_id" AND p."id" = x."posicao_id" AND left(p."chave_identidade", 6) <> \'["pc",\'',
      'DELETE FROM "PosicaoRebanho" WHERE left("chave_identidade", 6) <> \'["pc",\'',
      'ALTER TABLE "PosicaoRebanho" DROP CONSTRAINT "PosicaoRebanho_cliente_id_lote_entrada_id_fkey"',
      'DROP INDEX "PosicaoRebanho_cliente_id_lote_entrada_id_idx"',
      'ALTER TABLE "PosicaoRebanho" DROP COLUMN "lote_entrada_id"',
      'ALTER TABLE "PosicaoRebanho" DROP COLUMN "linhagem"',
      'ALTER TABLE "PosicaoRebanho" DROP COLUMN "numero_lote"',
      'ALTER TABLE "Lote" RENAME TO "CADANIMAIS"',
      'ALTER TABLE "CADANIMAIS" RENAME CONSTRAINT "Lote_pkey" TO "CADANIMAIS_pkey"',
      'ALTER TABLE "CADANIMAIS" RENAME CONSTRAINT "Lote_cliente_id_fkey" TO "CADANIMAIS_cliente_id_fkey"',
      'ALTER TABLE "CADANIMAIS" RENAME CONSTRAINT "Lote_cliente_id_setor_id_fkey" TO "CADANIMAIS_cliente_id_setor_id_fkey"',
      'ALTER TABLE "CADANIMAIS" RENAME CONSTRAINT "Lote_cliente_id_area_entrada_id_fkey" TO "CADANIMAIS_cliente_id_area_entrada_id_fkey"',
      'ALTER TABLE "CADANIMAIS" RENAME CONSTRAINT "Lote_cliente_id_area_atual_id_fkey" TO "CADANIMAIS_cliente_id_area_atual_id_fkey"',
      'ALTER INDEX "Lote_cliente_id_id_key" RENAME TO "CADANIMAIS_cliente_id_id_key"',
      'ALTER INDEX "Lote_cliente_id_numero_lote_key" RENAME TO "CADANIMAIS_cliente_id_numero_lote_key"',
      'ALTER INDEX "Lote_cliente_id_empresa_id_idx" RENAME TO "CADANIMAIS_cliente_id_empresa_id_idx"',
      'ALTER INDEX "Lote_cliente_id_setor_id_idx" RENAME TO "CADANIMAIS_cliente_id_setor_id_idx"',
      'ALTER INDEX "Lote_cliente_id_area_atual_id_idx" RENAME TO "CADANIMAIS_cliente_id_area_atual_id_idx"',
      'ALTER INDEX "Lote_cliente_id_status_idx" RENAME TO "CADANIMAIS_cliente_id_status_idx"',
      'ALTER INDEX "Lote_cliente_id_nome_idx" RENAME TO "CADANIMAIS_cliente_id_nome_idx"',
      'ALTER INDEX "Lote_cliente_id_updatedAt_id_idx" RENAME TO "CADANIMAIS_cliente_id_updatedAt_id_idx"',
      'ALTER INDEX "Lote_cliente_nascimento_evento_idx" RENAME TO "CADANIMAIS_cliente_nascimento_evento_idx"',
      'ALTER TABLE "CADANIMAIS" DROP COLUMN "quantidade_entrada"',
      'ALTER TABLE "CADANIMAIS" DROP COLUMN "categoria_entrada"',
      'ALTER TABLE "CADANIMAIS" DROP COLUMN "categoria_manejo_entrada_id"',
      'ALTER TABLE "CADANIMAIS" DROP COLUMN "categoria_manejo_entrada_nome"',
      'ALTER TABLE "CADANIMAIS" DROP COLUMN "peso_entrada_kg"',
      'ALTER TABLE "CADANIMAIS" DROP COLUMN "idade_media_meses"',
      'ALTER TABLE "CADANIMAIS" DROP COLUMN "raca_predominante"',
      'CREATE UNIQUE INDEX "CADANIMAIS_cliente_id_empresa_id_id_key" ON "CADANIMAIS"("cliente_id", "empresa_id", "id")',
      'ALTER TABLE "PartidaRebanho" ALTER COLUMN "origem_id" SET NOT NULL',
      'ALTER TABLE "PartidaRebanho" ADD CONSTRAINT "PartidaRebanho_cliente_id_empresa_id_origem_id_fkey" FOREIGN KEY ("cliente_id", "empresa_id", "origem_id") REFERENCES "CADANIMAIS"("cliente_id", "empresa_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE',
      'ALTER TABLE "RebanhoLedgerAtivacao" ALTER COLUMN "modelo" SET DEFAULT \'pasto_categoria\'',
      'ALTER TABLE "RebanhoLedgerAtivacao" ALTER COLUMN "modelo" SET NOT NULL',
      'ALTER TABLE "RebanhoLedgerAtivacao" ADD CONSTRAINT "RebanhoLedgerAtivacao_modelo_valido" CHECK ("modelo" = \'pasto_categoria\')',
    ]),
  }),
  // <<< D-PROD-411
  // >>> D-PROD-413 (gerado do texto pinado da migration)
  // D-PROD-413 (rebanho por pasto × categoria, etapa 3C): sai o caminho da fazenda sem ledger e, com ele, o saldo e o
  // nome do cabeçalho da entrada. Formato de sempre (como a D-PROD-183), sem DROP TABLE e sem resto: depois da guarda
  // (hash pinado; as tabelas, as 10 colunas, a FK e os 3 índices existem, e as 2 colunas de lote da tarefa com a FK e
  // o índice delas; nenhuma rotina cita "CADANIMAIS"; trava "Empresa" em SHARE e "RebanhoLedgerAtivacao", "CADANIMAIS",
  // "CADANIMAISLINHA", "PosicaoRebanho" e "LancamentoTarefa" em ACCESS EXCLUSIVE; aborta se alguma fazenda com entrada
  // ou grupo não tem a ativação do ledger, se alguma ativação não é 'pasto_categoria', se alguma entrada tem cabeças no
  // cabeçalho e nenhuma linha ou se alguma tarefa ainda cita uma entrada em "lote_id"), EXATAMENTE as 19 instruções
  // abaixo, nesta ordem (texto pinado): a ativação das fazendas VAZIAS que ainda não a têm (em produção, nenhuma), a FK
  // da área atual, os índices da área atual, da situação e do nome, o DROP das 10 colunas, e a FK, o índice e as 2
  // colunas de lote da tarefa. A guarda só cita as 6 tabelas.
  '20261204100000_rebanho_cadanimais_cabecalho_contract': Object.freeze({
    decisao: 'D-PROD-413',
    guarda_sha256: '60dc50d91af154d66a8186b4c92667159c8ab29e9188220a782733d6dd729a90',
    drop: Object.freeze([]),
    literais_guarda: Object.freeze(['CADANIMAIS', 'CADANIMAISLINHA', 'Empresa', 'RebanhoLedgerAtivacao', 'PosicaoRebanho', 'LancamentoTarefa']),
    alter_antigas: Object.freeze([
      'INSERT INTO "RebanhoLedgerAtivacao" ("id", "cliente_id", "empresa_id", "data_corte", "modo", "modelo", "modelo_ativado_em", "createdAt", "updatedAt") SELECT \'ativacao_\' || e."id", e."cliente_id", e."id", CURRENT_DATE, \'entradas\', \'pasto_categoria\', now(), now(), now() FROM "Empresa" AS e WHERE NOT EXISTS (SELECT 1 FROM "RebanhoLedgerAtivacao" AS a WHERE a."cliente_id" = e."cliente_id" AND a."empresa_id" = e."id")',
      'ALTER TABLE "CADANIMAIS" DROP CONSTRAINT "CADANIMAIS_cliente_id_area_atual_id_fkey"',
      'DROP INDEX "CADANIMAIS_cliente_id_area_atual_id_idx"',
      'DROP INDEX "CADANIMAIS_cliente_id_status_idx"',
      'DROP INDEX "CADANIMAIS_cliente_id_nome_idx"',
      'ALTER TABLE "CADANIMAIS" DROP COLUMN "nome"',
      'ALTER TABLE "CADANIMAIS" DROP COLUMN "quantidade_cabecas"',
      'ALTER TABLE "CADANIMAIS" DROP COLUMN "categoria"',
      'ALTER TABLE "CADANIMAIS" DROP COLUMN "categoria_manejo_id"',
      'ALTER TABLE "CADANIMAIS" DROP COLUMN "categoria_manejo_nome"',
      'ALTER TABLE "CADANIMAIS" DROP COLUMN "sexo"',
      'ALTER TABLE "CADANIMAIS" DROP COLUMN "peso_medio_kg"',
      'ALTER TABLE "CADANIMAIS" DROP COLUMN "area_atual_id"',
      'ALTER TABLE "CADANIMAIS" DROP COLUMN "area_atual_nome"',
      'ALTER TABLE "CADANIMAIS" DROP COLUMN "status"',
      'ALTER TABLE "LancamentoTarefa" DROP CONSTRAINT "LancamentoTarefa_cliente_id_lote_id_fkey"',
      'DROP INDEX "LancamentoTarefa_cliente_id_lote_id_idx"',
      'ALTER TABLE "LancamentoTarefa" DROP COLUMN "lote_id"',
      'ALTER TABLE "LancamentoTarefa" DROP COLUMN "lote_nome"',
    ]),
  }),
  // <<< D-PROD-413
  // >>> D-PROD-415 (gerado do texto pinado da migration)
  // D-PROD-415 (rebanho por pasto × categoria, etapa 3D): as colunas da entrada de animais ganham os nomes do plano
  // (seção 1.1). Formato de sempre, sem DROP e sem resto: depois da guarda (hash pinado; a tabela existe, as 4 colunas
  // de nome antigo existem e as 4 de nome novo não; o índice único do número e a FK da área existem com o nome antigo e
  // o nome novo está livre; nenhuma rotina cita "CADANIMAIS"; trava "CADANIMAIS" em ACCESS EXCLUSIVE), EXATAMENTE as 6
  // instruções abaixo, nesta ordem (texto pinado): os RENAME COLUMN de "numero_lote", "motivo_entrada",
  // "area_entrada_id" e "area_entrada_nome", o RENAME do índice único e o da FK. Nada é apagado; nenhum valor muda.
  // A guarda só cita a tabela das entradas.
  '20261205100000_rebanho_cadanimais_renomes_contract': Object.freeze({
    decisao: 'D-PROD-415',
    guarda_sha256: '2ce27b4205ea46248b4a4e38204005104a3929d9739eb0c16df28050930b3a8c',
    drop: Object.freeze([]),
    literais_guarda: Object.freeze(['CADANIMAIS']),
    alter_antigas: Object.freeze([
      'ALTER TABLE "CADANIMAIS" RENAME COLUMN "numero_lote" TO "numero_entrada"',
      'ALTER TABLE "CADANIMAIS" RENAME COLUMN "motivo_entrada" TO "tipo"',
      'ALTER TABLE "CADANIMAIS" RENAME COLUMN "area_entrada_id" TO "area_destino_id"',
      'ALTER TABLE "CADANIMAIS" RENAME COLUMN "area_entrada_nome" TO "area_destino_nome"',
      'ALTER INDEX "CADANIMAIS_cliente_id_numero_lote_key" RENAME TO "CADANIMAIS_cliente_id_numero_entrada_key"',
      'ALTER TABLE "CADANIMAIS" RENAME CONSTRAINT "CADANIMAIS_cliente_id_area_entrada_id_fkey" TO "CADANIMAIS_cliente_id_area_destino_id_fkey"',
    ]),
  }),
  // <<< D-PROD-415
  // >>> D-PROD-442 (gerado do texto pinado da migration)
  // D-PROD-442 (cocho, fatia 5b): sai a coluna "acesso" da leitura de cocho. Formato de sempre (como a D-PROD-183), sem
  // DROP TABLE e sem resto: depois da guarda (hash pinado; a tabela existe, a coluna "acesso" e o CHECK dela existem com
  // o nome pinado; nenhuma rotina cita "LEITURACOCHO"; trava "LEITURACOCHO" em ACCESS EXCLUSIVE; NÃO depende de a
  // tabela estar vazia), EXATAMENTE as 2 instruções abaixo, nesta ordem (texto pinado): o DROP CONSTRAINT do CHECK do
  // acesso e o DROP COLUMN. CASCADE, IF EXISTS, outra coluna ou outra tabela → CONTRACT_ALTER_FORA_DO_CONTRATO.
  // A guarda só cita a tabela das leituras de cocho.
  '20261209100000_leitura_cocho_acesso_contract': Object.freeze({
    decisao: 'D-PROD-442',
    guarda_sha256: 'bd057cd4662224aa459be59167ecc240aa2be871c2dcba8ee947cfd06722043a',
    drop: Object.freeze([]),
    literais_guarda: Object.freeze(['LEITURACOCHO']),
    alter_antigas: Object.freeze([
      'ALTER TABLE "LEITURACOCHO" DROP CONSTRAINT "LEITURACOCHO_acesso_check"',
      'ALTER TABLE "LEITURACOCHO" DROP COLUMN "acesso"',
    ]),
  }),
  // <<< D-PROD-442
  // D-PROD-531: o lançamento AVULSO de atividade (sem planejamento). A mudança é ADITIVA: nenhuma linha muda de valor,
  // nenhuma coluna antiga é removida ou renomeada, nenhuma tabela é criada ou apagada, nenhum DROP, nenhum DML. Só é
  // CONTRACT porque a allowlist EXPAND recusa, em tabela antiga, ALTER COLUMN, CHECK e FK para tabela antiga (como na
  // D-PROD-216 e na D-PROD-265). Depois da guarda (hash pinado; confere que as 3 tabelas existem, que a etapa e a
  // quantidade ainda são NOT NULL e que as 4 colunas, as 2 FKs e o CHECK novos não existem, e trava "ApontamentoAtividade"
  // em ACCESS EXCLUSIVE), EXATAMENTE as 9 instruções abaixo, nesta ordem (texto pinado): os 2 DROP NOT NULL, as 4 colunas
  // anuláveis sem DEFAULT, as 2 FKs compostas pelo tenant, RESTRICT, e o CHECK etapa OU (pasto + tipo). O resto são os 2
  // CREATE INDEX não-únicos pela allowlist EXPAND. A guarda só cita a tabela do apontamento.
  '20261219100000_atividades_avulsa': Object.freeze({
    decisao: 'D-PROD-531',
    guarda_sha256: 'cbbb5276a52325f2d246b3a9a0bd0a2e8f5473377c2cade89bfe573de5be0642',
    drop: Object.freeze([]),
    literais_guarda: Object.freeze(['ApontamentoAtividade', 'AreaPastagem', 'TipoAtividade']),
    alter_antigas: Object.freeze([
      'ALTER TABLE "ApontamentoAtividade" ALTER COLUMN "processo_area_etapa_id" DROP NOT NULL',
      'ALTER TABLE "ApontamentoAtividade" ALTER COLUMN "quantidade" DROP NOT NULL',
      'ALTER TABLE "ApontamentoAtividade" ADD COLUMN "area_id" VARCHAR(64)',
      'ALTER TABLE "ApontamentoAtividade" ADD COLUMN "area_nome" VARCHAR(255)',
      'ALTER TABLE "ApontamentoAtividade" ADD COLUMN "tipo_atividade_id" VARCHAR(64)',
      'ALTER TABLE "ApontamentoAtividade" ADD COLUMN "tipo_atividade_nome" VARCHAR(255)',
      'ALTER TABLE "ApontamentoAtividade" ADD CONSTRAINT "ApontamentoAtividade_cliente_id_area_id_fkey" FOREIGN KEY ("cliente_id", "area_id") REFERENCES "AreaPastagem"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE',
      'ALTER TABLE "ApontamentoAtividade" ADD CONSTRAINT "ApontamentoAtividade_cliente_id_tipo_atividade_id_fkey" FOREIGN KEY ("cliente_id", "tipo_atividade_id") REFERENCES "TipoAtividade"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE',
      'ALTER TABLE "ApontamentoAtividade" ADD CONSTRAINT "ApontamentoAtividade_etapa_ou_avulso_check" CHECK ("processo_area_etapa_id" IS NOT NULL OR ("area_id" IS NOT NULL AND "area_nome" IS NOT NULL AND "tipo_atividade_id" IS NOT NULL AND "tipo_atividade_nome" IS NOT NULL))',
    ]),
  }),
  // D-PROD-552: o custo unitário do estoque com 8 casas. A mudança só ALARGA: DECIMAL(14,4) → DECIMAL(18,8), os mesmos 10
  // dígitos inteiros e mais 4 casas; nenhum valor muda, nenhuma coluna sai, muda de nome ou de obrigatoriedade, nenhuma
  // tabela é criada ou apagada, nenhum DML. Só é CONTRACT porque a allowlist EXPAND recusa ALTER COLUMN em tabela antiga.
  // Formato de sempre, sem DROP TABLE e sem resto: depois da guarda (hash pinado; confere que as 7 tabelas existem e que
  // as 10 colunas ainda são DECIMAL(14,4), e trava as 7 em ACCESS EXCLUSIVE), EXATAMENTE as 10 instruções abaixo, nesta
  // ordem (texto pinado). A guarda só cita as 7 tabelas do estoque.
  '20261220100000_estoque_custo_oito_casas': Object.freeze({
    decisao: 'D-PROD-552',
    guarda_sha256: 'f93222cddbde58439997a49cc51bf95621b00b8d953cbe8a7b24d516e76700ad',
    drop: Object.freeze([]),
    literais_guarda: Object.freeze(['EntradaEstoqueItem', 'EstoqueLoteNota', 'MovimentacaoEstoque', 'SaidaEstoqueItem', 'AjusteEstoqueItem', 'OperacaoFinanceiraConsumoLote', 'AbastecimentoBemConsumoLote']),
    alter_antigas: Object.freeze([
      'ALTER TABLE "EntradaEstoqueItem" ALTER COLUMN "custo_unitario" SET DATA TYPE DECIMAL(18,8)',
      'ALTER TABLE "EntradaEstoqueItem" ALTER COLUMN "custo_kg" SET DATA TYPE DECIMAL(18,8)',
      'ALTER TABLE "EstoqueLoteNota" ALTER COLUMN "custo_unitario" SET DATA TYPE DECIMAL(18,8)',
      'ALTER TABLE "MovimentacaoEstoque" ALTER COLUMN "valor_unitario" SET DATA TYPE DECIMAL(18,8)',
      'ALTER TABLE "MovimentacaoEstoque" ALTER COLUMN "custo_medio_antes" SET DATA TYPE DECIMAL(18,8)',
      'ALTER TABLE "MovimentacaoEstoque" ALTER COLUMN "custo_medio_depois" SET DATA TYPE DECIMAL(18,8)',
      'ALTER TABLE "SaidaEstoqueItem" ALTER COLUMN "custo_unitario" SET DATA TYPE DECIMAL(18,8)',
      'ALTER TABLE "AjusteEstoqueItem" ALTER COLUMN "custo_unitario" SET DATA TYPE DECIMAL(18,8)',
      'ALTER TABLE "OperacaoFinanceiraConsumoLote" ALTER COLUMN "custo_unitario" SET DATA TYPE DECIMAL(18,8)',
      'ALTER TABLE "AbastecimentoBemConsumoLote" ALTER COLUMN "custo_unitario" SET DATA TYPE DECIMAL(18,8)',
    ]),
  }),
  // D-PROD-560: o lançamento avulso "Sem áreas" (num centro de custo) e a máquina lançada sem horas. A mudança é ADITIVA:
  // nenhuma linha muda de valor (as linhas de hoje cumprem os CHECKs novos), nenhuma coluna antiga é removida ou
  // renomeada, nenhuma tabela é criada ou apagada, nenhum DML. Só é CONTRACT porque a allowlist EXPAND recusa, em tabela
  // antiga, ALTER COLUMN, CHECK e FK para tabela antiga (como na D-PROD-531). Depois da guarda (hash pinado; confere que as
  // 3 tabelas existem, que as 2 colunas e a FK novas não existem, que os 2 CHECKs de hoje existem e que as 3 leituras da
  // máquina ainda são NOT NULL, e trava o apontamento e a máquina em ACCESS EXCLUSIVE), EXATAMENTE as 10 instruções
  // abaixo, nesta ordem (texto pinado): as 2 colunas anuláveis sem DEFAULT, a FK composta (cliente_id, empresa_id,
  // centro_custo_id) RESTRICT, o CHECK etapa OU avulso recriado (pasto sem centro OU centro sem pasto), os 3 DROP NOT NULL
  // das leituras e o CHECK das leituras recriado (nenhuma OU as 3). O resto é o CREATE INDEX não-único pela allowlist
  // EXPAND. A guarda só cita o apontamento, a máquina e o centro de custo.
  '20261221100000_atividades_sem_areas': Object.freeze({
    decisao: 'D-PROD-560',
    guarda_sha256: 'ae6ad66ea10b2f0fcf41f36af989cf2b66f23d54f12b88ab3b8f03c752772320',
    drop: Object.freeze([]),
    literais_guarda: Object.freeze(['ApontamentoAtividade', 'ApontamentoAtividadeMaquina', 'CentroCusto']),
    alter_antigas: Object.freeze([
      'ALTER TABLE "ApontamentoAtividade" ADD COLUMN "centro_custo_id" VARCHAR(64)',
      'ALTER TABLE "ApontamentoAtividade" ADD COLUMN "centro_custo_nome" VARCHAR(255)',
      'ALTER TABLE "ApontamentoAtividade" ADD CONSTRAINT "ApontamentoAtividade_cliente_id_empresa_id_centro_custo_id_fkey" FOREIGN KEY ("cliente_id", "empresa_id", "centro_custo_id") REFERENCES "CentroCusto"("cliente_id", "empresa_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE',
      'ALTER TABLE "ApontamentoAtividade" DROP CONSTRAINT "ApontamentoAtividade_etapa_ou_avulso_check"',
      'ALTER TABLE "ApontamentoAtividade" ADD CONSTRAINT "ApontamentoAtividade_etapa_ou_avulso_check" CHECK ("processo_area_etapa_id" IS NOT NULL OR ("tipo_atividade_id" IS NOT NULL AND "tipo_atividade_nome" IS NOT NULL AND (("area_id" IS NOT NULL AND "area_nome" IS NOT NULL AND "centro_custo_id" IS NULL) OR ("area_id" IS NULL AND "area_nome" IS NULL AND "centro_custo_id" IS NOT NULL AND "centro_custo_nome" IS NOT NULL))))',
      'ALTER TABLE "ApontamentoAtividadeMaquina" ALTER COLUMN "leitura_inicial" DROP NOT NULL',
      'ALTER TABLE "ApontamentoAtividadeMaquina" ALTER COLUMN "leitura_final" DROP NOT NULL',
      'ALTER TABLE "ApontamentoAtividadeMaquina" ALTER COLUMN "uso" DROP NOT NULL',
      'ALTER TABLE "ApontamentoAtividadeMaquina" DROP CONSTRAINT "ApontamentoAtividadeMaquina_leitura_check"',
      'ALTER TABLE "ApontamentoAtividadeMaquina" ADD CONSTRAINT "ApontamentoAtividadeMaquina_leitura_check" CHECK (("leitura_inicial" IS NULL AND "leitura_final" IS NULL AND "uso" IS NULL) OR ("leitura_inicial" IS NOT NULL AND "leitura_final" IS NOT NULL AND "leitura_inicial" >= 0 AND "leitura_final" > "leitura_inicial" AND "uso" = "leitura_final" - "leitura_inicial"))',
    ]),
  }),
  // D-PROD-574: o mesmo produto no mesmo depósito em várias linhas da entrada e da saída. Sem DROP TABLE e sem resto:
  // depois da guarda, EXATAMENTE os 2 DROP INDEX abaixo, nesta ordem (o índice do ajuste fica). A guarda só cita
  // EntradaEstoqueItem e SaidaEstoqueItem.
  '20261223100000_estoque_linhas_repetidas': Object.freeze({
    decisao: 'D-PROD-574',
    guarda_sha256: 'cc556632aaf38b2a3be598abd73ca6ed8ee6fad57ef0887c91d284c7d57aa115',
    drop: Object.freeze([]),
    literais_guarda: Object.freeze(['EntradaEstoqueItem', 'SaidaEstoqueItem']),
    alter_antigas: Object.freeze([
      'DROP INDEX "EntradaEstoqueItem_par_vigente_key"',
      'DROP INDEX "SaidaEstoqueItem_par_key"',
    ]),
  }),
  // D-PROD-608: as máquinas do serviço, o diário de cada máquina, a conclusão do serviço e o operador no lançamento. A
  // mudança é ADITIVA: nenhuma linha muda de valor (as colunas novas nascem nulas), nenhuma coluna antiga é removida,
  // renomeada ou alterada, nenhuma tabela é apagada, nenhum DML. Só é CONTRACT porque a allowlist EXPAND recusa, em
  // tabela antiga, ADD COLUMN em instrução múltipla, FK para tabela antiga e CHECK (como na D-PROD-560). Depois da guarda
  // (hash pinado; confere que as 4 tabelas antigas existem, que as 7 colunas novas e as 4 tabelas novas não existem, e
  // trava o apontamento e a máquina em ACCESS EXCLUSIVE), EXATAMENTE as 11 instruções abaixo, nesta ordem (texto
  // pinado): as 7 colunas anuláveis sem DEFAULT, uma por instrução, as 3 FKs compostas pelo tenant, RESTRICT (o operador
  // do lançamento e o da máquina para "Fornecedor", o serviço da máquina para "TipoAtividade") e o CHECK da área feita.
  // O resto, pela allowlist EXPAND: as 4 tabelas novas com índices, FKs, CHECKs e RLS, e os 3 CREATE INDEX não-únicos,
  // tenant-first, nas tabelas antigas. A guarda só cita as 4 tabelas antigas e as 4 criadas no resto.
  '20261229100000_maquinas_do_servico': Object.freeze({
    decisao: 'D-PROD-608',
    guarda_sha256: '9e2bbc615444eac635667ffc8e44c62776b4632e0391001a984c885b0bd25de0',
    drop: Object.freeze([]),
    literais_guarda: Object.freeze(['ApontamentoAtividade', 'ApontamentoAtividadeMaquina', 'Fornecedor', 'TipoAtividade']),
    alter_antigas: Object.freeze([
      'ALTER TABLE "ApontamentoAtividade" ADD COLUMN "operador_id" VARCHAR(64)',
      'ALTER TABLE "ApontamentoAtividade" ADD COLUMN "operador_nome" VARCHAR(255)',
      'ALTER TABLE "ApontamentoAtividadeMaquina" ADD COLUMN "operador_id" VARCHAR(64)',
      'ALTER TABLE "ApontamentoAtividadeMaquina" ADD COLUMN "operador_nome" VARCHAR(255)',
      'ALTER TABLE "ApontamentoAtividadeMaquina" ADD COLUMN "servico_tipo_id" VARCHAR(64)',
      'ALTER TABLE "ApontamentoAtividadeMaquina" ADD COLUMN "servico_nome" VARCHAR(255)',
      'ALTER TABLE "ApontamentoAtividadeMaquina" ADD COLUMN "area_feita" DECIMAL(14,4)',
      'ALTER TABLE "ApontamentoAtividade" ADD CONSTRAINT "ApontamentoAtividade_cliente_id_operador_id_fkey" FOREIGN KEY ("cliente_id", "operador_id") REFERENCES "Fornecedor"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE',
      'ALTER TABLE "ApontamentoAtividadeMaquina" ADD CONSTRAINT "ApontamentoAtividadeMaquina_cliente_id_operador_id_fkey" FOREIGN KEY ("cliente_id", "operador_id") REFERENCES "Fornecedor"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE',
      'ALTER TABLE "ApontamentoAtividadeMaquina" ADD CONSTRAINT "ApontamentoAtividadeMaquina_cliente_id_servico_tipo_id_fkey" FOREIGN KEY ("cliente_id", "servico_tipo_id") REFERENCES "TipoAtividade"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE',
      'ALTER TABLE "ApontamentoAtividadeMaquina" ADD CONSTRAINT "ApontamentoAtividadeMaquina_area_feita_check" CHECK ("area_feita" IS NULL OR "area_feita" >= 0)',
    ]),
  }),
  // D-PROD-679: os 3 custos de máquina com 4 casas (moeda de três casas). A mudança só ALARGA: DECIMAL(14,2) →
  // DECIMAL(16,4), os mesmos 12 dígitos inteiros e mais 2 casas; nenhum valor muda, nenhuma coluna sai, muda de nome ou
  // de obrigatoriedade, nenhuma tabela é criada ou apagada, nenhum DML. Só é CONTRACT porque a allowlist EXPAND recusa
  // ALTER COLUMN em tabela antiga. Formato da D-PROD-552: depois da guarda (hash pinado; confere que as 2 tabelas existem
  // e que as 3 colunas ainda são DECIMAL(14,2), e trava as 2 em ACCESS EXCLUSIVE), EXATAMENTE as 3 instruções abaixo,
  // nesta ordem (texto pinado). A guarda só cita as 2 tabelas.
  '20270107100000_custos_maquina_quatro_casas': Object.freeze({
    decisao: 'D-PROD-679',
    guarda_sha256: 'e77b122b26259835a6e71deadbd86c9a2e8c0c238e60570df84ab86f941afa3b',
    drop: Object.freeze([]),
    literais_guarda: Object.freeze(['DiarioMaquina', 'ManutencaoBem']),
    alter_antigas: Object.freeze([
      'ALTER TABLE "DiarioMaquina" ALTER COLUMN "custo" SET DATA TYPE DECIMAL(16,4)',
      'ALTER TABLE "ManutencaoBem" ALTER COLUMN "valor_mao_de_obra" SET DATA TYPE DECIMAL(16,4)',
      'ALTER TABLE "ManutencaoBem" ALTER COLUMN "valor_terceiro" SET DATA TYPE DECIMAL(16,4)',
    ]),
  }),
  // D-PROD-703: a trilha de auditoria só cresce. É ADITIVA para os dados: nenhuma linha muda, nenhuma coluna, tabela,
  // índice ou constraint sai, nenhum DML. Só é CONTRACT porque a allowlist EXPAND recusa REVOKE e GRANT (e continua
  // recusando): aqui eles só existem dentro do bloco DO pinado, que é a 1ª instrução. O bloco só age se o papel
  // `maike_vercel` existir e não for o dono da tabela, e só cita as 4 tabelas de registro. Sem DROP e sem
  // `alter_antigas`: o resto (5 CREATE INDEX não únicos e 6 ADD COLUMN anuláveis, sem DEFAULT) passa pela allowlist EXPAND.
  '20270107110000_rastreabilidade_e_indices': Object.freeze({
    decisao: 'D-PROD-703',
    guarda_sha256: 'e81a29868132879ccbc39ba9ea5b3d4b43243ad74b0279198ba0ba220e102d82',
    drop: Object.freeze([]),
    literais_guarda: Object.freeze(['AuditLog', 'EventoSegurancaAdminMaike', 'AuditoriaCatalogoGlobal']),
    alter_antigas: Object.freeze([]),
  }),
  // D-PROD-760: o abastecimento único. ADITIVA para os dados: nenhuma linha muda de valor, nenhuma coluna ou tabela sai ou
  // muda de nome, nenhum DML. Só é CONTRACT porque a allowlist EXPAND recusa, em tabela antiga, DROP NOT NULL, coluna
  // alargada, CHECK trocado e FK. Depois da guarda (hash pinado; confere que as 6 tabelas existem, que nenhuma coluna nova
  // existe, que o tanque ainda é obrigatório, que a observação ainda tem 500 e que o CHECK do medidor ainda exige a
  // leitura, e trava "AbastecimentoBem" em ACCESS EXCLUSIVE), EXATAMENTE as 20 instruções abaixo, nesta ordem (texto pinado).
  // O CHECK do medidor recriado só ALARGA (aceita o contador sem leitura). O resto são 6 CREATE INDEX não únicos.
  '20270109100000_abastecimento_unico': Object.freeze({
    decisao: 'D-PROD-760',
    guarda_sha256: '3c31b026a51938a612d9ca71e038d2d3e0620e95b2b5894289f56bc8c61aa0d1',
    drop: Object.freeze([]),
    literais_guarda: Object.freeze(['AbastecimentoBem', 'MaquinaServico', 'ApontamentoAtividade', 'Fornecedor', 'Setor', 'AreaPastagem']),
    alter_antigas: Object.freeze([
      'ALTER TABLE "AbastecimentoBem" ADD COLUMN "maquina_servico_id" VARCHAR(64)',
      'ALTER TABLE "AbastecimentoBem" ADD COLUMN "servico_id" VARCHAR(64)',
      'ALTER TABLE "AbastecimentoBem" ADD COLUMN "responsavel_id" VARCHAR(64)',
      'ALTER TABLE "AbastecimentoBem" ADD COLUMN "responsavel_nome" VARCHAR(255)',
      'ALTER TABLE "AbastecimentoBem" ADD COLUMN "setor_id" VARCHAR(64)',
      'ALTER TABLE "AbastecimentoBem" ADD COLUMN "setor_nome" VARCHAR(255)',
      'ALTER TABLE "AbastecimentoBem" ADD COLUMN "area_id" VARCHAR(64)',
      'ALTER TABLE "AbastecimentoBem" ADD COLUMN "area_nome" VARCHAR(255)',
      'ALTER TABLE "AbastecimentoBem" ADD COLUMN "versao_de_id" VARCHAR(64)',
      'ALTER TABLE "AbastecimentoBem" ALTER COLUMN "tanque_id" DROP NOT NULL',
      'ALTER TABLE "AbastecimentoBem" ALTER COLUMN "observacao" SET DATA TYPE VARCHAR(2000)',
      'ALTER TABLE "AbastecimentoBem" DROP CONSTRAINT "AbastecimentoBem_medidor_check"',
      'ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_medidor_check" CHECK (("medidor_tipo" = \'SEM_MEDIDOR\' AND "medidor_unidade" IS NULL AND "medidor_leitura" IS NULL AND "medidor_origem" IS NULL) OR ("medidor_tipo" IN (\'HORIMETRO\', \'ODOMETRO\', \'CICLOS\') AND "medidor_unidade" IS NOT NULL AND (("medidor_leitura" IS NULL AND "medidor_origem" IS NULL) OR ("medidor_leitura" IS NOT NULL AND "medidor_leitura" >= 0 AND "medidor_origem" IS NOT NULL AND "medidor_origem" = \'ABASTECIMENTO\')) AND (("medidor_tipo" = \'HORIMETRO\' AND "medidor_unidade" = \'h\') OR ("medidor_tipo" = \'ODOMETRO\' AND "medidor_unidade" = \'km\') OR ("medidor_tipo" = \'CICLOS\' AND "medidor_unidade" = \'ciclos\'))))',
      'ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_vinculos_check" CHECK (("servico_id" IS NULL) = ("maquina_servico_id" IS NULL) AND ("responsavel_id" IS NULL) = ("responsavel_nome" IS NULL) AND ("setor_id" IS NULL) = ("setor_nome" IS NULL) AND ("area_id" IS NULL) = ("area_nome" IS NULL) AND ("area_id" IS NULL OR "setor_id" IS NOT NULL) AND ("versao_de_id" IS NULL OR ("status" = \'CANCELADO\' AND "versao_de_id" <> "id")))',
      'ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_maquina_servico_fkey" FOREIGN KEY ("cliente_id", "maquina_servico_id") REFERENCES "MaquinaServico"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE',
      'ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_servico_fkey" FOREIGN KEY ("cliente_id", "servico_id") REFERENCES "ApontamentoAtividade"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE',
      'ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_responsavel_fkey" FOREIGN KEY ("cliente_id", "responsavel_id") REFERENCES "Fornecedor"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE',
      'ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_setor_fkey" FOREIGN KEY ("cliente_id", "setor_id") REFERENCES "Setor"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE',
      'ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_area_fkey" FOREIGN KEY ("cliente_id", "area_id") REFERENCES "AreaPastagem"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE',
      'ALTER TABLE "AbastecimentoBem" ADD CONSTRAINT "AbastecimentoBem_versao_de_fkey" FOREIGN KEY ("cliente_id", "versao_de_id") REFERENCES "AbastecimentoBem"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE',
    ]),
  }),
  // D-PROD-731: as automações com condição. A mudança é ADITIVA: nenhuma linha muda de valor, nenhuma coluna ou tabela é
  // removida, renomeada ou alterada, nenhum DML. Só é CONTRACT porque a allowlist EXPAND recusa, em tabela antiga, coluna
  // obrigatória com padrão, CHECK e UNIQUE (como na D-PROD-608). Depois da guarda (hash pinado; confere que as 2 tabelas
  // antigas existem, que as 14 colunas e as 6 tabelas novas não existem e que o CHECK da ação é o
  // antigo, e trava as 2 em ACCESS EXCLUSIVE), EXATAMENTE as 20 instruções abaixo, nesta ordem (texto pinado): as 14
  // colunas, uma por instrução; o CHECK da ação trocado pelo mesmo com 'regra' a mais; os 2 CHECKs novos; o UNIQUE de uma
  // automação por definição e fazenda (coluna nova, nula nas linhas de hoje) e o índice parcial dos avisos em aberto. O
  // resto, pela allowlist EXPAND: as 6 tabelas novas (a base de definições, D-PROD-740, vai junto) com índices, FKs, CHECKs e RLS.
  '20270125100000_automacoes_com_condicao': Object.freeze({
    decisao: 'D-PROD-731',
    guarda_sha256: '07300812333a095edf5ddd92659888f157cacd5218c11c430de955ad1965cb41',
    drop: Object.freeze([]),
    literais_guarda: Object.freeze(['Automacao', 'AvisoInterno']),
    alter_antigas: Object.freeze([
      'ALTER TABLE "Automacao" ADD COLUMN "definicao_id" VARCHAR(64)',
      'ALTER TABLE "Automacao" ADD COLUMN "definicao_versao" INTEGER',
      'ALTER TABLE "Automacao" ADD COLUMN "falhas" INTEGER NOT NULL DEFAULT 0',
      'ALTER TABLE "Automacao" ADD COLUMN "situacoes" JSONB NOT NULL DEFAULT \'{}\'',
      'ALTER TABLE "AvisoInterno" ADD COLUMN "campos" TEXT[] DEFAULT ARRAY[]::TEXT[]',
      'ALTER TABLE "AvisoInterno" ADD COLUMN "categoria" VARCHAR(20) NOT NULL DEFAULT \'informacao\'',
      'ALTER TABLE "AvisoInterno" ADD COLUMN "dados" JSONB',
      'ALTER TABLE "AvisoInterno" ADD COLUMN "destinatarios" TEXT[] DEFAULT ARRAY[]::TEXT[]',
      'ALTER TABLE "AvisoInterno" ADD COLUMN "fonte" VARCHAR(80)',
      'ALTER TABLE "AvisoInterno" ADD COLUMN "prioridade" VARCHAR(8) NOT NULL DEFAULT \'normal\'',
      'ALTER TABLE "AvisoInterno" ADD COLUMN "registro_id" VARCHAR(64)',
      'ALTER TABLE "AvisoInterno" ADD COLUMN "registro_tipo" VARCHAR(80)',
      'ALTER TABLE "AvisoInterno" ADD COLUMN "resolvido_em" TIMESTAMP(3)',
      'ALTER TABLE "AvisoInterno" ADD COLUMN "situacoes" TEXT[] DEFAULT ARRAY[]::TEXT[]',
      'ALTER TABLE "Automacao" DROP CONSTRAINT "Automacao_acao_check"',
      'ALTER TABLE "Automacao" ADD CONSTRAINT "Automacao_acao_check" CHECK ("acao" IN (\'aviso_eventos\', \'aviso_reposicao\', \'regra\'))',
      'ALTER TABLE "Automacao" ADD CONSTRAINT "Automacao_regra_check" CHECK (("acao" = \'regra\') = ("definicao_id" IS NOT NULL AND "definicao_versao" IS NOT NULL))',
      'ALTER TABLE "AvisoInterno" ADD CONSTRAINT "AvisoInterno_prioridade_check" CHECK ("prioridade" IN (\'normal\', \'alta\', \'critica\'))',
      'CREATE UNIQUE INDEX "Automacao_cliente_id_definicao_id_empresa_id_key" ON "Automacao"("cliente_id", "definicao_id", "empresa_id")',
      'CREATE INDEX "AvisoInterno_em_aberto_idx" ON "AvisoInterno"("cliente_id", "automacao_id") WHERE "resolvido_em" IS NULL',
    ]),
  }),
  // D-PROD-818: PDF e planilha num campo do MAK Studio. A mudança só ALARGA: nenhuma linha muda de valor (toda linha de hoje cumpre o
  // CHECK novo), nenhuma coluna ou tabela sai ou muda de nome, nenhum DML. Só é CONTRACT porque a allowlist EXPAND recusa, em tabela
  // antiga, ALTER COLUMN e CHECK. Depois da guarda (hash pinado; confere que a tabela existe, que "mime" ainda tem 32 letras e que o
  // CHECK é o anterior, e trava a tabela em ACCESS EXCLUSIVE), EXATAMENTE as 3 instruções abaixo, nesta ordem (texto pinado).
  '20270204120000_studio_documentos': Object.freeze({
    decisao: 'D-PROD-818',
    guarda_sha256: '6761993703bffa7f877e7557944c5eaaf0d38bc3dea2be9a6c656bdc7d826cd6',
    drop: Object.freeze([]),
    literais_guarda: Object.freeze(['RegistroStudioArquivo']),
    alter_antigas: Object.freeze([
      'ALTER TABLE "RegistroStudioArquivo" ALTER COLUMN "mime" SET DATA TYPE VARCHAR(100)',
      'ALTER TABLE "RegistroStudioArquivo" DROP CONSTRAINT "RegistroStudioArquivo_foto_check"',
      'ALTER TABLE "RegistroStudioArquivo" ADD CONSTRAINT "RegistroStudioArquivo_foto_check" CHECK (("mime" IN (\'image/jpeg\', \'image/png\', \'image/webp\') AND "tamanho" BETWEEN 1 AND 716800) OR ("mime" IN (\'application/pdf\', \'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet\', \'text/csv\') AND "tamanho" BETWEEN 1 AND 2621440))',
    ]),
  }),
  // D-PROD-869: o efeito de verdade marcado no MAK Studio. Só ACRESCENTA: nenhuma linha muda de valor (toda linha de hoje cumpre o CHECK
  // novo), nenhuma coluna ou tabela sai ou muda de nome, nenhum DML. Só é CONTRACT porque a allowlist EXPAND recusa CHECK trocado em
  // tabela antiga. Depois da guarda (hash pinado; confere que a tabela existe, que as colunas novas ainda não existem e que o CHECK é o
  // anterior, e trava a tabela em ACCESS EXCLUSIVE), EXATAMENTE as 4 instruções abaixo, nesta ordem (texto pinado).
  '20270204130000_studio_efeito_real': Object.freeze({
    decisao: 'D-PROD-869',
    guarda_sha256: 'b5dea898e15406ad006423427c2f69f0921033870f53af79a6b2273c2b59422c',
    drop: Object.freeze([]),
    literais_guarda: Object.freeze(['RegistroStudioEfeito']),
    alter_antigas: Object.freeze([
      'ALTER TABLE "RegistroStudioEfeito" ADD COLUMN "destino_id" VARCHAR(64)',
      'ALTER TABLE "RegistroStudioEfeito" ADD COLUMN "destino_numero" VARCHAR(40)',
      'ALTER TABLE "RegistroStudioEfeito" DROP CONSTRAINT "RegistroStudioEfeito_estado_check"',
      'ALTER TABLE "RegistroStudioEfeito" ADD CONSTRAINT "RegistroStudioEfeito_estado_check" CHECK (("modo" = \'simulado\' AND "estado" IN (\'simulado\', \'desfeito\') AND "destino_id" IS NULL) OR ("modo" = \'real\' AND "estado" IN (\'feito\', \'desfeito\') AND "destino_id" IS NOT NULL))',
    ]),
  }),
  // D-PROD-870: o usuário responsável pela manutenção. Só ACRESCENTA: nenhuma linha muda de valor (as de hoje ficam sem responsável),
  // nenhuma coluna ou tabela sai ou muda de nome, nenhum DML. Só é CONTRACT porque a allowlist EXPAND recusa FK para tabela antiga.
  // Depois da guarda (hash pinado; confere que as duas tabelas existem e que a coluna ainda não existe, e trava a tabela em ACCESS
  // EXCLUSIVE), EXATAMENTE as 2 instruções abaixo, nesta ordem (texto pinado), e o índice da FK, não único.
  '20270204140000_manutencao_responsavel': Object.freeze({
    decisao: 'D-PROD-870',
    guarda_sha256: '1e3630a4c3bc50be198c20366cb69108f0a86acaf60e89bfb222a13d398c633b',
    drop: Object.freeze([]),
    literais_guarda: Object.freeze(['ManutencaoBem', 'Usuario']),
    alter_antigas: Object.freeze([
      'ALTER TABLE "ManutencaoBem" ADD COLUMN "responsavel_usuario_id" VARCHAR(64)',
      'ALTER TABLE "ManutencaoBem" ADD CONSTRAINT "ManutencaoBem_cliente_id_responsavel_usuario_id_fkey" FOREIGN KEY ("cliente_id", "responsavel_usuario_id") REFERENCES "Usuario"("cliente_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE',
    ]),
  }),
});

/**
 * PR174-R8: migrations HISTÓRICAS aplicadas à mão em produção, registradas em
 * `_prisma_migrations` com checksum literal 'manual' (documentado em
 * docs/engineering/MAIKE-CATALOGO-OPERACAO-SUPABASE.md, A2). Exceção FECHADA:
 * só estes nomes e só o valor exato 'manual'; qualquer outro checksum diferente
 * do arquivo continua sendo divergência.
 */
export const CHECKSUM_MANUAL_HISTORICO = Object.freeze([
  '20260908174141_p3_foundation',
  '20260909112833_p4_1_setor_native',
  '20260909201703_p4_1_r2_setor_tipo_default',
  '20261027140000_p4_marcas_native',
]);

export const sha256 = (texto) => createHash('sha256').update(texto).digest('hex');
const semComentarios = (sql) => sql.replace(/--[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
const q = (s) => s.replace(/"/g, '');
const ID = '"[A-Za-z_][A-Za-z0-9_]*"';

const norm = (s) => s.replace(/\s+/g, ' ').trim();
const CITACAO_DO = /'([A-Z][A-Za-z]+)'|public\."([A-Za-z]+)"/g;
const tabelasCriadas = (sql) => [...semComentarios(sql).matchAll(new RegExp(`CREATE TABLE (${ID})`, 'g'))].map((x) => q(x[1]));

/**
 * Laço EXPAND (allowlist fechada) sobre UM trecho de SQL, com o conjunto de
 * tabelas `novas` dado pelo chamador.
 */
const classificarExpand = (nome, sqlBruto, { novas, colunasNovasEmAntigas, doAprovados, v }) => {
  let sql = semComentarios(sqlBruto);
  sql = sql.replace(/DO\s+\$\$([\s\S]*?)\$\$\s*;?/g, (_, corpo) => {
    const corpoNorm = norm(corpo);
    if (!doAprovados.includes(sha256(corpoNorm))) v(nome, 'DO_NAO_RECONHECIDO', corpoNorm);
    const citadas = [...corpoNorm.matchAll(CITACAO_DO)].map((x) => x[1] ?? x[2]);
    for (const t of citadas) if (!novas.has(t)) v(nome, 'DO_EM_TABELA_ANTIGA', t);
    return ';';
  });
  for (const bruto of sql.split(';')) {
    const st = norm(bruto);
    if (!st) continue;
    let x;
    if ((x = st.match(new RegExp(`^CREATE TABLE (${ID}) \\(`)))) continue;
    if ((x = st.match(new RegExp(`^CREATE (UNIQUE )?INDEX ${ID} ON (${ID}) ?\\(`)))) {
      if (x[1] && !novas.has(q(x[2]))) v(nome, 'UNIQUE_EM_TABELA_ANTIGA', q(x[2]));
      continue;
    }
    if ((x = st.match(new RegExp(`^ALTER TABLE (${ID}) (.*)$`)))) {
      const tabela = q(x[1]);
      const acao = x[2];
      if (novas.has(tabela)) {
        if (new RegExp(`^(ADD CONSTRAINT ${ID} (FOREIGN KEY|CHECK) |DROP CONSTRAINT ${ID}$|ADD COLUMN ${ID} )`).test(acao)) continue;
        v(nome, 'ALTER_NAO_RECONHECIDO', `${tabela}: ${acao}`);
        continue;
      }
      // Etapa 3A (D-PROD-400, aprovado pelo proprietário): DATE anulável sem DEFAULT também é aditivo (o dia sem hora,
      // como `PosicaoRebanho.identificador_desde`). NOT NULL ou DEFAULT continuam recusados, como nos outros tipos.
      // D-PROD-748: JSONB anulável sem DEFAULT, idem (os campos a mais dos cadastros): só muda o catálogo do banco.
      const col = acao.match(new RegExp(`^ADD COLUMN (${ID}) (VARCHAR\\(\\d+\\)|TEXT|INTEGER|BOOLEAN|DATE|TIMESTAMP\\(3\\)|DECIMAL\\(\\d+,\\d+\\)|JSONB)$`));
      if (col) {
        colunasNovasEmAntigas.add(`${tabela}.${q(col[1])}`);
        continue;
      }
      const fk = acao.match(new RegExp(`^ADD CONSTRAINT ${ID} FOREIGN KEY \\("cliente_id", (${ID})\\) REFERENCES (${ID})\\("cliente_id", "id"\\) ON DELETE (RESTRICT|SET NULL) ON UPDATE CASCADE$`));
      if (fk && colunasNovasEmAntigas.has(`${tabela}.${q(fk[1])}`) && novas.has(q(fk[2]))) continue;
      v(nome, 'ALTER_EM_TABELA_ANTIGA', `${tabela}: ${acao}`);
      continue;
    }
    v(nome, 'SQL_NAO_RECONHECIDO', st);
  }
};

/**
 * `ADD CONSTRAINT` do texto pinado, separados pelo que fazem (`ALTER TABLE "T" ADD CONSTRAINT "C" …` → "T.C"):
 * ALARGADA é a recriada — o `DROP CONSTRAINT` do mesmo nome, na mesma tabela, vem ANTES dela (D-PROD-162: apaga o CHECK
 * e o cria mais largo); ADICIONADA é a que não existia (D-PROD-197: FKs e CHECKs novos). Até a D-PROD-194 todo `ADD
 * CONSTRAINT` pinado era alargamento; o `premerge-migrate` rotula `constraints_alargadas` como "CHECKs alargados".
 */
const constraintsPorEfeito = (alterAntigas) => {
  const apagadas = new Set();
  const alargadas = [];
  const adicionadas = [];
  for (const a of alterAntigas) {
    const apaga = a.match(new RegExp(`^ALTER TABLE (${ID}) DROP CONSTRAINT (${ID})$`));
    if (apaga) {
      apagadas.add(`${q(apaga[1])}.${q(apaga[2])}`);
      continue;
    }
    const cria = a.match(new RegExp(`^ALTER TABLE (${ID}) ADD CONSTRAINT (${ID}) `));
    if (cria) {
      const c = `${q(cria[1])}.${q(cria[2])}`;
      (apagadas.has(c) ? alargadas : adicionadas).push(c);
    }
  }
  return { alargadas, adicionadas };
};

/** D-PROD-197 — colunas acrescentadas a tabela antiga, a partir do texto pinado (`ALTER TABLE "T" ADD COLUMN "c" …`). */
const colunasAdicionadas = (alterAntigas) =>
  alterAntigas.map((a) => a.match(new RegExp(`^ALTER TABLE (${ID}) ADD COLUMN (${ID}) `))).filter(Boolean).map((x) => `${q(x[1])}.${q(x[2])}`);

/** D-PROD-183 — colunas removidas, a partir do texto pinado (`ALTER TABLE "T" DROP COLUMN "c"`). */
const colunasRemovidas = (alterAntigas) =>
  alterAntigas.map((a) => a.match(new RegExp(`^ALTER TABLE (${ID}) DROP COLUMN (${ID})$`))).filter(Boolean).map((x) => `${q(x[1])}.${q(x[2])}`);

/**
 * D-PROD-187 — constraints removidas de vez: `DROP CONSTRAINT` sem um `ADD CONSTRAINT` do mesmo nome na mesma
 * tabela depois (o alargamento da D-PROD-162 apaga e recria; não é remoção).
 */
const constraintsRemovidas = (alterAntigas) => {
  const recriadas = new Set(alterAntigas.map((a) => a.match(new RegExp(`^ALTER TABLE (${ID}) ADD CONSTRAINT (${ID}) `))).filter(Boolean).map((x) => `${q(x[1])}.${q(x[2])}`));
  return alterAntigas.map((a) => a.match(new RegExp(`^ALTER TABLE (${ID}) DROP CONSTRAINT (${ID})$`))).filter(Boolean)
    .map((x) => `${q(x[1])}.${q(x[2])}`).filter((c) => !recriadas.has(c));
};

/** D-PROD-187 — índices removidos, a partir do texto pinado (`DROP INDEX "i"`). */
const indicesRemovidos = (alterAntigas) =>
  alterAntigas.map((a) => a.match(new RegExp(`^DROP INDEX (${ID})$`))).filter(Boolean).map((x) => q(x[1]));

/** D-PROD-187 — tabelas renomeadas, a partir do texto pinado (`ALTER TABLE "A" RENAME TO "B"` → "A→B"). */
const tabelasRenomeadas = (alterAntigas) =>
  alterAntigas.map((a) => a.match(new RegExp(`^ALTER TABLE (${ID}) RENAME TO (${ID})$`))).filter(Boolean).map((x) => `${q(x[1])}→${q(x[2])}`);

/**
 * D-PROD-187 — índices e constraints renomeados, a partir do texto pinado (`ALTER TABLE "T" RENAME CONSTRAINT "a" TO
 * "b"` e `ALTER INDEX "a" RENAME TO "b"` → "a→b").
 */
const nomesRenomeados = (alterAntigas) =>
  alterAntigas
    .map((a) => a.match(new RegExp(`^ALTER TABLE ${ID} RENAME CONSTRAINT (${ID}) TO (${ID})$`)) ?? a.match(new RegExp(`^ALTER INDEX (${ID}) RENAME TO (${ID})$`)))
    .filter(Boolean).map((x) => `${q(x[1])}→${q(x[2])}`);

/**
 * D-PROD-200 — o que cada instrução pinada da conversão escreve, a partir do texto pinado (`INSERT INTO "T" …` →
 * "INSERT INTO T", `UPDATE "T" …` → "UPDATE T"; D-PROD-249: `ALTER TABLE "T" ADD CONSTRAINT "C" …` → "ADD CONSTRAINT
 * T.C"). Instrução de outra forma sai com o começo do próprio texto.
 */
const conversoesDe = (conversao) =>
  conversao.map((c) => {
    const x = c.match(new RegExp(`^(INSERT INTO|UPDATE|DELETE FROM) (${ID})`));
    if (x) return `${x[1]} ${q(x[2])}`;
    // D-PROD-249: a FK composta para a tabela nova, no fim da cauda ("ADD CONSTRAINT T.C").
    const fk = c.match(new RegExp(`^ALTER TABLE (${ID}) ADD CONSTRAINT (${ID}) `));
    return fk ? `ADD CONSTRAINT ${q(fk[1])}.${q(fk[2])}` : c.slice(0, 40);
  });

/**
 * D-PROD-200 — formato CONVERSÃO: casa a CAUDA do arquivo, de trás para frente, sobre as peças não vazias de
 * `instrucoes` a partir de `inicio`: por último EXATAMENTE os `DROP TABLE` de `drop`, na ordem, e logo antes deles
 * EXATAMENTE as instruções `conversao`, na ordem. De trás para frente porque o resto (antes da cauda) tem blocos DO,
 * que contêm ';'; a cauda não tem DO. Devolve o índice da primeira peça da cauda (o resto acaba nele), ou `null` se a
 * cauda não casou (a violação já foi registrada).
 */
const casarCaudaConversao = (instrucoes, inicio, k, nome, v) => {
  const drops = k.drop.map((t) => `DROP TABLE "${t}"`);
  const conversao = k.conversao ?? [];
  const esperadas = [...conversao, ...drops];
  let i = instrucoes.length;
  for (let n = esperadas.length - 1; n >= 0; n--) {
    do i--; while (i >= inicio && !norm(instrucoes[i]));
    const achado = i >= inicio ? norm(instrucoes[i]) : '';
    if (achado === esperadas[n]) continue;
    if (n >= conversao.length) {
      v(nome, 'CONTRACT_DROP_FORA_DO_CONTRATO', `posição ${n - conversao.length}: esperado ${esperadas[n]} encontrado ${achado}`);
    } else {
      v(nome, 'CONTRACT_CONVERSAO_FORA_DO_CONTRATO', `posição ${n}: esperado ${esperadas[n].slice(0, 30)}… encontrado ${achado}`);
    }
    return null;
  }
  return i;
};

/**
 * D-PROD-162 — recorte CONTRACT de UMA migration (nome em `contratos`). Confere
 * a guarda pinada, os DROP e os alargamentos na ordem; devolve o RESTO para a
 * allowlist EXPAND, ou `null` se o recorte já falhou (não há como alinhar o resto).
 * D-PROD-200: com `conversao` não vazia, os DROP saem do início e vão para o FIM, depois da conversão pinada
 * (`casarCaudaConversao`); o resto fica entre os `alter_antigas` e a cauda.
 */
const recortarContract = (m, k, v) => {
  const limpo = semComentarios(m.sql).trim();
  const guarda = limpo.match(/^DO\s+\$\$([\s\S]*?)\$\$\s*;/);
  if (!guarda) {
    v(m.nome, 'CONTRACT_GUARDA_AUSENTE', 'a 1ª instrução tem de ser a guarda DO $$ … $$ pinada');
    return null;
  }
  const corpo = norm(guarda[1]);
  if (sha256(corpo) !== k.guarda_sha256) v(m.nome, 'CONTRACT_GUARDA_NAO_RECONHECIDA', corpo);
  const instrucoes = limpo.slice(guarda[0].length).split(';');
  // D-PROD-208: `drop_no_fim` leva os DROP para a cauda mesmo sem conversão (a tabela que sai ainda é referenciada por uma
  // FK que só cai nos `alter_antigas`).
  const conversao = k.conversao?.length > 0 || k.drop_no_fim === true;
  const dropsNoInicio = conversao ? [] : k.drop;
  for (let i = 0; i < dropsNoInicio.length; i++) {
    const esperado = `DROP TABLE "${dropsNoInicio[i]}"`;
    const achado = norm(instrucoes[i] ?? '');
    if (achado !== esperado) {
      v(m.nome, 'CONTRACT_DROP_FORA_DO_CONTRATO', `posição ${i}: esperado ${esperado} encontrado ${achado}`);
      return null;
    }
  }
  for (let j = 0; j < k.alter_antigas.length; j++) {
    const achado = norm(instrucoes[dropsNoInicio.length + j] ?? '');
    if (achado !== k.alter_antigas[j]) {
      v(m.nome, 'CONTRACT_ALTER_FORA_DO_CONTRATO', `posição ${j}: esperado ${k.alter_antigas[j].slice(0, 30)}… encontrado ${achado}`);
      return null;
    }
  }
  const inicioDoResto = dropsNoInicio.length + k.alter_antigas.length;
  const fimDoResto = conversao ? casarCaudaConversao(instrucoes, inicioDoResto, k, m.nome, v) : instrucoes.length;
  if (fimDoResto === null) return null;
  const resto = instrucoes.slice(inicioDoResto, fimDoResto).join(';');
  const permitidas = new Set([...k.drop, ...tabelasCriadas(resto), ...k.literais_guarda]);
  for (const x of corpo.matchAll(CITACAO_DO)) {
    const t = x[1] ?? x[2];
    if (!permitidas.has(t)) v(m.nome, 'DO_EM_TABELA_ANTIGA', t);
  }
  return resto;
};

/**
 * @param {Array<{nome: string, sql: string}>} migrations
 * @param {{manifesto?: Record<string,string>, doAprovados?: readonly string[], contratos?: Record<string, any>}} [opcoes]
 */
export const classificarMigrations = (migrations, { manifesto = MIGRATIONS_APROVADAS, doAprovados = DO_RLS_APROVADOS, contratos = MIGRATIONS_CONTRACT_APROVADAS } = {}) => {
  const violacoes = [];
  const contract = [];
  const v = (migration, codigo, detalhe) => violacoes.push({ migration, codigo, detalhe: String(detalhe).slice(0, 80) });
  for (const m of migrations) {
    if (!(m.nome in manifesto)) v(m.nome, 'MIGRATION_NAO_APROVADA', 'fora do manifesto da release');
    else if (sha256(m.sql) !== manifesto[m.nome]) v(m.nome, 'MIGRATION_CHECKSUM_DIVERGENTE', 'conteúdo difere do auditado');
  }
  const novas = new Set();
  for (const m of migrations) for (const t of tabelasCriadas(m.sql)) novas.add(t);
  const colunasNovasEmAntigas = new Set();
  for (const m of migrations) {
    const k = Object.hasOwn(contratos, m.nome) && Object.hasOwn(manifesto, m.nome) ? contratos[m.nome] : null;
    if (!k) {
      classificarExpand(m.nome, m.sql, { novas, colunasNovasEmAntigas, doAprovados, v });
      continue;
    }
    const constraints = constraintsPorEfeito(k.alter_antigas);
    contract.push({
      migration: m.nome, decisao: k.decisao, tabelas_removidas: [...k.drop],
      constraints_alargadas: constraints.alargadas, colunas_removidas: colunasRemovidas(k.alter_antigas),
      constraints_removidas: constraintsRemovidas(k.alter_antigas), indices_removidos: indicesRemovidos(k.alter_antigas),
      tabelas_renomeadas: tabelasRenomeadas(k.alter_antigas), nomes_renomeados: nomesRenomeados(k.alter_antigas),
      colunas_adicionadas: colunasAdicionadas(k.alter_antigas), constraints_adicionadas: constraints.adicionadas,
      conversoes: conversoesDe(k.conversao ?? []),
    });
    const resto = recortarContract(m, k, v);
    if (resto !== null) classificarExpand(m.nome, resto, { novas: new Set(tabelasCriadas(resto)), colunasNovasEmAntigas, doAprovados, v });
  }
  const ok = violacoes.length === 0;
  return {
    ok,
    expand: ok && contract.length === 0,
    modo: contract.length ? 'CONTRACT' : 'EXPAND',
    contract,
    tabelas_novas: [...novas].sort(),
    colunas_novas_em_tabelas_antigas: [...colunasNovasEmAntigas].sort(),
    violacoes,
  };
};

/**
 * D-PROD-162 — a release com CONTRACT é ISOLADA (a migration CONTRACT é a única
 * nova) e só é verificada/aplicada com a decisão exata; `--contract` numa release
 * sem CONTRACT é recusado (CONTRACT_INESPERADO). Puro.
 * @param {{nomesNovas: string[], classificacao: {contract: Array<{decisao: string}>}, autorizacao?: string|null}} e
 */
export const conferirReleaseContract = ({ nomesNovas, classificacao, autorizacao }) => {
  const [k] = classificacao.contract ?? [];
  const informada = autorizacao !== undefined && autorizacao !== null;
  if (!k) return informada ? { ok: false, codigo: 'CONTRACT_INESPERADO' } : { ok: true, codigo: null };
  if (nomesNovas.length !== 1 || classificacao.contract.length !== 1) return { ok: false, codigo: 'CONTRACT_NAO_ISOLADO' };
  if (autorizacao !== k.decisao) return { ok: false, codigo: 'CONTRACT_NAO_AUTORIZADO' };
  return { ok: true, codigo: null };
};

/**
 * D-PROD-162 — ambiente do subprocesso `npm run deploy:migrate` do premerge.
 * `MIGRATION_CONTRACT_AUTORIZADO` (lido por `run-migrations.mjs`) só vai quando a
 * release é CONTRACT e a decisão informada conferiu; nunca é herdado do ambiente.
 */
export const envDoDeployMigrate = ({ env, classificacao, autorizacao }) => {
  const saida = { ...env, MIGRATION_EXIGIR_CONFERENCIA: 'sim' };
  delete saida.MIGRATION_CONTRACT_AUTORIZADO;
  const [k] = classificacao.contract ?? [];
  if (k && classificacao.contract.length === 1 && autorizacao === k.decisao) saida.MIGRATION_CONTRACT_AUTORIZADO = k.decisao;
  return saida;
};

/**
 * D-PROD-162 — migrations CONTRACT presentes nas pastas locais e ainda NÃO
 * concluídas (concluída = `finished_at` e sem `rolled_back_at`) no histórico do
 * alvo. Usado pelo runner oficial para exigir a autorização. Puro.
 * @param {{locais: string[], linhas: Array<{migration_name: string, finished_at: any, rolled_back_at: any}>, contratos?: Record<string, {decisao: string}>}} e
 */
export const contractsPendentes = ({ locais, linhas, contratos = MIGRATIONS_CONTRACT_APROVADAS }) => {
  const concluidas = new Set(linhas.filter((l) => l.finished_at && !l.rolled_back_at).map((l) => l.migration_name));
  return Object.keys(contratos)
    .filter((nome) => locais.includes(nome) && !concluidas.has(nome))
    .map((nome) => ({ nome, decisao: contratos[nome].decisao }));
};

/**
 * Conferência do alvo, pura: histórico remoto × migrations locais × manifesto.
 * @param {{locais: Array<{nome: string, checksum: string}>, linhas: Array<{migration_name: string, checksum: string, finished_at: any, rolled_back_at: any}>, aprovadas?: Record<string,string>}} e
 */
export const conferirHistoricoRemoto = ({ locais, linhas, aprovadas = MIGRATIONS_APROVADAS }) => {
  const falhas = [];
  const porNome = new Map(locais.map((l) => [l.nome, l.checksum]));
  const aplicadas = new Set();
  for (const l of linhas) {
    if (l.rolled_back_at) continue;
    if (!l.finished_at) {
      falhas.push(`migration parcialmente aplicada: ${l.migration_name}`);
      continue;
    }
    if (!porNome.has(l.migration_name)) falhas.push(`migration no banco sem arquivo nesta release: ${l.migration_name}`);
    else if (porNome.get(l.migration_name) !== l.checksum && !(l.checksum === 'manual' && CHECKSUM_MANUAL_HISTORICO.includes(l.migration_name))) {
      falhas.push(`checksum divergente no banco: ${l.migration_name}`);
    }
    aplicadas.add(l.migration_name);
  }
  const pendentes = locais.map((l) => l.nome).filter((n) => !aplicadas.has(n));
  for (const n of pendentes) if (!(n in aprovadas)) falhas.push(`pendente fora do manifesto da release: ${n}`);
  return { ok: falhas.length === 0, codigo: falhas.length ? 'PREMERGE_MIGRATIONS_NAO_COMPROVADAS' : null, pendentes, falhas };
};

/**
 * D-PROD-113: migrations do manifesto que FALTAM de verdade na release.
 * Uma migration aprovada que já está na main foi liberada por uma release
 * anterior (ex.: as da PR #174) e não conta como faltando; só falta a que não
 * está nem nas novas da release nem na main. Sem isto, toda release depois da
 * #174 era recusada com MANIFESTO_INCOMPLETO (e o CI da main ficava vermelho).
 * @param {Record<string, string>} manifesto
 * @param {string[]} nomesNovas
 * @param {(nome: string) => boolean} estaNaMain
 */
export const migrationsDoManifestoFaltando = (manifesto, nomesNovas, estaNaMain) =>
  Object.keys(manifesto).filter((n) => !nomesNovas.includes(n) && !estaNaMain(n));
