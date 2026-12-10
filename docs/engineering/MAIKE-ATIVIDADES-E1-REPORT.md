# MAIKE-ATIVIDADES-E1 — Produto, dose e baixa no estoque

**FATIA E1 — Produto, dose e baixa no estoque · `claude/atividades-e1-produto-estoque` · PR #564**

A etapa cujo Tipo de atividade "pede produto" passa a ter produtos. O modelo guarda a dose por ha, o processo copia, e
o lançamento grava o total real gasto: **o estoque baixa sozinho**, na mesma transação. Decisão: **D-PROD-472**.
Contrato: [`MAIKE-ATIVIDADES-E1-CONTRATO.md`](./MAIKE-ATIVIDADES-E1-CONTRATO.md).

## 1. O que foi feito

**Banco** (`backend/prisma/schema.prisma`, migration `20261214100000_atividades_produtos`, só EXPAND)

- `ModeloProcessoEtapaProduto`: produto previsto na etapa do modelo, `ordem`, `dose_por_ha > 0` (CHECK); etapa CASCADE, produto RESTRICT.
- `ProcessoAreaEtapaProduto`: a cópia na etapa do processo, com o nome e a unidade do produto; etapa CASCADE, produto RESTRICT.
- `ApontamentoAtividadeProduto`: o que foi gasto. Produto, depósito, unidade digitada, quantidade, fator, quantidade na
  unidade de estoque, o movimento de saída e o de estorno. Todas as FKs RESTRICT; a linha nunca é apagada.
- `ApontamentoAtividade.excluido_em`: anulável, sem padrão (exclusão lógica do apontamento que já baixou estoque).
- `cliente_id` em todas, índices que começam por ele, RLS como nas tabelas novas.
- O custo não é copiado na linha: é lido do movimento do estoque (o recálculo não precisa reescrever a linha).

**Servidor**

- Estoque (`estoqueFisicoMotor.js`, `reconciliacaoEstoque.js`, `movimentoPosterior.js`): origem nova `processo_area`,
  com `aplicarSaidaDoProcesso` e `estornarSaidaDoProcesso` (`saida_processo_area` / `estorno_saida_processo_area`).
  A origem antiga `apontamento_atividade` (atividades removidas, D-PROD-383) não é reaproveitada.
- Modelo de processo (`modeloProcessoService.js`, `modeloProcessoRepository.js`, `modeloProcessoRoutes.js`):
  produtos previstos por etapa, com as recusas `produto_nao_pedido`, `produtos_demais`, `produto_inexistente`,
  `produto_inativo`, `produto_repetido` e `dose_invalida`. Atualizar sem `etapas` mantém os produtos gravados.
- Processo na área (`processoAreaService.js`, `processoAreaRepository.js`): a cópia leva os produtos; produto de outra
  fazenda vira o produto ativo desta com o mesmo nome; sem correspondente, `avisos` na resposta. Cada etapa devolve
  `pede_produto` e `produtos_previstos`; cada apontamento devolve os `produtos` gastos.
- Apontamento (`apontamentoAtividadeService.js`):
  - **lançar:** linhas de produto (no máximo 20, um par produto × depósito), unidade de estoque ou conversão de saída,
    uma saída por linha na data do apontamento; `operation_id` obrigatório com produto (repetível; outro corpo →
    `IDEMPOTENCY_CONFLICT`); saldo insuficiente → `ESTOQUE_SALDO_INSUFICIENTE` e nada gravado;
  - **editar:** sem `produtos`, as linhas não mudam (mudar a data com produto → `data_com_produto`); com `produtos`,
    estorna e lança de novo; movimento posterior → `APONTAMENTO_PRODUTO_MOVIMENTO_POSTERIOR` (409);
  - **excluir:** sem produto, apaga como antes; com produto, exclusão lógica, estorno com o recálculo do estoque, e a
    regra "só o último" do estoque (`ESTOQUE_EXCLUSAO_REGISTRO_POSTERIOR`).
- Rotas novas, só com login: `GET /processos-area/opcoes/produtos?empresa_id=…` e `GET /processos-area/opcoes/locais`.
- Cadastro de produto: produto previsto em modelo ou processo não é excluído (`PRODUTO_DELETE_BLOCKED`, vínculo `processos`).
- Erros (`AppError.js`, `errorCodes.js`): as recusas novas com frases claras e o código `APONTAMENTO_PRODUTO_MOVIMENTO_POSTERIOR`.

**Tela** (motor Base1, componentes que já existiam)

- Modelo de processo (`FormularioModeloProcesso.jsx`, `ModelosProcesso.jsx`): "Produtos previstos" na etapa que pede
  produto (produto, "Dose por ha (UN)", tirar, "Incluir produto"). Produto de outra fazenda aparece marcado.
