/**
 * O SALDO do cocho e o RATEIO do ciclo pelas PASSAGENS — D-PROD-440 (fatia 4 da missão do cocho).
 * Funções PURAS: sem React, sem rede, sem storage, sem `new Date()` e sem import (o servidor tem um
 * porte exato em `backend/src/modules/suplementacaoEventos/saldoDoCocho.js`; o teste de paridade do
 * smoke compara as duas versões). Números em kg; dias 'AAAA-MM-DD'.
 *
 * Vocabulário: PASSAGEM = um grupo do pasto (posição do rebanho) comendo num cocho num intervalo
 * de dias [de, ate) de um ciclo (o dia da movimentação conta no DESTINO); ate null = aberta.
 * Cada passagem guarda o retrato da abertura: cabeças, esperado/dia por cabeça e fator.
 *
 * Regras:
 *  1. RITMO do cocho num dia = Σ (cabeças × esperado/dia por cabeça × fator) das passagens que
 *     estão no cocho naquele dia; pasto vazio → 0 (o nível para) (`ritmoNoDia`, `trechosDeRitmo`).
 *  2. SALDO ESTIMADO num dia = ponto medido (ou a base do ciclo) − consumos já fechados
 *     (passagens que saíram: consumo estimado, fixo salvo reajuste por medição) − consumo
 *     estimado de quem continua (ritmo × dias), no mínimo 0. Com ponto medido, só conta o que
 *     foi comido a partir do dia dele (`saldoEstimadoNoDia`).
 *  3. PRESENÇA: dias sem nenhum grupo no pasto (saem dos dias de consumo), o maior trecho de
 *     pasto vazio (acima de 3 dias ninguém aprende, salvo leitura na chegada do gado novo — a
 *     passagem que chegou começou com saldo MEDIDO) e os dias presentes de cada posição
 *     (`presencaNoCiclo`).
 *  4. FECHAMENTO DO CICLO (próximo abastecimento): consumo do ciclo = base − sobra MEDIDA; as
 *     passagens que saíram ficam com o consumo delas; as demais dividem o que resta pelo
 *     esperado/dia × dias de cada uma (não por cabeças × dias). Rel do ciclo = consumo do ciclo ÷
 *     Σ(esperado/dia × dias) de TODAS as passagens (6 casas) (`ratearCicloPelasPassagens`). Os dias de
 *     cada passagem ficam limitados ao ciclo e aos dias de consumo (vazio e sem grupo saem do ciclo).
 *     O g/cab/dia, o %PV e o custo por cabeça/dia do ciclo dividem pelo animal-dia das passagens de quem
 *     consome (`animalDiasDeConsumo`), não pelas cabeças do lançamento × dias.
 *  5. NÍVEL: o evento aberto com `ritmo_trechos` tem o saldo pelo ritmo de cada trecho a partir do
 *     último ponto medido (`saldo_ponto`) ou da base; sem `ritmo_trechos` → null (regra de antes).
 *     D-PROD-441 (fatia 5): ponto medido = o abastecimento ou a última leitura FORA da tolerância
 *     (`leituraEhPontoMedido`), o que for mais recente; a leitura de dentro não muda o nível
 *     (`saldoDoNivel`).
 *
 * A passagem é lida de forma tolerante: o normalizado (`passagemDaLinha`, camelCase) ou os campos
 * gravados na linha (`passagem_*`).
 *
 * Arredondamentos: kg e ritmo em 4 casas; relação em 6 casas (a mesma da fatia 2).
 */

/** Acima de tantos dias de pasto vazio, o ciclo só ensina o fator com leitura na chegada. */
export const DIAS_PASTO_VAZIO_LIMITE = 3;

const MS_DIA = 86400000;
const DIA = /^(\d{4})-(\d{2})-(\d{2})$/;

/** @param {unknown} v */
const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
/** @param {number} v @param {number} casas */
const arred = (v, casas) => Number(v.toFixed(casas));
/** @param {unknown} v Valor ≥ 0 (inválido → 0). */
const naoNegativo = (v) => Math.max(0, num(v) ?? 0);
/** @param {unknown} v Fator válido (> 0), senão 1. */
const fatorOuPadrao = (v) => {
  const f = num(v);
  return f !== null && f > 0 ? f : 1;
};

