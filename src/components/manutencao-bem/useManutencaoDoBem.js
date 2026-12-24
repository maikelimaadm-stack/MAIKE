import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { notifySuccess } from "@/lib/maikeNotify";
import { invalidarEstoque } from "@/lib/invalidarEstoque";
import { avisarGuardado, comOsDoAparelho, excluirDoAparelho, soNoAparelho } from "@/services/lancamentosNoAparelhoService";
import { TIPO_MANUTENCAO } from "@/lib/offline/sincronizacao/tiposDeEnvio";
import { RAIZ_ATIVIDADES } from "@/components/lancar-atividade/useLancarAtividadeDados";
import { comoLista } from "@/components/lancar-atividade/maquinas-servico/useMaquinasDoServico";
import { planoNoAparelho } from "./regrasDaManutencao";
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
import { criarSemDuplicar } from "@/lib/offline/tentativaDeCriacao";
import { t } from "@/lib/i18n";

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
 * A manutenção que espera envio, como a lista a mostra (o custo das peças só o servidor sabe). Os nomes vieram da tela que
 * a lançou (`tela`). @param {any} p
 */
const manutencaoParaATela = (p) => ({
  ...p.corpo,
  bem_nome: p?.tela?.bem_nome ?? null,
  plano_nome: p?.tela?.plano_nome ?? null,
  oficina_nome: p?.tela?.oficina_nome ?? null,
  responsavel_nome: p?.tela?.responsavel_nome ?? null,
  itens: (p.corpo.itens || []).map((/** @type {any} */ i, /** @type {number} */ n) => ({ ...i, ...(p?.tela?.itens?.[n] ?? {}) })),
  situacao: p.corpo.data_conclusao ? "CONCLUIDA" : "ABERTA",
});

/**
 * D-PROD-644 — as manutenções e os planos de preventiva de UM bem, com as ações de gravar. Toda gravação relê as duas
 * listas, o histórico do bem e o diário das máquinas (o aviso "em manutenção" e as peças mexem no estoque).
 *
 * - `lancar.mutate(dados)` (nova; `operation_id` gerado aqui), `corrigir.mutate({ id, campos })` (só o que mudou),
 *   `concluir.mutate({ id, dados })`, `excluir.mutate(id)`
 * - `criarPlano.mutate({ dados, tentativa })`, `alterarPlano.mutate({ id, dados })`, `excluirPlano.mutate(id)`
 *
 * D-PROD-691: `lancar` funciona sem internet (a manutenção espera no aparelho, com `_aguardando`); o resto, só com internet.
 * D-PROD-692: a preventiva que espera envio já conta no plano dela (`planoNoAparelho`, com o `hoje` da fazenda).
 *
 * @param {string} fazenda @param {string} bemId @param {string|null} [bemNome] @param {string|null} [hoje]
 */
