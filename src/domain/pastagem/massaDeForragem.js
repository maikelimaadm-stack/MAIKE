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
 *  - crescimento (kg MS/ha/dia): o da situação do capim que a fazenda marca (verde, mais ou menos ou seco), pelos 3
 *    números do cadastro da cultura (`situacaoDoCapim.js`).
 *
 * D-PROD-470 — a sugestão da densidade vem primeiro do capim da lista (`catalogoCapins.js`: Marandu, Mombaça, Tifton…);
 * capim fora da lista usa o grupo da espécie. A calibração usa duas épocas (águas e seca): a mesma altura tem menos
 * comida na seca (mais capim morto, menos folha). Medição da seca usa as amostras de corte da seca; sem nenhuma, as das
 * águas, com o aviso `fora_da_epoca`.
 *
 * D-PROD-490 — sem calendário: a época de cada dia sai da situação marcada pela fazenda (seco → seca; verde e mais ou
 * menos → águas). Sem nenhuma marcação, a calibração usa todas as amostras.
 */
import { diasEntre, ehDiaValido } from '@/lib/diaCivil';
import { capimDaCultura } from './catalogoCapins';
import { epocaDaCalibracao } from './situacaoDoCapim';
import { t } from '@/lib/i18n';

/** Quanto a densidade de partida pesa na calibração (em "amostras"). */
export const PESO_DA_PARTIDA = 2;
/** Janela das amostras que calibram a densidade (dias). */
export const DIAS_CALIBRACAO = 365;
export const KG_MS_POR_CM_MAXIMO = 1000;
export const CRESCIMENTO_MAXIMO = 500;

/**
 * Grupos de espécie da sugestão da densidade (kg MS/ha por cm).
 * Ordem importa: o primeiro que casar com a espécie/nome vale.
 */
export const GRUPOS_FORRAGEM = Object.freeze([
  Object.freeze({ grupo: 'CYNODON', get rotulo() { return t("livestock.cynodonTiftonCoastcrossEstrela", "Cynodon (Tifton, Coastcross, Estrela)"); }, padrao: /cynodon|tifton|coastcross|estrela/, densidade: 180 }),
  Object.freeze({ grupo: 'HUMIDICOLA', get rotulo() { return t("livestock.brachiariaHumidicola", "Brachiaria humidicola"); }, padrao: /humidicola|\btupi\b|quicuio/, densidade: 150 }),
  Object.freeze({ grupo: 'DECUMBENS', get rotulo() { return t("livestock.brachiariaDecumbens", "Brachiaria decumbens"); }, padrao: /decumbens|basilisk/, densidade: 130 }),
  Object.freeze({ grupo: 'ELEFANTE', get rotulo() { return t("livestock.capimElefante", "Capim-elefante"); }, padrao: /pennisetum|cenchrus|elefante|napier|capiacu|kurumi/, densidade: 60 }),
  Object.freeze({ grupo: 'PANICUM', get rotulo() { return t("livestock.panicumMombacaTanzaniaZuriMassai", "Panicum (Mombaça, Tanzânia, Zuri, Massai…)"); }, padrao: /megathyrsus|panicum|maximus|mombaca|tanzania|zuri|massai|tamani|quenia|colonia/, densidade: 80 }),
  Object.freeze({ grupo: 'BRACHIARIA', get rotulo() { return t("livestock.brachiariaMaranduXaraesPiata", "Brachiaria (Marandu, Xaraés, Piatã…)"); }, padrao: /urochloa|brachiaria|braquiaria|brizantha|marandu|xaraes|piata|paiaguas|ruziziensis|ipypora|integra|mulato|sabia/, densidade: 120 }),
  Object.freeze({ grupo: 'LEGUMINOSA', get rotulo() { return t("livestock.leguminosa", "Leguminosa"); }, padrao: /stylosanthes|estilosantes|leguminosa|amendoim|arachis|leucena|guandu/, densidade: 100 }),
]);
export const GRUPO_GENERICO = Object.freeze({ grupo: 'GENERICO', get rotulo() { return t("livestock.pastagemTropical", "Pastagem tropical"); }, padrao: null, densidade: 100 });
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
 * D-PROD-470 — a sugestão da densidade: a do capim da lista ou, fora da lista, a do grupo da espécie.
 * @param {any} cultura
 * @returns {{ rotulo: string, densidade: number, capim: boolean }}
 */
export const sugestaoDaCultura = (cultura) => {
  const capim = capimDaCultura(cultura);
  if (capim) return { rotulo: capim.rotulo, densidade: capim.densidade, capim: true };
  const g = grupoDaCultura(cultura);
  return { rotulo: g.rotulo, densidade: g.densidade, capim: false };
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
 * D-PROD-470: só as amostras da ÉPOCA de calibração de `diaDaEpoca` (padrão: `hoje`); sem nenhuma dela, as da outra
 * época, com `fora_da_epoca`. D-PROD-490: a época de cada dia vem da situação marcada (`marcacoes`); sem marcação,
 * valem todas as amostras.
 * @param {any} cultura @param {any[]} medicoes @param {string|null} [hoje] @param {string|null} [diaDaEpoca]
 * @param {import('./situacaoDoCapim').Marcacao[]} [marcacoes]
 * @returns {{ kg_ms_por_cm: number, origem: 'CULTURA'|'SUGESTAO'|'CALIBRADA', amostras: number, partida: number,
 *   origem_partida: 'CULTURA'|'SUGESTAO', da_fazenda: number|null, epoca: 'AGUAS'|'SECA'|null, fora_da_epoca: boolean }}
 */
export const densidadeDaCultura = (cultura, medicoes = [], hoje = null, diaDaEpoca = hoje, marcacoes = []) => {
  const partida = densidadeDePartida(cultura);
  const todas = amostrasDaCultura(medicoes, cultura?.id, hoje);
  const referencia = hoje && ehDiaValido(hoje) ? hoje : null;
  const epoca = diaDaEpoca && referencia ? epocaDaCalibracao(marcacoes, diaDaEpoca, referencia) : null;
  const daEpoca = epoca ? todas.filter((p) => epocaDaCalibracao(marcacoes, p.data, /** @type {string} */ (referencia)) === epoca) : todas;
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
