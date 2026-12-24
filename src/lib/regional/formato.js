/**
 * D-PROD-711 — o formato de números, dinheiro, datas e horas que vale na tela.
 *
 * Um lugar só. A moeda e o formato são da EMPRESA aberta (`PerfilFinanceiroEmpresa`, que chega junto da lista de
 * empresas em `formato_regional`); sem perfil valem o Real e o formato brasileiro, com a mesma saída de sempre. A
 * pessoa só escolhe o relógio de 12 ou 24 horas. O idioma da interface NÃO entra aqui: trocar o idioma nunca muda um
 * número. Nada aqui converte câmbio, altera valor gravado ou item da fila de envio.
 *
 * - Valor canônico (texto "1234.56"): `formatarMoeda` e `formatarNumero` de `src/lib/dinheiroDecimal.js`, exatos.
 * - Número já calculado, só para mostrar: `numeroNaTela` e `dinheiroNaTela`.
 * - Dia civil (AAAA-MM-DD): `diaNaTela`. Instante: `dataNaTela`, `horaNaTela`, `dataHoraNaTela`.
 *
 * Trocar para uma empresa de outro formato redesenha a árvore (`RaizDoIdioma`), por isso estas funções servem em
 * qualquer lugar chamado durante o desenho. Nunca guarde o resultado no topo de um arquivo.
 *
 * Imports relativos de propósito: os testes do servidor carregam regras de `src/lib` direto no Node.
 */
import { CASAS_DA_MOEDA, LOCALES_DO_PERFIL, PAISES } from './paises.js';
import { lerPreferenciasRegionais } from './preferencias.js';

export const CHAVE_FORMATO = 'mk-formato-empresa';

/** @typedef {{ pais: string, moeda: string, casas: number, locale: string }} FormatoRegional */

/** @type {Readonly<FormatoRegional>} */
export const FORMATO_PADRAO = Object.freeze({ pais: 'BR', moeda: 'BRL', casas: 2, locale: 'pt-BR' });

/**
 * O perfil da empresa como formato de tela. O que não se reconhece vira o padrão inteiro: nunca a moeda de um lugar
 * com o formato de outro.
 * @param {any} perfil
 * @returns {Readonly<FormatoRegional>}
 */
export const formatoDoPerfil = (perfil) => {
  const moeda = perfil?.moeda;
  const locale = perfil?.locale;
  if (typeof moeda !== 'string' || !Object.hasOwn(CASAS_DA_MOEDA, moeda) || !LOCALES_DO_PERFIL.includes(locale)) return FORMATO_PADRAO;
  const pais = Object.hasOwn(PAISES, perfil.pais ?? '') ? perfil.pais : FORMATO_PADRAO.pais;
  if (moeda === 'BRL' && locale === 'pt-BR' && pais === 'BR') return FORMATO_PADRAO;
  return Object.freeze({ pais, moeda, casas: CASAS_DA_MOEDA[moeda], locale });
};

/** O último formato deste aparelho: a tela abre certa sem internet e sem piscar. Só existe se não for o padrão. */
const lerGuardado = () => {
  try {
    const bruto = window.localStorage.getItem(CHAVE_FORMATO);
    return bruto ? formatoDoPerfil(JSON.parse(bruto)) : FORMATO_PADRAO;
  } catch {
    return FORMATO_PADRAO;
  }
};

let atual = lerGuardado();
/** @type {Set<() => void>} */
const ouvintes = new Set();

/** O formato que está na tela. */
export const formatoAtual = () => atual;
export const localeDaEmpresa = () => atual.locale;
export const moedaDaEmpresa = () => atual.moeda;
export const casasDaEmpresa = () => atual.casas;

/**
 * Põe na tela o formato da empresa aberta. Empresa sem perfil = padrão (não herda o da empresa anterior).
 * @param {any} perfil `formato_regional` da empresa
 */
export const usarFormatoDaEmpresa = (perfil) => {
  const novo = formatoDoPerfil(perfil);
  if (novo.locale === atual.locale && novo.moeda === atual.moeda && novo.pais === atual.pais) return;
  atual = novo;
  try {
    if (novo === FORMATO_PADRAO) window.localStorage.removeItem(CHAVE_FORMATO);
    else window.localStorage.setItem(CHAVE_FORMATO, JSON.stringify({ pais: novo.pais, moeda: novo.moeda, locale: novo.locale }));
  } catch {
    /* aparelho sem armazenamento: vale só nesta abertura */
  }
  for (const fn of [...ouvintes]) fn();
};

