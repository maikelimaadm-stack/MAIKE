/**
 * D-PROD-458 — quanto o capim CRESCE de verdade na fazenda, aprendido pelas medições (módulo puro).
 *
 * Com o gado dentro, a altura cai pelo que ele come e sobe pelo que o capim cresce: uma medição só não diz o
 * crescimento. Duas medições do mesmo pasto dizem:
 *
 *   crescimento (kg MS/ha/dia) = (massa da 2ª − massa da 1ª + o que o gado comeu entre as duas) ÷ dias
 *
 * O que o gado comeu sai do registro do rebanho, dia a dia (`gadoNoPasto.js`): Σ UA de cada dia × 10 kg MS ÷ ha.
 * Com o pasto vazio (descanso), o consumo é zero e a conta é a diferença das massas.
 *
 * Regras do par (duas medições pela régua do MESMO pasto, uma depois da outra):
 *  - de `DIAS_PAR_MINIMO` a `DIAS_PAR_MAXIMO` dias entre elas; as duas na mesma cultura; com massa (régua × densidade
 *    da cultura NA ÉPOCA de cada medição, D-PROD-470, ou a amostra de corte);
 *  - dentro dos últimos `DIAS_CRESCIMENTO` dias (a leitura do gado vem de dois anos: a janela cabe nela);
 *  - todo o gado do período com UA conhecida (senão o consumo fica por baixo e o par não vale);
 *  - crescimento negativo (seca, pisoteio, erro de medição) vale 0 na mistura da cultura (`kg_ms_ha_dia`); o valor sem
 *    corte fica em `bruto` (a capacidade do pasto, D-PROD-465, usa o `bruto`); acima de `CRESCIMENTO_MAXIMO`, não vale.
 *
 * D-PROD-490 — sem calendário: o crescimento da cultura em cada SITUAÇÃO do capim (verde, mais ou menos, seco) mistura o
 * de partida (o número do cadastro da cultura para a situação) com o medido nos dias em que o capim estava naquela
 * situação (a marcada pela fazenda): (Σ dias × medido + `PESO_DA_PARTIDA_DIAS` × partida) ÷ (Σ dias +
 * `PESO_DA_PARTIDA_DIAS`). Com 15 dias medidos na situação, a fazenda já vale metade; com 135, 90%. Sem o número do
 * cadastro, vale só o medido; sem situação marcada, o medido de todos os dias.
 */
import { diasEntre, ehDiaValido, somarDias } from '@/lib/diaCivil';
import { CRESCIMENTO_MAXIMO, densidadeDaCultura, massaDaMedicao } from './massaDeForragem';
import { crescimentoDaSituacao, epocaDaCalibracao, situacaoNoDia } from './situacaoDoCapim';
import { consumoNoPeriodo, gruposDoPasto } from './gadoNoPasto';

/**
 * D-PROD-470: menos de 14 dias, o erro da régua (10% a 18% da massa) pesa mais que o crescimento; a pesquisa mede
 * de 14 em 14 a 28 em 28 dias (D-PROD-465 tinha subido de 3 para 7).
 */
export const DIAS_PAR_MINIMO = 14;
export const DIAS_PAR_MAXIMO = 60;
export const DIAS_CRESCIMENTO = 365;
/** Quanto o crescimento de partida pesa na mistura (em dias medidos). */
export const PESO_DA_PARTIDA_DIAS = 15;

/** @param {unknown} v @returns {number|null} */
const positivo = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};
/** @param {any} m */
const diaDa = (m) => String(m?.data_medicao ?? '').slice(0, 10);

/** Hectares que o gado usa no pasto: a área pastejada ou o tamanho. @param {any} area */
export const hectaresDoPasto = (area) => positivo(area?.area_pastejada) ?? positivo(area?.tamanho_hectares);

/**
 * @typedef {{ area_id: string, cultura_id: string, de: string, ate: string, dias: number, massa_de: number,
 *   massa_ate: number, consumo_kg_ha: number, ua_dias: number, com_gado: boolean, bruto: number,
 *   kg_ms_ha_dia: number }} CrescimentoMedido
 */

