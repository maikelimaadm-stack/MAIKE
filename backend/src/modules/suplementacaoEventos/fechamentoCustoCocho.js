/**
 * D-PROD-273 (fatia 4) — o CUSTO do fechamento do período do cocho, no SERVIDOR.
 *
 * D-PROD-679: `custoDoFechamento` é a conta EXATA (a do app desde então); `custoDoFechamentoLegado` é a antiga, em
 * `Number`, mantida só para reproduzir e refazer os fechamentos gravados antes (sem mudar o arredondamento deles).
 *
 * Porte exato (mesma aritmética em Number, mesmos arredondamentos) da parte de custo de
 * `src/domain/suplementacao/fechamentoConsumo.js` (D-PROD-206/212): `camadasDaSobraHerdada`,
 * `custoDoConsumoComSobraPrimeiro` e os campos de custo de `calcularFechamentoConsumo`. O fechamento continua
 * sendo gravado pela tela; o servidor só REFAZ o custo quando a exclusão com recálculo muda o custo/kg da saída de
 * estoque de um lançamento (ou o da sobra que ele herdou). O teste do smoke compara este porte com a função da tela.
 *
 * `recalcularCustosDosCochos` percorre a cadeia de cada cocho (lançamentos ativos em ordem de data e cadastro):
 * para cada lançamento afetado (o custo da saída dele mudou, ou o do fechamento anterior de que herdou a sobra),
 * PRIMEIRO refaz o fechamento com os dados de antes e exige que bata com o gravado (fail-closed: não se recalcula o
 * que não se sabe reproduzir) e SÓ ENTÃO refaz com o custo novo. Puro: sem banco.
 */

import { ZERO_F, arredF, divF, fracaoDe, maxF, menosF, minF, positivoF, somaF, somarF, vezesF } from '../../shared/fracaoExata.js';

/** @param {unknown} v */
const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
/** @param {number} v @param {number} casas */
const arred = (v, casas) => Number(v.toFixed(casas));

/** Porte de `camadasDaSobraHerdada` (D-PROD-212). */
export const camadasDaSobraHerdada = ({ sobraKg, camadas, custoAnteriorKg = null, custoLancamentoKg }) => {
  const kg = Math.max(0, num(sobraKg) ?? 0);
  if (!(kg > 0)) return { camadas: [], aproximado: false };
  const validas = Array.isArray(camadas)
    ? camadas
      .map((c) => ({ kg: num(c?.kg), custo_kg: num(c?.custo_kg) }))
      .filter((c) => c.kg !== null && c.kg > 0 && c.custo_kg !== null && c.custo_kg >= 0)
    : [];
  const soma = validas.reduce((t, c) => t + Number(c.kg), 0);
  if (validas.length > 0 && soma > 0) {
    return { camadas: validas.map((c) => ({ kg: (Number(c.kg) / soma) * kg, custo_kg: c.custo_kg })), aproximado: false };
  }
  const anterior = num(custoAnteriorKg);
  if (anterior !== null && anterior >= 0) return { camadas: [{ kg, custo_kg: anterior }], aproximado: false };
  const atual = num(custoLancamentoKg);
  return { camadas: [{ kg, custo_kg: atual !== null && atual >= 0 ? atual : null }], aproximado: true };
};

/** Porte de `custoDoConsumoComSobraPrimeiro` (D-PROD-212). */
export const custoDoConsumoComSobraPrimeiro = ({ consumoKg, sobraHerdada, fornecidoKg, custoLancamentoKg }) => {
  const custoLanc = Number(custoLancamentoKg);
  const camadas = [
    ...(sobraHerdada || []).map((c) => ({ kg: Number(c.kg), custo_kg: c.custo_kg === null ? custoLanc : Number(c.custo_kg) })),
    { kg: Math.max(0, num(fornecidoKg) ?? 0), custo_kg: custoLanc },
  ].filter((c) => c.kg > 0);
  let falta = Math.max(0, num(consumoKg) ?? 0);
  let custo = 0;
  const resto = [];
  for (const c of camadas) {
    const usa = Math.min(c.kg, falta);
    custo += usa * c.custo_kg;
    falta -= usa;
    const sobra = c.kg - usa;
    if (sobra > 1e-9) resto.push({ kg: arred(sobra, 3), custo_kg: arred(c.custo_kg, 4) });
  }
  if (falta > 1e-9) custo += falta * custoLanc;
  return { custoTotal: custo, sobraFinalCamadas: resto };
};

