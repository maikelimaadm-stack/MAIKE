# Design System G3 — guia para telas novas (D-PROD-462)

Este é o guia para fazer uma tela nova, ou mexer numa antiga, no visual do Design System G3, com os temas claro e escuro.
A decisão está na [D-PROD-462](./DECISIONS.md) e o relatório da missão em
[`DESIGN-SYSTEM-G3-TEMAS-D462-REPORT.md`](./DESIGN-SYSTEM-G3-TEMAS-D462-REPORT.md).

## As regras em uma lista

1. **Cor só por token.** Toda cor vem de `var(--ds-*)`. Cor literal (`#hex`, `rgb()`, `hsl()`) só existe em
   `src/styles/ds-tokens.css`. O teste `tests/smoke/guardaDesignSystemD462.test.js` quebra se aparecer cor literal em
   outro `ds-*.css`.
2. **Um verde só.** O verde é o `--ds-acento`, e ele é para **ação principal** (Salvar, Novo, o botão de ação do celular),
   para o **foco** (borda `--ds-acento` e anel `--ds-acento-anel`), para o **interruptor ligado**, a **caixa marcada** e o
   **sublinhado do menu ativo**. Texto verde usa `--ds-acento-texto`. Texto ou ícone sobre o verde usa `--ds-acento-sobre`.
   **Não há fundo verde cheio** em chip, aba, segmentado ("Tabela" ativa), selo, avatar ou item escolhido de lista:
   o escolhido é neutro (`--ds-superficie-3`).
3. **Botões planos.** Cápsula, borda de 1px, sombra `--ds-s1`. Sem gradiente, sem sombra `inset`, sem brilho.
   O teste de guarda quebra se aparecer `inset` em sombra ou gradiente em botão.
4. **Vidro nas barras flutuantes, nas opções, na folha de baixo e nas janelas** (veja abaixo; D-PROD-473). Painéis do
   Mapa Geral, painéis laterais e cartões são **sólidos**.
5. **Tamanhos não mudam com o tema.** Computador: botão de barra 32px, campo 40px. Celular (até 767px): botão de barra
   44px, campo 48px. Use `--ds-h-botao`, `--ds-h-campo`, `--ds-h-compacto` e `--ds-h-icone`, que já trocam sozinhos no celular.
6. **Igual no app e no site (R14).** Nada do Design System pergunta pela plataforma. A única coisa que depende do
   aparelho é o vidro em aparelho fraco (`html.ds-sem-vidro`), que vale igual no app e no site. O toque dos botões e
   a gota ao abrir (D-PROD-473, D-PROD-478) também valem igual no app do iPhone, no app do Android e no site.
7. **Sem nome de outro aplicativo (R13).** Chame de "vidro", "Design System G3", "tema escuro".

## Tokens (`src/styles/ds-tokens.css`)

O tema claro fica em `:root` e o escuro em `[data-tema="escuro"]`, com os mesmos nomes. Uma tela que só usa tokens
funciona nos dois temas sem nenhuma regra a mais.

