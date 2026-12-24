import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";

const ESPERA_PARA_BUSCAR_MS = 200;
const SUGESTOES = 8;
/** @type {any[]} */
const NENHUMA = [];

/**
 * As sugestões da pesquisa, do conjunto inteiro: com tudo carregado, das linhas da tela; senão, do servidor (D-PROD-874).
 * @param {{ ativo: boolean, texto: string, linhas: any[], completa: boolean, queryKey: unknown[],
 *   buscar?: (q: string, quantas: number) => Promise<any[]>, casa: (linha: any, q: string) => boolean, comparar?: (a: any, b: any) => number }} p
 *   `completa`: as linhas são o conjunto inteiro, sem busca aplicada; `comparar`: a ordem em que as sugestões saem
 * @returns {any[]}
 */
export function useSugestoesDaBusca({ ativo, texto, linhas, completa, queryKey, buscar, casa, comparar }) {
  const q = texto.trim().toLowerCase();
  const [parado, setParado] = useState(q);
  useEffect(() => {
    if (!ativo) return undefined;
    const relogio = setTimeout(() => setParado(q), ESPERA_PARA_BUSCAR_MS);
    return () => clearTimeout(relogio);
  }, [ativo, q]);

  const doServidor = ativo && !completa && Boolean(buscar);
  const { data } = useQuery({
    queryKey: [...queryKey, "sugestoes", parado],
    queryFn: () => /** @type {NonNullable<typeof buscar>} */ (buscar)(parado, SUGESTOES),
    enabled: doServidor && Boolean(parado) && parado === q,
    staleTime: 30_000,
    retry: false,
  });

  return useMemo(() => {
    if (!q) return NENHUMA;
    if (doServidor && data && parado === q) return data;
    const daTela = linhas.filter((l) => casa(l, q));
    return (comparar ? daTela.sort(comparar) : daTela).slice(0, SUGESTOES);
  }, [q, parado, doServidor, data, linhas, casa, comparar]);
}
