import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { notifyError, notifySuccess } from "@/lib/maikeNotify";
import { invalidarEstoque } from "@/lib/invalidarEstoque";
import { RAIZ_ATIVIDADES, comoLista } from "@/components/lancar-atividade/chavesDasAtividades";
import {
  concluirServico,
  corrigirRegistroDoDiario,
  editarMaquinaDoServico,
  excluirRegistroDoDiario,
  escalarMaquina,
  fecharDeslocamento,
  lancarDiaDaMaquina,
  listarDiarioDasMaquinas,
  listarMaquinasDoServico,
  listarServicosConcluidos,
  novoOperationIdDoDiario,
} from "@/services/maquinasServicoService";
import { alterarNoAparelho, avisarGuardado, comOsDoAparelho, excluirDoAparelho, soNoAparelho } from "@/services/lancamentosNoAparelhoService";
import { TIPO_ABASTECIMENTO, TIPO_DIARIO_MAQUINA } from "@/lib/offline/sincronizacao/tiposDeEnvio";
import { MENSAGEM_DO_REGISTRO } from "./regrasDoServico";
import { digitadoComVirgula } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

export { comoLista };

/** O deslocamento que ainda não subiu, com a chegada. @param {any} p @param {{ horaFim?: string|null, leituraFim?: unknown, confirmarSalto?: boolean }} chegada */
const comAChegada = (p, chegada) => ({
  ...p,
  corpo: {
    ...p.corpo,
    ...(chegada.horaFim ? { hora_fim: String(chegada.horaFim) } : {}),
    ...(chegada.leituraFim ? { horimetro_final: digitadoComVirgula(String(chegada.leituraFim)).replace(/\./g, "").replace(",", ".") } : {}),
    ...(chegada.confirmarSalto ? { confirmar_salto: true } : {}),
  },
});

/** O abastecimento que ainda não subiu (D-PROD-760), no formato do diário. @param {any} p @param {string} fazenda */
const abastecimentoNoDiario = (p, fazenda) =>
  p?.corpo?.empresa_id === fazenda && p.corpo.maquina_servico_id
    ? {
        tipo: "abastecimento",
        maquina_servico_id: p.corpo.maquina_servico_id,
        bem_id: p.corpo.bem_id,
        data: p.corpo.data_operacional,
        litros: p.corpo.quantidade,
        leitura: p.corpo.medidor_leitura,
        operador_id: p.corpo.responsavel_id,
        operador_nome: p.tela?.responsavel_nome ?? null,
        produto_id: p.corpo.produto_id,
        produto_nome: p.tela?.produto?.nome ?? null,
        observacao: p.corpo.observacao,
      }
    : null;

/**
 * Os dados das máquinas do serviço da fazenda (artefato: AZ): as máquinas de todos os serviços (`escala`), o diário
 * delas (`diario`) e os serviços concluídos (`conclusoes`), com as ações de gravar. Toda gravação relê as três
 * listas e mostra o aviso de sucesso.
 *
 * - `escalar.mutate({ servico_id, area_id, tipo_atividade_id, bem_id, implemento_bem_id, operador_id, operador_nome })`
 * - `editar.mutate({ id, dados })` (trocar implemento/operador, ou `{ ativo: false }` para tirar)
 * - `lancarDia.mutate({ maquina_servico_id, tipo, data, …, operation_id })`
 * - `fecharDesloc.mutate({ id, horaFim, leituraFim, confirmarSalto })` (a hora e/ou a leitura do medidor na chegada)
 * - `concluir.mutate({ servico_id, servicos_ids, area_id, tipo_atividade_id, data, por_id, por_nome, observacao })`
 *   (`servicos_ids`: os lançamentos deste serviço que têm máquina ou diário, do mais novo ao mais antigo; quase sempre um só)
 * - D-PROD-644: `corrigirRegistro.mutate({ id, campos, confirmarSalto })` (só o que mudou; sem estorno visível) e
 *   `excluirRegistro.mutate(id)` (lógica: o que saiu do estoque volta por dentro)
 *
 * @param {string} fazenda o id da fazenda ("" sem fazenda: nada é lido)
 */
