// @ts-check
/**
 * A PERDA DO COCHO NO PERÍODO — D-PROD-443 (fatia 6 da missão do cocho). Função PURA: sem React,
 * sem rede, sem storage, sem banco e sem imports. Há duas cópias IDÊNTICAS deste arquivo:
 * `src/domain/suplementacao/perdasDoCocho.js` (app) e `backend/src/modules/suplementacaoEventos/perdasDoCocho.js`
 * (servidor, que não importa nada de `src/`); o teste de paridade do smoke compara as duas.
 *
 * O descarte da sobra é PERDA (fica fora do consumo e do custo por cabeça). Quem grava a perda no
 * lançamento é o servidor, na mesma transação do lançamento: `perda_descarte_kg`, `perda_custo_kg`
 * (o custo/kg do ciclo anterior) e `perda_valor` (null quando não há custo); o motivo é o
 * `sobra_motivo_descarte` (MOLHADO | EMPEDRADO | SUJO | MOFADO) que veio no lançamento.
 *
 * `perdasDoPeriodo` soma a perda por cocho e por motivo:
 *  - entram só os lançamentos NÃO cancelados (`situacao !== 'cancelado'`) com `perda_descarte_kg > 0`;
 *  - com `de` e/ou `ate` ('AAAA-MM-DD', inclusive), só os de `data_lancamento` (o dia, 10 primeiros
 *    caracteres) dentro do período; com período, o lançamento sem dia válido fica fora;
 *  - o valor é o `perda_valor` gravado (sem ele, kg × `perda_custo_kg`); sem nenhum dos dois, os kg
 *    entram em `semCustoKg` e o valor soma só o que se conhece. Valor `null` = nenhum kg com custo
 *    (no total: só quando houve perda e nenhuma com custo; sem perda nenhuma, 0);
 *  - aceita o evento no formato da tela (campos no topo) ou a linha do banco (`{ id, dados: {...} }`);
 *  - ordem fixa: kg decrescente, depois o id do cocho (ou o motivo) crescente; motivo ausente = null.
 *
 * Arredondamentos: kg e valor em 4 casas (no fim, sobre as somas).
 */

/** @param {unknown} v @returns {number|null} */
const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/** @param {number} n */
const quatroCasas = (n) => Number(n.toFixed(4));

const DIA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Os campos do evento (a linha do banco guarda tudo em `dados`).
 * @param {any} e
 * @returns {Record<string, any>|null}
 */
const camposDoEvento = (e) => {
  if (!e || typeof e !== 'object') return null;
  if (e.dados && typeof e.dados === 'object' && !Array.isArray(e.dados)) return { ...e.dados, id: e.id ?? e.dados.id ?? null };
  return e;
};

/** @param {string|null} a @param {string|null} b */
const crescente = (a, b) => {
  const x = a ?? '';
  const y = b ?? '';
  return x < y ? -1 : x > y ? 1 : 0;
};

/**
 * @typedef {{ kg: number, valor: number, comValor: boolean, semCustoKg: number }} Soma
 */

/** @returns {Soma} */
const somaVazia = () => ({ kg: 0, valor: 0, comValor: false, semCustoKg: 0 });

/** @param {Soma} s @param {number} kg @param {number|null} valor */
const somar = (s, kg, valor) => {
  s.kg += kg;
  if (valor === null) s.semCustoKg += kg;
  else {
    s.valor += valor;
    s.comValor = true;
  }
};

/** @param {Soma} s */
const fecharSoma = (s) => ({
  kg: quatroCasas(s.kg),
  valor: s.comValor ? quatroCasas(s.valor) : null,
  semCustoKg: quatroCasas(s.semCustoKg),
});

/**
 * A perda (descarte da sobra) por cocho e por motivo no período.
 * @param {unknown} eventos lançamentos do cocho
 * @param {{ de?: string|null, ate?: string|null }} [periodo] dias 'AAAA-MM-DD', inclusive
 * @returns {{ totalKg: number, totalValor: number|null, semCustoKg: number,
 *   porCocho: Array<{ ponto_suplementacao_id: string|null, ponto_nome: string|null, kg: number, valor: number|null, semCustoKg: number }>,
 *   porMotivo: Array<{ motivo: string|null, kg: number, valor: number|null, semCustoKg: number }> }}
 */
export const perdasDoPeriodo = (eventos, { de = null, ate = null } = {}) => {
  const total = somaVazia();
  /** @type {Map<string, Soma & { ponto_suplementacao_id: string|null, ponto_nome: string|null }>} */
  const porCocho = new Map();
  /** @type {Map<string, Soma & { motivo: string|null }>} */
  const porMotivo = new Map();
  const comPeriodo = Boolean(de) || Boolean(ate);

  for (const bruto of Array.isArray(eventos) ? eventos : []) {
    const e = camposDoEvento(bruto);
    if (!e || e.situacao === 'cancelado') continue;
    const kg = num(e.perda_descarte_kg);
    if (kg === null || !(kg > 0)) continue;
    const dia = String(e.data_lancamento ?? '').slice(0, 10);
    if (comPeriodo && !DIA.test(dia)) continue;
    if (de && dia < de) continue;
    if (ate && dia > ate) continue;

    const gravado = num(e.perda_valor);
    const custoKg = num(e.perda_custo_kg);
    const valor = gravado !== null ? gravado : custoKg !== null ? kg * custoKg : null;

    somar(total, kg, valor);

    const ponto = typeof e.ponto_suplementacao_id === 'string' && e.ponto_suplementacao_id ? e.ponto_suplementacao_id : null;
    const chaveCocho = ponto ?? '';
    let c = porCocho.get(chaveCocho);
    if (!c) {
      c = { ...somaVazia(), ponto_suplementacao_id: ponto, ponto_nome: null };
      porCocho.set(chaveCocho, c);
    }
    if (c.ponto_nome === null && typeof e.ponto_nome === 'string' && e.ponto_nome) c.ponto_nome = e.ponto_nome;
    somar(c, kg, valor);

    const motivo = typeof e.sobra_motivo_descarte === 'string' && e.sobra_motivo_descarte ? e.sobra_motivo_descarte : null;
    const chaveMotivo = motivo ?? '';
    let m = porMotivo.get(chaveMotivo);
    if (!m) {
      m = { ...somaVazia(), motivo };
      porMotivo.set(chaveMotivo, m);
    }
    somar(m, kg, valor);
  }

  const totais = fecharSoma(total);
  return {
    totalKg: totais.kg,
    totalValor: total.kg > 0 ? totais.valor : 0,
    semCustoKg: totais.semCustoKg,
    porCocho: [...porCocho.values()]
      .map((c) => ({ ponto_suplementacao_id: c.ponto_suplementacao_id, ponto_nome: c.ponto_nome, ...fecharSoma(c) }))
      .sort((a, b) => b.kg - a.kg || crescente(a.ponto_suplementacao_id, b.ponto_suplementacao_id)),
    porMotivo: [...porMotivo.values()]
      .map((m) => ({ motivo: m.motivo, ...fecharSoma(m) }))
      .sort((a, b) => b.kg - a.kg || crescente(a.motivo, b.motivo)),
  };
};
