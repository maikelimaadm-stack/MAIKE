# Registro de Gates

SSOT dos pontos de verificação mecânica. Regra sem gate é sugestão (Constituição P5).

Todos os scripts vivem em `scripts/gates/`. Todos estão ligados ao `package.json`.
Todos têm teste unitário com casos de falha reais em `scripts/tests/gates/`.

---

## Gates

| Gate | Comando | Verifica | Decisões | Script |
|---|---|---|---|---|
| **test:gates** | `npm run test:gates` | Os próprios gates: baselines, contratos, allowlists, scanners | — | `scripts/tests/gates/*.test.mjs` |
| **governance-paths** | `npm run gate:governance-paths` | Documentos obrigatórios existem, links resolvem, sem SSOT duplicado na raiz, gates do registro ligados ao `package.json` | D-PROD-01 | `scripts/gates/gate-governance-paths.mjs` |
| **package-sync** | `npm run gate:package-sync` | `package.json` e `package-lock.json` batem em name, version e dependências diretas | D-PROD-02 | `scripts/gates/gate-package-sync.mjs` |
| **product-scope** | `npm run gate:product-scope` | Rotas, menu, schemas e functions dentro de `config/mapa-manejo-scope.json`; superfície primária é `MapaGeral`; **entidades citadas dentro das functions** | D-PROD-01 · D-PROD-05 · D-PROD-06 | `scripts/gates/gate-product-scope.mjs` |
| **api-boundary** | `npm run gate:api-boundary` | A UI não fala com o provider de dados: fronteira `src/apis/` protegida por identidade de arquivo | D-PROD-18 | `scripts/gates/gate-api-boundary.mjs` |
| **deploy-migrations** | `npm run gate:deploy-migrations` | A migration chega ao banco antes do código novo rodar: runner com conexão própria sem fallback, recusa do pooler de transação, migration fora do startup, e a CI exercitando o mesmo caminho de produção | D-PROD-28 | `scripts/gates/gate-deploy-migrations.mjs` |
| **supabase-public-grants** | `npm run gate:supabase-public-grants` | Migration P8 versionada revoga `anon`/`authenticated` em `public`, habilita RLS sem `FORCE`, e não cria política aberta para papéis da Data API | D-PROD-56 | `scripts/gates/gate-supabase-public-grants.mjs` |
| **native-api** | `npm run gate:native-api` | Transporte e sessão nativos: URL por referência estática sem override **e com esquema absoluto**, JWT em `sessionStorage` numa guarda única (no aparelho só com "Manter conectado", D-PROD-136), login sem `cliente_id`, os oito códigos do contrato no catálogo do frontend, fronteira HTTP única e CORS com allowlist exata | D-PROD-24 · D-PROD-26 | `scripts/gates/gate-native-api.mjs` |
| **setor-native** | `npm run gate:setor-native` | Setor nativo: model tenant-scoped com migration, numeração por sequência dentro de transação, ausência de rota de exclusão, zero Base44 no caminho de Setor, porta única no frontend, tenant só do token, id offline fora da rede, sem fallback silencioso, auditoria transacional, rotas autenticadas e **cache/fila offline com dono** | D-PROD-25 | `scripts/gates/gate-setor-native.mjs` |
| **area-pastagem-native** | `npm run gate:area-pastagem-native` | AreaPastagem nativa: model tenant-scoped com migration, **FK composta tenant-aware para `Setor`** (ordem das colunas verificada estruturalmente) com `onDelete: Restrict` e índice próprio, numeração por sequência dentro de transação, **`setor_nome` derivado do setor lido e recusado no corpo**, propagação nativa da renomeação, zero Base44 no caminho de área, **porta única compartilhada por mapa e suplementação**, tenant só do token, sem fallback silencioso, auditoria transacional, ausência de rota de exclusão e fila offline com dono | D-PROD-31 | `scripts/gates/gate-area-pastagem-native.mjs` |
| **map-geography-native** | `npm run gate:map-geography-native` | ConfiguracaoIcone, PontoReferencia e LinhaGeografica nativas: models tenant-scoped com migrations, numeração por sequência (ponto e linha), DELETE só em ponto, linha sem DELETE, zero Base44 no caminho, porta única em `@/apis/mapaGeografia` reexportada pelo mapa, tenant só do token, auditoria transacional e fila offline com dono | D-PROD-32 | `scripts/gates/gate-map-geography-native.mjs` |
| **usuario-admin** | `npm run gate:usuario-admin` | Administração mínima de contas nativas: rotas GET/POST/PATCH autenticadas sem DELETE, `senha_hash` fora da porta pública, lista e update de usuários via `@/apis/usuarios` (não Base44 `User`), service de tela em `usuarioAdminService`, auditoria transacional, tenant só do token | D-PROD-34 | `scripts/gates/gate-usuario-admin.mjs` |
| **tarefa-cadastro-native** | `npm run gate:tarefa-cadastro-native` | GrupoAtividade, TipoTarefa e TipoAtividade nativos: models tenant-scoped com `@@unique([cliente_id, id])` e o unique de negócio, migrations versionadas (um único `CREATE TABLE "TipoAtividade"`, com FK composta para `GrupoAtividade`), portas com `tenantScoped: true`, rotas autenticadas e zero Base44. **D-PROD-197** (revê a D-PROD-182 só no ponto "TipoAtividade sem flags", a pedido do proprietário: as flags são do tipo de atividade, não do TipoTarefa): o TipoAtividade **exige** as 8 flags `exige_area`, `exige_safra`, `exige_maquina`, `permite_implemento`, `permite_produto`, `permite_servico`, `permite_mao_obra` e `exige_producao` como `Boolean @default(false)` obrigatório no model, cada uma em exatamente uma migration `ADD COLUMN … BOOLEAN NOT NULL DEFAULT false`, na porta e nas rotas (direto ou por `FLAGS_TIPO_ATIVIDADE` do módulo puro `tipoAtividadePadroes.js`), e proíbe só os nomes aposentados `pode_ter_produto`, `pode_ter_maquina` e `pode_ter_implemento` (model, `CREATE`/`ALTER TABLE "TipoAtividade"` em migration e código da porta e das rotas; comentário não conta). Antes proibia também `exige_area`. O TipoTarefa proíbe as 4 antigas **e** as 8 novas (model e `ALTER TABLE "TipoTarefa" ADD COLUMN`): nenhuma flag volta a ele. Casos de falha reais em `scripts/tests/gates/tarefa-cadastro-native.test.mjs` | D-PROD-45 · D-PROD-181 · D-PROD-182 · D-PROD-183 · D-PROD-197 | `scripts/gates/gate-tarefa-cadastro-native.mjs` |
| **source-closure** | `npm run gate:source-closure` | Todo arquivo executável em `src/` é alcançável a partir das entradas reais | D-PROD-12 | `scripts/gates/gate-source-closure.mjs` |
| **import-integrity** | `npm run gate:import-integrity` | Nenhum import estático em `src/` aponta para arquivo inexistente | D-PROD-02 | `scripts/gates/gate-import-integrity.mjs` |
| **admin-isolation** | `npm run gate:admin-isolation` | MAIKE Admin (`apps/admin`) e SPA dos clientes (`src/`) sem import cruzado; `src/` não chama `/admin-maike` nem `/catalogo-global/admin`; nenhuma credencial server-only nos dois; SPA sem página/rewrite de catálogo; bundles `dist/` e `apps/admin/dist/` inspecionados quando existem | D-PROD-70 | `scripts/gates/gate-admin-isolation.mjs` |
| **admin-deploy-smoke** *(operacional, fora do `verify:all`)* | `node scripts/admin/smoke-admin-deploy.mjs --url <endereço-real>` | Depois de publicar o MAIKE Admin: HTTPS, página do admin, CSP `frame-ancestors 'none'`, `X-Frame-Options`, HSTS, `noindex`, proxy `/api/native` até o backend (HTML = rewrite ausente; 503 = sem `ADMIN_MAIKE_CHAVE`), `ADMIN_ORIGINS` com a origin, API de tenant fechada, bundle sem credencial. Só leitura; a lógica é testada no CI por `scripts/tests/gates/admin-deploy-smoke.test.mjs` | D-PROD-71 | `scripts/admin/smokeAdminDeployLib.mjs` |
| **preflight-schema** *(operacional, fora do `verify:all`)* | `node scripts/deploy/preflight-schema.mjs [--exigir-admin-por-cliente]` | ANTES do merge: o banco do ambiente tem todas as migrations do repositório (nenhuma pendente ou com falha), as colunas exigidas (`COLUNAS_EXIGIDAS`, entre elas `Usuario.papel_tenant`, desde a D-PROD-162 `AbastecimentoBem.quantidade`, `AbastecimentoBem.unidade` e `TanqueBemProduto.produto_id` e, desde a D-PROD-187, `CADCATEGORIA.idade_minima_meses` no lugar de `CategoriaManejo.catalogo_categoria_visual_id` — a tabela física da Categoria de Manejo passou a ser `CADCATEGORIA` e o vínculo com o ícone saiu do banco — e, desde a D-PROD-200, `Atividade.unidade_producao_sigla` e `AtividadeApontamento.sequencia`, sem as quais o Lançamento de Atividades responde 500, e, desde a D-PROD-202, uma coluna de cada tabela das linhas de produto e de máquina, `BemPatrimonial.custo_uso_unitario` e `TipoPatrimonial.salto_maximo_medidor`, e, desde a D-PROD-207, uma coluna de cada uma das 4 tabelas da mão de obra e do serviço (`Funcionario.custo_hora`, `Servico.unidade_medida_id`, `AtividadeApontamentoMaoObra.tipo_medida`, `AtividadeApontamentoServico.fornecedor_parceiro_id`); a consulta de colunas é montada da própria lista), as tabelas do catálogo/admin com RLS e sem grant para `anon`/`authenticated`; opcionalmente, todo cliente com usuário ativo tem administrador da fazenda. Só SELECT; imprime só nomes de migration e contagens. Exit 0 = pode publicar; 1 = não publique. Lógica testada no CI por `scripts/tests/deploy/preflight-schema.test.mjs` | D-PROD-72 · D-PROD-162 · D-PROD-187 · D-PROD-200 · D-PROD-202 · D-PROD-207 | `scripts/deploy/preflightSchemaLib.mjs` |
| **inicializar-tenant-maike** *(operação única, fora do `verify:all`)* | `node scripts/ops/inicializar-tenant-maike.mjs --sistema <id> [--executar]` | Inicialização do MAIKE: confere o alvo (`system_identifier`), exige schema completo, recusa tabela fora do schema versionado, apaga só linhas de tenant em transação (ordem de FK) e cria o tenant `maike` com uma conta (senha por TTY oculto, só hash). Dry-run por padrão. Testado em `backend/tests/inicializarTenantMaikeCli.test.mjs` | D-PROD-73 | `scripts/ops/inicializarTenantLib.mjs` |
| **conferir-alvo-banco** *(operacional; embutido no `deploy:migrate` para alvo remoto)* | `MIGRATION_EXPECTED_SYSTEM_IDENTIFIER=<id> node scripts/deploy/conferir-alvo-banco.mjs` | Runtime resolvido (`POSTGRES_PRISMA_URL > DATABASE_URL > POSTGRES_URL`) e `MIGRATION_DATABASE_URL` são o MESMO banco lógico: `system_identifier` (= esperado), `current_database()`, OID do banco, `_prisma_migrations` e assinatura do histórico. Falha = nenhuma migration. Testado em `scripts/tests/deploy/alvo-banco.test.mjs` e `backend/tests/alvoMigrationDuplaConexao.test.mjs` | D-PROD-73 | `scripts/deploy/alvoBancoLib.mjs` |
| **premerge-migrate** *(operacional antes do merge, fora do `verify:all`; lógica no `test:gates`)* | `node scripts/deploy/premerge-migrate.mjs --sha <SHA> [--verificar-alvo \| --aplicar] [--contract D-PROD-162 \| --contract D-PROD-183 \| --contract D-PROD-187 \| --contract D-PROD-194 \| --contract D-PROD-195 \| --contract D-PROD-197 \| --contract D-PROD-200 \| --contract D-PROD-208]` | Classifica as migrations novas da release por **allowlist fechada**: manifesto SHA-256 pinado (`MIGRATIONS_APROVADAS`) mais conferência estrutural EXPAND, instrução por instrução; o padrão é recusar (D-PROD-107 R7). **Modo CONTRACT (D-PROD-162, D-PROD-183, D-PROD-187, D-PROD-194, D-PROD-195, D-PROD-197, D-PROD-200, D-PROD-208), exceção fechada:** só para as migrations listadas em `MIGRATIONS_CONTRACT_APROVADAS` (oito entradas, cada uma com decisão própria; nova entrada exige decisão). A D-PROD-162 (`20261110300000_patrimonio_simplifica`) tem a guarda DO com hash pinado como 1ª instrução, exatamente os 13 `DROP TABLE` na ordem (sem `IF EXISTS`/`CASCADE`), exatamente as 4 instruções pinadas que alargam 2 CHECKs de `OperacaoFinanceiraItem`, e o resto pela allowlist EXPAND de sempre. A D-PROD-183 (`20261113200000_tipo_tarefa_drop_colunas`) tem a guarda pinada e exatamente os 4 `ALTER TABLE "TipoTarefa" DROP COLUMN` pinados, sem `DROP TABLE` e sem tabela nova; o classificador informa `colunas_removidas`. A D-PROD-187 (`20261113500000_categoria_manejo_cadcategoria`) tem a guarda pinada e exatamente as 23 instruções pinadas, na ordem: `DROP CONSTRAINT` da FK do ícone, `DROP INDEX` do índice do ícone, 16 `ALTER TABLE "CategoriaManejo" DROP COLUMN`, `RENAME TO "CADCATEGORIA"` e os 4 renames de pkey/unique/índice/FK; o classificador informa também `constraints_removidas`, `indices_removidos`, `tabelas_renomeadas` e `nomes_renomeados`. `RENAME` e `DROP INDEX` só passam como texto pinado de uma entrada; no caminho EXPAND continuam recusados. A D-PROD-194 (`20261114100000_cadcurvaganho_mensal`) tem a guarda pinada e só o `DROP TABLE "CADCURVAGANHO"` da tabela vazia, que o resto recria pela allowlist EXPAND. A D-PROD-197 (`20261114300000_tipo_atividade_defaults`) é **aditiva**, sem `DROP`: a guarda pinada e exatamente as 18 instruções pinadas em `TipoAtividade` (13 `ADD COLUMN`, 8 delas `BOOLEAN NOT NULL DEFAULT false`, 3 FKs compostas para tabelas antigas e 2 CHECKs, na ordem) que a allowlist EXPAND recusa em tabela antiga; o resto são 3 `CREATE INDEX` não-únicos. O descritor informa `colunas_adicionadas` e `constraints_adicionadas`; `constraints_alargadas` passou a contar só o `ADD CONSTRAINT` precedido do `DROP CONSTRAINT` do mesmo nome (o alargamento da D-PROD-162), e não constraint nova. A D-PROD-200 (`20261114500000_atividade_cabecalho`) inaugura o **formato conversão** (campo `conversao` da entrada; sem ele, o formato de sempre, igual para as seis anteriores): guarda pinada (que trava as 3 tabelas antigas em `ACCESS EXCLUSIVE` antes de conferir) → `alter_antigas` (nenhuma) → resto pela allowlist EXPAND (`Atividade` e `AtividadeApontamento`, com o RLS de corpo novo) → EXATAMENTE as 3 instruções `conversao` pinadas, na ordem (2 `INSERT … SELECT` do `ApontamentoAtividade` para as novas e o `UPDATE` que passa o contador para a entidade `Atividade`) → EXATAMENTE os 3 `DROP TABLE` das antigas, filhas primeiro, como as ÚLTIMAS instruções do arquivo. A cauda é casada de trás para frente (o resto tem DO com `;`): conversão alterada, faltando, fora de ordem ou levada para o resto → `CONTRACT_CONVERSAO_FORA_DO_CONTRATO`; `DROP` antes da conversão, no formato antigo, fora de ordem ou instrução depois dos `DROP` → `CONTRACT_DROP_FORA_DO_CONTRATO`; DML ou `DROP` no resto continuam `SQL_NAO_RECONHECIDO`. O descritor informa `conversoes` (vazio nas seis anteriores) e o rótulo do runner diz "3 conversões (…), 3 tabelas removidas". A D-PROD-208 (`20261116000000_mao_obra_parceiro`, o funcionário como papel do parceiro) é **CONTRACT condicionado a tabelas vazias** e inaugura a **cauda sem conversão** (campo `drop_no_fim: true`, sem `conversao`): guarda pinada (que confere o formato da Fatia 4 e trava `Funcionario` e `AtividadeApontamentoMaoObra` em `ACCESS EXCLUSIVE` antes de conferir que as duas estão VAZIAS) → EXATAMENTE as 12 `alter_antigas` pinadas (sai a FK, o índice e a coluna `funcionario_id`; entram `parceiro_id` e `origem` `NOT NULL` sem DEFAULT, as 4 colunas anuláveis `funcionario_*` em `Fornecedor`, os 2 CHECKs e a FK composta para `Fornecedor`, RESTRICT) → resto pela allowlist EXPAND (o índice não-único `(cliente_id, parceiro_id)`) → o `DROP TABLE "Funcionario"` como ÚLTIMA instrução (no começo falharia: a FK da linha de mão de obra ainda a referencia). Sem DO de RLS (nenhuma tabela nova). O rótulo do runner diz "1 tabela removida, …, 6 colunas adicionadas (…), 3 constraints adicionadas (…)". O mesmo SQL com outro nome segue o caminho EXPAND e é recusado. O CONTRACT tem de ser a única migration nova da release (`CONTRACT_NAO_ISOLADO`); `--verificar-alvo` e `--aplicar` exigem `--contract <decisão>` exato antes de qualquer conexão (`CONTRACT_NAO_AUTORIZADO`) e só então repassam `MIGRATION_CONTRACT_AUTORIZADO` ao `deploy:migrate`. Exit 3 em toda recusa (`MIGRATIONS_NAO_EXPAND` para violação de classificação), sem URL na saída. A D-PROD-202 (`20261114600000_atividade_linhas_produto_maquina`, as linhas de produto e de máquina do apontamento) é EXPAND pela allowlist de sempre: 3 tabelas novas com o RLS de corpo novo pinado em `DO_RLS_APROVADOS` e 2 colunas anuláveis sem DEFAULT em tabelas antigas (`BemPatrimonial.custo_uso_unitario`, `TipoPatrimonial.salto_maximo_medidor`); sem entrada CONTRACT, `--contract` é `CONTRACT_INESPERADO`. A D-PROD-703 (`20270107110000_rastreabilidade_e_indices`, trigésima CONTRACT) é aditiva: a 1ª instrução é o bloco pinado que tira do papel do servidor `UPDATE`, `DELETE` e `TRUNCATE` das 4 tabelas de registro e devolve só `UPDATE` dos dois retratos da `AuditLog`; sem `DROP` e sem `alter_antigas`; os 5 índices e as 6 colunas passam pela allowlist EXPAND, que segue recusando `GRANT` e `REVOKE` (B90a–B90c; no banco real, `backend/tests/rastreabilidadeIndicesMigration.test.mjs`). A D-PROD-207 (`20261115900000_atividade_mao_obra_servico`, a mão de obra e o serviço de terceiro do apontamento) também é EXPAND pela allowlist de sempre: só 4 tabelas novas (`Funcionario`, `Servico`, `AtividadeApontamentoMaoObra`, `AtividadeApontamentoServico`) com o RLS de corpo novo pinado em `DO_RLS_APROVADOS` e nenhuma coluna em tabela antiga. Testado em `scripts/tests/deploy/premerge-migrate.test.mjs` (a D-PROD-198 em B20a, B20b e B20k; a D-PROD-200 em B21a–B21m; a D-PROD-202 em B22a, B22b e B22k; a D-PROD-203 em B23a, B23b e B23k; a D-PROD-205 em B24a, B24b e B24k; a D-PROD-206 em B25a, B25b e B25k; a D-PROD-207 em B26a, B26b e B26k; a D-PROD-208 em B27a–B27m) e, contra PostgreSQL real, nos testes da migration de cada CONTRACT (a D-PROD-200 em `backend/tests/atividadeCabecalhoMigration.test.mjs`, que roda os blocos SQL do runbook) e das EXPAND da D-PROD-202 (`backend/tests/atividadeLinhasMigration.test.mjs`, idem) e da D-PROD-207 (`backend/tests/atividadeMaoObraMigration.test.mjs`, idem, no dia dela pelo espelho do runner `backend/tests/espelhoDoRunner.mjs`), e a CONTRACT da D-PROD-208 em `backend/tests/atividadeMaoObraParceiroMigration.test.mjs` (idem) | D-PROD-107 · D-PROD-162 · D-PROD-183 · D-PROD-187 · D-PROD-194 · D-PROD-197 · D-PROD-200 · D-PROD-202 · D-PROD-207 · D-PROD-208 | `scripts/deploy/premergeMigrateLib.mjs` |
| **deploy:migrate — autorização CONTRACT** *(embutida no runner para alvo remoto)* | `npm run deploy:migrate` | Com alvo remoto ou `MIGRATION_EXIGIR_CONFERENCIA=sim`, depois do alvo conferido e antes de qualquer DDL: se houver migration CONTRACT local ainda não concluída no histórico remoto, exige `MIGRATION_CONTRACT_AUTORIZADO` igual à decisão dela (`D-PROD-162`, `D-PROD-183`, `D-PROD-187`, `D-PROD-194`, `D-PROD-195`, `D-PROD-197`, `D-PROD-200` ou `D-PROD-208`); com duas ou mais pendentes, ao menos uma fica sem autorização e o runner recusa (nunca aplica duas CONTRACT de uma vez). Senão sai com `FALHOU [DEPLOY-MIGRATION-CONTRACT-UNAUTHORIZED]` e nenhuma migration é executada; histórico ilegível também recusa. O `release-migrate.yml` não define a variável e por isso recusa enquanto o CONTRACT estiver pendente. Depois de aplicado, as releases seguintes não mudam; local e CI seguem livres. Testado em `scripts/tests/deploy/migrations.test.mjs` (B11, B14, B16, B15, B17, B18, B19, B20) | D-PROD-162 · D-PROD-183 · D-PROD-187 · D-PROD-194 · D-PROD-197 · D-PROD-200 · D-PROD-208 | `scripts/deploy/run-migrations.mjs` |
| **sql-editor 01/02/03** *(operação única pelo painel, fora do `verify:all`)* | Supabase → SQL Editor: `scripts/ops/sql-editor/01…`, `02…` (com a impressão do 01), `03…` | 01/03 só leitura com veredito; 02 atômico e fail-closed (alvo, 25/25, 53 tabelas exatas, `cliente_id`, ordem de FK, preservadas, impressão sob trava), apaga só tenant de teste e cria `maike` administrador com senha gerada no banco (só hash). Desde a D-PROD-197 o `TipoAtividade` sai antes dos centros e da `UnidadeMedida` que ele passa a referenciar (a mesma ordem nos 4 scripts; a conferência da árvore real de FKs recusa a ordem antiga). Desde a D-PROD-200 as 3 tabelas do apontamento antigo saem dos 4 scripts e entram `AtividadeApontamento` e `Atividade`, nessa ordem, antes do `TipoAtividade` (SE-07c prova a recusa da ordem trocada). Desde a D-PROD-202 as 3 linhas do apontamento saem antes dele, na ordem `AtividadeApontamentoProdutoConsumoLote` → `AtividadeApontamentoProduto` → `AtividadeApontamentoMaquina` (SE-07d prova a recusa da ordem trocada). Desde a D-PROD-207 as 2 linhas de mão de obra e de serviço saem PRIMEIRO e, logo depois, `Funcionario` e `Servico`, antes do apontamento, da empresa, da unidade, do centro de custo e do parceiro (80 tabelas de tenant, 95 em `public`; SE-07e prova a recusa da ordem trocada). Desde a D-PROD-208 a `Funcionario` sai dos 4 scripts (da lista e do `LOCK`): 79 tabelas de tenant, 94 em `public`. Executados de verdade com `psql` em `backend/tests/sqlEditorBootstrap.test.mjs` | D-PROD-74 · D-PROD-197 · D-PROD-200 · D-PROD-202 · D-PROD-207 · D-PROD-208 | `scripts/ops/sql-editor/` |
| **sql-editor 04** *(operação única, fora do `verify:all`)* | `scripts/ops/sql-editor/04-limpeza-preservando-maike.sql` com a impressão do 01 | Para cliente e conta `maike` já existentes: atômico e fail-closed (alvo, 25/25 + checksums das 7, 53 tabelas, RLS/grants, FKs de qualquer schema, tudo do cliente `maike`, reconferido sob trava + impressão), apaga só o teste exceto a conta, preserva id/hash/cliente e promove só `papel_tenant`. 01 sem falso positivo. Executados com `psql` em `backend/tests/sqlEditorPreservaMaike.test.mjs` | D-PROD-76 | `scripts/ops/sql-editor/` |
| **no-secrets** | `npm run gate:no-secrets` | Nenhum segredo literal em **arquivo versionado ou não ignorado**; nenhum `.env` versionado | D-PROD-07 · D-PROD-14 | `scripts/gates/gate-no-hardcoded-secrets.mjs` |
| **sem-referencias-externas** | `npm run gate:sem-referencias-externas` | Nenhum arquivo versionado ou não ignorado (código, testes, scripts, documentos, nome do arquivo) cita outro aplicativo, sistema ou empresa de software usado como referência de produto (R13). A lista fica só como sha256 do nome normalizado (minúsculas, sem acento, palavras juntas); confere cada palavra, cada pedaço de camelCase e cada par de palavras vizinhas. Fontes técnicas e ferramentas usadas por dentro ficam fora. Também roda no `verify:docs-fast`. Testado em `scripts/tests/gates/sem-referencias-externas.test.mjs` (nomes inventados) | D-PROD-393 | `scripts/gates/gate-sem-referencias-externas.mjs` |
| **paridade-app-site** | `npm run gate:paridade-app-site` | O que vale no app vale no site, no computador e no celular (R14). Só os arquivos de `config/paridade-app-site.json` podem perguntar se a tela roda no app (`isNativePlatform`, `getPlatform`, `isAppNativo`, `ehMapaGoogleNativo`, `camadaNativaDisponivel`, `isPluginAvailable`), cada um com o motivo do aparelho; a lista é exata (item sobrando ou sem motivo falha). Tamanho da tela não é plataforma. Testado em `scripts/tests/gates/paridade-app-site.test.mjs` | D-PROD-445 | `scripts/gates/gate-paridade-app-site.mjs` |
| **i18n** | `npm run gate:i18n` | Chaves de tradução fixas, com domínio conhecido e fora do topo do arquivo; catálogo pt-BR igual ao código; en-US e es-419 completos, sem sobra e com as mesmas variáveis | D-PROD-710 | `scripts/gates/gate-i18n.mjs` |
| **formatos-regionais** | `npm run gate:formatos-regionais` | Formato fixo de número, moeda, data e fuso fora das camadas só diminui (catraca, 4 formas, limites em `config/formatos-regionais.json`) | D-PROD-710 | `scripts/gates/gate-formatos-regionais.mjs` |
| **ciclos** | `npm run gate:ciclos` | Nenhum import em roda além dos antigos, listados em `config/ciclos-permitidos.json`; ciclo resolvido sai da lista (catraca) | D-PROD-704 | `scripts/gates/gate-ciclos.mjs` |
| **backend-alcance** | `npm run gate:backend-alcance` | Todo arquivo de `backend/src` é carregado pelo servidor (`server.js` ou `api/fastify.js`); o que fica de fora está em `config/backend-fora-do-servidor.json` com o motivo, lista exata nos dois sentidos | D-PROD-704 | `scripts/gates/gate-backend-alcance.mjs` |
| **fronteira-plataforma** | `npm run gate:fronteira-plataforma` | `compartilhado/` não importa nada de fora; em `backend/src/plataforma/` e `src/makStudio/`, só a pasta `porta/` importa o MAIKE | D-PROD-734 | `scripts/gates/gate-fronteira-plataforma.mjs` |
| **tamanho-do-app** | `npm run gate:tamanho-do-app` | Depois do build: o que o aparelho baixa (JS e CSS iniciais, maior pedaço e totais, em gzip) cabe nos limites de `config/tamanho-do-app.json` | D-PROD-704 | `scripts/gates/gate-tamanho-do-app.mjs` |
| **css-importante** | `npm run gate:css-importante` | A contagem de `!important` no CSS de `src/` só diminui (`config/css-importante.json`) | D-PROD-690 | `scripts/gates/gate-css-importante.mjs` |
| **base44** | `npm run gate:base44` | Acoplamento com a Base44 só diminui (catraca, 10 eixos) | D-PROD-04 | `scripts/gates/gate-base44-ratchet.mjs` |
| **modelobase1-pecuario** | `npm run gate:modelobase1-pecuario` | O contrato base de persistência e domínio: identidade, tenancy, timestamps, auditoria, numeração, anexos, exclusão, concorrência, códigos de erro, padrões proibidos e handoff da P3 | D-PROD-21 | `scripts/gates/gate-modelobase1-pecuario.mjs` |
| **motorbase1-independence** | `npm run gate:motorbase1-independence` | Motor Base1 compartilhado (`base1/`, hooks `useCadastro*`, `lib/cadastro*`) não importa Mapa, entidades, páginas, services nem apis | D-PROD-55 | `scripts/gates/gate-motorbase1-independence.mjs` |
| **tenancy** | `npm run gate:tenancy` | O schema Prisma e o backend cumprem a tenancy: `Cliente` como única raiz, `cliente_id` obrigatório, relação com a raiz, unique de negócio tenant-scoped, identidade `cuid()`, timestamps, tenant nunca vindo da requisição, zero Base44 | D-PROD-21 · D-PROD-22 · D-PROD-23 | `scripts/gates/gate-tenancy.mjs` |
| **indices** | `npm run gate:indices` | Índice tenant-scoped começa por `cliente_id`; unique de negócio inclui o tenant; unique da sequência é exatamente o do contrato; `escopo_id` nunca nullable sob unique comum | D-PROD-21 · D-PROD-23 | `scripts/gates/gate-indices.mjs` |
| **descoberta-sistema** | `npm run gate:descoberta-sistema` | A descoberta do sistema (registro de rotas real, sem banco) fica isolada do chat (nenhum arquivo do app importa `backend/src/descobertaSistema/`), é reprodutível (duas execuções, mesmo inventário), não leva credencial nem dado pessoal, e nenhum contrato publicado do catálogo regride contra `config/descoberta-contratos-publicados.json` (operação removida, rota saída do registro, parâmetro obrigatório novo, permissão, tipo, tipo de comando aceito ou evento) nem diverge do registro. A lacuna histórica só é relatada. Roda depois do `prisma:generate`. Inventário local: `npm run descoberta:sistema` (`.descoberta/`, fora do git); base regravada só com `-- --atualizar-base`, em PR revisada. Também exige que `backend/src/conhecimentoProduto/conhecimento.gerado.js` seja o que sai do sistema de agora (`npm run conhecimento:produto`) e sem dado sensível | D-PROD-603 · D-PROD-604 | `scripts/gates/gate-descoberta-sistema.mjs` · `backend/src/descobertaSistema/` |
| **test:backend** | `npm run test:backend` | Backend contra PostgreSQL real: migration em banco vazio, sessão, isolamento entre tenants, concorrência de sequência, auditoria e anexos | D-PROD-23 | `scripts/tests/run-backend-tests.mjs` |
| **types** | `npm run gate:types` | A dívida de tipos nunca cresce, em nenhum modo (catraca por fingerprint) | D-PROD-11 · D-PROD-13 · D-PROD-17 | `scripts/gates/gate-typecheck-ratchet.mjs` |
| **typecheck:backend** | `npm run typecheck:backend` | O backend tem **zero** diagnóstico de tipo — contrato próprio, sem baseline e sem teto | D-PROD-23 | `jsconfig.backend.typecheck.json` |
| **verify:all** | `npm run verify:all` | Toda a cadeia, na ordem abaixo | — | `scripts/gates/verify-all.mjs` |

