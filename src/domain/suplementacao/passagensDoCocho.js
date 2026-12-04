// @ts-check
/**
 * As PASSAGENS do cocho — D-PROD-440 (fatia 4 da missão do cocho). Funções PURAS: sem React, sem
 * rede, sem storage e sem `new Date()`. Números em kg; dias 'AAAA-MM-DD'.
 *
 * Vocabulário: PASSAGEM = um grupo do pasto (posição do rebanho) comendo num cocho num intervalo de
 * dias [de, ate) de um CICLO (de um abastecimento ao seguinte); `ate` null = aberta. O dia da
 * movimentação conta no DESTINO: quem sai no dia d comeu até d − 1 aqui; quem entra no dia d come
 * a partir de d. Cada passagem guarda o RETRATO da abertura (cabeças, esperado/dia por cabeça e
 * fator do grupo). Mora numa linha de `SuplementacaoLote` (campos `passagem_*` em `dados`, só o
 * servidor grava): as linhas do lançamento são as passagens de abertura; as demais o servidor cria.
 *
 * Regras:
 *  1. SAIU (todo ou parte; transferência, venda, abate, consumo interno, morte) → a parte de quem
 *     saiu FECHA, ESTIMADA: consumo = cabeças que saíram × esperado/dia por cabeça × dias × fator,
 *     com TETO no saldo disponível do cocho naquele dia (`consumoEstimadoDaSaida`). Com várias
 *     passagens abertas da mesma posição, as cabeças saem de forma PROPORCIONAL às cabeças de cada
 *     uma (maiores restos; empate pela mais antiga). Quem fica continua a MESMA passagem (mesmo
 *     início) com menos cabeças (`aplicarSaida`). Saída no próprio dia de início não comeu nada:
 *     só tira as cabeças.
 *  2. TROCA DENTRO DO MESMO COCHO (transferência entre pastos do mesmo cocho, mudança de
 *     categoria): a passagem fecha com `fim = 'troca_no_cocho'`, SEM estimativa (o consumo dela
 *     sai do rateio do fechamento do ciclo), e abre a nova.
 *  3. ENTROU → abre passagem com o saldo do cocho naquele dia: MEDIDO quando houve medição
 *     (abastecimento ou leitura que é ponto medido) e ninguém comeu desde ela; senão ESTIMADO
 *     (`comecouSaldoEstimado`) (`aplicarEntrada`).
 *  3a. PONTO MEDIDO (D-PROD-441, fatia 5): só a leitura FORA da tolerância (`leituraEhPontoMedido`,
 *     leituraComoAjuste.js) vira medição; a de dentro confirma a conta e não a substitui
 *     (`medicoesDasLeituras`; `reconstruirPassagens` também ignora a de dentro que receber).
 *  4. RECONSTRUÇÃO (`reconstruirPassagens`): determinística, a partir das linhas do lançamento e da
 *     linha do tempo das mudanças de cabeças no pasto; preserva o retrato (esperado e fator) de toda
 *     passagem que já existia com a mesma chave e o mesmo início, e o consumo (com reajuste) das
 *     fechadas que não mudaram (mesmo fim, mesmas cabeças).
 *  5. Linha ANTIGA (sem `passagem_de`) = passagem [data_lancamento, fechamento do ciclo) com as
 *     cabeças da linha e o esperado/cabeça = esperado do lote ÷ cabeças (`passagemDaLinha`).
 *
 * O teto e o saldo de entrada usam `saldoEstimadoNoDia` (saldoDoCocho.js): ponto medido (ou a
 * base) − consumos já fechados − consumo estimado das OUTRAS passagens até o dia.
 *
 * Arredondamentos: kg em 4 casas; esperado/dia por cabeça em 6 casas.
 *
 * O servidor tem um porte exato em `backend/src/modules/suplementacaoEventos/passagensDoCocho.js`;
 * o teste de paridade do smoke compara as duas versões.
 */

import { leituraEhPontoMedido } from './leituraComoAjuste.js';
import { saldoEstimadoNoDia } from './saldoDoCocho.js';

/** Como a passagem terminou. */
export const FIM_PASSAGEM = Object.freeze({
  saiu: 'saiu',
  troca_no_cocho: 'troca_no_cocho',
  fechamento_ciclo: 'fechamento_ciclo',
});

/** Origem do ponto de saldo medido. */
export const ORIGEM_MEDICAO = Object.freeze({ abastecimento: 'abastecimento', leitura: 'leitura', estimado: 'estimado' });

/**
 * @typedef {{ tipo: string, id: string }} Referencia
 * @typedef {{ de_kg: number, para_kg: number, diferenca_kg: number, dia: string, por: string, ref_id: string|null }} Reajuste
 * @typedef {{
 *   id: string|null, chave: string, posicaoId: string|null, de: string, ate: string|null, cabecas: number,
 *   esperadoCabDiaKg: number|null, esperadoKgDia: number|null, fator: number, saldoInicialKg: number|null,
 *   estimada: boolean, comecouSaldoEstimado: boolean, fim: string|null, consumoKg: number|null,
 *   custoKgTotal: number|null, reajuste: Reajuste|null, limitadoPeloSaldo: boolean,
 *   abertaPor: Referencia|null, fechadaPor: Referencia|null, daAbertura: boolean
 * }} Passagem
 * @typedef {{ dia: string, posicao_id: string, delta: number, troca?: boolean, por?: Referencia|null,
 *   fator?: number|null, esperadoCabDiaKg?: number|null }} Mudanca
 * @typedef {{ dia: string, kg: number, origem?: string, desvio_percentual?: unknown }} Medicao
 */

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
/** @param {unknown} v Fator válido (> 0), senão null. */
const fatorValido = (v) => {
  const f = num(v);
  return f !== null && f > 0 ? f : null;
};
/** @param {unknown} v */
const texto = (v) => (typeof v === 'string' && v.trim() ? v.trim() : null);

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
/** Dia válido 'AAAA-MM-DD' ou null. @param {unknown} v */
const diaOuNulo = (v) => (msDoDia(v) === null ? null : /** @type {string} */ (v).slice(0, 10));
/** @param {string} dia @param {number} n */
const somarDias = (dia, n) => {
  const t = msDoDia(dia);
  return t === null ? null : new Date(t + n * MS_DIA).toISOString().slice(0, 10);
};
/** b − a em dias (null se algum inválido). @param {unknown} a @param {unknown} b */
const diasEntre = (a, b) => {
  const ta = msDoDia(a);
  const tb = msDoDia(b);
  return ta === null || tb === null ? null : Math.round((tb - ta) / MS_DIA);
};

