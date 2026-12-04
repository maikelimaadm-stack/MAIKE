import { useEffect, useState } from "react";
import { listEmpresas } from "@/services/empresaService";
import { queryClientInstance } from "@/lib/query-client";
import { useEmpresaSelecionadaId } from "@/hooks/useEmpresaSelecionadaId";
import "@/styles/estoque-relatorio.css";

/**
 * A empresa do cabeçalho da folha impressa (logo, nome, documento) e o desenho da folha (`estoque-relatorio.css`).
 *
 * Fica fora do motor Base1 (`gate:motorbase1-independence`): o motor imprime qualquer cadastro e não conhece o
 * serviço de empresas. Sem empresa (erro ou lista vazia), a folha sai sem o cabeçalho da empresa.
 *
 * @returns {{ empresa: any, pronto: boolean }}
 */
export function useEmpresaDaFolhaImpressa() {
  const empresaId = useEmpresaSelecionadaId();
  const [estado, setEstado] = useState({ empresa: null, pronto: false });

  useEffect(() => {
    let ativo = true;
    queryClientInstance
      .fetchQuery({
        queryKey: ["empresas"],
        queryFn: () => listEmpresas(),
        staleTime: 5 * 60 * 1000,
      })
      .then((lista) => {
        if (!ativo) return;
        const arr = Array.isArray(lista) ? lista : [];
        setEstado({ empresa: arr.find((e) => e?.id === empresaId) || arr[0] || null, pronto: true });
      })
      .catch(() => {
        if (ativo) setEstado({ empresa: null, pronto: true });
      });
    return () => {
      ativo = false;
    };
  }, [empresaId]);

  return estado;
}
