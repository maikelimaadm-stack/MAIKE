import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { notifySuccess } from "@/lib/maikeNotify";
import { RAIZ_ATIVIDADES } from "@/components/lancar-atividade/useLancarAtividadeDados";
import { comoLista } from "@/components/lancar-atividade/maquinas-servico/useMaquinasDoServico";
import {
  alterarPlanoDoBem,
  concluirManutencaoDoBem,
  corrigirManutencaoDoBem,
  criarPlanoDoBem,
  excluirManutencaoDoBem,
  excluirPlanoDoBem,
  historicoDaMaquina,
  lancarManutencaoDoBem,
  listarManutencoesDoBem,
  listarPlanosDoBem,
  novoOperationIdDaManutencao,
} from "@/services/manutencaoBemService";

/** A raiz das consultas da manutenção e do histórico de um bem (dentro da raiz das atividades: invalidam juntas). */
export const RAIZ_DO_BEM = [RAIZ_ATIVIDADES, "bem"];

/**
 * D-PROD-643 — o histórico do bem no período (`{ de, ate }`; vazio = tudo). Só lê com `ligado`.
 * @param {string} fazenda @param {string} bemId @param {{ de?: string, ate?: string }} periodo @param {boolean} [ligado]
 */
export function useHistoricoDaMaquina(fazenda, bemId, periodo, ligado = true) {
  return useQuery({
    queryKey: [...RAIZ_DO_BEM, "historico", fazenda, bemId, periodo.de || "", periodo.ate || ""],
    queryFn: () => historicoDaMaquina(bemId, fazenda, periodo),
    enabled: Boolean(ligado && fazenda && bemId),
    retry: false,
    staleTime: 15 * 1000,
  });
}

/**
 * D-PROD-644 — as manutenções e os planos de preventiva de UM bem, com as ações de gravar. Toda gravação relê as duas
 * listas, o histórico do bem e o diário das máquinas (o aviso "em manutenção" e as peças mexem no estoque).
 *
 * - `lancar.mutate(dados)` (nova; `operation_id` gerado aqui), `corrigir.mutate({ id, campos })` (só o que mudou),
 *   `concluir.mutate({ id, dados })`, `excluir.mutate(id)`
 * - `criarPlano.mutate(dados)`, `alterarPlano.mutate({ id, dados })`, `excluirPlano.mutate(id)`
 *
 * @param {string} fazenda @param {string} bemId
 */
export function useManutencaoDoBem(fazenda, bemId) {
  const queryClient = useQueryClient();
  const ligado = Boolean(fazenda && bemId);
  const manutencoes = useQuery({
    queryKey: [...RAIZ_DO_BEM, "manutencoes", fazenda, bemId],
    queryFn: () => listarManutencoesDoBem(fazenda, bemId).then(comoLista),
    enabled: ligado,
    retry: false,
  });
  const planos = useQuery({
    queryKey: [...RAIZ_DO_BEM, "planos", fazenda, bemId],
    queryFn: () => listarPlanosDoBem(fazenda, bemId).then(comoLista),
    enabled: ligado,
    retry: false,
  });

  const reler = () => {
    queryClient.invalidateQueries({ queryKey: RAIZ_DO_BEM });
    queryClient.invalidateQueries({ queryKey: [RAIZ_ATIVIDADES, "maquinas-servico", fazenda] });
    queryClient.invalidateQueries({ queryKey: [RAIZ_ATIVIDADES, "saldo", fazenda] });
  };
  /** @param {string} texto */
  const comAviso = (texto) => () => {
    reler();
    notifySuccess("Sucesso", texto);
  };

  const lancar = useMutation({
    /** @param {Record<string, any>} dados */
    mutationFn: (dados) => lancarManutencaoDoBem({ ...dados, empresa_id: fazenda, bem_id: bemId, operation_id: dados.operation_id || novoOperationIdDaManutencao() }),
    onSuccess: comAviso("Manutenção lançada."),
  });
  const corrigir = useMutation({
    /** @param {{ id: string, campos: Record<string, any> }} vars os campos que mudaram (`corpoDaCorrecaoDaManutencao`) */
    mutationFn: (vars) => corrigirManutencaoDoBem(vars.id, vars.campos, novoOperationIdDaManutencao()),
    onSuccess: comAviso("Manutenção corrigida."),
  });
  const concluir = useMutation({
    /** @param {{ id: string, dados: Record<string, any> }} vars */
    mutationFn: (vars) => concluirManutencaoDoBem(vars.id, vars.dados),
    onSuccess: comAviso("Manutenção concluída."),
  });
  const excluir = useMutation({
    /** @param {string} id */
    mutationFn: (id) => excluirManutencaoDoBem(id),
    onSuccess: comAviso("Manutenção excluída. As peças voltaram ao estoque."),
  });
  const criarPlano = useMutation({
    /** @param {Record<string, any>} dados */
    mutationFn: (dados) => criarPlanoDoBem({ ...dados, empresa_id: fazenda, bem_id: bemId }),
    onSuccess: comAviso("Plano de preventiva criado."),
  });
  const alterarPlano = useMutation({
    /** @param {{ id: string, dados: Record<string, any> }} vars */
    mutationFn: (vars) => alterarPlanoDoBem(vars.id, vars.dados),
    onSuccess: comAviso("Plano de preventiva alterado."),
  });
  const excluirPlano = useMutation({
    /** @param {string} id */
    mutationFn: (id) => excluirPlanoDoBem(id),
    onSuccess: comAviso("Plano de preventiva excluído."),
  });

  return {
    manutencoes: /** @type {any[]} */ (manutencoes.data ?? []),
    planos: /** @type {any[]} */ (planos.data ?? []),
    carregando: manutencoes.isLoading || planos.isLoading,
    erroDeLeitura: manutencoes.error || planos.error || null,
    relerListas: () => {
      manutencoes.refetch();
      planos.refetch();
    },
    lancar,
    corrigir,
    concluir,
    excluir,
    criarPlano,
    alterarPlano,
    excluirPlano,
  };
}