/** Cabeças que consomem (porte de `cabecasQueConsomem`). @param {any} evento */
const cabecasQueConsomem = (evento) => {
  const total = num(evento?.total_cabecas_afetadas) ?? 0;
  const nao = num(evento?.cabecas_nao_consomem) ?? 0;
  return Math.max(0, total - nao);
};

/** Campos de CUSTO que o fechamento grava (o resto do fechamento — consumo, farol, %PV — não depende do custo). */
export const CAMPOS_CUSTO_FECHAMENTO = Object.freeze([
  'custo_unitario_kg', 'custo_total_periodo', 'custo_cab_dia', 'sobra_herdada_kg', 'custo_sobra_herdada_kg', 'custo_sobra_aproximado', 'sobra_final_camadas',
]);

/**
 * Os campos de custo de `calcularFechamentoConsumo` (mesma conta, mesmos arredondamentos).
 * @param {{ evento: any, consumoTotalKg: unknown, diasPeriodo: unknown, custoUnitarioKg: unknown, sobraInicialKg?: unknown,
 *   sobraHerdada?: { camadas?: unknown, custoAnteriorKg?: unknown }|null }} p
 */
export const custoDoFechamentoLegado = ({ evento, consumoTotalKg, diasPeriodo, custoUnitarioKg, sobraInicialKg = null, sobraHerdada = null }) => {
  const dias = Math.max(1, Math.round(num(diasPeriodo) ?? 1));
  const total = Math.max(0, num(consumoTotalKg) ?? 0);
  const cab = cabecasQueConsomem(evento);
  const custoKg = num(custoUnitarioKg);
  const temCusto = custoKg !== null && custoKg >= 0;
  let custoTotal = null;
  let sobraFinalCamadas = null;
  let sobraHerdadaKg = null;
  let custoSobraHerdadaKg = null;
  let custoSobraAproximado = null;
  if (temCusto && sobraHerdada) {
    const herdada = camadasDaSobraHerdada({ sobraKg: sobraInicialKg, camadas: sobraHerdada.camadas, custoAnteriorKg: sobraHerdada.custoAnteriorKg, custoLancamentoKg: custoKg });
    const r = custoDoConsumoComSobraPrimeiro({ consumoKg: total, sobraHerdada: herdada.camadas, fornecidoKg: evento?.quantidade_total_kg, custoLancamentoKg: custoKg });
    custoTotal = r.custoTotal;
    sobraFinalCamadas = r.sobraFinalCamadas;
    const kgH = herdada.camadas.reduce((t, c) => t + c.kg, 0);
    sobraHerdadaKg = arred(kgH, 3);
    custoSobraHerdadaKg = kgH > 0 ? arred(herdada.camadas.reduce((t, c) => t + c.kg * (c.custo_kg ?? /** @type {number} */ (custoKg)), 0) / kgH, 4) : null;
    custoSobraAproximado = kgH > 0 ? herdada.aproximado : null;
  } else if (temCusto) {
    custoTotal = total * /** @type {number} */ (custoKg);
  }
  return {
    custo_unitario_kg: temCusto ? custoKg : null,
    custo_total_periodo: custoTotal === null ? null : arred(custoTotal, 2),
    custo_cab_dia: custoTotal === null || cab <= 0 ? null : arred(custoTotal / (cab * dias), 4),
    sobra_herdada_kg: sobraHerdadaKg,
    custo_sobra_herdada_kg: custoSobraHerdadaKg,
    custo_sobra_aproximado: custoSobraAproximado,
    sobra_final_camadas: sobraFinalCamadas,
  };
};

