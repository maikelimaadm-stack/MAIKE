// @ts-check
/**
 * D-PROD-441 (fatia 5 da missão do cocho) — a LEITURA DE COCHO COMO AJUSTE, no SERVIDOR.
 *
 * Porte exato (mesma aritmética em Number, mesmos arredondamentos; só os imports mudam) de
 * `src/domain/suplementacao/leituraComoAjuste.js`: `passagensDosTrechos`, `esperadoNaLeitura`, `situacaoDoDesvio`,
 * `escoreDaLeitura`, `estruturaDaLeitura`, `avaliarLeitura`, `validarLeitura` e `leituraEhPontoMedido`. O serviço
 * da leitura confere o motivo do desvio pelo desvio GRAVADO; o nível e o reajuste usam `leituraEhPontoMedido`
 * para saber se a leitura é ponto medido. O teste de paridade do smoke compara este porte com as funções da tela.
 * O backend não importa nada de `src/`. Regras: ver o cabeçalho do módulo da tela. Puro: sem banco.
 */

import { TOLERANCIA_REAJUSTE } from '../suplementacaoEventos/reajustePorMedicao.js';
import { saldoEstimadoNoDia, ritmoNoDia } from '../suplementacaoEventos/saldoDoCocho.js';
import { COCHO_PRECISA } from '../suplementacaoEventos/camposSobraLancamento.js';

export const SITUACAO_LEITURA = Object.freeze({ DENTRO: 'DENTRO', MENOS: 'MENOS', MAIS: 'MAIS' });
/** Menos sal do que a conta (comeu mais rápido). */
export const MOTIVOS_MENOS = Object.freeze(['MAIS_ANIMAIS', 'PASTO_FRACO', 'PERDA', 'OUTRO']);
/** Mais sal do que a conta (comeu menos). */
export const MOTIVOS_MAIS = Object.freeze(['AGUA_LONGE', 'PASTO_BOM', 'COCHO_RUIM', 'GADO_SAIU', 'OUTRO']);
export const ROTULO_MOTIVO = Object.freeze({
  MAIS_ANIMAIS: 'Mais animais',
  PASTO_FRACO: 'Pasto fraco',
  PERDA: 'Chuva/perda',
  AGUA_LONGE: 'Água longe',
  PASTO_BOM: 'Pasto bom',
  COCHO_RUIM: 'Cocho sujo/molhado',
  GADO_SAIU: 'Gado saiu',
  OUTRO: 'Outro',
});

/** O limite do desvio em % (15). Arredondado para não herdar o erro de 0,15 × 100. */
const LIMITE_DESVIO = Number((TOLERANCIA_REAJUSTE * 100).toFixed(3));
const EPS = 1e-9;
const MS_DIA = 86400000;
const DIA = /^(\d{4})-(\d{2})-(\d{2})$/;

/** @param {unknown} v */
const num = (v) => {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'string' && !v.trim()) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};
/** @param {number} v @param {number} casas */
const arred = (v, casas) => Number(v.toFixed(casas));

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
 * Os trechos de ritmo gravados no evento aberto (`ritmo_trechos`: `{ de, ritmo_kg_dia }`) no formato de
 * passagens que `saldoEstimadoNoDia` aceita (um trecho = uma "passagem" de 1 cabeça com o ritmo dele, de
 * `de` até o próximo trecho). A conta dá o mesmo saldo de `saldoDoNivel` a partir do mesmo ponto.
 * @param {unknown} ritmoTrechos
 * @returns {Array<{ id: string, de: string, ate: string|null, cabecas: number, esperadoCabDiaKg: number, fator: number }>}
 */
export const passagensDosTrechos = (ritmoTrechos) => {
  const lidos = (Array.isArray(ritmoTrechos) ? ritmoTrechos : [])
    .map((tr) => {
      const t = msDoDia(tr?.de);
      const r = num(tr?.ritmo_kg_dia ?? tr?.ritmoKgDia);
      return t === null ? null : { t, ritmo: Math.max(0, r ?? 0) };
    })
    .filter((tr) => tr !== null)
    .sort((a, b) => /** @type {{t:number}} */ (a).t - /** @type {{t:number}} */ (b).t);
  return lidos.map((tr, i) => {
    const atual = /** @type {{ t: number, ritmo: number }} */ (tr);
    const prox = lidos[i + 1];
    return {
      id: `trecho-${i}`,
      de: diaDoMs(atual.t),
      ate: prox ? diaDoMs(prox.t) : null,
      cabecas: 1,
      esperadoCabDiaKg: atual.ritmo,
      fator: 1,
    };
  });
};

