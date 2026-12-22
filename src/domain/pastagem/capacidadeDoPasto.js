/**
 * D-PROD-465 / D-PROD-470 / D-PROD-490 — a CAPACIDADE DE SUPORTE de cada pasto, pelos dados DELE (módulo puro).
 *
 * A conta é a da Embrapa (capacidade de suporte = taxa de acúmulo × eficiência de pastejo ÷ consumo por UA):
 *
 *   capacidade (UA/ha) = crescimento do pasto (kg MS/ha/dia) × 50% de aproveitamento ÷ 10 kg MS por UA por dia
 *   capacidade (UA)    = capacidade (UA/ha) × hectares
 *
 * D-PROD-490 — o capim não cresce igual o ano todo, mas cada região chove numa época: quem diz se o capim está verde,
 * mais ou menos ou seco é a fazenda (a situação marcada, `situacaoDoCapim.js`). A capacidade é a da situação de HOJE:
 *
 *   crescimento do pasto = crescimento do capim na situação (o número do cadastro da cultura) × RENDIMENTO do pasto
 *   rendimento = (Σ crescido nas medições + peso) ÷ (Σ esperado nos mesmos dias + peso)
 *
 *  - O crescido vem dos pares de medições DO PRÓPRIO pasto (`crescimentosMedidos`: duas medições dele, de 14 a 60 dias
 *    uma da outra, com o que o gado comeu entre elas) dos últimos `DIAS_CRESCIMENTO` dias, na mesma cultura. Os pares
 *    negativos entram (cortar só eles puxaria para cima); o rendimento não fica abaixo de zero nem acima de
 *    `RENDIMENTO_MAXIMO`.
 *  - O esperado é, dia a dia, o número do cadastro para a situação marcada naquele dia. O `peso` é o esperado de
 *    `PESO_DA_PARTIDA_DIAS` dias do maior dos 3 números: com poucas medições o rendimento fica perto de 100%; com muitas,
 *    vale o medido. Medição com o capim seco (crescimento pequeno, erro da régua grande) quase não mexe no rendimento.
 *  - Sem situação marcada ou sem os números no cadastro da cultura, não há esperado: vale a média do que o pasto cresceu
 *    nas medições (sem rendimento).
 *  - Pasto adubado rende mais que o cadastro; pasto fraco, menos: o cadastro não pergunta adubação.
 *  - Os 50% são o aproveitamento do que cresce (o resto o gado pisa, perde ou seca): a Embrapa usa de 45% a 55%.
 *  - Sem par do pasto, vale a capacidade DIGITADA no cadastro do pasto (`capacidade_maxima`).
 *  - D-PROD-475 — sem as duas, vale a ESTIMATIVA pelo capim: o número do cadastro da cultura para a situação de hoje
 *    (rendimento 1), marcada "estimada" e com o que falta medir para ajustar ao pasto. Só com o capim no cadastro do
 *    pasto (cultura de pastagem), com a situação marcada e com o número da situação no cadastro da cultura.
 *  - D-PROD-487 — a estimativa só aparece depois da 1ª medição do pasto pela régua (no último ano): pasto que nunca foi
 *    medido fica sem capacidade, só com o aviso do que medir.
 *
 * Área de infraestrutura não tem capacidade.
 */
import { diasEntre, ehDiaValido, formatarDia, somarDias } from '@/lib/diaCivil';
import { KG_MS_POR_UA_DIA } from './unidadeAnimal';
import { DIAS_CRESCIMENTO, DIAS_PAR_MAXIMO, DIAS_PAR_MINIMO, PESO_DA_PARTIDA_DIAS, hectaresDoPasto } from './crescimentoDaFazenda';
import { ROTULO_SITUACAO_CAPIM, SITUACOES_CAPIM, crescimentoDaSituacao, crescimentoNoDia, marcacaoAtual, picoDaCultura } from './situacaoDoCapim';
import { t } from '@/lib/i18n';

