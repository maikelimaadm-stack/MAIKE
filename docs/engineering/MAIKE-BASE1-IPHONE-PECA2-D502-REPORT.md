# MAIKE-BASE1-IPHONE-PECA2 — a barra de cima no lugar e a chave do iPhone (D-PROD-502)

**Data:** 2026-12-09 · **Decisão:** D-PROD-502

## Pedido

O proprietário, sobre o motor Base1 no iPhone: a "barra de faixa de usuário" às vezes aparece embaixo e às vezes em cima; os toggles de sim/não não estão no padrão do iPhone. Depois: "Siga então até terminar", com o build no Codemagic no fim.

## Causa e correção

| Defeito | Causa | Correção |
|---|---|---|
| Barra de cima (título, "⋯", usuário) presa embaixo | A barra do sistema vai para a altura medida do cabeçalho quando ele fica parado por dois quadros; no começo da subida da tela (curva de mola) ele quase não anda e parecia parado | Só um cabeçalho com o meio até 160px vira a barra (`CENTRO_MAXIMO_DO_TOPO`); abaixo disso ele ainda está chegando. Parado embaixo por mais de ~1s, a página o desenha e a conferência fica de meio em meio segundo |
| Chave sim/não fora do padrão | A chave da página era um trilho baixo (49,5×22) com bolinha oval, e as telas Base1 tinham medida própria | Medidas da chave do iPhone: 51×31, bolinha redonda de 27px a 2px, sombra do sistema; 40×24 no computador; uma medida só |

## Como chega ao iPhone

Atualização automática (nada nativo). Entra também no build do Codemagic pedido para o fim.

## Conferido

- `npx vitest run tests/smoke`: 505 arquivos, 5.922 testes passando.
- Tela de 393×852: as chaves (das telas Base1 e das outras) medem 51×31 com bolinha 27×27.
- `npm run verify:all`.

## Limite

- Sem o aparelho aqui, a corrida da barra foi reproduzida no teste (cabeçalho parado em 700px), não no iPhone.
- A chave do aparelho no app (`<input switch>`, D-PROD-486) continua desenhada pelo sistema; a da página é a que muda.
