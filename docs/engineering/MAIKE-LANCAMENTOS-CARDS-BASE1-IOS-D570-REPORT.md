# D-PROD-570 — Lançamentos com os cartões do Base1 e o Base1 no padrão do iPhone

## Pedido
O dono pediu que os lançamentos do Mapa Geral e do Manejo usem os campos e os cartões do modelo Base1, e que o próprio
Base1 fique no padrão do iPhone. Exemplos dele: configurar colunas, chaves, campos de filtro e campos de pesquisa dos
lançamentos.

## O que mudou
| Onde | Antes | Depois |
|---|---|---|
| Cartões dos lançamentos (celular) | título dentro do cartão, borda e sombra próprias | cartão do cadastro, sem sombra, título maiúsculo cinza por cima |
| Pesquisas do Base1 | o ✕ de limpar tomava o lugar da lupa, à esquerda | lupa sempre à esquerda, ✕ à direita |
| Pesquisa "Entrando em" | caixa com borda e anel verde dentro da área cinza | pílula cinza do Base1, sem caixa interna |
| Listas das folhas (celular) | texto de 12 px, linha de 40 px, sem divisória | texto de 16 px, linha de 48 px, linha fina |
| Colunas da tabela (celular) | alça de arraste + setas ↑ ↓ + chave | alça de arraste + chave (setas só para o leitor de tela) |
| Ícones das peças Base1 | importados direto da biblioteca de ícones da web | biblioteca única do sistema, com símbolo do iPhone |
| Hora do prazo da tarefa | campo de hora do navegador | `B1HoraPicker` |
| "Voltar" nas confirmações | "Voltar" | "Cancelar" (importação de áreas) e "Continuar aqui" (cocho) |
| Superfícies flutuantes | desfoque de vidro | fundo opaco pelo token |

## Fora
Item 12 da auditoria (caixa de marcar única), itens 16–18 (decisões do dono), escolha de pasto com bolinha (no iPhone já é
a lista do sistema), botões e cores do próprio Mapa Geral.

## Plataformas
Mesmo desenho no site, no Android e no iPhone. Nenhum Swift mudou: não precisa de build novo do iOS.

## Testes
`tests/smoke/lancamentosCardsBase1D570.test.jsx` e `tests/smoke/base1IosPadraoD570.test.jsx`. Suíte inteira: 595
arquivos, 6832 testes passando. Gates de paridade, imports, referências externas, CSS repetido e tipos passando.