## Ordem do `verify:all`

Contratos baratos primeiro, build por último:

```
test:gates → governance-paths → package-sync → product-scope → api-boundary
→ native-api → setor-native → source-closure → import-integrity → no-secrets → sem-referencias-externas
→ paridade-app-site → i18n → formatos-regionais → base44 → modelobase1-pecuario → motorbase1-independence → tenancy → indices → deploy-migrations
→ supabase-public-grants → prisma:generate → descoberta-sistema → types → typecheck:backend → lint → test:backend → test:smoke → build
```

**Etapas do `verify:all` incluem `supabase-public-grants` (D-PROD-56).** O princípio não mudou: contrato barato antes, banco e
teste depois, build por último.

`setor-native` entra logo depois de `native-api` porque é a primeira capacidade
que passa por ele: `native-api` prova que existe um caminho até o backend
próprio; `setor-native` prova que Setor usa esse caminho e nenhum outro — e que
a Base44 não voltou a ser origem, destino ou fallback do dado dele. Ler os dois
lado a lado é como se percebe que um abriu a porta que o outro fechou.

`modelobase1-pecuario`, `tenancy` e `indices` formam um trio na mesma faixa —
os três leem arquivo e custam milissegundos, e reprovam antes de o `tsc` gastar
~15 s ou o banco subir. A ordem entre eles é a da dependência lógica: o
contrato primeiro, depois o schema que o implementa, depois os índices desse
schema.