| Grupo | Tokens | Para quê |
|---|---|---|
| Fundo e superfícies | `--ds-bg`, `--ds-superficie`, `--ds-superficie-2`, `--ds-superficie-3`, `--ds-superficie-suave` | fundo da tela; cartão/campo/menu; hover e bloqueado; escolhido neutro; cartão quase branco |
| Bordas | `--ds-borda`, `--ds-borda-hover`, `--ds-borda-forte`, `--ds-borda-cartao`, `--ds-linha` | campo e cartão; campo no hover; botão secundário e chip; cartão do celular; divisória |
| Texto | `--ds-texto`, `--ds-texto-forte`, `--ds-texto-botao`, `--ds-texto-2`, `--ds-texto-3` | texto principal; títulos/valores; texto do botão; rótulo; dica e marcador |
| Acento | `--ds-acento`, `--ds-acento-hover`, `--ds-acento-press`, `--ds-acento-texto`, `--ds-acento-sobre`, `--ds-acento-anel` | o único verde (regra 2) |
| Semânticas | `--ds-erro`, `--ds-erro-anel`, `--ds-erro-fundo`, `--ds-erro-borda`, `--ds-aviso*`, `--ds-info*` | erro, aviso (âmbar) e informação (azul) |
| Estados | `--ds-botao-hover`, `--ds-trilho`, `--ds-bola`, `--ds-realce` | hover do secundário; trilho e bola do interruptor (e a alça da folha); realce claro que some no escuro |
| Raios | `--ds-r-campo` 14, `--ds-r-pill` 999, `--ds-r-card` 16, `--ds-r-card-desktop` 22, `--ds-r-menu` 22 (a gota aberta; D-PROD-478), `--ds-r-painel` 20, `--ds-r-janela` 28, `--ds-r-header` 24, `--ds-r-nav` 18, `--ds-r-header-cel` 22, `--ds-r-barra-baixo` 28, `--ds-r-check` 6 | |
| Sombras | `--ds-s1` (botão), `--ds-s-campo`, `--ds-s2` (menu), `--ds-s3` (painel/janela), `--ds-s-barra`, `--ds-s-header`, `--ds-s-barra-baixo`, `--ds-s-flutuante` (botão sobre o mapa), `--ds-s-folha` (folha de baixo), `--ds-s-vidro` (vidro), `--ds-s-gota` (opções abertas; D-PROD-478) | nenhuma com `inset` |
| Vidro | `--ds-vidro`, `--ds-vidro-barra`, `--ds-vidro-baixo`, `--ds-vidro-forte`, `--ds-vidro-menu`, `--ds-vidro-borda`, `--ds-vidro-botao`, `--ds-vidro-aceso`, `--ds-vidro-brilho`, `--ds-vidro-lente`, `--ds-s-vidro`, `--ds-blur`, `--ds-blur-barra`, `--ds-blur-cartao`, `--ds-blur-menu`, `--ds-blur-botao` | barras flutuantes; opções (`--ds-vidro-menu` + `--ds-blur-menu`); folha de baixo e janelas (`--ds-vidro-forte` + `--ds-blur`); botões de vidro (`--ds-vidro-botao` + `--ds-blur-botao`, borda de luz `--ds-vidro-brilho`, apertado `--ds-vidro-aceso`; D-PROD-476) |
| Tipografia | `--ds-fonte` (Inter, com DM Sans e a fonte do aparelho de reserva), `--ds-tracking`, `--ds-t-*` (tamanhos), `--ds-peso-*` | |
| Tamanhos | `--ds-h-botao`, `--ds-h-campo`, `--ds-h-compacto`, `--ds-h-icone` | 32/40 no computador, 44/48 no celular |
| Movimento | `--ds-dur` (120ms), `--ds-mola`, `--ds-mola-suave`, `--ds-dur-abrir` (280ms), `--ds-dur-fechar` (160ms), `--ds-dur-apertar` (90ms), `--ds-dur-soltar` (320ms), `--ds-dur-apagar` (40ms), `--ds-dur-acender` (240ms), `--ds-dur-gota` (460ms), `--ds-dur-gota-fechar` (180ms), `--ds-dur-gota-soltar` (520ms), `--ds-curva-gota` | transições; o toque dos botões (D-PROD-476); a gota ao abrir e o botão líquido (D-PROD-478) |

Precisa de um tom que não existe? Crie o token em `ds-tokens.css` **nos dois temas** (o claro em `:root` e o escuro em
`[data-tema="escuro"]`) e use o token. Não escreva a cor na regra.

Os tokens antigos (`--b1-*`, `--mg-*`, `--mk-*`, `--mkq-*` e os da biblioteca de componentes de UI, como `--background`,
`--border`) continuam existindo e apontam para os `--ds-*` em `src/styles/ds-legado.css`. Em código novo, use direto os `--ds-*`.

## Onde ficam os CSS

Importados em `src/index.css` nesta ordem: `ds-tokens.css` **primeiro**, os CSS antigos, depois
`ds-campos.css`, `ds-selecao.css`, `ds-navegacao.css`, `ds-vidro.css`, `ds-mapa.css`, `ds-movimento.css`, `ds-tema-escuro.css` e
`ds-legado.css` **por último**.

| Arquivo | O que tem |
|---|---|
| `ds-tokens.css` | os tokens (a única fonte de cor) |
| `ds-campos.css` | campos, listas de escolha, seletor compacto, busca |
| `ds-selecao.css` | selo, avatar, interruptor, caixa de seleção |
| `ds-navegacao.css` | menus, popovers, calendário, folha de baixo, menu superior, abas, barra de baixo, cabeçalhos |
| `ds-vidro.css` | vidro das barras flutuantes (cabeçalho e menu do computador, cabeçalho e barra de baixo do celular), das opções, da folha de baixo e das janelas |
| `ds-mapa.css` | painéis do Mapa Geral (lado direito no computador, folha no celular) e o cromo do mapa |
| `ds-movimento.css` | abrir as opções como gota, a entrada das janelas, o toque dos botões e o botão líquido (D-PROD-473, D-PROD-476, D-PROD-478) |
| `ds-tema-escuro.css` | classes de cor do Tailwind mais usadas, só com `data-tema="escuro"` |
| `ds-legado.css` | ponte dos tokens antigos para os `--ds-*` |

