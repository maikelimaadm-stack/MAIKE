# MAIKE-ATIVIDADES-CONFIG — Lançamento de atividades, só configuração (D-PROD-531)

Branch `claude/atividades-config` (de `origin/main`), PR em rascunho, **sem merge**. Nada visual: nenhuma tela `.jsx`,
CSS, rota de página, menu ou `pages.config`. A parte visual vai na PR visual, empilhada nesta.

## 1. Migração pendente do GO do dono

- Pasta: `backend/prisma/migrations/20261219100000_atividades_avulsa` — **PENDENTE DO GO DO DONO.**
- **Não aplicada em banco real.** Nenhum `deploy:migrate`, nenhuma ferramenta de banco ou de deploy. Ela só subiu no
  PostgreSQL descartável dos testes (local, criado e apagado na máquina da sessão), com `prisma migrate deploy`.
- Nasceu na PR #617 como `20261217100000_atividades_avulsa`. A `main` ganhou a `20261218100000_registro_global`
  (D-PROD-528); para esta continuar a **última**, a pasta passou a `20261219100000_…` (conteúdo idêntico).
- **Só aditiva:** a coluna da etapa e a `quantidade` (a área, item 2.7) passam a anuláveis; 4 colunas novas anuláveis
  (`area_id`, `area_nome`, `tipo_atividade_id`, `tipo_atividade_nome`); 2 índices tenant-first; 2 FKs compostas
  (RESTRICT); 1 CHECK (etapa OU pasto + tipo). Nenhuma coluna sai, nada é renomeado, nenhum DML.
- Os dois `DROP NOT NULL` e o CHECK numa tabela que já existe podem não caber na lista de EXPAND puro da barreira: a
  classificação fica para o GO.
- **O pin** em `scripts/deploy/premergeMigrateLib.mjs` (`MIGRATIONS_APROVADAS`) **não foi feito** (pinar é aprovar a
  aplicação em produção). Por isso o teste da barreira (`scripts/tests/deploy/premerge-migrate.test.mjs`: contagem de
  pastas 105 → 106 e pin) fica vermelho. O GO do dono: pinar com o checksum, rodar a barreira e só então mergear.
- Sem a migration, a rota responde `avulso_indisponivel` (422), nunca 500.

## 2. O que mudou

