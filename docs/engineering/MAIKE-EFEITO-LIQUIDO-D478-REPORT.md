# MAIKE-EFEITO-LIQUIDO — as opções abrem como uma gota e os botões que flutuam são líquidos (D-PROD-478)

> **Superado pela D-PROD-479 (2026-12-08):** o proprietário pediu o visual de antes do vidro líquido e o código desta missão foi desfeito por inteiro. Este relatório fica como histórico. Ver [`MAIKE-VOLTA-ANTES-DO-VIDRO-D479-REPORT.md`](./MAIKE-VOLTA-ANTES-DO-VIDRO-D479-REPORT.md).

**Data:** 2026-12-08 · **Decisão:** [D-PROD-478](./DECISIONS.md) · **Migration:** nenhuma · **Servidor:** não muda ·
**Build novo do app:** não precisa

## Pedido

Com a D-PROD-476 publicada, o proprietário não aprovou: "você fez muito ruim … eu não quero o estilo vidro … quero o
efeito de líquido … olha os modelos de abertura, eles abrem tipo gota … meus botões, essas coisas". Mandou duas telas
de um app de referência. Nelas:

- o menu cresce a partir do botão que o abriu, como uma gota;
- os botões do topo são círculos de vidro soltos, sem barra atrás, e o título fica solto sobre a tela;
- o menu aberto é bem redondo, claro e translúcido.

## Causas (o que estava errado)

1. **Duas aberturas no mesmo lugar.** Nas telas de cadastro, o script `movimentoBase1.js` (D-PROD-165) já fazia a
   janela nascer do botão. A animação de CSS da D-PROD-473 rodava junto, e o script media a janela já encolhida por
   ela. O ponto de partida saía errado: no menu do usuário do celular, a janela nascia a 26px da esquerda, e não
   embaixo do botão, à direita.
2. **O vidro sem desfoque enquanto abria.** O script punha um `filter` de desfoque no invólucro da janela. Uma caixa
   com `filter` prende o desfoque de quem está dentro dela: durante a abertura o fundo aparecia nítido através do
   vidro e só borrava no fim.
3. **Dois toques no mesmo botão.** O script encolhia o botão (90–97%) e o CSS da D-PROD-476 o inchava (112%), os dois
   na propriedade `scale`. A animação do script ganha da do CSS: nas telas de cadastro o botão de vidro não inchava.
4. **O submenu do topo (computador) não animava.** Ele fica na página, escondido, e a animação de abrir rodava uma
   vez só, com ele escondido.

## Correção

**A gota, uma só por janela.**

| Onde | Quem abre | Como |
|---|---|---|
| Telas de cadastro | o script (`movimentoBase1.js`) | a janela inteira começa encolhida no contorno do botão, redonda e da largura dele (até 44px); cresce, estica para os lados (104,5% × 93%), depois para baixo (98,2% × 103,5%), e assenta em 560 ms; ao fechar, uma cópia volta para o botão em 210 ms |
| Mapa Geral e demais telas | o CSS (`ds-gota-abrir`) | nasce a 20% × 12% no ponto de origem do componente, estica e assenta em 460 ms; fecha em 180 ms |
| Submenu do topo (computador) | o CSS, no passar do mouse | a mesma gota, a partir do item do menu |

A janela que o script abre leva `data-mk-nasceu`, posta antes de medir. Nela a gota do CSS e as animações antigas de
cada componente não rodam. O que está escrito aparece logo depois da forma (`ds-gota-conteudo`).

**Sem `filter`.** O script não põe mais `filter` na janela nem no invólucro. O vidro fica desfocado do começo ao fim
da abertura.

**Opções mais líquidas** (`ds-tokens.css`, `ds-navegacao.css`):

| O quê | Antes | Agora |
|---|---|---|
| Raio do menu | 14px | 22px; itens com 16px, acompanhando a curva |
| Vidro das opções | 80% | 68% no claro, 66% no escuro |
| Desfoque das opções | 24px, `saturate(180%)` | 30px, `saturate(200%)` |
| Borda | cinza (`--ds-borda`) | de luz (`--ds-vidro-brilho`) |
| Sombra | `--ds-s2` | `--ds-s-gota` (mais larga e macia) |

**Cabeçalho do celular sem barra** (`ds-vidro.css`). Sai o cartão de vidro da D-PROD-476. O título fica solto sobre a
tela e cada botão (voltar, usuário, ✕, ações) é uma gota de vidro separada: `--ds-vidro-botao`, borda de luz,
`--ds-s-vidro` e `--ds-blur-botao`. O ✓ Salvar continua verde, com a borda de luz e a sombra.