- Consulta do processo (`EtapasDoProcesso.jsx`): "Previsto: UREIA 2 KG/ha" debaixo da etapa e os produtos gastos
  debaixo de cada apontamento.
- Lançar/Editar (`DialogosEtapa.jsx`, `ProcessosArea.jsx`): "Produtos gastos" — as linhas vêm dos previstos com
  quantidade = dose × ha até a pessoa mexer; depósito único já escolhido; pôr e tirar produto. Ao editar, os produtos só
  vão no corpo se mudaram (ou se a data mudou e há produto).
- A confirmação de excluir diz que os produtos gastos voltam para o estoque.
- Estoque: a origem aparece como "Processo" e o estorno como "Estorno do processo (apontamento)".
- Porta e serviço: `modeloProcessoNativePort.js`, `processoAreaNativePort.js`, `tarefasApi.js`, `index.js` e `tarefaCadastroService.js`.

**Espelhos da migration:**

- `premergeMigrateLib.mjs`: sha256 pinado e o bloco DO do RLS das 3 tabelas;
- `preflightSchemaLib.mjs`: `excluido_em` e as colunas das tabelas novas;
- os testes de deploy (B1 e os novos B65a/b/c);
- os ensaios de `scripts/dev`;
- `scripts/ops/sql-editor` 01–04 (112 tabelas, 97 de tenant, as 3 novas antes das tabelas que elas referenciam);
- os testes de backend que contam migrations e tabelas;
- `helpers.mjs`: as tabelas novas na ordem da limpeza.

## 2. O que NÃO foi feito, e por quê

- **Máquina e horas; mão de obra pelo parceiro Funcionário:** fatia E2.
- **Custo por pasto e por processo, e carência:** fatia F.
- **Mapa Geral e lançar sem internet:** fatia G.
- **Guarda da prévia de exclusão do estoque:** o contrato previa pôr a origem nova nela. Não pus: o movimento de um
  processo só sai pela tela Processos (editar ou excluir o apontamento), nunca pela tela do estoque. O contrato foi corrigido.
- **Excluir sempre lógico:** apontamento que nunca teve produto continua sendo apagado de verdade (não tem custo); só o
  que já baixou estoque fica com `excluido_em`.

## 3. Testes da fatia

`backend/tests/atividadesProdutoEstoque.test.mjs` (8 testes, banco real):

| Pedido | Obtido |
|---|---|
| produto só em etapa que pede produto; dose > 0; repetido e inexistente recusam | ok |
| listas do formulário: produtos ativos da fazenda e depósitos ativos | ok |
| aplicar copia; outra fazenda pelo mesmo nome; sem correspondente, aviso | ok |
| lançar: saída pelo motor na data do apontamento; repetir devolve o mesmo; outro corpo → conflito; conferência do estoque limpa | ok |
| recusas: sem `operation_id`, tipo sem produto, par duplicado, quantidade em número, saldo insuficiente (nada gravado) | ok |
| editar: data com produto recusa; trocar produtos estorna e lança; movimento depois → 409 | ok |
| excluir com produto: lógico, estorna, some da etapa, segura a exclusão do processo; com entrada depois → "só o último" | ok |
| excluir sem produto apaga de verdade | ok |

Smoke: `tests/smoke/modelosProcesso.test.jsx` (17) e `tests/smoke/processosArea.test.jsx` (38).

## 4. Resultado real dos testes e dos gates

Rodado em 2026-12-08, com PostgreSQL local (`maike_ci`).

