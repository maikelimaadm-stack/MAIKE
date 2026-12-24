/**
 * O número que ganha cor no relatório (D-PROD-848). Chave opcional do documento:
 *
 *   destaques?: [{ coluna, quando: 'a_partir' | 'abaixo', valor: '5000', cor: 'verde' | 'amarelo' | 'vermelho' }]
 *
 * Vale para cada linha, e para cada célula do cruzado; nunca para subtotal e total, que juntam várias e passariam sempre. Quando
 * mais de um serve, fica o de valor mais perto do número: de 5 mil amarelo e de 10 mil vermelho, 12 mil é vermelho.
 */
import { ehNumerico } from '../index.js';
import { absoluto, comparar, lerDecimal, subtrair } from '../decimal.js';

export const QUANDO_DESTACA = Object.freeze(['a_partir', 'abaixo']);
export const CORES_DO_DESTAQUE = Object.freeze(['verde', 'amarelo', 'vermelho']);
/** Três faixas para cada um dos números que se costuma olhar. */
export const LIMITE_DE_DESTAQUES = 12;
const NUMERO = /^-?\d{1,12}(\.\d{1,6})?$/;
const CHAVES = Object.freeze(['coluna', 'quando', 'valor', 'cor']);
const ehObjeto = (/** @type {any} */ v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/** @typedef {{ coluna: string, quando: 'a_partir'|'abaixo', valor: string, cor: 'verde'|'amarelo'|'vermelho' }} Destaque */

/** @param {any} doc @param {readonly import('./colunas.js').ColunaPronta[]} colunas @param {{ barra: (codigo: string, caminho: string, mensagem: string) => void, falta: (codigo: string, caminho: string, mensagem: string) => void, daTela?: boolean }} anotar */
export const conferirDestaques = (doc, colunas, { barra, falta, daTela = false }) => {
  const { destaques } = doc;
  if (!Array.isArray(destaques) || destaques.length > LIMITE_DE_DESTAQUES) { barra('formato', 'destaques', `destaques: uma lista de até ${LIMITE_DE_DESTAQUES}`); return; }
  const vistos = new Set();
  destaques.forEach((d, i) => {
    const onde = `destaques[${i}]`;
    if (!ehObjeto(d) || typeof d.coluna !== 'string' || !QUANDO_DESTACA.includes(d.quando) || !CORES_DO_DESTAQUE.includes(d.cor) || typeof d.valor !== 'string' || !NUMERO.test(d.valor) || (!daTela && Object.keys(d).length !== CHAVES.length)) {
      barra('formato', onde, `o destaque é { coluna, quando: ${QUANDO_DESTACA.join(' ou ')}, valor, cor: ${CORES_DO_DESTAQUE.join(', ')} }, com o número em texto`);
      return;
    }
    const chave = JSON.stringify([d.coluna, d.quando, Number(d.valor)]);
    if (vistos.has(chave)) falta('repetido', onde, 'dois destaques da mesma coluna com o mesmo valor');
    vistos.add(chave);
    if (!colunas.length) return;
    const c = colunas.find((x) => x.id === d.coluna);
    if (!c || c.grupo) falta('campo_desconhecido', `${onde}.coluna`, `não há a coluna ${d.coluna} para destacar`);
    else if (!ehNumerico(c.tipo)) falta('conta', `${onde}.coluna`, `"${c.nome}" não é um número: só número se destaca`);
  });
};

/** A cor de um número, ou `null`. @param {readonly Destaque[]|null|undefined} destaques @param {string} coluna @param {any} valor como o relatório o traz @returns {Destaque['cor']|null} */
export const corDoNumero = (destaques, coluna, valor) => {
  const meus = (destaques ?? []).filter((d) => d.coluna === coluna);
  const n = meus.length && (valor ?? null) !== null && valor !== '' ? lerDecimal(String(valor)) : null;
  if (!n) return null;
  /** @type {{ cor: Destaque['cor'], longe: any }|null} */
  let melhor = null;
  for (const d of meus) {
    const limite = lerDecimal(d.valor);
    if ((comparar(n, limite) >= 0) !== (d.quando === 'a_partir')) continue;
    const longe = absoluto(subtrair(n, limite));
    if (!melhor || comparar(longe, melhor.longe) < 0) melhor = { cor: d.cor, longe };
  }
  return melhor?.cor ?? null;
};
