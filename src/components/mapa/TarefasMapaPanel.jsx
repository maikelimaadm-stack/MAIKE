import React, { useEffect, useState } from "react";
import { versaoVista } from "@/lib/offline/versaoVista";
import { listarTarefasDaEmpresa, criarTarefa, atualizarTarefa } from "@/services/tarefasMapaService";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { API_ERROR_CODES, getApiErrorMessage, hasApiErrorCode } from "@/apis/_core/ApiError";
import FormularioTarefaMapa, { normalizeTaskPriority } from "./FormularioTarefaMapa";
import ResumoTarefasMapa from "@/components/tarefas/ResumoTarefasMapa";
import { guardarFotosDaTarefa, enviarOuSepararFotos, avisoDeFotosQueNaoCouberam, EVENTO_TAREFA_COM_FOTOS_ENVIADAS } from "@/services/fotosDeTarefaAguardandoService";
import { useEmpresaSelecionadaId } from "@/hooks/useEmpresaSelecionadaId";
import { useAcessoATarefas } from "@/lib/tarefas/permissoesDaTarefa";
import { AVISO_DA_TAREFA_AO_MAPA } from "@/lib/tarefas/avisoDaTarefaAoMapa";
import { t } from "@/lib/i18n";

/**
 * @typedef {{ tarefa: any | null, voltarParaLista: boolean }} FormularioDaTarefa
 * `tarefa` nula = tarefa nova; `voltarParaLista` = ao sair, volta para a lista (senão fecha a janela: `onClose`).
 */

/**
 * D-PROD-321 — Tarefas, parte 2: o painel mostra o resumo em cartões (`ResumoTarefasMapa`, estilo dos detalhes do
 * lote) no lugar da grade de cadastro; tocar numa tarefa abre os detalhes (`onAbrirTarefa`); "Nova tarefa" usa
 * `onNovaTarefa` (o mapa descobre onde a pessoa está) ou, sem ele, abre o formulário com o local do painel.
 *
 * D-PROD-325: uma janela só. O formulário (nova ou editar) aparece NO LUGAR da lista, dentro da mesma janela do
 * mapa — sem uma segunda janela por cima e a lista aparecendo atrás. Quem tem a janela guarda o formulário aberto
 * (`formulario` + `onFormularioChange`): o cabeçalho troca para ✕ · ✓ no mesmo instante, e o painel pode ser
 * remontado sem perder a tela. Sem `formulario` (uso solto), o painel guarda sozinho (`openCreateOnMount`).
 *
 * @param {{
 *   areaId?: string, areaNome?: string, loteId?: string, loteNome?: string, pontoSuplId?: string,
 *   onClose?: () => void, initialCoordinates?: any, openCreateOnMount?: boolean, initialDraft?: any,
 *   onRequestSelectLocation?: (draft: any) => void, onAbrirTarefa?: ((t: any) => void) | null,
 *   onNovaTarefa?: (() => void) | null, hoje?: string, fuso?: string | null,
 *   formulario?: FormularioDaTarefa | null, onFormularioChange?: (f: FormularioDaTarefa | null) => void,
 *   anim?: "empurrar" | "voltar" | null, idsDoMapa?: Set<string> | null,
 * }} props
 */
