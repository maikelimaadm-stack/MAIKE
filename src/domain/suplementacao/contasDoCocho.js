/**
 * As CONTAS do cocho — D-PROD-438 (fatia 2 da missão do cocho). Funções PURAS:
 * sem React, sem rede, sem storage e sem `new Date()`. Números em kg.
 *
 * Vocabulário: GRUPO = posição do rebanho (pasto × categoria); CICLO = o período
 * entre dois abastecimentos do cocho; BASE = o que foi colocado + a sobra que
 * ficou; FATOR DO GRUPO = quanto o grupo come em relação ao esperado da
 * formulação (1,00 = come o esperado). O fator anda com o gado.
 *
 * Regras:
 *  1. DIAS DE CONSUMO = dias do período − dias de cocho vazio − dias sem grupo,
 *     no mínimo 1. É sobre eles que se faz o consumo/dia e o esperado do ciclo
 *     (`diasDeConsumo`).
 *  2. FECHAMENTO DO CICLO: consumo = base − sobra MEDIDA (≥ 0). O DESCARTE
 *     (sobra estragada, molhada) é PERDA e fica FORA do consumo; o que fica no
 *     cocho = medida − descartada − devolvida (≥ 0). Esperado do período =
 *     Σ(esperado kg/dia do grupo × dias em que ele esteve presente). Relação =
 *     consumo ÷ esperado (sem esperado → null) (`fechamentoDoCiclo`). A base do
 *     ciclo seguinte = colocado + o que ficou (`baseDoCiclo`).
 *  3. A RELAÇÃO que ensina o fator é LIMITADA a [0,50; 1,50]: um ciclo
 *     estranho não arrasta o fator para longe (`limitarRelacao`).
 *  4. APRENDIZADO DO FATOR: fator novo = fator + α × (relação limitada − fator),
 *     com α = 0,50 × (dias presente ÷ dias de consumo): quem esteve só parte do
 *     ciclo aprende na proporção (`alfaDoGrupo`, `aprenderFator`). Não aprende:
 *     sem esperado ('sem_esperado'); cocho compartilhado sem relação
 *     ('compartilhado_sem_relacao'); pasto vazio mais de 3 dias sem leitura do
 *     cocho na chegada ('pasto_vazio'); grupo que saiu antes do fechamento
 *     ('saiu_antes' — o reajuste dele é de outra fatia) (`podeAprender`,
 *     `aprenderFatoresDoFechamento`).
 *  5. TRANSFERÊNCIA: o grupo que recebe gado fica com a média dos fatores
 *     ponderada pelas cabeças; a origem mantém o seu (`fatorNaTransferencia`).
 *  6. RITMO DO COCHO = Σ(esperado kg/dia × fator) dos grupos que comem nele
 *     (`ritmoDoCocho`). Se algum grupo já tem fator aprendido, a sugestão é
 *     "pelo histórico dos grupos"; senão, "esperado da formulação"
 *     (`origemDaSugestao`).
 *  7. SUGESTÃO DE QUANTIDADE: com sobra medida 0 (o cocho secou) soma-se uma
 *     margem de 10% (`margemDaSugestao`). Necessário = ritmo × dias × (1 +
 *     margem); a colocar = necessário − o que ficou (≥ 0), limitado ao que o
 *     cocho comporta (capacidade − o que ficou). Com peso de saco, arredonda em
 *     sacos para cima; quando excede a capacidade, sacos para baixo e avisa
 *     "volte em X dias". Sem ritmo não há sugestão ('sem_esperado'); lançamento
 *     de outro dia não recebe sugestão ('lancamento_atrasado')
 *     (`sugestaoDeQuantidade`). "Dá para N dias" (`daPara`) e a data de volta
 *     (`volteAte`) usam a mesma conta.
 *
 * Arredondamentos: relação em 6 casas (para o fator não herdar o arredondamento
 * dela: E2 dá 1,0833); fatores e kg em 4 casas; teto/piso com tolerância
 * de 1e-9 (450 ÷ 25 dá exatamente 18 sacos, sem erro de ponto flutuante).
 *
 * O servidor tem um porte exato da parte do aprendizado em
 * `backend/src/modules/suplementacaoEventos/contasDoCocho.js`; o teste
 * `tests/smoke/contasDoCochoParidade.test.js` compara as duas versões.
 */

