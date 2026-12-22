import { filtroInclui, filtroSemRestricao } from '@/lib/mapaFiltroSelecao';
import React, { useState, useRef, useEffect, useCallback, useMemo, Suspense } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { refreshMapaCacheEntry } from "@/services/mapaCacheService";
import { EVENTO_PERMISSOES_ATUALIZADAS, carregarPermissaoEfetiva, ehAdministrador, getCurrentUser } from "@/services/sessionService";
import { listarBebedourosAtivos } from "@/services/mapaService";
import { lerChaveDoMapa } from "@/components/mapa/lerChaveDoMapa";
import {
  bebedouroDoPonto, calcularSituacaoPasto, filtrarLotesPorArea, filtrarPontosSuplementacaoPorArea,
  filtrarTarefasPorArea, filtrarTarefasDoMapa, responsaveisDasTarefas, filtroDeAreaAtivo, statusOcupacaoPorArea,
  filtrarPontosReferenciaPorArea, filtrarLinhasPorSetor, prazoDaTarefa, tipoDoPontoNoFiltro, opcoesDeTipoDePonto } from "@/domain/mapa/mapaGeralDerivados";
import { areaDaPosicao } from "@/domain/mapa/setorPorPosicao";
import { canAccessPage, canPerformAction } from "@/lib/permissions";
import { MAPA_GERAL_ACESSO_TOTAL, normalizeMapaGeralPermissions } from "@/lib/mapaGeralPermissions";
import { podeExcluirLancamentoBebedouro, podeLancarNoBebedouro } from "@/lib/bebedouroPermissions";
import { Button } from "@/components/ui/button";
import { toast } from "sonner";
import { useNavigate, useSearchParams } from "react-router-dom";
import { createPageUrl } from "@/utils";
import { lerPedido, permissaoDoPedido, voltaDoPedido } from "@/domain/mapa/pedidoDoEditor";
import { Pencil, Plus } from "lucide-react";
import MapaFiltrosPainel from "@/components/mapa/MapaFiltrosPainel";
import { acaoDoCliqueNaArea, acaoDoCliqueNoLote, deveComecarToqueLongo } from "@/domain/mapa/cliqueArea";
import { resolverPontoReferenciaDaSuplementacao } from "@/domain/mapa/ligacaoPontoReferencia";
import { LancLoteDialogo } from "../components/lotes/LancamentoLoteUi";
import { MODULO_LANCAR_ATIVIDADE, TELA_LANCAR_ATIVIDADE, permiteLancarAtividade } from "@/components/lancar-atividade/permissaoLancar";
import { BotaoListaDeAtividades, BotaoNovaAtividade, LegendaDasAtividades, corDaFaixa, textoDoPastoNaAba, useAtividadesDoMapa } from "@/components/mapa/AtividadesNoMapa";
import {
  atividadesDosPastos, etapasEmAndamento, filtrarLancamentosDoMapa, filtrarServicosDoMapa, filtroDaListaDeAtividades,
  filtroDePastoLigado, opcoesDosFiltrosDeAtividade, pastoPassaNosFiltros, resumoDasAtividades, servicosEmAndamento, tiposPorId,
} from "@/domain/atividades/filtrosAtividadesMapa";
import { faixaDoPasto } from "@/domain/atividades/ultimaAtividadePorPasto";
import MapaControlesMobile, { MapaBotoesLocalizacao } from "../components/mapa/MapaControlesMobile";
import { DesenhoNaTela, mapaDoEditorMapLibre } from "@/components/mapa/editorNoMapaLibre.jsx";
import { Ruler } from "lucide-react";
import MaisDoMapa from "@/components/mapa/MaisDoMapa";
import { useCelular } from "@/components/common/MobileSheet";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { acaoDoToqueNoCentralizar, zoomDaRua, zoomMaximoDaVisaoGeral } from "@/domain/mapa/centralizarEmDoisToques";
// D-PROD-364: a régua abre o editor do mapa só para medir; carregado quando a pessoa toca em Medir (o Mapa Geral
// continua leve).
import MapaFiltrosAvancados, {
  CORES_TIPO_CULTURA, CORES_APROVEITAMENTO, CORES_OCUPACAO, CORES_CATEGORIA_GADO,
  CORES_UA_HA, CORES_SITUACAO_PASTO } from