`test:backend` entra **depois** do `lint` e **antes** do `test:smoke` porque é a
primeira etapa que exige PostgreSQL. Falhar por lint antes de subir banco é mais
barato do que o contrário.

`typecheck:backend` fica ao lado de `types` porque mede a mesma coisa em outra
árvore — mas com exigência oposta: `types` é catraca sobre dívida legada de
`src/`, com teto 2.318; `typecheck:backend` exige **zero** diagnósticos em
`backend/src/`. Código novo nasce limpo, e é isso que a separação registra.

O passo `build` roda com **`NODE_ENV=production` fixado pelo `verify:all`**, não
com o que estiver no ambiente. Build de produção medido sob outro `NODE_ENV` não
é o artefato que vai a produção: React e outras bibliotecas trocam para o bundle
de desenvolvimento e a medição infla ~1 MB sem que uma linha tenha mudado. Ver
`scripts/tests/gates/build-environment.test.mjs`.

O resumo imprime nome, PASS/FAIL, código de saída, duração e comando executado.
Nenhuma etapa é ignorada nem tem o exit code convertido em sucesso.

## Códigos de falha

| Código | Gate |
|---|---|
| `P01-SCOPE-ROUTE` | product-scope |
| `P01-SCOPE-ENTITY` | product-scope |
| `P01-SCOPE-FUNCTION` | product-scope |
| `P01-SCOPE-FUNCTION-ENTITY` | product-scope |
| `P01-SCOPE-FUNCTION-DYNAMIC-UNVERIFIABLE` | product-scope |
| `P11-API-BOUNDARY-BASELINE` | api-boundary |
| `P11-API-BOUNDARY-REGRESSION` | api-boundary |
| `P11-API-BOUNDARY-SDK-IMPORT` | api-boundary |
| `P11-API-BOUNDARY-PROVIDER-LEAK` | api-boundary |
| `P11-API-BOUNDARY-DYNAMIC-ENTITY` | api-boundary |
| `P11-API-BOUNDARY-SCOPE` | api-boundary |
| `P11-API-BOUNDARY-LAYER-BYPASS` | api-boundary |
| `P11-API-BOUNDARY-PUBLIC-PROVIDER-LEAK` | api-boundary |
| `P11-API-BOUNDARY-SERVICE-BYPASS` | api-boundary |
| `P11-API-BOUNDARY-MODULE-INTERNAL-BYPASS` | api-boundary |
| `P01-SCOPE-ORPHAN` | source-closure |
| `P01-SCOPE-DYNAMIC-ALLOWLIST` | source-closure |
| `P01-IMPORT-BROKEN` | import-integrity |
| `P01-GOVERNANCE-DRIFT` | governance-paths |
| `P01-SECRET-HARDCODED` | no-secrets |
| `P01-SECRET-ENV-TRACKED` | no-secrets |
| `R13-REFERENCIA-EXTERNA` | sem-referencias-externas |
| `R14-SO-NO-APP` | paridade-app-site |
| `R14-LISTA-SOBRANDO` | paridade-app-site |
| `R14-SEM-MOTIVO` | paridade-app-site |
| `P01-BASE44-BASELINE` | base44 |
| `P01-BASE44-CONTRACT` | base44 |
| `P01-BASE44-REGRESSION` | base44 |
| `P01-TYPE-BASELINE` | types |
| `P01-TYPE-BASELINE-MISSING` | types |
| `P01-TYPE-SEED-FORBIDDEN` | types |
| `P01-TYPE-REGRESSION` | types |
| `P01-TYPE-RUNNER` | types |
| `P01-TYPE-CONTRACT` | types |
| `P01-TYPE-CONFIG-DRIFT` | types |
| `P01-TYPE-VERSION-DRIFT` | types |
| `P2-MB1-CONTRACT-MISSING` | modelobase1-pecuario |
| `P2-MB1-CONTRACT-INVALID` | modelobase1-pecuario |
| `P2-MB1-CONTRACT-VERSION` | modelobase1-pecuario |
| `P2-MB1-CONTRACT-SHAPE` | modelobase1-pecuario |
| `P2-MB1-TENANCY` | modelobase1-pecuario |
| `P2-MB1-IDENTITY` | modelobase1-pecuario |
| `P2-MB1-AUDIT` | modelobase1-pecuario |
| `P2-MB1-NUMBERING` | modelobase1-pecuario |
| `P2-MB1-ATTACHMENT` | modelobase1-pecuario |
| `P2-MB1-PROHIBITED` | modelobase1-pecuario |
| `P2-MB1-HANDOFF` | modelobase1-pecuario |
| `P3-TEN-SCHEMA-MISSING` | tenancy |
| `P3-TEN-ROOT-CONTRACT` | tenancy |
| `P3-TEN-FIELD` | tenancy |
| `P3-TEN-RELATION` | tenancy |
| `P3-TEN-CROSS-RELATION` | tenancy |
| `P3-TEN-RUNTIME-IDENTITY` | tenancy |
| `P3-TEN-BUSINESS-UNIQUE` | tenancy |
| `P3-TEN-IDENTITY` | tenancy |
| `P3-TEN-TIMESTAMPS` | tenancy |
| `P3-TEN-SOURCE` | tenancy |
| `P3-TEN-BASE44` | tenancy |
| `P4-NATIVE-CONFIG` | native-api |
| `P4-NATIVE-BASE44-TOKEN` | native-api |
| `P4-NATIVE-TOKEN-STORAGE` | native-api |
| `P4-NATIVE-TENANT-SOURCE` | native-api |
| `P4-NATIVE-ERROR-CATALOG` | native-api |
| `P4-NATIVE-HTTP-BOUNDARY` | native-api |
| `P4-NATIVE-CORS` | native-api |
| `P4-NATIVE-SCHEME` | native-api |
| `P41-SETOR-MODEL` | setor-native |
| `P41-SETOR-NUMBERING` | setor-native |
| `P41-SETOR-DELETE` | setor-native |
| `P41-SETOR-BASE44` | setor-native |
| `P41-SETOR-PORT` | setor-native |
| `P41-SETOR-TENANT-SOURCE` | setor-native |
| `P41-SETOR-OFFLINE-ID` | setor-native |
| `P41-SETOR-FALLBACK` | setor-native |
| `P41-SETOR-AUDIT` | setor-native |
| `P41-SETOR-ROUTE-AUTH` | setor-native |
| `P41-SETOR-OFFLINE-TENANT` | setor-native |
| `P41-SETOR-TIPO-DEFAULT` | setor-native |
| `P28-DEPLOY-RUNNER` | deploy-migrations |
| `P28-DEPLOY-SCRIPTS` | deploy-migrations |
| `P28-DEPLOY-STARTUP` | deploy-migrations |
| `P28-DEPLOY-CI` | deploy-migrations |
| `P28-DEPLOY-ENV` | deploy-migrations |
| `P28-DEPLOY-ACTIVATION` | deploy-migrations |
| `P56-SUPABASE-MIGRATION` | supabase-public-grants |
| `P56-SUPABASE-REVOKE` | supabase-public-grants |
| `P56-SUPABASE-RLS` | supabase-public-grants |
| `P56-SUPABASE-NO-FORCE` | supabase-public-grants |
| `P56-SUPABASE-NO-OPEN-POLICY` | supabase-public-grants |
| `P3-IDX-SCHEMA-MISSING` | indices |
| `P3-IDX-TENANT-PREFIX` | indices |
| `P3-IDX-BUSINESS-UNIQUE` | indices |
| `P3-IDX-SEQUENCE-UNIQUE` | indices |
| `P3-IDX-SEQUENCE-NULL-SCOPE` | indices |
| `P01-PACKAGE-DRIFT` | package-sync |
| `P01-LOCKFILE-INVALID` | package-sync |
| `P01-SMOKE-FAILURE` | test:smoke |
| `P01-BUILD-FAILURE` | verify:all, etapa `build` |

## Catracas

Ambas seguem o mesmo contrato:

- **baseline ausente ou malformado é falha dura.** Execução normal **nunca** cria
  nem escreve o baseline. `gate:types` não tem mais nenhuma porta de semeadura
  (D-PROD-17): baseline perdido se restaura do Git.
- `--update` só grava quando **não há regressão** e **houve pelo menos uma
  redução**. A escrita é atômica (arquivo temporário + rename).
- O baseline é versionado no Git e tem versão de schema própria.
- **Nenhuma flag desativa a barreira de não regressão.** Quando ela dispara, o
  processo encerra com o baseline byte a byte intacto.

### `gate:base44` — 10 eixos

`arquivosComSdk` · `importsSdk` · `entitiesRefs` · `authRefs` ·
`integrationsRefs` · `functionsRefs` · `vitePlugin` · `runtimeConfigRefs` ·
`schemas` · `functionsBase44`

O conjunto de eixos é **exato**: eixo ausente ou inesperado reprova com
`P01-BASE44-CONTRACT`. A medição cobre `src/`, `vite.config.js` e as functions
preservadas. Documentação não conta como acoplamento executável.

Baseline: `scripts/gates/base44-baseline.json` (schema versão 2).

### `gate:types` — catraca de dívida

**O que verde significa aqui:**

```
gate:types verde  =  nenhuma regressão sobre a dívida legada versionada
gate:types verde  ≠  typecheck sem erros
```

Enquanto o baseline não chegar a zero, o projeto **tem** erros de tipo. A dívida
bruta está sempre visível em `npm run typecheck:raw`.

- Fingerprint: `caminho relativo | código TS | mensagem normalizada`. Linha e
  coluna **não** entram na identidade — deslocar código não pode transformar
  dívida antiga em erro novo.
- Multiplicidade preservada: três ocorrências do mesmo fingerprint comparam três.
- Reprova em: fingerprint novo, multiplicidade aumentada, arquivo com mais erros
  que o baseline, ou falha do compilador sem diagnóstico parseável
  (`P01-TYPE-RUNNER`).

#### A configuração faz parte do contrato (P0.1-R2, D-PROD-13)

Contar diagnósticos só significa alguma coisa se a **cobertura** também estiver
versionada. Sem isso, `checkJs: false`, `include: []` ou excluir `src/lib`
derrubariam os números e o gate ficaria verde sem nada ter melhorado.

O baseline grava e o gate compara:

