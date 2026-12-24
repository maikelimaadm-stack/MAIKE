import { useCallback, useEffect, useRef } from "react";
import { t } from "@/lib/i18n";

const VEZES = 3;
export const MUDANDO = () => t("reports.mudandoNaTela", "Há lançamentos entrando agora, e estes números podem repetir ou faltar. Atualize daqui a pouco.");
/**
 * Alguém lançou entre uma página e outra: as contas são outras, e se lê tudo de novo em vez de juntar as duas (D-PROD-851). Depois de
 * algumas vezes, quem usa diz que está misturado e deixa a pessoa atualizar.
 * @param {any} consulta a consulta em páginas, cada uma com a `marca` das contas dela
 */
export function useSemMisturar({ data, refetch, isFetching }) {
  const vezes = useRef(0);
  const misturou = Boolean(data?.pages.some((/** @type {any} */ p) => p.marca !== data.pages[0].marca));
  useEffect(() => {
    if (!misturou) vezes.current = 0;
    else if (!isFetching && vezes.current < VEZES) { vezes.current += 1; void refetch(); }
  }, [misturou, isFetching, refetch, data]);
  const reler = useCallback(() => { vezes.current = 0; void refetch(); }, [refetch]);
  return { misturado: misturou && !isFetching && vezes.current >= VEZES, reler };
}