/** Aproveitamento do que o capim cresce (eficiência de pastejo da Embrapa: 45% a 55%). */
export const EFICIENCIA_PASTEJO = 0.5;
/** D-PROD-470: o rendimento do pasto fica entre 0 e 3 vezes o esperado do capim. */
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
 * @typedef {{ fator: number|null, medidoKgHaDia: number, esperadoKgHaDia: number|null, pares: number, dias: number,
 *   ate: string }} RendimentoDoPasto
 */

/**
 * D-PROD-470 / D-PROD-490 — quanto o pasto rende perto do esperado para o capim (1 = igual ao cadastro), pelos pares
 * DELE. O esperado de cada dia é o número do cadastro da cultura para a situação marcada naquele dia; sem situação ou
 * sem o número em algum dia, `fator` e `esperadoKgHaDia` ficam null (vale o medido). Sem par → null.
 * @param {{ areaId: unknown, cultura?: any, medidos?: import('./crescimentoDaFazenda').CrescimentoMedido[],
 *   marcacoes?: import('./situacaoDoCapim').Marcacao[], hoje: string }} p
 * @returns {RendimentoDoPasto | null}
 */
export const rendimentoDoPasto = ({ areaId, cultura = null, medidos = [], marcacoes = [], hoje }) => {
  if (areaId === null || areaId === undefined || !ehDiaValido(hoje)) return null;
  let medido = 0;
  let esperado = 0;
  let semEsperado = false;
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
    const de = somarDias(c.ate, -d);
    for (let i = 1; i <= d; i += 1) {
      const e = crescimentoNoDia(cultura, marcacoes, somarDias(de, i), hoje);
      if (e === null) semEsperado = true;
      else esperado += e;
    }
    medido += bruto * d;
    dias += d;
    pares += 1;
    if (c.ate > ate) ate = c.ate;
  }
  if (!pares) return null;
  const medidoKgHaDia = umaCasa(medido / dias);
  const pico = picoDaCultura(cultura);
  if (semEsperado || !(pico > 0)) return { fator: null, medidoKgHaDia, esperadoKgHaDia: null, pares, dias, ate };
  const peso = PESO_DA_PARTIDA_DIAS * pico;
  const fator = Math.min(RENDIMENTO_MAXIMO, Math.max(0, (medido + peso) / (esperado + peso)));
  return { fator: duasCasas(fator), medidoKgHaDia, esperadoKgHaDia: umaCasa(esperado / dias), pares, dias, ate };
};

/** UA/ha que o crescimento (kg MS/ha/dia) sustenta. @param {number} kgMsHaDia */
export const uaHaDoCrescimento = (kgMsHaDia) => (Math.max(0, kgMsHaDia) * EFICIENCIA_PASTEJO) / KG_MS_POR_UA_DIA;

/**
 * @typedef {{ situacao: import('./situacaoDoCapim').Situacao, kgMsHaDia: number, uaHa: number, ua: number }} CapacidadeDaSituacao
 */

/**
 * D-PROD-490 — a capacidade do pasto em cada situação do capim (verde, mais ou menos, seco): o número do cadastro da
 * cultura × o rendimento do pasto. Situação sem número no cadastro fica de fora.
 * @param {{ cultura?: any, fator: number, hectares: number }} p
 * @returns {CapacidadeDaSituacao[]}
 */
export const capacidadePorSituacao = ({ cultura = null, fator, hectares }) => {
  /** @type {CapacidadeDaSituacao[]} */
  const lista = [];
  for (const situacao of SITUACOES_CAPIM) {
    const n = crescimentoDaSituacao(cultura, situacao);
    if (n === null) continue;
    const kgMsHaDia = umaCasa(n * fator);
    const uaHa = uaHaDoCrescimento(kgMsHaDia);
    lista.push({ situacao: /** @type {import('./situacaoDoCapim').Situacao} */ (situacao), kgMsHaDia, uaHa, ua: uaHa * hectares });
  }
  return lista;
};

/**
 * D-PROD-475 / D-PROD-490 — de onde vem a estimativa: o número do cadastro da cultura (`rotulo`, o nome dela) para a
 * situação marcada.
 * @typedef {{ rotulo: string, situacao: import('./situacaoDoCapim').Situacao }} EstimativaDoCapim
 */

