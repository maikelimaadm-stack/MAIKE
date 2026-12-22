/*
 * GUIA DE EDIÇÃO — OPÇÕES DO MAPA: filtros e camadasDoMapa. Preferências salvas ficam em mapaGeralFiltrosStorage.js.
 * Índice completo: docs/design/GUIA-MAPA-E-ICONES.md
 */
import React from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { FilterX } from "lucide-react";
import MapaFiltroSelecao from "./MapaFiltroSelecao";
import Chave from "@/components/ui/chave";
import { listaComChaveDisponivel, useListaDoSistema } from "@/lib/nativo/listaDoSistema";
import { filtroSemRestricao } from "@/lib/mapaFiltroSelecao";
import { MapaFiltrosHeaderRightCtx, MapaFiltrosLimparCtx } from "./MapaFiltrosPainel";
import { MARCA_OLHO, legendaForragem } from "@/domain/pastagem/farolForragem";
import { painelDoFoco } from "@/lib/mapaFoco";
import { PRIORIDADES_TAREFA } from "@/lib/tarefas/prioridade";
import { OPCOES_PERIODO, OPCOES_SITUACAO, OPCOES_ULTIMA } from "@/domain/atividades/filtrosAtividadesMapa";
import { useCelular } from "@/components/common/MobileSheet";
import { B1Linha, B1LinhaEscolha, B1LinhaTexto, B1LinhasGrupo } from "@/components/cadastro/base1/B1Linhas";
import { B1Conteudo } from "@/components/cadastro/base1/B1Linha";
import B1ChaveRow from "@/components/cadastro/base1/B1ChaveRow";
import { MINHAS_TAREFAS } from "@/domain/mapa/mapaGeralDerivados";
import { t, tn } from "@/lib/i18n";
import { mostrarGravado, mostrarListaGravada } from "@/lib/i18n/gravados";

// Cores por tipo de cultura
export const CORES_TIPO_CULTURA = {
  'Pastagem': '#22c55e',
  'Agricultura': '#eab308',
  'Reserva': '#0ea5e9',
  'APP': '#06b6d4',
  'Infraestrutura': '#94a3b8'
};

// Cores por aproveitamento
export const CORES_APROVEITAMENTO = {
  'Alta': '#22c55e',
  'Média': '#f59e0b',
  'Baixa': '#ef4444'
};

// Cores por status de ocupação
export const CORES_OCUPACAO = {
  'Disponível': '#94a3b8',
  'Médio': '#f59e0b',
  'Alto': '#ef4444',
  'Sobrepastoreado': '#991b1b'
};

// Cores por faixa de UA/ha (baseado em dados Embrapa/Scot Consultoria)
export const CORES_UA_HA = {
  'Sem gado': '#d1d5db',
  'Sublotação (< 0,8 UA/ha)': '#86efac',
  'Moderada (0,8 - 1,2 UA/ha)': '#22c55e',
  'Ideal (1,2 - 1,8 UA/ha)': '#3b82f6',
  'Alta (1,8 - 2,4 UA/ha)': '#f59e0b',
  'Superlotação (> 2,4 UA/ha)': '#ef4444'
};

// Cores por situação do pasto (Ocupado vs Vazio)
export const CORES_SITUACAO_PASTO = {
  'Vazio - Sem histórico': '#d1d5db',
  'Vazio - Em descanso': '#86efac',
  'Ocupado - Normal': '#3b82f6',
  'Ocupado - Atenção (> 45d)': '#f59e0b',
  'Ocupado - Crítico (> 90d)': '#ef4444'
};

/** As chaves das cores acima (o valor gravado ou a faixa calculada) no idioma da tela. */
const ROTULO_DA_COR = Object.freeze(/** @type {Record<string, string>} */ ({
  get "Pastagem"() { return t("maps.pastagem", "Pastagem"); },
  get "Agricultura"() { return t("maps.agricultura", "Agricultura"); },
  get "Reserva"() { return t("maps.reservaDeArea", "Reserva"); },
  get "Infraestrutura"() { return t("maps.infraestrutura", "Infraestrutura"); },
  get "Alta"() { return t("maps.altaAproveitamento", "Alta"); },
  get "Média"() { return t("maps.mediaAproveitamento", "Média"); },
  get "Baixa"() { return t("maps.baixaAproveitamento", "Baixa"); },
  get "Disponível"() { return t("inventory.disponivel2", "Disponível"); },
  get "Médio"() { return t("maps.medioOcupacao", "Médio"); },
  get "Alto"() { return t("maps.altoOcupacao", "Alto"); },
  get "Sobrepastoreado"() { return t("maps.sobrepastoreado", "Sobrepastoreado"); },
  get "Sem gado"() { return t("maps.semGado", "Sem gado"); },
  get "Sublotação (< 0,8 UA/ha)"() { return t("maps.sublotacao08UaHa", "Sublotação (< 0,8 UA/ha)"); },
  get "Moderada (0,8 - 1,2 UA/ha)"() { return t("maps.moderada0812UaHa", "Moderada (0,8 - 1,2 UA/ha)"); },
  get "Ideal (1,2 - 1,8 UA/ha)"() { return t("maps.ideal1218UaHa", "Ideal (1,2 - 1,8 UA/ha)"); },
  get "Alta (1,8 - 2,4 UA/ha)"() { return t("maps.alta1824UaHa", "Alta (1,8 - 2,4 UA/ha)"); },
  get "Superlotação (> 2,4 UA/ha)"() { return t("maps.superlotacao24UaHa", "Superlotação (> 2,4 UA/ha)"); },
  get "Vazio - Sem histórico"() { return t("maps.vazioSemHistorico", "Vazio - Sem histórico"); },
  get "Vazio - Em descanso"() { return t("maps.vazioEmDescanso", "Vazio - Em descanso"); },
  get "Ocupado - Normal"() { return t("maps.ocupadoNormal", "Ocupado - Normal"); },
  get "Ocupado - Atenção (> 45d)"() { return t("maps.ocupadoAtencao45d", "Ocupado - Atenção (> 45d)"); },
  get "Ocupado - Crítico (> 90d)"() { return t("maps.ocupadoCritico90d", "Ocupado - Crítico (> 90d)"); },
}));
/** Chave sem rótulo (ex.: APP) aparece como é. @param {string} chave */
export const rotuloDaCor = (chave) => ROTULO_DA_COR[chave] ?? chave;