import { somarDias } from '@/lib/diaCivil';
import { t } from '@/lib/i18n';

/** Fator de quem ainda não aprendeu (come o esperado). */
export const FATOR_PADRAO = 1;
/** Limite inferior da relação que ensina o fator. */
export const RELACAO_MIN = 0.5;
/** Limite superior da relação que ensina o fator. */
export const RELACAO_MAX = 1.5;
/** α do aprendizado para quem esteve presente o ciclo todo. */
export const ALFA_BASE = 0.5;
/** Margem da sugestão quando a sobra medida foi 0 (o cocho secou). */
export const MARGEM_SEM_SOBRA = 0.1;
/** Acima de tantos dias de pasto vazio, só aprende com leitura na chegada. */
export const DIAS_PASTO_VAZIO_SEM_APRENDER = 3;

/** De onde veio a sugestão (chave → texto). */
export const ORIGEM_SUGESTAO = Object.freeze({
  get historico_dos_grupos() { return t("livestock.peloHistoricoDosGrupos", "pelo histórico dos grupos"); },
  get esperado_da_formulacao() { return t("livestock.esperadoDaFormulacao", "esperado da formulação"); },
});

/** @typedef {'historico_dos_grupos'|'esperado_da_formulacao'} OrigemSugestao */
/** @typedef {null|'sem_esperado'|'compartilhado_sem_relacao'|'pasto_vazio'} MotivoNaoAprende */

const EPS = 1e-9;

/** @param {unknown} v */
const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
/** @param {number} v @param {number} casas */
const arred = (v, casas) => Number(v.toFixed(casas));
/** Teto tolerante a ruído de ponto flutuante. @param {number} v */
const teto = (v) => Math.ceil(v - EPS);
/** Piso tolerante a ruído de ponto flutuante. @param {number} v */
const piso = (v) => Math.floor(v + EPS);
/** @param {unknown} v Valor ≥ 0 (inválido → 0). */
const naoNegativo = (v) => Math.max(0, num(v) ?? 0);
/** @param {unknown} fator Fator válido (> 0), senão o padrão. */
const fatorOuPadrao = (fator) => {
  const f = num(fator);
  return f !== null && f > 0 ? f : FATOR_PADRAO;
};

/**
 * Dias de consumo do ciclo = dias do período − vazio − sem grupo, no mínimo 1.
 * @param {{ diasPeriodo: unknown, vazioDias?: unknown, diasSemGrupo?: unknown }} p
 * @returns {number}
 */
export const diasDeConsumo = ({ diasPeriodo, vazioDias = 0, diasSemGrupo = 0 }) => {
  const dias = naoNegativo(diasPeriodo) - naoNegativo(vazioDias) - naoNegativo(diasSemGrupo);
  return Math.max(1, Math.round(dias));
};

/**
 * Relação limitada a [0,50; 1,50], 6 casas (Emenda 1: o fator do E2 sai 1,0833). Inválida → null.
 * @param {unknown} rel
 * @returns {number|null}
 */
export const limitarRelacao = (rel) => {
  const r = num(rel);
  if (r === null) return null;
  return arred(Math.min(RELACAO_MAX, Math.max(RELACAO_MIN, r)), 6);
};

/**
 * Dias presente limitado a [0, dias de consumo]; ausente = todos os dias.
 * @param {unknown} diasPresente
 * @param {number} diasConsumo
 */
const presenteNoCiclo = (diasPresente, diasConsumo) => {
  const p = num(diasPresente);
  if (p === null) return diasConsumo;
  return Math.min(diasConsumo, Math.max(0, p));
};

/**
 * Fechamento do ciclo: consumo, perda, o que fica e a relação com o esperado.
 * O descarte é perda: o consumo é base − sobra MEDIDA.
 * @param {{
 *   baseKg: unknown, sobraMedidaKg: unknown, descartadaKg?: unknown, devolvidaKg?: unknown,
 *   diasPeriodo: unknown, vazioDias?: unknown, diasSemGrupo?: unknown,
 *   grupos?: Array<{ id?: unknown, esperadoKgDia: unknown, diasPresente?: unknown }>
 * }} p
 */
