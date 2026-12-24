/**
 * D-PROD-781 — o que o Confirmar do chat criou ou mudou no MAK Studio: a tela que abre e as consultas que ficaram velhas. Puro.
 * @typedef {{ tipo: string, id: string, modulo?: string, teste?: boolean }} NoStudio  registro, comentário e visão levam o módulo em que ficaram
 */
import { createPageUrl } from '@/utils';

/** O que fica num módulo criado, e não no construtor. */
const NO_MODULO = ['registro', 'comentario', 'visao'];
const ID = /^[A-Za-z0-9_-]{1,80}$/;
/** Só o que o servidor manda de verdade. @param {any} v @returns {NoStudio|undefined} */
export const noStudioValido = (v) => {
  if (!v || typeof v.tipo !== 'string' || typeof v.id !== 'string' || !ID.test(v.id)) return undefined;
  if (!NO_MODULO.includes(v.tipo)) return { tipo: v.tipo, id: v.id };
  return typeof v.modulo === 'string' && ID.test(v.modulo) ? { tipo: v.tipo, id: v.id, modulo: v.modulo, ...(v.teste === true ? { teste: true } : {}) } : undefined;
};

/** @param {NoStudio} o @returns {string} */
export const urlNoStudio = ({ tipo, id, modulo, teste }) => {
  if (NO_MODULO.includes(tipo)) return `${createPageUrl('ModuloCriado')}?m=${modulo}${teste ? '&teste=1' : ''}`;
  const onde = tipo === 'relatorio' ? `parte=relatorios&relatorio=d:${id}` : tipo === 'painel' ? `parte=relatorios&ver=paineis&painel=d:${id}` : tipo === 'automacao' ? `parte=automacoes&automacao=${id}` : `definicao=${id}`;
  return `${createPageUrl('MakStudio')}?${onde}`;
};

/** As listas do Studio, dos relatórios, das automações e do menu de módulos. Para `invalidateQueries`. @param {{ queryKey: readonly unknown[] }} q */
export const ehConsultaDoStudio = (q) => typeof q.queryKey[0] === 'string' && q.queryKey[0].startsWith('mak-');
