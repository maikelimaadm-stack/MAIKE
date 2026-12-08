# MAIKE-ESCOLHA-NO-MAPA-EM-LOTE — relatório (D-PROD-474)

**Data:** 2026-12-08 · **Decisão:** [D-PROD-474](./DECISIONS.md) · **Antes:** D-PROD-471 (a escolha no próprio mapa, na janela de um ponto)

## O pedido

Depois da D-PROD-471 publicada, o proprietário disse que o problema do cocho e do depósito não tinha sido resolvido e mandou o print da tela antiga de seleção de áreas, em branco: "quando vou selecionar área no mapa ela some da tela, não pode sumir, apenas sair os campos… igual quando vou adicionar um novo ponto".

## O que foi achado

| Causa | Como foi confirmada |
|---|---|
| A janela do site estava na versão antiga | O print mostra a tela `SelecaoAreasMapa`, que a D-PROD-471 tirou da janela de um ponto; a produção já estava com o commit novo. O print da manhã trazia "o mapa ainda não carregou", a mensagem de quando o arquivo da biblioteca do mapa não vem — o que acontece com a janela velha depois de uma publicação |
| Os pontos em lote não recebiam a escolha no mapa | `PainelPontosEmLote` abria o `FormularioPonto` sem a prop `escolhaNoMapa`: caía na tela antiga |

## O que mudou

- **Pontos em lote:** o ponto aberto escolhe os pastos do cocho e o depósito no próprio mapa, com a mesma faixa da janela de um ponto. No celular o painel encolhe para a faixa; no computador fica ao lado e o clique no mapa não marca ponto novo durante a escolha.
- **Mensagem do mapa:** arquivo do mapa sem vir + internet = "Saiu uma versão nova do sistema e esta janela ficou na antiga. Feche e abra de novo (ou recarregue a página) para o mapa abrir."
- **Faixa da escolha:** virou o componente `FaixaEscolhaNoMapa`, usado nos dois lugares.

## Arquivos

- `src/components/mapa/EditorNoMapa.jsx` — dono da escolha (janela ou ponto aberto do lote); mouse do desenho desligado enquanto escolhe
- `src/components/mapa/PainelPontosEmLote.jsx` — recebe e repassa a escolha; faixa e painel encolhido no celular
- `src/components/mapa/FaixaEscolhaNoMapa.jsx` — novo
- `src/lib/maplibre/carregarMapLibre.js`, `src/lib/maplibre/lifecycle.js` — a falha do carregamento e a mensagem
- `tests/smoke/escolhaNoMapaEmLoteD474.test.jsx` — novo (4 casos)

## Conferência

- Testes: o arquivo novo (4 casos) e os vizinhos da D-PROD-471, D-PROD-405, D-PROD-409, D-PROD-426 e do mapa do site.
- Tela de ensaio, celular (390 × 844): cocho no lote → "Selecionar no mapa" → o painel encolhe, o toque no pasto marca ("1 pasto marcado", "✓ Marcado"); no depósito o mapa mostra só os depósitos e o toque chega ao formulário.
- Tela de ensaio, computador (1440 × 900): painel ao lado com a faixa; o clique no pasto marca o pasto e o lote continua com 1 ponto.

## Limites

- Não foi aberto com a fazenda de verdade.
- Na tela de ensaio a lista de depósitos do formulário vem vazia (o ensaio não a simula): o toque no depósito chega ao formulário, que responde "não está na lista de depósitos ativos".
- O Cadastro do Mapa em lista e o desenho antigo do cadastro continuam com a tela de seleção de sempre (não há Mapa Geral atrás).
- O site ainda não avisa sozinho que saiu versão nova: quem deixa a janela aberta precisa fechar e abrir de novo.