/**
 * Dias de uma passagem: [de, ate), limitados ao fim do ciclo. Aberta (`ate` null) conta até o fim do
 * ciclo; sem nenhum dos dois → 0.
 * @param {{ de: unknown, ate?: unknown, fimCiclo?: unknown }} p
 * @returns {number}
 */
export const diasDaPassagem = ({ de, ate = null, fimCiclo = null }) => {
  const ini = msDoDia(de);
  if (ini === null) return 0;
  const a = msDoDia(ate);
  const f = msDoDia(fimCiclo);
  const fim = a === null ? f : f === null ? a : Math.min(a, f);
  if (fim === null || fim <= ini) return 0;
  return Math.round((fim - ini) / MS_DIA);
};

/**
 * Esperado/dia por CABEÇA de uma linha de `SuplementacaoLote`: o retrato da passagem
 * (`passagem_esperado_cab_dia_kg`) ou, na linha antiga, esperado do lote ÷ cabeças. Sem → null.
 * @param {any} linha
 * @returns {number|null}
 */
export const esperadoPorCabecaDaLinha = (linha) => {
  const retrato = num(linha?.passagem_esperado_cab_dia_kg);
  if (retrato !== null && retrato >= 0) return retrato;
  const lote = num(linha?.consumo_esperado_pv_lote_kg);
  const cab = num(linha?.cabecas_na_area);
  if (lote === null || lote < 0 || cab === null || !(cab > 0)) return null;
  return arred(lote / cab, 6);
};

/** @param {unknown} v @returns {Referencia|null} */
const referencia = (v) => {
  const r = /** @type {any} */ (v);
  const tipo = texto(r?.tipo);
  const id = texto(r?.id);
  return tipo && id ? { tipo, id } : null;
};

/** @param {unknown} v @returns {Reajuste|null} */
const reajusteOuNulo = (v) => {
  const r = /** @type {any} */ (v);
  if (!r || typeof r !== 'object' || num(r.para_kg) === null) return null;
  return {
    de_kg: num(r.de_kg) ?? 0,
    para_kg: /** @type {number} */ (num(r.para_kg)),
    diferenca_kg: num(r.diferenca_kg) ?? 0,
    dia: texto(r.dia) ?? '',
    por: texto(r.por) ?? '',
    ref_id: texto(r.ref_id),
  };
};

/**
 * Esperado/dia da passagem inteira (cabeças × esperado por cabeça), 4 casas; sem esperado → null.
 * @param {number} cabecas @param {number|null} porCabeca
 */
const esperadoDoTotal = (cabecas, porCabeca) => (porCabeca === null ? null : arred(cabecas * porCabeca, 4));

/**
 * A passagem de uma linha de `SuplementacaoLote` (já com `id` e os campos de `dados` no mesmo
 * objeto) do ciclo `evento` (idem). Linha antiga sem `passagem_de` = passagem [data_lancamento,
 * fechamento do ciclo) com as cabeças da linha.
 * @param {any} linha
 * @param {any} evento
 * @returns {Passagem}
 */
export const passagemDaLinha = (linha, evento) => {
  const inicio = diaOuNulo(evento?.data_lancamento) ?? diaOuNulo(linha?.data_lancamento) ?? '';
  const nova = diaOuNulo(linha?.passagem_de) !== null;
  const diasPeriodo = num(evento?.dias_periodo);
  const fechamento = diasPeriodo !== null && diasPeriodo > 0 && inicio ? somarDias(inicio, Math.round(diasPeriodo)) : null;
  const de = nova ? /** @type {string} */ (diaOuNulo(linha.passagem_de)) : inicio;
  const ate = nova ? diaOuNulo(linha?.passagem_ate) : fechamento;
  const cabecas = Math.round(naoNegativo(nova ? linha?.passagem_cabecas ?? linha?.cabecas_na_area : linha?.cabecas_na_area));
  const porCabeca = esperadoPorCabecaDaLinha(linha);
  const fimGravado = texto(linha?.passagem_fim);
  const abertaPor = referencia(linha?.passagem_aberta_por);
  const id = texto(linha?.id);
  return {
    id,
    chave: texto(linha?.passagem_chave) ?? `l:${id ?? ''}`,
    posicaoId: texto(linha?.posicao_id) ?? texto(linha?.lote_id),
    de,
    ate,
    cabecas,
    esperadoCabDiaKg: porCabeca,
    esperadoKgDia: esperadoDoTotal(cabecas, porCabeca),
    fator: fatorValido(nova ? linha?.passagem_fator ?? linha?.fator_consumo : linha?.fator_consumo) ?? 1,
    saldoInicialKg: num(linha?.passagem_saldo_inicial_kg),
    estimada: linha?.passagem_estimada === true,
    comecouSaldoEstimado: linha?.passagem_comecou_saldo_estimado === true,
    fim: nova ? fimGravado : ate ? FIM_PASSAGEM.fechamento_ciclo : null,
    consumoKg: num(nova ? linha?.passagem_consumo_kg : linha?.passagem_consumo_kg ?? linha?.consumo_total_lote_periodo_kg),
    custoKgTotal: num(linha?.passagem_custo_kg_total),
    reajuste: reajusteOuNulo(linha?.passagem_reajuste),
    limitadoPeloSaldo: linha?.passagem_limitada_pelo_saldo === true,
    abertaPor,
    fechadaPor: referencia(linha?.passagem_fechada_por),
    daAbertura: !abertaPor || abertaPor.tipo === 'lancamento',
  };
};

