# Auditoria: o app iOS parece um site embrulhado? (diretriz 4.2)

Somente leitura. Branch `feat/ios-cara-nativa`. Só afirmo o que vi no código; o que não deu para confirmar está marcado.

Legenda: **RESOLVIDO** · **CORRIGIR** (neste PR) · **FORA** (fora de escopo).

## 0. O que já existe (confirmado)

| Peça | Arquivo |
|---|---|
| Área do relógio / `viewport-fit=cover` só no iOS | `src/lib/nativo/areaSeguraIos.js:4` |
| Caixas do sistema (`@capacitor/dialog`) | `src/lib/nativo/dialogoNativo.js:32,54,70` |
| Vibração (`@capacitor/haptics`) | `src/lib/nativo/hapticaIos.js:2` |
| Data do sistema, abas, topo, lista, menu | `dataNativaIos.js`, `abasNativasIos.js`, `topoNativoIos.js`, `listaDoSistema.js`, `menuDoSistema.js` |
| Ponto único que liga tudo | `comportamentoNativoIos.js:27`, chamado em `src/main.jsx:44` |
| Swift: barra de baixo, topo, menu, lista | `ios/App/App/NavegacaoNativa.swift`, `TopoNativo.swift`, `MenuNativo.swift`, `ListaNativa.swift` |
| Gesto de voltar da borda | gesto da página (`src/hooks/useDeslizarParaVoltar.js`); o do WKWebView fica desligado em `ios/App/App/SceneDelegate.swift` (`allowsBackForwardNavigationGestures = false`, D-PROD-524) |
| PrivacyInfo | `ios/App/App/PrivacyInfo.xcprivacy` |
| Viewport `user-scalable=no` | `index.html:11` |
| `overscroll-behavior:none` e `user-select:none` (botões, `[role=button]`, `a`) | `src/Layout.jsx:772-773` |
| Offline com SQLite | `src/lib/offline`, `src/components/offline`, `src/services/dadosOfflineService.js` |

**Achado importante:** o seletor `html.plataforma-ios` **não existe** em `src/` (busca por `plataforma-ios` sem resultado, nem classe em JS nem regra em CSS). O PR precisa criar a classe (sugestão: em `ligarComportamentoNativoIos`, que já só roda no iOS) antes de usar CSS com esse escopo. Hoje `src/lib/nativo/` não adiciona nenhuma classe no `<html>`.

## 1. Bounce / overscroll e pull-to-refresh

| Verificação | Resultado |
|---|---|
| Alvo mínimo | iOS 16 (D-PROD-584: o modo 3D do Mapa Geral pede iOS 16): `IPHONEOS_DEPLOYMENT_TARGET = 16.0` em `ios/App/App.xcodeproj/project.pbxproj`; o pacote do Capacitor (`ios/App/CapApp-SPM/Package.swift`, gerado) segue `.iOS(.v15)` |
| `overscroll-behavior:none` | `Layout.jsx:772`. Só vale no iOS 16+; no iOS 15 o bounce do WKWebView continua |
| `scrollView.bounces = false` no Swift | **Não existe** (busca por `bounces` em `ios/App/App/*.swift` sem resultado) |
| Config `ios.*` | `capacitor.config.json` não tem bloco `ios` (só `server.iosScheme`) |
| Raiz da tela | `Layout.jsx:769` já é `overflow-hidden` com altura fixa, então o bounce da raiz é pouco visível; listas internas usam `overscroll-behavior: contain` em vários CSS (ex.: `mk-detalhes-lote.css:254`, `mapa-geral.css:193`) |
| Pull-to-refresh | Não encontrei componente próprio (busca por `pull-to-refresh`/`PullToRefresh` sem resultado). Não conferi o uso de "puxar" em 5 arquivos que casaram a palavra solta |

Classificação: overscroll no iOS 16+ **RESOLVIDO** (`Layout.jsx:772`). Bounce no iOS 15 **FORA** (exige Swift). Pull-to-refresh: **FORA**, é ausência desejada (o app sincroniza por gatilhos, `gatilhosDeSincronizacao.js`).

## 2. Zoom por pinça e duplo toque

