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
   O teste de guarda quebra se aparecer `inset` em sombra ou gradiente em botão. **No celular, todo botão é da
   família única** (veja "Botões no celular"): uma altura, uma forma e um de quatro papéis.
4. **Vidro só nas barras flutuantes** (veja abaixo). Menus, folhas, janelas, painéis e cartões são **sólidos**.
5. **Tamanhos não mudam com o tema.** Computador: botão de barra 32px, campo 40px. Celular (até 767px): todo botão
   44px (letra de 15px), redondo 44px, campo 48px. Use `--ds-h-botao`, `--ds-h-campo`, `--ds-h-compacto` e `--ds-h-icone`, que já trocam sozinhos no celular.
6. **Igual no app e no site (R14).** Nada do Design System pergunta pela plataforma. A única coisa que depende do
   aparelho é o vidro em aparelho fraco (`html.ds-sem-vidro`), que vale igual no app e no site.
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
| Botões no celular | `--ds-botao-off`, `--ds-botao-off-texto`, `--ds-anel-neutro` | o botão desativado (cinza cheio, sem transparência) e a sua letra; o anel de luz do botão branco ao tocar (D-PROD-496) |
| Busca no celular | `--ds-busca-fundo` | o cinza translúcido da busca das listas no celular, como no iPhone (D-PROD-491) |
| Raios | `--ds-r-campo` 14, `--ds-r-pill` 999, `--ds-r-card` 16, `--ds-r-card-desktop` 22, `--ds-r-menu` 14, `--ds-r-painel` 20, `--ds-r-janela` 28, `--ds-r-header` 24, `--ds-r-nav` 18, `--ds-r-header-cel` 22, `--ds-r-barra-baixo` 28, `--ds-r-check` 6 | |
| Sombras | `--ds-s1` (botão), `--ds-s-campo`, `--ds-s2` (menu), `--ds-s3` (painel/janela), `--ds-s-barra`, `--ds-s-header`, `--ds-s-barra-baixo`, `--ds-s-flutuante` (botão sobre o mapa), `--ds-s-folha` (folha de baixo) | nenhuma com `inset` |
| Vidro | `--ds-vidro`, `--ds-vidro-barra`, `--ds-vidro-baixo`, `--ds-vidro-forte`, `--ds-vidro-borda`, `--ds-blur`, `--ds-blur-barra`, `--ds-blur-cartao` | só nas barras flutuantes |
| Tipografia | `--ds-fonte` (Inter, com DM Sans e a fonte do aparelho de reserva), `--ds-tracking`, `--ds-t-*` (tamanhos), `--ds-peso-*` | |
| Tamanhos | `--ds-h-botao`, `--ds-h-campo`, `--ds-h-compacto`, `--ds-h-icone`, `--ds-h-botao-grande`, `--ds-t-botao-toque` | 32/40 no computador, 44/48 no celular; a ação flutuante da tela tem 56px; a letra do botão no celular tem 15px |
| Movimento | `--ds-dur` (120ms) | transições |

Precisa de um tom que não existe? Crie o token em `ds-tokens.css` **nos dois temas** (o claro em `:root` e o escuro em
`[data-tema="escuro"]`) e use o token. Não escreva a cor na regra.

Os tokens antigos (`--b1-*`, `--mg-*`, `--mk-*`, `--mkq-*` e os da biblioteca de componentes de UI, como `--background`,
`--border`) continuam existindo e apontam para os `--ds-*` em `src/styles/ds-legado.css`. Em código novo, use direto os `--ds-*`.

## Onde ficam os CSS

Importados em `src/index.css` nesta ordem: `ds-tokens.css` **primeiro**, os CSS antigos, depois
`ds-campos.css`, `ds-selecao.css`, `ds-navegacao.css`, `ds-botoes-celular.css`, `ds-lista-celular.css`, `ds-vidro.css`, `ds-mapa.css`,
`ds-tema-escuro.css` e `ds-legado.css` **por último**.

