/**
 * D-PROD-465 / D-PROD-470 — a CAPACIDADE DE SUPORTE de cada pasto, pelos dados DELE, mês a mês (módulo puro).
 *
 * A conta é a da Embrapa (capacidade de suporte = taxa de acúmulo × eficiência de pastejo ÷ consumo por UA):
 *
 *   capacidade (UA/ha) = crescimento do pasto no mês (kg MS/ha/dia) × 50% de aproveitamento ÷ 10 kg MS por UA por dia
 *   capacidade (UA)    = capacidade (UA/ha) × hectares
 *
 * D-PROD-470 — o capim não cresce igual o ano todo (águas, transição, seca), então a capacidade é DO MÊS:
 *
 *   crescimento do pasto no mês = crescimento esperado do capim no mês (a curva: cadastro da cultura ou sugestão)
 *                                 × RENDIMENTO do pasto
 *   rendimento = (Σ crescido nas medições + peso) ÷ (Σ esperado nos mesmos dias + peso)
 *
 *  - O crescido vem dos pares de medições DO PRÓPRIO pasto (`crescimentosMedidos`: duas medições dele, de 14 a 60 dias
 *    uma da outra, com o que o gado comeu entre elas) dos últimos `DIAS_CRESCIMENTO` dias, na mesma cultura. Os pares
 *    negativos entram (cortar só eles puxaria para cima); o rendimento não fica abaixo de zero nem acima de
 *    `RENDIMENTO_MAXIMO`.
 *  - O esperado é a curva do capim nos dias de cada par. O `peso` é o esperado de `PESO_DA_PARTIDA_DIAS` dias do
 *    melhor mês: com poucas medições o rendimento fica perto de 100%; com muitas, vale o medido. Medição da seca
 *    (crescimento pequeno, erro da régua grande) quase não mexe no rendimento.
 *  - Pasto adubado rende mais que a curva; pasto fraco, menos: o cadastro não pergunta adubação.
 *  - Os 50% são o aproveitamento do que cresce (o resto o gado pisa, perde ou seca): a Embrapa usa de 45% a 55%.
 *  - Sem rendimento (nenhum par do pasto), vale a capacidade DIGITADA no cadastro do pasto (`capacidade_maxima`).
 *  - D-PROD-475 — sem as duas, vale a ESTIMATIVA pelo capim: a curva dele com rendimento 1 (o que a Embrapa espera do
 *    capim, sem adubo de manutenção), marcada "estimada" e com o que falta medir para ajustar ao pasto. Só com o capim
 *    no cadastro do pasto (cultura de pastagem); sem capim, o pasto fica sem capacidade.
 *  - D-PROD-487 — a estimativa só aparece depois da 1ª medição do pasto pela régua (no último ano): pasto que nunca foi
 *    medido fica sem capacidade, só com o aviso do que medir.
 *
 * Área de infraestrutura não tem capacidade.
 */
import { diasEntre, ehDiaValido, formatarDia, somarDias } from '@/lib/diaCivil';
import { KG_MS_POR_UA_DIA } from './unidadeAnimal';
import { DIAS_CRESCIMENTO, DIAS_PAR_MAXIMO, DIAS_PAR_MINIMO, PESO_DA_PARTIDA_DIAS, diasPorMes, hectaresDoPasto } from './crescimentoDaFazenda';
import { EPOCAS, crescimentoDoMes, epocaDoMes, mesDoDia, picoDaCultura, sugestaoDaCultura } from './massaDeForragem';

/** Aproveitamento do que o capim cresce (eficiência de pastejo da Embrapa: 45% a 55%). */
export const EFICIENCIA_PASTEJO = 0.5;
/** D-PROD-470: o rendimento do pasto fica entre 0 e 3 vezes a curva do capim. */
export const RENDIMENTO_MAXIMO = 3;

/** @param {unknown} v @returns {number|null} */
const positivo = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};
/** @param {number} v */
const umaCasa = (v) => Math.round((v + Number.EPSILON) * 10) / 10;
/** @param {number} v */
const duasCasas = (v) => Math.round((v + Number.EPSILON) * 100) / 100;

/** A área tem forragem (não é infraestrutura)? @param {any} area */
export const ehPasto = (area) => Boolean(area) && String(area?.tipo_cultura ?? '').trim().toLowerCase() !== 'infraestrutura';

