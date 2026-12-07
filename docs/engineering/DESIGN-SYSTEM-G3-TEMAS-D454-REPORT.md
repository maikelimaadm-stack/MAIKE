DESIGN SYSTEM G3 + TEMAS · branch feat/design-system-g3-temas · D-PROD-454

# Design System G3 com tema claro e escuro (D-PROD-454)

## Pedido

O proprietário aprovou o G3 (a folha do Design System com os componentes canônicos, no computador e no celular, e o
painel do mapa V2) e pediu para aplicar em todo o sistema, com tema claro e escuro, sem mudar tamanhos, layout, ordem dos
campos, textos ou comportamento. Exceções aprovadas: a barra flutuante de baixo Cancelar/Salvar no celular (os mesmos
handlers do ✕/✓) e o seletor de tema.

## O que foi feito (uma fase por commit)

| Fase | Commit | O que mudou |
|---|---|---|
| 0 | `d73e34b` | Tokens `--ds-*` (`src/styles/ds-tokens.css`, claro em `:root`, escuro em `[data-tema="escuro"]`), ponte dos tokens antigos (`ds-legado.css`), `src/lib/tema` (preferência sistema/claro/escuro, `localStorage`, `data-tema`), script inline no `index.html` (sem piscar), seletor no menu do usuário (`Layout.jsx`), `dark:` do Tailwind pelo `data-tema` |
| 1 | `9d5ee65` | Botões unificados (`ds-botoes.css`, marcador `ds-btn--*` em `ui/button.jsx`): planos, cápsula, borda 1px, `--ds-s1`, sem gradiente/inset/brilho |
| 2 | `1883fe6` | Campos, listas de escolha, seletor compacto e busca única (`ds-campos.css`; `ui/input`, `ui/textarea`, `ui/select` com `.ds-campo`) |
| 3 | `36a37be` | Chips, segmentado, selo ponto + texto, avatar neutro, interruptor e caixa de seleção (`ds-selecao.css`; `ui/badge`, `ui/checkbox`) |
| 4 | `475898e` | Menus, popovers, calendário, folha de baixo, menu superior, abas, barra de baixo e cabeçalhos (`ds-navegacao.css`; `ui/popover`, `ui/dialog`) |
| 5 | `ef6c0bf` | Vidro nas barras flutuantes com volta ao sólido (`ds-vidro.css`, `html.ds-sem-vidro`), barra de baixo Cancelar/Salvar do celular, fonte Inter |
| 6 | `a59ab7d` | Painéis do Mapa Geral sólidos (V2), botões do mapa fora da frente do painel, cromo do mapa em tokens (`ds-mapa.css`, `src/lib/painelDoMapa.js`) |
| 7 | `df13bce` | Varredura: cerca de 2.200 cores fixas dos CSS antigos viram tokens; classes de cor do Tailwind com par escuro (`ds-tema-escuro.css`) |
| 8 | `07482d7` | Guarda: `tests/smoke/guardaDesignSystemD454.test.js` |
| 9 | (este) | Guia `DESIGN-SYSTEM.md`, D-PROD-454, `CURRENT-STATE.md` e este relatório |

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

- **Número da decisão.** A branch nasceu com `Próxima decisão: D-PROD-454`, mas a `main` já deu da D-PROD-454 à D-PROD-457
  a outras PRs (`node scripts/dev/proxima-decisao.mjs` indicou D-PROD-458). Antes do merge, renumerar (regra A5): título e
  marcador em `DECISIONS.md`, `CURRENT-STATE.md`, este relatório (nome do arquivo também), os testes `*D454*`, os
  comentários `D-PROD-454` do código e o título da PR.
- Limpeza dos `:not(#…)`/`!important` antigos, numa missão própria.

## Testes e gates

- Testes novos: `temaDesignSystemD454`, `designSystemBotoesCamposD454`, `designSystemSelecaoNavegacaoD454`,
  `designSystemVidroD454`, `designSystemMapaD454`, `temaEscuroVarreduraD454`, `guardaDesignSystemD454`.
- Ajustados: `tipografiaPreviaD175` (a família carregada e aplicada passa a ser a do DS) e dez testes de CSS que passam a
  esperar o token com o mesmo papel.
- `npm run verify:all` (2026-12-07, depois da fase 9): todos os gates passam; `test:gates` 1185 aprovados, 0 falhas;
  `lint` 0 erros (2 avisos antigos, em `CategoriasManejo.jsx` e `Produtos.jsx`, que esta branch não toca);
  `typecheck` sem regressão (265 diagnósticos, teto 625); `test:smoke` 467 arquivos, 5444 testes aprovados.
  Só a etapa `test:backend` falhou, porque precisa de um PostgreSQL real (`DATABASE_URL ausente`), que não existe neste
  ambiente; a branch não mexe no backend. Rodar na CI.
- `npm run build`: ok.