/**
 * Esperado/dia de um GRUPO pela formulação (porte de `percentualPVDoLote`/`gramasDoLote` de
 * consumoPVUtils.jsx): base G_CAB_DIA → gramas da regra da categoria de manejo (ou o padrão) por
 * cabeça; base PV → peso × %PV da regra (ou o padrão) ÷ 100. Categoria que não consome → 0. Sem
 * formulação, sem peso (PV) ou sem meta → null.
 * @param {{ formulacao: any, categoriaManejoId?: unknown, cabecas: unknown, pesoKg?: unknown }} p
 * @returns {{ kgDia: number|null, porCabecaKg: number|null, consome: boolean }}
 */
export const esperadoDoGrupoKgDia = ({ formulacao, categoriaManejoId = null, cabecas, pesoKg = null }) => {
  const cab = naoNegativo(cabecas);
  if (!formulacao || typeof formulacao !== 'object') return { kgDia: null, porCabecaKg: null, consome: true };
  const categoria = categoriaManejoId === null || categoriaManejoId === undefined || categoriaManejoId === '' ? null : String(categoriaManejoId);
  const regras = Array.isArray(formulacao.regras) ? formulacao.regras : [];
  const regra = categoria ? regras.find((/** @type {any} */ r) => String(r?.categoria_manejo_id) === categoria) : null;
  if (regra && regra.consome === false) return { kgDia: 0, porCabecaKg: 0, consome: false };
  let porCabeca = null;
  if (formulacao.base_consumo === 'G_CAB_DIA') {
    const g = num(regra ? regra.g_cab_dia : formulacao.consumo_objetivo_g_cab_dia);
    if (g !== null && g > 0) porCabeca = g / 1000;
  } else {
    const pv = num(regra ? regra.percentual_pv : formulacao.percentual_pv_padrao);
    const peso = num(pesoKg);
    if (pv !== null && pv > 0 && peso !== null && peso > 0) porCabeca = peso * (pv / 100);
  }
  if (porCabeca === null) return { kgDia: null, porCabecaKg: null, consome: true };
  return { kgDia: arred(porCabeca * cab, 4), porCabecaKg: arred(porCabeca, 6), consome: true };
};

/**
 * Consumo estimado de quem saiu: cabeças × esperado/dia por cabeça × dias × fator, com teto no
 * saldo disponível do cocho (sem saldo conhecido → sem teto; saldo negativo → 0). 4 casas.
 * @param {{ cabecasSaindo: unknown, esperadoCabDiaKg: unknown, fator?: unknown, dias: unknown, saldoDisponivelKg?: unknown }} p
 * @returns {{ consumoKg: number, limitadoPeloSaldo: boolean }}
 */
export const consumoEstimadoDaSaida = ({ cabecasSaindo, esperadoCabDiaKg, fator = 1, dias, saldoDisponivelKg = null }) => {
  const estimado = naoNegativo(cabecasSaindo) * naoNegativo(esperadoCabDiaKg) * naoNegativo(dias) * (fatorValido(fator) ?? 1);
  const saldo = num(saldoDisponivelKg);
  if (saldo !== null && estimado > Math.max(0, saldo)) return { consumoKg: arred(Math.max(0, saldo), 4), limitadoPeloSaldo: true };
  return { consumoKg: arred(estimado, 4), limitadoPeloSaldo: false };
};

/** Ordem estável das passagens: início, chave. @param {Passagem} a @param {Passagem} b */
const ordemDasPassagens = (a, b) => a.de.localeCompare(b.de) || a.chave.localeCompare(b.chave);

/**
 * Reparte `total` cabeças entre as partes pelos pesos (maiores restos; empate pela ordem).
 * @param {number} total @param {number[]} pesos
 * @returns {number[]}
 */
const repartir = (total, pesos) => {
  const soma = pesos.reduce((t, p) => t + p, 0);
  if (!(soma > 0) || !(total > 0)) return pesos.map(() => 0);
  const alvo = Math.min(total, soma);
  const brutas = pesos.map((p) => (alvo * p) / soma);
  const partes = brutas.map((b) => Math.floor(b + 1e-9));
  let falta = alvo - partes.reduce((t, p) => t + p, 0);
  const ordem = brutas.map((b, i) => ({ i, resto: b - partes[i] })).sort((a, b) => b.resto - a.resto || a.i - b.i);
  for (const { i } of ordem) {
    if (falta <= 0) break;
    if (partes[i] < pesos[i]) {
      partes[i] += 1;
      falta -= 1;
    }
  }
  return partes;
};

/**
 * SAÍDA de cabeças de uma posição no dia `dia`: as passagens abertas dela (que começaram até o dia)
 * perdem as cabeças de forma proporcional; a parte que saiu FECHA (estimada; ou troca no cocho) e
 * quem fica continua a mesma passagem. Teto: o saldo disponível do cocho, repartido entre as partes
 * que fecham pelo consumo estimado de cada uma. `fator` vale só para passagem sem fator.
 * @param {{ passagens: Passagem[], posicaoId: string, cabecas: unknown, dia: string, fator?: unknown,
 *   saldoDisponivelKg?: unknown, troca?: boolean, por?: Referencia|null }} p
 * @returns {{ passagens: Passagem[], fechadas: Passagem[] }}
 */
