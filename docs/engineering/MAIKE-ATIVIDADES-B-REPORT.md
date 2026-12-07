# MAIKE-ATIVIDADES-B — Cadastro de Modelo de processo

**FATIA B — Modelo de processo · `claude/atividades-b-modelo-processo` · PR #548**

Decisão: o número D-PROD é pego **na hora do merge** (o próximo livre), como pedido; a entrada vai para
`DECISIONS.md` nesse momento e este relatório recebe o número.

## 1. O que foi feito

- **Modelo de processo** (tabela nova `ModeloProcesso`): a "receita" de um serviço em várias etapas, cadastrada uma vez.
  - `nome` obrigatório e único por cliente (gravado em maiúsculas, como os outros cadastros);
  - `vale_para` PASTAGEM | LAVOURA | AMBOS (padrão PASTAGEM);
  - `descricao` opcional; `ativo` (padrão sim).
- **Etapas** (tabela nova `ModeloProcessoEtapa`, filhas do modelo):
  - `ordem` 1..n sem buraco e sem repetir: o servidor renumera pela ordem da lista recebida;
  - `tipo_atividade_id` + `tipo_atividade_nome` (cache do nome, mesmo padrão de `grupo_atividade_nome`; renomear o tipo
    de atividade leva o nome novo às etapas);
  - `dias_apos_anterior` inteiro 0..365 (padrão 0); na etapa 1 o servidor grava sempre 0;
  - `observacao` opcional.
- **Regras no servidor** (`backend/src/modules/modelosProcesso/modeloProcessoService.js`):
  - pelo menos 1 etapa; sem etapa → 422 `MODELO_PROCESSO_INVALIDO` (`reason: sem_etapas`);
  - tipo de atividade da etapa: deste cliente, ativo e de uso compatível; senão 422 dizendo QUAL etapa
    (`details.etapa` e a frase começa com "etapa N: …"):
    - modelo PASTAGEM aceita tipo PASTAGEM ou AMBOS; LAVOURA aceita LAVOURA ou AMBOS; AMBOS aceita só AMBOS;
    - tipo de outro cliente é tratado como inexistente (`nao_encontrado`), sem dizer que existe;
  - o mesmo tipo pode aparecer em mais de uma etapa (ex.: duas gradagens);
  - modelo e etapas salvam na MESMA transação; editar com `etapas` troca a lista inteira;
  - editar sem `etapas` confere de novo as etapas gravadas no estado final (tipo que ficou inativo, "Vale para" que
    mudou) e exige trocar a etapa, dizendo qual; **só ligar/desligar "Ativo"** não confere as etapas (inativar um
    modelo nunca fica preso);
  - excluir o modelo é permitido nesta fatia e apaga as etapas (FK `ON DELETE CASCADE`);
  - nome repetido no cliente → 409 `MODELO_PROCESSO_NAME_CONFLICT`.
- **Dia previsto** = soma dos `dias_apos_anterior` até a etapa. Função pura, **não gravada** no banco:
  - servidor: `backend/src/modules/modelosProcesso/diasPrevistos.js`;
  - tela: `src/domain/atividades/diasPrevistosModeloProcesso.js` (cópia exata; um smoke confere a paridade).
  - A API devolve `dia_previsto` em cada etapa, `quantidade_etapas` e `duracao_prevista` (dia da última etapa).
- **Tipo de atividade usado em etapa não sai**: excluir → 409 `TIPO_ATIVIDADE_DELETE_BLOCKED` com a frase "este tipo de
  atividade é etapa de modelo de processo e não pode ser excluído; inative-o" (o serviço confere antes; a FK
  `ON DELETE RESTRICT` é a última barreira). Inativar continua permitido.
- **Tela "Modelos de Processo"** no motor Base1, espelho de Tipos de Atividade, sem padrão visual novo:
  - no menu de cadastros (módulo suporte-mapa), logo depois de Tipos de Atividade;
  - lista: Nome, Vale para, Etapas, Duração prevista ("50 dias"), Ativo;
  - formulário: Nome · Vale para · Descrição · Ativo · Etapas;
  - cada etapa é um cartão copiado das linhas de item do lançamento financeiro: Nº, Tipo de atividade (só ativos e
    compatíveis com o "Vale para"; o que já está salvo e ficou inativo ou incompatível aparece marcado "— TROQUE"),
    Dias depois da anterior (botões − e +, de 0 a 365; travado em 0 na etapa 1), Observação e, ao lado, "Dia X";
  - incluir, remover, subir e descer; o Nº é sempre a posição (renumera sozinho);
  - não deixa salvar sem etapa ou com etapa sem tipo;
  - permissão de tela nova `sup-modelos-de-processo` (sem concessão automática, como Tipos de Atividade).

## 2. O que NÃO foi feito, e por quê