/**
 * Os crescimentos medidos na fazenda: um por par de medições seguidas do mesmo pasto.
 * Sem a leitura do gado (`ocupacao` nula: sem rede e sem cópia), nada: sem saber o que o gado comeu, a conta mente.
 * D-PROD-490: a densidade de cada medição é a da época de calibração da situação marcada no dia dela (`marcacoes`).
 * @param {{ medicoes: any[], areas: any[], culturas: any[], ocupacao: any[]|null|undefined,
 *   marcacoes?: import('./situacaoDoCapim').Marcacao[], hoje: string }} p
 * @returns {CrescimentoMedido[]}
 */
export const crescimentosMedidos = ({ medicoes, areas, culturas, ocupacao, marcacoes = [], hoje }) => {
  if (!Array.isArray(ocupacao) || !ehDiaValido(hoje)) return [];
  const areasPorId = new Map((Array.isArray(areas) ? areas : []).filter((a) => a?.id).map((a) => [String(a.id), a]));
  const culturasPorId = new Map((Array.isArray(culturas) ? culturas : []).filter((c) => c?.id).map((c) => [String(c.id), c]));
  const lista = Array.isArray(medicoes) ? medicoes : [];
  /** @type {Map<string, number>} */
  const densidades = new Map();
  // D-PROD-470 / D-PROD-490: a densidade da época de calibração do dia da medição (águas ou seca), pela situação marcada.
  const densidade = (/** @type {string} */ culturaId, /** @type {string} */ dia) => {
    const cultura = culturasPorId.get(culturaId) ?? { id: culturaId };
    const chave = `${culturaId}|${epocaDaCalibracao(marcacoes, dia, hoje) ?? 'TODAS'}`;
    if (!densidades.has(chave)) densidades.set(chave, densidadeDaCultura(cultura, lista, hoje, dia, marcacoes).kg_ms_por_cm);
    return /** @type {number} */ (densidades.get(chave));
  };

  // Por pasto, a última medição pela régua de cada dia (com cultura), dentro da janela, na ordem dos dias.
  /** @type {Map<string, Map<string, any>>} */
  const porPasto = new Map();
  for (const m of lista) {
    if (!m || m.metodo !== 'REGUA' || !m.area_id || !m.cultura_id) continue;
    const dia = diaDa(m);
    if (!ehDiaValido(dia)) continue;
    const idade = diasEntre(dia, hoje);
    if (idade === null || idade < 0 || idade > DIAS_CRESCIMENTO) continue;
    const doPasto = porPasto.get(String(m.area_id)) ?? new Map();
    const atual = doPasto.get(dia);
    if (!atual || String(m.created_date ?? '') >= String(atual.created_date ?? '')) doPasto.set(dia, m);
    porPasto.set(String(m.area_id), doPasto);
  }

  /** @type {CrescimentoMedido[]} */
  const medidos = [];
  for (const [areaId, doPasto] of porPasto) {
    const area = areasPorId.get(areaId);
    const hectares = hectaresDoPasto(area);
    if (hectares === null) continue;
    const grupos = gruposDoPasto(ocupacao, areaId);
    const seguidas = [...doPasto.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([, m]) => m);
    for (let i = 1; i < seguidas.length; i += 1) {
      const m1 = seguidas[i - 1];
      const m2 = seguidas[i];
      if (String(m1.cultura_id) !== String(m2.cultura_id)) continue;
      const de = diaDa(m1);
      const ate = diaDa(m2);
      const dias = diasEntre(de, ate);
      if (dias === null || dias < DIAS_PAR_MINIMO || dias > DIAS_PAR_MAXIMO) continue;
      const massa1 = massaDaMedicao(m1, densidade(String(m1.cultura_id), de));
      const massa2 = massaDaMedicao(m2, densidade(String(m1.cultura_id), ate));
      if (!massa1 || !massa2) continue;
      const consumo = consumoNoPeriodo({ grupos, de, ate, hectares });
      if (!consumo || consumo.cabecaDiasSemUa > 0) continue;
      const bruto = (massa2.kg_ms_ha - massa1.kg_ms_ha + consumo.kgMsHa) / dias;
      if (bruto > CRESCIMENTO_MAXIMO) continue;
      medidos.push({
        area_id: areaId,
        cultura_id: String(m1.cultura_id),
        de,
        ate,
        dias,
        massa_de: massa1.kg_ms_ha,
        massa_ate: massa2.kg_ms_ha,
        consumo_kg_ha: Math.round(consumo.kgMsHa),
        ua_dias: Math.round(consumo.uaDias * 10) / 10,
        com_gado: consumo.diasComGado > 0,
        bruto: Math.round(bruto * 10) / 10,
        kg_ms_ha_dia: Math.max(0, Math.round(bruto * 10) / 10),
      });
    }
  }
  return medidos;
};

