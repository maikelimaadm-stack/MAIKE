/**
 * MAK Studio (D-PROD-784) — a conta que a pessoa monta na tela e a árvore do motor, de uma para a outra; como ela se lê e o
 * que ela mede. Uma conta é uma lista de parcelas, e cada parcela pode ser outra conta (parênteses, "se", o menor de…).
 */
import { formatarNumero } from '@/lib/dinheiroDecimal';
import { t } from '@/lib/i18n';
import { cabeNaTela, numeroNaEdicao } from './condicao';
import { lerNumero } from './lerNumero';
import { condicaoEmPalavras } from './textosDoStudio';
import { iguais } from '../../../compartilhado/makStudio/constantes.js';
import { motorDe, unidadeTrocada } from '../../../compartilhado/makStudio/motor.js';
import { grandezaDoCampo, unidadeDoCampo } from '../../../compartilhado/makStudio/tipos.js';
import { GRANDEZAS, converterGrandeza, lerGrandeza, unidadeEscrita } from '../../../compartilhado/plataforma/grandezas.js';

/** @typedef {Record<string, any>} Campo */
/** @typedef {{ campo: string, dias: Parcela|null, antes?: boolean }} DataDaConta `campo`: o id, ou `HOJE`; `dias`: quantos dias depois dela, ou `antes` dela */
/**
 * `campo`: o id de um campo; vazio = um número escrito (`numero`, com ponto); ou uma das `PARTES`, com o que ela leva.
 * `vazio`: sem preencher, vale zero; `para`: a unidade para a qual o valor é convertido.
 * @typedef {{ sinal: string, campo: string, numero: string, vazio?: boolean, para?: string, partes?: Parcela[], casas?: string, lista?: Parcela[],
 *   condicao?: any, quando?: any, entao?: Parcela[], senao?: Parcela[], de?: DataDaConta, ate?: DataDaConta }} Parcela
 *   `quando`: a condição como está na tela, enquanto a pessoa monta; `condicao`: a árvore dela, ou `null` se falta algo
 */

/** Casas que um número fixo da conta aceita. */
export const CASAS_DA_CONTA = 8;
export const SINAIS = Object.freeze({ multiplicar: '×', dividir: '÷', somar: '+', subtrair: '−' });
export const LIMITE_DE_PARCELAS = 10;
export const UM_NUMERO = '#numero';
export const HOJE = '#hoje';
/** O que uma parcela pode ser além de campo e número. */
export const PARTES = Object.freeze({ grupo: '#grupo', se: '#se', dias: '#dias', arredondar: '#arredondar', menor: '#menor', maior: '#maior', porCento: '#por_cento', quantoPorCento: '#quanto_por_cento' });
const DE_LISTA = { [PARTES.menor]: 'minimo', [PARTES.maior]: 'maximo', [PARTES.quantoPorCento]: 'percentual' };
/** @returns {Parcela} */
export const parcelaVazia = (sinal = '') => ({ sinal, campo: '', numero: '' });
/** @returns {Parcela[]} */
export const contaVazia = () => [parcelaVazia(), parcelaVazia('multiplicar')];
/** O que a parte escolhida precisa para começar. @param {string} campo @param {string} sinal @returns {Parcela} */
export const parteNova = (campo, sinal) => {
  const base = { ...parcelaVazia(sinal), campo };
  switch (campo) {
    case PARTES.grupo: return { ...base, partes: [parcelaVazia(), parcelaVazia('somar')] };
    case PARTES.arredondar: return { ...base, partes: contaVazia(), casas: '2' };
    case PARTES.se: return { ...base, condicao: null, entao: [parcelaVazia()], senao: [parcelaVazia()] };
    case PARTES.dias: return { ...base, de: { campo: '', dias: null }, ate: { campo: '', dias: null } };
    case PARTES.menor: case PARTES.maior: case PARTES.porCento: case PARTES.quantoPorCento: return { ...base, lista: [parcelaVazia(), parcelaVazia()] };
    default: return base;
  }
};

