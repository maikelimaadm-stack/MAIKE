/**
 * MAIKE-UA-FORRAGEM — forragem em kg de matéria seca (MS) por hectare, num módulo puro (sem React, sem rede).
 *
 * No app de referência a massa de forragem é um número por pasto (kg MS/ha) e a régua vira massa por uma tabela fixa
 * do país (de pastos temperados). Aqui a régua vira massa pela DENSIDADE DA CULTURA (kg MS/ha por cm de altura),
 * que se ajusta com as amostras de corte da própria fazenda:
 *
 *  - densidade de partida: a da cultura (digitada no cadastro de Culturas) ou, vazia, a SUGESTÃO pela espécie;
 *  - calibração: cada medição pela régua COM amostra de corte da cultura (últimos 365 dias) dá um par
 *    (altura média, massa seca). A densidade da fazenda é Σ massa ÷ Σ altura; a que vale mistura as duas,
 *    com a de partida pesando como `PESO_DA_PARTIDA` amostras: (n × fazenda + 2 × partida) ÷ (n + 2).
 *    Com 2 amostras a fazenda já vale metade; com 18, 90%.
 *  - massa da régua = altura média × densidade; com amostra de corte, vale a massa seca da amostra.
 *  - sobra alvo = altura de saída × densidade (a altura de saída do pasto ou da cultura, D-PROD-223).
 *  - crescimento (kg MS/ha/dia) do mês: o da cultura (12 meses no cadastro) ou, vazio, a sugestão pelo capim
 *    (pico do capim × fator do mês, Brasil Central). Sugestões são ponto de partida: a fazenda ajusta.
 *
 * D-PROD-469 — a sugestão vem primeiro do capim da lista da Embrapa (`catalogoCapins.js`: Marandu, Mombaça, Tifton…);
 * capim fora da lista usa o grupo da espécie. A curva do ano (`FATOR_MES`) é a da Embrapa Cerrados para o Brasil
 * Central, sem adubo de manutenção (planejamento alimentar em pastagem, Tabelas 4 e 5): as águas dão 83% do ano.
 * As ÉPOCAS saem dessa curva, iguais para todo capim (a seca é do clima; o capim muda quanto cresce, não quando):
 * águas a partir de `FRACAO_AGUAS` (nov a abr), seca abaixo de `FRACAO_SECA` (jun a set), transição no meio (mai, out).
 * Ninguém escolhe a época: a data decide. A calibração usa duas épocas (águas e seca, corte em `FRACAO_CALIBRACAO`):
 * a mesma altura tem menos comida na seca (mais capim morto, menos folha). Medição da seca usa as amostras de corte da
 * seca; sem nenhuma, as das águas, com o aviso `fora_da_epoca`.
 */
import { diasEntre, ehDiaValido } from '@/lib/diaCivil';
import { capimDaCultura } from './catalogoCapins';

export const MESES = Object.freeze(['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']);
export const ROTULO_MES = Object.freeze(['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']);
/** Quanto a densidade de partida pesa na calibração (em "amostras"). */
export const PESO_DA_PARTIDA = 2;
/** Janela das amostras que calibram a densidade (dias). */
export const DIAS_CALIBRACAO = 365;
export const KG_MS_POR_CM_MAXIMO = 1000;
export const CRESCIMENTO_MAXIMO = 500;

/**
 * Grupos de espécie da sugestão: densidade (kg MS/ha por cm) e pico de crescimento nas águas (kg MS/ha/dia).
 * Ordem importa: o primeiro que casar com a espécie/nome vale.
 */
