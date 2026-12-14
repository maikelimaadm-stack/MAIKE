import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { useDiaCivil } from "@/hooks/useDiaCivil";
import { listEmpresas } from "@/services/empresaService";

/**
 * D-PROD-567 — o "hoje" da FAZENDA para as Atividades e o Planejamento (o mesmo padrão das Estações): o fuso da
 * empresa (`fuso_horario`, pela mesma consulta `["empresas"]`) e o dia civil nele, que vira à meia-noite da fazenda.
 * Sem fuso (ou enquanto não leu), o relógio do aparelho — o servidor confere ao gravar.
 * @param {string|null|undefined} fazenda o id da fazenda
 * @returns {{ hoje: string, fuso: string|null }}
 */
export function useHojeDaFazenda(fazenda) {
  const { data: empresas = [] } = useQuery({
    queryKey: ["empresas"],
    queryFn: () => listEmpresas(),
    enabled: Boolean(fazenda),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
  });
  const fuso = useMemo(() => fusoDaFazenda(empresas, fazenda), [empresas, fazenda]);
  const hoje = useDiaCivil(fuso);
  return { hoje, fuso };
}

/**
 * O fuso IANA da fazenda na lista de empresas, ou null.
 * @param {unknown} empresas @param {string|null|undefined} fazenda
 * @returns {string|null}
 */
export const fusoDaFazenda = (empresas, fazenda) => {
  const empresa = (Array.isArray(empresas) ? empresas : []).find((e) => String(e?.id) === String(fazenda ?? ""));
  return typeof empresa?.fuso_horario === "string" && empresa.fuso_horario ? empresa.fuso_horario : null;
};
