/**
 * MAIKE-UA-FORRAGEM — dias de pastejo e saída prevista do pasto, como no app de referência (módulo puro).
 *
 *   consumo (kg MS/ha/dia) = UA no pasto × 10 kg MS ÷ hectares
 *   c = consumo − crescimento do mês
 *   c ≤ 0 → o pasto cresce mais do que o gado come: `DIAS_PASTEJO_MAXIMO` (300) dias, "sem limite";
 *   senão dias = arredondado para baixo((massa hoje − sobra alvo) ÷ c), no máximo 300.
 *   saída prevista = hoje + dias.
 *
 * A massa de HOJE parte da última medição pela régua (até `DIAS_MEDICAO_PLANO` dias): massa medida, e cada dia
 * depois dela soma o crescimento do mês e tira o que o gado comeu naquele dia. Nunca abaixo de zero nem acima do teto
 * (altura de entrada × `FATOR_TETO` × densidade, quando há entrada).
 * Pasto vazio: a forragem disponível (massa − sobra, no pasto inteiro) e quantas diárias de UA ela dá.
 *
 * D-PROD-458:
 *  - O gado de cada dia vem do registro do rebanho (`ocupacao`, `gadoNoPasto.js`): quem entrou e saiu entre a medição
 *    e hoje conta nos dias em que esteve lá. Sem essa leitura (ou quando ela não bate com o gado de hoje, cópia velha),
 *    vale a conta de antes: o gado de hoje desde a entrada do lote mais antigo.
 *  - O crescimento do mês é o que vale para a cultura: o de partida misturado com o medido na fazenda
 *    (`crescimentoDaFazenda.js`).
 *
 * D-PROD-465: a CAPACIDADE do pasto é a do `capacidadeDoPasto.js`: pelo crescimento medido NELE (× 50% de
 * aproveitamento ÷ 10 kg MS por UA); sem ele, a digitada no cadastro; sem as duas, nenhuma. O crescimento do mês da
 * cultura continua só na projeção da massa e nos dias de pastejo.
 *
 * D-PROD-470 — por época:
 *  - Pasto com rendimento medido (`rendimentoDoPasto`): o crescimento de cada mês é o esperado do capim × o rendimento
 *    dele, na projeção da massa, no "crescimento esperado" e nos dias de pastejo. Sem rendimento, o da cultura.
 *  - Os dias de pastejo andam DIA A DIA (`diasDePastejoNoAno`): cada dia soma o crescimento do mês daquele dia e tira o
 *    que o gado come, até chegar na sobra. Quando o pastejo entra na seca, o crescimento cai junto; o teto vale.
 *  - A massa da medição usa a calibração da época do dia dela; a sobra, a de hoje.
 *
 * D-PROD-490 — sem calendário: o crescimento de cada dia é o da SITUAÇÃO do capim marcada pela fazenda naquele dia
 * (verde, mais ou menos ou seco, `situacaoDoCapim.js`); dia futuro usa a situação de hoje (ninguém sabe a chuva que
 * vem). Com rendimento medido, o número do cadastro × o rendimento; sem ele, o que vale para a situação
 * (`crescimentoQueVale`: cadastro misturado com o medido).
 */
import { diasEntre, ehDiaValido, somarDias } from '@/lib/diaCivil';
import { KG_MS_POR_UA_DIA, somarUa } from './unidadeAnimal';
import { densidadeDaCultura, massaDaAltura, massaDaMedicao } from './massaDeForragem';
import { parametrosDoPasto } from './medicaoForragem';
import { crescimentoQueVale, hectaresDoPasto } from './crescimentoDaFazenda';
import { gadoNoDia, gruposDoPasto } from './gadoNoPasto';
import { capacidadeDoPasto, capimDePastejo, ehPasto, faltaParaCapacidade } from './capacidadeDoPasto';
import { crescimentoDaSituacao, marcacaoAtual, situacaoNoDia } from './situacaoDoCapim';

export const DIAS_PASTEJO_MAXIMO = 300;
/** Medição mais velha que isto (dias) não entra no plano. */
export const DIAS_MEDICAO_PLANO = 60;
/** Teto da massa projetada: altura de entrada × 1,5 (como o "passou do ponto" do descanso, D-PROD-223). */
export const FATOR_TETO = 1.5;

/** @param {unknown} v @returns {number|null} */
const positivo = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/**
 * Dias de pastejo (fórmula do app de referência).
 * @param {{ massaKgHa: number|null, sobraKgHa: number|null, crescimentoKgHaDia?: number|null, ua: number|null, hectares: number|null }} p
 * @returns {{ dias: number, limitado: boolean, consumoKgHaDia: number } | null}
 */
