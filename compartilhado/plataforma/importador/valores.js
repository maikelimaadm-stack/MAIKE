/**
 * Importador — do que está escrito na célula para o valor do campo.
 *
 * "05/04/2026" e "1.234" têm duas leituras. Quem decide é a coluna inteira (`formatoDaColuna`): um "25/04" ou um "1,5"
 * em qualquer linha resolve para todas; sem nenhum, a pessoa escolhe. Aqui nunca se adivinha.
 */
import { CEM, arredondar, comparar, escreverDecimal, lerDecimal, multiplicar } from '../decimal.js';
import { ehDia } from '../periodos.js';
import { ERROS_DE_CELULA, chaveDoTexto, cortar, pareceDeGente, semValor, textoDaCelula } from './celulas.js';

/** @typedef {import('./celulas.js').Celula} Celula */
/** Um documento de pessoa ou empresa que o destino conhece. @typedef {{ id: string, digitos: number, valido: (v: string) => boolean }} Documento */

export const TIPOS_DE_CAMPO = Object.freeze(['texto', 'codigo', 'inteiro', 'decimal', 'dinheiro', 'data', 'data_hora', 'hora', 'booleano', 'documento', 'email', 'opcao']);
export const FORMATOS_DE_DATA = Object.freeze(['dma', 'mda']);
export const FORMATOS_DE_NUMERO = Object.freeze(['virgula', 'ponto']);

const SIMBOLOS = Object.freeze({
  BRL: ['r$'], USD: ['us$', 'u$s', '$'], EUR: ['€'], PYG: ['₲', 'gs', 'gs.'], ARS: ['$', 'ar$'], UYU: ['$', '$u'], BOB: ['bs', 'bs.'], MXN: ['$', 'mx$'],
  CAD: ['$', 'c$', 'ca$'], AUD: ['$', 'a$', 'au$'], JPY: ['¥', '￥'], KWD: ['kd'], GBP: ['£'],
});
/** Todo símbolo e sigla que se reconhece como moeda, da fazenda ou não. */
export const MOEDAS_CONHECIDAS = new Set([...Object.values(SIMBOLOS).flat(), ...Object.keys(SIMBOLOS).map((m) => m.toLowerCase())]);
/** O símbolo é da moeda da fazenda? @param {string} simbolo @param {string} moeda */
const ehDaMoeda = (simbolo, moeda) => simbolo === moeda.toLowerCase() || (Object.hasOwn(SIMBOLOS, moeda) && /** @type {readonly string[]} */ (SIMBOLOS[/** @type {keyof typeof SIMBOLOS} */ (moeda)]).includes(simbolo));
const MESES = Object.freeze({
  jan: 1, ene: 1, fev: 2, feb: 2, mar: 3, abr: 4, apr: 4, mai: 5, may: 5, jun: 6, jul: 7, ago: 8, aug: 8, set: 9, sep: 9, sept: 9, out: 10, oct: 10, nov: 11, dez: 12, dic: 12, dec: 12,
});

/** O maior texto que se tenta ler como número ou data. Texto de célula não vai para expressão sem passar por aqui. */
const ESCRITA_MAXIMA = 100;
/** A planilha guarda 15 algarismos; do 16º em diante ela já trocou por zero. */
const ALGARISMOS_CERTOS = 15;

// ── Número ──

