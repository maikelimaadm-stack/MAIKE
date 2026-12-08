# MAIKE-ATIVIDADES-F1 — Custo do processo e do pasto

**FATIA F1 — Custo do processo e do pasto · `claude/atividades-f1-custo` · PR (número no corpo da PR)**

O processo passa a mostrar quanto custou: cada lançamento, cada etapa, o processo inteiro (total e R$/ha) e a soma por
pasto, separado em produto, máquina e mão de obra. Os valores (R$) só saem do servidor para quem tem a nova permissão
"ver custos (R$)" em Manejo → Processos; o administrador vê tudo. Decisão: **D-PROD-483** (conferir de novo no merge,
regra A5). Contrato: [`MAIKE-ATIVIDADES-F1-CONTRATO.md`](./MAIKE-ATIVIDADES-F1-CONTRATO.md).

## 1. O que foi feito

**Banco:** nada. Sem migration: o custo é somado na leitura, do que as fatias E1 e E2 já guardam no dia do lançamento.

**Servidor**

- `processoAreaRepository.js`: a leitura das máquinas e da mão de obra traz o `custo_unitario` guardado na linha.
- `processoAreaService.js`:
  - `somarCustos` (em centavos) e o custo de cada linha (`uso × custo_unitario`, `quantidade × custo_unitario`);
  - cada lançamento ganha `custo: { produtos, maquinas, mao_de_obra, total, linhas_sem_custo }` (produto = `valor_total`
    da saída do estoque; linha sem custo conta em `linhas_sem_custo`);
  - cada etapa soma os lançamentos; o processo soma as etapas e ganha `por_ha` (total ÷ área trabalhada).
- `autorizacaoTela.js`: `ACOES_PROCESSOS_EXTRAS = ['ver_custo']`.
- `processoAreaRoutes.js`: um gancho antes de responder tira `custo`, `custo_unitario` e `valor_total` de toda resposta
  de `/processos-area` (fora as opções do formulário) quando o usuário não tem `ver_custo`. Erros não passam pelo gancho.

**Tela** (motor Base1, componentes que já existiam)

- `permissions.js`: `ver_custo` em `pec-processos` ("ver custos (R$)"), que a tela de permissões já desenha sozinha.
- `TabelaProcessosArea.jsx`: colunas "Custo" e "R$/ha" (ordenam pelo valor), só quando a lista traz custo; as
  preferências de colunas ficam numa chave própria nesse caso, para a coluna nova aparecer a quem já tinha preferências.
- `EtapasDoProcesso.jsx`: o resumo do custo no alto (total, R$/ha, produtos · máquinas · mão de obra e "N linhas sem
  custo cadastrado"), o custo de cada etapa e a coluna "Custo" em cada lançamento.
- Novo `DialogoCustoPorPasto.jsx` (menu "Mais" → "Custo por pasto"): por área, a soma de todos os processos (cancelados
  também), com produtos, máquinas, mão de obra, total e R$/ha pelo tamanho da área; maior custo primeiro.
- `opcoesProcessoArea.js`: `formatarReais`, `algumTemCusto` e `custoPorPasto` (pura, somas em centavos).
- **Paridade (R14):** o mesmo no app, no site no computador e no site no celular; nada pergunta pela plataforma.

## 2. Testes

- `backend/tests/atividadesCusto.test.mjs` (novo, 5 testes, banco real):
  - dois lançamentos com máquina a R$ 150/h, uma máquina sem custo e João em 2 diárias × R$ 180: lançamento
    `{ produtos: 0, maquinas: 1275, mao_de_obra: 360, total: 1635, linhas_sem_custo: 1 }`, processo R$ 1.860,00 e
    R$ 46,50/ha em 40 ha; a lista traz o mesmo custo; excluir o lançamento tira o custo dele;
  - permissão: sem `ver_custo` nenhum campo de valor sai; com `ver_custo` e como administrador, saem;
  - funções puras: produto pelo `valor_total`, `somarCustos` e `semValores`.
- `tests/smoke/processosArea.test.jsx` (+7): colunas só com custo e ordem pelo valor; resumo, etapa e lançamento; sem
  custo nada de R$; custo por pasto (cancelado entra, sem tamanho fica "—", processo sem custo fica de fora); a janela;
  a tela com e sem custo; espelho `ACOES_PROCESSOS_EXTRAS` × `EXTRA_ACTION_KEYS_BY_PAGE`.

## 3. Verificação (resultados reais, 2026-12-08)

`npm run verify:all`: **39 de 40 etapas PASS** (gates, `types`, `typecheck:backend`, `lint`, `test:smoke` com
497 arquivos e 5736 testes, `build`, `build:admin`). A etapa `test:backend` parou só por falta de `DATABASE_URL` no
ambiente; rodada à parte contra PostgreSQL local:

- `npm run test:backend`: 2662 testes, **2655 pass, 1 fail**, 6 pulados. A falha é a RX1 de
  `estoqueP0ReconciliacaoR2.test.mjs` ("exclusões legadas de lote"), que falha igual na `main` limpa neste ambiente: não
  é desta fatia (nada de estoque mudou). No CI, com o banco do workflow, ela passa.
- Testes de processo (E1, E2, cadastro de processo e de modelo) e de permissão: todos passam.

## 4. Produção

Nada a aplicar: sem migration, sem script. A permissão nova começa desligada para os usuários comuns; o administrador
liga "ver custos (R$)" em Manejo → Processos para quem deve ver os valores.

## 5. Limites e próximos passos

- Lançamentos de antes da E2 não têm máquina nem mão de obra; os de antes da E1, nem produto: o custo deles é zero.
- O custo do produto é o da saída do estoque (custo médio do dia); se o estoque recalcular o custo médio, o valor lido
  acompanha.
- **F2:** carência (maior entre o tipo de atividade e o produto), "em carência até DD/MM" no processo e no pasto, e o
  aviso confirmável ao mover gado para pasto em carência.
- **G:** Mapa Geral e modo sem internet.
