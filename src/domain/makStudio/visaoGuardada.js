/**
 * MAK Studio (D-PROD-817) — a lista como a pessoa a deixou, nos dois sentidos: o filtro da tela é o texto que se lê, no idioma e no
 * formato de quem olha; o que se guarda é o código da opção, o número com ponto e o dia ISO.
 */
import { decimalNoCampo, diaNaTela } from '@/lib/regional/formato';
import { lerDataDigitada } from '@/lib/regional/calendario';
import { t } from '@/lib/i18n';
import { lerNumero } from './lerNumero';
import { situacaoDoRegistro, textoDaCelula, valorNaLista, valorNoRegistro } from './usoNaTela';
import { campoDe } from '../../../compartilhado/makStudio/definicao.js';
import { COLUNA_DA_SITUACAO } from '../../../compartilhado/makStudio/visoesGuardadas.js';

/** @typedef {import('../../../compartilhado/makStudio/visoesGuardadas.js').DadosDaVisao} DadosDaVisao @typedef {import('../../../compartilhado/makStudio/visoesGuardadas.js').ValorGuardado} ValorGuardado */
/** @typedef {{ op: string, v1: string, v2: string, valores: Set<string>|null }} FiltroNaTela */
/** @typedef {{ id: string, filterKind?: 'texto'|'num'|'data' }} Coluna */

/** Um registro em cada situação que a lista mostra. */
const SITUACOES = Object.freeze({
  aberto: { situacao: 'aberto' }, aguardando_aprovacao: { situacao: 'aguardando_aprovacao' }, confirmado: { situacao: 'confirmado' }, recusado: { situacao: 'recusado' }, cancelado: { situacao: 'cancelado' },
  no_aparelho: { _estado: 'pendente' }, precisa_de_atencao: { _operacao: 'x', _estado: 'rejeitado' },
});
/** @param {Record<string, any>} def @param {string} id @param {string} texto @param {any[]} linhas @returns {ValorGuardado} */
const valorParaGuardar = (def, id, texto, linhas) => {
  if (!texto) return '';
  if (id === COLUNA_DA_SITUACAO) return Object.entries(SITUACOES).find(([, r]) => situacaoDoRegistro(r).rotulo === texto)?.[0] ?? { texto };
  const r = linhas.find((x) => textoDaCelula(def, x, id) === texto);
  const v = r && (campoDe(def, id)?.tipo === 'numero_automatico' ? r.numero : valorNaLista(def, r, id));
  return (typeof v === 'string' && v.length <= 300) || typeof v === 'boolean' || Number.isSafeInteger(v) || (Array.isArray(v) && v.every((x) => typeof x === 'string')) ? v : { texto };
};
/** @param {Record<string, any>} def @param {string} id @param {any} v @returns {string} */
const valorNaVolta = (def, id, v) => {
  if (v === '' || v?.texto !== undefined) return v?.texto ?? '';
  if (id === COLUNA_DA_SITUACAO) return Object.hasOwn(SITUACOES, v) ? situacaoDoRegistro(SITUACOES[/** @type {keyof typeof SITUACOES} */ (v)]).rotulo : String(v);
  const c = campoDe(def, id);
  return c?.tipo === 'numero_automatico' ? String(v) : valorNoRegistro(c, v);
};
/** O que se digitou na condição. @type {Record<string, { guardar: (v: string) => string, voltar: (v: string) => string }>} */
const DIGITADO = {
  num: { guardar: (v) => lerNumero(v, 8) ?? v, voltar: decimalNoCampo }, data: { guardar: (v) => lerDataDigitada(v) || v, voltar: (v) => diaNaTela(v) || v }, texto: { guardar: (v) => v, voltar: (v) => v },
};
const comoSeDigita = (/** @type {readonly Coluna[]} */ colunas, /** @type {string} */ id) => DIGITADO[colunas.find((c) => c.id === id)?.filterKind ?? 'texto'];

/**
 * O documento da visão, da tela para guardar. @param {Record<string, any>} def @param {readonly Coluna[]} colunas
 * @param {{ busca: string, linhas: any[], forma: DadosDaVisao['forma'], estado: { filtros: Record<string, FiltroNaTela>, ordem: { key: string, direction: string }, colunas: string[] }|null }} o `linhas`: de onde sai o valor por trás do texto marcado
 * @returns {DadosDaVisao}
 */
export const visaoParaGuardar = (def, colunas, { busca, linhas, forma, estado }) => {
  const filtros = Object.entries(estado?.filtros ?? {}).map(([campo, f]) => {
    const { guardar } = comoSeDigita(colunas, campo);
    return { campo, op: f.op, v1: f.v1 && guardar(f.v1), v2: f.v2 && guardar(f.v2), valores: f.valores ? [...f.valores].map((x) => valorParaGuardar(def, campo, x, linhas)) : null };
  });
  return {
    ...(busca.trim() ? { busca: busca.trim() } : {}), ...(filtros.length ? { filtros } : {}), ...(forma ? { forma } : {}),
    ...(estado ? { ordem: { campo: estado.ordem.key, direcao: estado.ordem.direction === 'asc' ? /** @type {const} */ ('asc') : /** @type {const} */ ('desc') }, colunas: estado.colunas } : {}),
  };
};
/** Os filtros da visão como a lista os usa. @param {Record<string, any>} def @param {readonly Coluna[]} colunas @param {DadosDaVisao['filtros']} filtros @returns {Record<string, FiltroNaTela>} */
export const filtrosNaTela = (def, colunas, filtros = []) => Object.fromEntries(filtros.map(({ campo, op, v1, v2, valores }) => {
  const { voltar } = comoSeDigita(colunas, campo);
  return [campo, { op, v1: v1 && voltar(v1), v2: v2 && voltar(v2), valores: valores && new Set(valores.map((v) => valorNaVolta(def, campo, v))) }];
}));
/** O que a visão citava e não apareceu; sem dizer o nome, que pode ser de acesso restrito. @param {number} count */
export const avisoDosQueFaltam = (count) => t('studio.visaoSemCampos', { one: 'Esta visão usava {{count}} campo que saiu da lista ou que você não vê. Ela abriu sem ele.', other: 'Esta visão usava {{count}} campos que saíram da lista ou que você não vê. Ela abriu sem eles.' }, { count });