/** @param {() => void} fn */
export const acompanharFormato = (fn) => {
  ouvintes.add(fn);
  return () => {
    ouvintes.delete(fn);
  };
};

/** Relê o aparelho (só para os testes). */
export const reiniciarFormato = () => {
  atual = lerGuardado();
};

// ── Números ────────────────────────────────────────────────────────────────────────────────────────────────────────

/**
 * Número já calculado, para mostrar. Para dinheiro ou custo gravado use o texto canônico com `dinheiroDecimal.js`.
 * @param {number} valor @param {Intl.NumberFormatOptions} [opcoes]
 */
export const numeroNaTela = (valor, opcoes) => valor.toLocaleString(atual.locale, opcoes);

/**
 * Dinheiro já calculado, para mostrar, na moeda da empresa e com as casas dela (guarani sem centavos, dinar com três).
 * @param {number} valor @param {Intl.NumberFormatOptions} [opcoes]
 */
export const dinheiroNaTela = (valor, opcoes) => valor.toLocaleString(atual.locale, { style: 'currency', currency: atual.moeda, ...opcoes });

/** Um número já escrito, com o símbolo na frente ("R$ 1.234"). @param {string} texto */
export const comSimbolo = (texto) => `${simboloDaEmpresa()} ${texto}`;

/** O símbolo que sai junto dos valores ("R$", "$", "Gs."), para o título de um campo ou de uma coluna. */
export const simboloDaEmpresa = () =>
  new Intl.NumberFormat(atual.locale, { style: 'currency', currency: atual.moeda }).formatToParts(1).find((p) => p.type === 'currency')?.value ?? atual.moeda;

// ── Campos de número ───────────────────────────────────────────────────────────────────────────────────────────────

/** @type {Map<string, string>} */
const sinais = new Map([['pt-BR', ',']]);

/** O sinal decimal do formato da empresa ("," no Brasil, "." nos Estados Unidos). */
export const sinalDecimal = () => {
  const guardado = sinais.get(atual.locale);
  if (guardado) return guardado;
  const sinal = new Intl.NumberFormat(atual.locale, { minimumFractionDigits: 1 }).formatToParts(1.5).find((p) => p.type === 'decimal')?.value ?? ',';
  sinais.set(atual.locale, sinal);
  return sinal;
};

/** Número com ponto → o texto do campo, sem milhar ("12.5" → "12,5" no Brasil). @param {unknown} v */
export const decimalNoCampo = (v) => String(v).replace('.', sinalDecimal());

/**
 * O texto digitado, escrito com vírgula decimal e sem milhar, para os leitores de número que já existem. Onde o
 * decimal é vírgula o texto passa como está. Onde é ponto, a vírgula é milhar ("1,234.5" → "1234,5"); uma vírgula
 * sozinha e fora do lugar de milhar é o teclado do aparelho ("12,5"; "0,300"). Número canônico ("12.5000") também
 * serve. Para ler o que a pessoa DIGITOU, prefira `lerDigitado` (src/domain/numeroPtBR.js).
 * @param {string} texto
 */
export const digitadoComVirgula = (texto) => {
  if (sinalDecimal() !== '.') return texto;
  const semMilhar = texto.includes('.') || /^-?[1-9]\d{0,2}(,\d{3})+$/.test(texto) ? texto.replace(/,/g, '') : texto;
  return semMilhar.replace('.', ',');
};

/**
 * O que a pessoa digitou num campo de número → o texto que vai para o estado da tela: só dígitos e UM sinal decimal, o
 * da empresa, SEM milhar. No Brasil "1.250" → "1250", "1.250,50" → "1250,50", "12.5" → "12,5", "0.300" → "0,300"; na
 * empresa com ponto decimal, o espelho. Assim nenhum leitor adiante confunde milhar com decimal. O campo continua
 * mostrando o que foi digitado (`useTextoDecimal`).
 *
 * Com o milhar completo antes, o último sinal é o decimal ("1.250." e "1.250.5" ainda são mil duzentos e cinquenta).
 * @param {unknown} texto
 */
export const soDecimal = (texto) => {
  const sinal = sinalDecimal() === '.' ? '.' : ',';
  const grupo = sinal === '.' ? ',' : '.';
  const limpo = String(texto ?? '').replace(/[^\d.,]/g, '');
  const milhar = (/** @type {string} */ s) => /^[1-9]\d{0,2}([.,])\d{3}(\1\d{3})*$/.test(s);
  if (limpo.includes(grupo) && !limpo.includes(sinal) && milhar(limpo)) return limpo.replace(/\D/g, '');
  const ultimo = Math.max(limpo.lastIndexOf('.'), limpo.lastIndexOf(','));
  const corte = ultimo > 0 && milhar(limpo.slice(0, ultimo)) ? ultimo : limpo.search(/[.,]/);
  return corte < 0 ? limpo : `${limpo.slice(0, corte).replace(/\D/g, '')}${sinal}${limpo.slice(corte + 1).replace(/\D/g, '')}`;
};

