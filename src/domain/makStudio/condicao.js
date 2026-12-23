/**
 * MAK Studio (D-PROD-784) — a condição que a pessoa monta na tela e a árvore do motor, de uma para a outra. Serve a "aparece
 * quando", à regra, à aprovação, ao "se" da conta e a quem mais precisar: `condicaoNaTela` abre, `condicaoPronta` guarda.
 * O que a tela não sabe desenhar volta nulo: fica como está, em palavras.
 */
import { paraTextoDeEdicao } from '@/lib/dinheiroDecimal';
import { t } from '@/lib/i18n';
import { INTEIROS_NA_TELA, lerNumero, lerNumeroDoCampo } from './lerNumero';
import { campoNoMotor, motorDe } from '../../../compartilhado/makStudio/motor.js';
import { casasDoCampo, tipoDe } from '../../../compartilhado/makStudio/tipos.js';
import { comparar, lerDecimal } from '../../../compartilhado/plataforma/decimal.js';
import { ehDia } from '../../../compartilhado/plataforma/periodos.js';

/** @typedef {Record<string, any>} Campo */
/**
 * Uma comparação como está na tela. `valor`: o número digitado, o dia, o id da opção, "sim"/"nao"; `ate`: o fim do "entre";
 * `lista`: as opções marcadas; `com`: com o que se compara, quando não é um valor escrito; `outro`: o outro campo.
 * @typedef {{ campo: string, op: string, valor: string, ate?: string, lista?: string[], com?: string, outro?: string }} Regra
 * @typedef {{ junta: 'e'|'ou', partes: Regra[] }} Grupo
 * @typedef {Regra & { junta?: 'e'|'ou', partes?: Array<Regra|Grupo> }} Escolha com `campo: MONTADA`, vale `junta` e `partes`; senão é uma comparação só
 */
export const MONTADA = '#montada';
/** Quantas a tela deixa incluir em cada grupo; o que já tem mais continua abrindo. */
export const LIMITE_DE_CONDICOES = 10;
/** @returns {Regra} */
export const regraVazia = () => ({ campo: '', op: '', valor: '' });
/** Quantos dias uma data pode andar numa condição. */
const DIAS = 3660;

export const semValor = (/** @type {string} */ op) => op === 'vazio' || op === 'nao_vazio' || op === 'hoje';
const DE_LISTA = ['em', 'nao_em'];
const DE_DIAS = ['proximos_dias', 'ultimos_dias'];
const NOME_DO_OPERADOR = {
  get igual() { return t('studio.for', 'For'); }, get diferente() { return t('studio.naoFor', 'Não for'); },
  get maior() { return t('studio.estiverAcimaDe', 'Estiver acima de'); }, get menor() { return t('studio.estiverAbaixoDe', 'Estiver abaixo de'); },
  get maior_igual() { return t('studio.forAPartirDe', 'For a partir de'); }, get menor_igual() { return t('studio.forAte', 'For até'); },
  get entre() { return t('studio.estiverEntre', 'Estiver entre'); },
  get contem() { return t('studio.contiver', 'Contiver'); }, get nao_contem() { return t('studio.naoContiver', 'Não contiver'); }, get comeca_com() { return t('studio.comecarCom', 'Começar com'); },
  get em() { return t('studio.forUmDestes', 'For um destes'); }, get nao_em() { return t('studio.naoForNenhumDestes', 'Não for nenhum destes'); },
  get hoje() { return t('studio.forHoje', 'For hoje'); }, get proximos_dias() { return t('studio.nosProximosDias', 'Estiver nos próximos dias'); }, get ultimos_dias() { return t('studio.nosUltimosDias', 'Estiver nos últimos dias'); },
  get nao_vazio() { return t('studio.estiverPreenchido', 'Estiver preenchido'); }, get vazio() { return t('studio.estiverSemPreencher', 'Estiver sem preencher'); },
};
const NOME_DA_DATA = { get maior() { return t('studio.forDepoisDe', 'For depois de'); }, get menor() { return t('studio.forAntesDe', 'For antes de'); } };
const PREENCHIDO = ['nao_vazio', 'vazio'];
/** Só se comparam com outro campo: do cadastro a condição guardaria só o código, que ninguém lê. */
const SO_COM_OUTRO = ['vinculo', 'data_hora'];
/** @type {Record<string, string[]>} as comparações de cada base, na ordem da lista; a primeira é a que vem escolhida */
const OPERADORES = {
  logico: ['igual'],
  numero: ['maior', 'menor', 'maior_igual', 'menor_igual', 'igual', 'diferente', 'entre', ...PREENCHIDO],
  data: ['hoje', 'menor', 'maior', 'menor_igual', 'maior_igual', 'igual', 'diferente', 'entre', 'proximos_dias', 'ultimos_dias', ...PREENCHIDO],
  data_hora: [...PREENCHIDO, 'menor', 'maior'],
  opcao: ['igual', 'diferente', 'em', 'nao_em', ...PREENCHIDO],
  texto: ['igual', 'diferente', 'contem', 'nao_contem', 'comeca_com', ...PREENCHIDO],
  texto_longo: ['contem', 'nao_contem', ...PREENCHIDO],
  hora: ['igual', 'diferente', ...PREENCHIDO],
  vinculo: [...PREENCHIDO, 'igual', 'diferente'],
};
const baseDe = (/** @type {Campo|undefined} */ c) => String(tipoDe(c?.tipo)?.base);
/** O motor lê e a tela compara. O número que só nasce ao salvar e a lista de várias coisas ficam fora. @param {Campo|undefined} c */
const serve = (c) => Boolean(c) && c?.tipo !== 'numero_automatico' && Object.hasOwn(OPERADORES, baseDe(c)) && !['tabela', undefined].includes(campoNoMotor(/** @type {Campo} */ (c))?.tipo);

