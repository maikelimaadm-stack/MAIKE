# MAIKE-BASE1-LISTAS-PELA-METADE — as listas abrem pela metade (D-PROD-501)

**Data:** 2026-12-09 · **Decisão:** D-PROD-501 (troca a D-PROD-494, item 1, e a D-PROD-495, itens 5, 7, 9 e 11)

## Pedido

O proprietário, com o build 1.0 (19), sobre o motor Base1: "todas as listagens algumas abre inteiras o certo é abrir só metade aí se eu quiser subir eu subo". Começar pelo Base1 e não mexer no mapa.

## Causa

- Na página, as folhas de lista abriam com `initialLarge` (altura grande), por decisão da D-PROD-494/495.
- No iPhone, a lista do sistema abria inteira sempre que tinha pesquisa, e o pedido mandava a pesquisa sempre ligada justamente para isso.

## O que muda

| Onde | Antes | Agora |
|---|---|---|
| Listas de opções da página (`B1Select`, `MgSelect`, `B1MultiSelecao`, `AutocompleteGenerico`, `SeletorPaginadoGestao`, `EscolhaPasto`) | inteira | pela metade |
| Filtros (`FiltrosRapidos`, `FiltroPorCampo`, `CadastroColunaFiltro`) | inteira | pela metade |
| Colunas, cartões, anexos, trocar empresa | inteira | pela metade |
| Lista do sistema no iPhone, curta | inteira | pela metade (atualização automática) |
| Lista do sistema no iPhone, com pesquisa | inteira | pela metade; tocar na pesquisa sobe inteira (próximo build) |
| Cadastro rápido, folhas do mapa | inteira | inteira (sem mudança) |
| Folhas de menu | pela altura da lista | sem mudança |

Puxar para cima continua levando à altura inteira; focar um campo de digitar também (o teclado cobriria a metade).

## Como chega ao iPhone

- Página: atualização automática, sem build.
- `ios/App/App/ListaNativa.swift`: detentes `[.medium(), .large()]`, abre no médio, e `willPresentSearchController` leva ao grande. Entra no próximo build.

## Conferido

- `npx vitest run tests/smoke`: 504 arquivos, 5.906 testes passando.
- Na tela de 393×852 (Produtos, filtro "Situação"): a folha abre pela metade.
- `npm run verify:all`.

## Limite

- A parte nativa não foi compilada aqui: só no Codemagic, no próximo build.
- O mapa fica para depois, a pedido do proprietário.

## Próximas

Chaves sim/não, campo de pesquisa, filtros e botões no modelo do iPhone; a faixa do usuário que aparece ora embaixo, ora em cima.
