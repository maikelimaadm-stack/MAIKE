/**
 * MAK Studio — procurar, filtrar, ordenar e somar registros.
 *
 * O pedido é conferido contra a definição antes de qualquer leitura: só campo marcado para isso, que a pessoa vê, com o
 * operador do tipo e o valor no formato certo. O servidor leva o pedido conferido ao banco; o aparelho o aplica ao que
 * tem guardado, sem internet. A resposta é a mesma nos dois.
 */

import { decimal } from '../plataforma/index.js';
import { podeVerCampo } from './acesso.js';
import { LIMITES, cortar, semAcento, textoLimpo } from './constantes.js';
import { campoDe, campoIndexado } from './definicao.js';
import { buscaDoRegistro, indiceDoRegistro } from './registro.js';
import { textoDoIndice, tipoDe, vazio } from './tipos.js';

/** Além dos campos, a lista sempre pode sair por estas colunas do próprio registro. */
export const ORDENS_DO_REGISTRO = Object.freeze(['numero', 'criado_em', 'atualizado_em']);

/**
 * @typedef {'numero'|'data'|'texto'|'codigo'} ColunaDoIndice
 * @typedef {{ campo: string, coluna: ColunaDoIndice, op: 'em'|'maior_igual'|'menor_igual'|'vazio', valores: string[] }} FiltroConferido
 * @typedef {{ campo: string, coluna: ColunaDoIndice|null, direcao: 'asc'|'desc' }} OrdemConferida
 * @typedef {{ palavras: string[], situacoes: string[], filtros: FiltroConferido[], ordem: OrdemConferida, totais: string[] }} Consulta
 * @typedef {{ busca?: string, situacoes?: string[], filtros?: Array<{ campo: string, op: string, valor?: any }>, ordem?: { campo: string, direcao: string }|null, com_totais?: boolean }} PedidoDeConsulta
 */

/** Os operadores que cada campo aceita, para a tela montar o filtro. @param {Record<string, any>} campo @returns {string[]} */
export const operadoresDoFiltro = (campo) => {
  const coluna = tipoDe(campo?.tipo)?.indice;
  if (!coluna) return [];
  return coluna === 'numero' || coluna === 'data' || tipoDe(campo.tipo)?.base === 'hora' ? ['igual', 'em', 'maior_igual', 'menor_igual', 'vazio'] : ['igual', 'em', 'vazio'];
};

/** As palavras que a busca procura, todas, em qualquer ordem; no meio delas, um sinal sozinho ("·", "-") não conta. @param {unknown} texto @returns {string[]} */
export const palavrasDaBusca = (texto) => {
  const partes = cortar(semAcento(texto), 100).split(' ').filter((p) => p && textoLimpo(p));
  const palavras = partes.filter((p) => /[\p{L}\p{N}]/u.test(p));
  return (palavras.length ? palavras : partes).slice(0, 8);
};

/** O valor do filtro no formato em que o índice guarda; `null` = não serve. @param {Record<string, any>} campo @param {any} v @returns {string|null} */
const valorDoFiltro = (campo, v) => {
  const { base, indice } = /** @type {any} */ (tipoDe(campo.tipo));
  if (indice === 'numero') {
    const n = typeof v === 'number' && Number.isSafeInteger(v) ? String(v) : v;
    return typeof n === 'string' && /^-?\d{1,14}(\.\d{1,8})?$/.test(n) ? n : null;
  }
  if (indice === 'data') {
    const texto = base === 'data' ? `${v}T00:00:00.000Z` : v;
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2}))?$/.test(v) || (base === 'data') !== (v.length === 10)) return null;
    const d = new Date(texto);
    return Number.isNaN(d.getTime()) || d.getUTCFullYear() > 9999 || (base === 'data' && d.toISOString().slice(0, 10) !== v) ? null : d.toISOString();
  }
  if (base === 'logico') return typeof v === 'boolean' ? (v ? 'sim' : 'nao') : null;
  if (typeof v !== 'string' || !v || v.length > 255 || !textoLimpo(v)) return null;
  return indice === 'codigo' ? (/^[A-Za-z0-9_-]{1,64}$/.test(v) ? v : null) : textoDoIndice(campo, v);
};