export function useMaquinasDoServico(fazenda) {
  const queryClient = useQueryClient();
  const ligado = Boolean(fazenda);
  const escala = useQuery({ queryKey: [RAIZ_ATIVIDADES, "maquinas-servico", fazenda], queryFn: () => listarMaquinasDoServico(fazenda).then(comoLista), enabled: ligado });
  const diario = useQuery({ queryKey: [RAIZ_ATIVIDADES, "diario-maquina", fazenda], queryFn: () => listarDiarioDasMaquinas(fazenda).then(comoLista).then((lista) => comOsDoAparelho(TIPO_DIARIO_MAQUINA, lista, { paraTela: (p) => (p?.tela?.empresa_id === fazenda ? p.corpo : null) })).then((lista) => comOsDoAparelho(TIPO_ABASTECIMENTO, lista, { paraTela: (p) => abastecimentoNoDiario(p, fazenda), doResultado: () => [] })), enabled: ligado });
  const conclusoes = useQuery({ queryKey: [RAIZ_ATIVIDADES, "servicos-concluidos", fazenda], queryFn: () => listarServicosConcluidos(fazenda).then(comoLista), enabled: ligado });

  const relerServicos = () => {
    queryClient.invalidateQueries({ queryKey: [RAIZ_ATIVIDADES, "servicos-concluidos", fazenda] });
    queryClient.invalidateQueries({ queryKey: [RAIZ_ATIVIDADES, "maquinas-servico", fazenda] });
    queryClient.invalidateQueries({ queryKey: [RAIZ_ATIVIDADES, "diario-maquina", fazenda] });
  };
  /** O que saiu pelo diário entra no custo da atividade: relê também os lançamentos. */
  const reler = () => {
    relerServicos();
    queryClient.invalidateQueries({ queryKey: [RAIZ_ATIVIDADES, "avulsos", fazenda] });
    queryClient.invalidateQueries({ queryKey: [RAIZ_ATIVIDADES, "processos", fazenda] });
  };

  const escalar = useMutation({
    /** @param {Record<string, any>} dados */
    mutationFn: (dados) => escalarMaquina(dados),
    onSuccess: () => {
      relerServicos();
      notifySuccess(t("common.sucesso", "Sucesso"), t("machinery.maquinaColocadaNoServico", "Máquina colocada no serviço."));
    },
  });
  const editar = useMutation({
    /** @param {{ id: string, dados: Record<string, any> }} vars */
    mutationFn: (vars) => editarMaquinaDoServico(vars.id, vars.dados),
    onSuccess: relerServicos,
    onError: (err) => notifyError(t("machinery.naoFoiPossivelGravar", "Não foi possível gravar"), getApiErrorMessage(err, t("machinery.tenteDeNovo", "Tente de novo."))),
  });
  const lancarDia = useMutation({
    /** @param {Record<string, any>} dados */
    mutationFn: (dados) =>
      lancarDiaDaMaquina({ ...dados, tela: { empresa_id: fazenda, bem_nome: (escala.data ?? []).find((m) => String(m.id) === String(dados?.maquina_servico_id))?.bem_nome ?? null } }),
    onSuccess: (resposta, dados) => {
      reler();
      if (avisarGuardado(resposta)) return;
      void invalidarEstoque(queryClient, fazenda);
      notifySuccess(t("common.sucesso", "Sucesso"), MENSAGEM_DO_REGISTRO[/** @type {keyof typeof MENSAGEM_DO_REGISTRO} */ (dados?.tipo)] || t("machinery.diaDaMaquinaGravado", "Dia da máquina gravado."));
    },
  });
  const fecharDesloc = useMutation({
    /** @param {{ id: string, horaFim?: string|null, leituraFim?: unknown, confirmarSalto?: boolean }} vars */
    mutationFn: (vars) => (soNoAparelho(vars.id) ? alterarNoAparelho(vars.id, (p) => comAChegada(p, vars)) : fecharDeslocamento(vars.id, vars)),
    onSuccess: (/** @type {any} */ resposta) => {
      relerServicos();
      if (avisarGuardado(resposta)) return;
      notifySuccess(t("common.sucesso", "Sucesso"), t("machinery.deslocamentoFechado", "Deslocamento fechado."));
    },
  });
  const concluir = useMutation({
    /** @param {Record<string, any>} dados */
    mutationFn: async ({ servicos_ids: ids, ...dados }) => {
      // Do lançamento mais novo ao mais antigo: a data antes de um deles é recusada antes de concluir qualquer outro.
      let conclusao = null;
      for (const id of ids?.length ? ids : [dados.servico_id]) conclusao = await concluirServico({ ...dados, servico_id: id });
      return conclusao;
    },
    onSuccess: () => {
      reler(); // a etapa do planejamento termina com o serviço
      notifySuccess(t("common.sucesso", "Sucesso"), t("machinery.servicoConcluido", "Serviço concluído."));
    },
  });

  const corrigirRegistro = useMutation({
    /** @param {{ id: string, campos: Record<string, any>, confirmarSalto?: boolean }} vars */
    mutationFn: (vars) => corrigirRegistroDoDiario(vars.id, vars.campos, { operationId: `corrigir-${novoOperationIdDoDiario()}`, confirmarSalto: vars.confirmarSalto }),
    onSuccess: () => {
      reler();
      void invalidarEstoque(queryClient, fazenda);
      notifySuccess(t("common.sucesso", "Sucesso"), t("machinery.registroCorrigido", "Registro corrigido."));
    },
  });
  const excluirRegistro = useMutation({
    /** @param {string} id */
    mutationFn: (id) => (soNoAparelho(id) ? excluirDoAparelho(id) : excluirRegistroDoDiario(id)),
    onSuccess: (_resposta, id) => {
      reler();
      if (!soNoAparelho(id)) void invalidarEstoque(queryClient, fazenda);
      notifySuccess(t("common.sucesso", "Sucesso"), t("machinery.registroExcluido", "Registro excluído."));
    },
  });

  return {
    reler,
    corrigirRegistro,
    excluirRegistro,
    fecharDesloc,
    conclusoes: /** @type {any[]} */ (conclusoes.data ?? []),
    concluir,
    escala: /** @type {any[]} */ (escala.data ?? []),
    diario: /** @type {any[]} */ (diario.data ?? []),
    carregando: escala.isLoading || diario.isLoading || conclusoes.isLoading,
    escalar,
    editar,
    lancarDia,
  };
}