export default function TarefasMapaPanel({ areaId, areaNome, loteId, loteNome, pontoSuplId, onClose, initialCoordinates, openCreateOnMount = false, initialDraft = null, onRequestSelectLocation, onAbrirTarefa = null, onNovaTarefa = null, hoje = undefined, fuso = null, formulario = undefined, onFormularioChange = undefined, anim = null, idsDoMapa = null }) {
  const controlado = formulario !== undefined;
  const [interno, setInterno] = useState(/** @returns {FormularioDaTarefa | null} */ () => (openCreateOnMount ? { tarefa: initialDraft?.id ? initialDraft : null, voltarParaLista: false } : null));
  useEffect(() => {
    if (!controlado && openCreateOnMount) setInterno({ tarefa: initialDraft?.id ? initialDraft : null, voltarParaLista: false });
  }, [controlado, openCreateOnMount, initialCoordinates, initialDraft]);
  const form = controlado ? formulario : interno;
  const showForm = Boolean(form);
  // D-PROD-358: a foto guardada que subiu com o formulário aberto muda a versão da tarefa no servidor; o formulário passa
  // a usar a nova (senão salvar daria um falso "alterado por outra pessoa").
  const [versoesNovas, setVersoesNovas] = useState(/** @type {Record<string, string>} */ ({}));
  useEffect(() => {
    const aoEnviar = (/** @type {any} */ evento) => {
      const novas = {};
      for (const t of evento?.detail?.tarefas ?? []) {
        if (t?.id && typeof t.updated_date === "string" && !t._isOffline) novas[t.id] = t.updated_date;
      }
      if (Object.keys(novas).length) setVersoesNovas((atual) => ({ ...atual, ...novas }));
    };
    window.addEventListener(EVENTO_TAREFA_COM_FOTOS_ENVIADAS, aoEnviar);
    return () => window.removeEventListener(EVENTO_TAREFA_COM_FOTOS_ENVIADAS, aoEnviar);
  }, []);
  const tarefaDoFormulario = form?.tarefa || null;
  const editingTarefa = tarefaDoFormulario && versoesNovas[tarefaDoFormulario.id]
    ? { ...tarefaDoFormulario, updated_date: versoesNovas[tarefaDoFormulario.id] }
    : tarefaDoFormulario;
  /** @param {FormularioDaTarefa | null} f */
  const mudarFormulario = (f) => {
    if (controlado) onFormularioChange?.(f);
    else setInterno(f);
  };

  /** Sai do formulário: de volta à lista, ou fecha tudo se ele abriu direto pelo mapa. */
  const fecharFormulario = () => {
    if (form?.voltarParaLista) {
      mudarFormulario(null);
      return;
    }
    // A janela some com o formulário ainda nela (sem mostrar a lista no caminho).
    if (!controlado) setInterno(null);
    onClose?.();
  };

  const queryClient = useQueryClient();
  const empresaSelecionadaId = useEmpresaSelecionadaId();
  // D-PROD-398: quem usa o app (para o filtro "Minhas tarefas" da lista).
  const { usuarioId } = useAcessoATarefas();

  const { data: tarefasDaEmpresa = [], isLoading: loadingTarefas } = useQuery({
    queryKey: ['tarefas-mapa', empresaSelecionadaId, areaId, loteId, pontoSuplId],
    queryFn: async () => {
      let filtered = await listarTarefasDaEmpresa(empresaSelecionadaId, { order: '-updated_date' });
      if (areaId) filtered = filtered.filter((t) => t.area_id === areaId);
      // Etapa 5 (D-PROD-412): o `loteId` do mapa é o grupo do pasto; a tarefa guarda o grupo em `posicao_id`.
      if (loteId) filtered = filtered.filter((t) => t.posicao_id === loteId);
      if (pontoSuplId) filtered = filtered.filter((t) => t.ponto_suplementacao_id === pontoSuplId);
      return filtered;
    },
    enabled: !!empresaSelecionadaId,
    // Sem initialData: com ele o React Query trata a lista vazia como dado novo
    // e não busca ao montar (staleTime), então a Gestão de Tarefas abria vazia
    // na primeira vez (D-PROD-218). O padrão `= []` cobre o carregamento.
    staleTime: 60 * 1000,
  });
  // D-PROD-642: aberta pelo cartão da aba Tarefas com algum filtro do mapa ligado, a lista mostra as MESMAS tarefas que
  // o mapa filtrado (o número do cartão bate com a lista). Sem filtro, todas, como antes.
  const tarefas = React.useMemo(
    () => (idsDoMapa instanceof Set ? tarefasDaEmpresa.filter((t) => idsDoMapa.has(t?.id)) : tarefasDaEmpresa),
    [tarefasDaEmpresa, idsDoMapa],
  );

  // D-PROD-324 / D-PROD-330: sem internet — ou com o sinal fraco, quando o envio da foto falha por falta de rede —
  // as fotos ficam guardadas no aparelho e sobem sozinhas depois (`fotosDeTarefaAguardandoService`); a tarefa salva
  // do mesmo jeito (vai pela fila quando não há resposta).
  const createMutation = useMutation({
    mutationFn: async ({ data, pendingImageFiles = [] }) => {
      const { urls: uploadedUrls, paraGuardar } = await enviarOuSepararFotos(pendingImageFiles);
      const payload = uploadedUrls.length > 0 ? { ...data, fotos: [...(data.fotos || []), ...uploadedUrls] } : data;
      const criada = await criarTarefa({
        ...payload,
        historico_evento: 'Criação',
        historico_descricao: "Tarefa criada pelo mapa.",
        historico_data_evento: new Date().toISOString(),
      });
      const fotosGuardadas = paraGuardar.length ? await guardarFotosDaTarefa(criada.id, paraGuardar) : 0;
      return { ...criada, _fotosGuardadas: fotosGuardadas, _fotosPerdidas: paraGuardar.length - fotosGuardadas };
    },
    onSuccess: (criada) => {
      queryClient.invalidateQueries({ queryKey: ['tarefas-mapa'] });
      queryClient.invalidateQueries({ queryKey: ['mapa-tarefas'] });
      queryClient.invalidateQueries({ queryKey: ['gestao-tarefas-unificada'] });
      window.dispatchEvent(new CustomEvent('atualizar-mapa', { detail: AVISO_DA_TAREFA_AO_MAPA }));
      // D-PROD-319: sem internet a tarefa entra na fila de envio (com o id do aparelho) e sobe sozinha.
      toast.success(
        criada?._isOffline
          ? (criada?._fotosGuardadas ? t("activities.tarefaSalvaNoAparelhoComAsFotos", "Tarefa salva no aparelho com as fotos — vai ao servidor quando a internet voltar.") : t("activities.tarefaSalvaNoAparelhoVaiAoServidor", "Tarefa salva no aparelho — vai ao servidor quando a internet voltar."))
          : criada?._fotosGuardadas
            ? t("activities.tarefaCriadaAsFotosFicaramNoCelular", "Tarefa criada! As fotos ficaram no celular e sobem quando a internet firmar.")
            : t("activities.tarefaCriada", "Tarefa criada!")
      );
      const perdidasNaCriacao = avisoDeFotosQueNaoCouberam(criada?._fotosPerdidas ?? 0);
      if (perdidasNaCriacao) toast.warning(perdidasNaCriacao);
      fecharFormulario();
    },
    onError: (err) => {
      if (hasApiErrorCode(err, API_ERROR_CODES.MAPA_PARTIAL_OPERATION)) {
        queryClient.invalidateQueries({ queryKey: ['tarefas-mapa'] });
        queryClient.invalidateQueries({ queryKey: ['mapa-tarefas'] });
        queryClient.invalidateQueries({ queryKey: ['gestao-tarefas-unificada'] });
        window.dispatchEvent(new CustomEvent('atualizar-mapa', { detail: AVISO_DA_TAREFA_AO_MAPA }));
        toast.warning(getApiErrorMessage(err));
        fecharFormulario();
        return;
      }
      toast.error(t("activities.erroAoSalvarTarefa", "Erro ao salvar tarefa: {{err}}", { err: getApiErrorMessage(err, t("activities.tenteNovamente", "Tente novamente")) }));
    }
  });

  const updateMutation = useMutation({
    mutationFn: async ({ id, data, previous, pendingImageFiles = [] }) => {
      const { urls: uploadedUrls, paraGuardar } = await enviarOuSepararFotos(pendingImageFiles);
      const payload = uploadedUrls.length > 0 ? { ...data, fotos: [...(data.fotos || []), ...uploadedUrls] } : data;
      const mudouLocal = data.coordenadas?.lat !== previous?.coordenadas?.lat || data.coordenadas?.lng !== previous?.coordenadas?.lng;
      // D-PROD-398: o formulário não muda mais o status (quem muda são as ações da tela da tarefa: Iniciar, Pausar,
      // Concluir…). Por segurança, o status nunca vai na edição.
      const { status: _semStatus, ...semStatus } = payload;
      const evento = mudouLocal ? 'Mudança de Local' : 'Edição';
      const descricao = mudouLocal ? "Local da tarefa alterado pelo mapa." : "Tarefa atualizada pelo mapa.";
      const atualizada = await atualizarTarefa(
        id,
        {
          ...semStatus,
          // D-PROD-358: a versão da tarefa que a pessoa abriu; o servidor só grava se ela ainda está nela.
          ...versaoVista(previous),
          historico_evento: evento,
          historico_descricao: descricao,
          historico_data_evento: new Date().toISOString(),
        },
        // D-PROD-335: a foto que subiu sozinha enquanto o formulário estava aberto não é apagada.
        { fotosDaTela: previous?.fotos }
      );
      const fotosGuardadas = paraGuardar.length ? await guardarFotosDaTarefa(id, paraGuardar) : 0;
      return { ...atualizada, _fotosGuardadas: fotosGuardadas, _fotosPerdidas: paraGuardar.length - fotosGuardadas };
    },
    onSuccess: (atualizada) => {
      queryClient.invalidateQueries({ queryKey: ['tarefas-mapa'] });
      queryClient.invalidateQueries({ queryKey: ['mapa-tarefas'] });
      queryClient.invalidateQueries({ queryKey: ['gestao-tarefas-unificada'] });
      window.dispatchEvent(new CustomEvent('atualizar-mapa', { detail: AVISO_DA_TAREFA_AO_MAPA }));
      toast.success(
        atualizada?._isOffline
          ? (atualizada?._fotosGuardadas ? t("activities.alteracaoSalvaNoAparelhoComAsFotos", "Alteração salva no aparelho com as fotos — vai ao servidor quando a internet voltar.") : t("activities.alteracaoSalvaNoAparelhoVaiAoServidor", "Alteração salva no aparelho — vai ao servidor quando a internet voltar."))
          : atualizada?._fotosGuardadas
            ? t("activities.tarefaAtualizadaAsFotosFicaramNoCelular", "Tarefa atualizada! As fotos ficaram no celular e sobem quando a internet firmar.")
            : t("activities.tarefaAtualizada2", "Tarefa atualizada!")
      );
      const perdidasNaEdicao = avisoDeFotosQueNaoCouberam(atualizada?._fotosPerdidas ?? 0);
      if (perdidasNaEdicao) toast.warning(perdidasNaEdicao);
      fecharFormulario();
    },
    onError: (err) => {
      toast.error(t("activities.erroAoAtualizarTarefa", "Erro ao atualizar tarefa: {{message}}", { message: getApiErrorMessage(err, t("activities.tenteNovamente", "Tente novamente")) }));
    }
  });

  const panelSubtitulo = areaNome || loteNome || '';

  const abrirNova = () => {
    if (typeof onNovaTarefa === "function") {
      onNovaTarefa();
      return;
    }
    mudarFormulario({ tarefa: null, voltarParaLista: true });
  };

  if (showForm) {
    return (
      <FormularioTarefaMapa
        key={`${editingTarefa?.id || 'nova'}-${initialDraft?.id || 'sem-rascunho'}-${initialCoordinates?.lat || 'sem-lat'}-${initialCoordinates?.lng || 'sem-lng'}`}
        tarefa={editingTarefa}
        areaId={areaId}
        areaNome={areaNome}
        loteId={loteId}
        loteNome={loteNome}
        pontoSuplId={pontoSuplId}
        initialCoordinates={initialCoordinates}
        initialDraft={initialDraft}
        onRequestSelectLocation={onRequestSelectLocation}
        externalSubmitting={createMutation.isPending || updateMutation.isPending}
        onSubmit={(data, pendingImageFiles = []) => {
          // Evitar dupla submissão se mutation já está em andamento
          if (createMutation.isPending || updateMutation.isPending) return;

          // Na edição vale o que está no formulário, mesmo vazio (`null` desliga: o ponto marcado fora dos pastos tira o
          // pasto antigo); o lugar de onde a lista foi aberta só completa a tarefa nova.
          const edicao = Boolean(editingTarefa || data.id);
          const payload = {
            ...data,
            prioridade: normalizeTaskPriority(data.prioridade),
            area_id: data.area_id || (edicao ? null : areaId),
            area_nome: data.area_nome || (edicao ? null : areaNome),
            posicao_id: data.posicao_id || (edicao ? null : loteId),
            ponto_suplementacao_id: data.ponto_suplementacao_id || (edicao ? null : pontoSuplId),
            coordenadas: data.coordenadas,
          };
          // D-PROD-324: sem internet, a tarefa vai pela fila e as fotos novas ficam guardadas (sobem depois).
          if (edicao) {
            // D-PROD-387: de volta da marcação do ponto, o "antes" é a tarefa como estava (`_original`), e não o rascunho
            // que já tem o ponto novo: assim o histórico diz "Mudança de Local" e vai a versão que o servidor confere
            updateMutation.mutate({ id: editingTarefa?.id || data.id, data: payload, previous: editingTarefa?._original || editingTarefa || data, pendingImageFiles });
          } else {
            // D-PROD-398: a tarefa nova nasce Pendente; o estado muda depois pelas ações da tela da tarefa.
            createMutation.mutate({ data: { ...payload, status: 'Pendente', empresa_id: empresaSelecionadaId }, pendingImageFiles });
          }
        }}
        onCancel={fecharFormulario}
      />
    );
  }

  if (loadingTarefas) {
    return (
      <div className="rounded-[var(--ds-r-campo)] border border-[var(--ds-borda)] bg-[var(--ds-superficie)] p-4 flex items-center gap-3">
        <div className="animate-spin w-5 h-5 border-2 border-[var(--ds-acento)] border-t-transparent rounded-full" />
        <span className="text-xs font-medium text-[var(--ds-texto)]">{t("activities.carregandoTarefas", "Carregando tarefas...")}</span>
      </div>
    );
  }

  return (
    <ResumoTarefasMapa
      tarefas={tarefas}
      titulo={t("activities.tarefas", "Tarefas")}
      sub={panelSubtitulo}
      hoje={hoje}
      fuso={fuso}
      anim={anim}
      usuarioId={usuarioId}
      prioridadeDe={normalizeTaskPriority}
      onAbrir={(tarefa) => {
        if (typeof onAbrirTarefa === "function") onAbrirTarefa(tarefa);
        else mudarFormulario({ tarefa, voltarParaLista: true });
      }}
      onNova={abrirNova}
    />
  );
}
