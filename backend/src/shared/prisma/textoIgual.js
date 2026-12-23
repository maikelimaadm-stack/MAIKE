/**
 * Igualdade de texto sem diferença de maiúsculas, no Prisma.
 *
 * `equals` com `mode: 'insensitive'` vira `ILIKE`: no texto comparado, `%`, `_` e `\` são curingas. Um login como
 * `joao_silva` casava também com `joao.silva`: não entrava, herdava a permissão da outra pessoa e a apagava junto com a
 * própria conta. Todo texto que identifica alguém ou algo passa por aqui.
 */

/** Escapa `\`, `%` e `_` (o ESCAPE padrão do PostgreSQL é a barra invertida). @param {string} texto */
export const escaparCuringasLike = (texto) => texto.replace(/[\\%_]/g, (c) => `\\${c}`);

/** O filtro do Prisma para "é este texto, em qualquer caixa". @param {string} texto */
export const igualSemCaixa = (texto) => ({ equals: escaparCuringasLike(texto), mode: /** @type {const} */ ('insensitive') });
