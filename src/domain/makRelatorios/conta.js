/**
 * A conta própria de um relatório (D-PROD-804): uma coluna que sai de outras duas, ou de uma e um número. Puro. A fórmula é a do
 * motor; a tela mostra e muda as que têm esta forma, e as maiores, montadas na conversa, ficam como estão.
 */
import { ehNumerico } from '../../../compartilhado/plataforma/index.js';
import { LIMITES_RELATORIO, agrupado, colunasDoRelatorio, conferirRelatorio, idDoGrupo } from '../../../compartilhado/plataforma/relatorios/definicao.js';
import { aplicarNoRelatorio } from '../../../compartilhado/plataforma/relatorios/alteracoes.js';
import { t } from '@/lib/i18n';
import { camposDo, faltaSeparar, paraVer } from './editor';
import { campoSeSoma } from './somas';

/** @typedef {import('./editor').OQueExiste} OQueExiste */
/** @typedef {{ campo: string }|{ valor: string }} Parte @typedef {{ op: string, a: Parte, b: Parte, nome: string, casas: number|null }} Conta @typedef {{ id: string, nome: string, tipo: string }} Possivel */
export const CONTAS = Object.freeze(['dividir', 'multiplicar', 'somar', 'subtrair', 'percentual', 'dias_entre']);
/** Um número escrito no lugar de uma coluna. */
export const NUMERO = '#numero';
/** O item do menu de colunas que abre a conta. */
export const CONTA_PROPRIA = '#conta';

/** @param {string} op */
export const nomeDaOperacao = (op) => ({
  dividir: () => t('reports.dividido', '÷ dividido por'), multiplicar: () => t('reports.vezes', '× vezes'), somar: () => t('reports.maisConta', '+ mais'), subtrair: () => t('reports.menosConta', '− menos'),
  percentual: () => t('reports.porCentoDe', '% de quanto é de'), dias_entre: () => t('reports.diasAte', 'dias até'),
})[op]?.() ?? op;

/** @param {any} p @returns {Parte|null} */
const parte = (p) => (typeof p?.campo === 'string' && Object.keys(p).length === 1 ? { campo: p.campo } : typeof p?.valor === 'string' && Object.keys(p).length === 1 ? { valor: p.valor } : null);
/** A conta de uma coluna já montada, se a tela sabe mostrar. @param {any} c @returns {Conta|null} */
export const lerConta = (c) => {
  const f = c?.formula;
  if (!f || !CONTAS.includes(f.op) || !Array.isArray(f.args) || f.args.length !== 2 || Object.keys(f).length !== 2) return null;
  const [a, b] = f.args.map(parte);
  return a && b ? { op: f.op, a, b, nome: c.nome ?? '', casas: c.casas ?? null } : null;
};

/** O que pode entrar na conta: no agrupado, as colunas que vêm antes; na lista, os campos. @param {any} doc @param {OQueExiste} existe @param {string|null} id a coluna que se muda @returns {Possivel[]} */
export const partesPossiveis = (doc, existe, id) => {
  const serve = (/** @type {any} */ c) => ehNumerico(c.tipo) || c.tipo === 'data';
  if (!agrupado(doc)) return paraVer(camposDo(doc, existe)).filter(serve);
  const ate = id ? doc.colunas.findIndex((/** @type {any} */ c) => c.id === id) : doc.colunas.length;
  return colunasDoRelatorio({ ...doc, colunas: doc.colunas.slice(0, ate) }, existe).filter((c) => !c.grupo && serve(c));
};
/** As contas que dá para montar com o que há. @param {Possivel[]} partes @returns {string[]} */
export const operacoesPossiveis = (partes) => CONTAS.filter((op) => (op === 'dias_entre' ? partes.filter((p) => p.tipo === 'data').length > 1 : partes.some((p) => ehNumerico(p.tipo))));
/** O que cabe em cada lado: datas numa conta de dias, números nas outras. @param {Possivel[]} partes @param {string} op */
export const queCabem = (partes, op) => partes.filter((p) => (op === 'dias_entre' ? p.tipo === 'data' : ehNumerico(p.tipo)));