export function useManutencaoDoBem(fazenda, bemId, bemNome = null, hoje = null) {
  const queryClient = useQueryClient();
  const ligado = Boolean(fazenda && bemId);
  const manutencoes = useQuery({
    queryKey: [...RAIZ_DO_BEM, "manutencoes", fazenda, bemId],
    queryFn: () =>
      listarManutencoesDoBem(fazenda, bemId)
        .then(comoLista)
        .then((lista) => comOsDoAparelho(TIPO_MANUTENCAO, lista, { paraTela: (p) => (p?.corpo?.bem_id === bemId ? manutencaoParaATela(p) : null) })),
    enabled: ligado,
    retry: false,
  });
  const planos = useQuery({
    queryKey: [...RAIZ_DO_BEM, "planos", fazenda, bemId],
    queryFn: () => listarPlanosDoBem(fazenda, bemId).then(comoLista),
    enabled: ligado,
    retry: false,
  });

  const planosDeAgora = useMemo(() => (planos.data ?? []).map((/** @type {any} */ p) => planoNoAparelho(p, manutencoes.data ?? [], hoje)), [planos.data, manutencoes.data, hoje]);

  const reler = () => {
    queryClient.invalidateQueries({ queryKey: RAIZ_DO_BEM });
    queryClient.invalidateQueries({ queryKey: [RAIZ_ATIVIDADES, "maquinas-servico", fazenda] });
    queryClient.invalidateQueries({ queryKey: [RAIZ_ATIVIDADES, "saldo", fazenda] });
  };
  /** @param {string} texto */
  const comAviso = (texto) => (/** @type {any} */ resposta) => {
    reler();
    if (avisarGuardado(resposta)) return;
    notifySuccess(t("common.sucesso", "Sucesso"), texto);
  };

  /** As peças saem do depósito ou voltam a ele: o saldo também é relido. @param {string} texto */
  const comAvisoEEstoque = (texto) => (/** @type {any} */ resposta) => {
    if (resposta?._aguardando !== true) void invalidarEstoque(queryClient, fazenda);
    comAviso(texto)(resposta);
  };

  const lancar = useMutation({
    /** @param {Record<string, any>} dados */
    mutationFn: (dados) => lancarManutencaoDoBem({ ...dados, empresa_id: fazenda, bem_id: bemId, tela: { ...dados.tela, bem_nome: bemNome }, operation_id: dados.operation_id || novoOperationIdDaManutencao() }),
    onSuccess: comAvisoEEstoque(t("machinery.manutencaoLancada", "Manutenção lançada.")),
  });
  const corrigir = useMutation({
    /** @param {{ id: string, campos: Record<string, any> }} vars os campos que mudaram (`corpoDaCorrecaoDaManutencao`) */
    mutationFn: (vars) => corrigirManutencaoDoBem(vars.id, vars.campos, novoOperationIdDaManutencao()),
    onSuccess: comAvisoEEstoque(t("machinery.manutencaoCorrigida", "Manutenção corrigida.")),
    // D-PROD-702: outra pessoa corrigiu no meio; relê para a próxima tentativa partir do que está gravado.
    onError: (/** @type {any} */ e) => {
      if (e?.code === "REGISTRO_VERSAO_CONFLITO") reler();
    },
  });
  const concluir = useMutation({
    /** @param {{ id: string, dados: Record<string, any> }} vars */
    mutationFn: (vars) => concluirManutencaoDoBem(vars.id, vars.dados),
    onSuccess: comAvisoEEstoque(t("machinery.manutencaoConcluida", "Manutenção concluída.")),
  });
  const excluir = useMutation({
    /** @param {string} id */
    mutationFn: (id) => (soNoAparelho(id) ? excluirDoAparelho(id) : excluirManutencaoDoBem(id)),
    // A que só existia neste aparelho nunca tirou peça do estoque.
    onSuccess: (resposta, id) => (soNoAparelho(id) ? comAviso : comAvisoEEstoque)(soNoAparelho(id) ? t("machinery.manutencaoExcluidaDesteAparelho", "Manutenção excluída deste aparelho.") : t("machinery.manutencaoExcluidaAsPecasVoltaramAoEstoque", "Manutenção excluída. As peças voltaram ao estoque."))(resposta),
  });
  const criarPlano = useMutation({
    /** @param {{ dados: Record<string, any>, tentativa: import("@/lib/offline/tentativaDeCriacao").TentativaDeCriacao }} vars */
    mutationFn: ({ dados, tentativa }) =>
      criarSemDuplicar(tentativa, dados, (id) => criarPlanoDoBem({ ...dados, id, empresa_id: fazenda, bem_id: bemId }), (criado) => alterarPlanoDoBem(/** @type {any} */ (criado).id, dados)),
    onSuccess: comAviso(t("machinery.planoDePreventivaCriado", "Plano de preventiva criado.")),
  });
  const alterarPlano = useMutation({
    /** @param {{ id: string, dados: Record<string, any> }} vars */
    mutationFn: (vars) => alterarPlanoDoBem(vars.id, vars.dados),
    onSuccess: comAviso(t("machinery.planoDePreventivaAlterado", "Plano de preventiva alterado.")),
  });
  const excluirPlano = useMutation({
    /** @param {string} id */
    mutationFn: (id) => excluirPlanoDoBem(id),
    onSuccess: comAviso(t("machinery.planoDePreventivaExcluido", "Plano de preventiva excluído.")),
  });

  return {
    manutencoes: /** @type {any[]} */ (manutencoes.data ?? []),
    planos: /** @type {any[]} */ (planosDeAgora),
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