"../components/mapa/MapaFiltrosAvancados";
import MapaVisualizacao from "../components/mapa/MapaVisualizacao";
import MapaLegenda from "../components/mapa/MapaLegenda";
import SituacaoDoCapim from "../components/mapa/SituacaoDoCapim";
import useMarcadoresGoogle from "@/components/mapa/useMarcadoresGoogle.js";
import useMapRenderer from "../components/mapa/useMapRenderer";
import useSetorAreas from "@/hooks/useSetorAreas";
import { useBebedouros } from "@/hooks/useBebedouros";
import { getCochoIndicator, getDepositoIndicator, buildProgressIconUrl } from "../components/mapa/pontoStatusUtils";
import { descreverFarol, farolDoCocho } from "@/domain/suplementacao/leituraCocho";
import { semExcluidos } from "@/domain/suplementacao/nivelSuplementacao";
import { corForragemDaArea, farolForragemComEstimativaPorArea } from "@/domain/pastagem/farolForragem";
import { buildMapaAlertasSuplementacao } from "../components/mapa/mapaAlertasSuplementacaoUtils";
import { normalizeText } from "../components/suplementacao/estoqueSuplementacaoUtils";
import { BASEMAP_IDS, CENTRO_PADRAO } from "@/lib/maplibre/basemap.js";
import { createEditorMap } from "@/lib/maplibre/lifecycle.js";
import { useMapLibrePronta } from "@/lib/maplibre/carregarMapLibre.js";
import { EVENTO_SERVIDOR_DE_VOLTA } from "@/lib/app/servidorDeVolta";
import { localizacaoDisponivel, localizacaoNativa } from "@/lib/nativo/localizacaoNativa.js";
import { useVoltar } from "@/lib/app/botaoVoltar";
import { useLocalizacaoNoMapa } from "@/components/mapa/useLocalizacaoNoMapa";
import { boundsDasAreas, lerVisaoSalva, resolverIconePonto } from "@/lib/maplibre/mapaGeralRender.js";
import { parseVertices } from "@/lib/geografia/coords.js";
import { comoMoverLotes, fraseDoLotePego, fraseDoMoverLotes, toqueNoLoteAoMover, toqueNoPastoAoMover } from "@/domain/mapa/moverLotePorToque";
import useBasemap from "../components/mapa/useBasemap";
import BasemapAtribuicao from "../components/mapa/BasemapAtribuicao";
import { useEmpresaSelecionadaId } from "@/hooks/useEmpresaSelecionadaId";
import { useDiaCivil } from "@/hooks/useDiaCivil";
import { useForragemDaFazenda } from "@/hooks/useForragemDaFazenda";
import { listEmpresas } from "@/services/empresaService";
import { lerFiltrosMapaGeral, salvarFiltrosMapaGeral, normalizarFiltrosMapa, camadasVisiveis, preferenciaAplicada, tipoDeMapaSalvo } from "@/lib/mapaGeralFiltrosStorage";
import { acoesDoFoco, camadasDoFoco, coloracaoDoFoco, focoEmVigor, focosPermitidos, painelDoFoco, tiposDoEditor } from "@/lib/mapaFoco";
import { useAuth } from "@/lib/AuthContext";
import { useFiltroDoAssistente } from "@/hooks/useFiltroDoAssistente";
import { casarNomes } from "@/domain/assistente/filtroTela";
import { contextoWebGLPerdido, mensagemFalhaMapa, navegadorTemWebGL, mensagemWebglDesligado } from "@/lib/maplibre/falhaWebGL";
import { componenteSobDemanda } from "@/lib/paginaSobDemanda.jsx";
import { fecharMapaGoogleAberto, limparMapaGoogleOrfao, marcarFalhaDoMapaGoogle, usarMapaGoogle } from "@/lib/mapaNativo/mapaGoogleNativo.js";
import { categoriaDoGrupo } from "@/domain/rebanho/nomeDoGrupo";
import { uaDoGrupo } from "@/domain/pastagem/unidadeAnimal";
import { numeroNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";
import { mostrarGravado } from "@/lib/i18n/gravados";

/** D-PROD-366: o mapa do Google (nativo no app, Maps JavaScript API no site) só é carregado quando ligado. */
const MapaGoogleNativo = componenteSobDemanda(() => import("@/components/mapa/MapaGoogleNativo.jsx"));

// D-PROD-304: as janelas de detalhe e os painéis só carregam quando abertos (o mapa abre mais leve).
const DetalhesLote = componenteSobDemanda(() => import("../components/mapa/DetalhesLote"));
const PainelResumoRebanho = componenteSobDemanda(() => import("@/components/mapa/resumo-rebanho/PainelResumoRebanho"));
const DetalhesArea = componenteSobDemanda(() => import("../components/mapa/DetalhesArea"));
const DetalhesPontoSuplementacao = componenteSobDemanda(() => import("../components/mapa/DetalhesPontoSuplementacao"));
const DetalhesBebedouro = componenteSobDemanda(() => import("../components/bebedouros/DetalhesBebedouro"));
const DetalhesPontoComum = componenteSobDemanda(() => import("../components/mapa/DetalhesPontoComum"));
const TarefasMapaPanel = componenteSobDemanda(() => import("../components/mapa/TarefasMapaPanel"));
const DetalhesTarefaMapa = componenteSobDemanda(() => import("../components/mapa/DetalhesTarefaMapa"));
const JanelasDasAtividades = componenteSobDemanda(() => import("@/components/mapa/JanelasDasAtividades"));
const MapaInsights = componenteSobDemanda(() => import("../components/mapa/MapaInsights"));
/** D-PROD-471: a cor do pasto já marcado ao escolher os pastos do cocho no mapa */
const COR_PASTO_ESCOLHIDO = '#2563eb';
const EditorNoMapa = componenteSobDemanda(() => import("@/components/mapa/EditorNoMapa.jsx"));
/** Linhas escondidas no mapa do Google (D-PROD-375): a mesma lista vazia a cada render, sem refazer as linhas. */
const SEM_LINHAS = Object.freeze([]);
/** D-PROD-385: o mapa se atualiza sozinho ao voltar para a tela; não mais que uma vez neste intervalo (ms). */
const MS_ENTRE_ATUALIZACOES = 15_000;
/** O que o mapa relê quando ninguém diz o que mudou. D-PROD-191: a faixa da Categoria de Manejo muda o desenho do lote. */
const CHAVES_DA_ATUALIZACAO_GERAL = Object.freeze(['lotes', 'areas', 'eventosSuplementacao', 'leiturasCocho', 'pontosSuplementacao', 'pontos', 'linhas', 'estoqueLotes', 'categoriasManejo']);


/**
 * @param {{ ativo?: boolean }} props `ativo` (D-PROD-305): o mapa está à vista. Fora do
 *   Mapa Geral ele continua montado e escondido (volta na hora, sem recriar): sem GPS
 *   e, ao voltar, ajusta o tamanho do mapa ao espaço da tela.
 */
export default function MapaGeral({ ativo = true } = {}) {
  const queryClient = useQueryClient();
  // ─── State ───
  const [mapReady, setMapReady] = useState(false);
  const [mapLoadError, setMapLoadError] = useState(null);
  const [mapEpoch, setMapEpoch] = useState(0);
  const [mapInstance, setMapInstance] = useState(null);
  const [mapType, setMapTypeState] = useState('satellite');
  // D-PROD-366/445: o mapa do Google (no app o nativo, com o plugin no APK; no site o Maps JavaScript API) é O mapa,
  // sem escolha. Decidido ao abrir a página; só a falha dele leva ao outro mapa, até fechar.
  const [mapaGoogle] = useState(() => usarMapaGoogle());
  // D-PROD-426: com o mapa do Google a biblioteca do mapa do site nem carrega.
  const mapLibrePronta = useMapLibrePronta(!mapaGoogle);
  const [prefShowAreas, setShowAreas] = useState(true);
  const [prefShowPontos, setShowPontos] = useState(true);
  const [prefShowLinhas, setShowLinhas] = useState(true);
  const [prefShowLotes, setShowLotes] = useState(true);
  const [prefShowCochos, setShowCochos] = useState(true);
  const [prefShowDepositos, setShowDepositos] = useState(true);
  const [prefShowAlertas, setShowAlertas] = useState(true);
  const [prefShowUserLocation, setShowUserLocation] = useState(false);
  const [prefShowNomesAreas, setShowNomesAreas] = useState(true);
  const [prefShowHectaresAreas, setShowHectaresAreas] = useState(true);
  const [userLocation, setUserLocation] = useState(null);
  // D-PROD-302: sem vista salva, o mapa fica escondido até enquadrar a fazenda (no máximo 4 s),
  // para não mostrar o centro padrão antes.
  const [aguardandoEnquadrar, setAguardandoEnquadrar] = useState(false);

  // Filtros avançados — preferência (pref*); o valor aplicado é derivado abaixo
  // (`preferenciaAplicada`), conforme a permissão do painel (D-PROD-137).
  const [prefFiltroCategoria, setFiltroCategoria] = useState(/** @type {string | string[]} */ ('todas'));
  const [prefFiltroIdentificador, setFiltroIdentificador] = useState(/** @type {string | string[]} */ ('todos'));
  const [prefFiltroStatus, setFiltroStatus] = useState(/** @type {string | string[]} */ ('todos'));
  const [prefFiltroSistema, setFiltroSistema] = useState(/** @type {string | string[]} */ ('todos'));
  const [prefFiltroAlertaTipo, setFiltroAlertaTipo] = useState(/** @type {string | string[]} */ ('todos'));
  const [prefFiltroTipoCultura, setFiltroTipoCultura] = useState(/** @type {string | string[]} */ ('todas'));
  const [prefFiltroTipoPastagem, setFiltroTipoPastagem] = useState(/** @type {string | string[]} */ ('todas'));
  const [prefFiltroSetor, setFiltroSetor] = useState(/** @type {string | string[]} */ ('todos'));
  const [prefFiltroPesoMin, setFiltroPesoMin] = useState(null);
  const [prefFiltroPesoMax, setFiltroPesoMax] = useState(null);
  // D-PROD-326: filtros da aba Tarefas.
  const [prefFiltroTarefaStatus, setFiltroTarefaStatus] = useState(/** @type {string | string[]} */ ('todos'));
  const [prefFiltroTarefaPrioridade, setFiltroTarefaPrioridade] = useState(/** @type {string | string[]} */ ('todas'));
  const [prefFiltroTarefaResponsavel, setFiltroTarefaResponsavel] = useState(/** @type {string | string[]} */ ('todos'));
  const [prefFiltroTarefaPrazo, setFiltroTarefaPrazo] = useState(/** @type {string | string[]} */ ('todos'));
  // D-PROD-642: filtros das abas Áreas (ocupada/livre) e Pontos (tipo de ponto).
  const [prefFiltroOcupacao, setFiltroOcupacao] = useState(/** @type {string | string[]} */ ('todas'));
  const [prefFiltroTipoPonto, setFiltroTipoPonto] = useState(/** @type {string | string[]} */ ('todos'));
  // D-PROD-646 (C3): filtros da aba Atividades.
  const [prefFiltroAtividadeGrupo, setFiltroAtividadeGrupo] = useState(/** @type {string | string[]} */ ('todos'));
  const [prefFiltroAtividadeTipo, setFiltroAtividadeTipo] = useState(/** @type {string | string[]} */ ('todos'));
  const [prefFiltroAtividadeOperador, setFiltroAtividadeOperador] = useState(/** @type {string | string[]} */ ('todos'));
  const [prefFiltroAtividadeMaquina, setFiltroAtividadeMaquina] = useState(/** @type {string | string[]} */ ('todas'));
  const [prefFiltroAtividadePeriodo, setFiltroAtividadePeriodo] = useState(/** @type {string | string[]} */ ('todos'));
  const [prefFiltroAtividadeSituacao, setFiltroAtividadeSituacao] = useState(/** @type {string | string[]} */ ('todas'));
  const [prefFiltroAtividadeUltima, setFiltroAtividadeUltima] = useState(/** @type {string | string[]} */ ('todas'));
  // Cor das áreas: a da aba Lotes (`modoColoracao`, como antes) e a da aba Áreas (D-PROD-642).
  const [prefModoColoracao, setModoColoracao] = useState('padrao');
  const [prefModoColoracaoAreas, setModoColoracaoAreas] = useState('padrao');
  const [estiloPasto, setEstiloPasto] = useState('cheio');

  // Painéis
  const [showDetalhesLote, setShowDetalhesLote] = useState(false);
  // D-PROD-213: Resumo do Rebanho (abre pelo cartão do resumo inferior).
  const [showResumoRebanho, setShowResumoRebanho] = useState(false);
  const [selectedLote, setSelectedLote] = useState(null);
  /** D-PROD-430: a movimentação aberta pelo arrastar ou pelos dois toques, sem os detalhes ao fundo. */
  const [movimentacaoSozinha, setMovimentacaoSozinha] = useState(/** @type {{ lotes: any[], destinoId: string|null, chave: number } | null} */ (null));
  const [showDetalhesArea, setShowDetalhesArea] = useState(false);
  const [selectedArea, setSelectedArea] = useState(null);
  const [showDetalhesPontoSupl, setShowDetalhesPontoSupl] = useState(false);
  const [selectedPontoSupl, setSelectedPontoSupl] = useState(null);
  const [showDetalhesBebedouro, setShowDetalhesBebedouro] = useState(false);
  const [pontoComum, setPontoComum] = useState(/** @type {any} */ (null));
  const [selectedBebedouro, setSelectedBebedouro] = useState(null);
  const [showTarefas, setShowTarefas] = useState(false);
  const [tarefasContext, setTarefasContext] = useState(/** @type {{ areaId?: string, areaNome?: string, loteId?: string, loteNome?: string, pontoSuplId?: string, initialCoordinates?: any, initialDraft?: any }} */ ({}));
  /** Nome do local no subtítulo da Gestão de Tarefas (D-PROD-118). */
  const localDasTarefas = /** @type {{ areaNome?: string, loteNome?: string }} */ (tarefasContext).areaNome || /** @type {{ loteNome?: string }} */ (tarefasContext).loteNome || "";
  const [selectedTarefa, setSelectedTarefa] = useState(null);
  const [showDetalhesTarefa, setShowDetalhesTarefa] = useState(false);
  // D-PROD-325: lista, detalhes e formulário da tarefa dividem UMA janela (nada aparece atrás). O formulário
  // aberto fica aqui (o cabeçalho ganha o ✓ no mesmo instante); `animTelaTarefa` desliza a troca de tela.
  const [formularioTarefa, setFormularioTarefa] = useState(/** @type {{ tarefa: any | null, voltarParaLista: boolean } | null} */ (null));
  const [animTelaTarefa, setAnimTelaTarefa] = useState(/** @type {"empurrar" | "voltar" | null} */ (null));
  const [selecionandoLocalTarefa, setSelecionandoLocalTarefa] = useState(false);
  /** D-PROD-387: a marcação do ponto da tarefa, lida na hora do toque (os ouvintes do mapa não esperam o React) */
  const selecionandoRef = useRef(false);
  const [rascunhoTarefa, setRascunhoTarefa] = useState(null);
  const [showInsights, setShowInsights] = useState(false);
  const [showFiltros, setShowFiltros] = useState(false);
  // D-PROD-602: a folha de Visualização, aberta pela barra (computador e tablet) ou pelo olho da pilha (celular).
  const [visualizacaoAberta, setVisualizacaoAberta] = useState(false);
  const celular = useCelular();
  const celularRef = useRef(celular);
  celularRef.current = celular;
  const [prefShowTaskIcons, setShowTaskIcons] = useState(true);
  const [prefDragLotesEnabled, setDragLotesEnabled] = useState(false);
  // D-PROD-218 (B3): foco da barra do topo (Lotes · Pastos · Tarefas). Estado
  // da página, NÃO salvo: o mapa abre sempre em Lotes, como no v12.
  const [foco, setFoco] = useState('lotes');

  // D-PROD-305: saiu do Mapa Geral (ele fica montado e escondido): fecha as janelas e os
  // painéis abertos, senão continuariam por cima da outra tela (são portais).
  useEffect(() => {
    if (ativo) return;
    setShowDetalhesLote(false);
    setShowResumoRebanho(false);
    setShowDetalhesArea(false);
    setShowDetalhesPontoSupl(false);
    setShowDetalhesBebedouro(false);
    setPontoComum(null);
    setShowTarefas(false);
    setShowDetalhesTarefa(false);
    setSelecionandoLocalTarefa(false);
    setShowInsights(false);
    setShowFiltros(false);
  }, [ativo]);

  const empresaSelecionadaId = useEmpresaSelecionadaId();

  // ─── Dia civil da FAZENDA (D-PROD-178) ───
  // O nível do cocho conta dias civis no fuso da fazenda (`Empresa.fuso_horario`)
  // e vira sozinho à meia-noite NAQUELE fuso (um timer de módulo, sem refetch).
  // Mesmo resumo de empresas do Layout (cache compartilhado). Empresa sem fuso
  // configurado: relógio do navegador (`hojeNoFuso(null)`).
  const empresasQuery = useQuery({
    queryKey: ['empresas'],
    queryFn: () => listEmpresas(),
    enabled: Boolean(empresaSelecionadaId),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false
  });
  const empresaDoMapa = useMemo(() => {
    const lista = Array.isArray(empresasQuery.data) ? empresasQuery.data : [];
    return lista.find((e) => String(e?.id) === String(empresaSelecionadaId)) ?? null;
  }, [empresasQuery.data, empresaSelecionadaId]);
  const fusoFazenda = useMemo(
    () => (typeof empresaDoMapa?.fuso_horario === 'string' && empresaDoMapa.fuso_horario ? empresaDoMapa.fuso_horario : null),
    [empresaDoMapa]
  );
  const visualizacaoRebanho = useMemo(
    () => (typeof empresaDoMapa?.visualizacao_rebanho === 'string' && empresaDoMapa.visualizacao_rebanho ? empresaDoMapa.visualizacao_rebanho : 'por_lote'),
    [empresaDoMapa]
  );
  const hoje = useDiaCivil(fusoFazenda);

  const mapRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const disposeMapRef = useRef(null);
  const firstFitDoneRef = useRef(false);
  const mapViewRestoredRef = useRef(false);
  const longPressTimerRef = useRef(null);
  const longPressStartRef = useRef(null);
  const longPressTriggeredRef = useRef(false);
  const ignoreNextMapClickRef = useRef(false);
  const renderer = useMapRenderer(mapInstanceRef);
  // Mapa do Google do site (D-PROD-369): os mesmos lotes, cochos, pontos e tarefas, pelo mesmo contrato do renderer.
  const [mapaGoogleWeb, setMapaGoogleWeb] = useState(/** @type {any} */ (null));
  const marcadoresGoogle = useMarcadoresGoogle(mapaGoogleWeb);
  const rendererEnsureRef = useRef(renderer.ensureLayers);
  const rendererHitRef = useRef(renderer.hitArea);
  const rendererHitLoteRef = useRef(renderer.hitLote);
  const rendererHitPontoRef = useRef(renderer.hitPonto);
  const rendererEstiloRef = useRef(renderer.setEstiloPasto);
  rendererEstiloRef.current = renderer.setEstiloPasto;
  useEffect(() => {
    if (mapReady) rendererEstiloRef.current?.(estiloPasto);
  }, [mapReady, estiloPasto]);
  rendererHitRef.current = renderer.hitArea;
  rendererHitLoteRef.current = renderer.hitLote;
  rendererHitPontoRef.current = renderer.hitPonto;
  rendererEnsureRef.current = renderer.ensureLayers;
  const basemap = useBasemap(mapInstance, {
    inicial: BASEMAP_IDS.SATELITE,
    reaplicarCamadas: () => rendererEnsureRef.current?.(),
  });
  const basemapSetRef = useRef(basemap.setBasemap);
  basemapSetRef.current = basemap.setBasemap;
  const setMapType = useCallback((tipo) => {
    setMapTypeState(tipo);
    basemapSetRef.current(tipo === 'satellite' ? BASEMAP_IDS.SATELITE : BASEMAP_IDS.RUAS);
  }, []);
  const mapTypeEfetivo = basemap.basemapId === BASEMAP_IDS.SATELITE ? 'satellite' : 'roadmap';

  const { setores } = useSetorAreas(empresaSelecionadaId);
  useEffect(() => {firstFitDoneRef.current = false;mapViewRestoredRef.current = false;}, [empresaSelecionadaId]);

  const { data: currentUser = null } = useQuery({
    queryKey: ['mapa-geral-user'],
    // Online lê do provider e persiste; offline devolve o último conhecido.
    // A política inteira vive no service (P1.2, seção 10).
    queryFn: () => getCurrentUser(),
    staleTime: 5 * 60 * 1000
  });

  // Permissão EFETIVA da própria conta (mesma regra do servidor): papel real
  // (`administrador_fazenda`) ou a linha da conta pelo login. Revalida no foco e
  // a cada 30 s; sem linha/falha = nada liberado (antes: tudo, por fallback).
  // D-PROD-726: a conta de quem usa, para "Minhas tarefas" (a mesma do painel de tarefas).
  const usuarioId = typeof currentUser?.id === 'string' && currentUser.id ? currentUser.id : null;
  const loginAtual = currentUser?.login || currentUser?.email || null;
  const { data: permissaoAtual = null, isFetched: permissaoLida } = useQuery({
    queryKey: ['permissao-efetiva', loginAtual, currentUser?.administrador_fazenda === true],
    queryFn: () => carregarPermissaoEfetiva(currentUser),
    enabled: Boolean(loginAtual),
    staleTime: 30 * 1000,
    refetchInterval: 60 * 1000,
    refetchOnWindowFocus: true
  });

  useEffect(() => {
    const revalidar = () => queryClient.invalidateQueries({ queryKey: ['permissao-efetiva'] });
    window.addEventListener(EVENTO_PERMISSOES_ATUALIZADAS, revalidar);
    window.addEventListener('online', revalidar);
    return () => {
      window.removeEventListener(EVENTO_PERMISSOES_ATUALIZADAS, revalidar);
      window.removeEventListener('online', revalidar);
    };
  }, [queryClient]);

  const acessoTotalTelas = ehAdministrador(currentUser) || permissaoAtual?.is_admin === true;

  const mapaGeralPermissions = useMemo(() => {
    if (acessoTotalTelas) return { ...MAPA_GERAL_ACESSO_TOTAL };
    return normalizeMapaGeralPermissions(
      permissaoAtual?.mapa_geral_permissoes,
      canAccessPage(permissaoAtual, 'pec-mapa-geral', 'mapa')
    );
  }, [acessoTotalTelas, permissaoAtual]);

  // D-PROD-540: a pílula "Atividades" dos Detalhes da Área: quem vê a tela Atividades (menu Manejo). Lançar, editar e
  // excluir lá dentro seguem as ações da mesma tela.
  const podeAtividadesNoMapa = useMemo(
    () => acessoTotalTelas || canPerformAction(permissaoAtual, TELA_LANCAR_ATIVIDADE, MODULO_LANCAR_ATIVIDADE, "visualizar"),
    [acessoTotalTelas, permissaoAtual],
  );
  // D-PROD-561: o "+" da aba Atividades (lançar) segue a ação "novo" da mesma tela.
  const podeLancarAtividadeNoMapa = useMemo(
    () => acessoTotalTelas || permiteLancarAtividade(permissaoAtual),
    [acessoTotalTelas, permissaoAtual],
  );

  // D-PROD-137 (BEB-01): o histórico do bebedouro não tem chave própria do
  // mapa; o servidor exige concessões de TELA (GUARDAS.bebedouroHistorico).
  // O diálogo só oferece o que essa mesma regra libera.
  const podeLancarBebedouro = useMemo(
    () => acessoTotalTelas || podeLancarNoBebedouro(permissaoAtual),
    [acessoTotalTelas, permissaoAtual]
  );
  const podeExcluirBebedouro = useMemo(
    () => acessoTotalTelas || podeExcluirLancamentoBebedouro(permissaoAtual),
    [acessoTotalTelas, permissaoAtual]
  );

  // A situação do capim grava no cadastro de Estações: a mesma regra do servidor (GUARDAS.estacao) — criar com "novo"
  // ou "salvar", terminar/confirmar a de antes com "editar" ou "salvar", na tela pec-estacoes.
  const podeSituacaoCapim = useMemo(() => {
    const acao = (/** @type {string} */ a) => acessoTotalTelas || canPerformAction(permissaoAtual, 'pec-estacoes', 'manejo', a);
    return { criar: acao('novo') || acao('salvar'), editar: acao('editar') || acao('salvar') };
  }, [acessoTotalTelas, permissaoAtual]);

  // D-PROD-333: o "+" da aba Pontos abre o cadastro de pontos — só para quem pode cadastrar no Cadastro do Mapa.
  const podeCadastrarPonto = acessoTotalTelas || canPerformAction(permissaoAtual, 'pec-mapa-cadastro', 'mapa', 'novo');
  // D-PROD-385: o editor no mapa segue as ações do Cadastro do Mapa (novo, editar, excluir): o que a pessoa não pode
  // fazer não aparece; sem nenhuma das três, o editor nem abre.
  const podeNoEditor = useMemo(() => ({
    novo: podeCadastrarPonto,
    editar: acessoTotalTelas || canPerformAction(permissaoAtual, 'pec-mapa-cadastro', 'mapa', 'editar'),
    excluir: acessoTotalTelas || canPerformAction(permissaoAtual, 'pec-mapa-cadastro', 'mapa', 'excluir'),
  }), [podeCadastrarPonto, acessoTotalTelas, permissaoAtual]);
  const podeAbrirEditor = podeNoEditor.novo || podeNoEditor.editar || podeNoEditor.excluir;
  // D-PROD-364: a régua aberta ('linha' = distância, 'area' = área) ou fechada.
  // D-PROD-385: o editor no próprio mapa do Google (cadastro sem trocar de tela), o pasto tocado nele e o rascunho
  const [editorAberto, setEditorAberto] = useState(false);
  // D-PROD-385: a régua de qualquer aba abre o editor no mapa só para medir (sem trocar de tela)
  const [editorSoRegua, setEditorSoRegua] = useState(false);
  const [itemNoEditor, setItemNoEditor] = useState(/** @type {null | { tipo: 'area' | 'ponto' | 'linha' | 'deposito', item: any }} */ (null));
  // D-PROD-471: o formulário do ponto (aberto no editor) pede para escolher no próprio mapa os pastos do cocho ou o
  // depósito de origem — `ids`: os pastos já marcados (pintados de azul)
  const [escolhaNoEditor, setEscolhaNoEditor] = useState(/** @type {null | { tipo: 'areas' | 'deposito', ids: string[] }} */ (null));
  const escolhaNoEditorRef = useRef(escolhaNoEditor);
  escolhaNoEditorRef.current = escolhaNoEditor;
  const [desenhoNoEditor, setDesenhoNoEditor] = useState(/** @type {any} */ (null));
  const toqueNoDesenhoRef = useRef(/** @type {null | ((alvo: any) => void)} */ (null));
  // D-PROD-405/408: o Cadastro do Mapa abre aqui o editor direto por um pedido no endereço (`?editor=pontos-lote`,
  // `?editor=novo&tipo=…`, `?editor=editar&tipo=…&id=…`; ver `pedidoDoEditor`); ao salvar ou fechar, volta ao
  // cadastro, na aba de origem. `editorPedido`: o pedido que o editor aberto atende (o item já achado no mapa).
  // D-PROD-642: o editor aberto pelo "+" de uma aba mostra só os itens dela (Áreas: áreas e linhas; Pontos: pontos).
  const [editorTipos, setEditorTipos] = useState(/** @type {readonly string[] | null} */ (null));
  const [editorPedido, setEditorPedido] = useState(/** @type {null | { acao: 'lote' | 'novo' | 'editar', tipo: string | null, item: any, n: number }} */ (null));
  /** a volta ao cadastro (`aba=…`) do editor aberto por um pedido; `null`: aberto aqui mesmo, no Mapa Geral */
  const voltarAoCadastroRef = useRef(/** @type {string | null} */ (null));
  /** o pedido do endereço já atendido (o pedido fica no endereço enquanto o editor está aberto) */
  const pedidoAtendidoRef = useRef(/** @type {string | null} */ (null));
  const [parametrosDoEndereco] = useSearchParams();
  const navegar = useNavigate();
  const pedidoDoEditor = useMemo(() => (ativo ? lerPedido(parametrosDoEndereco) : null), [ativo, parametrosDoEndereco]);
  const permissaoConhecida = acessoTotalTelas || permissaoLida;
  /** Fecha o editor e devolve a volta ao cadastro, se ele foi aberto por um pedido do Cadastro do Mapa. */
  const fecharEditor = useCallback(() => {
    const volta = voltarAoCadastroRef.current;
    voltarAoCadastroRef.current = null;
    setEditorAberto(false); setEditorSoRegua(false); setEditorPedido(null); setEditorTipos(null); setItemNoEditor(null); setDesenhoNoEditor(null); setEscolhaNoEditor(null);
    return volta;
  }, []);
  // D-PROD-408: saiu do Mapa Geral com o editor aberto por um pedido (o voltar do aparelho ou do navegador, que já leva
  // ao cadastro): o editor fecha. Senão ele continuaria aberto escondido (a janela dos dados é um portal, por cima da
  // outra tela) e apareceria ao abrir o Mapa Geral de novo, ainda preso à volta ao cadastro.
  useEffect(() => {
    if (!ativo && voltarAoCadastroRef.current) fecharEditor();
  }, [ativo, fecharEditor]);

  const podeUsarTarefasMapa = useMemo(() => {
    if (acessoTotalTelas) return mapaGeralPermissions.visualizar_tarefas;
    return mapaGeralPermissions.visualizar_tarefas && canAccessPage(permissaoAtual, 'gt-lancamentos', 'gestao-tarefas');
  }, [acessoTotalTelas, permissaoAtual, mapaGeralPermissions.visualizar_tarefas]);

  // A chave "Tarefas" dos Filtros segue a MESMA regra do desenho e do botão
  // Tarefas (`podeUsarTarefasMapa`, que também pede a tela Gestão de Tarefas):
  // sem ela a chave não teria efeito e só gravaria preferência (PREF-04).
  const permissoesDoPainelFiltros = useMemo(
    () => ({ ...mapaGeralPermissions, visualizar_tarefas: podeUsarTarefasMapa }),
    [mapaGeralPermissions, podeUsarTarefasMapa]
  );

  // ─── Foco do mapa (D-PROD-218, B2/B3) ───
  // Segmentos por permissão: Lotes sempre; Pastos com "Ver áreas"; Tarefas com
  // a mesma regra do antigo botão Tarefas. Perdeu a permissão do foco atual →
  // volta para Lotes (o desenho já usa o foco em vigor; o efeito acerta o estado).
  // D-PROD-561: a aba Atividades com a permissão de ver atividades (e de ver áreas, que ela pinta).
  // D-PROD-642: a aba Pontos com "Ver cochos" ou "Ver pontos de referência".
  const focosDoMapa = useMemo(() => focosPermitidos({
    visualizarAreas: mapaGeralPermissions.visualizar_areas === true,
    verPontos: mapaGeralPermissions.visualizar_cochos_suplementacao === true || mapaGeralPermissions.visualizar_pontos_referencia === true,
    usarTarefas: podeUsarTarefasMapa === true,
    verAtividades: podeAtividadesNoMapa === true,
  }), [mapaGeralPermissions.visualizar_areas, mapaGeralPermissions.visualizar_cochos_suplementacao, mapaGeralPermissions.visualizar_pontos_referencia, podeUsarTarefasMapa, podeAtividadesNoMapa]);
  const focoAtivo = focoEmVigor(foco, focosDoMapa);
  useEffect(() => {
    if (focoAtivo !== foco) setFoco(focoAtivo);
  }, [foco, focoAtivo]);
  // Objeto constante por foco: serve de dependência dos `sync*` sem redesenhar à toa.
  const camadasFoco = camadasDoFoco(focoAtivo);
  // D-PROD-642: o que dá para fazer na aba (editor, mover lotes, toque longo, toque na área, cores, resumo).
  const acoesFoco = acoesDoFoco(focoAtivo);
  // D-PROD-726: o editor de cada aba diz o que ele mexe nela (áreas e linhas, ou pontos).
  const rotuloDoEditor = acoesFoco.editor === 'pontos' ? t("maps.editarPontos", "Editar pontos") : t("maps.editarAreasELinhas", "Editar áreas e linhas");
  // D-PROD-642: segurar o dedo no mapa (MapLibre) abre tarefa nova SÓ na aba Tarefas.
  const toqueLongoLiberado = podeUsarTarefasMapa && acoesFoco.toqueLongoTarefa;
  // D-PROD-561: aba Atividades — a última atividade de cada pasto (cor e texto) e as janelas da aba.
  const naAbaAtividades = focoAtivo === 'atividades';
  const naAbaAtividadesRef = useRef(false);
  naAbaAtividadesRef.current = naAbaAtividades;
  const [janelaAtividades, setJanelaAtividades] = useState(/** @type {any} */ (null));
  // D-PROD-701: as janelas só carregam na primeira abertura; depois ficam, para fechar com o mesmo movimento de sempre.
  const atividadesJaAbriramRef = useRef(false);
  if (janelaAtividades) atividadesJaAbriramRef.current = true;

  // ─── Preferências de camadas/filtros POR USUÁRIO (fazenda + conta + empresa) ───
  // O que o usuário escolheu (pref*) fica salvo; o que aparece no mapa é a
  // preferência E a permissão. Antes, a permissão ainda carregando (= nada
  // liberado) DESLIGAVA Áreas/Detalhes/Lotes e isso era gravado por cima da
  // preferência — todo acesso começava "limpo".
  // Fazenda da sessão: a do usuário (/auth/contexto) ou a do AuthContext. Sem
  // ela não há escopo — nada é lido nem gravado (nunca um tenant "-" comum).
  const { clienteId: clienteIdSessao } = useAuth();
  const clienteFiltros = currentUser?.cliente_id || clienteIdSessao || null;
  const escopoFiltros = useMemo(() => {
    if (!clienteFiltros || !loginAtual || !empresaSelecionadaId) return null;
    return { clienteId: clienteFiltros, login: loginAtual, empresaId: empresaSelecionadaId, chave: `${clienteFiltros}:${loginAtual}:${empresaSelecionadaId}` };
  }, [clienteFiltros, loginAtual, empresaSelecionadaId]);
  const [filtrosCarregados, setFiltrosCarregados] = useState(null);
  // Escopo e permissão no momento em que uma resposta assíncrona chega (GPS):
  // a resposta só vale para o escopo em que foi pedida (D-PROD-137, PREF-07).
  const escopoChaveRef = useRef(/** @type {string|null} */ (null));
  escopoChaveRef.current = escopoFiltros?.chave ?? null;
  const podeLocalizarRef = useRef(false);
  podeLocalizarRef.current = mapaGeralPermissions.visualizar_localizacao === true;

  // Sem "Ver filtros e camadas" não há painel para ver nem desfazer o que foi
  // salvo: o mapa mostra o PADRÃO nesses campos, e a preferência fica guardada,
  // intacta, para quando a permissão voltar (D-PROD-137, PREF-02). Colorir
  // também exige ver as áreas (é o mesmo `podeColorir` do painel Visualização).
  const podeFiltrar = mapaGeralPermissions.visualizar_filtros_camadas === true;
  const podeColorir = podeFiltrar && mapaGeralPermissions.visualizar_areas === true;
  const prefAplicada = preferenciaAplicada({
    showAreas: prefShowAreas, showNomesAreas: prefShowNomesAreas, showHectaresAreas: prefShowHectaresAreas,
    showPontos: prefShowPontos, showLinhas: prefShowLinhas, showLotes: prefShowLotes, showCochos: prefShowCochos,
    showDepositos: prefShowDepositos, showAlertas: prefShowAlertas, showTaskIcons: prefShowTaskIcons,
    showUserLocation: prefShowUserLocation, dragLotesEnabled: prefDragLotesEnabled,
    filtroCategoria: prefFiltroCategoria, filtroIdentificador: prefFiltroIdentificador, filtroStatus: prefFiltroStatus,
    filtroSistema: prefFiltroSistema, filtroAlertaTipo: prefFiltroAlertaTipo, filtroTipoCultura: prefFiltroTipoCultura,
    filtroTipoPastagem: prefFiltroTipoPastagem, filtroSetor: prefFiltroSetor,
    filtroPesoMin: prefFiltroPesoMin, filtroPesoMax: prefFiltroPesoMax, modoColoracao: prefModoColoracao,
    filtroTarefaStatus: prefFiltroTarefaStatus, filtroTarefaPrioridade: prefFiltroTarefaPrioridade,
    filtroTarefaResponsavel: prefFiltroTarefaResponsavel, filtroTarefaPrazo: prefFiltroTarefaPrazo,
    filtroOcupacao: prefFiltroOcupacao, filtroTipoPonto: prefFiltroTipoPonto, modoColoracaoAreas: prefModoColoracaoAreas,
    filtroAtividadeGrupo: prefFiltroAtividadeGrupo, filtroAtividadeTipo: prefFiltroAtividadeTipo,
    filtroAtividadeOperador: prefFiltroAtividadeOperador, filtroAtividadeMaquina: prefFiltroAtividadeMaquina,
    filtroAtividadePeriodo: prefFiltroAtividadePeriodo, filtroAtividadeSituacao: prefFiltroAtividadeSituacao,
    filtroAtividadeUltima: prefFiltroAtividadeUltima,
  }, { podeFiltrar, podeColorir });
  const {
    showHectaresAreas, showTaskIcons,
    filtroCategoria, filtroIdentificador, filtroStatus, filtroSistema, filtroAlertaTipo,
    filtroTipoCultura, filtroTipoPastagem, filtroSetor, filtroPesoMin, filtroPesoMax,
    filtroTarefaStatus, filtroTarefaPrioridade, filtroTarefaResponsavel, filtroTarefaPrazo,
    filtroOcupacao, filtroTipoPonto,
    filtroAtividadeGrupo, filtroAtividadeTipo, filtroAtividadeOperador, filtroAtividadeMaquina,
    filtroAtividadePeriodo, filtroAtividadeSituacao, filtroAtividadeUltima,
  } = prefAplicada;
  // D-PROD-642: a cor das áreas em vigor é a da aba (Lotes e Áreas guardam cada uma a sua; nas outras, a cor da área).
  const modoColoracao = coloracaoDoFoco(focoAtivo, { lotes: prefAplicada.modoColoracao, areas: prefAplicada.modoColoracaoAreas });
  const modosColoracaoDaAba = Array.isArray(acoesFoco.cores) ? acoesFoco.cores : [];
  /** Muda a cor da aba aberta (a da aba Lotes ou a da aba Áreas). */
  const setModoColoracaoDaAba = useCallback((/** @type {string} */ modo) => {
    if (focoAtivo === 'areas') setModoColoracaoAreas(modo);
    else setModoColoracao(modo);
  }, [focoAtivo]);

  const {
    showAreas, showNomesAreas, showPontos, showLinhas, showLotes, showCochos, showDepositos, showAlertas,
    showUserLocation, dragLotesEnabled,
  } = camadasVisiveis(prefAplicada, mapaGeralPermissions);

  useEffect(() => {
    if (!escopoFiltros) return;
    // Estado COMPLETO do escopo novo: o salvo dele ou o padrão (Áreas, Detalhes
    // Áreas e Lotes ligados). Nenhum valor do escopo anterior sobrevive; a
    // marca de carregado vai no MESMO lote de atualizações, então a gravação só
    // roda já com os valores deste escopo.
    const salvo = lerFiltrosMapaGeral(escopoFiltros);
    const st = normalizarFiltrosMapa(salvo);
    // D-PROD-536: ruas/satélite como o usuário deixou (satélite sem preferência), no estado e no mapa base.
    setMapType(tipoDeMapaSalvo(salvo));
    setShowAreas(st.showAreas);
    setShowNomesAreas(st.showNomesAreas);
    setShowHectaresAreas(st.showHectaresAreas);
    setShowLotes(st.showLotes);
    setShowPontos(st.showPontos);
    setShowLinhas(st.showLinhas);
    setShowCochos(st.showCochos);
    setShowDepositos(st.showDepositos);
    setShowAlertas(st.showAlertas);
    setShowUserLocation(st.showUserLocation);
    setShowTaskIcons(st.showTaskIcons);
    setDragLotesEnabled(st.dragLotesEnabled);
    setFiltroCategoria(st.filtroCategoria);
    setFiltroIdentificador(st.filtroIdentificador);
    setFiltroStatus(st.filtroStatus);
    setFiltroSistema(st.filtroSistema);
    setFiltroAlertaTipo(st.filtroAlertaTipo);
    setFiltroTipoCultura(st.filtroTipoCultura);
    setFiltroTipoPastagem(st.filtroTipoPastagem);
    setFiltroSetor(st.filtroSetor);
    setFiltroPesoMin(st.filtroPesoMin);
    setFiltroPesoMax(st.filtroPesoMax);
    setFiltroTarefaStatus(st.filtroTarefaStatus);
    setFiltroTarefaPrioridade(st.filtroTarefaPrioridade);
    setFiltroTarefaResponsavel(st.filtroTarefaResponsavel);
    setFiltroTarefaPrazo(st.filtroTarefaPrazo);
    setFiltroOcupacao(st.filtroOcupacao);
    setFiltroTipoPonto(st.filtroTipoPonto);
    setFiltroAtividadeGrupo(st.filtroAtividadeGrupo);
    setFiltroAtividadeTipo(st.filtroAtividadeTipo);
    setFiltroAtividadeOperador(st.filtroAtividadeOperador);
    setFiltroAtividadeMaquina(st.filtroAtividadeMaquina);
    setFiltroAtividadePeriodo(st.filtroAtividadePeriodo);
    setFiltroAtividadeSituacao(st.filtroAtividadeSituacao);
    setFiltroAtividadeUltima(st.filtroAtividadeUltima);
    setModoColoracao(st.modoColoracao);
    setModoColoracaoAreas(st.modoColoracaoAreas);
    setEstiloPasto(st.estiloPasto);
    setFiltrosCarregados(escopoFiltros.chave);
  }, [escopoFiltros, setMapType]);

  useEffect(() => {
    // Só grava depois de a preferência DESTE usuário nesta empresa ter sido
    // aplicada: antes disso o estado ainda é o padrão e apagaria o que ele salvou.
    if (!escopoFiltros || filtrosCarregados !== escopoFiltros.chave) return;
    // Grava SÓ a preferência (pref*), nunca o valor aplicado: o PADRÃO mostrado
    // por falta de permissão não sobrescreve o que o usuário escolheu.
    salvarFiltrosMapaGeral(escopoFiltros, {
      mapType,
      showAreas: prefShowAreas,
      showPontos: prefShowPontos,
      showLinhas: prefShowLinhas,
      showLotes: prefShowLotes,
      showTaskIcons: prefShowTaskIcons,
      dragLotesEnabled: prefDragLotesEnabled,
      showCochos: prefShowCochos,
      showDepositos: prefShowDepositos,
      showAlertas: prefShowAlertas,
      showUserLocation: prefShowUserLocation,
      showNomesAreas: prefShowNomesAreas,
      showHectaresAreas: prefShowHectaresAreas,
      filtroCategoria: prefFiltroCategoria,
      filtroIdentificador: prefFiltroIdentificador,
      filtroStatus: prefFiltroStatus,
      filtroSistema: prefFiltroSistema,
      filtroAlertaTipo: prefFiltroAlertaTipo,
      filtroTipoCultura: prefFiltroTipoCultura,
      filtroTipoPastagem: prefFiltroTipoPastagem,
      filtroSetor: prefFiltroSetor,
      filtroPesoMin: prefFiltroPesoMin,
      filtroPesoMax: prefFiltroPesoMax,
      filtroTarefaStatus: prefFiltroTarefaStatus,
      filtroTarefaPrioridade: prefFiltroTarefaPrioridade,
      filtroTarefaResponsavel: prefFiltroTarefaResponsavel,
      filtroTarefaPrazo: prefFiltroTarefaPrazo,
      filtroOcupacao: prefFiltroOcupacao,
      filtroTipoPonto: prefFiltroTipoPonto,
      filtroAtividadeGrupo: prefFiltroAtividadeGrupo,
      filtroAtividadeTipo: prefFiltroAtividadeTipo,
      filtroAtividadeOperador: prefFiltroAtividadeOperador,
      filtroAtividadeMaquina: prefFiltroAtividadeMaquina,
      filtroAtividadePeriodo: prefFiltroAtividadePeriodo,
      filtroAtividadeSituacao: prefFiltroAtividadeSituacao,
      filtroAtividadeUltima: prefFiltroAtividadeUltima,
      modoColoracao: prefModoColoracao,
      modoColoracaoAreas: prefModoColoracaoAreas,
      estiloPasto,
    });
  }, [escopoFiltros, filtrosCarregados, mapType, prefFiltroTarefaStatus, prefFiltroTarefaPrioridade, prefFiltroTarefaResponsavel, prefFiltroTarefaPrazo, prefShowAreas, prefShowPontos, prefShowLinhas, prefShowLotes, prefShowTaskIcons, prefDragLotesEnabled, prefShowCochos, prefShowDepositos, prefShowAlertas, prefShowUserLocation, prefShowNomesAreas, prefShowHectaresAreas, prefFiltroCategoria, prefFiltroIdentificador, prefFiltroStatus, prefFiltroSistema, prefFiltroAlertaTipo, prefFiltroTipoCultura, prefFiltroTipoPastagem, prefFiltroSetor, prefFiltroPesoMin, prefFiltroPesoMax, prefModoColoracao, prefModoColoracaoAreas, prefFiltroOcupacao, prefFiltroTipoPonto, prefFiltroAtividadeGrupo, prefFiltroAtividadeTipo, prefFiltroAtividadeOperador, prefFiltroAtividadeMaquina, prefFiltroAtividadePeriodo, prefFiltroAtividadeSituacao, prefFiltroAtividadeUltima, estiloPasto]);

  // ─── Queries ───
  const ST = 5 * 60 * 1000;
  // Primeira leitura de uma chave depois de um cadastro/exclusão que a afeta vai ao servidor com force; com rede, a
  // cópia do aparelho primeiro e o servidor em segundo plano. D-PROD-458: a função de leitura é a MESMA das telas que
  // dividem a chave com o mapa (`lerChaveDoMapa`): o React Query guarda uma só por chave.
  const createMapaQuery = (cacheKey, options = {}) => ({
    queryKey: ['mapa-cache', cacheKey, empresaSelecionadaId, options.enabledKey || 'default'],
    queryFn: () => lerChaveDoMapa({
      queryClient,
      chave: cacheKey,
      // Ícones e permissões são do TENANT: o mapaCacheService troca a empresa
      // pelo tenant da sessão (antes iam para `__GLOBAL__`, sem dono; D-PROD-137).
      empresaId: empresaSelecionadaId,
      queryKey: ['mapa-cache', cacheKey, empresaSelecionadaId, options.enabledKey || 'default'],
    }),
    enabled: Boolean(options.enabled ?? !!empresaSelecionadaId),
    staleTime: options.staleTime ?? ST,
    refetchOnWindowFocus: options.refetchOnWindowFocus ?? false,
    placeholderData: []
  });

  const { data: areasBase = [], isPlaceholderData: areasAindaCarregando } = useQuery(createMapaQuery('areas'));
  const { data: pontos = [], isPlaceholderData: pontosAindaCarregando } = useQuery(createMapaQuery('pontos'));
  const { data: bebedouros = [] } = useBebedouros(empresaSelecionadaId);
  const { data: pontosSuplementacao = [], refetch: refetchPontosSupl } = useQuery(createMapaQuery('pontosSuplementacao'));
  const { data: linhas = [], isPlaceholderData: linhasAindaCarregando } = useQuery(createMapaQuery('linhas'));
  const { data: lotesBase = [], refetch: refetchLotes } = useQuery(createMapaQuery('lotes', { staleTime: 15 * 1000, refetchOnWindowFocus: true }));
  const { data: iconesConfig = [] } = useQuery(createMapaQuery('icones', { enabled: true, staleTime: 10 * 60 * 1000 }));
  // D-PROD-191: o ícone do lote vem do código, pela faixa de idade da Categoria de
  // Manejo de cada posição; a lista fica no cache do mapa e o ícone sai offline.
  const { data: categoriasManejo = [] } = useQuery(createMapaQuery('categoriasManejo'));

  useEffect(() => {
    iconesConfig.forEach((icone) => {
      // Ícone de Lote por upload não é mais usado no mapa (D-PROD-191): não baixa.
      if (icone.tipo_entidade === 'Lote') return;
      [icone.icone_url, icone.sub_icone_url].filter(Boolean).forEach((url) => {
        const image = new Image();
        image.src = url;
      });
    });
  }, [iconesConfig]);

  const { data: eventosSuplBrutos = [], refetch: refetchEventosSupl } = useQuery(createMapaQuery('eventosSuplementacao'));
  // D-PROD-269: lançamento de cocho excluído (situacao 'cancelado', de cópia antiga do aparelho) não
  // entra em nada do mapa — alertas, marcadores, detalhes e insights contam igual. Mesma identidade sem excluído.
  const eventosSupl = useMemo(() => semExcluidos(eventosSuplBrutos), [eventosSuplBrutos]);
  // D-PROD-205: leituras de cocho — o farol do cocho (vermelho/verde/azul/cinza).
  const { data: leiturasCocho = [] } = useQuery(createMapaQuery('leiturasCocho'));
  const { data: estoqueLotes = [] } = useQuery(createMapaQuery('estoqueLotes'));
  const { data: produtos = [] } = useQuery(createMapaQuery('produtos'));
  const { data: tarefasMapa = [], refetch: refetchTarefas } = useQuery(createMapaQuery('tarefas', { enabled: !!empresaSelecionadaId && podeUsarTarefasMapa, enabledKey: podeUsarTarefasMapa ? 'on' : 'off' }));

  const areas = useMemo(() => {
    return areasBase.filter((area) => area?.empresa_id === empresaSelecionadaId && area?.ativo !== false);
  }, [areasBase, empresaSelecionadaId]);

  const areaIdsValidos = useMemo(() => new Set(areas.map((area) => area.id)), [areas]);

  // D-PROD-405/408: atende o pedido do Cadastro do Mapa (uma vez por pedido). Sem a ação que ele exige, com o tipo
  // desconhecido ou com um item que não está no mapa: avisa e volta ao cadastro. Na edição, espera as listas do mapa
  // (o item aberto é o registro do mapa, a versão que o servidor confere ao gravar).
  useEffect(() => {
    if (!pedidoDoEditor) {
      pedidoAtendidoRef.current = null;
      return;
    }
    if (!permissaoConhecida || pedidoAtendidoRef.current === pedidoDoEditor.chave) return;
    const volta = voltaDoPedido(pedidoDoEditor);
    const desistir = (/** @type {string} */ aviso) => {
      pedidoAtendidoRef.current = pedidoDoEditor.chave;
      toast.error(aviso);
      navegar(`${createPageUrl('MapaCadastro')}?${volta}`, { replace: true });
    };
    if (!pedidoDoEditor.valido) {
      desistir(t("maps.naoFoiPossivelAbrirOEditorDo", "Não foi possível abrir o editor do mapa: o pedido do cadastro não é válido."));
      return;
    }
    const acao = permissaoDoPedido(pedidoDoEditor);
    if (!podeNoEditor[acao]) {
      desistir(acao === 'editar' ? t("maps.voceNaoTemPermissaoParaEditarNo", "Você não tem permissão para editar no mapa.") : t("maps.voceNaoTemPermissaoParaCadastrarNo", "Você não tem permissão para cadastrar no mapa."));
      return;
    }
    let item = null;
    if (pedidoDoEditor.acao === 'editar') {
      const { tipo, id } = pedidoDoEditor;
      const lista = tipo === 'area' ? areas : tipo === 'linha' ? linhas : pontos;
      const carregando = areasAindaCarregando || (tipo === 'linha' ? linhasAindaCarregando : tipo === 'ponto' ? pontosAindaCarregando : false);
      item = lista.find((x) => x?.id != null && String(x.id) === id) || null;
      if (!item) {
        if (carregando) return;
        desistir(t("maps.naoAcheiNoMapaAtualizeOCadastro", "Não achei {{item}} no mapa. Atualize o cadastro e tente de novo.", { item: tipo === 'area' ? t("maps.estaArea", "esta área") : tipo === 'linha' ? t("maps.estaLinha", "esta linha") : t("maps.estePonto", "este ponto") }));
        return;
      }
    }
    pedidoAtendidoRef.current = pedidoDoEditor.chave;
    voltarAoCadastroRef.current = volta;
    setItemNoEditor(null);
    setDesenhoNoEditor(null);
    setEditorSoRegua(false);
    setEditorPedido((antes) => ({ acao: pedidoDoEditor.acao, tipo: pedidoDoEditor.tipo, item, n: (antes?.n ?? 0) + 1 }));
    setEditorAberto(true);
  }, [pedidoDoEditor, permissaoConhecida, podeNoEditor, areas, linhas, pontos, areasAindaCarregando, linhasAindaCarregando, pontosAindaCarregando, navegar]);

  // Área do lote aberto no Detalhes do Lote: vai no cabeçalho do diálogo (D-PROD-144).
  const areaDoDetalhe = useMemo(() => {
    const primeiro = Array.isArray(selectedLote) ? selectedLote[0] : selectedLote;
    return areas.find((a) => a.id === primeiro?.area_atual_id)?.nome || primeiro?.area_atual_nome || "";
  }, [selectedLote, areas]);
  // Detalhes do Lote v12 (D-PROD-218): o setor da área é o subtítulo do diálogo e a célula "Setor".
  const setorDoDetalhe = useMemo(() => {
    const primeiro = Array.isArray(selectedLote) ? selectedLote[0] : selectedLote;
    const area = areas.find((a) => a.id === primeiro?.area_atual_id);
    if (!area) return "";
    return setores.find((setor) => setor.id === area.setor_id)?.nome || area.setor_nome || "";
  }, [selectedLote, areas, setores]);

  // D-PROD-220: subtítulo do detalhe do cocho/depósito = áreas vinculadas · setor
  // (o depósito sem área mostra só o setor), como o "Pasto 07 · Retiro" do v12. A
  // mesma regra vale para o cocho que o depósito empilha (`subtituloDoPonto`).
  const localDoPonto = useCallback((p) => {
    if (!p) return "";
    const ids = Array.isArray(p.area_vinculada_ids) && p.area_vinculada_ids.length ? p.area_vinculada_ids : p.area_vinculada_id ? [p.area_vinculada_id] : [];
    const areasDoPonto = ids.map((id) => areas.find((a) => a.id === id)).filter(Boolean);
    const nomes = areasDoPonto.length ? areasDoPonto.map((a) => a.nome).filter(Boolean) : Array.isArray(p.area_vinculada_nomes) && p.area_vinculada_nomes.length ? p.area_vinculada_nomes.filter(Boolean) : p.area_vinculada_nome ? [p.area_vinculada_nome] : [];
    const setorId = areasDoPonto[0]?.setor_id || p.setor_id || null;
    const setor = (setorId && setores.find((s) => s.id === setorId)?.nome) || areasDoPonto[0]?.setor_nome || p.setor_nome || "";
    return [nomes.join(", "), setor].filter(Boolean).join(" · ");
  }, [areas, setores]);
  const areaDoPontoComum = useMemo(() => (pontoComum ? areaDaPosicao(pontoComum.coordenadas, areas) : null), [pontoComum, areas]);
  const localDoPontoSupl = useMemo(() => localDoPonto(selectedPontoSupl), [localDoPonto, selectedPontoSupl]);
  // D-PROD-220: o Histórico da Área (clique no contorno) tem o setor como subtítulo, como o Detalhes do Lote.
  const setorDaAreaSelecionada = useMemo(() => {
    if (!selectedArea) return "";
    return setores.find((setor) => setor.id === selectedArea.setor_id)?.nome || selectedArea.setor_nome || "";
  }, [selectedArea, setores]);

  const lotes = useMemo(() => {
    return lotesBase.filter((lote) =>
    lote?.empresa_id === empresaSelecionadaId &&
    lote?.status === 'Ativo' &&
    lote?.area_atual_id &&
    areaIdsValidos.has(lote.area_atual_id)
    );
  }, [lotesBase, empresaSelecionadaId, areaIdsValidos]);

  // D-PROD-254: a situação da área nos detalhes (Ocupado / Vazio), pelas posições de lote que o mapa já carregou.
  const ocupadaAreaSelecionada = useMemo(() => {
    if (!selectedArea?.id || !Array.isArray(lotes)) return null;
    return lotes.some((l) => l?.area_atual_id === selectedArea.id);
  }, [selectedArea, lotes]);

  // Movimentações para calcular situação do pasto: só com a cor "Situação do Pasto" (D-PROD-471: a aba Pontos não
  // mostra mais os dias de descanso). Antes: cor "Situação do Pasto" e os
  // dias de descanso no rótulo do foco Pastos (D-PROD-218). Chave estável
  // on/off: trocar a cor ou o foco não abre outra entrada de cache.
  const precisaMovimentacoes = modoColoracao === 'situacao_pasto';
  const { data: movimentacoes = [] } = useQuery(createMapaQuery('movimentacoes', { enabled: !!empresaSelecionadaId && precisaMovimentacoes, enabledKey: precisaMovimentacoes ? 'on' : 'off' }));
  // D-PROD-221: medições de forragem só quando o modo "Forragem" está ligado.
  const { data: medicoesForragem = [] } = useQuery(createMapaQuery('medicoesForragem', { enabled: !!empresaSelecionadaId && modoColoracao === 'forragem', enabledKey: modoColoracao }));
  // D-PROD-223: ocupação e última saída de lote por pasto, para o farol estimado pelos dias de descanso.
  const { data: descansoPastos = [] } = useQuery(createMapaQuery('descansoPastos', { enabled: !!empresaSelecionadaId && modoColoracao === 'forragem', enabledKey: modoColoracao }));

  // ─── Dados derivados ───
  const alertasMapa = useMemo(() => buildMapaAlertasSuplementacao({
    lotes,
    pontosSuplementacao,
    eventosSupl,
    estoqueLotes,
    produtos,
    hoje
  }), [lotes, pontosSuplementacao, eventosSupl, estoqueLotes, produtos, hoje]);

  const lotesComAlerta = useMemo(() => lotes.map((lote) => {
    const alertas = [...(alertasMapa.alertasLote.get(lote.id) || [])];
    if (lote.peso_medio_kg && lote.peso_medio_kg < 50 && (lote.categoria?.includes('Bezerr') || lote.categoria?.includes('0 a 12')))
    alertas.push({ tipo: 'peso_baixo', peso: lote.peso_medio_kg });
    return { ...lote, alertas };
  }), [lotes, alertasMapa]);

  // D-PROD-435: filtro, cores e legenda pela categoria do cadastro.
  const categorias = useMemo(() => [...new Set(lotes.map((l) => categoriaDoGrupo(l)).filter(Boolean))].sort(), [lotes]);
  const identificadores = useMemo(() => [...new Set(lotes.map((l) => l.identificador_nome || l.identificador_sigla).filter(Boolean))].sort(), [lotes]);
  const tiposPastagem = useMemo(() => [...new Set(areas.map((a) => a.tipo_pastagem).filter(Boolean))].sort(), [areas]);
  const sistemasProdutivos = useMemo(() => [...new Set(lotes.map((l) => l.sistema_produtivo).filter(Boolean))].sort(), [lotes]);

  // D-PROD-230: filtro pedido pelo Assistente (?af=). SUBSTITUI os filtros do mapa (o
  // que não vier fica sem restrição) depois que a preferência do usuário foi aplicada,
  // casando os nomes com os setores, categorias, sistemas e pastagens que o mapa já tem.
  const { pedido: pedidoAssistente, concluir: concluirPedidoAssistente } = useFiltroDoAssistente('MapaGeral');
  const [esperaAssistenteEsgotada, setEsperaAssistenteEsgotada] = useState(0);
  useEffect(() => {
    if (!pedidoAssistente) return undefined;
    const t = setTimeout(() => setEsperaAssistenteEsgotada(pedidoAssistente.id), 6000);
    return () => clearTimeout(t);
  }, [pedidoAssistente]);
  useEffect(() => {
    if (!pedidoAssistente) return;
    if (!escopoFiltros || filtrosCarregados !== escopoFiltros.chave) return;
    // Espera a permissão chegar: carregando, ela vale "nada liberado".
    if (!acessoTotalTelas && !permissaoAtual) return;
    const f = pedidoAssistente.filtros;
    if (!podeFiltrar) {
      toast.warning(t("maps.seuUsuarioNaoTemPermissaoParaUsar", "Seu usuário não tem permissão para usar os filtros do mapa."));
      concluirPedidoAssistente();
      return;
    }
    const aguardando = (pedidos, opcoes) => Boolean(pedidos?.length) && !opcoes.length;
    const carregando = aguardando(f.setores, setores) || aguardando(f.categorias, categorias) || aguardando(f.sistemas, sistemasProdutivos) || aguardando(f.tipos_pastagem, tiposPastagem);
    if (carregando && esperaAssistenteEsgotada !== pedidoAssistente.id) return;
    const setor = casarNomes(f.setores, setores, (x) => x.nome, (x) => x.id);
    const categoria = casarNomes(f.categorias, categorias, (x) => x);
    const sistema = casarNomes(f.sistemas, sistemasProdutivos, (x) => x);
    const pastagem = casarNomes(f.tipos_pastagem, tiposPastagem, (x) => x);
    setFiltroSetor(setor.valores.length ? setor.valores : 'todos');
    setFiltroTipoCultura(f.tipos_cultura?.length ? f.tipos_cultura : 'todas');
    setFiltroTipoPastagem(pastagem.valores.length ? pastagem.valores : 'todas');
    setFiltroCategoria(categoria.valores.length ? categoria.valores : 'todas');
    setFiltroSistema(sistema.valores.length ? sistema.valores : 'todos');
    setFiltroIdentificador('todos');
    setFiltroStatus('todos');
    setFiltroAlertaTipo('todos');
    setFiltroPesoMin(f.peso_min ?? null);
    setFiltroPesoMax(f.peso_max ?? null);
    // D-PROD-642: cada aba tem as suas cores e os seus filtros — a cor pedida vai para a aba que a tem (Lotes primeiro),
    // e o filtro de uso da área ou de pastagem leva à aba Áreas (que é onde ele vale).
    const filtroDeLotePedido = Boolean(f.categorias?.length || f.sistemas?.length || f.peso_min !== undefined || f.peso_max !== undefined);
    const filtroDeAreaPedido = Boolean(f.tipos_cultura?.length || f.tipos_pastagem?.length);
    if (f.colorir_por && (podeColorir || f.colorir_por === 'padrao')) {
      const daAbaLotes = /** @type {readonly string[]} */ (acoesDoFoco('lotes').cores).includes(f.colorir_por);
      if (daAbaLotes || filtroDeLotePedido) setModoColoracao(f.colorir_por);
      if (!daAbaLotes || filtroDeAreaPedido) setModoColoracaoAreas(f.colorir_por);
      if (!daAbaLotes && !filtroDeLotePedido) setFoco('areas');
    }
    if (filtroDeAreaPedido && !filtroDeLotePedido) setFoco('areas');
    if (filtroDeLotePedido) {
      setShowLotes(true);
      // As outras abas escondem os lotes (D-PROD-218): o filtro de lote volta à aba Lotes.
      setFoco('lotes');
    }
    if (f.colorir_por || f.setores?.length || f.tipos_cultura?.length || f.tipos_pastagem?.length) setShowAreas(true);
    const faltando = [...setor.faltando, ...categoria.faltando, ...sistema.faltando, ...pastagem.faltando];
    if (faltando.length) toast.warning(t("maps.naoEncontreiNoMapa", "Não encontrei no mapa: {{faltando}}", { faltando: faltando.join(', ') }));
    toast.success(Object.keys(f).length ? t("maps.filtroDoAssistenteAplicadoNoMapa", "Filtro do assistente aplicado no mapa") : t("maps.filtrosDoMapaLimpos", "Filtros do mapa limpos"));
    concluirPedidoAssistente();
  }, [pedidoAssistente, escopoFiltros, filtrosCarregados, acessoTotalTelas, permissaoAtual, podeFiltrar, podeColorir, setores, categorias, sistemasProdutivos, tiposPastagem, esperaAssistenteEsgotada, concluirPedidoAssistente]);

  // Nível de cocho/depósito: SÓ o SSOT (D-PROD-178), no mesmo `hoje` dos
  // alertas. `pontosSuplementacao` já são os ativos (detecção de cochos que
  // atendem os mesmos animais). O marcador lê `indicador_*`; o SVG recebe a
  // fração já quantizada em 1% (sem troca de ícone por variação de float).
  const pontosSuplementacaoDecorados = useMemo(() => {
    return pontosSuplementacao.map((ponto) => {
      const indicadorDeposito = normalizeText(ponto.categoria_ponto || 'COCHO') === 'DEPOSITO' ?
      getDepositoIndicator(ponto, [], [], estoqueLotes, [], produtos) :
      null;
      const indicadorBase = indicadorDeposito || getCochoIndicator(ponto, eventosSupl, { hoje, pontos: pontosSuplementacao });
      const nivel = indicadorBase.nivel;
      // D-PROD-205: só cocho tem farol (depósito não tem leitura).
      const farol = indicadorDeposito ? null : farolDoCocho({ leituras: leiturasCocho, pontoId: ponto.id, hoje });
      const alertaInfo = alertasMapa.alertasPonto.get(ponto.id);
      const alertaPrincipal = alertaInfo?.alertas?.[0] || null;

      return {
        ...ponto,
        indicador_percentual: nivel.fracaoParaSvg,
        indicador_neutro: nivel.neutro === true,
        indicador_titulo: nivel.descricao,
        indicador_alerta_excesso: Number(indicadorDeposito?.nivel.excessoKg) > 0,
        indicador_farol: farol ? { cor: farol.cor, hex: farol.hex, rotulo: farol.rotulo, texto: descreverFarol(farol), avisos: farol.avisos.length } : null,
        nivel_suplementacao: nivel,
        indicador_helper: showAlertas ? alertaPrincipal?.descricao || indicadorBase.helperLabel : indicadorBase.helperLabel,
        ultimo_registro: indicadorBase.latestRecord,
        alertas_inteligentes: showAlertas ? alertaInfo?.alertas || [] : []
      };
    });
  }, [pontosSuplementacao, estoqueLotes, produtos, eventosSupl, leiturasCocho, alertasMapa, showAlertas, hoje]);

  // D-PROD-326: cada aba com os seus filtros — o que o painel da aba não mostra também não vale nela
  // (na aba Tarefas só o setor das áreas; os filtros de lote só na aba Lotes; os de tarefa só na aba Tarefas).
  const painelFoco = painelDoFoco(focoAtivo);
  const filtroTipoCulturaEmVigor = painelFoco.filtrosDeArea === 'todos' ? filtroTipoCultura : 'todas';
  const filtroTipoPastagemEmVigor = painelFoco.filtrosDeArea === 'todos' ? filtroTipoPastagem : 'todas';
  const filtrosDeLoteValem = painelFoco.filtrosDeLote;
  // D-PROD-642: "Ocupada / Livre" só na aba Áreas (pelos lotes que o mapa já carregou); o tipo de ponto só na aba Pontos.
  const filtroOcupacaoEmVigor = painelFoco.filtrosDeArea === 'todos' ? filtroOcupacao : 'todas';
  const filtroTipoPontoEmVigor = painelFoco.filtrosDePonto ? filtroTipoPonto : 'todos';
  const areasComLote = useMemo(() => new Set(lotes.map((l) => l.area_atual_id).filter(Boolean)), [lotes]);

  // D-PROD-646 (C3): aba Atividades — os filtros rodam sobre o que a aba já leu (lançamentos, tipos, máquinas do
  // serviço), sem consulta nova. Os do lançamento (grupo, tipo, operador, máquina, período) mudam o que conta como
  // atividade (a cor, o texto, o resumo e a lista); os do pasto (situação, dias desde a última) escondem pastos.
  const filtrosDeAtividadeValem = painelFoco.filtrosDeAtividade === true;
  const atividadesLidas = useAtividadesDoMapa(naAbaAtividades);
  const filtrosAtividade = useMemo(() => (filtrosDeAtividadeValem ? {
    filtroAtividadeGrupo, filtroAtividadeTipo, filtroAtividadeOperador, filtroAtividadeMaquina,
    filtroAtividadePeriodo, filtroAtividadeSituacao, filtroAtividadeUltima,
  } : {}), [filtrosDeAtividadeValem, filtroAtividadeGrupo, filtroAtividadeTipo, filtroAtividadeOperador, filtroAtividadeMaquina, filtroAtividadePeriodo, filtroAtividadeSituacao, filtroAtividadeUltima]);
  const tiposDeAtividadePorId = useMemo(() => tiposPorId(atividadesLidas.tipos), [atividadesLidas.tipos]);
  const atividadesDoMapa = useMemo(() => {
    const lancamentos = filtrarLancamentosDoMapa(atividadesLidas.historico, filtrosAtividade, { hoje, tipos: tiposDeAtividadePorId });
    const servicos = filtrarServicosDoMapa(servicosEmAndamento(atividadesLidas.escala, atividadesLidas.conclusoes), filtrosAtividade, tiposDeAtividadePorId);
    const etapas = etapasEmAndamento(atividadesLidas.processos, filtrosAtividade, tiposDeAtividadePorId);
    return atividadesDosPastos({ areas, lancamentos, servicos, etapas, hoje });
  }, [atividadesLidas, filtrosAtividade, tiposDeAtividadePorId, areas, hoje]);
  const filtroDePastoDeAtividade = filtrosDeAtividadeValem && filtroDePastoLigado(filtrosAtividade);
  const opcoesFiltroAtividade = useMemo(() => opcoesDosFiltrosDeAtividade({
    tipos: atividadesLidas.tipos,
    lancamentos: atividadesLidas.historico,
    servicos: servicosEmAndamento(atividadesLidas.escala, atividadesLidas.conclusoes),
  }), [atividadesLidas]);

  // Filtrar áreas
  const areasFiltradas = useMemo(() => areas.filter((a) => {
    if (!filtroInclui(filtroSetor, a.setor_id)) return false;
    if (!filtroInclui(filtroTipoCulturaEmVigor, a.tipo_cultura)) return false;
    if (!filtroInclui(filtroTipoPastagemEmVigor, a.tipo_pastagem)) return false;
    if (!filtroInclui(filtroOcupacaoEmVigor, areasComLote.has(a.id) ? 'ocupada' : 'livre')) return false;
    if (filtroDePastoDeAtividade && !pastoPassaNosFiltros(atividadesDoMapa.porArea.get(String(a.id)), filtrosAtividade)) return false;
    return true;
  }), [areas, filtroSetor, filtroTipoCulturaEmVigor, filtroTipoPastagemEmVigor, filtroOcupacaoEmVigor, areasComLote, filtroDePastoDeAtividade, atividadesDoMapa, filtrosAtividade]);

  const areaIdsFiltrados = useMemo(() => new Set(areasFiltradas.map((area) => area.id)), [areasFiltradas]);
  // Setor, tipo de uso, tipo de pastagem ou ocupação: o que está numa área escondida some junto.
  const filtroAreaAtivo = filtroDeAreaAtivo({ filtroSetor, filtroTipoCultura: filtroTipoCulturaEmVigor, filtroTipoPastagem: filtroTipoPastagemEmVigor }) ||
    !filtroSemRestricao(filtroOcupacaoEmVigor) || filtroDePastoDeAtividade;
  // D-PROD-646: o resumo de baixo da aba Atividades (dos pastos que o mapa mostra) e o filtro da lista da aba.
  const resumoAtividades = useMemo(
    () => (naAbaAtividades ? resumoDasAtividades(areasFiltradas, atividadesDoMapa.porArea) : null),
    [naAbaAtividades, areasFiltradas, atividadesDoMapa],
  );
  const filtroDaListaAtividades = useMemo(() => (naAbaAtividades ? filtroDaListaDeAtividades({
    filtros: filtrosAtividade, hoje, tipos: tiposDeAtividadePorId,
    areaIds: filtroAreaAtivo ? new Set(areasFiltradas.map((a) => String(a.id))) : null,
  }) : null), [naAbaAtividades, filtrosAtividade, hoje, tiposDeAtividadePorId, filtroAreaAtivo, areasFiltradas]);

  // Filtrar lotes
  const lotesFiltrados = useMemo(() => filtrarLotesPorArea(lotesComAlerta, { filtroAreaAtivo, areaIdsFiltrados }).filter((lote) => {
    if (!filtrosDeLoteValem) return true;
    if (!filtroInclui(filtroCategoria, categoriaDoGrupo(lote))) return false;
    const identificadorLote = lote.identificador_nome || lote.identificador_sigla || '';
    if (!filtroInclui(filtroIdentificador, identificadorLote)) return false;
    if (showAlertas && !filtroInclui(filtroStatus, lote.alertas.length ? 'com_alerta' : 'sem_alerta')) return false;
    if (showAlertas && !filtroSemRestricao(filtroAlertaTipo) && !lote.alertas.some((alerta) => filtroInclui(filtroAlertaTipo, alerta.tipo))) return false;
    if (!filtroInclui(filtroSistema, lote.sistema_produtivo)) return false;
    if (filtroPesoMin && (!lote.peso_medio_kg || lote.peso_medio_kg < filtroPesoMin)) return false;
    if (filtroPesoMax && lote.peso_medio_kg && lote.peso_medio_kg > filtroPesoMax) return false;
    return true;
  }), [lotesComAlerta, filtroAreaAtivo, areaIdsFiltrados, filtrosDeLoteValem, filtroCategoria, filtroIdentificador, filtroStatus, filtroAlertaTipo, filtroSistema, filtroPesoMin, filtroPesoMax, showAlertas]);

  // Depósito não tem área: com filtro de setor vale o setor dele (antes todos sumiam).
  const pontosSuplementacaoFiltrados = useMemo(() => filtrarPontosSuplementacaoPorArea(pontosSuplementacaoDecorados, {
    filtroSetor, filtroAreaAtivo, areaIdsFiltrados
  }), [filtroSetor, filtroAreaAtivo, pontosSuplementacaoDecorados, areaIdsFiltrados]);

  const cochosFiltrados = useMemo(() => {
    return pontosSuplementacaoFiltrados.filter((ponto) => normalizeText(ponto.categoria_ponto || 'COCHO') !== 'DEPOSITO' &&
      filtroInclui(filtroTipoPontoEmVigor, tipoDoPontoNoFiltro(ponto, 'suplementacao')));
  }, [pontosSuplementacaoFiltrados, filtroTipoPontoEmVigor]);

  const depositosFiltrados = useMemo(() => {
    return pontosSuplementacaoFiltrados.filter((ponto) => normalizeText(ponto.categoria_ponto || '') === 'DEPOSITO' &&
      filtroInclui(filtroTipoPontoEmVigor, tipoDoPontoNoFiltro(ponto, 'suplementacao')));
  }, [pontosSuplementacaoFiltrados, filtroTipoPontoEmVigor]);
  // D-PROD-471: os depósitos ativos da fazenda, sem os filtros do mapa — os que o formulário do cocho deixa escolher
  const depositosDaFazenda = useMemo(() => {
    return pontosSuplementacaoDecorados.filter((ponto) => normalizeText(ponto.categoria_ponto || '') === 'DEPOSITO' && (ponto.status ?? 'Ativo') === 'Ativo');
  }, [pontosSuplementacaoDecorados]);

  const tarefasMapaFiltradas = useMemo(() => {
    const nomesSetores = filtroSemRestricao(filtroSetor) ?
    new Set() :
    new Set(setores.filter((setor) => filtroInclui(filtroSetor, setor.id)).map((setor) => setor.nome));
    const porArea = filtrarTarefasPorArea(tarefasMapa, { filtroSetor, filtroTipoCultura: filtroTipoCulturaEmVigor, filtroTipoPastagem: filtroTipoPastagemEmVigor, areaIdsFiltrados, nomesSetores });
    return painelFoco.filtrosDeTarefa ? filtrarTarefasDoMapa(porArea, { filtroTarefaStatus, filtroTarefaPrioridade, filtroTarefaResponsavel, filtroTarefaPrazo, hoje, usuarioId }) : porArea;
  }, [filtroSetor, filtroTipoCulturaEmVigor, filtroTipoPastagemEmVigor, tarefasMapa, setores, areaIdsFiltrados, painelFoco, filtroTarefaStatus, filtroTarefaPrioridade, filtroTarefaResponsavel, filtroTarefaPrazo, hoje, usuarioId]);
  // D-PROD-642: a lista aberta pelo cartão da aba Tarefas segue o mapa quando algum filtro (setor ou de tarefa) está
  // ligado; aberta de um pasto, lote ou cocho (contexto), o painel filtra sozinho, como antes.
  const filtroDeTarefaLigado = !filtroSemRestricao(filtroSetor) || (painelFoco.filtrosDeTarefa && (
    !filtroSemRestricao(filtroTarefaStatus) || !filtroSemRestricao(filtroTarefaPrioridade) ||
    !filtroSemRestricao(filtroTarefaResponsavel) || !filtroSemRestricao(filtroTarefaPrazo)));
  const tarefasContextoVazio = !tarefasContext.areaId && !tarefasContext.loteId && !tarefasContext.pontoSuplId;
  const idsDasTarefasDoMapa = useMemo(
    () => (focoAtivo === 'tarefas' && tarefasContextoVazio && filtroDeTarefaLigado ? new Set(tarefasMapaFiltradas.map((t) => t.id)) : null),
    [focoAtivo, tarefasContextoVazio, filtroDeTarefaLigado, tarefasMapaFiltradas],
  );
  // Opções do filtro "Responsável" (das tarefas do mapa).
  const responsaveisTarefas = useMemo(() => responsaveisDasTarefas(tarefasMapa), [tarefasMapa]);
  // D-PROD-321: atrasada = o dia do prazo já passou (vencer hoje ainda não é atraso), como nos detalhes.
  // D-PROD-726: as que vencem hoje também são contadas.
  const prazosNoMapa = useMemo(() => {
    const prazos = tarefasMapaFiltradas.map((t) => prazoDaTarefa(t, hoje));
    return { hoje: prazos.filter((p) => p === 'hoje').length, atrasadas: prazos.filter((p) => p === 'atrasadas').length };
  }, [tarefasMapaFiltradas, hoje]);

  // Mapa de cores para categorias de manejo e pastagem
  const categoriasGadoCores = useMemo(() => {
    const m = {};
    categorias.forEach((c, i) => {m[c] = CORES_CATEGORIA_GADO[i % CORES_CATEGORIA_GADO.length];});
    return m;
  }, [categorias]);

  const tiposPastagemCores = useMemo(() => {
    const m = {};
    tiposPastagem.forEach((t, i) => {m[t] = CORES_CATEGORIA_GADO[i % CORES_CATEGORIA_GADO.length];});
    return m;
  }, [tiposPastagem]);

  // UA por área pela regra da fazenda (MAIKE-UA-FORRAGEM; sem escolha, 1 UA = 450 kg PV como antes).
  // Usa ÁREA EFETIVA (area_pastejada) para cálculo de UA/ha, não área total
  const uaPorAreaMap = useMemo(() => {
    const m = {};
    lotes.forEach((l) => {
      if (!l.area_atual_id) return;
      if (!m[l.area_atual_id]) m[l.area_atual_id] = { ua: 0, cabecas: 0 };
      const cab = l.quantidade_cabecas || 0;
      m[l.area_atual_id].ua += uaDoGrupo(l) ?? 0;
      m[l.area_atual_id].cabecas += cab;
    });
    return m;
  }, [lotes]);

  // Helper: retorna área efetiva (pastejada) se disponível, senão área total
  const getAreaEfetiva = useCallback((area) => {
    const pastejada = area.area_pastejada;
    if (pastejada && pastejada > 0) return pastejada;
    return area.tamanho_hectares || 0;
  }, []);

  // Situação do pasto: dias desde a chegada do lote NAQUELE pasto (transferência
  // mais recente para a área; sem ela, a entrada) e descanso pela saída mais
  // recente por data operacional.
  const situacaoPastoMap = useMemo(
    () => calcularSituacaoPasto({ areas, lotes, movimentacoes, agora: new Date() }),
    [areas, lotes, movimentacoes]
  );

  // Ocupação pelos lotes que o próprio mapa mostra na área (o `status_ocupacao`
  // gravado na área ficava "Disponível" com lote ativo dentro).
  // D-PROD-458: a capacidade de cada pasto é a calculada pela forragem (crescimento do mês × ha ÷ 10 kg MS por UA por
  // dia), a mesma do Detalhes do pasto. Só carrega quando as cores de Ocupação ou os Insights estão na tela.
  const { capacidades: capacidadesDosPastos } = useForragemDaFazenda({
    empresaId: empresaSelecionadaId || null,
    ligado: modoColoracao === 'ocupacao' || showInsights,
    hoje,
    areas,
  });
  const ocupacaoPorArea = useMemo(
    () => statusOcupacaoPorArea(areas, lotes, capacidadesDosPastos),
    [areas, lotes, capacidadesDosPastos]
  );

  // D-PROD-221: farol de forragem de todos os pastos de uma vez (última medição, 15 dias).
  // D-PROD-223: sem medição válida, a estimativa pelos dias de descanso da cultura.
  const faroisForragem = useMemo(
    () => (modoColoracao === 'forragem' ? farolForragemComEstimativaPorArea(areas, medicoesForragem, descansoPastos, hoje) : {}),
    [modoColoracao, areas, medicoesForragem, descansoPastos, hoje]
  );

  // Função de cor para áreas baseada no modo de coloração
  const getAreaColor = useCallback((area) => {
    if (modoColoracao === 'forragem') return corForragemDaArea(area, faroisForragem);
    if (modoColoracao === 'tipo_cultura') return CORES_TIPO_CULTURA[area.tipo_cultura] || '#94a3b8';
    if (modoColoracao === 'aproveitamento') return CORES_APROVEITAMENTO[area.aproveitamento_classificacao] || '#94a3b8';
    if (modoColoracao === 'ocupacao') return CORES_OCUPACAO[ocupacaoPorArea[area.id]] || '#94a3b8';
    if (modoColoracao === 'tipo_pastagem') return tiposPastagemCores[area.tipo_pastagem] || '#94a3b8';
    if (modoColoracao === 'categoria_gado') {
      const lotesNaArea = lotes.filter((l) => l.area_atual_id === area.id);
      if (lotesNaArea.length === 0) return '#d1d5db';
      const cat = categoriaDoGrupo(lotesNaArea[0]);
      return categoriasGadoCores[cat] || '#94a3b8';
    }
    if (modoColoracao === 'ua_ha') {
      const info = uaPorAreaMap[area.id];
      const ha = getAreaEfetiva(area); // Usa área efetiva!
      if (!info || info.ua === 0) return '#d1d5db'; // sem gado
      if (ha <= 0) return '#94a3b8';
      const uaHa = info.ua / ha;
      // Faixas baseadas em Embrapa/Scot (pastagem tropical, ~20% margem)
      if (uaHa < 0.8) return '#86efac'; // sublotação
      if (uaHa < 1.2) return '#22c55e'; // moderada
      if (uaHa < 1.8) return '#3b82f6'; // ideal
      if (uaHa < 2.4) return '#f59e0b'; // alta (até 20% acima)
      return '#ef4444'; // superlotação
    }
    if (modoColoracao === 'situacao_pasto') {
      const info = situacaoPastoMap[area.id];
      if (!info) return '#d1d5db';
      if (info.tipo === 'vazia') return '#d1d5db'; // sem histórico
      if (info.tipo === 'descanso') return '#86efac'; // em descanso
      // Ocupado
      if (info.dias <= 45) return '#3b82f6'; // normal
      if (info.dias <= 90) return '#f59e0b'; // atenção
      return '#ef4444'; // crítico
    }
    return null; // padrao: usar cor da área
  }, [modoColoracao, lotes, categoriasGadoCores, tiposPastagemCores, uaPorAreaMap, situacaoPastoMap, ocupacaoPorArea, getAreaEfetiva, faroisForragem]);

  const teardownMapInstance = useCallback(() => {
    renderer.clearAll();
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    disposeMapRef.current?.();
    disposeMapRef.current = null;
    mapInstanceRef.current = null;
    setMapInstance(null);
    setMapReady(false);
    // `useMapRenderer` devolve objeto novo a cada render; só `clearAll` é estável.
  }, [renderer.clearAll]);

  // ─── Inicializar Mapa (MapLibre, uma instância; recriada só por retry) ───
  useEffect(() => {
    // D-PROD-426: a biblioteca do mapa carrega só agora (fora do pacote inicial).
    if (!mapLibrePronta) return undefined;
    let cancelled = false;
    setMapLoadError(null);
    const tt = window.setTimeout(() => {
      if (cancelled || !mapRef.current || mapInstanceRef.current) return;
      // Sem WebGL (aceleração gráfica desligada no navegador) o MapLibre falha
      // com um JSON técnico: explica o que fazer em vez de mostrá-lo.
      if (!navegadorTemWebGL()) {
        setMapLoadError(mensagemWebglDesligado());
        return;
      }
      let created;
      try {
        // D-PROD-302: o mapa já nasce na última vista salva da fazenda (antes nascia no centro
        // padrão e só depois pulava para a fazenda). Sem vista salva, nasce escondido até
        // enquadrar as áreas (ver `aguardandoEnquadrar`).
        const vistaSalva = (() => {
          try {
            return lerVisaoSalva(localStorage.getItem(`mapa_geral_view_${empresaSelecionadaId || 'default'}`));
          } catch {
            return null;
          }
        })();
        if (!vistaSalva) setAguardandoEnquadrar(true);
        created = createEditorMap(mapRef.current, vistaSalva ? { center: vistaSalva.center, zoom: vistaSalva.zoom } : { center: CENTRO_PADRAO, zoom: 15 });
      } catch (error) {
        setMapLoadError(mensagemFalhaMapa(error));
        return;
      }
      const map = created.map;
      try {
        map.setMinZoom(3);
        map.setMaxZoom(22);
      } catch { /* best-effort */ }
      mapInstanceRef.current = map;
      const onLoad = () => {
        if (cancelled || created.getCancelled()) return;
        rendererEnsureRef.current?.();
        setMapLoadError(null);
        setMapInstance(map);
        setMapReady(true);
      };
      const onError = (e) => {
        if (cancelled) return;
        const msg = String(e?.error?.message || e?.message || '');
        if (e?.sourceId && String(e.sourceId).startsWith('maike-basemap')) return;
        // D-PROD-294: sem internet o mapa abre com o fundo local; não é falha.
        if (created.erroContornado()) return;
        if (!map.isStyleLoaded?.() && /style|fetch|network|xhr|40\d/i.test(msg)) {
          setMapLoadError(t("maps.falhaAoCarregarOEstiloOuOs", "Falha ao carregar o estilo ou os tiles do mapa. Verifique a conexão e tente novamente."));
        }
      };
      map.on('load', onLoad);
      map.on('error', onError);
      disposeMapRef.current = () => {
        try {
          map.off('load', onLoad);
          map.off('error', onError);
        } catch { /* ignore */ }
        created.dispose();
      };
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(tt);
      teardownMapInstance();
    };
  }, [teardownMapInstance, mapEpoch, mapLibrePronta]);

  const retryMapa = useCallback(() => {
    teardownMapInstance();
    setMapLoadError(null);
    setMapEpoch((n) => n + 1);
  }, [teardownMapInstance]);

  useEffect(() => {
    if (!mapReady || !mapInstanceRef.current) return;
    const map = mapInstanceRef.current;
    const persistView = () => {
      // Antes de a vista da empresa ATUAL ser restaurada ou enquadrada, o mapa
      // ainda mostra a anterior (troca de empresa não remonta a página): um
      // moveend nessa janela gravaria a fazenda errada nesta chave (D-PROD-137, PREF-06).
      if (!firstFitDoneRef.current) return;
      const center = map.getCenter();
      if (!center) return;
      try {
        localStorage.setItem(`mapa_geral_view_${empresaSelecionadaId || 'default'}`, JSON.stringify({
          center: { lat: center.lat, lng: center.lng },
          zoom: map.getZoom()
        }));
      } catch { /* armazenamento indisponível */ }
    };
    map.on('moveend', persistView);
    return () => map.off('moveend', persistView);
  }, [mapReady, empresaSelecionadaId]);

  // D-PROD-302: fazenda sem áreas (ou que demora a carregar): o mapa aparece no máximo em 4 s.
  useEffect(() => {
    if (!aguardandoEnquadrar) return undefined;
    const t = window.setTimeout(() => setAguardandoEnquadrar(false), 4000);
    return () => window.clearTimeout(t);
  }, [aguardandoEnquadrar]);

  // Fit bounds 1x (ou visão salva da empresa)
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !mapReady || !areas.length || firstFitDoneRef.current) return;

    if (!mapViewRestoredRef.current) {
      let saved = null;
      try { saved = lerVisaoSalva(localStorage.getItem(`mapa_geral_view_${empresaSelecionadaId || 'default'}`)); } catch { saved = null; }
      if (saved) {
        // Marca ANTES de mover: jumpTo dispara moveend na hora, e esse moveend
        // já é desta empresa (a vista restaurada continua salva).
        firstFitDoneRef.current = true;
        mapViewRestoredRef.current = true;
        map.jumpTo({ center: [saved.center.lng, saved.center.lat], zoom: saved.zoom });
        setAguardandoEnquadrar(false);
        return;
      }
    }

    const b = boundsDasAreas(areas);
    if (b) {
      firstFitDoneRef.current = true;
      try { map.fitBounds(b, { padding: 50, duration: 0, maxZoom: 18 }); } catch { /* ignore */ }
    }
    setAguardandoEnquadrar(false);
  }, [areas, mapReady, empresaSelecionadaId]);

  // ─── Handlers ───
  const detectarAreaPorCoordenada = useCallback((coords) => {
    for (const area of areas) {
      const pontosArea = area.coordenadas?.coords || [];
      if (pontosArea.length < 3) continue;
      if (ptInPoly(coords, parseVertices(pontosArea))) return area;
    }
    return null;
  }, [areas]);

  const abrirLancamentoTarefa = useCallback((coords = null, draft = {}) => {
    if (!podeUsarTarefasMapa) return;
    const areaDetectada = coords ? detectarAreaPorCoordenada(coords) : null;
    const draftCompleto = {
      ...draft,
      area_id: areaDetectada?.id || draft.area_id || "",
      area_nome: areaDetectada?.nome || draft.area_nome || "",
      coordenadas: coords || draft.coordenadas || null
    };
    // D-PROD-325: "Nova tarefa" da lista abre o formulário no lugar dela (mesma janela) e, ao sair, volta para
    // ela com o mesmo recorte; pelo mapa, o formulário abre sozinho e ao sair fecha tudo.
    const daLista = showTarefas && !showDetalhesTarefa;
    setTarefasContext((anterior) => daLista ? {
      ...anterior,
      initialCoordinates: draftCompleto.coordenadas || null,
      initialDraft: draftCompleto
    } : {
      areaId: draftCompleto.area_id || undefined,
      areaNome: draftCompleto.area_nome || undefined,
      loteId: draftCompleto.lote_id || undefined,
      loteNome: draftCompleto.lote_nome || undefined,
      initialCoordinates: draftCompleto.coordenadas || null,
      initialDraft: draftCompleto
    });
    // O rascunho com id (editar → marcar o ponto no mapa) volta como edição.
    setFormularioTarefa({ tarefa: /** @type {any} */ (draftCompleto).id ? draftCompleto : null, voltarParaLista: daLista });
    setAnimTelaTarefa(null);
    setShowDetalhesTarefa(false);
    setShowTarefas(true);
  }, [detectarAreaPorCoordenada, podeUsarTarefasMapa, showTarefas, showDetalhesTarefa]);

  // D-PROD-321: "Nova tarefa" já sabe onde a pessoa está — a posição do celular escolhe o pasto (dentro de uma
  // área) e o ponto. Sem posição (sem permissão, sem sinal de GPS em 8 s), abre sem local: escolhe setor e pasto.
  const [buscandoPosicaoTarefa, setBuscandoPosicaoTarefa] = useState(false);
  const novaTarefaAqui = useCallback(() => {
    if (!podeUsarTarefasMapa || buscandoPosicaoTarefa) return;
    // No app, a posição vem do plugin (permissão do sistema "MAK Gestão"); na web, do adaptador delega ao navegador.
    if (!localizacaoDisponivel()) {
      abrirLancamentoTarefa(null);
      return;
    }
    setBuscandoPosicaoTarefa(true);
    localizacaoNativa.getCurrentPosition(
      (posicao) => {
        setBuscandoPosicaoTarefa(false);
        abrirLancamentoTarefa({ lat: posicao.coords.latitude, lng: posicao.coords.longitude });
      },
      () => {
        setBuscandoPosicaoTarefa(false);
        toast.info(t("maps.naoFoiPossivelSaberOndeVoceEsta", "Não foi possível saber onde você está: escolha o setor e o pasto da tarefa."));
        abrirLancamentoTarefa(null);
      },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 60000 }
    );
  }, [podeUsarTarefasMapa, buscandoPosicaoTarefa, abrirLancamentoTarefa]);

  const handleSelectTaskLocation = useCallback((coords, area) => {
    if (!selecionandoRef.current) return;
    selecionandoRef.current = false;
    setSelecionandoLocalTarefa(false);
    const draft = rascunhoTarefa || {};
    setRascunhoTarefa(null);
    abrirLancamentoTarefa(coords || draft.coordenadas || null, {
      ...draft,
      area_id: area?.id || "",
      area_nome: area?.nome || ""
    });
  }, [rascunhoTarefa, abrirLancamentoTarefa]);
  const selecionarLocalRef = useRef(handleSelectTaskLocation);
  selecionarLocalRef.current = handleSelectTaskLocation;
  /**
   * D-PROD-387: marcando o ponto da tarefa, o toque em cima de um ícone (lote, cocho, ponto, tarefa) também marca o
   * ponto ali, e não abre o detalhe dele. No MapLibre quem marca é o clique do mapa (com o lugar exato do dedo); no mapa
   * do Google do site, o lugar do ícone. Devolve true quando o toque foi para a marcação.
   * @param {{ lat?: number, lng?: number } | null} [lugar]
   */
  const marcarPeloIcone = useCallback((lugar) => {
    if (!selecionandoRef.current) return false;
    if (!mapaGoogle) return true;
    const lat = Number(lugar?.lat);
    const lng = Number(lugar?.lng);
    if (Number.isFinite(lat) && Number.isFinite(lng)) {
      const coords = { lat, lng };
      selecionarLocalRef.current(coords, detectarAreaPorCoordenada(coords));
    }
    return true;
  }, [mapaGoogle, detectarAreaPorCoordenada]);
  /** @param {any} area @returns {{ lat: number, lng: number } | null} o meio do contorno do pasto */
  const meioDaArea = (area) => {
    const v = parseVertices(area?.coordenadas?.coords);
    if (!v.length) return null;
    return { lat: v.reduce((t, q) => t + q.lat, 0) / v.length, lng: v.reduce((t, q) => t + q.lng, 0) / v.length };
  };
  /** @param {any} c @returns {{ lat: number, lng: number } | null} */
  const lugarDe = (c) => (c && Number.isFinite(Number(c.lat)) && Number.isFinite(Number(c.lng)) ? { lat: Number(c.lat), lng: Number(c.lng) } : null);

  // D-PROD-414: mover lotes no mapa do Google por dois toques (o Google não arrasta os ícones dos lotes)
  // D-PROD-430 (4): onde o ícone arrasta (app), o mover é SÓ arrastar: sem dois toques e sem a faixa; tocar no lote,
  // no pasto ou em qualquer lugar faz o de sempre, mesmo com o "Mover" ligado.
  // D-PROD-430 (5): no app que arrasta, o lote arrasta SEMPRE (com a permissão), sem ligar o "Mover"; o botão some.
  // D-PROD-445: o mapa do Google do site também arrasta (`arrastaLotes`): a mesma regra no app e no site.
  // D-PROD-455: com o mapa do Google ainda abrindo, nem o botão "Mover" nem a faixa (a escolha antiga "Mover ligado"
  // mostrava a faixa dos dois toques no site até o mapa abrir).
  // D-PROD-602: no celular o lote arrasta sempre (com a permissão), sem depender do "Mover" gravado.
  const comoMover = comoMoverLotes({ mapaGoogle, mapa: mapaGoogleWeb, podeMover: Boolean(mapaGeralPermissions.mover_lotes), moverLigado: dragLotesEnabled, celular });
  // D-PROD-642: mover lotes só na aba Lotes — fora dela, nem arrastar nem pegar por toque (a faixa some).
  const arrastaSempre = comoMover.arrastaSempre && acoesFoco.moverLotes;
  const moverPorToque = comoMover.porToque && acoesFoco.moverLotes;
  const moverPorToqueRef = useRef(false);
  moverPorToqueRef.current = moverPorToque;
  const [lotePego, setLotePego] = useState(/** @type {null | { lotes: any[], areaId: string }} */ (null));
  const lotePegoRef = useRef(lotePego);
  lotePegoRef.current = lotePego;
  useEffect(() => {
    if (!moverPorToque) setLotePego(null);
  }, [moverPorToque]);
  // D-PROD-642: trocou de aba, o lote pego por toque fica solto (o próximo toque num pasto não move nada).
  useEffect(() => {
    setLotePego(null);
  }, [focoAtivo]);
  // D-PROD-427: o voltar do Android no modo de mover lotes: solta o lote pego; sem lote pego, sai do modo.
  useVoltar(() => {
    if (lotePegoRef.current) setLotePego(null);
    else setDragLotesEnabled(false);
  }, { ativo: moverPorToque && !editorAberto });
  const aplicarToqueAoMoverRef = useRef((/** @type {any} */ _acao) => {});
  const aplicarToqueAoMover = useCallback((/** @type {any} */ acao) => aplicarToqueAoMoverRef.current(acao), []);

  const editorAbertoRef = useRef(false);
  editorAbertoRef.current = editorAberto;
  const pontosRef = useRef(pontos);
  pontosRef.current = pontos;
  const handleClickArea = useCallback((area, coords) => {
    // D-PROD-94a: qualquer área (com ou sem lote) abre detalhes com o Histórico
    // da Área; seleção de local de tarefa e toque longo têm precedência.
    // D-PROD-385: no editor do mapa, o toque no pasto abre as ações dele (editar forma, detalhes, excluir)
    if (editorAbertoRef.current) {
      setItemNoEditor({ tipo: 'area', item: area });
      return;
    }
    // D-PROD-387: marcando o ponto da tarefa, quem marca é o toque no mapa, com o lugar do dedo: no MapLibre o clique
    // do mapa; no mapa do Google, o toque já chega com o lugar (onTocarMapa). Sem lugar, nunca o ponto antigo.
    if (selecionandoRef.current) {
      if (mapaGoogle && coords && Number.isFinite(Number(coords.lat))) selecionarLocalRef.current(coords, area);
      return;
    }
    // D-PROD-414: com um lote pego (mover no mapa do Google), o toque no pasto é o destino
    if (moverPorToqueRef.current && lotePegoRef.current) {
      aplicarToqueAoMover(toqueNoPastoAoMover({ pego: lotePegoRef.current, areaTocadaId: area?.id }));
      return;
    }
    const acao = acaoDoCliqueNaArea({
      area,
      selecionandoLocalTarefa,
      toqueLongoAcabouDeDisparar: longPressTriggeredRef.current,
      permissoes: mapaGeralPermissions,
    });
    if (acao === 'selecionar-local') {
      handleSelectTaskLocation(coords, area);
      return;
    }
    if (acao !== 'abrir-detalhes') return;
    // D-PROD-561: na aba Atividades, o toque no pasto abre o que foi feito nele.
    if (naAbaAtividadesRef.current) {
      setJanelaAtividades({ area });
      return;
    }

    setSelectedArea(area);
    setShowDetalhesArea(true);
  }, [selecionandoLocalTarefa, handleSelectTaskLocation, mapaGeralPermissions, mapaGoogle]);

  // O mapa do Google não abriu (sem chave, sem Google Play Services, Maps JavaScript API desligado…): usa o outro mapa
  // até fechar (D-PROD-445). O mapa nativo é destruído ANTES de recarregar: recarregar não roda a limpeza do React e
  // ele ficaria vivo atrás da página, pegando os toques daquele pedaço da tela.
  const falhaDoMapaGoogle = useCallback(() => {
    marcarFalhaDoMapaGoogle();
    toast.error(t("maps.oMapaDoGoogleNaoAbriuVoltando", "O mapa do Google não abriu. Voltando ao mapa de sempre."));
    window.setTimeout(async () => {
      await fecharMapaGoogleAberto();
      window.location.reload();
    }, 1500);
  }, []);
  // Sem o mapa do Google: um mapa nativo que tenha ficado vivo de antes (app recarregado no meio) é destruído
  // (com ele ligado, o próprio MapaGoogleNativo destrói o órfão antes de criar o mapa novo).
  useEffect(() => {
    if (!mapaGoogle) void limparMapaGoogleOrfao();
  }, [mapaGoogle]);

  const handleRightClickArea = useCallback((area, coords) => {
    if (selecionandoLocalTarefa) {
      handleSelectTaskLocation(coords, area);
    }
  }, [selecionandoLocalTarefa, handleSelectTaskLocation]);

  const handleClickPontoSupl = useCallback((p) => {
    if (marcarPeloIcone(lugarDe(p?.coordenadas))) return;
    // D-PROD-385: no editor do mapa, o toque no cocho ou depósito abre as ações do ponto dele
    if (editorAbertoRef.current) {
      // D-PROD-471: escolhendo o depósito de origem do cocho, o toque no depósito é a escolha (o registro dele)
      if (escolhaNoEditorRef.current?.tipo === 'deposito') {
        setItemNoEditor({ tipo: 'deposito', item: p });
        return;
      }
      const ligado = resolverPontoReferenciaDaSuplementacao(p, pontosRef.current);
      if (ligado.registro && !ligado.ambiguo) setItemNoEditor({ tipo: 'ponto', item: ligado.registro });
      else toast(t("maps.naoAcheiOPontoDesteCochoOu", "Não achei o ponto deste cocho ou depósito para editar aqui."));
      return;
    }
    if (!mapaGeralPermissions.visualizar_detalhes_cochos) return;
    setSelectedPontoSupl(p);
    setShowDetalhesPontoSupl(true);
  }, [mapaGeralPermissions.visualizar_detalhes_cochos, marcarPeloIcone]);

  const handleClickPontoReferencia = useCallback(async (ponto) => {
    if (marcarPeloIcone(lugarDe(ponto?.coordenadas))) return;
    if (editorAbertoRef.current) {
      setItemNoEditor({ tipo: 'ponto', item: ponto });
      return;
    }
    if (!normalizeText(ponto?.tipo).includes("BEBEDOURO")) {
      setPontoComum(ponto);
      return;
    }

    // Online busca a lista atual pelo service; offline reaproveita o que
    // `useBebedouros` já carregou. A UI não fala com o provider.
    const bebedourosEmpresa = navigator.onLine
      ? await listarBebedourosAtivos(empresaSelecionadaId)
      : bebedouros.filter((item) => item.empresa_id === empresaSelecionadaId && item.ativo !== false);
    // Só o vínculo por id: nome/sigla/número por "contém" abria (e lançava no)
    // bebedouro errado ("BEB PASTO 12" contém "2").
    const bebedouro = bebedouroDoPonto(ponto, bebedourosEmpresa);

    setSelectedBebedouro(bebedouro || {
      empresa_id: ponto.empresa_id,
      ponto_referencia_id: ponto.id,
      numero_ponto: ponto.numero_ponto,
      nome: ponto.nome,
      codigo_interno: ponto.sigla || ponto.numero_ponto,
      tipo: ponto.tipo,
      coordenadas: ponto.coordenadas,
      origem_agua: ponto.origem_agua || "-",
      status: ponto.status || "Ativo",
      observacoes: ponto.observacoes || "",
      pasto_nome: ponto.area_vinculada_nome || "",
      area_vinculada_nomes: ponto.area_vinculada_nomes || []
    });
    setShowDetalhesBebedouro(true);
  }, [bebedouros, empresaSelecionadaId, marcarPeloIcone]);

  const handleClickLotes = useCallback((l) => {
    if (selecionandoRef.current) {
      const lote = Array.isArray(l) ? l[0] : l;
      marcarPeloIcone(meioDaArea(areas.find((a) => a.id === lote?.area_atual_id)));
      return;
    }
    // D-PROD-414: no mapa do Google, com o "Mover" ligado, o toque no lote o pega (ou leva o pego a este pasto)
    if (moverPorToqueRef.current) {
      aplicarToqueAoMover(toqueNoLoteAoMover({ pego: lotePegoRef.current, lotesTocados: l }));
      return;
    }
    if (!mapaGeralPermissions.visualizar_detalhes_lotes) return;
    // D-PROD-349: o clique que encerra um toque longo (lançamento de tarefa) não abre os lotes.
    if (acaoDoCliqueNoLote({ toqueLongoAcabouDeDisparar: longPressTriggeredRef.current }) === 'ignorar') return;
    setSelectedLote(l);
    setShowDetalhesLote(true);
  }, [mapaGeralPermissions.visualizar_detalhes_lotes, marcarPeloIcone, areas]);

  // Pelo alfinete no mapa: só os detalhes (sem lista). Pela lista: os detalhes entram na mesma janela.
  const handleClickTarefa = useCallback((t) => {if (marcarPeloIcone(lugarDe(t?.coordenadas))) return;setSelectedTarefa(t);setAnimTelaTarefa(null);setFormularioTarefa(null);setShowDetalhesTarefa(true);}, [marcarPeloIcone]);
  const abrirTarefaDaLista = useCallback((t) => {setSelectedTarefa(t);setAnimTelaTarefa('empurrar');setShowDetalhesTarefa(true);}, []);

  /** Abre a movimentação dos lotes com o pasto de destino (a mesma do arrastar). */
  // D-PROD-430 (3): só a janela da movimentação, sem os detalhes do pasto ao fundo.
  const abrirMovimentacaoPara = useCallback((lotesNaArea, destinoId) => {
    setShowDetalhesLote(false);
    setMovimentacaoSozinha({ lotes: Array.isArray(lotesNaArea) ? lotesNaArea : [lotesNaArea], destinoId: destinoId ?? null, chave: Date.now() });
  }, []);

  aplicarToqueAoMoverRef.current = (acao) => {
    if (acao.tipo === 'pegar') setLotePego(acao.pego);
    else if (acao.tipo === 'soltar') setLotePego(null);
    else if (acao.tipo === 'mover') {
      setLotePego(null);
      abrirMovimentacaoPara(acao.lotes, acao.destinoId);
    }
  };

  const handleDragLotes = useCallback((newPos, lotesNaArea, areaId, allAreas) => {
    if (!mapaGeralPermissions.mover_lotes) return;
    // D-PROD-430: arrastou (mapa do Google do app): um lote pego por toque antes fica solto
    setLotePego(null);
    const orig = allAreas.find((a) => a.id === areaId);
    if (orig) {if (ptInPoly(newPos, parseVertices(orig.coordenadas?.coords))) {toast.error(t("maps.arrasteParaOutraArea", "Arraste para outra área"));return;}}
    let dest = null;
    for (const a of allAreas) {if (a.id === areaId || !a.coordenadas?.coords || a.coordenadas.coords.length < 3) continue;if (ptInPoly(newPos, parseVertices(a.coordenadas.coords))) {dest = a;break;}}
    if (dest) abrirMovimentacaoPara(lotesNaArea, dest.id);else
    toast.error(t("maps.solteSobreOutraArea", "Solte sobre outra área"));
  }, [mapaGeralPermissions.mover_lotes, abrirMovimentacaoPara]);

  // D-PROD-701: cada chave é lida uma vez. As que vão ao servidor agora só são reaplicadas DEPOIS dessa leitura; antes,
  // marcar tudo como velho no começo fazia cada uma sair duas vezes. Com `soEstas` (quem avisou sabe exatamente o que
  // mudou), as outras chaves nem são tocadas.
  const executarRefreshMapa = useCallback(async (showToast = true, force = false, cacheKeys = null, soEstas = false) => {
    const chaves = new Set(cacheKeys?.length ? cacheKeys : CHAVES_DA_ATUALIZACAO_GERAL);
    if (!soEstas) {
      if (precisaMovimentacoes) chaves.add('movimentacoes');
      if (modoColoracao === 'forragem') chaves.add('medicoesForragem').add('descansoPastos');
      if (podeUsarTarefasMapa && !cacheKeys?.length) chaves.add('tarefas');
    }
    const reler = (/** @type {boolean} */ destas) => queryClient.invalidateQueries({
      predicate: ({ queryKey }) => queryKey[0] === 'mapa-cache' && chaves.has(String(queryKey[1])) === destas
    });

    const refreshOptions = force ? { force: true } : {};
    await Promise.all([
      soEstas ? null : reler(false),
      ...[...chaves].map((key) => refreshMapaCacheEntry(key, empresaSelecionadaId, refreshOptions))
    ]);
    await reler(true);
    if (showToast) toast.success(t("maps.mapaAtualizado", "Mapa atualizado"));
  }, [empresaSelecionadaId, modoColoracao, precisaMovimentacoes, podeUsarTarefasMapa, queryClient]);

  // D-PROD-385: sem botão Atualizar. O mapa já lê o servidor ao abrir (createMapaQuery) e a cada gravação
  // ('atualizar-mapa'); aqui ele relê sozinho ao VOLTAR para a tela: de outro menu (`ativo`) ou com o app/aba de volta
  // à frente. Sem aviso, e no máximo uma vez a cada MS_ENTRE_ATUALIZACOES.
  const refreshDoMapaRef = useRef(executarRefreshMapa);
  refreshDoMapaRef.current = executarRefreshMapa;
  const ultimaAtualizacaoRef = useRef(Date.now());
  const temEmpresaRef = useRef(false);
  temEmpresaRef.current = Boolean(empresaSelecionadaId);
  useEffect(() => {
    if (!ativo) return undefined;
    const atualizar = () => {
      if (!temEmpresaRef.current || document.visibilityState === 'hidden' || !navigator.onLine) return;
      if (Date.now() - ultimaAtualizacaoRef.current < MS_ENTRE_ATUALIZACOES) return;
      ultimaAtualizacaoRef.current = Date.now();
      Promise.resolve(refreshDoMapaRef.current(false, true)).catch(() => {});
    };
    atualizar();
    document.addEventListener('visibilitychange', atualizar);
    // D-PROD-426: a abertura não falou com o servidor e agora ele respondeu: relê já (a leitura da abertura falhou).
    const aoServidorVoltar = () => {
      ultimaAtualizacaoRef.current = 0;
      atualizar();
    };
    window.addEventListener(EVENTO_SERVIDOR_DE_VOLTA, aoServidorVoltar);
    return () => {
      document.removeEventListener('visibilitychange', atualizar);
      window.removeEventListener(EVENTO_SERVIDOR_DE_VOLTA, aoServidorVoltar);
    };
  }, [ativo]);

  // Permissão e escopo lidos por ref na hora do toque E na hora da resposta: o
  // GPS responde segundos depois, e nesse meio a empresa pode ter mudado ou a
  // permissão ter caído (D-PROD-137, PREF-04/PREF-07).
  // D-PROD-302: GPS de alta precisão, sempre atualizado com a camada ligada: o PONTO
  // anda junto com a pessoa; o mapa fica onde ela deixou ("Localizar" centraliza uma vez).
  // D-PROD-375: no mapa do Google, o GPS liga com ele aberto e o "Localizar" centraliza nele (zoom 18 do MapLibre).
  // D-PROD-602: no celular o 1º toque vai para o nível de rua (zoom 17, ou o máximo do mapa), nos dois mapas.
  const centrarNoGoogleRef = useRef(/** @type {null | ((p: any) => void)} */ (null));
  centrarNoGoogleRef.current = mapaGoogle && typeof mapaGoogleWeb?.centrar === 'function' ?
  (p) => mapaGoogleWeb.centrar(p.lat, p.lng, celular ? zoomDaRua() : 18) :
  celular ? (p) => {
    const map = mapInstanceRef.current;
    if (map) map.jumpTo({ center: [p.lng, p.lat], zoom: zoomDaRua(map.getMaxZoom?.()) });
  } : null;
  const mapaProntoParaLocalizar = mapaGoogle ? Boolean(mapaGoogleWeb) : mapReady;
  const localizacao = useLocalizacaoNoMapa({
    mapInstanceRef,
    ativo: ativo && mapaProntoParaLocalizar && mapaGeralPermissions.visualizar_localizacao === true && showUserLocation,
    aoErro: (mensagem) => toast.error(mensagem),
    centrarEm: centrarNoGoogleRef,
  });
  // Posição do aparelho não pertence a escopo nenhum.
  useEffect(() => {
    const p = localizacao.posicao;
    if (!p) return;
    setUserLocation(p.accuracy != null ? { lat: p.lat, lng: p.lng, accuracy: p.accuracy } : { lat: p.lat, lng: p.lng });
  }, [localizacao.posicao]);
  const localizarNoMapa = localizacao.localizar;

  // D-PROD-305: voltou ao Mapa Geral (estava escondido em outro menu): o contêiner
  // voltou a ter tamanho; o mapa se ajusta e redesenha, sem recriar nada.
  useEffect(() => {
    if (!ativo || !mapReady) return undefined;
    const map = mapInstanceRef.current;
    if (!map) return undefined;
    const id = window.requestAnimationFrame(() => {
      try {
        // O WebGL de um canvas escondido pode ter sido perdido (o iPhone faz isso); resize() sai cedo nesse caso.
        // Recria o mapa. Vale em qualquer aparelho: mapa sem contexto WebGL fica branco em todos.
        if (contextoWebGLPerdido(map)) {
          retryMapa();
          return;
        }
        map.resize();
        map.triggerRepaint?.();
      } catch {
        /* mapa removido no meio */
      }
    });
    return () => window.cancelAnimationFrame(id);
  }, [ativo, mapReady, retryMapa]);

  // D-PROD-385: o editor no mapa usa o mapa do Google ou, no site sem ele, o MapLibre (o mesmo contrato)
  const mapaLibreDoEditor = useMemo(() => mapaDoEditorMapLibre(() => mapInstanceRef.current), [mapEpoch]);
  const mapaDoEditor = mapaGoogle ? mapaGoogleWeb : mapaLibreDoEditor;
  const mapaDoEditorRef = useRef(mapaDoEditor);
  mapaDoEditorRef.current = mapaDoEditor;

  // D-PROD-375: o toque na linha do mapa do Google mostra o nome e o tipo (no MapLibre, um balão no ponto)
  // D-PROD-385: no MapLibre, com o editor aberto, o toque na linha abre as ações dela (sem o balão)
  const tocarLinhaNoEditor = useCallback((linha) => {
    if (!editorAbertoRef.current) return false;
    setItemNoEditor({ tipo: 'linha', item: linha });
    return true;
  }, []);
  const mostrarLinhaNoGoogle = useCallback((linha) => {
    if (editorAbertoRef.current) {
      setItemNoEditor({ tipo: 'linha', item: linha });
      return;
    }
    toast(linha?.nome || t("maps.linha", "Linha"), linha?.tipo ? { description: mostrarGravado(linha.tipo) } : undefined);
  }, []);

  // D-PROD-602: no celular, o centralizar é em dois toques. 1º: em mim, no nível de rua. 2º, com o mapa ainda onde o
  // 1º deixou: a fazenda inteira (dentro ou fora dela), sem pedir um zoom que o mapa não tem.
  const centradoEmMimRef = useRef(/** @type {null | { lat: number, lng: number }} */ (null));
  const mostrarFazendaInteira = useCallback(() => {
    if (mapaGoogle) {
      const b = boundsDasAreas(areas);
      if (b && typeof mapaGoogleWeb?.enquadrar === 'function') {
        mapaGoogleWeb.enquadrar([{ lng: b[0][0], lat: b[0][1] }, { lng: b[1][0], lat: b[1][1] }]);
        return true;
      }
      return false;
    }
    const map = mapInstanceRef.current;
    const b = boundsDasAreas(areas);
    if (!map || !b) return false;
    try { map.fitBounds(b, { padding: 50, duration: 0, maxZoom: zoomMaximoDaVisaoGeral(map.getMaxZoom?.()) }); } catch { return false; }
    return true;
  }, [areas, mapaGoogle, mapaGoogleWeb]);
  const handleLocate = useCallback(() => {
    if (!podeLocalizarRef.current || !localizacaoDisponivel()) return;
    if (celularRef.current) {
      const acao = acaoDoToqueNoCentralizar({ centradoEm: centradoEmMimRef.current, centroAtual: mapaDoEditorRef.current?.centro?.() ?? null });
      if (acao === 'visao-geral' && mostrarFazendaInteira()) {
        centradoEmMimRef.current = null;
        return;
      }
    }
    const escopoDoPedido = escopoChaveRef.current;
    localizarNoMapa({
      // Ligar a camada (preferência gravada) e pular só no escopo do
      // pedido. Pedido sem escopo (sessão/empresa ainda carregando) não tem
      // preferência de ninguém para vazar: vale para o escopo que entrou.
      aoResponder: (p) => {
        const outroEscopo = escopoDoPedido !== null && escopoDoPedido !== escopoChaveRef.current;
        if (outroEscopo || !podeLocalizarRef.current) return false;
        setShowUserLocation(true);
        centradoEmMimRef.current = { lat: p.lat, lng: p.lng };
        return true;
      },
    });
  }, [localizarNoMapa, mostrarFazendaInteira]);
  // D-PROD-385: "Minha localização" LIGA e DESLIGA (o ponto aparece e some, sem tirar o mapa do lugar); ligada,
  // o segundo botão (handleLocate) centraliza o mapa em mim.
  const alternarLocalizacao = useCallback(() => {
    if (!podeLocalizarRef.current) return;
    setShowUserLocation((ligada) => !ligada);
  }, []);

  const handleRequestSelectTaskLocation = useCallback((draft) => {
    if (!podeUsarTarefasMapa) return;
    setShowTarefas(false);
    setShowDetalhesTarefa(false);
    selecionandoRef.current = true;
    setSelecionandoLocalTarefa(true);
    setRascunhoTarefa(draft);
    toast.info(t("maps.toqueNoMapaParaMarcarOLocal", "Toque no mapa para marcar o local da tarefa."));
  }, [podeUsarTarefasMapa]);

  useEffect(() => {
    if (!mapReady || !mapInstanceRef.current || !mapRef.current) return;
    const map = mapInstanceRef.current;
    const mapElement = mapRef.current;

    const clearLongPress = () => {
      if (longPressTimerRef.current) {
        clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
    };

    const getPointFromEvent = (event) => {
      if (event?.touches?.[0]) {
        return { x: event.touches[0].clientX, y: event.touches[0].clientY };
      }
      if (event?.changedTouches?.[0]) {
        return { x: event.changedTouches[0].clientX, y: event.changedTouches[0].clientY };
      }
      if (typeof event?.clientX === 'number' && typeof event?.clientY === 'number') {
        return { x: event.clientX, y: event.clientY };
      }
      return null;
    };

    const getCoordsFromPoint = (point) => {
      if (!point) return null;
      const rect = mapElement.getBoundingClientRect();
      const ll = map.unproject([point.x - rect.left, point.y - rect.top]);
      return ll ? { lat: ll.lat, lng: ll.lng } : null;
    };

    const handlePressStart = (event) => {
      if (!toqueLongoLiberado || selecionandoLocalTarefa) return;
      const point = getPointFromEvent(event);
      if (!point) return;
      longPressTriggeredRef.current = false;
      // D-PROD-349: em cima do ícone de um lote o toque é do lote (abrir ou arrastar), não do lançamento de tarefa.
      // D-PROD-353: o mesmo em cima de um cocho, ponto de referência ou tarefa (o toque abre o detalhe dele).
      const rect = mapElement.getBoundingClientRect();
      const noMapa = { x: point.x - rect.left, y: point.y - rect.top };
      const sobreLote = Boolean(rendererHitLoteRef.current?.(noMapa));
      const sobrePonto = Boolean(rendererHitPontoRef.current?.(noMapa));
      if (!deveComecarToqueLongo({ podeUsarTarefasMapa, selecionandoLocalTarefa, sobreLote, sobrePonto, abaPermite: acoesFoco.toqueLongoTarefa })) {
        clearLongPress();
        longPressStartRef.current = null;
        return;
      }
      longPressStartRef.current = point;
      clearLongPress();
      longPressTimerRef.current = setTimeout(() => {
        const coords = getCoordsFromPoint(point);
        if (!coords) return;
        longPressTriggeredRef.current = true;
        ignoreNextMapClickRef.current = true;
        abrirLancamentoTarefa(coords);
      }, 550);
    };

    const handlePressMove = (event) => {
      if (!longPressStartRef.current) return;
      const point = getPointFromEvent(event);
      if (!point) return;
      const moved = Math.abs(point.x - longPressStartRef.current.x) > 10 || Math.abs(point.y - longPressStartRef.current.y) > 10;
      if (moved) clearLongPress();
    };

    const handlePressEnd = () => {
      clearLongPress();
      longPressStartRef.current = null;
      if (longPressTriggeredRef.current) {
        window.setTimeout(() => {
          ignoreNextMapClickRef.current = false;
        }, 350);
      }
    };

    mapElement.addEventListener('mousedown', handlePressStart);
    mapElement.addEventListener('mousemove', handlePressMove);
    mapElement.addEventListener('mouseup', handlePressEnd);
    mapElement.addEventListener('mouseleave', handlePressEnd);
    mapElement.addEventListener('touchstart', handlePressStart, { passive: true });
    mapElement.addEventListener('touchmove', handlePressMove, { passive: true });
    mapElement.addEventListener('touchend', handlePressEnd);
    mapElement.addEventListener('touchcancel', handlePressEnd);

    // Pan/zoom (arraste, pinça) cancela o long-press: nada é criado por navegação.
    const onMoveStart = () => clearLongPress();
    // Clique/menu sobre área é tratado pelo renderer (área) — aqui só o resto do mapa.
    const onContextMenu = (event) => {
      if (!toqueLongoLiberado || selecionandoLocalTarefa || !event?.lngLat) return;
      if (rendererHitRef.current?.(event.point)) return;
      abrirLancamentoTarefa({ lat: event.lngLat.lat, lng: event.lngLat.lng });
    };
    const onMapClick = (event) => {
      clearLongPress();
      if (ignoreNextMapClickRef.current) {
        ignoreNextMapClickRef.current = false;
        return;
      }
      if (!selecionandoRef.current || !event?.lngLat) return;
      const coords = { lat: event.lngLat.lat, lng: event.lngLat.lng };
      handleSelectTaskLocation(coords, detectarAreaPorCoordenada(coords));
    };
    map.on('movestart', onMoveStart);
    map.on('contextmenu', onContextMenu);
    map.on('click', onMapClick);
    const listeners = [
      { remove: () => map.off('movestart', onMoveStart) },
      { remove: () => map.off('contextmenu', onContextMenu) },
      { remove: () => map.off('click', onMapClick) },
    ];


    return () => {
      handlePressEnd();
      mapElement.removeEventListener('mousedown', handlePressStart);
      mapElement.removeEventListener('mousemove', handlePressMove);
      mapElement.removeEventListener('mouseup', handlePressEnd);
      mapElement.removeEventListener('mouseleave', handlePressEnd);
      mapElement.removeEventListener('touchstart', handlePressStart);
      mapElement.removeEventListener('touchmove', handlePressMove);
      mapElement.removeEventListener('touchend', handlePressEnd);
      mapElement.removeEventListener('touchcancel', handlePressEnd);
      listeners.forEach((listener) => listener?.remove());
    };
  }, [mapReady, selecionandoLocalTarefa, abrirLancamentoTarefa, handleSelectTaskLocation, detectarAreaPorCoordenada, podeUsarTarefasMapa, toqueLongoLiberado, acoesFoco]);

  // D-PROD-471: escolhendo os pastos do cocho no mapa (no editor), os já marcados ficam azuis
  const idsEscolhidos = editorAberto && escolhaNoEditor?.tipo === 'areas' ? escolhaNoEditor.ids : null;
  // D-PROD-646: a última atividade de cada pasto entre as que passam nos filtros da aba.
  const ultimasAtividades = atividadesDoMapa.ultimas;
  const corDaAreaNoMapa = useMemo(() => {
    if (!idsEscolhidos && naAbaAtividades) {
      const cores = { recente: corDaFaixa('recente'), media: corDaFaixa('media'), antiga: corDaFaixa('antiga') };
      return (area) => cores[faixaDoPasto(ultimasAtividades, area?.id)];
    }
    if (!idsEscolhidos) return getAreaColor;
    const marcados = new Set(idsEscolhidos);
    return (area) => (marcados.has(area?.id) ? COR_PASTO_ESCOLHIDO : getAreaColor(area));
  }, [idsEscolhidos, getAreaColor, naAbaAtividades, ultimasAtividades]);

  // ─── Renderização incremental ───
  useEffect(() => {if (mapReady) renderer.syncAreas(areasFiltradas, mapaGeralPermissions.visualizar_areas && showAreas, handleClickArea, handleRightClickArea, corDaAreaNoMapa);}, [areasFiltradas, showAreas, mapReady, corDaAreaNoMapa, handleClickArea, handleRightClickArea, mapaGeralPermissions.visualizar_areas]);
  // Função de texto extra para labels (UA/ha ou situação do pasto). D-PROD-471: o texto embaixo do nome do pasto
  // (soma de UA, dias de descanso ou de ocupação) só aparece no foco Lotes, com a cor escolhida no filtro; em Pontos
  // e em Tarefas o pasto mostra só o nome.
  const getLabelExtraText = useCallback((area) => {
    if (!camadasFoco.textoNoRotulo) return null;
    if (modoColoracao === 'ua_ha') {
      const info = uaPorAreaMap[area.id];
      if (!info || info.ua === 0) return null;
      const ha = getAreaEfetiva(area); // Usa área efetiva!
      const uaStr = numeroNaTela(info.ua, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
      if (ha > 0) {
        const uaHa = numeroNaTela(info.ua / ha, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        return `${uaStr} UA (${uaHa}/ha)`;
      }
      return `${uaStr} UA`;
    }
    if (modoColoracao === 'situacao_pasto') {
      const info = situacaoPastoMap[area.id];
      if (!info) return null;
      if (info.tipo === 'vazia') return t("maps.semGado", "Sem gado");
      if (info.tipo === 'descanso') return t("maps.descansoD", "Descanso {{dias}}d", { dias: info.dias });
      return t("maps.ocupadoD", "Ocupado {{dias}}d", { dias: info.dias });
    }
    return null;
  }, [modoColoracao, camadasFoco, uaPorAreaMap, situacaoPastoMap, getAreaEfetiva]);

  // D-PROD-471: escolhendo os pastos do cocho, o marcado leva "✓ Marcado" embaixo do nome (o azul sozinho se
  // confundiria com um pasto que já é azul)
  const textoDoMarcado = useMemo(() => {
    if (!idsEscolhidos) return null;
    const marcados = new Set(idsEscolhidos);
    return (area) => (marcados.has(area?.id) ? '✓ Marcado' : null);
  }, [idsEscolhidos]);
  const textoDasAtividades = useMemo(() => (naAbaAtividades ? textoDoPastoNaAba(ultimasAtividades) : null), [naAbaAtividades, ultimasAtividades]);
  useEffect(() => {
    // MapLibre ou, com o mapa do Google ligado, os nomes do Google (D-PROD-374): os mesmos argumentos
    const alvo = mapaGoogle ? marcadoresGoogle : mapReady ? renderer : null;
    if (!alvo) return;
    alvo.syncLabels(
      areasFiltradas,
      mapaGeralPermissions.visualizar_areas && mapaGeralPermissions.visualizar_nomes_areas && showNomesAreas && showAreas,
      textoDoMarcado || textoDasAtividades || (camadasFoco.textoNoRotulo && (modoColoracao === 'ua_ha' || modoColoracao === 'situacao_pasto') ? getLabelExtraText : null),
      showHectaresAreas
    );
  }, [areasFiltradas, showNomesAreas, showAreas, showHectaresAreas, mapReady, mapaGoogle, marcadoresGoogle, modoColoracao, camadasFoco, getLabelExtraText, textoDoMarcado, textoDasAtividades, mapaGeralPermissions.visualizar_areas, mapaGeralPermissions.visualizar_nomes_areas]);
  // Filtrar pontos de referência: ocultar tipo "Cocho" quando cochos/suplementação estão ocultos
  const pontosDeReferencia = useMemo(() => {
    return pontos.filter((p) => {
      const tipo = (p.tipo || '').toUpperCase().trim();
      return tipo !== 'COCHO' && tipo !== 'COCHOS' && tipo !== 'DEPOSITO' && tipo !== 'DEPÓSITO';
    });
  }, [pontos]);
  // D-PROD-642: os pontos de referência seguem o setor (e os filtros de área) como os cochos; na aba Pontos, também o
  // tipo de ponto.
  const pontosFiltrados = useMemo(() => filtrarPontosReferenciaPorArea(pontosDeReferencia, { filtroSetor, filtroAreaAtivo, areaIdsFiltrados, areas })
    .filter((p) => filtroInclui(filtroTipoPontoEmVigor, tipoDoPontoNoFiltro(p, 'referencia'))),
  [pontosDeReferencia, filtroSetor, filtroAreaAtivo, areaIdsFiltrados, areas, filtroTipoPontoEmVigor]);
  // D-PROD-726: a linha não guarda setor no cadastro; com o filtro ligado ficam as que passam pelo setor ou encostam nele.
  const linhasFiltradas = useMemo(() => filtrarLinhasPorSetor(linhas, { filtroSetor, areas }), [linhas, filtroSetor, areas]);
  const opcoesTipoPonto = useMemo(() => opcoesDeTipoDePonto(pontosDeReferencia), [pontosDeReferencia]);

  // D-PROD-471: escolhendo o depósito de origem do cocho (no editor), o mapa mostra SÓ os depósitos
  const soDepositos = editorAberto && escolhaNoEditor?.tipo === 'deposito';
  useEffect(() => {const alvo = mapaGoogle ? marcadoresGoogle : mapReady ? renderer : null;if (alvo) alvo.syncPontos(pontosFiltrados, mapaGeralPermissions.visualizar_pontos_referencia && showPontos && !soDepositos, iconesConfig, handleClickPontoReferencia);}, [pontosFiltrados, showPontos, soDepositos, iconesConfig, mapReady, mapaGoogle, marcadoresGoogle, mapaGeralPermissions.visualizar_pontos_referencia, handleClickPontoReferencia]);
  useEffect(() => {if (mapReady) renderer.syncLinhas(linhasFiltradas, mapaGeralPermissions.visualizar_linhas && showLinhas, tocarLinhaNoEditor);}, [linhasFiltradas, showLinhas, mapReady, mapaGeralPermissions.visualizar_linhas, tocarLinhaNoEditor]);
  useEffect(() => {
    const alvo = mapaGoogle ? marcadoresGoogle : mapReady ? renderer : null;
    if (!alvo) return;
    if (soDepositos) {
      // todos os depósitos da fazenda, em qualquer aba e com qualquer filtro (são os mesmos da lista do formulário)
      alvo.syncPontosSuplementacao(depositosDaFazenda, true, iconesConfig, handleClickPontoSupl);
      return;
    }
    const pontosVisiveis = [
    ...(showCochos ? cochosFiltrados : []),
    ...(showDepositos ? depositosFiltrados : [])];

    // Foco Tarefas (D-PROD-218): sem cochos e depósitos.
    alvo.syncPontosSuplementacao(pontosVisiveis, mapaGeralPermissions.visualizar_cochos_suplementacao && (showCochos || showDepositos) && camadasFoco.suplementacao, iconesConfig, handleClickPontoSupl);
  }, [cochosFiltrados, depositosFiltrados, depositosDaFazenda, soDepositos, showCochos, showDepositos, iconesConfig, mapReady, mapaGoogle, marcadoresGoogle, mapaGeralPermissions.visualizar_cochos_suplementacao, camadasFoco, handleClickPontoSupl]);
  // Lotes só no foco Lotes; tarefas em Lotes e Tarefas (D-PROD-218).
  useEffect(() => {const alvo = mapaGoogle ? marcadoresGoogle : mapReady ? renderer : null;if (alvo) alvo.syncLotes(lotesFiltrados, areas, mapaGeralPermissions.visualizar_lotes && showLotes && camadasFoco.lotes && !soDepositos, categoriasManejo, handleClickLotes, handleDragLotes, mapaGeralPermissions.mover_lotes && (dragLotesEnabled || arrastaSempre), showAlertas && !filtroInclui(filtroStatus, 'sem_alerta'));}, [lotesFiltrados, areas, showLotes, soDepositos, camadasFoco, categoriasManejo, mapReady, mapaGoogle, marcadoresGoogle, mapaGeralPermissions.visualizar_lotes, mapaGeralPermissions.mover_lotes, dragLotesEnabled, arrastaSempre, showAlertas, filtroStatus, handleClickLotes, handleDragLotes]);
  useEffect(() => {const alvo = mapaGoogle ? marcadoresGoogle : mapReady ? renderer : null;if (alvo) alvo.syncTarefas(podeUsarTarefasMapa && (showTaskIcons || focoAtivo === 'tarefas') && camadasFoco.tarefas && !soDepositos ? tarefasMapaFiltradas : [], areas, iconesConfig, handleClickTarefa, hoje);}, [tarefasMapaFiltradas, areas, iconesConfig, mapReady, mapaGoogle, marcadoresGoogle, podeUsarTarefasMapa, showTaskIcons, soDepositos, camadasFoco, handleClickTarefa, focoAtivo, hoje]);
  useEffect(() => {if (mapReady) renderer.syncUserLocation(userLocation, mapaGeralPermissions.visualizar_localizacao && showUserLocation);}, [userLocation, showUserLocation, mapReady, mapaGeralPermissions.visualizar_localizacao]);

  useEffect(() => {
    const h = async (event) => {
      // `jaBuscado` (aposEscritaNoRebanho, D-PROD-250): o servidor já foi relido com
      // force e o IndexedDB está novo; aqui só reaplica, sem repetir os GETs.
      await executarRefreshMapa(false, !event?.detail?.jaBuscado, event?.detail?.cacheKeys || null, event?.detail?.soEstas === true);
    };
    window.addEventListener('atualizar-mapa', h);
    return () => window.removeEventListener('atualizar-mapa', h);
  }, [executarRefreshMapa]);

  useEffect(() => {
    if (!empresaSelecionadaId) return;
    const hasAreasCache = !!queryClient.getQueryData(['mapa-cache', 'areas', empresaSelecionadaId, 'default']);
    const hasLotesCache = !!queryClient.getQueryData(['mapa-cache', 'lotes', empresaSelecionadaId, 'default']);
    if (!hasAreasCache && !hasLotesCache) {
      executarRefreshMapa(false);
    }
  }, [empresaSelecionadaId, executarRefreshMapa, queryClient]);

  useEffect(() => {
    if (!mapaGeralPermissions.visualizar_filtros_camadas) setShowFiltros(false);
    if (!mapaGeralPermissions.visualizar_insights) setShowInsights(false);
  }, [mapaGeralPermissions]);

  useEffect(() => {
    if (podeUsarTarefasMapa) return;
    setShowTarefas(false);
    setShowDetalhesTarefa(false);
    setSelecionandoLocalTarefa(false);
    setRascunhoTarefa(null);
    setTarefasContext({});
  }, [podeUsarTarefasMapa]);

  // D-PROD-325: a tela da janela de tarefas. Ao fechar, fica a última (a janela some sem trocar de conteúdo).
  const telaTarefaAberta = showDetalhesTarefa ? 'detalhes' : showTarefas ? 'lista' : null;
  const ultimaTelaTarefa = useRef(/** @type {'detalhes' | 'lista'} */ ('lista'));
  if (telaTarefaAberta) ultimaTelaTarefa.current = telaTarefaAberta;
  const telaTarefa = telaTarefaAberta || ultimaTelaTarefa.current;

  // ─── Render ───
  const totalCabecas = lotesFiltrados.reduce((s, l) => s + (l.quantidade_cabecas || 0), 0);
  const pesoTotalFiltrado = lotesFiltrados.reduce((s, l) => s + (Number(l.peso_medio_kg) || 0) * (Number(l.quantidade_cabecas) || 0), 0);
  const pesoMedioGeral = totalCabecas > 0 && pesoTotalFiltrado > 0 ? Math.round(pesoTotalFiltrado / totalCabecas) : 0;
  const areasOcupadas = new Set(lotesFiltrados.map((l) => l.area_atual_id).filter(Boolean)).size;
  // D-PROD-642: resumo das abas Áreas (áreas, hectares, ocupadas e livres) e Pontos (cochos, depósitos e pontos).
  const hectaresDasAreas = areasFiltradas.reduce((soma, a) => soma + (Number(a.tamanho_hectares) || 0), 0);
  const ocupadasDasAreas = areasFiltradas.filter((a) => areasComLote.has(a.id)).length;
  const resumoDasAreas = { total: areasFiltradas.length, hectares: Math.round(hectaresDasAreas), ocupadas: ocupadasDasAreas, livres: areasFiltradas.length - ocupadasDasAreas };
  const resumoDosPontos = {
    cochos: showCochos ? cochosFiltrados.length : 0,
    depositos: showDepositos ? depositosFiltrados.length : 0,
    referencia: showPontos ? pontosFiltrados.length : 0,
  };
  const totalAlertas = lotesFiltrados.filter((l) => l.alertas.length > 0).length;

  return (
    <div className={`mk-mapa mk-mapa--v13 relative flex h-full min-h-0 w-full flex-col overflow-hidden bg-[var(--ds-superficie)] md:bg-[var(--ds-bg)]${editorAberto ? ' mk-mapa--editando' : ''}${celular && (showFiltros || visualizacaoAberta) ? ' mk-mapa--folha-do-topo' : ''}`} translate="no">
        {/* Controles Mobile */}
        <MapaControlesMobile
          mapType={mapaGoogle ? mapType : mapTypeEfetivo} setMapType={setMapType}
          /* Mover só com a permissão que o faz funcionar: sem ela o toque só mudaria uma preferência gravada que o
             usuário não vê (PREF-04). D-PROD-385: e só na aba Lotes, a única que mostra os lotes. */
          showMoverButton={comoMover.botao && acoesFoco.moverLotes}
          dragEnabled={dragLotesEnabled}
          onToggleDrag={() => {if (!mapaGeralPermissions.mover_lotes) return;setDragLotesEnabled((prev) => !prev);}}
          /* D-PROD-218: barra do topo ⚙ · Lotes · Pastos · Tarefas no lugar dos
             botões Tarefas e Filtros; o ⚙ abre o mesmo painel Filtro de hoje. */
          foco={focoAtivo}
          onFoco={setFoco}
          focosPermitidos={focosDoMapa}
          showFiltrosButton={mapaGeralPermissions.visualizar_filtros_camadas}
          onOpenTarefas={null}
          /* D-PROD-333/340/359: na aba Pontos, o "+" redondo abre a escolha Novo pasto · Novo ponto · Nova linha e leva
             direto ao editor no Cadastro do Mapa.
             Fica DENTRO da coluna da direita, logo acima de Atualizar/Localizar/Mover: solto no mapa, ele ficava
             por baixo dessa coluna (só uma faixa de 14 px pegava o toque; o resto caía no botão de baixo). */
          /* D-PROD-602: no celular a Visualização sai da barra e vira o olho da pilha de cima (MapaBotoesLocalizacao) */
          visualizacaoAberta={visualizacaoAberta}
          onVisualizacaoAberta={setVisualizacaoAberta}
          visualizacaoNaBarra={false}
          acimaDaPilha={celular && naAbaAtividades ?
          // D-PROD-646 (visual): na aba Atividades, o "+" é só a ação da aba (Lançar atividade), como no computador; a
          // régua vira ferramenta geral na pilha da direita (`onMedir` de MapaBotoesLocalizacao).
          (podeLancarAtividadeNoMapa ? <BotaoNovaAtividade onClick={() => setJanelaAtividades('nova')} /> : null) :
          celular ?
          // D-PROD-602: no celular, um "+" só: as ações da aba e "Medir distância" (a régua saiu da pilha). Escondido com
          // a folha de Filtro ou de Visualização aberta (mapa-controles-v13.css, .mk-mapa--folha-do-topo).
          <MaisDoMapa opcoes={[
          ...(acoesFoco.editor && podeAbrirEditor ? [{
            id: 'editar', texto: rotuloDoEditor, icone: podeNoEditor.novo ? ICONE_DA_ACAO.novo.web : ICONE_DA_ACAO.editar.web,
            onEscolher: () => { voltarAoCadastroRef.current = null; setEditorSoRegua(false); setEditorPedido(null); setEditorTipos(tiposDoEditor(focoAtivo)); setEditorAberto(true); }
          }] : []),
          {
            id: 'medir', texto: ICONE_DA_ACAO.medirDistancia.rotulo, icone: ICONE_DA_ACAO.medirDistancia.web,
            onEscolher: () => { voltarAoCadastroRef.current = null; setEditorPedido(null); setEditorSoRegua(true); setEditorAberto(true); }
          }]} /> :
          <>
            {/* D-PROD-364: régua — medir distância ou área sem gravar nada, em qualquer aba. */}
            <button type="button" className="mk-mapa-regua" aria-label={ICONE_DA_ACAO.medirDistancia.rotulo} title={ICONE_DA_ACAO.medirDistancia.rotulo} data-mk-regua=""
              onClick={() => {
                // D-PROD-385: no mapa do Google, a régua mede no próprio mapa (a mesma do editor), em qualquer aba
                // D-PROD-385: a régua mede no próprio mapa (a mesma do editor), em qualquer aba, no app e no site
                voltarAoCadastroRef.current = null; setEditorPedido(null); setEditorSoRegua(true); setEditorAberto(true);
              }}>
              <Ruler size={22} aria-hidden />
            </button>
            {acoesFoco.editor && podeAbrirEditor ?
              // D-PROD-385: o "+" abre o editor no próprio mapa (sem trocar de tela), no app e no site
              <button type="button" className="mk-mapa-novo-ponto" aria-label={rotuloDoEditor} title={rotuloDoEditor} data-mk-novo-ponto="" data-testid="abrir-editor-mapa"
                onClick={() => { voltarAoCadastroRef.current = null; setEditorSoRegua(false); setEditorPedido(null); setEditorTipos(tiposDoEditor(focoAtivo)); setEditorAberto(true); }}>
                {podeNoEditor.novo ? <Plus size={30} strokeWidth={2.6} aria-hidden /> : <Pencil size={24} aria-hidden />}
              </button> :
            null}
            {/* D-PROD-561: na aba Atividades, o "+" verde abre o lançamento sem pasto escolhido. */}
            {naAbaAtividades && podeLancarAtividadeNoMapa ? <BotaoNovaAtividade onClick={() => setJanelaAtividades('nova')} /> : null}
          </>}
          onOpenFiltros={() => {if (!mapaGeralPermissions.visualizar_filtros_camadas) return;setShowFiltros(true);}}
          painel={
          <MapaVisualizacao
            mapType={mapaGoogle ? mapType : mapTypeEfetivo} setMapType={setMapType}
            estiloPasto={estiloPasto} setEstiloPasto={setEstiloPasto}
            modoColoracao={modoColoracao} setModoColoracao={setModoColoracaoDaAba}
            modosColoracao={modosColoracaoDaAba}
            podeColorir={podeColorir} />
          } />

      <div className="mk-mapa-area relative min-h-0 w-full flex-1">
        {/* `isolation: isolate` confina o z-index dos marcadores (até 10000) ao
            mapa: sem isso eles atravessavam janelas e pop-ups abertos por cima. */}
        {mapaGoogle ?
        <MapaGoogleNativo
          areas={areasFiltradas}
          areasDaFazenda={areas}
          areasCarregadas={!areasAindaCarregando}
          mostrarAreas={mapaGeralPermissions.visualizar_areas && showAreas}
          corDaArea={corDaAreaNoMapa}
          estiloPasto={estiloPasto}
          tipoMapa={mapType}
          empresaId={empresaSelecionadaId}
          ativo={ativo}
          onClickArea={handleClickArea}
          onTocarMapa={selecionandoLocalTarefa ? (lugar) => selecionarLocalRef.current(lugar, detectarAreaPorCoordenada(lugar)) : null}
          onFalha={falhaDoMapaGoogle}
          onMapa={setMapaGoogleWeb}
          linhas={mapaGeralPermissions.visualizar_linhas && showLinhas ? linhasFiltradas : SEM_LINHAS}
          onClickLinha={mostrarLinhaNoGoogle}
          localizacao={mapaGeralPermissions.visualizar_localizacao && showUserLocation ? userLocation : null}
          desenho={editorAberto ? desenhoNoEditor : null}
          onTocarDesenho={(alvo) => toqueNoDesenhoRef.current?.(alvo)}
          cameraAoVivo={editorAberto} /> :
        <div ref={mapRef} data-testid="mapa-geral-maplibre" style={{ height: '100%', width: '100%', backgroundColor: 'var(--mk-sup-fundo)', touchAction: 'none', isolation: 'isolate', visibility: aguardandoEnquadrar ? 'hidden' : 'visible' }} />
        }

        {/* D-PROD-385: a localização no alto do mapa, à direita: liga/desliga e, ligada, centralizar em mim */}
        {/* Desktop (lg+): botão de Visualização (olho) flutuando no canto superior esquerdo dentro da moldura do mapa */}
        {!celular ? (
          <button
            type="button"
            className={`mk-mapa-olho-esq${visualizacaoAberta ? ' is-aberta' : ''}`}
            onClick={() => setVisualizacaoAberta((v) => !v)}
            aria-expanded={visualizacaoAberta}
            aria-haspopup="dialog"
            aria-label={t("common.visualizacao", "Visualização")}
            title={t("common.visualizacao", "Visualização")}
            data-testid="mapa-visualizacao">
            <ICONE_DA_ACAO.visualizacao.web size={19} aria-hidden />
          </button>
        ) : null}

        {/* D-PROD-602: no celular a pilha começa pelo olho (Visualização), mesmo sem a permissão da localização */}
        {(mapaGeralPermissions.visualizar_localizacao === true || celular) &&
        <MapaBotoesLocalizacao ligada={showUserLocation} onAlternar={alternarLocalizacao} onCentralizar={handleLocate}
          mostrarLocalizacao={mapaGeralPermissions.visualizar_localizacao === true}
          onVisualizacao={celular ? () => setVisualizacaoAberta((v) => !v) : null}
          visualizacaoAberta={visualizacaoAberta}
          onMedir={celular && naAbaAtividades ? () => { voltarAoCadastroRef.current = null; setEditorPedido(null); setEditorSoRegua(true); setEditorAberto(true); } : null} />
        }

        {/* D-PROD-414: o mover dos lotes no mapa do Google é por dois toques: a faixa diz o próximo passo.
            D-PROD-430: no app, o ícone também arrasta (segurar e arrastar até o pasto); a faixa diz isso primeiro. */}
        {/* D-PROD-430 (2): no app, que arrasta, a faixa não aparece; só com um lote pego por toque (diz o pasto) */}
        {moverPorToque && !editorAberto &&
        <div role="status" data-testid="faixa-mover-lote" className="pointer-events-none absolute inset-x-0 top-14 z-30 flex justify-center px-4">
            <div className="pointer-events-auto flex max-w-full items-center gap-3 rounded-full bg-slate-900/90 ds-cor-cheia max-md:bg-slate-900 py-2 pl-4 pr-2 text-sm font-medium text-white shadow-[var(--ds-s2)]">
              <span className="truncate">
                {lotePego ? fraseDoLotePego(lotePego, areas.find((a) => String(a.id) === lotePego.areaId)?.nome || '') : fraseDoMoverLotes(Boolean(mapaGoogleWeb?.arrastaLotes))}
              </span>
              {lotePego ?
              <button type="button" className="shrink-0 rounded-full bg-white/15 max-md:bg-slate-700 px-3 py-1 text-xs font-semibold" onClick={() => setLotePego(null)} data-testid="mover-lote-cancelar">{t("common.cancelar", "Cancelar")}</button> :
              <button type="button" className="shrink-0 rounded-full bg-white/15 max-md:bg-slate-700 px-3 py-1 text-xs font-semibold" onClick={() => setDragLotesEnabled(false)} data-testid="mover-lote-sair">{t("common.sair", "Sair")}</button>
              }
            </div>
          </div>
        }

        {/* D-PROD-385: no mapa do site sem o Google, o rascunho do editor é desenhado por cima do mapa */}
        {editorAberto && !mapaGoogle && mapReady &&
        <DesenhoNaTela mapa={mapaDoEditor} desenho={desenhoNoEditor} aoTocar={(alvo) => toqueNoDesenhoRef.current?.(alvo)} />
        }
        {editorAberto && (mapaGoogle ? Boolean(mapaGoogleWeb) : mapReady) &&
        <Suspense fallback={null}>
            <EditorNoMapa
              key={editorPedido ? `pedido-${editorPedido.n}` : 'editor'}
              mapa={mapaDoEditor}
              soRegua={editorSoRegua}
              pedido={editorPedido}
              tipos={editorSoRegua || editorPedido ? null : editorTipos}
              pontosDoMapa={pontos}
              pode={podeNoEditor}
              onFechar={() => {
                // D-PROD-405/408: aberto por um pedido do Cadastro do Mapa: volta para lá, na aba de origem (no lugar do
                // endereço do pedido: o voltar do aparelho não reabre o editor)
                const volta = fecharEditor();
                if (volta) navegar(`${createPageUrl('MapaCadastro')}?${volta}`, { replace: true });
              }}
              onDesenho={setDesenhoNoEditor}
              itemTocado={itemNoEditor}
              onLimparItemTocado={() => setItemNoEditor(null)}
              onEscolhaNoMapa={setEscolhaNoEditor}
              toqueNoDesenhoRef={toqueNoDesenhoRef}
              areas={areas}
              linhas={linhas}
              tipoMapa={mapType}
              onTrocarTipoMapa={setMapType} />
          </Suspense>
        }

        <BasemapAtribuicao atribuicao={basemap.atribuicao} status={basemap.status} mensagem={basemap.mensagem} onRetry={basemap.retry} />

        {/* Legenda (D-PROD-561: na aba Atividades, a das três cores da última atividade) */}
        {naAbaAtividades ? <LegendaDasAtividades /> :
        <MapaLegenda
          modoColoracao={modoColoracao}
          categoriasGadoCores={categoriasGadoCores}
          tiposPastagemCores={tiposPastagemCores}
          extra={modoColoracao === 'ocupacao' || modoColoracao === 'forragem' ?
          // D-PROD-490: a situação do capim (verde, mais ou menos, seco) que a capacidade dos pastos usa.
          <SituacaoDoCapim empresaId={empresaSelecionadaId || null} hoje={hoje} pode={podeSituacaoCapim} /> :
          null} />}


        {/* D-PROD-321: no foco Tarefas, o cartão de baixo resume as tarefas do mapa e abre a lista; "Nova tarefa"
            ao lado já sabe onde a pessoa está. */}
        {focoAtivo === 'tarefas' && podeUsarTarefasMapa ?
        <>
          <div className="mk-mapa-resumo mk-mapa-card" aria-label={t("maps.resumoDasTarefas", "Resumo das tarefas")} role="button" tabIndex={0}
            title={t("maps.abrirAListaDeTarefas", "Abrir a lista de tarefas")} data-mk-resumo-rebanho="" data-mk-resumo-tarefas=""
            onClick={() => {setTarefasContext({});setFormularioTarefa(null);setAnimTelaTarefa(null);setShowTarefas(true);}}
            onKeyDown={(/** @type {React.KeyboardEvent} */ e) => {if (e.key === 'Enter' || e.key === ' ') {e.preventDefault();setTarefasContext({});setFormularioTarefa(null);setAnimTelaTarefa(null);setShowTarefas(true);}}}>
            <div className="mk-mapa-resumo__item">
              <span className="mk-mapa-resumo__num mk-mapa-resumo__num--verde">{numeroNaTela(tarefasMapaFiltradas.length)}</span>
              <span className="mk-mapa-resumo__rot">{tarefasMapaFiltradas.length === 1 ? t("maps.tarefa", "tarefa") : t("maps.tarefasMinusculo", "tarefas")}</span>
            </div>
            {prazosNoMapa.hoje > 0 &&
            <div className="mk-mapa-resumo__item">
                <span className="mk-mapa-resumo__num">{numeroNaTela(prazosNoMapa.hoje)}</span>
                <span className="mk-mapa-resumo__rot">{t("common.hojeMinusculo", "hoje")}</span>
              </div>
            }
            {prazosNoMapa.atrasadas > 0 &&
            <div className="mk-mapa-resumo__item">
                <span className="mk-mapa-resumo__num" style={{ color: 'var(--ds-erro)' }}>{numeroNaTela(prazosNoMapa.atrasadas)}</span>
                <span className="mk-mapa-resumo__rot">{prazosNoMapa.atrasadas === 1 ? t("maps.atrasada", "atrasada") : t("maps.atrasadas", "atrasadas")}</span>
              </div>
            }
            <span className="mk-mapa-resumo__abrir" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round"><path d="m9 6 6 6-6 6" /></svg>
            </span>
          </div>
          <button type="button" className="mk-mapa-nova-tarefa ds-botao ds-botao--principal" onClick={novaTarefaAqui} disabled={buscandoPosicaoTarefa}
            aria-busy={buscandoPosicaoTarefa || undefined} data-mk-nova-tarefa="">
            <Plus size={18} aria-hidden />
            <span>{buscandoPosicaoTarefa ? t("maps.localizando", "Localizando…") : t("maps.novaTarefa", "Nova tarefa")}</span>
          </button>
        </> :
        naAbaAtividades ?
        <BotaoListaDeAtividades onAbrir={() => setJanelaAtividades('lista')} resumo={resumoAtividades} /> :
        acoesFoco.resumo === 'areas' ?
        // D-PROD-642: aba Áreas — "48 áreas · 3.250 ha · 32 ocupadas · 16 livres" (das áreas que o filtro deixa).
        <div className="mk-mapa-resumo mk-mapa-card" aria-label={t("maps.resumoDasAreas", "Resumo das áreas")} data-mk-resumo-areas="">
          <div className="mk-mapa-resumo__item">
            <span className="mk-mapa-resumo__num mk-mapa-resumo__num--verde">{numeroNaTela(resumoDasAreas.total)}</span>
            <span className="mk-mapa-resumo__rot">{resumoDasAreas.total === 1 ? t("maps.area3", "área") : t("common.areas", "áreas")}</span>
          </div>
          <div className="mk-mapa-resumo__item">
            <span className="mk-mapa-resumo__num">{numeroNaTela(resumoDasAreas.hectares)}<small> ha</small></span>
          </div>
          <div className="mk-mapa-resumo__item">
            <span className="mk-mapa-resumo__num">{numeroNaTela(resumoDasAreas.ocupadas)}</span>
            <span className="mk-mapa-resumo__rot">{resumoDasAreas.ocupadas === 1 ? t("maps.ocupada2", "ocupada") : t("maps.ocupadas", "ocupadas")}</span>
          </div>
          <div className="mk-mapa-resumo__item">
            <span className="mk-mapa-resumo__num">{numeroNaTela(resumoDasAreas.livres)}</span>
            <span className="mk-mapa-resumo__rot">{resumoDasAreas.livres === 1 ? t("maps.livre2", "livre") : t("maps.livres", "livres")}</span>
          </div>
        </div> :
        acoesFoco.resumo === 'pontos' ?
        // D-PROD-642: aba Pontos — os cochos, depósitos e pontos de referência que o mapa mostra (não o rebanho).
        <div className="mk-mapa-resumo mk-mapa-card" aria-label={t("maps.resumoDosPontos", "Resumo dos pontos")} data-mk-resumo-pontos="">
          <div className="mk-mapa-resumo__item">
            <span className="mk-mapa-resumo__num mk-mapa-resumo__num--verde">{numeroNaTela(resumoDosPontos.cochos)}</span>
            <span className="mk-mapa-resumo__rot">{resumoDosPontos.cochos === 1 ? t("maps.cocho", "cocho") : t("maps.cochos2", "cochos")}</span>
          </div>
          <div className="mk-mapa-resumo__item">
            <span className="mk-mapa-resumo__num">{numeroNaTela(resumoDosPontos.depositos)}</span>
            <span className="mk-mapa-resumo__rot">{resumoDosPontos.depositos === 1 ? t("maps.deposito", "depósito") : t("maps.depositos2", "depósitos")}</span>
          </div>
          <div className="mk-mapa-resumo__item">
            <span className="mk-mapa-resumo__num">{numeroNaTela(resumoDosPontos.referencia)}</span>
            <span className="mk-mapa-resumo__rot">{resumoDosPontos.referencia === 1 ? t("maps.ponto2", "ponto") : t("maps.pontos2", "pontos")}</span>
          </div>
        </div> :
        <>
        {/* Resumo inferior (D-PROD-131): cartão único, números grandes e rótulos discretos */}
        {/* D-PROD-213: com permissão de ver lotes, o cartão abre o Resumo do Rebanho. */}
        <div className="mk-mapa-resumo mk-mapa-card" aria-label={t("maps.resumoDoMapa", "Resumo do mapa")}
          {...(mapaGeralPermissions.visualizar_lotes ? {
            role: 'button', tabIndex: 0, title: t("maps.abrirOResumoDoRebanho", "Abrir o resumo do rebanho"), 'data-mk-resumo-rebanho': '',
            onClick: () => setShowResumoRebanho(true),
            onKeyDown: (/** @type {React.KeyboardEvent} */ e) => {if (e.key === 'Enter' || e.key === ' ') {e.preventDefault();setShowResumoRebanho(true);}}
          } : {})}>
          {/* D-PROD-285: uma linha só — "1.319 animais · 250 kg · 12 ocupadas" (milhar pt-BR); D-PROD-642: as áreas
              contadas são as ocupadas pelos lotes do filtro. */}
          <div className="mk-mapa-resumo__item">
            <span className="mk-mapa-resumo__num mk-mapa-resumo__num--verde" data-valor={totalCabecas}>{numeroNaTela(totalCabecas)}</span>
            <span className="mk-mapa-resumo__rot">{t("maps.animais", "animais")}</span>
          </div>
          {pesoMedioGeral > 0 &&
          <div className="mk-mapa-resumo__item" title={t("maps.pesoMedio", "Peso médio")}>
              <span className="mk-mapa-resumo__num">{numeroNaTela(pesoMedioGeral)}<small> kg</small></span>
            </div>
          }
          <div className="mk-mapa-resumo__item">
            <span className="mk-mapa-resumo__num">{numeroNaTela(areasOcupadas)}</span>
            <span className="mk-mapa-resumo__rot">{areasOcupadas === 1 ? t("maps.areaOcupada", "área ocupada") : t("maps.areasOcupadas2", "áreas ocupadas")}</span>
          </div>
          {mapaGeralPermissions.visualizar_lotes &&
          <span className="mk-mapa-resumo__abrir" aria-hidden="true">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round"><path d="m9 6 6 6-6 6" /></svg>
            </span>
          }
        </div>
        </>
        }

        {!mapaGoogle && !mapReady && mapLoadError &&
        <div className="absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 z-10 max-w-md bg-[var(--ds-superficie)] px-6 py-4 rounded-[var(--ds-r-painel)] shadow-[var(--ds-s2)]">
            <div className="font-semibold text-[var(--ds-texto)] text-sm mb-1">{t("maps.mapaIndisponivel", "Mapa indisponível")}</div>
            <p className="text-xs text-[var(--ds-texto-2)]">{mapLoadError}</p>
            <Button data-mk-map-action="" type="button" size="sm" className="mt-2" onClick={retryMapa}>{t("common.tentarNovamente", "Tentar novamente")}</Button>
          </div>
        }

        {!mapaGoogle && !mapReady && !mapLoadError &&
        <div className="absolute top-1/2 left-1/2 transform -translate-x-1/2 -translate-y-1/2 z-10 bg-[var(--ds-superficie)] px-6 py-4 rounded-[var(--ds-r-painel)] shadow-[var(--ds-s2)]">
            <div className="flex items-center gap-3">
              <div className="animate-spin w-6 h-6 border-4 border-[var(--ds-acento)] border-t-transparent rounded-full" />
              <span className="font-semibold text-[var(--ds-texto-2)] text-sm">{t("maps.carregandoMapaSalvo", "Carregando mapa salvo...")}</span>
            </div>
          </div>
        }
      </div>

      {/* ─── Sheet Filtros Avançados ─── */}
      <MapaFiltrosPainel open={showFiltros} onOpenChange={setShowFiltros}>
            <MapaFiltrosAvancados
              showAreas={showAreas} setShowAreas={setShowAreas}
              showPontos={showPontos} setShowPontos={setShowPontos}
              showLinhas={showLinhas} setShowLinhas={setShowLinhas}
              showLotes={showLotes} setShowLotes={setShowLotes}
              showTarefas={showTaskIcons} setShowTarefas={setShowTaskIcons}
              showCochos={showCochos} setShowCochos={setShowCochos}
              showDepositos={showDepositos} setShowDepositos={setShowDepositos}
              showHectaresAreas={showHectaresAreas} setShowHectaresAreas={setShowHectaresAreas}
              showAlertas={showAlertas} setShowAlertas={setShowAlertas}
              showUserLocation={showUserLocation} setShowUserLocation={setShowUserLocation}
              showNomesAreas={showNomesAreas} setShowNomesAreas={setShowNomesAreas}
              filtroCategoria={filtroCategoria} setFiltroCategoria={setFiltroCategoria}
              filtroIdentificador={filtroIdentificador} setFiltroIdentificador={setFiltroIdentificador}
              filtroStatus={filtroStatus} setFiltroStatus={setFiltroStatus}
              filtroSistema={filtroSistema} setFiltroSistema={setFiltroSistema}
              filtroAlertaTipo={filtroAlertaTipo} setFiltroAlertaTipo={setFiltroAlertaTipo}
              filtroSetor={filtroSetor} setFiltroSetor={setFiltroSetor}
              filtroTipoCultura={filtroTipoCultura} setFiltroTipoCultura={setFiltroTipoCultura}
              filtroTipoPastagem={filtroTipoPastagem} setFiltroTipoPastagem={setFiltroTipoPastagem}
              filtroPesoMin={filtroPesoMin} setFiltroPesoMin={setFiltroPesoMin}
              filtroPesoMax={filtroPesoMax} setFiltroPesoMax={setFiltroPesoMax}
              modoColoracao={modoColoracao} setModoColoracao={setModoColoracaoDaAba}
              filtroOcupacao={filtroOcupacao} setFiltroOcupacao={setFiltroOcupacao}
              filtroTipoPonto={filtroTipoPonto} setFiltroTipoPonto={setFiltroTipoPonto}
              tiposPonto={opcoesTipoPonto}
              categorias={categorias}
              identificadores={identificadores}
              tiposPastagem={tiposPastagem}
              setores={setores}
              sistemasProdutivos={sistemasProdutivos}
              filtroTarefaStatus={filtroTarefaStatus} setFiltroTarefaStatus={setFiltroTarefaStatus}
              filtroTarefaPrioridade={filtroTarefaPrioridade} setFiltroTarefaPrioridade={setFiltroTarefaPrioridade}
              filtroTarefaResponsavel={filtroTarefaResponsavel} setFiltroTarefaResponsavel={setFiltroTarefaResponsavel}
              filtroTarefaPrazo={filtroTarefaPrazo} setFiltroTarefaPrazo={setFiltroTarefaPrazo}
              responsaveisTarefa={responsaveisTarefas} minhasTarefas={Boolean(usuarioId)}
              filtroAtividadeGrupo={filtroAtividadeGrupo} setFiltroAtividadeGrupo={setFiltroAtividadeGrupo}
              filtroAtividadeTipo={filtroAtividadeTipo} setFiltroAtividadeTipo={setFiltroAtividadeTipo}
              filtroAtividadeOperador={filtroAtividadeOperador} setFiltroAtividadeOperador={setFiltroAtividadeOperador}
              filtroAtividadeMaquina={filtroAtividadeMaquina} setFiltroAtividadeMaquina={setFiltroAtividadeMaquina}
              filtroAtividadePeriodo={filtroAtividadePeriodo} setFiltroAtividadePeriodo={setFiltroAtividadePeriodo}
              filtroAtividadeSituacao={filtroAtividadeSituacao} setFiltroAtividadeSituacao={setFiltroAtividadeSituacao}
              filtroAtividadeUltima={filtroAtividadeUltima} setFiltroAtividadeUltima={setFiltroAtividadeUltima}
              opcoesAtividade={opcoesFiltroAtividade}
              foco={focoAtivo}
              permissions={permissoesDoPainelFiltros}
              mostrarCores={false} />

      </MapaFiltrosPainel>

      {/* ─── Dialogs ─── */}
      <LancLoteDialogo open={showDetalhesLote} onOpenChange={(open) => {setShowDetalhesLote(open);if (!open) refetchLotes();}} titulo={areaDoDetalhe || t("maps.detalhesDoLote", "Detalhes do Lote")} lotes={setorDoDetalhe ? [{ nome: setorDoDetalhe }] : undefined} largo somenteLeitura popupDesde="tablet">
          {selectedLote && <DetalhesLote lotes={Array.isArray(selectedLote) ? selectedLote : [selectedLote]} posicoesFazenda={lotes} visualizacaoRebanho={visualizacaoRebanho} permissions={mapaGeralPermissions} setorNome={setorDoDetalhe} suplementacao={{ pontos: pontosSuplementacaoDecorados, eventos: eventosSupl, hoje }} onAbrirCocho={handleClickPontoSupl} onClose={() => {setShowDetalhesLote(false);refetchLotes();}} />}
      </LancLoteDialogo>

      {/* D-PROD-430 (3): a movimentação do arrastar e dos dois toques, sozinha */}
      {movimentacaoSozinha &&
      <DetalhesLote key={movimentacaoSozinha.chave} apenasMovimentacao={{ areaDestinoId: movimentacaoSozinha.destinoId }} lotes={movimentacaoSozinha.lotes} permissions={mapaGeralPermissions} onClose={() => {setMovimentacaoSozinha(null);refetchLotes();}} />
      }

      <LancLoteDialogo open={showResumoRebanho && mapaGeralPermissions.visualizar_lotes} onOpenChange={setShowResumoRebanho} titulo={t("maps.resumoDoRebanho", "Resumo do rebanho")} lotes={hoje ? [{ nome: t("maps.posicaoEm", "Posição em {{hoje}}/{{hoje2}}/{{hoje3}}", { hoje: hoje.slice(8, 10), hoje2: hoje.slice(5, 7), hoje3: hoje.slice(0, 4) }) }] : undefined} largo somenteLeitura>
          <PainelResumoRebanho posicoes={lotes} areas={areas} categoriasManejo={categoriasManejo} hoje={hoje} />
      </LancLoteDialogo>

      <LancLoteDialogo open={showDetalhesArea} onOpenChange={setShowDetalhesArea} titulo={selectedArea?.nome || t("maps.detalhesDaArea", "Detalhes da Área")} lotes={setorDaAreaSelecionada ? [{ nome: setorDaAreaSelecionada }] : undefined} largo somenteLeitura popupDesde="tablet">

          {selectedArea && <DetalhesArea area={selectedArea} permissions={mapaGeralPermissions} setorNome={setorDaAreaSelecionada} eventosSuplementacao={eventosSupl} areas={areas} ocupada={ocupadaAreaSelecionada} podeAtividades={podeAtividadesNoMapa && acoesFoco.atividadesNaArea} podeForragem={acoesFoco.forragemNaArea} />}
        </LancLoteDialogo>

      <LancLoteDialogo open={showDetalhesBebedouro} onOpenChange={setShowDetalhesBebedouro} titulo={t("maps.bebedouro", "Bebedouro")} largo somenteLeitura popupDesde="tablet">

          {selectedBebedouro && <DetalhesBebedouro bebedouro={selectedBebedouro} podeLancar={podeLancarBebedouro} podeExcluir={podeExcluirBebedouro} />}
        </LancLoteDialogo>

      {/* D-PROD-726: o ponto comum (porteira, curral, casa…): só leitura, com a área e o setor de onde ele está. */}
      <LancLoteDialogo open={Boolean(pontoComum)} onOpenChange={(open) => {if (!open) setPontoComum(null);}} titulo={t("maps.pontoDeReferencia", "Ponto de referência")} largo somenteLeitura popupDesde="tablet">

          {pontoComum && <DetalhesPontoComum ponto={pontoComum} area={areaDoPontoComum} setorNome={setores.find((s) => s.id === areaDoPontoComum?.setor_id)?.nome || areaDoPontoComum?.setor_nome || ''} imagem={resolverIconePonto(pontoComum, iconesConfig).iconUrl} />}
        </LancLoteDialogo>

      <LancLoteDialogo open={showDetalhesPontoSupl} onOpenChange={(open) => {setShowDetalhesPontoSupl(open);if (!open) {refetchEventosSupl();refetchLotes();refetchPontosSupl();}}} titulo={selectedPontoSupl?.categoria_ponto === 'DEPOSITO' ? t("maps.depositoDeSuplementacao", "Depósito de Suplementação") : t("maps.pontoDeSuplementacao", "Ponto de Suplementação")} largo somenteLeitura popupDesde="tablet">

          {selectedPontoSupl && <DetalhesPontoSuplementacao ponto={selectedPontoSupl} permissions={mapaGeralPermissions} subtitulo={localDoPontoSupl} subtituloDoPonto={localDoPonto} onClose={() => {setShowDetalhesPontoSupl(false);refetchEventosSupl();refetchLotes();refetchPontosSupl();}} />}
        </LancLoteDialogo>

      {/* D-PROD-321: a lista de tarefas no estilo dos detalhes do lote (resumo em cartões), no lugar da grade.
          D-PROD-325: lista, detalhes e formulário numa janela só — tocar numa tarefa troca o conteúdo (‹ volta para
          a lista), em vez de abrir outra janela por cima com a lista aparecendo atrás. */}
      <LancLoteDialogo open={showTarefas || showDetalhesTarefa}
        onOpenChange={(open) => {
          if (open) return;
          setShowTarefas(false);
          setShowDetalhesTarefa(false);
          setTarefasContext({});
          if (podeUsarTarefasMapa) refetchTarefas();
        }}
        titulo={formularioTarefa && telaTarefa === 'lista' ? formularioTarefa.tarefa ? t("maps.editarTarefa", "Editar tarefa") : t("maps.novaTarefa", "Nova tarefa") : telaTarefa === 'detalhes' ? t("maps.detalhesDaTarefa", "Detalhes da tarefa") : t("maps.tarefas", "Tarefas")}
        lotes={telaTarefa === 'lista' && localDasTarefas ? [{ nome: localDasTarefas }] : []}
        largo somenteLeitura={!(formularioTarefa && telaTarefa === 'lista')} popupDesde="tablet">
          {telaTarefa === 'detalhes' ?
          selectedTarefa && <DetalhesTarefaMapa key={selectedTarefa.id} tarefa={selectedTarefa} hoje={hoje} fuso={fusoFazenda} anim={animTelaTarefa}
            onVoltar={showTarefas ? () => {setAnimTelaTarefa('voltar');setShowDetalhesTarefa(false);if (podeUsarTarefasMapa) refetchTarefas();} : null}
            onExcluida={() => {setAnimTelaTarefa('voltar');setShowDetalhesTarefa(false);setSelectedTarefa(null);if (podeUsarTarefasMapa) refetchTarefas();}} onRequestSelectLocation={handleRequestSelectTaskLocation} onSaved={(updated) => {if (updated) setSelectedTarefa(updated);if (podeUsarTarefasMapa) refetchTarefas();}} /> :
          <TarefasMapaPanel hoje={hoje} fuso={fusoFazenda} anim={animTelaTarefa} idsDoMapa={idsDasTarefasDoMapa} onAbrirTarefa={abrirTarefaDaLista} onNovaTarefa={novaTarefaAqui}
            formulario={formularioTarefa} onFormularioChange={setFormularioTarefa}
            areaId={tarefasContext.areaId} areaNome={tarefasContext.areaNome} loteId={tarefasContext.loteId} loteNome={tarefasContext.loteNome} pontoSuplId={tarefasContext.pontoSuplId} initialCoordinates={tarefasContext.initialCoordinates} initialDraft={tarefasContext.initialDraft} onRequestSelectLocation={handleRequestSelectTaskLocation} onClose={() => {setShowTarefas(false);setShowDetalhesTarefa(false);setTarefasContext({});if (podeUsarTarefasMapa) refetchTarefas();}} />
          }
      </LancLoteDialogo>

      {/* D-PROD-561: as janelas da aba Atividades (lista, nova atividade e o pasto tocado). */}
      {atividadesJaAbriramRef.current ? <JanelasDasAtividades aberto={janelaAtividades} onFechar={() => setJanelaAtividades(null)} filtro={filtroDaListaAtividades} /> : null}

      <LancLoteDialogo open={showInsights} onOpenChange={setShowInsights} titulo={t("maps.resumoDoMapa", "Resumo do mapa")} largo somenteLeitura>

          <MapaInsights lotes={lotesFiltrados} areas={areasFiltradas} eventosSupl={eventosSupl} pontosSuplementacao={pontosSuplementacaoDecorados} pontosReferencia={pontos} capacidades={capacidadesDosPastos} />
        </LancLoteDialogo>
    </div>);

}

function ptInPoly(latLng, paths) {
  let inside = false;
  const lat = typeof latLng.lat === 'function' ? latLng.lat() : latLng.lat;
  const lng = typeof latLng.lng === 'function' ? latLng.lng() : latLng.lng;
  for (let i = 0, j = paths.length - 1; i < paths.length; j = i++) {
    const xi = paths[i].lat,yi = paths[i].lng,xj = paths[j].lat,yj = paths[j].lng;
    if (yi > lng !== yj > lng && lat < (xj - xi) * (lng - yi) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
