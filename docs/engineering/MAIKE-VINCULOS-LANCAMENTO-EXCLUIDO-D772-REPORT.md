# O cadastro usado só em lançamento excluído pode ser excluído (D-PROD-772)

**Tarefa:** Mostrar os vínculos do que não pode ser excluído · **Branch:** `claude/vinculos-lancamento-excluido` · **PR:** servidor (única)

Pedido de Maike em 22/12: "se eu usar algum cadastro em algum lançamento e depois excluir o lançamento eu não consigo excluir o cadastro". Sem tela nova, sem CSS e sem migração.

## A causa

Excluir um lançamento desfaz o efeito (estorna o estoque, o financeiro, o horímetro), mas as linhas dele ficam no banco como histórico, apontando para o produto, o depósito, a máquina ou o tipo de atividade. Duas coisas seguravam o cadastro:

1. a regra dos vínculos contava essas linhas como uso;
2. mesmo sem a regra, a chave estrangeira do PostgreSQL recusaria apagar o cadastro.

## Como ficou

1. **A regra só conta o que vale** (`vinculosVivos.js`). O lançamento excluído, a versão trocada numa edição e o abastecimento cancelado deixam de prender e somem da janela Vínculos.
2. **As linhas mortas vão junto** (`lixeiraJunto.js`). Na transação que exclui o cadastro, elas são copiadas para o mesmo item da lixeira e saem do banco. A lista das chaves vem do próprio PostgreSQL, e cada tabela tem escrito quando uma linha não vale mais. Linha em vigor, ou tabela que a regra não conhece: a exclusão é recusada e nada muda.
3. **O livro do estoque sai em par ou não sai.** O movimento e o estorno dele somam zero. Os dois vão com o produto; o depósito não leva movimento nenhum. Par incompleto: recusa.
4. **Restaurar o cadastro** devolve as linhas com os mesmos números e religa o que ele usava.
5. **Restaurar o lançamento** cujo cadastro está na lixeira: recusa e diz "Restaure antes: produto "X"". Nunca volta pela metade. Quem não vê aquele cadastro recebe o aviso sem o nome.

## O que continua prendendo

| Situação | Prende? | Por quê |
|---|---|---|
| Lançamento em vigor | sim | está em uso |
| Financeiro **cancelado** (não excluído) | sim, e a janela mostra | continua na lista do módulo; para soltar, exclua o lançamento |
| Abastecimento cancelado | não | cancelar é a única forma de excluir nessa tela |
| Parceiro, centro de custo, centro de resultado, natureza e setor | como antes | só se inativam |
| Fazenda | como antes | qualquer registro a prende |
| Tanque que ainda aceita o produto | sim, e a janela mostra o bem | é configuração em uso |

## Saldo, auditoria e diagnóstico

- Saldo, custo médio, financeiro e horímetro ficam iguais antes e depois, e o recálculo do estoque dá o mesmo resultado.
- A trilha só cresce: a exclusão do cadastro registra também `lixeira.levar_junto`, com o número de cada linha.
- O Diagnóstico de Integridade e a Reconciliação do Estoque aprenderam o caso (EST-006, FIN-003, TRV-005, depósito inexistente, compra estornada, consumo sem linha). Cada ajuste aceita só o par excluído; qualquer diferença em linha que vale continua acusada.

## Remoção definitiva

Continua desligada. Quando ligar, o cadastro e as linhas que foram com ele vencem no mesmo item. Um lançamento que dependia de um cadastro já removido responde que não dá para restaurar.

## Produção

Nada foi lido nem alterado em produção. Os cadastros já presos soltam sozinhos quando a pessoa excluir pela tela.

## Conferência

`vinculosLancamentoExcluido.test.mjs` (novo): os cinco cadastros em cinco ordens de exclusão, com o banco comparado linha a linha depois de restaurar; um lançamento com dois cadastros e só um excluído; a volta em qualquer ordem; o que segue prendendo; recálculo igual; par incompleto; vencimento. Mais a suíte inteira do servidor, `gate:*`, tipos e lint.

## Reversão

Reverter o commit. Um item já guardado com linhas junto precisa desta versão para voltar inteiro: restaure-o antes de reverter.