/** Separa o símbolo de moeda do número. @param {string} t @returns {{ corpo: string, simbolo: string|null, negativo: boolean }} */
const partesDoNumero = (t) => {
  // Os espaços repetidos viram um só antes da expressão: com muitos seguidos, ela tentaria todas as divisões entre eles.
  let corpo = t.trim().replace(/\s+/g, ' ').replace(/−/g, '-');
  if (corpo.length > ESCRITA_MAXIMA) return { corpo: '', simbolo: null, negativo: false };
  let negativo = false;
  // O zero do formato contábil: "R$ -".
  const zero = /^([^\d.,\s-]{1,3}[.$]?) ?-$/u.exec(corpo);
  if (zero) return { corpo: '0', simbolo: zero[1].toLowerCase(), negativo: false };
  const parenteses = /^\((.*)\)$/.exec(corpo);
  if (parenteses) { negativo = true; corpo = parenteses[1].trim(); }
  if (corpo.startsWith('-')) { negativo = !negativo; corpo = corpo.slice(1).trim(); }
  const m = /^([^\d.,\s-]{1,3}[.$]?)?\s*(-?)\s*(\d[\d.,'’ ]*?|[.,]\d+)\s*([^\d.,\s]{1,3}\.?)?$/u.exec(corpo);
  if (!m || (m[1] && m[4])) return { corpo: '', simbolo: null, negativo };
  return { corpo: m[3].replace(/(\d)[ '’](?=\d{3}(?!\d))/g, '$1'), simbolo: (m[1] ?? m[4] ?? '').toLowerCase() || null, negativo: m[2] ? !negativo : negativo };
};

/** O que um texto conta sobre a escrita dos números da coluna. @param {string} t @returns {'virgula'|'ponto'|'tanto_faz'|'ambiguo'|null} */
export const pistaDoNumero = (t) => {
  const { corpo } = partesDoNumero(t);
  if (!corpo) return null;
  if (/^\d+$/.test(corpo)) return 'tanto_faz';
  if (!/^[\d.,]+$/.test(corpo)) return null;
  const v = corpo.lastIndexOf(',');
  const p = corpo.lastIndexOf('.');
  const da = (/** @type {'virgula'|'ponto'} */ f) => (numeroNoFormato(corpo, f) ? f : null);
  if (v >= 0 && p >= 0) return da(v > p ? 'virgula' : 'ponto');
  const sinal = v >= 0 ? ',' : '.';
  const decimal = v >= 0 ? 'virgula' : 'ponto';
  if (corpo.split(sinal).length > 2) return da(decimal === 'virgula' ? 'ponto' : 'virgula');
  return /^[1-9]\d{0,2}[.,]\d{3}$/.test(corpo) ? 'ambiguo' : da(decimal);
};

/** @param {string} corpo @param {string} formato @returns {string|null} texto canônico */
const numeroNoFormato = (corpo, formato) => {
  const [decimal, milhar] = formato === 'virgula' ? [',', '\\.'] : ['\\.', ','];
  if (!new RegExp(`^([1-9]\\d{0,2}(${milhar}\\d{3})+|\\d*)(${decimal}\\d+)?$`).test(corpo)) return null;
  const limpo = corpo.replace(new RegExp(milhar, 'g'), '').replace(',', '.');
  const [inteira, fracao = ''] = limpo.split('.');
  if (inteira.length > 30 || fracao.length > 20) return null;
  return `${inteira.replace(/^0+(?=\d)/, '') || '0'}${fracao ? `.${fracao}` : ''}`;
};

// ── Data ──

/** @param {number} a @param {number} m @param {number} d */
const dia = (a, m, d) => { const t = `${String(a).padStart(4, '0')}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`; return ehDia(t) ? t : null; };
/** @param {string} a */
const ano = (a) => (a.length > 2 ? Number(a) : Number(a) + (Number(a) < 50 ? 2000 : 1900));

/**
 * As leituras possíveis de um texto de data. Ano com dois algarismos: até 49 é 2000, daí para cima é 1900.
 * @param {string} t @returns {{ unica?: string, dma?: string|null, mda?: string|null }|null}
 */
const leiturasDaData = (t) => {
  if (t.length > ESCRITA_MAXIMA) return null;
  const s = t.trim().toLowerCase().replace(/[t ]\d{1,2}:\d{2}(:\d{2}(\.\d+)?)?\s*(z|[ap]\.?m\.?|[+-]\d{2}:?\d{2})?$/, '').trim();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (m) { const d = dia(Number(m[1]), Number(m[2]), Number(m[3])); return d ? { unica: d } : null; }
  m = /^(\d{1,2})[-/. ]+(?:de )?([a-zç]{3,10})\.?[-/. ]+(?:de )?(\d{4}|\d{2})$/.exec(s);
  if (m) {
    const nome = m[2];
    const mes = Object.hasOwn(MESES, nome) ? MESES[/** @type {keyof typeof MESES} */ (nome)] : MESES[/** @type {keyof typeof MESES} */ (nome.slice(0, 3))];
    const d = mes ? dia(ano(m[3]), mes, Number(m[1])) : null;
    return d ? { unica: d } : null;
  }
  m = /^(\d{1,2})([-/.])(\d{1,2})\2(\d{4}|\d{2})$/.exec(s);
  if (!m) return null;
  const dma = dia(ano(m[4]), Number(m[3]), Number(m[1]));
  const mda = dia(ano(m[4]), Number(m[1]), Number(m[3]));
  if (!dma && !mda) return null;
  return dma === mda ? { unica: /** @type {string} */ (dma) } : { dma, mda };
};

/** "25/04" ou "25-abr": a planilha mostrava a data sem o ano, e foi assim que ela saiu. */
const SEM_ANO = /^\d{1,2}(?:[-/.]\d{1,2}|[-/. ]+(?:de )?[a-zç]{3,10}\.?)$/i;

/** @param {string} t @returns {'dma'|'mda'|'tanto_faz'|'ambiguo'|null} */
export const pistaDaData = (t) => {
  const l = leiturasDaData(t);
  if (!l) return null;
  return l.unica ? 'tanto_faz' : l.dma && l.mda ? 'ambiguo' : l.dma ? 'dma' : 'mda';
};

/**
 * O formato que a coluna inteira mostra. `ambiguo`: há valores com duas leituras e nenhum que decida; `misturado`: há
 * prova dos dois lados. Nos dois casos a pessoa escolhe, e a linha que não couber na escolha vira erro.
 *
 * `trocadas`: a coluna tem texto que prova uma escrita e, no meio, datas de verdade (todas até o dia 12, ou qualquer uma se o
 * texto começa pelo mês). É o que sobra de um CSV
 * aberto numa planilha de outro país: "04/25" ficou texto, e "05/04" virou 5 de abril em vez de 4 de maio. Não há como
 * saber pelo arquivo, então a pessoa escolhe e é avisada.
 * @param {ReadonlyArray<Celula|undefined>} celulas @param {(t: string) => string|null} pista
 * @returns {{ situacao: 'certo'|'ambiguo'|'misturado'|'tanto_faz', formato: string|null, lidos: number, exemplo: string|null, trocadas?: number }}
 */
export const formatoDaColuna = (celulas, pista) => {
  /** @type {Record<string, number>} */
  const provas = {};
  let duvidas = 0;
  let lidos = 0;
  let exemplo = null;
  let datas = 0;
  let certas = 0;
  for (const c of celulas) {
    if (c && typeof c === 'object' && 'd' in c) { datas += 1; if (Number(c.d.slice(8, 10)) > 12) certas += 1; }
    const p = typeof c === 'string' ? pista(c) : null;
    if (!p) continue;
    lidos += 1;
    if (p === 'ambiguo') { duvidas += 1; exemplo ??= /** @type {string} */ (c); } else if (p !== 'tanto_faz') provas[p] = (provas[p] ?? 0) + 1;
  }
  const lados = Object.keys(provas);
  if (lados.length > 1) return { situacao: 'misturado', formato: null, lidos, exemplo };
  if (lados.length && datas && (lados[0] === 'mda' || !certas)) return { situacao: 'misturado', formato: null, lidos, exemplo, trocadas: datas };
  if (lados.length) return { situacao: 'certo', formato: lados[0], lidos, exemplo: null };
  return { situacao: duvidas ? 'ambiguo' : 'tanto_faz', formato: null, lidos, exemplo };
};

// ── Hora ──

/** "8:30", "08h30", "8h", "8:30 PM" → "08:30"; `null` se não for hora. @param {string} t */
const lerHora = (t) => {
  const m = /^(\d{1,2})(?:(?::|h)(\d{2}))?(?::\d{2}(?:\.\d+)?)?\s*(h|hs|horas|[ap]\.?m\.?)?$/i.exec(t.trim());
  if (!m || !(m[2] || m[3])) return null;
  const metade = /^[ap]/i.test(m[3] ?? '') ? /** @type {string} */ (m[3])[0].toLowerCase() : null;
  const h = Number(m[1]);
  if (metade ? h < 1 || h > 12 : h > 23) return null;
  const hora = metade ? (h % 12) + (metade === 'p' ? 12 : 0) : h;
  return Number(m[2] ?? 0) > 59 ? null : `${String(hora).padStart(2, '0')}:${m[2] ?? '00'}`;
};
/** A hora no fim de "05/12/2026 08:30"; `''` se não há nenhuma. @param {string} t */
const horaNoFim = (t) => /[t ](\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?\s*(?:[ap]\.?m\.?)?)\s*$/i.exec(t)?.[1] ?? '';

// ── A conversão ──

const SIM = new Set(['sim', 's', 'si', 'yes', 'y', 'true', 'verdadeiro', 'v', '1', 'x', 'ativo', 'ativa', 'active', 'activo']);
const NAO = new Set(['nao', 'n', 'no', 'false', 'falso', 'f', '0', 'inativo', 'inativa', 'inactive', 'inactivo']);
/** Sim ou não, `null` se não for nenhum dos dois. @param {string} texto */
export const simOuNao = (texto) => { const k = chaveDoTexto(cortar(texto, ESCRITA_MAXIMA)); return SIM.has(k) ? true : NAO.has(k) ? false : null; };
/** Partes separadas por ponto, sem duas leituras da mesma letra: o tempo não cresce com o tamanho. @param {string} t */
export const ehEmail = (t) => t.length <= 254 && /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(t);
/** @param {string} codigo @param {string} mensagem */
const erro = (codigo, mensagem) => ({ erro: { codigo, mensagem } });
const soDigitos = (/** @type {string} */ t) => t.replace(/\D/g, '');

/**
 * @typedef {{ id: string, nome: string, tipo: string, casas?: number, minimo?: string, maximo?: string, maximo_de_letras?: number, documentos?: readonly string[], varios?: boolean, ate_hoje?: boolean, porcento?: boolean, traduz?: Readonly<Record<string, string>> }} CampoDoDestino `porcento`: guarda 7.5 para 7,5%; `traduz`: outro jeito de escrever o mesmo valor ("Mato Grosso" é MT), pela `chaveDoTexto`
 * @typedef {{ documentos?: readonly Documento[], moeda?: string, listas?: Record<string, ListaDeNomes>, ultimo_dia?: string }} ContextoDaConversao
 * @typedef {{ valor?: any, aviso?: string, erro?: { codigo: string, mensagem: string } }} Convertido
 */

/** @param {CampoDoDestino} campo @param {Celula} c @param {string|null} formato @param {ContextoDaConversao} contexto @returns {Convertido} */
const lerNumeroDoCampo = (campo, c, formato, contexto) => {
  const inteiro = campo.tipo === 'inteiro';
  /** @type {string|null} */
  let canonico = null;
  /** @type {string[]} */
  const avisos = [];
  let porcento = false;
  let escritoEmCem = false;
  const moeda = contexto.moeda ?? '';
  const outraMoeda = () => erro('MOEDA_DIFERENTE', `o valor não está na moeda da fazenda (${moeda})`);
  if (c && typeof c === 'object' && 'n' in c) {
    if (c.s && campo.tipo === 'dinheiro' && !ehDaMoeda(c.s, moeda)) return outraMoeda();
    canonico = c.n;
    porcento = c.p === true;
    if (porcento && !campo.porcento) avisos.push(`a célula é uma porcentagem, e entra como ${c.n.replace('.', ',')}`);
    if (c.m) avisos.push('veio de uma célula mesclada: o mesmo número entra em todas as linhas dela');
  }
  else if (typeof c === 'string') {
    const { corpo, simbolo, negativo } = partesDoNumero(c);
    if (!corpo) return erro('NUMERO_INVALIDO', 'não é um número');
    // "7,5%" num campo de porcentagem é 7,5; nos outros é 0,075, como na célula com formato de porcentagem.
    if (simbolo === '%') escritoEmCem = !campo.porcento; else if (simbolo) {
      if (campo.tipo !== 'dinheiro') return erro('NUMERO_INVALIDO', 'há um texto junto do número');
      if (!ehDaMoeda(simbolo, moeda)) return outraMoeda();
    }
    const pista = pistaDoNumero(corpo);
    if (pista === 'ambiguo' && !formato) return erro('FORMATO_AMBIGUO', 'diga se a vírgula desta coluna separa as casas ou o milhar');
    canonico = numeroNoFormato(corpo, formato ?? (pista === 'ponto' ? 'ponto' : 'virgula'));
    if (canonico === null) return erro('NUMERO_INVALIDO', 'o número não está no formato escolhido para a coluna');
    if (negativo) canonico = `-${canonico}`;
    if (escritoEmCem) {
      try { canonico = escreverDecimal(multiplicar(lerDecimal(canonico), UM_CENTESIMO)); } catch { return erro('NUMERO_INVALIDO', 'o número é grande demais'); }
      avisos.push(`está escrito como porcentagem, e entra como ${canonico.replace('.', ',')}`);
    }
  }
  if (canonico === null) return erro('NUMERO_INVALIDO', 'não é um número');
  let valor;
  try { valor = lerDecimal(canonico); if (porcento && campo.porcento) valor = multiplicar(valor, CEM); } catch { return erro('NUMERO_INVALIDO', 'o número é grande demais'); }
  const casas = inteiro ? 0 : campo.casas ?? 4;
  const redondo = arredondar(valor, casas);
  const mudou = comparar(redondo, valor) !== 0;
  if (mudou && inteiro) return erro('NUMERO_INVALIDO', 'precisa ser um número inteiro');
  if (campo.minimo !== undefined && comparar(redondo, lerDecimal(campo.minimo)) < 0) return erro('FORA_DA_FAIXA', `o menor valor aceito é ${campo.minimo}`);
  if (campo.maximo !== undefined && comparar(redondo, lerDecimal(campo.maximo)) > 0) return erro('FORA_DA_FAIXA', `o maior valor aceito é ${campo.maximo}`);
  if (mudou) avisos.push(`arredondado para ${casas} casas`);
  return { valor: escreverDecimal(redondo), ...(avisos.length ? { aviso: avisos.join('; ') } : {}) };
};

/** Documento: os zeros que a planilha come à esquerda voltam, e só valem se o dígito verificador fechar. @param {CampoDoDestino} campo @param {string} texto @param {ContextoDaConversao} contexto @returns {Convertido} */
const lerDocumento = (campo, texto, contexto) => {
  if (/[a-z]/i.test(texto)) return erro('DOCUMENTO_INVALIDO', 'o documento tem letras');
  const d = soDigitos(texto);
  const aceitos = (contexto.documentos ?? []).filter((x) => !campo.documentos || campo.documentos.includes(x.id));
  const nomes = aceitos.map((x) => x.id.toUpperCase()).join(' ou ');
  for (const x of aceitos) if (d.length === x.digitos) return x.valido(d) ? { valor: { documento: x.id, numero: d } } : erro('DOCUMENTO_INVALIDO', `o dígito verificador do ${x.id.toUpperCase()} não confere`);
  const achados = d.length >= 6 ? aceitos.filter((x) => d.length < x.digitos && x.digitos - d.length <= 3 && x.valido(d.padStart(x.digitos, '0'))) : [];
  if (achados.length === 1) return { valor: { documento: achados[0].id, numero: d.padStart(achados[0].digitos, '0') }, aviso: 'os zeros do começo do documento foram recolocados' };
  return erro('DOCUMENTO_INVALIDO', `não é um ${nomes} completo`);
};

const UM_CENTESIMO = lerDecimal('0.01');
const SEPARADOR = /([,;/|+\n]| e )/i;
/** Quantos pedaços se tenta juntar num nome só: "Lavar, secar e guardar" são três. */
const PEDACOS_DO_NOME = 6;
/**
 * Os nomes escritos numa célula só. O nome do cadastro pode ter vírgula, barra ou "e" ("Sal e ureia"): em cada ponto vale o pedaço
 * mais comprido que está na lista escrito assim, com a vírgula ou o "e", e só o que não está se separa: "Maria, José" são dois,
 * mesmo havendo uma Maria José. @param {string} texto @param {ListaDeNomes|undefined} lista @returns {string[]}
 */
const partesDaLista = (texto, lista) => {
  // Os espaços repetidos viram um só antes: com muitos seguidos, a expressão tentaria todos.
  const pedacos = texto.replace(/[ \t]+/g, ' ').split(SEPARADOR);
  /** @type {string[]} */
  const partes = [];
  for (let i = 0; i < pedacos.length; i += 2) {
    if (!pedacos[i].trim()) continue;
    let ate = Math.min(pedacos.length - 1, i + 2 * (PEDACOS_DO_NOME - 1));
    while (ate > i && (!pedacos[ate].trim() || !lista?.escrito_assim?.(pedacos.slice(i, ate + 1).join('')))) ate -= 2;
    partes.push(pedacos.slice(i, ate + 1).join('').trim());
    i = ate;
  }
  return partes;
};

/** @param {CampoDoDestino} campo @param {string} texto @param {ContextoDaConversao} contexto @returns {Convertido} */
const lerOpcao = (campo, texto, contexto) => {
  const lista = contexto.listas?.[campo.id];
  const partes = campo.varios ? partesDaLista(texto, lista) : [texto];
  /** @type {string[]} */
  const avisos = [];
  /** @type {any[]} */
  const valores = [];
  for (const p of partes) {
    const v = lista?.achar(p);
    if (v === undefined) return erro('NAO_CADASTRADO', campo.varios && partes.length > 1 ? 'um dos nomes não está no cadastro' : 'não está no cadastro');
    if (v === REPETIDO) return erro('NOME_REPETIDO', 'há mais de um cadastro com este nome');
    if (lista?.pelo_numero?.(p)) avisos.push(`achado pelo número do registro, e não pelo nome${v?.rotulo && !pareceDeGente(v.rotulo) ? `: "${cortar(v.rotulo, 60)}"` : ''}`);
    if (!valores.includes(v)) valores.push(v);
  }
  return { valor: campo.varios ? valores : valores[0], ...(avisos.length ? { aviso: avisos.join('; ') } : {}) };
};

/**
 * A data de algo que já aconteceu (nascimento, compra) não pode ser depois de hoje. Quando é, quase sempre foi o ano com dois
 * algarismos ("45"): não se adivinha o século. O que foi lido de dois algarismos volta escrito inteiro, para a pessoa ver.
 * @param {CampoDoDestino} campo @param {string} dia @param {boolean} curto @param {ContextoDaConversao} contexto @returns {Convertido}
 */
const conferirDia = (campo, dia, curto, contexto) => {
  if (campo.ate_hoje && contexto.ultimo_dia && dia > contexto.ultimo_dia) return erro('DATA_NO_FUTURO', curto ? 'o ano com dois algarismos cairia depois de hoje; escreva o ano com quatro' : 'a data é depois de hoje');
  return { valor: dia, ...(curto ? { aviso: `o ano com dois algarismos foi lido como ${dia.slice(0, 4)}` } : {}) };
};

/** Como se lê o que a pessoa digitou para todas as linhas, quando sozinho ele teria duas leituras: a escrita do sistema. */
const ESCRITA_DO_SISTEMA = Object.freeze({ data: 'dma', data_hora: 'dma', inteiro: 'virgula', decimal: 'virgula', dinheiro: 'virgula' });
/**
 * O valor igual para todas as linhas. Não há coluna que prove a escrita, nem o que escolher: "05/12" é cinco de dezembro.
 * @param {CampoDoDestino} campo @param {string} texto @param {ContextoDaConversao} contexto @returns {Convertido}
 */
export const converterPadrao = (campo, texto, contexto) => {
  const r = converter(campo, texto, null, contexto);
  return r.erro?.codigo === 'FORMATO_AMBIGUO' ? converter(campo, texto, ESCRITA_DO_SISTEMA[/** @type {keyof typeof ESCRITA_DO_SISTEMA} */ (campo.tipo)], contexto) : r;
};

/** A célula não diz nada a este campo: vazia, ou um traço que não é o nome de uma das opções. @param {CampoDoDestino} campo @param {Celula|undefined} c @param {ContextoDaConversao} contexto */
export const vaziaPara = (campo, c, contexto) => semValor(c) && !(typeof c === 'string' && campo.tipo === 'opcao' && contexto.listas?.[campo.id]?.achar(c) !== undefined);

/**
 * O valor do campo, um erro com o motivo, ou `{ valor: null }` quando a célula está vazia. O motivo nunca repete o que
 * está escrito na célula: ele vai para telas e relatórios, e a célula pode ser um documento.
 * @param {CampoDoDestino} campo @param {Celula|undefined} c @param {string|null} formato @param {ContextoDaConversao} contexto @returns {Convertido}
 */
export const converter = (campo, c, formato, contexto) => {
  if (vaziaPara(campo, c, contexto) || c === null || c === undefined) return { valor: null };
  if (typeof c === 'object' && 'e' in c) return erro('CELULA_COM_ERRO', ERROS_DE_CELULA[/** @type {keyof typeof ERROS_DE_CELULA} */ (c.e)] ?? 'não dá para ler a célula');
  const texto = textoDaCelula(c);
  switch (campo.tipo) {
    case 'inteiro':
    case 'decimal':
    case 'dinheiro': return lerNumeroDoCampo(campo, c, formato, contexto);
    case 'data': {
      if (typeof c === 'object') return 'd' in c && ehDia(c.d.slice(0, 10)) ? conferirDia(campo, c.d.slice(0, 10), false, contexto) : erro('DATA_INVALIDA', 'não é uma data');
      const l = leiturasDaData(c);
      if (!l) return SEM_ANO.test(c.trim()) ? erro('DATA_SEM_ANO', 'falta o ano; na planilha, mostre a coluna com o ano (25/04/2026) e salve de novo') : erro('DATA_INVALIDA', 'não é uma data que exista');
      const curto = !/\d{4}/.test(c);
      if (l.unica) return conferirDia(campo, l.unica, curto, contexto);
      if (!formato && l.dma && l.mda) return erro('FORMATO_AMBIGUO', 'diga se a data desta coluna começa pelo dia ou pelo mês');
      const v = formato ? l[/** @type {'dma'|'mda'} */ (formato)] : l.dma ?? l.mda;
      return v ? conferirDia(campo, v, curto, contexto) : erro('DATA_INVALIDA', 'a data não está no formato escolhido para a coluna');
    }
    case 'data_hora': {
      // Já com o fuso escrito: é um instante, sem conta nenhuma a fazer.
      const comFuso = typeof c === 'string' ? /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})(:\d{2})?(?:\.\d+)?\s*(?:(z)|([+-]\d{2}):?(\d{2}))$/i.exec(c.trim()) : null;
      if (comFuso) {
        const instante = Date.parse(`${comFuso[1]}T${comFuso[2]}${comFuso[3] ?? ':00'}${comFuso[4] ? 'Z' : `${comFuso[5]}:${comFuso[6]}`}`);
        return Number.isNaN(instante) || !leiturasDaData(comFuso[1]) ? erro('HORA_INVALIDA', 'a data ou a hora não existe') : { valor: new Date(instante).toISOString() };
      }
      const doDia = converter({ ...campo, tipo: 'data' }, c, formato, contexto);
      if (doDia.erro) return doDia;
      const escrita = typeof c === 'object' && 'd' in c ? c.d.slice(11) : horaNoFim(texto);
      const h = escrita ? lerHora(escrita) : '00:00';
      if (!h) return erro('HORA_INVALIDA', 'a hora não existe');
      const avisos = [doDia.aviso, escrita ? null : 'sem hora na planilha: ficou 00:00'].filter(Boolean);
      return { valor: `${doDia.valor}T${h}`, ...(avisos.length ? { aviso: avisos.join('; ') } : {}) };
    }
    case 'hora': {
      // A célula pode ter o dia junto: "05/12/2026 08:30" formatado para mostrar só a hora.
      const h = typeof c === 'string' ? lerHora(horaNoFim(c) || c) : 'd' in c && c.d.length > 10 ? c.d.slice(11, 16) : null;
      return h ? { valor: h } : erro('HORA_INVALIDA', 'não é uma hora; escreva como 08:30');
    }
    case 'booleano': {
      if (typeof c === 'object' && 'b' in c) return { valor: c.b };
      const v = simOuNao(texto);
      return v === null ? erro('SIM_OU_NAO', 'escreva Sim ou Não') : { valor: v };
    }
    case 'documento': return lerDocumento(campo, texto, contexto);
    case 'opcao': return lerOpcao(campo, texto, contexto);
    case 'email': return ehEmail(texto) ? { valor: texto } : erro('EMAIL_INVALIDO', 'o e-mail está incompleto');
    default: {
      const outro = campo.traduz?.[chaveDoTexto(cortar(texto, ESCRITA_MAXIMA))];
      if (outro) return { valor: outro };
      const o_que = campo.tipo === 'codigo' ? 'código' : 'texto';
      if (typeof c === 'object' && 'd' in c) return erro('CODIGO_CORTADO', `a planilha trocou o ${o_que} por uma data; formate a coluna como texto`);
      if (typeof c === 'object' && 'n' in c && c.n.replace(/^-|\..*$/g, '').length > ALGARISMOS_CERTOS) return erro('CODIGO_CORTADO', `o número passa de ${ALGARISMOS_CERTOS} algarismos e a planilha trocou os últimos por zero; formate a coluna como texto`);
      if (campo.tipo === 'codigo' && /^\d+([.,]\d+)?e\+\d+$/i.test(texto)) return erro('CODIGO_CORTADO', 'a planilha trocou o código por um número abreviado e perdeu algarismos; formate a coluna como texto');
      if (campo.maximo_de_letras && [...texto].length > campo.maximo_de_letras) return erro('TEXTO_GRANDE', `passa de ${campo.maximo_de_letras} caracteres`);
      return { valor: texto };
    }
  }
};

// ── Listas: o nome escrito na planilha → o cadastro ──

export const REPETIDO = Symbol('repetido');
/** `pelo_numero`: o texto só foi achado pelo número, e a pessoa precisa saber. @typedef {{ achar: (texto: string) => any, opcoes: string[], pelo_numero?: (texto: string) => boolean, escrito_assim?: (texto: string) => boolean }} ListaDeNomes `escrito_assim`: há um nome igual a menos de acento e caixa, com a mesma pontuação */
/** @param {string} t */
const comPontuacao = (t) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').replace(/ ?([,;/|+]) ?/g, '$1').trim();
/**
 * Acha pelo nome, sem ligar para acento, caixa e pontuação. O nome exato ganha do parecido; dois cadastros com o mesmo
 * nome não se escolhem sozinhos. O número do registro (`numero`) só vale quando nenhum nome é igual ao que está escrito.
 * @param {ReadonlyArray<{ valor: any, nomes: readonly (string|null|undefined)[], numero?: string|number|null }>} itens @returns {ListaDeNomes}
 */
export const listaDeNomes = (itens) => {
  /** @type {Map<string, any>[]} */
  const [exatos, soltos, numeros] = [new Map(), new Map(), new Map()];
  const por = (/** @type {Map<string, any>} */ m, /** @type {string} */ k, /** @type {any} */ v) => { if (k) m.set(k, m.has(k) && m.get(k) !== v ? REPETIDO : v); };
  for (const { valor, nomes } of itens) for (const n of nomes) if (n) { por(exatos, n.trim().toUpperCase(), valor); por(soltos, chaveDoTexto(n), valor); }
  for (const { valor, numero } of itens) if (numero !== undefined && numero !== null) numeros.set(String(numero), valor);
  const escritos = new Set(itens.flatMap((i) => i.nomes.flatMap((n) => (n ? [comPontuacao(n)] : []))));
  const peloNome = (/** @type {string} */ texto) => { const e = exatos.get(texto.trim().toUpperCase()); return e !== undefined && e !== REPETIDO ? e : soltos.get(chaveDoTexto(texto)) ?? e; };
  return {
    achar: (texto) => peloNome(texto) ?? numeros.get(texto.trim()),
    pelo_numero: (texto) => numeros.has(texto.trim()) && peloNome(texto) === undefined,
    escrito_assim: (texto) => escritos.has(comPontuacao(texto)),
    opcoes: itens.map((i) => i.nomes.find(Boolean) ?? '').filter(Boolean),
  };
};