/**
 * D-PROD-679 — o CUSTO do fechamento em conta exata (`fracaoExata`), arredondando só no fim, meio para cima. É a mesma
 * regra da D-PROD-206/212 (a sobra antiga sai primeiro, nas camadas dela; o resto ao custo/kg do lançamento), sem o erro
 * do ponto flutuante: 0,1 kg × 3 dias a 2,675/kg dava 0,80 (o certo é 0,80250… → 0,80) e 1,5 kg a 0,67 dava 1,00 (o
 * certo é 1,005 → 1,01). O mesmo código está no app (`src/domain/suplementacao/fechamentoConsumo.js`) e no servidor
 * (`backend/src/modules/suplementacaoEventos/fechamentoCustoCocho.js`).
 * @param {{ total: unknown, custoKg: unknown, cab: number, dias: number, fornecidoKg: unknown, sobraInicialKg: unknown,
 *   sobraHerdada: { camadas?: unknown, custoAnteriorKg?: unknown }|null, animalDias?: number|null }} p
 *   `animalDias`: Σ cabeças × dias das passagens de quem consome, o divisor do custo por cabeça/dia; sem ele, `cab` × `dias`
 */
export const custoDoPeriodoExato = ({ total, custoKg, cab, dias, fornecidoKg, sobraInicialKg, sobraHerdada, animalDias = null }) => {
  const zeroOuMais = (/** @type {unknown} */ v) => maxF(fracaoDe(v) ?? ZERO_F, ZERO_F);
  const custoF = fracaoDe(custoKg);
  const divisor = animalDias ?? cab * dias;
  const vazio = { custo_total_periodo: null, custo_cab_dia: null, sobra_herdada_kg: null, custo_sobra_herdada_kg: null, custo_sobra_aproximado: null, sobra_final_camadas: null };
  if (custoF === null || custoF.n < 0n) return vazio;
  const totalF = zeroOuMais(total);
  let custoTotal = vezesF(totalF, custoF);
  let sobraFinalCamadas = null;
  let sobraHerdadaKg = null;
  let custoSobraHerdadaKg = null;
  let custoSobraAproximado = null;
  if (sobraHerdada) {
    // As camadas da sobra herdada (a de `camadasDaSobraHerdada`).
    const kg = zeroOuMais(sobraInicialKg);
    /** @type {Array<{ kg: import('../../shared/fracaoExata.js').Fracao, custo: import('../../shared/fracaoExata.js').Fracao|null }>} */
    let herdadas = [];
    let aproximado = false;
    if (positivoF(kg)) {
      const validas = (Array.isArray(sobraHerdada.camadas) ? sobraHerdada.camadas : [])
        .map((c) => ({ kg: fracaoDe(c?.kg), custo: fracaoDe(c?.custo_kg) }))
        .filter((c) => positivoF(c.kg) && c.custo !== null && c.custo.n >= 0n);
      const soma = somarF(validas.map((c) => /** @type {any} */ (c.kg)));
      const anterior = fracaoDe(sobraHerdada.custoAnteriorKg);
      if (validas.length && positivoF(soma)) herdadas = validas.map((c) => ({ kg: vezesF(/** @type {any} */ (divF(/** @type {any} */ (c.kg), soma)), kg), custo: c.custo }));
      else if (anterior !== null && anterior.n >= 0n) herdadas = [{ kg, custo: anterior }];
      else {
        herdadas = [{ kg, custo: null }];
        aproximado = true;
      }
    }
    // O consumo: a sobra antiga primeiro, depois o fornecido, o que passar ao custo do lançamento.
    const camadas = [...herdadas.map((c) => ({ kg: c.kg, custo: c.custo ?? custoF })), { kg: zeroOuMais(fornecidoKg), custo: custoF }].filter((c) => positivoF(c.kg));
    let falta = totalF;
    custoTotal = ZERO_F;
    /** @type {Array<{ kg: number, custo_kg: number }>} */
    const resto = [];
    for (const c of camadas) {
      const usa = minF(c.kg, falta);
      custoTotal = somaF(custoTotal, vezesF(usa, c.custo));
      falta = menosF(falta, usa);
      const sobra = menosF(c.kg, usa);
      const sobraKg = /** @type {number} */ (arredF(sobra, 3));
      if (sobraKg > 0) resto.push({ kg: sobraKg, custo_kg: /** @type {number} */ (arredF(c.custo, 4)) });
    }
    if (positivoF(falta)) custoTotal = somaF(custoTotal, vezesF(falta, custoF));
    sobraFinalCamadas = resto;
    const kgH = somarF(herdadas.map((c) => c.kg));
    sobraHerdadaKg = arredF(kgH, 3);
    custoSobraHerdadaKg = positivoF(kgH) ? arredF(divF(somarF(herdadas.map((c) => vezesF(c.kg, c.custo ?? custoF))), kgH), 4) : null;
    custoSobraAproximado = positivoF(kgH) ? aproximado : null;
  }
  return {
    custo_total_periodo: arredF(custoTotal, 2),
    custo_cab_dia: divisor > 0 ? arredF(divF(custoTotal, /** @type {any} */ (fracaoDe(divisor))), 4) : null,
    sobra_herdada_kg: sobraHerdadaKg,
    custo_sobra_herdada_kg: custoSobraHerdadaKg,
    custo_sobra_aproximado: custoSobraAproximado,
    sobra_final_camadas: sobraFinalCamadas,
  };
};