export const aplicarSaida = ({ passagens, posicaoId, cabecas, dia, fator = null, saldoDisponivelKg = null, troca = false, por = null }) => {
  const lista = Array.isArray(passagens) ? passagens.map((p) => ({ ...p })) : [];
  const t = msDoDia(dia);
  const saindo = Math.round(naoNegativo(cabecas));
  if (t === null || !(saindo > 0)) return { passagens: lista, fechadas: [] };
  const abertas = lista
    .filter((p) => p.posicaoId === posicaoId && p.ate === null && p.cabecas > 0 && /** @type {number} */ (msDoDia(p.de)) <= t)
    .sort(ordemDasPassagens);
  if (!abertas.length) return { passagens: lista, fechadas: [] };
  const partes = repartir(saindo, abertas.map((p) => p.cabecas));
  const fatorPadrao = fatorValido(fator) ?? 1;
  /** @type {Passagem[]} */
  const fechadas = [];
  /** @type {Set<Passagem>} */
  const removidas = new Set();
  /** @type {Passagem[]} */
  const novas = [];
  abertas.forEach((p, i) => {
    const s = partes[i];
    if (!(s > 0)) return;
    const dias = diasDaPassagem({ de: p.de, ate: dia });
    const inteira = s >= p.cabecas;
    if (dias === 0) {
      // Saiu no dia em que entrou: não comeu aqui; só tira as cabeças.
      if (!inteira) {
        p.cabecas -= s;
        p.esperadoKgDia = esperadoDoTotal(p.cabecas, p.esperadoCabDiaKg);
      } else if (p.daAbertura) {
        Object.assign(p, {
          ate: dia, fim: troca ? FIM_PASSAGEM.troca_no_cocho : FIM_PASSAGEM.saiu, estimada: !troca, consumoKg: troca ? null : 0,
          limitadoPeloSaldo: false, fechadaPor: por,
        });
      } else {
        removidas.add(p);
      }
      return;
    }
    /** @type {Passagem} */
    const fechada = inteira
      ? p
      : {
        ...p,
        id: null,
        chave: `${p.chave}|s:${dia}${troca ? 't' : ''}`,
        cabecas: s,
        esperadoKgDia: esperadoDoTotal(s, p.esperadoCabDiaKg),
        daAbertura: false,
        reajuste: null,
      };
    if (!inteira) {
      p.cabecas -= s;
      p.esperadoKgDia = esperadoDoTotal(p.cabecas, p.esperadoCabDiaKg);
      novas.push(fechada);
    }
    const fatorDela = fatorValido(fechada.fator) ?? fatorPadrao;
    Object.assign(fechada, {
      ate: dia,
      fator: fatorDela,
      fim: troca ? FIM_PASSAGEM.troca_no_cocho : FIM_PASSAGEM.saiu,
      estimada: !troca,
      consumoKg: troca
        ? null
        : consumoEstimadoDaSaida({ cabecasSaindo: s, esperadoCabDiaKg: fechada.esperadoCabDiaKg, fator: fatorDela, dias }).consumoKg,
      limitadoPeloSaldo: false,
      fechadaPor: por,
    });
    fechadas.push(fechada);
  });
  // Teto: o saldo disponível, repartido pelo consumo estimado de cada parte que fecha.
  const saldo = num(saldoDisponivelKg);
  const estimadas = fechadas.filter((f) => f.estimada && f.consumoKg !== null);
  const total = estimadas.reduce((s, f) => s + /** @type {number} */ (f.consumoKg), 0);
  if (saldo !== null && total > Math.max(0, saldo) + 1e-9) {
    const disponivel = Math.max(0, saldo);
    for (const f of estimadas) {
      f.consumoKg = arred((disponivel * /** @type {number} */ (f.consumoKg)) / total, 4);
      f.limitadoPeloSaldo = true;
    }
  }
  const resultado = lista.filter((p) => !removidas.has(p)).concat(novas).sort(ordemDasPassagens);
  return { passagens: resultado, fechadas };
};

/**
 * ENTRADA de cabeças numa posição no dia `dia`: abre uma passagem com o retrato (esperado/dia por
 * cabeça e fator) e o saldo do cocho naquele dia (medido ou estimado). Na troca dentro do mesmo
 * cocho o gado só mudou de grupo: sem saldo de abertura. A mesma chave (o mesmo fato) soma cabeças.
 * @param {{ passagens: Passagem[], posicaoId: string, cabecas: unknown, dia: string, esperadoCabDiaKg?: unknown,
 *   fator?: unknown, saldoKg?: unknown, saldoMedido?: boolean, troca?: boolean, por?: Referencia|null, chave?: string|null }} p
 * @returns {{ passagens: Passagem[], aberta: Passagem|null }}
 */
