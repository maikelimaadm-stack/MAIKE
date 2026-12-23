/**
 * Base compartilhada — motor de condições (o "SE" das automações, o filtro dos relatórios e das importações).
 *
 * Uma condição é uma ÁRVORE DE DADOS, nunca texto executado:
 *   grupo:  { e: [c1, c2] } · { ou: [c1, c2] } · { nao: c }
 *   regra:  { campo: 'saldo', op: 'menor', valor: '100' }
 *   valor:  constante · { campo: 'outro' } · { hoje: true, dias: 7 } (data; "hoje" vem de quem avalia, no fuso da fazenda)
 *   conta:  { expressao: <fórmula>, op, valor } (só onde o motor de fórmulas é entregue em `opcoes.expressoes`)
 *
 * Campo vazio, uma regra só e a mesma em todo lugar (memória e consulta ao banco):
 *   igual, em, contem, comeca_com, maior, menor, maior_igual, menor_igual, entre → falso;
 *   diferente, nao_em, nao_contem → verdadeiro (vazio é diferente de qualquer valor); vazio → verdadeiro.
 * Texto compara sem diferenciar maiúscula; acento conta.
 */
import { ErroPlataforma, emTexto, juntar } from './erros.js';
import { comparar } from './decimal.js';
import { acharCampo, ehNumerico, ehVazio, grandezaNaConta, lerDe, lerValor } from './campos.js';
import { mesmaGrandeza } from './grandezas.js';
import { ehDia, somarDias } from './periodos.js';

export const OPERADORES = Object.freeze([
  'igual', 'diferente', 'maior', 'menor', 'maior_igual', 'menor_igual', 'entre', 'contem', 'nao_contem', 'comeca_com', 'em', 'nao_em', 'vazio', 'nao_vazio',
]);
const DE_ORDEM = new Set(['maior', 'menor', 'maior_igual', 'menor_igual', 'entre']);
const DE_TEXTO = new Set(['contem', 'nao_contem', 'comeca_com']);
const DE_LISTA = new Set(['em', 'nao_em']);
const SEM_VALOR = new Set(['vazio', 'nao_vazio']);

/** Limites de uma definição (vindos de fora só para diminuir). */
export const LIMITES_CONDICAO = Object.freeze({ profundidade: 6, regras: 50, itens: 200 });
const GRUPOS = ['e', 'ou', 'nao'];

const ehObjeto = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
/** O tipo aceita comparação de ordem? */
const temOrdem = (tipo) => ehNumerico(tipo) || tipo === 'data' || tipo === 'instante';
/** Os dois tipos se comparam? */
const comparaveis = (a, b) => a === b || (ehNumerico(a) && ehNumerico(b)) || (['texto', 'opcao'].includes(a) && ['texto', 'opcao'].includes(b));
/** Operadores que servem para um tipo (para a tela e a IA oferecerem só o que vale). @param {string} tipo */
export const operadoresDoTipo = (tipo) => OPERADORES.filter((op) =>
  tipo !== 'tabela' && (!DE_ORDEM.has(op) || temOrdem(tipo)) && (!DE_TEXTO.has(op) || tipo === 'texto' || tipo === 'opcao') && (!DE_LISTA.has(op) || tipo !== 'booleano'));

/**
 * @typedef {{ validar: (arvore: any, caminho: string) => { tipo: string, grandeza: any, problemas: import('./erros.js').Problema[], dependencias: string[] }, avaliar: (arvore: any, valores: any) => any }} Expressoes
 * @typedef {{ hoje?: string, expressoes?: Expressoes, explicacao?: any[], limites?: Partial<typeof LIMITES_CONDICAO> }} OpcoesCondicao
 */

/** Os dois valores do "entre" vieram trocados? Assim ele nunca acontece. Só se sabe entre dois fixos, ou entre dois "hoje". @param {string} tipo @param {any[]} par */
const trocados = (tipo, [a, b]) => {
  if (ehObjeto(a) && ehObjeto(b)) return a.hoje === true && b.hoje === true && (a.dias ?? 0) > (b.dias ?? 0);
  return !ehObjeto(a) && !ehObjeto(b) && ordemDe(tipo, lerValor(tipo, a), lerValor(tipo, b)) > 0;
};

