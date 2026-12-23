import { useCallback, useMemo, useState } from "react";
import { naOrdemDaLista } from "@/components/cadastro/base1/ordemDaListaBase1";

/** @typedef {{ linhas: object[] | null, filtrada: boolean, mexida: boolean }} VistaDaGrade */

/** @type {VistaDaGrade} */
const SEM_GRADE = { linhas: null, filtrada: false, mexida: false };

/**
 * O que a grade mostra (publicado por `OrdemDaListaContext`, D-PROD-164), para os dois controladores do motor: ‹ › do
 * registro, exportar, imprimir e a contagem do rodapé usam as mesmas linhas. Sem grade do motor, vale a ordem dos dados.
 *
 * @template T
 * @param {{ linhas: T[], getRowId: (linha: T) => string, idAberto?: string | null }} p
 */
export function useOrdemDaLista({ linhas, getRowId, idAberto = null }) {
  const [vista, setVista] = useState(SEM_GRADE);
  const definirOrdemDaLista = useCallback(
    /** @type {import("@/components/cadastro/base1/ordemDaListaBase1").DefinirOrdemDaLista} */
    (novas, { filtrada, mexida } = { filtrada: false, mexida: false }) => {
      setVista((atual) =>
        atual.linhas &&
        atual.filtrada === filtrada &&
        atual.mexida === mexida &&
        atual.linhas.length === novas.length &&
        atual.linhas.every((l, i) => l === novas[i])
          ? atual
          : { linhas: novas, filtrada, mexida },
      );
    },
    [],
  );

  const recordNavRows = useMemo(
    () => naOrdemDaLista(vista.linhas, linhas, getRowId, { filtrada: vista.filtrada, idAberto }),
    [vista, linhas, getRowId, idAberto],
  );

  /** Linhas do arquivo exportado: com filtro na grade, só as da tela; sem filtro, `todas` na ordem dos dados. */
  const paraExportar = useCallback(
    (/** @type {T[]} */ todas) => (vista.filtrada ? naOrdemDaLista(vista.linhas, todas, getRowId, { filtrada: true }) : todas),
    [vista, getRowId],
  );

  return {
    definirOrdemDaLista,
    recordNavRows,
    paraExportar,
    /** Quantas linhas o filtro da grade deixou; `null` sem filtro. */
    filtradasNaGrade: vista.filtrada && vista.linhas ? vista.linhas.length : null,
    /** A pessoa ligou um filtro ou trocou a ordem na grade. */
    gradeMexida: vista.mexida,
  };
}