export const fechamentoDoCiclo = ({
  baseKg,
  sobraMedidaKg,
  descartadaKg = 0,
  devolvidaKg = 0,
  diasPeriodo,
  vazioDias = 0,
  diasSemGrupo = 0,
  grupos = [],
}) => {
  const base = naoNegativo(baseKg);
  const medida = naoNegativo(sobraMedidaKg);
  const descartada = naoNegativo(descartadaKg);
  const devolvida = naoNegativo(devolvidaKg);
  const dias = diasDeConsumo({ diasPeriodo, vazioDias, diasSemGrupo });
  const consumo = Math.max(0, base - medida);
  let esperado = 0;
  for (const g of Array.isArray(grupos) ? grupos : []) {
    const kgDia = num(g?.esperadoKgDia);
    if (kgDia === null || kgDia <= 0) continue;
    esperado += kgDia * presenteNoCiclo(g?.diasPresente, dias);
  }
  const esperadoPeriodoKg = esperado > 0 ? arred(esperado, 4) : null;
  const relacao = esperadoPeriodoKg === null ? null : arred(consumo / esperadoPeriodoKg, 6);
  return {
    consumoKg: arred(consumo, 4),
    perdaKg: arred(descartada, 4),
    devolvidaKg: arred(devolvida, 4),
    ficaKg: arred(Math.max(0, medida - descartada - devolvida), 4),
    diasConsumo: dias,
    consumoKgDia: arred(consumo / dias, 4),
    esperadoPeriodoKg,
    relacao,
    relacaoLimitada: limitarRelacao(relacao),
  };
};

/**
 * Base do ciclo = o colocado + o que ficou no cocho.
 * @param {{ colocadoKg: unknown, ficaKg: unknown }} p
 * @returns {number}
 */
export const baseDoCiclo = ({ colocadoKg, ficaKg }) => arred(naoNegativo(colocadoKg) + naoNegativo(ficaKg), 4);

/**
 * α do grupo = 0,50 × (dias presente ÷ dias de consumo). Presente ausente = o
 * ciclo todo; sem dias de consumo válidos → 0.
 * @param {{ diasPresente?: unknown, diasConsumo: unknown }} p
 * @returns {number}
 */
export const alfaDoGrupo = ({ diasPresente, diasConsumo }) => {
  const consumo = num(diasConsumo);
  if (consumo === null || consumo <= 0) return 0;
  return ALFA_BASE * (presenteNoCiclo(diasPresente, consumo) / consumo);
};

/**
 * Fator novo = fator + α × (relação limitada − fator), 4 casas. Fator
 * inválido = 1; relação inválida → o fator não muda.
 * @param {{ fator: unknown, relacao: unknown, diasPresente?: unknown, diasConsumo: unknown }} p
 * @returns {number}
 */
export const aprenderFator = ({ fator, relacao, diasPresente, diasConsumo }) => {
  const f = fatorOuPadrao(fator);
  const rel = limitarRelacao(relacao);
  if (rel === null) return arred(f, 4);
  return arred(f + alfaDoGrupo({ diasPresente, diasConsumo }) * (rel - f), 4);
};

/**
 * O fechamento pode ensinar o fator?
 * @param {{ relacao: unknown, compartilhado?: boolean, diasPastoVazio?: unknown, leituraNaChegada?: boolean }} p
 * @returns {{ pode: boolean, motivo: MotivoNaoAprende }}
 */
export const podeAprender = ({ relacao, compartilhado = false, diasPastoVazio = 0, leituraNaChegada = false }) => {
  if (num(relacao) === null) {
    return { pode: false, motivo: compartilhado ? 'compartilhado_sem_relacao' : 'sem_esperado' };
  }
  if (naoNegativo(diasPastoVazio) > DIAS_PASTO_VAZIO_SEM_APRENDER && !leituraNaChegada) {
    return { pode: false, motivo: 'pasto_vazio' };
  }
  return { pode: true, motivo: null };
};