export const diasDePastejo = ({ massaKgHa, sobraKgHa, crescimentoKgHaDia = 0, ua, hectares }) => {
  const ha = positivo(hectares);
  const u = positivo(ua);
  if (ha === null || u === null || massaKgHa === null || massaKgHa === undefined || sobraKgHa === null || sobraKgHa === undefined) return null;
  const consumo = (u * KG_MS_POR_UA_DIA) / ha;
  const c = consumo - (Number(crescimentoKgHaDia) || 0);
  if (c <= 0) return { dias: DIAS_PASTEJO_MAXIMO, limitado: true, consumoKgHaDia: consumo };
  const dias = Math.floor(Math.max(Number(massaKgHa) - Number(sobraKgHa), 0) / c);
  return { dias: Math.min(dias, DIAS_PASTEJO_MAXIMO), limitado: dias >= DIAS_PASTEJO_MAXIMO, consumoKgHaDia: consumo };
};

/**
 * D-PROD-470 — dias de pastejo andando dia a dia, a partir de `desde` (exclusive): cada dia soma o crescimento daquele
 * dia (`crescimentoNoDia`, D-PROD-490: o da situação do capim) e tira o consumo do gado; para no último dia em que a
 * massa ainda não ficou abaixo da sobra. Nunca acima do teto. Sem chegar na sobra em `DIAS_PASTEJO_MAXIMO` dias: limitado.
 * @param {{ massaKgHa: number|null, sobraKgHa: number|null, desde: string, consumoKgHaDia: number|null,
 *   crescimentoNoDia: (dia: string) => number, teto?: number|null }} p
 * @returns {{ dias: number, limitado: boolean, consumoKgHaDia: number } | null}
 */
export const diasDePastejoNoAno = ({ massaKgHa, sobraKgHa, desde, consumoKgHaDia, crescimentoNoDia, teto = null }) => {
  const consumo = positivo(consumoKgHaDia);
  if (consumo === null || massaKgHa === null || massaKgHa === undefined || sobraKgHa === null || sobraKgHa === undefined || !ehDiaValido(desde)) return null;
  const sobra = Number(sobraKgHa);
  let m = Number(massaKgHa);
  if (!Number.isFinite(m) || !Number.isFinite(sobra)) return null;
  if (m < sobra) return { dias: 0, limitado: false, consumoKgHaDia: consumo };
  for (let d = 1; d <= DIAS_PASTEJO_MAXIMO; d += 1) {
    m += (Number(crescimentoNoDia(somarDias(desde, d))) || 0) - consumo;
    if (teto !== null && teto > 0 && m > teto) m = teto;
    if (m < sobra) return { dias: d - 1, limitado: false, consumoKgHaDia: consumo };
  }
  return { dias: DIAS_PASTEJO_MAXIMO, limitado: true, consumoKgHaDia: consumo };
};

/**
 * Massa projetada dia a dia, do dia da medição até `ate`.
 * D-PROD-458: `consumoNoDia(dia)` (kg MS/ha), quando dado, vale no lugar do consumo fixo desde `gadoDesde`.
 * D-PROD-490: `crescimentoNoDia(dia)` (kg MS/ha/dia) é o crescimento de cada dia (o da situação do capim); sem ele, 0.
 * @param {{ massa: number, desde: string, ate: string, consumoKgHaDia?: number, gadoDesde?: string|null,
 *   teto?: number|null, consumoNoDia?: ((dia: string) => number) | null, crescimentoNoDia?: ((dia: string) => number) | null }} p
 * @returns {number|null}
 */
export const projetarMassa = ({ massa, desde, ate, consumoKgHaDia = 0, gadoDesde = null, teto = null, consumoNoDia = null, crescimentoNoDia = null }) => {
  if (!ehDiaValido(desde) || !ehDiaValido(ate)) return null;
  const total = diasEntre(desde, ate);
  if (total === null || total < 0) return null;
  let m = Number(massa) || 0;
  for (let i = 1; i <= total; i += 1) {
    const dia = somarDias(desde, i);
    const cresc = crescimentoNoDia ? Number(crescimentoNoDia(dia)) || 0 : 0;
    const comido = consumoNoDia ? consumoNoDia(dia) : gadoDesde && ehDiaValido(gadoDesde) && dia >= gadoDesde ? consumoKgHaDia : 0;
    m += cresc - comido;
    if (m < 0) m = 0;
    if (teto !== null && teto > 0 && m > teto) m = teto;
  }
  return Math.round(m);
};