**Botões líquidos** (`ds-movimento.css`). Os que flutuam incham achatando um pouco (115% × 109%; os compridos,
110% × 104%) e, ao soltar, balançam como uma gota até assentar (520 ms). Não escurecem. São eles: os redondos do mapa,
do cabeçalho do celular e das listas, o + flutuante e as opções dele, fechar e novo da folha, as pílulas de filtro e
as abas da barra de baixo. O ✕/✓ do cabeçalho e o + flutuante deixam de encolher sozinhos ao apertar.

O script deixa de encolher o botão que o toque do Design System cobre. Ele continua cedendo só o que o toque do DS
deixa de fora: opções de lista e itens de menu. A pílula de filtro é um `<span>` em volta dos botões dela: quem a
incha inteira (110% × 104%) e a faz balançar ao soltar é o script, e os botões de dentro ficam parados. Os demais
botões seguem como na D-PROD-476: escurecem na hora e clareiam devagar.

`toque.js`: o tempo da marca do botão solto passa de 360 para 560 ms, para o balanço terminar.

**Lente da aba ativa.** Cai como uma gota quando a aba muda.

## O que não muda

A folha de baixo do celular (sobe como folha; é assim que as listas de escolha abrem no celular), as janelas centrais,
tamanhos, cores de texto, campos, a cápsula da barra de baixo, o + verde, os botões ligados (verdes) e os painéis do
Mapa Geral. Os três casos sem vidro continuam trocando os tokens por sólidos. Com "reduzir movimento", nada disso
anima.

## Fica para uma missão própria

O conteúdo passar desfocado **por baixo** dos botões do topo e da barra de baixo. Hoje cada tela rola numa área que
começa abaixo do cabeçalho e dos filtros (em Parceiros, a 216px do topo) e termina acima da barra de baixo. Para o
conteúdo passar por baixo é preciso mudar a estrutura de rolagem de cada tela. Foi dito ao proprietário.

## Medido (Chromium)

- **Celular (393 × 852), menu do usuário em Parceiros, quadro a quadro:** aos 40 ms, uma gota redonda de vidro logo
  abaixo do botão; aos 130 ms, a janela a cerca de 80% com o texto surgindo; aos 280 ms, esticada para os lados; aos
  340 ms, esticada para baixo; aos 560 ms, assentada. O fundo aparece desfocado em todos os quadros.
- **Antes da correção, no mesmo menu:** origem do crescimento em `26px 5px` (canto esquerdo); em câmera lenta, o texto
  do menu aparecia sobre a lista nítida, sem o vidro, até o fim da abertura.
- **Botão "Abrir pesquisa" apertado com ponteiro de verdade:** `scale` 1.15 × 1.09, animação `ds-gota-apertar`,
  nenhuma animação do script. Solto, no meio do balanço: 0.95 × 1.05. O mesmo no voltar, no "Filtro" (1.10 × 1.04) e
  no + flutuante.
- **Menu aberto:** raio 22px, fundo `rgba(255,255,255,.68)` no claro e `rgba(30,30,29,.66)` no escuro,
  `blur(30px) saturate(2)`.
- **Computador (1280 × 760):** o submenu do topo abre em gota no passar do mouse; o menu do usuário nasce do botão.
- **Celular, formulário novo:** a lista de escolha continua subindo como folha de baixo.

## Limite da verificação

O desfoque e o movimento de verdade no iPhone e no Android não rodam aqui. **A confirmação final é nos aparelhos**,
depois da atualização automática: o menu saindo do botão como gota, o fundo desfocado enquanto ele abre, os botões
inchando e balançando, e o topo do celular sem barra.

## Verificação

- `tests/smoke/efeitoLiquidoD478.test.js`: tokens; a gota do CSS (só `scale` e `opacity`); uma gota só com
  `data-mk-nasceu`; submenu do topo no passar do mouse; cabeçalho do celular sem barra; botões líquidos e lente; o
  script sem `filter`, marcando antes de medir e sem encolher o botão; reduzir movimento; nada pergunta pela plataforma.
- `tests/smoke/base1Movimento.test.jsx`: a gota do script (janela inteira a partir do botão, ida e volta) e o aperto
  valendo para opção de lista, não para botão.
- Atualizados para o desenho novo: `vidroToqueD473.test.js`, `vidroLiquidoD476.test.js`,
  `designSystemVidroD462.test.js` e `designSystemSelecaoNavegacaoD462.test.js`.
- `tests/smoke/guardaDesignSystemD462.test.js` (sem cor literal fora dos tokens, sem `inset`, sem gradiente nos
  botões).
- `npm run verify:all`.