| Arquivo | O que tem |
|---|---|
| `ds-tokens.css` | os tokens (a única fonte de cor) |
| `ds-campos.css` | campos, listas de escolha, seletor compacto, busca |
| `ds-selecao.css` | selo, avatar, interruptor, caixa de seleção |
| `ds-navegacao.css` | menus, popovers, calendário, folha de baixo, menu superior, abas, barra de baixo, cabeçalhos |
| `ds-botoes-celular.css` | a família única dos botões no celular (só até 767px; no computador a folha não tem regra nenhuma) |
| `ds-lista-celular.css` | a lista de registros em linhas no celular (só até 639px; no computador a folha não tem regra nenhuma) |
| `ds-vidro.css` | vidro das barras flutuantes (cabeçalho e menu do computador, cabeçalho e barra de baixo do celular) |
| `ds-mapa.css` | painéis do Mapa Geral (lado direito no computador, folha no celular) e o cromo do mapa |
| `ds-tema-escuro.css` | classes de cor do Tailwind mais usadas, só com `data-tema="escuro"` |
| `ds-legado.css` | ponte dos tokens antigos para os `--ds-*` |

**Especificidade.** Os CSS antigos usam `:not(#mk-padrao):not(#mk-a)…` e `!important`. Para vencer sem mexer neles,
as regras do DS levam `:not(#ds-g3#ds-g3#ds-g3#ds-g3#ds-g3)` (cinco ids) e `!important` onde o antigo tem. Numa tela
nova, que não tem regra antiga brigando, **não use** esse truque: o componente do DS já vem certo.

## Componentes

Use os componentes que já existem; eles vêm com o desenho do DS.

| O que | Use | Observação |
|---|---|---|
| Botão | `<Button>` de `src/components/ui/button.jsx` | no computador, o desenho de antes do DS (pedido do proprietário); no celular, a família única: a variante diz o papel (veja "Botões no celular"). Texto sobre o verde sempre `--ds-acento-sobre` (escuro) |
| Botões da barra do cadastro | `.tb-btn` / `PillBtn`, `.mg-act-cancelar` / `.mg-act-salvar` | 32px no computador; no celular entram na família única (44px) |
| Botão solto (`<button>`) | classes `ds-botao ds-botao--principal\|secundario\|perigo\|texto` (+ `ds-botao--icone` no redondo) | só quando o `<Button>` não serve; sem essas classes o botão fica fora da família no celular |
| Campo | `<Input>`, `<Textarea>`, `<SelectTrigger>` (classe `.ds-campo`), `B1Field` / `.mg-field`, `LancField` | borda `--ds-borda`, raio `--ds-r-campo`, foco verde com anel, erro em `--ds-erro`, bloqueado em `--ds-superficie-2` |
| Lista de escolha | `<Select>`, `B1Select` (`.mk-sel-*`) | item escolhido neutro (`--ds-superficie-3`) com visto `--ds-acento-texto` |
| Seletor compacto | `.ds-seletor-compacto` (ex.: seletor de empresa do cabeçalho) | cápsula |
| Busca | `.ds-busca` / `.mg-search-pill` | cápsula, lupa à esquerda, foco verde; no celular, a das listas é a do iPhone: larga, cinza translúcida (`--ds-busca-fundo`), sem borda, com ⓧ para limpar (D-PROD-491) |
| Chip de filtro | `.b1-fr-chip`, `.b1-fr-add` | desenho de antes do DS (pedido do proprietário); cores nos tokens |
| Segmentado | `.view-seg` | desenho de antes do DS (pedido do proprietário); cores nos tokens |
| Status | `<Badge tom="ok\|aviso\|erro\|info\|neutro">` (`.ds-selo`) | ponto colorido + texto, sem fundo cheio |
| Interruptor / caixa | `.mk-ios-switch`, `<Checkbox>` (`.ds-check`), `MgCheck` | ligado/marcada em `--ds-acento` |
| Menu e popover | `<DropdownMenu>`, `<Popover>` (`.ds-menu`), `.fpop` | sólido, borda `--ds-borda`, raio `--ds-r-menu`, sombra `--ds-s2`. No celular, menu é a folha de menu (linha abaixo) |
| Folha de menu (celular) | `FolhaDeMenu` de `src/components/common/FolhaDeMenu.jsx` (`.mk-fm`) | o que abre ao tocar no usuário, no "⋯", no "…" e nas ações (D-PROD-495): cor cheia (`--ds-bg`), linhas de 52px em cartões, ícone à esquerda, ✓ / valor / setinha à direita, destrutivo em `--ds-erro` |
| Janela | `<Dialog>` (`.ds-janela`) | sólida, título 700 |
| Folha de baixo | `MobileSheet` (`.mk-sheet`) | sólida, raio 20 em cima, alça `--ds-trilho`. Lista de opções, filtro e anexo abrem inteiros (`initialLarge`). No cabeçalho: ✕ à esquerda e ✓ à direita; com algo para limpar, "Limpar" no lugar do ✕ (`headerStart`, D-PROD-495) |
| Abas | `Base1PanelTabs` | ativa = cápsula `--ds-superficie-3` |
| Menu superior | `.mk-topnav` | ativo = texto 600 + sublinhado verde de 2px |