// Cores por categoria de gado
export const CORES_CATEGORIA_GADO = [
'#8b5cf6', '#ec4899', '#f97316', '#14b8a6', '#6366f1',
'#d946ef', '#0ea5e9', '#84cc16', '#f43f5e', '#a855f7'];

export const MODOS_COLORACAO = [
{ id: 'padrao', get label() { return t("maps.corDaArea", "Cor da área"); } },
{ id: 'tipo_cultura', get label() { return t("maps.usoDaArea", "Uso da área"); } },
{ id: 'aproveitamento', get label() { return t("maps.aproveitamento", "Aproveitamento"); } },
{ id: 'ocupacao', get label() { return t("maps.ocupacao", "Ocupação"); } },
{ id: 'categoria_gado', get label() { return t("maps.categoriaDeManejo", "Categoria de manejo"); } },
{ id: 'tipo_pastagem', get label() { return t("maps.tipoDePastagem", "Tipo de pastagem"); } },
{ id: 'ua_ha', get label() { return t("maps.uaPorHectare", "UA por hectare"); } },
{ id: 'situacao_pasto', get label() { return t("maps.situacaoDoPasto", "Situação do pasto"); } },
// D-PROD-221: farol de forragem (última medição do pasto, 15 dias).
{ id: 'forragem', get label() { return t("maps.forragem", "Forragem"); } }];

/**
 * Camadas que o usuário pode ligar/desligar, conforme as permissões.
 * Usado pelo painel Visualização do Mapa Geral e pelos filtros avançados.
 */
export function camadasDoMapa({
  showAreas, setShowAreas, showPontos, setShowPontos, showLinhas, setShowLinhas, showLotes, setShowLotes,
  showTarefas, setShowTarefas, showCochos, setShowCochos, showDepositos, setShowDepositos, showAlertas, setShowAlertas,
  showUserLocation, setShowUserLocation, showNomesAreas, setShowNomesAreas, showHectaresAreas, setShowHectaresAreas,
  permissions = null
}) {
  return [

  permissions?.visualizar_areas !== false && { id: 'areas', label: t("maps.areas", "Áreas"), checked: showAreas, onChange: () => setShowAreas((v) => !v) },
  permissions?.visualizar_nomes_areas !== false && permissions?.visualizar_areas !== false && { id: 'nomes', label: t("maps.nomesDasAreas", "Nomes das áreas"), checked: showNomesAreas, onChange: () => setShowNomesAreas((v) => !v) },
  permissions?.visualizar_areas !== false && { id: 'hectares', label: t("maps.hectares", "Hectares"), checked: showHectaresAreas, onChange: () => setShowHectaresAreas((v) => !v) },
  permissions?.visualizar_pontos_referencia !== false && { id: 'pontos', label: t("maps.pontosDeReferencia", "Pontos de referência"), checked: showPontos, onChange: () => setShowPontos((v) => !v) },
  permissions?.visualizar_tarefas !== false && { id: 'tarefas', label: t("maps.tarefas", "Tarefas"), checked: showTarefas, onChange: () => setShowTarefas((v) => !v) },
  permissions?.visualizar_lotes !== false && { id: 'lotes', label: t("maps.lotes", "Lotes"), checked: showLotes, onChange: () => setShowLotes((v) => !v) },
  permissions?.visualizar_linhas !== false && { id: 'linhas', label: t("maps.linhasCercasRios", "Linhas (cercas, rios)"), checked: showLinhas, onChange: () => setShowLinhas((v) => !v) },
  permissions?.visualizar_cochos_suplementacao !== false && { id: 'cochos', label: t("maps.cochos", "Cochos"), checked: showCochos, onChange: () => setShowCochos((v) => !v) },
  permissions?.visualizar_cochos_suplementacao !== false && { id: 'depositos', label: t("maps.depositos", "Depósitos"), checked: showDepositos, onChange: () => setShowDepositos((v) => !v) },
  permissions?.visualizar_alertas !== false && { id: 'alertas', label: t("maps.alertas", "Alertas"), checked: showAlertas, onChange: () => setShowAlertas((v) => !v) },
  permissions?.visualizar_localizacao !== false && { id: 'localizacao', label: t("maps.minhaLocalizacao", "Minha localização"), checked: showUserLocation, onChange: () => setShowUserLocation((v) => !v) }].
  filter(Boolean);
}