export const aplicarEntrada = ({
  passagens, posicaoId, cabecas, dia, esperadoCabDiaKg = null, fator = null, saldoKg = null, saldoMedido = false,
  troca = false, por = null, chave = null,
}) => {
  const lista = Array.isArray(passagens) ? passagens.map((p) => ({ ...p })) : [];
  const entrando = Math.round(naoNegativo(cabecas));
  const de = diaOuNulo(dia);
  if (de === null || !(entrando > 0) || !texto(posicaoId)) return { passagens: lista, aberta: null };
  const mesmoDia = lista.filter((p) => p.posicaoId === posicaoId && p.de === de && !p.daAbertura).length;
  const minhaChave = texto(chave) ?? `e:${posicaoId}:${de}:${por?.id ?? mesmoDia}`;
  const existente = lista.find((p) => p.chave === minhaChave && p.ate === null);
  if (existente) {
    existente.cabecas += entrando;
    existente.esperadoKgDia = esperadoDoTotal(existente.cabecas, existente.esperadoCabDiaKg);
    return { passagens: lista, aberta: existente };
  }
  const porCabeca = num(esperadoCabDiaKg);
  const saldo = troca ? null : num(saldoKg);
  /** @type {Passagem} */
  const aberta = {
    id: null,
    chave: minhaChave,
    posicaoId,
    de,
    ate: null,
    cabecas: entrando,
    esperadoCabDiaKg: porCabeca === null || porCabeca < 0 ? null : arred(porCabeca, 6),
    esperadoKgDia: null,
    fator: fatorValido(fator) ?? 1,
    saldoInicialKg: saldo === null ? null : arred(Math.max(0, saldo), 4),
    estimada: false,
    comecouSaldoEstimado: !troca && saldo !== null && !saldoMedido,
    fim: null,
    consumoKg: null,
    custoKgTotal: null,
    reajuste: null,
    limitadoPeloSaldo: false,
    abertaPor: por,
    fechadaPor: null,
    daAbertura: false,
  };
  aberta.esperadoKgDia = esperadoDoTotal(aberta.cabecas, aberta.esperadoCabDiaKg);
  lista.push(aberta);
  lista.sort(ordemDasPassagens);
  return { passagens: lista, aberta };
};

/**
 * D-PROD-441 (fatia 5) — a leitura é PONTO MEDIDO do nível? Só a FORA da tolerância
 * (`leituraEhPontoMedido`): a de dentro é leitura de olho que confirma a conta e não a substitui.
 * Medição sem `desvio_percentual` (as de antes desta fatia) continua ponto (regra da fatia 4).
 * @param {{ kg: unknown, desvio_percentual?: unknown }} m
 */
const leituraVaiParaONivel = (m) => leituraEhPontoMedido({
  sobra_estimada_kg: m?.kg ?? null,
  desvio_percentual: m?.desvio_percentual ?? null,
});

/**
 * D-PROD-441 (fatia 5) — as leituras GRAVADAS do ciclo que viram medição (ponto medido): só as fora
 * da tolerância (`leituraEhPontoMedido`), a última de cada dia, em ordem de dia. A ordem recebida é
 * a de gravação (no mesmo dia vale a última). Leitura de dentro, sem kg ou com dia inválido fica fora.
 * @param {Array<{ dia: unknown, sobra_estimada_kg: unknown, desvio_percentual?: unknown }>|null|undefined} leituras
 * @returns {Array<{ dia: string, kg: number, origem: string, desvio_percentual: number|null }>}
 */
export const medicoesDasLeituras = (leituras) => {
  const porDia = new Map();
  for (const l of Array.isArray(leituras) ? leituras : []) {
    const dia = diaOuNulo(l?.dia);
    const kg = num(l?.sobra_estimada_kg);
    const desvio = num(l?.desvio_percentual);
    if (dia === null || kg === null || !leituraVaiParaONivel({ kg, desvio_percentual: desvio })) continue;
    porDia.set(dia, { dia, kg, origem: ORIGEM_MEDICAO.leitura, desvio_percentual: desvio });
  }
  return [...porDia.values()].sort((a, b) => a.dia.localeCompare(b.dia));
};

/**
 * As medições do ciclo em ordem: a base (abastecimento) e as leituras com kg que são ponto medido
 * (D-PROD-441: a leitura dentro da tolerância não entra).
 * @param {unknown} medicoes
 * @returns {Array<{ dia: string, kg: number, origem: string }>}
 */
const medicoesValidas = (medicoes) =>
  (Array.isArray(medicoes) ? medicoes : [])
    .filter((m) => texto(m?.origem) === ORIGEM_MEDICAO.abastecimento || leituraVaiParaONivel({ kg: num(m?.kg), desvio_percentual: num(m?.desvio_percentual) }))
    .map((m) => ({ dia: diaOuNulo(m?.dia), kg: num(m?.kg), origem: texto(m?.origem) ?? ORIGEM_MEDICAO.leitura }))
    .filter((m) => m.dia !== null && m.kg !== null)
    .map((m) => ({ dia: /** @type {string} */ (m.dia), kg: Math.max(0, /** @type {number} */ (m.kg)), origem: m.origem }))
    .sort((a, b) => a.dia.localeCompare(b.dia) || (a.origem === ORIGEM_MEDICAO.abastecimento ? -1 : 0) - (b.origem === ORIGEM_MEDICAO.abastecimento ? -1 : 0));

/**
 * Saldo do cocho no dia (antes de comer naquele dia) e se ele é MEDIDO (houve medição e ninguém
 * com cabeças esteve no pasto desde ela). Sem base nem medição → saldo null.
 * @param {{ passagens: Passagem[], dia: string, medicoes: Array<{ dia: string, kg: number, origem: string }> }} p
 * @returns {{ saldoKg: number|null, medido: boolean }}
 */