// ── Datas ──────────────────────────────────────────────────────────────────────────────────────────────────────────

/** @typedef {{ ordem: readonly ('dia'|'mes'|'ano')[], sinal: string }} MoldeDaData */
/** @type {Map<string, MoldeDaData>} */
const moldes = new Map([['pt-BR', { ordem: ['dia', 'mes', 'ano'], sinal: '/' }]]);

/** A ordem e o sinal da data no formato da empresa (dia/mês/ano, mês/dia/ano, ano-mês-dia). @returns {MoldeDaData} */
export const moldeDaData = (locale = atual.locale) => {
  const guardado = moldes.get(locale);
  if (guardado) return guardado;
  const partes = new Intl.DateTimeFormat(locale, { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit', numberingSystem: 'latn' }).formatToParts(new Date(Date.UTC(2026, 10, 25)));
  const nomes = /** @type {Record<string, 'dia'|'mes'|'ano'>} */ ({ day: 'dia', month: 'mes', year: 'ano' });
  /** @type {MoldeDaData} */
  const molde = {
    ordem: partes.filter((p) => nomes[p.type]).map((p) => nomes[p.type]),
    sinal: partes.find((p) => p.type === 'literal')?.value.trim() || '/',
  };
  moldes.set(locale, molde);
  return molde;
};

/**
 * Dia, mês e ano na ordem da empresa. Só junta texto: nenhum fuso entra na conta e o dia nunca anda.
 * @param {string|number} dia @param {string|number} mes @param {string|number} ano
 */
export const juntarData = (dia, mes, ano) => {
  const { ordem, sinal } = moldeDaData();
  const partes = { dia, mes, ano };
  return ordem.map((p) => partes[p]).join(sinal);
};

/** O começo AAAA-MM-DD de um dia civil → a data na tela; o que não é data volta vazio. @param {unknown} iso */
export const diaNaTela = (iso) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso ?? ''));
  return m ? juntarData(m[3], m[2], m[1]) : '';
};

/** Só o dia e o mês, na ordem da empresa. @param {string} dia @param {string} mes */
export const diaEMesNaTela = (dia, mes) => {
  const { ordem, sinal } = moldeDaData();
  return ordem.filter((p) => p !== 'ano').map((p) => (p === 'dia' ? dia : mes)).join(sinal);
};

/** A escolha de 12/24 horas da pessoa; "automático" segue o formato da empresa. @returns {Intl.DateTimeFormatOptions} */
export const relogioDaPessoa = () => {
  const { relogio: r } = lerPreferenciasRegionais();
  return r === '12' ? { hour12: true } : r === '24' ? { hourCycle: 'h23' } : {};
};

/** @param {Date} d @param {Intl.DateTimeFormatOptions} [opcoes] */
export const dataNaTela = (d, opcoes) => d.toLocaleDateString(atual.locale, opcoes);

/** @param {Date} d @param {Intl.DateTimeFormatOptions} [opcoes] */
export const horaNaTela = (d, opcoes) => d.toLocaleTimeString(atual.locale, { ...opcoes, ...relogioDaPessoa() });

/** @param {Date} d @param {Intl.DateTimeFormatOptions} [opcoes] */
export const dataHoraNaTela = (d, opcoes) => d.toLocaleString(atual.locale, { ...opcoes, ...(opcoes && !opcoes.hour && !opcoes.timeStyle ? {} : relogioDaPessoa()) });

/**
 * Data escrita com palavras ("terça-feira, 22 de dezembro"): as palavras são do idioma da PESSOA, não da empresa.
 * @param {Date} d @param {Intl.DateTimeFormatOptions} opcoes
 */
export const dataPorExtenso = (d, opcoes) => d.toLocaleDateString(lerPreferenciasRegionais().idioma, opcoes);

/** Minutos do fuso em relação ao UTC num instante; sem fuso, os do aparelho. @param {string|undefined} fuso @param {Date} quando */
export const minutosDoUtc = (fuso, quando) => {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone: fuso, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', numberingSystem: 'latn' })
      .formatToParts(quando)
      .map((x) => [x.type, Number(x.value)]),
  );
  return Math.round((Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - quando.getTime()) / 60000);
};
