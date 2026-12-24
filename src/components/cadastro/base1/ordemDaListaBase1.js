import React from "react";

/**
 * O que a grade está mostrando (ordenação e filtros da tela) — D-PROD-164.
 * A grade publica as linhas na ordem da tela; o controlador usa isso para ‹ › do registro ("3/12" é a 3ª linha que a
 * pessoa vê, não a 3ª do servidor), exportar, imprimir e a contagem do rodapé.
 *
 * @typedef {{ filtrada: boolean, mexida: boolean }} EstadoDaGrade
 *   `filtrada`: a grade esconde linhas (ou tem filtro ligado): só as publicadas contam.
 *   `mexida`: a pessoa ligou um filtro ou trocou a ordem: a conta precisa da lista inteira, não só da 1ª página.
 * @typedef {(linhas: object[], estado?: EstadoDaGrade) => void} DefinirOrdemDaLista
 * @type {React.Context<DefinirOrdemDaLista | null>}
 */
export const OrdemDaListaContext = React.createContext(/** @type {DefinirOrdemDaLista | null} */ (null));

/**
 * Filtros e ordem da grade enquanto a tela está aberta: abrir um registro desmonta a grade, e ao voltar ela retoma
 * daqui. Um objeto por tela, com uma entrada por `storageKey`.
 *
 * @type {React.Context<React.MutableRefObject<Record<string, any>> | null>}
 */
export const MemoriaDaGradeContext = React.createContext(/** @type {React.MutableRefObject<Record<string, any>> | null} */ (null));

/**
 * D-PROD-874: a lista em páginas que vale pelo conjunto inteiro. "Selecionar todos" da grade traz antes o que falta.
 * @type {React.Context<((fazer: () => void) => void) | null>}
 */
export const ConjuntoInteiroContext = React.createContext(/** @type {((fazer: () => void) => void) | null} */ (null));

/**
 * Linhas na ordem que a grade mostra. Usa as linhas frescas (a lista pode ter sido recarregada).
 * Sem filtro na grade, o que não estava nela vai para o fim. Com filtro (`filtrada`), só entra o que ela mostra e, no
 * fim, o registro aberto que o filtro não pega (acabou de ser criado, por exemplo). Sem ordem conhecida, devolve
 * `linhas` como estão.
 * @template T
 * @param {object[] | null} ordem linhas na ordem da grade (podem ser objetos antigos)
 * @param {T[]} linhas linhas atuais
 * @param {(linha: any) => string | number} idDe
 * @param {{ filtrada?: boolean, idAberto?: string | number | null }} [opcoes]
 * @returns {T[]}
 */
export function naOrdemDaLista(ordem, linhas, idDe, { filtrada = false, idAberto = null } = {}) {
  if (!ordem || (!ordem.length && !filtrada)) return linhas;
  const porId = new Map(linhas.map((l) => [String(idDe(l)), l]));
  const vistos = new Set();
  /** @type {T[]} */
  const saida = [];
  for (const l of ordem) {
    const id = String(idDe(l));
    const fresca = porId.get(id);
    if (fresca && !vistos.has(id)) {
      saida.push(fresca);
      vistos.add(id);
    }
  }
  if (ordem.length && !saida.length) return linhas;
  for (const l of linhas) {
    const id = String(idDe(l));
    if (!vistos.has(id) && (!filtrada || (idAberto != null && id === String(idAberto)))) saida.push(l);
  }
  return saida;
}

/** Sem busca nem sugestão escolhida, toda linha entra. A mesma função sempre: a grade não refaz a conta (D-PROD-701). */
export const todasCasam = () => true;
