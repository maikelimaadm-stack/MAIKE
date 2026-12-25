import { useCallback, useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { notifyError, notifySuccess } from "@/lib/maikeNotify";
import { invalidarEstoque } from "@/lib/invalidarEstoque";
import { avisarGuardado, comOsDoAparelho, excluirDoAparelho, soNoAparelho } from "@/services/lancamentosNoAparelhoService";
import { TIPO_ATIVIDADE } from "@/lib/offline/sincronizacao/tiposDeEnvio";
import { RAIZ_ATIVIDADES } from "@/components/lancar-atividade/chavesDasAtividades";
import { useHojeDaFazenda } from "@/components/lancar-atividade/useHojeDaFazenda";
import { algumTemCusto } from "@/components/processos-area/opcoesProcessoArea";
import { agruparEtapasPendentes, historicoDeLancamentos } from "@/domain/atividades/lancarAtividadeLogica";
import { depositoInicialDoProduto, depositosDoProduto } from "@/lib/depositosDoProduto";
import {
  editarApontamento,
  editarAvulso,
  excluirApontamento,
  excluirAvulso,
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
import { useMaisCampos } from "@/hooks/useMaisCampos";
import { t } from "@/lib/i18n";

export { RAIZ_ATIVIDADES };

/**
 * D-PROD-691 — a atividade que espera envio, no formato da lista. Vários pastos: uma linha só, com os nomes deles.
 * @param {any} p @param {string} fazenda
 */
const atividadeParaALista = (p, fazenda) => {
  const { corpo, tela } = p ?? {};
  if (!tela || tela.empresa_id !== fazenda) return null;
  return {
    data: corpo.data,
    quantidade: corpo.quantidade,
    observacao: corpo.observacao,
    area_id: corpo.area_id ?? corpo.area_ids?.[0] ?? tela.area_id ?? null,
    area_nome: corpo.centro_custo_id ? "" : tela.onde_nome,
    centro_custo_id: corpo.centro_custo_id ?? null,
    centro_custo_nome: corpo.centro_custo_id ? tela.onde_nome : "",
    tipo_atividade_id: corpo.tipo_atividade_id ?? tela.tipo_id ?? null,
    tipo_atividade_nome: tela.tipo_nome,
    medido_em: tela.medido_em ?? null,
    produtos: (corpo.produtos ?? []).map((/** @type {any} */ l) => ({ ...l, produto_nome: tela.nomes?.[l.produto_id], quantidade: l.quantidade_lancamento ?? l.quantidade, unidade: l.unidade_lancamento ?? l.unidade })),
    maquinas: (corpo.maquinas ?? []).map((/** @type {any} */ m) => ({ ...m, bem_nome: tela.nomes?.[m.bem_id], implemento_nome: tela.nomes?.[m.implemento_bem_id] })),
    mao_de_obra: (corpo.mao_de_obra ?? []).map((/** @type {any} */ l) => ({ ...l, parceiro_nome: tela.nomes?.[l.parceiro_id] })),
    operador_nome: corpo.operador_nome ?? "",
    ...(corpo.extras ? { extras: corpo.extras } : {}),
  };
};

/** Os lançamentos sem planejamento do servidor com os que esperam envio neste aparelho. @param {string} fazenda */
const lerAvulsos = async (fazenda) =>
  comOsDoAparelho(TIPO_ATIVIDADE, /** @type {any[]} */ ((await listarAvulsos({ empresaId: fazenda })) ?? []), {
    paraTela: (p) => atividadeParaALista(p, fazenda),
    doResultado: (r) => (Array.isArray(r?.apontamentos) ? r.apontamentos : r?.tipo_atividade_id ? [r] : []),
  });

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
 * planejamento, cadastros para o formulário, a lista (histórico) e as ações de gravar e excluir. Lançar funciona sem
 * internet (D-PROD-691); editar e excluir o que já está no servidor, só com ela; a tela e o fluxo compartilham as consultas (mesma chave).
 * @param {string} fazenda id da fazenda ("" sem fazenda: nada é buscado)
 */
export function useLancarAtividadeDados(fazenda) {
  const queryClient = useQueryClient();
  const habilitado = Boolean(fazenda);
  // D-PROD-567: o "hoje" da fazenda (o fuso da empresa), o mesmo que o servidor usa para recusar a data futura.
  const { hoje, fuso } = useHojeDaFazenda(fazenda);
  // D-PROD-880: os campos criados no MAK Studio, para o formulário, a lista e o detalhe.
  const { mais } = useMaisCampos("atividade");

  const processosQuery = useQuery({
    queryKey: [RAIZ_ATIVIDADES, "processos", fazenda],
    queryFn: () => listarProcessosArea(fazenda),
    enabled: habilitado,
  });
  const avulsosQuery = useQuery({
    queryKey: [RAIZ_ATIVIDADES, "avulsos", fazenda],
    queryFn: () => lerAvulsos(fazenda),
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
      queryClient.fetchQuery({ queryKey: [RAIZ_ATIVIDADES, "avulsos", fazenda], queryFn: () => lerAvulsos(fazenda), retry: false }),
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

  /** D-PROD-691: os nomes que a lista mostra enquanto o lançamento espera envio (o servidor só recebe os ids). @param {any} vars */
  const nomesParaALista = (vars) => {
    const processo = vars.origem === "planejamento" ? processos.find((p) => String(p.id) === String(vars.processoId)) : null;
    const etapa = processo?.etapas?.find((/** @type {any} */ e) => String(e.id) === String(vars.etapaId));
    const tipo = tipos.find((t) => String(t.id) === String(vars.tipoId ?? etapa?.tipo_atividade_id));
    const ids = Array.isArray(vars.areaIds) && vars.areaIds.length ? vars.areaIds.map(String) : [String(vars.areaId ?? processo?.area_id ?? "")];
    const centros = /** @type {any[]} */ (queryClient.getQueryData([RAIZ_ATIVIDADES, "centros-custo", fazenda]) ?? []);
    const pastos = areas.filter((a) => ids.includes(String(a.id))).map((a) => a.nome).join(", ");
    const usados = new Set([
      ...(vars.dados?.produtos ?? []).map((/** @type {any} */ l) => l.produto_id),
      ...(vars.dados?.maquinas ?? []).flatMap((/** @type {any} */ m) => [m.bem_id, m.implemento_bem_id]),
      ...(vars.dados?.mao_de_obra ?? []).map((/** @type {any} */ l) => l.parceiro_id),
    ].filter(Boolean).map(String));
    const cadastros = [...produtos, ...maquinas, ...implementos, ...funcionarios].filter((c) => usados.has(String(c.id)));
    return {
      empresa_id: fazenda,
      tipo_id: tipo?.id ?? null,
      tipo_nome: tipo?.nome ?? etapa?.tipo_atividade_nome ?? "",
      medido_em: tipo?.medido_em ?? null,
      area_id: processo?.area_id ?? null,
      onde_nome: vars.centroCustoId ? centros.find((c) => String(c.id) === String(vars.centroCustoId))?.nome ?? "" : pastos,
      nomes: Object.fromEntries(cadastros.map((c) => [String(c.id), c.nome ?? c.nome_produto ?? c.rotulo ?? ""])),
    };
  };

  const salvar = useMutation({
    /** @param {any} vars @returns {Promise<any>} */
    mutationFn: (vars) => gravarLancamento(vars.tipo === "lancar" ? { ...vars, dados: { ...vars.dados, tela: nomesParaALista(vars) } } : vars, fazenda),
    onSuccess: (resposta) => {
      invalidar();
      if (avisarGuardado(resposta)) return;
      void invalidarEstoque(queryClient, fazenda);
      notifySuccess(t("common.sucesso", "Sucesso"), t("activities.lancamentoGravado", "Lançamento gravado."));
    },
  });

  const excluir = useMutation({
    /** @param {any} item */
    mutationFn: (item) =>
      soNoAparelho(item.id) ? excluirDoAparelho(item.id) : item.origem === "planejamento" ? excluirApontamento({ processoId: item.processo.id, apontamentoId: item.id }) : excluirAvulso(item.id),
    onSuccess: (_resposta, item) => {
      invalidar();
      if (!soNoAparelho(item.id)) void invalidarEstoque(queryClient, fazenda);
      notifySuccess(t("common.sucesso", "Sucesso"), t("activities.lancamentoExcluido", "Lançamento excluído."));
    },
    onError: (err) => notifyError(t("activities.naoFoiPossivelExcluir", "Não foi possível excluir"), getApiErrorMessage(err, t("activities.tenteDeNovo", "Tente de novo."))),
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
    mais,
    buscarHistorico,
    salvar,
    excluir,
  };
}