/** Com que outros campos este se compara: o mesmo tipo de coisa e, no número, a mesma medida. @param {Campo} c @param {readonly Campo[]} campos @returns {Campo[]} */
export const outrosParaComparar = (c, campos) => {
  if (!serve(c) || ['logico', 'opcao', 'texto_longo'].includes(baseDe(c))) return [];
  const motor = motorDe([...campos]);
  return campos.filter((x) => x.id !== c.id && serve(x) && baseDe(x) === baseDe(c) && (baseDe(c) !== 'vinculo' || x.alvo === c.alvo) && motor.conferirCondicao({ campo: c.id, op: 'igual', valor: { campo: x.id } }).ok);
};
/**
 * Que comparações fazem sentido para o campo, na ordem da lista.
 * @param {Campo|undefined} c @param {readonly Campo[]} [campos] os outros, com que este pode se comparar @returns {Array<{ value: string, label: string }>}
 */
export const operadoresDoCampo = (c, campos = []) => {
  if (!c || !serve(c)) return [];
  const base = baseDe(c);
  const sozinho = SO_COM_OUTRO.includes(base) && !outrosParaComparar(c, campos).length;
  return OPERADORES[base].filter((op) => !sozinho || PREENCHIDO.includes(op))
    .map((value) => ({ value, label: (base.startsWith('data') && /** @type {any} */ (NOME_DA_DATA)[value]) || /** @type {any} */ (NOME_DO_OPERADOR)[value] }));
};
/** Com o que se compara: um valor escrito, o dia de hoje ou outro campo. @param {Campo} c @param {string} op @param {readonly Campo[]} campos @returns {Array<{ value: string, label: string }>} */
export const comparacoesDoCampo = (c, op, campos) => {
  const base = baseDe(c);
  if (semValor(op) || DE_LISTA.includes(op) || DE_DIAS.includes(op) || ['entre', 'contem', 'nao_contem', 'comeca_com'].includes(op) || base === 'logico' || base === 'opcao') return [];
  const data = base === 'data';
  return [
    ...(SO_COM_OUTRO.includes(base) ? [] : [{ value: 'valor', label: data ? t('studio.umaData', 'Uma data') : t('studio.umValor', 'Um valor') }]),
    ...(data ? [
      ...(op === 'igual' ? [] : [{ value: 'hoje', label: t('studio.hoje', 'Hoje') }]),
      { value: 'daqui', label: t('studio.daquiAAlgunsDias', 'Daqui a alguns dias') }, { value: 'atras', label: t('studio.algunsDiasAtras', 'Alguns dias atrás') },
    ] : []),
    ...(outrosParaComparar(c, campos).length ? [{ value: 'campo', label: t('studio.outroCampo', 'Outro campo') }] : []),
  ];
};
/** Trocar a comparação guarda o que ainda serve. @param {Regra} r @param {string} op @param {readonly Campo[]} campos @returns {Regra} */
export const comOperador = (r, op, campos) => {
  const c = /** @type {Campo} */ (campos.find((x) => x.id === r.campo));
  const aceitas = comparacoesDoCampo(c, op, campos).map((x) => x.value);
  const querida = r.com ?? 'valor';
  const escolhida = aceitas.includes(querida) ? querida : aceitas[0];
  const com = escolhida === 'valor' ? undefined : escolhida;
  const recomeca = semValor(op) || DE_LISTA.includes(op) || com !== r.com || DE_DIAS.includes(r.op) !== DE_DIAS.includes(op);
  const valor = recomeca ? '' : r.valor;
  return { campo: r.campo, op, valor, ...(com ? { com } : {}), ...(com === 'campo' && r.outro ? { outro: r.outro } : {}), ...(op === 'entre' && r.ate ? { ate: r.ate } : {}), ...(DE_LISTA.includes(op) ? { lista: r.lista ?? (r.valor ? [r.valor] : []) } : {}) };
};
/** Trocar de campo recomeça a comparação. @param {string} id @param {readonly Campo[]} campos @returns {Regra} */
export const comCampo = (id, campos) => comOperador({ ...regraVazia(), campo: id }, operadoresDoCampo(campos.find((x) => x.id === id), campos)[0]?.value ?? '', campos);