- Aplicar o modelo numa área, datas reais e atraso: fatia futura ("O que vem depois").
- Produto, dose e máquina previstos na etapa: fatia futura.
- Atividade e lançamento do dia: fatia futura.
- Nada em cocho, suplementação, rebanho, movimentação ou Mapa Geral.
- A migration em produção: só com o GO escrito do proprietário (runbook no §6).
- O número D-PROD: só na hora do merge, como pedido.

## 3. Arquivos e funções

**Banco**

- `backend/prisma/schema.prisma`: models `ModeloProcesso` e `ModeloProcessoEtapa`; relações em `Cliente` e
  `TipoAtividade`.
- `backend/prisma/migrations/20261211100000_modelo_processo_cadastro/migration.sql`: EXPAND puro (§6). Nasceu
  `20261210100000_…`, logo depois do último já existente (com o timestamp de hoje, 2026-12-07, ficaria ANTES de
  migrations já aplicadas). Na hora de aplicar, outra frente tinha aplicado `20261210100000_ua_forragem` em produção
  com o mesmo timestamp; pela regra da missão, foi **renomeada para `20261211100000_…`**. O conteúdo não muda e o
  checksum também não.

**Servidor**

- `backend/src/modules/modelosProcesso/diasPrevistos.js`: `diasPrevistosDasEtapas`, `duracaoPrevista`.
- `backend/src/modules/modelosProcesso/modeloProcessoRepository.js`: `listarModelosProcesso`, `buscarModeloProcesso`,
  `existeModeloProcessoComNome`, `buscarTiposAtividadeDasEtapas`, `inserirModeloProcesso`,
  `atualizarModeloProcessoPorId`, `substituirEtapas`, `excluirModeloProcessoPorId`, `contarEtapasComTipoAtividade`,
  `propagarNomeTipoAtividadeNasEtapas`.
- `backend/src/modules/modelosProcesso/modeloProcessoService.js`: `tipoServeParaModelo`, `etapasParaGravar`,
  `comoModeloProcessoPublico`, `listar`, `criar`, `atualizar`, `excluir`.
- `backend/src/modules/modelosProcesso/modeloProcessoRoutes.js`: `GET/POST /modelos-processo`,
  `PATCH/DELETE /modelos-processo/:id` (`registrarModeloProcessoRoutes`).
- `backend/src/modules/tiposAtividade/tipoAtividadeService.js`: `excluir` barra o tipo usado em etapa; `atualizar` leva
  o nome novo às etapas.
- `backend/src/shared/errors/AppError.js` e `errorCodes.js`: `MODELO_PROCESSO_NOT_FOUND`,
  `MODELO_PROCESSO_NAME_CONFLICT`, `MODELO_PROCESSO_INVALIDO` (`modeloProcessoInvalido`),
  `tipoAtividadeUsadoEmModeloProcesso`.
- `backend/src/shared/auth/autorizacaoTela.js` (`MODELOS_PROCESSO`), `guardasRotas.js` (`modeloProcesso`), `app.js`.

**App**

- `src/domain/atividades/diasPrevistosModeloProcesso.js`.
- `src/apis/tarefas/modeloProcessoNativePort.js` (`modeloProcessoPort`, `corpoDeEnvio`), `tarefasApi.js`, `index.js`.
- `src/services/tarefaCadastroService.js`: `listarModelosProcesso`, `criarModeloProcesso`, `atualizarModeloProcesso`,
  `excluirModelosProcesso`.
- `src/components/modelos-processo/opcoesModeloProcesso.js` (`tipoServeParaModelo`, `problemaDoTipoNaEtapa`,
  `limitarDias`, `textoDosDias`), `FormularioModeloProcesso.jsx`, `TabelaModelosProcesso.jsx`.
- `src/pages/ModelosProcesso.jsx`; `src/pages/TiposAtividade.jsx` (aviso de exclusão bloqueada cita o modelo).
- `src/apis/_core/ApiError.js` e `nativeHttpClient.js`: os 3 códigos novos; para `MODELO_PROCESSO_INVALIDO` e
  `TIPO_ATIVIDADE_DELETE_BLOCKED` a tela mostra a frase do servidor (uma linha, até 300 caracteres, sem `<`/`>`).
- `src/lib/menuConfig.js`, `src/pages.config.js`, `config/mapa-manejo-scope.json`, `MobileModulesView.jsx`,
  `src/domain/deleteRules.js`, `vercel.json` (gerado por `scripts/vercel/sync-vercel-json.mjs`).

**Deploy e scripts**

- `scripts/deploy/premergeMigrateLib.mjs`: checksum pinado da migration e o hash do bloco RLS.
- `scripts/deploy/preflightSchemaLib.mjs`: exige `ModeloProcessoEtapa.tipo_atividade_id`.
- `scripts/ops/sql-editor/01…04`: as 2 tabelas novas na ordem segura (etapa antes do modelo e do tipo de atividade);
  106 tabelas; 91 de tenant.

