# MAIKE-ATIVIDADES-F1 — Custo do processo e do pasto (contrato)

**Origem:** o proprietário liberou a fatia F ("Pode começar a fatia F") e escolheu:

- **custo:** no processo e no pasto. No processo, o total, o R$/ha e o custo de cada etapa, separado em produto, máquina
  e mão de obra; uma coluna de custo na lista de Processos. No pasto, a soma dos processos daquela área;
- **quem vê os valores (R$):** "de acordo com permissões".

A fatia F foi dividida em duas PRs: **F1 = custo** (esta) e **F2 = carência** (maior entre o tipo de atividade e o
produto; mostrar e avisar ao mover gado).

## 1. De onde vem o custo (sem migration)

Nada novo é gravado: o custo é somado na leitura, a partir do que as fatias E1 e E2 já guardam no dia do lançamento.

| Parte | Conta | Origem |
|---|---|---|
| Produto | o valor da saída do estoque (`valor_total` do movimento, custo médio do dia) | E1 |
| Máquina | `uso × custo_unitario` (o custo de uso do bem guardado na linha) | E2 |
| Mão de obra | `quantidade × custo_unitario` (a hora ou a diária do funcionário guardada na linha) | E2 |

- Linha sem custo (máquina sem custo de uso, pessoa sem custo, produto sem valor) entra como zero e é **contada** em
  `linhas_sem_custo`, para a tela avisar.
- As somas são feitas em centavos (sem erro de arredondamento acumulado).
- Linha marcada como excluída (`excluido_em`) não entra; excluir o lançamento tira o custo dele.

## 2. O que a resposta traz

- **Lançamento** (`etapas[].apontamentos[]`): `custo: { produtos, maquinas, mao_de_obra, total, linhas_sem_custo }`;
  cada máquina e cada pessoa ganham `custo_unitario` e `custo`.
- **Etapa:** `custo` com a soma dos lançamentos dela.
- **Processo:** `custo` com a soma das etapas e `por_ha` = total ÷ área trabalhada (nulo sem área).
- A lista (`GET /processos-area`) traz o mesmo `custo` de cada processo.

## 3. Permissão `ver_custo`

- Nova ação extra da tela **Manejo → Processos** (`pec-processos`): `ver_custo` ("ver custos (R$)"). Fica na linha da
  tela em `permissoes_telas`, sem coluna nova (D-PROD-155). Espelho servidor `ACOES_PROCESSOS_EXTRAS` ×
  navegador `EXTRA_ACTION_KEYS_BY_PAGE["pec-processos"]`, conferido por teste.
- **O servidor aplica:** sem `ver_custo`, as respostas das rotas `/processos-area` (fora as listas de opções) saem
  **sem** `custo`, `custo_unitario` e `valor_total`, em qualquer profundidade. Administrador vê tudo.
- A tela só mostra o que veio: sem `custo` na resposta, nenhuma coluna, resumo ou janela de custo aparece.

## 4. Tela

- **Lista de Processos:** colunas "Custo" e "R$/ha" (ordenam pelo valor), só para quem recebeu o custo. As preferências
  de colunas ficam numa chave própria quando há custo, para a coluna nova aparecer a quem já tinha as preferências salvas.
- **Processo:** um resumo no alto das etapas (total, R$/ha, produtos · máquinas · mão de obra e "N linhas sem custo
  cadastrado"), o custo de cada etapa e uma coluna "Custo" nos lançamentos.
- **Custo por pasto:** no menu "Mais" da tela, uma janela com a soma de **todos** os processos de cada área (abertos,
  concluídos e cancelados: o que foi gasto foi gasto), com produtos, máquinas, mão de obra, total e R$/ha pelo tamanho
  da área. Maior custo primeiro.
- **Paridade (R14):** o mesmo no app, no site no computador e no site no celular.

## 5. Fora desta fatia

- **F2:** carência (maior entre o tipo de atividade e o produto; "em carência até DD/MM" no processo e no pasto; aviso
  confirmável ao mover gado para pasto em carência).
- **G:** Mapa Geral e modo sem internet.