/**
 * Confere uma condição contra os campos. Não avalia nada.
 * @param {any} arvore @param {{ campos: import('./campos.js').Campos, expressoes?: Expressoes, limites?: Partial<typeof LIMITES_CONDICAO>, acusarTrocados?: boolean }} contexto
 *   `acusarTrocados`: de quem está montando. O que já foi publicado com o "entre" trocado continua abrindo, só não acontece
 * @returns {{ ok: boolean, dependencias: string[], erros: import('./erros.js').Problema[] }}
 */
export const validarCondicao = (arvore, { campos, expressoes, limites = {}, acusarTrocados = false }) => {
  const lim = { ...LIMITES_CONDICAO, ...limites };
  /** @type {import('./erros.js').Problema[]} */
  const erros = [];
  const deps = new Set();
  let regras = 0;
  const erro = (codigo, caminho, mensagem) => { erros.push({ codigo, caminho, mensagem }); };

  /** Tipo e grandeza de um operando citado por campo ou conta. */
  const alvo = (no, caminho) => {
    if (Object.hasOwn(no, 'expressao')) {
      if (!expressoes) { erro('EXPRESSAO_NAO_ACEITA', caminho, 'aqui só vale campo, não conta'); return null; }
      const r = expressoes.validar(no.expressao, juntar(caminho, 'expressao'));
      erros.push(...r.problemas);
      r.dependencias.forEach((d) => deps.add(d));
      return r.problemas.length ? null : { tipo: r.tipo, grandeza: r.grandeza, opcoes: undefined };
    }
    const c = acharCampo(campos, no.campo);
    if (!c) { erro('CAMPO_DESCONHECIDO', juntar(caminho, 'campo'), `campo desconhecido: ${emTexto(no.campo)}`); return null; }
    deps.add(no.campo);
    if (c.tipo === 'tabela') { erro('TIPO_INCOMPATIVEL', caminho, 'uma lista de linhas precisa de uma conta (soma, contagem…)'); return null; }
    return { tipo: c.tipo, grandeza: grandezaNaConta(c), opcoes: c.opcoes };
  };

  const valorDe = (v, a, caminho) => {
    if (ehObjeto(v)) {
      const chaves = Object.keys(v);
      if (v.hoje === true && chaves.every((k) => k === 'hoje' || k === 'dias')) {
        if (a.tipo !== 'data') erro('TIPO_INCOMPATIVEL', caminho, '"hoje" só compara com data');
        if (v.dias !== undefined && (!Number.isInteger(v.dias) || Math.abs(v.dias) > 3660)) erro('VALOR_INVALIDO', caminho, 'dias deve ser inteiro até 3660');
        return;
      }
      if (chaves.length === 1 && (chaves[0] === 'campo' || chaves[0] === 'expressao')) {
        const b = alvo(v, caminho);
        if (!b) return;
        if (!comparaveis(a.tipo, b.tipo)) erro('TIPO_INCOMPATIVEL', caminho, `não dá para comparar ${a.tipo} com ${b.tipo}`);
        else if (ehNumerico(a.tipo) && !mesmaGrandeza(a.grandeza, b.grandeza)) erro('UNIDADE_INCOMPATIVEL', caminho, 'as duas medidas são de grandezas diferentes');
        return;
      }
      erro('VALOR_INVALIDO', caminho, 'valor da condição inválido');
      return;
    }
    if (ehVazio(v)) { erro('VALOR_INVALIDO', caminho, 'falta o valor (para campo sem valor, use "vazio")'); return; }
    try {
      lerValor(a.tipo, v);
      if (a.opcoes && !a.opcoes.includes(v)) erro('OPCAO_DESCONHECIDA', caminho, `opção desconhecida: ${v}`);
    } catch (e) {
      erro('VALOR_INVALIDO', caminho, /** @type {Error} */ (e).message);
    }
  };

  const andar = (no, caminho, nivel) => {
    if (nivel > lim.profundidade) { erro('LIMITE_EXCEDIDO', caminho, `mais de ${lim.profundidade} níveis de grupos`); return; }
    if (!ehObjeto(no)) { erro('CONDICAO_INVALIDA', caminho, 'condição inválida'); return; }
    const grupo = GRUPOS.filter((g) => Object.hasOwn(no, g));
    if (grupo.length) {
      if (grupo.length > 1 || Object.keys(no).length !== 1) { erro('CONDICAO_INVALIDA', caminho, 'um grupo leva só "e", "ou" ou "nao"'); return; }
      const g = grupo[0];
      if (g === 'nao') { andar(no.nao, juntar(caminho, 'nao'), nivel + 1); return; }
      if (!Array.isArray(no[g]) || !no[g].length) { erro('CONDICAO_INVALIDA', caminho, `o grupo "${g}" está vazio`); return; }
      if (no[g].length > lim.regras) { erro('LIMITE_EXCEDIDO', caminho, `mais de ${lim.regras} regras`); return; }
      no[g].forEach((filho, i) => andar(filho, juntar(caminho, `${g}[${i}]`), nivel + 1));
      return;
    }
    regras += 1;
    if (regras === lim.regras + 1) erro('LIMITE_EXCEDIDO', caminho, `mais de ${lim.regras} regras`);
    if (regras > lim.regras) return;
    const extras = Object.keys(no).filter((k) => !['campo', 'expressao', 'op', 'valor'].includes(k));
    if (extras.length || Object.hasOwn(no, 'campo') === Object.hasOwn(no, 'expressao')) { erro('CONDICAO_INVALIDA', caminho, 'a regra leva campo (ou expressao), op e valor'); return; }
    if (!OPERADORES.includes(no.op)) { erro('OPERADOR_DESCONHECIDO', juntar(caminho, 'op'), `operador desconhecido: ${emTexto(no.op)}`); return; }
    const a = alvo(no, caminho);
    if (!a) return;
    if (!operadoresDoTipo(a.tipo).includes(no.op)) { erro('OPERADOR_INCOMPATIVEL', juntar(caminho, 'op'), `"${no.op}" não serve para ${a.tipo}`); return; }
    const cv = juntar(caminho, 'valor');
    if (SEM_VALOR.has(no.op)) {
      if (no.valor !== undefined) erro('VALOR_INVALIDO', cv, `"${no.op}" não leva valor`);
    } else if (no.op === 'entre') {
      if (!Array.isArray(no.valor) || no.valor.length !== 2) erro('VALOR_INVALIDO', cv, '"entre" leva dois valores');
      else {
        const antes = erros.length;
        no.valor.forEach((v, i) => valorDe(v, a, juntar(cv, `[${i}]`)));
        if (acusarTrocados && erros.length === antes && trocados(a.tipo, no.valor)) erro('VALOR_INVALIDO', cv, '"entre" leva primeiro o menor e depois o maior');
      }
    } else if (DE_LISTA.has(no.op)) {
      if (!Array.isArray(no.valor) || !no.valor.length || no.valor.length > lim.itens) erro('VALOR_INVALIDO', cv, `lista de 1 a ${lim.itens} valores`);
      else no.valor.forEach((v, i) => (ehObjeto(v) ? erro('VALOR_INVALIDO', juntar(cv, `[${i}]`), 'a lista só aceita constantes') : valorDe(v, a, juntar(cv, `[${i}]`))));
    } else valorDe(no.valor, a, cv);
  };
  andar(arvore, '', 1);
  return { ok: erros.length === 0, dependencias: [...deps], erros };
};