export const GRUPOS_FORRAGEM = Object.freeze([
  Object.freeze({ grupo: 'CYNODON', rotulo: 'Cynodon (Tifton, Coastcross, Estrela)', padrao: /cynodon|tifton|coastcross|estrela/, densidade: 180, pico: 80 }),
  Object.freeze({ grupo: 'HUMIDICOLA', rotulo: 'Brachiaria humidicola', padrao: /humidicola|\btupi\b|quicuio/, densidade: 150, pico: 55 }),
  Object.freeze({ grupo: 'DECUMBENS', rotulo: 'Brachiaria decumbens', padrao: /decumbens|basilisk/, densidade: 130, pico: 65 }),
  Object.freeze({ grupo: 'ELEFANTE', rotulo: 'Capim-elefante', padrao: /pennisetum|cenchrus|elefante|napier|capiacu|kurumi/, densidade: 60, pico: 120 }),
  Object.freeze({ grupo: 'PANICUM', rotulo: 'Panicum (Mombaça, Tanzânia, Zuri, Massai…)', padrao: /megathyrsus|panicum|maximus|mombaca|tanzania|zuri|massai|tamani|quenia|colonia/, densidade: 80, pico: 100 }),
  Object.freeze({ grupo: 'BRACHIARIA', rotulo: 'Brachiaria (Marandu, Xaraés, Piatã…)', padrao: /urochloa|brachiaria|braquiaria|brizantha|marandu|xaraes|piata|paiaguas|ruziziensis|ipypora|integra|mulato|sabia/, densidade: 120, pico: 80 }),
  Object.freeze({ grupo: 'LEGUMINOSA', rotulo: 'Leguminosa', padrao: /stylosanthes|estilosantes|leguminosa|amendoim|arachis|leucena|guandu/, densidade: 100, pico: 40 }),
]);
export const GRUPO_GENERICO = Object.freeze({ grupo: 'GENERICO', rotulo: 'Pastagem tropical', padrao: null, densidade: 100, pico: 70 });
/**
 * Fração do melhor mês em cada mês (Brasil Central, Embrapa Cerrados, sem adubo de manutenção; D-PROD-469).
 * Outubro é a média de setembro e novembro (a fonte não traz outubro).
 */
export const FATOR_MES = Object.freeze([0.93, 0.95, 1, 0.91, 0.7, 0.17, 0.09, 0.06, 0.26, 0.6, 0.95, 0.91]);

/** D-PROD-469 — épocas do ano, pela curva do ano (Brasil Central). */
export const EPOCAS = Object.freeze(['AGUAS', 'TRANSICAO', 'SECA']);
export const ROTULO_EPOCA = Object.freeze({ AGUAS: 'Águas', TRANSICAO: 'Transição', SECA: 'Seca' });
/** Mês que cresce pelo menos 75% do melhor mês é das águas. */
export const FRACAO_AGUAS = 0.75;
/** Mês que cresce menos de 30% do melhor mês é da seca. */
export const FRACAO_SECA = 0.3;
/** Calibração em duas épocas: a partir de 50% do melhor mês vale a das águas; abaixo, a da seca. */
export const FRACAO_CALIBRACAO = 0.5;

/** @param {unknown} v @returns {number|null} */
const numero = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
/** @param {unknown} v @returns {number|null} */
const positivo = (v) => {
  const n = numero(v);
  return n !== null && n > 0 ? n : null;
};
/** @param {number} v */
const umaCasa = (v) => Math.round((v + Number.EPSILON) * 10) / 10;
/** @param {unknown} v */
const semAcento = (v) => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/**
 * Grupo da sugestão pela espécie, cultivar e nome da cultura.
 * @param {any} cultura
 */
export const grupoDaCultura = (cultura) => {
  const texto = semAcento(`${cultura?.especie ?? ''} ${cultura?.cultivar ?? ''} ${cultura?.nome ?? ''}`);
  return GRUPOS_FORRAGEM.find((g) => g.padrao.test(texto)) ?? GRUPO_GENERICO;
};

/**
 * D-PROD-469 — a sugestão da cultura: a do capim da lista da Embrapa ou, fora da lista, a do grupo da espécie.
 * @param {any} cultura
 * @returns {{ rotulo: string, densidade: number, pico: number, piso: number, capim: boolean }}
 */
export const sugestaoDaCultura = (cultura) => {
  const capim = capimDaCultura(cultura);
  if (capim) return { rotulo: capim.rotulo, densidade: capim.densidade, pico: capim.pico, piso: capim.piso, capim: true };
  const g = grupoDaCultura(cultura);
  return { rotulo: g.rotulo, densidade: g.densidade, pico: g.pico, piso: 0, capim: false };
};

/**
 * Densidade de partida: a da cultura ou a sugestão.
 * @param {any} cultura
 * @returns {{ kg_ms_por_cm: number, origem: 'CULTURA'|'SUGESTAO' }}
 */
