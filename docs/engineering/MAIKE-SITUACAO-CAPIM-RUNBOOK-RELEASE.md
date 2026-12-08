# MAIKE — a situação do capim: runbook de release EXPAND (D-PROD-490)

> **Estado: APLICADA EM PRODUÇÃO em 2026-12-08 às 23:14:43 UTC, pelo caminho B.** `SCHEMA_APPLIED_PROD: SIM`. Registro no §7.
>
> Cada passo exige o GO do proprietário. Se algo sair do esperado, o passo para com **`RELEASE_BLOCKED`**.

Decisão: [D-PROD-490](./DECISIONS.md) · Relatório: [`MAIKE-SITUACAO-CAPIM-D490-REPORT.md`](./MAIKE-SITUACAO-CAPIM-D490-REPORT.md).

## 0. O que muda no banco

| Item | Valor |
|---|---|
| Migration | `20261216100000_cultura_situacao` |
| Natureza | **Só EXPAND** (detalhe abaixo da tabela) |
| SHA-256 pinado (`MIGRATIONS_APROVADAS`) | `5a26f37b341f6ded351624e4dec182ba69f16ab9a5a1be011ffcf867d2808596` |
| `_prisma_migrations` (leitura de 2026-12-08) | Hoje: 101 concluídas e 0 abertas; a última é `20261215100000_atividades_maquina_mao_de_obra`. Depois desta: **102** |
| Tabelas (leitura de 2026-12-08) | `CADCULTURAS`: 17 linhas; `CADESTACOES`: 1. Nenhuma das 3 colunas existe |

A migration só acrescenta 3 colunas ao `CADCULTURAS`, todas `DECIMAL(6,1)`, anuláveis e sem DEFAULT:

- `crescimento_aguas` (capim verde);
- `crescimento_transicao` (capim mais ou menos);
- `crescimento_seca` (capim seco).

Nenhuma coluna que já existe muda, e nenhum dado é migrado. As estações não mudam: os tipos `AGUAS`, `TRANSICAO` e `SECA` continuam os mesmos.

**Por que aplicar ANTES do merge:**

- O servidor novo lê e devolve as colunas novas nas culturas e nas áreas do mapa. Sem a migration, essas rotas respondem 500.
- O servidor antigo não conhece as colunas, e elas são anuláveis. Por isso ele segue igual com o banco já migrado, e **não há janela** de risco.
- A hospedagem não aplica migrations sozinha (D-PROD-28).

**Valores nulos depois da migration:** com as colunas vazias, a capacidade estimada pede os números ("Falta o crescimento do capim no cadastro da cultura…"). O proprietário preenche com "Incluir lista de referência" (§5).

## 1. Caminhos

- **A — runner oficial (padrão, D-PROD-74):** numa máquina protegida, com as variáveis de migração:
  1. `node scripts/deploy/premerge-migrate.mjs --sha <SHA_APROVADO>`;
  2. depois `--verificar-alvo`;
  3. depois `--aplicar`.
- **B — conector do banco, uma única execução:** só com autorização **escrita e específica do proprietário para esta migration**. Fica registrado como desvio da D-PROD-74, como nos precedentes (D-PROD-437 e D-PROD-454). Tudo vai numa transação:
  1. a guarda: 101 concluídas, 0 abertas, a última certa, a migration ainda não registrada e 0 das 3 colunas; senão, `RELEASE_BLOCKED`;
  2. o conteúdo do `migration.sql`;
  3. o registro em `_prisma_migrations`, com o nome e o checksum acima.

## 2. Antes (só leitura)

1. `_prisma_migrations`: 101 concluídas, nenhuma aberta, e a última é `20261215100000_atividades_maquina_mao_de_obra`. Se outra migration entrar antes, os números mudam: conferir de novo e atualizar este runbook.
2. `20261216100000_cultura_situacao` ainda não está registrada.
3. Nenhuma das 3 colunas existe.
4. O `migration.sql` tem o SHA-256 pinado.

## 3. Aplicar (com o GO)

Pelo caminho A ou B. Se qualquer leitura sair do esperado → **`RELEASE_BLOCKED`**.

## 4. Depois (só leitura)

1. `_prisma_migrations`: 102 concluídas e 0 abertas, com o checksum igual ao pinado.
2. As 3 colunas existem no `CADCULTURAS`, anuláveis, `numeric(6,1)`.
3. Nenhuma linha mudou: 17 culturas e 1 estação, e as colunas novas estão nulas.

## 5. Merge e depois

1. Só depois do §4, com o CI verde e a ordem do proprietário: merge da PR desta missão.
2. Depois do deploy, o proprietário toca em **"Incluir lista de referência"** em Culturas (no celular, ele fica no "⋯" do cabeçalho, pela D-PROD-491). A mensagem esperada é "15 culturas completadas com os números do capim" (BRS Integra e Estilosantes ficam sem números).
3. No mapa (modo Ocupação ou Forragem), o botão mostra "Capim verde": a estação "TESTE" vale como verde desde 04/11.

## 6. Reversão (não executada em produção)

Um `ALTER TABLE "CADCULTURAS" DROP COLUMN` para cada uma das 3 colunas e a remoção do registro em `_prisma_migrations`. Nenhuma coluna antiga perde dado.

Fazer isso só com o servidor antigo no ar: o servidor novo lê essas colunas.

## 7. Registro da aplicação (2026-12-08)

- **GO:** o proprietário respondeu "Pode aplicar" no chat, por escrito, à pergunta "Aplico a migration das 3 colunas novas da cultura no banco de produção?". O runner do caminho A precisa de uma máquina protegida com as variáveis de migração, e ela não estava disponível nesta sessão. O `release-migrate` também só aceita SHA da `main`. Por isso a aplicação foi pelo caminho B, registrada como desvio da D-PROD-74 só para esta migration, como nos precedentes.
- **Antes da aplicação:**
  - o `migration.sql` local tinha o SHA-256 pinado (`5a26f37b…2808596`) e era igual ao commit;
  - leitura no banco: 101 concluídas e 0 abertas;
  - a última era `20261215100000_atividades_maquina_mao_de_obra`;
  - a migration ainda não estava registrada;
  - 0 das 3 colunas existiam;
  - `CADCULTURAS` tinha 17 linhas e `CADESTACOES` 1.
- **Aplicação:** uma única execução, numa transação `BEGIN … COMMIT`, em três partes:
  1. a guarda `DO $$`, que exigia 101 concluídas, 0 abertas, a última certa, a migration ausente e 0 colunas (senão, `RELEASE_BLOCKED`);
  2. os 3 `ALTER TABLE … ADD COLUMN` do `migration.sql`;
  3. o `INSERT` em `_prisma_migrations` com o checksum `5a26f37b341f6ded351624e4dec182ba69f16ab9a5a1be011ffcf867d2808596` e 1 passo.

  `finished_at` 2026-12-08 23:14:43 UTC.
- **Depois:**
  - 102 concluídas e 0 abertas, com o checksum igual ao pinado;
  - as 3 colunas existem no `CADCULTURAS`, todas `numeric(6,1)`, anuláveis e sem DEFAULT: `crescimento_aguas`, `crescimento_transicao` e `crescimento_seca`;
  - as contagens continuam 17 culturas e 1 estação, e as colunas novas estão todas nulas.
- **Merge:** ainda não. Ele espera o CI verde e a ordem do proprietário (§5).