| Campo | Papel |
|---|---|
| `projectPath` | qual arquivo de projeto foi usado |
| `projectSha256` | hash canônico do conteúdo, com a cadeia local de `extends`, sem caminho absoluto |
| `effectiveCommand` | argumentos exatos do compilador |
| `typescriptVersion` | versão do `tsc` que produziu os números |
| `coverageContract` | `checkJs`, `include`, `exclude`, arquivos da cadeia e os invariantes exigidos |

Independentemente do baseline, a configuração **atual** precisa cumprir:

- `checkJs: true`;
- `include` presente e não vazio, cobrindo `src/**/*.{js,jsx,ts,tsx}` na raiz e
  em profundidade;
- nenhuma exclusão que alcance `src/components/ui`, `src/api`, `src/lib` ou
  `src/services`;
- exclusões apenas em `node_modules`, `dist`, `dist-ssr`, `coverage` e fixtures
  fora de `src/`.

A verificação é mecânica: cada invariante é testado com caminhos-sonda contra o
glob real do `include`/`exclude`, não por comparação de texto.

| Situação | Código |
|---|---|
| a configuração atual viola a cobertura obrigatória | `P01-TYPE-CONTRACT` |
| a configuração mudou em relação ao baseline (caminho, hash, comando, cobertura) | `P01-TYPE-CONFIG-DRIFT` |
| a versão do TypeScript mudou | `P01-TYPE-VERSION-DRIFT` |

Mudança consciente de configuração ou de versão do compilador usa
`--rebase-contract`, uma flag separada de `--update`. **A cobertura obrigatória
não é rebaseável**: ela é validada antes de qualquer gravação.

#### A não regressão vale em todos os modos (P0.1-R3, D-PROD-17)

A versão anterior condicionava a falha por regressão a `&& !rebasear`. Com isso
`--rebase-contract` podia gravar um baseline com dívida **maior** — a própria
operação de rebase redefinia a dívida para cima. E foi o que aconteceu: o
baseline subiu de 2.803 para 2.808 absorvendo cinco diagnósticos de código novo.

Agora a barreira roda antes de qualquer escrita, em execução normal, `--update` e
`--rebase-contract`, e reprova com `P01-TYPE-REGRESSION` diante de:

- fingerprint novo;
- multiplicidade aumentada;
- arquivo com contagem maior;
- total maior que o do baseline;
- total acima do `certifiedCeiling`.

`--rebase-contract` atualiza **metadados de contrato**, não o teto de qualidade.
Ele só grava quando o contrato realmente mudou, a cobertura continua válida e
não há nenhuma regressão.

#### `certifiedCeiling` — o teto só desce

| Regra | Comportamento |
|---|---|
| tipo | inteiro não negativo, obrigatório no schema 3 |
| ausente ou inválido | `P01-TYPE-BASELINE` |
| `baseline.total > teto` | `P01-TYPE-BASELINE` (baseline incoerente) |
| total atual `>` teto | `P01-TYPE-REGRESSION` |
| gravação (`--update` / `--rebase-contract`) | grava `min(teto, total atual)` |
| execução normal | nunca altera o teto |

#### Sem semeadura

`--seed` foi removido. Baseline ausente reprova com `P01-TYPE-BASELINE-MISSING`
em todos os modos; passar `--seed` reprova com `P01-TYPE-SEED-FORBIDDEN`.
Fixtures de teste montam o próprio baseline — o gate de produção nunca semeia.

Baseline: `scripts/gates/typecheck-baseline.json` (schema versão 3).

**Estado atual:** 2.802 diagnósticos de dívida legada, teto certificado 2.802.
P1 deve reduzi-los monotonicamente (DBT-03).

Os testes de `scripts/tests/gates/typecheck-ratchet.test.mjs` executam o **gate
real** em projetos temporários com `tsc` de verdade — 27 casos de baseline, teto
e contrato, mais 11 casos dedicados a `--rebase-contract`, além dos casos
unitários de parser, glob e canonicalização e de quatro asserções sobre o
baseline versionado do próprio repositório.

## `gate:modelobase1-pecuario` — contrato base pecuário (D-PROD-21)

Não é catraca. **É absoluto**: sem `--update`, sem baseline, sem modo de
correção e sem escrita no arquivo — nem quando o contrato está inválido. Não
existe "estado herdado aceitável" num contrato que ainda não tem nenhuma
implementação.

| Item | Valor |
|---|---|
| Comando | `npm run gate:modelobase1-pecuario` |
| Script | `scripts/gates/gate-modelobase1-pecuario.mjs` |
| Arquivo protegido | `config/modelobase1-pecuario.json` |
| Documento legível | `docs/architecture/MODELOBASE1-PECUARIO-CONTRACT.md` |
| Testes | `scripts/tests/gates/modelobase1-pecuario.test.mjs` — MB1-01 a MB1-20 |
| Posição no `verify:all` | depois de `base44`, antes de `types` |

### O que o gate exige

| # | Exigência | Código |
|---|---|---|
| 1 | o contrato existe | `P2-MB1-CONTRACT-MISSING` |
| 2 | é JSON válido, objeto na raiz | `P2-MB1-CONTRACT-INVALID` |
| 3–4 | `version: 1` e `status: "official"` | `P2-MB1-CONTRACT-VERSION` |
| 5–7 | `contractId`, `meaning` e `productScope` exatos | `P2-MB1-CONTRACT-SHAPE` |
| 8 | as 11 seções obrigatórias existem, com o tipo certo | `P2-MB1-CONTRACT-SHAPE` |
| 9 | `Cliente` é a **única** exceção sem `cliente_id` | `P2-MB1-TENANCY` |
| 10 | catálogo global adicional vazio | `P2-MB1-TENANCY` |
| 11–12 | tenant vem de `auth_context`; as **cinco** fontes de request proibidas | `P2-MB1-TENANCY` |
| 13–14 | unique de negócio tenant-scoped; índice começa por `cliente_id` | `P2-MB1-TENANCY` |
| — | PK `id`/`String`/`cuid()`, não fornecida pelo cliente, imutável | `P2-MB1-IDENTITY` |
| 15 | `max + 1` e `count + 1` proibidos e declarados como proibidos | `P2-MB1-NUMBERING` |
| 16 | sequência atômica e transacional, com `nullScopeHazard` resolvido | `P2-MB1-NUMBERING` |
| — | os **dois** escopos de numeração declarados, decididos por capacidade em P4–P6 | `P2-MB1-NUMBERING` |
| 17–18 | `storage_key` é a identidade; URL nunca é | `P2-MB1-ATTACHMENT` |
| 19 | `AuditLog` tenant-scoped, com `cliente_id` obrigatório e ator da sessão | `P2-MB1-AUDIT` |
| 20 | os oito códigos de erro mínimos, com HTTP 4xx/5xx e significado | `P2-MB1-CONTRACT-SHAPE` |
| 21 | os dez padrões proibidos, com descrição | `P2-MB1-PROHIBITED` |
| 22 | handoff da P3 completo e `authorizedInP2: false` | `P2-MB1-HANDOFF` |
| 23 | o gate **nunca** escreve nem corrige o arquivo | — |

### Duas listas de fontes proibidas, não uma (P2-R1)

O tenant e o ator da auditoria têm contratos **diferentes**, e o gate usa uma
constante para cada:

| Verificação | Fontes exigidas | Quantidade |
|---|---|---|
| `tenancy.forbiddenTenantSources` | `body`, `query`, `params`, `headers`, `cookie` | **5** |
| `audit.forbiddenActorSources` | `body`, `query`, `params`, `headers` | **4** |

O tenant é a fronteira de isolamento entre clientes, então o contrato fecha todas
as portas de entrada da requisição, cookie incluído. O ator fecha as quatro que o
SSOT declara — `cookie` **não** entra ali, e o gate não pode exigir mais do que o
contrato diz, sob pena de o contrato real reprovar a si mesmo.

A P2 compartilhava uma única lista de três valores entre as duas verificações. O
efeito era concreto: `headers` e `cookie` podiam sair de
`config/modelobase1-pecuario.json` com o gate verde. Mesma classe de defeito no
escopo de numeração, onde o gate exigia só `tenant` e o contrato declara `tenant`
e `empresa`. Corrigido na P2-R1, com prova negativa para cada valor.

### O que os testes cobrem

Cada caso monta um contrato **estruturado** num diretório temporário e roda o
gate real. Nenhum teste procura palavra em prosa — o que reprova é a forma do
JSON. MB1-01 contrato válido · MB1-02 ausente · MB1-03 JSON inválido · MB1-04
versão · MB1-05 `meaning` de template visual · MB1-06 tenant do request · MB1-07
segunda exceção · MB1-08 unique sem tenant · MB1-09 índice sem `cliente_id`
primeiro · MB1-10 `max + 1` · MB1-11 `count + 1` · MB1-12 sequência não
transacional · MB1-13 URL como identidade · MB1-14 `AuditLog` sem tenant ·
MB1-15 ator vindo do body · MB1-16 código de erro ausente · MB1-17 padrão
proibido ausente · MB1-18 handoff incompleto · MB1-19 o gate não reescreve
arquivo inválido · MB1-20 o contrato real do repositório passa.

Acrescentados na P2-R1: MB1-06c `headers` fora das fontes de tenant · MB1-06d
`cookie` fora das fontes de tenant · MB1-06e `headers` fora das fontes de ator ·
MB1-06f o ator **não** herda `cookie` (controle positivo das duas listas) ·
MB1-12d `empresa` fora dos escopos · MB1-12e `tenant` fora dos escopos · MB1-12f
a ordem de `scopeTypes` não é normativa · MB1-12g escopo decidido fora da
capacidade ou fora de P4–P6.

### O que o gate **não** verifica

Ele valida o **contrato**, não a implementação — que ainda não existe. Quem vai
provar que o `schema.prisma` cumpre estas regras são `gate:tenancy` e
`gate:indices`, criados na P3. As duas camadas ficam: uma protege o acordo, a
outra protege o código.

## `gate:tenancy` e `gate:indices` — a fundação backend (P3)

Os dois são **absolutos**, como o gate do contrato: sem `--update`, sem
baseline, sem correção automática, e nenhum deles escreve em arquivo algum —
nem no `schema.prisma` inválido.

| Item | tenancy | indices |
|---|---|---|
| Script | `scripts/gates/gate-tenancy.mjs` | `scripts/gates/gate-indices.mjs` |
| Testes | `scripts/tests/gates/tenancy.test.mjs` (30) | `scripts/tests/gates/indices.test.mjs` (17) |
| Lê | `schema.prisma` **e** `backend/src/**` | `schema.prisma` |
| Constantes | vêm de `config/modelobase1-pecuario.json` | idem |

As constantes saem do contrato de propósito: se o gate as repetisse, ele viraria
uma segunda fonte de verdade sobre tenancy, e as duas divergiriam em silêncio.

### Parser estrutural, não substring

`scripts/gates/lib/prisma-schema.mjs` extrai blocos, campos e listas de
atributo. A diferença não é estética:

```prisma
@@index([cliente_id, ativo])   // tenant-first, serve
@@index([ativo, cliente_id])   // mesmos caracteres, não serve
```

Um gate que procura a string `cliente_id` dentro do bloco aprova os dois. O
parser devolve a lista **ordenada**, e o gate olha a posição 0. Formatação
também não decide nada: quebra de linha dentro do array e comentário no meio do
bloco são absorvidos pelo parser (caso IDX-06).

### O que `gate:tenancy` exige

| Invariante | Código |
|---|---|
| schema existe, é legível e declara model | `P3-TEN-SCHEMA-MISSING` |
| `Cliente` é a única exceção sem `cliente_id`; sem `cliente_id` autorreferente na raiz | `P3-TEN-ROOT-CONTRACT` |
| `cliente_id` presente, `String`, não nulo em todo tenant model | `P3-TEN-FIELD` |
| relação com a raiz declarada sobre `cliente_id`, não opcional | `P3-TEN-RELATION` |
| relação entre models tenant-scoped é **composta**, carregando o tenant junto: `[cliente_id, x_id] → [cliente_id, id]` | `P3-TEN-CROSS-RELATION` |
| `@@unique` de negócio inclui o tenant; `@unique` isolado é proibido | `P3-TEN-BUSINESS-UNIQUE` |
| PK `id` `String` `@default(cuid())`; sem UUID paralelo; sem `autoincrement()` | `P3-TEN-IDENTITY` |
| o **runtime** não produz `id`: nem `gen_random_uuid()` em `INSERT`, nem gerador atribuído a `id` em objeto de `create` | `P3-TEN-RUNTIME-IDENTITY` |
| `createdAt @default(now())` e `updatedAt @updatedAt` em todo model | `P3-TEN-TIMESTAMPS` |
| `cliente_id` nunca lido de `body`, `query`, `params`, `headers` ou `cookie` | `P3-TEN-SOURCE` |
| zero Base44 no backend, em qualquer forma de carregamento | `P3-TEN-BASE44` |

### O que `gate:indices` exige

| Invariante | Código |
|---|---|
| schema existe | `P3-IDX-SCHEMA-MISSING` |
| todo `@@index` de model tenant-scoped começa por `cliente_id` | `P3-IDX-TENANT-PREFIX` |
| todo `@@unique` de negócio começa por `cliente_id` | `P3-IDX-BUSINESS-UNIQUE` |
| `@@unique` da sequência é exatamente `[cliente_id, entidade, escopo_tipo, escopo_id]` | `P3-IDX-SEQUENCE-UNIQUE` |
| nenhuma dimensão do unique da sequência é nullable | `P3-IDX-SEQUENCE-NULL-SCOPE` |

A raiz **não** é forçada a prefixo de tenant. `Cliente` tem `@@index([nome])` e
`@@index([ativo])`, e o gate aprova — um gate que reprovasse isso estaria
exigindo tenancy da própria raiz, o erro que a D-PROD-22 corrigiu na
Constituição. O caso IDX-03 é o controle positivo dessa ausência de regra.

### Prova negativa por invariante

A lição da P2-R1 governa os dois gates: **uma invariante não está protegida
porque o schema correto passa — ela está protegida quando o schema mutilado
reprova com o código certo.**

Casos que valem citar:

- as **cinco** fontes proibidas de tenant têm cinco fixtures independentes, mais
  cinco de acesso por colchete e uma de desestruturação. Nada de testar três e
  concluir pelas outras duas;
- há **controle positivo**: `request.body.nome` não reprova (TEN-18). Um gate
  que reprovasse qualquer leitura de `body` seria inútil na prática;
