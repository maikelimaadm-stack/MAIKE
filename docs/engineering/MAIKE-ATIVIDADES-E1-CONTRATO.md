# MAIKE-ATIVIDADES-E1 — Produto, dose e baixa no estoque (contrato)

**Origem:** o proprietário liberou a fatia E ("Pode começar a fatia E") e escolheu:

- o estoque **baixa sozinho** ao lançar o produto;
- a **dose fica no modelo** e o lançamento recebe o **total real**, sugerido por dose × ha;
- a mão de obra usa o cadastro de **Parceiros com o papel Funcionário**. Isso fica para a E2.

A fatia E foi dividida em duas:

- **E1 (esta):** produto, dose e baixa no estoque.
- **E2:** máquina (bem e horas trabalhadas) e mão de obra (parceiro Funcionário e horas).

Sem custo nem carência (fatia F), sem Mapa Geral nem modo sem internet (fatia G).

## 1. Dados (migration `20261214100000_atividades_produtos`, só EXPAND)

| Tabela | O que guarda | Ligações |
|---|---|---|
| `ModeloProcessoEtapaProduto` | produto previsto numa etapa do modelo, `ordem`, `dose_por_ha` (> 0, na unidade de estoque do produto) | etapa do modelo CASCADE (as etapas são regravadas inteiras); produto RESTRICT |
| `ProcessoAreaEtapaProduto` | a cópia, na etapa do processo: produto, `produto_nome`, `unidade` (unidade de estoque), `dose_por_ha` | etapa do processo CASCADE; produto RESTRICT |
| `ApontamentoAtividadeProduto` | o que foi gasto num apontamento. Guarda produto, depósito, unidade digitada, quantidade, fator, quantidade na unidade de estoque, o movimento de saída e, depois, o movimento de estorno | todas RESTRICT; a linha **nunca é apagada** |
| `ApontamentoAtividade.excluido_em` | exclusão lógica do apontamento | — |

- O valor (custo) **não** é copiado na linha. Ele é lido do movimento de estoque.
- Assim, o recálculo do estoque não precisa reescrever a linha (fica para a fatia F).

## 2. Modelo de processo

- **Quem pode ter produto:** só a etapa cujo Tipo de atividade tem "pede produto". Fora disso, a recusa é `produto_nao_pedido`.
- **Escolha do produto:** entre os produtos ativos da fazenda selecionada.
- **Repetição:** cada produto aparece uma vez por etapa (`produto_repetido`).
- **Dose:** obrigatória e maior que zero, com até 4 casas, na unidade de estoque do produto (`dose_invalida`).

## 3. Aplicar o modelo numa área

- **Cópia:** cada produto previsto vai para a etapa do processo.
- **Produto de outra fazenda:** se o produto é de outra fazenda, procura-se nesta um produto ativo com o mesmo nome, sem diferença de maiúsculas.
- **Sem correspondente:** se não houver, a etapa fica sem aquele produto, e a resposta traz `avisos` com o nome do produto e o da etapa.
- **Editar o processo:** não mexe nos produtos copiados.

## 4. Lançar com produto (o estoque baixa)

O corpo do lançamento ganha dois campos:

- `produtos: [{ produto_id, local_estoque_id, quantidade (texto decimal, até 4 casas), unidade }]`
- `operation_id`, obrigatório quando há produtos.

**Regras:**

- **Só com "pede produto":** produtos só quando o Tipo de atividade da etapa pede produto (`produto_nao_pedido`).
- **Produto livre:** qualquer produto ativo da fazenda do processo, previsto ou não. Os previstos são só sugestão.
  - Produto inexistente: `produto_inexistente`.
  - Produto inativo: `produto_inativo`.
- **Depósito:** ativo (`ESTOQUE_LOCAL_INVALIDO`). O mesmo produto não pode sair duas vezes do mesmo depósito no mesmo lançamento (`par_duplicado`). No máximo 20 linhas.
- **Unidade:** a de estoque ou uma conversão ativa com uso em saída. A regra e o arredondamento são os mesmos da saída manual.
- **Baixa:** uma saída por linha, pelo motor, com a origem nova `processo_area` e a data do apontamento.
  - Valor pelo custo médio. Produto com controle de lote sai pelo vencimento mais próximo.
  - Saldo insuficiente: `ESTOQUE_SALDO_INSUFICIENTE` (422), e nada é gravado.
- **Repetição do pedido:** o `operation_id` torna o pedido repetível. O mesmo pedido devolve o mesmo resultado; o mesmo id com outro corpo dá `IDEMPOTENCY_CONFLICT`.

**Editar o apontamento:**

- **Sem `produtos` no corpo:** as linhas não mudam.
  - Se a data mudar e houver produto, a edição é recusada com `data_com_produto`: exclua e lance de novo.
- **Com `produtos` no corpo:** todas as linhas ativas são estornadas e as novas saem com a data do apontamento.
  - Com movimento posterior do mesmo produto e depósito, a edição é recusada como na saída manual: `APONTAMENTO_PRODUTO_MOVIMENTO_POSTERIOR` (409).

**Excluir o apontamento:**

- É lógico (`excluido_em`).
- Cada linha ativa é estornada com o recálculo do estoque, pelo mesmo caminho da exclusão da saída manual.
- Apontamento excluído some da tela, das somas, da situação da etapa e da contagem que impede excluir o processo.

## 5. Estoque (motor)

- **Origem nova:** `processo_area`. É uma saída documentada, com as fatias em `lotes_consumidos`, como a `saida_estoque`.
  - `tipo_detalhado`: `saida_processo_area` e `estorno_saida_processo_area`.
  - Entra em `ORIGENS_SISTEMA`, `EXCLUSAO_SOMENTE_EM`, `ORIGENS_DOCUMENTADAS` (e, com isso, `ORIGENS_PROTOCOLO`) e `ORIGENS_SEM_FK` da conferência do estoque.
  - Entra também na guarda da prévia de exclusão do recálculo e no rótulo "o processo".
- **A origem antiga `apontamento_atividade` não é reaproveitada.** Ela ainda tem o significado das atividades removidas (D-PROD-383).
- **Telas do estoque:** a origem aparece como "Processo".

## 6. Tela

- **Modelo de processo:** na etapa cujo tipo pede produto, uma lista de "Produtos previstos", com produto e dose por ha.
- **Consulta do processo:** a etapa mostra os produtos previstos.
- **Lançar:** quando a etapa pede produto, as linhas de produto vêm dos previstos.
  - A quantidade é a dose × a quantidade lançada em ha. Em outra unidade de medida, vem vazia.
  - A pessoa escolhe o depósito, pode corrigir, tirar ou pôr produto.
- **Apontamentos:** a lista mostra os produtos gastos.
- **Paridade (R14):** o mesmo no app, no site no computador e no site no celular.