/* ── Da tela para o motor ────────────────────────────────────────────────────────────────────────────────── */

const CEM = { valor: '100' };
/** @param {DataDaConta} d */
const noDaData = (d) => { const no = d.campo === HOJE ? { hoje: true } : { campo: d.campo }; const dias = d.dias && noDaParcela(d.dias); return dias ? { op: 'somar_dias', args: [no, d.antes ? { op: 'negativo', args: [dias] } : dias] } : no; };
/** @param {Parcela} p @returns {any} */
const noDaParcela = (p) => {
  const lista = () => (p.lista ?? []).map(noDaParcela);
  const no = () => {
    switch (p.campo) {
      case '': return { valor: p.numero };
      case PARTES.grupo: return arvoreDaConta(p.partes ?? []);
      case PARTES.arredondar: return { op: 'arredondar', args: [arvoreDaConta(p.partes ?? [])], casas: Number(p.casas) };
      case PARTES.se: return { op: 'se', condicao: p.condicao, args: [arvoreDaConta(p.entao ?? []), arvoreDaConta(p.senao ?? [])] };
      case PARTES.dias: return { op: 'dias_entre', args: [noDaData(/** @type {DataDaConta} */ (p.de)), noDaData(/** @type {DataDaConta} */ (p.ate))] };
      case PARTES.porCento: { const [taxa, de] = lista(); return { op: 'dividir', args: [{ op: 'multiplicar', args: [de, taxa] }, CEM] }; }
      default: return Object.hasOwn(DE_LISTA, p.campo) ? { op: DE_LISTA[p.campo], args: lista() } : { campo: p.campo };
    }
  };
  const comZero = p.vazio ? { op: 'se_vazio', args: [no(), { valor: '0' }] } : no();
  return p.para ? { op: 'converter', args: [comZero], para: p.para } : comZero;
};
/** As parcelas na ordem da tela viram a árvore do motor: cada sinal age sobre tudo o que veio antes. @param {readonly Parcela[]} parcelas @returns {any} */
export const arvoreDaConta = (parcelas) => parcelas.reduce((/** @type {any} */ antes, p) => (antes ? { op: p.sinal, args: [antes, noDaParcela(p)] } : noDaParcela(p)), null);

/** Aplica `f` a cada parcela, também às de dentro (menos as da condição). `null` em qualquer uma = nada feito. @param {readonly Parcela[]} parcelas @param {(p: Parcela) => Parcela|null} f @returns {Parcela[]|null} */
const emTodas = (parcelas, f) => {
  const feitas = parcelas.map((p) => {
    const dentro = /** @type {Record<string, any>} */ ({});
    for (const k of /** @type {const} */ (['partes', 'entao', 'senao', 'lista'])) if (p[k]) dentro[k] = emTodas(/** @type {Parcela[]} */ (p[k]), f);
    for (const k of /** @type {const} */ (['de', 'ate'])) if (p[k]) { const d = p[k].dias && emTodas([p[k].dias], f); dentro[k] = d === null && p[k].dias ? null : { ...p[k], dias: d ? d[0] : null }; }
    return Object.values(dentro).includes(null) ? null : f({ ...p, ...dentro });
  });
  return feitas.includes(null) ? null : /** @type {Parcela[]} */ (feitas);
};
/** As parcelas prontas para o motor, ou `null` se falta escolher alguma. @param {readonly Parcela[]} parcelas */
export const contaPronta = (parcelas) => (parcelas.length ? emTodas(parcelas, ({ quando: _quando, ...p }) => {
  if (p.campo === UM_NUMERO) { const numero = lerNumero(p.numero, CASAS_DA_CONTA); return numero === null ? null : { ...p, campo: '', numero }; }
  if (!p.campo) return p.numero ? p : null;
  if ((p.campo === PARTES.se && !p.condicao) || (p.campo === PARTES.dias && !(p.de?.campo && p.ate?.campo)) || (p.campo === PARTES.arredondar && !/^\d$/.test(String(p.casas)))) return null;
  if ([p.partes, p.entao, p.senao, p.lista].some((l) => l && !l.length)) return null;
  return { ...p, numero: '' };
}) : null);
/** @param {readonly Parcela[]} parcelas @param {(n: string) => string} escrever @returns {Parcela[]} */
export const contaNaTela = (parcelas, escrever) => /** @type {Parcela[]} */ (emTodas(parcelas, (p) => (p.campo || !p.numero ? p : { ...p, campo: UM_NUMERO, numero: escrever(p.numero) })));

