import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { listEmpresas } from "@/services/empresaService";
import { regraDeUa } from "@/domain/pastagem/unidadeAnimal";

/**
 * MAIKE-UA-FORRAGEM — a regra de UA da fazenda (por peso, por categoria ou por % do peso vivo) para quem não tem a
 * empresa à mão: lê o mesmo resumo de empresas do Layout (cache compartilhado `["empresas"]`).
 * @param {string|null|undefined} empresaId
 * @param {any[]|Map<string, any>|null|undefined} categoriasManejo Categorias de Manejo da fazenda
 */
export function useRegraUa(empresaId, categoriasManejo) {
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
  return useMemo(() => regraDeUa(empresa, categoriasManejo ?? null), [empresa, categoriasManejo]);
}
