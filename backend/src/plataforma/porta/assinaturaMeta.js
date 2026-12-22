/**
 * Assinatura dos avisos da Meta (D-PROD-753): HMAC-SHA256 dos BYTES originais do corpo, com o segredo do aplicativo.
 * O corpo já interpretado e escrito de novo não serve: um espaço diferente muda a conta. Sem segredo, nada passa.
 */
import { createHmac, timingSafeEqual } from 'node:crypto';

const FORMA = /^sha256=([0-9a-f]{64})$/;

/** @param {Buffer|string} corpo @param {string} segredo */
export const assinar = (corpo, segredo) => `sha256=${createHmac('sha256', segredo).update(corpo).digest('hex')}`;

/** @param {{ corpo: unknown, assinatura: unknown, segredo: string|null|undefined }} p */
export const assinaturaConfere = ({ corpo, assinatura, segredo }) => {
  if (!segredo || !Buffer.isBuffer(corpo) || typeof assinatura !== 'string' || !FORMA.test(assinatura)) return false;
  return timingSafeEqual(Buffer.from(assinar(corpo, segredo)), Buffer.from(assinatura));
};

/** O aperto de mão do cadastro do endereço: devolve o desafio, ou nada. @param {Record<string, unknown>} q @param {string|null|undefined} senha */
export const responderDesafio = (q, senha) => {
  const dita = q?.['hub.verify_token'];
  const desafio = q?.['hub.challenge'];
  if (!senha || q?.['hub.mode'] !== 'subscribe' || typeof dita !== 'string' || typeof desafio !== 'string' || !/^[\w-]{1,200}$/.test(desafio)) return null;
  const a = createHmac('sha256', 'desafio').update(dita).digest();
  const b = createHmac('sha256', 'desafio').update(senha).digest();
  return timingSafeEqual(a, b) ? desafio : null;
};
