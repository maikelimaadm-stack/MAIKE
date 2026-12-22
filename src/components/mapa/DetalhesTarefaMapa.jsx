import { CORES_PRIORIDADE_TAREFA } from "@/lib/tarefas/prioridade";
import { versaoVista } from "@/lib/offline/versaoVista";
import React, { useEffect, useState } from "react";
import { CalendarClock, Check, CircleX, ClipboardList, FileText, History, MapPin, MessageSquare, Paperclip, Pause, Play, Plus, Repeat, RotateCcw, SquarePen, Trash2, UserMinus, UserPlus } from "lucide-react";
import { atualizarTarefa } from "@/services/tarefasMapaService";
import { apagarTarefa, tarefaTeveExecucao } from "@/services/exclusaoDeTarefaService";
import { confirmarExclusao } from "@/lib/maikeConfirmar";
import { excluirFotoGuardada, excluirFotosGuardadasDaTarefa, guardarFotosDaTarefa, enviarOuSepararFotos, EVENTO_TAREFA_COM_FOTOS_ENVIADAS, avisoDeFotosQueNaoCouberam } from "@/services/fotosDeTarefaAguardandoService";
import useFotosGuardadasDaTarefa from "@/hooks/useFotosGuardadasDaTarefa";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getMapaCachedData, refreshMapaCacheEntry } from "@/services/mapaCacheService";
import { toast } from "sonner";
import { formatarDia } from "@/lib/diaCivil";
import { useDiaCivil } from "@/hooks/useDiaCivil";
import { usePodeExcluirEventoTarefa } from "@/hooks/usePodeExcluirEventoTarefa";
import { LancLoteDialogo } from "@/components/lotes/LancamentoLoteUi";
import CascaDetalhe from "@/components/mapa/detalhes-lote/CascaDetalhe";
import LinhaDoTempo from "@/components/mapa/detalhes-lote/LinhaDoTempo";
import { Cartao, Celula, Chip, Grade, Linha, Nota, RodapePilulas, TituloBloco, Vazio } from "@/components/mapa/detalhes-lote/blocos";
import { VAZIO, rotuloDoDia } from "@/components/mapa/detalhes-lote/historicoDoPasto";
import { TONS } from "@/components/mapa/detalhes-lote/catalogo";
import FormularioTarefaMapa, { normalizeTaskPriority } from "./FormularioTarefaMapa";
import HistoricoTarefaPanel, { eventosAguardando, rotuloDoEvento, situacaoNaFila } from "./HistoricoTarefaPanel";
import AcoesTarefa from "./AcoesTarefa";
import ComentariosTarefa from "./ComentariosTarefa";
import { acoesPossiveis, estaAtrasada, formatarDuracao, normalizarStatus, tempoTrabalhadoSegundos } from "@/lib/tarefas/regrasDaTarefa";
import { podeAgirNaTarefa, useAcessoATarefas } from "@/lib/tarefas/permissoesDaTarefa";
import { AVISO_DA_TAREFA_AO_MAPA } from "@/lib/tarefas/avisoDaTarefaAoMapa";
import { acoesAguardandoDaTarefa } from "@/services/tarefasAcoesService";
import { eventosDaFilaDeEnvio } from "@/services/sincronizacaoService";
// Sem uso (o stub devolve null), como antes: a importação só mantém o arquivo
// alcançável (`gate:source-closure`) até ele sair junto com esta linha.
import TarefaResumoVisual from "./TarefaResumoVisual";
import FotosTarefaGaleria from "@/components/tarefas/FotosTarefaGaleria";
import "@/styles/mk-dp-tarefa.css";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { abrirVinculos } from "@/lib/vinculos/vinculosBus";
import { t, tn } from "@/lib/i18n";
import { mostrarGravado } from "@/lib/i18n/gravados";

/*
 * Detalhe da TAREFA aberto pelo mapa no desenho do Detalhes do Lote v12
 * (D-PROD-220, tela `telaTarefa`): a casca de uma tela (`CascaDetalhe`)
 * publica o título (a tarefa) e o sub "Detalhes da tarefa" no cabeçalho do
 * diálogo — no lugar do `setTitulo("Tarefa: …")` da D-PROD-118 — e o corpo
 * segue a ordem do v12:
 *   cartão da tarefa (tipo base · local, chip do status)
 *   › Informações da tarefa (grade; o que o MAIKE tem a mais entra no fim:
 *     Tipo base quando difere do tipo de tarefa, Coordenadas)
 *   › Descrição (descrição, Observações, Obs. conclusão)
 *   › Fotos (a galeria de hoje, só com foto)
 *   › Comentários (D-PROD-398: texto, foto e áudio — ComentariosTarefa)
 *   › Últimos eventos (linha do tempo; "Ver histórico" abre o histórico completo)
 *   › rodapé: os botões do andamento (AcoesTarefa) e as pílulas Editar · Excluir.
 * D-PROD-398 (Fatia 3): o "Registrar evento" e o "Concluir" antigos (que
 * mandavam `status` no PATCH) saíram: o estado muda pelas ações (Iniciar,
 * Pausar, Retomar, Concluir, Reabrir, Cancelar), que funcionam sem internet, e o
 * recado solto virou comentário. Editar só para quem gerencia as tarefas e
 * Excluir só para quem pode excluir (as regras do servidor). A grade mostra o
 * prazo com hora, os responsáveis e o tempo trabalhado; o selo ATRASADA vai ao
 * lado do status. Os diálogos são irmãos da casca porque vão por portal.
 * D-PROD-266 (etapa 1): o "Excluir" do evento no "Ver histórico" só aparece
 * para quem o servidor deixa excluir (administrador real ou `is_admin`,
 * `usePodeExcluirEventoTarefa`), seja o detalhe aberto pelo mapa ou pela
 * Gestão de Tarefas.
 */