- o mesmo vale para `randomUUID()` **fora da posição de identidade** (TEN-27).
  Esse caso tem história: a primeira versão de `P3-TEN-RUNTIME-IDENTITY` era um
  `grep` por `randomUUID` e **reprovou o próprio repositório** —
  `requestContext.js` usa `randomUUID()` para o id de correlação da requisição,
  que é uso legítimo. A regra foi reescrita para casar só onde o valor vira
  `id` (coluna `id` de um `INSERT`, ou chave `id` em objeto de `create`), e
  TEN-27 existe para impedir que alguém a alargue de volta para um scanner
  textual ingênuo;
- mutar `AuditLog → Usuario` de FK composta para `fields: [usuario_id],
  references: [id]` reprova com `P3-TEN-CROSS-RELATION` (TEN-29), e a relação
  composta correta passa (TEN-30). Sem essa invariante, auditoria do cliente A
  poderia apontar para usuário do cliente B: rastro tecnicamente válido e
  semanticamente mentiroso;
- as quatro dimensões do unique da sequência têm uma prova cada
  (IDX-09/`cliente_id`, `entidade`, `escopo_tipo`, `escopo_id`);
- `@@index([ativo, cliente_id])` reprova mesmo contendo `cliente_id` — a prova
  de que a verificação é posicional (IDX-05).

## `gate:native-api` — transporte e sessão nativos (P4.0, D-PROD-24)

Absoluto, como os gates da P2 e da P3: sem `--update`, sem baseline, sem
correção automática, e nunca escreve arquivo.

Ele existe porque a P4.0 criou invariantes do tipo que ninguém percebe
quebrando: um `localStorage` no lugar de `sessionStorage` não quebra teste
nenhum, e um `cliente_id` no corpo do login parece até correto para quem chega
novo no código.

| Invariante | Código |
|---|---|
| `VITE_MAIKE_API_URL` por referência estática, sem override de query/storage, documentada no `.env.example` | `P4-NATIVE-CONFIG` |
| o transporte nativo não importa `getDataProviderConfig`, `base44Client`, `base44Provider` nem o SDK | `P4-NATIVE-BASE44-TOKEN` |
| o JWT nativo mora em `sessionStorage`, numa guarda única; `localStorage` só em `armazenamentoPersistente()` e só gravado sob `if (lembrar === true)` (D-PROD-136); nenhum outro arquivo toca a chave | `P4-NATIVE-TOKEN-STORAGE` |
| o login envia `cliente`, nunca `cliente_id`; o transporte não carimba tenant por header | `P4-NATIVE-TENANT-SOURCE` |
| os oito códigos do contrato existem no catálogo do frontend, com mensagem pública | `P4-NATIVE-ERROR-CATALOG` |
| só a fronteira HTTP consome a base URL e lê o token nativo | `P4-NATIVE-HTTP-BOUNDARY` |
| CORS com allowlist exata: sem `*`, sem prefixo/substring, sem eco da origin, sem `credentials` | `P4-NATIVE-CORS` |
| a base nativa é absoluta: `getNativeApiUrl()` passa por uma validação de esquema que existe de fato | `P4-NATIVE-SCHEME` |

A lista de códigos de erro vem do **contrato**, não do gate: o SSOT continua
sendo `config/modelobase1-pecuario.json`, e duplicá-lo aqui criaria a segunda
fonte de verdade que a P2 existe para evitar.

### Dois falsos positivos, e o que eles ensinam

A primeira versão de duas regras **reprovou o próprio repositório**:

- `getNativeApiUrl()` casava na **definição**, em `runtimeConfig.js`, e não só
  no uso;
- `Authorization` casava no `base44Provider.js`, que monta esse cabeçalho
  legitimamente com o token da Base44 — a fronteira dele.

É a terceira vez que este projeto pisa nessa pedra: a P3-R1 corrigiu a mesma
classe na regra de identidade em runtime, onde um `grep` por `randomUUID`
reprovava o id de correlação legítimo de `requestContext.js`.

A correção nunca é afrouxar a regra — é torná-la **precisa**. A verificação
passou a olhar a *posição*: quem **consome** a URL (a definição está isenta), e
quem lê o **token nativo** (a palavra `Authorization` sozinha não diz nada,
porque o provider legado tem o token dele). NAT-14 e NAT-15 são os controles
positivos que quebram se alguém alargar de volta.

Consequência de desenho, e não só de gate: `nativeSessionApi` passou a usar
`hasNativeToken()` em vez de `getNativeToken()`. Ele precisa saber **se** há
sessão, nunca o valor — e com isso "só o cliente HTTP lê o token" virou
literalmente verdade, em vez de aproximação.

### `P4-NATIVE-SCHEME` — a regra que veio de produção (P4.0-R2, D-PROD-26)

As outras regras deste gate nasceram de análise. Esta nasceu de um defeito que
chegou ao usuário: `VITE_MAIKE_API_URL` foi configurada na Vercel como
`maike-production.up.railway.app`, sem esquema.

Nada falhou. `nativeRequest` monta a URL por concatenação literal, e
`fetch('maike-...app/auth/login')` é uma URL **relativa** — o navegador a
resolveu contra a origem do frontend. O `POST /auth/login`, com cliente, login e
**senha em texto**, foi para a Vercel em vez do backend, recebeu `404` em
`text/plain`, e o corpo não-JSON virou um erro genérico de login na tela. O
backend estava intacto o tempo todo: `curl` autenticava, o navegador não.

O gate é estático, então a regra é textual — mas exige as **duas pontas**: que
`comEsquemaExplicito()` exista e teste o esquema, e que `getNativeApiUrl()`
passe por ela. NAT-25, NAT-26 e NAT-27 reprovam cada mutilação (remover a
chamada, renomear a definição, esvaziar o corpo mantendo o nome). NAT-28 é o
controle positivo — sem ele, a regra poderia estar reprovando por scanner
ingênuo, já que a prosa deste repositório cita `https://` em vários comentários.

## `test:backend` — o que só o banco prova

`npm run test:backend` roda, nesta ordem, `prisma validate` → `prisma generate`
→ `prisma migrate deploy`, e só então os testes — com
**`--test-concurrency=1`**.

A serialização entrou na P4.0 e não é preferência de velocidade: os testes
compartilham **um** PostgreSQL e limpam as tabelas entre casos. Com mais de um
arquivo, o runner do Node paraleliza por arquivo, e o `deleteMany` de um apaga
as linhas que o outro acabou de criar. O sintoma é erro de Prisma em testes sem
defeito nenhum, que passam quando executados sozinhos — o pior tipo de vermelho,
porque parece bug de código e é corrida de infraestrutura. Sem `DATABASE_URL` ou
`AUTH_SECRET` ele **falha**, em vez de pular: suíte que se auto-desliga quando
falta configuração reporta verde sem ter verificado nada.

O `prisma validate` entrou na cadeia na **P3-R1**. Ele existia como script no
`package.json` desde a P3 e ninguém o executava — script que existe e não roda é
documentação, não verificação. Schema inválido agora para a cadeia no primeiro
passo, com a mensagem certa, em vez de falhar adiante disfarçado de outra coisa.

O `migrate deploy` sobre banco vazio é o **smoke de migration**, de graça em
toda execução: se a migration não aplica do zero, o job morre antes do primeiro
teste, e a mensagem diz que foi a migration.

90 casos. Os que não teriam sentido com mock:

| Prova | O que fixa |
|---|---|
| BE-10/BE-11 | dois tenants reais no banco; contexto de A não alcança dado de B, e recurso de outro tenant dispara `TENANT_SCOPE_VIOLATION` |
| BE-12 | no máximo um `login` ativo global (case-insensitive); conflita entre tenants e dentro do mesmo |
| BE-17 | 40 reservas concorrentes, zero número duplicado, sequência exata de 1 a 40 |
| BE-25 | auditoria dentro de transação revertida não sobrevive ao rollback |
| BE-33 | violação de unique vira `CONCURRENCY_CONFLICT` 409, não 500 opaco |
| BE-04 | o token não carrega senha nem hash — asserção sobre o payload decodificado |
| BE-05 | senha errada, usuário inexistente e cliente inexistente dão resposta idêntica |
| R1-T06 | o **banco** recusa `AuditLog` do cliente A apontando para `Usuario` do cliente B — a FK composta é verificada pelo PostgreSQL, não pelo Prisma |
| R1-T07 | evento de sistema com `usuario_id = null` continua válido: FK composta usa `MATCH SIMPLE`, e com coluna nula a constraint não é verificada |
| R1-T09 | isolamento provado pelo caminho **service → repository**, com o filtro vindo de `auth_context`. Um `WHERE` escrito dentro do teste provaria o `WHERE`, não a aplicação |
| P4B-03 | origin parecida não passa no CORS: `https://maike.app.evil.com` e `https://maike.appevil.com` seriam aceitas por `startsWith` |
| P4B-07 | token arbitrário — inclusive um da Base44 — não vira sessão MAIKE |
| P4B-09 | o bootstrap **não** sobrescreve conta existente: o hash não muda |
| P4B-10 | o ciclo fecha: bootstrap → login → `/auth/contexto` com o token emitido |
| BE-P41-08 | 12 criações de setor **concorrentes** produzem exatamente 1..12. É o caso que o `MAX + 1` do navegador nunca sobreviveria, e que uma criação em série não distinguiria |
| BE-P41-11 | `cliente_id` no corpo do POST vira 400 e **nada é gravado** — nem no tenant certo, nem no alheio |
| BE-P41-20 | `DELETE /setores/:id` responde 404 do roteador: a rota não existe. Não é handler que reprova |
| BE-P41-22/23 | id de outro tenant e id inexistente dão status, código e mensagem **idênticos**: a rota não é oráculo de existência |
| BE-P41-30 | falha de auditoria desfaz a criação — a linha do setor não sobrevive ao rollback |
| D-PROD-253 U0 | sob um papel **não dono** das tabelas, com RLS (como o `maike_vercel` em produção), o P2002 vem com `meta.target` nulo e nem o SQL bruto diz a constraint: como dono, o alvo existe e o defeito não aparece |
| D-PROD-253 U1/A2 | sem o alvo, o mapa do `emTransacao` confere a chave **depois do rollback** e responde o erro de negócio, com nada gravado, inclusive na corrida em que a chave é ocupada depois da pré-conferência |
| D-PROD-253 L1–L3 | no Lançamento de Atividades, sob o papel não dono, a chave de uma linha gravada (produto, máquina, mão de obra, serviço) ou do lançamento do dia, sem o recibo, dá 409 `IDEMPOTENCY_CONFLICT`, e a mesma área de novo dá 422 `ja_na_atividade`; nada gravado |
| D-PROD-253 L4 | no registro de várias áreas (D-PROD-263), sob o papel não dono, a chave derivada da 2ª área ocupada depois da pré-conferência dá 409 `IDEMPOTENCY_CONFLICT` pela conferência de todas as bases; nada gravado, auditado |
| D-PROD-253 C1 | culturas: na corrida pelo mesmo código, sob o papel não dono, o P2002 sem alvo segue o 409 genérico, nunca "nome" por palpite, e o reenvio cai na pré-conferência sob a trava, com o código certo; com o alvo, o código, como antes |
| D-PROD-253 S1 | inventário fechado: o alvo do P2002 só é lido em `alvoDaUnique` (nem o `meta` inteiro do erro é lido fora dele), e `soPeloAlvo` só nas entradas conferidas sob trava. A entrada do mapa sem conferência não compila no `typecheck:backend` (`UniqueDeNegocio`) |

## `gate:setor-native` — a primeira capacidade migrada (P4.1, D-PROD-25)

Absoluto, como `gate:tenancy`, `gate:indices` e `gate:native-api`: sem
`--update`, sem baseline, sem correção automática, e nunca escreve arquivo.

Ele existe porque nenhuma das invariantes da P4.1 quebra em vermelho. Um
`setoresProvider` reintroduzido continuaria listando setores; um `catch`
devolvendo a lista da Base44 pareceria resiliência; um `MAX + 1` de volta no
service passaria em toda tela de navegador único. São defeitos que só aparecem
em produção, com dois usuários, ou meses depois, com duas bases divergentes.

| Invariante | Código |
|---|---|
| `Setor` é model tenant-scoped, com `@@unique([cliente_id, numero_setor])`, `@@unique([cliente_id, id])`, `empresa_id` como String simples e migration versionada que cria a tabela | `P41-SETOR-MODEL` |
| o número vem de `reservarNumero` dentro de `$transaction`; nenhuma forma de `MAX`/`COUNT(*)`/`Math.max` no caminho de Setor; `proximoNumeroSetor` não volta | `P41-SETOR-NUMBERING` |
| não existe rota `DELETE`, nem `deleteSetor` exportado, e a recusa usa código próprio — nunca `SETOR_DELETE_BLOCKED`, que afirmaria vínculo não verificado | `P41-SETOR-DELETE` |
| `base44.entities.Setor`, `endpointOf('Setor')` e `setoresProvider` não voltam; a porta nativa não conhece a Base44 | `P41-SETOR-BASE44` |
| só um arquivo monta o caminho `/setores`; a porta compõe o runtime offline e não declara operação `delete` | `P41-SETOR-PORT` |
| a porta não cita `cliente_id`; o schema da rota é fechado e recusa `cliente_id` | `P41-SETOR-TENANT-SOURCE` |
| o corpo é montado por lista literal; `numero_setor` e `_isOffline` não estão entre os campos enviados; nada de `body: {...dados}` | `P41-SETOR-OFFLINE-ID` |
| nenhum `catch` silencioso e nenhuma queda para a Base44 no caminho de Setor; o transporte continua sinalizando indisponibilidade | `P41-SETOR-FALLBACK` |
| toda escrita registra evento de auditoria, e sempre com o cliente de transação | `P41-SETOR-AUDIT` |
| toda rota de Setor exige `app.autenticar` | `P41-SETOR-ROUTE-AUTH` |
| a porta declara `tenantScoped: true`, o runtime lê o dono e decide o destino de cada entrada da fila, e a sessão marca e descarta esse dono | `P41-SETOR-OFFLINE-TENANT` |
| `Setor.tipo` tem `@default("Próprio")` no schema, e a **cadeia** de migrations termina com esse default no banco | `P41-SETOR-TIPO-DEFAULT` |

**Doze** códigos de regra e **54 provas** em
`scripts/tests/gates/setor-native.test.mjs`, quase todas negativas — medição de
`node --test` sobre o arquivo, não aritmética sobre as fatias.
Composição: dez regras e 42 provas da P4.1; `P41-SETOR-OFFLINE-TENANT` e mais
seis provas na P4.1-R1; `P41-SETOR-TIPO-DEFAULT` e mais seis na P4.1-R2.
Cada regra que poderia virar scanner ingênuo tem **controle positivo**:

- SN-01f: índice extra tenant-first continua passando;
- SN-02f: a prosa pode **citar** `MAX + 1` e `Math.max` ao explicar o que saiu —
  o gate remove comentários antes de varrer;
