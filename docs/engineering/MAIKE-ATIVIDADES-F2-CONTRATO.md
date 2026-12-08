# MAIKE-ATIVIDADES-F2 — Carência do planejamento e do pasto (contrato)

**Origem:** o proprietário liberou a fatia F ("Pode começar a fatia F") e escolheu:

- **carência:** "o maior dos dois" — a do Tipo de atividade (quando tem carência) e a dos produtos usados no lançamento;
- **efeito:** "mostrar e avisar" — o planejamento e o pasto mostram "em carência até DD/MM"; mover gado para pasto em
  carência mostra um aviso que pode ser confirmado.

Depois da F1 (custo, PR #577), o proprietário liberou a F2 ("pode começar a F2"). Ela parou enquanto o proprietário separou o modelo de processo do Planejamento (D-PROD-489, PR #584) e saiu da `main` depois das duas. Decisão: **D-PROD-492**.

## 1. A conta (sem migration)

Nada novo é gravado. A carência é calculada na leitura, do que já existe:

| De onde | Campo |
|---|---|
| Tipo de atividade da etapa | `tem_carencia` e `dias_carencia` (1..365) |
| Produto gasto no lançamento (E1) | `carencia_dias` (0..365) |

- **Lançamento:** `dias` = o maior entre a do tipo (só com `tem_carencia`) e a de cada produto gasto. Com `dias > 0`,
  `carencia = { dias, ate }`, com `ate = data do lançamento + dias`. O pasto fica sem gado **até essa data, inclusive**.
  Sem carência, `carencia = null`.
- **Planejamento:** `carencia = { ate, ativa }` com a última data entre os lançamentos de todas as etapas, em qualquer
  situação do planejamento (o produto foi aplicado, mesmo se o planejamento foi cancelado depois). `ativa` = hoje da fazenda
  ≤ `ate`; sem fuso na fazenda, `ativa` é nulo. Sem nenhum lançamento com carência, `carencia = null`.
- **Etapa:** `dias_carencia` do tipo (nulo quando o tipo não tem carência), para a tela.
- Lançamento excluído não conta. Os dias são lidos do cadastro atual do tipo e do produto.

## 2. Pastos em carência

`GET /processos-area/carencias?empresa_id=…` (só com login; qualquer usuário, porque quem move gado nem sempre vê a tela
Planejamento) devolve `[{ area_id, area_nome, ate }]`: por pasto, a última data de carência entre todos os planejamentos dele,
só quando ainda vale hoje (sem fuso na fazenda, o dia do servidor). Nenhum valor em R$.

## 3. Tela

- **Planejamento:** coluna "Carência" ("Em carência até 01/07/2027"; "Carência até …" quando já passou), que ordena pela
  data; no planejamento, a faixa no alto e, em cada lançamento, "Carência de 30 dias, até 01/07/2027".
- **Pasto (painel do mapa):** a faixa "Em carência até DD/MM/AAAA" no alto, enquanto durar.
- **Mover gado:** o formulário de movimentação (o mesmo do botão Mover, do arrastar no mapa e dos dois toques) mostra o
  aviso "Pasto em carência até …" quando o destino está em carência na data da movimentação e, ao confirmar, pergunta
  "O pasto X está em carência até DD/MM/AAAA. Mover o gado mesmo assim?" ("Mover mesmo assim" / "Voltar").
  Sem a lista (ex.: sem internet), não há aviso: a movimentação segue como antes.
- **Paridade (R14):** o mesmo no app, no site no computador e no site no celular.

## 4. Fora desta fatia

- A entrada de animais (cadastro de lote novo num pasto) não avisa da carência.
- O servidor não recusa a movimentação: o aviso é da tela (a movimentação sem internet continua igual).
- **G:** Mapa Geral (pasto colorido pela carência) e modo sem internet.
