# MAIKE-IPHONE-BARRA-NATIVA — no iPhone, a barra de baixo é a do sistema (D-PROD-480)

**Data:** 2026-12-08 · **Decisão:** [D-PROD-480](./DECISIONS.md) · **Migration:** nenhuma · **Servidor:** não muda ·
**Build novo do app:** precisa (código nativo)

## Pedido

O proprietário, depois de três tentativas de imitar o vidro do iPhone com efeitos de página, todas desfeitas pela
D-PROD-479: "não está igual os aplicativos padrões". Pediu a navegação na linguagem nativa do aparelho, com o build
do app fazendo o resto: "escreva tudo em linguagem swift".

## O caminho

- A **camada de navegação** do iPhone passa a ser nativa, peça por peça: barra de baixo (esta missão), depois o topo
  com os botões e os menus, as folhas e as confirmações.
- O **conteúdo** das telas (mapa, listas, formulários) continua o mesmo, igual no Android e no site.
- Reescrever as telas na linguagem do aparelho fica fora: seria refazer o sistema e manter dois.

## O que foi feito

| Onde | O quê |
|---|---|
| `ios/App/App/NavegacaoNativa.swift` | a janela do app (página + barra de abas do sistema por cima) e o plugin `NavegacaoNativa` |
| `ios/App/App/SceneDelegate.swift` | a raiz da janela passa a ser essa janela; o gesto de voltar continua na página |
| `ios/App/App.xcodeproj/project.pbxproj` | o arquivo novo entra no projeto |
| `src/lib/nativo/abasNativasIos.js` | as chamadas à barra do sistema, a âncora e os símbolos das abas |
| `src/lib/nativo/useAbasNativasIos.js` | mantém a barra do sistema igual à da página |
| `src/Layout.jsx` | manda as abas, a ativa e o tema; o toque na barra do sistema faz o mesmo que o toque na barra da página |
| `src/styles/maike-mobile-shell.css` | a barra da página como âncora invisível |
| `config/paridade-app-site.json` | o módulo que pergunta pela plataforma, com o motivo |
| `.github/workflows/app-ios-compila.yml` | compila o app do iPhone sem assinar, numa PR que mexe em `ios/**` |

## Como funciona

1. A página envia a lista de abas (as de `FIXED_MOBILE_NAV_ITEMS`), a ativa, a cor (`--ds-acento-texto`) e o tema.
2. A barra do sistema nasce escondida. Ela aparece quando a barra da página apareceria: a barra da página fica no
   lugar, invisível, como âncora. Com registro aberto, tela larga, folha ou diálogo por cima, a do sistema some.
3. O toque numa aba volta para a página (`abaTocada`). A página navega, abre "Módulos" ou avisa "Tela bloqueada",
   como no toque da barra dela. Depois a marca da barra volta a seguir a página.
4. Com um menu ou uma lista travando a página, o primeiro toque só fecha essa janela, como acontece na página.

## Reserva

Site, Android, iPad, iPhone com build antigo e qualquer falha de chamada continuam com a barra da página. O pacote
novo roda nos builds antigos (`nativoMinimo` não muda).

## Paridade (R14)

As abas, a ordem, a trava e os destinos são os mesmos nos três lugares; no iPhone quem desenha é o aparelho, como na
D-PROD-461. Só `src/lib/nativo/abasNativasIos.js` pergunta pela plataforma.

## Conferido

| O que | Como | Resultado |
|---|---|---|
| Chamadas à ponte nativa | lidas no código-fonte da ponte instalada (`registerPluginInstance`, `capacitorDidLoad`, `CAPPluginMethod`, `notifyListeners`, `getArray`) | batem |
| Plugins que usam a página | o mapa e a atualização automática chegam à página pela ponte, não pela raiz da janela | não mudam |
| Lado da página | `tests/smoke/abasNativasIosD480.test.jsx` | 17 testes |
| Compilação do Swift | workflow `app-ios-compila` na PR | compilou (build para aparelho, sem assinatura, Xcode 26.6) |

## Limite

- Não há aparelho nem simulador aqui. O desenho, a lente entre as abas e o toque quem confirma é o proprietário, com
  o build novo no iPhone.
- O vidro novo da barra só aparece no iOS 26 em diante; em iPhone mais antigo aparece a barra anterior do sistema.
- O conteúdo das listas ainda não passa por baixo da barra; no Mapa Geral o mapa já passa.

## Como o proprietário confere

1. Depois do merge, iniciar o build `ios-testflight` na branch `main`.
2. Instalar o build novo pelo TestFlight e abrir o app.
3. A barra de baixo deve ser a do sistema: uma cápsula de vidro solta das bordas, com a lente deslizando entre as
   abas.
4. Tocar em cada aba, abrir "Módulos", abrir um registro (a barra some) e voltar (a barra volta).

## Próximas peças (missões próprias)

1. O topo: título e botões do sistema, com os menus abrindo do botão.
2. Folhas e confirmações do sistema nas telas que ainda usam as da página.
3. O conteúdo das listas passando por baixo das barras.
