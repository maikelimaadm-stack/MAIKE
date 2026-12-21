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
import { LEGENDA_FORRAGEM, MARCA_OLHO } from "@/domain/pastagem/farolForragem";
import { painelDoFoco } from "@/lib/mapaFoco";
import { PRIORIDADES_TAREFA } from "@/lib/tarefas/prioridade";
import { OPCOES_PERIODO, OPCOES_SITUACAO, OPCOES_ULTIMA } from "@/domain/atividades/filtrosAtividadesMapa";
import { useCelular } from "@/components/common/MobileSheet";
import { B1Linha, B1LinhaEscolha, B1LinhaTexto, B1LinhasGrupo } from "@/components/cadastro/base1/B1Linhas";
import { B1Conteudo } from "@/components/cadastro/base1/B1Linha";
import B1ChaveRow from "@/components/cadastro/base1/B1ChaveRow";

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

// Cores por categoria de gado
export const CORES_CATEGORIA_GADO = [
'#8b5cf6', '#ec4899', '#f97316', '#14b8a6', '#6366f1',
'#d946ef', '#0ea5e9', '#84cc16', '#f43f5e', '#a855f7'];

export const MODOS_COLORACAO = [
{ id: 'padrao', label: 'Padrão (cor da área)' },
{ id: 'tipo_cultura', label: 'Tipo de Cultura' },
{ id: 'aproveitamento', label: 'Aproveitamento' },
{ id: 'ocupacao', label: 'Ocupação' },
{ id: 'categoria_gado', label: 'Categoria de Manejo' },
{ id: 'tipo_pastagem', label: 'Tipo de Pastagem' },
{ id: 'ua_ha', label: 'UA por Hectare' },
{ id: 'situacao_pasto', label: 'Situação do Pasto' },
// D-PROD-221: farol de forragem (última medição do pasto, 15 dias).
{ id: 'forragem', label: 'Forragem' }];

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

  permissions?.visualizar_areas !== false && { id: 'areas', label: 'Mapa de Áreas', checked: showAreas, onChange: () => setShowAreas((v) => !v) },
  permissions?.visualizar_nomes_areas !== false && permissions?.visualizar_areas !== false && { id: 'nomes', label: 'Detalhes Áreas', checked: showNomesAreas, onChange: () => setShowNomesAreas((v) => !v) },
  permissions?.visualizar_areas !== false && { id: 'hectares', label: 'Hectares', checked: showHectaresAreas, onChange: () => setShowHectaresAreas((v) => !v) },
  permissions?.visualizar_pontos_referencia !== false && { id: 'pontos', label: 'Pontos Referência', checked: showPontos, onChange: () => setShowPontos((v) => !v) },
  permissions?.visualizar_tarefas !== false && { id: 'tarefas', label: 'Tarefas', checked: showTarefas, onChange: () => setShowTarefas((v) => !v) },
  permissions?.visualizar_lotes !== false && { id: 'lotes', label: 'Lotes', checked: showLotes, onChange: () => setShowLotes((v) => !v) },
  permissions?.visualizar_linhas !== false && { id: 'linhas', label: 'Linhas (cercas, rios)', checked: showLinhas, onChange: () => setShowLinhas((v) => !v) },
  permissions?.visualizar_cochos_suplementacao !== false && { id: 'cochos', label: 'Cochos', checked: showCochos, onChange: () => setShowCochos((v) => !v) },
  permissions?.visualizar_cochos_suplementacao !== false && { id: 'depositos', label: 'Depósitos', checked: showDepositos, onChange: () => setShowDepositos((v) => !v) },
  permissions?.visualizar_alertas !== false && { id: 'alertas', label: 'Alertas', checked: showAlertas, onChange: () => setShowAlertas((v) => !v) },
  permissions?.visualizar_localizacao !== false && { id: 'localizacao', label: 'Localização', checked: showUserLocation, onChange: () => setShowUserLocation((v) => !v) }].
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

  // D-PROD-132: "mostrar ou não" (camadas) fica nos Filtros; o "Demarcar áreas
  // por" (cores) vai para o painel Visualização quando `mostrarCores` é false.
  const todasAsCamadas = camadasDoMapa({ showAreas, setShowAreas, showPontos, setShowPontos, showLinhas, setShowLinhas, showLotes, setShowLotes, showTarefas, setShowTarefas, showCochos, setShowCochos, showDepositos, setShowDepositos, showAlertas, setShowAlertas, showUserLocation, setShowUserLocation, showNomesAreas, setShowNomesAreas, showHectaresAreas, setShowHectaresAreas, permissions });
  const availableLayers = painel ? todasAsCamadas.filter((item) => /** @type {readonly string[]} */ (painel.camadas).includes(item.id)) : todasAsCamadas;

  // D-PROD-564 (padrão do sistema): no app do iPhone que desenha a chave do sistema, "Mostrar no mapa" abre a lista
  // do sistema com as mesmas camadas, cada uma com a chave liga/desliga do sistema; cada troca liga ou desliga a
  // camada na hora. No site, no Android, num app sem a chave e se o sistema não abrir: as chaves da página.
  const [camadasAbertas, setCamadasAbertas] = React.useState(false);
  const camadasNoSistema = availableLayers.length > 0 && listaComChaveDisponivel();
  const camadasNaLista = useListaDoSistema({
    aberta: camadasAbertas && camadasNoSistema,
    titulo: "Mostrar no mapa",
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
        aria-label="Limpar filtros"
        title="Limpar filtros"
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
  const opcoesDoSetor = [{ value: "todos", label: "Todos" }, ...setores.map((setor) => ({ value: setor.id, label: setor.nome }))];
  const campoDoSetor = { rotulo: "Setor", valor: filtroSetor, mudar: setFiltroSetor, opcoes: opcoesDoSetor };
  /** @type {Array<{ id: string, titulo: string, atributos?: Record<string, string>, campos: Array<{ rotulo: string, valor: any, mudar: (v: any) => void, opcoes: Array<{ value: string, label: string }> }>, pesos?: boolean }>} */
  const gruposDeFiltro = [
    mostraFiltrosDeTarefa && {
      id: "tarefas",
      titulo: "Filtros de Tarefas",
      atributos: { "data-mk-filtros-tarefas": "" },
      campos: [
        { rotulo: "Situação", valor: filtroTarefaStatus, mudar: (v) => setFiltroTarefaStatus?.(v), opcoes: [{ value: "todos", label: "Todas" }, { value: "Pendente", label: "Pendente" }, { value: "Em Andamento", label: "Em andamento" }] },
        { rotulo: "Prioridade", valor: filtroTarefaPrioridade, mudar: (v) => setFiltroTarefaPrioridade?.(v), opcoes: [{ value: "todas", label: "Todas" }, ...PRIORIDADES_TAREFA.map((p) => ({ value: p, label: p }))] },
        { rotulo: "Responsável", valor: filtroTarefaResponsavel, mudar: (v) => setFiltroTarefaResponsavel?.(v), opcoes: [{ value: "todos", label: "Todos" }, ...responsaveisTarefa.map((r) => ({ value: r.valor, label: r.rotulo }))] },
        { rotulo: "Prazo", valor: filtroTarefaPrazo, mudar: (v) => setFiltroTarefaPrazo?.(v), opcoes: [{ value: "todos", label: "Todos" }, { value: "atrasadas", label: "Só atrasadas" }] },
      ],
    },
    (mostraFiltrosDeArea || mostraSetor) && {
      id: "areas",
      titulo: "Filtros de Áreas",
      campos: [
        ...(mostraSetor ? [campoDoSetor] : []),
        ...(mostraFiltrosDeArea ? [
          { rotulo: "Tipo de Cultura", valor: filtroTipoCultura, mudar: setFiltroTipoCultura, opcoes: [{ value: "todas", label: "Todas" }, ...["Pastagem", "Agricultura", "Reserva", "APP", "Infraestrutura"].map((t) => ({ value: t, label: t }))] },
          { rotulo: "Tipo de Pastagem", valor: filtroTipoPastagem, mudar: setFiltroTipoPastagem, opcoes: [{ value: "todas", label: "Todas" }, ...tiposPastagem.map((tp) => ({ value: tp, label: tp }))] },
          ...(painel ? [{ rotulo: "Ocupação", valor: filtroOcupacao, mudar: (v) => setFiltroOcupacao?.(v), opcoes: [{ value: "todas", label: "Todas" }, { value: "ocupada", label: "Ocupada" }, { value: "livre", label: "Livre" }] }] : []),
        ] : []),
      ],
    },
    // D-PROD-646 (visual): o grupo da aba Atividades na ordem de quem procura no campo — a situação e há quanto tempo,
    // o período, depois o que foi feito (grupo e tipo) e quem fez (operador e máquina). O mesmo desenho dos outros grupos.
    mostraFiltrosDeAtividade && {
      id: "atividades",
      titulo: "Filtros de atividades",
      atributos: { "data-mk-filtros-atividades": "" },
      campos: [
        { rotulo: "Situação", valor: filtroAtividadeSituacao, mudar: (v) => setFiltroAtividadeSituacao?.(v), opcoes: [{ value: "todas", label: "Todas" }, ...OPCOES_SITUACAO] },
        { rotulo: "Última atividade", valor: filtroAtividadeUltima, mudar: (v) => setFiltroAtividadeUltima?.(v), opcoes: [{ value: "todas", label: "Todas" }, ...OPCOES_ULTIMA] },
        { rotulo: "Período", valor: filtroAtividadePeriodo, mudar: (v) => setFiltroAtividadePeriodo?.(v), opcoes: [{ value: "todos", label: "Todo o período" }, ...OPCOES_PERIODO] },
        { rotulo: "Grupo de atividade", valor: filtroAtividadeGrupo, mudar: (v) => setFiltroAtividadeGrupo?.(v), opcoes: [{ value: "todos", label: "Todos" }, ...opcoesAtividade.grupos] },
        { rotulo: "Tipo de atividade", valor: filtroAtividadeTipo, mudar: (v) => setFiltroAtividadeTipo?.(v), opcoes: [{ value: "todos", label: "Todos" }, ...opcoesAtividade.tipos] },
        { rotulo: "Operador", valor: filtroAtividadeOperador, mudar: (v) => setFiltroAtividadeOperador?.(v), opcoes: [{ value: "todos", label: "Todos" }, ...opcoesAtividade.operadores] },
        { rotulo: "Máquina", valor: filtroAtividadeMaquina, mudar: (v) => setFiltroAtividadeMaquina?.(v), opcoes: [{ value: "todas", label: "Todas" }, ...opcoesAtividade.maquinas] },
      ],
    },
    mostraFiltrosDePonto && {
      id: "pontos",
      titulo: "Filtros de Pontos",
      atributos: { "data-mk-filtros-pontos": "" },
      campos: [
        { rotulo: "Tipo de ponto", valor: filtroTipoPonto, mudar: (v) => setFiltroTipoPonto?.(v), opcoes: [{ value: "todos", label: "Todos" }, ...tiposPonto] },
      ],
    },
    mostraFiltrosDeLote && {
      id: "lotes",
      titulo: "Filtros de Categorias de Manejo",
      pesos: true,
      campos: [
        { rotulo: "Categoria", valor: filtroCategoria, mudar: setFiltroCategoria, opcoes: [{ value: "todas", label: "Todas" }, ...categorias.map((cat) => ({ value: cat, label: cat }))] },
        { rotulo: "Sistema Produtivo", valor: filtroSistema, mudar: setFiltroSistema, opcoes: [{ value: "todos", label: "Todos" }, ...sistemasProdutivos.map((sp) => ({ value: sp, label: sp }))] },
        { rotulo: "Identificador", valor: filtroIdentificador, mudar: setFiltroIdentificador, opcoes: [{ value: "todos", label: "Todos" }, ...identificadores.map((i) => ({ value: i, label: i }))] },
        { rotulo: "Alertas", valor: filtroStatus, mudar: setFiltroStatus, opcoes: [{ value: "todos", label: "Todos" }, { value: "com_alerta", label: "Com Alerta" }, { value: "sem_alerta", label: "Sem Alerta" }] },
        { rotulo: "Tipo de Alerta", valor: filtroAlertaTipo, mudar: setFiltroAlertaTipo, opcoes: [{ value: "todos", label: "Todos" }, { value: "suplementacao_pendente", label: "Suplementação" }, { value: "cocho_sem_produto", label: "Cocho sem produto" }, { value: "deposito_estoque_minimo", label: "Estoque mínimo" }] },
      ],
    },
  ].filter(Boolean);
  const pesos = [
    { rotulo: "Peso Mínimo (kg)", valor: filtroPesoMin, mudar: setFiltroPesoMin, exemplo: "Ex: 200" },
    { rotulo: "Peso Máximo (kg)", valor: filtroPesoMax, mudar: setFiltroPesoMax, exemplo: "Ex: 500" },
  ];
  /** O campo de filtro de marcar vários (o mesmo valor nos dois desenhos). */
  const selecao = (/** @type {{ rotulo: string, valor: any, mudar: (v: any) => void, opcoes: Array<{ value: string, label: string }> }} */ c) => (
    <MapaFiltroSelecao value={c.valor} onChange={(e) => c.mudar(e.target.value)} aria-label={c.rotulo}>
      {c.opcoes.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </MapaFiltroSelecao>
  );
  const legendaDoModo = modoColoracao !== 'padrao' ? <LegendaDoModo modoColoracao={modoColoracao} /> : null;

  // MODELO BASE1 DO CELULAR (D-PROD-593): os grupos são cartões do modelo (título em cima), cada camada é uma linha
  // com a chave, "Demarcar áreas por" é a linha de escolha e cada filtro é a linha com o "marcar vários" do modelo.
  // Computador e tablet: o painel de sempre, abaixo.
  if (celular) {
    return (
      <div className="mk-map-filters-b1" data-testid="mapa-filtros-modelo">
        {availableLayers.length > 0 ? (
          <B1LinhasGrupo titulo="Mostrar no mapa" role="group" aria-label="Camadas">
            {chavesDaPagina ? (
              availableLayers.map((item) => (
                <B1ChaveRow key={item.id} label={item.label} checked={Boolean(item.checked)} onChange={() => item.onChange()} controlId={`mapa-camada-${item.id}`} />
              ))
            ) : (
              // D-PROD-564: no app do iPhone, as camadas abrem na lista do sistema com as chaves do sistema (R16).
              <B1Linha
                rotulo="Camadas"
                valor={`${ligadas} de ${availableLayers.length}`}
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
          <B1LinhasGrupo titulo="Demarcar áreas por">
            <B1LinhaEscolha
              rotulo="Cores"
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
              <span>Mostrar no mapa</span>
            </div>
            <div className="mk-map-layer-list" role="group" aria-label="Camadas">
              {!chavesDaPagina &&
            <button
              type="button"
              className="mk-chave-linha mk-map-layer-row"
              aria-haspopup="dialog"
              aria-expanded={camadasAbertas}
              data-testid="mapa-camadas-do-sistema"
              onClick={() => setCamadasAbertas(true)}>
                  <span className="mk-chave-linha__txt">
                    <span className="mk-chave-linha__nome mk-map-layer-row__txt">Camadas</span>
                  </span>
                  <span className="mk-map-layer-row__txt">{`${ligadas} de ${availableLayers.length}`}</span>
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
            <span className="text-xs font-bold text-[var(--ds-texto)] uppercase">DEMARCAR ÁREAS POR</span>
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
              <div className="text-xs font-bold text-[var(--ds-texto-2)] uppercase mb-1">Legenda</div>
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
      {modoColoracao === 'tipo_cultura' && Object.entries(CORES_TIPO_CULTURA).map(([k, c]) => <LegendaItem key={k} cor={c} label={k} />)}
      {modoColoracao === 'aproveitamento' && Object.entries(CORES_APROVEITAMENTO).map(([k, c]) => <LegendaItem key={k} cor={c} label={k} />)}
      {modoColoracao === 'ocupacao' && Object.entries(CORES_OCUPACAO).map(([k, c]) => <LegendaItem key={k} cor={c} label={k} />)}
      {modoColoracao === 'categoria_gado' && <div className="text-xs text-[var(--ds-texto-3)]">Cada categoria de manejo terá uma cor distinta</div>}
      {modoColoracao === 'tipo_pastagem' && <div className="text-xs text-[var(--ds-texto-3)]">Cada tipo de pastagem terá uma cor distinta</div>}
      {modoColoracao === 'ua_ha' &&
      <>
          {Object.entries(CORES_UA_HA).map(([k, c]) => <LegendaItem key={k} cor={c} label={k} />)}
          <div className="text-xs text-[var(--ds-texto-3)] mt-1 italic">* Usa área efetiva (pastejada) e a UA como a fazenda calcula (Categorias de Manejo)</div>
        </>
      }
      {modoColoracao === 'situacao_pasto' && Object.entries(CORES_SITUACAO_PASTO).map(([k, c]) => <LegendaItem key={k} cor={c} label={k} />)}
      {modoColoracao === 'forragem' && Object.entries(LEGENDA_FORRAGEM).map(([k, c]) => <LegendaItem key={k} cor={c} label={k} />)}
      {modoColoracao === 'forragem' && <div className="text-xs text-[var(--ds-texto-3)]">{MARCA_OLHO} Tom mais claro: avaliado no olho</div>}
      {modoColoracao === 'forragem' && <div className="text-xs text-[var(--ds-texto-3)]">(estimado) Tom bem claro: sem medição recente, pelos dias de descanso da cultura</div>}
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
