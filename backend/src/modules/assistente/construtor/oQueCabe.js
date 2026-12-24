/**
 * MAK IA — o vocabulário da criação do tamanho que a IA lê (D-PROD-833). Quem cria muitos controles tem muitas listas de
 * dados, fatos e lançamentos: a resposta passava do limite e era cortada no meio, e a IA montava sem ver o que faltou.
 *
 * Primeiro o mesmo em menos letras; depois sai o que só ajuda; por último as listas ficam menores, e a resposta diz de qual
 * faltou quanto. O resto se acha com `procurar`. Puro.
 */
import { ehObjeto, semAcento } from '../../../../../compartilhado/makStudio/index.js';

/** O que a IA lê de uma vez: acima disto a resposta seria cortada no meio, e ela leria uma lista pela metade. */
const LETRAS = 14_500;
/** As listas que crescem com o que a conta tem. */
const LISTAS = Object.freeze(['dados', 'fatos', 'lancamentos_que_deixa_prontos', 'cadastros', 'modulos', 'indicadores', 'relatorios_do_aviso', 'relatorios', 'ja_existem', 'pessoas']);
const MINIMO = 8;

const emLinha = (/** @type {any} */ v) => (Array.isArray(v) ? v.map((x) => (ehObjeto(x) ? JSON.stringify(x) : x)).join(', ') : ehObjeto(v) ? JSON.stringify(v) : String(v));
/** "financeiro.titulos: Contas a pagar e a receber (situacao: publicado)". @param {any} o @returns {any} */
const curto = (o) => {
  if (!ehObjeto(o)) return o;
  const { nome, ...resto } = o;
  const [codigo, ...mais] = Object.entries(resto);
  if (!codigo) return nome;
  const extras = mais.map(([k, v]) => (v === true ? k : v === false ? `não ${k}` : `${k}: ${emLinha(v)}`)).join('; ');
  return `${codigo[1]}${nome === undefined ? '' : `: ${nome}`}${extras ? ` (${extras})` : ''}`;
};
/** Os três fatos de um controle criado numa linha só: "studio.x.(criado|alterado|excluido): Pragas". @param {any[]} fatos */
const fatosCurtos = (fatos) => {
  /** @type {Map<string, any[]>} */ const porControle = new Map();
  for (const f of fatos) { const base = /^(studio\..+)\.[a-z_]+$/.exec(String(f?.id))?.[1] ?? String(f?.id); porControle.set(base, [...(porControle.get(base) ?? []), f]); }
  return [...porControle].map(([base, l]) => (l.length === 1 ? curto(l[0]) : `${base}.(${l.map((f) => f.id.slice(base.length + 1)).join('|')}): ${String(l[0].nome).replace(/:[^:]*$/, '')} (registro_de: ${base})`));
};
/** Um campo numa linha: "c_praga: Praga (lista: o_formiga, o_lagarta)". @param {any} c @returns {string} */
const campoCurto = (c) => {
  const dentro = Array.isArray(c.opcoes) ? c.opcoes.slice(0, 12).map((/** @type {any} */ o) => o?.id ?? o) : Array.isArray(c.campos) ? c.campos.map(campoCurto) : [];
  return `${c.id}: ${c.rotulo ?? c.nome} (${c.tipo}${c.aposentado ? ', retirado' : ''}${dentro.length ? `: ${dentro.join(', ')}${c.opcoes?.length > 12 ? '…' : ''}` : ''})`;
};