**Testes**

- `backend/tests/modeloProcessoCadastro.test.mjs` (14), `permissoesR2Rotas.test.mjs` (+3 rotas), `helpers.mjs`
  (limpeza), `sqlEditorBootstrap.test.mjs`.
- `scripts/tests/deploy/premerge-migrate.test.mjs` (+B61a/b/c; contagens de 95 para 96), `preflight-schema.test.mjs`.
- `tests/smoke/modelosProcesso.test.jsx` (16), `diasPrevistosModeloProcessoParidade.test.js` (6), `scope.test.jsx`,
  `vercelSpaRoutes.test.js`, `suporteServices.test.js`, `motorbase1Batch01.test.jsx`.

## 4. Esperado × obtido (banco local de teste, servidor real)

| Caso | Esperado | Obtido |
|---|---|---|
| Exemplo "Reforma completa de pastagem", 7 etapas | dias 0, 15, 30, 45, 50, 50, 50; duração 50 | 0, 15, 30, 45, 50, 50, 50; duração 50 |
| Sem etapa | 422 `sem_etapas`, nada gravado | 422, nada gravado |
| Nome repetido no cliente (com espaço e minúscula) | 409 | 409 |
| Mesmo nome em outro cliente | passa | 201 |
| Outro cliente lê/edita/exclui | não vê; 404 | lista vazia; `MODELO_PROCESSO_NOT_FOUND` |
| Tipo de atividade de outro cliente na etapa 2 | 422 "etapa 2: …" | 422, `nao_encontrado`, etapa 2 |
| Tipo inativo na etapa 3 | 422 "etapa 3: …" | 422, `inativo`, etapa 3 |
| PASTAGEM com tipo LAVOURA; LAVOURA com PASTAGEM; AMBOS com PASTAGEM/LAVOURA | 422 com a etapa | 422, `incompativel`, etapa certa |
| PASTAGEM com PASTAGEM/AMBOS; LAVOURA com LAVOURA/AMBOS; AMBOS com AMBOS | passa | 201 |
| Etapa 1 com dias 10 | grava 0 | 0 no banco |
| Dias 366 | recusa | 400 |
| Descer a etapa 2 e tirar a 4 | ordem 1..6 sem buraco | 1..6; dias 0, 15, 30, 35, 35, 35 |
| Edição recusada na etapa 3 de 4 | nada muda (nome, descrição, etapas) | igual ao antes |
| Falha no banco depois de apagar as etapas antigas | a transação volta tudo | lista antiga intacta |
| Tipo inativado depois; editar descrição | 422 "etapa 4: o tipo de atividade está inativo" | 422, etapa 4 |
| Só desligar "Ativo" com tipo inativo | passa | 200 |
| Mudar "Vale para" para LAVOURA | 422 com a etapa | 422, `incompativel`, etapa 1 |
| Renomear o tipo de atividade | nome novo na etapa | "DESSECAÇÃO QUÍMICA" |
| Excluir tipo usado em etapa | 409 DELETE_BLOCKED, orienta inativar | 409, "… inative-o" |
| Excluir o modelo | etapas apagadas | 0 etapas no banco |

## 5. Resultados reais

**CI da PR #548** (GitHub Actions, commit `3ef350105`, antes de juntar a `main` com a PR #549): tudo verde.

| Job | Resultado |
|---|---|
| backend 1/4 | 605 testes, 605 passaram, 0 falhas |
| backend 2/4 | 653 testes, 653 passaram, 0 falhas |
| backend 3/4 | 777 testes, 771 passaram, 0 falhas, 6 `todo` |
| backend 4/4 | 574 testes, 574 passaram, 0 falhas |
| smoke 1/2 | 2462 passaram |
| smoke 2/2 | 2889 passaram |
| estático | 1188 testes, 1188 passaram, 0 falhas |
| `verify:all` (agregado) | sucesso |

