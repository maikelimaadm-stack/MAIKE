/** O que o armazém do MAK Studio precisa e que não é dele: ids, a marca do conteúdo e as peças de SQL. */
import { createHash, randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';

export const novoId = () => `d${randomUUID().replace(/-/g, '')}`;
export const PECAS = Object.freeze({ novoId, sha256: (/** @type {string} */ texto) => createHash('sha256').update(texto, 'utf8').digest('hex'), sql: Prisma.sql, juntar: Prisma.join });