/** Últimos eventos no corpo; o histórico inteiro fica no "Ver histórico". */
const ULTIMOS_EVENTOS = 5;

/** Chip do status com as cores do v12 (`.v11-chip--t0…t3`), em mk-dp-tarefa.css. */
const CLASSE_DO_STATUS = {
  Pendente: "mk-dp-tarefa__status--pendente",
  "Em Andamento": "mk-dp-tarefa__status--andamento",
  // D-PROD-398: parada espera como a pendente (âmbar).
  Pausada: "mk-dp-tarefa__status--pendente",
  Concluída: "mk-dp-tarefa__status--concluida",
  Cancelada: "mk-dp-tarefa__status--cancelada",
};

/** Mesma paleta dos marcadores e do resumo. */
const COR_PRIORIDADE = CORES_PRIORIDADE_TAREFA;

/** Prazo vencido de tarefa em aberto (v12: o valor do Prazo em vermelho). */
// O vermelho de atraso do v12 (COR_INVESTIGAR), o mesmo da pesagem atrasada do Detalhes do Lote.
const COR_PRAZO_VENCIDO = TONS.investigar.texto;

/** Ícone de cada evento do histórico (os nomes que o servidor aceita); outro nome: relógio. */
const ICONE_DO_EVENTO = {
  Criação: Plus,
  Edição: SquarePen,
  "Mudança de Local": MapPin,
  "Mudança de Status": Repeat,
  Registro: FileText,
  Conclusão: Check,
  Cancelamento: CircleX,
  Comentário: MessageSquare,
  // D-PROD-392/394: os eventos das ações, dos responsáveis, do prazo e dos anexos.
  Início: Play,
  Pausa: Pause,
  Retomada: Play,
  Reabertura: RotateCcw,
  "Responsável incluído": UserPlus,
  "Responsável removido": UserMinus,
  "Prazo alterado": CalendarClock,
  Anexo: Paperclip,
  "Anexo removido": Paperclip,
};

/** Selo ATRASADA (o vermelho do prazo vencido, fundo claro). */
const ESTILO_ATRASADA = Object.freeze({ background: "#fee2e2", color: COR_PRAZO_VENCIDO, fontWeight: 700 });

/** Atualiza o tempo trabalhado na tela a cada minuto (tarefa em andamento). */
const UM_MINUTO = 60 * 1000;

/** D-PROD-398: ações da tarefa ainda no celular (para o histórico mostrar "Aguardando envio"). */
const CHAVE_ACOES_AGUARDANDO = "acoes-aguardando-tarefa";

const RE_DIA = /^\d{4}-\d{2}-\d{2}$/;
/** @param {number} n */
const doisDigitos = (n) => String(n).padStart(2, "0");

/**
 * Dia (AAAA-MM-DD) de uma data da tarefa. Os campos de DIA (`data_pedido`,
 * `data_prevista`, `data_conclusao`) já chegam como "AAAA-MM-DD" e ficam como
 * estão — `new Date("2026-11-10")` é meia-noite em UTC e virava 09/11 no fuso
 * do Brasil. Os INSTANTES (`data_inicio`, `data_evento`, `created_date`) viram
 * o dia no relógio do aparelho, como antes.
 * @param {unknown} valor
 * @returns {string | null}
 */