**Depois de juntar a `main` com a UA e a forragem (PR #549)**, local, com o banco de teste:

- testes de migration tocados (categoria, estoque, leitura de cocho, patrimônio, rebanho, editor SQL) e `modeloProcessoCadastro`: 78 testes, 78 passaram;
- `premerge-migrate` e `preflight-schema`: 277 testes, 277 passaram (com os B62a/b/c desta fatia);
- gates `tenancy`, `indices`, `product-scope`, `import-integrity`, `sem-referencias-externas`, `governance-paths`, `deploy-migrations`, `no-secrets` e `base44`: todos passaram;
- `prisma validate`: schema válido.

O CI do commit final é o que libera o merge.

## 6. Runbook da migration (EXPAND, antes do merge)

| Item | Valor |
|---|---|
| Migration | `20261211100000_modelo_processo_cadastro` (renomeada de `20261210100000_…` por colidir com `20261210100000_ua_forragem`, aplicada por outra frente) |
| Natureza | **EXPAND puro**: 2 tabelas novas `ModeloProcesso` e `ModeloProcessoEtapa`, com RLS, índices tenant-first e 4 CHECKs. Nenhuma tabela antiga muda |
| SHA-256 pinado | `4d5d92e4cc32b513a7883d37c2e534bef937f1a691e4f5c6f9630079cfcae34f` |
| Antes (produção, leitura de 2026-12-07, logo antes de aplicar) | banco `7692130048193495360`; **96** concluídas, 0 abertas; a anterior da linha desta fatia é `20261209100000_leitura_cocho_acesso_contract` (checksum `1c07e99d…d340`) e a última é `20261210100000_ua_forragem` (checksum `d0f90b0e…dacb`, aplicada por outra frente às 18:42); 104 tabelas; as 2 tabelas ausentes; 0 tipos de atividade |
| Aplicada | 2026-12-07, com o GO escrito do proprietário, pelo caminho B, numa única execução `BEGIN … COMMIT` |
| Depois (leitura real) | **97** concluídas, 0 abertas; a última é `20261211100000_modelo_processo_cadastro` com o checksum pinado; 106 tabelas; as 2 com RLS ligado e a política `maike_backend_all` só para `maike_vercel`; `anon` sem leitura; 4 CHECKs; FKs da etapa: cliente `RESTRICT`, modelo `CASCADE`, tipo de atividade `RESTRICT`; 0 linhas |

**Por que ANTES do merge:**

- O servidor novo conta as etapas ao excluir um tipo de atividade e serve `/modelos-processo`. Sem a migration, as
  duas coisas respondem 500.
- O servidor antigo não conhece as tabelas novas e não é afetado. Por isso **não há janela**.
- A hospedagem não aplica migrations (D-PROD-28).

**Passos:**

1. **Leituras antes:** 96 concluídas, 0 abertas; a do acesso da leitura de cocho e a `ua_forragem` com os
   checksums acima; as 2 tabelas não existem. Qualquer desvio → **`RELEASE_BLOCKED`**.
2. **Aplicar, só com o GO escrito do proprietário.** Caminho B (o mesmo da fatia A): uma única execução
   `BEGIN … COMMIT` com:
   1. a guarda `DO $g$` (banco, 96/0, as 2 anteriores com os checksums, a nova ausente, as 2 tabelas ausentes);
   2. o `migration.sql` byte a byte;
   3. o `INSERT` em `_prisma_migrations` com o checksum pinado.

   Fica registrado como desvio da D-PROD-74 só para esta migration.
3. **Leituras depois:** 97 migrations, 0 abertas, checksum igual; as 2 tabelas com RLS ligado e a política
   `maike_backend_all`; 4 CHECKs; FK da etapa para o modelo `CASCADE` e para o tipo de atividade `RESTRICT`; 0 linhas.
4. **Merge:** depois do passo 3, com rebase na `main`, testes tocados de novo e CI verde.
5. **Reversão (não executada):** `DROP TABLE "ModeloProcessoEtapa"` e `DROP TABLE "ModeloProcesso"`. Só os modelos
   cadastrados se perdem.

## 7. Decisão

**D-PROD-456**, em `DECISIONS.md`. Na hora do merge, `proxima-decisao` indicou 456: a D-PROD-454 foi da PR #549 (que entrou antes) e a D-PROD-455 está reservada pelo título da PR #550. O marcador passa a D-PROD-457.

## 8. Teste manual para o proprietário (5 minutos)

1. Em **Tipos de Atividade**, cadastre (Vale para: Pastagem) Dessecação, Calagem, Gradagem pesada, Gradagem
   niveladora, Adubação, Semeadura de capim e Vedação do pasto. Produção hoje não tem nenhum tipo de atividade.
2. Dê a você a permissão da tela **Modelos de Processo** (ou entre como administrador).
3. Em **Modelos de Processo → Novo**: Nome "Reforma completa de pastagem", Vale para Pastagem.
4. Inclua as 7 etapas na ordem, com os dias 0, 15, 15, 15, 5, 0, 0. Confira ao lado: Dia 0, 15, 30, 45, 50, 50, 50.
   Na etapa 1, o contador fica em 0 e travado.
5. Salve. Na lista: 7 etapas, duração prevista 50 dias.
6. Abra de novo, desça a Calagem uma posição e remova a Gradagem niveladora: os números ficam 1 a 6 e os dias mudam.
   Salve.
7. Tente excluir o tipo "Calagem" em Tipos de Atividade: o sistema recusa e manda inativar.
8. Inative a Calagem e tente editar o modelo: o sistema diz qual etapa trocar.
