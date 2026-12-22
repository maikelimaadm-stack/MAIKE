import { useCallback, useEffect, useMemo, useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import {
  CADASTRO_B1_MAX_JANELA,
  LIMITE_MAXIMO,
  normalizarLimiteCliente,
} from "@/lib/cadastroListaScale";
import { getOfflineSyncEventName } from "@/lib/offline/offlineEntityRuntime";
import {
  aplicarPendenciasNaListaBase1,
  carregarPendenciasDaEntidade,
} from "@/lib/offline/pendenciasListaBase1";

/**
 * Motor Base1 — listagem infinita por keyset (D-PROD-55).
 *
 * Entidade-agnóstico: a tela passa `queryKey` + `fetchPage`. Mudanças aqui
 * valem para todo cadastro que consumir o motor (Marcas, Produtos, …).
 *
 * @template T
 * @param {{
 *   queryKey: unknown[],
 *   enabled?: boolean,
 *   pageSize?: number,
 *   maxJanela?: number,
 *   fetchPage: (args: { limit: number, cursor: string|null }) => Promise<{
 *     items: T[],
 *     next_cursor: string|null,
 *     has_more: boolean,
 *     total: number,
 *     limit: number,
 *   }>,
 *   offlineEntity?: string|null,
 *   offlineEmpresaId?: string|null,
 *   offlineFilterItem?: ((item: any) => boolean)|null,
 * }} opts
 *   `offlineEntity`: nome da entidade na fila offline; sem ele, a lista não lê a fila.
 *   `offlineFilterItem`: busca local aplicada às linhas criadas offline.
 */
export function useCadastroInfiniteList({
  queryKey,
  enabled = true,
  pageSize,
  maxJanela = CADASTRO_B1_MAX_JANELA,
  fetchPage,
  offlineEntity = null,
  offlineEmpresaId = null,
  offlineFilterItem = null,
}) {
  const limit = normalizarLimiteCliente(pageSize, { maximo: LIMITE_MAXIMO });
  const key = useMemo(() => [...queryKey, limit], [queryKey, limit]);

  const query = useInfiniteQuery({
    queryKey: key,
    enabled,
    initialPageParam: /** @type {string|null} */ (null),
    queryFn: ({ pageParam }) => fetchPage({ limit, cursor: pageParam }),
    getNextPageParam: (last) => (last.has_more ? last.next_cursor : undefined),
  });

  // Sobreposição offline só vale com a lista habilitada: sem empresa escolhida a lista
  // fica desligada, e as pendências de outras empresas não podem aparecer nela.
  const offlineAtivo = Boolean(offlineEntity) && enabled;
  const dataUpdatedAt = query.dataUpdatedAt;

  const [pendencias, setPendencias] = useState(/** @type {any[]} */ ([]));
  useEffect(() => {
    if (!offlineAtivo) return undefined;
    let cancelled = false;
    const recarregar = () => {
      void carregarPendenciasDaEntidade().then((lista) => {
        if (!cancelled) {
          setPendencias((atual) => (atual.length === 0 && lista.length === 0 ? atual : lista));
        }
      });
    };
    recarregar();
    if (typeof window === "undefined") return undefined;
    const evento = getOfflineSyncEventName();
    window.addEventListener(evento, recarregar);
    window.addEventListener("online", recarregar);
    return () => {
      cancelled = true;
      window.removeEventListener(evento, recarregar);
      window.removeEventListener("online", recarregar);
    };
  }, [offlineAtivo, offlineEntity, offlineEmpresaId, dataUpdatedAt]);

  const flat = useMemo(
    () => (query.data?.pages ?? []).flatMap((p) => p.items ?? []),
    [query.data],
  );

  const overlay = useMemo(
    () =>
      offlineAtivo
        ? aplicarPendenciasNaListaBase1(flat, pendencias, {
            entidade: offlineEntity,
            empresaId: offlineEmpresaId,
            filterItem: offlineFilterItem ?? undefined,
          })
        : { items: flat, deltaTotal: 0, alterado: false },
    [offlineAtivo, flat, pendencias, offlineEntity, offlineEmpresaId, offlineFilterItem],
  );

  const items = useMemo(() => {
    const todos = overlay.items;
    if (todos.length <= maxJanela) return todos;
    return todos.slice(0, maxJanela);
  }, [overlay.items, maxJanela]);

  const rawTotal = query.data?.pages?.[0]?.total;
  // Sem total do servidor não há o que ajustar; com ele, soma o efeito das pendências.
  const total =
    offlineAtivo && rawTotal != null
      ? Math.max(0, rawTotal + overlay.deltaTotal)
      : (rawTotal ?? 0);
  const serverHasMore = Boolean(query.hasNextPage);
  const janelaCheia = items.length >= maxJanela;
  const hasMore = serverHasMore && !janelaCheia;

  const loadMore = useCallback(() => {
    if (!hasMore || query.isFetchingNextPage) return;
    void query.fetchNextPage();
  }, [hasMore, query]);

  return {
    items,
    total,
    limit,
    isLoading: query.isLoading,
    /** Nada chegou ainda, nem começou: a lista desligada (permissão ou fazenda a caminho) também conta. */
    isPending: query.isPending,
    isFetching: query.isFetching,
    isError: query.isError,
    error: query.error,
    isFetchingNextPage: query.isFetchingNextPage,
    hasMore,
    serverHasMore,
    janelaCheia,
    loadMore,
    refetch: query.refetch,
    queryKey: key,
    /** Primeira página como veio do serviço (campos extras da tela, ex.: totais do servidor). */
    primeiraPagina: query.data?.pages?.[0] ?? null,
  };
}
