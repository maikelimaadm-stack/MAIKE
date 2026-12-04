/**
 * D-PROD-438 (fatia 2 da missão do cocho) — as contas do FATOR DO GRUPO, no SERVIDOR.
 *
 * Porte exato (mesma aritmética em Number, mesmos arredondamentos) da parte de aprendizado de
 * `src/domain/suplementacao/contasDoCocho.js`: as constantes, `diasDeConsumo`, `limitarRelacao`, `alfaDoGrupo`,
 * `aprenderFator`, `podeAprender`, `aprenderFatoresDoFechamento` e `fatorNaTransferencia`. A tela mostra as contas
 * na hora; o servidor grava o fator aprendido no fechamento do ciclo. O teste do smoke
 * `tests/smoke/contasDoCochoParidade.test.js` compara este porte com as funções da tela. O backend não importa
 * nada de `src/`.
 *
 * Regras (ver o cabeçalho do módulo da tela):
 *  - dias de consumo = dias do período − vazio − sem grupo, no mínimo 1;
 *  - a relação que ensina o fator é limitada a [0,50; 1,50] (6 casas);
 *  - fator novo = fator + α × (relação limitada − fator), α = 0,50 × (dias presente ÷ dias de consumo), 4 casas;
 *    fator inválido = 1;
 *  - não aprende: sem esperado, cocho compartilhado sem relação, pasto vazio > 3 dias sem leitura na chegada,
 *    grupo que saiu antes do fechamento;
 *  - transferência: quem recebe fica com a média dos fatores ponderada pelas cabeças; a origem mantém o seu.
 * Puro: sem banco.
 */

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
  historico_dos_grupos: 'pelo histórico dos grupos',
  esperado_da_formulacao: 'esperado da formulação',
});

/** @typedef {null|'sem_esperado'|'compartilhado_sem_relacao'|'pasto_vazio'} MotivoNaoAprende */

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
/** @param {unknown} fator Fator válido (> 0), senão o padrão. */
const fatorOuPadrao = (fator) => {
  const f = num(fator);
  return f !== null && f > 0 ? f : FATOR_PADRAO;
};

/**
 * Porte de `diasDeConsumo`.
 * @param {{ diasPeriodo: unknown, vazioDias?: unknown, diasSemGrupo?: unknown }} p
 * @returns {number}
 */
export const diasDeConsumo = ({ diasPeriodo, vazioDias = 0, diasSemGrupo = 0 }) => {
  const dias = naoNegativo(diasPeriodo) - naoNegativo(vazioDias) - naoNegativo(diasSemGrupo);
  return Math.max(1, Math.round(dias));
};

/**
 * Porte de `limitarRelacao`.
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
 * Porte de `alfaDoGrupo`.
 * @param {{ diasPresente?: unknown, diasConsumo: unknown }} p
 * @returns {number}
 */
export const alfaDoGrupo = ({ diasPresente, diasConsumo }) => {
  const consumo = num(diasConsumo);
  if (consumo === null || consumo <= 0) return 0;
  return ALFA_BASE * (presenteNoCiclo(diasPresente, consumo) / consumo);
};

/**
 * Porte de `aprenderFator`.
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
 * Porte de `podeAprender`.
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
 * Porte de `aprenderFatoresDoFechamento`.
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
 * Porte de `fatorNaTransferencia`.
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
