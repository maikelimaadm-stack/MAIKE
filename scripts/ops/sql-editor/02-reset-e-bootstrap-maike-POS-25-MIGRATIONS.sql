-- =============================================================================
-- MAIKE · PR #145 · 02 — APAGA OS DADOS DE TESTE E CRIA O TENANT "maike"
--                                  com a conta "maike" (ADMINISTRADOR DA FAZENDA)
--                                                              D-PROD-74 (G4-R2)
-- -----------------------------------------------------------------------------
-- SÓ DEPOIS de: (1) as 7 migrations aplicadas pelo runner oficial
-- (npm run deploy:migrate) e (2) o 01-precheck mostrar "PRONTO PARA O 02".
--
-- COMO USAR (Supabase → projeto MAIKE → SQL Editor → New query):
--   1. Cole este arquivo INTEIRO.
--   2. No bloco PARÂMETROS abaixo, troque SÓ o texto COLE_AQUI_A_IMPRESSAO pelo
--      código "impressao_inventario" que o 01 mostrou (12 letras/números).
--   3. Clique Run UMA vez, com o arquivo inteiro (nada selecionado).
--   4. O resultado mostra a SENHA da conta "maike" UMA ÚNICA VEZ: copie-a já
--      para o seu gerenciador de senhas. Ela não fica gravada em lugar nenhum
--      (só o hash bcrypt) e NÃO aparece de novo.
--   5. Rode o 03-postcheck.
--
-- GARANTIAS (falha fechada; qualquer erro desfaz TUDO, nada parcial):
--   - Tudo roda numa única transação: se o editor não executar o arquivo
--     inteiro de uma vez, ele para ANTES de alterar qualquer coisa.
--   - Confere o banco (system_identifier + nome do banco), 25/25 migrations,
--     o conjunto EXATO de 155 tabelas (+ RegistroStudioComentario e VisaoStudio, D-PROD-817, + PropostaCanal, EnvioCanal, MensagemCanal, CodigoCanal, VinculoCanal e DocumentoAssistente, D-PROD-755 e D-PROD-756, + RegistroStudioIndice, RegistroStudioEfeito, RegistroStudioArquivo e RegistroStudio, D-PROD-741, + Importacao, ImportacaoLinha, ModeloDeImportacao e RelatorioSalvo, D-PROD-732 e D-PROD-733, + Definicao e DefinicaoVersao, D-PROD-740, + AutomacaoExecucao, PropostaAutomacao, AvisoDaPessoa e PreferenciaDeAviso, D-PROD-731, + ItemLixeira, D-PROD-730, + OperacaoFinanceiraDespesa, D-PROD-672, + ManutencaoBem, ManutencaoBemItem e PlanoManutencaoBem, D-PROD-644, + TarefaAssistente, D-PROD-629, + ConversaAssistente, D-PROD-623, + MaquinaServico, DiarioMaquina, DiarioMaquinaProduto e ServicoConcluido, D-PROD-608, + MemoriaAssistente e DocumentoConhecimento, D-PROD-592, + AvisoInterno e Automacao, D-PROD-591, + ProdutoReposicaoLocal, D-PROD-578, + EntradaEstoqueDespesa, D-PROD-576, + 53 + 5 do ledger R2E-P1/R1 + 3 de Gestão P1, D-PROD-146, + 1 de Gestão P2, D-PROD-153, + 8 de Gestão P3-01, D-PROD-155, + 1 de Gestão P3-02, D-PROD-156, + 1 de Gestão P3-03, D-PROD-158, + 10 de Patrimônio P1-01, D-PROD-157, + 3 de Patrimônio P1-02, D-PROD-159, − 13 + 7 do Patrimônio simplificado, D-PROD-162, + 1 TipoAtividade, D-PROD-182, + 1 CADESTACOES, D-PROD-188, + 1 CADCURVAGANHO, D-PROD-189, + 1 ApontamentoAtividade, D-PROD-190, + 2 de itens do apontamento, D-PROD-193, − 3 do apontamento antigo + 2 da atividade em dois níveis, D-PROD-200, + 3 das linhas de produto e de máquina, D-PROD-202, + 3 das Formulações, D-PROD-203, + 1 LEITURACOCHO, D-PROD-205, + 4 da mão de obra e do serviço, D-PROD-207, − Funcionario, D-PROD-208, + CADCULTURAS, D-PROD-215, + MEDICAOFORRAGEM, D-PROD-219, + AtividadeArea, D-PROD-249, + 3 das Entradas do Estoque, D-PROD-257, + MotivoEntradaEstoque, D-PROD-259, + 4 da saída manual do Estoque, D-PROD-264, + 3 do ajuste de inventário, D-PROD-272, + AtividadePlantio, D-PROD-274, + Planejamento e PlanejamentoArea, D-PROD-276, + ProdutoUnidadeConversao, D-PROD-288, + as 3 do Diário da máquina, D-PROD-323, − 16 das atividades, D-PROD-383, + as 3 das tarefas no padrão de campo, D-PROD-392, + CADANIMAISLINHA, D-PROD-396, + as 3 da migração do modelo do rebanho, D-PROD-400, − essas 3 e Lote → CADANIMAIS, D-PROD-411, + TipoAtividade, Atividades fatia A, + ModeloProcesso e ModeloProcessoEtapa, Atividades fatia B, + ProcessoArea e ProcessoAreaEtapa, Atividades fatia C, + ApontamentoAtividade, Atividades fatia D; + ModeloProcessoEtapaProduto, ProcessoAreaEtapaProduto e ApontamentoAtividadeProduto, Atividades fatia E1; + ApontamentoAtividadeMaquina e ApontamentoAtividadeMaoObra, Atividades fatia E2; + registro_global, ID Global; + LoteOperacional, D-PROD-575), só tabelas comuns em public, as colunas
--     cliente_id esperadas, a ordem das FKs, nenhuma linha de tabela
--     preservada apontando para o tenant, e a impressão do inventário (com as
--     tabelas travadas contra escrita — mudança desde o 01 = para).
--   - Apaga SOMENTE linhas das 101 tabelas de tenant (por cliente_id) e os
--     clientes de teste. Nunca toca _prisma_migrations, catálogo global,
--     identidade do proprietário (MAIKE Admin), auth, storage, schema, RLS,
--     grants. Sem DROP/TRUNCATE/DDL.
--   - Cria 1 cliente "maike" e 1 conta "maike" (Maike) ativa com
--     papel_tenant = 'administrador', com AuditLog da inicialização e da
--     concessão do papel. Não usa Permissao.is_admin.
--   - Senha: 24 caracteres aleatórios gerados NO BANCO (gen_random_bytes);
--     grava só o hash bcrypt (custo 10, compatível com o login do MAIKE).
--   - Reexecutar no estado já inicializado: não altera nada e NÃO mostra senha.
--     Estado "maike" + outros dados: ANOMALIA, não apaga nada.
-- =============================================================================

