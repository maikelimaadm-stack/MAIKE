# MAIKE-ESTOQUE-LOTES — lançamentos de estoque com depósito do produto, lote vencido sem confirmação e unidade real (D-PROD-550)

**Data:** 2026-12-11 · **Decisão:** D-PROD-550 · **Tipo:** configuração (lógica e textos; nada de layout ou CSS) · **Migration:** nenhuma · **Build novo do app:** não precisa

## O que mudou

| Onde | Antes | Agora |
|---|---|---|
| Estoque › Saída | a lista de depósitos trazia todos | só os depósitos com registro do produto, mesmo com saldo zero; trocar o produto tira o depósito que não vale |
| Estoque › Transferência (origem) | todos os depósitos | só os que têm registro de todos os produtos escolhidos; trocar um produto tira a origem que não vale e limpa os lotes |
| Estoque › Entrada, destino, Ajuste | todos | todos (o registro nasce ali) |
| Campo de lotes (saída, transferência, cocho, abastecimento, financeiro) | o lote vencido pedia "Usar o lote vencido?" e bloqueava sem a confirmação | entra sem aviso nem confirmação; o automático continua o que vence primeiro |
| Editar/Duplicar transferência | o produto voltava com L ou KG e sem lote | volta com a unidade de estoque e o controle de lote do cadastro (`produto_unidade_estoque`, `produto_controla_lote` na lista de movimentos) |
| Campo de lotes | quantidade em L ou kg | na unidade do estoque (UN, SC, LT...) |
| Ajuste | salvava antes de o saldo do depósito ser lido | espera o saldo ("O saldo deste depósito ainda não foi lido. Espere ou tente de novo."); custo da sobra por unidade do estoque |
| Financeiro › venda | o local do item trazia todos os depósitos e a unidade era KG fixa | só os depósitos com registro do produto (compra: todos); unidade do cadastro |

## Fica para depois

- **Visual:** o campo de lotes no desenho das atividades (quadro "Automático pelo vencimento", uma linha por lote, vencido em vermelho) vai numa PR de visual separada.
- **Servidor no financeiro:** o produto com estoque fora de KG, SACO e L continua recusado ao salvar no financeiro (UE-2 da D-PROD-371, pausada pelo proprietário).
- **Filtro de depósito em Movimentos** ainda não depende do produto.

## Testes

- Novos: `tests/smoke/estoqueLotesDepositosD550.test.js` e `tests/smoke/financeiroVendaDepositoD550.test.js`.
- Ajustados para o vencido sem confirmação: `estoqueLoteCampo`, `estoqueLoteAbastecimento`, `estoqueControleLote`, `estoqueLoteCocho`, `estoqueLoteFinanceiro`, `financeiroRetificacaoLote`.
- **R14/R15:** a mesma regra no app (iPhone e Android), no site no computador e no site no celular.