/**
 * @typedef {{ fator: number, medidoKgHaDia: number, esperadoKgHaDia: number, pares: number, dias: number,
 *   ate: string }} RendimentoDoPasto
 */

/**
 * D-PROD-470 — quanto o pasto rende perto do esperado para o capim (1 = igual à curva), pelos pares DELE.
 * Sem par → null.
 * @param {{ areaId: unknown, cultura?: any, medidos?: import('./crescimentoDaFazenda').CrescimentoMedido[],
 *   hoje: string }} p
 * @returns {RendimentoDoPasto | null}
 */
export const rendimentoDoPasto = ({ areaId, cultura = null, medidos = [], hoje }) => {
  if (areaId === null || areaId === undefined || !ehDiaValido(hoje)) return null;
  const pico = picoDaCultura(cultura);
  if (!(pico > 0)) return null;
  let medido = 0;
  let esperado = 0;
  let dias = 0;
  let pares = 0;
  let ate = '';
  for (const c of Array.isArray(medidos) ? medidos : []) {
    if (String(c?.area_id) !== String(areaId)) continue;
    if (cultura?.id && c.cultura_id !== undefined && c.cultura_id !== null && String(c.cultura_id) !== String(cultura.id)) continue;
    const idade = diasEntre(c.ate, hoje);
    if (idade === null || idade < 0 || idade > DIAS_CRESCIMENTO) continue;
    const d = Number(c.dias) || 0;
    const bruto = Number(c.bruto);
    if (d <= 0 || !Number.isInteger(d) || !Number.isFinite(bruto)) continue;
    const meses = c.meses && Object.keys(c.meses).length ? c.meses : diasPorMes(somarDias(c.ate, -d), c.ate);
    for (const [mes, n] of Object.entries(meses)) esperado += (Number(n) || 0) * (crescimentoDoMes(cultura, Number(mes))?.kg_ms_ha_dia ?? 0);
    medido += bruto * d;
    dias += d;
    pares += 1;
    if (c.ate > ate) ate = c.ate;
  }
  if (!pares) return null;
  const peso = PESO_DA_PARTIDA_DIAS * pico;
  const fator = Math.min(RENDIMENTO_MAXIMO, Math.max(0, (medido + peso) / (esperado + peso)));
  return { fator: duasCasas(fator), medidoKgHaDia: umaCasa(medido / dias), esperadoKgHaDia: umaCasa(esperado / dias), pares, dias, ate };
};

/** UA/ha que o crescimento (kg MS/ha/dia) sustenta. @param {number} kgMsHaDia */
export const uaHaDoCrescimento = (kgMsHaDia) => (Math.max(0, kgMsHaDia) * EFICIENCIA_PASTEJO) / KG_MS_POR_UA_DIA;

/**
 * @typedef {{ mes: number, epoca: 'AGUAS'|'TRANSICAO'|'SECA', kgMsHaDia: number, uaHa: number, ua: number }} CapacidadeDoMes
 * @typedef {{ epoca: 'AGUAS'|'TRANSICAO'|'SECA', meses: number[], uaMin: number, uaMax: number, uaHaMin: number,
 *   uaHaMax: number }} CapacidadeDaEpoca
 */

/**
 * D-PROD-470 — a capacidade dos 12 meses, a partir do mês `desde`: curva do capim × rendimento.
 * @param {{ cultura?: any, fator: number, hectares: number, desde: number }} p
 * @returns {CapacidadeDoMes[]}
 */
export const capacidadeNosMeses = ({ cultura = null, fator, hectares, desde }) => {
  /** @type {CapacidadeDoMes[]} */
  const lista = [];
  const inicio = Number.isInteger(desde) && desde >= 1 && desde <= 12 ? desde : 1;
  for (let i = 0; i < 12; i += 1) {
    const mes = ((inicio - 1 + i) % 12) + 1;
    const kgMsHaDia = umaCasa((crescimentoDoMes(cultura, mes)?.kg_ms_ha_dia ?? 0) * fator);
    const uaHa = uaHaDoCrescimento(kgMsHaDia);
    lista.push({ mes, epoca: epocaDoMes(mes), kgMsHaDia, uaHa, ua: uaHa * hectares });
  }
  return lista;
};

/**
 * D-PROD-470 — a capacidade de cada época (águas, transição, seca): os meses dela e o menor e o maior número.
 * @param {CapacidadeDoMes[]} meses
 * @returns {CapacidadeDaEpoca[]}
 */
