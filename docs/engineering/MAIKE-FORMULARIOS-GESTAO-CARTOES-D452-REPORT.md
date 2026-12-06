FORMULÁRIOS DE GESTÃO EM CARTÕES · branch claude/bold-hypatia-xvovry · D-PROD-452

# Movimento de estoque, lançamento financeiro e abastecimento de bens no modelo dos lançamentos de lote (D-PROD-452)

## Pedido

Depois da D-PROD-451, o proprietário respondeu "Sim" a passar também o movimento de estoque, o lançamento financeiro e o abastecimento de bens para o mesmo modelo dos lançamentos de lote.

## O que foi conferido

Capturas antes e depois, a 390 px e a 1280 px, com as telas montadas sobre os backends falsos dos testes:

| Tela | Antes |
|---|---|
| Abastecimento de bens | campos soltos no fundo branco; títulos miúdos com linha; escolhas em pílulas com contorno |
| Movimento de estoque (entrada, saída, ajuste, transferência) | o mesmo |
| Lançamento financeiro (abas) | o mesmo; no computador, o item da compra espremido numa coluna só |

## O que foi feito

- A peça comum `CartaoForm`, em `GestaoFormParts`, é o cartão branco com título do lote. Por dentro ela tem a grade Base1, então os campos, as larguras e as regras de cada tela não mudam.
- Cada tela agrupa os campos em cartões com título, sobre o fundo cinza dos lançamentos:
  - abastecimento: Máquina e Produto, Abastecimento, Mais detalhes;
  - estoque: o tipo, depois Entrada/Saída/Ajuste de inventário/Transferência e Produtos (Contagem no ajuste), e Edição;
  - financeiro: as abas continuam, e cada painel vira cartões (Parceiro e documento, Forma e histórico, Mercadoria, Itens, Totais…).
- As escolhas viram a faixa cinza com a opção marcada em verde cheio, como no lote.
- O item da compra e a linha do rateio ocupam a linha toda no computador.

## O que NÃO foi feito, e por quê

- Campos, regras, validações, textos e o que é gravado não mudaram. É só o desenho.
- As abas do financeiro ficaram, porque o lançamento é longo e as abas já organizam os passos.
- Listas, detalhes e a revisão (prévia) seguem como estão.
- A captura do financeiro no modo celular não saiu: no harness, o teste usado segue outro caminho no celular. O CSS dos cartões é o mesmo das outras duas telas, que foram fotografadas no celular.

## Testes

- `tests/smoke/formulariosGestaoCartoesD452.test.jsx` (C1 a C3).
- Rodados sem mudança: abastecimento (75), estoque (178) e financeiro (314).