const caixa = (t) => t.toLocaleLowerCase('pt-BR');
/** −1, 0, 1 entre dois valores já lidos do mesmo tipo. */
const ordemDe = (tipo, a, b) => (ehNumerico(tipo) ? comparar(a, b) : a < b ? -1 : a > b ? 1 : 0);
const iguais = (tipo, a, b) => (tipo === 'texto' || tipo === 'opcao' ? caixa(a) === caixa(b) : ordemDe(tipo, a, b) === 0);

/** Compara valores JÁ LIDOS (pura). `b` é um valor, um par (entre) ou uma lista (em). */
const aplicar = (op, tipo, a, b) => {
  if (op === 'vazio') return a === null;
  if (op === 'nao_vazio') return a !== null;
  const negado = op === 'diferente' || op === 'nao_em' || op === 'nao_contem';
  if (a === null) return negado;
  if (DE_LISTA.has(op)) return b.some((x) => x !== null && iguais(tipo, a, x)) !== negado;
  if (op === 'entre') return b[0] !== null && b[1] !== null && ordemDe(tipo, a, b[0]) >= 0 && ordemDe(tipo, a, b[1]) <= 0;
  if (b === null) return negado;
  switch (op) {
    case 'igual': return iguais(tipo, a, b);
    case 'diferente': return !iguais(tipo, a, b);
    case 'maior': return ordemDe(tipo, a, b) > 0;
    case 'menor': return ordemDe(tipo, a, b) < 0;
    case 'maior_igual': return ordemDe(tipo, a, b) >= 0;
    case 'menor_igual': return ordemDe(tipo, a, b) <= 0;
    case 'contem': return caixa(a).includes(caixa(b));
    case 'nao_contem': return !caixa(a).includes(caixa(b));
    case 'comeca_com': return caixa(a).startsWith(caixa(b));
    default: throw new ErroPlataforma('OPERADOR_DESCONHECIDO', `operador desconhecido: ${op}`);
  }
};