/**
 * @param {Record<string, any>} def @param {import('./acesso.js').GruposDaPessoa} grupos @param {PedidoDeConsulta} p
 * @returns {{ ok: true, consulta: Consulta }|{ ok: false, campo: string|null, mensagem: string }}
 */
export const prepararConsulta = (def, grupos, p) => {
  // Filtrar ou ordenar por campo que não se vê seria um jeito de descobrir o valor dele.
  const usavel = (/** @type {unknown} */ id) => {
    const c = typeof id === 'string' ? campoDe(def, id) : null;
    return c && c.aposentado !== true && podeVerCampo(c, grupos) && campoIndexado(c) ? c : null;
  };
  const nao = (/** @type {any} */ campo, /** @type {string} */ mensagem) => /** @type {const} */ ({ ok: false, campo: typeof campo === 'string' ? campo : null, mensagem });
  /** @type {FiltroConferido[]} */ const filtros = [];
  if ((p.filtros ?? []).length > LIMITES.filtros) return nao(null, `até ${LIMITES.filtros} filtros por vez`);
  for (const f of p.filtros ?? []) {
    const c = usavel(f?.campo);
    if (!c) return nao(f?.campo, 'este campo não pode ser usado para filtrar');
    if (!operadoresDoFiltro(c).includes(f.op)) return nao(f.campo, `"${c.rotulo}" não aceita este filtro`);
    const pedidos = f.op === 'vazio' ? [] : f.op === 'em' ? f.valor : [f.valor];
    if (!Array.isArray(pedidos) || pedidos.length > LIMITES.valoresNoFiltro || (f.op === 'em' && !pedidos.length)) return nao(f.campo, `escolha de 1 a ${LIMITES.valoresNoFiltro} valores em "${c.rotulo}"`);
    const valores = pedidos.map((v) => valorDoFiltro(c, v));
    if (valores.some((v) => v === null)) return nao(f.campo, `o valor do filtro em "${c.rotulo}" não está no formato certo`);
    filtros.push({ campo: c.id, coluna: /** @type {any} */ (tipoDe(c.tipo)).indice, op: /** @type {any} */ (f.op === 'igual' ? 'em' : f.op), valores: /** @type {string[]} */ (valores) });
  }
  const situacoes = p.situacoes ?? [];
  const daDefinicao = def.telas?.listagem?.ordem;
  const pedida = p.ordem ?? (daDefinicao && (ORDENS_DO_REGISTRO.includes(daDefinicao.campo) || usavel(daDefinicao.campo)) ? daDefinicao : { campo: 'numero', direcao: 'desc' });
  const campoDaOrdem = ORDENS_DO_REGISTRO.includes(pedida.campo) ? null : usavel(pedida.campo);
  if (!campoDaOrdem && !ORDENS_DO_REGISTRO.includes(pedida.campo)) return nao(pedida.campo, 'este campo não pode ser usado para ordenar');
  const coluna = campoDaOrdem ? /** @type {ColunaDoIndice} */ (tipoDe(campoDaOrdem.tipo)?.indice) : null;
  return {
    ok: true,
    consulta: {
      palavras: palavrasDaBusca(p.busca), situacoes, filtros,
      // Escolha e cadastro se ordenam pelo nome, não pelo código.
      ordem: { campo: pedida.campo, coluna: coluna === 'codigo' ? 'texto' : coluna, direcao: pedida.direcao === 'asc' ? 'asc' : 'desc' },
      totais: p.com_totais ? (def.telas?.listagem?.totais ?? []).filter((/** @type {string} */ id) => usavel(id)) : [],
    },
  };
};

/** @typedef {{ id: string, numero: number|null, situacao: string, criado_em: string, alterado_em?: string, valores: Record<string, any> }} RegistroNoAparelho */