## Vidro

Só quatro lugares têm vidro (fundo translúcido com desfoque):

1. o cabeçalho do computador;
2. o menu superior;
3. o cabeçalho do celular (`.mk-mhdr`);
4. a barra de navegação de baixo do celular (`.mk-tabbar`).

No app do iPhone com o build que traz a barra do sistema, a barra de baixo é desenhada pelo aparelho (D-PROD-480):
a `.mk-tabbar` fica no lugar, invisível, só como âncora (`.mk-tabbar--nativa`). A cor da aba ativa da barra do sistema
é `--ds-acento-texto`. No site, no Android e em qualquer falha vale a `.mk-tabbar`.

O mesmo vale para o topo do celular (D-PROD-482): no app do iPhone com o build que traz o topo do sistema, o título
e os botões são desenhados pelo aparelho e a `.mk-mhdr` fica no lugar, invisível, só como âncora
(`data-topo-nativo`). No site, no Android e em qualquer falha vale a `.mk-mhdr`.
**Menu não é do aparelho** (D-PROD-495): o toque num botão da barra do sistema volta para o botão da página, que abre
a folha de menu (`FolhaDeMenu`), igual no Android e no site. Não registre menu para a barra do sistema
(`data-topo-menu`) nem use a folha de ações do aparelho: o teste `janelasDoCelularD495` quebra.
Qualquer cabeçalho `.mk-mhdr` de celular entra nessa regra com `useCabecalhoDoSistema()` (D-PROD-484): o do editor do
mapa, o da janela de dados e o dos pontos em lote já entram; a barra do sistema fica com o que está por cima.

A lista de opções do celular segue a mesma regra (D-PROD-485): no app do iPhone com o build que traz a lista do
sistema, a folha, a pesquisa e a marca são desenhadas pelo aparelho; a cor da marca é `--ds-acento-texto`. No site, no
Android e em qualquer falha vale a folha da página (`MobileSheet` com `.mgs__lista`).

A chave liga/desliga também (D-PROD-486): no app do iPhone ela é o controle de chave do aparelho
(`.mk-chave-sistema`), com o acento como cor ligada. No site, no Android e num motor de página antigo vale a chave da
página (`.b1-switch` e `.mk-ios-switch`, `mk-toggles.css`).

O Salvar do topo do sistema no iPhone tem as cores do Salvar da página (D-PROD-488): fundo `--ds-acento`, ✓ em
`--ds-acento-sobre`. Com uma janela da página aberta, as barras do sistema escurecem junto com o fundo dela; o
cabeçalho da página não volta a aparecer por trás.

O par Cancelar/Salvar do computador e do tablet não tem fundo atrás. No celular não há par embaixo: o registro em edição salva e descarta pelo ✓ e pelo ✕ do cabeçalho (D-PROD-467).

Tudo o mais é sólido: botões, menus, opções, folhas e cartões. O vidro líquido das D-PROD-473, D-PROD-476 e
D-PROD-478 foi desfeito pela D-PROD-479, a pedido do proprietário; não ponha vidro em botão nem em menu.

O vidro das barras vira superfície sólida, sem nenhuma regra na tela, quando:

- o navegador não tem `backdrop-filter` (`@supports not (backdrop-filter: blur(1px))`);
- o aparelho pede menos transparência (`prefers-reduced-transparency: reduce`);
- o aparelho é fraco: `html.ds-sem-vidro`, posta por `aplicarVidro()` em `src/lib/tema` e pelo script de `index.html`
  (até 4 GB de memória, até 4 núcleos, ou Android até o 9 sem informação de memória).

