import { useCallback, useEffect, useState } from "react";
import { notifyWarning } from "@/lib/maikeNotify";
import { t } from "@/lib/i18n";

/** @typedef {{ ate: number | null, fazer: () => void, tentou?: boolean, pronta?: boolean }} Espera
 *   `ate`: quantas linhas bastam; `null`, todas. `tentou`: já pediu uma página (um erro de antes não conta) */

/**
 * D-PROD-874 — na lista em páginas, exportar, imprimir, marcar todos e ir ao último registro valem para o conjunto inteiro:
 * traz do servidor o que falta e só então faz o que a pessoa pediu. Com tudo carregado, faz na hora.
 *
 * @param {{ lista: { items: object[], hasMore: boolean, isFetching: boolean, isError: boolean, loadMore: () => void, carregarTodas: () => void } }} p
 */
export function useCarregarOResto({ lista }) {
  const [espera, setEspera] = useState(/** @type {Espera | null} */ (null));
  const { items, hasMore, isFetching, isError, loadMore, carregarTodas } = lista;
  const falta = (/** @type {number | null} */ ate) => hasMore && (ate === null || items.length < ate);

  useEffect(() => {
    if (!espera) return;
    if (espera.tentou && isError && !isFetching) {
      setEspera(null);
      notifyWarning(t("common.atencao", "Atenção"), t("common.naoFoiPossivelCarregarOsRegistros", "Não foi possível carregar os registros. Verifique sua conexão e tente novamente."));
      return;
    }
    if (isFetching) return;
    if (falta(espera.ate)) {
      if (!espera.tentou) setEspera({ ...espera, tentou: true });
      if (espera.ate === null) carregarTodas();
      else loadMore();
      return;
    }
    // Um desenho a mais: a grade ainda vai publicar a ordem com as linhas que acabaram de chegar.
    if (!espera.pronta) {
      setEspera({ ...espera, pronta: true });
      return;
    }
    setEspera(null);
    espera.fazer();
  });

  const pedir = (/** @type {number | null} */ ate, /** @type {() => void} */ fazer) => {
    if (falta(ate)) setEspera({ ate, fazer });
    else fazer();
  };
  return {
    comTodas: useCallback((/** @type {() => void} */ fazer) => pedir(null, fazer), [hasMore, items.length]),
    comLinhas: useCallback((/** @type {number} */ ate, /** @type {() => void} */ fazer) => pedir(ate, fazer), [hasMore, items.length]),
  };
}