/**
 * D-PROD-679: os campos de custo de `calcularFechamentoConsumo` na conta EXATA (a do app desde a D-PROD-679).
 * @param {{ evento: any, consumoTotalKg: unknown, diasPeriodo: unknown, custoUnitarioKg: unknown, sobraInicialKg?: unknown,
 *   sobraHerdada?: { camadas?: unknown, custoAnteriorKg?: unknown }|null, animalDias?: number|null }} p
 */
export const custoDoFechamento = ({ evento, consumoTotalKg, diasPeriodo, custoUnitarioKg, sobraInicialKg = null, sobraHerdada = null, animalDias = null }) => {
  const dias = Math.max(1, Math.round(num(diasPeriodo) ?? 1));
  const custoKg = num(custoUnitarioKg);
  const temCusto = custoKg !== null && custoKg >= 0;
  const r = custoDoPeriodoExato({ total: consumoTotalKg, custoKg: custoUnitarioKg, cab: cabecasQueConsomem(evento), dias, fornecidoKg: evento?.quantidade_total_kg, sobraInicialKg, sobraHerdada, animalDias });
  return { custo_unitario_kg: temCusto ? custoKg : null, ...r };
};

/** JSON com chaves ordenadas (jsonb não guarda a ordem). @param {unknown} v @returns {string} */
const canonico = (v) => {
  if (Array.isArray(v)) return `[${v.map(canonico).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canonico(/** @type {any} */ (v)[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
};
const tem = (o, k) => Boolean(o) && typeof o === 'object' && Object.prototype.hasOwnProperty.call(o, k);
const fechado = (d) => num(d?.dias_periodo) !== null;
/** O fechamento gravou o custo (D-PROD-206). Com `sobra_final_camadas` em lista, é o da D-PROD-212 (sobra antiga primeiro). */
const fechamentoComCusto = (d) => fechado(d) && num(d?.custo_total_periodo) !== null && num(d?.custo_unitario_kg) !== null;
const camadasNaoVazias = (d) => Array.isArray(d?.sobra_final_camadas) && d.sobra_final_camadas.length > 0;

/**
 * O consumo, os dias e o animal-dia do fechamento gravado. Com passagens: a base − a sobra medida, os dias de CONSUMO e
 * o animal-dia que o fechamento gravou.
 * @param {any} d
 */
const leituraDoCiclo = (d) => {
  const dias = /** @type {number} */ (num(d.dias_consumo) ?? num(d.dias_periodo));
  const base = num(d.base_ciclo_kg);
  const sobra = num(d.sobra_medida_fechamento_kg);
  const consumoTotal = base !== null && sobra !== null ? arred(Math.max(0, base - sobra), 4) : (num(d.consumo_diario_grupo_kg) ?? 0) * dias;
  return { consumoTotal, dias, animalDias: num(d.animal_dias_periodo) };
};
/** A leitura de antes (cabeças do lançamento × dias do calendário), para reproduzir os fechamentos gravados assim. @param {any} d */
const leituraDeAntes = (d) => {
  const dias = /** @type {number} */ (num(d.dias_periodo));
  return { consumoTotal: (num(d.consumo_diario_grupo_kg) ?? 0) * dias, dias, animalDias: null };
};
/** As contas com que um fechamento pode ter sido gravado, da mais antiga para a de hoje (o que tem animal-dia só se lê pelo ciclo). */
const CONTAS_DO_FECHAMENTO = [
  { conta: custoDoFechamentoLegado, leitura: leituraDeAntes },
  { conta: custoDoFechamento, leitura: leituraDeAntes },
  { conta: custoDoFechamentoLegado, leitura: leituraDoCiclo },
  { conta: custoDoFechamento, leitura: leituraDoCiclo },
];

/**
 * Refaz o custo do fechamento de `d` com o custo/kg `custoKg` e o fechamento anterior `anterior` (dados) do cocho.
 * `custoDoAnterior`: o custo/kg do lançamento anterior quando ele não gravou camadas (a tela usa o gravado ou o do
 * movimento dele).
 * @param {any} d @param {any} custoKg @param {any} anterior @param {number|null} custoDoAnterior @param {(p: any) => any} conta
 * @param {(d: any) => { consumoTotal: number, dias: number, animalDias: number|null }} leitura
 */
const refazer = (d, custoKg, anterior, custoDoAnterior, conta = custoDoFechamento, leitura = leituraDoCiclo) => {
  const { consumoTotal, dias, animalDias } = leitura(d);
  const d212 = Array.isArray(d.sobra_final_camadas);
  const sobraHerdada = !d212 ? null : !anterior ? {} : camadasNaoVazias(anterior) ? { camadas: anterior.sobra_final_camadas } : { custoAnteriorKg: custoDoAnterior };
  return conta({ evento: d, consumoTotalKg: consumoTotal, diasPeriodo: dias, custoUnitarioKg: custoKg, sobraInicialKg: d212 ? d.sobra_herdada_kg : null, sobraHerdada, animalDias });
};

/**
 * Custo por cabeça/dia do fechamento `d` (dados do evento já com o fechamento) pelo animal-dia das passagens. Refaz o
 * custo exato do período com a sobra herdada do fechamento anterior; se o total não bate com o gravado (o anterior não
 * traz o custo dele), divide o total gravado. Sem custo no período → null.
 * @param {{ d: any, anterior: any, animalDias: number }} p
 * @returns {number|null}
 */
export const custoPorAnimalDia = ({ d, anterior, animalDias }) => {
  const totalGravado = num(d?.custo_total_periodo);
  if (totalGravado === null) return null;
  const r = refazer({ ...d, animal_dias_periodo: animalDias }, d.custo_unitario_kg, anterior, num(anterior?.custo_unitario_kg));
  if (r.custo_total_periodo === totalGravado) return r.custo_cab_dia;
  return arredF(divF(/** @type {any} */ (fracaoDe(totalGravado)), /** @type {any} */ (fracaoDe(animalDias))), 4);
};

/** Os campos de custo recalculados batem com os gravados (só os que o fechamento gravou). */
const bate = (d, r) => CAMPOS_CUSTO_FECHAMENTO.every((k) => !tem(d, k) || (d[k] === null && r[k] === null) || canonico(d[k]) === canonico(r[k]));

/**
 * Recalcula o custo dos lançamentos de cocho que dependem das saídas de estoque recalculadas.
 * @param {Array<{ id: string, createdAt: Date|string, dados: any }>} eventos lançamentos ATIVOS dos cochos envolvidos (qualquer ordem)
 * @param {Map<string, { antes: number|null, depois: number|null }>} custos movimento → custo/kg (valor unitário) antes e depois
 * @returns {{ patches: Array<{ id: string, antes: Record<string, unknown>, depois: Record<string, unknown>, dados: any }>,
 *   recusa: null | { reason: string, evento_id: string } }}
 */
export const recalcularCustosDosCochos = (eventos, custos) => {
  /** @type {Map<string, any[]>} */
  const porCocho = new Map();
  for (const e of eventos) {
    const ponto = typeof e.dados?.ponto_suplementacao_id === 'string' ? e.dados.ponto_suplementacao_id : null;
    if (!ponto) continue;
    if (!porCocho.has(ponto)) porCocho.set(ponto, []);
    porCocho.get(ponto)?.push(e);
  }
  const chave = (e) => `${String(e.dados?.data_lancamento ?? '').slice(0, 10)}|${new Date(e.createdAt).toISOString()}|${e.id}`;
  const patches = [];
  for (const lista of porCocho.values()) {
    lista.sort((a, b) => (chave(a) < chave(b) ? -1 : chave(a) > chave(b) ? 1 : 0));
    /** @type {{ antes: any, depois: any, custoAntes: number|null, custoDepois: number|null }|null} */
    let anterior = null;
    for (const e of lista) {
      const d = e.dados ?? {};
      const mov = typeof d.movimentacao_estoque_id === 'string' ? custos.get(d.movimentacao_estoque_id) : undefined;
      const gravado = num(d.custo_unitario_kg);
      const custoAntes = gravado ?? mov?.antes ?? null;
      const custoDepois = mov ? mov.depois : custoAntes;
      if (mov && gravado !== null && mov.antes !== null && gravado !== mov.antes) return { patches: [], recusa: { reason: 'cocho_custo_divergente_do_movimento', evento_id: e.id } };
      // O anterior mudou: os dados dele (camadas, custo) ou só o custo/kg da saída dele — quando ele não gravou o
      // `custo_unitario_kg`, a tela usou o `valor_unitario` do movimento, e é esse que muda.
      const herdaMudou = anterior !== null && (canonico(anterior.antes) !== canonico(anterior.depois) || anterior.custoAntes !== anterior.custoDepois);
      let novo = d;
      if (fechamentoComCusto(d) && (mov || herdaMudou)) {
        // D-PROD-679: o fechamento gravado antes da conta exata se reproduz (e se refaz) na conta antiga, em ponto
        // flutuante; o de depois, na exata. A antiga vem primeiro: o lançamento antigo não muda por arredondamento.
        // Com passagens, a leitura do ciclo (dias de consumo e animal-dia): também só vale a que bate com o gravado.
        const conta = CONTAS_DO_FECHAMENTO.filter((f) => num(d.animal_dias_periodo) === null || f.leitura === leituraDoCiclo).find((f) => bate(d, refazer(d, custoAntes, anterior?.antes ?? null, anterior?.custoAntes ?? null, f.conta, f.leitura)));
        if (!conta) return { patches: [], recusa: { reason: 'cocho_fechamento_nao_reproduzivel', evento_id: e.id } };
        const r = refazer(d, custoDepois, anterior?.depois ?? null, anterior?.custoDepois ?? null, conta.conta, conta.leitura);
        novo = { ...d };
        for (const k of CAMPOS_CUSTO_FECHAMENTO) if (tem(d, k)) novo[k] = r[k];
      } else if (mov && gravado !== null) {
        novo = { ...d, custo_unitario_kg: custoDepois };
      }
      if (canonico(novo) !== canonico(d)) {
        /** @type {Record<string, unknown>} */
        const antes = {};
        /** @type {Record<string, unknown>} */
        const depois = {};
        for (const k of CAMPOS_CUSTO_FECHAMENTO) {
          if (canonico(d[k]) !== canonico(novo[k])) {
            antes[k] = d[k] ?? null;
            depois[k] = novo[k] ?? null;
          }
        }
        patches.push({ id: e.id, antes, depois, dados: novo });
      }
      if (fechado(d)) anterior = { antes: d, depois: novo, custoAntes, custoDepois };
    }
  }
  return { patches, recusa: null };
};
