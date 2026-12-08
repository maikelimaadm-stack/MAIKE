# MAIKE-VOLTA-ANTES-DO-VIDRO — o visual volta ao de antes do vidro líquido (D-PROD-479)

**Data:** 2026-12-08 · **Decisão:** [D-PROD-479](./DECISIONS.md) · **Migration:** nenhuma · **Servidor:** não muda ·
**Build novo do app:** não precisa

## Pedido

O proprietário, com a D-PROD-478 publicada e vista no iPhone: "não está igual os aplicativos padrões … os botões estilo
vidro não tá legal, ele tá transparente e pegando o fundo, eu quero o modelo de antes, volte tudo o modelo de antes
desses vidros e depois disso escreva tudo em linguagem swift".

## O que foi feito

- Desfeitas por inteiro as três missões de vidro do dia: D-PROD-473 (PR #567), D-PROD-476 (PR #570) e D-PROD-478
  (PR #572).
- Os arquivos de tela e de teste que elas mudaram voltam a ser exatamente os da `main` antes da PR #567
  (commit `30508d68d`).
- O que as outras missões do dia mudaram fica (D-PROD-474, escolha no mapa em lote; D-PROD-475, capacidade pelo capim).

## Como fica

- Vale o Design System da D-PROD-462 como estava:
  - vidro só nas barras (cabeçalho e menu superior do computador, cabeçalho e barra de baixo do celular);
  - botões, menus, opções, folhas e cartões sólidos.
- No celular, o cabeçalho volta a ser um cartão e a barra de baixo volta a encostar nas bordas.
- Saem `src/styles/ds-movimento.css` e `src/lib/tema/toque.js`.
- O movimento das telas de cadastro volta a ser o da D-PROD-165 (`movimentoBase1.js`).

## O que fica no repositório

As entradas D-PROD-473, D-PROD-476 e D-PROD-478 de `DECISIONS.md` e os três relatórios, marcados como superados por
esta decisão.

## Por que as três tentativas não serviram

Elas imitavam com efeitos de página o vidro que o iPhone desenha nos aplicativos dele. O vidro do sistema é desenhado
pelo aparelho, só para peças nativas; uma página dentro do app não tem acesso a ele. O resultado ficava transparente,
mostrando o que está atrás, e diferente do que o proprietário vê nos aplicativos do aparelho.

## O que vem depois (missão própria)

A camada de navegação do iPhone escrita na linguagem nativa do aparelho, para ser desenhada pelo próprio sistema:
barra de baixo, topo, os botões delas, menus, folhas e seletor de data. O conteúdo das telas (mapa, listas,
formulários) continua o mesmo, igual no Android e no site. Essa missão precisa de:

- decisão própria, com a exceção à R14 (no iPhone, essas peças são desenhadas pelo sistema);
- a lista de abas e botões num lugar só, para o iPhone e para o resto;
- build novo do app a cada mudança nessa camada (não chega pela atualização automática).

## Medido (Chromium)

| O que | Resultado |
|---|---|
| `git diff 30508d68d -- src index.html` | só arquivos das D-PROD-474 e D-PROD-475; nenhum de estilo, tema ou movimento |
| Menu do usuário, celular 393×852 | fundo `rgb(255, 255, 255)`, sem `backdrop-filter`, raio 14px |
| Botão + flutuante, celular | verde sólido, sem `backdrop-filter` |
| Marca de toque do DS (`data-ds-toque`) | não existe na página |
| Submenu do topo, computador 1280×760 | fundo `rgb(255, 255, 255)`, sem `backdrop-filter`, opacidade 1 |

## Limite

Conferido no navegador, nos tamanhos de celular e de computador. No iPhone e no Android quem confirma é o proprietário,
depois da atualização automática.

## Paridade (R14)

Vale igual no app do iPhone, no app do Android e no site. Nada novo pergunta pela plataforma.

## Testes

- Novo: `tests/smoke/voltaAntesDoVidroD479.test.js`.
- Voltam ao texto de antes: `designSystemVidroD462.test.js`, `designSystemSelecaoNavegacaoD462.test.js` e
  `base1Movimento.test.jsx`.
- Saem com o código que testavam: `vidroToqueD473.test.js`, `vidroLiquidoD476.test.js` e `efeitoLiquidoD478.test.js`.