/** Os campos citados como valor, também os de dentro. @param {readonly Parcela[]} parcelas @returns {Parcela[]} */
export const camposDaConta = (parcelas) => { /** @type {Parcela[]} */ const l = []; emTodas(parcelas, (p) => { if (p.campo && !p.campo.startsWith('#')) l.push(p); return p; }); return l; };
/** Vazio vale zero, ou não, em todos os campos da conta. @param {readonly Parcela[]} parcelas @param {boolean} vazio @returns {Parcela[]} */
export const comVazioValendoZero = (parcelas, vazio) => /** @type {Parcela[]} */ (emTodas(parcelas, ({ vazio: _antes, ...p }) => (vazio && p.campo && !p.campo.startsWith('#') ? { ...p, vazio } : p)));

/* ── Do motor para a tela ────────────────────────────────────────────────────────────────────────────────── */

const so = (/** @type {any} */ no, /** @type {string[]} */ ...chaves) => Object.keys(no).every((k) => chaves.includes(k));
const ehZeroSeVazio = (/** @type {any} */ no) => no?.op === 'se_vazio' && no.args?.length === 2 && no.args[1]?.valor === '0' && so(no.args[1], 'valor') && typeof no.args[0]?.campo === 'string';
const ehPorCento = (/** @type {any} */ no) => no?.op === 'dividir' && no.args?.length === 2 && no.args[1]?.valor === '100' && so(no.args[1], 'valor') && no.args[0]?.op === 'multiplicar' && no.args[0].args?.length === 2 && typeof no.args[0].args[1]?.valor === 'string';

