import { useMemo } from "react";
import { planoDoPasto } from "@/domain/pastagem/planejamentoPastejo";
import { useForragemDaFazenda } from "@/hooks/useForragemDaFazenda";

/**
 * MAIKE-UA-FORRAGEM — plano de pastejo do pasto (massa de hoje, sobra alvo, crescimento, UA/ha, dias de pastejo e
 * saída prevista), o mesmo no painel de Forragem e no Detalhes do Lote. O que a tela já tem vem por parâmetro; o
 * resto sai do cache do mapa.
 *
 * D-PROD-458: o gado de cada dia pelo registro do rebanho, o crescimento aprendido nas medições da fazenda e a
 * capacidade calculada (`useForragemDaFazenda`).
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
  const fazenda = useForragemDaFazenda({ empresaId, ligado: temArea, hoje, categoriasManejo });

  const lotes = useMemo(() => {
    if (Array.isArray(lotesDaArea)) return lotesDaArea;
    return (Array.isArray(fazenda.lotes) ? fazenda.lotes : []).filter((l) => l?.area_atual_id === area?.id);
  }, [lotesDaArea, fazenda.lotes, area?.id]);
  const culturaQueVale = useMemo(() => {
    if (cultura) return cultura;
    const doCadastro = (Array.isArray(fazenda.culturas) ? fazenda.culturas : []).find((c) => area?.cultura_id && c?.id === area.cultura_id);
    return doCadastro ?? area?.cultura ?? null;
  }, [cultura, fazenda.culturas, area?.cultura_id, area?.cultura]);

  return useMemo(
    () =>
      temArea && fazenda.hoje
        ? planoDoPasto({
            area,
            cultura: culturaQueVale,
            medicoes: fazenda.medicoes,
            lotesDaArea: lotes,
            regraUa: fazenda.regraUa,
            hoje: fazenda.hoje,
            ocupacao: fazenda.ocupacao,
            medidos: fazenda.medidos,
          })
        : null,
    [temArea, area, culturaQueVale, fazenda.medicoes, lotes, fazenda.regraUa, fazenda.hoje, fazenda.ocupacao, fazenda.medidos],
  );
}

export default usePlanoDoPasto;
