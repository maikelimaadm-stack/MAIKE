import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getMapaCachedData, refreshMapaCacheEntry } from "@/services/mapaCacheService";
import { listEmpresas } from "@/services/empresaService";
import { useDiaCivil } from "@/hooks/useDiaCivil";
import { regraDeUa } from "@/domain/pastagem/unidadeAnimal";
import { planoDoPasto } from "@/domain/pastagem/planejamentoPastejo";

/**
 * Uma capacidade do cache do mapa (cache local primeiro, servidor quando há rede), na mesma chave do painel de
 * forragem (`["mapa-cache", chave, empresa, "default"]`), para as telas dividirem a leitura.
 * @param {string} chave @param {string|null} empresaId @param {boolean} ligado
 */
function useCacheDoMapa(chave, empresaId, ligado) {
  const queryClient = useQueryClient();
  const queryKey = ["mapa-cache", chave, empresaId, "default"];
  return useQuery({
    queryKey,
    queryFn: async () => {
      const cached = await getMapaCachedData(chave, empresaId);
      if (typeof navigator !== "undefined" && navigator.onLine) {
        if (cached?.length) {
          refreshMapaCacheEntry(chave, empresaId)
            .then((fresh) => {
              if (fresh?.length) queryClient.setQueryData(queryKey, fresh);
            })
            .catch(() => {});
          return cached;
        }
        return (await refreshMapaCacheEntry(chave, empresaId)) || [];
      }
      return cached || [];
    },
    enabled: Boolean(empresaId) && ligado,
    staleTime: 60 * 1000,
  });
}

/**
 * MAIKE-UA-FORRAGEM — plano de pastejo do pasto (massa de hoje, sobra alvo, crescimento, UA/ha, dias de pastejo e
 * saída prevista), o mesmo no painel de Forragem e no Detalhes do Lote. O que a tela já tem vem por parâmetro; o
 * resto sai do cache do mapa.
 * @param {{
 *   area: any,
 *   cultura?: any,
 *   lotesDaArea?: any[] | null,
 *   categoriasManejo?: any[] | null,
 *   hoje?: string | null,
 * }} p
 */
export function usePlanoDoPasto({ area, cultura = null, lotesDaArea = null, categoriasManejo = null, hoje = null }) {
  const empresaId = area?.empresa_id ?? null;
  const temArea = Boolean(area?.id);

  const { data: empresas = [] } = useQuery({
    queryKey: ["empresas"],
    queryFn: () => listEmpresas(),
    enabled: Boolean(empresaId),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
  const empresa = useMemo(
    () => (Array.isArray(empresas) ? empresas : []).find((e) => String(e?.id) === String(empresaId)) ?? null,
    [empresas, empresaId],
  );
  const fuso = typeof empresa?.fuso_horario === "string" && empresa.fuso_horario ? empresa.fuso_horario : null;
  const hojeDaFazenda = useDiaCivil(fuso);
  const dia = hoje || hojeDaFazenda;

  const { data: medicoes = [] } = useCacheDoMapa("medicoesForragem", empresaId, temArea);
  const { data: lotesDoCache = [] } = useCacheDoMapa("lotes", empresaId, temArea && !Array.isArray(lotesDaArea));
  const { data: categoriasDoCache = [] } = useCacheDoMapa(
    "categoriasManejo",
    empresaId,
    temArea && !Array.isArray(categoriasManejo),
  );

  const lotes = useMemo(() => {
    if (Array.isArray(lotesDaArea)) return lotesDaArea;
    return (Array.isArray(lotesDoCache) ? lotesDoCache : []).filter((l) => l?.area_atual_id === area?.id);
  }, [lotesDaArea, lotesDoCache, area?.id]);
  const categorias = Array.isArray(categoriasManejo) ? categoriasManejo : categoriasDoCache;
  const regraUa = useMemo(() => regraDeUa(empresa, Array.isArray(categorias) ? categorias : []), [empresa, categorias]);
  const culturaQueVale = cultura ?? area?.cultura ?? null;

  return useMemo(
    () =>
      temArea
        ? planoDoPasto({
            area,
            cultura: culturaQueVale,
            medicoes: Array.isArray(medicoes) ? medicoes : [],
            lotesDaArea: lotes,
            regraUa,
            hoje: dia,
          })
        : null,
    [temArea, area, culturaQueVale, medicoes, lotes, regraUa, dia],
  );
}

export default usePlanoDoPasto;
