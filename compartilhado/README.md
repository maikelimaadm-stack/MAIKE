# compartilhado/

Código puro usado pelo servidor (`backend/src`) e pelo aplicativo (`src`): a mesma regra roda nos dois lados, inclusive
sem internet. Regras da pasta:

- só JavaScript puro: nada de React, Prisma, Node, `window`, rede ou relógio próprio (a hora entra por parâmetro);
- nenhuma avaliação de texto como código;
- não importa nada de `src/` nem de `backend/src/`.

| Pasta | O que é |
|---|---|
| `plataforma/` | conta exata, medidas, fórmulas, condições, agregações, períodos e ordem de cálculo |
| `interacoes/` | o motor da conversa: mensagem única para qualquer canal, capacidades descobertas do catálogo, leitura de documento conferida, confirmação, e os canais (WhatsApp e simulador) |
| `makStudio/` | definições (rascunho, versões, publicação), módulos, registros, aplicativos e o lado do aparelho |
| `makStudio/servico/` | o serviço sobre a porta do sistema (`porta.js`), com um armazém em memória para teste e demonstração |
| `makStudio/hospedeiro/maike.js` | o catálogo do MAIKE: o único arquivo do Studio que cita cadastros e lançamentos daqui |