export const densidadeDePartida = (cultura) => {
  const digitada = positivo(cultura?.kg_ms_por_cm);
  if (digitada !== null) return { kg_ms_por_cm: digitada, origem: 'CULTURA' };
  return { kg_ms_por_cm: sugestaoDaCultura(cultura).densidade, origem: 'SUGESTAO' };
};

/**
 * Crescimento sugerido (12 meses, kg MS/ha/dia): pico do capim × fator do mês; capim que aguenta a seca não fica
 * abaixo do seu `piso` × pico. @param {any} cultura @returns {number[]}
 */
export const crescimentoSugerido = (cultura) => {
  const { pico, piso } = sugestaoDaCultura(cultura);
  return FATOR_MES.map((f) => Math.round(pico * Math.max(f, piso)));
};

/**
 * Pares (altura, massa seca) das medições pela régua com amostra de corte da cultura, na janela.
 * @param {any[]} medicoes @param {unknown} culturaId @param {string|null} [hoje] @param {number} [dias]
 * @returns {Array<{ altura: number, massa: number, data: string }>}
 */
export const amostrasDaCultura = (medicoes, culturaId, hoje = null, dias = DIAS_CALIBRACAO) => {
  if (!culturaId) return [];
  const lista = [];
  for (const m of Array.isArray(medicoes) ? medicoes : []) {
    if (!m || String(m.cultura_id ?? '') !== String(culturaId) || m.metodo !== 'REGUA') continue;
    const altura = positivo(m.altura_media_cm);
    const massa = positivo(m.massa_seca_kg_ha);
    const data = String(m.data_medicao ?? '').slice(0, 10);
    if (altura === null || massa === null || !ehDiaValido(data)) continue;
    if (hoje && ehDiaValido(hoje)) {
      const idade = diasEntre(data, hoje);
      if (idade === null || idade < 0 || idade > dias) continue;
    }
    lista.push({ altura, massa, data });
  }
  return lista;
};

/**
 * Densidade que vale para a cultura (kg MS/ha por cm), calibrada pelas amostras da fazenda.
 * D-PROD-469: só as amostras da ÉPOCA de calibração de `diaDaEpoca` (padrão: `hoje`); sem nenhuma dela, as da outra
 * época, com `fora_da_epoca`.
 * @param {any} cultura @param {any[]} medicoes @param {string|null} [hoje] @param {string|null} [diaDaEpoca]
 * @returns {{ kg_ms_por_cm: number, origem: 'CULTURA'|'SUGESTAO'|'CALIBRADA', amostras: number, partida: number,
 *   origem_partida: 'CULTURA'|'SUGESTAO', da_fazenda: number|null, epoca: 'AGUAS'|'SECA'|null, fora_da_epoca: boolean }}
 */
export const densidadeDaCultura = (cultura, medicoes = [], hoje = null, diaDaEpoca = hoje) => {
  const partida = densidadeDePartida(cultura);
  const todas = amostrasDaCultura(medicoes, cultura?.id, hoje);
  const mes = diaDaEpoca ? mesDoDia(diaDaEpoca) : null;
  const epoca = mes ? epocaDaCalibracao(mes) : null;
  const daEpoca = epoca ? todas.filter((p) => epocaDaCalibracao(/** @type {number} */ (mesDoDia(p.data))) === epoca) : todas;
  const pares = daEpoca.length ? daEpoca : todas;
  const foraDaEpoca = Boolean(epoca) && !daEpoca.length && todas.length > 0;
  if (!pares.length) {
    return { kg_ms_por_cm: partida.kg_ms_por_cm, origem: partida.origem, amostras: 0, partida: partida.kg_ms_por_cm, origem_partida: partida.origem, da_fazenda: null, epoca, fora_da_epoca: false };
  }
  const somaMassa = pares.reduce((s, p) => s + p.massa, 0);
  const somaAltura = pares.reduce((s, p) => s + p.altura, 0);
  const daFazenda = somaMassa / somaAltura;
  const n = pares.length;
  const vale = (n * daFazenda + PESO_DA_PARTIDA * partida.kg_ms_por_cm) / (n + PESO_DA_PARTIDA);
  return {
    kg_ms_por_cm: umaCasa(vale),
    origem: 'CALIBRADA',
    amostras: n,
    partida: partida.kg_ms_por_cm,
    origem_partida: partida.origem,
    da_fazenda: umaCasa(daFazenda),
    epoca,
    fora_da_epoca: foraDaEpoca,
  };
};

