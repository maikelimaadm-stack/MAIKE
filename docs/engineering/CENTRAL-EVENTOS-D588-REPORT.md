# MAK IA etapa 3 — central de eventos (D-PROD-588)

## O que é

`backend/src/centralEventos/centralEventos.js` lê os fatos do sistema (entrada, saída e ajuste de estoque, exclusões, abastecimento confirmado e cancelado) a partir da auditoria que cada lançamento já grava na mesma transação. O mapa entre tipo de evento e auditoria sai do catálogo do sistema (D-PROD-586): módulo novo no catálogo já publica os seus eventos.

## Como usar (dentro do servidor)

```js
import { lerEventos } from './centralEventos/centralEventos.js';
const { eventos, proximo, completo } = await lerEventos(contexto, { empresa_id, depois: cursorAnterior, tipos: ['estoque.saida_confirmada'] });
```

- `eventos`: `{ id, tipo, modulo, entidade, entidade_id, empresa_id, usuario_id, ocorrido_em, operacao }`, do mais antigo para o mais novo.
- `proximo`: guarde e mande em `depois` na próxima leitura.
- `atraso_segundos` (padrão 90): só sai evento mais velho que isso, para o cursor nunca pular uma transação longa. Para "o que aconteceu agora" no chat, use 0.

## Sem migração

Usa a `AuditLog` e o índice `cliente_id, entidade, acao, createdAt, id` que já existem.