/** @param {any} no @returns {DataDaConta|null} */
const dataDoNo = (no) => {
  if (no?.op === 'somar_dias' && no.args?.length === 2) {
    const antes = no.args[1]?.op === 'negativo' && no.args[1].args?.length === 1;
    const [d, dias] = [dataDoNo(no.args[0]), parcelaDoNo(antes ? no.args[1].args[0] : no.args[1])];
    return d && !d.dias && dias && !dias.campo.startsWith('#') ? { ...d, dias, ...(antes ? { antes } : {}) } : null;
  }
  return no?.hoje === true && so(no, 'hoje') ? { campo: HOJE, dias: null } : typeof no?.campo === 'string' && so(no, 'campo') ? { campo: no.campo, dias: null } : null;
};
/** Um valor só; `null` = a tela não monta. @param {any} no @returns {Parcela|null} */
const parcelaDoNo = (no) => {
  if (!no || typeof no !== 'object') return null;
  const base = parcelaVazia();
  /** @param {string} campo @param {Record<string, any>} dentro @returns {Parcela|null} */
  const parte = (campo, dentro) => (Object.values(dentro).some((v) => v === null || (Array.isArray(v) && v.includes(null))) ? null : { ...base, campo, ...dentro });
  if (typeof no.campo === 'string') return so(no, 'campo') ? { ...base, campo: no.campo } : null;
  if (typeof no.valor === 'string') return so(no, 'valor') && cabeNaTela(no.valor, CASAS_DA_CONTA) ? { ...base, numero: no.valor } : null;
  if (!Array.isArray(no.args) || !no.args.length) return null;
  const [a, b] = no.args;
  if (no.op === 'converter') { const p = so(no, 'op', 'args', 'para') ? parcelaDoNo(a) : null; return p && !p.para ? { ...p, para: String(no.para) } : null; }
  if (no.op === 'arredondar') return so(no, 'op', 'args', 'casas') && no.casas <= 9 ? parte(PARTES.arredondar, { partes: parcelasDaConta(a), casas: String(no.casas) }) : null;
  if (no.op === 'se') return so(no, 'op', 'args', 'condicao') ? parte(PARTES.se, { condicao: no.condicao ?? null, entao: parcelasDaConta(a), senao: parcelasDaConta(b) }) : null;
  if (!so(no, 'op', 'args')) return null;
  if (ehZeroSeVazio(no)) return { ...base, campo: a.campo, vazio: true };
  if (ehPorCento(no)) return parte(PARTES.porCento, { lista: [parcelaDoNo(a.args[1]), parcelaDoNo(a.args[0])] });
  if (no.op === 'dias_entre') return parte(PARTES.dias, { de: dataDoNo(a), ate: dataDoNo(b) });
  const daLista = Object.keys(DE_LISTA).find((k) => DE_LISTA[k] === no.op);
  if (daLista) return parte(daLista, { lista: no.args.map(parcelaDoNo) });
  return Object.hasOwn(SINAIS, String(no.op)) ? parte(PARTES.grupo, { partes: parcelasDaConta(no) }) : null;
};
/** A árvore como parcelas, ou `null` quando ela diz algo que esta tela não monta (total de itens, variação…). @param {any} arvore @returns {Parcela[]|null} */
export const parcelasDaConta = (arvore) => {
  if (!Object.hasOwn(SINAIS, String(arvore?.op)) || ehPorCento(arvore)) { const p = parcelaDoNo(arvore); return p && [p]; }
  if (!Array.isArray(arvore.args) || arvore.args.length < 2 || !so(arvore, 'op', 'args')) return null;
  const [primeiro, ...outros] = arvore.args;
  const inicio = parcelasDaConta(primeiro);
  const resto = outros.map((/** @type {any} */ no) => { const p = parcelaDoNo(no); return p && { ...p, sinal: arvore.op }; });
  return !inicio || resto.includes(null) ? null : [...inicio, ...resto];
};

/* ── Em palavras ─────────────────────────────────────────────────────────────────────────────────────────── */