**Especificidade.** Os CSS antigos usam `:not(#mk-padrao):not(#mk-a)…` e `!important`. Para vencer sem mexer neles,
as regras do DS levam `:not(#ds-g3#ds-g3#ds-g3#ds-g3#ds-g3)` (cinco ids) e `!important` onde o antigo tem. Numa tela
nova, que não tem regra antiga brigando, **não use** esse truque: o componente do DS já vem certo.

## Componentes

Use os componentes que já existem; eles vêm com o desenho do DS.

| O que | Use | Observação |
|---|---|---|
| Botão | `<Button>` de `src/components/ui/button.jsx` | desenho de antes do DS (pedido do proprietário); cores nos tokens. Texto sobre o verde sempre `--ds-acento-sobre` (escuro) |
| Botões da barra do cadastro | `.tb-btn` / `PillBtn`, `.mg-act-cancelar` / `.mg-act-salvar` | 32px no computador, 44px no celular |
| Campo | `<Input>`, `<Textarea>`, `<SelectTrigger>` (classe `.ds-campo`), `B1Field` / `.mg-field`, `LancField` | borda `--ds-borda`, raio `--ds-r-campo`, foco verde com anel, erro em `--ds-erro`, bloqueado em `--ds-superficie-2` |
| Lista de escolha | `<Select>`, `B1Select` (`.mk-sel-*`) | item escolhido neutro (`--ds-superficie-3`) com visto `--ds-acento-texto` |
| Seletor compacto | `.ds-seletor-compacto` (ex.: seletor de empresa do cabeçalho) | cápsula |
| Busca | `.ds-busca` / `.mg-search-pill` | cápsula, lupa à esquerda, foco verde |
| Chip de filtro | `.b1-fr-chip`, `.b1-fr-add` | desenho de antes do DS (pedido do proprietário); cores nos tokens |
| Segmentado | `.view-seg` | desenho de antes do DS (pedido do proprietário); cores nos tokens |
| Status | `<Badge tom="ok\|aviso\|erro\|info\|neutro">` (`.ds-selo`) | ponto colorido + texto, sem fundo cheio |
| Interruptor / caixa | `.mk-ios-switch`, `<Checkbox>` (`.ds-check`), `MgCheck` | ligado/marcada em `--ds-acento` |
| Menu e popover | `<DropdownMenu>`, `<Popover>` (`.ds-menu`), `.fpop` | vidro (`--ds-vidro-menu`), borda de luz `--ds-vidro-brilho`, raio `--ds-r-menu`, sombra `--ds-s-gota`; abre como gota (D-PROD-478) |
| Janela | `<Dialog>` (`.ds-janela`) | sólida, título 700 |
| Folha de baixo | `.mk-sheet` | sólida, raio 20 em cima, alça `--ds-trilho` |
| Abas | `Base1PanelTabs` | ativa = cápsula `--ds-superficie-3` |
| Menu superior | `.mk-topnav` | ativo = texto 600 + sublinhado verde de 2px |

## Vidro

Têm vidro (fundo translúcido com desfoque):

1. o cabeçalho do computador;
2. o menu superior;
3. os botões do cabeçalho do celular (`.mk-mhdr`): desde a D-PROD-478 o cabeçalho não tem barra, o título fica solto
   sobre a tela e cada botão (voltar, usuário, ✕, ações) é uma gota de vidro separada; o ✓ Salvar continua verde;
4. a barra de navegação de baixo do celular (`.mk-tabbar`);
5. as opções (D-PROD-473): menus (`.mk-menu`, `.mg-b1-glass-pop`), popovers (`<PopoverContent>`, `.fpop`, `.fpc--pop`),
   listas de escolha (`.mk-select` fora do celular, `.mk-sel-pop.b1-lista-pop`), calendário e submenu do topo:
   `--ds-vidro-menu` com `--ds-blur-menu` (desfoque que puxa a cor de trás);
6. a folha de baixo do celular (`.mk-sheet`) e as janelas (`.ds-janela`) (D-PROD-473): `--ds-vidro-forte` com `--ds-blur`;
7. os botões de vidro (D-PROD-476): os redondos do mapa (localização, Mover, régua) e o resumo de baixo do mapa, e as
   opções do + flutuante dos cadastros. Ligados (verdes) continuam sólidos.

