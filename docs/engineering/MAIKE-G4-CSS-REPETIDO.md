# MAIKE G4 — CSS repetido

Inventário: `node scripts/dev/inventario-design-system.mjs <saida.json>` (campo `exactRepeatedRules`). Resolução: `node scripts/dev/resolver-css-repetido.mjs [--apply]`. Lógica compartilhada em `scripts/dev/css-repetido-lib.mjs`.

## Definição: repetição real = mesmo contexto
A chave de uma regra é **cadeia de at-rules (@media/@supports/@layer/@keyframes + nome) + regras-pai + seletor + corpo**. Passos de `@keyframes` (`from`/`to`/`0%`/`100%`) e regras iguais em `@media`/`@supports` diferentes **não** são repetição. A contagem antiga (só seletor + corpo) continua no inventário como `exactRepeatedRulesSemContexto`, apenas informativa (hoje 27); o ratchet usa `exactRepeatedRules`.

## Método de resolução
- Mesmo arquivo: remove a anterior se nenhuma regra intermediária do mesmo contexto declara propriedade em comum (shorthand/longhand contam como em comum).
- Entre arquivos: só quando todos têm ordem provada (importados apenas por `src/index.css`), remove a do arquivo importado antes se nenhuma regra entre as duas, em qualquer arquivo/contexto, toca propriedade em comum. Ordem não provada ou conflito: só lista.

## Resultado
- Antes: 27 grupos (sem contexto); 9 com contexto. Removidos nesta etapa: 0 (nenhuma repetição restante passa na prova de segurança). Ratchet: `config/css-repetido-g4.json` = 9; `gate:css-repetido` e `tests/smoke/cssRepetidoG4.test.js` rodam em processo (sem o inventário completo); o limite só desce.
- Removido antes: 1 (`mk-mapa-superficie.css`, `.mk-map-action-choices .mk-al__quadros`).

## Grupos que sobraram (todos com regra intermediária em comum)
- `.cadastro-b1--full-page .cadastro-b1--portal-compras` — cadastro-b1-portal.css:399 [@media (max-width: 1023px)]; maike-mobile-shell.css:2620 [@media (max-width: 1023px)]. Motivo: cadastro-b1-portal.css:399 e maike-mobile-shell.css:2620 — regra intermediária (maike-mobile-shell.css:1507) declara propriedade em comum.
- `.cadastro-b1--full-page .cadastro-b1--portal-compras .view-seg button` — cadastro-b1-portal.css:467 [@media (max-width: 1023px)]; maike-mobile-shell.css:2652 [@media (max-width: 1023px)]. Motivo: cadastro-b1-portal.css:467 e maike-mobile-shell.css:2652 — regra intermediária (cadastro-b1-portal.css:474) declara propriedade em comum.
- `.b1ref .bd.t-positive` — cadastro-b1ref.css:48; cadastro-b1ref.css:131. Motivo: cadastro-b1ref.css:48 e :131 — regra intermediária (linha 49) declara propriedade em comum.
- `.mk-hist__lista` — lancamento-lote.css:606; mk-unificado.css:229. Motivo: lancamento-lote.css:606 e mk-unificado.css:229 — regra intermediária (lancamento-lote.css:617) declara propriedade em comum.
- `.mk-select .mk-select-item[data-highlighted]` — maike-mobile-shell.css:1356 [@media (max-width: 639px)]; maike-mobile-shell.css:2161 [@media (max-width: 639px)]. Motivo: maike-mobile-shell.css:1356 e :2161 — regra intermediária (linha 2126) declara propriedade em comum.
- `.mk-vis__secao + .mk-vis__secao` — mapa-geral.css:451; mk-mapa-superficie.css:215. Motivo: mapa-geral.css:451 e mk-mapa-superficie.css:215 — regra intermediária (mapa-geral.css:452) declara propriedade em comum.
- `.mk-vis__lista li + li` — mapa-geral.css:507; mk-mapa-superficie.css:159. Motivo: mapa-geral.css:507 e mk-mapa-superficie.css:159 — regra intermediária (mapa-geral.css:535) declara propriedade em comum.
- `.mk-dp .mk-dp-lote-organizado__secao > .mk-dp-cartao .mk-dp-projecao-mensal > .mk-dp-grade` — mk-detalhes-pasto.css:1810; mk-detalhes-pasto.css:2162. Motivo: mk-detalhes-pasto.css:1810 e :2162 — regra intermediária (linha 1817) declara propriedade em comum.
- `.cadastro-b1 .mg-search-pill input:focus-visible:not(#mk-padrao)` — mk-superficie.css:479; mk-superficie.css:577. Motivo: mk-superficie.css:479 e :577 — regra intermediária (linha 571) declara propriedade em comum.