/**
 * Esperado no cocho no dia da leitura: máx(0, saldo do último ponto medido (ou a base) − Σ ritmo de
 * cada dia até `dia`), e o ritmo do cocho naquele dia. Sem base, dia inválido ou dia antes do início
 * do ciclo → nulos (não há conta).
 * @param {{ baseKg: unknown, inicio: string, pontoMedido?: { dia: string, kg: unknown }|null, passagens: unknown, dia: string }} p
 * @returns {{ esperadoKg: number|null, ritmoKgDia: number|null }}
 */
export const esperadoNaLeitura = ({ baseKg, inicio, pontoMedido = null, passagens, dia }) => {
  const base = num(baseKg);
  const t = msDoDia(dia);
  const ini = msDoDia(inicio);
  if (base === null || t === null || ini === null || t < ini) return { esperadoKg: null, ritmoKgDia: null };
  const { saldoKg } = saldoEstimadoNoDia({ baseKg: Math.max(0, base), pontoMedido, passagens, dia: diaDoMs(t) });
  return { esperadoKg: arred(saldoKg, 4), ritmoKgDia: arred(ritmoNoDia(passagens, diaDoMs(t)), 4) };
};

/**
 * Situação pelo desvio GRAVADO (%): |desvio| > 15 → MENOS (negativo) ou MAIS (positivo); senão (ou sem
 * desvio) DENTRO.
 * @param {unknown} desvioPercentual
 * @returns {'DENTRO'|'MENOS'|'MAIS'}
 */
export const situacaoDoDesvio = (desvioPercentual) => {
  const d = num(desvioPercentual);
  if (d === null || !(Math.abs(d) > LIMITE_DESVIO)) return SITUACAO_LEITURA.DENTRO;
  return d < 0 ? SITUACAO_LEITURA.MENOS : SITUACAO_LEITURA.MAIS;
};

/**
 * Os motivos que valem para a situação (DENTRO → nenhum).
 * @param {string} situacao
 * @returns {readonly string[]}
 */
const motivosDaSituacao = (situacao) => {
  if (situacao === SITUACAO_LEITURA.MENOS) return MOTIVOS_MENOS;
  if (situacao === SITUACAO_LEITURA.MAIS) return MOTIVOS_MAIS;
  return [];
};

/**
 * Escore da leitura, sem perguntar: VAZIO se dá para ≤ 1 dia (sem ritmo: sobra 0); senão CHEIO se
 * "mais sal"; senão ADEQUADO.
 * @param {{ daParaDias: number|null, situacao: string, sobraKg: unknown }} p
 * @returns {'VAZIO'|'ADEQUADO'|'CHEIO'}
 */
export const escoreDaLeitura = ({ daParaDias, situacao, sobraKg }) => {
  const dias = num(daParaDias);
  if (dias !== null) {
    if (dias <= 1) return 'VAZIO';
  } else {
    const sobra = num(sobraKg);
    if (sobra !== null && sobra <= 0) return 'VAZIO';
  }
  return situacao === SITUACAO_LEITURA.MAIS ? 'CHEIO' : 'ADEQUADO';
};

/**
 * Estrutura da leitura pelo que o cocho precisa: CONSERTAR → REPARO; senão BOA.
 * @param {unknown} cochoPrecisa
 * @returns {'REPARO'|'BOA'}
 */
export const estruturaDaLeitura = (cochoPrecisa) => (cochoPrecisa === 'CONSERTAR' ? 'REPARO' : 'BOA');

/**
 * A avaliação da leitura: diferença, tolerância, desvio, situação, motivos, dá para / volte até, escore
 * e se a leitura vira ponto medido. `baseKg` = BASE do ciclo aberto (fornecido + sobra que ficou).
 * Sem esperado ou sem base → DENTRO (não há com o que comparar).
 * @param {{ sobraKg: unknown, esperadoKg?: unknown, baseKg?: unknown, ritmoKgDia?: unknown, dia?: string|null }} p
 */
