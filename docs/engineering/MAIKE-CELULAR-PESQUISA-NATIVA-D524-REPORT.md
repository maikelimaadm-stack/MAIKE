# MAIKE-CELULAR-PESQUISA-NATIVA — pesquisa e filtros em folha, topo, menu, voltar e tabela (D-PROD-524)

**Data:** 2026-12-11 · **Decisão:** D-PROD-524 · **Build novo do app:** sim, para o iPhone

## Pedido

Depois da D-PROD-523, o proprietário mandou dois prints e pediu:

- a lupa abrindo como Configurar colunas, no padrão da plataforma (no iPhone, o do sistema), e o mesmo para os filtros;
- tirar a linha branca do topo do site;
- sincronização e offline sempre ao lado do usuário;
- o menu abrindo com o cabeçalho em todas as telas, inclusive o Mapa;
- consertar o voltar arrastando;
- a tabela do celular não escorregar para o lado ao rolar para baixo;
- o botão de visualização trocando direto (Lista → Tabela → Registro), sem abrir lista.

O visual dos cartões ficou para outra tarefa.

## O que mudou

| Onde | Antes (D-PROD-523) | Agora |
|---|---|---|
| Lupa (site e Android) | "Buscar… / Cancelar" no topo | folha "Pesquisar" (`FolhaDePesquisa`, a mesma `MobileSheet` de Configurar colunas), ✓ aplica, ✕ descarta |
| Lupa (iPhone) | a mesma barra da página | lista do sistema com busca (`ListaNativa`), aberta com o texto e o teclado; "Filtrar" aplica |
| Pesquisa aplicada | só o texto na barra | lupa marcada e "Limpar pesquisa" no ⚡ |
| Filtro (site e Android) | lista presa ao botão | folha do filtro |
| Filtro (iPhone) | menu do sistema preso ao botão | lista do sistema: "Todos", os valores com ✓ e "Mais opções" |
| Topo do celular | cartão com borda, fundo e desfoque (a faixa clara no site) | sem cartão, como a barra do iPhone |
| Sincronização e conta | a conta descia para outra linha | mesma linha (seletor `[data-testid="botao-da-conta"]`) |
| Mapa | sem cabeçalho | cabeçalho e menu como nas outras telas |
| Voltar arrastando (iPhone) | o gesto do WKWebView e o da página juntos voltavam duas vezes | só o da página; não começa dentro da tabela rolada para o lado |
| Tabela do celular | arrasto torto levava para o lado | o primeiro movimento decide o eixo (`useTravaDeEixo`) |
| Botão de visualização | abria "Ver como" | cada toque troca: Lista → Tabela → Registro |

## Arquivos

- Página: `CadastroListaChrome.jsx`, `FolhaDePesquisa.jsx` (novo), `FiltrosRapidos.jsx`, `Base1Grid.jsx`, `Layout.jsx`, `useDeslizarParaVoltar.js`, `useTravaDeEixo.js` (novo), `listaDoSistema.js`, CSS (`ds-vidro.css`, `base1-design.css`, `ds-celular-d521.css`, `cadastro-base1.css`, `mapa-geral.css`).
- iPhone: `ListaNativa.swift` (`termo`, `focar`), `NavegacaoNativa.swift`, `SceneDelegate.swift` (`allowsBackForwardNavigationGestures = false`).

## Build

- **iPhone:** precisa de build novo para a lista do sistema abrir com o texto e o teclado e para desligar o voltar do sistema. Sem o build novo, a pesquisa já abre na lista do sistema (sem o texto anterior) e o voltar duplo continua.
- **Android e site:** chegam pela atualização automática.

## Testes

- Novos: `pesquisaEVisualizacaoD524.test.jsx`, `tabelaEVoltarD524.test.jsx`.
- Atualizados: `filtrosPopupIphoneD508`, `janelasDoCelularD495`, `lupaNoTopoD507`, `listaModeloIphoneD491`, `botoesIguaisRegistroD447`, `designSystemVidroD462`, `areaSeguraEmbaixoD466`, `mapaV2Visualizacao`, `fixtures/cabecalhoDoCelular.jsx`.