| Conferência | Onde | Resultado |
|---|---|---|
| `npm run test:backend` (suíte completa, 221 arquivos) | local, branch antes da junção com as PRs #565 e #566 | **2652 testes: 2646 passaram, 0 falharam**, 6 `todo` (cerca de 31 min) |
| `patrimonioSimplificaMigration` SM-03 (ordem alfabética do RLS, corrigida em `83531b05e`) | dentro da suíte acima | passou |
| `node --test scripts/tests/deploy/premerge-migrate.test.mjs scripts/tests/deploy/preflight-schema.test.mjs` | local | **286/286** |
| Smoke `modelosProcesso` + `processosArea` | local | **55/55** |
| `typecheck:backend`, `gate:types` (265 diagnósticos, teto 625), eslint | local | passaram |
| `npm run verify:all`: todos os gates (`product-scope`, `import-integrity`, `no-secrets`, `base44`, `governance-paths`, `sem-referencias-externas`, `paridade-app-site`, `tenancy` 111 models / 97 tenant-scoped, `indices`, `deploy-migrations`, `supabase-public-grants`, `types` e os demais) | local | **todos PASSOU**. A rodada local foi interrompida na suíte do backend porque a `main` recebeu as PRs #565 e #566; a suíte completa já tinha passado acima |
| CI `verify:all` + `verify:full` (estático, backend 1/4 a 4/4, smoke 1/2 e 2/2) | GitHub, `a83d47aa8` (já com a PR #565) | **todos verdes** |
| CI no commit final (com a PR #566) | GitHub | conferido antes de marcar a PR como pronta |

A junção com as PRs #565 e #566 trouxe só telas do pasto e do cocho, sem migration e sem servidor: nenhum arquivo desta fatia mudou.

## 5. Runbook da migration (EXPAND, antes do merge)

| Item | Valor |
|---|---|
| Migration | `20261214100000_atividades_produtos` |
| Natureza | **EXPAND puro**: 3 tabelas novas com CHECK, índices tenant-first e RLS; 1 coluna anulável, sem padrão, em `ApontamentoAtividade`. Nenhum DROP, RENAME, ALTER COLUMN ou DML |
| SHA-256 pinado | `3d47e5b42f69728f65efd1b8e6bb9b3e9abcc10f508872c13c0952e8d7d1d77f` |
| Antes (produção, leitura de 2026-12-08) | banco `7692130048193495360`; **99** concluídas, 0 abertas; a última é `20261213100000_apontamento_atividade` (checksum `6f510c33…29b7`); 109 tabelas; as 3 tabelas novas e `excluido_em` ausentes; 0 apontamentos, 0 processos |
| Aplicada | **sim, em 2026-12-08**, antes do merge, com o GO escrito do proprietário ("Pode aplicar"). Guarda conferida; migration byte a byte; registro com o sha256 acima e 1 passo |
| Depois (produção, leitura de 2026-12-08) | **100** concluídas, 0 abertas; 112 tabelas; nas 3 tabelas novas, RLS ligado (sem FORCE) com a política `maike_backend_all` só para `maike_vercel` e nenhum privilégio para `anon`/`authenticated`; `excluido_em` anulável e sem padrão; as 2 FKs para o movimento do estoque RESTRICT; os 3 CHECKs; 0 linhas |

**Por que ANTES do merge:** o servidor novo lê `excluido_em` e os produtos em toda leitura de processo e de modelo; sem
a migration, `/processos-area` e `/modelos-processo` respondem 500. O servidor antigo não lê nada disso: **não há janela**.
A hospedagem não aplica migrations (D-PROD-28).

**Passos:**

1. **Leituras antes:** as do quadro. Qualquer desvio → **`RELEASE_BLOCKED`**.
2. **Aplicar, só com o GO escrito do proprietário**, como nas fatias A–D: um único `BEGIN … COMMIT` com
   1. a guarda `DO $g$` (banco certo; 99 concluídas e 0 abertas; a anterior com o checksum certo; a nova não registrada; as tabelas e a coluna ausentes);
   2. o `migration.sql` byte a byte;
   3. o `INSERT` em `_prisma_migrations` com o sha256 acima.
3. **Leituras depois:** 100 concluídas, 0 abertas, a nova com o checksum; 112 tabelas; RLS e a política
   `maike_backend_all` nas 3 tabelas; `excluido_em` anulável; as FKs para o movimento do estoque RESTRICT; 0 linhas.
4. **Merge** só depois disso, com o CI verde.

**Reversão (não executada):** `DROP TABLE` das 3 tabelas novas e `DROP COLUMN "excluido_em"`, com o servidor antigo no ar.

## 6. Passo a passo para o proprietário testar à mão

1. Cadastros → **Tipos de atividade**: confira que "Adubação" tem "pede produto".
2. **Modelos de processo** → abra o modelo, na etapa Adubação toque **Incluir produto**, escolha UREIA e dose 2 (KG/ha). Salve.
3. **Processos** → aplique o modelo num pasto de 60 ha. Na consulta, a Adubação mostra "Previsto: UREIA 2 KG/ha".
4. **Estoque**: dê entrada de UREIA (por exemplo 500 KG) num depósito.
5. Em Processos, **Lançar** a Adubação com 60 ha: a linha da UREIA vem com 120 KG e o depósito. Salve.
   No Estoque, o saldo cai 120 KG e o movimento aparece com a origem "Processo".
6. Lance de novo pedindo mais do que o saldo → recusa, e nada é gravado.
7. **Editar** o apontamento e trocar a quantidade para 100 KG → o estoque volta 120 e sai 100.
8. **Excluir** o apontamento → a confirmação diz que os produtos voltam para o estoque; o saldo volta.
9. Tente excluir a UREIA no cadastro de produtos → recusa, porque está prevista num modelo.
10. No celular, repita o passo 5.

## 7. Decisão

**D-PROD-472** em [`DECISIONS.md`](./DECISIONS.md). Missão ativa em [`CURRENT-STATE.md`](./CURRENT-STATE.md).