1. **Sem planejamento no servidor** (da #617, sem as telas): `GET/POST /processos-area/avulsos`,
   `PATCH/DELETE /processos-area/avulsos/:id` (exclusão lógica). Porta `src/apis/tarefas/processoAreaNativePort.js` e
   lógica compartilhada (`src/domain/atividades/lancarAtividadeLogica.js`, `src/components/lancar-atividade/*.js`). O
   lançamento ganha o ID Global da D-PROD-528 pelo gancho da auditoria. Os testes que listam as pastas posteriores
   ganharam a nova.
2. **Testes do backend:** `backend/tests/atividadesAvulso.test.mjs` (11 casos): lançar, listar com filtros, editar,
   excluir, recusas, tenancy (outra conta não vê, não edita, não exclui, não lança), idempotência por `operation_id`,
   CHECK do banco, baixa e devolução do estoque, FEFO com vencido, unidade de lançamento no avulso e no planejamento,
   `locais_estoque_ids` nas três opções de produto. E um caso novo em `patrimonioP1Abastecimentos.test.mjs`
   (depósito zerado aparece com 0).
3. **Depósitos do produto:** só os depósitos com registro de estoque do produto (camada `Disponivel` ou `Esgotado`;
   estornada não conta), **mesmo com saldo zero**.
   - Servidor: helper único `backend/src/modules/estoqueFisico/locaisComRegistro.js`; campo `locais_estoque_ids` em
     `/processos-area/opcoes/produtos`, `/estoque/entradas/opcoes/produtos` e `/operacoes-financeiras-opcoes/produtos`;
     as opções de locais do abastecimento usam o mesmo helper.
   - App: helper único `src/lib/depositosDoProduto.js` (com teste `tests/smoke/depositosDoProduto.test.js`), usado por
     `useLancarAtividadeDados` (`depositosDoProdutoDaFazenda`, `depositoInicialDaLinha`), `estoqueEntradasService`
     (`listarDepositosDaSaida`, `listarOrigensDaTransferencia`) e `operacaoFinanceiraService` (`buscarLocaisDoItem`).
4. **Lote automático:** sem escolha, o motor usa FEFO (vence primeiro sai primeiro; o vencido entra e sai primeiro; sem
   validade por último). O vencido só gera aviso: sem confirmação e sem recusa. Conferido no servidor e no teste. Não
   havia confirmação de vencido na lógica compartilhada; nada a tirar.
5. **Unidade de lançamento (D-PROD-310):** a linha de produto aceita `unidade_lancamento` (sigla ou id da conversão) +
   `quantidade_lancamento` (texto); `quantidade` opcional confere a conta (`quantidade_divergente`). Vale no
   planejamento e sem planejamento. A resposta traz `unidade_lancamento`, `quantidade_lancamento`, `fator_lancamento`.
   A porta manda o corpo novo quando a linha tem unidade de lançamento.
6. **Docs:** D-PROD-531 em `DECISIONS.md`, `CURRENT-STATE.md` e este relatório.
7. **Escolher lote (desenho aprovado):** a linha de produto do lançamento (planejamento e sem planejamento) aceita
   `lotes: [{ estoque_lote_nota_id, quantidade }]` opcional, o mesmo formato e esquema das outras saídas
   (D-PROD-282, `LOTES_ESCOLHIDOS`), na unidade de estoque (também com unidade convertida). Sem `lotes`, o FEFO de hoje.
   Com `lotes`, o motor confere produto, depósito, saldo e a soma; o vencido escolhido não pede confirmação nem bloqueia;
   produto sem lote recusa. Editar devolve os lotes antigos e baixa os novos; excluir devolve. A quantidade do lote em
   número do JSON recusa (400). Porta: `produtosDeEnvio` manda `lotes` só com a escolha manual (`lotesDeEnvio` aceita o
   id em `estoque_lote_nota_id`, `lote_id` ou `id`). O formato é `estoque_lote_nota_id`, não `lote_id`, para ser o
   mesmo de todas as saídas.
8. **Área opcional (desenho aprovado):** `quantidade` pode faltar ou vir `null` no lançar (planejamento e sem
   planejamento); na edição, `null` apaga e ausente mantém. Informada, maior que zero e com o teto de sempre. Nula conta
   0 ha: feito, "o que falta", teto da área trabalhada, "terminou" (pode terminar sem área), custo (R$/ha pela área
   trabalhada) e listas seguem; carência não usa a quantidade. Coluna anulável na mesma migração pendente. A porta manda
   `null` com a área vazia.

## 3. Telas com a regra de depósito

| Tela | Lista | Situação |
|---|---|---|
| Lançar atividade (planejamento e sem planejamento) | filtrada | funções prontas no hook; falta ligar no `DialogosEtapa.jsx` (PR visual) |
| Estoque, saída (linha) | filtrada | `listarDepositosDaSaida` pronto; falta ligar no Novo movimento (PR visual) |
| Estoque, transferência (origem) | filtrada | `listarOrigensDaTransferencia` pronto; falta ligar (PR visual) |
| Financeiro, venda (local do item) | filtrada | `buscarLocaisDoItem` pronto; falta ligar e copiar `locais_estoque_ids` no item (PR visual) |
| Abastecimento (locais do produto) | filtrada | no servidor, já vale |
| Entrada, compra, transferência (destino), ajuste (sobra) | inteira | é onde o registro nasce |
| Cocho e mapa | — | depósito fixo ou já escolhido antes do produto |

**Para a PR visual:** em cada lista de depósito de saída, trocar a lista inteira pela da função pronta e, no Lançar,
usar `depositoInicialDaLinha` para o depósito sugerido. O produto que não traz `locais_estoque_ids` (resposta antiga)
mostra a lista inteira.

## 4. Gates (`verify:all` passo a passo, 2026-12-11)

**Rodada 2 (lote e área opcional, 2026-12-11):** banco descartável recriado do zero e migrado; backend:
`atividadesAvulso` (16), `apontamentoAtividade` (16), `atividadesProdutoEstoque` (8), `atividadesCusto`,
`atividadesMaquinaMaoDeObra`, `processoAreaCadastro`, `modeloProcessoCadastro`, `tipoAtividadeCadastro`,
`planejamentoProdutos`, `permissoesR2Rotas`, `patrimonioP1Abastecimentos` e os 5 de migração que listam as pastas —
todos verdes. `typecheck:backend` (zero), `lint` (0 erros; os 2 avisos já existiam na branch), `gate:types`,
`test:smoke` (530 arquivos, 6.232 testes), `build`, `gate:sem-referencias-externas` e `gate:governance-paths`: verdes.
O `verify:all` inteiro não foi rodado (ele chama `deploy:migrate`).

- **Verdes:** os 36 gates estáticos, `prisma:generate`, `gate:types`, `typecheck:backend`, `lint`, `test:smoke`
  (530 arquivos, 6.228 testes), `build`, `build:admin` e o isolamento do admin.
- **`test:backend`:** o runner não foi usado (ele chama `deploy:migrate`). Os 231 arquivos rodaram direto com
  `node --test --test-concurrency=1` no PostgreSQL descartável: tudo verde menos o `transporteNativo.test.mjs`
  (P4B, CORS: 3 casos), que falha igual na `main` neste ambiente (conferido num checkout limpo da `main`), e três
  arquivos de migração que caíram por um `prisma generate` rodado em paralelo; rodados de novo, passaram.
- **Vermelhos esperados:**
  - `test:gates` — 55 casos, todos em `premerge-migrate.test.mjs`: a pasta nova sem pin (106 pastas contra 105).
    Pendente do GO do dono.
  - `gate:source-closure` — a lógica compartilhada trazida da #617 (`montarLancamento.js`, `permissaoLancar.js`,
    `useLancarAtividadeDados.js`, `lancarAtividadeLogica.js`) ainda não tem tela que a importe; as telas chegam na PR
    visual. A lista de exceções precisa de aprovação humana e não foi mexida.

## 5. Limites

- Nada visual. As telas não foram ligadas; as funções estão prontas para a PR visual. O texto "modelo de planejamento"
  nas mensagens de tela também fica para a PR visual (aqui volta o da `main`).
- A lista de avulsos filtra pela fazenda do pedido dentro da conta; outra conta não vê nada.
