import React, { useEffect, useMemo, useRef, useState } from "react";
import { listarTodosTipos, listarUsuarios, listarPermissoes } from "@/services/tarefasMapaService";
import { getCurrentUser } from "@/services/sessionService";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Camera, Crosshair, MapPin, ImagePlus, X, WifiOff } from "lucide-react";
import { toast } from "sonner";
import TaskLocationPickerDialog from "./TaskLocationPickerDialog";
import useSetorAreas from "@/hooks/useSetorAreas";
import { getPermissionDisplayName, getUserDisplayName, isExcludedSystemUser } from "@/lib/userDisplayName";
import { canAccessPage, normalizePermissionRecord } from "@/lib/permissions";
import { useEmpresaSelecionadaId } from "@/hooks/useEmpresaSelecionadaId";
import B1Select from "@/components/cadastro/base1/B1Select";
import { LancLoteForm, LancLoteRodape, LL_CTL } from "@/components/lotes/LancamentoLoteUi";
import LancField from "@/components/cadastro/base1/LancField";
import { Cartao, Nota } from "@/components/lotes/LancLotePadrao";
import EscolhaPasto from "@/components/lotes/EscolhaPasto";
import { B1DatePicker } from "@/components/cadastro/base1/MgDatePicker";
import B1HoraPicker from "@/components/cadastro/base1/B1HoraPicker";
import VisualizadorDeFotos from "@/components/tarefas/VisualizadorDeFotos";
import { rotuloDaFotoGuardada } from "@/components/tarefas/FotosTarefaGaleria";
import useFotosGuardadasDaTarefa from "@/hooks/useFotosGuardadasDaTarefa";
import { excluirFotoGuardada } from "@/services/fotosDeTarefaAguardandoService";
import { reduzirFoto } from "@/lib/imagens/reduzirFoto";
import { avisoDeFotosDemais, conferirFotoEscolhida, fotosCabemNaTarefa } from "@/lib/imagens/fotosDaTarefa";
import { confirmarExclusao } from "@/lib/maikeConfirmar";

/** Campo flutuante Base1 (rótulo dentro) — D-PROD-88. */
const FL = LancField;

export { normalizarPrioridadeTarefa as normalizeTaskPriority } from "@/lib/tarefas/prioridade";
import { normalizarPrioridadeTarefa as normalizeTaskPriority, PRIORIDADES_TAREFA } from "@/lib/tarefas/prioridade";
import { B1BotaoDeApoio, B1Conteudo, B1TextoDeApoio } from "@/components/cadastro/base1/B1Linha";
import B1LinhaFoto from "@/components/cadastro/base1/B1LinhaFoto";
import B1MultiSelecao from "@/components/cadastro/base1/B1MultiSelecao";
import { useCelular } from "@/components/common/MobileSheet";
import { t, tn } from "@/lib/i18n";
import { mostrarGravado } from "@/lib/i18n/gravados";

// D-PROD-320: lançamento simples — só o título é obrigatório. Sem tipo, o servidor usa "SEM TIPO" (o
// administrador troca depois); o grupo vem do tipo; status, datas e quem pediu ficam com o servidor e com os
// eventos dos detalhes da tarefa.
const REQUIRED_FIELDS = ["titulo"];

/**
 * Contas oferecidas em Responsável/Solicitante, em ordem de nome de exibição.
 * D-PROD-137 (GET-05): o servidor diz quem pode ser responsável
 * (`responsavel_elegivel`: admin real, `is_admin` ou tela de tarefas).
 * Recalcular aqui sobre a matriz alheia — que só o admin real recebe — deixava
 * a concessão `is_admin` listar só a si mesma. Sem o campo (resposta antiga ou
 * conta sem acesso total, que só recebe a própria conta), segue a regra local.
 * @param {any[]} usuariosSistema @param {any[]} permissoesUsuarios
 */
export const ordenarResponsaveisTarefa = (usuariosSistema, permissoesUsuarios) => {
  const permissoesPorEmail = new Map(
    (permissoesUsuarios || [])
      .map((registro) => normalizePermissionRecord(registro?.data || registro))
      .filter(Boolean)
      .map((permissao) => [permissao.user_email, permissao])
  );
  return (usuariosSistema || [])
    .filter((user) => {
      if (isExcludedSystemUser(user)) return false;
      if (typeof user.responsavel_elegivel === "boolean") return user.responsavel_elegivel;
      return canAccessPage(permissoesPorEmail.get(user.email), "gt-lancamentos", "gestao-tarefas");
    })
    .sort((a, b) =>
      getPermissionDisplayName(permissoesPorEmail.get(a.email), a).localeCompare(
        getPermissionDisplayName(permissoesPorEmail.get(b.email), b),
        "pt-BR",
        { sensitivity: "base" }
      )
    );
};

const inferirTipoBase = (tipoNome = "", grupoNome = "") => {
  const texto = `${tipoNome} ${grupoNome}`.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (texto.includes("suplement")) return "Suplementação";
  if (texto.includes("manutenc")) return "Manutenção";
  if (texto.includes("verific")) return "Verificação";
  if (texto.includes("sanit")) return "Sanitário";
  if (texto.includes("manejo")) return "Manejo";
  return "Outro";
};

/** D-PROD-398: até quantos responsáveis a tarefa pode ter (o mesmo limite do servidor). */
export const MAX_RESPONSAVEIS_TAREFA = 10;