/**
 * Dia 'AAAA-MM-DD' (ISO com hora vira o dia) em ms UTC, ou null.
 * @param {unknown} dia
 * @returns {number|null}
 */
const msDoDia = (dia) => {
  if (typeof dia !== 'string') return null;
  const m = DIA.exec(dia.slice(0, 10));
  if (!m) return null;
  const [ano, mes, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const t = Date.UTC(ano, mes - 1, d);
  const r = new Date(t);
  if (r.getUTCFullYear() !== ano || r.getUTCMonth() !== mes - 1 || r.getUTCDate() !== d) return null;
  return t;
};
/** @param {number} ms */
const diaDoMs = (ms) => new Date(ms).toISOString().slice(0, 10);

/**
 * Lê o primeiro campo presente (normalizado ou gravado na linha).
 * @param {any} p @param {string[]} nomes
 */
const campo = (p, nomes) => {
  for (const n of nomes) {
    if (p && Object.prototype.hasOwnProperty.call(p, n) && p[n] !== undefined) return p[n];
  }
  return undefined;
};

/**
 * @typedef {{ id: string|null, posicaoId: string|null, de: number|null, ate: number|null, cabecas: number,
 *   esperadoDiaKg: number, fator: number, consumoFixoKg: number|null, fim: string|null, comecouSaldoEstimado: boolean|null }} PassagemLida
 */

/**
 * A passagem como as contas precisam (dias em ms UTC). Sem `de` válido → null (fica fora).
 * @param {any} p
 * @returns {PassagemLida|null}
 */
const lerPassagem = (p) => {
  if (!p || typeof p !== 'object') return null;
  const de = msDoDia(campo(p, ['de', 'passagem_de']));
  if (de === null) return null;
  const ateBruto = campo(p, ['ate', 'passagem_ate']);
  const ate = ateBruto === null || ateBruto === undefined ? null : msDoDia(ateBruto);
  const cabecas = naoNegativo(campo(p, ['cabecas', 'passagem_cabecas']));
  const porCabeca = naoNegativo(campo(p, ['esperadoCabDiaKg', 'esperado_cab_dia_kg', 'passagem_esperado_cab_dia_kg']));
  const fim = campo(p, ['fim', 'passagem_fim']);
  const estimada = campo(p, ['estimada', 'passagem_estimada']) === true;
  const consumo = num(campo(p, ['consumoKg', 'consumo_kg', 'passagem_consumo_kg']));
  const comecou = campo(p, ['comecouSaldoEstimado', 'comecou_saldo_estimado', 'passagem_comecou_saldo_estimado']);
  const id = campo(p, ['id', 'passagemId']);
  const posicao = campo(p, ['posicaoId', 'posicao_id']);
  return {
    id: id === undefined || id === null ? null : String(id),
    posicaoId: typeof posicao === 'string' && posicao ? posicao : null,
    de,
    ate: ate !== null && ate < de ? de : ate,
    cabecas,
    esperadoDiaKg: cabecas * porCabeca,
    fator: fatorOuPadrao(campo(p, ['fator', 'passagem_fator'])),
    // Saiu (fechou estimada): o consumo é dela e não entra no rateio do resto (salvo reajuste, que já o mudou).
    consumoFixoKg: estimada && ate !== null && consumo !== null ? Math.max(0, consumo) : null,
    fim: typeof fim === 'string' ? fim : null,
    comecouSaldoEstimado: typeof comecou === 'boolean' ? comecou : null,
  };
};

/** @param {unknown} passagens @returns {PassagemLida[]} */
const lerPassagens = (passagens) =>
  (Array.isArray(passagens) ? passagens : []).map(lerPassagem).filter((p) => p !== null);

/** A passagem está no cocho no dia `t` (ms)? [de, ate). @param {PassagemLida} p @param {number} t */
const presenteEm = (p, t) => p.de <= t && (p.ate === null || t < p.ate);

/** Dias de [a, b) dentro de [de, ate). @param {PassagemLida} p @param {number} a @param {number} b */
const diasDentro = (p, a, b) => {
  const ini = Math.max(p.de, a);
  const fim = Math.min(p.ate === null ? b : p.ate, b);
  return fim > ini ? Math.round((fim - ini) / MS_DIA) : 0;
};

/**
 * A linha de suplementação é uma PASSAGEM (tem `passagem_de` válido e não foi cancelada)? Linha antiga, sem ele,
 * segue o rateio de antes.
 * @param {any} linha
 * @returns {boolean}
 */
export const linhaTemPassagem = (linha) =>
  Boolean(linha) && linha.situacao !== 'cancelado' && msDoDia(linha.passagem_de) !== null;

/**
 * Ritmo do cocho (kg/dia) no dia: Σ(cabeças × esperado/dia por cabeça × fator) de quem está nele.
 * Pasto vazio → 0.
 * @param {unknown} passagens
 * @param {string} dia
 * @returns {number}
 */
export const ritmoNoDia = (passagens, dia) => {
  const t = msDoDia(dia);
  if (t === null) return 0;
  let total = 0;
  for (const p of lerPassagens(passagens)) {
    if (presenteEm(p, t)) total += p.esperadoDiaKg * p.fator;
  }
  return arred(total, 4);
};

/**
 * Trechos de ritmo do ciclo [inicio, fim): um trecho novo a cada mudança de ritmo (entrada ou
 * saída de gado). Sem fim → até a última mudança.
 * @param {{ passagens: unknown, inicio: string, fim?: string|null }} p
 * @returns {Array<{ de: string, ritmoKgDia: number }>}
 */
export const trechosDeRitmo = ({ passagens, inicio, fim = null }) => {
  const ini = msDoDia(inicio);
  if (ini === null) return [];
  const limite = fim === null || fim === undefined ? null : msDoDia(fim);
  const lidas = lerPassagens(passagens);
  const marcos = new Set([ini]);
  for (const p of lidas) {
    for (const t of [p.de, p.ate]) {
      if (t !== null && t > ini && (limite === null || t < limite)) marcos.add(t);
    }
  }
  /** @type {Array<{ de: string, ritmoKgDia: number }>} */
  const trechos = [];
  for (const t of [...marcos].sort((a, b) => a - b)) {
    let ritmo = 0;
    for (const p of lidas) if (presenteEm(p, t)) ritmo += p.esperadoDiaKg * p.fator;
    const r = arred(ritmo, 4);
    if (trechos.length && trechos[trechos.length - 1].ritmoKgDia === r) continue;
    trechos.push({ de: diaDoMs(t), ritmoKgDia: r });
  }
  return trechos;
};

/**
 * Saldo estimado do cocho no dia (antes de comer naquele dia): ponto medido (ou a base) − o que
 * cada passagem comeu desde então (a que saiu, o consumo fixo dela; as demais, ritmo × dias),
 * no mínimo 0. `excetoPassagem` (id) fica de fora (o teto da passagem que está saindo).
 * @param {{ baseKg: unknown, pontoMedido?: { dia: string, kg: unknown }|null, passagens: unknown, dia: string,
 *   excetoPassagem?: string|null }} p
 * @returns {{ saldoKg: number, pastoVazio: boolean }}
 */
export const saldoEstimadoNoDia = ({ baseKg, pontoMedido = null, passagens, dia, excetoPassagem = null }) => {
  const t = msDoDia(dia);
  const lidas = lerPassagens(passagens);
  const pontoDia = pontoMedido ? msDoDia(pontoMedido.dia) : null;
  const ponto = pontoDia !== null && t !== null && pontoDia <= t ? { t: pontoDia, kg: naoNegativo(pontoMedido?.kg) } : null;
  let saldo = ponto ? ponto.kg : naoNegativo(baseKg);
  if (t === null) return { saldoKg: arred(saldo, 4), pastoVazio: true };
  const desde = ponto ? ponto.t : -Infinity;
  for (const p of lidas) {
    if (excetoPassagem !== null && excetoPassagem !== undefined && p.id === String(excetoPassagem)) continue;
    const diasDesde = diasDentro(p, desde, t);
    if (diasDesde <= 0) continue;
    if (p.consumoFixoKg !== null) {
      // Consumo fixo (saiu): só a parte comida depois do ponto medido, na proporção dos dias.
      const total = diasDentro(p, -Infinity, /** @type {number} */ (p.ate));
      saldo -= total > 0 ? p.consumoFixoKg * (diasDesde / total) : 0;
    } else {
      saldo -= p.esperadoDiaKg * p.fator * diasDesde;
    }
  }
  return { saldoKg: arred(Math.max(0, saldo), 4), pastoVazio: !lidas.some((p) => presenteEm(p, t)) };
};

/**
 * Presença no ciclo [inicio, fim): dias sem grupo, o maior trecho de pasto vazio, leitura na
 * chegada e os dias presentes de cada posição (limitados aos dias de consumo). Sem passagens
 * (ciclo antigo) não há o que dizer: 0 dias sem grupo.
 * @param {{ passagens: unknown, inicio: string, fim: string, vazioDias?: unknown }} p
 * @returns {{ diasPeriodo: number, diasConsumo: number, diasSemGrupo: number, diasPastoVazio: number,
 *   diasPresentePorPosicao: Record<string, number>, leituraNaChegada: boolean }}
 */
export const presencaNoCiclo = ({ passagens, inicio, fim, vazioDias = 0 }) => {
  const ini = msDoDia(inicio);
  const fimMs = msDoDia(fim);
  const diasPeriodo = ini === null || fimMs === null ? 0 : Math.max(0, Math.round((fimMs - ini) / MS_DIA));
  const lidas = lerPassagens(passagens);
  let diasSemGrupo = 0;
  let maiorVazio = 0;
  /** @type {Array<{ ini: number, fim: number }>} */
  const vazios = [];
  /** @type {Record<string, number>} */
  const presentes = {};
  if (lidas.length && ini !== null) {
    let vazioDesde = null;
    for (let i = 0; i < diasPeriodo; i += 1) {
      const t = ini + i * MS_DIA;
      const aqui = lidas.filter((p) => presenteEm(p, t));
      if (!aqui.length) {
        diasSemGrupo += 1;
        if (vazioDesde === null) vazioDesde = t;
      } else if (vazioDesde !== null) {
        vazios.push({ ini: vazioDesde, fim: t });
        vazioDesde = null;
      }
      for (const pos of new Set(aqui.map((p) => p.posicaoId ?? `#${p.id ?? ''}`))) presentes[pos] = (presentes[pos] ?? 0) + 1;
    }
    if (vazioDesde !== null) vazios.push({ ini: vazioDesde, fim: ini + diasPeriodo * MS_DIA });
  }
  for (const v of vazios) maiorVazio = Math.max(maiorVazio, Math.round((v.fim - v.ini) / MS_DIA));
  const diasConsumo = Math.max(1, Math.round(diasPeriodo - naoNegativo(vazioDias) - diasSemGrupo));
  /** @type {Record<string, number>} */
  const diasPresentePorPosicao = {};
  for (const [pos, dias] of Object.entries(presentes)) {
    if (!pos.startsWith('#')) diasPresentePorPosicao[pos] = Math.min(dias, diasConsumo);
  }
  // Leitura na chegada: todo trecho de pasto vazio acima do limite terminou com gado novo que
  // começou com saldo MEDIDO (não estimado). Trecho vazio que vai até o fim do ciclo não tem chegada.
  const longos = vazios.filter((v) => Math.round((v.fim - v.ini) / MS_DIA) > DIAS_PASTO_VAZIO_LIMITE);
  const leituraNaChegada = longos.length > 0 && longos.every((v) => {
    const chegaram = lidas.filter((p) => p.de === v.fim);
    return chegaram.length > 0 && chegaram.every((p) => p.comecouSaldoEstimado === false);
  });
  return { diasPeriodo, diasConsumo, diasSemGrupo, diasPastoVazio: maiorVazio, diasPresentePorPosicao, leituraNaChegada };
};

/**
 * Fechamento do ciclo pelas passagens: consumo do ciclo = base − sobra MEDIDA; quem saiu fica com o
 * consumo dele; as demais dividem o resto pelo esperado/dia × dias. Rel = consumo do ciclo ÷
 * Σ(esperado/dia × dias) de todas (sem esperado → null). Sem esperado nas que dividem, o resto vai
 * por cabeças × dias; sem isso, por dias.
 * @param {{ baseKg: unknown, sobraMedidaKg: unknown, passagens: unknown, inicio: string, fim: string, vazioDias?: unknown }} p
 * @returns {{ consumoCicloKg: number, esperadoPeriodoKg: number|null, relacao: number|null, diasConsumo: number,
 *   fechadosKg: number, rateadoKg: number,
 *   linhas: Array<{ passagemId: string|null, posicaoId: string|null, consumoKg: number, esperadoKg: number, dias: number,
 *     percentual: number, porCabecaDiaKg: number|null, cabecas: number, estimada: boolean }> }}
 */
export const ratearCicloPelasPassagens = ({ baseKg, sobraMedidaKg, passagens, inicio, fim, vazioDias = 0 }) => {
  const ini = msDoDia(inicio);
  const fimMs = msDoDia(fim);
  const consumoCiclo = Math.max(0, naoNegativo(baseKg) - naoNegativo(sobraMedidaKg));
  const { diasConsumo } = presencaNoCiclo({ passagens, inicio, fim, vazioDias });
  const lidas = lerPassagens(passagens);
  const linhas = lidas.map((p) => {
    const dias = ini === null || fimMs === null ? 0 : Math.min(diasConsumo, diasDentro(p, ini, fimMs));
    return { p, dias, esperado: p.esperadoDiaKg * dias };
  });
  const fechados = linhas.reduce((t, l) => t + (l.p.consumoFixoKg ?? 0), 0);
  const resto = Math.max(0, consumoCiclo - fechados);
  const dividem = linhas.filter((l) => l.p.consumoFixoKg === null);
  const pesoEsperado = dividem.reduce((t, l) => t + l.esperado, 0);
  const pesoCabDias = dividem.reduce((t, l) => t + l.p.cabecas * l.dias, 0);
  const pesoDias = dividem.reduce((t, l) => t + l.dias, 0);
  /** @param {typeof linhas[number]} l */
  const parte = (l) => {
    if (pesoEsperado > 0) return (resto * l.esperado) / pesoEsperado;
    if (pesoCabDias > 0) return (resto * l.p.cabecas * l.dias) / pesoCabDias;
    if (pesoDias > 0) return (resto * l.dias) / pesoDias;
    return dividem.length ? resto / dividem.length : 0;
  };
  const esperadoTotal = linhas.reduce((t, l) => t + l.esperado, 0);
  const esperadoPeriodoKg = esperadoTotal > 0 ? arred(esperadoTotal, 4) : null;
  return {
    consumoCicloKg: arred(consumoCiclo, 4),
    esperadoPeriodoKg,
    relacao: esperadoPeriodoKg === null ? null : arred(consumoCiclo / esperadoPeriodoKg, 6),
    diasConsumo,
    fechadosKg: arred(fechados, 4),
    rateadoKg: dividem.length ? arred(resto, 4) : 0,
    linhas: linhas.map((l) => {
      const consumo = l.p.consumoFixoKg ?? parte(l);
      const cabDias = l.p.cabecas * l.dias;
      return {
        passagemId: l.p.id,
        posicaoId: l.p.posicaoId,
        consumoKg: arred(consumo, 4),
        esperadoKg: arred(l.esperado, 4),
        dias: l.dias,
        percentual: consumoCiclo > 0 ? arred(consumo / consumoCiclo, 6) : 0,
        porCabecaDiaKg: cabDias > 0 ? arred(consumo / cabDias, 4) : null,
        cabecas: l.p.cabecas,
        estimada: l.p.consumoFixoKg !== null,
      };
    }),
  };
};

/**
 * Animal-dia de quem CONSOME no ciclo (Σ cabeças × dias das passagens): o divisor do g/cab/dia, do %PV e do custo por
 * cabeça/dia. Quem saiu no meio conta só os dias em que esteve no pasto. Consome a passagem com esperado (a categoria
 * que não consome a formulação não tem). Ciclo sem esperado nenhum: todas — a não ser que o lançamento diga que parte
 * das cabeças não consome, porque aí não dá para saber quais são (null: vale a conta pelas cabeças do lançamento).
 * @param {{ rateio: ReturnType<typeof ratearCicloPelasPassagens>, evento: any }} p
 * @returns {number|null}
 */
export const animalDiasDeConsumo = ({ rateio, evento }) => {
  const temEsperado = rateio.esperadoPeriodoKg !== null;
  if (!temEsperado && naoNegativo(evento?.cabecas_nao_consomem) > 0) return null;
  const total = rateio.linhas.filter((l) => !temEsperado || l.esperadoKg > 0).reduce((t, l) => t + l.cabecas * l.dias, 0);
  return total > 0 ? total : null;
};

/**
 * g/cab/dia (1 casa) e %PV (4 casas) reais pelo animal-dia do ciclo. `pesoMedioKg`: o peso médio por cabeça do período
 * (`peso_medio_periodo_kg`); sem ele, %PV null.
 * @param {{ consumoKg: number, animalDias: number, pesoMedioKg?: unknown }} p
 * @returns {{ consumo_g_cab_dia: number, consumo_real_pv_percentual: number|null }}
 */
export const consumoPorAnimalDia = ({ consumoKg, animalDias, pesoMedioKg = null }) => {
  const kg = arred(consumoKg, 4);
  const peso = naoNegativo(pesoMedioKg);
  return {
    consumo_g_cab_dia: arred((kg * 1000) / animalDias, 1),
    consumo_real_pv_percentual: peso > 0 ? arred((kg * 100) / (animalDias * peso), 4) : null,
  };
};

/**
 * Saldo do nível do cocho pelo ritmo de cada trecho do ciclo aberto (gravado pelo servidor em
 * `ritmo_trechos`), a partir do último ponto medido (`saldo_ponto`) ou da base (fornecido + sobra
 * herdada). D-PROD-441: o `saldo_ponto` de leitura é a última FORA da tolerância (o servidor só grava
 * essas, `medicoesDasLeituras`); a leitura de dentro não muda o nível. Evento sem `ritmo_trechos` (antigo, ou sem passagens) → null: vale a regra de antes.
 * `parado` = ninguém no pasto hoje (o nível não anda).
 * @param {{ evento: any, hoje: string }} p
 * @returns {{ saldoKg: number, ritmoKgDia: number, parado: boolean, baseKg: number } | null}
 */
export const saldoDoNivel = ({ evento, hoje }) => {
  const trechosBrutos = evento?.ritmo_trechos;
  if (!Array.isArray(trechosBrutos) || !trechosBrutos.length) return null;
  const t = msDoDia(hoje);
  const inicio = msDoDia(evento?.data_lancamento);
  if (t === null || inicio === null) return null;
  const trechos = trechosBrutos
    .map((tr) => ({ de: msDoDia(tr?.de), ritmo: naoNegativo(campo(tr, ['ritmo_kg_dia', 'ritmoKgDia'])) }))
    .filter((tr) => tr.de !== null)
    .sort((a, b) => /** @type {number} */ (a.de) - /** @type {number} */ (b.de));
  if (!trechos.length) return null;
  const baseKg = naoNegativo(evento?.quantidade_total_kg) + naoNegativo(evento?.sobra_kg);
  const pontoDia = msDoDia(evento?.saldo_ponto?.dia);
  const ponto = pontoDia !== null && pontoDia <= t && num(evento?.saldo_ponto?.kg) !== null
    ? { t: pontoDia, kg: naoNegativo(evento.saldo_ponto.kg) }
    : { t: inicio, kg: baseKg };
  let consumido = 0;
  let ritmoHoje = 0;
  for (let i = 0; i < trechos.length; i += 1) {
    const de = /** @type {number} */ (trechos[i].de);
    const ate = i + 1 < trechos.length ? /** @type {number} */ (trechos[i + 1].de) : Infinity;
    if (de <= t && t < ate) ritmoHoje = trechos[i].ritmo;
    const a = Math.max(de, ponto.t);
    const b = Math.min(ate, t);
    if (b > a) consumido += trechos[i].ritmo * Math.round((b - a) / MS_DIA);
  }
  return {
    saldoKg: arred(Math.max(0, ponto.kg - consumido), 4),
    ritmoKgDia: arred(ritmoHoje, 4),
    parado: !(ritmoHoje > 0),
    baseKg: arred(baseKg, 4),
  };
};
