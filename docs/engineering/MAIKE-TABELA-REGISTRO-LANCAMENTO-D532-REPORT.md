# D-PROD-532 — Tabela padrão, registro e lançamento no modelo aprovado

**Data:** 2026-12-11

## Pedido

"vamos ver como poderia melhorar a minha tabela para ficar padrão e meus campos de lançamentos" e "pode implementar o modelo visual da tabela registro e lançamento", sem mudar os menus de baixo, os botões e os nomes.

## O que mudou

| Parte | Onde vale | O que mudou |
|---|---|---|
| Tabela padrão | todas as larguras | cabeçalho cinza claro de 40 px (12 px, 600, secundário); só o fio entre as linhas; linha marcada no verde claro; números à direita com algarismos de mesma largura; coluna presa com sombra suave; nome em 600; total no cinza do cabeçalho, em negrito |
| Tabela no toque | até 1023 px | linhas de 46 px (o computador fica nos 35 px) |
| Tabela no celular | até 767 px | letra de 14 px e cartão de cantos de 16 px com borda e margem lateral |
| Lançamento | até 767 px | campos em linhas agrupadas: cartão branco por grupo, nome em cima, valor de 16 px embaixo, fio entre as linhas, foco com barra do acento, erro com nome vermelho e mensagem embaixo, títulos em maiúscula pequena acima do cartão |
| Registro aberto | até 767 px | os mesmos cartões agrupados para os campos só de leitura |
| Não muda | — | menus de baixo, botões, nomes; o cartão de resumo no topo do registro ficou de fora (precisa de dados que a tela ainda não recebe) |

## Arquivos

- `src/styles/ds-tabela-registro-d532.css` (novo) e `src/index.css` (importação depois da D-PROD-521)
- `src/components/cadastro/base1/Base1Grid.jsx` (classes `b1-td--num`/`b1-th--num`, coluna presa sem listras)
- `src/components/cadastro/base1/CadastroBase1Grade.jsx` (coluna com filtro de número também é número)
- `tests/smoke/tabelaRegistroLancamentoD532.test.jsx` (novo)
- `docs/engineering/DECISIONS.md`

Não precisa de build novo do app.