export const capacidadePorEpoca = (meses) => {
  /** @type {CapacidadeDaEpoca[]} */
  const lista = [];
  for (const epoca of EPOCAS) {
    const daEpoca = (Array.isArray(meses) ? meses : []).filter((m) => m.epoca === epoca);
    if (!daEpoca.length) continue;
    const ua = daEpoca.map((m) => m.ua);
    const uaHa = daEpoca.map((m) => m.uaHa);
    lista.push({
      epoca: /** @type {'AGUAS'|'TRANSICAO'|'SECA'} */ (epoca),
      meses: daEpoca.map((m) => m.mes).sort((a, b) => a - b),
      uaMin: Math.min(...ua),
      uaMax: Math.max(...ua),
      uaHaMin: Math.min(...uaHa),
      uaHaMax: Math.max(...uaHa),
    });
  }
  return lista;
};

/**
 * D-PROD-475 — de onde vem a curva da estimativa: a lista da Embrapa (o capim), o grupo da espécie (fora da lista) ou o
 * crescimento digitado no cadastro do capim.
 * @typedef {{ fonte: 'EMBRAPA'|'ESPECIE'|'CADASTRO', rotulo: string }} EstimativaDoCapim
 */

/**
 * @typedef {{ origem: 'MEDIDO'|'CADASTRO'|'ESTIMADA', ua: number, uaHa: number|null, hectares: number|null,
 *   crescimentoKgHaDia: number|null, rendimento: number|null, medidoKgHaDia: number|null,
 *   esperadoKgHaDia: number|null, pares: number, dias: number, ate: string|null, digitada: number|null,
 *   meses: CapacidadeDoMes[]|null, epocas: CapacidadeDaEpoca[]|null,
 *   estimativa?: EstimativaDoCapim|null }} CapacidadeDoPasto
 */

/**
 * D-PROD-475 — o capim do pasto serve para estimar a capacidade? Precisa ser uma cultura de pastagem (sem tipo conta como
 * pastagem): lavoura, silagem e capineira não são pastejadas.
 * @param {any} capim
 */
export const capimDePastejo = (capim) => {
  if (!capim || typeof capim !== 'object') return false;
  const tipo = String(capim.tipo ?? '').trim().toUpperCase();
  return tipo === '' || tipo === 'PASTAGEM';
};

/**
 * D-PROD-475 — de onde vem a curva do capim: digitada no cadastro (algum mês), a do capim da lista da Embrapa ou a do
 * grupo da espécie.
 * @param {any} capim
 * @returns {EstimativaDoCapim}
 */
export const estimativaDoCapim = (capim) => {
  const digitada = [...Array(12).keys()].some((i) => crescimentoDoMes(capim, i + 1)?.origem === 'CULTURA');
  const nome = String(capim?.nome ?? '').trim();
  if (digitada) return { fonte: 'CADASTRO', rotulo: nome || 'o capim' };
  const s = sugestaoDaCultura(capim);
  return { fonte: s.capim ? 'EMBRAPA' : 'ESPECIE', rotulo: s.rotulo };
};

/**
 * D-PROD-475 — a estimativa em texto curto, para a tela: "estimativa da Embrapa para Marandu".
 * @param {EstimativaDoCapim|null|undefined} e
 */
export const textoDaEstimativa = (e) => {
  if (!e) return 'estimativa pelo capim';
  if (e.fonte === 'CADASTRO') return `estimativa pelo crescimento do cadastro de ${e.rotulo}`;
  if (e.fonte === 'ESPECIE') return `estimativa pela espécie: ${e.rotulo}`;
  return `estimativa da Embrapa para ${e.rotulo}`;
};

/**
 * D-PROD-487 — as medições do pasto pela régua no último ano (`DIAS_CRESCIMENTO` dias): quantas e o dia da última.
 * @param {{ areaId: unknown, medicoes?: any[], hoje: string }} p
 * @returns {{ medicoes: number, ultima: string|null }}
 */