/**
 * Aprende o fator de cada grupo no fechamento. Grupo que saiu antes
 * (`presenteNoFechamento === false`) não aprende (motivo 'saiu_antes'). Quem
 * não aprende fica com o fator de antes (`fatorNovo === fatorAntes`).
 * @param {{
 *   grupos: Array<{ id: unknown, fator?: unknown, diasPresente?: unknown, presenteNoFechamento?: boolean }>,
 *   relacao: unknown, diasConsumo: unknown, compartilhado?: boolean,
 *   diasPastoVazio?: unknown, leituraNaChegada?: boolean
 * }} p
 * @returns {Array<{ id: unknown, fatorAntes: number|null, fatorNovo: number|null, aprendeu: boolean,
 *   motivo: MotivoNaoAprende|'saiu_antes' }>}
 */
export const aprenderFatoresDoFechamento = ({
  grupos,
  relacao,
  diasConsumo,
  compartilhado = false,
  diasPastoVazio = 0,
  leituraNaChegada = false,
}) => {
  const decisao = podeAprender({ relacao, compartilhado, diasPastoVazio, leituraNaChegada });
  return (Array.isArray(grupos) ? grupos : []).map((g) => {
    const antes = num(g?.fator);
    const fatorAntes = antes === null ? null : arred(antes, 4);
    if (g?.presenteNoFechamento === false) {
      return { id: g?.id, fatorAntes, fatorNovo: fatorAntes, aprendeu: false, motivo: 'saiu_antes' };
    }
    if (!decisao.pode) {
      return { id: g?.id, fatorAntes, fatorNovo: fatorAntes, aprendeu: false, motivo: decisao.motivo };
    }
    const fatorNovo = aprenderFator({ fator: antes, relacao, diasPresente: g?.diasPresente, diasConsumo });
    return { id: g?.id, fatorAntes, fatorNovo, aprendeu: true, motivo: null };
  });
};

/**
 * Fator do grupo que RECEBE gado: média dos fatores ponderada pelas cabeças,
 * 4 casas. Destino sem cabeças → o fator de quem chega. A origem não muda.
 * @param {{ destino: { cabecas: unknown, fator?: unknown }, chegando: { cabecas: unknown, fator?: unknown } }} p
 * @returns {number}
 */
export const fatorNaTransferencia = ({ destino, chegando }) => {
  const cabDestino = naoNegativo(destino?.cabecas);
  const cabChegando = naoNegativo(chegando?.cabecas);
  const fDestino = fatorOuPadrao(destino?.fator);
  const fChegando = fatorOuPadrao(chegando?.fator);
  if (!(cabDestino > 0)) return arred(fChegando, 4);
  if (!(cabChegando > 0)) return arred(fDestino, 4);
  return arred((cabDestino * fDestino + cabChegando * fChegando) / (cabDestino + cabChegando), 4);
};

/**
 * Ritmo do cocho (kg/dia) = Σ(esperado kg/dia × fator do grupo), 4 casas.
 * @param {Array<{ esperadoKgDia: unknown, fator?: unknown }>} grupos
 * @returns {number}
 */
export const ritmoDoCocho = (grupos) => {
  let total = 0;
  for (const g of Array.isArray(grupos) ? grupos : []) {
    const kgDia = num(g?.esperadoKgDia);
    if (kgDia === null || kgDia <= 0) continue;
    total += kgDia * fatorOuPadrao(g?.fator);
  }
  return arred(total, 4);
};

/**
 * Origem da sugestão: algum grupo com fator já aprendido (gravado) → pelo
 * histórico dos grupos; senão, o esperado da formulação.
 * @param {Array<{ fatorAprendido?: boolean }>} grupos
 * @returns {OrigemSugestao}
 */
export const origemDaSugestao = (grupos) =>
  (Array.isArray(grupos) ? grupos : []).some((g) => g?.fatorAprendido === true)
    ? 'historico_dos_grupos'
    : 'esperado_da_formulacao';

/**
 * Margem da sugestão: 10% quando a sobra MEDIDA foi 0 (o cocho secou); senão 0.
 * Sobra não informada não é sobra 0: sem margem.
 * @param {{ sobraMedidaKg: unknown }} p
 * @returns {number}
 */
export const margemDaSugestao = ({ sobraMedidaKg }) => (num(sobraMedidaKg) === 0 ? MARGEM_SEM_SOBRA : 0);

