# MAIKE-IPHONE-TOPO-NATIVO — no iPhone, o topo é o do sistema (D-PROD-482)

**Data:** 2026-12-08 · **Decisão:** [D-PROD-482](./DECISIONS.md) · **Migration:** nenhuma · **Servidor:** não muda ·
**Build novo do app:** precisa (código nativo)

## Pedido

O proprietário pediu a navegação do iPhone na linguagem nativa do aparelho, "e os botões também". A primeira peça foi a
barra de baixo (D-PROD-480). Esta é a segunda: o topo.

## O que foi feito

| Onde | O quê |
|---|---|
| `ios/App/App/TopoNativo.swift` | a barra de cima do sistema: título, botões e menus |
| `ios/App/App/NavegacaoNativa.swift` | a janela do app ganha a barra de cima; o plugin ganha `definirTopo` e `mostrarTopo` |
| `ios/App/App.xcodeproj/project.pbxproj` | o arquivo novo entra no projeto |
| `src/lib/nativo/topoNativoIos.js` | lê o cabeçalho da página e o descreve para o sistema; os menus; o toque |
| `src/lib/nativo/useTopoNativoIos.js` | mantém a barra do sistema igual ao cabeçalho da página |
| `src/lib/nativo/abasNativasIos.js` | as chamadas ao plugin (o único módulo que pergunta pela plataforma) |
| `src/Layout.jsx` | o cabeçalho do celular como âncora; os itens do menu do usuário e da troca de empresa |
| `src/components/offline/BotaoSincronizacao.jsx` | marca o selo e a cor do ícone para o sistema ler |
| `src/styles/maike-mobile-shell.css` | o cabeçalho da página como âncora invisível |

## Como funciona

1. A página lê o próprio cabeçalho: título, subtítulo e os botões de cada lado, na ordem em que estão.
2. Cada botão vai com o símbolo do sistema do ícone dele, o nome, se está desativado, se está salvando, o selo e a cor.
3. O sistema desenha a barra na altura do cabeçalho da página, sem fundo.
4. O toque num botão volta para a página e vira o toque no botão correspondente dela.
5. O menu do usuário e a troca de empresa abrem como menus do sistema; a escolha chama a mesma ação da página.
6. Com uma folha ou um diálogo por cima, a barra do sistema some e o cabeçalho da página reaparece por baixo.

## Reserva

Site, Android, iPad, iPhone com build sem o topo e qualquer falha de chamada continuam com o cabeçalho da página. O
pacote novo roda nos builds antigos (`nativoMinimo` não muda).

## Paridade (R14)

O título, os botões, a ordem, a trava e as ações são os mesmos nos três lugares; no iPhone quem desenha é o aparelho.
Os módulos novos não perguntam pela plataforma.

## Conferido

| O que | Como | Resultado |
|---|---|---|
| Lado da página | `tests/smoke/topoNativoIosD482.test.jsx` | 23 testes |
| Testes que já liam o cabeçalho | 32 arquivos de `tests/smoke` que citam o cabeçalho, a sincronização ou o `Layout` | passam |
| Compilação do Swift | workflow `app-ios-compila` | compilou (build para aparelho, sem assinatura, Xcode 26.6). A primeira tentativa falhou: o selo do botão só pode ser chamado na linha principal do aparelho; a classe da barra passou a rodar nela e a segunda tentativa passou |

## Limite

- Não há aparelho nem simulador aqui. O desenho e o toque quem confirma é o proprietário, com o build novo no iPhone.
- O vidro dos botões e o selo de número só aparecem no iOS 26 em diante.
- O Mapa Geral e os editores do mapa continuam com o cabeçalho da página.

## Como o proprietário confere

1. Depois do merge, iniciar o build `ios-testflight` na branch `main` e instalar pelo TestFlight.
2. Abrir uma tela de lista (por exemplo, Bebedouros): o título, o voltar, a sincronização e o usuário são os do sistema.
3. Tocar no usuário: o menu abre do botão. Tocar no nome da fazenda: a troca de empresa abre do título.
4. Abrir um registro e editar: descartar à esquerda, salvar em destaque à direita. Salvar e descartar funcionam como antes.
5. Abrir uma folha ou um diálogo: a barra do sistema some e volta ao fechar.

## Próximas peças (missões próprias)

1. Folhas e confirmações do sistema nas telas que ainda usam as da página.
2. O cabeçalho dos editores do mapa.
3. O conteúdo das listas passando por baixo das barras.