-- >>> PARÂMETROS (troque só COLE_AQUI_A_IMPRESSAO) ------------------------------
SET LOCAL maike_op.sid = '7692130048193495360';
SET LOCAL maike_op.banco = 'postgres';
SET LOCAL maike_op.clientes = '1';
SET LOCAL maike_op.impressao = 'COLE_AQUI_A_IMPRESSAO';
-- <<< FIM DOS PARÂMETROS --------------------------------------------------------

-- Resultado só desta transação (some no COMMIT; se o editor não rodar tudo numa
-- transação, esta tabela já não existe quando o bloco abaixo conferir → para).
CREATE TEMP TABLE maike_bootstrap_resultado (
  status text, conta_login text, senha_mostrada_uma_vez text, linhas_apagadas int, observacao text
) ON COMMIT DROP;

DO $maike$
DECLARE
  -- Ordem segura de exclusão (filha → mãe), conferida contra as FKs reais abaixo.
  c_tenant constant text[] := ARRAY[
    -- D-PROD-211 (Fatia 5): o abastecimento (e as fatias FIFO dele) sai antes do tanque, do bem e dos centros
    -- (abaixo); só as fatias FIFO o referenciam.
    -- D-PROD-383: as 16 tabelas das atividades (Atividade*, TipoAtividade, Servico, Planejamento*) saíram.
    -- ATIVIDADES-E2: as máquinas e a mão de obra do apontamento antes do apontamento, da Empresa, do BemPatrimonial e
    -- do Fornecedor (RESTRICT/CASCADE), que elas referenciam.
    -- ID Global: o número de cada lançamento sai primeiro; referencia só o Cliente e o Usuario, ninguém o referencia.
    'registro_global',
    -- D-PROD-608: as máquinas do serviço saem antes do apontamento, do movimento, do bem, do parceiro, do produto, do
    -- depósito e da Empresa, que elas referenciam (RESTRICT); filhas antes das mães (produto do diário, diário, máquina).
    'ManutencaoBemItem','ManutencaoBem','PlanoManutencaoBem',
    -- D-PROD-760: o abastecimento (e as fatias FIFO dele) sai antes da máquina do serviço e do apontamento, que ele referencia.
    'AbastecimentoBemConsumoLote','AbastecimentoBem',
    'DiarioMaquinaProduto','DiarioMaquina','MaquinaServico','ServicoConcluido',
    -- D-PROD-623: a conversa do assistente sai primeiro; referencia só o Cliente
    'ConversaAssistente',
    'TarefaAssistente',
    -- D-PROD-730: a lixeira sai junto com as primeiras; referencia só o Cliente, ninguém a referencia.
    'ItemLixeira',
    -- D-PROD-755 e D-PROD-756: a fila e os envios saem antes do vínculo que eles referenciam; o resto só referencia o Cliente.
    'PropostaCanal','EnvioCanal','MensagemCanal','CodigoCanal','VinculoCanal','DocumentoAssistente',
    -- D-PROD-741: os registros do MAK Studio saem primeiro; índice, efeitos e fotos (filhas) antes do registro, e ele antes
    -- da Definicao, da Empresa e do Cliente, que ele referencia (RESTRICT).
    'RegistroStudioIndice','RegistroStudioEfeito','RegistroStudioArquivo','RegistroStudioComentario','RegistroStudio',
    -- D-PROD-817: a visão guardada só referencia o Cliente, a Empresa e a Definicao, e sai antes delas.
    'VisaoStudio',
    -- D-PROD-733 e D-PROD-732: a linha sai antes da importação; as outras só referenciam o Cliente.
    'ImportacaoLinha','Importacao','ModeloDeImportacao','RelatorioSalvo',
    -- D-PROD-731: o que depende do aviso e da automação sai antes deles; D-PROD-740: a versão sai antes da definição.
    'AvisoDaPessoa','PropostaAutomacao','AutomacaoExecucao','PreferenciaDeAviso',
    'DefinicaoVersao','Definicao',
    -- D-PROD-592: as anotações do assistente e os documentos da base de conhecimento saem primeiro; referenciam só o Cliente
    'MemoriaAssistente','DocumentoConhecimento',
    -- D-PROD-591: as automações e os avisos internos saem primeiro (o aviso antes da automação que ele referencia); referenciam só o Cliente
    'AvisoInterno','Automacao',
    'ApontamentoAtividadeMaquina','ApontamentoAtividadeMaoObra',
    -- D-PROD-392: os responsáveis, os anexos e os comentários da tarefa saem antes dela (anexo antes do comentário).
    'TarefaResponsavel','AnexoTarefa','ComentarioTarefa',
    'HistoricoLancamentoTarefa','LancamentoTarefa','PesoRebanho','PartidaRebanho','EventoRebanho','PosicaoRebanho','RebanhoLedgerAtivacao',
    -- D-PROD-155 (Gestão P3-01): filhas antes das mães; antes dos centros/naturezas que o rateio referencia.
    -- D-PROD-156 (Gestão P3-02): a linha do rateio por item sai antes do item, do documento, das naturezas e dos centros.
    -- D-PROD-158 (Gestão P3-03): o evento de retificação/exclusão sai antes dos documentos e do usuário que ele referencia.
    -- D-PROD-672: as despesas do documento financeiro saem antes do documento e do fornecedor que elas referenciam.
    'OperacaoFinanceiraEvento','LiquidacaoFinanceiraEstorno','LiquidacaoFinanceira','TituloFinanceiro','OperacaoFinanceiraConsumoLote','OperacaoFinanceiraItemRateio','OperacaoFinanceiraDespesa','OperacaoFinanceiraItem','OperacaoFinanceiraRateio','OperacaoFinanceira','PerfilFinanceiroEmpresa',
    -- D-PROD-157/159 (Patrimônio P1-01/P1-02): antes de CentroCusto/Empresa/Fornecedor/Usuario/AreaPastagem, do Produto e dos lotes/movimentos/local que eles referenciam.
    -- D-PROD-162: o Patrimônio simplificado (sem perfis, medições, combustíveis e fator) — filhas antes das mães
    -- (fatias FIFO → abastecimento → Produto aceito pelo tanque → tanque → bem → tipo → família).
    'TanqueBemProduto','TanqueBem','BemPatrimonial','TipoPatrimonial','FamiliaPatrimonial',
    -- D-PROD-257/259: as entradas manuais de estoque (evento e item antes do cabeçalho) saem ANTES dos centros de
    -- custo e de resultado, do fornecedor, do lote, do movimento, do produto e do local que elas referenciam (FKs
    -- RESTRICT); o cadastro de motivos (a entrada o referencia) logo depois delas.
    'ProdutoReposicaoLocal','EntradaEstoqueDespesa','EntradaEstoqueEvento','EntradaEstoqueItem','EntradaEstoque','MotivoEntradaEstoque',
    -- D-PROD-264: as saídas manuais de estoque (evento e item antes do cabeçalho) saem ANTES dos centros de custo e
    -- de resultado, do movimento, do produto, do local e da fazenda que elas referenciam (FKs RESTRICT); o cadastro de
    -- motivos de saída (a saída o referencia) logo depois delas.
    'SaidaEstoqueEvento','SaidaEstoqueItem','SaidaEstoque','MotivoSaidaEstoque',
    -- D-PROD-272: os ajustes de inventário (evento e item antes do cabeçalho) saem ANTES dos centros de custo e de
    -- resultado, do lote, do movimento, do produto, do local e da fazenda que eles referenciam (FKs RESTRICT).
    'AjusteEstoqueEvento','AjusteEstoqueItem','AjusteEstoque',
    -- D-PROD-560: o lançamento passou a referenciar o centro de custo (RESTRICT): o apontamento e os produtos dele
    -- saem ANTES dos centros de custo.
    'ApontamentoAtividadeProduto','ApontamentoAtividade',
    'CentroCustoResultado','CentroCusto','CentroResultado','NaturezaFinanceira',
    -- D-PROD-188: CADESTACOES (estações da fazenda) antes de Empresa, que ela referencia.
    'CADESTACOES',
    -- D-PROD-203: as formulações de suplemento — regras e ingredientes (filhas) antes da formulação, e as três antes
    -- de CADCATEGORIA, Produto e Empresa, que elas referenciam (FKs RESTRICT).
    'CADFORMULACAOREGRA','CADFORMULACAOINGREDIENTE','CADFORMULACAO',
    -- D-PROD-205: as leituras de cocho antes de PontoSuplementacao (CASCADE) e de Empresa (RESTRICT), que elas referenciam.
    'LEITURACOCHO',
    -- D-PROD-219: as medições de forragem antes de AreaPastagem, CADCULTURAS e Empresa (RESTRICT), que elas referenciam.
    'MEDICAOFORRAGEM',
    -- ATIVIDADES-E1: os produtos previstos e gastos antes do apontamento, das etapas, do Produto, do LocalEstoque e da
    -- MovimentacaoEstoque (RESTRICT/CASCADE), que eles referenciam.
    'ProcessoAreaEtapaProduto','ModeloProcessoEtapaProduto',
    -- D-PROD-215: o Cadastro de Culturas referencia Empresa (RESTRICT). D-PROD-216: a Área passou a referenciar a
    -- cultura (RESTRICT): a CADCULTURAS sai logo DEPOIS de AreaPastagem, e a Empresa foi para o fim (antes de Cliente) —
    -- nenhuma tabela da lista a referencia depois dela, e ela só referencia Cliente.
    'AplicacaoMedicamento','AuditLog','Bebedouro','BebedouroAlerta','BebedouroHistorico','BebedouroSanidade',
    -- D-PROD-187: CategoriaManejo passou a se chamar CADCATEGORIA (nome físico; o model Prisma não mudou).
    -- D-PROD-189/D-PROD-195: CADCURVAGANHO (curvas de ganho) depois de CADCATEGORIA, que a referencia, e antes de Empresa.
    'Categoria','CADCATEGORIA','CADCURVAGANHO','ConfiguracaoIcone','EntidadeCodigoSequencia','EstoqueLoteNota',
    'EventoSanitario','Fornecedor','LinhaGeografica','LocalEstoque',
    'ManejoTecnicoRebanho','Marca','MovimentacaoEstoque','MovimentacaoMapa','MovimentacaoPecuaria',
    'OperacaoIdempotente','Permissao','PontoReferencia','PontoSuplementacao','ProdutoUnidadeConversao','Produto','RegistroAnexo',
    -- D-PROD-575: o lote operacional sai DEPOIS da PosicaoRebanho e da CADANIMAIS, que o referenciam (RESTRICT), e
    -- ANTES da Empresa e do Cliente, que ele referencia.
    'SuplementacaoEvento','SuplementacaoLote','UnidadeMedida','Usuario','CADANIMAISLINHA','CADANIMAIS','LoteOperacional',
    'TipoTarefa','ProcessoAreaEtapa','ProcessoArea','ModeloProcessoEtapa','ModeloProcesso','TipoAtividade','AreaPastagem','CADCULTURAS','GrupoAtividade','Setor','Empresa'];
  c_preservadas constant text[] := ARRAY[
    'AdminPrincipalMaike','AuditoriaCatalogoGlobal','CatalogoAsset','CatalogoCategoriaVisual','CatalogoIcone',
    'CatalogoMeta','CatalogoRegraMisto','CatalogoRegraMistoCategoria','CatalogoTipoEntidade',
    'CodigoRecuperacaoAdminMaike','EventoSegurancaAdminMaike','OperadorProdutoMaike','SessaoAdminMaike'];
  c_novas constant text[] := ARRAY[
    '20261028250000_catalogo_global_slice1','20261028250100_catalogo_global_slice1_schema_fix',
    '20261028250200_catalogo_global_slice1_r1_assets','20261029100000_scale01_usuario_keyset_index',
    '20261029200000_categoria_manejo_vinculo_catalogo','20261029300000_admin_principal_maike',
    '20261029400000_usuario_papel_tenant'];
  v_ordem text[] := c_tenant || ARRAY['Cliente'];
  v_esperadas text[];
  v_sid text; v_banco text; v_clientes_esp int; v_impressao_esp text;
  v_impressao text; v_ids text[]; v_n int; v_total int := 0; v_tab text; v_txt text;
  v_preservadas_antes text; v_preservadas_depois text; v_mig_antes int; v_mig_depois int;
  v_cliente_maike int; v_login_maike int; v_extra int; v_aud_fora int;
  v_cliente_id text; v_usuario_id text; v_senha text; v_hash text; v_req text;
  r record;