No celular (até 767px) não há vidro em barra nenhuma: os tokens `--ds-vidro*` já são a superfície cheia e os `--ds-blur*`
são `none` (D-PROD-498). Uma barra com vidro próprio (classe do Tailwind) leva `ds-cor-cheia` com
`max-md:bg-[var(--ds-superficie)] max-md:backdrop-blur-none`. O efeito do celular fica no movimento: o toque nos botões e o
vidro que passa na chave enquanto ela corre.

Para pôr vidro numa barra flutuante nova, use os tokens `--ds-vidro*` e `--ds-blur*`: os casos acima já trocam os tokens
por sólidos.

## Botões no celular

Até 767px de largura todo botão é de **uma família só** (D-PROD-496, `src/styles/ds-botoes-celular.css`). No tablet e no
computador nada disto vale: a folha inteira fica dentro do corte do celular.

**Forma.** Cápsula de 44px de altura, letra de 15px. Redondo: 44px. A ação flutuante da tela (como o + das listas): 56px.

**Quatro papéis**, com o desenho que o proprietário aprovou no par Cancelar/Salvar do cadastro:

| Papel | Desenho | Para quê | Classe |
|---|---|---|---|
| Principal | verde do sistema com o brilho do Salvar, letra escura | a ação da tela: Salvar, Confirmar, Aplicar, Entrar, Novo | `ds-botao--principal` |
| Secundário | branco, borda fina, a sombra do Cancelar | Cancelar, Voltar, Fechar, escolher | `ds-botao--secundario` |
| Perigo | vermelho claro, letra e borda vermelhas | Excluir, Descartar, Remover, cancelar um lançamento | `ds-botao--perigo` |
| Texto | só a letra verde, sem caixa | ação de apoio ("Ver histórico", "Verificar de novo") | `ds-botao--texto` |

**Como o botão ganha o papel:**

- `<Button>`: pela variante. `default` é o principal; `outline`, `secondary` e `ghost`, o secundário; `destructive`, o
  perigo; `link`, o texto. `size="icon"` é o redondo (`ds-botao--icone`). A tela troca o papel passando outro
  `ds-botao--*` no `className` (ex.: um `<Button>` de cor vermelha fixa leva `ds-botao--perigo`).
- Botões do motor: `tb-btn tb-btn-green`, `mg-act-salvar` e `mg-act-novo` são o principal; `tb-btn`, `tb-btn-gray` e
  `mg-act-cancelar`, o secundário; `tb-btn tb-btn-red`, o perigo. A barra de ferramentas da lista (`.mg-toolbar`) e os
  botões só de ícone do motor ficam como estão.
- `<button>` solto: leva `ds-botao` e o papel (`ds-botao ds-botao--secundario`). Sem isso fica fora da família.
- Sobre o mapa: `ds-botao--mapa` (flutua com a sombra do cromo do mapa, sem borda). A ferramenta ligada
  (`aria-pressed="true"`: ímã, régua, modo de desenho, mapa de fundo) fica verde, como os redondos do Mapa Geral.
  Fora do mapa, o botão escolhido (`aria-pressed` / `aria-checked`) é neutro (`--ds-superficie-3`), pela regra 2.

**Cor fixa não manda no celular.** Uma classe de cor no botão (`bg-emerald-600`, `bg-red-600`, `bg-blue-600`…) só vale
no computador; no celular quem pinta é o papel. Por isso botão vermelho **tem** de dizer o papel: sem ele viraria a
ação verde. O teste trava isso.

**Ao tocar, a cor continua cheia:** o botão afunda (`scale`), ganha um anel de luz da sua cor e volta com mola. Nada de
opacidade nem de desfoque. **Desativado também é sólido** (`--ds-botao-off`), sem transparência. Quem pediu menos
movimento no aparelho fica sem a mola e sem o encolher da família; o anel continua.

**O + das listas não tem o movimento mexido.** O mesmo `transform` que o afunda também o esconde ao rolar (D-PROD-464);
por isso a folha dos botões não troca a transição dele nem escreve `transform` em regra nenhuma. Ele ganha só o anel de
luz e o brilho (o teste trava).

**Redondos que o sistema já tinha** (✕, ✓ e "⋯" do topo, das folhas e das janelas): todos com 44px e o mesmo toque.