/** Massa (kg MS/ha, inteiro) de uma altura (cm). @param {unknown} alturaCm @param {unknown} kgMsPorCm */
export const massaDaAltura = (alturaCm, kgMsPorCm) => {
  const h = numero(alturaCm);
  const d = positivo(kgMsPorCm);
  if (h === null || h < 0 || d === null) return null;
  return Math.round(h * d);
};

/**
 * Massa de forragem de uma medição: a da amostra de corte quando houver; senão a régua × densidade; no olho, nada.
 * @param {any} medicao @param {unknown} kgMsPorCm
 * @returns {{ kg_ms_ha: number, origem: 'AMOSTRA'|'REGUA' } | null}
 */
export const massaDaMedicao = (medicao, kgMsPorCm) => {
  if (!medicao || medicao.metodo !== 'REGUA') return null;
  const amostra = positivo(medicao.massa_seca_kg_ha);
  if (amostra !== null) return { kg_ms_ha: Math.round(amostra), origem: 'AMOSTRA' };
  const daRegua = massaDaAltura(medicao.altura_media_cm, kgMsPorCm);
  return daRegua === null ? null : { kg_ms_ha: daRegua, origem: 'REGUA' };
};

/**
 * Crescimento (kg MS/ha/dia) de um mês (1–12): o da cultura ou a sugestão.
 * @param {any} cultura @param {number} mes 1..12
 * @returns {{ kg_ms_ha_dia: number, origem: 'CULTURA'|'SUGESTAO' } | null}
 */
export const crescimentoDoMes = (cultura, mes) => {
  if (!Number.isInteger(mes) || mes < 1 || mes > 12) return null;
  const lista = Array.isArray(cultura?.crescimento_kg_ms_ha_dia) ? cultura.crescimento_kg_ms_ha_dia : [];
  const digitado = numero(lista[mes - 1]);
  if (digitado !== null && digitado >= 0) return { kg_ms_ha_dia: digitado, origem: 'CULTURA' };
  return { kg_ms_ha_dia: crescimentoSugerido(cultura)[mes - 1], origem: 'SUGESTAO' };
};

/** Mês (1–12) de um dia AAAA-MM-DD. @param {string} dia */
export const mesDoDia = (dia) => (ehDiaValido(dia) ? Number(String(dia).slice(5, 7)) : null);

/** D-PROD-469 — a curva do ano do capim (12 meses, kg MS/ha/dia): a da cultura ou a sugestão. @param {any} cultura */
export const curvaDaCultura = (cultura) => MESES.map((_, i) => crescimentoDoMes(cultura, i + 1)?.kg_ms_ha_dia ?? 0);

/** O crescimento do melhor mês da curva (kg MS/ha/dia). @param {any} cultura */
export const picoDaCultura = (cultura) => Math.max(0, ...curvaDaCultura(cultura));

/** Fração do melhor mês (0–1) no mês, pela curva do ano; mês inválido vale 1. @param {number} mes */
const fatorDoMes = (mes) => (Number.isInteger(mes) && mes >= 1 && mes <= 12 ? FATOR_MES[mes - 1] : 1);

/**
 * D-PROD-469 — a época do mês pela curva do ano: águas, transição ou seca (igual para todo capim).
 * @param {number} mes 1..12
 * @returns {'AGUAS'|'TRANSICAO'|'SECA'}
 */
export const epocaDoMes = (mes) => {
  const f = fatorDoMes(mes);
  if (f >= FRACAO_AGUAS) return 'AGUAS';
  return f < FRACAO_SECA ? 'SECA' : 'TRANSICAO';
};

/**
 * D-PROD-469 — a época da calibração (duas): águas ou seca.
 * @param {number} mes 1..12
 * @returns {'AGUAS'|'SECA'}
 */
export const epocaDaCalibracao = (mes) => (fatorDoMes(mes) >= FRACAO_CALIBRACAO ? 'AGUAS' : 'SECA');
