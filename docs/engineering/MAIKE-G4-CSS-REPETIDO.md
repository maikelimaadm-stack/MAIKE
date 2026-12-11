# MAIKE G4 — CSS repetido

Inventário: `node scripts/dev/inventario-design-system.mjs <saida.json>` (campo `exactRepeatedRules`). Resolução: `node scripts/dev/resolver-css-repetido.mjs [--apply]`.

## Método
Só remove a ocorrência anterior quando as duas são idênticas (seletor + corpo), no mesmo arquivo e mesmo contexto (at-rule/regra pai) e nenhuma regra intermediária do mesmo contexto declara propriedade em comum (conservador, sem analisar seletores). Entre arquivos ou contextos diferentes, só lista.

## Resultado
- Antes: 26 grupos. Removido: 1 (`src/styles/mk-mapa-superficie.css`, `.mk-map-action-choices .mk-al__quadros` no @media max-width 639px; a cópia idêntica fica adiante).
- Restam 27 grupos (o inventário hoje conta 27 porque a migração de movimento em andamento adicionou keyframes `from`/`to`). Ratchet: `config/css-repetido-g4.json` + `gate:css-repetido` + `tests/smoke/cssRepetidoG4.test.js`; o limite só desce.

## Grupos que sobraram
- `from` — src/components/design-lab/design-lab.css:34 [@keyframes ds-lab-fade-in]; base1-design.css:842 [@keyframes mk-surge]; ds-motion.css:14 [@keyframes ds-fade-in]; editor-no-mapa.css:145 [@keyframes mk-dial-mapa-veu]; maike-mobile-shell.css:2185 [@keyframes mk-fade-in]; mk-detalhes-lote.css:281 [@keyframes mk-dl8-fade]; mk-detalhes-pasto.css:1502 [@keyframes mk-dp-troca]. Motivo: arquivos diferentes (não removido); contextos diferentes (at-rule/regra pai).
- `to` — src/components/design-lab/design-lab.css:34 [@keyframes ds-lab-fade-in]; cadastro-base1.css:2137 [@keyframes b1-panel-fade]; ds-motion.css:14 [@keyframes ds-fade-in]; editor-no-mapa.css:145 [@keyframes mk-dial-mapa-veu]; mk-detalhes-lote.css:282 [@keyframes mk-dl8-fade]; mk-detalhes-pasto.css:1503 [@keyframes mk-dp-troca]. Motivo: arquivos diferentes (não removido); contextos diferentes (at-rule/regra pai).
- `from` — src/components/design-lab/design-lab.css:35 [@keyframes ds-lab-fade-out]; ds-motion.css:15 [@keyframes ds-fade-out]. Motivo: arquivos diferentes (não removido); contextos diferentes (at-rule/regra pai).
- `to` — src/components/design-lab/design-lab.css:35 [@keyframes ds-lab-fade-out]; base1-design.css:843 [@keyframes mk-some]; ds-motion.css:15 [@keyframes ds-fade-out]. Motivo: arquivos diferentes (não removido); contextos diferentes (at-rule/regra pai).
- `body.b1-tela .b1-lista-pop .mk-sel-busca.b1-lista-busca:not(#mk-a):not(#mk-b), body.b1-tel` — base1-design.css:502 [@media (min-width: 640px) and (max-width]; base1-design.css:507 [@media (max-width: 639px)]. Motivo: contextos diferentes (at-rule/regra pai).
- `to` — base1-iphone-d503.css:91 [@keyframes mk-selbar-entra]; cadastro-b1-controls.css:39 [@keyframes b1-glass-rise]; editor-no-mapa.css:127 [@keyframes mk-dial-mapa-sobe]; mapa-geral.css:240 [@keyframes mk-mapa-pop]; mk-detalhes-pasto.css:1483 [@keyframes mk-dp-empurrar]; mk-detalhes-pasto.css:1488 [@keyframes mk-dp-voltar]; mk-detalhes-pasto.css:1493 [@keyframes mk-dp-aba-dir]; mk-detalhes-pasto.css:1498 [@keyframes mk-dp-aba-esq]. Motivo: arquivos diferentes (não removido); contextos diferentes (at-rule/regra pai).
- `.cadastro-b1--full-page .cadastro-b1--portal-compras` — cadastro-b1-portal.css:399 [@media (max-width: 1023px)]; maike-mobile-shell.css:2620 [@media (max-width: 1023px)]. Motivo: arquivos diferentes (não removido).
- `.cadastro-b1--full-page .cadastro-b1--portal-compras .view-seg button` — cadastro-b1-portal.css:467 [@media (max-width: 1023px)]; maike-mobile-shell.css:2652 [@media (max-width: 1023px)]. Motivo: arquivos diferentes (não removido).
- `.b1ref .bd.t-positive` — cadastro-b1ref.css:48; cadastro-b1ref.css:131. Motivo: src/styles/cadastro-b1ref.css:48 e :131 — regra intermediária (linha 49) declara propriedade em comum.
- `.cadastro-b1--full-page .mg-summary__counts` — cadastro-base1.css:1817 [@media (max-width: 1023px)]; maike-mobile-shell.css:953 [@media (max-width: 639px)]. Motivo: arquivos diferentes (não removido); contextos diferentes (at-rule/regra pai).
- `html:not(#ds-g3#ds-g3#ds-g3#ds-g3#ds-g3)` — ds-vidro.css:35 [@supports not ((backdrop-filter: blur(1p]; ds-vidro.css:46 [@media (prefers-reduced-transparency: re]; ds-vidro.css:62 [@media (max-width: 767px)]. Motivo: contextos diferentes (at-rule/regra pai).
- `from` — editor-no-mapa.css:252 [@keyframes mk-editor-janela-sobe]; maike-mobile-shell.css:2714 [@keyframes mk-cr-pagina-sobe]. Motivo: arquivos diferentes (não removido); contextos diferentes (at-rule/regra pai).
- `to` — editor-no-mapa.css:252 [@keyframes mk-editor-janela-sobe]; maike-mobile-shell.css:2718 [@keyframes mk-cr-pagina-sobe]; mapa-controles-v13.css:281 [@keyframes mk-mapa-local-entra]. Motivo: arquivos diferentes (não removido); contextos diferentes (at-rule/regra pai).
- `.mk-hist__lista` — lancamento-lote.css:606; mk-unificado.css:229. Motivo: arquivos diferentes (não removido).
- `.mk-select .mk-select-item[data-highlighted]` — maike-mobile-shell.css:1356 [@media (max-width: 639px)]; maike-mobile-shell.css:2161 [@media (max-width: 639px)]. Motivo: src/styles/maike-mobile-shell.css:1356 e :2161 — regra intermediária (linha 2126) declara propriedade em comum.
- `0%` — maike-mobile-shell.css:3680 [@keyframes mk-sw-vidro-a]; maike-mobile-shell.css:3711 [@keyframes mk-sw-vidro-b]. Motivo: contextos diferentes (at-rule/regra pai).
- `16%` — maike-mobile-shell.css:3685 [@keyframes mk-sw-vidro-a]; maike-mobile-shell.css:3716 [@keyframes mk-sw-vidro-b]. Motivo: contextos diferentes (at-rule/regra pai).
- `68%` — maike-mobile-shell.css:3694 [@keyframes mk-sw-vidro-a]; maike-mobile-shell.css:3725 [@keyframes mk-sw-vidro-b]. Motivo: contextos diferentes (at-rule/regra pai).
- `100%` — maike-mobile-shell.css:3703 [@keyframes mk-sw-vidro-a]; maike-mobile-shell.css:3734 [@keyframes mk-sw-vidro-b]. Motivo: contextos diferentes (at-rule/regra pai).
- `to` — mapa-geral.css:408 [@keyframes mk-mapa-gira]; mk-dp-cocho.css:171 [@keyframes mk-dp-cocho-girar]; mk-dp-deposito.css:66 [@keyframes mk-dp-deposito-girar]. Motivo: arquivos diferentes (não removido); contextos diferentes (at-rule/regra pai).
- `.mk-vis__secao + .mk-vis__secao` — mapa-geral.css:451; mk-mapa-superficie.css:215. Motivo: arquivos diferentes (não removido).
- `.mk-vis__lista li + li` — mapa-geral.css:507; mk-mapa-superficie.css:159. Motivo: arquivos diferentes (não removido).
- `.mk-dp .mk-dp-lote-organizado__secao > .mk-dp-cartao .mk-dp-projecao-mensal > .mk-dp-grade` — mk-detalhes-pasto.css:1810; mk-detalhes-pasto.css:2162. Motivo: src/styles/mk-detalhes-pasto.css:1810 e :2162 — regra intermediária (linha 1817) declara propriedade em comum.
- `.mk-dp :is(.mk-dp-area-organizada, .mk-dp-lote-organizado) .mk-dp-linha__rot` — mk-detalhes-pasto.css:1877; mk-detalhes-pasto.css:2153 [@media (max-width: 767px)]. Motivo: contextos diferentes (at-rule/regra pai).
- `.mk-dp .mk-dp-lote-organizado .mk-dp-projecao-mensal .mk-dp-cel` — mk-detalhes-pasto.css:1899; mk-detalhes-pasto.css:2167 [@media (max-width: 767px)]. Motivo: contextos diferentes (at-rule/regra pai).
- `.mk-dp :is(.mk-dp-area-organizada, .mk-dp-lote-organizado) .mk-dp-cel` — mk-detalhes-pasto.css:1969; mk-detalhes-pasto.css:2134 [@media (max-width: 767px)]. Motivo: contextos diferentes (at-rule/regra pai).
- `.cadastro-b1 .mg-search-pill input:focus-visible:not(#mk-padrao)` — mk-superficie.css:479; mk-superficie.css:577. Motivo: src/styles/mk-superficie.css:479 e :577 — regra intermediária (linha 571) declara propriedade em comum.