| Verificação | Resultado |
|---|---|
| `user-scalable=no, maximum-scale=1` | `index.html:11`. Pelo enunciado, o iOS ignora isso desde o iOS 10; não testei em aparelho |
| `touch-action: manipulation` | Só em pontos soltos: `ds-lista-celular.css:48,237`, `ds-botoes-celular.css:50`, `maike-mobile-shell.css:3289`, `SelecaoDepositoMapa.jsx:296`. **Não há regra global** em `html`/`body` |
| `font-size >= 16px` nos campos | `src/index.css:273-280`: `input, textarea, select, button[role=combobox]` com `16px !important`, **mas só dentro de `@media (max-width: 768px)`**. iPhone em paisagem largo (acima de 768px) e iPad ficam sem a regra |
| Mapa precisa de pinça | O mapa do site/app já define o próprio gesto (`mapaGoogleWeb.js:108`, `touch-action: none`); no iOS o mapa é nativo |

Classificação: **CORRIGIR**: regra global `touch-action: manipulation` (mata o duplo toque; a pinça fica). Em `html.plataforma-ios` ou global em `src/index.css`. **CORRIGIR**: tirar o `max-width: 768px` da regra dos 16px, ou repeti-la em `html.plataforma-ios`. Pinça global (`pan-x pan-y`) **FORA** por ora: quebraria o gesto de pinça de áreas que dependem dela (mapa, fotos); precisa de lista de exceções e teste em aparelho.

## 3. Seleção, menu de cópia, realce, toque longo, arrastar

| Item | Resultado |
|---|---|
| `user-select:none` | Só `button, [role=button], a` (`Layout.jsx:773`). Rótulos, títulos, cartões, listas continuam selecionáveis (toque longo abre lupa/copiar) |
| `-webkit-touch-callout` | **Não existe** em `src/` |
| `-webkit-tap-highlight-color` | Só em regras pontuais: `cadastro-base1.css:1591`, `ds-navegacao.css:385`, `mk-detalhes-lote.css:204`, `base1-iphone-d503.css:57,136`, `mk-detalhes-pasto.css:76`, `ds-lista-celular.css:47,236`, `mapa-geral.css:56,108,578`, `lancamento-lote.css:148`. Sem regra global |
| Prévia de link (toque longo) | `capacitor.config.json` não define `ios.allowsLinkPreview`; o Capacitor lê esse campo (`CAPBridgeViewController.swift:303`, no `node_modules`) e o padrão vale |
| Arrastar imagem | `-webkit-user-drag:none` só em `mapaGoogleWeb.js:110` e `camadaDeImagens.js:75`. Sem regra global para `img` |

Classificação: **CORRIGIR** em `html.plataforma-ios`: `-webkit-touch-callout:none`, `-webkit-tap-highlight-color:transparent` global, `user-select:none` no corpo com exceção para `input, textarea, select, [contenteditable]` e um marcador `data-selecionavel` onde copiar faz sentido (e-mail de suporte, números de documento); `img { -webkit-user-drag:none }`. **CORRIGIR** (1 linha): `"ios": { "allowsLinkPreview": false }` em `capacitor.config.json`. Atenção R14: é só coisa do aparelho, sem mudar tela nem regra de negócio.

## 4. Links externos

O `WebViewDelegationHandler.swift` do Capacitor 8.6.2 (`node_modules/@capacitor/ios/...`, linhas 107-121 e 324-327) **não navega o próprio WebView** para fora do app: navegação de topo para endereço que não é do app (`http`, `mailto:`, `tel:`) vai para `UIApplication.shared.open` (o Safari ou o app do sistema) e é cancelada; `window.open`/`target=_blank` cai em `createWebViewWith`, que faz o mesmo. Ou seja: hoje o usuário **sai do app para o Safari**. Isso corrige a premissa do pedido ("navegariam o próprio WebView"), mas o efeito continua ruim para a 4.2.

| Arquivo:linha | O que é | Hoje | Conclusão |
|---|---|---|---|
| `src/components/common/RegistroAnexosDialog.jsx:160` | `<a href={anexo.file_url} target="_blank">` (anexo do usuário) | Safari | **CORRIGIR**: `Browser.open` (confirmar se `file_url` é sempre `https`) |
| `src/lib/maplibre/basemap.js:21` | atribuição do mapa (links dos fornecedores), HTML em string | Safari | **CORRIGIR**: pega o clique por delegação |
| `src/lib/maplibre/sateliteGuardado.js:192` | atribuição (links dos fornecedores), HTML em string | Safari | idem |
| `src/pages/legais/Privacidade.jsx:117` | `href="https://www.makgestao.com"` | Safari | **CORRIGIR** |
| `src/pages/legais/Suporte.jsx:22` | `href={SITE_OFICIAL}` | Safari | **CORRIGIR** |
| `src/pages/legais/PaginaLegal.jsx:132` | `mailto:` com `EMAIL_SUPORTE` | app Mail | **RESOLVIDO** pelo sistema; **não** mandar para o navegador interno (só abre `http/https`) |
| `src/components/assistente/AssistenteFlutuante.jsx:55` | `window.location.assign(url)` para URL interna (fallback sem roteador) | segue no app | **FORA** (IA desligada no iPhone, `assistenteLigado.js`) |
| `window.open`, `tel:` | nenhuma ocorrência em `src/` | | nada a fazer |

