/**
 * MAIKE-SITUACAO-CAPIM — a situação do capim que a fazenda marca (verde, mais ou menos ou seco), num módulo puro.
 *
 * Substitui o calendário do ano (D-PROD-470): cada região chove numa época, então quem diz se o capim está verde é a
 * fazenda. Cada marcação é uma estação do cadastro de Estações (`tipo` AGUAS, TRANSICAO ou SECA):
 *  - a marcação vale do dia em que começa até a próxima começar; a última é a situação de hoje;
 *  - dia de antes da primeira marcação (sem informação) usa a situação de hoje; dia futuro também (ninguém sabe a
 *    chuva que vem);
 *  - sem nenhuma marcação, não há situação: a capacidade estimada não sai.
 * O `data_fim` da estação é o dia até quando a fazenda confirmou a situação: passou de `DIAS_LEMBRETE_SITUACAO` dias
 * sem mudar nem confirmar, o app pergunta se continua igual.
 *
 * O crescimento de cada situação (kg MS/ha/dia) é o do cadastro da cultura: `crescimento_aguas` (verde),
 * `crescimento_transicao` (mais ou menos) e `crescimento_seca` (seco). A lista de referência já traz os números e a
 * fazenda edita.
 */
import { diasEntre, ehDiaValido, formatarDia, somarDias } from '@/lib/diaCivil';
import { t } from '@/lib/i18n';

/** As 3 situações, na ordem da tela. */
export const SITUACOES_CAPIM = Object.freeze(['AGUAS', 'TRANSICAO', 'SECA']);
/** @typedef {'AGUAS'|'TRANSICAO'|'SECA'} Situacao */
/** O nome que a fazenda vê. */
export const ROTULO_SITUACAO_CAPIM = Object.freeze({ get AGUAS() { return t("livestock.verde", "Verde"); }, get TRANSICAO() { return t("livestock.maisOuMenos", "Mais ou menos"); }, get SECA() { return t("livestock.seco", "Seco"); } });
/** A coluna da cultura com o crescimento de cada situação. */
export const COLUNA_DA_SITUACAO = Object.freeze({ AGUAS: 'crescimento_aguas', TRANSICAO: 'crescimento_transicao', SECA: 'crescimento_seca' });
/** Passou disso sem mudar nem confirmar, o app pergunta se a situação continua. */
export const DIAS_LEMBRETE_SITUACAO = 30;

/** @param {unknown} s @returns {s is Situacao} */
export const ehSituacao = (s) => typeof s === 'string' && SITUACOES_CAPIM.includes(s);

/** @param {unknown} v @returns {number|null} */
const numero = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

/**
 * @typedef {{ id: string|null, nome: string, situacao: Situacao, inicio: string, confirmadaAte: string }} Marcacao
 */

/**
 * As marcações da fazenda a partir das estações (ativas, com tipo e início válidos), do começo mais antigo ao mais novo.
 * @param {any[]} estacoes
 * @returns {Marcacao[]}
 */
export const marcacoesDasEstacoes = (estacoes) => {
  /** @type {Marcacao[]} */
  const lista = [];
  for (const e of Array.isArray(estacoes) ? estacoes : []) {
    if (!e || e.ativo === false || !ehSituacao(e.tipo)) continue;
    const inicio = String(e.data_inicio ?? '').slice(0, 10);
    if (!ehDiaValido(inicio)) continue;
    const fim = String(e.data_fim ?? '').slice(0, 10);
    lista.push({ id: e.id ?? null, nome: String(e.nome ?? ''), situacao: e.tipo, inicio, confirmadaAte: ehDiaValido(fim) && fim > inicio ? fim : inicio });
  }
  return lista.sort((a, b) => a.inicio.localeCompare(b.inicio) || a.confirmadaAte.localeCompare(b.confirmadaAte));
};

/**
 * A marcação que vale hoje: a última que já começou. Nenhuma → null.
 * @param {Marcacao[]} marcacoes @param {string} hoje
 * @returns {Marcacao|null}
 */
export const marcacaoAtual = (marcacoes, hoje) => {
  if (!ehDiaValido(hoje)) return null;
  let atual = null;
  for (const m of Array.isArray(marcacoes) ? marcacoes : []) if (m.inicio <= hoje) atual = m;
  return atual;
};