/**
 * Plano de pastejo do pasto.
 * D-PROD-458: `ocupacao` (o gado de cada pasto dia a dia, do registro do rebanho; null sem a leitura) e `medidos` (os
 * crescimentos medidos na fazenda, `crescimentosMedidos`). D-PROD-490: `marcacoes` (a situação do capim marcada).
 * @param {{ area: any, cultura: any, medicoes: any[], lotesDaArea: any[], hoje: string,
 *   ocupacao?: any[]|null, medidos?: import('./crescimentoDaFazenda').CrescimentoMedido[],
 *   marcacoes?: import('./situacaoDoCapim').Marcacao[] }} p
 */
export const planoDoPasto = ({ area, cultura, medicoes, lotesDaArea, hoje, ocupacao = null, medidos = [], marcacoes = [] }) => {
  const hectares = hectaresDoPasto(area);
  const densidade = densidadeDaCultura(cultura, medicoes, hoje, hoje, marcacoes);
  const parametros = parametrosDoPasto(area, cultura);
  const sobraAltura = parametros.altura_saida_cm;
  const sobra = sobraAltura === null ? null : massaDaAltura(sobraAltura, densidade.kg_ms_por_cm);
  const teto = parametros.altura_entrada_cm === null ? null : massaDaAltura(parametros.altura_entrada_cm * FATOR_TETO, densidade.kg_ms_por_cm);
  const capacidade = capacidadeDoPasto({ area, cultura, medidos, medicoes, marcacoes, hoje });
  // D-PROD-470 / D-PROD-490: com rendimento medido no pasto, o crescimento de cada dia é o número do cadastro para a
  // situação daquele dia × o rendimento; sem ele, o que vale para a situação (cadastro misturado com o medido).
  const rendimento = capacidade?.origem === 'MEDIDO' ? capacidade.rendimento : null;
  const situacaoHoje = marcacaoAtual(marcacoes, hoje)?.situacao ?? null;
  /** @type {Map<string, ReturnType<typeof crescimentoQueVale>>} */
  const valePorSituacao = new Map();
  const queVale = (/** @type {import('./situacaoDoCapim').Situacao|null} */ situacao) => {
    const chave = situacao ?? '';
    if (!valePorSituacao.has(chave)) valePorSituacao.set(chave, crescimentoQueVale({ cultura, situacao, medidos, marcacoes, hoje }));
    return valePorSituacao.get(chave) ?? null;
  };
  const crescimentoNoDia = (/** @type {string} */ dia) => {
    const situacao = situacaoNoDia(marcacoes, dia, hoje);
    const doCadastro = crescimentoDaSituacao(cultura, situacao);
    if (rendimento !== null && doCadastro !== null) return Math.round(doCadastro * rendimento * 10) / 10;
    return queVale(situacao)?.kg_ms_ha_dia ?? 0;
  };
  const partidaHoje = crescimentoDaSituacao(cultura, situacaoHoje);
  const crescimento =
    rendimento !== null && partidaHoje !== null
      ? {
        kg_ms_ha_dia: Math.round(crescimentoNoDia(hoje)),
        origem: /** @type {const} */ ('PASTO'),
        partida: partidaHoje,
        origem_partida: /** @type {const} */ ('CULTURA'),
        rendimento,
        situacao: situacaoHoje,
      }
      : queVale(situacaoHoje);
  const gado = somarUa(lotesDaArea);
  const ua = gado.medidos > 0 ? gado.ua : null;
  const uaHa = ua !== null && hectares !== null ? ua / hectares : null;
  const consumo = ua !== null && hectares !== null ? (ua * KG_MS_POR_UA_DIA) / hectares : 0;
  // Entrada do gado que está no pasto agora (a mais antiga dos lotes de lá).
  let gadoDesde = null;
  for (const l of Array.isArray(lotesDaArea) ? lotesDaArea : []) {
    if (!(Number(l?.quantidade_cabecas) > 0)) continue;
    const e = String(l?.data_entrada ?? '').slice(0, 10);
    if (ehDiaValido(e) && (gadoDesde === null || e < gadoDesde)) gadoDesde = e;
  }

  // A última medição pela régua da área que ainda vale para o plano.
  const daArea = (Array.isArray(medicoes) ? medicoes : [])
    .filter((m) => m && String(m.area_id) === String(area?.id) && m.metodo === 'REGUA' && ehDiaValido(String(m.data_medicao ?? '').slice(0, 10)))
    .sort((a, b) => String(b.data_medicao).localeCompare(String(a.data_medicao)) || String(b.created_date ?? '').localeCompare(String(a.created_date ?? '')));
  let medicao = null;
  for (const m of daArea) {
    const idade = diasEntre(String(m.data_medicao).slice(0, 10), hoje);
    if (idade !== null && idade >= 0 && idade <= DIAS_MEDICAO_PLANO) {
      medicao = m;
      break;
    }
  }
  const diaMedicao = medicao ? String(medicao.data_medicao).slice(0, 10) : null;
  // D-PROD-470 / D-PROD-490: a massa da medição pela calibração da época do dia dela (pela situação marcada).
  const massaMedida = medicao ? massaDaMedicao(medicao, densidadeDaCultura(cultura, medicoes, hoje, diaMedicao, marcacoes).kg_ms_por_cm) : null;
  // D-PROD-458: o gado de cada dia pelo registro do rebanho, quando ele bate com o gado de hoje.
  const grupos = gruposDoPasto(ocupacao, area?.id);
  const pelaLinhaDoTempo = Array.isArray(ocupacao) && hectares !== null && gadoNoDia(grupos, hoje).cabecas === gado.cabecas;
  const consumoNoDia = pelaLinhaDoTempo
    ? (/** @type {string} */ d) => (gadoNoDia(grupos, d).ua * KG_MS_POR_UA_DIA) / /** @type {number} */ (hectares)
    : null;
  const massaHoje =
    massaMedida && diaMedicao
      ? projetarMassa({ massa: massaMedida.kg_ms_ha, desde: diaMedicao, ate: hoje, consumoKgHaDia: consumo, gadoDesde, teto, consumoNoDia, crescimentoNoDia })
      : null;

  // D-PROD-470 / D-PROD-490: dia a dia, com o crescimento da situação do capim (a de hoje, daqui para a frente).
  const dias = ua !== null && hectares !== null
    ? diasDePastejoNoAno({ massaKgHa: massaHoje, sobraKgHa: sobra, desde: hoje, consumoKgHaDia: consumo, crescimentoNoDia, teto })
    : null;
  const saidaPrevista = dias ? somarDias(hoje, dias.dias) : null;
  const disponivelKgHa = massaHoje !== null && sobra !== null ? Math.max(massaHoje - sobra, 0) : null;
  const disponivelKg = disponivelKgHa !== null && hectares !== null ? Math.round(disponivelKgHa * hectares) : null;
  const diariasUa = disponivelKg !== null ? Math.floor(disponivelKg / KG_MS_POR_UA_DIA) : null;

  /** @type {null|'SEM_AREA'|'SEM_MEDICAO'|'SEM_SAIDA'|'SEM_GADO'|'SEM_UA'} */
  let pendencia = null;
  if (hectares === null) pendencia = 'SEM_AREA';
  else if (!massaMedida) pendencia = 'SEM_MEDICAO';
  else if (sobra === null) pendencia = 'SEM_SAIDA';
  else if (gado.cabecas <= 0) pendencia = 'SEM_GADO';
  else if (ua === null) pendencia = 'SEM_UA';

  return {
    hectares,
    densidade,
    medicao,
    diaMedicao,
    massaMedida,
    massaHoje,
    teto,
    sobra: sobra === null ? null : { kg_ms_ha: sobra, altura_cm: sobraAltura, origem: parametros.origem.altura_saida_cm },
    crescimento,
    cabecas: gado.cabecas,
    ua,
    uaHa,
    consumoKgHaDia: ua !== null && hectares !== null ? consumo : null,
    gadoDesde,
    /** D-PROD-458: o gado entre a medição e hoje veio do registro do rebanho (dia a dia). */
    gadoDiaADia: Boolean(consumoNoDia),
    /** D-PROD-465: a capacidade do pasto (medida nele, a cadastrada ou, D-PROD-475, a estimada pelo capim); null sem capim. */
    capacidade,
    /** D-PROD-490: a situação do capim de hoje (a marcada pela fazenda); null sem marcação. */
    situacao: situacaoHoje,
    /**
     * D-PROD-470 / D-PROD-475 / D-PROD-490: sem capacidade ou com a estimada, o que falta (a situação, o número do
     * cadastro, ou medir na próxima entrada do gado).
     */
    faltaCapacidade:
      !capacidade || capacidade.origem === 'ESTIMADA'
        ? faltaParaCapacidade({
          areaId: area?.id,
          medicoes,
          hoje,
          semCapim: !capimDePastejo(cultura ?? area?.cultura ?? null),
          semSituacao: !capacidade && situacaoHoje === null,
          semNumero: !capacidade && situacaoHoje !== null && crescimentoDaSituacao(cultura ?? area?.cultura ?? null, situacaoHoje) === null,
        })
        : null,
    /** A área tem forragem (não é infraestrutura): sem capacidade, a tela diz o que falta. */
    pasto: ehPasto(area),
    pctCapacidade: capacidade && capacidade.ua > 0 && ua !== null ? (ua / capacidade.ua) * 100 : null,
    dias,
    saidaPrevista,
    disponivelKgHa,
    disponivelKg,
    diariasUa,
    pendencia,
  };
};