/**
 * Compila uma condição válida numa função `valores → booleano` (validar uma vez, avaliar milhares de linhas).
 * @param {any} arvore @param {{ campos: import('./campos.js').Campos }} contexto @param {OpcoesCondicao} [opcoes]
 * @returns {(valores: Record<string, any>) => boolean}
 */
export const compilarCondicao = (arvore, { campos }, opcoes = {}) => {
  const v = validarCondicao(arvore, { campos, expressoes: opcoes.expressoes, limites: opcoes.limites });
  if (!v.ok) throw new ErroPlataforma(v.erros[0].codigo, v.erros[0].mensagem, v.erros[0].caminho);
  /** Leitor de um operando: devolve { tipo, ler(valores) }. */
  const operando = (no) => {
    if (Object.hasOwn(no, 'expressao')) {
      const tipo = /** @type {Expressoes} */ (opcoes.expressoes).validar(no.expressao, '').tipo;
      return { tipo, ler: (valores) => /** @type {Expressoes} */ (opcoes.expressoes).avaliar(no.expressao, valores) };
    }
    const { tipo } = campos[no.campo];
    return { tipo, ler: (valores) => lerValor(tipo, lerDe(valores, no.campo)) };
  };
  const valor = (x, tipo) => {
    if (ehObjeto(x)) {
      if (x.hoje === true) {
        if (!ehDia(opcoes.hoje)) throw new ErroPlataforma('HOJE_AUSENTE', 'a condição usa "hoje" e a data de hoje não foi informada');
        const dia = somarDias(/** @type {string} */ (opcoes.hoje), x.dias ?? 0);
        return () => dia;
      }
      return operando(x).ler;
    }
    const fixo = lerValor(tipo, x);
    return () => fixo;
  };
  const montar = (no, caminho) => {
    if (Object.hasOwn(no, 'nao')) { const f = montar(no.nao, juntar(caminho, 'nao')); return (d) => !f(d); }
    for (const g of ['e', 'ou']) {
      if (!Object.hasOwn(no, g)) continue;
      const filhos = no[g].map((x, i) => montar(x, juntar(caminho, `${g}[${i}]`)));
      // Com explicação, todas as regras são avaliadas (a simulação mostra cada uma); sem ela, para na primeira que decide.
      if (opcoes.explicacao) return (d) => { const r = filhos.map((f) => f(d)); return g === 'e' ? r.every(Boolean) : r.some(Boolean); };
      return g === 'e' ? (d) => filhos.every((f) => f(d)) : (d) => filhos.some((f) => f(d));
    }
    const a = operando(no);
    const lista = no.op === 'entre' || DE_LISTA.has(no.op) ? no.valor.map((x) => valor(x, a.tipo)) : null;
    const um = lista || SEM_VALOR.has(no.op) ? null : valor(no.valor, a.tipo);
    return (d) => {
      const r = aplicar(no.op, a.tipo, a.ler(d), lista ? lista.map((f) => f(d)) : um ? um(d) : null);
      opcoes.explicacao?.push({ caminho, op: no.op, campo: no.campo ?? null, resultado: r });
      return r;
    };
  };
  return montar(arvore, '');
};

/**
 * Avalia uma condição para um registro. Condição inválida lança `ErroPlataforma` (nunca vira "verdadeiro").
 * @param {any} arvore @param {Record<string, any>} valores @param {{ campos: import('./campos.js').Campos } & OpcoesCondicao} opcoes
 */
export const avaliarCondicao = (arvore, valores, opcoes) => compilarCondicao(arvore, opcoes, opcoes)(valores);