**Fica fora, de propósito** (não é botão da família): link dentro de frase, o ✕ e o olho de dentro do campo, linha de
lista, aba, segmentado, chip de filtro, amostra de cor, o ✕ pequeno sobre a miniatura da foto, os controles de dentro
da barra do mapa e, nos detalhes do mapa, os botões do rodapé ("Mover lotes", "Pesar", "Manejos"…) e os quadros de
ação, que têm o desenho próprio aprovado na D-PROD-224. A lista dos `<button>` de cor fixa que ficaram fora está no
teste e só diminui.

## Lista no celular

Até 639px a lista de registros é desenhada **em linhas** (D-PROD-497, `Base1Cards.jsx` + `src/styles/ds-lista-celular.css`),
no modelo das listas do aparelho. No tablet e no computador continuam os cartões.

- Um bloco (`.ds-lista__bloco`, `--ds-superficie`, raio `--ds-r-card`) por grupo; fio `--ds-linha` entre as linhas, recuado 16px.
- Linha (`.ds-linha`, 64px no mínimo): nome (`__nome`, uma linha), detalhe (`__detalhe`, até duas linhas, `--ds-texto-2`),
  valor à direita (`__valor`: a primeira coluna de número escolhida, com o rótulo) e a setinha (`__abrir`, 44px).
- No detalhe: campos escolhidos com "·"; número, data e Sim/Não com o rótulo; o código por último; só a situação desenhada.
- Marcada: fundo `--ds-acento-anel` e barra `--ds-acento` de 3px (`::after`, sem `inset`). Apertada: `--ds-superficie-2`.
- Gestos: um toque marca, dois abrem, a setinha abre com um toque.
- Tela com linha própria: desenhe o conteúdo com `ds-linha__conteudo` e as mesmas peças (`__texto`, `__nome`, `__detalhe`,
  `__valor`, `__numero`, `__rotulo`; `is-falta` deixa o número em `--ds-erro`).

## Lista e registro de dinheiro (D-PROD-727)

O modelo é Lançamentos Financeiros (`LancamentoNaLista.jsx`, `ConsultaLancamento.jsx`, `lancamentos-financeiros.css`). O fundo da tela, os botões e a moldura da tabela são os do Base1: nada de painel atrás.

- **Primeiro o que decide:** quem, quanto falta e quando vence. O resto vem depois.
- **Vencimento** com a data e os dias ("há 8 dias", "em 22 dias"); vencido em `--ds-erro`. Os dias só contam no que está em aberto.
- **Número à direita**, com algarismos de mesma largura (`tabular-nums`); o que falta em peso 600, o total em cinza.
- **Direção** com a seta e o texto: a cor nunca vai sozinha.
- **Tabela até 1023px:** no máximo três colunas à vista no celular, com o que decide; o resto a pessoa liga nas colunas.
- **Registro:** o topo resume e traz a ação do dia; itens em tabela (em bloco até 1023px); campo vazio não ocupa lugar; ação de excluir ou cancelar fica no fim no celular.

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

**Filtro e Visualização do mapa** (`MapaFiltrosPainel`): no computador e no tablet, o painel ao lado; no celular, a
folha inteira (`.mk-map-filter-folha`, D-PROD-495), com os grupos em cartões, linhas de 52px, a caixa de marcar à
direita onde se marca vários, o ✓ na escolha única, o "Limpar" no topo quando há filtro e o ✓ para concluir. Cada
campo abre a lista inteira (`MapaFiltroSelecao`).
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
- [ ] No celular, todo botão com papel: `<Button>` pela variante; `<button>` solto com `ds-botao` e o papel; vermelho
      sempre `ds-botao--perigo`.
- [ ] Sem gradiente, sem `inset`, sem brilho. Vidro só se for barra flutuante.
- [ ] Conferida nos dois temas (menu do usuário → Escuro) e no celular.
- [ ] Nada pergunta se é app ou site (R14).

## Testes

- `tests/smoke/guardaDesignSystemD462.test.js` — guarda dos `ds-*.css` (cor literal, `inset`, gradiente em botão) e do tema.
- `tests/smoke/temaDesignSystemD462.test.js` — tokens, preferência, `index.html` e seletor no menu.
- `tests/smoke/designSystemBotoesCamposD462.test.js`, `designSystemSelecaoNavegacaoD462.test.js`,
  `designSystemVidroD462.test.js`, `designSystemMapaD462.test.js`, `temaEscuroVarreduraD462.test.js` — uma por parte.
