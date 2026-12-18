/**
 * D-PROD-619 — MAK IA: achar cadastro pelo nome falado.
 *
 * A transcrição da voz troca número por palavra ("pasto três"), come acento e erra
 * letra ("invernada do corego"). Aqui o nome dito vira uma forma comparável e é
 * pontuado contra os nomes do cadastro (0 a 1). Só texto: quem lê o banco é a
 * ferramenta `achar_por_nome` (assistenteFerramentas.js), sempre no tenant da sessão.
 */

import { normalizar } from './assistenteFiltros.js';

const UNIDADES = Object.freeze({
  zero: 0, um: 1, uma: 1, primeiro: 1, primeira: 1, dois: 2, duas: 2, segundo: 2, segunda: 2, tres: 3, terceiro: 3, terceira: 3,
  quatro: 4, quarto: 4, quarta: 4, cinco: 5, quinto: 5, quinta: 5, seis: 6, meia: 6, sexto: 6, sexta: 6, sete: 7, setimo: 7, setima: 7,
  oito: 8, oitavo: 8, oitava: 8, nove: 9, nono: 9, nona: 9, dez: 10, decimo: 10, decima: 10, onze: 11, doze: 12, treze: 13,
  catorze: 14, quatorze: 14, quinze: 15, dezesseis: 16, dezessete: 17, dezoito: 18, dezenove: 19,
});
const DEZENAS = Object.freeze({ vinte: 20, trinta: 30, quarenta: 40, cinquenta: 50, sessenta: 60, setenta: 70, oitenta: 80, noventa: 90 });
const CENTENAS = Object.freeze({ cem: 100, cento: 100, duzentos: 200, trezentos: 300, quatrocentos: 400, quinhentos: 500 });

/** Palavras que não ajudam a distinguir um cadastro do outro. */
const VAZIAS = new Set(['o', 'a', 'os', 'as', 'do', 'da', 'dos', 'das', 'de', 'no', 'na', 'nos', 'nas', 'e', 'em', 'numero', 'n', 'n.', 'nº']);

/**
 * Números falados viram algarismos: "pasto vinte e três" → "pasto 23"; "lote um" → "lote 1".
 * @param {string} texto já normalizado (sem acento, minúsculo)
 */
export const numerosEmAlgarismos = (texto) => {
  const palavras = texto.split(/\s+/).filter(Boolean);
  const saida = [];
  for (let i = 0; i < palavras.length; i += 1) {
    const p = palavras[i];
    const ehNumero = (w) => w in UNIDADES || w in DEZENAS || w in CENTENAS;
    if (!ehNumero(p)) {
      saida.push(p);
      continue;
    }
    let total = 0;
    let j = i;
    while (j < palavras.length) {
      const w = palavras[j];
      if (w in CENTENAS) total += CENTENAS[w];
      else if (w in DEZENAS) total += DEZENAS[w];
      else if (w in UNIDADES) total += UNIDADES[w];
      else break;
      // "vinte e três": o "e" entre dois números junta os dois.
      if (palavras[j + 1] === 'e' && palavras[j + 2] && ehNumero(palavras[j + 2])) j += 2;
      else j += 1;
    }
    saida.push(String(total));
    i = j - 1;
  }
  return saida.join(' ');
};

/** Forma comparável: sem acento, sem pontuação, números em algarismos, sem palavras vazias. @param {unknown} s */
export const formaDoNome = (s) => {
  const base = normalizar(s).replace(/[^a-z0-9\s]/g, ' ').replace(/\s+/g, ' ').trim();
  return numerosEmAlgarismos(base)
    .split(' ')
    .filter((p) => p && !VAZIAS.has(p))
    // "03" e "3" são o mesmo pasto.
    .map((p) => (/^\d+$/.test(p) ? String(Number(p)) : p))
    .join(' ');
};

/** Distância de edição (Levenshtein), limitada a textos curtos. @param {string} a @param {string} b */
export const distancia = (a, b) => {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let antes = Array.from({ length: b.length + 1 }, (_, k) => k);
  for (let i = 1; i <= a.length; i += 1) {
    const agora = [i];
    for (let k = 1; k <= b.length; k += 1) {
      agora[k] = Math.min(antes[k] + 1, agora[k - 1] + 1, antes[k - 1] + (a[i - 1] === b[k - 1] ? 0 : 1));
    }
    antes = agora;
  }
  return antes[b.length];
};

const parecida = (a, b) => 1 - distancia(a, b) / Math.max(a.length, b.length, 1);

/**
 * Quanto o nome dito parece com o do cadastro, de 0 a 1.
 * Número diferente nunca casa ("pasto 3" não é "pasto 13").
 * @param {string} dito forma do nome dito (formaDoNome)
 * @param {string} cadastro forma do nome do cadastro (formaDoNome)
 */
export const notaDoNome = (dito, cadastro) => {
  if (!dito || !cadastro) return 0;
  if (dito === cadastro) return 1;
  const pd = dito.split(' ');
  const pc = cadastro.split(' ');
  const numD = pd.filter((p) => /^\d+$/.test(p));
  const numC = pc.filter((p) => /^\d+$/.test(p));
  if (numD.length && numC.length && !numD.every((n) => numC.includes(n))) return 0;
  if (numD.length && !numC.length) return 0;
  // Cada palavra dita acha a palavra mais parecida do cadastro.
  const letrasD = pd.filter((p) => !/^\d+$/.test(p));
  const letrasC = pc.filter((p) => !/^\d+$/.test(p));
  const porPalavra = letrasD.map((p) => Math.max(0, ...letrasC.map((c) => (c.startsWith(p) && p.length >= 3 ? 0.95 : parecida(p, c)))));
  const media = porPalavra.length ? porPalavra.reduce((s, v) => s + v, 0) / porPalavra.length : 1;
  // Palavras do cadastro que ninguém disse pesam pouco ("pasto 3" acha "Pasto 3 do Córrego").
  const sobra = Math.max(0, letrasC.length - letrasD.length) * 0.03;
  const inteiro = parecida(dito, cadastro);
  return Math.round(Math.max(0, Math.max(media - sobra, inteiro)) * 1000) / 1000;
};

/** Nota mínima para entrar na lista de candidatos. */
export const NOTA_MINIMA = 0.6;

/**
 * Os cadastros mais parecidos com o nome dito, melhor primeiro.
 * @template {{ nome: string }} T
 * @param {string} dito @param {T[]} itens @param {number} [limite]
 * @returns {(T & { nota: number })[]}
 */
export const melhoresNomes = (dito, itens, limite = 5) => {
  const forma = formaDoNome(dito);
  return itens
    .map((it) => ({ ...it, nota: notaDoNome(forma, formaDoNome(it.nome)) }))
    .filter((it) => it.nota >= NOTA_MINIMA)
    .sort((x, y) => y.nota - x.nota || x.nome.localeCompare(y.nome))
    .slice(0, limite);
};