/**
 * Quantos dias de cada par (de, ate] ficaram em cada situação do capim (a marcada pela fazenda); sem situação, `null`.
 * @param {CrescimentoMedido} c @param {import('./situacaoDoCapim').Marcacao[]} marcacoes @param {string} hoje
 * @returns {Map<string|null, number>}
 */
export const diasPorSituacao = (c, marcacoes, hoje) => {
  /** @type {Map<string|null, number>} */
  const porSituacao = new Map();
  const total = Number(c?.dias) || 0;
  const de = String(c?.de ?? '');
  if (!ehDiaValido(de)) return porSituacao;
  for (let i = 1; i <= total; i += 1) {
    const s = situacaoNoDia(marcacoes, somarDias(de, i), hoje);
    porSituacao.set(s, (porSituacao.get(s) ?? 0) + 1);
  }
  return porSituacao;
};

/**
 * D-PROD-490 — o crescimento que vale para a cultura numa situação do capim: o do cadastro da cultura para a situação
 * misturado com o medido na fazenda nos dias daquela situação. Sem o número do cadastro, só o medido; sem situação
 * (`situacao` null: nenhuma marcação), o medido de todos os dias. Sem nada, null.
 * @param {{ cultura: any, situacao: import('./situacaoDoCapim').Situacao|null, medidos?: CrescimentoMedido[],
 *   marcacoes?: import('./situacaoDoCapim').Marcacao[], hoje: string }} p
 * @returns {{ kg_ms_ha_dia: number, origem: 'CULTURA'|'MEDIDO', partida: number|null, origem_partida: 'CULTURA'|null,
 *   da_fazenda: number|null, dias_medidos: number, pares: number, situacao: import('./situacaoDoCapim').Situacao|null } | null}
 */
export const crescimentoQueVale = ({ cultura, situacao, medidos = [], marcacoes = [], hoje }) => {
  const partida = situacao ? crescimentoDaSituacao(cultura, situacao) : null;
  let dias = 0;
  let soma = 0;
  let pares = 0;
  if (cultura?.id) {
    for (const c of Array.isArray(medidos) ? medidos : []) {
      if (String(c?.cultura_id) !== String(cultura.id)) continue;
      const d = situacao ? diasPorSituacao(c, marcacoes, hoje).get(situacao) ?? 0 : Number(c.dias) || 0;
      if (d <= 0) continue;
      dias += d;
      soma += d * c.kg_ms_ha_dia;
      pares += 1;
    }
  }
  if (partida === null && !dias) return null;
  const daFazenda = dias ? Math.round((soma / dias) * 10) / 10 : null;
  if (!dias) {
    return { kg_ms_ha_dia: /** @type {number} */ (partida), origem: 'CULTURA', partida, origem_partida: 'CULTURA', da_fazenda: null, dias_medidos: 0, pares: 0, situacao };
  }
  const p = partida ?? 0;
  const peso = partida === null ? 0 : PESO_DA_PARTIDA_DIAS;
  const vale = (soma + peso * p) / (dias + peso);
  return {
    kg_ms_ha_dia: Math.round(vale),
    origem: 'MEDIDO',
    partida,
    origem_partida: partida === null ? null : 'CULTURA',
    da_fazenda: daFazenda,
    dias_medidos: dias,
    pares,
    situacao,
  };
};
