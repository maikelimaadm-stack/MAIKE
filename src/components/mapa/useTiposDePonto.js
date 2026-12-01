import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { listarIconesPorTipoEntidade } from "@/services/mapaService";
import { useEmpresaSelecionadaId } from "@/hooks/useEmpresaSelecionadaId";
import { normalizarLigacao } from "@/domain/mapa/ligacaoPontoReferencia";

/**
 * Os tipos do ponto: os ícones ativos de Ponto do cadastro de ícones e, sempre, os tipos nativos Cocho e Depósito
 * (não dependem de uma imagem cadastrada). Um ponto (`FormularioPonto`) e o lote (D-PROD-405) usam a mesma lista.
 * @returns {{ iconesConfig: any[], tiposPonto: Array<{ valor: string, categoria: string, iconeId: string }> }}
 */
export function useTiposDePonto() {
  const empresaSelecionadaId = useEmpresaSelecionadaId();
  const { data: iconesConfig = [] } = useQuery({
    queryKey: ["configuracao-icones", empresaSelecionadaId],
    queryFn: async () => {
      const todos = await listarIconesPorTipoEntidade(null);
      return todos.filter((icone) => icone.tipo_entidade === "Ponto" && icone.ativo !== false);
    },
  });
  const tiposPonto = useMemo(() => {
    const opcoes = iconesConfig.map((icone) => ({ valor: icone.id, categoria: icone.categoria, iconeId: icone.id }));
    for (const categoria of ["Cocho", "Depósito"]) {
      if (!opcoes.some((opcao) => normalizarLigacao(opcao.categoria) === normalizarLigacao(categoria))) {
        opcoes.push({ valor: `nativo:${normalizarLigacao(categoria)}`, categoria, iconeId: "" });
      }
    }
    return opcoes;
  }, [iconesConfig]);
  return { iconesConfig, tiposPonto };
}