- SN-04e: o provider continua servindo as outras 37 entidades;
- SN-08d: `catch` que **relança** continua passando; só o silencioso reprova;
- SN-18: a fixture correta não emite `P41-SETOR-OFFLINE-TENANT`.

Sem esses controles, o gate reprovaria a documentação escrita para impedir o
defeito — exatamente o que a P3-R1 corrigiu na regra de identidade em runtime e
o que a P4.0 corrigiu duas vezes em `gate:native-api`.

### `P41-SETOR-OFFLINE-TENANT` — a regra que veio da revisão (P4.1-R1)

As outras dez regras deste gate nasceram do desenho da fatia. Esta nasceu de
uma revisão da própria PR, e fecha um caminho de escrita **entre tenants**.

Cache e fila offline eram particionados por `entidade::empresa_id`, sem tenant.
Enquanto `Setor` vivia na Base44 isso não atravessava fronteira nenhuma — o
replay usava a credencial de lá. Com a P4.1 o replay passou a mandar
`Authorization: Bearer` do MAIKE, e o backend tira o `cliente_id` do token: uma
operação enfileirada pelo cliente A e replayada depois que o cliente B entrou no
mesmo navegador era gravada dentro de B. `logout()` descarta o JWT e nada mais,
então a fila sobrevivia à troca de usuário.

A regra exige as **três pontas**, porque proteger uma só seria decorativo:

| Ponta | Sem ela |
|---|---|
| a porta declara `tenantScoped: true` | cache e fila voltam a `entidade::empresa` |
| o runtime lê o dono e classifica cada entrada | o item de outro dono volta a ser despachado |
| a sessão marca no contexto e descarta no logout | a fila fica órfã, que é o estado do defeito |

SN-13 a SN-17 reprovam cada mutilação — inclusive `tenantScoped: false`, que
declara sem proteger, e um runtime que continua **sabendo** o tenant mas volta a
aplicar tudo. Ver D-PROD-25 §L.

### `P41-SETOR-TIPO-DEFAULT` — estado final da cadeia, não do arquivo (P4.1-R2)

O contrato legado declara `"default": "Próprio"` para `Setor.tipo`. A P4.1 trouxe
o enum e o `NOT NULL` e deixou o default para trás. Achado só depois do merge.

A regra tem uma forma incomum, e o motivo é concreto: **a migration da P4.1 já
está mergeada e aplicada**, com checksum registrado em `_prisma_migrations`.
Exigir que ela contivesse o default significaria reescrevê-la e quebrar todo
`migrate deploy` seguinte. Então o gate não julga arquivo isolado — ele
**reproduz a cadeia** em ordem cronológica e cobra o estado final:

| Cadeia | Veredito |
|---|---|
| `CREATE TABLE` sem default, depois `SET DEFAULT 'Próprio'` | passa — é o histórico real |
| `CREATE TABLE` sem default, e nada depois | reprova |
| `SET DEFAULT 'Arrendado'` | reprova — valor divergente do contrato |
| `SET DEFAULT 'Próprio'`, depois `DROP DEFAULT` | reprova — a ordem é respeitada |

Comentário de SQL é removido antes da varredura, e comentário de linha é
removido dos atributos do campo antes de checar o `@default`. SN-22 é a prova
disso: um schema e uma migration cheios de prosa citando exatamente
`@default("Próprio")` e `SET DEFAULT 'Próprio'` **reprovam**, porque não declaram
nada. Sem esse controle a regra seria teatro.

Nenhum gate estático prova default **físico** — quem responde isso é
`P41R2-BE-01`, lendo `information_schema`, e `P41R2-BE-02`, gravando por
`INSERT` cru sem a coluna. Ver D-PROD-25 §M.

## Fechamento de escopo dentro das functions

`gate:product-scope` não se contenta com a pasta da function existir. Ele lê o
código de `base44/functions/**` e reprova quando:

- uma chave-fonte de `PROPAGATION_RULES` está fora de `allowedBase44Entities`;
- um destino `entity: 'X'` está fora do manifesto;
- há acesso literal (`entities.X`, `entities['X']`) fora do manifesto;
- uma entidade de `forbiddenBase44Entities` é citada em código executável;
- a function invoca outra function fora de `allowedBase44Functions`;
- há acesso **computado não literal** — `entities[nome]`, `functions.invoke(nome)`
  — que o gate não consegue provar (`P01-SCOPE-FUNCTION-DYNAMIC-UNVERIFIABLE`).

A análise é feita sobre a **AST do TypeScript** (D-PROD-15), não sobre regex de
texto. A versão anterior casava `^ {2}Nome: [`: quatro espaços, tabulação ou
chave entre aspas passavam despercebidos. Formatação não pode decidir se o
escopo do produto está fechado.

Por isso `syncEntityReferences` deixou de fazer
`base44.asServiceRole.entities?.[nome]`. As 14 entidades que ela pode tocar
vivem num registro literal (`buildEntityRegistry`), e o nome dinâmico indexa
esse mapa local — cujo domínio está visível no código — em vez do SDK.

## Scanner de segredos — o valor, não a linha

O gate varre todo arquivo de texto do repositório, com 11 detectores. O relato é
sempre `arquivo:linha + tipo do segredo`; **o valor nunca é impresso**.

### Cobertura da varredura (DBT-17, fechado na P1.4)

A lista de arquivos é a união, deduplicada, de duas listas do Git:

| Origem | Comando |
|---|---|
| rastreados | `git ls-files -z` |
| não rastreados e não ignorados | `git ls-files -z --others --exclude-standard` |

Até a P1.3 só a primeira existia, e isso tinha uma consequência incômoda:
arquivo novo com segredo dentro passava batido até o `git add`. O gate ficava
verde exatamente no momento em que o segredo estava mais fresco e mais perto de
virar commit — e a CI, que vê o commit inteiro, reprovava depois. Aconteceu de
verdade na P1.1-R1.

`--exclude-standard` faz o Git aplicar `.gitignore`, `.git/info/exclude` e o
global. Ou seja: `.env.local` ignorado **continua fora** da varredura, que é
justamente onde o segredo deve ficar. O que entra é o arquivo que ninguém mandou
ignorar.

Um `.env` não rastreado e não ignorado é relatado com texto próprio — "a um
`git add` de ser versionado" —, para o relato não afirmar algo falso sobre o
estado do Git.

Cada detector declara qual grupo do match é o valor. A decisão de "mascarado"
olha só para esse valor (D-PROD-14). Ignorar a linha inteira era um bypass real:

| Linha | Antes | Agora |
|---|---|---|
| `const k = import.meta.env.K \|\| "AIza…real…"` | passava | **reprova** |
| `const demo = "SUA_CHAVE"; const t = "ghp_…real…"` | passava | **reprova** |
| `const API_KEY = "…real…"; // EXAMPLE` | passava | **reprova** |
| `const k = import.meta.env.VITE_GOOGLE_MAPS_API_KEY;` | passava | passa |
| `VITE_GOOGLE_MAPS_API_KEY=SUA_CHAVE` | passava | passa |

## Cobertura do lint (DBT-10, fechado na P1.4)

`npm run lint` roda `eslint .` sobre três árvores inteiras:

| Árvore | Globais |
|---|---|
| `src/**/*.{js,mjs,cjs,jsx}` | browser · regras do React e `react-hooks/rules-of-hooks` |
| `scripts/**/*.{js,mjs,cjs}` | Node · `no-unused-vars` como **erro** |
| `tests/**` e `scripts/tests/**` | Node + browser + Vitest |

Até a P1.3 a cobertura era nominal: `src/components`, `src/pages`,
`src/Layout.jsx`, `src/apis`, `src/config` e **um** service citado pelo nome.
`src/lib`, `src/api`, `src/domain`, o restante de `src/services`, `scripts/` e
`tests/` ficavam fora — ou seja, a fundação nativa construída na P1 era o código
menos verificado do repositório.

Não há `ignores` de diretório, regra desligada em massa nem `eslint-disable`
espalhado. `no-unused-vars` fica desligado em `src/` e em `tests/` de propósito:
essa dívida é medida pela catraca de tipos, que já impede que ela cresça; ligá-la
aqui produziria centenas de erros sem informação nova.

## `gate:api-boundary` — fronteira de dados (D-PROD-18)

A catraca `gate:base44` conta ocorrências. Esta mede **identidade de arquivo**:
quais caminhos ainda falam com a Base44 diretamente.

A diferença importa. Contagem sozinha deixa passar troca — remover um acesso
aqui e criar outro ali fecharia o número e abriria caminho novo. Por isso o
baseline guarda **listas ordenadas de caminhos** por eixo, e rename também é
regressão: o caminho antigo sai da lista e o novo entra.

| Eixo | O que lista |
|---|---|
| `importsLegacyClient` | arquivos que importam `@/api/base44Client` |
| `entitiesRefs` | arquivos que referenciam `base44.entities` |
| `authRefs` | arquivos que referenciam `base44.auth` |
| `integrationsRefs` | arquivos que referenciam `base44.integrations` |
| `functionsRefs` | arquivos que referenciam `base44.functions` |
| `dynamicEntityFiles` | arquivos com acesso computado a `entities` |

O adapter autorizado — `src/apis/_providers/base44Provider.js` — fica **fora**
das listas: ele não é dívida, é a fronteira. Por isso o número significa "quanto
falta migrar".

### Invariantes, válidas sempre

Independem do baseline e não têm exceção histórica:

| Situação | Código |
|---|---|
| `@base44/sdk` carregado fora de `src/api/base44Client.js` | `P11-API-BOUNDARY-SDK-IMPORT` |
| arquivo fora de `src/apis/<modulo>/` importando `src/apis/_providers/` | `P11-API-BOUNDARY-LAYER-BYPASS` |
| arquivo em `src/apis/` importando o client legado sem ser o adapter | `P11-API-BOUNDARY-PROVIDER-LEAK` |
| objeto do provider reexportado (`export { base44 }`, `export default base44`, alias, reexport direto) | `P11-API-BOUNDARY-PROVIDER-LEAK` |
| símbolo de `src/apis/_providers/` exportado por `src/apis/<modulo>/` | `P11-API-BOUNDARY-PUBLIC-PROVIDER-LEAK` |
| provider (ou método cru dele) passado como **argumento** de uma chamada | `P11-API-BOUNDARY-PUBLIC-PROVIDER-LEAK` |
| página, componente, hook ou `Layout.jsx` importando API de módulo | `P11-API-BOUNDARY-SERVICE-BYPASS` |
| import de implementação interna de módulo vindo de fora do módulo | `P11-API-BOUNDARY-MODULE-INTERNAL-BYPASS` |
| acesso computado a `entities` **dentro de `src/apis/`** | `P11-API-BOUNDARY-DYNAMIC-ENTITY` |
| registry com entidade fora de `allowedBase44Entities` | `P11-API-BOUNDARY-SCOPE` |

#### Proveniência entre arquivos (DBT-18, fechado na P1.4 para argumento)

Exportar o provider já reprovava desde a P1.1-R4. Passá-lo como argumento, não —
e o efeito é exatamente o mesmo:

```js
helper(empresaProvider)                // entrega a capacidade inteira    → reprova
helper(empresaProvider.create)         // entrega a operação crua         → reprova
helper(empresaProvider.create.bind(p)) // função que ainda executa        → reprova
helper(await empresaProvider.list())   // entrega DADO                    → passa
```

O helper pode viver em qualquer arquivo. A partir do momento em que ele segura a
referência, chama a operação por fora de `runProviderCall`, da normalização de
erro e da validação de argumento — que é tudo o que a fronteira existe para
garantir.

A distinção é a mesma que já separava export legítimo de vazamento: **chamada
materializada devolve resultado, e resultado é dado**. Por isso a regra reusa
`ehCapacidade`, a mesma classificação usada nos exports, e por isso existe
controle positivo (`P14-N7`): passar o retorno de uma chamada continua permitido.

Três posições são explicitamente excluídas, porque são receptor e não repasse:
`p.list.call(p, …)`, `p.list.apply(p, […])` e `p.list.bind(p)`. As duas
primeiras **executam** a operação ali mesmo; na terceira, o vazamento é a função
resultante, e ela é classificada onde for usada.

O que continua fora do alcance é a análise semântica de wrapper que só se
resolve com dataflow entre módulos. Mas sem argumento e sem export, a capacidade
não tem por onde sair do arquivo.

#### Enforcement de camada (P1.1-R1)

Bloquear só `base44` não bastava. Uma página podia importar `empresaProvider`
direto de `src/apis/_providers/` — sem tocar em `base44`, sem reexportar nada — e
pular a fronteira inteira com o gate verde.

`src/apis/_providers/**` é **interno**. Só `src/apis/<modulo>/**` importa de lá,
com `<modulo>` sem prefixo `_`. A regra escala sozinha: módulo novo já nasce
autorizado; `_core/` e `_providers/` continuam de fora, e página, componente,
hook, service, repository e `src/lib/` nunca entram.

A resolução é por AST e cobre alias `@/`, caminho relativo, extensão opcional,
`import()` e `export ... from`.

#### Superfície pública de módulo (P1.1-R2)

A autorização da R1 é para **usar** `_providers`, não para republicá-lo. Sem essa
distinção a fronteira vazava de forma transitiva: o módulo reexportava o
provider, o consumidor importava `@/apis/empresa` — que o gate autoriza — e
recebia o objeto do provider sem nunca citar `_providers`.

Nenhum símbolo vindo de `src/apis/_providers/**` pode ser exportado por
`src/apis/<modulo>/**`, em nenhuma forma: `export … from`, `export *`, reexport
de binding, alias, `export default`, `const` igual ao binding, objeto que o
contém, ou função que o devolve → `P11-API-BOUNDARY-PUBLIC-PROVIDER-LEAK`.

A linha que separa uso de vazamento é o que a expressão entrega:

```js
export const listEmpresas = () => empresaProvider.list(ordem);  // resultado → ok
export const getProvider  = () => empresaProvider;              // referência → vaza
```

**Camadas.** Para cada módulo, `src/apis/<modulo>/index.js` é a superfície
pública; qualquer outro arquivo do módulo é implementação interna.

| Camada | Pode importar |
|---|---|
| `src/pages/`, `src/components/`, `src/hooks/`, `src/Layout.jsx` | `src/services/` e `src/apis/_core/` — **nunca** API de dados |
| `src/services/` | `@/apis/<modulo>` (ou `@/apis/<modulo>/index`), nunca arquivo interno, nunca `_providers/` |
| `src/apis/<modulo>/` | irmãos do próprio módulo e `_providers/` |

`_core/` não é API de módulo — o prefixo `_` o mantém fora da regra, e é por isso
que a página continua podendo importar `getApiErrorMessage`.

