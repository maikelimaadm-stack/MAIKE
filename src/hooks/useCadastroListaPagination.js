import { useCallback, useEffect, useState } from "react";
import {
  CADASTRO_B1_DEFAULT_PAGE_SIZE,
  CADASTRO_B1_PAGE_SIZES,
} from "@/components/cadastro/base1/cadastroBase1List";
import { useCelular } from "@/components/common/MobileSheet";

/** No celular a lista carrega 200 por vez ao chegar perto do fim (sem "Carregar mais"). */
const TAMANHO_CELULAR = 200;

/**
 * Paginação incremental no cliente (paridade rodapé Base1 — “Carregar mais”).
 *
 * A preferência de itens por página (`${storageKey}_pageSize`) é a do computador e nunca muda
 * pelo celular. No celular, o tamanho efetivo é 200 quando a preferência é menor (300/400/500
 * continuam como estão). Só `setPageSize` grava no localStorage.
 *
 * @param {string} storageKey prefixo localStorage (mesmo da grade)
 * @param {unknown} resetToken muda quando busca/filtros resetam (ex.: resetFiltersKey + appliedSearch)
 */
export function useCadastroListaPagination(storageKey, resetToken) {
  const celular = useCelular();

  // Preferência guardada (computador). Fica separada do tamanho efetivo para voltar ao computador intacta.
  const [preferencia, setPreferenciaState] = useState(() => {
    try {
      const raw = localStorage.getItem(`${storageKey}_pageSize`);
      const n = Number(raw);
      return CADASTRO_B1_PAGE_SIZES.includes(n) ? n : CADASTRO_B1_DEFAULT_PAGE_SIZE;
    } catch {
      return CADASTRO_B1_DEFAULT_PAGE_SIZE;
    }
  });

  // Tamanho que vale agora: no celular, pelo menos 200; no computador, a preferência.
  const pageSize = celular && preferencia < TAMANHO_CELULAR ? TAMANHO_CELULAR : preferencia;

  const [displayLimit, setDisplayLimit] = useState(pageSize);

  // Troca de busca/filtro, de preferência ou de largura (celular ↔ computador) recomeça no tamanho efetivo.
  useEffect(() => {
    setDisplayLimit(pageSize);
  }, [resetToken, pageSize]);

  const setPageSize = useCallback(
    (n) => {
      const size = CADASTRO_B1_PAGE_SIZES.includes(n) ? n : CADASTRO_B1_DEFAULT_PAGE_SIZE;
      setPreferenciaState(size);
      try {
        localStorage.setItem(`${storageKey}_pageSize`, String(size));
      } catch {
        /* sem storage */
      }
      setDisplayLimit(celular && size < TAMANHO_CELULAR ? TAMANHO_CELULAR : size);
    },
    [storageKey, celular],
  );

  const loadMore = useCallback(() => {
    setDisplayLimit((c) => c + pageSize);
  }, [pageSize]);

  return { pageSize, setPageSize, displayLimit, loadMore };
}
