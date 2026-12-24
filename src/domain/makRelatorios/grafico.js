/**
 * O gráfico na tela (D-PROD-799): a escala, os nomes do eixo e o que fica escrito. O número que a pessoa lê continua sendo o
 * texto exato do servidor; aqui ele só vira altura e largura.
 */
import { t } from '@/lib/i18n';
import { localeDaEmpresa } from '@/lib/regional/formato';
import { valorNaTela } from './valores';
import { OUTROS } from '../../../compartilhado/plataforma/relatorios/grafico.js';

/** @typedef {import('../../../compartilhado/plataforma/relatorios/grafico.js').GraficoPronto} GraficoPronto @typedef {import('./valores').ColunaPronta} ColunaPronta */

/** A altura de um valor; sem valor, `null`. @param {string|null|undefined} v */
export const altura = (v) => ((v ?? null) === null ? null : Number(v));

/** Marcas redondas que cobrem os valores, sempre com o zero. @param {number[]} valores @param {number} [quantas] @returns {number[]} */
export const marcasDoEixo = (valores, quantas = 4) => {
  const [min, max] = [Math.min(0, ...valores), Math.max(0, ...valores)];
  const bruto = (max - min || 1) / quantas;
  const base = 10 ** Math.floor(Math.log10(bruto));
  const passo = base * ([1, 2, 2.5, 5, 10].find((m) => bruto <= m * base) ?? 10);
  const r = [];
  for (let n = Math.floor(min / passo + 1e-9); n * passo < max + passo * 0.999; n += 1) r.push(Number((n * passo).toPrecision(12)));
  return r.length > 1 ? r : [0, passo];
};
/** Uma marca do eixo, curta: 12 mil, 3,4 mi. @param {number} n */
export const marcaNaTela = (n) => new Intl.NumberFormat(localeDaEmpresa(), Math.abs(n) >= 10_000 ? { notation: 'compact', maximumFractionDigits: 1 } : { maximumFractionDigits: 2 }).format(n);

const MESES_CURTOS = 7;
/** O nome de um ponto do eixo. O mês sai curto (dez/26): no gráfico há espaço para poucos. @param {ColunaPronta|undefined} c @param {any} v */
export const nomeDoPonto = (c, v) => {
  if (v === OUTROS) return t('reports.outros', 'Outros');
  if (c?.tipo === 'data' && typeof v === 'string' && v.length === MESES_CURTOS) return `${new Intl.DateTimeFormat(localeDaEmpresa(), { month: 'short', timeZone: 'UTC' }).format(new Date(`${v}-01T00:00:00Z`)).replace('.', '')}/${v.slice(2, 4)}`;
  return (c && valorNaTela(c, v, undefined)) || t('reports.naoInformado', 'Não informado');
};
/** As séries com nome e cor. A cor é da posição, e "Outros" é sempre cinza. @param {GraficoPronto} g @param {readonly ColunaPronta[]} colunas */
export const seriesNaTela = (g, colunas) => {
  const separa = colunas.find((c) => c.id === g.separa);
  return g.series.map((s, i) => ({ ...s, titulo: g.separa ? nomeDoPonto(separa, s.nome) : String(s.nome ?? ''), cor: s.id === OUTROS ? 'outros' : String(i + 1), medida: colunas.find((c) => c.id === s.coluna) }));
};

const SEM_DESENHO = Object.freeze(/** @type {Record<string, () => string>} */ ({
  UNIDADES_MISTURADAS: () => t('reports.graficoUnidades', 'Há unidades ou moedas diferentes, que não cabem no mesmo gráfico. Filtre por uma só.'),
  VALOR_NEGATIVO: () => t('reports.graficoNegativo', 'Há valor negativo, que não vira fatia. Escolha colunas ou barras.'),
  GRUPOS_DEMAIS: () => t('reports.graficoGrupos', 'São grupos demais para esta conta. Deixe um ou dois.'),
  SEM_DADOS: () => t('reports.graficoVazio', 'Nada para desenhar neste período.'),
}));
/** Por que não há desenho. @param {string} motivo */
export const porQueNaoDesenha = (motivo) => (SEM_DESENHO[motivo] ?? SEM_DESENHO.SEM_DADOS)();

/** Um nome que não cabe termina em reticências; o inteiro aparece ao tocar. @param {string} s @param {number} letras */
export const encurtar = (s, letras) => (s.length > letras ? `${s.slice(0, Math.max(1, letras - 1)).trimEnd()}…` : s);