Decisão única sobre extensão: o especificador é resolvido sem extensão, então
`@/apis/empresa`, `@/apis/empresa/index` e `@/apis/empresa/index.js` são o mesmo
alvo público. Não há dois padrões.

A regra vale por construção para módulos futuros (`lote`, `mapa`, `setor`): nada
no analisador cita `empresa`.

#### Proveniência de carregamento (P1.1-R3)

A R2 provou a regra para `import` estático. Faltavam as outras formas de
**carregar** o provider e a referência a **membro** dele. O analisador passa a
trabalhar com proveniência, não com uma lista de nomes:

| Origem de proveniência | Exemplo |
|---|---|
| import estático nomeado, default ou namespace | `import * as p from '../_providers/…'` |
| `import x = require(…)` (TypeScript) | `import p = require('../_providers/…')` |
| `import()` literal do módulo provider | `import('../_providers/…')` |
| `require()` literal do módulo provider | `require('../_providers/…')` |
| desestruturação de qualquer origem acima | `const { empresaProvider } = require(…)` |
| alias local de qualquer origem acima | `const raw = empresaProvider` |

Uma expressão **entrega capacidade** — e portanto reprova — quando é uma origem,
um acesso a membro enraizado numa origem, um `await` de origem, ou um
objeto/array/spread/função que devolva qualquer uma dessas. Uma `CallExpression`
comum devolve **resultado da operação**, que é dado, não capacidade:

```js
export const criar     = (d) => empresaProvider.create(d);   // resultado → passa
export const createRaw = empresaProvider.create;             // método     → reprova
export const getModule = () => import('../_providers/…');    // namespace  → reprova
```

A referência crua de método é vazamento porque permite chamar a operação fora de
`runProviderCall`, da normalização de erro e da validação de argumento.

**Parser por extensão.** `scriptKindOf()` mapeia `.js`/`.mjs`/`.cjs` → JS,
`.jsx` → JSX, `.ts`/`.mts`/`.cts` → TS, `.tsx` → TSX. Sob `ScriptKind.TS` um
arquivo `.tsx` produz erro de parse, e arquivo que o parser não entende é
arquivo cujas invariantes não são verificadas.

#### Wrapper local e ponto fixo (P1.1-R4)

A classificação de um binding local e a verificação de um export usam **a mesma
função**. Era a diferença entre as duas que deixava passar:

```js
const bag = { empresaProvider };   // não entrava no conjunto de capacidades
export { bag };                    // …e o export só checava o conjunto
```

enquanto `export const bag = { empresaProvider };` já reprovava. Declarar
primeiro e exportar depois não pode mudar o resultado do gate.

Um binding local é **capacidade** quando seu initializer é: origem do provider,
membro derivado de origem, contêiner (objeto, array, spread) que a contenha,
função que a devolva, `.bind()` de método derivado, ou alias de outro binding já
classificado. Não é capacidade quando o initializer chama a operação e devolve o
resultado.

| Forma | Classificação |
|---|---|
| `empresaProvider.create(d)` | resultado → passa |
| `empresaProvider.create.call(p, d)` · `.apply(p, [d])` | resultado → passa |
| `empresaProvider.create` | capacidade → reprova |
| `empresaProvider.create.bind(p)` | capacidade → reprova |
| `c ? empresaProvider : null` · `c && empresaProvider` | capacidade → reprova |
| `return empresaProvider` em `if`/`switch`/`try` | capacidade → reprova |

`.bind()` é a exceção à regra "chamada devolve dado": ela devolve uma função que
ainda executa a operação, fora de `runProviderCall`, da normalização de erro e
da validação de argumento. `.call`/`.apply` executam ali mesmo.

Corpo em bloco é percorrido em **qualquer profundidade**, parando em fronteiras
de escopo (funções e classes aninhadas) — o `return` de uma função interna
pertence a ela.

**Ponto fixo real, sem limite de voltas.** A terminação vem da monotonicidade:
cada volta só adiciona nomes já presentes no AST, e o arquivo tem um número
finito de identificadores. A guarda residual **lança**; ela nunca devolve
resultado parcial. Um limite que sai calado transformaria "não consegui
analisar" em "está tudo certo" — foi o que a versão anterior fazia com cadeias
de alias declaradas em ordem inversa.

**Alcance declarado com precisão:** proveniência **local ao arquivo**, para os
bindings e expressões acima. Repasse interprocedural — capacidade passada por
parâmetro para função de outro módulo — continua fora (DBT-18).

#### Carregamento do SDK — todas as formas

`@base44/sdk` só entra por `src/api/base44Client.js`, em qualquer sintaxe:

```
import … from '@base44/sdk'      export … from '@base44/sdk'
import('@base44/sdk')            await import('@base44/sdk')
require('@base44/sdk')           import x = require('@base44/sdk')
```

Comentário ou string comum contendo o nome do pacote **não** reprova — a
detecção é sintática, não textual.

#### Origem certificada

`certifiedFromMain` precisa ser um SHA de 40 caracteres hexadecimais. String
livre permitiria um rótulo como `main-de-teste` e o baseline deixaria de ser
rastreável. `--update` preserva o campo.

Fora de `src/apis/`, o acesso computado herdado fica congelado no eixo
`dynamicEntityFiles`: os arquivos existentes só podem sair, e nenhum novo entra.

### Contrato do baseline

Igual ao das outras catracas: baseline ausente ou malformado é falha dura, não
existe `--seed`, execução normal nunca escreve, e `--update` só aceita
**subconjunto estrito** — com pelo menos um caminho removido. `certifiedFromMain`
registra a `main` de origem e é preservado nas atualizações.

Baseline: `scripts/gates/api-boundary-baseline.json` (schema 1).

**Estado atual (P1.3):** 23 arquivos legados importam o client, 20 usam
`entities`, 8 usam `auth`, 2 usam `integrations`, 3 usam `functions`, 2 acessam
`entities` por nome dinâmico.

Empresa saiu na P1.1; o Mapa e o manejo iniciado por ele, na P1.2; os cadastros
do manejo — lotes, setores, categorias, categorias de manejo, bebedouros e
anexos —, na P1.3, junto com a remoção dos repositórios `loteRepository` e
`bebedouroRepository`, sem shim. Todos os eixos são subconjuntos estritos do
estado anterior.

O acesso computado a entidade que restava no cadastro de lote
(`base44.entities[source.entity]`, com nome vindo de dado editável) virou
**catálogo fechado** de seis fontes na API de lotes; fonte fora do catálogo
lança código estável em vez de devolver lista vazia.

## Smoke automatizado

`npm run test:smoke` roda Vitest + jsdom + Testing Library. Nenhuma chamada real
a Base44, Google, rede ou geolocalização: `fetch` e `XMLHttpRequest` são
bloqueados no setup, e qualquer `console.error` inesperado ou unhandled
rejection reprova o teste.

Cobertura mínima: registro das 16 páginas, importabilidade de cada uma, raiz
apontando para `/MapaGeral`, fallback do `MapaGeral` sem chave, `MapaCadastro`
com SDK mockado, montagem do `App`, e o contrato completo do carregador do
Google Maps.

Desde a P1.2, também: a fronteira de dados do mapa (nenhuma tela do mapa fala
Base44, a UI só chama service, o service só chama superfície pública), a
política do cache offline (dedup, intervalo mínimo, cooldown por **código** de
erro, stale-while-revalidate), as regras de exclusão do `MapaCadastro`, a
decisão de permissão do `MapaGeral` e as regras puras de manejo de lote.

Desde a P1.2-R2, também: o contrato do App Shell — a raiz de `MapaGeral` não
pode ser overlay global (`fixed inset-0 z-50` a tirava do fluxo do `Layout` e
cobria cabeçalho e navegação), o gatilho do menu móvel abre o Sheet com nome
acessível e `aria-expanded`, navegar fecha o Sheet e troca a rota, e o
`.env.example` documenta toda `VITE_*` lida por `runtimeConfig.js`, sem valor e
sem segredo, distinguindo Vercel Preview/Production de Railway frontend/backend.

JSDOM não calcula layout, então classe sozinha não prova pixel: os testes de
shell combinam contrato estrutural com comportamento real de clique e rota.

Desde a P1.3-R1, `endpointOf(...)` **dentro do adapter Base44 autorizado** só
aceita string literal. É a mesma porta que `entities[nome]`, com um passo de
indireção: o provider da P1.3 tinha `listOptionSource(nomeValidado)`, e a
validação ficava na API — validação em cima de porta aberta é convenção, não
contrato. Reprovam identificador, membro, ternário, chamada e const
intermediária, com o código `P11-API-BOUNDARY-DYNAMIC-ENTITY`.

A regra é **escopada ao arquivo** `src/apis/_providers/base44Provider.js`
(P1.3-R2). `endpointOf` não é palavra reservada: um helper homônimo em qualquer
outro arquivo — `const endpointOf = (mapa, chave) => mapa[chave]` — **não** é
classificado como acesso de entidade. A regra existe pelo que a função faz
dentro do adapter, resolver endpoint no registry; fora dali o nome não significa
nada. Fixtures DP1–DP4 para o adapter, DP5 como controle de falso positivo.

O smoke também ficou hermético desde a **avaliação dos módulos**: o mock do
cliente Base44 vive em `tests/smoke/setup.js`, no escopo do módulo. O bloqueio
de rede em `beforeEach` deixava uma janela temporal aberta — módulos de teste
são avaliados antes do primeiro hook, e um `import` de topo do provider
inicializava o SDK real. `tests/smoke/hermeticidade.test.js` prova isso sem mock
local.

A P1.3 acrescentou as provas negativas N1–N8 ao teste do próprio gate, como
**fixtures analisadas pelo gate real** em projetos temporários: UI chamando API
direto, service importando implementação privada, repositório legado
reaparecendo, `entities[nome]`, função de nome aberto, provider reexportado,
arquivo migrado voltando ao baseline, e um controle positivo da cadeia
completa. Rodam em toda CI, em vez de uma vez em mutação manual.

Asserção que olha código-fonte usa um helper que **remove comentários antes de
comparar**: um comentário explicando que o módulo não usa `localStorage` não
pode reprovar a busca por `localStorage`.

### Provas de contrato da P1.4-R1

A P1.4 fechou os seis eixos da fronteira em zero, e a auditoria mostrou que
contagem zerada não é o mesmo que contrato fechado. Quatro provas novas em
`tests/smoke/sessaoContrato.test.js`, todas de **ausência na fonte** ou de
**consumo real**, porque nenhum gate de contagem pegaria o que elas pegam:

| Prova | O que fixa |
|---|---|
| SE1–SE8b | O contrato que sai da API de sessão: `{ok, value}` / `{ok, reason}` e `{autenticado, usuario, precisaAutenticar}`. O provider é mockado **só na fronteira** — é o único lugar autorizado a conhecer o formato de erro dele |
| SE9/AUTH8 | `src/lib/AuthContext.jsx` não contém `.status`, `.statusCode`, `.response`, `extra_data`, `.data?.`, `appError` nem `error.message` |
| SE10a | `src/services/sessionService.js` não contém `.status`, `.statusCode`, `.response`, `cause`, `extra_data` nem `statusDaFalha` |
| SE10b | Nenhum arquivo de `src/services`, `src/pages` ou `src/lib` casa `extra_data`, `.statusCode`, `erro?.status` ou `error.status` |
| SE10c | `src/apis/session/sessionApi.js` **contém** `extra_data` e `statusCode` — a classificação existe, e existe só ali |
| SE11 | Todo código de erro da P1.4 tem pelo menos um `API_ERROR_CODES.<CÓDIGO>` em `src/`, fora da própria declaração. Declaração, catálogo de mensagens, teste e documentação **não** contam como consumidor |
| SE12 | `src/components/ui/button.jsx` não contém `@type {any}`, `@type {unknown}`, `@ts-ignore`, `@ts-nocheck` nem `@ts-expect-error`, e declara `ComponentPropsWithoutRef`, `VariantProps`, `HTMLButtonElement` e `asChild` |
| LE-P1..LE-P6 | O rename de local de estoque registra em `details.etapas` **o que de fato concluiu** em cada ponto de falha, com contagem individual por cocho (`cochos:1`, `cochos:2`, …) |

SE11 e SE12 existem por defeitos reais, não hipotéticos: `PRODUTO_PARTIAL_IMPORT`
estava catalogado sem chamador nenhum, e a queda de 405 diagnósticos de tipo da
P1.4 tinha vindo de desligar a verificação do `Button`, não de tipá-lo. Um gate
que só conta não distingue "resolvido" de "silenciado" — essas provas distinguem.

### Contrato do carregador do Google Maps (D-PROD-16)

`loadGoogleMaps` só resolve com **capacidade comprovada**:

```
google.maps.Map  ∧  google.maps.geometry
```

`google.maps.drawing` saiu do contrato na P1.2-R1 (D-PROD-19): o Google removeu
o `DrawingManager` na versão 3.65 e a library não existe mais no canal atual —
exigi-la tornava o readiness insatisfazível. O produto nunca a usou: o desenho é
manual, com `Marker`, `Polyline` e `Polygon`. `geometry` continua exigida porque
é usada de verdade (`computeArea`, `computeLength`, `computeDistanceBetween`,
`poly.containsLocation`).

O evento `load` e `dataset.loaded` são pistas de que o script terminou, nunca
prova de que o SDK está utilizável. Depois do `load`, o loader observa as
capacidades até o timeout total; se seguir incompleto, rejeita com
`MAPS_SDK_INCOMPLETE`, remove o script e limpa a promise — sucesso falso não
fica em cache e a retentativa funciona.

Também reprovam: script com o ID correto mas URL fora de
`https://maps.googleapis.com/maps/api/js`, libraries incompletas na URL, e
`window.gm_authFailure` (o handler anterior é encadeado e restaurado).

| Código | Situação |
|---|---|
| `MAPS_CONFIG_MISSING` | `VITE_GOOGLE_MAPS_API_KEY` ausente |
| `MAPS_SCRIPT_FAILED` | erro de rede, URL inesperada ou falha de autenticação |
| `MAPS_SCRIPT_TIMEOUT` | o script nunca respondeu |
| `MAPS_SDK_INCOMPLETE` | carregou sem as capacidades exigidas |
| `MAPS_ENV_UNAVAILABLE` | ambiente sem DOM |

A chave nunca aparece em log nem em mensagem de erro — há teste específico.

## Integração contínua

`.github/workflows/quality.yml` roda em `pull_request` e em `push` para `main`.
Node vem de `.nvmrc`. O workflow apenas chama os scripts oficiais: nenhuma lógica
de gate é duplicada em YAML. Desde a D-PROD-179 (MAIKE-CI-INTELIGENTE-PR01) ele
tem dois perfis e um único check obrigatório.