/**
 * A situação do capim num dia: a da marcação que valia nele; antes da primeira e no futuro, a de hoje; sem marcação,
 * null.
 * @param {Marcacao[]} marcacoes @param {string} dia @param {string} hoje
 * @returns {Situacao|null}
 */
export const situacaoNoDia = (marcacoes, dia, hoje) => {
  const atual = marcacaoAtual(marcacoes, hoje);
  if (!atual) return null;
  if (!ehDiaValido(dia) || dia >= hoje) return atual.situacao;
  let vale = null;
  for (const m of marcacoes) if (m.inicio <= dia) vale = m;
  return (vale ?? atual).situacao;
};

/**
 * O crescimento (kg MS/ha/dia) do capim numa situação, pelo cadastro da cultura; sem número, null.
 * @param {any} cultura @param {unknown} situacao
 * @returns {number|null}
 */
export const crescimentoDaSituacao = (cultura, situacao) => {
  if (!ehSituacao(situacao)) return null;
  const n = numero(cultura?.[COLUNA_DA_SITUACAO[situacao]]);
  return n !== null && n >= 0 ? n : null;
};

/** O cadastro da cultura tem algum dos 3 números? @param {any} cultura */
export const temNumerosDoCapim = (cultura) => SITUACOES_CAPIM.some((s) => crescimentoDaSituacao(cultura, s) !== null);

/** O maior dos 3 números (kg MS/ha/dia); sem nenhum, 0. @param {any} cultura */
export const picoDaCultura = (cultura) => Math.max(0, ...SITUACOES_CAPIM.map((s) => crescimentoDaSituacao(cultura, s) ?? 0));

/**
 * O crescimento do capim num dia (kg MS/ha/dia): o da situação daquele dia; sem situação ou sem o número, null.
 * @param {any} cultura @param {Marcacao[]} marcacoes @param {string} dia @param {string} hoje
 * @returns {number|null}
 */
export const crescimentoNoDia = (cultura, marcacoes, dia, hoje) => crescimentoDaSituacao(cultura, situacaoNoDia(marcacoes, dia, hoje));

/**
 * A época da calibração da régua num dia: seco usa as amostras da seca; verde e mais ou menos, as das águas. Sem
 * situação, null (vale qualquer amostra).
 * @param {Marcacao[]} marcacoes @param {string} dia @param {string} hoje
 * @returns {'AGUAS'|'SECA'|null}
 */
export const epocaDaCalibracao = (marcacoes, dia, hoje) => {
  const s = situacaoNoDia(marcacoes, dia, hoje);
  if (!s) return null;
  return s === 'SECA' ? 'SECA' : 'AGUAS';
};

/**
 * O que a tela mostra da situação de hoje e o lembrete: sem marcação, pede para marcar; passou de 30 dias desde a
 * última mudança ou confirmação, pergunta se continua.
 * @param {Marcacao[]} marcacoes @param {string} hoje
 * @returns {{ situacao: Situacao|null, rotulo: string|null, desde: string|null, confirmadaAte: string|null,
 *   marcacao: Marcacao|null, lembrar: boolean, dias: number|null }}
 */
export const resumoDaSituacao = (marcacoes, hoje) => {
  const atual = marcacaoAtual(marcacoes, hoje);
  if (!atual) return { situacao: null, rotulo: null, desde: null, confirmadaAte: null, marcacao: null, lembrar: true, dias: null };
  const ultima = atual.confirmadaAte > hoje ? hoje : atual.confirmadaAte;
  const dias = diasEntre(ultima, hoje);
  return {
    situacao: atual.situacao,
    rotulo: ROTULO_SITUACAO_CAPIM[atual.situacao],
    desde: atual.inicio,
    confirmadaAte: atual.confirmadaAte,
    marcacao: atual,
    lembrar: dias !== null && dias > DIAS_LEMBRETE_SITUACAO,
    dias,
  };
};

/**
 * @typedef {{ acao: 'ATUALIZAR', id: string, dados: Record<string, unknown> }
 *   | { acao: 'CRIAR', dados: Record<string, unknown> }} PassoDaMarcacao
 */