export const medicoesDoPasto = ({ areaId, medicoes = [], hoje }) => {
  let n = 0;
  let ultima = '';
  if (areaId === null || areaId === undefined || !ehDiaValido(hoje)) return { medicoes: 0, ultima: null };
  for (const m of Array.isArray(medicoes) ? medicoes : []) {
    if (!m || String(m.area_id) !== String(areaId) || m.metodo !== 'REGUA') continue;
    const dia = String(m.data_medicao ?? '').slice(0, 10);
    if (!ehDiaValido(dia)) continue;
    const idade = diasEntre(dia, hoje);
    if (idade === null || idade < 0 || idade > DIAS_CRESCIMENTO) continue;
    n += 1;
    if (dia > ultima) ultima = dia;
  }
  return { medicoes: n, ultima: n ? ultima : null };
};

/**
 * A capacidade do pasto no mês de `hoje` (e nos 12 meses seguintes): pelo rendimento medido nele; sem ele, a digitada
 * no cadastro; sem as duas, a estimada pelo capim (D-PROD-475), só depois da 1ª medição do pasto pela régua
 * (D-PROD-487); sem capim ou sem medição, null.
 * @param {{ area: any, cultura?: any, medidos?: import('./crescimentoDaFazenda').CrescimentoMedido[], medicoes?: any[],
 *   hoje: string }} p
 * @returns {CapacidadeDoPasto | null}
 */
export const capacidadeDoPasto = ({ area, cultura = null, medidos = [], medicoes = [], hoje }) => {
  if (!ehPasto(area)) return null;
  const hectares = hectaresDoPasto(area);
  const digitada = positivo(area?.capacidade_maxima);
  const capim = cultura ?? area?.cultura ?? null;
  const rendimento = hectares === null ? null : rendimentoDoPasto({ areaId: area?.id, cultura: capim, medidos, hoje });
  if (rendimento && hectares !== null) {
    const meses = capacidadeNosMeses({ cultura: capim, fator: rendimento.fator, hectares, desde: mesDoDia(hoje) ?? 1 });
    const agora = meses[0];
    return {
      origem: 'MEDIDO',
      ua: agora.ua,
      uaHa: agora.uaHa,
      hectares,
      crescimentoKgHaDia: agora.kgMsHaDia,
      rendimento: rendimento.fator,
      medidoKgHaDia: rendimento.medidoKgHaDia,
      esperadoKgHaDia: rendimento.esperadoKgHaDia,
      pares: rendimento.pares,
      dias: rendimento.dias,
      ate: rendimento.ate,
      digitada,
      meses,
      epocas: capacidadePorEpoca(meses),
    };
  }
  if (digitada !== null) {
    return {
      origem: 'CADASTRO', ua: digitada, uaHa: hectares === null ? null : digitada / hectares, hectares, crescimentoKgHaDia: null,
      rendimento: null, medidoKgHaDia: null, esperadoKgHaDia: null, pares: 0, dias: 0, ate: null, digitada, meses: null, epocas: null,
    };
  }
  // D-PROD-475: sem par nem número digitado, a estimativa pelo capim (a curva dele, rendimento 1). D-PROD-487: só depois
  // da 1ª medição do pasto pela régua; pasto que nunca foi medido fica sem capacidade.
  const medido = medicoesDoPasto({ areaId: area?.id, medicoes, hoje }).medicoes > 0;
  if (medido && hectares !== null && ehDiaValido(hoje) && capimDePastejo(capim) && picoDaCultura(capim) > 0) {
    const meses = capacidadeNosMeses({ cultura: capim, fator: 1, hectares, desde: mesDoDia(hoje) ?? 1 });
    const agora = meses[0];
    return {
      origem: 'ESTIMADA',
      ua: agora.ua,
      uaHa: agora.uaHa,
      hectares,
      crescimentoKgHaDia: agora.kgMsHaDia,
      rendimento: null,
      medidoKgHaDia: null,
      esperadoKgHaDia: agora.kgMsHaDia,
      pares: 0,
      dias: 0,
      ate: null,
      digitada: null,
      meses,
      epocas: capacidadePorEpoca(meses),
      estimativa: estimativaDoCapim(capim),
    };
  }
  return null;
};

/**
 * A capacidade de cada pasto da fazenda (para o mapa e os Insights): só os pastos com capacidade entram.
 * D-PROD-470: a cultura de cada pasto (a curva do capim) vem de `culturas` pelo `cultura_id`, ou da própria área.
 * D-PROD-487: as medições (`medicoes`) dizem quais pastos já foram medidos (a estimativa só vale para eles).
 * @param {{ areas: any[], culturas?: any[], medidos?: import('./crescimentoDaFazenda').CrescimentoMedido[],
 *   medicoes?: any[], hoje: string }} p
 * @returns {Record<string, CapacidadeDoPasto>}
 */