Plano: `@capacitor/browser` (oficial, abre `SFSafariViewController`), só no iOS. Um único ouvinte de clique em fase de captura (mesmo padrão de `hapticaIos.js:20-34`) em um módulo novo `src/lib/nativo/linksExternosIos.js`: para `a[href]` com `http(s)` fora da origem do app, `preventDefault` + `Browser.open({ url })`; `mailto:` e `tel:` ficam com o sistema. Liga em `comportamentoNativoIos.js:27`. Como o link continua no HTML, o site e o Android não mudam (R14). O módulo novo pergunta por `ehIos()`, então precisa entrar em `config/paridade-app-site.json` com motivo (ex.: "D-PROD-xxx: links externos abrem no navegador interno do sistema no iPhone").

**Estado do repositório:** durante esta leitura, `package.json` e `package-lock.json` apareceram modificados na árvore de trabalho com `@capacitor/browser 8.0.5` (não fui eu: só li arquivos; no começo a árvore estava limpa). Também falta o pacote em `ios/App/CapApp-SPM/Package.swift`, que o `cap sync` regera. Registro aqui para não se perder.

## 5. `alert` / `confirm` / `prompt`

**RESOLVIDO.** Chamadas diretas só em `src/lib/nativo/dialogoNativo.js:43` (`confirm`), `:60` (`alert`) e `:83` (`prompt`), todas como alternativa quando o plugin não existe (navegador). `src/lib/maikeConfirmar.js` **não** chama `window.*`: delega a `confirmarNativo` (`:32`), e o resto da menção é comentário. Nenhum outro arquivo de `src/` casou (busca por `window.(alert|confirm|prompt)` e por chamada solta, sem testes).

## 6. Barras de rolagem, offline, tela branca

| Item | Resultado | Classificação |
|---|---|---|
| Barras visíveis | `src/index.css:249-271` desenha barra de 12px (`::-webkit-scrollbar`) e `scrollbar-gutter: stable` (`:241-247`). No WKWebView do iPhone a barra do sistema é fina e some; a regra de 12px pode aparecer em listas internas. Escondida só pontualmente (`base1-design.css:27-28,259-260`, `LegacyTabs.jsx:21`, `CadastroListaChrome.jsx:811`) | **CORRIGIR** em `html.plataforma-ios`: `::-webkit-scrollbar{display:none}` |
| Primeira abertura sem internet | O pacote da página vem dentro do app (`webDir: dist`). O login precisa de rede; há veredito offline para sessão já guardada (`AuthContext.jsx:186-195`). Primeira carga dos dados: `dadosOfflineService.js` (só no app). Não vi mensagem dedicada de "sem internet" em `NativeLoginForm.jsx` (só `erro` do servidor, `:74`) | **FORA** (precisa de desenho e texto aprovados; não é só iOS) |
| `public/offline.html` e `sw.js` | Só no site: `src/main.jsx:48` não registra o service worker no app | RESOLVIDO (site) |
| Fontes de rede | `index.html:12-17` carrega Inter e DM Sans por `<link>` externo (rede). Sem rede, cai na pilha `ds-tokens.css:66` (`system-ui, -apple-system`). Não há `@font-face` nem pacote local de fonte (`@fontsource` ausente em `package.json`) | **CORRIGIR**: empacotar as fontes (arquivos locais) para app e site, ou só no app. Também envia endereço do aparelho ao servidor de fontes: confirmar com o `PrivacyInfo` |
| Tela branca ao abrir | `LaunchScreen.storyboard`: imagem `Splash` (1366x1366, `scaleAspectFill`) sobre fundo `systemBackgroundColor` branco, aparência fixa `light`. Os três `splash-2732x2732*.png` têm o mesmo tamanho (136854 bytes), então não há variante escura. Antes do React montar, o `<html>` não tem cor de fundo: `index.html` define só o tema (`data-tema`), e `src/index.css:63` e `:100` usam `#242424` / `#1a1a1a` só em seletores específicos | **CORRIGIR**: cor de fundo no `<html>` desde o `index.html` conforme `data-tema` (claro/escuro); `backgroundColor` do WKWebView em Swift fica **FORA** |

