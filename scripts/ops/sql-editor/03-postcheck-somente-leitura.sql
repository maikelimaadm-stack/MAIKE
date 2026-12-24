-- =============================================================================
-- MAIKE · PR #145 · 03 — POSTCHECK (SOMENTE LEITURA)          D-PROD-74 (G4-R2)
-- -----------------------------------------------------------------------------
-- Onde: Supabase → projeto MAIKE → SQL Editor → New query → cole TUDO → Run.
-- Só SELECT. Não mostra senha, hash, e-mail nem ids. Esperado: tudo "OK" e
-- VEREDITO "INICIALIZADO".
-- Vale depois do 02 (conta nova) e do 04 (conta existente preservada: o nome
-- de exibição não é conferido, só login, atividade, papel e hash bcrypt).
-- =============================================================================
WITH
tenant(nome) AS (
  SELECT unnest(ARRAY[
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
    'TipoTarefa','ProcessoAreaEtapa','ProcessoArea','ModeloProcessoEtapa','ModeloProcesso','TipoAtividade','AreaPastagem','CADCULTURAS','GrupoAtividade','Setor','Empresa'
  ]::text[])
),
contagem AS (
  SELECT nome,
         CASE WHEN to_regclass(format('public.%I', nome)) IS NULL THEN -1
              ELSE (xpath('/row/n/text()', query_to_xml(format('SELECT count(*) AS n FROM public.%I', nome), false, true, '')))[1]::text::int
         END AS n
    FROM tenant
),
conta AS (
  SELECT count(*) AS n,
         count(*) FILTER (WHERE u.login = 'maike' AND u.ativo AND u.papel_tenant = 'administrador'
                            AND c.codigo = 'maike' AND c.ativo AND u.senha_hash LIKE '$2%') AS certas
    FROM "Usuario" u JOIN "Cliente" c ON c.id = u.cliente_id
),
linhas(ordem, item, valor, esperado, status) AS (
  SELECT 1, 'migrations concluídas',
         (SELECT count(*)::text FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL), '25 ou mais',
         CASE WHEN (SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) >= 25
               AND NOT EXISTS (SELECT 1 FROM "_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL) THEN 'OK' ELSE 'PARAR' END
  UNION ALL
  SELECT 2, 'clientes (todos) / com código maike',
         (SELECT count(*) || ' / ' || count(*) FILTER (WHERE codigo = 'maike' AND ativo) FROM "Cliente"), '1 / 1',
         CASE WHEN (SELECT count(*) = 1 AND count(*) FILTER (WHERE codigo = 'maike' AND ativo) = 1 FROM "Cliente") THEN 'OK' ELSE 'PARAR' END
  UNION ALL
  SELECT 3, 'contas (todas) / maike ativa administradora com hash bcrypt',
         (SELECT n || ' / ' || certas FROM conta), '1 / 1',
         CASE WHEN (SELECT n = 1 AND certas = 1 FROM conta) THEN 'OK' ELSE 'PARAR' END
  UNION ALL
  SELECT 4, 'linhas de tenant além da conta e da auditoria',
         (SELECT sum(n)::text FROM contagem WHERE nome NOT IN ('Usuario', 'AuditLog')), '0',
         CASE WHEN (SELECT sum(n) FROM contagem WHERE nome NOT IN ('Usuario', 'AuditLog')) = 0 THEN 'OK' ELSE 'PARAR' END
  UNION ALL
  SELECT 5, 'AuditLog (só inicialização e concessão do papel)',
         (SELECT count(*) || ' (' || coalesce(string_agg(DISTINCT acao, ', '), '-') || ')' FROM "AuditLog"), '2 (ops_inicializacao, papel_tenant)',
         CASE WHEN (SELECT count(*) FILTER (WHERE acao NOT IN ('ops_inicializacao', 'papel_tenant')) = 0 AND count(*) >= 2 FROM "AuditLog") THEN 'OK' ELSE 'PARAR' END
  UNION ALL
  SELECT 6, 'Lote / MovimentacaoMapa / AreaPastagem',
         (SELECT (SELECT n FROM contagem WHERE nome = 'CADANIMAIS') || ' / ' || (SELECT n FROM contagem WHERE nome = 'MovimentacaoMapa') || ' / ' || (SELECT n FROM contagem WHERE nome = 'AreaPastagem')),
         '0 / 0 / 0',
         CASE WHEN (SELECT sum(n) FROM contagem WHERE nome IN ('CADANIMAIS','MovimentacaoMapa','AreaPastagem')) = 0 THEN 'OK' ELSE 'PARAR' END
  UNION ALL
  SELECT 7, 'Permissao.is_admin (não é autoridade)', (SELECT count(*)::text FROM "Permissao" WHERE is_admin), '0', 'OK'
  UNION ALL
  SELECT 8, 'proprietário do produto (MAIKE Admin) não criado', (SELECT count(*)::text FROM "AdminPrincipalMaike"), '0',
         CASE WHEN (SELECT count(*) FROM "AdminPrincipalMaike") = 0 THEN 'OK' ELSE 'ATENÇÃO (fora deste pacote)' END
  UNION ALL
  SELECT 9, 'tabelas sem RLS em public',
         (SELECT count(*)::text FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace WHERE ns.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity), '0',
         CASE WHEN (SELECT count(*) FROM pg_class c JOIN pg_namespace ns ON ns.oid = c.relnamespace WHERE ns.nspname = 'public' AND c.relkind = 'r' AND NOT c.relrowsecurity) = 0 THEN 'OK' ELSE 'PARAR' END
  UNION ALL
  SELECT 10, 'grants para anon/authenticated em public',
         (SELECT count(*)::text FROM information_schema.role_table_grants WHERE table_schema = 'public' AND grantee IN ('anon','authenticated')), '0',
         CASE WHEN (SELECT count(*) FROM information_schema.role_table_grants WHERE table_schema = 'public' AND grantee IN ('anon','authenticated')) = 0 THEN 'OK' ELSE 'PARAR' END
  UNION ALL
  SELECT 999, 'VEREDITO',
         CASE WHEN (SELECT count(*) FROM "_prisma_migrations" WHERE finished_at IS NOT NULL AND rolled_back_at IS NULL) >= 25
               AND (SELECT count(*) = 1 AND count(*) FILTER (WHERE codigo = 'maike' AND ativo) = 1 FROM "Cliente")
               AND (SELECT n = 1 AND certas = 1 FROM conta)
               AND (SELECT sum(n) FROM contagem WHERE nome NOT IN ('Usuario', 'AuditLog')) = 0
               AND (SELECT count(*) FILTER (WHERE acao NOT IN ('ops_inicializacao', 'papel_tenant')) = 0 FROM "AuditLog")
              THEN 'INICIALIZADO: 1 cliente "maike", 1 conta "maike" administradora, sem dados de teste'
              ELSE 'PARAR: revise as linhas acima' END,
         '-', '-'
)
SELECT item, valor, esperado, status FROM linhas ORDER BY ordem;
