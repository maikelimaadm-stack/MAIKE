# MAIKE-VIDRO-TOQUE-TODOS — vidro e toque no estilo do iPhone em todos os aparelhos (D-PROD-473)

> **Superado pela D-PROD-479 (2026-12-08):** o proprietário pediu o visual de antes do vidro líquido e o código desta missão foi desfeito por inteiro. Este relatório fica como histórico. Ver [`MAIKE-VOLTA-ANTES-DO-VIDRO-D479-REPORT.md`](./MAIKE-VOLTA-ANTES-DO-VIDRO-D479-REPORT.md).

**Data:** 2026-12-08 · **Decisão:** [D-PROD-473](./DECISIONS.md) · **Migration:** nenhuma · **Servidor:** não muda

## Pedido

O proprietário testou o app no iPhone: "ainda não tenho efeitos de botões nativos do iPhone e também efeito de liquid
glass nas coisas". Perguntado onde, escolheu **Em todos**: app do iPhone, app do Android e site. Depois de mais um
teste: "os liquid glass como opções, essas coisas, todos os modelos de aberturas e botões ainda não estão do mesmo
jeito".

## Causa: o iPhone não tinha vidro nenhum

A D-PROD-462 desliga o vidro em aparelho fraco (`html.ds-sem-vidro`) quando o aparelho informa até 4 GB de memória ou
até 4 núcleos. O navegador do iPhone (e do Mac) informa **4 núcleos** para qualquer aparelho com menos de 8, para
dificultar o rastreamento. E o Android arredonda a memória para baixo (6 GB viram 4). Com "até 4", o iPhone e a maioria
dos Android ficavam sem vidro, até nas barras.

Além disso, o vidro existia só nas barras (cabeçalho, menu superior, cabeçalho e barra de baixo do celular). Menus,
listas de opções, folhas e janelas eram sólidos e abriam sem movimento próprio, e os botões não reagiam ao toque.

## Correção

1. **Aparelho fraco é até 2** (memória ou núcleos), ou Android até o 9 sem informação de memória. Mesma regra em
   `aparelhoSemVidro()` (`src/lib/tema/index.js`) e no script de `index.html`.
2. **Vidro nas opções** (`src/styles/ds-vidro.css`): menus, popovers (`<PopoverContent>`), listas de escolha
   (`.mk-select` fora do celular e a lista do `B1Select`), calendário e submenu do topo, com os tokens novos
   `--ds-vidro-menu` (80%) e `--ds-blur-menu` (desfoque de 24px que puxa a cor de trás). **Vidro na folha de baixo do
   celular e nas janelas**, com `--ds-vidro-forte` (86%) e `--ds-blur`. O fundo sólido dessas famílias saiu de
   `ds-navegacao.css` e `ds-campos.css` (borda, raio e sombra continuam lá). Painéis do Mapa Geral, painéis laterais,
   campos e cartões continuam sólidos. Sem desfoque no navegador, com "menos transparência" ou em aparelho fraco, os
   tokens novos também viram sólidos.
3. **Abrir com mola** (`src/styles/ds-movimento.css`, novo): as opções surgem do ponto de onde foram abertas, crescendo
   de 90% com uma mola (`--ds-mola`, 280ms), e as que o componente fecha somem rápido (160ms). As janelas entram com a
   mesma mola. A folha de baixo já subia com a curva do aparelho e não muda; a lista do `<Select>` no celular continua
   subindo como folha.
4. **Toque dos botões** (`src/lib/tema/toque.js`, novo, ligado em `iniciarTema`): ao apertar, o botão encolhe para 96%
   (botão grande, 98,5%); ao soltar, volta com a mola. Vale com dedo, mouse e caneta. Com o dedo espera 60ms, para quem
   começa a rolar a tela num botão não ver o botão encolher. Ficam fora: botão desligado, campos, itens de menu e de
   lista, abas, interruptores, caixas de seleção e `data-sem-toque`. O ouvinte de toque também liga o `:active` dos
   botões no iPhone.

Só `scale` e `opacity` mexem: o `transform` de cada componente (centralizar a janela, arrastar a folha) não é tocado.
Com "reduzir movimento" no aparelho, nada anima.

## O que não muda

- Cores, tamanhos, bordas, raios e sombras; o desenho de botões, campos, filtros e segmentado.
- A folha de baixo e o arraste dela; os hápticos do iPhone (D-PROD-461).
- Igual no app do iPhone, no app do Android e no site: nada novo pergunta pela plataforma, e
  `config/paridade-app-site.json` não muda (R14).

## Medido

No Chromium, com o navegador informando 4 núcleos e nenhuma memória (como o iPhone), celular (393×852) e computador
(1440×900), claro e escuro:

| | `main` | esta branch |
|---|---|---|
| `html.ds-sem-vidro` | ligado (sem vidro nenhum) | desligado |
| Menu do usuário: fundo | `rgb(255,255,255)` | `rgba(255,255,255,.8)` (escuro `rgba(30,30,29,.8)`) |
| Menu do usuário: desfoque | nenhum | `blur(24px) saturate(1.8)` |
| Menu do usuário: ao abrir | sem animação | `ds-abrir-opcoes`, escala 0,97 aos 40ms e 1 no fim |
| Botão apertado | sem reação | escala 0,96; volta a 1 depois de soltar |

A lista de opções do Filtro do mapa abre em vidro, com o texto de trás borrado e a lista legível.

## Limite da verificação

O desfoque e a mola de verdade no iPhone e no Android não rodam aqui. **A confirmação final é nos aparelhos**, depois
da atualização automática: menus e listas de opções em vidro, abrindo com a mola, e os botões encolhendo ao apertar.

## Verificação

- `tests/smoke/vidroToqueD473.test.js`: iPhone e Android de 6 GB com vidro; tokens; vidro nas opções, folha e
  janelas; abrir com mola só com `scale`/`opacity`; reduzir movimento; toque com mouse e dedo, botão grande, os que
  ficam fora; ligado na abertura sem perguntar pela plataforma.
- `tests/smoke/designSystemVidroD462.test.js` passa a aceitar o vidro das opções, folhas e janelas e o limite de 2;
  `tests/smoke/designSystemSelecaoNavegacaoD462.test.js` (N2 e N4) passa a conferir o vidro dos menus e da folha de baixo.
- `tests/smoke/guardaDesignSystemD462.test.js` (sem cor literal, sem `inset`, sem gradiente) cobre o `ds-movimento.css`.
- `npm run verify:all`.
