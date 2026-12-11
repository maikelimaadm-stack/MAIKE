# D-PROD-533 — o voltar leva para a tela de onde a pessoa veio

**Pedido:** "as telas não voltam no lugar certo" (o proprietário, testando a Minha conta e outras telas).

## O que estava errado

No celular, toda tela fora do Início e do Mapa voltava para a lista de Módulos. A Minha conta e as Configurações Gerais, abertas pelo menu do usuário, voltavam para os Módulos e não para a tela onde a pessoa estava.

## O que mudou

- `src/Layout.jsx`: o `Layout` marca as entradas do histórico abertas pela lista de Módulos. No toque do voltar: aberta pelos Módulos (ou sem tela anterior no app) → os Módulos, como antes; aberta de outro lugar → a tela anterior (`navigate(-1)`). O deslizar da borda e o voltar do Android usam o mesmo voltar.

## Testes

- `tests/smoke/voltarLugarCertoD533.test.jsx`: V1 (Minha conta pelo menu do usuário volta para a tela de antes) e V2 (sem tela anterior, abre os Módulos).
