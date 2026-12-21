# compartilhado/

Código puro usado pelo servidor (`backend/src`) e pelo aplicativo (`src`): a mesma regra roda nos dois lados, inclusive
sem internet. Regras da pasta:

- só JavaScript puro: nada de React, Prisma, Node, `window`, rede ou relógio próprio (a hora entra por parâmetro);
- nenhuma avaliação de texto como código;
- pode importar de `src/lib/dinheiroDecimal.js` (também puro) e de nada mais fora daqui.

| Pasta | O que é |
|---|---|
| `makStudio/` | definições, tipos de campo, validação de registro, versões e alterações do MAK Studio |