const saldoNoDia = ({ passagens, dia, medicoes }) => {
  const ate = medicoes.filter((m) => m.dia <= dia);
  if (!ate.length) return { saldoKg: null, medido: false };
  const base = medicoes.find((m) => m.origem === ORIGEM_MEDICAO.abastecimento) ?? null;
  const leituras = ate.filter((m) => m.origem !== ORIGEM_MEDICAO.abastecimento);
  const ultima = ate[ate.length - 1];
  const t = /** @type {number} */ (msDoDia(dia));
  const tm = /** @type {number} */ (msDoDia(ultima.dia));
  const comeram = passagens.some((p) => {
    const de = /** @type {number} */ (msDoDia(p.de));
    const fim = p.ate === null ? Infinity : /** @type {number} */ (msDoDia(p.ate));
    return p.cabecas > 0 && de < t && fim > tm;
  });
  if (!comeram) return { saldoKg: arred(ultima.kg, 4), medido: true };
  const ponto = leituras.length ? leituras[leituras.length - 1] : null;
  const { saldoKg } = saldoEstimadoNoDia({
    baseKg: base ? base.kg : ultima.kg,
    pontoMedido: ponto ? { dia: ponto.dia, kg: ponto.kg } : null,
    passagens,
    dia,
  });
  return { saldoKg, medido: false };
};

/** Esperado/dia por cabeça para quem entra: o da mudança, o do dia, o da posição. @param {any} esperados @param {Mudanca} m */
const esperadoDaEntrada = (esperados, m) => {
  const proprio = num(m.esperadoCabDiaKg);
  if (proprio !== null) return proprio;
  const mapa = esperados && typeof esperados === 'object' ? esperados : {};
  const doDia = num(mapa[`${m.posicao_id}@${m.dia}`]);
  if (doDia !== null) return doDia;
  return num(mapa[m.posicao_id]);
};

/**
 * Reconstrói as passagens do ciclo [inicio, fim) — determinística. Parte das linhas do lançamento
 * (as passagens de abertura, com as cabeças e o retrato gravados nelas) e aplica as mudanças de
 * cabeças nas posições do pasto, por dia (dentro do dia, na ordem recebida; num mesmo fato, as
 * saídas antes das entradas). Mudança no dia `fim` ou depois fica para o ciclo seguinte.
 * `esperados`: esperado/dia por cabeça de quem entra, por `posicaoId@dia` ou `posicaoId`.
 * `fatores`: fator de quem entra, por posição (padrão 1). `medicoes`: a base (origem
 * 'abastecimento', no início) e as leituras com kg. `anteriores`: as passagens gravadas — a que
 * tem a mesma chave e o mesmo início mantém o retrato (esperado e fator); a fechada com o mesmo fim
 * e as mesmas cabeças mantém o consumo (com reajuste) e o saldo de abertura.
 * @param {{ inicio: string, fim?: string|null, linhasDoLancamento: any[], mudancas?: Mudanca[], esperados?: Record<string, unknown>,
 *   fatores?: Record<string, unknown>, medicoes?: Medicao[], anteriores?: Passagem[] }} p
 * @returns {{ passagens: Passagem[], mudou: boolean }}
 */