export const avaliarLeitura = ({ sobraKg, esperadoKg = null, baseKg = null, ritmoKgDia = null, dia = null }) => {
  const sobra = num(sobraKg);
  const esperado = num(esperadoKg);
  const base = num(baseKg);
  const temBase = base !== null && base > 0;
  const bruta = sobra !== null && esperado !== null ? Math.max(0, sobra) - Math.max(0, esperado) : null;
  const diferencaKg = bruta === null ? null : arred(bruta, 4);
  const toleranciaKg = temBase ? arred(/** @type {number} */ (base) * TOLERANCIA_REAJUSTE, 4) : null;
  const desvioPercentual = bruta !== null && temBase ? arred((bruta / /** @type {number} */ (base)) * 100, 3) : null;
  const situacao = situacaoDoDesvio(desvioPercentual);
  const ritmo = num(ritmoKgDia);
  const daParaDias = sobra !== null && ritmo !== null && ritmo > 0 ? Math.floor(Math.max(0, sobra) / ritmo + EPS) : null;
  const t = msDoDia(dia);
  const volteAte = daParaDias !== null && t !== null ? diaDoMs(t + daParaDias * MS_DIA) : null;
  return {
    diferencaKg,
    toleranciaKg,
    desvioPercentual,
    situacao,
    motivoObrigatorio: situacao !== SITUACAO_LEITURA.DENTRO,
    motivos: motivosDaSituacao(situacao),
    daParaDias,
    volteAte,
    escore: escoreDaLeitura({ daParaDias, situacao, sobraKg: sobra }),
    viraPontoMedido: situacao !== SITUACAO_LEITURA.DENTRO,
  };
};

/**
 * Recusas da leitura (mensagens simples, em pt-BR). `hoje` por parâmetro (AAAA-MM-DD). O motivo só é
 * conferido quando a leitura está fora da tolerância (dentro, ele não é pedido nem gravado pela tela).
 * @param {{ sobraKg: unknown, dia: unknown, hoje?: unknown, cochoPrecisa?: unknown, motivo?: unknown,
 *   avaliacao?: { motivoObrigatorio?: boolean, motivos?: readonly string[] }|null }} p
 * @returns {{ ok: true } | { ok: false, campo: string, mensagem: string }}
 */
export const validarLeitura = ({ sobraKg, dia, hoje = null, cochoPrecisa = null, motivo = null, avaliacao = null }) => {
  if (sobraKg === null || sobraKg === undefined || (typeof sobraKg === 'string' && !sobraKg.trim())) {
    return { ok: false, campo: 'sobra_estimada_kg', mensagem: 'Informe a sobra no cocho (kg).' };
  }
  const sobra = typeof sobraKg === 'number' || typeof sobraKg === 'string' ? num(sobraKg) : null;
  if (sobra === null || sobra < 0) {
    return { ok: false, campo: 'sobra_estimada_kg', mensagem: 'A sobra precisa ser um número maior ou igual a zero.' };
  }
  const t = typeof dia === 'string' && dia.length === 10 ? msDoDia(dia) : null;
  const h = typeof hoje === 'string' ? msDoDia(hoje) : null;
  if (t === null || (h !== null && t > h)) {
    return { ok: false, campo: 'data_leitura', mensagem: 'A data da leitura não pode ser futura.' };
  }
  if (cochoPrecisa !== null && cochoPrecisa !== undefined && cochoPrecisa !== '' && !COCHO_PRECISA.includes(/** @type {string} */ (cochoPrecisa))) {
    return { ok: false, campo: 'cocho_precisa', mensagem: 'Escolha o que o cocho precisa: Nada, Limpar ou Consertar.' };
  }
  if (avaliacao?.motivoObrigatorio) {
    if (motivo === null || motivo === undefined || motivo === '') {
      return { ok: false, campo: 'motivo_desvio', mensagem: 'Escolha o motivo da diferença.' };
    }
    if (!(avaliacao.motivos ?? []).includes(/** @type {string} */ (motivo))) {
      return { ok: false, campo: 'motivo_desvio', mensagem: 'Motivo não vale para esta diferença.' };
    }
  }
  return { ok: true };
};

/**
 * A leitura GRAVADA é ponto medido do nível? Sem sobra em kg → não; com desvio → |desvio| > 15; com
 * kg e sem desvio (leitura gravada antes da fatia 5) → sim (a regra da fatia 4).
 * @param {any} leitura
 * @returns {boolean}
 */
export const leituraEhPontoMedido = (leitura) => {
  if (num(leitura?.sobra_estimada_kg) === null) return false;
  const desvio = num(leitura?.desvio_percentual);
  if (desvio === null) return true;
  return situacaoDoDesvio(desvio) !== SITUACAO_LEITURA.DENTRO;
};