| Job (check) | Quando roda | O que faz |
|---|---|---|
| `classify` | sempre | `scripts/ci/quality-profile.mjs`, lido do commit **base** da PR, decide `docs_fast` ou `full` de forma fail-closed |
| `verify:docs-fast` | só em `docs_fast` | sem PostgreSQL: `npm ci`, `gate:governance-paths`, `gate:package-sync`, `gate:product-scope`, `gate:no-secrets`, `gate:deploy-migrations`, `test:gates` |
| `verify:full (…)` | só em `full` | matriz **paralela** que cobre o `verify:all` inteiro (D-PROD-180): `estatico` (`verify-all.mjs --pular=test:backend,test:smoke`), `backend 1/4..4/4` (`TEST_BACKEND_SHARD=i/4 npm run test:backend`, cada um com PostgreSQL 17.11 efêmero próprio) e `smoke 1/2..2/2` (`test:smoke -- --shard=i/2`) |
| `verify:all` | sempre (`if: always()`) | único check exigido; só passa em (`docs_fast`, docs-fast ok, full pulado, em `pull_request` contra a branch padrão) ou (`full`, full ok, docs-fast pulado) |

`docs_fast` exige que a base da PR seja a branch padrão e que **todos** os arquivos da PR sejam `docs/**/*.md` ou
`README.md`/`README_AI.md`/`CLAUDE.md`/`AGENTS.md` na raiz, adicionados ou
modificados.
- Ficam fora os documentos lidos por etapas que só rodam no full
  (`DOCS_ACOPLADOS`). O teste-guarda `QP-G1` mantém essa lista.
- Push na `main`, PR contra outra branch, outros eventos, falha de API, HEAD
  que muda durante a consulta, contagem divergente e qualquer dúvida resultam
  em `full`.
- Não há `paths`/`paths-ignore` no gatilho: um workflow pulado deixaria o check
  obrigatório pendente. Testes: `scripts/tests/gates/quality-profile.test.mjs`.

## Disciplina de execução do `verify:all` (P1.2-R1)

`verify:all` é o gate; o shell em volta dele não pode enfraquecê-lo. Três formas
são proibidas em qualquer script ou sessão:

| Forma | Por que é defeito |
|---|---|
| `verify:all \| tail -N` | `tail` só imprime quando o processo termina. Durante os ~100 s a saída fica vazia e parece travamento — e as últimas N linhas podem esconder a etapa vermelha. |
| `verify:all \| algo` sem `set -o pipefail` | o status do pipeline vira o status do último comando. Um `verify:all` vermelho devolve 0. |
| `verify:all ; git push` | `;` torna o push **incondicional** — ele roda mesmo com a verificação vermelha. |

Somadas, as três significam que um `verify:all` vermelho pode ser seguido de
push. Forma correta quando é preciso guardar log:

```bash
set -o pipefail
npm run verify:all 2>&1 | tee /tmp/verify.log
status=${PIPESTATUS[0]}
test "$status" -eq 0
```

Push só depois de exit 0 confirmado, uma tentativa, erro visível — nada de laço
com espera exponencial escondendo a causa.

### Verificar na versão de runtime da CI

O `.nvmrc` fixa **Node 20.19.0** e a CI usa exatamente essa versão
(`node-version-file: .nvmrc`). Rodar `verify:all` local em outra versão **não é
verificação**: API que existe no Node novo e não no fixado passa na máquina e
reprova na CI.

Aconteceu de verdade na P1.2-R1: quatro testes usavam `fs.globSync`, que só
existe a partir do Node 22. Local em 22.22.2 deu 13/13; a CI, em 20.19.0,
reprovou `test:smoke`. Ver run [30849901416](https://github.com/maikelimaadm-stack/MAIKE/actions/runs/30849901416).

Antes de empurrar, use a versão do `.nvmrc` — `nvm use` ou o caminho explícito
do binário. Preferir API disponível na versão fixada resolve na origem:
`readdirSync(dir, { recursive: true })` cobre Node 18.17+, `globSync` não.

**Nenhum script versionado do repositório faz isso hoje**: `verify:all` é um
script Node que propaga o exit code, e `quality.yml` chama `verify-all.mjs`, o
`test:backend` e o `test:smoke` direto, sem pipe (D-PROD-180). Por isso a proteção vive aqui e no relatório da P1.2-R1, e não
como gate — não existe script responsável para um gate vigiar, e analisar shell
arbitrário não é objetivo deste registro.

## Alterações de escopo

Ampliar `config/mapa-manejo-scope.json` para admitir módulo, página ou entidade
nova exige registro em `docs/engineering/DECISIONS.md`. Agente de IA não amplia
o escopo sozinho — propõe e aguarda aprovação (A11).

## Gates futuros

| Gate | Missão | Verifica |
|---|---|---|
| `gate:apis` | P1 | Componente não acessa provider de dados direto |
| `gate:no-base44` | P7 | Zero referências. Substitui a catraca |
| `gate:rls-tenant-policies` | P8+ | Políticas tenant-aware por `cliente_id` **se** PostgREST voltar a ser superfície (hoje: REVOKE + RLS sem policy Data API — `gate:supabase-public-grants`) |

`gate:tenancy` e `gate:indices` saíram desta lista na **P3**: os dois existem,
estão no `verify:all` e têm prova negativa por invariante. Ver as seções acima.

Quando o baseline de tipos chegar a zero, `gate:types` deixa de ser catraca e
passa a exigir ausência total de diagnósticos.

## `gate:deploy-migrations` — a migration chega antes do código (D-PROD-28)

Absoluto, como os gates da P2, P3 e P4: sem `--update`, sem baseline, sem
correção automática, e nunca escreve arquivo. **Posição 15** do `verify:all` —
depois dos gates de schema, antes de qualquer etapa que suba banco. Se a
barreira está quebrada, é melhor saber antes de subir PostgreSQL.

Ele existe porque esta barreira apodrece em silêncio. Nada fica vermelho quando
alguém troca `deploy:migrate` pelo primitive "para simplificar", acrescenta um
`|| DATABASE_URL` "para não falhar em dev", ou move a migration para o
`backend:start` "porque é onde já roda". Todas essas mudanças reabrem
exatamente o defeito que a decisão fecha.

| Invariante | Código |
|---|---|
| o runner lê `MIGRATION_DATABASE_URL`, executa o primitive `prisma:deploy`, recusa a porta 6543 do Supabase e **não** faz fallback para `DATABASE_URL` | `P28-DEPLOY-RUNNER` |
| `deploy:migrate` aponta para o runner; `prisma:deploy` é `prisma migrate deploy` e nunca `migrate dev`, `db push` ou `migrate reset` | `P28-DEPLOY-SCRIPTS` |
| nem `backend:start` nem nenhum arquivo de `backend/src/**` dispara migration | `P28-DEPLOY-STARTUP` |
| `run-backend-tests.mjs` migra **pelo runner**, não chamando o primitive por fora | `P28-DEPLOY-CI` |
| `MIGRATION_DATABASE_URL` está documentada sem valor no `.env.example`, não existe variante `VITE_` e o frontend não a cita | `P28-DEPLOY-ENV` |
| a instrução de ativação existe e continua nomeando `npm run deploy:migrate` e a variável | `P28-DEPLOY-ACTIVATION` |

**22 provas** em `scripts/tests/gates/deploy-migrations.test.mjs`, mais **13**
do runner em `scripts/tests/deploy/migrations.test.mjs` — medição de
`node --test`, não aritmética. (A D-PROD-162 acrescenta ao segundo arquivo as provas
da autorização CONTRACT do runner; a contagem nova sai da medição no relatório dela.)

**Autorização CONTRACT (D-PROD-162).** O runner continua lendo só
`MIGRATION_DATABASE_URL`, sem *fallback*, e terminando no primitive: as invariantes
acima não mudam. A única coisa nova é uma recusa a mais, antes de qualquer DDL, para
alvo remoto com migration CONTRACT pendente e sem `MIGRATION_CONTRACT_AUTORIZADO`
(ver a linha "deploy:migrate — autorização CONTRACT" na tabela de gates). Ela fecha o
atalho de aplicar a contração por `npm run deploy:migrate` à mão ou pelo
`release-migrate.yml`, fora do `premerge-migrate --aplicar --contract D-PROD-162`.

### O que este gate NÃO consegue provar, e por que isso está dito

Ele prova que **o comando existe, é seguro e é o mesmo que a CI exercita**. Não
prova que a plataforma foi configurada para chamá-lo: isso é estado externo ao
repositório, e nenhum gate estático alcança.

A primeira versão prevista era versionar `railway.backend.json` e o gate
verificar o `preDeployCommand` dentro dele. Recusada contra a documentação
oficial: Config as Code está **depreciado**, com corte duro em **2026-12-01**, e
**serviços novos não podem mais aderir** — e o serviço de backend deste projeto
não usa Config as Code hoje. Um gate certificando um arquivo que a plataforma
vai parar de ler ficaria verde enquanto a barreira não existiria: teatro, que é
o que `DGM-11` e os controles positivos dos outros gates existem para impedir.

`P28-DEPLOY-ACTIVATION` é o que sobra de verificável: a instrução de ativação
não pode driftar do nome do script. Renomear `deploy:migrate` sem atualizar o
documento deixaria o proprietário configurando um comando inexistente.

### Controles positivos

- `DGM-11`: um runner e um documento cheios de comentários citando exatamente
  `|| DATABASE_URL`, `migrate dev` e `db push` **passam** — comentário não
  executa nada;
- `DGM-11b`: o backend pode **mencionar** migration em comentário sem reprovar;
- `DM-T06b`: porta 6543 fora do Supabase **não** é recusada. A regra é sobre o
  pooler do Supabase, não sobre o número — recusar a porta em qualquer host
  seria um palpite sobre a infraestrutura alheia.

Sem esses controles o gate reprovaria a documentação escrita para impedir o
defeito. É a quinta vez que este projeto encara essa armadilha; ver a seção de
falsos positivos do `gate:native-api`.

## `gate:area-pastagem-native` — a segunda capacidade migrada (P4.2, D-PROD-31)

Absoluto: sem `--update`, sem baseline, sem correção automática, e nunca escreve
arquivo. Posição **8** do `verify:all`, imediatamente depois de
`gate:setor-native` — porque depende do que ele garante. A FK composta de
`AreaPastagem` só é tenant-aware se `Setor` mantiver o `@@unique([cliente_id,
id])` que aquele gate cobra; quebrar um sem quebrar o outro produziria um schema
que compila e uma constraint que não protege.

A P4.2 acrescenta duas invariantes que a P4.1 não tinha, e nenhuma delas quebra
em vermelho:

**FK só por `setor_id`.** Lista, cria, edita e passa em todo teste de navegador
único. E aceita, no banco, uma área do Cliente A vinculada ao setor do Cliente
B. É a classe de defeito que só existe quando há dois clientes e alguém olha.

**`setor_nome` vindo do corpo.** Funciona perfeitamente — até alguém renomear um
setor. Aí a cópia diverge do original, em silêncio, e a descoberta vem meses
depois por um relatório que não bate.

| Invariante | Código |
|---|---|
| `AreaPastagem` é model tenant-scoped, com `@@unique([cliente_id, numero_area])`, `@@unique([cliente_id, id])`, `empresa_id` como String simples e migration versionada que cria a tabela | `P42-AREA-MODEL` |
| a relação com `Setor` é `@relation(fields: [cliente_id, setor_id], references: [cliente_id, id])`, com `onDelete: Restrict` e `@@index([cliente_id, setor_id])` — verificado pela **estrutura e ordem** dos dois arrays, não por substring | `P42-AREA-FK` |
| o número vem de `reservarNumero` dentro de `$transaction`; nenhum `Math.max`/`length + 1`/`reduce` calcula `numero_area` no cliente | `P42-AREA-NUMBERING` |
| o service lê o setor e grava `setor_nome: setor.nome`; o campo não está entre os editáveis, a rota não o declara, a porta não o envia, e renomear setor chama `propagarNomeDoSetor` | `P42-AREA-SETOR-NOME` |
| `endpointOf('AreaPastagem')` e o registro no `ENTITY_REGISTRY` não voltam; nenhum arquivo de `src/` chama `mapaProvider` ou `suplementacaoProvider` para área | `P42-AREA-BASE44` |
| a porta usa `nativeRequest`, declara `/areas-pastagem` e **não** declara operação `delete` | `P42-AREA-PORT` |
| `cliente_id` nunca vem de `body`/`query`/`params`/`headers`/`cookie`; o service exige `auth_context` e grava de `auth.clienteId`; o repositório não consulta por id solto | `P42-AREA-TENANT-SOURCE` |
| nenhum `catch` cai para a Base44 | `P42-AREA-FALLBACK` |
| criação e atualização registram auditoria, identificada como `AreaPastagem` | `P42-AREA-AUDIT` |
| toda rota tem `app.autenticar`; não existe `app.delete`; os três schemas são fechados | `P42-AREA-ROUTE-AUTH` |
| a fila offline é `tenantScoped: true` | `P42-AREA-OFFLINE-TENANT` |
| mapa e suplementação **reexportam** `listAreas` de `@/apis/areas` — nenhum dos dois mantém leitura própria do mesmo agregado | `P42-AREA-SINGLE-OWNER` |

**35 provas** em `scripts/tests/gates/area-pastagem-native.test.mjs`, quase todas
negativas. Duas merecem destaque porque protegem o gate de si mesmo:

| Prova | O que ela impede |
|---|---|
| `AN-T06` | aprovar `fields: [setor_id, cliente_id]`, que tem **exatamente os mesmos caracteres** da forma correta e só difere na ordem. Um gate por substring passaria |
| `AN-T16b` | reprovar prosa que cita `setor_nome` como forma proibida. Sem remover comentários, o gate reprovaria a documentação escrita para impedir o defeito que ele protege — a armadilha em que este repositório já caiu cinco vezes |
| `AN-T25b` | reprovar `try/catch` legítimo. O defeito é cair para a Base44, não capturar erro |

O que o gate **não** consegue provar, e por isso tem par em
`backend/tests/areaPastagemNativa.test.mjs`, contra PostgreSQL real:

| Prova de banco | Por que estática não serve |
|---|---|
| `BE-P42-11` | o gate lê a declaração da FK no schema; só o PostgreSQL prova que a constraint existe e **recusa** a escrita cruzada feita direto pelo Prisma |
| `BE-P42-12` | `onDelete: Restrict` de verdade barrando a exclusão de um setor com área |
| `BE-P42-14/15` | a renomeação propaga para as áreas do setor — e **não** atravessa tenant |
| `BE-P42-18` | doze criações **concorrentes** produzem doze números distintos. Em série, qualquer contador acerta |
