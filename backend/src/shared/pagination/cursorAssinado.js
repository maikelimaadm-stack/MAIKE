/**
 * Cursor ASSINADO pelo servidor (D-PROD-161 R2; extraído da reconciliação do estoque na D-PROD-702).
 *
 * Para as varreduras longas de diagnóstico, em que o cursor leva ESTADO (fase, âncora, contadores), não só a última
 * linha. As listagens comuns continuam com `keysetCursor.js`, que não leva nada além do instante e do id.
 *
 * Formato: `base64url(JSON(estado) ‖ HMAC-SHA256(k, amarra ‖ "\n" ‖ JSON(estado)))`, com `k = HKDF-SHA256(AUTH_SECRET,
 * sal, rótulo)`. O `sal` e o `rótulo` são de cada uso: o cursor de uma rota nunca abre em outra. A `amarra` é tudo a
 * que o cursor fica preso e que NÃO viaja nele (versão, cliente do `auth_context`, filtros, limite): quem chama a monta
 * de novo a cada pedido, com o que vem da sessão e da query. A conferência é em tempo constante e antes de qualquer
 * ida ao banco. O estado de dentro volta como foi gravado; a forma dele quem confere é o dono do cursor.
 */

import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';

import { env } from '../../config/env.js';
import { AppError } from '../errors/AppError.js';

const TAMANHO_MAC = 32;
/** Validade do cursor e folga para o relógio adiantado de outra instância do servidor. */
export const VALIDADE_CURSOR_MS = 24 * 60 * 60 * 1000;
export const FOLGA_RELOGIO_MS = 5 * 60 * 1000;

/**
 * @param {{ sal: string, rotulo: string, tamanhoMaximo: number }} opcoes  `tamanhoMaximo`: em caracteres do texto
 */
export const criarCursorAssinado = ({ sal, rotulo, tamanhoMaximo }) => {
  /** @type {Buffer|null} */
  let chaveCache = null;
  /** @type {string|null} */
  let segredoCache = null;
  const chave = () => {
    const segredo = env.authSecret;
    if (!segredo) throw new AppError('INTERNAL_ERROR', 'segredo do servidor ausente');
    if (segredoCache !== segredo) {
      chaveCache = Buffer.from(hkdfSync('sha256', Buffer.from(segredo, 'utf8'), Buffer.from(sal, 'utf8'), rotulo, TAMANHO_MAC));
      segredoCache = segredo;
    }
    return /** @type {Buffer} */ (chaveCache);
  };
  const macDe = (/** @type {string} */ amarra, /** @type {Buffer} */ corpo) => createHmac('sha256', chave()).update(amarra).update('\n').update(corpo).digest();
  return Object.freeze({
    /** @param {any} estado @param {string} amarra @returns {string} */
    codificar: (estado, amarra) => {
      const corpo = Buffer.from(JSON.stringify(estado), 'utf8');
      return Buffer.concat([corpo, macDe(amarra, corpo)]).toString('base64url');
    },
    /**
     * O estado assinado, ou `null` em qualquer desvio (forma, tamanho, assinatura, outra amarra, JSON).
     * @param {unknown} bruto @param {string} amarra @returns {any}
     */
    abrir: (bruto, amarra) => {
      if (typeof bruto !== 'string' || bruto.length > tamanhoMaximo || !/^[A-Za-z0-9_-]+$/.test(bruto)) return null;
      const bytes = Buffer.from(bruto, 'base64url');
      if (bytes.toString('base64url') !== bruto || bytes.length <= TAMANHO_MAC) return null;
      const corpo = bytes.subarray(0, bytes.length - TAMANHO_MAC);
      if (!timingSafeEqual(macDe(amarra, corpo), bytes.subarray(bytes.length - TAMANHO_MAC))) return null;
      try {
        return JSON.parse(corpo.toString('utf8'));
      } catch {
        return null;
      }
    },
  });
};

/** O instante do cursor ainda vale? (24 h, com 5 min de folga para o futuro.) @param {number} instanteMs @param {number} agoraMs */
export const instanteDoCursorVale = (instanteMs, agoraMs) => instanteMs <= agoraMs + FOLGA_RELOGIO_MS && agoraMs - instanteMs <= VALIDADE_CURSOR_MS;
