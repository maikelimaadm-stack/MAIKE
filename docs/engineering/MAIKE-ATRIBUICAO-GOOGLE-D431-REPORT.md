# MAIKE — Atribuição do satélite: só "Google" (D-PROD-431)

## Pedido

O proprietário: "as informações que ficam aparecendo do google a gente consegue remover? e deixar apenas o nome google".

## O que mudou

- `src/components/mapa/BasemapAtribuicao.jsx`: quando a atribuição é do Google, a linha mostra só o botão "ⓘ Google". Ao tocar, aparece o texto completo (exigido pelas regras de uso das imagens).
- Outros provedores ficam como estavam.
- O logo desenhado pelo próprio mapa nativo do Google no app não muda (fora do controle do app).

## Testes

- `tests/smoke/mapaV2Visualizacao.test.jsx`: novo caso para o "Google" e o texto ao tocar.

## Resultado

| Verificação | Resultado |
|---|---|
| `mapaV2Visualizacao` | PASS (11 testes) |
| `verify-all` (sem `test:backend`, que precisa do banco local; o servidor não muda) | PASS |
