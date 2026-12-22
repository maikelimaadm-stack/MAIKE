/**
 * MAK IA — o que a conversa sabe criar (D-PROD-751). Cada frente do módulo único acrescenta aqui o construtor dela.
 *
 * Desligado por padrão (M16), e cada peça tem a sua chave:
 *  - automação: `MAK_IA_CONSTRUTOR_ENABLED=true` E o id em `MAK_IA_CONSTRUTOR_PILOTO` (vazio = ninguém);
 *  - módulo e aplicativo (D-PROD-762): quem tem o MAK Studio (`MAK_STUDIO_LIGADO_PARA`) cria por ele também na conversa.
 * Sem nenhuma, as ferramentas nem vão para a IA e o chat segue exatamente como hoje.
 */

import { montarConstrutores } from './contratoConstrutor.js';
import { CONSTRUTOR_AUTOMACAO } from './construtorAutomacao.js';
import { CONSTRUTOR_APLICATIVO, CONSTRUTOR_MODULO } from './construtorStudio.js';
import { studioLigado, studioLigadoPara } from '../../../plataforma/porta/studioLigado.js';

/** Os do Studio só entram com ele ligado no servidor: é quando as operações dele existem no catálogo do sistema. */
export const CONSTRUTORES = montarConstrutores([CONSTRUTOR_AUTOMACAO, ...(studioLigado() ? [CONSTRUTOR_MODULO, CONSTRUTOR_APLICATIVO] : [])]);

/** @param {string | undefined} usuarioId @param {Record<string, string | undefined>} [env] */
export const construtorLigado = (usuarioId, env = process.env) => {
  if (String(env.MAK_IA_CONSTRUTOR_ENABLED ?? '').trim().toLowerCase() !== 'true' || !usuarioId) return false;
  return String(env.MAK_IA_CONSTRUTOR_PILOTO ?? '').split(',').map((x) => x.trim()).filter(Boolean).includes(String(usuarioId));
};

/** @typedef {ReadonlyMap<string, import('./contratoConstrutor.js').Construtor>} Construtores */
const DO_STUDIO = new Set([CONSTRUTOR_MODULO.tipo, CONSTRUTOR_APLICATIVO.tipo]);
/** O que esta pessoa pode criar pela conversa (vazio = nada). @param {string | undefined} usuarioId @returns {Construtores} */
export const construtoresDaPessoa = (usuarioId, env = process.env, todos = CONSTRUTORES) => new Map(
  [...todos].filter(([tipo]) => (DO_STUDIO.has(tipo) ? Boolean(usuarioId) && studioLigadoPara(String(usuarioId), env) : construtorLigado(usuarioId, env))),
);
/** Com o Studio, as ferramentas vão sempre: o pedido de módulo vem de muitos jeitos, e sem elas não há como criar. @param {Construtores} meus */
export const sempreOferece = (meus) => [...meus.keys()].some((tipo) => DO_STUDIO.has(tipo));

const DIAS = 'segunda|ter[cç]a|quarta|quinta|sexta|s[aá]bado|domingo|semana';
/** Criar, com até quatro palavras até a coisa: "me crie um controle", "monta pra mim uma ficha", "quero um novo cadastro". */
const CRIAR = '(cri(a|ar|e)|mont(a|ar|e)|fa[zç](a|er)?|ger(a|ar|e)|quero|preciso|acrescent(a|ar|e)|adicion(a|ar|e)|inclu(i|ir|a)|coloc(a|ar|que)|p[oõ]e|bota|tir(a|ar|e)|remov(a|e|er))';
const ASSUNTO = new RegExp(
  `automa[cç]|\\bme\\s+avis|\\bavis(a|ar|e|es)\\s+(me\\s+)?(quando|se|sempre|todo|toda)\\b|\\btodo\\s+(santo\\s+)?dia\\b|\\btoda\\s+(${DIAS})\\b|relat[oó]rio|indicador|\\bm[oó]dulo|aplicativo|formul[aá]rio|check-?list|\\bstudio\\b|\\b${CRIAR}\\s+(\\S+\\s+){0,4}?(app|tela|cadastro|controle|ficha|planilha|(um|o|mais|novo|dois|tr[eê]s)\\s+campos?)\\b`,
  'i',
);

/**
 * O pedido (ou a conversa recente) é de criar ou mudar uma definição? Regra do servidor, sem IA.
 * @param {{ pergunta?: string, historico?: Array<{ texto?: string }> }} entrada
 */
export const pedidoDeConstrucao = (entrada) =>
  [entrada?.pergunta, ...(entrada?.historico ?? []).slice(-4).map((h) => h?.texto)].some((t) => ASSUNTO.test(String(t ?? '')));
