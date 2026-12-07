import { getMapaCachedData, refreshMapaCacheEntry } from "@/services/mapaCacheService";
import { mapaPrecisaBuscarNoServidor } from "@/components/mapa/invalidarCachesMapa";

/**
 * A leitura de uma chave do cache do mapa (`["mapa-cache", chave, empresa, ...]`), a MESMA no Mapa Geral e nas telas
 * que dividem a chave com ele (Detalhes do pasto, painel de Forragem). D-PROD-458: o React Query guarda UMA função de
 * leitura por chave (a do último que a registrou); com duas funções diferentes na mesma chave, a do painel tomava o
 * lugar da do mapa e a leitura forçada depois de um cadastro se perdia. Por isso a função é uma só.
 *
 * - Primeira leitura depois de um cadastro/exclusão que afeta a chave (`mapaPrecisaBuscarNoServidor`): vai ao
 *   servidor com `force` (o IndexedDB ainda tem a cópia de antes). Sem nada em memória, mostra antes a cópia local e
 *   aplica a resposta quando chegar (em rede lenta o mapa não fica vazio esperando o servidor).
 * - Com rede: a cópia do aparelho primeiro e o servidor em segundo plano; sem cópia, o servidor.
 * - Sem rede: a cópia do aparelho.
 *
 * @param {{ queryClient: import('@tanstack/react-query').QueryClient, chave: string, empresaId: string|null, queryKey: readonly unknown[] }} p
 * @returns {Promise<any[]>}
 */
export async function lerChaveDoMapa({ queryClient, chave, empresaId, queryKey }) {
  const online = typeof navigator !== "undefined" && navigator.onLine;
  if (online && mapaPrecisaBuscarNoServidor(chave)) {
    if (queryClient.getQueryData(queryKey) === undefined) {
      const local = await getMapaCachedData(chave, empresaId);
      if (local?.length) {
        refreshMapaCacheEntry(chave, empresaId, { force: true })
          .then((fresh) => {
            queryClient.setQueryData(queryKey, fresh || []);
          })
          .catch(() => {});
        return local;
      }
    }
    return (await refreshMapaCacheEntry(chave, empresaId, { force: true })) || [];
  }
  const cached = await getMapaCachedData(chave, empresaId);
  if (online) {
    if (cached?.length) {
      refreshMapaCacheEntry(chave, empresaId)
        .then((fresh) => {
          queryClient.setQueryData(queryKey, fresh || []);
        })
        .catch(() => {});
      return cached;
    }
    return (await refreshMapaCacheEntry(chave, empresaId)) || [];
  }
  return cached || [];
}

export default lerChaveDoMapa;
