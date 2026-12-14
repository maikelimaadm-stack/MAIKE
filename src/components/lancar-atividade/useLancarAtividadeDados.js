import { useCallback, useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { notifyError, notifySuccess } from "@/lib/maikeNotify";
import { useHojeDaFazenda } from "@/components/lancar-atividade/useHojeDaFazenda";
import { algumTemCusto } from "@/components/processos-area/opcoesProcessoArea";
import { agruparEtapasPendentes, historicoDeLancamentos } from "@/domain/atividades/lancarAtividadeLogica";
import { depositoInicialDoProduto, depositosDoProduto } from "@/lib/depositosDoProduto";
import {
  editarApontamento,
  editarAvulso,
  excluirApontamento,
  excluirAvulso,
  finalizarAvulsos,
  lancarApontamento,
  lancarAvulso,
  lancarAvulsoLote,
  listarAreasDaFazenda,
  listarAvulsos,
  listarDepositosParaProcesso,
  listarFuncionariosParaProcesso,
  listarImplementosParaProcesso,
  listarCentrosDeCustoParaProcesso,
  listarMaquinasParaProcesso,
  listarProcessosArea,
  listarProdutosParaProcesso,
  listarTiposAtividade,
} from "@/services/tarefaCadastroService";

/** Chave de todas as consultas da tela (o prefixo que as invalida juntas). */
export const RAIZ_ATIVIDADES = "lancar-atividade";

/**
 * Grava o lançamento (novo ou editado): do planejamento ou sem planejamento.
 * @param {any} vars @param {string} fazenda
 */
const gravarLancamento = (vars, fazenda) => {
  const { origem, tipo, dados } = vars;
  if (origem === "planejamento") {
    if (tipo === "lancar") return lancarApontamento({ processoId: vars.processoId, etapaId: vars.etapaId, dados });
    return editarApontamento({ processoId: vars.processoId, apontamentoId: vars.apontamentoId, dados });
  }
  if (tipo === "lancar") {
    // D-PROD-561: sem áreas, no centro de custo; com áreas, um pasto (o POST de sempre) ou vários (o POST em lote).
    if (vars.onde === "sem_areas") return lancarAvulso({ ...dados, empresa_id: fazenda, centro_custo_id: vars.centroCustoId, tipo_atividade_id: vars.tipoId });
    const areaIds = Array.isArray(vars.areaIds) && vars.areaIds.length ? vars.areaIds.map(String) : vars.areaId ? [String(vars.areaId)] : [];
    if (areaIds.length >= 2) return lancarAvulsoLote({ ...dados, empresa_id: fazenda, area_ids: areaIds, tipo_atividade_id: vars.tipoId });
    return lancarAvulso({ ...dados, empresa_id: fazenda, area_id: areaIds[0] ?? "", tipo_atividade_id: vars.tipoId });
  }
  return editarAvulso({ id: vars.apontamentoId, dados });
};

/**
 * D-PROD-561 — os centros de custo ATIVOS da fazenda, para o lançamento "Sem áreas" (a lista de opções do lançamento,
 * `GET /processos-area/opcoes/centros-custo`: id, número e nome). Só lê com `ligado` (a tela está em "Sem áreas"). Sem leitura, lista vazia.
 * @param {string} fazenda @param {boolean} ligado
 * @returns {{ centros: Array<{ id: string, nome: string, numero?: string|null }>, carregando: boolean, falhou: boolean }}
 */
export function useCentrosDeCustoDaAtividade(fazenda, ligado) {
  const q = useQuery({
    queryKey: [RAIZ_ATIVIDADES, "centros-custo", fazenda],
    queryFn: async () => {
      const itens = /** @type {any[]} */ (await listarCentrosDeCustoParaProcesso(fazenda));
      return itens.map((c) => ({ id: String(c.id), nome: String(c.nome || ""), numero: c.numero ?? null }));
    },
    enabled: Boolean(ligado && fazenda),
    retry: false,
    staleTime: 60 * 1000,
  });
  return { centros: q.data ?? [], carregando: q.isLoading && Boolean(ligado && fazenda), falhou: q.isError };
}

/**
 * ATIVIDADES-G1 (D-PROD-510) — os dados da tela Atividades e do fluxo de lançar: planejamentos, lançamentos sem
 * planejamento, cadastros para o formulário, a lista (histórico) e as ações de gravar e excluir. Só com internet,
 * pelos mesmos serviços de sempre; a tela e o fluxo compartilham as consultas (mesma chave).
 * @param {string} fazenda id da fazenda ("" sem fazenda: nada é buscado)
 */
export function useLancarAtividadeDados(fazenda) {
  const queryClient = useQueryClient();
  const habilitado = Boolean(fazenda);
  // D-PROD-567: o "hoje" da fazenda (o fuso da empresa), o mesmo que o servidor usa para recusar a data futura.
  const { hoje, fuso } = useHojeDaFazenda(fazenda);

  const processosQuery = useQuery({
    queryKey: [RAIZ_ATIVIDADES, "processos", fazenda],
    queryFn: () => listarProcessosArea(fazenda),
    enabled: habilitado,
  });
  const avulsosQuery = useQuery({
    queryKey: [RAIZ_ATIVIDADES, "avulsos", fazenda],
    queryFn: () => listarAvulsos({ empresaId: fazenda }),
    enabled: habilitado,
    retry: false,
  });
  const areasQuery = useQuery({ queryKey: [RAIZ_ATIVIDADES, "areas", fazenda], queryFn: () => listarAreasDaFazenda(fazenda), enabled: habilitado });
  const tiposQuery = useQuery({
    queryKey: [RAIZ_ATIVIDADES, "tipos"],
    queryFn: async () => ((await listarTiposAtividade()) ?? []).filter((t) => t.ativo !== false),
  });
  const areas = useMemo(() => areasQuery.data ?? [], [areasQuery.data]);
  const tipos = useMemo(() => tiposQuery.data ?? [], [tiposQuery.data]);
  const { data: depositos = [] } = useQuery({ queryKey: [RAIZ_ATIVIDADES, "depositos"], queryFn: () => listarDepositosParaProcesso(), enabled: habilitado });
  const { data: produtos = [] } = useQuery({ queryKey: [RAIZ_ATIVIDADES, "produtos", fazenda], queryFn: () => listarProdutosParaProcesso(fazenda), enabled: habilitado });
  const { data: maquinas = [] } = useQuery({ queryKey: [RAIZ_ATIVIDADES, "maquinas", fazenda], queryFn: () => listarMaquinasParaProcesso(fazenda), enabled: habilitado });
  const { data: implementos = [] } = useQuery({ queryKey: [RAIZ_ATIVIDADES, "implementos", fazenda], queryFn: () => listarImplementosParaProcesso(fazenda), enabled: habilitado });
  const { data: funcionarios = [] } = useQuery({ queryKey: [RAIZ_ATIVIDADES, "funcionarios", fazenda], queryFn: () => listarFuncionariosParaProcesso(fazenda), enabled: habilitado });

  const processos = useMemo(() => processosQuery.data ?? [], [processosQuery.data]);
  const avulsos = useMemo(() => avulsosQuery.data ?? [], [avulsosQuery.data]);
  const grupos = useMemo(() => agruparEtapasPendentes(processos, hoje || ""), [processos, hoje]);
  const mostrarCusto = algumTemCusto(processos) || avulsos.some((a) => Boolean(a.custo));

  // D-PROD-531: a lista de depósitos de cada linha de produto é a do PRODUTO (só os com registro de estoque dele, mesmo
  // com saldo zero). O formulário chama estas duas em vez de usar `depositos` inteiro.
  const produtosPorId = useMemo(() => new Map(produtos.map((/** @type {any} */ p) => [String(p.id), p])), [produtos]);
  const depositosDoProdutoDaFazenda = useCallback(
    /** @param {string} produtoId @param {string|null} [manter] o depósito já gravado na linha (edição) */
    (produtoId, manter = null) => depositosDoProduto(depositos, produtosPorId.get(String(produtoId)) ?? null, { manter }),
    [depositos, produtosPorId]
  );
  const depositoInicialDaLinha = useCallback(
    /** @param {string} produtoId */
    (produtoId) => depositoInicialDoProduto(depositos, produtosPorId.get(String(produtoId)) ?? { id: produtoId }),
    [depositos, produtosPorId]
  );

  /** A lista de lançamentos (planejamento e sem planejamento), pelas mesmas consultas em cache. */
  const buscarHistorico = useCallback(async () => {
    const [procs, avuls] = await Promise.all([
      queryClient.fetchQuery({ queryKey: [RAIZ_ATIVIDADES, "processos", fazenda], queryFn: () => listarProcessosArea(fazenda) }),
      queryClient.fetchQuery({ queryKey: [RAIZ_ATIVIDADES, "avulsos", fazenda], queryFn: () => listarAvulsos({ empresaId: fazenda }), retry: false }),
    ]);
    return historicoDeLancamentos(procs, avuls);
  }, [queryClient, fazenda]);

  // D-PROD-567: a leitura que falhou não vira lista vazia: a tela diz que não leu e oferece "Tentar de novo".
  const falhouLancadas = processosQuery.isError || avulsosQuery.isError;
  const falhouTipos = tiposQuery.isError;
  const falhouAreas = areasQuery.isError;
  const tentarDeNovo = useCallback(() => {
    if (processosQuery.isError) processosQuery.refetch();
    if (avulsosQuery.isError) avulsosQuery.refetch();
    if (tiposQuery.isError) tiposQuery.refetch();
    if (areasQuery.isError) areasQuery.refetch();
  }, [processosQuery, avulsosQuery, tiposQuery, areasQuery]);

  const invalidar = () => queryClient.invalidateQueries({ queryKey: [RAIZ_ATIVIDADES] });

  const salvar = useMutation({
    /** @param {any} vars @returns {Promise<any>} */
    mutationFn: (vars) => gravarLancamento(vars, fazenda),
    onSuccess: () => {
      invalidar();
      notifySuccess("Sucesso", "Lançamento gravado.");
    },
  });

  const excluir = useMutation({
    /** @param {any} item */
    mutationFn: (item) =>
      item.origem === "planejamento" ? excluirApontamento({ processoId: item.processo.id, apontamentoId: item.id }) : excluirAvulso(item.id),
    onSuccess: () => {
      invalidar();
      notifySuccess("Sucesso", "Lançamento excluído.");
    },
    onError: (err) => notifyError("Não foi possível excluir", getApiErrorMessage(err, "Tente de novo.")),
  });

  // D-PROD-573: "Finalizar" o avulso em andamento (o card "Em andamento" da tela Atividades).
  const finalizar = useMutation({
    /** @param {string[]} ids */
    mutationFn: (ids) => finalizarAvulsos(ids),
    onSuccess: () => {
      invalidar();
      notifySuccess("Sucesso", "Atividade finalizada.");
    },
    onError: (err) => notifyError("Não foi possível finalizar", getApiErrorMessage(err, "Tente de novo.")),
  });

  return {
    processos,
    avulsos,
    carregandoProcessos: processosQuery.isLoading,
    falhouLancadas,
    falhouTipos,
    falhouAreas,
    tentarDeNovo,
    hoje,
    fuso,
    grupos,
    areas,
    tipos,
    depositos,
    depositosDoProdutoDaFazenda,
    depositoInicialDaLinha,
    produtos,
    maquinas,
    implementos,
    funcionarios,
    mostrarCusto,
    buscarHistorico,
    salvar,
    excluir,
    finalizar,
  };
}
