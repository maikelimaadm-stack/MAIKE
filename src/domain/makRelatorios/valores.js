/**
 * Relatórios na tela (D-PROD-738) — um valor escrito no formato da fazenda. O número chega exato, em texto, e vai direto ao
 * formatador: não passa por conta nenhuma aqui. O que não tem valor diz por quê, e nunca vira zero.
 */
import { t } from '@/lib/i18n';
import { nomeDaOpcao } from '@/domain/makAutomacoes/palavras';
import { dataHoraNaTela, diaNaTela, localeDaEmpresa, moedaDaEmpresa } from '@/lib/regional/formato';
import { ehNumerico } from '../../../compartilhado/plataforma/index.js';
import { grandezaDoCampo } from '../../../compartilhado/plataforma/campos.js';
import { unidadeCanonica, unidadeEscrita } from '../../../compartilhado/plataforma/grandezas.js';

/** @typedef {import('../../../compartilhado/plataforma/relatorios/definicao.js').ColunaPronta} ColunaPronta @typedef {import('../../../compartilhado/plataforma/relatorios/montar.js').LinhaPronta} LinhaPronta */

/** @type {Map<string, Intl.NumberFormat>} */
const prontos = new Map();
const formatador = (/** @type {Intl.NumberFormatOptions} */ o) => {
  const chave = JSON.stringify([localeDaEmpresa(), o]);
  const f = prontos.get(chave) ?? new Intl.NumberFormat(localeDaEmpresa(), o);
  prontos.set(chave, f);
  return f;
};
/** @param {string} v @param {Intl.NumberFormatOptions} o */
const escrever = (v, o) => formatador(o).format(/** @type {any} */ (v));
const casasNoValor = (/** @type {string} */ v) => (v.split('.')[1] ?? '').replace(/0+$/, '').length;
const CASAS_NA_TELA = 2;

/** @param {string} v @param {string} moeda */
export const dinheiro = (v, moeda) => { try { return escrever(v, { style: 'currency', currency: moeda }); } catch { return `${escrever(v, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${moeda}`; } };
/** Porcentagem; a que é de variação leva o sinal. @param {string} v @param {boolean} comSinal */
export const porcento = (v, comSinal) => `${escrever(v, { minimumFractionDigits: 1, maximumFractionDigits: 1, ...(comSinal ? { signDisplay: 'exceptZero' } : {}) }).replace('-', '−')}%`;

const POR_QUE = Object.freeze(/** @type {Record<string, () => string>} */ ({ UNIDADES_MISTURADAS: () => t('reports.unidadesDiferentes', 'Unidades diferentes'), MOEDAS_MISTURADAS: () => t('reports.moedasDiferentes', 'Moedas diferentes') }));

/** O mês e o ano de um grupo não são um dia. @param {string} v */
const parteDaData = (v) => (v.length === 10 ? diaNaTela(v) : v.length === 7 ? `${v.slice(5)}/${v.slice(0, 4)}` : v);

/** @param {ColunaPronta} c @param {any} v @param {string|undefined} unidade a unidade ou a moeda da linha @returns {string} */
export const valorNaTela = (c, v, unidade) => {
  if ((v ?? null) === null || v === '') return '';
  if (c.porcento) return porcento(String(v), c.porcento === 'variacao');
  if (ehNumerico(c.tipo)) {
    const g = grandezaDoCampo(/** @type {any} */ (c));
    const texto = String(v);
    if (g.dinheiro) {
      const { dinheiro: _d, ...resto } = g;
      const por = unidadeEscrita(unidadeCanonica(resto));
      return `${dinheiro(texto, unidade || moedaDaEmpresa())}${por.startsWith('1/') ? por.slice(1) : por ? ` ${por}` : ''}`;
    }
    const nome = unidade || c.unidade || (c.unidade_de ? '' : unidadeCanonica(g));
    const numero = escrever(texto, { maximumFractionDigits: CASAS_NA_TELA, minimumFractionDigits: Math.min(CASAS_NA_TELA, casasNoValor(texto)) });
    return nome && !['cab', 'dia'].includes(nome) ? `${numero} ${unidadeEscrita(nome)}` : numero;
  }
  if (c.tipo === 'data') return parteDaData(String(v));
  if (c.tipo === 'instante') return dataHoraNaTela(new Date(v), { dateStyle: 'short', timeStyle: 'short' });
  if (c.tipo === 'booleano') return v ? t('common.sim', 'Sim') : t('common.nao', 'Não');
  return c.tipo === 'opcao' ? nomeDaOpcao(String(v)) : String(v);
};
/** O valor de uma coluna numa linha; vazio com motivo que a pessoa resolve mostra o motivo. @param {ColunaPronta} c @param {LinhaPronta} l */
export const celulaNaTela = (c, l) => {
  if (l.tipo === 'total' && c.total === 'contagem') return t('reports.comValor', '{{n}} com valor', { n: String(l.valores[c.id] ?? 0) });
  return valorNaTela(c, l.valores[c.id], l.unidades[c.id]) || POR_QUE[l.motivos[c.id]]?.() || '';
};
/** A unidade que já vai escrita ao lado do número não precisa de coluna. @param {readonly ColunaPronta[]} colunas */
export const colunasNaTela = (colunas) => colunas.filter((c) => !c.grupo || !colunas.some((x) => !x.grupo && x.unidade_de === c.campo));

/** O indicador como o servidor o devolve. @param {{ valor: string|null, moeda?: string|null, unidade?: string|null, casas?: number }} i @param {string|null} [valor] outro valor do mesmo indicador (o de antes) */
export const indicadorNaTela = (i, valor = i.valor) => {
  if ((valor ?? null) === null) return '';
  if (i.moeda) return dinheiro(String(valor), i.moeda);
  const casas = Math.min(i.casas ?? 0, CASAS_NA_TELA);
  const numero = escrever(String(valor), { minimumFractionDigits: Math.min(casas, casasNoValor(String(valor))), maximumFractionDigits: casas });
  return i.unidade === '%' ? `${numero}%` : i.unidade && !['cab', 'dia'].includes(i.unidade) ? `${numero} ${i.unidade}` : numero;
};
/** O que subir quer dizer, só onde não há dúvida: gasto, morte e atraso subindo é ruim; receita e nascimento, bom. O resto não ganha cor. */
const BOM_SE = Object.freeze(/** @type {Record<string, 1|-1>} */ ({
  'patrimonio.custo_combustivel': -1, 'patrimonio.litros_por_hora': -1, 'patrimonio.horas_paradas': -1, 'patrimonio.km_por_litro': 1, 'patrimonio.disponibilidade': 1,
  'financeiro.recebido': 1, 'rebanho.mortes': -1, 'rebanho.mortalidade': -1, 'rebanho.nascimentos': 1, 'rebanho.natalidade': 1, 'atividades.area_trabalhada': 1,
}));
/** @param {string} id @param {string|null|undefined} variacao @returns {'bom'|'ruim'|null} */
export const sentidoDaVariacao = (id, variacao) => {
  const v = Number(variacao ?? 0);
  return !v || !BOM_SE[id] ? null : Math.sign(v) === BOM_SE[id] ? 'bom' : 'ruim';
};