/** Tira do vocabulário o que menos faz falta até caber; por último, os detalhes de cada campo. O que saiu é dito. @param {any} v @param {number} [letras] */
export const queCabe = (v, letras = LETRAS) => {
  const cabe = () => JSON.stringify(v).length <= letras;
  const tirar = (/** @type {string} */ k) => { if (!cabe()) v = Object.fromEntries(Object.entries(v).filter(([x]) => x !== k)); };
  const comNota = (/** @type {string} */ nota) => { v = { ...v, observacao: [v.observacao, nota].filter(Boolean).join(' ') }; };
  if (cabe()) return v;
  const listas = LISTAS.filter((k) => Array.isArray(v[k]));
  v = { ...v, ...(listas.length ? { formato: 'nas listas, cada linha é "código: nome"; (a|b) são os finais do código, um por vez' } : {}), ...Object.fromEntries(listas.map((k) => [k, k === 'fatos' ? fatosCurtos(v[k]) : v[k].map(curto)])), ...(Array.isArray(v.campos_de) ? { campos_de: v.campos_de.map((/** @type {any} */ f) => ({ ...f, campos: (f.campos ?? []).map(campoCurto) })) } : {}) };
  ['exemplo', 'icones', ...(v.atual ? ['categorias', 'nao_da'] : [])].forEach(tirar);
  if (cabe()) return v;

  const inteiras = Object.fromEntries(listas.map((k) => [k, v[k].length]));
  const RESERVA = 60 + 40 * listas.length + 160;
  for (;;) {
    const maior = listas.filter((k) => v[k].length > MINIMO).sort((a, b) => JSON.stringify(v[b]).length - JSON.stringify(v[a]).length)[0];
    if (!maior || JSON.stringify(v).length + RESERVA <= letras) break;
    v = { ...v, [maior]: v[maior].slice(0, Math.max(MINIMO, Math.floor(v[maior].length * 0.95) - 1)) };
  }
  const cortadas = listas.filter((k) => v[k].length < inteiras[k]);
  if (cortadas.length) comNota(`Não veio tudo: ${cortadas.map((k) => `${k} tem ${inteiras[k]}, vieram ${v[k].length}`).join('; ')}. O que não estiver aqui, chame de novo com procurar: uma parte do nome.`);
  if (cabe() || !Array.isArray(v.atual?.campos)) return v;

  v = { ...v, atual: { ...v.atual, campos: v.atual.campos.map(campoCurto) } };
  comNota('São muitos campos: de cada um vai só o código, o nome, o tipo e as opções. Para ver um por inteiro, chame de novo com o id e procurar: o nome do campo.');
  ['tipos', 'ja_existem'].forEach(tirar);
  if (cabe()) return v;
  const { campos, ...resto } = v.atual;
  comNota('Faltam os últimos campos.');
  while (!cabe() && campos.length) { campos.pop(); v = { ...v, atual: { ...resto, campos } }; }
  return v;
};

const LIGAM = new Set(['das', 'dos', 'nas', 'nos', 'por', 'para', 'com', 'que', 'uma', 'cada']);
/** "pragas" acha "Praga no pasto": sem acento e sem o plural. @param {string} t */
const palavras = (t) => semAcento(t).split(/[^a-z0-9]+/).filter((p) => (p.length > 2 || /^\d+$/.test(p)) && !LIGAM.has(p)).map((p) => p.replace(/s$/, ''));
/** Das listas do vocabulário, só o que tem estas palavras no nome: todas elas ou, se nada tem todas, alguma. Ao mudar uma definição, também os campos dela. @param {any} v @param {string} procurar @param {any} [atual] */
export const queTem = (v, procurar, atual = null) => {
  const pedidas = palavras(procurar);
  const texto = (/** @type {any} */ o) => ` ${palavras(ehObjeto(o) ? `${o.nome ?? ''} ${o.cadastro ?? ''} ${o.rotulo ?? ''} ${Array.isArray(o.campos) ? o.campos.map((/** @type {any} */ c) => c?.rotulo).join(' ') : ''}` : String(o)).join(' ')}`;
  const achar = (/** @type {'every'|'some'} */ como) => {
    const serve = (/** @type {any} */ o) => { const t = texto(o); return pedidas[como]((p) => t.includes(` ${p}`)); };
    const campos = Array.isArray(atual?.campos) ? atual.campos.filter(serve) : [];
    return { ...Object.fromEntries(LISTAS.filter((k) => Array.isArray(v[k])).map((k) => [k, v[k].filter(serve)]).filter(([, l]) => l.length)), ...(campos.length ? { atual: { campos } } : {}) };
  };
  const todas = pedidas.length ? achar('every') : {};
  const achadas = Object.keys(todas).length || !pedidas.length ? todas : achar('some');
  return Object.keys(achadas).length ? achadas : { observacao: 'Nada que esta pessoa possa usar tem esse nome. Confira com ela como se chama.' };
};