export const reconstruirPassagens = ({
  inicio, fim = null, linhasDoLancamento, mudancas = [], esperados = {}, fatores = {}, medicoes = [], anteriores = [],
}) => {
  const ini = diaOuNulo(inicio);
  if (ini === null) return { passagens: [], mudou: false };
  const limite = diaOuNulo(fim);
  const antes = new Map((Array.isArray(anteriores) ? anteriores : []).filter((a) => a && a.chave).map((a) => [a.chave, a]));
  const meds = medicoesValidas(medicoes);
  /** @param {Passagem} p */
  const comRetrato = (p) => {
    const a = antes.get(p.chave);
    if (!a || a.de !== p.de) return p;
    if (a.esperadoCabDiaKg !== null && a.esperadoCabDiaKg !== undefined) p.esperadoCabDiaKg = a.esperadoCabDiaKg;
    if (fatorValido(a.fator) !== null) p.fator = a.fator;
    p.esperadoKgDia = esperadoDoTotal(p.cabecas, p.esperadoCabDiaKg);
    return p;
  };

  /** @type {Passagem[]} */
  let passagens = (Array.isArray(linhasDoLancamento) ? linhasDoLancamento : [])
    .filter((l) => texto(l?.id))
    .map((l) => {
      const cabecas = Math.round(naoNegativo(l.cabecas_na_area));
      const porCabeca = esperadoPorCabecaDaLinha({ consumo_esperado_pv_lote_kg: l.consumo_esperado_pv_lote_kg, cabecas_na_area: l.cabecas_na_area });
      /** @type {Passagem} */
      const p = {
        id: String(l.id).trim(),
        chave: `l:${String(l.id).trim()}`,
        posicaoId: texto(l.posicao_id) ?? texto(l.lote_id),
        de: ini,
        ate: null,
        cabecas,
        esperadoCabDiaKg: porCabeca,
        esperadoKgDia: esperadoDoTotal(cabecas, porCabeca),
        fator: fatorValido(l.fator_consumo) ?? 1,
        saldoInicialKg: null,
        estimada: false,
        comecouSaldoEstimado: false,
        fim: null,
        consumoKg: null,
        custoKgTotal: null,
        reajuste: null,
        limitadoPeloSaldo: false,
        abertaPor: { tipo: 'lancamento', id: texto(l.suplementacao_evento_id) ?? '' },
        fechadaPor: null,
        daAbertura: true,
      };
      return comRetrato(p);
    })
    .sort(ordemDasPassagens);
  const base = meds.find((m) => m.origem === ORIGEM_MEDICAO.abastecimento && m.dia === ini);
  for (const p of passagens) if (base) p.saldoInicialKg = base.kg;

  const lista = (Array.isArray(mudancas) ? mudancas : [])
    .map((m, i) => ({ m, i, dia: diaOuNulo(m?.dia) }))
    .filter((x) => x.dia !== null && x.dia >= ini && (limite === null || x.dia < limite) && texto(x.m?.posicao_id) && num(x.m?.delta))
    .map((x) => ({ ...x, chaveFato: `${x.dia}\u0000${x.m.por?.id ?? `#${x.i}`}` }));
  // Ordem: dia; dentro do dia, a ordem em que o fato apareceu; no fato, saídas antes das entradas.
  const primeiraDoFato = new Map();
  for (const x of lista) if (!primeiraDoFato.has(x.chaveFato)) primeiraDoFato.set(x.chaveFato, x.i);
  lista.sort((a, b) => /** @type {string} */ (a.dia).localeCompare(/** @type {string} */ (b.dia))
    || primeiraDoFato.get(a.chaveFato) - primeiraDoFato.get(b.chaveFato)
    || (Number(a.m.delta) < 0 ? 0 : 1) - (Number(b.m.delta) < 0 ? 0 : 1)
    || a.i - b.i);

  for (const { m, dia: d } of lista) {
    const dia = /** @type {string} */ (d);
    const delta = Math.round(Number(m.delta));
    const troca = m.troca === true;
    const por = referencia(m.por);
    const posicaoId = /** @type {string} */ (texto(m.posicao_id));
    if (delta < 0) {
      const tentativa = aplicarSaida({ passagens, posicaoId, cabecas: -delta, dia, troca, por });
      let saldoDisponivelKg = null;
      if (!troca && tentativa.fechadas.length) {
        const fechando = new Set(tentativa.fechadas.map((f) => f.chave));
        const outras = tentativa.passagens.filter((p) => !fechando.has(p.chave));
        saldoDisponivelKg = saldoNoDia({ passagens: outras, dia, medicoes: meds }).saldoKg;
      }
      const r = aplicarSaida({ passagens, posicaoId, cabecas: -delta, dia, troca, por, saldoDisponivelKg });
      // A fechada que não mudou (mesmo fim, mesmas cabeças) fica com o consumo gravado (e o reajuste).
      for (const f of r.fechadas) {
        const a = antes.get(f.chave);
        if (a && a.de === f.de && a.ate === f.ate && a.cabecas === f.cabecas && a.fim === f.fim && a.consumoKg !== null && f.estimada) {
          f.consumoKg = a.consumoKg;
          f.reajuste = a.reajuste;
          f.limitadoPeloSaldo = a.limitadoPeloSaldo;
        }
      }
      passagens = r.passagens;
    } else {
      const saldo = troca ? { saldoKg: null, medido: false } : saldoNoDia({ passagens, dia, medicoes: meds });
      const r = aplicarEntrada({
        passagens, posicaoId, cabecas: delta, dia, troca, por,
        esperadoCabDiaKg: esperadoDaEntrada(esperados, m),
        fator: fatorValido(m.fator) ?? fatorValido(fatores?.[posicaoId]) ?? 1,
        saldoKg: saldo.saldoKg,
        saldoMedido: saldo.medido,
      });
      if (r.aberta) comRetrato(r.aberta);
      passagens = r.passagens;
    }
  }
  passagens.sort(ordemDasPassagens);
  return { passagens, mudou: mudouAlgo(passagens, [...antes.values()]) };
};

/** Campos que contam para "mudou". @param {Passagem} p */
const assinatura = (p) => JSON.stringify([
  p.chave, p.posicaoId, p.de, p.ate, p.cabecas, p.esperadoCabDiaKg, p.fator, p.saldoInicialKg, p.estimada,
  p.comecouSaldoEstimado, p.fim, p.consumoKg, p.reajuste ? p.reajuste.para_kg : null, p.limitadoPeloSaldo,
]);

/** @param {Passagem[]} novas @param {Passagem[]} anteriores */
const mudouAlgo = (novas, anteriores) => {
  if (novas.length !== anteriores.length) return true;
  const a = anteriores.map(assinatura).sort();
  const b = novas.map(assinatura).sort();
  return a.some((x, i) => x !== b[i]);
};

/**
 * Os campos `passagem_*` (em `SuplementacaoLote.dados`) de uma passagem. Só o servidor grava.
 * @param {Passagem} p
 * @returns {Record<string, unknown>}
 */
export const camposDaPassagem = (p) => ({
  passagem_chave: p.chave,
  passagem_de: p.de,
  passagem_ate: p.ate,
  passagem_cabecas: p.cabecas,
  passagem_esperado_cab_dia_kg: p.esperadoCabDiaKg,
  passagem_fator: p.fator,
  passagem_saldo_inicial_kg: p.saldoInicialKg,
  passagem_estimada: p.estimada,
  passagem_comecou_saldo_estimado: p.comecouSaldoEstimado,
  passagem_fim: p.fim,
  passagem_consumo_kg: p.consumoKg,
  passagem_custo_kg_total: p.custoKgTotal,
  passagem_reajuste: p.reajuste,
  passagem_limitada_pelo_saldo: p.limitadoPeloSaldo,
  passagem_aberta_por: p.abertaPor,
  passagem_fechada_por: p.fechadaPor,
});

/**
 * Base do ciclo do evento: `base_ciclo_kg` gravada ou, no evento ABERTO, o colocado + a sobra que
 * ficou (`quantidade_total_kg + sobra_kg`). Evento fechado sem `base_ciclo_kg` → null (no fechado,
 * `sobra_kg` já é a sobra final).
 * @param {any} evento
 * @returns {number|null}
 */
export const baseDoEvento = (evento) => {
  const gravada = num(evento?.base_ciclo_kg);
  if (gravada !== null) return arred(Math.max(0, gravada), 4);
  if (num(evento?.dias_periodo) !== null) return null;
  const colocado = num(evento?.quantidade_total_kg);
  if (colocado === null) return null;
  return arred(Math.max(0, colocado) + naoNegativo(evento?.sobra_kg), 4);
};

/**
 * Dia de fechamento do ciclo (data do lançamento + dias do período), ou null se aberto.
 * @param {any} evento
 * @returns {string|null}
 */
export const fimDoCiclo = (evento) => {
  const inicio = diaOuNulo(evento?.data_lancamento);
  const dias = num(evento?.dias_periodo);
  if (inicio === null || dias === null || !(dias > 0)) return null;
  return somarDias(inicio, Math.round(dias));
};

/** Dia seguinte (para "hoje inclusive"). @param {string} dia */
export const diaSeguinte = (dia) => somarDias(dia, 1);

/** b − a em dias. @param {string} a @param {string} b */
export const diasEntreDias = (a, b) => diasEntre(a, b);

/**
 * A linha é uma passagem que o SERVIDOR criou (`passagem_chave` ≠ `l:<id da linha>`)? A linha do lançamento não tem
 * chave (ciclo antigo) ou tem `l:<id dela>`. Linha achatada (`id` + os campos de `dados`).
 * @param {any} linha
 * @returns {boolean}
 */
export const linhaDoServidor = (linha) => {
  const chave = texto(linha?.passagem_chave);
  return chave !== null && chave !== `l:${texto(linha?.id) ?? ''}`;
};

/** Campos que se SOMAM quando as passagens de um mesmo grupo viram uma linha só. */
const CAMPOS_SOMADOS = Object.freeze([
  'cabecas_na_area', 'peso_consumo_lote', 'consumo_esperado_pv_lote_kg', 'consumo_total_lote_periodo_kg', 'animal_dias_periodo',
  'percentual_consumo_lote',
]);

/**
 * A linha do LANÇAMENTO de um ciclo com passagens conta pelas cabeças da passagem dela (a linha guarda as cabeças
 * lançadas em `cabecas_na_area`; quem saiu está em outra linha). A do servidor já traz as cabeças da passagem.
 * @param {any} linha
 */
const contadaPelaPassagem = (linha) => {
  if (linhaDoServidor(linha) || diaOuNulo(linha?.passagem_de) === null || num(linha?.passagem_cabecas) === null) return linha;
  const cabecas = Math.round(naoNegativo(linha.passagem_cabecas));
  const porCabeca = esperadoPorCabecaDaLinha(linha);
  return {
    ...linha,
    cabecas_na_area: cabecas,
    peso_consumo_lote: cabecas,
    consumo_esperado_pv_lote_kg: porCabeca === null ? linha.consumo_esperado_pv_lote_kg ?? null : esperadoDoTotal(cabecas, porCabeca),
  };
};

/**
 * Soma duas linhas do mesmo grupo (posição) do mesmo ciclo. A identidade (id, data, produto, peso…) é a da linha do
 * lançamento quando houver; consumo/cabeça/dia = média pelos animal-dia (sem eles, o da base).
 * @param {any} a @param {any} b
 */
const somarLinhas = (a, b) => {
  const base = linhaDoServidor(a) && !linhaDoServidor(b) ? b : a;
  /** @type {Record<string, unknown>} */
  const soma = { ...base };
  for (const campo of CAMPOS_SOMADOS) {
    const x = num(a?.[campo]);
    const y = num(b?.[campo]);
    soma[campo] = x === null && y === null ? base[campo] ?? null : arred((x ?? 0) + (y ?? 0), 6);
  }
  const adA = num(a?.animal_dias_periodo);
  const adB = num(b?.animal_dias_periodo);
  const pcA = num(a?.consumo_por_cabeca_dia_kg);
  const pcB = num(b?.consumo_por_cabeca_dia_kg);
  if (adA !== null && adB !== null && adA + adB > 0 && pcA !== null && pcB !== null) {
    soma.consumo_por_cabeca_dia_kg = arred((pcA * adA + pcB * adB) / (adA + adB), 6);
  }
  return soma;
};

/**
 * As linhas de `SuplementacaoLote` que valem para CONTAR e LISTAR (cabeças, esperado, consumo, animal-dia, número de
 * lançamentos), linhas achatadas. Ciclo (evento) sem nenhuma passagem (`passagem_chave`): as linhas como vieram
 * (o mesmo array quando nenhum ciclo tem passagens). Ciclo com passagens: sem as canceladas; a linha do lançamento
 * conta pelas cabeças da passagem dela (não pelas lançadas) e as passagens do mesmo grupo (posição) viram UMA linha,
 * com as cabeças, o esperado, o consumo e os animal-dia somados (120 lançadas → 70 que ficaram + 50 que saíram = 120,
 * nunca 120 + 50). A linha somada fica no lugar da primeira linha do grupo.
 * @param {any[]|null|undefined} linhas
 * @returns {any[]}
 */
export const linhasParaContar = (linhas) => {
  const lista = Array.isArray(linhas) ? linhas : [];
  const eventoDe = (/** @type {any} */ l) => texto(l?.suplementacao_evento_id) ?? '';
  const comPassagens = new Set(lista.filter((l) => texto(l?.passagem_chave) !== null).map(eventoDe));
  if (!comPassagens.size) return lista;
  /** @type {any[]} */
  const saida = [];
  /** @type {Map<string, number>} */
  const grupos = new Map();
  for (const l of lista) {
    const evento = eventoDe(l);
    if (!comPassagens.has(evento)) {
      saida.push(l);
      continue;
    }
    if (l?.situacao === 'cancelado') continue;
    const contada = contadaPelaPassagem(l);
    const chave = `${evento}\u0000${texto(l?.posicao_id) ?? texto(l?.lote_id) ?? `#${texto(l?.id) ?? saida.length}`}`;
    const i = grupos.get(chave);
    if (i === undefined) {
      grupos.set(chave, saida.length);
      saida.push(contada);
    } else {
      saida[i] = somarLinhas(saida[i], contada);
    }
  }
  return saida;
};