## 7. Status bar, teclado, tátil

| Item | Resultado |
|---|---|
| Status bar | Sem `@capacitor/status-bar` em `package.json`. `Info.plist:67` tem `UIViewControllerBasedStatusBarAppearance`; `NavegacaoNativa.swift` delega o estilo à `ponte`. A cor do tema (`<meta theme-color>` fixo `#0f9d58`, `index.html:7`) não segue claro/escuro. **FORA**: depende de Swift/plugin |
| Teclado | `src/lib/tecladoFormulario.js`: `inputmode=decimal`, `enterkeyhint` próximo/ok, Enter vai ao próximo campo. Altura da tela: `src/lib/app/alturaDaTela.js:54` (`visualViewport` resize → `--mk-dvh`) e `telaPresa.js:96`. **RESOLVIDO**. Não vi o campo focado rolar para dentro da área visível por regra própria: `scrollIntoView` ao focar em `Base1PanelTabs.jsx:146` é só das abas. **FORA** (testar em aparelho) |
| Tátil hoje | `hapticaIos.js:20-34`: toque em botão cujo texto/`aria-label` **começa** com Salvar, Excluir, Apagar ou Remover → leve; `switch`/`checkbox` → seleção. Exportados mas **sem uso** em `src/`: `hapticaSucesso` (`:16`), `hapticaSelecao` fora do ouvinte |
| Tátil que falta | Sucesso depois que o servidor/fila confirma o salvamento (hoje a vibração é no toque, mesmo se falhar); erro (`NotificationType.Error` não é usado); trocar de aba da barra de baixo; pedir confirmação de exclusão; botões "Confirmar"/"Concluir"/"Enviar" (o regex `ACAO` não cobre). **CORRIGIR** (pequeno): ampliar o regex e chamar `hapticaSucesso` onde o toast de sucesso aparece. Nenhum lançamento pecuário é tocado: só o ouvinte global |

## 8. Voltar e títulos

| Item | Resultado |
|---|---|
| Swipe da borda | **RESOLVIDO**: `SceneDelegate.swift:21-27` (religado em `capacitorViewDidAppear`) |
| Botão voltar | `src/lib/app/botaoVoltar.js:173` usa `App.addListener('backButton')` (Android); no iOS não existe botão físico. Páginas legais: `PaginaLegal.jsx:37` usa `navigate(-1)` quando há histórico |
| Efeito colateral | O swipe navega o histórico do roteador. Em tela com folha/diálogo aberto, o gesto pode sair da tela em vez de fechar a folha. Não verifiquei. **FORA** (testar em aparelho) |
| `document.title` | **Não há** nenhum `document.title =` nem `<title>`/Helmet nas telas (`src/`); fica `MAK Gestão` do `index.html:15`. No iOS o título não aparece na UI, mas no site/Android o histórico e a aba mostram sempre o mesmo texto. **FORA** (não é da 4.2; pertence à paridade e acessibilidade do site) |

## 9. Formulários longos: seções recolhíveis (sem lançamentos pecuários)

Contexto: no celular, `Base1PanelTabs` (modo `empilhado`) já mostra cada aba como cartão com título (`<h3 class="b1-secao__titulo">`, `Base1PanelTabs.jsx:286-310`). **Nenhuma seção é recolhível** (sem `aria-expanded`/`recolh` no arquivo). Ou seja, os títulos de grupo já existem; falta o recolher. O mesmo componente também serve `FormularioLote` (`lotes/FormularioLote.jsx:700`), que é pecuário: a mudança precisa ser opt-in (prop) para não tocá-lo.

| # | Formulário | Linhas | Grupos | Títulos de grupo já existem? |
|---|---|---|---|---|
| 1 | `src/components/patrimonio/FormularioBem.jsx` (bem patrimonial) | 642 | 4 a 5 (`:312-317`: Identificação, Propriedade e responsáveis, Características, Operação (condicional), Aquisição e depreciação) | Sim, via `Base1PanelTabs` |
| 2 | `src/components/gestao/FormularioParceiro.jsx` (parceiro) | 303 | 5 a 7 (`:149-156`: Identificação, Papéis, Funcionário (condicional), Contato, Endereço, Observações, Situação (só ao editar)) | Sim |
| 3 | `src/components/produtos/FormularioProduto.jsx` (produto) | 653 | 3 (`:292-294`: Principal, Estoque, Conversão de unidades); a aba Principal é a mais longa | Sim, mas Principal mistura vários assuntos sem subtítulo |