Vidro líquido (D-PROD-476): as barras são bem mais transparentes (o conteúdo aparece através delas, desfocado e
puxando a cor), com uma borda de luz (`--ds-vidro-brilho`) e a sombra do vidro (`--ds-s-vidro`). A barra de baixo do
celular é uma cápsula solta das bordas (a caixa da barra e a folga da área segura não mudam), e a aba ativa tem a
lente (`--ds-vidro-lente`) e fica verde.

**Regra do desfoque nas barras (D-PROD-476):** o desfoque de uma barra fica numa camada `::before` atrás do conteúdo,
com `isolation: isolate` na barra, nunca na própria barra. Uma barra com `backdrop-filter` prende o desfoque de quem está
dentro dela: o submenu do topo deixava ver nítido o que estava atrás dele.

O par Cancelar/Salvar do computador e do tablet não tem fundo atrás. No celular não há par embaixo: o registro em edição salva e descarta pelo ✓ e pelo ✕ do cabeçalho (D-PROD-467).

Painéis do Mapa Geral, painéis laterais (como o Filtro do mapa), campos e cartões são sólidos. O vidro vira
superfície sólida, sem nenhuma regra na tela, quando:

- o navegador não tem `backdrop-filter` (`@supports not (backdrop-filter: blur(1px))`);
- o aparelho pede menos transparência (`prefers-reduced-transparency: reduce`);
- o aparelho é fraco: `html.ds-sem-vidro`, posta por `aplicarVidro()` em `src/lib/tema` e pelo script de `index.html`
  (até 2 GB de memória, até 2 núcleos, ou Android até o 9 sem informação de memória). Era "até 4" até a D-PROD-473:
  o navegador do iPhone informa 4 núcleos para qualquer aparelho com menos de 8, e o Android arredonda a memória para
  baixo (6 GB viram 4), então o iPhone e a maioria dos Android ficavam sem vidro.

Para pôr vidro numa barra ou opção nova, use os tokens `--ds-vidro*` e `--ds-blur*`: os casos acima já trocam os tokens
por sólidos.

## Movimento e toque (D-PROD-473, D-PROD-476, D-PROD-478)

Em `ds-movimento.css`, igual no app do iPhone, no app do Android e no site:

- **Abrir as opções, como uma gota (D-PROD-478):** menus, popovers, listas de escolha, calendário e submenu do topo
  nascem pequenos no ponto de onde foram chamados, esticam para os lados, depois para baixo, e assentam
  (`ds-gota-abrir`, `--ds-dur-gota`, `--ds-curva-gota`); o que está escrito aparece logo depois da forma. Os que fecham
  com `data-state="closed"` voltam depressa para o ponto de origem (`--ds-dur-gota-fechar`). A lista do `<Select>` no
  celular é folha de baixo e sobe como folha.
- **Uma gota só por janela:** nas telas de cadastro, a janela nasce do contorno do próprio botão pelo script
  `src/components/cadastro/base1/movimentoBase1.js` (a janela inteira começa redonda, do tamanho do botão) e leva
  `data-mk-nasceu`; nela a gota do CSS e as animações antigas do componente não rodam. Não ponha `filter` numa janela
  de vidro nem no que está em volta dela: a caixa com `filter` prende o desfoque e o fundo aparece nítido.
- **O submenu do topo** já está na página, escondido: a gota dele roda quando o mouse chega no item
  (`.group:hover > .mk-topnav-sub`).
- **Janelas:** a entrada do componente, com a mola.
- **Folha de baixo:** já sobe com a curva do aparelho (`maike-mobile-shell.css`); não muda.
- **Toque dos botões, como no iPhone (D-PROD-476):** o botão escurece na hora em que o dedo encosta (40% em
  `--ds-dur-apagar`) e clareia devagar ao soltar (`--ds-dur-acender`). O botão grande (linha, cartão, botão da largura
  da tela) escurece menos (70%) e encolhe para 98%.