/**
 * @typedef {{ origem: 'MEDIDO'|'CADASTRO'|'ESTIMADA', ua: number, uaHa: number|null, hectares: number|null,
 *   crescimentoKgHaDia: number|null, rendimento: number|null, medidoKgHaDia: number|null,
 *   esperadoKgHaDia: number|null, pares: number, dias: number, ate: string|null, digitada: number|null,
 *   situacao: import('./situacaoDoCapim').Situacao|null, situacoes: CapacidadeDaSituacao[]|null,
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
 * D-PROD-490 — a estimativa do capim: o nome da cultura e a situação.
 * @param {any} capim @param {import('./situacaoDoCapim').Situacao} situacao
 * @returns {EstimativaDoCapim}
 */
export const estimativaDoCapim = (capim, situacao) => ({ rotulo: String(capim?.nome ?? '').trim() || t("livestock.oCapim", "o capim"), situacao });

/**
 * D-PROD-490 — a estimativa em texto curto, para a tela: "estimativa pelo cadastro de BRAQUIÁRIA MARANDU, capim verde".
 * @param {EstimativaDoCapim|null|undefined} e
 */
export const textoDaEstimativa = (e) => {
  if (!e) return t("livestock.estimativaPeloCapim", "estimativa pelo capim");
  const rotulo = ROTULO_SITUACAO_CAPIM[e.situacao];
  return rotulo ? t("livestock.estimativaPeloCadastroCapim", "estimativa pelo cadastro de {{nome}}, capim {{situacao}}", { nome: e.rotulo, situacao: rotulo.toLowerCase() }) : t("livestock.estimativaPeloCadastro", "estimativa pelo cadastro de {{nome}}", { nome: e.rotulo });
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
 * A capacidade do pasto HOJE (com a situação do capim de hoje): pelo rendimento medido nele; sem ele, a digitada no
 * cadastro; sem as duas, a estimada pelo cadastro da cultura (D-PROD-475), só depois da 1ª medição do pasto pela régua
 * (D-PROD-487) e com a situação marcada (D-PROD-490); sem capim, sem medição ou sem situação, null.
 * @param {{ area: any, cultura?: any, medidos?: import('./crescimentoDaFazenda').CrescimentoMedido[], medicoes?: any[],
 *   marcacoes?: import('./situacaoDoCapim').Marcacao[], hoje: string }} p
 * @returns {CapacidadeDoPasto | null}
 */
export const capacidadeDoPasto = ({ area, cultura = null, medidos = [], medicoes = [], marcacoes = [], hoje }) => {
  if (!ehPasto(area)) return null;
  const hectares = hectaresDoPasto(area);
  const digitada = positivo(area?.capacidade_maxima);
  const capim = cultura ?? area?.cultura ?? null;
  const situacao = marcacaoAtual(marcacoes, hoje)?.situacao ?? null;
  const doCadastro = crescimentoDaSituacao(capim, situacao);
  const rendimento = hectares === null ? null : rendimentoDoPasto({ areaId: area?.id, cultura: capim, medidos, marcacoes, hoje });
  if (rendimento && hectares !== null) {
    // Com o esperado (situação e número do cadastro), o número de hoje × o rendimento; sem ele, o que o pasto cresceu.
    const fator = rendimento.fator !== null && doCadastro !== null ? rendimento.fator : null;
    const kgMsHaDia = fator !== null ? umaCasa(/** @type {number} */ (doCadastro) * fator) : Math.max(0, rendimento.medidoKgHaDia);
    const uaHa = uaHaDoCrescimento(kgMsHaDia);
    return {
      origem: 'MEDIDO',
      ua: uaHa * hectares,
      uaHa,
      hectares,
      crescimentoKgHaDia: kgMsHaDia,
      rendimento: fator,
      medidoKgHaDia: rendimento.medidoKgHaDia,
      esperadoKgHaDia: rendimento.esperadoKgHaDia,
      pares: rendimento.pares,
      dias: rendimento.dias,
      ate: rendimento.ate,
      digitada,
      situacao,
      situacoes: fator !== null ? capacidadePorSituacao({ cultura: capim, fator, hectares }) : null,
    };
  }
  if (digitada !== null) {
    return {
      origem: 'CADASTRO', ua: digitada, uaHa: hectares === null ? null : digitada / hectares, hectares, crescimentoKgHaDia: null,
      rendimento: null, medidoKgHaDia: null, esperadoKgHaDia: null, pares: 0, dias: 0, ate: null, digitada, situacao, situacoes: null,
    };
  }
  // D-PROD-475: sem par nem número digitado, a estimativa pelo cadastro da cultura (rendimento 1). D-PROD-487: só depois
  // da 1ª medição do pasto pela régua. D-PROD-490: só com a situação marcada e o número dela no cadastro.
  const medido = medicoesDoPasto({ areaId: area?.id, medicoes, hoje }).medicoes > 0;
  if (medido && hectares !== null && ehDiaValido(hoje) && capimDePastejo(capim) && situacao !== null && doCadastro !== null) {
    const uaHa = uaHaDoCrescimento(doCadastro);
    return {
      origem: 'ESTIMADA',
      ua: uaHa * hectares,
      uaHa,
      hectares,
      crescimentoKgHaDia: doCadastro,
      rendimento: null,
      medidoKgHaDia: null,
      esperadoKgHaDia: doCadastro,
      pares: 0,
      dias: 0,
      ate: null,
      digitada: null,
      situacao,
      situacoes: capacidadePorSituacao({ cultura: capim, fator: 1, hectares }),
      estimativa: estimativaDoCapim(capim, situacao),
    };
  }
  return null;
};

/**
 * A capacidade de cada pasto da fazenda (para o mapa e os Insights): só os pastos com capacidade entram.
 * D-PROD-470: a cultura de cada pasto (os números do capim) vem de `culturas` pelo `cultura_id`, ou da própria área.
 * D-PROD-487: as medições (`medicoes`) dizem quais pastos já foram medidos (a estimativa só vale para eles).
 * D-PROD-490: a situação do capim marcada pela fazenda (`marcacoes`, das estações).
 * @param {{ areas: any[], culturas?: any[], medidos?: import('./crescimentoDaFazenda').CrescimentoMedido[],
 *   medicoes?: any[], marcacoes?: import('./situacaoDoCapim').Marcacao[], hoje: string }} p
 * @returns {Record<string, CapacidadeDoPasto>}
 */
export const capacidadesDaFazenda = ({ areas, culturas = [], medidos = [], medicoes = [], marcacoes = [], hoje }) => {
  /** @type {Record<string, CapacidadeDoPasto>} */
  const porArea = {};
  if (!ehDiaValido(hoje)) return porArea;
  const culturasPorId = new Map((Array.isArray(culturas) ? culturas : []).filter((c) => c?.id).map((c) => [String(c.id), c]));
  for (const area of Array.isArray(areas) ? areas : []) {
    if (!area?.id) continue;
    const cultura = (area.cultura_id ? culturasPorId.get(String(area.cultura_id)) : null) ?? area.cultura ?? null;
    const cap = capacidadeDoPasto({ area, cultura, medidos, medicoes, marcacoes, hoje });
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
/** `TEXTO_SEM_CAPACIDADE` no idioma da tela. */
export const textoSemCapacidade = () => t("livestock.semMedicaoMecaNaSaidaDoGado", "Sem medição: meça na saída do gado e de novo na próxima entrada (de {{minimo}} a {{maximo}} dias depois), ou digite a capacidade no cadastro do pasto.", { minimo: DIAS_PAR_MINIMO, maximo: DIAS_PAR_MAXIMO });
/** D-PROD-475: pasto sem capim no cadastro não tem estimativa nem par de medições. */
export const TEXTO_SEM_CAPIM = 'Sem capim no cadastro do pasto: escolha o capim para ver a estimativa, ou digite a capacidade.';
/** D-PROD-490: sem a situação do capim marcada, a estimativa não sai. */
export const TEXTO_SEM_SITUACAO = 'Marque no mapa se o capim está verde, mais ou menos ou seco para ver a estimativa.';
/** D-PROD-490: sem o número da situação no cadastro da cultura, a estimativa não sai. */
export const TEXTO_SEM_NUMERO = 'Falta o crescimento do capim no cadastro da cultura: preencha ou use "Incluir lista de referência" em Culturas para ver a estimativa.';

/**
 * @typedef {'SEM_CAPIM'|'SEM_MEDICAO'|'SEM_SITUACAO'|'SEM_NUMERO'|'MEDIR_DE_NOVO'|'PROXIMA_ENTRADA'} MotivoDaFalta
 */

/**
 * D-PROD-470 / D-PROD-475 / D-PROD-490 — o que falta para o pasto ter a capacidade medida, pelas medições dele (régua,
 * no último ano):
 *  - sem capim no cadastro (`semCapim`): `TEXTO_SEM_CAPIM`;
 *  - nenhuma: `TEXTO_SEM_CAPACIDADE`;
 *  - medido, mas sem a situação marcada (`semSituacao`) ou sem o número dela no cadastro (`semNumero`): o que falta
 *    para a estimativa, e depois o que medir;
 *  - com medição: medir na próxima entrada do gado, na janela de 14 a 60 dias depois da última, com as datas;
 *  - a última passou de 60 dias: medir na próxima saída ou entrada do gado e de novo de 14 a 60 dias depois.
 * @param {{ areaId: unknown, medicoes?: any[], hoje: string, semCapim?: boolean, semSituacao?: boolean,
 *   semNumero?: boolean }} p
 * @returns {{ texto: string, medicoes: number, ultima: string|null, motivo: MotivoDaFalta }}
 */
export const faltaParaCapacidade = ({ areaId, medicoes = [], hoje, semCapim = false, semSituacao = false, semNumero = false }) => {
  const { medicoes: n, ultima: ultimaOuNada } = medicoesDoPasto({ areaId, medicoes, hoje });
  const ultima = ultimaOuNada ?? '';
  if (semCapim) return { texto: t("livestock.semCapimNoCadastroDoPastoEscolha", "Sem capim no cadastro do pasto: escolha o capim para ver a estimativa, ou digite a capacidade."), medicoes: n, ultima: n ? ultima : null, motivo: 'SEM_CAPIM' };
  if (!n) return { texto: textoSemCapacidade(), medicoes: 0, ultima: null, motivo: 'SEM_MEDICAO' };
  const antes = semSituacao ? t("livestock.marqueNoMapaSeOCapimEsta", "Marque no mapa se o capim está verde, mais ou menos ou seco para ver a estimativa. ") : semNumero ? t("livestock.faltaOCrescimentoDoCapimNoCadastro", "Falta o crescimento do capim no cadastro da cultura: preencha ou use \"Incluir lista de referência\" em Culturas para ver a estimativa. ") : '';
  /** @type {MotivoDaFalta|null} */
  const daEstimativa = semSituacao ? 'SEM_SITUACAO' : semNumero ? 'SEM_NUMERO' : null;
  const de = somarDias(ultima, DIAS_PAR_MINIMO);
  const ate = somarDias(ultima, DIAS_PAR_MAXIMO);
  if (hoje > ate) {
    return {
      texto: t("livestock.aUltimaMedicaoPassouDeDiasMeca", "{{antes}}A última medição ({{ultima}}) passou de {{DIAS_PAR_MAXIMO}} dias: meça na próxima saída ou entrada do gado e de novo de {{DIAS_PAR_MINIMO}} a {{DIAS_PAR_MAXIMO}} dias depois, para o app saber quanto o capim cresce.", { antes, ultima: formatarDia(ultima), DIAS_PAR_MAXIMO, DIAS_PAR_MINIMO }),
      medicoes: n,
      ultima,
      motivo: daEstimativa ?? 'MEDIR_DE_NOVO',
    };
  }
  return {
    texto: t("livestock.mecaNaProximaEntradaDoGadoDe", "{{antes}}Meça na próxima entrada do gado (de {{de}} a {{ate}}): aí o app sabe quanto o capim cresceu no descanso.", { antes, de: formatarDia(de), ate: formatarDia(ate) }),
    medicoes: n,
    ultima,
    motivo: daEstimativa ?? 'PROXIMA_ENTRADA',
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