/**
 * Os responsáveis que a tarefa já tem: a lista nova (`responsaveis`), ou o responsável antigo (`responsavel_id`).
 * @param {any} source @returns {{ usuario_id: string, nome: string }[]}
 */
export const responsaveisDaTarefa = (source) => {
  if (Array.isArray(source?.responsaveis)) {
    const vistos = new Set();
    return source.responsaveis
      .map((r) => ({ usuario_id: String(r?.usuario_id || r?.id || ""), nome: String(r?.nome || "") }))
      .filter((r) => r.usuario_id && !vistos.has(r.usuario_id) && vistos.add(r.usuario_id));
  }
  return source?.responsavel_id ? [{ usuario_id: String(source.responsavel_id), nome: String(source.responsavel || "") }] : [];
};

/** "14:30" (ou "14:30:00") → "14:30"; o resto → "". @param {unknown} v */
const horaValida = (v) => {
  const m = String(v ?? "").match(/^([01]\d|2[0-3]):([0-5]\d)/);
  return m ? `${m[1]}:${m[2]}` : "";
};

const getAreaCenter = (area) => {
  if (!area?.coordenadas?.coords?.length) return null;
  const lats = area.coordenadas.coords.map((coord) => coord[0] || coord.lat);
  const lngs = area.coordenadas.coords.map((coord) => coord[1] || coord.lng);
  return {
    lat: lats.reduce((sum, item) => sum + item, 0) / lats.length,
    lng: lngs.reduce((sum, item) => sum + item, 0) / lngs.length
  };
};