const FORCA = { somar: 1, subtrair: 1, multiplicar: 2, dividir: 2 };
/** Todo campo da conta vale zero quando vazio? @param {any} no @returns {boolean|null} `null` = não cita campo */
const todosComZero = (no) => {
  if (ehZeroSeVazio(no)) return true;
  if (typeof no?.campo === 'string') return false;
  if (!Array.isArray(no?.args) || no.op === 'dias_entre') return null;
  const dentro = no.args.map(todosComZero).filter((/** @type {any} */ x) => x !== null);
  return dentro.length ? dentro.every(Boolean) : null;
};
const eTambem = (/** @type {string[]} */ l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} ${t('studio.e', 'e')} ${l.at(-1)}`);
/** @type {Record<string, (valor: string) => string>} */
const AGREGACOES = {
  soma: (valor) => t('studio.somaDe', 'soma de {{valor}}', { valor }), media: (valor) => t('studio.mediaDe', 'média de {{valor}}', { valor }),
  minimo: (valor) => t('studio.oMenorDe', 'o menor {{valor}}', { valor }), maximo: (valor) => t('studio.oMaiorDe', 'o maior {{valor}}', { valor }), contagem: () => t('studio.quantosItens', 'quantos itens'),
};
/** "(Peso bruto − Tara) × Preço": o parêntese aparece quando a ordem da escola daria outro resultado. @param {any} arvore @param {readonly Campo[]} campos @returns {string} */
export const contaEmPalavras = (arvore, campos) => {
  const comZero = todosComZero(arvore) === true;
  /** @param {any} no @returns {{ texto: string, forca: number }} `forca` 3: não precisa de parêntese; 0: sempre precisa */
  const ler = (no) => {
    const frase = (/** @type {string} */ texto, forca = 0) => ({ texto, forca });
    const solto = (/** @type {any} */ x) => ler(x).texto;
    const preso = (/** @type {any} */ x, forca = 3) => { const r = ler(x); return r.forca < forca ? `(${r.texto})` : r.texto; };
    if (typeof no?.campo === 'string') return frase(String(campos.find((c) => c.id === no.campo)?.rotulo ?? t('studio.campoRetirado', 'campo retirado')), 3);
    if (no?.hoje === true) return frase(t('studio.hojeMinusculo', 'hoje'), 3);
    if (no?.agregar && Object.hasOwn(AGREGACOES, no.agregar) && !no.onde) {
      const lista = campos.find((c) => c.id === no.tabela);
      const conta = AGREGACOES[no.agregar](no.valor === undefined ? '' : contaEmPalavras(no.valor, lista?.campos ?? []));
      return frase(t('studio.emItens', '{{conta}} em {{itens}}', { conta, itens: String(lista?.rotulo ?? t('studio.campoRetirado', 'campo retirado')) }));
    }
    if (typeof no?.valor === 'string') return frase(formatarNumero(no.valor, { casasMax: 12 }), no.valor.startsWith('-') ? 1 : 3);
    const args = Array.isArray(no?.args) ? no.args : [];
    const [a, b] = args;
    if (ehPorCento(no)) return frase(t('studio.porCentoDe', '{{taxa}}% de {{valor}}', { taxa: solto(a.args[1]), valor: preso(a.args[0]) }));
    if (Object.hasOwn(SINAIS, String(no?.op))) {
      const op = /** @type {keyof typeof SINAIS} */ (no.op);
      return frase(args.map((/** @type {any} */ x, /** @type {number} */ i) => preso(x, FORCA[op] + (i ? 1 : 0))).join(` ${SINAIS[op]} `), FORCA[op]);
    }
    switch (no?.op) {
      case 'percentual': return frase(t('studio.quantoPorCento', 'quanto por cento {{parte}} é de {{todo}}', { parte: preso(a), todo: preso(b) }));
      case 'variacao_percentual': return frase(t('studio.variacaoPorCento', 'quanto por cento mudou de {{antes}} para {{agora}}', { antes: preso(b), agora: preso(a) }));
      case 'minimo': return frase(t('studio.oMenorEntre', 'o menor entre {{valores}}', { valores: eTambem(args.map((/** @type {any} */ x) => preso(x))) }));
      case 'maximo': return frase(t('studio.oMaiorEntre', 'o maior entre {{valores}}', { valores: eTambem(args.map((/** @type {any} */ x) => preso(x))) }));
      case 'arredondar': return frase(t('studio.arredondado', { one: '{{conta}} com {{count}} casa', other: '{{conta}} com {{count}} casas' }, { conta: preso(a), count: Number(no.casas) }));
      case 'se': return frase(t('studio.seEntaoSenao', 'se {{condicao}}, {{entao}}; senão, {{senao}}', { condicao: condicaoEmPalavras(no.condicao, campos, solto), entao: solto(a), senao: solto(b) }));
      case 'se_vazio': return ehZeroSeVazio(no) ? frase(comZero ? solto(a) : t('studio.vazioValeZero', '{{campo}} (vazio vale zero)', { campo: solto(a) }), 3) : frase(t('studio.seEstiverVazio', '{{valor}}, ou {{outro}} se estiver vazio', { valor: preso(a), outro: preso(b) }));
      case 'dias_entre': return frase(t('studio.diasEntre', 'dias de {{de}} até {{ate}}', { de: preso(a), ate: preso(b) }));
      case 'somar_dias': if (b?.op === 'negativo' && b.args?.length === 1) return frase(t('studio.menosDias', '{{data}} menos {{dias}} dias', { data: preso(a), dias: preso(b.args[0]) })); return frase(t('studio.maisDias', '{{data}} mais {{dias}} dias', { data: preso(a), dias: preso(b) }));
      case 'converter': return frase(t('studio.valorEmUnidade', '{{valor}} em {{unidade}}', { valor: preso(a), unidade: unidadeEscrita(String(no.para)) }));
      case 'negativo': return frase(`−${preso(a)}`, 1);
      default: return frase(t('studio.contaPropria', 'conta própria'));
    }
  };
  const { texto } = ler(arvore);
  return comZero && arvore.op !== 'se_vazio' ? t('studio.campoVazioValeZero', '{{conta}} (campo vazio vale zero)', { conta: texto }) : comZero ? t('studio.vazioValeZero', '{{campo}} (vazio vale zero)', { campo: texto }) : texto;
};

/* ── O que a conta mede ──────────────────────────────────────────────────────────────────────────────────── */

/** @typedef {{ caminho: Array<string|number>, valor: string, de: string, para: string }} Troca a parcela que está noutra unidade: onde ela está, como se lê, a unidade dela e a que serve */
const nomeDaUnidade = (/** @type {string} */ chave) => chave.split(':')[1] ?? GRANDEZAS[/** @type {keyof typeof GRANDEZAS} */ (chave)];
/** A única medida, com expoente 1. @param {any} g @returns {string|null} */
const simples = (g) => { const [e, outra] = Object.entries(g); return e && !outra && e[1] === 1 ? e[0] : null; };
/** Duas unidades da mesma medida (kg e t) que a conta juntou sem converter. @param {readonly Parcela[]} parcelas @param {readonly Campo[]} campos @returns {Troca|null} */
const acharTroca = (parcelas, campos) => {
  const motor = motorDe([...campos]);
  const medir = (/** @type {any} */ no) => { const r = /** @type {any} */ (motor.conferirFormula(no)); return r.ok ? r.grandeza ?? {} : null; };
  /** A unidade de `g` que o outro lado usa. @param {any} g @param {any} outro @param {number|null} expoente o que ela tem do outro lado; nulo = é a única @returns {string|null} */
  const unidadeDoOutro = (g, outro, expoente) => {
    const minha = g && simples(g);
    const dele = !minha || !outro ? null : expoente === null ? simples(outro) : Object.keys(outro).find((k) => outro[k] === expoente && k !== minha && k.split(':')[0] === minha.split(':')[0]) ?? null;
    return dele && dele !== minha && converterGrandeza(g, nomeDaUnidade(dele)) ? nomeDaUnidade(dele) : null;
  };
  /** @param {any} no @param {any} g @param {string|null} para @param {Array<string|number>} caminho @returns {Troca|null} */
  const troca = (no, g, para, caminho) => (para ? { caminho, valor: contaEmPalavras(no, campos), de: unidadeEscrita(nomeDaUnidade(/** @type {string} */ (simples(g)))), para } : null);
  /** @param {readonly Parcela[]} l @param {Array<string|number>} caminho @returns {Troca|null} */
  const naConta = (l, caminho) => {
    for (const [i, p] of l.entries()) {
      const achada = naParcela(p, [...caminho, i]);
      if (achada) return achada;
      if (!i) continue;
      const [antesNo, no] = [arvoreDaConta(l.slice(0, i)), noDaParcela(p)];
      const [antes, g] = [medir(antesNo), medir(no)];
      const soma = p.sinal === 'somar' || p.sinal === 'subtrair';
      const aqui = troca(no, g, unidadeDoOutro(g, antes, soma ? null : p.sinal === 'multiplicar' ? -1 : 1), [...caminho, i])
        ?? (i === 1 && p.sinal === 'multiplicar' ? troca(antesNo, antes, unidadeDoOutro(antes, g, -1), [...caminho, 0]) : null);
      if (aqui) return aqui;
    }
    return null;
  };
  /** @param {Parcela} p @param {Array<string|number>} c @returns {Troca|null} */
  const naParcela = (p, c) => {
    const dentro = (p.partes && naConta(p.partes, [...c, 'partes'])) || (p.entao && naConta(p.entao, [...c, 'entao'])) || (p.senao && naConta(p.senao, [...c, 'senao']))
      || p.lista?.reduce((/** @type {Troca|null} */ r, x, i) => r ?? naParcela(x, [...c, 'lista', i]), null);
    if (dentro) return dentro;
    if (p.entao && p.senao) { const [a, b] = [arvoreDaConta(p.entao), arvoreDaConta(p.senao)]; return troca(b, medir(b), unidadeDoOutro(medir(b), medir(a), null), [...c, 'senao']); }
    if (!p.lista || p.campo === PARTES.porCento) return null;
    const [primeiro, ...outros] = p.lista.map(noDaParcela);
    return outros.reduce((/** @type {Troca|null} */ r, no, i) => r ?? troca(no, medir(no), unidadeDoOutro(medir(no), medir(primeiro), null), [...c, 'lista', i + 1]), null);
  };
  return naConta(parcelas, []);
};
/** Converte a parcela apontada; uma conta inteira (o "senão") vai entre parênteses. @template {any} T @param {T} onde @param {Array<string|number>} caminho @param {string} para @returns {T} */
export const converterNaConta = (onde, caminho, para) => {
  const [k, ...resto] = caminho;
  if (k === undefined) return /** @type {any} */ (Array.isArray(onde) ? (onde.length === 1 ? [{ ...onde[0], para }] : [{ ...parcelaVazia(), campo: PARTES.grupo, partes: onde, para }]) : { .../** @type {any} */ (onde), para });
  return /** @type {any} */ (Array.isArray(onde) ? onde.map((x, i) => (i === k ? converterNaConta(x, resto, para) : x)) : { .../** @type {any} */ (onde), [k]: converterNaConta(/** @type {any} */ (onde)[k], resto, para) });
};
/** Há número escrito na conta? Quem o escreveu pode já ter convertido por conta própria. @param {any} no @returns {boolean} */
const temNumero = (no) => typeof no?.valor === 'string' || (Array.isArray(no?.args) && no.args.some(temNumero));

/**
 * O que a conta mede: dinheiro, volume em m³… É o motor quem diz, a partir dos campos citados.
 * @param {any} arvore @param {readonly Campo[]} campos @returns {{ problema: string, troca?: Troca } | { grandeza: any, unidade: string|null }} `troca`: a diferença é só de unidade
 */
export const medidaDaConta = (arvore, campos) => {
  const r = /** @type {any} */ (motorDe([...campos]).conferirFormula(arvore));
  const chaves = Object.entries(r.grandeza ?? {});
  const misturou = r.ok && !temNumero(arvore) && chaves.some(([k]) => chaves.some(([x]) => x !== k && x.split(':')[0] === k.split(':')[0]));
  const diferentes = r.erros.some((/** @type {any} */ e) => e.codigo === 'UNIDADE_INCOMPATIVEL');
  if (misturou || diferentes) {
    const parcelas = parcelasDaConta(arvore);
    const troca = parcelas && acharTroca(parcelas, campos);
    if (troca) return { problema: t('studio.unidadesDiferentes', '"{{valor}}" está em {{de}}, e o resto da conta em {{para}}. Converta para a mesma unidade.', { valor: troca.valor, de: troca.de, para: unidadeEscrita(troca.para) }), troca };
  }
  if (!r.ok) return { problema: diferentes ? t('studio.medidasDiferentes', 'Esses campos medem coisas diferentes e não se somam. Troque o sinal ou o campo.') : r.erros[0]?.mensagem ?? t('studio.contaInvalida', 'Esta conta não fecha.') };
  if (r.tipo !== 'inteiro' && r.tipo !== 'decimal') return { problema: t('studio.contaSemNumero', 'A conta precisa dar um número.') };
  if (!chaves.length) return { grandeza: null, unidade: null };
  // Preço costuma ser só "dinheiro", sem dizer por quanto: quantidade × preço é dinheiro para quem lê, como na conversa e nos modelos.
  if (chaves.length > 1 || chaves[0][1] !== 1) return { grandeza: r.grandeza.dinheiro === 1 ? 'dinheiro' : r.grandeza, unidade: null };
  const [chave] = chaves[0];
  // A unidade fica escrita como está no campo de onde ela veio ("m³", e não "m3").
  const origem = campos.find((c) => {
    const g = grandezaDoCampo(/** @type {any} */ (c));
    if (typeof g !== 'string') return false;
    try { return Object.keys(lerGrandeza(g, unidadeDoCampo(/** @type {any} */ (c)) ?? undefined))[0] === chave; } catch { return false; }
  });
  const [grandeza, unidade] = chave.split(':');
  return { grandeza, unidade: origem?.unidade ?? unidade ?? null };
};

/**
 * O que a conta montada grava no campo. A medida que o campo já dizia fica quando a conta é a mesma (preço por m³ guardado como dinheiro) ou
 * quando ela mesma converte (t × 1000 num campo em kg): trocá-la mudaria o sentido do número. @param {Campo|null} campo @param {any} arvore
 * @param {{ grandeza: any, unidade: string|null }} medida @param {readonly Campo[]} campos @returns {Record<string, any>} `null` tira a chave
 */
export const dadosDaConta = (campo, arvore, medida, campos) => {
  const { grandeza, unidade } = medida;
  if (!campo) return { formula: arvore, ...(grandeza ? { grandeza } : {}), ...(unidade ? { unidade } : {}) };
  const antes = parcelasDaConta(campo.formula);
  const pronta = antes && contaPronta(contaNaTela(antes, numeroNaEdicao));
  const mesma = Boolean(pronta) && iguais(arvore, arvoreDaConta(/** @type {Parcela[]} */ (pronta)));
  const formula = mesma ? campo.formula : arvore;
  const trocada = unidadeTrocada({ ...campo, formula }, /** @type {any} */ (motorDe([...campos]).conferirFormula(formula)));
  return !trocada && (mesma || (typeof grandeza === 'string' && campo.grandeza === grandeza)) ? { formula } : { formula, grandeza, unidade };
};

/* ── A conta que dá uma data ─────────────────────────────────────────────────────────────────── */

/** Uma data mais (ou menos) dias, como a tela a edita; `null` = a tela não monta. @param {any} arvore @param {(n: string) => string} escrever @returns {DataDaConta|null} */
export const dataNaTela = (arvore, escrever) => { const d = dataDoNo(arvore); return d?.dias ? { ...d, dias: contaNaTela([d.dias], escrever)[0] } : d; };
/** @returns {DataDaConta} */
export const dataVazia = () => ({ campo: '', dias: { ...parcelaVazia(), campo: UM_NUMERO } });
/** A árvore da data, ou o que falta nela. @param {DataDaConta} data @param {readonly Campo[]} campos @returns {{ arvore: any } | { problema: string }} */
export const arvoreDaData = (data, campos) => {
  const dias = data.dias && contaPronta([data.dias]);
  if (!data.campo || (data.dias && !dias)) return { problema: t('studio.completeAData', 'Complete a data: falta escolher de que dia ela sai ou quantos dias.') };
  const arvore = noDaData({ ...data, dias: dias ? dias[0] : null });
  const r = /** @type {any} */ (motorDe([...campos]).conferirFormula(arvore));
  return r.ok && r.tipo === 'data' ? { arvore } : { problema: r.erros[0]?.mensagem ?? t('studio.contaInvalida', 'Esta conta não fecha.') };
};
