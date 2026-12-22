// @ts-check
/**
 * A LEITURA DE COCHO COMO AJUSTE — D-PROD-441 (fatia 5 da missão do cocho). Funções PURAS: sem
 * React, sem rede, sem storage e sem `new Date()` sem argumento (o "hoje" vem por parâmetro). O
 * servidor tem um porte exato em `backend/src/modules/leiturasCocho/leituraComoAjuste.js` (só os
 * imports mudam); o teste de paridade do smoke compara as duas versões. Números em kg; dias
 * 'AAAA-MM-DD'.
 *
 * Na leitura o peão diz só COMO ESTÁ A SOBRA (kg) e O QUE O COCHO PRECISA; o resto é conta:
 *  1. ESPERADO HOJE = máx(0, saldo do último ponto medido (ou a base do ciclo) − Σ ritmo de cada
 *     dia até a leitura). Usa `saldoEstimadoNoDia` (saldoDoCocho.js), sem duplicar a conta
 *     (`esperadoNaLeitura`).
 *  2. DIFERENÇA = sobra − esperado; TOLERÂNCIA = 15% da BASE do ciclo aberto (a mesma do reajuste por
 *     medição, `TOLERANCIA_REAJUSTE`); DESVIO = diferença ÷ base × 100, arredondado a 3 casas (a
 *     coluna é Decimal(9,3)). FORA ⇔ |desvio| > 15: o valor GRAVADO decide, para a tela e o servidor
 *     nunca discordarem (`situacaoDoDesvio`).
 *  3. DENTRO → salva direto; o nível continua pela conta. MENOS (comeu mais rápido) ou MAIS (comeu
 *     menos) → motivo obrigatório, da lista do lado certo; a sobra vira o novo PONTO MEDIDO do nível
 *     (`avaliarLeitura`, `leituraEhPontoMedido`).
 *  4. DÁ PARA = piso(sobra ÷ ritmo/dia); VOLTE ATÉ = dia + dá para.
 *  5. ESCORE sem perguntar: VAZIO quando dá para ≤ 1 dia (sem ritmo: sobra 0); CHEIO quando "mais
 *     sal"; ADEQUADO nos outros casos (`escoreDaLeitura`) — o farol do cocho segue igual.
 *     ESTRUTURA pelo que o cocho precisa: CONSERTAR → REPARO; senão BOA (`estruturaDaLeitura`).
 *
 * Arredondamentos: kg em 4 casas; desvio em 3 casas.
 */

import { TOLERANCIA_REAJUSTE } from './reajustePorMedicao.js';
import { saldoEstimadoNoDia, ritmoNoDia } from './saldoDoCocho.js';
import { COCHO_PRECISA } from './lancamentoDoisPassos.js';
import { t } from '@/lib/i18n';

export const SITUACAO_LEITURA = Object.freeze({ DENTRO: 'DENTRO', MENOS: 'MENOS', MAIS: 'MAIS' });
/** Menos sal do que a conta (comeu mais rápido). */
export const MOTIVOS_MENOS = Object.freeze(['MAIS_ANIMAIS', 'PASTO_FRACO', 'PERDA', 'OUTRO']);
/** Mais sal do que a conta (comeu menos). */
export const MOTIVOS_MAIS = Object.freeze(['AGUA_LONGE', 'PASTO_BOM', 'COCHO_RUIM', 'GADO_SAIU', 'OUTRO']);
export const ROTULO_MOTIVO = Object.freeze({
  get MAIS_ANIMAIS() { return t("livestock.maisAnimais", "Mais animais"); },
  get PASTO_FRACO() { return t("livestock.pastoFraco", "Pasto fraco"); },
  get PERDA() { return t("livestock.chuvaPerda", "Chuva/perda"); },
  get AGUA_LONGE() { return t("livestock.aguaLonge", "Água longe"); },
  get PASTO_BOM() { return t("livestock.pastoBom", "Pasto bom"); },
  get COCHO_RUIM() { return t("livestock.cochoSujoMolhado", "Cocho sujo/molhado"); },
  get GADO_SAIU() { return t("livestock.gadoSaiu", "Gado saiu"); },
  get OUTRO() { return t("livestock.outro", "Outro"); },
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
    return { ok: false, campo: 'sobra_estimada_kg', mensagem: t("livestock.informeASobraNoCochoKg", "Informe a sobra no cocho (kg).") };
  }
  const sobra = typeof sobraKg === 'number' || typeof sobraKg === 'string' ? num(sobraKg) : null;
  if (sobra === null || sobra < 0) {
    return { ok: false, campo: 'sobra_estimada_kg', mensagem: t("livestock.aSobraPrecisaSerUmNumeroMaior", "A sobra precisa ser um número maior ou igual a zero.") };
  }
  const tt = typeof dia === 'string' && dia.length === 10 ? msDoDia(dia) : null;
  const h = typeof hoje === 'string' ? msDoDia(hoje) : null;
  if (tt === null || (h !== null && tt > h)) {
    return { ok: false, campo: 'data_leitura', mensagem: t("livestock.aDataDaLeituraNaoPodeSer", "A data da leitura não pode ser futura.") };
  }
  if (cochoPrecisa !== null && cochoPrecisa !== undefined && cochoPrecisa !== '' && !COCHO_PRECISA.includes(/** @type {string} */ (cochoPrecisa))) {
    return { ok: false, campo: 'cocho_precisa', mensagem: t("livestock.escolhaOQueOCochoPrecisaNada", "Escolha o que o cocho precisa: Nada, Limpar ou Consertar.") };
  }
  if (avaliacao?.motivoObrigatorio) {
    if (motivo === null || motivo === undefined || motivo === '') {
      return { ok: false, campo: 'motivo_desvio', mensagem: t("livestock.escolhaOMotivoDaDiferenca", "Escolha o motivo da diferença.") };
    }
    if (!(avaliacao.motivos ?? []).includes(/** @type {string} */ (motivo))) {
      return { ok: false, campo: 'motivo_desvio', mensagem: t("livestock.motivoNaoValeParaEstaDiferenca", "Motivo não vale para esta diferença.") };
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