/** @param {number} n @param {string} singular @param {string} plural */
const plural = (n, singular, plural) => `${n} ${n === 1 ? singular : plural}`;

/**
 * Sugestão de quanto colocar no cocho.
 * @param {{
 *   ritmoKgDia: unknown, dias: unknown, ficaKg?: unknown, sobraMedidaKg?: unknown,
 *   capacidadeKg?: unknown, pesoSacoKg?: unknown, ehHoje?: boolean, origem?: OrigemSugestao
 * }} p
 * @returns {{ motivo: 'sem_esperado'|'lancamento_atrasado' } | {
 *   motivo: null, origem: OrigemSugestao, margem: number, necessarioKg: number, aColocarKg: number,
 *   limiteKg: number|null, excedeCapacidade: boolean, sacos: number|null, sugeridoKg: number,
 *   volteEmDias: number|null, aviso: string|null }}
 */
export const sugestaoDeQuantidade = ({
  ritmoKgDia,
  dias,
  ficaKg = 0,
  sobraMedidaKg,
  capacidadeKg = null,
  pesoSacoKg = null,
  ehHoje = true,
  origem = 'esperado_da_formulacao',
}) => {
  const ritmo = num(ritmoKgDia);
  if (ritmo === null || !(ritmo > 0)) return { motivo: 'sem_esperado' };
  if (!ehHoje) return { motivo: 'lancamento_atrasado' };
  const nDias = naoNegativo(dias);
  const fica = naoNegativo(ficaKg);
  const margem = margemDaSugestao({ sobraMedidaKg });
  const necessario = ritmo * nDias * (1 + margem);
  const aColocar = Math.max(0, necessario - fica);
  const capacidade = num(capacidadeKg);
  const limite = capacidade === null || capacidade <= 0 ? null : Math.max(0, capacidade - fica);
  const excede = limite !== null && aColocar > limite + EPS;
  const saco = num(pesoSacoKg);
  const temSaco = saco !== null && saco > 0;
  let sacos = null;
  let sugerido;
  if (temSaco) {
    sacos = excede ? piso(/** @type {number} */ (limite) / saco) : teto(aColocar / saco);
    sugerido = sacos * saco;
  } else {
    sugerido = excede ? piso(/** @type {number} */ (limite)) : teto(aColocar);
  }
  const volteEmDias = excede ? daPara({ ritmoKgDia: ritmo, ficaKg: fica, quantidadeKg: sugerido, margem }) : null;
  return {
    motivo: null,
    origem,
    margem,
    necessarioKg: arred(necessario, 4),
    aColocarKg: arred(aColocar, 4),
    limiteKg: limite === null ? null : arred(limite, 4),
    excedeCapacidade: excede,
    sacos,
    sugeridoKg: arred(sugerido, 4),
    volteEmDias,
    aviso: excede
      ? t("livestock.oCochoNaoComportaVolteEm", "o cocho não comporta {{nDias}}: volte em {{volteEmDias}}", { nDias: plural(nDias, 'dia', 'dias'), volteEmDias: plural(/** @type {number} */ (volteEmDias), 'dia', 'dias') })
      : null,
  };
};

/**
 * Para quantos dias dá o que vai ficar no cocho: piso((fica + quantidade) ÷
 * (ritmo × (1 + margem))). Sem ritmo → null.
 * @param {{ ritmoKgDia: unknown, ficaKg?: unknown, quantidadeKg: unknown, margem?: unknown }} p
 * @returns {number|null}
 */
export const daPara = ({ ritmoKgDia, ficaKg = 0, quantidadeKg, margem = 0 }) => {
  const ritmo = num(ritmoKgDia);
  if (ritmo === null || !(ritmo > 0)) return null;
  const m = naoNegativo(margem);
  return piso((naoNegativo(ficaKg) + naoNegativo(quantidadeKg)) / (ritmo * (1 + m)));
};

/**
 * Dia de voltar ao cocho (AAAA-MM-DD). Dia inválido → "".
 * @param {string} dataAAAAMMDD
 * @param {number} dias
 * @returns {string}
 */
export const volteAte = (dataAAAAMMDD, dias) => somarDias(dataAAAAMMDD, Math.trunc(Number(dias)));