function diaDe(valor) {
  if (valor == null || valor === "") return null;
  if (typeof valor === "string" && RE_DIA.test(valor.trim())) return valor.trim();
  const d = new Date(/** @type {string | number | Date} */ (valor));
  if (Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${doisDigitos(d.getMonth() + 1)}-${doisDigitos(d.getDate())}`;
}

/**
 * "10/11/2026"; sem data, "—"; texto que não é data aparece como veio (como antes).
 * @param {unknown} valor
 */
function dataBR(valor) {
  const dia = diaDe(valor);
  if (dia) return formatarDia(dia);
  return typeof valor === "string" && valor.trim() ? valor : VAZIO;
}

/** Instante de um evento para ordenar (sem data: o mais antigo). @param {any} item */
const instanteDoEvento = (item) => new Date(item?.data_evento || item?.created_date || 0).getTime() || 0;

/**
 * Eventos desta tarefa, o mais recente primeiro (mesma regra de antes).
 * @param {any} lista
 * @param {string} tarefaId
 * @returns {any[]}
 */
const eventosDaTarefa = (lista, tarefaId) =>
  (Array.isArray(lista) ? lista : []).filter((item) => item.tarefa_id === tarefaId).sort((a, b) => instanteDoEvento(b) - instanteDoEvento(a));

/**
 * Linha do tempo do v12 com os eventos dados (já em ordem): um grupo por dia
 * ("12 NOV. 2026"), um cartão por evento com ícone, nome e a linha "Detalhe".
 * @param {any[]} eventos
 */
function diasDosEventos(eventos) {
  /** @type {Array<{ chave: string, rotulo: string, cartoes: Array<{ chave: string, Icone: import("lucide-react").LucideIcon, titulo: string, linhas: Array<{ rotulo: string, valor: string }> }> }>} */
  const dias = [];
  eventos.forEach((item, i) => {
    const dia = diaDe(item?.data_evento || item?.created_date);
    const chave = dia || "sem-data";
    let grupo = dias[dias.length - 1];
    if (!grupo || grupo.chave !== chave) {
      grupo = { chave, rotulo: rotuloDoDia(dia), cartoes: [] };
      dias.push(grupo);
    }
    const autor = typeof item?.autor_nome === "string" ? item.autor_nome.trim() : "";
    grupo.cartoes.push({
      chave: String(item?.id ?? `evento-${i}`),
      Icone: ICONE_DO_EVENTO[item?.evento] || History,
      titulo: rotuloDoEvento(item?.evento) || t("activities.evento", "Evento"),
      linhas: [
        { rotulo: t("activities.detalhe", "Detalhe"), valor: item?.descricao || VAZIO },
        // D-PROD-398: quem fez, e a ação que ainda está no celular.
        ...(autor ? [{ rotulo: t("activities.por", "Por"), valor: autor }] : []),
        ...(item?._aguardando ? [{ rotulo: t("common.situacao", "Situação"), valor: situacaoNaFila(item) }] : []),
      ],
    });
  });
  return dias;
}

/** @param {unknown} v */
const textoLimpo = (v) => (typeof v === "string" ? v.trim() : v == null ? "" : String(v));
/** @param {string} v */
const comparavel = (v) => v.toLocaleLowerCase("pt-BR");
/** @param {unknown} v */
const coordenada = (v) => (typeof v === "number" && Number.isFinite(v) ? v.toFixed(6) : String(v));

/**
 * @param {{
 *   tarefa: any,
 *   onClose?: () => void,
 *   onSaved?: (tarefa: any) => void,
 *   onRequestSelectLocation?: any,
 *   hoje?: string | null,
 *   fuso?: string | null,
 * }} props
 *   `onClose`: aceito por compatibilidade (a tela não se fecha sozinha).
 *   `hoje`: dia civil da fazenda (AAAA-MM-DD), o mesmo do mapa, para o prazo
 *   vencido; sem ele, o dia do relógio do aparelho.
 *   `fuso`: o fuso da fazenda (D-PROD-567), para a hora do prazo; sem ele, o padrão das tarefas.
 */
/**
 * D-PROD-321: `onExcluida` — a tarefa foi excluída aqui (o "Excluir" saiu da grade antiga para os detalhes).
 */
export default function DetalhesTarefaMapa({ tarefa, onSaved, onRequestSelectLocation, hoje = null, fuso = null, onExcluida = null, onVoltar = null, anim = null }) {
  const queryClient = useQueryClient();
  const [currentTarefa, setCurrentTarefa] = useState(tarefa);
  const diaDoAparelho = useDiaCivil(null);
  const podeExcluirEvento = usePodeExcluirEventoTarefa();
  // D-PROD-398: quem gerencia, quem pode excluir e quem é responsável (as regras do servidor).
  const acesso = useAcessoATarefas();
  const [showEdit, setShowEdit] = useState(false);
  const [excluindo, setExcluindo] = useState(false);
  // D-PROD-419: o servidor já disse que esta tarefa tem execução (a tela tinha dados velhos): não chama de novo.
  const [servidorDisseComExecucao, setServidorDisseComExecucao] = useState(false);
  // D-PROD-419: cada toque em "Cancelar tarefa" no aviso abre a janela do cancelamento (AcoesTarefa).
  const [pedidoDeCancelar, setPedidoDeCancelar] = useState(0);
  // D-PROD-324: fotos desta tarefa tiradas sem internet, guardadas no aparelho esperando a internet: aparecem na
  // galeria (abrem em tela cheia) e podem ser excluídas antes de subir.
  const fotosGuardadas = useFotosGuardadasDaTarefa(tarefa?.id);
  const excluirGuardada = async (chave) => {
    const ok = await confirmarExclusao(t("activities.excluirEstaFotoElaAindaNaoFoi", "Excluir esta foto? Ela ainda não foi enviada e sai do celular."));
    if (ok) await excluirFotoGuardada(chave);
  };
  const [showHistorico, setShowHistorico] = useState(false);
  const [agora, setAgora] = useState(() => Date.now());

  useEffect(() => {
    setCurrentTarefa(tarefa);
  }, [tarefa]);

  // D-PROD-335: a foto guardada subiu com a tela aberta: ela sai da galeria "aguardando envio" e entra nas fotos da
  // tarefa (antes sumia da tela, e editar em seguida a apagava do servidor).
  useEffect(() => {
    const aoEnviar = (/** @type {any} */ evento) => {
      const nova = (evento?.detail?.tarefas ?? []).find((t) => t?.id && t.id === tarefa?.id);
      // D-PROD-358: e a versão nova (a foto que subiu mudou a tarefa no servidor); senão a edição seguinte nesta tela
      // daria um falso "alterado por outra pessoa".
      if (nova) {
        setCurrentTarefa((atual) => ({
          ...atual,
          fotos: Array.isArray(nova.fotos) ? nova.fotos : atual?.fotos,
          ...(typeof nova.updated_date === 'string' && !nova._isOffline ? { updated_date: nova.updated_date } : {}),
        }));
      }
    };
    window.addEventListener(EVENTO_TAREFA_COM_FOTOS_ENVIADAS, aoEnviar);
    return () => window.removeEventListener(EVENTO_TAREFA_COM_FOTOS_ENVIADAS, aoEnviar);
  }, [tarefa?.id]);

  /**
   * D-PROD-387: depois de gravar, o histórico desta tarefa é lido de novo: com internet, direto do servidor (a cópia
   * de menos de 60 s não tinha o evento novo); sem internet, com o evento que espera envio por cima.
   * @param {string} tarefaId @param {string|null|undefined} empresaId
   */
  const atualizarHistorico = (tarefaId, empresaId) => {
    queryClient.invalidateQueries({ queryKey: ["historico-tarefa-detalhe", tarefaId] });
    if (!navigator.onLine) return;
    refreshMapaCacheEntry('historicoTarefa', empresaId ?? currentTarefa.empresa_id, { force: true })
      .then((fresh) => {
        if (Array.isArray(fresh)) queryClient.setQueryData(["historico-tarefa-detalhe", tarefaId], eventosDaTarefa(fresh, tarefaId));
      })
      .catch(() => undefined);
  };

  const { data: historico = [], isLoading: loadingHistorico, isError: erroHistorico, error: causaErroHistorico, refetch: refetchHistorico } = useQuery({
    queryKey: ["historico-tarefa-detalhe", currentTarefa.id],
    queryFn: async () => {
      const cached = await getMapaCachedData('historicoTarefa', currentTarefa.empresa_id);

      if (navigator.onLine) {
        if (cached?.length) {
          refreshMapaCacheEntry('historicoTarefa', currentTarefa.empresa_id).then(fresh => {
            if (fresh?.length) {
              queryClient.setQueryData(["historico-tarefa-detalhe", currentTarefa.id], eventosDaTarefa(fresh, currentTarefa.id));
            }
          });
          return eventosDaTarefa(cached, currentTarefa.id);
        } else {
          const fresh = await refreshMapaCacheEntry('historicoTarefa', currentTarefa.empresa_id);
          return eventosDaTarefa(fresh, currentTarefa.id);
        }
      }

      return eventosDaTarefa(cached, currentTarefa.id);
    },
    // Sem initialData: com ele o React Query tratava a lista vazia como dado
    // novo e não buscava ao montar (staleTime), e os "Últimos eventos" abriam
    // vazios na primeira vez — a mesma correção da Gestão de Tarefas
    // (D-PROD-217). O padrão `= []` cobre o carregamento.
    staleTime: 60 * 1000
  });

  // D-PROD-398: ações feitas sem internet, ainda no celular ("Aguardando envio" no histórico).
  const { data: acoesNaFila = [] } = useQuery({
    queryKey: [CHAVE_ACOES_AGUARDANDO, currentTarefa.id],
    queryFn: async () => {
      const lista = await acoesAguardandoDaTarefa(currentTarefa.id);
      return Array.isArray(lista) ? lista : [];
    },
    enabled: Boolean(currentTarefa.id),
  });
  // A fila mudou (subiu, deu erro) ou a internet voltou: lê de novo as ações e os comentários na fila.
  useEffect(() => {
    const reler = () => queryClient.invalidateQueries({ queryKey: [CHAVE_ACOES_AGUARDANDO, currentTarefa.id] });
    let eventos = ["online"];
    try {
      eventos = [...eventosDaFilaDeEnvio(), "online"];
    } catch {
      /* só a volta da internet */
    }
    eventos.forEach((e) => window.addEventListener(e, reler));
    return () => eventos.forEach((e) => window.removeEventListener(e, reler));
  }, [queryClient, currentTarefa.id]);

  // D-PROD-398: em andamento, o tempo trabalhado anda na tela a cada minuto.
  const emAndamento = normalizarStatus(textoLimpo(currentTarefa.status)) === "Em Andamento";
  useEffect(() => {
    if (!emAndamento) return undefined;
    setAgora(Date.now());
    const relogio = setInterval(() => setAgora(Date.now()), UM_MINUTO);
    return () => clearInterval(relogio);
  }, [emAndamento]);

  const prioridade = normalizeTaskPriority(currentTarefa?.prioridade);

  const updateMutation = useMutation({
    /** @param {{ id: string, data: any, pendingImageFiles?: File[] }} variaveis */
    mutationFn: async ({ id, data, pendingImageFiles = [] }) => {
      // D-PROD-324: sem internet a alteração vai para a fila e as fotos novas ficam guardadas no aparelho (sobem
      // sozinhas quando a internet voltar).
      // D-PROD-330: com o sinal fraco (o envio da foto falha por falta de rede), a foto também fica guardada.
      const { urls: uploadedUrls, paraGuardar } = await enviarOuSepararFotos(pendingImageFiles);
      const finalData = uploadedUrls.length > 0
        ? { ...data, fotos: [...(data.fotos || []), ...uploadedUrls] }
        : data;
      const mudouLocal = data.coordenadas?.lat !== currentTarefa?.coordenadas?.lat || data.coordenadas?.lng !== currentTarefa?.coordenadas?.lng;
      const mudouStatus = data.status && data.status !== currentTarefa?.status;
      const evento = mudouLocal ?
      "Mudança de Local" :
      finalData.status === "Concluída" && mudouStatus ?
      "Conclusão" :
      finalData.status === "Cancelada" && mudouStatus ?
      "Cancelamento" :
      mudouStatus ?
      "Mudança de Status" :
      "Edição";
      const descricao = mudouLocal ?
      "Local da tarefa alterado no mapa." :
      finalData.status === "Concluída" && mudouStatus ?
      "Tarefa concluída pelo mapa." :
      finalData.status === "Cancelada" && mudouStatus ?
      "Tarefa cancelada pelo mapa." :
      mudouStatus ?
      `Status alterado para ${finalData.status}.` :
      "Tarefa editada.";
      const atualizada = await atualizarTarefa(
        id,
        {
          ...finalData,
          // D-PROD-358: a versão da tarefa que a pessoa viu; o servidor só grava se ela ainda está nela.
          ...versaoVista(currentTarefa),
          historico_evento: evento,
          historico_descricao: descricao,
          historico_data_evento: new Date().toISOString(),
        },
        // D-PROD-335: a foto que subiu sozinha enquanto a tela estava aberta não é apagada.
        { fotosDaTela: currentTarefa?.fotos }
      );
      // D-PROD-338: as fotos que não couberam no celular viram aviso (a tarefa já foi salva).
      const guardadas = paraGuardar.length ? await guardarFotosDaTarefa(id, paraGuardar) : 0;
      return { ...atualizada, _fotosPerdidas: paraGuardar.length - guardadas };
    },
    onSuccess: (updated) => {
      // Otimista no mapa e nas listas
      const empresaId = updated?.empresa_id || currentTarefa?.empresa_id;
      if (empresaId) {
        queryClient.setQueryData(["mapa-tarefas", empresaId], (/** @type {any[] | undefined} */ old = []) => (old || []).map((t) => t.id === updated.id ? updated : t));
      }
      queryClient.invalidateQueries({ queryKey: ["mapa-tarefas"] });
      queryClient.invalidateQueries({ queryKey: ["tarefas-mapa"] });
      queryClient.invalidateQueries({ queryKey: ["gestao-tarefas-unificada"] });
      atualizarHistorico(updated?.id ?? currentTarefa.id, empresaId);
      const { _fotosPerdidas: fotosPerdidas, ...semMarca } = updated ?? {};
      // D-PROD-387: soma ao que a tela já tem (sem internet, a cópia pode não ter a tarefa e a volta vir só com o mudado)
      setCurrentTarefa((antes) => ({ ...antes, ...semMarca }));
      window.dispatchEvent(new CustomEvent("atualizar-mapa", { detail: AVISO_DA_TAREFA_AO_MAPA }));
      toast.success(updated?._isOffline ? t("activities.alteracaoSalvaNoAparelhoVaiAoServidor", "Alteração salva no aparelho — vai ao servidor quando a internet voltar.") : t("activities.tarefaAtualizada", "Tarefa atualizada."));
      const avisoFotos = avisoDeFotosQueNaoCouberam(fotosPerdidas ?? 0);
      if (avisoFotos) toast.warning(avisoFotos);
      setShowEdit(false);
      onSaved?.(updated);
    },
    onError: (err) => {
      toast.error(t("activities.erroAoSalvar", "Erro ao salvar: {{message}}", { message: err?.message || t("activities.tenteNovamente", "Tente novamente") }));
    }
  });

  /**
   * D-PROD-398: depois de uma ação (Iniciar, Pausar…): a tela já mostra a tarefa como ficou (do servidor ou, sem
   * internet, a cópia do aparelho), as listas e o mapa releem, e o histórico também.
   * @param {any} nova @param {'enviado'|'aguardando'} _estado
   */
  const aposAcao = (nova, _estado) => {
    const atualizada = { ...currentTarefa, ...(nova ?? {}) };
    const empresaId = atualizada.empresa_id;
    if (empresaId) {
      queryClient.setQueryData(["mapa-tarefas", empresaId], (/** @type {any[] | undefined} */ old = []) => (old || []).map((t) => (t.id === atualizada.id ? { ...t, ...atualizada } : t)));
    }
    queryClient.invalidateQueries({ queryKey: ["mapa-tarefas"] });
    queryClient.invalidateQueries({ queryKey: ["tarefas-mapa"] });
    queryClient.invalidateQueries({ queryKey: ["gestao-tarefas-unificada"] });
    queryClient.invalidateQueries({ queryKey: [CHAVE_ACOES_AGUARDANDO, atualizada.id] });
    atualizarHistorico(atualizada.id, empresaId);
    setCurrentTarefa(atualizada);
    setAgora(Date.now());
    window.dispatchEvent(new CustomEvent("atualizar-mapa", { detail: AVISO_DA_TAREFA_AO_MAPA }));
    onSaved?.(atualizada);
  };

  /** Comentou ou excluiu anexo: o histórico ganha a linha nova. */
  const aposComentario = () => {
    atualizarHistorico(currentTarefa.id, currentTarefa.empresa_id);
  };

  // ── O que a tela mostra (só apresentação; os dados são os mesmos de antes) ──
  const titulo = textoLimpo(currentTarefa.titulo);
  // D-PROD-398: "Em andamento", "em_andamento"… viram a grafia oficial.
  const status = textoLimpo(normalizarStatus(textoLimpo(currentTarefa.status)) || currentTarefa.status);
  const encerrada = status === "Concluída" || status === "Cancelada";
  const tipoDaTarefa = textoLimpo(currentTarefa.tipo_tarefa_nome) || textoLimpo(currentTarefa.tipo);
  const tipoBase = textoLimpo(currentTarefa.tipo);
  const mostrarTipoBase = Boolean(tipoBase) && comparavel(tipoBase) !== comparavel(tipoDaTarefa);
  const local = textoLimpo(currentTarefa.area_nome) || textoLimpo(currentTarefa.lote_nome);
  const areaLocal = [local, textoLimpo(currentTarefa.setor_nome)].filter(Boolean).join(" · ") || VAZIO;
  const solicitante = textoLimpo(currentTarefa.solicitante) || textoLimpo(currentTarefa.responsavel_geral);
  // D-PROD-398: mais de um responsável (os nomes); sem a lista nova, o responsável de antes.
  const nomesResponsaveis = (Array.isArray(currentTarefa.responsaveis) ? currentTarefa.responsaveis : [])
    .map((r) => textoLimpo(r?.nome))
    .filter(Boolean);
  const responsavel = nomesResponsaveis.length ? nomesResponsaveis.join(", ") : textoLimpo(currentTarefa.responsavel);
  const solicitanteResponsavel = solicitante || responsavel ? `${solicitante || VAZIO} / ${responsavel || VAZIO}` : VAZIO;
  // Vencido = o dia do prazo já passou (vencer hoje ainda não é atraso). D-PROD-398: com hora no prazo, no dia do
  // prazo passa a valer a hora (`estaAtrasada`, no fuso da fazenda).
  const diaDoPrazo = diaDe(currentTarefa.data_prevista);
  const horaDoPrazo = /^\d{2}:\d{2}$/.test(textoLimpo(currentTarefa.hora_prevista)) ? textoLimpo(currentTarefa.hora_prevista) : "";
  const diaDeHoje = hoje || diaDoAparelho;
  const prazoVencido =
    Boolean(diaDoPrazo) && !encerrada && (diaDoPrazo < diaDeHoje || (diaDoPrazo === diaDeHoje && Boolean(horaDoPrazo) && estaAtrasada({ ...currentTarefa, status }, agora, fuso || undefined)));
  const textoPrazo = diaDoPrazo && horaDoPrazo ? t("activities.as", "{{data_prevista}} às {{horaDoPrazo}}", { data_prevista: dataBR(currentTarefa.data_prevista), horaDoPrazo }) : dataBR(currentTarefa.data_prevista);
  // D-PROD-398: tempo trabalhado (somado no servidor + o trecho aberto agora), depois que a tarefa começou.
  const comecou = Boolean(currentTarefa.data_inicio) || Number(currentTarefa.trabalhado_segundos) > 0 || Boolean(currentTarefa.em_andamento_desde);
  const tempoTrabalhado = comecou ? formatarDuracao(tempoTrabalhadoSegundos(currentTarefa, agora)) : "";
  const coord = currentTarefa.coordenadas;
  const coordenadas = coord && coord.lat != null && coord.lng != null ? `${coordenada(coord.lat)}, ${coordenada(coord.lng)}` : "";
  const descricao = textoLimpo(currentTarefa.descricao);
  const observacoes = textoLimpo(currentTarefa.observacoes);
  const obsConclusao = textoLimpo(currentTarefa.observacoes_conclusao);
  // Mesma conta da galeria (`fotos` + o legado `anexos_urls`): sem foto ela não desenha nada.
  const temFotos = [...(currentTarefa.fotos || []), ...(currentTarefa.anexos_urls || [])].filter(Boolean).length > 0;
  // D-PROD-398: as ações ainda no celular entram no topo, com "Aguardando envio".
  const aguardando = eventosAguardando(acoesNaFila, currentTarefa.id, acesso?.nomeUsuario || null);
  const ultimosDias = diasDosEventos([...aguardando, ...historico].slice(0, ULTIMOS_EVENTOS));

  // D-PROD-419: a tarefa já teve execução (pelo histórico e pelas ações ainda no celular)? O servidor não deixa apagar.
  const teveExecucao = servidorDisseComExecucao || tarefaTeveExecucao([...aguardando, ...historico]);

  /**
   * D-PROD-419 (complemento): um evento de execução foi apagado pelo histórico — a recusa guardada do servidor deixa
   * de valer; o "Excluir" volta a seguir o histórico (se ainda sobrar execução nele, continua explicando) e, se não
   * sobrar, pergunta ao servidor de novo.
   * @param {{ evento?: unknown }|null|undefined} item
   */
  const aposExcluirEvento = (item) => {
    if (tarefaTeveExecucao([item])) setServidorDisseComExecucao(false);
  };

  /** O que a tela faz depois que a tarefa saiu (do servidor ou só do celular). */
  const aposSair = async () => {
    // D-PROD-387: as fotos dela guardadas no celular saem junto (ficavam presas tentando subir)
    await excluirFotosGuardadasDaTarefa(currentTarefa.id);
    queryClient.invalidateQueries({ queryKey: ["tarefas-mapa"] });
    queryClient.invalidateQueries({ queryKey: ["mapa-tarefas"] });
    queryClient.invalidateQueries({ queryKey: ["gestao-tarefas-unificada"] });
    window.dispatchEvent(new CustomEvent("atualizar-mapa", { detail: AVISO_DA_TAREFA_AO_MAPA }));
    onExcluida?.(currentTarefa);
  };

  /**
   * D-PROD-419: a tarefa tem execução — explica e, se ainda dá para cancelar (e a pessoa pode), oferece o botão
   * "Cancelar tarefa" ali mesmo (abre a janela do motivo, a mesma do rodapé).
   */
  const explicarComExecucao = () => {
    if (status === "Cancelada") {
      toast.warning(t("activities.essaTarefaJaFoiFeitaTemExecucao2", "Essa tarefa já foi feita (tem execução). Ela não pode ser apagada. Ela já está cancelada."));
      return;
    }
    const podeCancelar = acoesPossiveis(status).includes("cancelar") && podeAgirNaTarefa(currentTarefa, acesso);
    toast.warning(t("activities.essaTarefaJaFoiFeitaTemExecucao", "Essa tarefa já foi feita (tem execução). Ela não pode ser apagada, só cancelada."), {
      duration: 10000,
      ...(podeCancelar ? { action: { label: t("activities.cancelarTarefa", "Cancelar tarefa"), onClick: () => setPedidoDeCancelar((n) => n + 1) } } : {}),
    });
  };

  // D-PROD-321: excluir a tarefa (antes, só pela grade antiga da Gestão de Tarefas).
  const excluir = async () => {
    if (excluindo) return;
    // D-PROD-419: com execução, nem pergunta nem chama o servidor (ele recusaria): explica.
    if (teveExecucao) {
      explicarComExecucao();
      return;
    }
    const ok = await confirmarExclusao(t("activities.excluirATarefaOHistoricoDelaTambem", "Excluir a tarefa \"{{titulo}}\"? O histórico dela também sai.", { titulo: titulo || t("activities.tarefa3", "Tarefa") }));
    if (!ok) return;
    setExcluindo(true);
    try {
      const resultado = await apagarTarefa(currentTarefa.id);
      if (resultado === "com_execucao") {
        setServidorDisseComExecucao(true);
        atualizarHistorico(currentTarefa.id, currentTarefa.empresa_id);
        explicarComExecucao();
        return;
      }
      await aposSair();
      if (resultado === "so_no_celular") toast.success(t("activities.essaTarefaAindaNaoTinhaSidoEnviada", "Essa tarefa ainda não tinha sido enviada. Ela foi apagada do celular."));
      else if (resultado === "ja_apagada") toast.info(t("activities.essaTarefaJaTinhaSidoApagada", "Essa tarefa já tinha sido apagada."));
      else toast.success(t("activities.tarefaExcluida", "Tarefa excluída."));
    } catch (erro) {
      toast.error(t("activities.erroAoExcluir", "Erro ao excluir: {{erro}}", { erro: getApiErrorMessage(erro, t("activities.tenteNovamente", "Tente novamente")) }));
    } finally {
      setExcluindo(false);
    }
  };
  // D-PROD-398: Editar só para quem gerencia; Excluir só para quem pode excluir (as regras do servidor).
  const pilulas = [
    acesso?.gerencia ? { chave: "editar", rotulo: t("common.editar", "Editar"), icone: SquarePen, onClick: () => setShowEdit(true), title: t("activities.editarTarefa", "Editar tarefa") } : null,
    acesso?.podeExcluir ? { chave: "vinculos", rotulo: t("common.vinculos", "Vínculos"), icone: ICONE_DA_ACAO.vinculos.web, onClick: () => abrirVinculos({ entidade: "LancamentoTarefa", id: String(currentTarefa.id), nome: titulo }) } : null,
    acesso?.podeExcluir ? { chave: "excluir", rotulo: t("common.excluir", "Excluir"), icone: Trash2, onClick: excluir, desabilitado: excluindo, title: t("activities.excluirTarefa", "Excluir tarefa") } : null,
  ].filter(Boolean);
  const rodape = (
    <>
      <AcoesTarefa tarefa={{ ...currentTarefa, status }} acesso={acesso} onFeito={aposAcao} pedidoDeCancelar={pedidoDeCancelar} />
      {pilulas.length ? (
        // A regra de quem vê é a do servidor (acima), fora da leitura do texto do botão.
        <div data-permissao-explicita="">
          <RodapePilulas rotulo={t("activities.acoesDaTarefa", "Ações da tarefa")} itens={pilulas} />
        </div>
      ) : null}
    </>
  );

  let eventos;
  if (loadingHistorico) {
    eventos = (
      <div role="status" className="mk-dp-hist__estado">
        {t("activities.carregandoHistorico", "Carregando histórico...")}
      </div>
    );
  } else if (erroHistorico && !historico.length) {
    eventos = (
      <div role="alert" className="mk-dp-hist__estado">
        {t("activities.naoFoiPossivelCarregarOHistorico", "Não foi possível carregar o histórico.")}
      </div>
    );
  } else if (ultimosDias.length) {
    eventos = <LinhaDoTempo dias={ultimosDias} rotulo={t("activities.ultimosEventosDaTarefa", "Últimos eventos da tarefa")} />;
  } else {
    eventos = <Vazio icone={History}>{t("activities.nenhumEventoRegistrado", "Nenhum evento registrado.")}</Vazio>;
  }

  return (
    <>
      {/* D-PROD-325: aberta pela lista, a tarefa entra na MESMA janela (sem a lista atrás) e o ‹ volta para ela. */}
      <CascaDetalhe titulo={titulo} sub={t("activities.detalhesDaTarefa", "Detalhes da tarefa")} rodape={rodape} className="mk-dp-tarefa" onVoltar={onVoltar} anim={anim}>
        <Cartao
          icone={ClipboardList}
          titulo={titulo || t("activities.tarefa3", "Tarefa")}
          // "Manutenção · Pasto 04": a categoria (tipo base) cabe numa linha; o tipo de tarefa está na grade.
          sub={[tipoBase || tipoDaTarefa, local].filter(Boolean).join(" · ") || undefined}
          chip={
            status || prazoVencido ? (
              <>
                {status ? <Chip className={["mk-dp-tarefa__status", CLASSE_DO_STATUS[status]].filter(Boolean).join(" ")}>{mostrarGravado(status)}</Chip> : null}
                {prazoVencido ? (
                  <Chip className="mk-dp-tarefa__atrasada" style={ESTILO_ATRASADA} data-mk-atrasada="">
                    {t("activities.atrasada", "ATRASADA")}
                  </Chip>
                ) : null}
              </>
            ) : null
          }
        />

        <TituloBloco>{t("activities.informacoesDaTarefa", "Informações da tarefa")}</TituloBloco>
        <Cartao>
          <Grade>
            <Celula rotulo={t("activities.prioridade", "Prioridade")} valor={mostrarGravado(prioridade, "prioridade").toUpperCase()} bolinha={COR_PRIORIDADE[prioridade]} />
            <Celula rotulo={t("activities.tipoDeTarefa", "Tipo de tarefa")} valor={tipoDaTarefa || VAZIO} />
            <Celula rotulo={t("activities.grupo", "Grupo")} valor={textoLimpo(currentTarefa.grupo_atividade_nome) || VAZIO} />
            <Celula rotulo={t("activities.areaLocal", "Área/Local")} valor={areaLocal} />
            <Celula rotulo={t("activities.solicitanteResponsavel", "Solicitante / Responsável")} valor={solicitanteResponsavel} />
            <Celula rotulo={t("activities.dataDoPedido", "Data do pedido")} valor={dataBR(currentTarefa.data_pedido)} />
            <Celula
              rotulo={t("activities.prazo", "Prazo")}
              cor={prazoVencido ? COR_PRAZO_VENCIDO : null}
              valor={
                prazoVencido ? (
                  <>
                    {textoPrazo}
                    <span className="mk-dp-tarefa__leitor"> {t("activities.vencido", "(vencido)")}</span>
                  </>
                ) : (
                  textoPrazo
                )
              }
            />
            <Celula rotulo={t("activities.dataDeInicio", "Data de início")} valor={dataBR(currentTarefa.data_inicio)} />
            <Celula rotulo={t("activities.dataDeConclusao", "Data de conclusão")} valor={dataBR(currentTarefa.data_conclusao)} />
            {tempoTrabalhado ? <Celula rotulo={t("activities.tempoTrabalhado", "Tempo trabalhado")} valor={tempoTrabalhado} /> : null}
            {mostrarTipoBase ? <Celula rotulo={t("activities.tipoBase", "Tipo base")} valor={tipoBase} /> : null}
            {coordenadas ? <Celula rotulo={t("activities.coordenadas", "Coordenadas")} valor={coordenadas} /> : null}
          </Grade>
        </Cartao>

        <TituloBloco>{t("activities.descricao", "Descrição")}</TituloBloco>
        <Cartao className="mk-dp-tarefa__textos">
          <Linha rotulo={descricao || t("activities.semDescricao", "Sem descrição.")} quebra className={descricao ? "mk-dp-tarefa__descricao" : "mk-dp-tarefa__descricao mk-dp-tarefa__fraco"} />
          <Linha rotulo={t("common.observacoes", "Observações")} valor={observacoes || VAZIO} quebra />
          {obsConclusao ? <Linha rotulo={t("activities.obsConclusao", "Obs. conclusão")} valor={obsConclusao} quebra /> : null}
        </Cartao>

        {temFotos || fotosGuardadas.length > 0 ? (
          <>
            <TituloBloco>{t("common.fotos", "Fotos")}</TituloBloco>
            <div className="mk-dp-tarefa__fotos">
              <FotosTarefaGaleria tarefa={currentTarefa} guardadas={fotosGuardadas} onExcluirGuardada={excluirGuardada} />
            </div>
            {fotosGuardadas.length > 0 ? (
              <Nota data-mk-fotos-guardadas="">
                {tn("activities.fotosAguardandoEnvioSobeQuandoAInternet", { one: "1 foto aguardando envio — sobe quando a internet voltar.", other: "{{count}} fotos aguardando envio — sobe quando a internet voltar." }, { count: fotosGuardadas.length })}
              </Nota>
            ) : null}
          </>
        ) : null}

        <TituloBloco>{t("activities.comentarios", "Comentários")}</TituloBloco>
        <ComentariosTarefa tarefa={currentTarefa} acesso={acesso} onComentou={aposComentario} />

        <TituloBloco link={t("activities.verHistorico", "Ver histórico")} onLink={() => setShowHistorico(true)}>
          {t("activities.ultimosEventos", "Últimos eventos")}
        </TituloBloco>
        {eventos}
      </CascaDetalhe>

      <LancLoteDialogo open={showEdit} onOpenChange={setShowEdit} titulo={t("activities.editarTarefa", "Editar tarefa")} lotes={[{ nome: currentTarefa.titulo }]} largo>
            <FormularioTarefaMapa
              key={`${currentTarefa.id}-${currentTarefa.coordenadas?.lat || 'sem-lat'}-${currentTarefa.coordenadas?.lng || 'sem-lng'}`}
              tarefa={currentTarefa}
              onSubmit={(data, pendingImageFiles = []) => {
                const payload = {
                  ...data,
                  prioridade: normalizeTaskPriority(data.prioridade),
                  responsavel: data.responsavel || "",
                  responsavel_geral: data.responsavel_geral || "",
                  observacoes: data.observacoes || "",
                  coordenadas: data.coordenadas,
                };
                updateMutation.mutate({ id: data.id || currentTarefa.id, data: payload, pendingImageFiles });
              }}
              onCancel={() => setShowEdit(false)}
              onRequestSelectLocation={onRequestSelectLocation}
              externalSubmitting={updateMutation.isPending}
            />
      </LancLoteDialogo>

      <LancLoteDialogo open={showHistorico} onOpenChange={setShowHistorico} titulo={t("activities.historicoDaTarefa", "Histórico da tarefa")} lotes={[{ nome: currentTarefa.titulo }]} largo somenteLeitura>
        <HistoricoTarefaPanel
          tarefaId={currentTarefa.id}
          empresaId={currentTarefa.empresa_id ?? null}
          tarefaTitulo={currentTarefa.titulo}
          podeExcluir={podeExcluirEvento}
          historico={historico}
          aguardando={aguardando}
          carregando={loadingHistorico}
          erro={erroHistorico}
          causaDoErro={causaErroHistorico}
          onTentarDeNovo={() => refetchHistorico()}
          onEventoExcluido={aposExcluirEvento}
        />
      </LancLoteDialogo>

    </>
  );
}