export default function MapaFiltrosAvancados({
  // Visibilidade
  showAreas, setShowAreas,
  showPontos, setShowPontos,
  showLinhas, setShowLinhas,
  showLotes, setShowLotes,
  showTarefas, setShowTarefas,
  showCochos, setShowCochos,
  showDepositos, setShowDepositos,
  showAlertas, setShowAlertas,
  showUserLocation, setShowUserLocation,
  showNomesAreas, setShowNomesAreas,
  showHectaresAreas, setShowHectaresAreas,
  // Filtros de lotes
  filtroCategoria, setFiltroCategoria,
  filtroIdentificador, setFiltroIdentificador,
  filtroStatus, setFiltroStatus,
  filtroSistema, setFiltroSistema,
  filtroAlertaTipo, setFiltroAlertaTipo,
  filtroPesoMin, setFiltroPesoMin,
  filtroPesoMax, setFiltroPesoMax,
  // Filtros de área
  filtroSetor, setFiltroSetor,
  filtroTipoCultura, setFiltroTipoCultura,
  filtroTipoPastagem, setFiltroTipoPastagem,
  // Coloração
  modoColoracao, setModoColoracao,
  // Dados para opções
  categorias = [],
  identificadores = [],
  tiposPastagem = [],
  setores = [],
  sistemasProdutivos = [],
  permissions = null,
  mostrarCores = true,
  // D-PROD-326: a aba do mapa (Lotes · Pontos · Tarefas). Com ela, o painel mostra só as camadas e os filtros
  // da aba; sem ela, tudo (como antes).
  foco = null,
  filtroTarefaStatus = 'todos', setFiltroTarefaStatus = undefined,
  filtroTarefaPrioridade = 'todas', setFiltroTarefaPrioridade = undefined,
  filtroTarefaResponsavel = 'todos', setFiltroTarefaResponsavel = undefined,
  filtroTarefaPrazo = 'todos', setFiltroTarefaPrazo = undefined,
  responsaveisTarefa = [],
  // D-PROD-726: a opção "Minhas tarefas" do responsável (só quando a conta de quem usa é conhecida).
  minhasTarefas = false,
  // D-PROD-642: "Ocupada / Livre" (aba Áreas) e o tipo de ponto (aba Pontos).
  filtroOcupacao = 'todas', setFiltroOcupacao = undefined,
  filtroTipoPonto = 'todos', setFiltroTipoPonto = undefined,
  tiposPonto = [],
  // D-PROD-646 (C3): os filtros da aba Atividades e as opções deles (do que a aba já leu).
  filtroAtividadeGrupo = 'todos', setFiltroAtividadeGrupo = undefined,
  filtroAtividadeTipo = 'todos', setFiltroAtividadeTipo = undefined,
  filtroAtividadeOperador = 'todos', setFiltroAtividadeOperador = undefined,
  filtroAtividadeMaquina = 'todas', setFiltroAtividadeMaquina = undefined,
  filtroAtividadePeriodo = 'todos', setFiltroAtividadePeriodo = undefined,
  filtroAtividadeSituacao = 'todas', setFiltroAtividadeSituacao = undefined,
  filtroAtividadeUltima = 'todas', setFiltroAtividadeUltima = undefined,
  opcoesAtividade = { grupos: [], tipos: [], operadores: [], maquinas: [] },
}) {
  const celular = useCelular();
  const painel = foco ? painelDoFoco(foco) : null;
  const mostraFiltrosDeArea = permissions?.visualizar_areas !== false && (!painel || painel.filtrosDeArea === 'todos');
  const mostraFiltrosDeLote = permissions?.visualizar_lotes !== false && (!painel || painel.filtrosDeLote);
  const mostraFiltrosDeTarefa = Boolean(painel?.filtrosDeTarefa);
  const mostraFiltrosDePonto = Boolean(painel?.filtrosDePonto);
  const mostraFiltrosDeAtividade = Boolean(painel?.filtrosDeAtividade);
  // D-PROD-642: o Setor é o filtro geral — aparece em TODAS as abas (antes valia escondido na aba Atividades).
  const mostraSetor = permissions?.visualizar_areas !== false;

  // D-PROD-132: "mostrar ou não" (camadas) fica nos Filtros; o "Colorir áreas
  // por" (cores) vai para o painel Visualização quando `mostrarCores` é false.
  const todasAsCamadas = camadasDoMapa({ showAreas, setShowAreas, showPontos, setShowPontos, showLinhas, setShowLinhas, showLotes, setShowLotes, showTarefas, setShowTarefas, showCochos, setShowCochos, showDepositos, setShowDepositos, showAlertas, setShowAlertas, showUserLocation, setShowUserLocation, showNomesAreas, setShowNomesAreas, showHectaresAreas, setShowHectaresAreas, permissions });
  const availableLayers = painel ? todasAsCamadas.filter((item) => /** @type {readonly string[]} */ (painel.camadas).includes(item.id)) : todasAsCamadas;

  // D-PROD-564 (padrão do sistema): no app do iPhone que desenha a chave do sistema, "Camadas do mapa" abre a lista
  // do sistema com as mesmas camadas, cada uma com a chave liga/desliga do sistema; cada troca liga ou desliga a
  // camada na hora. No site, no Android, num app sem a chave e se o sistema não abrir: as chaves da página.
  const [camadasAbertas, setCamadasAbertas] = React.useState(false);
  const camadasNoSistema = availableLayers.length > 0 && listaComChaveDisponivel();
  const camadasNaLista = useListaDoSistema({
    aberta: camadasAbertas && camadasNoSistema,
    titulo: t("maps.camadasDoMapa", "Camadas do mapa"),
    opcoes: availableLayers.map((item) => ({ id: item.id, rotulo: item.label, tipo: "chave", ligado: Boolean(item.checked) })),
    aoChavear: (id, ligado) => {
      const camada = availableLayers.find((item) => item.id === id);
      if (camada && Boolean(camada.checked) !== ligado) camada.onChange();
    },
    aoFechar: () => setCamadasAbertas(false),
  });
  // O sistema recusou a lista: as chaves da página aparecem no lugar.
  const chavesDaPagina = !camadasNoSistema || (camadasAbertas && !camadasNaLista);
  const ligadas = availableLayers.filter((item) => item.checked).length;

  // O "limpar" e o aviso de filtro ligado olham só os filtros que a aba mostra.
  const filtroDeAreaLigado = !filtroSemRestricao(filtroTipoCultura) || !filtroSemRestricao(filtroTipoPastagem) || !filtroSemRestricao(filtroOcupacao);
  const filtroDeLoteLigado =
    !filtroSemRestricao(filtroCategoria) ||
    !filtroSemRestricao(filtroSistema) ||
    !filtroSemRestricao(filtroIdentificador) ||
    !filtroSemRestricao(filtroStatus) ||
    !filtroSemRestricao(filtroAlertaTipo) ||
    filtroPesoMin != null ||
    filtroPesoMax != null;
  const filtroDeTarefaLigado =
    !filtroSemRestricao(filtroTarefaStatus) ||
    !filtroSemRestricao(filtroTarefaPrioridade) ||
    !filtroSemRestricao(filtroTarefaResponsavel) ||
    !filtroSemRestricao(filtroTarefaPrazo);
  const filtroDeAtividadeLigado =
    !filtroSemRestricao(filtroAtividadeGrupo) ||
    !filtroSemRestricao(filtroAtividadeTipo) ||
    !filtroSemRestricao(filtroAtividadeOperador) ||
    !filtroSemRestricao(filtroAtividadeMaquina) ||
    !filtroSemRestricao(filtroAtividadePeriodo) ||
    !filtroSemRestricao(filtroAtividadeSituacao) ||
    !filtroSemRestricao(filtroAtividadeUltima);
  const temFiltroAtivo =
    (mostraFiltrosDeAtividade && filtroDeAtividadeLigado) ||
    (mostraSetor && !filtroSemRestricao(filtroSetor)) ||
    (mostraFiltrosDeArea && filtroDeAreaLigado) ||
    (mostraFiltrosDeLote && filtroDeLoteLigado) ||
    (mostraFiltrosDeTarefa && filtroDeTarefaLigado) ||
    (mostraFiltrosDePonto && !filtroSemRestricao(filtroTipoPonto));

  const limparFiltros = React.useCallback(() => {
    if (mostraSetor) setFiltroSetor("todos");
    if (mostraFiltrosDeArea) {
      setFiltroTipoCultura("todas");
      setFiltroTipoPastagem("todas");
      setFiltroOcupacao?.("todas");
    }
    if (mostraFiltrosDePonto) setFiltroTipoPonto?.("todos");
    if (mostraFiltrosDeLote) {
      setFiltroCategoria("todas");
      setFiltroSistema("todos");
      setFiltroIdentificador("todos");
      setFiltroStatus("todos");
      setFiltroAlertaTipo("todos");
      setFiltroPesoMin(null);
      setFiltroPesoMax(null);
    }
    if (mostraFiltrosDeAtividade) {
      setFiltroAtividadeGrupo?.("todos");
      setFiltroAtividadeTipo?.("todos");
      setFiltroAtividadeOperador?.("todos");
      setFiltroAtividadeMaquina?.("todas");
      setFiltroAtividadePeriodo?.("todos");
      setFiltroAtividadeSituacao?.("todas");
      setFiltroAtividadeUltima?.("todas");
    }
    if (mostraFiltrosDeTarefa) {
      setFiltroTarefaStatus?.("todos");
      setFiltroTarefaPrioridade?.("todas");
      setFiltroTarefaResponsavel?.("todos");
      setFiltroTarefaPrazo?.("todos");
    }
  }, [
    mostraFiltrosDeArea, mostraSetor, mostraFiltrosDeLote, mostraFiltrosDeTarefa, mostraFiltrosDePonto, mostraFiltrosDeAtividade,
    setFiltroAtividadeGrupo, setFiltroAtividadeTipo, setFiltroAtividadeOperador, setFiltroAtividadeMaquina,
    setFiltroAtividadePeriodo, setFiltroAtividadeSituacao, setFiltroAtividadeUltima,
    setFiltroSetor, setFiltroTipoCultura, setFiltroTipoPastagem, setFiltroOcupacao, setFiltroTipoPonto, setFiltroCategoria,
    setFiltroSistema, setFiltroIdentificador, setFiltroStatus, setFiltroAlertaTipo,
    setFiltroPesoMin, setFiltroPesoMax,
    setFiltroTarefaStatus, setFiltroTarefaPrioridade, setFiltroTarefaResponsavel, setFiltroTarefaPrazo,
  ]);

  // Cabeçalho: ✕ à esquerda, limpar (só ícone) à direita — espelho do fechar.
  const setAcaoDireita = React.useContext(MapaFiltrosHeaderRightCtx);
  React.useLayoutEffect(() => {
    setAcaoDireita(
      <button
        type="button"
        className="mk-map-panel-close"
        aria-label={t("common.limparFiltros", "Limpar filtros")}
        title={t("common.limparFiltros", "Limpar filtros")}
        disabled={!temFiltroAtivo}
        onClick={limparFiltros}
      >
        <FilterX size={16} aria-hidden strokeWidth={2.25} />
      </button>,
    );
    return () => setAcaoDireita(null);
  }, [setAcaoDireita, temFiltroAtivo, limparFiltros]);
  // Celular (D-PROD-495): a folha escreve "Limpar" no cabeçalho, com a mesma ação.
  const setLimpar = React.useContext(MapaFiltrosLimparCtx);
  React.useLayoutEffect(() => {
    setLimpar({ ativo: temFiltroAtivo, limpar: limparFiltros });
    return () => setLimpar(null);
  }, [setLimpar, temFiltroAtivo, limparFiltros]);

  // Os filtros de cada grupo (a mesma lista no computador e no celular; muda só o desenho).
  const opcoesDoSetor = [{ value: "todos", label: t("common.todos", "Todos") }, ...setores.map((setor) => ({ value: setor.id, label: setor.nome }))];
  const campoDoSetor = { rotulo: t("maps.setor", "Setor"), valor: filtroSetor, mudar: setFiltroSetor, opcoes: opcoesDoSetor };
  /** @type {Array<{ id: string, titulo: string, atributos?: Record<string, string>, campos: Array<{ rotulo: string, valor: any, mudar: (v: any) => void, opcoes: Array<{ value: string, label: string }> }>, pesos?: boolean }>} */
  const gruposDeFiltro = [
    mostraFiltrosDeTarefa && {
      id: "tarefas",
      titulo: t("maps.filtrosDeTarefas", "Filtros de tarefas"),
      atributos: { "data-mk-filtros-tarefas": "" },
      campos: [
        { rotulo: t("common.situacao", "Situação"), valor: filtroTarefaStatus, mudar: (v) => setFiltroTarefaStatus?.(v), opcoes: [{ value: "todos", label: t("maps.todas", "Todas") }, { value: "Pendente", label: t("common.pendente", "Pendente") }, { value: "Em Andamento", label: t("maps.emAndamento", "Em andamento") }] },
        { rotulo: t("maps.prioridade", "Prioridade"), valor: filtroTarefaPrioridade, mudar: (v) => setFiltroTarefaPrioridade?.(v), opcoes: [{ value: "todas", label: t("maps.todas", "Todas") }, ...PRIORIDADES_TAREFA.map((p) => ({ value: p, label: mostrarGravado(p, "prioridade") }))] },
        { rotulo: t("maps.responsavel", "Responsável"), valor: filtroTarefaResponsavel, mudar: (v) => setFiltroTarefaResponsavel?.(v), opcoes: [{ value: "todos", label: t("common.todos", "Todos") }, ...(minhasTarefas ? [{ value: MINHAS_TAREFAS, label: t("activities.minhasTarefas", "Minhas tarefas") }] : []), ...responsaveisTarefa.map((r) => ({ value: r.valor, label: r.rotulo }))] },
        { rotulo: t("maps.prazo", "Prazo"), valor: filtroTarefaPrazo, mudar: (v) => setFiltroTarefaPrazo?.(v), opcoes: [{ value: "todos", label: t("common.todos", "Todos") }, { value: "hoje", label: t("maps.vencemHoje", "Vencem hoje") }, { value: "atrasadas", label: t("activities.atrasadas", "Atrasadas") }] },
      ],
    },
    (mostraFiltrosDeArea || mostraSetor) && {
      id: "areas",
      titulo: t("maps.filtrosDeAreas", "Filtros de áreas"),
      campos: [
        ...(mostraSetor ? [campoDoSetor] : []),
        ...(mostraFiltrosDeArea ? [
          { rotulo: t("maps.usoDaArea", "Uso da área"), valor: filtroTipoCultura, mudar: setFiltroTipoCultura, opcoes: [{ value: "todas", label: t("maps.todas", "Todas") }, ...["Pastagem", "Agricultura", "Reserva", "APP", "Infraestrutura"].map((v) => ({ value: v, label: rotuloDaCor(v) }))] },
          { rotulo: t("maps.tipoDePastagem", "Tipo de pastagem"), valor: filtroTipoPastagem, mudar: setFiltroTipoPastagem, opcoes: [{ value: "todas", label: t("maps.todas", "Todas") }, ...tiposPastagem.map((tp) => ({ value: tp, label: tp }))] },
          ...(painel ? [{ rotulo: t("maps.ocupacao", "Ocupação"), valor: filtroOcupacao, mudar: (v) => setFiltroOcupacao?.(v), opcoes: [{ value: "todas", label: t("maps.todas", "Todas") }, { value: "ocupada", label: t("maps.ocupada", "Ocupada") }, { value: "livre", label: t("maps.livre", "Livre") }] }] : []),
        ] : []),
      ],
    },
    // D-PROD-646 (visual): o grupo da aba Atividades na ordem de quem procura no campo — a situação e há quanto tempo,
    // o período, depois o que foi feito (grupo e tipo) e quem fez (operador e máquina). O mesmo desenho dos outros grupos.
    mostraFiltrosDeAtividade && {
      id: "atividades",
      titulo: t("maps.filtrosDeAtividades", "Filtros de atividades"),
      atributos: { "data-mk-filtros-atividades": "" },
      campos: [
        { rotulo: t("common.situacao", "Situação"), valor: filtroAtividadeSituacao, mudar: (v) => setFiltroAtividadeSituacao?.(v), opcoes: [{ value: "todas", label: t("maps.todas", "Todas") }, ...OPCOES_SITUACAO] },
        { rotulo: t("maps.ultimaAtividade", "Última atividade"), valor: filtroAtividadeUltima, mudar: (v) => setFiltroAtividadeUltima?.(v), opcoes: [{ value: "todas", label: t("maps.todas", "Todas") }, ...OPCOES_ULTIMA] },
        { rotulo: t("maps.periodo", "Período"), valor: filtroAtividadePeriodo, mudar: (v) => setFiltroAtividadePeriodo?.(v), opcoes: [{ value: "todos", label: t("maps.todoOPeriodo", "Todo o período") }, ...OPCOES_PERIODO] },
        { rotulo: t("maps.grupoDeAtividade", "Grupo de atividade"), valor: filtroAtividadeGrupo, mudar: (v) => setFiltroAtividadeGrupo?.(v), opcoes: [{ value: "todos", label: t("common.todos", "Todos") }, ...opcoesAtividade.grupos] },
        { rotulo: t("maps.tipoDeAtividade", "Tipo de atividade"), valor: filtroAtividadeTipo, mudar: (v) => setFiltroAtividadeTipo?.(v), opcoes: [{ value: "todos", label: t("common.todos", "Todos") }, ...opcoesAtividade.tipos] },
        { rotulo: t("maps.operador", "Operador"), valor: filtroAtividadeOperador, mudar: (v) => setFiltroAtividadeOperador?.(v), opcoes: [{ value: "todos", label: t("common.todos", "Todos") }, ...opcoesAtividade.operadores] },
        { rotulo: t("maps.maquina", "Máquina"), valor: filtroAtividadeMaquina, mudar: (v) => setFiltroAtividadeMaquina?.(v), opcoes: [{ value: "todas", label: t("maps.todas", "Todas") }, ...opcoesAtividade.maquinas] },
      ],
    },
    mostraFiltrosDePonto && {
      id: "pontos",
      titulo: t("maps.filtrosDePontos", "Filtros de pontos"),
      atributos: { "data-mk-filtros-pontos": "" },
      campos: [
        { rotulo: t("maps.tipoDePonto", "Tipo de ponto"), valor: filtroTipoPonto, mudar: (v) => setFiltroTipoPonto?.(v), opcoes: [{ value: "todos", label: t("common.todos", "Todos") }, ...tiposPonto] },
      ],
    },
    mostraFiltrosDeLote && {
      id: "lotes",
      titulo: t("maps.filtrosDeLotes", "Filtros de lotes"),
      pesos: true,
      campos: [
        { rotulo: t("maps.categoriaDeManejo", "Categoria de manejo"), valor: filtroCategoria, mudar: setFiltroCategoria, opcoes: [{ value: "todas", label: t("maps.todas", "Todas") }, ...categorias.map((cat) => ({ value: cat, label: mostrarGravado(cat, "categoria") }))] },
        { rotulo: t("maps.sistemaProdutivo", "Sistema produtivo"), valor: filtroSistema, mudar: setFiltroSistema, opcoes: [{ value: "todos", label: t("common.todos", "Todos") }, ...sistemasProdutivos.map((sp) => ({ value: sp, label: mostrarListaGravada(sp) }))] },
        { rotulo: t("maps.identificadorDoLote", "Identificador do lote"), valor: filtroIdentificador, mudar: setFiltroIdentificador, opcoes: [{ value: "todos", label: t("common.todos", "Todos") }, ...identificadores.map((i) => ({ value: i, label: i }))] },
        { rotulo: t("maps.alertas", "Alertas"), valor: filtroStatus, mudar: setFiltroStatus, opcoes: [{ value: "todos", label: t("common.todos", "Todos") }, { value: "com_alerta", label: t("maps.comAlerta", "Com alerta") }, { value: "sem_alerta", label: t("maps.semAlerta", "Sem alerta") }] },
        { rotulo: t("maps.tipoDeAlerta", "Tipo de alerta"), valor: filtroAlertaTipo, mudar: setFiltroAlertaTipo, opcoes: [{ value: "todos", label: t("common.todos", "Todos") }, { value: "suplementacao_pendente", label: t("maps.suplementacao", "Suplementação") }, { value: "cocho_sem_produto", label: t("maps.cochoSemProduto", "Cocho sem produto") }, { value: "deposito_estoque_minimo", label: t("maps.estoqueMinimo", "Estoque mínimo") }] },
      ],
    },
  ].filter(Boolean);
  const pesos = [
    { rotulo: t("maps.pesoMinimoKg", "Peso mínimo (kg)"), valor: filtroPesoMin, mudar: setFiltroPesoMin, exemplo: "Ex: 200" },
    { rotulo: t("maps.pesoMaximoKg", "Peso máximo (kg)"), valor: filtroPesoMax, mudar: setFiltroPesoMax, exemplo: "Ex: 500" },
  ];
  /** O campo de filtro de marcar vários (o mesmo valor nos dois desenhos). */
  const selecao = (/** @type {{ rotulo: string, valor: any, mudar: (v: any) => void, opcoes: Array<{ value: string, label: string }> }} */ c) => (
    <MapaFiltroSelecao value={c.valor} onChange={(e) => c.mudar(e.target.value)} aria-label={c.rotulo}>
      {c.opcoes.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </MapaFiltroSelecao>
  );
  const legendaDoModo = modoColoracao !== 'padrao' ? <LegendaDoModo modoColoracao={modoColoracao} /> : null;

  // MODELO BASE1 DO CELULAR (D-PROD-593): os grupos são cartões do modelo (título em cima), cada camada é uma linha
  // com a chave, "Colorir áreas por" é a linha de escolha e cada filtro é a linha com o "marcar vários" do modelo.
  // Computador e tablet: o painel de sempre, abaixo.
  if (celular) {
    return (
      <div className="mk-map-filters-b1" data-testid="mapa-filtros-modelo">
        {availableLayers.length > 0 ? (
          <B1LinhasGrupo titulo={t("maps.camadasDoMapa", "Camadas do mapa")} role="group" aria-label={t("maps.camadasDoMapa", "Camadas do mapa")}>
            {chavesDaPagina ? (
              availableLayers.map((item) => (
                <B1ChaveRow key={item.id} label={item.label} checked={Boolean(item.checked)} onChange={() => item.onChange()} controlId={`mapa-camada-${item.id}`} />
              ))
            ) : (
              // D-PROD-564: no app do iPhone, as camadas abrem na lista do sistema com as chaves do sistema (R16).
              <B1Linha
                rotulo={t("maps.camadas", "Camadas")}
                valor={t("maps.ligadasDeTotal", "{{ligadas}} de {{total}}", { ligadas, total: availableLayers.length })}
                cinza
                seta="abrir"
                aoTocar={() => setCamadasAbertas(true)}
                aria-haspopup="dialog"
                aria-expanded={camadasAbertas}
                testId="mapa-camadas-do-sistema"
              />
            )}
          </B1LinhasGrupo>
        ) : null}

        {mostrarCores && permissions?.visualizar_areas !== false ? (
          <B1LinhasGrupo titulo={t("maps.colorirAreasPor", "Colorir áreas por")}>
            <B1LinhaEscolha
              rotulo={t("maps.cores", "Cores")}
              valor={modoColoracao}
              opcoes={MODOS_COLORACAO.map((m) => ({ id: m.id, rotulo: m.label }))}
              onEscolher={setModoColoracao}
              obrigatorio
              semPesquisa
              testId="mapa-demarcar-por"
            />
            {legendaDoModo ? <B1Conteudo className="space-y-1 py-3">{legendaDoModo}</B1Conteudo> : null}
          </B1LinhasGrupo>
        ) : null}

        {gruposDeFiltro.map((g) => (
          <B1LinhasGrupo key={g.id} titulo={g.titulo} {...(g.atributos || {})}>
            {g.campos.map((c) => (
              <B1Linha key={c.rotulo} rotulo={c.rotulo}>
                {selecao(c)}
              </B1Linha>
            ))}
            {g.pesos
              ? pesos.map((p) => (
                  <B1LinhaTexto
                    key={p.rotulo}
                    rotulo={p.rotulo}
                    tipo="number"
                    modo="decimal"
                    valor={p.valor ? String(p.valor) : ''}
                    onMudar={(v) => p.mudar(v ? Number(v) : null)}
                  />
                ))
              : null}
          </B1LinhasGrupo>
        ))}
      </div>
    );
  }

  return (
    <div className="mk-map-filters mk-map-filters--clean">
      {/* ─── Camadas Visíveis ─── */}
      {availableLayers.length > 0 &&
      <>
          <div className="mk-map-filter-section mk-map-filter-section--layers">
            <div className="mk-map-filter-heading">
              <span>{t("maps.camadasDoMapa", "Camadas do mapa")}</span>
            </div>
            <div className="mk-map-layer-list" role="group" aria-label={t("maps.camadasDoMapa", "Camadas do mapa")}>
              {!chavesDaPagina &&
            <button
              type="button"
              className="mk-chave-linha mk-map-layer-row"
              aria-haspopup="dialog"
              aria-expanded={camadasAbertas}
              data-testid="mapa-camadas-do-sistema"
              onClick={() => setCamadasAbertas(true)}>
                  <span className="mk-chave-linha__txt">
                    <span className="mk-chave-linha__nome mk-map-layer-row__txt">{t("maps.camadas", "Camadas")}</span>
                  </span>
                  <span className="mk-map-layer-row__txt">{t("maps.de", "{{ligadas}} de {{nAvailableLayers}}", { ligadas, nAvailableLayers: availableLayers.length })}</span>
                </button>
            }
              {/* D-PROD-564: cada camada é uma linha "nome · chave" (o interruptor único do sistema). */}
              {chavesDaPagina && availableLayers.map((item) =>
            <Chave
              key={item.label}
              className="mk-map-layer-row"
              checked={Boolean(item.checked)}
              onCheckedChange={() => item.onChange()}
              aria-label={item.label}
              data-testid={`mapa-camada-${item.id}`}
              label={<span className="mk-map-layer-row__txt">{item.label}</span>} />
            )}
            </div>
          </div>
        </>
      }

      {/* ─── Modo de Coloração das Áreas ─── */}
      {mostrarCores && permissions?.visualizar_areas !== false &&
      <div className="mk-map-filter-section mk-map-filter-section--colors">
          <div className="mb-3">
            <span className="text-xs font-bold text-[var(--ds-texto)] uppercase">{t("maps.colorirAreasPor", "Colorir áreas por")}</span>
          </div>
          <div className="grid grid-cols-2 gap-1">
            {MODOS_COLORACAO.map((modo) => {
            const ativo = modoColoracao === modo.id;
            return (
              <Button
                key={modo.id}
                variant="outline"
                aria-pressed={ativo}
                size="sm"
                onClick={() => setModoColoracao(modo.id)}
                className="mk-map-color-button justify-start">

                  <span className="truncate">{modo.label}</span>
                </Button>);

          })}
          </div>

          {/* Legenda do modo ativo */}
          {legendaDoModo &&
        <div className="mt-3 rounded-[var(--ds-r-campo)] bg-[var(--ds-superficie-2)] p-2.5 space-y-1">
              <div className="text-xs font-bold text-[var(--ds-texto-2)] uppercase mb-1">{t("maps.legenda", "Legenda")}</div>
              {legendaDoModo}
            </div>
        }
        </div>
      }

      {/* ─── Filtros de Tarefas (D-PROD-326: só na aba Tarefas) · Áreas · Lotes ─── */}
      {gruposDeFiltro.map((g) => (
      <div key={g.id} className="mk-map-filter-section mk-map-filter-section--fields" {...(g.atributos || {})}>
          <div className="mk-map-filter-heading">
            <span>{g.titulo}</span>
          </div>
          <div className="mk-map-filter-fields">
            {g.campos.map((c) => (
            <div key={c.rotulo}>
              <label>{c.rotulo}</label>
              {selecao(c)}
            </div>
            ))}
            {g.pesos && pesos.map((p) => (
            <div key={p.rotulo}>
              <label>{p.rotulo}</label>
              <input
              type="number"
              placeholder={p.exemplo}
              value={p.valor || ''}
              onChange={(e) => p.mudar(e.target.value ? Number(e.target.value) : null)} />
            </div>
            ))}
          </div>
        </div>
      ))}
    </div>);

}

/** A legenda das cores do modo escolhido (os itens; quem monta põe a moldura). */
function LegendaDoModo({ modoColoracao }) {
  return (
    <>
      {modoColoracao === 'tipo_cultura' && Object.entries(CORES_TIPO_CULTURA).map(([k, c]) => <LegendaItem key={k} cor={c} label={rotuloDaCor(k)} />)}
      {modoColoracao === 'aproveitamento' && Object.entries(CORES_APROVEITAMENTO).map(([k, c]) => <LegendaItem key={k} cor={c} label={rotuloDaCor(k)} />)}
      {modoColoracao === 'ocupacao' && Object.entries(CORES_OCUPACAO).map(([k, c]) => <LegendaItem key={k} cor={c} label={rotuloDaCor(k)} />)}
      {modoColoracao === 'categoria_gado' && <div className="text-xs text-[var(--ds-texto-3)]">{t("maps.cadaCategoriaDeManejoTeraUmaCor", "Cada categoria de manejo terá uma cor distinta")}</div>}
      {modoColoracao === 'tipo_pastagem' && <div className="text-xs text-[var(--ds-texto-3)]">{t("maps.cadaTipoDePastagemTeraUmaCor", "Cada tipo de pastagem terá uma cor distinta")}</div>}
      {modoColoracao === 'ua_ha' &&
      <>
          {Object.entries(CORES_UA_HA).map(([k, c]) => <LegendaItem key={k} cor={c} label={rotuloDaCor(k)} />)}
          <div className="text-xs text-[var(--ds-texto-3)] mt-1 italic">{t("maps.contaSoAAreaDePasto", "Conta só a área de pasto, com a UA da fazenda")}</div>
        </>
      }
      {modoColoracao === 'situacao_pasto' && Object.entries(CORES_SITUACAO_PASTO).map(([k, c]) => <LegendaItem key={k} cor={c} label={rotuloDaCor(k)} />)}
      {modoColoracao === 'forragem' && Object.entries(legendaForragem()).map(([k, c]) => <LegendaItem key={k} cor={c} label={k} />)}
      {modoColoracao === 'forragem' && <div className="text-xs text-[var(--ds-texto-3)]">{tn("maps.tomMaisClaroAvaliadoNoOlho", "{{MARCA_OLHO}} Tom mais claro: avaliado no olho", { MARCA_OLHO })}</div>}
      {modoColoracao === 'forragem' && <div className="text-xs text-[var(--ds-texto-3)]">{t("maps.estimadoTomBemClaroSemMedicaoRecente", "(estimado) Tom bem claro: sem medição recente, pelos dias de descanso da cultura")}</div>}
    </>
  );
}

function LegendaItem({ cor, label }) {
  return (
    <div className="flex items-center gap-2">
      <div className="w-3 h-3 rounded-full border border-[var(--ds-borda)]" style={{ backgroundColor: cor }} />
      <span className="text-xs text-[var(--ds-texto)]">{label}</span>
    </div>);

}
