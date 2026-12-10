import { useMemo } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getMapaCachedData, refreshMapaCacheEntry } from "@/services/mapaCacheService";
import { lerChaveDoMapa } from "@/components/mapa/lerChaveDoMapa";
import { mapaPrecisaBuscarNoServidor } from "@/components/mapa/invalidarCachesMapa";
import { listEmpresas } from "@/services/empresaService";
import { listarCulturas } from "@/services/culturaCadastroService";
import { useDiaCivil } from "@/hooks/useDiaCivil";
import { crescimentosMedidos } from "@/domain/pastagem/crescimentoDaFazenda";
import { capacidadesDaFazenda } from "@/domain/pastagem/capacidadeDoPasto";
import { marcacoesDasEstacoes, resumoDaSituacao } from "@/domain/pastagem/situacaoDoCapim";

/**
 * Uma capacidade do cache do mapa na mesma chave do Mapa Geral (`["mapa-cache", chave, empresa, "default"]`), para as
 * telas dividirem a leitura. A função de leitura é a MESMA do mapa (`lerChaveDoMapa`): o React Query guarda uma só por
 * chave, e uma diferente aqui tomava o lugar da do mapa (D-PROD-458).
 * @param {string} chave @param {string|null} empresaId @param {boolean} ligado
 */
export function useCacheDoMapa(chave, empresaId, ligado) {
  const queryClient = useQueryClient();
  const queryKey = ["mapa-cache", chave, empresaId, "default"];
  return useQuery({
    queryKey,
    queryFn: () => lerChaveDoMapa({ queryClient, chave, empresaId, queryKey }),
    enabled: Boolean(empresaId) && ligado,
    staleTime: 60 * 1000,
  });
}

/**
 * D-PROD-458 — o gado de cada pasto dia a dia (`ocupacaoPastos`). Diferente das outras leituras, "não tenho" é null
 * (e não lista vazia): sem saber o que o gado comeu, o crescimento não se aprende.
 * @param {string|null} empresaId @param {boolean} ligado
 */
function useOcupacaoDosPastos(empresaId, ligado) {
  return useQuery({
    queryKey: ["mapa-cache", "ocupacaoPastos", empresaId, "default"],
    queryFn: async () => {
      const cached = await getMapaCachedData("ocupacaoPastos", empresaId);
      if (typeof navigator !== "undefined" && navigator.onLine) {
        try {
          const fresh = await refreshMapaCacheEntry("ocupacaoPastos", empresaId, { force: mapaPrecisaBuscarNoServidor("ocupacaoPastos") });
          if (Array.isArray(fresh)) return fresh;
        } catch {
          /* sem a leitura nova: a cópia do aparelho */
        }
      }
      return Array.isArray(cached) && cached.length ? cached : null;
    },
    enabled: Boolean(empresaId) && ligado,
    staleTime: 60 * 1000,
  });
}

/**
 * D-PROD-458 — o que a conta da forragem precisa da fazenda inteira: a fazenda e o dia dela, as culturas, os pastos, as medições, o gado de cada pasto dia a dia, os crescimentos medidos e a capacidade de cada
 * pasto (D-PROD-465: pelo crescimento medido nele, ou a digitada no cadastro). O mesmo no painel de Forragem, no Detalhes do Lote, no mapa (Ocupação) e nos Insights.
 * D-PROD-490: a situação do capim marcada pela fazenda (as estações, na cópia do mapa: `marcacoes` e o `situacao` de hoje).
 * @param {{ empresaId: string|null, ligado?: boolean, hoje?: string|null, areas?: any[]|null }} p
 */
export function useForragemDaFazenda({ empresaId, ligado = true, hoje = null, areas = null }) {
  const ativo = Boolean(empresaId) && ligado;
  const { data: empresas = [] } = useQuery({
    queryKey: ["empresas"],
    queryFn: () => listEmpresas(),
    enabled: ativo,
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

  const { data: culturas = [] } = useQuery({
    queryKey: ["culturas", empresaId],
    queryFn: async () => {
      try {
        return await listarCulturas(empresaId);
      } catch {
        return [];
      }
    },
    enabled: ativo,
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
  const { data: medicoes = [] } = useCacheDoMapa("medicoesForragem", empresaId, ativo);
  const { data: areasDoCache = [] } = useCacheDoMapa("areas", empresaId, ativo && !Array.isArray(areas));
  const { data: lotes = [] } = useCacheDoMapa("lotes", empresaId, ativo);
  const { data: ocupacaoLida = null } = useOcupacaoDosPastos(empresaId, ativo);
  const { data: estacoes = [] } = useCacheDoMapa("estacoes", empresaId, ativo);

  const todasAsAreas = Array.isArray(areas) ? areas : Array.isArray(areasDoCache) ? areasDoCache : [];

  // Leitura vazia com gado no mapa é cópia velha: não serve para dizer o que o gado comeu.
  const ocupacao = useMemo(() => {
    if (!Array.isArray(ocupacaoLida)) return null;
    const temGado = (Array.isArray(lotes) ? lotes : []).some((l) => Number(l?.quantidade_cabecas) > 0);
    return ocupacaoLida.length === 0 && temGado ? null : ocupacaoLida;
  }, [ocupacaoLida, lotes]);

  // D-PROD-490: a situação do capim (verde, mais ou menos, seco) que a fazenda marcou, do começo ao fim.
  const marcacoes = useMemo(() => marcacoesDasEstacoes(Array.isArray(estacoes) ? estacoes : []), [estacoes]);
  const situacao = useMemo(() => (dia ? resumoDaSituacao(marcacoes, dia) : null), [marcacoes, dia]);

  const medidos = useMemo(
    () =>
      ativo && dia
        ? crescimentosMedidos({ medicoes: Array.isArray(medicoes) ? medicoes : [], areas: todasAsAreas, culturas, ocupacao, marcacoes, hoje: dia })
        : [],
    [ativo, dia, medicoes, todasAsAreas, culturas, ocupacao, marcacoes],
  );
  const capacidades = useMemo(
    // D-PROD-490: os números do capim de cada pasto (a cultura) na situação marcada dão a capacidade de hoje.
    // D-PROD-487: as medições dizem quais pastos já foram medidos (a estimativa só vale para eles).
    () =>
      ativo && dia
        ? capacidadesDaFazenda({ areas: todasAsAreas, culturas, medidos, medicoes: Array.isArray(medicoes) ? medicoes : [], marcacoes, hoje: dia })
        : {},
    [ativo, dia, todasAsAreas, culturas, medidos, medicoes, marcacoes],
  );

  return {
    empresa,
    hoje: dia,
    culturas,
    medicoes: Array.isArray(medicoes) ? medicoes : [],
    lotes,
    ocupacao,
    medidos,
    capacidades,
    estacoes: Array.isArray(estacoes) ? estacoes : [],
    marcacoes,
    situacao,
  };
}

export default useForragemDaFazenda;