/** Por onde começar. @param {any} doc @param {OQueExiste} existe @returns {Conta} */
export const contaNova = (doc, existe) => {
  const partes = partesPossiveis(doc, existe, null);
  const [op] = operacoesPossiveis(partes);
  // Dinheiro por quantidade é a conta que mais se pede.
  const dinheiro = partes.find((p) => /** @type {any} */ (p).grandeza === 'dinheiro' || /** @type {any} */ (p).grandeza?.dinheiro);
  return comOperacao({ op: '', a: { campo: op === 'dividir' ? dinheiro?.id ?? '' : '' }, b: { campo: '' }, nome: '', casas: null }, op, partes);
};
/** Troca a operação; o lado que não serve mais dá lugar ao primeiro que serve. @param {Conta} conta @param {string} op @param {any[]} partes @returns {Conta} */
export const comOperacao = (conta, op, partes) => {
  const cabem = queCabem(partes, op);
  const fica = (/** @type {any} */ p, /** @type {any} */ outro) => (p.valor !== undefined ? op !== 'dias_entre' : cabem.some((c) => c.id === p.campo)) ? p : outro;
  const a = fica(conta.a, { campo: cabem[0]?.id ?? '' });
  const segundo = cabem.find((c) => c.id !== /** @type {any} */ (a).campo);
  return { ...conta, op, a, b: fica(conta.b, segundo ? { campo: segundo.id } : { valor: '' }) };
};

/** O título de quem não escreveu um. @param {Conta} conta @param {any[]} partes @param {(v: string) => string} escrever o número como a pessoa lê */
export const tituloDaConta = ({ op, a, b }, partes, escrever) => {
  const nome = (/** @type {any} */ p) => (p.campo !== undefined ? partes.find((c) => c.id === p.campo)?.nome ?? '' : escrever(p.valor));
  const [x, y] = [nome(a), nome(b)];
  const titulo = {
    dividir: () => ('campo' in b ? t('reports.tituloDividir', '{{a}} por {{b}}', { a: x, b: y }) : `${x} ÷ ${y}`), multiplicar: () => `${x} × ${y}`, somar: () => `${x} + ${y}`, subtrair: () => `${x} − ${y}`,
    percentual: () => t('reports.tituloPercentual', '{{a}} em % de {{b}}', { a: x, b: y }), dias_entre: () => t('reports.tituloDias', 'Dias de {{a}} até {{b}}', { a: x, b: y }),
  }[op]?.() ?? '';
  return titulo.length > LIMITES_RELATORIO.titulo ? `${titulo.slice(0, LIMITES_RELATORIO.titulo - 1).trimEnd()}…` : titulo;
};

/** Somar no fim só o que se soma: preço vezes quantidade, sim; preço de um dividido pelo outro, não. @param {Conta} conta @param {any[]} partes */
const temTotal = ({ op, a, b }, partes) => {
  const soma = (/** @type {any} */ p) => { const c = partes.find((x) => x.id === p.campo); return Boolean(c && campoSeSoma(c)); };
  return op === 'multiplicar' ? soma(a) || soma(b) : (op === 'somar' || op === 'subtrair') && soma(a) && soma(b);
};
/**
 * A coluna pronta e o que impede, já conferida pelo servidor da mesma forma que ele confere ao guardar.
 * @param {any} doc @param {OQueExiste} existe @param {string|null} id nulo: coluna nova @param {Conta} conta @param {string} padrao o título de quem não escreveu um
 * @returns {{ alteracoes: any[], problema: string }}
 */
export const montarConta = (doc, existe, id, conta, padrao) => {
  if ([conta.a, conta.b].some((p) => ('campo' in p ? !p.campo : !p.valor))) return { alteracoes: [], problema: t('reports.faltaUmLado', 'Diga os dois lados da conta.') };
  const usados = new Set([...doc.grupos.map(idDoGrupo), ...doc.colunas.map((/** @type {any} */ c) => c.id)]);
  let novo = id ?? 'conta';
  for (let n = 2; !id && usados.has(novo); n += 1) novo = `conta_${n}`;
  const antes = doc.colunas.find((/** @type {any} */ c) => c.id === id);
  const formula = { op: conta.op, args: [conta.a, conta.b] };
  // O total que servia à conta de antes não serve a outra: quantidade vezes preço se soma, um dividido pelo outro não.
  const mesma = antes && JSON.stringify(antes.formula) === JSON.stringify(formula);
  const total = agrupado(doc) ? undefined : mesma ? antes.total : !faltaSeparar(doc, existe) && temTotal(conta, partesPossiveis(doc, existe, id)) ? 'soma' : undefined;
  const coluna = { id: novo, nome: conta.nome.trim() || padrao, formula, ...(conta.casas === null ? {} : { casas: conta.casas }), ...(total ? { total } : {}) };
  const alteracoes = [{ op: 'coluna', coluna }];
  const r = /** @type {any} */ (aplicarNoRelatorio(doc, alteracoes));
  if (!r.ok) return { alteracoes: [], problema: r.problemas?.[0]?.mensagem ?? '' };
  const onde = `colunas[${r.definicao.colunas.findIndex((/** @type {any} */ c) => c.id === novo)}]`;
  return { alteracoes, problema: conferirRelatorio(r.definicao, { existe, daTela: true }).problemas.find((p) => p.caminho === onde || p.caminho?.startsWith(`${onde}.`))?.mensagem ?? '' };
};