/** Compara dois valores do índice; vazio sempre por último, em qualquer direção. @param {string|null} a @param {string|null} b @param {boolean} numero @param {number} sinal */
const comparar = (a, b, numero, sinal) => {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return sinal * (numero ? decimal.comparar(decimal.lerDecimal(a), decimal.lerDecimal(b)) : a < b ? -1 : 1);
};

/**
 * Aplica a consulta a registros que já estão na mão, cada um com o seu índice e o seu texto de busca.
 * @template {RegistroNoAparelho & { indice: Array<Record<string, any>>, busca: string }} R @param {R[]} registros @param {Consulta} consulta
 * @param {{ limite: number, cursor?: string|null }} pagina  `cursor`: id do último da página anterior
 * @returns {{ registros: R[], proximo: string|null, quantidade: number, totais: Record<string, string> }}
 */
export const consultarPeloIndice = (registros, consulta, { limite, cursor = null }) => {
  const { palavras, situacoes, filtros, ordem, totais } = consulta;
  const doCampo = (/** @type {R} */ r, /** @type {string} */ id) => r.indice.filter((l) => l.campo_id === id);
  const serve = (/** @type {R} */ r) => (!situacoes.length || situacoes.includes(r.situacao)) && palavras.every((p) => r.busca.includes(p)) && filtros.every((f) => {
    const valores = doCampo(r, f.campo).map((l) => l[f.coluna]);
    if (f.op === 'vazio') return !valores.length;
    if (f.op === 'em') return valores.some((v) => f.valores.some((x) => comparar(v, x, f.coluna === 'numero', 1) === 0));
    return valores.some((v) => { const c = comparar(v, f.valores[0], f.coluna === 'numero', 1); return f.op === 'maior_igual' ? c >= 0 : c <= 0; });
  });
  const sinal = ordem.direcao === 'asc' ? 1 : -1;
  const chave = (/** @type {R} */ r) => (ordem.campo === 'criado_em' ? r.criado_em : ordem.campo === 'atualizado_em' ? r.alterado_em ?? r.criado_em
    : ordem.coluna ? doCampo(r, ordem.campo)[0]?.[ordem.coluna] ?? null : null);
  // Sem número = ainda não subiu: é o mais novo de todos.
  const numero = (/** @type {R} */ r) => r.numero ?? Number.MAX_SAFE_INTEGER;
  const prontos = registros.filter(serve).map((r) => ({ r, k: chave(r) })).sort((a, b) => comparar(a.k, b.k, ordem.coluna === 'numero', sinal) || sinal * (numero(a.r) - numero(b.r)));
  const inicio = cursor ? prontos.findIndex((x) => x.r.id === cursor) + 1 : 0;
  const pagina = prontos.slice(inicio, inicio + limite).map((x) => x.r);
  return {
    registros: pagina, proximo: inicio + limite < prontos.length ? pagina[pagina.length - 1].id : null, quantidade: prontos.length,
    // O cancelado aparece na lista, mas não soma.
    totais: Object.fromEntries(totais.map((id) => [id, somar(prontos.filter((x) => x.r.situacao !== 'cancelado').map((x) => x.r.valores[id]))])),
  };
};

/**
 * A mesma consulta sobre o que o aparelho tem: ele não recebe índice, então o monta na hora.
 * @template {RegistroNoAparelho} R @param {Record<string, any>} def @param {R[]} registros @param {Consulta} consulta @param {{ limite: number, cursor?: string|null }} pagina
 */
export const consultarRegistros = (def, registros, consulta, pagina) => {
  const porId = new Map(registros.map((x) => [x.id, x]));
  const r = consultarPeloIndice(registros.map((x) => ({ ...x, indice: indiceDoRegistro(def, x.valores), busca: consulta.palavras.length ? buscaDoRegistro(def, x.valores, x.numero) : '' })), consulta, pagina);
  return { ...r, registros: r.registros.map((x) => /** @type {R} */ (porId.get(x.id))) };
};

/** @param {any[]} valores */
const somar = (valores) => decimal.escreverDecimal(valores.filter((v) => !vazio(v)).reduce((t, v) => decimal.somar(t, decimal.lerDecimal(String(v))), decimal.lerDecimal('0')));
