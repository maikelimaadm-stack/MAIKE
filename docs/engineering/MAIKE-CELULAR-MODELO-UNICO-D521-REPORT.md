# MAIKE-CELULAR-MODELO-UNICO — o mesmo modelo visual na web, no Android e no iPhone (D-PROD-521)

**Data:** 2026-12-11 · **Branch:** `feat/celular-barra-de-baixo-modelo-unico` · **Build novo do app:** não precisa

## Pedido

O proprietário pediu o mesmo modelo visual da web no app Android e no iPhone (no iPhone, com componentes do sistema),
no modelo do app de referência: tirar a lupa e o ⚡ do topo, a pesquisa ao lado do filtro abrindo embaixo, a troca de
visualização, as aberturas de usuário e configurações. Depois pediu a revisão do iOS do início ao fim (os toggles não
apareciam) e a regra "tudo que mexer vale no iOS" na documentação.

## O que estava misturado

| Peça | Web e Android | iPhone (antes) |
|---|---|---|
| Lupa e ⚡ | No topo | No topo do sistema (D-PROD-507/491) |
| ⚡ e conta | Folha da página | Pop-up do sistema (D-PROD-506) |
| Barra de baixo | Reta, de ponta a ponta | Cápsula do sistema |
| Chave liga/desliga | Botão da página (desenho do sistema) | Controle do motor da página, que podia sumir ou mudar de tamanho (D-PROD-486) |

## O que mudou

- **Topo do celular:** voltar, título, sincronização e conta. Sem lupa e sem ⚡.
- **Linha do filtro da lista:** à direita, lupa, troca lista ↔ cartões e ⚡ (botões de 44, sem fundo).
- **Pesquisa:** abre embaixo, numa cápsula acima do teclado, com o ✕ redondo; o ✕ limpa e fecha. Com pesquisa aplicada a
  barra fica à vista e a lupa marcada.
- **Folhas:** título à esquerda e "Concluído" à direita, no lugar do ✕. A folha da conta tem a pesquisa no topo
  (acento ignorado; "Nada encontrado." quando não acha). No iPhone a conta e o ⚡ abrem a mesma folha.
- **Barra de baixo:** cápsula flutuante na web e no Android; no iPhone continua a do sistema.
- **Chave liga/desliga no iPhone:** volta a ser a da página, a mesma da web.
- **Documentação:** regra R15 na `CLAUDE.md` e seção em `APP-ANDROID-IOS.md`.

## Arquivos

- `src/Layout.jsx`, `src/components/cadastro/base1/CadastroListaChrome.jsx`, `src/components/common/MenuDaTela.jsx`,
  `src/components/common/FolhaDeMenu.jsx`, `src/components/common/MobileSheet.jsx`, `src/lib/nativo/comportamentoNativoIos.js`.
- Novos: `src/hooks/useAlturaDoTeclado.js`, `src/styles/ds-celular-d521.css` (só tokens do Design System).
- Testes atualizados: `lupaNoTopoD507`, `listaModeloIphoneD491`, `botoesIguaisRegistroD447`, `topoNativoIosD482`,
  `contaDoCelularD495` (com a pesquisa e o "Concluído" da conta), `janelasDoCelularD495`, `chaveDoSistemaD486`.

## Revisão do iOS (o que mais foi achado)

- O código nativo do topo só desenha botões, e só com ícone: um botão sem `data-topo-simbolo` vira um círculo genérico.
  Hoje todos os botões do topo têm o símbolo; a regra R15 pede isso dos novos.
- O selo com número da sincronização só aparece no topo do iPhone no iOS 26 ou mais novo. Corrigir pede código nativo e
  build novo no TestFlight; fica para o próximo build.
- O app aplica a atualização da página na abertura seguinte à que baixou. Quem abriu uma vez só ainda vê a versão anterior.

## Verificação

Ver a seção de verificação do PR: lint, tipos, gates e testes de fumaça.