- **Botão líquido (D-PROD-478):** o botão que flutua (redondos do mapa, do cabeçalho do celular e das listas, o +
  flutuante e as opções dele, fechar e novo da folha, pílulas de filtro, abas da barra de baixo) não escurece: incha
  achatando um pouco (115% × 109%; os compridos, 110% × 104%) e, ao soltar, balança como uma gota até assentar
  (`ds-gota-apertar`, `ds-gota-soltar`, `--ds-dur-gota-soltar`). Para um botão flutuante novo ser líquido, ponha a
  classe dele nas listas da seção 3 de `ds-movimento.css`. A pílula de filtro (`.b1-fr-chip`, um `<span>` em volta dos
  botões dela) incha inteira pelo script das telas de cadastro. A lente da aba ativa cai como gota quando a aba muda.
  `src/lib/tema/toque.js` marca o botão (`data-ds-toque`) com dedo, mouse e caneta; com o dedo espera 60ms, para quem
  começa a rolar a tela num botão não ver o botão reagir. Ficam fora: botão desligado, campos, itens de menu e de
  lista, abas, interruptores, caixas de seleção e quem tiver `data-sem-toque`.
- Só `scale` e `opacity` mexem: o `transform` de cada componente não é tocado.
- Com "reduzir movimento" no aparelho, nada disso anima: o botão apertado só escurece.

## Cancelar/Salvar no celular

No celular, o registro em edição salva e descarta **só pelo cabeçalho**, lá em cima: o ✕ (descartar) à esquerda e o ✓
(salvar) à direita (`Layout.jsx`, `.mk-mhdr--edit`). Não há par Cancelar/Salvar embaixo (D-PROD-467). O cadastro novo
que registra o `mobileRecord` como os outros ganha o ✕ e o ✓ sem código a mais.

## Painéis do Mapa Geral

Os lançamentos abertos no mapa (Pesagem, Morte, Mover…) e o editor no mapa são **sólidos** e **não escurecem o mapa**:

- computador: painel à direita, logo abaixo da barra do mapa, 400px, borda `--ds-borda`, raio 16, sombra `--ds-s3`;
- celular: folha de baixo com alça, até 78% da altura.

Enquanto o painel está aberto, `usePainelDoMapa` (`src/lib/painelDoMapa.js`) marca o `<html>` (`ds-painel-lado`,
`ds-painel-folha`, `ds-painel-editor`) e os botões flutuantes do mapa saem da frente. Painel novo no mapa: use o hook.
As camadas do mapa (tiles) não mudam com o tema.

## Tema claro e escuro

- Preferência: `'sistema'` (padrão, segue o aparelho), `'claro'` ou `'escuro'`. Fica no `localStorage` (chave `mk-tema`);
  `'sistema'` apaga a chave.
- O `<html>` recebe `data-tema="claro"` ou `data-tema="escuro"` (o tema resolvido) e `data-tema-preferencia`.
- O script inline de `index.html` aplica o tema antes do primeiro desenho (a tela não pisca). Mudou a chave ou os valores
  em `src/lib/tema`? Mude lá também; o teste confere.
- Com `'sistema'`, o tema acompanha a troca do aparelho na hora. Uma troca em outra aba chega por `storage`.
- O seletor Sistema / Claro / Escuro está no menu do usuário (avatar), igual no celular e no computador.
- No código: `useTema()` devolve `{ preferencia, trocar }`. Para CSS que precisa de regra só do escuro, use
  `html[data-tema="escuro"] …` — mas o normal é só usar tokens. O `dark:` do Tailwind segue o mesmo `data-tema`.
- Classes de cor fixa do Tailwind (`bg-white`, `text-[#16a34a]`…) em componentes antigos têm o par escuro em
  `ds-tema-escuro.css`. Em código novo, prefira o token (`bg-[var(--ds-superficie)]`) à classe de cor fixa.

## Checklist de tela nova

- [ ] Nenhuma cor literal; só `var(--ds-*)`.
- [ ] Verde só em ação principal, foco, ligado/marcado e menu ativo; escolhido é neutro.
- [ ] Botões e campos vindos dos componentes do DS, nos tamanhos 32/40 (computador) e 44/48 (celular).
- [ ] Sem gradiente, sem `inset`, sem brilho. Vidro só se for barra flutuante.
- [ ] Conferida nos dois temas (menu do usuário → Escuro) e no celular.
- [ ] Nada pergunta se é app ou site (R14).

## Testes

- `tests/smoke/guardaDesignSystemD462.test.js` — guarda dos `ds-*.css` (cor literal, `inset`, gradiente em botão) e do tema.
- `tests/smoke/temaDesignSystemD462.test.js` — tokens, preferência, `index.html` e seletor no menu.
- `tests/smoke/designSystemBotoesCamposD462.test.js`, `designSystemSelecaoNavegacaoD462.test.js`,
  `designSystemVidroD462.test.js`, `designSystemMapaD462.test.js`, `temaEscuroVarreduraD462.test.js` — uma por parte.