/* ── Da tela para o motor ────────────────────────────────────────────────────────────────────────────────── */

/** Lido como qualquer número da tela: mil dias fica "1.000" ao sair do campo. */
const dias = (/** @type {unknown} */ s) => { const n = Number(lerNumero(s, 0) ?? 0); return n > 0 && n <= DIAS ? n : null; };
/** @param {Regra} r @param {readonly Campo[]} campos @returns {any|null} */
const regraPronta = (r, campos) => {
  const c = campos.find((x) => x.id === r.campo);
  if (!c || !r.op) return null;
  const [campo, op, base] = [r.campo, r.op, baseDe(c)];
  const com = (/** @type {any} */ valor) => (valor === null ? null : { campo, op, valor });
  const lido = (/** @type {any} */ v) => (base === 'numero' ? lerNumeroDoCampo(c, v) : base === 'data' ? (ehDia(v) ? v : null) : String(v ?? '').trim() || null);
  if (op === 'hoje') return { campo, op: 'igual', valor: { hoje: true } };
  if (semValor(op)) return { campo, op };
  if (DE_LISTA.includes(op)) return com(r.lista?.length ? r.lista : null);
  if (DE_DIAS.includes(op)) {
    const n = dias(r.valor);
    return n === null ? null : { campo, op: 'entre', valor: op === 'proximos_dias' ? [{ hoje: true }, { hoje: true, dias: n }] : [{ hoje: true, dias: -n }, { hoje: true }] };
  }
  if (op === 'entre') {
    const [a, b] = [lido(r.valor), lido(r.ate)];
    // Escrito ao contrário (de 10 a 5), nunca valeria.
    return com(a === null || b === null ? null : (base === 'numero' ? comparar(lerDecimal(a), lerDecimal(b)) > 0 : a > b) ? [b, a] : [a, b]);
  }
  if (r.com === 'campo') return com(r.outro ? { campo: r.outro } : null);
  if (r.com === 'hoje') return com({ hoje: true });
  if (r.com === 'daqui' || r.com === 'atras') { const n = dias(r.valor); return com(n === null ? null : { hoje: true, dias: r.com === 'daqui' ? n : -n }); }
  const valor = lido(r.valor);
  return com(valor !== null && base === 'logico' ? valor === 'sim' : valor);
};
/** @param {Grupo} g @param {readonly Campo[]} campos @returns {any|null} */
const grupoPronto = (g, campos) => {
  const prontas = g.partes.map((/** @type {any} */ p) => (p.partes ? grupoPronto(p, campos) : regraPronta(p, campos)));
  if (!prontas.length || prontas.includes(null)) return null;
  return prontas.length === 1 ? prontas[0] : { [g.junta]: prontas };
};
/** A condição pronta para guardar, ou `null` se falta escolher alguma coisa. @param {Escolha} f @param {readonly Campo[]} campos @returns {any|null} */
export const condicaoPronta = (f, campos) => (f.partes ? grupoPronto(/** @type {Grupo} */ (f), campos) : regraPronta(f, campos));

/* ── Do motor para a tela ────────────────────────────────────────────────────────────────────────────────── */

/** Dá para mostrar e guardar de volta igual? O que não dá fica como está, em vez de sair arredondado. @param {string} n @param {number} casas */
export const cabeNaTela = (n, casas) => { const m = /^-?(\d+)(?:\.(\d+))?$/.exec(n); return m !== null && m[1].length <= INTEIROS_NA_TELA && (m[2] ?? '').replace(/0+$/, '').length <= casas; };
/** O número guardado, inteiro, como se digita. @param {string} n */
export const numeroNaEdicao = (n) => paraTextoDeEdicao(n, undefined, { casasMax: 8 });
const ehHoje = (/** @type {any} */ v) => v?.hoje === true && Object.keys(v).every((k) => k === 'hoje' || k === 'dias') && Math.abs(v.dias ?? 0) <= DIAS;

