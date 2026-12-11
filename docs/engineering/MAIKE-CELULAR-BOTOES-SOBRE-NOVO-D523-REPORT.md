# MAIKE-CELULAR-BOTOES-SOBRE-NOVO — visualização e ⚡ em cima do Novo, pesquisa no topo e filtros num modelo só (D-PROD-523)

**Data:** 2026-12-11 · **Decisão:** D-PROD-523 · **Build novo do app:** não precisa

## Pedido

Depois da D-PROD-522, o proprietário mandou prints e pediu:

- a visualização e as ações em cima do botão de +, não ao lado;
- tirar os tipos de visualização do botão de ações e pôr o Registro na escolha de visualização;
- a pesquisa como no app de referência: ao tocar na lupa, o "Pesquisar" no topo com "Cancelar" ao lado;
- consertar as pesquisas, que ficaram estranhas;
- nos filtros, às vezes abria uma lista e, ao tocar de novo, aparecia o modelo antigo.

## O que mudou

| Onde | Antes (D-PROD-522) | Agora |
|---|---|---|
| Embaixo à direita | cápsula deitada ao lado do + (troca lista ↔ cartões e ⚡) | cápsula em pé em cima do +: visualização e, embaixo, o ⚡ |
| Botão de visualização | troca de um toque, só lista ↔ cartões | abre "Ver como" com Tabela, Lista e Registro |
| ⚡ | "Ver como" e as ações | só as ações |
| Lupa | pesquisa no pé da tela, barra de baixo e + escondidos | "Pesquisar" no topo, no lugar da linha do filtro, com "Cancelar" ao lado |
| Teclado abrindo | a página era puxada de volta à rolagem anterior | a página fica como está |
| Botão de filtro (site e Android) | folha que sobe de baixo | lista presa ao botão, igual à do iPhone |
| Segundo toque no filtro (iPhone) | abria a folha antiga por baixo | só fecha a lista |

- A folha do filtro continua para "Mais opções…" (condição e várias marcas), para o período e para listas com mais de 20 opções.
- No registro, a cápsula tem a visualização (para voltar à lista) e o ⚡.

## Causa das pesquisas estranhas

- A D-PROD-522 puxava a página de volta à rolagem anterior a cada movimento do teclado e escondia a barra de baixo e o + enquanto a pesquisa estava à vista, mesmo com o teclado fechado. No iPhone, esconder a barra do sistema muda a altura da página. As duas coisas saíram.

## Causa do "modelo antigo" no filtro

- No iPhone, o segundo toque no botão chegava enquanto o pop-up do sistema ainda fechava. O sistema recusava abrir outro, e a página caía na folha antiga. Agora há uma lista por vez: o toque com a lista aberta só a fecha, e onde o sistema não abre, a página mostra a mesma lista, não a folha.

## Arquivos

- `src/components/cadastro/base1/CadastroListaChrome.jsx`: botão de visualização com Tabela, Lista e Registro; ⚡ sem "Ver como"; pesquisa no topo com "Cancelar"; sai `mk-busca-aberta`.
- `src/components/common/MenuDaTela.jsx`: rótulo, título, ícone e testId por prop (serve para os dois botões).
- `src/components/cadastro/base1/FiltrosRapidos.jsx`: lista presa ao botão no site e no Android, uma por vez, sem cair na folha.
- `src/hooks/useAlturaDoTeclado.js`: removido.
- `src/styles/ds-celular-d521.css`: cápsula em pé, pesquisa no topo e a lista do filtro.
- Testes: `acoesJuntoDoNovoD522`, `listaModeloIphoneD491`, `lupaNoTopoD507`, `botoesIguaisRegistroD447`, `filtrosPopupIphoneD508`, `janelasDoCelularD495` e a fixture `cabecalhoDoCelular` atualizados.

## App do iPhone e do Android

- Nada nativo mudou: chega pela atualização automática da página, sem build novo.
