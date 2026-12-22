/**
 * D-PROD-711 — as palavras e a ordem do calendário e do campo de data.
 *
 * As palavras (meses, dias da semana, "dd/mm/aaaa") são do idioma da PESSOA; a ordem do dia e do mês e o primeiro dia
 * da semana são do país da EMPRESA. Em português do Brasil sai a lista escrita no código, igual à de sempre.
 */
import { lerPreferenciasRegionais } from './preferencias.js';
import { formatoAtual, moldeDaData } from './formato.js';
import { PAISES } from './paises.js';

const idioma = () => lerPreferenciasRegionais().idioma;
const emPortugues = () => idioma() === 'pt-BR';
const maiuscula = (/** @type {string} */ s) => s.charAt(0).toUpperCase() + s.slice(1);
/** @param {Date} d @param {Intl.DateTimeFormatOptions} o */
const palavra = (d, o) => d.toLocaleDateString(idioma(), { ...o, timeZone: 'UTC' }).replace(/\.$/, '');

/**
 * Os 12 meses no idioma da pessoa, no mesmo jeito da lista em português (maiúsculas e tamanho).
 * @param {readonly string[]} emPt a lista em português, que sai como está
 * @param {'long'|'short'} [tamanho]
 * @returns {readonly string[]}
 */
export const mesesNaTela = (emPt, tamanho = 'long') => {
  if (emPortugues()) return emPt;
  const gritado = emPt[0] === emPt[0].toUpperCase();
  const comInicial = emPt[0].charAt(0) !== emPt[0].charAt(0).toLowerCase();
  return emPt.map((_, i) => {
    const nome = palavra(new Date(Date.UTC(2026, i, 15)), { month: tamanho });
    return gritado ? nome.toUpperCase() : comInicial ? maiuscula(nome) : nome;
  });
};

/** "dezembro de 2026" no idioma da pessoa. @param {readonly string[]} mesesEmPt @param {number} mes 0 a 11 @param {number} ano */
export const mesEAno = (mesesEmPt, mes, ano) =>
  emPortugues() ? `${mesesEmPt[mes]} de ${ano}` : palavra(new Date(Date.UTC(ano, mes, 15)), { month: 'long', year: 'numeric' });

/** 0 = domingo, 1 = segunda, 6 = sábado, pelo país da empresa. */
export const primeiroDiaDaSemana = () => PAISES[formatoAtual().pais]?.semana ?? 0;

/**
 * Os 7 dias da semana, a começar pelo primeiro do país.
 * @param {readonly string[]} emPt a lista em português, a partir do domingo
 * @param {'short'|'narrow'} tamanho
 */
export const semanaNaTela = (emPt, tamanho) => {
  // 4 de janeiro de 2026 é um domingo.
  const dias = emPortugues() ? emPt : emPt.map((_, i) => maiuscula(palavra(new Date(Date.UTC(2026, 0, 4 + i)), { weekday: tamanho })));
  const inicio = primeiroDiaDaSemana();
  return [...dias.slice(inicio), ...dias.slice(0, inicio)];
};

/** Quantos dias do mês anterior aparecem antes do dia 1. @param {Date} primeiroDoMes */
export const diasAntesDoMes = (primeiroDoMes) => (primeiroDoMes.getDay() - primeiroDiaDaSemana() + 7) % 7;

/** "dd/mm/aaaa", "mm/dd/yyyy": o modelo mostrado no campo vazio. */
export const modeloDaData = () => {
  const { ordem, sinal } = moldeDaData();
  const letras = { dia: 'dd', mes: 'mm', ano: idioma().startsWith('en') ? 'yyyy' : 'aaaa' };
  return ordem.map((p) => letras[p]).join(sinal);
};

const dois = (/** @type {string|number} */ n) => String(n).padStart(2, '0');

/**
 * A data digitada na ordem da empresa → AAAA-MM-DD; "" quando não é um dia que existe. Ano com 2 dígitos é 20xx.
 * @param {string} texto @param {{ anoCompleto?: boolean }} [opcoes]
 */
export const lerDataDigitada = (texto, { anoCompleto = false } = {}) => {
  const { ordem, sinal } = moldeDaData();
  const pedacos = texto.split(sinal);
  if (pedacos.length !== 3) return '';
  const v = /** @type {Record<'dia'|'mes'|'ano', string>} */ (Object.fromEntries(ordem.map((p, i) => [p, pedacos[i]])));
  if (!/^\d{1,2}$/.test(v.dia) || !/^\d{1,2}$/.test(v.mes) || !(anoCompleto ? /^\d{4}$/ : /^\d{2,4}$/).test(v.ano)) return '';
  const ano = Number(v.ano) < 100 ? Number(v.ano) + 2000 : Number(v.ano);
  const iso = `${ano}-${dois(v.mes)}-${dois(v.dia)}`;
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) || d.getDate() !== Number(v.dia) ? '' : iso;
};

/** Só os dígitos digitados, com o sinal posto no lugar enquanto se escreve ("0512" → "05/12"). @param {string} bruto */
export const mascaraDaData = (bruto) => {
  const { ordem, sinal } = moldeDaData();
  let resto = bruto.replace(/\D/g, '').slice(0, 8);
  /** @type {string[]} */
  const pedacos = [];
  for (const p of ordem) {
    if (!resto) break;
    const n = p === 'ano' ? 4 : 2;
    pedacos.push(resto.slice(0, n));
    resto = resto.slice(n);
  }
  return pedacos.join(sinal);
};