/** @param {any} no @param {readonly Campo[]} campos @param {(n: string) => string} escrever @returns {Regra|null} */
const regraNaTela = (no, campos, escrever) => {
  const c = campos.find((x) => x.id === no?.campo);
  if (!c || Object.keys(no).some((k) => !['campo', 'op', 'valor'].includes(k))) return null;
  const [campo, base, v] = [c.id, baseDe(c), no.valor];
  const aceita = (/** @type {string} */ op) => operadoresDoCampo(c, campos).some((o) => o.value === op);
  const escrito = (/** @type {any} */ x) => (base === 'numero' ? (cabeNaTela(String(x), casasDoCampo(/** @type {any} */ (c))) ? escrever(String(x)) : null)
    : base === 'opcao' ? ((c.opcoes ?? []).some((/** @type {any} */ o) => o.id === x) ? x : null) : base === 'data' ? (ehDia(x) ? x : null) : typeof x === 'string' && x.trim() === x && x ? x : null);
  // "Não" num sim ou não que ninguém tocou: vazio também conta como não (`diferente` de sim).
  if (base === 'logico') return typeof v === 'boolean' && (no.op === 'igual' || (no.op === 'diferente' && v)) ? { campo, op: no.op, valor: v ? 'sim' : 'nao' } : null;
  if (no.op === 'entre' && Array.isArray(v) && v.length === 2 && aceita('entre')) {
    const [a, b] = v;
    if (ehHoje(a) && ehHoje(b)) return !a.dias && b.dias > 0 ? { campo, op: 'proximos_dias', valor: String(b.dias) } : !b.dias && a.dias < 0 ? { campo, op: 'ultimos_dias', valor: String(-a.dias) } : null;
    const [de, ate] = [escrito(a), escrito(b)];
    return de === null || ate === null ? null : { campo, op: 'entre', valor: de, ate };
  }
  if (!aceita(no.op)) return null;
  if (semValor(no.op)) return v === undefined ? { campo, op: no.op, valor: '' } : null;
  if (DE_LISTA.includes(no.op)) return Array.isArray(v) && v.length && v.every((x) => escrito(x) !== null) ? { campo, op: no.op, valor: '', lista: v } : null;
  if (ehHoje(v) && base === 'data') return v.dias ? { campo, op: no.op, valor: String(Math.abs(v.dias)), com: v.dias > 0 ? 'daqui' : 'atras' } : no.op === 'igual' ? { campo, op: 'hoje', valor: '' } : { campo, op: no.op, valor: '', com: 'hoje' };
  if (v && typeof v === 'object') return Object.keys(v).length === 1 && outrosParaComparar(c, campos).some((x) => x.id === v.campo) ? { campo, op: no.op, valor: '', com: 'campo', outro: v.campo } : null;
  const valor = SO_COM_OUTRO.includes(base) ? null : escrito(v);
  return valor === null ? null : { campo, op: no.op, valor };
};
const doGrupo = (/** @type {any} */ no) => (['e', 'ou'].find((g) => Array.isArray(no?.[g]) && no[g].length && Object.keys(no).length === 1) ?? null);
/** @param {any} cond @param {readonly Campo[]} campos @param {(n: string) => string} escrever @returns {Grupo|null} até um grupo dentro do outro */
const grupoNaTela = (cond, campos, escrever, dentro = false) => {
  const junta = /** @type {'e'|'ou'|null} */ (doGrupo(cond));
  const partes = (junta ? cond[junta] : [cond]).map((/** @type {any} */ x) => (doGrupo(x) ? (dentro || !junta ? null : grupoNaTela(x, campos, escrever, true)) : regraNaTela(x, campos, escrever)));
  return partes.includes(null) ? null : { junta: junta ?? 'e', partes };
};
/** @param {Grupo} g @returns {Escolha} */
export const montada = (g) => ({ campo: MONTADA, op: '', valor: '', junta: g.junta, partes: g.partes });
/** A condição guardada, pronta para a pessoa mudar; `null` = é mais do que a tela monta. @param {any} cond @param {readonly Campo[]} campos @returns {Escolha|null} */
export const condicaoNaTela = (cond, campos) => { const g = grupoNaTela(cond, campos, numeroNaEdicao); return g && montada(g); };
/**
 * O mesmo, para quem escreve por conta própria o número de uma comparação só (ele vem com ponto, como está guardado).
 * @param {any} cond @param {readonly Campo[]} campos @returns {Escolha|null}
 */
export const escolhaDaCondicao = (cond, campos) => {
  const uma = doGrupo(cond) ? null : regraNaTela(cond, campos, (n) => n);
  return uma && Object.keys(uma).length === 3 ? uma : condicaoNaTela(cond, campos);
};
