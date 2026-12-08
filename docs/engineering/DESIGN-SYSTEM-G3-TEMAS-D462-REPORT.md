DESIGN SYSTEM G3 + TEMAS · branch feat/design-system-g3-temas · D-PROD-462

# Design System G3 com tema claro e escuro (D-PROD-462)

## Pedido

O proprietário aprovou o G3 (a folha do Design System com os componentes canônicos, no computador e no celular, e o
painel do mapa V2) e pediu para aplicar em todo o sistema, com tema claro e escuro, sem mudar tamanhos, layout, ordem dos
campos, textos ou comportamento. Exceções aprovadas: a barra flutuante de baixo Cancelar/Salvar no celular (os mesmos
handlers do ✕/✓) e o seletor de tema.

## O que foi feito (uma fase por commit)

| Fase | Commit | O que mudou |
|---|---|---|
| 0 | `d73e34b` | Tokens `--ds-*` (`src/styles/ds-tokens.css`, claro em `:root`, escuro em `[data-tema="escuro"]`), ponte dos tokens antigos (`ds-legado.css`), `src/lib/tema` (preferência sistema/claro/escuro, `localStorage`, `data-tema`), script inline no `index.html` (sem piscar), seletor no menu do usuário (`Layout.jsx`), `dark:` do Tailwind pelo `data-tema` |
| 1 | `9d5ee65` | Botões unificados (`ds-botoes.css`, marcador `ds-btn--*` em `ui/button.jsx`): planos, cápsula, borda 1px, `--ds-s1`, sem gradiente/inset/brilho. **Desfeito no ajuste do proprietário** (ver abaixo) |
| 2 | `1883fe6` | Campos, listas de escolha, seletor compacto e busca única (`ds-campos.css`; `ui/input`, `ui/textarea`, `ui/select` com `.ds-campo`) |
| 3 | `36a37be` | Chips, segmentado, selo ponto + texto, avatar neutro, interruptor e caixa de seleção (`ds-selecao.css`; `ui/badge`, `ui/checkbox`). Chips e segmentado **desfeitos no ajuste do proprietário** |
| 4 | `475898e` | Menus, popovers, calendário, folha de baixo, menu superior, abas, barra de baixo e cabeçalhos (`ds-navegacao.css`; `ui/popover`, `ui/dialog`) |
| 5 | `ef6c0bf` | Vidro nas barras flutuantes com volta ao sólido (`ds-vidro.css`, `html.ds-sem-vidro`), barra de baixo Cancelar/Salvar do celular, fonte Inter |
| 6 | `a59ab7d` | Painéis do Mapa Geral sólidos (V2), botões do mapa fora da frente do painel, cromo do mapa em tokens (`ds-mapa.css`, `src/lib/painelDoMapa.js`) |
| 7 | `df13bce` | Varredura: cerca de 2.200 cores fixas dos CSS antigos viram tokens; classes de cor do Tailwind com par escuro (`ds-tema-escuro.css`) |
| 8 | `07482d7` | Guarda: `tests/smoke/guardaDesignSystemD462.test.js` |
| 9 | `f5dd42e` | Guia `DESIGN-SYSTEM.md`, D-PROD-462, `CURRENT-STATE.md` e este relatório |
| 10 | (este) | Ajustes do proprietário depois da revisão (seção abaixo) |

## Ajustes do proprietário (2026-12-08)

Depois de ver a branch, o proprietário pediu quatro coisas. As duas primeiras são desta PR; as outras duas eram defeitos da
`main` e saem em PRs próprias.

1. **Tirar a pílula branca atrás de Cancelar/Salvar**, mantendo a personalização antiga dos botões e do "recolher guias".
   - Saiu a cápsula de vidro `.ds-barra-acoes` do cadastro no computador; `CadastroListaChrome.jsx` volta a ser igual ao
     da `main`.
   - No celular, `.ds-barra-baixo` só posiciona o par: sem fundo, sem borda, sem sombra, e só os botões recebem toque.
     A reserva embaixo do conteúdo cai de 86px para 76px (a altura do par mais a margem).
2. **Botões e filtros no estilo antigo** (o da `main` antes do DS).
   - Saiu `src/styles/ds-botoes.css` (e o import em `src/index.css`); `ui/button.jsx` volta ao da `main`, sem o marcador
     `ds-btn--*`.
   - `ds-selecao.css` não mexe mais em chips de filtro (`.b1-fr-chip`, `.b1-fr-add`, chip do filtro do celular, atalhos de
     período) nem em segmentados (`.view-seg`, barra do mapa, escolhas dos lançamentos). Ficam o selo, o avatar, o
     interruptor e a caixa de seleção.
   - `ds-legado.css` não troca mais os `--b1-btn-*`: o Salvar volta com o gradiente e o brilho de antes.
   - Como os CSS antigos já tinham as cores em tokens (fase 7), os botões e filtros antigos funcionam no tema escuro.
   - **Texto escuro no verde** (escolha do proprietário): `--ds-acento-sobre: #0B2412` no claro, como no escuro
     (contraste 9,29:1; o branco dava 1,77:1). O botão + do celular e o botão verde dos detalhes do pasto, que ainda
     escreviam branco, passam ao token. O + aberto fica quase preto com ✕ branco no claro e inverte no escuro.