Alternativas: `FormularioEmpresa.jsx` (3 grupos: Documentos, Contato e endereço, Observações e logotipo, `:57-59`; configuração, não lançamento) e `FormularioLancamento.jsx` (financeiro, 6 etapas numeradas, `:386-391`; é passo a passo, não se presta a recolher). Excluídos por serem lançamentos pecuários: `FormularioLote`, suplementação, manejo, movimentação, pesagem, `FormularioTarefaMapa`.

Atenção R14: recolher seções não pode existir só no iPhone. Se a decisão for fazê-lo, vale igual no app, site no computador e site no celular (no computador as abas continuam), sem entrada em `paridade-app-site.json`.

## O que poderia migrar depois para os adaptadores do Design System G4

PR #611 (`src/lib/designSystem/adaptadores.js` e `interacoesAdaptativas.js`). Não li esse PR; a lista abaixo é pela natureza do código atual.

| Candidato | Origem |
|---|---|
| Classe `plataforma-ios` no `<html>` e as regras de CSS com esse escopo (callout, tap highlight, `user-select`, barra de rolagem, `touch-action`) | novo, aqui |
| Ouvinte de links externos (`Browser.open`) | novo `linksExternosIos.js` |
| Ouvinte de vibração por texto de botão | `hapticaIos.js:20-34` |
| Pergunta "estou no iPhone" | `escolhaNativaIos.js` (`ehIos`) |
| Chave do sistema (`chaveDoSistemaDisponivel`) | `comportamentoNativoIos.js:21` |
| Data nativa, caixas do sistema | `dataNativaIos.js`, `dialogoNativo.js` |
| Seções recolhíveis (se virar componente) | `Base1PanelTabs.jsx` modo `empilhado` |

Efeito colateral a lembrar: ao migrar, os arquivos que saírem de `src/lib/nativo/` deixam de precisar de linha em `config/paridade-app-site.json`; o gate `gate:paridade-app-site` precisa acompanhar.

## Fora de escopo e por quê

| Item | Motivo |
|---|---|
| Bounce no iOS 15 | Exige `scrollView.bounces = false` em Swift (`SceneDelegate.swift`/`CasaViewController`); CSS só vale no iOS 16+ (`Package.swift:8`) |
| Cor de fundo do WKWebView e da status bar por tema | Swift/plugin, e o `LaunchScreen` só tem uma variante clara |
| Splash escuro | Exige novo recurso de imagem |
| Pinça global bloqueada | Quebraria mapa e fotos; precisa de lista de exceções e teste em aparelho |
| Mensagem e tela de "sem internet" no login/primeira carga | Desenho e texto novos; vale para app e site (R14) |
| Folhas de ação e botões de visual iOS | Retirados do produto por decisão D-PROD-495 / D-PROD-461 |
| IA no iPhone | Desligada por decisão do dono (`assistenteLigado.js`), então `AssistenteFlutuante.jsx:55` não importa |
| Pull-to-refresh | A sincronização é por gatilhos, não por gesto |
| `document.title` por tela | Não afeta a 4.2; é melhoria do site |
| Lançamentos pecuários (suplementação, manejo, movimentação, pesagem) | Excluídos do item 9 por instrução |
| Medição em aparelho real (zoom, gesto de voltar com folha aberta, teclado cobrindo campo) | Esta auditoria só leu o código |

## Resumo do que entra neste PR

1. Classe `plataforma-ios` no `<html>` (JS) + CSS: touch-callout, tap highlight, user-select com exceções, barra de rolagem, `img` sem arrastar, `touch-action: manipulation`, 16px nos campos sem o limite de 768px.
2. `capacitor.config.json`: `ios.allowsLinkPreview: false`.
3. `@capacitor/browser` + `linksExternosIos.js` + registro em `comportamentoNativoIos.js` + linha em `config/paridade-app-site.json` com motivo.
4. Háptica: regex mais ampla e sucesso/erro reais.
5. Fundo do `<html>` desde o `index.html`; fontes locais.
6. Seções recolhíveis (item 9) só se o dono decidir; opt-in; fora do `FormularioLote`.