export default function FormularioTarefaMapa({ tarefa, areaId, areaNome, loteId, loteNome, pontoSuplId, initialCoordinates, initialDraft, onSubmit, onCancel, onRequestSelectLocation, externalSubmitting = false }) {
  const empresaSelecionadaId = useEmpresaSelecionadaId();
  const [showLocationPicker, setShowLocationPicker] = useState(false);
  const [setorSelecionadoId, setSetorSelecionadoId] = useState("");

  const { setores, areas } = useSetorAreas(empresaSelecionadaId);

  const { data: tiposTarefa = [] } = useQuery({
    queryKey: ["tipos-tarefa-mapa-form"],
    queryFn: async () => {
      const all = await listarTodosTipos();
      return all.filter((tipo) => tipo.ativo !== false);
    },
    initialData: []
  });

  const { data: usuariosSistema = [] } = useQuery({
    queryKey: ["usuarios-tarefa-mapa-form"],
    queryFn: () => listarUsuarios({ order: "nome", limit: 200 }),
    initialData: []
  });

  const { data: usuarioAtual = null } = useQuery({
    queryKey: ["usuario-atual-tarefa-mapa-form"],
    queryFn: () => getCurrentUser(),
    initialData: null
  });

  const { data: permissoesUsuarios = [] } = useQuery({
    queryKey: ["permissoes-usuarios-tarefa-mapa-form"],
    queryFn: () => listarPermissoes(),
    initialData: []
  });

  const nomeUsuarioAtual = useMemo(() => getUserDisplayName(usuarioAtual), [usuarioAtual]);

  // Fill solicitante from current user when empty (lazy, after user loads)
  useEffect(() => {
    if (!nomeUsuarioAtual) return;
    setFormData((prev) => {
      if (prev.solicitante) return prev;
      return { ...prev, solicitante: nomeUsuarioAtual, responsavel_geral: prev.responsavel_geral || nomeUsuarioAtual };
    });
  }, [nomeUsuarioAtual]);

  // D-PROD-387: ao voltar de "Marcar/Alterar ponto no mapa", as fotos novas escolhidas antes voltam junto (antes eram
  // perdidas sem aviso: o formulário fecha enquanto a pessoa toca no mapa)
  const fotosQueVoltaram = /** @type {File[]} */ (tarefa?._fotosNovas || initialDraft?._fotosNovas || []);
  const [pendingImageFiles, setPendingImageFiles] = useState(fotosQueVoltaram); // File[] aguardando upload
  const [previewUrls, setPreviewUrls] = useState(() => fotosQueVoltaram.map((f) => URL.createObjectURL(f))); // URLs de preview local
  // D-PROD-338: as miniaturas das fotos novas são liberadas ao sair do formulário (antes ficavam na memória).
  const previewUrlsRef = useRef(previewUrls);
  previewUrlsRef.current = previewUrls;
  // Celular (modelo de linhas): "Tirar foto" e "Escolher da galeria" são linhas de ação que abrem estes seletores.
  const celular = useCelular();
  useEffect(() => () => previewUrlsRef.current.forEach((u) => URL.revokeObjectURL(u)), []);
  const [isOffline, setIsOffline] = useState(!navigator.onLine);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => { window.removeEventListener('online', onOnline); window.removeEventListener('offline', onOffline); };
  }, []);

  /**
   * D-PROD-338: a foto é conferida e reduzida NA HORA da escolha. O formato que o sistema não aceita (HEIC) e a foto
   * que não cabe na tarefa avisam já, em vez de a tarefa dar erro ao salvar (ou a foto ficar "precisa de atenção"
   * para sempre sem internet). Reduzida aqui, a foto guardada no celular sem internet também fica pequena.
   */
  const handleImageSelect = async (e) => {
    const escolhidas = Array.from(e.target.files || []);
    e.target.value = '';
    if (!escolhidas.length) return;
    const aceitas = [];
    for (const arquivo of escolhidas) {
      const conferida = conferirFotoEscolhida(arquivo);
      if (conferida.ok === false) {
        toast.error(conferida.motivo);
        continue;
      }
      const reduzida = await reduzirFoto(conferida.arquivo);
      const cabe = fotosCabemNaTarefa({ salvas: formData.fotos || [], guardadas: fotosGuardadas, novas: [...pendingImageFiles, ...aceitas, reduzida] });
      if (!cabe.cabe) {
        toast.error(avisoDeFotosDemais(cabe.total));
        break;
      }
      aceitas.push(reduzida);
    }
    if (!aceitas.length) return;
    setPendingImageFiles((prev) => [...prev, ...aceitas]);
    setPreviewUrls((prev) => [...prev, ...aceitas.map((f) => URL.createObjectURL(f))]);
  };

  /**
   * D-PROD-387: o que vai para o mapa enquanto a pessoa marca o ponto e volta depois: o formulário, as fotos novas e a
   * tarefa como estava (`_original`: a versão que o servidor confere e o ponto de antes, para o histórico dizer
   * "Mudança de Local"). Nas voltas seguintes, o `_original` da primeira vez continua.
   */
  const rascunhoParaOMapa = () => ({
    ...formData,
    _fotosNovas: pendingImageFiles,
    _original: tarefa?._original || initialDraft?._original || (tarefa?.id ? tarefa : null),
  });

  const removeNewImage = (index) => {
    URL.revokeObjectURL(previewUrls[index]);
    setPendingImageFiles((prev) => prev.filter((_, i) => i !== index));
    setPreviewUrls((prev) => prev.filter((_, i) => i !== index));
  };

  // D-PROD-324: fotos desta tarefa guardadas no celular (tiradas sem internet), na edição.
  const fotosGuardadas = useFotosGuardadasDaTarefa(tarefa?.id || null);
  const [fotoAberta, setFotoAberta] = useState(/** @type {number | null} */ (null));

  const removeSavedImage = (url) => {
    setFormData((prev) => ({ ...prev, fotos: (prev.fotos || []).filter((f) => f !== url) }));
  };

  const [formData, setFormData] = useState(() => {
    const source = tarefa?.data ? { ...tarefa.data, id: tarefa.id } : initialDraft?.data ? { ...initialDraft.data, id: initialDraft.id } : tarefa || initialDraft || {};
    // Só a tarefa nova nasce com o lugar de onde o formulário foi aberto; a edição mostra o que a tarefa tem.
    const lugar = source.id ? {} : { areaId, areaNome, loteId, loteNome, pontoSuplId };
    return {
      id: source.id || "",
      titulo: source.titulo || "",
      descricao: source.descricao || "",
      tipo: source.tipo || inferirTipoBase(source.tipo_tarefa_nome, source.grupo_atividade_nome),
      tipo_tarefa_id: source.tipo_tarefa_id || "",
      tipo_tarefa_nome: source.tipo_tarefa_nome || "",
      grupo_atividade_id: source.grupo_atividade_id || "",
      grupo_atividade_nome: source.grupo_atividade_nome || "",
      solicitante: source.solicitante || source.responsavel_geral || "",
      data_pedido: source.data_pedido || "",
      data_prevista: source.data_prevista || "",
      data_conclusao: source.data_conclusao || "",
      setor_nome: source.setor_nome || "",
      prioridade: normalizeTaskPriority(source.prioridade || "M\u00e9dia"),
      // D-PROD-398: o status saiu do formulário (muda pelas ações da tela da tarefa); a tarefa nova nasce Pendente.
      // Hora do prazo (opcional, só com data) e vários responsáveis.
      hora_prevista: horaValida(source.hora_prevista),
      responsaveis: responsaveisDaTarefa(source),
      // Na edição de uma tarefa que veio sem a lista de responsáveis (cópia antiga), a lista só vai se a pessoa mexer
      // nela — senão a edição apagaria os outros responsáveis. De volta do mapa (rascunho), vale o que já estava.
      _mandarResponsaveis: Object.prototype.hasOwnProperty.call(source, "_original")
        ? Boolean(source._mandarResponsaveis)
        : !source.id || Array.isArray(source.responsaveis),
      responsavel_id: source.responsavel_id || "",
      responsavel: source.responsavel || "",
      responsavel_geral: source.responsavel_geral || source.solicitante || "",
      observacoes: source.observacoes || "",
      area_id: source.area_id || lugar.areaId || "",
      area_nome: source.area_nome || lugar.areaNome || "",
      // Etapa 5 (D-PROD-412): a tarefa fica no grupo do pasto (`posicao_id`); o `loteId` do mapa é o id do grupo.
      posicao_id: source.posicao_id || lugar.loteId || "",
      lote_nome: source.posicao_nome || source.lote_nome || lugar.loteNome || "",
      ponto_suplementacao_id: source.ponto_suplementacao_id || lugar.pontoSuplId || "",
      coordenadas: source.coordenadas || initialCoordinates || null,
      fotos: source.fotos || []
    };
  });
  const [errors, setErrors] = useState({});

  useEffect(() => {
    const areaSelecionada = formData.area_id ? areas.find((item) => item.id === formData.area_id) : null;
    const areaPorNome = !areaSelecionada && formData.area_nome ? areas.find((item) => item.nome === formData.area_nome) : null;
    const areaResolvida = areaSelecionada || areaPorNome;

    if (areaResolvida) {
      if (setorSelecionadoId !== (areaResolvida.setor_id || "")) {
        setSetorSelecionadoId(areaResolvida.setor_id || "");
      }

      if (
        formData.area_id !== (areaResolvida.id || "") ||
        formData.area_nome !== (areaResolvida.nome || "") ||
        formData.setor_nome !== (areaResolvida.setor_nome || "")
      ) {
        setFormData((prev) => ({
          ...prev,
          area_id: areaResolvida.id || prev.area_id,
          area_nome: areaResolvida.nome || prev.area_nome,
          setor_nome: areaResolvida.setor_nome || prev.setor_nome
        }));
      }
      return;
    }

    if (!formData.area_id && formData.setor_nome && setores.length && !setorSelecionadoId) {
      const setor = setores.find((item) => item.nome === formData.setor_nome);
      if (setor?.id) {
        setSetorSelecionadoId(setor.id);
      }
    }
  }, [formData.area_id, formData.area_nome, formData.setor_nome, areas, setores, setorSelecionadoId]);

  // D-PROD-320: todos os tipos de uma vez (o grupo saiu da tela; ele vem do próprio tipo).
  const tiposTarefaOrdenados = useMemo(
    () => [...tiposTarefa].sort((a, b) => String(a.nome_tipo || "").localeCompare(String(b.nome_tipo || ""), "pt-BR", { sensitivity: "base" })),
    [tiposTarefa]
  );

  useEffect(() => {
    if (!formData.tipo_tarefa_id && formData.tipo_tarefa_nome && tiposTarefa.length) {
      const tipoEncontrado = tiposTarefa.find((tipo) => tipo.nome_tipo === formData.tipo_tarefa_nome);
      if (tipoEncontrado) {
        setFormData((prev) => ({
          ...prev,
          tipo_tarefa_id: tipoEncontrado.id,
          grupo_atividade_id: prev.grupo_atividade_id || tipoEncontrado.grupo_atividade_id || "",
          grupo_atividade_nome: prev.grupo_atividade_nome || tipoEncontrado.grupo_atividade_nome || ""
        }));
      }
    }
  }, [formData.tipo_tarefa_id, formData.tipo_tarefa_nome, tiposTarefa]);

  const usuariosOrdenados = useMemo(
    () => ordenarResponsaveisTarefa(usuariosSistema, permissoesUsuarios),
    [usuariosSistema, permissoesUsuarios]
  );

  /** Todas as fotos do formulário, na ordem da tela: enviadas, guardadas no celular e novas. */
  const miniaturas = [
    ...(formData.fotos || []).map((url, i) => ({ chave: `salva-${i}-${url}`, url, tipo: "salva", remover: () => removeSavedImage(url) })),
    ...fotosGuardadas.map((g) => ({
      chave: `guardada-${g.chave}`,
      url: g.url,
      tipo: "guardada",
      remover: async () => {
        if (await confirmarExclusao(t("inventory.excluirEstaFotoElaAindaNaoFoi", "Excluir esta foto? Ela ainda não foi enviada e sai do celular."))) await excluirFotoGuardada(g.chave);
      },
    })),
    ...previewUrls.map((url, i) => ({ chave: `nova-${i}-${url}`, url, tipo: "nova", remover: () => removeNewImage(i) })),
  ];

  const getFieldClassName = (field, baseClass) => {
    return `${baseClass} ${errors[field] ? "border-[var(--ds-erro)] bg-[var(--ds-erro-fundo)] focus-visible:ring-red-500" : ""}`.trim();
  };

  const validateForm = () => {
    const nextErrors = {};

    REQUIRED_FIELDS.forEach((field) => {
      if (!String(formData?.[field] || "").trim()) {
        nextErrors[field] = true;
      }
    });

    setErrors(nextErrors);

    if (Object.keys(nextErrors).length === 0) return true;

    toast.error(t("inventory.preenchaOsCamposObrigatorios2", "PREENCHA OS CAMPOS OBRIGATÓRIOS."));
    const firstField = Object.keys(nextErrors)[0];
    const element = document.querySelector(`[data-field="${firstField}"]`);
    element?.scrollIntoView({ behavior: "smooth", block: "center" });
    const focusable = element?.querySelector("input, textarea, button, [role='combobox']");
    focusable?.focus?.();
    return false;
  };

  const handleAreaChange = (selectedAreaId) => {
    const selectedArea = areas.find((area) => area.id === selectedAreaId);
    const center = getAreaCenter(selectedArea);
    setFormData((prev) => ({ ...prev, area_id: selectedAreaId, area_nome: selectedArea?.nome || "", setor_nome: selectedArea?.setor_nome || prev.setor_nome, coordenadas: center || null }));
  };

  const handleTipoTarefaChange = (selectedTipoId) => {
    const selectedTipo = tiposTarefa.find((tipo) => tipo.id === selectedTipoId);
    setFormData((prev) => ({
      ...prev,
      tipo_tarefa_id: selectedTipoId,
      tipo_tarefa_nome: selectedTipo?.nome_tipo || "",
      grupo_atividade_id: selectedTipo?.grupo_atividade_id || "",
      grupo_atividade_nome: selectedTipo?.grupo_atividade_nome || "",
      tipo: inferirTipoBase(selectedTipo?.nome_tipo, selectedTipo?.grupo_atividade_nome)
    }));
  };

  /** Nome de exibição de uma conta da lista (o mesmo que aparece na escolha). @param {any} usuario */
  const nomeDoUsuario = (usuario) => {
    const permissao = permissoesUsuarios.find((item) => (item.user_email || item.data?.user_email) === usuario?.email);
    return getPermissionDisplayName(permissao?.data || permissao, usuario);
  };

  /** D-PROD-398: escolhe mais um responsável (até 10). @param {string} usuarioId */
  const adicionarResponsavel = (usuarioId) => {
    if (!usuarioId) return;
    if ((formData.responsaveis || []).length >= MAX_RESPONSAVEIS_TAREFA) {
      toast.error(t("inventory.aTarefaPodeTerAteResponsaveis", "A tarefa pode ter até {{MAX_RESPONSAVEIS_TAREFA}} responsáveis.", { MAX_RESPONSAVEIS_TAREFA }));
      return;
    }
    const usuario = usuariosOrdenados.find((item) => item.id === usuarioId);
    setErrors((prev) => ({ ...prev, responsavel_id: false }));
    setFormData((prev) => {
      const atuais = prev.responsaveis || [];
      if (atuais.some((r) => r.usuario_id === usuarioId) || atuais.length >= MAX_RESPONSAVEIS_TAREFA) return prev;
      return { ...prev, responsaveis: [...atuais, { usuario_id: usuarioId, nome: nomeDoUsuario(usuario) }], _mandarResponsaveis: true };
    });
  };

  /**
   * Celular (modelo de linhas): os responsáveis são um campo de marcar vários. Quem já estava fica na ordem em que
   * entrou (o primeiro continua sendo o responsável principal) e os novos entram no fim. @param {string[]} ids
   */
  const marcarResponsaveis = (ids) => {
    setErrors((prev) => ({ ...prev, responsavel_id: false }));
    setFormData((prev) => {
      const atuais = prev.responsaveis || [];
      const ficam = atuais.filter((r) => ids.includes(r.usuario_id));
      const novos = ids
        .filter((id) => !atuais.some((r) => r.usuario_id === id))
        .map((id) => ({ usuario_id: id, nome: nomeDoUsuario(usuariosOrdenados.find((item) => item.id === id)) }));
      return { ...prev, responsaveis: [...ficam, ...novos].slice(0, MAX_RESPONSAVEIS_TAREFA), _mandarResponsaveis: true };
    });
  };

  /** Tira um responsável (o X do nome). @param {string} usuarioId */
  const removerResponsavel = (usuarioId) => {
    setFormData((prev) => ({ ...prev, responsaveis: (prev.responsaveis || []).filter((r) => r.usuario_id !== usuarioId), _mandarResponsaveis: true }));
  };

  /** O nome que aparece no chip: o da lista de contas, ou o que a tarefa trouxe. @param {{ usuario_id: string, nome: string }} r */
  const nomeDoResponsavel = (r) => {
    const usuario = usuariosOrdenados.find((item) => item.id === r.usuario_id) || usuariosSistema.find((item) => item.id === r.usuario_id);
    return (usuario ? nomeDoUsuario(usuario) : "") || r.nome || t("activities.semNome", "Sem nome");
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (!validateForm()) return;
    // D-PROD-338: a conta final (as fotos da tarefa podem ter mudado desde a escolha).
    const cabe = fotosCabemNaTarefa({ salvas: formData.fotos || [], guardadas: fotosGuardadas, novas: pendingImageFiles });
    if (!cabe.cabe) {
      toast.error(avisoDeFotosDemais(cabe.total));
      return;
    }

    setIsSubmitting(true);
    try {
      // Sem tipo escolhido: não manda o campo (o servidor usa "SEM TIPO"); na edição, o tipo gravado fica.
      const { tipo_tarefa_id: tipoEscolhido, _mandarResponsaveis: mandarResponsaveis, responsaveis: _lista, ...semTipo } = formData;
      // D-PROD-398: vários responsáveis (`responsaveis_ids`); `responsavel_id`/`responsavel` = o primeiro, para quem
      // ainda lê só esses dois. A hora do prazo só vale com a data.
      const responsaveis = (formData.responsaveis || []).slice(0, MAX_RESPONSAVEIS_TAREFA).map((r) => ({ usuario_id: r.usuario_id, nome: nomeDoResponsavel(r) }));
      const novaTarefa = !formData.id;
      const listaDeResponsaveis = novaTarefa || mandarResponsaveis
        ? {
            responsaveis_ids: responsaveis.map((r) => r.usuario_id),
            // A cópia no aparelho (sem internet) já mostra os nomes; o servidor lê só os ids.
            responsaveis,
            responsavel_id: responsaveis[0]?.usuario_id || "",
            responsavel: responsaveis[0]?.nome || "",
          }
        : { responsavel_id: formData.responsavel_id || "", responsavel: formData.responsavel || "" };
      const hora = horaValida(formData.hora_prevista);
      onSubmit({
        ...semTipo,
        ...(tipoEscolhido ? { tipo_tarefa_id: tipoEscolhido } : {}),
        titulo: formData.titulo.trim(),
        prioridade: normalizeTaskPriority(formData.prioridade),
        solicitante: formData.solicitante || "",
        responsavel_geral: formData.solicitante || "",
        ...listaDeResponsaveis,
        hora_prevista: formData.data_prevista && hora ? hora : null,
      }, pendingImageFiles);
    } finally {
      // Resetar após 2s para evitar que o botão fique bloqueado se o parent não fechar o form
      setTimeout(() => setIsSubmitting(false), 2000);
    }
  };

  // D-PROD-324: toda foto abre em tela cheia ao tocar; o ✕ fica sempre visível. As mesmas miniaturas no computador e no celular.
  const miniaturasDaTarefa = miniaturas.map((m, idx) => (
              <div key={m.chave} className={`relative w-16 h-16 rounded-[var(--ds-r-campo)] overflow-hidden border ${m.tipo === "nova" ? "border-2 border-[var(--ds-acento)]" : m.tipo === "guardada" ? "border-2 border-[var(--ds-aviso)]" : "border-[var(--ds-borda)]"}`} data-mk-miniatura={m.tipo}>
                <button type="button" onClick={() => setFotoAberta(idx)} aria-label={t("inventory.abrirFoto", "Abrir foto {{idx}}", { idx: idx + 1 })} className="w-full h-full">
                  <img src={m.url} alt="" className="w-full h-full object-cover" />
                </button>
                <button type="button" onClick={m.remover} aria-label={t("inventory.removerFoto", "Remover foto {{idx}}", { idx: idx + 1 })} className="absolute top-0.5 right-0.5 bg-black/60 text-white rounded-full w-5 h-5 flex items-center justify-center">
                  <X className="w-3 h-3" />
                </button>
                {m.tipo === "nova" ? <div className="pointer-events-none absolute bottom-0 left-0 right-0 bg-[var(--ds-acento)] text-[var(--ds-acento-sobre)] text-xs font-semibold text-center leading-tight py-0.5">{t("inventory.nova", "NOVA")}</div> : null}
                {m.tipo === "guardada" ? <div className="pointer-events-none absolute bottom-0 left-0 right-0 bg-[var(--ds-aviso-fundo)] text-[var(--ds-aviso-texto)] text-xs font-semibold text-center leading-tight py-0.5">{rotuloDaFotoGuardada().toUpperCase()}</div> : null}
              </div>
            ));

  return (
    <LancLoteForm onSubmit={handleSubmit} className="overflow-x-hidden" style={{ touchAction: 'pan-y pinch-zoom' }}>
      {/* D-PROD-451: o mesmo desenho dos lançamentos de lote — campos agrupados em cartões brancos com título. */}
      <Cartao titulo={t("inventory.tarefa", "Tarefa")} testId="tarefa-cartao-tarefa">
            <FL label={t("inventory.tituloDaTarefa", "Título da tarefa")} required error={errors.titulo} dataField="titulo">
              <Input value={formData.titulo} onChange={(e) => { setErrors((prev) => ({ ...prev, titulo: false })); setFormData((prev) => ({ ...prev, titulo: e.target.value })); }} placeholder={t("inventory.exCercaQuebradaNaDivisa", "Ex: Cerca quebrada na divisa")} className="h-7 text-xs uppercase border-0 shadow-none focus-visible:ring-0 bg-transparent" style={{ textTransform: "uppercase" }} />
            </FL>
        <FL label={t("inventory.tipoDeTarefaOpcional", "Tipo de tarefa (opcional)")} dataField="tipo_tarefa_id">
          <B1Select value={formData.tipo_tarefa_id ?? ""} onChange={(e) => handleTipoTarefaChange(e.target.value)} className={LL_CTL}>{tiposTarefaOrdenados.map((tipo) => <option key={tipo.id} value={tipo.id}>{(tipo.nome_tipo || "").toUpperCase()}</option>)}
          </B1Select>
        </FL>

          <FL label={t("inventory.descricaoObservacoes", "Descrição / observações")}>
            <Textarea value={formData.descricao} onChange={(e) => setFormData((prev) => ({ ...prev, descricao: e.target.value }))} placeholder={t("inventory.oQuePrecisaSerFeitoDetalhes", "O que precisa ser feito, detalhes…")} className="text-xs uppercase border-0 shadow-none focus-visible:ring-0 bg-transparent" style={{ textTransform: "uppercase" }} rows={3} />
          </FL>
      </Cartao>

      <Cartao titulo={t("inventory.local", "Local")} testId="tarefa-cartao-local">
        {/* D-PROD-451: setor e pasto num campo só, com a mesma folha do lançamento de lotes (pesquisa, setor em
            botões, pastos do setor). Aberta num pasto ou num lote, mostra os dois com o cadeado. */}
        <EscolhaPasto
          rotulo={t("inventory.localPasto", "Local / pasto")}
          obrigatorio={false}
          vazio={t("inventory.escolhaOSetorEOPasto", "Escolha o setor e o pasto")}
          setores={setores}
          areas={areas}
          setorInicial={setorSelecionadoId}
          value={formData.area_id || ""}
          travado={Boolean(areaId || loteId)}
          textoTravado={{ setor: setores.find((item) => item.id === setorSelecionadoId)?.nome || formData.setor_nome || "", pasto: formData.area_nome || formData.lote_nome || "" }}
          onChange={(area) => { setSetorSelecionadoId(area.setor_id || ""); handleAreaChange(area.id); }}
          onLimpar={() => setFormData((prev) => ({ ...prev, area_id: "", area_nome: "" }))}
        />
        {formData.coordenadas
          ? <Nota><MapPin className="inline w-3.5 h-3.5 align-[-2px]" aria-hidden /> {tn("inventory.pontoNoMapa", "Ponto no mapa: {{lat}}, {{lng}}", { lat: formData.coordenadas.lat.toFixed(6), lng: formData.coordenadas.lng.toFixed(6) })}</Nota>
          : <Nota>{t("inventory.marqueOPontoExatoNoMapaPara", "Marque o ponto exato no mapa para facilitar a execução.")}</Nota>}
        <div>
            <B1BotaoDeApoio
              rotulo={formData.coordenadas ? t("inventory.alterarPontoNoMapa", "Alterar ponto no mapa") : t("inventory.marcarPontoNoMapa", "Marcar ponto no mapa")} onClick={() => { if (onRequestSelectLocation) { onRequestSelectLocation(rascunhoParaOMapa()); return; } setShowLocationPicker(true); }}
              noComputador={
                <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={() => { if (onRequestSelectLocation) { onRequestSelectLocation(rascunhoParaOMapa()); return; } setShowLocationPicker(true); }}>
                  <Crosshair className="w-3.5 h-3.5" />
                  {formData.coordenadas ? t("inventory.alterarPontoNoMapa", "Alterar ponto no mapa") : t("inventory.marcarPontoNoMapa", "Marcar ponto no mapa")}
                </Button>
              }
            />
        </div>
      </Cartao>

      <Cartao titulo={t("inventory.responsaveisEPrazo", "Responsáveis e prazo")} testId="tarefa-cartao-prazo">
        {/* D-PROD-398: vários responsáveis — cada escolha entra como um nome com ✕ (abaixo); até 10. */}
        <FL label={formData.responsaveis?.length ? t("inventory.responsaveis2", "Responsáveis ({{nResponsaveis}})", { nResponsaveis: formData.responsaveis.length }) : t("inventory.responsaveis", "Responsáveis")} dataField="responsavel_id">
          {celular ? (
            // Celular (modelo de linhas): o campo de marcar vários do motor — o valor mostra os nomes; a lista marca e desmarca.
            <B1MultiSelecao
              rotulo={t("inventory.responsaveis", "Responsáveis")}
              opcoes={[
                ...usuariosOrdenados.map((item) => ({ value: item.id, label: nomeDoUsuario(item) })),
                ...(formData.responsaveis || []).filter((r) => !usuariosOrdenados.some((item) => item.id === r.usuario_id)).map((r) => ({ value: r.usuario_id, label: nomeDoResponsavel(r) })),
              ]}
              valor={(formData.responsaveis || []).map((r) => r.usuario_id)}
              onChange={marcarResponsaveis}
              maximo={MAX_RESPONSAVEIS_TAREFA}
            />
          ) : (
            <B1Select value="" onChange={(e) => adicionarResponsavel(e.target.value)} disabled={(formData.responsaveis?.length || 0) >= MAX_RESPONSAVEIS_TAREFA} className={LL_CTL} aria-label={t("inventory.adicionarResponsavel", "Adicionar responsável")}>{usuariosOrdenados.filter((item) => !(formData.responsaveis || []).some((r) => r.usuario_id === item.id)).map((item) => <option key={item.id} value={item.id}>{nomeDoUsuario(item).toUpperCase()}</option>)}
            </B1Select>
          )}
        </FL>

        {formData.responsaveis?.length && !celular ?
          <div className="flex flex-wrap gap-1.5" data-mk-responsaveis="" aria-label={t("inventory.responsaveisEscolhidos", "Responsáveis escolhidos")}>
            {formData.responsaveis.map((r) => (
              <span key={r.usuario_id} className="inline-flex items-center gap-1 rounded-full bg-[var(--ds-superficie-3)] pl-3 pr-1 py-1 text-xs font-medium text-[var(--ds-texto)] uppercase">
                {nomeDoResponsavel(r)}
                <button type="button" onClick={() => removerResponsavel(r.usuario_id)} aria-label={t("inventory.tirarDosResponsaveis", "Tirar {{r}} dos responsáveis", { r: nomeDoResponsavel(r) })} className="ml-0.5 inline-flex h-6 w-6 items-center justify-center rounded-full bg-[var(--ds-superficie)] text-[var(--ds-texto-2)]">
                  <X className="w-3.5 h-3.5" />
                </button>
              </span>
            ))}
          </div> : null
        }

        <div className="mk-ll__grade">
        <FL label={t("inventory.prioridade", "Prioridade")}>
          <B1Select value={formData.prioridade ?? ""} onChange={(e) => { const value = e.target.value; setFormData((prev) => ({ ...prev, prioridade: value })); }} className={LL_CTL}>
              {PRIORIDADES_TAREFA.map((prioridade) => <option key={prioridade} value={prioridade}>{mostrarGravado(prioridade, "prioridade").toUpperCase()}</option>)}
          </B1Select>
        </FL>

        <FL label={t("inventory.prazoPrevisto", "Prazo previsto")}>
          <B1DatePicker value={formData.data_prevista} onChange={(valor) => setFormData((prev) => ({ ...prev, data_prevista: valor, hora_prevista: valor ? prev.hora_prevista : "" }))} className={LL_CTL} />
        </FL>

        {/* D-PROD-398: a hora do prazo (opcional) só aparece com a data. */}
        {formData.data_prevista ?
          <FL label={t("inventory.horaDoPrazoOpcional", "Hora do prazo (opcional)")} dataField="hora_prevista">
            <B1HoraPicker value={formData.hora_prevista || ""} onChange={(valor) => setFormData((prev) => ({ ...prev, hora_prevista: horaValida(valor) }))} className={LL_CTL} aria-label={t("inventory.horaDoPrazo", "Hora do prazo")} />
          </FL> : null
        }
        </div>
      </Cartao>

        {/* Seção de fotos */}
        {/* Celular: o nome "Fotos" é o da linha (o cartão vai sem título) e o aviso de sem internet fica embaixo do nome. */}
        <Cartao titulo={celular ? undefined : t("common.fotos", "Fotos")} testId="tarefa-cartao-fotos"
          acao={isOffline && !celular ? <span className="flex items-center gap-1 text-xs text-[var(--ds-aviso-texto)]"><WifiOff className="w-3 h-3" />{t("inventory.offlineFotosSalvasLocalmente", "Offline — fotos salvas localmente")}</span> : null}>
          {/* D-PROD-324: toda foto abre em tela cheia ao tocar; o ✕ fica sempre visível (no celular não há "passar o
              mouse"); editando, as fotos tiradas sem internet e guardadas no celular aparecem com "Aguardando envio". */}
          {celular ? (
            <>
              {/* Celular (modelo de linhas): a linha de foto do modelo ("Fotos" + "Adicionar", que pergunta câmera ou
                  galeria) e, embaixo dela, as miniaturas como conteúdo do cartão. */}
              <B1LinhaFoto rotulo={t("common.fotos", "Fotos")} detalhe={isOffline ? t("inventory.offlineFotosSalvasLocalmente", "Offline — fotos salvas localmente") : null} aoEscolher={handleImageSelect} testId="tarefa-foto" />
              {miniaturas.length ? <B1Conteudo className="flex flex-wrap gap-2">{miniaturasDaTarefa}</B1Conteudo> : null}
            </>
          ) : (
          <div className="flex flex-wrap gap-2">
            {miniaturasDaTarefa}
            {/* D-PROD-324: duas opções — tirar a foto na hora (câmera: `capture` abre a câmera do celular direto) ou
                escolher uma já tirada (galeria). */}
            <label className="w-16 h-16 rounded-[var(--ds-r-campo)] border-2 border-dashed border-[var(--ds-borda-forte)] flex flex-col items-center justify-center cursor-pointer hover:border-[var(--ds-acento)] hover:bg-[var(--ds-superficie-2)] transition-colors" data-mk-foto-camera="">
              <Camera className="w-5 h-5 text-[var(--ds-texto-3)]" />
              <span className="text-xs text-[var(--ds-texto-2)] mt-0.5">{t("inventory.tirarFoto", "Tirar foto")}</span>
              <input type="file" accept="image/*" capture="environment" className="hidden" aria-label={t("common.tirarFotoComACamera", "Tirar foto com a câmera")} onChange={handleImageSelect} />
            </label>
            <label className="w-16 h-16 rounded-[var(--ds-r-campo)] border-2 border-dashed border-[var(--ds-borda-forte)] flex flex-col items-center justify-center cursor-pointer hover:border-[var(--ds-acento)] hover:bg-[var(--ds-superficie-2)] transition-colors" data-mk-foto-galeria="">
              <ImagePlus className="w-5 h-5 text-[var(--ds-texto-3)]" />
              <span className="text-xs text-[var(--ds-texto-2)] mt-0.5">{t("inventory.galeria", "Galeria")}</span>
              <input type="file" accept="image/*" multiple className="hidden" aria-label={t("common.escolherFotosDaGaleria", "Escolher fotos da galeria")} onChange={handleImageSelect} />
            </label>
          </div>
          )}
          <VisualizadorDeFotos
            fotos={miniaturas.map((m) => m.url)}
            legendas={miniaturas.map((m) => (m.tipo === "guardada" ? rotuloDaFotoGuardada() : m.tipo === "nova" ? t("inventory.novaSobeAoSalvar", "Nova (sobe ao salvar)") : null))}
            indice={fotoAberta}
            onMudar={setFotoAberta}
            onFechar={() => setFotoAberta(null)}
          />
          {pendingImageFiles.length > 0 && (
            <B1TextoDeApoio classeNoComputador="text-xs text-[var(--ds-acento-texto)] pl-1">{isOffline ? tn("inventory.fotoSNovaSSeraoEnviadasAo", "{{nPendingImageFiles}} foto(s) nova(s) — serão enviadas ao sincronizar", { nPendingImageFiles: pendingImageFiles.length }) : tn("inventory.fotoSNovaSSeraoEnviadasAo2", "{{nPendingImageFiles}} foto(s) nova(s) — serão enviadas ao salvar", { nPendingImageFiles: pendingImageFiles.length })}</B1TextoDeApoio>
          )}
        </Cartao>

        <LancLoteRodape onCancelar={onCancel} cancelarDesabilitado={isSubmitting || externalSubmitting} textoAcao={tarefa ? t("common.atualizar", "Atualizar") : t("common.salvar", "Salvar")} textoEnviando={t("inventory.salvando", "Salvando...")} enviando={isSubmitting || externalSubmitting} />

      {!onRequestSelectLocation &&
      <TaskLocationPickerDialog
        open={showLocationPicker}
        onOpenChange={setShowLocationPicker}
        areas={areas}
        initialCoordinates={formData.coordenadas}
        onSelect={(coords, area) => {
          if (area?.setor_id) {
            setSetorSelecionadoId(area.setor_id);
          }
          setFormData((prev) => ({
            ...prev,
            coordenadas: coords,
            area_id: area?.id || "",
            area_nome: area?.nome || "",
            setor_nome: area?.setor_nome || prev.setor_nome
          }));
        }} />

      }
    </LancLoteForm>);

}