/** O dia de fim gravado na estação (AAAA-MM-DD), ou ''. @param {any[]} estacoes @param {unknown} id */
const fimDaEstacao = (estacoes, id) => {
  const e = (Array.isArray(estacoes) ? estacoes : []).find((x) => x && String(x.id) === String(id));
  const fim = String(e?.data_fim ?? '').slice(0, 10);
  return ehDiaValido(fim) ? fim : '';
};

/**
 * O nome da marcação no cadastro de Estações: "VERDE 08/12/2026"; com outro igual na fazenda, "VERDE 08/12/2026 (2)".
 * O servidor guarda o nome em MAIÚSCULAS e não aceita dois iguais.
 * @param {Situacao} situacao @param {string} hoje @param {any[]} estacoes @param {unknown} [ignorarId]
 */
export const nomeDaMarcacao = (situacao, hoje, estacoes, ignorarId = null) => {
  const base = `${ROTULO_SITUACAO_CAPIM[situacao].toUpperCase()} ${formatarDia(hoje)}`;
  const usados = new Set(
    (Array.isArray(estacoes) ? estacoes : [])
      .filter((e) => e && (ignorarId === null || String(e.id) !== String(ignorarId)))
      .map((e) => String(e.nome ?? '').trim().toUpperCase()),
  );
  if (!usados.has(base)) return base;
  for (let n = 2; ; n += 1) if (!usados.has(`${base} (${n})`)) return `${base} (${n})`;
};

/**
 * "Continua igual": a marcação de hoje fica confirmada até hoje (`data_fim` = hoje). Já confirmada até hoje (ou adiante),
 * ou sem marcação, nada a fazer.
 * @param {{ estacoes: any[], hoje: string }} p
 * @returns {PassoDaMarcacao[]}
 */
export const passosParaConfirmar = ({ estacoes, hoje }) => {
  if (!ehDiaValido(hoje)) return [];
  const atual = marcacaoAtual(marcacoesDasEstacoes(estacoes), hoje);
  if (!atual?.id || fimDaEstacao(estacoes, atual.id) >= hoje) return [];
  return [{ acao: 'ATUALIZAR', id: String(atual.id), dados: { data_fim: hoje } }];
};

/**
 * Marcar a situação do capim hoje, sobre as estações da fazenda (o servidor não aceita duas estações ativas no mesmo
 * dia):
 *  - a mesma situação de hoje: só confirma (`passosParaConfirmar`);
 *  - a marcação de hoje começou hoje: troca a situação (e o nome) dela;
 *  - senão, a marcação de hoje termina ontem (se ia até hoje ou adiante) e uma nova começa hoje (de hoje a hoje).
 * @param {{ estacoes: any[], situacao: unknown, hoje: string }} p
 * @returns {PassoDaMarcacao[]}
 */
export const passosParaMarcar = ({ estacoes, situacao, hoje }) => {
  if (!ehSituacao(situacao) || !ehDiaValido(hoje)) return [];
  const atual = marcacaoAtual(marcacoesDasEstacoes(estacoes), hoje);
  if (atual && atual.situacao === situacao) return passosParaConfirmar({ estacoes, hoje });
  if (atual?.id && atual.inicio === hoje) {
    /** @type {Record<string, unknown>} */
    const dados = { tipo: situacao, nome: nomeDaMarcacao(situacao, hoje, estacoes, atual.id) };
    if (fimDaEstacao(estacoes, atual.id) < hoje) dados.data_fim = hoje;
    return [{ acao: 'ATUALIZAR', id: String(atual.id), dados }];
  }
  /** @type {PassoDaMarcacao[]} */
  const passos = [];
  if (atual?.id && fimDaEstacao(estacoes, atual.id) >= hoje) {
    passos.push({ acao: 'ATUALIZAR', id: String(atual.id), dados: { data_fim: somarDias(hoje, -1) } });
  }
  passos.push({
    acao: 'CRIAR',
    dados: { nome: nomeDaMarcacao(situacao, hoje, estacoes), tipo: situacao, data_inicio: hoje, data_fim: hoje, ativo: true },
  });
  return passos;
};