export const capacidadesDaFazenda = ({ areas, culturas = [], medidos = [], medicoes = [], hoje }) => {
  /** @type {Record<string, CapacidadeDoPasto>} */
  const porArea = {};
  if (!ehDiaValido(hoje)) return porArea;
  const culturasPorId = new Map((Array.isArray(culturas) ? culturas : []).filter((c) => c?.id).map((c) => [String(c.id), c]));
  for (const area of Array.isArray(areas) ? areas : []) {
    if (!area?.id) continue;
    const cultura = (area.cultura_id ? culturasPorId.get(String(area.cultura_id)) : null) ?? area.cultura ?? null;
    const cap = capacidadeDoPasto({ area, cultura, medidos, medicoes, hoje });
    if (cap) porArea[String(area.id)] = cap;
  }
  return porArea;
};

/**
 * O que falta para o pasto ter a capacidade medida, sem nenhuma medição, em uma frase (para a dica e o painel).
 * D-PROD-475: a rotina do pastejo rotacionado — a medição da saída do gado e a da próxima entrada fecham o par (o que o
 * capim cresceu no descanso).
 */
export const TEXTO_SEM_CAPACIDADE = `Sem medição: meça na saída do gado e de novo na próxima entrada (de ${DIAS_PAR_MINIMO} a ${DIAS_PAR_MAXIMO} dias depois), ou digite a capacidade no cadastro do pasto.`;
/** D-PROD-475: pasto sem capim no cadastro não tem estimativa nem par de medições. */
export const TEXTO_SEM_CAPIM = 'Sem capim no cadastro do pasto: escolha o capim para ver a estimativa da Embrapa, ou digite a capacidade.';

/**
 * D-PROD-470 / D-PROD-475 — o que falta para o pasto ter a capacidade medida, pelas medições dele (régua, no último ano):
 *  - sem capim no cadastro (`semCapim`): `TEXTO_SEM_CAPIM`;
 *  - nenhuma: `TEXTO_SEM_CAPACIDADE`;
 *  - com medição: medir na próxima entrada do gado, na janela de 14 a 60 dias depois da última, com as datas;
 *  - a última passou de 60 dias: medir na próxima saída ou entrada do gado e de novo de 14 a 60 dias depois.
 * @param {{ areaId: unknown, medicoes?: any[], hoje: string, semCapim?: boolean }} p
 * @returns {{ texto: string, medicoes: number, ultima: string|null }}
 */
export const faltaParaCapacidade = ({ areaId, medicoes = [], hoje, semCapim = false }) => {
  const { medicoes: n, ultima: ultimaOuNada } = medicoesDoPasto({ areaId, medicoes, hoje });
  const ultima = ultimaOuNada ?? '';
  if (semCapim) return { texto: TEXTO_SEM_CAPIM, medicoes: n, ultima: n ? ultima : null };
  if (!n) return { texto: TEXTO_SEM_CAPACIDADE, medicoes: 0, ultima: null };
  const de = somarDias(ultima, DIAS_PAR_MINIMO);
  const ate = somarDias(ultima, DIAS_PAR_MAXIMO);
  if (hoje > ate) {
    return {
      texto: `A última medição (${formatarDia(ultima)}) passou de ${DIAS_PAR_MAXIMO} dias: meça na próxima saída ou entrada do gado e de novo de ${DIAS_PAR_MINIMO} a ${DIAS_PAR_MAXIMO} dias depois, para o app saber quanto o capim cresce.`,
      medicoes: n,
      ultima,
    };
  }
  return {
    texto: `Meça na próxima entrada do gado (de ${formatarDia(de)} a ${formatarDia(ate)}): aí o app sabe quanto o capim cresceu no descanso.`,
    medicoes: n,
    ultima,
  };
};

/**
 * Situação da lotação pela % da capacidade (as mesmas faixas de antes): até 70% "baixa", até 110% "ideal", acima
 * "superlotação".
 * @param {number|null} pct
 * @returns {'baixa'|'ideal'|'superlotacao'|null}
 */
export const faixaDaCapacidade = (pct) => {
  if (pct === null || pct === undefined || !Number.isFinite(pct)) return null;
  if (pct <= 70) return 'baixa';
  if (pct <= 110) return 'ideal';
  return 'superlotacao';
};