3. **Tabela piscando ao rolar** (buracos em branco na grade virtualizada): defeito da `main`, PR própria (D-PROD-463).
4. **Tabela do celular que não ia até embaixo** (o + deve flutuar por cima, como nos cards): defeito da `main`, PR própria.

Conferido com capturas lado a lado `main` × branch (computador e celular, claro e escuro): chips de filtro, Registro/
Tabela/Cards, Cancelar/Salvar e o + iguais aos da `main`; no escuro, os mesmos com as cores do tema.

## Ao juntar a `main` (D-PROD-461 e D-PROD-466)

- O `viewport-fit=cover` no `index.html` (posto aqui para a área segura do topo) saiu: a `main` liga isso só no app do iPhone (`src/lib/nativo/areaSeguraIos.js`, D-PROD-461), e o site e o Android ficam sem ele, como a D-PROD-466 mediu. O teste S1 de `tests/smoke/safeAreaTopoD462.test.js` agora confere isso.
- A barra de baixo do celular usa a folga nova `--mk-tabbar-fundo` (D-PROD-466), com a borda no token do DS. O `<main>` guarda as duas classes: `mk-main--nav` (D-PROD-466) e `ds-com-barra-baixo` (par Cancelar/Salvar).

## O que foi conferido

- Capturas no computador e no celular durante as fases visuais (1 a 7), nas telas de lista, filtros, busca, cadastro,
  lista de escolha, menu do topo, seletor de empresa, usuários, estoque, Mapa Geral, Pesagem e Morte, comparadas com o
  modelo G3 e a folha do Design System; o tema escuro a partir da fase 3 e o aparelho fraco (sem vidro) na fase 5.
  As capturas não são versionadas.
- A guarda da fase 8 confere os `ds-*.css` a cada `test:smoke`:
  - cor literal (`#hex`, `rgb()`, `hsl()`) só em `ds-tokens.css` — só olha valores, então `.text-\[\#16a34a\]` no seletor
    não conta;
  - nenhuma sombra com `inset` (em `box-shadow` e nos tokens de sombra; a propriedade `inset:` de posição é permitida);
  - nenhum gradiente em regra de botão ou token de botão;
  - CSS de exemplo com cada violação prova que o verificador pega o erro;
  - tema: padrão `sistema`, escolha no `localStorage` valendo na abertura, valor inválido vira `sistema`, troca em outra
    aba chega, `data-tema` sempre `claro` ou `escuro`.

## O que NÃO foi feito, e por quê

- **Limpeza dos `:not(#…)` e `!important`.** As regras do DS vencem as antigas com cinco ids num `:not()` e `!important`
  onde o antigo tem. Tirar isso exige apagar as regras antigas tela a tela; a prioridade desta missão era zero regressão.
- **Classes de cor fixa do Tailwind fora das mais usadas.** As mais comuns ganharam o par escuro em `ds-tema-escuro.css`;
  uma tela com uma cor rara pode ficar com um detalhe claro no tema escuro. O guia pede token em código novo.
- **Camadas do mapa (tiles)** não mudam com o tema; só o cromo em volta.
- **Tamanhos, layout, ordem dos campos, textos, regras, dados, banco, migrações e backend** não mudaram.
- **A fonte sem internet**: a Inter vem do mesmo link de fontes da DM Sans. Sem internet, a DM Sans (se já carregada) e a
  fonte do aparelho seguem de reserva; não foi adicionada fonte local.

## Paridade (R14)

Tudo vale igual no app, no site no computador e no site no celular. A única coisa que depende do aparelho é o vidro em
aparelho fraco (memória, núcleos), que vale igual no app e no site. `config/paridade-app-site.json` não muda.

## Pendências

- **Número da decisão.** Renumerada da D-PROD-454 para a D-PROD-462 depois de juntar a `main`, que deu da D-PROD-454 à D-PROD-457 a outras PRs (regra A5).
- Limpeza dos `:not(#…)`/`!important` antigos, numa missão própria.

## Testes e gates

- Testes novos: `temaDesignSystemD462`, `designSystemBotoesCamposD462`, `designSystemSelecaoNavegacaoD462`,
  `designSystemVidroD462`, `designSystemMapaD462`, `temaEscuroVarreduraD462`, `guardaDesignSystemD462`.
- Ajustados: `tipografiaPreviaD175` (a família carregada e aplicada passa a ser a do DS) e dez testes de CSS que passam a
  esperar o token com o mesmo papel.
- `npm run verify:all` (2026-12-07, depois da fase 9): todos os gates passam; `test:gates` 1185 aprovados, 0 falhas;
  `lint` 0 erros (2 avisos antigos, em `CategoriasManejo.jsx` e `Produtos.jsx`, que esta branch não toca);
  `typecheck` sem regressão (265 diagnósticos, teto 625); `test:smoke` 467 arquivos, 5444 testes aprovados.
  Só a etapa `test:backend` falhou, porque precisa de um PostgreSQL real (`DATABASE_URL ausente`), que não existe neste
  ambiente; a branch não mexe no backend. Rodar na CI.
- `npm run build`: ok.