- `tests/smoke/janelasDoCelularD495.test.jsx` e `contaDoCelularD495.test.jsx` — a folha de menu, a conta, os filtros
  inteiros e o "Limpar" no topo, no celular.
- `tests/smoke/listaEmLinhasCelularD497.test.jsx` — a lista em linhas do celular: estrutura, gestos, menu e a folha.
- `tests/smoke/botoesDoCelularD496.test.jsx` — a família única dos botões no celular: o papel do `<Button>`, a folha
  só no corte do celular e só com tokens, o toque sem transparência e as travas de tela.

## G4 — fonte de verdade e laboratório de prévia

A camada visual G3 continua a fonte das cores, espaços, alturas e geometria em repouso (`ds-tokens.css` e os
consumidores existentes). A evolução G4 não cria quatro bibliotecas nem condicionais nas telas.

- **Contratos:** `src/lib/designSystem/contratos.js` registra os donos reais e a cobertura de cada família. A regra
  de mutabilidade da chave é compartilhada pelas duas renderizações; checked/onChange/disabled continuam iguais.
- **Adaptadores:** `src/lib/designSystem/adaptadores.js` é a fonte dos valores específicos de movimento.
  `ds-tokens.css` mantém os padrões de fallback; `ds-motion.css` centraliza duração de superfícies e Reduce Motion.
  As três definições de plataforma antes duplicadas no CSS foram removidas.
- **Host:** somente `lerPerfilDeInteracaoDoHost()` em `runtimeConfig.js` resolve o host real, sem user-agent.
  Windows no browser continua web; nenhum adaptador inventa um host ou muda ação, permissão ou API.
- **Controles:** Button, PillBtn, IconBtn, B1Switch, ChaveDoSistema e Checkbox aderem à pressão compartilhada.
  Popover, Dialog, DropdownMenu e Progress aderem à política temporal central. Os wrappers Radix e tabela agora
  declaram props/ref reais, sem casts no Lab nem aumento de dívida de tipos.
- **Interação:** `interacoesAdaptativas.js` não produz clicks, não escreve valores nem chama hápticos. Cancelamento,
  scroll, arrasto, teclado e desmontagem não modificam os handlers de domínio. Falha de animação preserva a ação.
- **Nativo:** UIKit existente continua dono de barras, listas e menus. `PoliticaMotionNativa` centraliza a consulta
  de Reduce Motion para essas transições. O switch `input switch` é WebKit; não é UISwitch UIKit. Não foi inserido
  SwiftUI por cima de UIKit sem necessidade técnica. Compilação iOS e aparelho continuam pendentes.
- **Laboratório:** `/designlab`, depois da autenticação normal, sem menu de domínio. Só é incluído no build Vercel
  Preview da branch autorizada; em produção o import é eliminado. Em desenvolvimento local, `MAIKE_DESIGN_LAB=1 npm run dev`.
  Perfis explícitos só nos documentos isolados do Lab. Os dados das amostras são estado local e não chegam aos services.
- **Comparação:** G3 são os componentes atuais sem a camada G4, não uma reconstrução de um produto antigo.
  G4 usa os mesmos componentes, com políticas centralizadas; temas, velocidade, redução e viewport são controles do Lab.

Inventário: [varredura completa](MAIKE-G4-INVENTARIO.md). Evidências, testes e pendências:
[correção G4](MAIKE-G4-CORRECAO-REPORT.md). O relatório do primeiro piloto permanece histórico, não prova do estado atual.

## G4 — plataformas (`ds-plataformas.css`)

Aparência por plataforma só em `html[data-ds-interacao-host="ios|android|windows|web"]` (marcador gravado por
`ligarInteracoesAdaptativas`). Outras camadas por aparelho — em especial a branch `feat/ios-cara-nativa` — devem
reutilizar esse marcador e não criar classe própria (`plataforma-ios`). Código de plataforma vive em
`adaptadores.js` (voltar Android, theme-color, atalho "/"). Detalhes e pendências: `MAIKE-G4-CORRECAO-REPORT.md`.
