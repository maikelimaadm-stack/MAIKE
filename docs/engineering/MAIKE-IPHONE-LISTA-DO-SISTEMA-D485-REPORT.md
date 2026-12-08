# MAIKE-IPHONE-LISTA-DO-SISTEMA — no iPhone, a lista de opções é a do sistema (D-PROD-485)

**Data:** 2026-12-08 · **Decisão:** [D-PROD-485](./DECISIONS.md) · **Migration:** nenhuma · **Servidor:** não muda ·
**Build novo do app:** precisa (código nativo)

## Pedido

O proprietário pediu para terminar, tela por tela, os botões, os filtros, as aberturas e as listas de opções, os menus e
os toggles no iPhone. O levantamento está na D-PROD-484. Esta é a segunda entrega: as listas de opções e os menus.

## O que esta missão entrega

| Peça | Antes | Agora, no iPhone com o build novo |
|---|---|---|
| Lista com pesquisa (mais de 8 opções) | folha da página | folha do sistema, com a pesquisa e a marca do sistema |
| Lista com opção desativada | folha da página | folha do sistema; a opção aparece apagada e não responde |
| Marcar vários (`B1MultiSelecao`) | janela da página | folha do sistema; cada toque grava; o OK fecha |
| Escolha do motor de formulários (`AutocompleteGenerico`) | folha da página | folha do sistema, com o "Novo" no topo |
| Lista que vem do servidor (`SeletorPaginadoGestao`) | folha da página | folha do sistema; a pesquisa e as páginas vêm do servidor |
| Menus de ações (`SelecaoAreasMapa`, `LegacyRecordToolbar`) | menu da página | menu do sistema, com as mesmas ações |
| Lista curta, escolha única, sem pesquisa | folha de ações do sistema | igual (D-PROD-461) |

## Arquivos

| Arquivo | O que mudou |
|---|---|
| `ios/App/App/ListaNativa.swift` | novo: a folha do sistema com a lista (pesquisa, marca, vários, grupos, lista do servidor) |
| `ios/App/App/NavegacaoNativa.swift` | métodos `recursos`, `abrirLista`, `atualizarLista`, `fecharLista`; o tema vale para a folha |
| `ios/App/App.xcodeproj/project.pbxproj` | o arquivo novo entra no projeto |
| `src/lib/nativo/listaDoSistema.js` | novo: `useListaDoSistema`, `descreverLista`, `textoDoNo` |
| `src/lib/nativo/abasNativasIos.js` | as chamadas da lista; a pergunta ao app (`conferirRecursosNativos`); plugin registrado no primeiro uso |
| `src/lib/nativo/comportamentoNativoIos.js` | faz a pergunta ao abrir o app |
| `src/components/cadastro/base1/B1Select.jsx`, `MgSelect.jsx`, `B1MultiSelecao.jsx` | ligados |
| `src/components/financeiro/AutocompleteGenerico.jsx` | ligado, com o "Novo" |
| `src/components/financeiroGestao/SeletorPaginadoGestao.jsx` | ligado como lista do servidor |
| `src/components/mapa/SelecaoAreasMapa.jsx`, `src/components/lotes/LegacyRecordToolbar.jsx` | menus de ações pelo sistema |
| `config/paridade-app-site.json` | o motivo do arquivo já liberado cita o topo e a lista |
| `tests/smoke/listaDoSistemaD485.test.jsx` | 14 testes |

## Como funciona

1. Ao abrir, a página pergunta ao app instalado o que ele sabe fazer (`recursos`). O app de antes desta missão não
   responde: aí vale a folha da página.
2. O seletor abre. `useListaDoSistema` manda o título, as opções, o que está marcado e se há pesquisa.
3. O sistema desenha a folha. A lista curta abre pela metade da tela; a lista com pesquisa abre inteira.
4. A escolha volta para o mesmo código do seletor. Cancelar e puxar a folha para baixo só fecham.
5. Marcar vários: cada toque volta para a página, que grava como a janela dela gravava.
6. Lista do servidor: o texto pesquisado e o pedido da página seguinte voltam para o seletor; ele consulta o servidor
   e manda só o que mudou.
7. Se o sistema recusar (outra janela do sistema aberta), a folha da página abre no lugar.

## Conferido

| O que | Como | Resultado |
|---|---|---|
| A lista e o gancho | `tests/smoke/listaDoSistemaD485.test.jsx` | 14 testes |
| Seletores, barra e topo sem regressão | 44 arquivos de `tests/smoke` que citam os seletores e o código nativo | 530 testes |
| Menus de ações | 23 arquivos de `tests/smoke` que citam as duas telas | 230 testes |
| Paridade | `gate:paridade-app-site` | passa |
| Compilação do Swift | workflow `app-ios-compila` | compilou (build para aparelho, sem assinatura) |
| Verificação completa | `npm run verify:all` local | 500 arquivos e 5775 testes de tela passam; `gate:types` acusou a chave do item no menu "Ações em Lote", corrigida (a chave fica num fragmento); `test:backend` não roda aqui por falta de banco local e roda no CI |

## Limite

- Não há aparelho nem simulador no ambiente desta missão. O desenho e o toque quem confirma é o proprietário, com um
  build novo no iPhone.
- A folha dos filtros rápidos (menu de filtros, período, operadores) e as folhas com formulário continuam desenhadas
  pela página: são telas, não listas.
- Uma opção desenhada com ícone ou cor pela página aparece só com o texto na lista do sistema.

## Próximas

Toggles (unificar os dois desenhos). Botões e filtros dentro das telas, com as telas que o proprietário apontar.