BEGIN
  -- 0. Executado como um todo, numa única transação, com os parâmetros desta execução?
  IF to_regclass('pg_temp.maike_bootstrap_resultado') IS NULL THEN
    RAISE EXCEPTION 'MAIKE-02: rode o arquivo INTEIRO de uma vez (Run sem seleção). Nada foi alterado.';
  END IF;
  v_sid := current_setting('maike_op.sid', true);
  v_banco := current_setting('maike_op.banco', true);
  v_clientes_esp := nullif(current_setting('maike_op.clientes', true), '')::int;
  v_impressao_esp := current_setting('maike_op.impressao', true);
  IF v_sid IS NULL OR v_banco IS NULL OR v_clientes_esp IS NULL OR v_impressao_esp IS NULL THEN
    RAISE EXCEPTION 'MAIKE-02: parâmetros ausentes (rode o arquivo inteiro). Nada foi alterado.';
  END IF;
  IF v_impressao_esp !~ '^[0-9a-f]{12}$' THEN
    RAISE EXCEPTION 'MAIKE-02: cole no parâmetro a impressao_inventario (12 caracteres) mostrada pelo 01. Nada foi alterado.';
  END IF;
  PERFORM set_config('lock_timeout', '5s', true);
  PERFORM set_config('statement_timeout', '120s', true);

  -- 1. Alvo.
  IF (SELECT system_identifier::text FROM pg_control_system()) <> v_sid OR current_database() <> v_banco THEN
    RAISE EXCEPTION 'MAIKE-02: este NÃO é o banco esperado. Nada foi alterado.';
  END IF;

  -- 2. Schema: as 25 migrations concluídas, nenhuma com falha, as 7 da PR presentes.
  SELECT count(*) INTO v_mig_antes FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL;
  IF v_mig_antes < 25
     OR EXISTS (SELECT 1 FROM "_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL)
     OR (SELECT count(*) FROM unnest(c_novas) n
          WHERE EXISTS (SELECT 1 FROM "_prisma_migrations" m WHERE m.migration_name = n AND m.finished_at IS NOT NULL AND m.rolled_back_at IS NULL)) <> 7 THEN
    RAISE EXCEPTION 'MAIKE-02: as 7 migrations ainda não foram aplicadas pelo runner oficial (precisa das 25 migrations até a PR #145). Nada foi alterado.';
  END IF;

  -- 3. Conjunto EXATO de tabelas; nada além de tabelas comuns em public.
  v_esperadas := v_ordem || c_preservadas || ARRAY['_prisma_migrations'];
  IF EXISTS (SELECT 1 FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
              WHERE ns.nspname = 'public' AND c.relkind IN ('p','v','m','f')) THEN
    RAISE EXCEPTION 'MAIKE-02: há view/partição/tabela estrangeira em public; revise antes. Nada foi alterado.';
  END IF;
  SELECT string_agg(c.relname, ', ' ORDER BY c.relname) INTO v_txt
    FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
   WHERE ns.nspname = 'public' AND c.relkind = 'r' AND NOT (c.relname = ANY (v_esperadas));
  IF v_txt IS NOT NULL THEN
    RAISE EXCEPTION 'MAIKE-02: tabela(s) fora do schema conhecido: %. Nada foi alterado.', v_txt;
  END IF;
  IF (SELECT count(*) FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
       WHERE ns.nspname = 'public' AND c.relkind = 'r' AND c.relname = ANY (v_esperadas)) <> cardinality(v_esperadas) THEN
    RAISE EXCEPTION 'MAIKE-02: falta tabela esperada em public. Nada foi alterado.';
  END IF;

  -- 4. cliente_id exatamente nas 82 de tenant (+ OperadorProdutoMaike, preservada).
  IF (SELECT array_agg(table_name::text ORDER BY table_name) FROM information_schema.columns
       WHERE table_schema = 'public' AND column_name = 'cliente_id')
     IS DISTINCT FROM (SELECT array_agg(x ORDER BY x) FROM unnest(c_tenant || ARRAY['OperadorProdutoMaike']) x) THEN
    RAISE EXCEPTION 'MAIKE-02: as tabelas com cliente_id não são as esperadas. Nada foi alterado.';
  END IF;

  -- 5. Ordem de FK: toda filha sai antes da mãe; auto-referência só em Categoria e nos centros (D-PROD-146; anuláveis).
  FOR r IN
    SELECT c.conrelid::regclass::text AS filha_q, c.confrelid::regclass::text AS mae_q,
           (SELECT relname FROM pg_class WHERE oid = c.conrelid)::text AS filha,
           (SELECT relname FROM pg_class WHERE oid = c.confrelid)::text AS mae
      FROM pg_constraint c JOIN pg_namespace ns ON ns.oid = c.connamespace
     WHERE c.contype = 'f' AND ns.nspname = 'public'
  LOOP
    IF r.mae = ANY (v_ordem) AND NOT (r.filha = ANY (v_ordem)) THEN
      -- preservada → tenant: só pode existir se a preservada não referenciar ninguém
      EXECUTE format('SELECT count(*) FROM public.%I', r.filha) INTO v_n;
      IF v_n > 0 THEN
        RAISE EXCEPTION 'MAIKE-02: a tabela preservada % tem linhas que podem referenciar o tenant; revise. Nada foi alterado.', r.filha;
      END IF;
    ELSIF r.filha = ANY (v_ordem) AND r.mae = ANY (v_ordem) THEN
      IF r.filha = r.mae AND r.filha NOT IN ('Categoria', 'CentroCusto', 'CentroResultado', 'NaturezaFinanceira', 'AbastecimentoBem') THEN
        RAISE EXCEPTION 'MAIKE-02: auto-referência inesperada em %. Nada foi alterado.', r.filha;
      END IF;
      IF r.filha <> r.mae AND array_position(v_ordem, r.filha) > array_position(v_ordem, r.mae) THEN
        RAISE EXCEPTION 'MAIKE-02: ordem de FK inválida (% → %). Nada foi alterado.', r.filha, r.mae;
      END IF;
    END IF;
  END LOOP;

  -- 6. Estado: já inicializado / anômalo / a inicializar.
  SELECT count(*) INTO v_cliente_maike FROM "Cliente" WHERE codigo = 'maike';
  SELECT count(*) INTO v_login_maike FROM "Usuario" WHERE lower(login) = 'maike';
  IF v_cliente_maike + v_login_maike > 0 THEN
    SELECT count(*) INTO v_aud_fora FROM "AuditLog" WHERE acao NOT IN ('ops_inicializacao', 'papel_tenant');
    v_extra := 0;
    FOREACH v_tab IN ARRAY c_tenant LOOP
      CONTINUE WHEN v_tab IN ('Usuario', 'AuditLog');
      EXECUTE format('SELECT count(*) FROM public.%I', v_tab) INTO v_n;
      v_extra := v_extra + v_n;
    END LOOP;
    IF (SELECT count(*) FROM "Cliente") = 1 AND v_cliente_maike = 1
       AND (SELECT count(*) FROM "Usuario") = 1 AND v_login_maike = 1
       AND EXISTS (SELECT 1 FROM "Usuario" u JOIN "Cliente" c ON c.id = u.cliente_id
                    WHERE c.codigo = 'maike' AND u.login = 'maike' AND u.ativo AND c.ativo AND u.papel_tenant = 'administrador')
       AND v_extra = 0 AND v_aud_fora = 0 THEN
      INSERT INTO maike_bootstrap_resultado VALUES
        ('JA_INICIALIZADO', 'maike', NULL, 0, 'Nada foi alterado. A senha NÃO é mostrada de novo (use a que você guardou ou troque-a no MAIKE).');
      RETURN;
    END IF;
    RAISE EXCEPTION 'MAIKE-02: ANOMALIA — o cliente/login "maike" já existe junto com outros dados ou com papel diferente de administrador. Nada foi apagado; revisão humana.';
  END IF;

  -- 7. Trava as tabelas de tenant contra escrita e confere a impressão do inventário.
  LOCK TABLE "PropostaCanal","EnvioCanal","MensagemCanal","CodigoCanal","VinculoCanal","DocumentoAssistente","RegistroStudioIndice","RegistroStudioEfeito","RegistroStudioArquivo","RegistroStudioComentario","RegistroStudio","VisaoStudio","ItemLixeira","ImportacaoLinha","Importacao","ModeloDeImportacao","RelatorioSalvo","AvisoDaPessoa","PropostaAutomacao","AutomacaoExecucao","PreferenciaDeAviso","DefinicaoVersao","Definicao","AvisoInterno","Automacao","TarefaResponsavel","AnexoTarefa","ComentarioTarefa","HistoricoLancamentoTarefa","LancamentoTarefa","PesoRebanho","PartidaRebanho","EventoRebanho","PosicaoRebanho","RebanhoLedgerAtivacao",
    "OperacaoFinanceiraEvento","LiquidacaoFinanceiraEstorno","LiquidacaoFinanceira","TituloFinanceiro","OperacaoFinanceiraConsumoLote","OperacaoFinanceiraItemRateio","OperacaoFinanceiraDespesa","OperacaoFinanceiraItem","OperacaoFinanceiraRateio","OperacaoFinanceira","PerfilFinanceiroEmpresa","AbastecimentoBemConsumoLote","AbastecimentoBem","TanqueBemProduto","TanqueBem","BemPatrimonial","TipoPatrimonial","FamiliaPatrimonial","CentroCustoResultado","CentroCusto","CentroResultado","NaturezaFinanceira","CADESTACOES","CADFORMULACAOREGRA","CADFORMULACAOINGREDIENTE","CADFORMULACAO","LEITURACOCHO","MEDICAOFORRAGEM","CADCULTURAS",
    "AplicacaoMedicamento","AuditLog","Bebedouro","BebedouroAlerta","BebedouroHistorico","BebedouroSanidade",
    "Categoria","CADCATEGORIA","CADCURVAGANHO","ConfiguracaoIcone","Empresa","ProdutoReposicaoLocal","EntradaEstoqueDespesa","EntradaEstoqueEvento","EntradaEstoqueItem","EntradaEstoque","MotivoEntradaEstoque","SaidaEstoqueEvento","SaidaEstoqueItem","SaidaEstoque","MotivoSaidaEstoque","AjusteEstoqueEvento","AjusteEstoqueItem","AjusteEstoque","EntidadeCodigoSequencia","EstoqueLoteNota",
    "EventoSanitario","Fornecedor","LinhaGeografica","LocalEstoque",
    "ManejoTecnicoRebanho","Marca","MovimentacaoEstoque","MovimentacaoMapa","MovimentacaoPecuaria",
    "OperacaoIdempotente","Permissao","PontoReferencia","PontoSuplementacao","ProdutoUnidadeConversao","Produto","RegistroAnexo",
    "SuplementacaoEvento","SuplementacaoLote","UnidadeMedida","Usuario","CADANIMAISLINHA","CADANIMAIS",
    "TipoTarefa","AreaPastagem","GrupoAtividade","Setor","Cliente" IN EXCLUSIVE MODE;
  SELECT left(md5('v1|'
           || (SELECT string_agg(c.relname, ',' ORDER BY c.relname) FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace
                WHERE ns.nspname = 'public' AND c.relkind IN ('r','p','v','m','f')) || '|'
           || (SELECT string_agg(t.nome || '=' ||
                 (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM public.%I', t.nome), false, true, '')))[1]::text,
                 ',' ORDER BY t.ord)
                 FROM unnest(v_ordem) WITH ORDINALITY AS t(nome, ord)) || '|'
           || (SELECT coalesce(string_agg(id, ',' ORDER BY id), '') FROM "Cliente")), 12)
    INTO v_impressao;
  IF v_impressao <> v_impressao_esp THEN
    RAISE EXCEPTION 'MAIKE-02: o inventário mudou desde o 01 (impressão %, esperada %): rode o 01 de novo e confira. Nada foi alterado.', v_impressao, v_impressao_esp;
  END IF;
  SELECT array_agg(id ORDER BY id) INTO v_ids FROM "Cliente";
  IF coalesce(cardinality(v_ids), 0) <> v_clientes_esp THEN
    RAISE EXCEPTION 'MAIKE-02: % cliente(s) no banco; o parâmetro autoriza %. Nada foi alterado.', coalesce(cardinality(v_ids), 0), v_clientes_esp;
  END IF;

  SELECT string_agg(p || '=' || (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM public.%I', p), false, true, '')))[1]::text, ',' ORDER BY p)
    INTO v_preservadas_antes FROM unnest(c_preservadas) p;

  -- 8. Apaga só as linhas dos clientes de teste (auto-referência de Categoria primeiro).
  UPDATE "Categoria" SET categoria_pai_id = NULL WHERE cliente_id = ANY (v_ids) AND categoria_pai_id IS NOT NULL;
  -- D-PROD-146: árvores dos centros (FK composta com pai_id anulável).
  UPDATE "CentroCusto" SET pai_id = NULL WHERE cliente_id = ANY (v_ids) AND pai_id IS NOT NULL;
  UPDATE "CentroResultado" SET pai_id = NULL WHERE cliente_id = ANY (v_ids) AND pai_id IS NOT NULL;
  -- D-PROD-153: árvore das naturezas financeiras (FK composta com pai_id anulável).
  UPDATE "NaturezaFinanceira" SET pai_id = NULL WHERE cliente_id = ANY (v_ids) AND pai_id IS NOT NULL;
  -- D-PROD-760: a versão anterior de um abastecimento corrigido aponta para ele (FK composta com versao_de_id anulável).
  UPDATE "AbastecimentoBem" SET versao_de_id = NULL WHERE cliente_id = ANY (v_ids) AND versao_de_id IS NOT NULL;
  FOREACH v_tab IN ARRAY c_tenant LOOP
    EXECUTE format('DELETE FROM public.%I WHERE cliente_id = ANY ($1)', v_tab) USING v_ids;
    GET DIAGNOSTICS v_n = ROW_COUNT;
    v_total := v_total + v_n;
  END LOOP;
  DELETE FROM "Cliente" WHERE id = ANY (v_ids);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  v_total := v_total + v_n;

  -- 9. Cria o tenant técnico e a conta administradora (senha só na memória desta transação).
  v_cliente_id := 'c' || substr(md5(gen_random_uuid()::text), 1, 24);
  v_usuario_id := 'c' || substr(md5(gen_random_uuid()::text), 1, 24);
  v_senha := translate(encode(extensions.gen_random_bytes(18), 'base64'), '+/=', '-_');
  v_hash := extensions.crypt(v_senha, extensions.gen_salt('bf', 10));
  v_req := 'ops-sqleditor-' || gen_random_uuid()::text;
  INSERT INTO "Cliente" (id, codigo, nome, ativo, "createdAt", "updatedAt")
    VALUES (v_cliente_id, 'maike', 'MAIKE', true, now(), now());
  INSERT INTO "Usuario" (id, cliente_id, nome, login, senha_hash, ativo, papel_tenant, "createdAt", "updatedAt")
    VALUES (v_usuario_id, v_cliente_id, 'Maike', 'maike', v_hash, true, 'administrador', now(), now());
  INSERT INTO "AuditLog" (id, cliente_id, usuario_id, acao, entidade, entidade_id, dados_anteriores, dados_novos, request_id, "createdAt", "updatedAt")
    VALUES
    ('c' || substr(md5(gen_random_uuid()::text), 1, 24), v_cliente_id, NULL, 'ops_inicializacao', 'Cliente', v_cliente_id,
     jsonb_build_object('clientes', cardinality(v_ids), 'linhas', v_total),
     jsonb_build_object('cliente_codigo', 'maike', 'conta_login', 'maike', 'via', 'scripts/ops/sql-editor/02-reset-e-bootstrap-maike-POS-25-MIGRATIONS.sql'),
     v_req, now(), now()),
    ('c' || substr(md5(gen_random_uuid()::text), 1, 24), v_cliente_id, NULL, 'papel_tenant', 'Usuario', v_usuario_id,
     jsonb_build_object('papel_tenant', NULL, 'motivo', 'bootstrap inicial autorizado pelo proprietário'),
     jsonb_build_object('papel_tenant', 'administrador', 'via', 'scripts/ops/sql-editor/02-reset-e-bootstrap-maike-POS-25-MIGRATIONS.sql'),
     v_req, now(), now());

  -- 10. Confere o estado final antes do COMMIT (qualquer desvio desfaz tudo).
  IF extensions.crypt(v_senha, v_hash) <> v_hash THEN
    RAISE EXCEPTION 'MAIKE-02: verificação do hash falhou; desfeito.';
  END IF;
  FOREACH v_tab IN ARRAY c_tenant LOOP
    EXECUTE format('SELECT count(*) FROM public.%I', v_tab) INTO v_n;
    IF v_n <> (CASE v_tab WHEN 'Usuario' THEN 1 WHEN 'AuditLog' THEN 2 ELSE 0 END) THEN
      RAISE EXCEPTION 'MAIKE-02: estado final inesperado em % (%); desfeito.', v_tab, v_n;
    END IF;
  END LOOP;
  IF (SELECT count(*) FROM "Cliente") <> 1 THEN RAISE EXCEPTION 'MAIKE-02: estado final inesperado em Cliente; desfeito.'; END IF;
  SELECT string_agg(p || '=' || (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM public.%I', p), false, true, '')))[1]::text, ',' ORDER BY p)
    INTO v_preservadas_depois FROM unnest(c_preservadas) p;
  SELECT count(*) INTO v_mig_depois FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL;
  IF v_preservadas_depois IS DISTINCT FROM v_preservadas_antes OR v_mig_depois <> v_mig_antes THEN
    RAISE EXCEPTION 'MAIKE-02: tabelas preservadas ou migrations mudaram; desfeito.';
  END IF;

  INSERT INTO maike_bootstrap_resultado VALUES
    ('CONCLUIDO', 'maike', v_senha, v_total,
     'Copie a senha AGORA para o seu gerenciador de senhas: ela não fica gravada e não aparece de novo. Depois rode o 03-postcheck.');
END
$maike$;

SELECT status, conta_login, senha_mostrada_uma_vez, linhas_apagadas, observacao FROM maike_bootstrap_resultado;
