/**
 * MAK IA — o que a conversa sabe criar (D-PROD-751). Cada frente do módulo único acrescenta aqui o construtor dela.
 *
 * Desligado por padrão (M16): só com `MAK_IA_CONSTRUTOR_ENABLED=true` E para os ids de `MAK_IA_CONSTRUTOR_PILOTO`
 * (vazio = ninguém). Desligado, as ferramentas nem vão para a IA e o chat segue exatamente como hoje.
 */

import { montarConstrutores } from './contratoConstrutor.js';
import { CONSTRUTOR_AUTOMACAO } from './construtorAutomacao.js';

export const CONSTRUTORES = montarConstrutores([CONSTRUTOR_AUTOMACAO]);

/** @param {string | undefined} usuarioId @param {Record<string, string | undefined>} [env] */
export const construtorLigado = (usuarioId, env = process.env) => {
  if (String(env.MAK_IA_CONSTRUTOR_ENABLED ?? '').trim().toLowerCase() !== 'true' || !usuarioId) return false;
  return String(env.MAK_IA_CONSTRUTOR_PILOTO ?? '').split(',').map((x) => x.trim()).filter(Boolean).includes(String(usuarioId));
};

const DIAS = 'segunda|ter[cç]a|quarta|quinta|sexta|s[aá]bado|domingo|semana';
const ASSUNTO = new RegExp(
  `automa[cç]|\\bme\\s+avis|\\bavis(a|ar|e|es)\\s+(me\\s+)?(quando|se|sempre|todo|toda)\\b|\\btodo\\s+(santo\\s+)?dia\\b|\\btoda\\s+(${DIAS})\\b|relat[oó]rio|indicador|\\bm[oó]dulo|aplicativo|formul[aá]rio|\\bcri(a|ar|e)\\s+(um|uma|o|a)\\s+(app|tela|cadastro|campo|controle)\\b`,
  'i',
);

/**
 * O pedido (ou a conversa recente) é de criar ou mudar uma definição? Regra do servidor, sem IA.
 * @param {{ pergunta?: string, historico?: Array<{ texto?: string }> }} entrada
 */
export const pedidoDeConstrucao = (entrada) =>
  [entrada?.pergunta, ...(entrada?.historico ?? []).slice(-4).map((h) => h?.texto)].some((t) => ASSUNTO.test(String(t ?? '')));
