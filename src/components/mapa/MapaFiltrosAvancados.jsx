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
}) {
  const painel = foco ? painelDoFoco(foco) : null;
  const mostraFiltrosDeArea = permissions?.visualizar_areas !== false && (!painel || painel.filtrosDeArea === 'todos');
  const mostraFiltrosDeLote = permissions?.visualizar_lotes !== false && (!painel || painel.filtrosDeLote);
  const mostraFiltrosDeTarefa = Boolean(painel?.filtrosDeTarefa);
  const mostraSetorNasTarefas = mostraFiltrosDeTarefa && permissions?.visualizar_areas !== false;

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
  const filtroDeAreaLigado = !filtroSemRestricao(filtroTipoCultura) || !filtroSemRestricao(filtroTipoPastagem);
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
  const temFiltroAtivo =
    ((mostraFiltrosDeArea || mostraSetorNasTarefas) && !filtroSemRestricao(filtroSetor)) ||
    (mostraFiltrosDeArea && filtroDeAreaLigado) ||
    (mostraFiltrosDeLote && filtroDeLoteLigado) ||
    (mostraFiltrosDeTarefa && filtroDeTarefaLigado);

  const limparFiltros = React.useCallback(() => {
    if (mostraFiltrosDeArea || mostraSetorNasTarefas) setFiltroSetor("todos");
    if (mostraFiltrosDeArea) {
      setFiltroTipoCultura("todas");
      setFiltroTipoPastagem("todas");
    }
    if (mostraFiltrosDeLote) {
      setFiltroCategoria("todas");
      setFiltroSistema("todos");
      setFiltroIdentificador("todos");
      setFiltroStatus("todos");
      setFiltroAlertaTipo("todos");
      setFiltroPesoMin(null);
      setFiltroPesoMax(null);
    }
    if (mostraFiltrosDeTarefa) {
      setFiltroTarefaStatus?.("todos");
      setFiltroTarefaPrioridade?.("todas");
      setFiltroTarefaResponsavel?.("todos");
      setFiltroTarefaPrazo?.("todos");
    }
  }, [
    mostraFiltrosDeArea, mostraSetorNasTarefas, mostraFiltrosDeLote, mostraFiltrosDeTarefa,
    setFiltroSetor, setFiltroTipoCultura, setFiltroTipoPastagem, setFiltroCategoria,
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
          {modoColoracao !== 'padrao' &&
        <div className="mt-3 rounded-[var(--ds-r-campo)] bg-[var(--ds-superficie-2)] p-2.5 space-y-1">
              <div className="text-xs font-bold text-[var(--ds-texto-2)] uppercase mb-1">Legenda</div>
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
            </div>
        }
        </div>
      }

      {/* ─── Filtros de Tarefas (D-PROD-326: só na aba Tarefas) ─── */}
      {mostraFiltrosDeTarefa &&
      <div className="mk-map-filter-section mk-map-filter-section--fields" data-mk-filtros-tarefas="">
          <div className="mk-map-filter-heading">
            <span>Filtros de Tarefas</span>
          </div>
          <div className="mk-map-filter-fields">
            {mostraSetorNasTarefas &&
            <div>
              <label>Setor</label>
              <MapaFiltroSelecao value={filtroSetor} onChange={(e) => setFiltroSetor(e.target.value)} aria-label="Setor">
                  <option value="todos">Todos</option>
                  {setores.map((setor) => <option key={setor.id} value={setor.id}>{setor.nome}</option>)}
              </MapaFiltroSelecao>
            </div>
            }
            <div>
              <label>Situação</label>
              <MapaFiltroSelecao value={filtroTarefaStatus} onChange={(e) => setFiltroTarefaStatus?.(e.target.value)} aria-label="Situação">
                  <option value="todos">Todas</option>
                  <option value="Pendente">Pendente</option>
                  <option value="Em Andamento">Em andamento</option>
              </MapaFiltroSelecao>
            </div>
            <div>
              <label>Prioridade</label>
              <MapaFiltroSelecao value={filtroTarefaPrioridade} onChange={(e) => setFiltroTarefaPrioridade?.(e.target.value)} aria-label="Prioridade">
                  <option value="todas">Todas</option>
                  {PRIORIDADES_TAREFA.map((p) => <option key={p} value={p}>{p}</option>)}
              </MapaFiltroSelecao>
            </div>
            <div>
              <label>Responsável</label>
              <MapaFiltroSelecao value={filtroTarefaResponsavel} onChange={(e) => setFiltroTarefaResponsavel?.(e.target.value)} aria-label="Responsável">
                  <option value="todos">Todos</option>
                  {responsaveisTarefa.map((r) => <option key={r.valor} value={r.valor}>{r.rotulo}</option>)}
              </MapaFiltroSelecao>
            </div>
            <div>
              <label>Prazo</label>
              <MapaFiltroSelecao value={filtroTarefaPrazo} onChange={(e) => setFiltroTarefaPrazo?.(e.target.value)} aria-label="Prazo">
                  <option value="todos">Todos</option>
                  <option value="atrasadas">Só atrasadas</option>
              </MapaFiltroSelecao>
            </div>
          </div>
        </div>
      }

      {/* ─── Filtros de Áreas ─── */}
      {mostraFiltrosDeArea &&
      <div className="mk-map-filter-section mk-map-filter-section--fields">
          <div className="mk-map-filter-heading">
            <span>Filtros de Áreas</span>
          </div>
          <div className="mk-map-filter-fields">
            <div>
              <label>Setor</label>
              <MapaFiltroSelecao value={filtroSetor} onChange={(e) => setFiltroSetor(e.target.value)} aria-label="Setor">
                  <option value="todos">Todos</option>
                  {setores.map((setor) => <option key={setor.id} value={setor.id}>{setor.nome}</option>)}
              </MapaFiltroSelecao>
            </div>
            <div>
              <label>Tipo de Cultura</label>
              <MapaFiltroSelecao value={filtroTipoCultura} onChange={(e) => setFiltroTipoCultura(e.target.value)} aria-label="Tipo de Cultura">
                  <option value="todas">Todas</option>
                  <option value="Pastagem">Pastagem</option>
                  <option value="Agricultura">Agricultura</option>
                  <option value="Reserva">Reserva</option>
                  <option value="APP">APP</option>
                  <option value="Infraestrutura">Infraestrutura</option>
              </MapaFiltroSelecao>
            </div>
            <div>
              <label>Tipo de Pastagem</label>
              <MapaFiltroSelecao value={filtroTipoPastagem} onChange={(e) => setFiltroTipoPastagem(e.target.value)} aria-label="Tipo de Pastagem">
                  <option value="todas">Todas</option>
                  {tiposPastagem.map((tp) => <option key={tp} value={tp}>{tp}</option>)}
              </MapaFiltroSelecao>
            </div>
          </div>
        </div>
      }

      {/* ─── Filtros de Lotes ─── */}
      {mostraFiltrosDeLote &&
      <div className="mk-map-filter-section mk-map-filter-section--fields">
          <div className="mk-map-filter-heading">
            <span>Filtros de Categorias de Manejo</span>
          </div>
          <div className="mk-map-filter-fields">
            <div>
              <label>Categoria</label>
              <MapaFiltroSelecao value={filtroCategoria} onChange={(e) => setFiltroCategoria(e.target.value)} aria-label="Categoria">
                  <option value="todas">Todas</option>
                  {categorias.map((cat) => <option key={cat} value={cat}>{cat}</option>)}
              </MapaFiltroSelecao>
            </div>
            <div>
              <label>Sistema Produtivo</label>
              <MapaFiltroSelecao value={filtroSistema} onChange={(e) => setFiltroSistema(e.target.value)} aria-label="Sistema Produtivo">
                  <option value="todos">Todos</option>
                  {sistemasProdutivos.map((sp) => <option key={sp} value={sp}>{sp}</option>)}
              </MapaFiltroSelecao>
            </div>
            <div>
              <label>Identificador</label>
              <MapaFiltroSelecao value={filtroIdentificador} onChange={(e) => setFiltroIdentificador(e.target.value)} aria-label="Identificador">
                  <option value="todos">Todos</option>
                  {identificadores.map((identificador) => <option key={identificador} value={identificador}>{identificador}</option>)}
              </MapaFiltroSelecao>
            </div>
            <div>
              <label>Alertas</label>
              <MapaFiltroSelecao value={filtroStatus} onChange={(e) => setFiltroStatus(e.target.value)} aria-label="Alertas">
                  <option value="todos">Todos</option>
                  <option value="com_alerta">Com Alerta</option>
                  <option value="sem_alerta">Sem Alerta</option>
              </MapaFiltroSelecao>
            </div>
            <div>
              <label>Tipo de Alerta</label>
              <MapaFiltroSelecao value={filtroAlertaTipo} onChange={(e) => setFiltroAlertaTipo(e.target.value)} aria-label="Tipo de Alerta">
                  <option value="todos">Todos</option>
                  <option value="suplementacao_pendente">Suplementação</option>
                  <option value="cocho_sem_produto">Cocho sem produto</option>
                  <option value="deposito_estoque_minimo">Estoque mínimo</option>
              </MapaFiltroSelecao>
            </div>
            <div>
              <label>Peso Mínimo (kg)</label>
              <input
              type="number"
              placeholder="Ex: 200"
              value={filtroPesoMin || ''}
              onChange={(e) => setFiltroPesoMin(e.target.value ? Number(e.target.value) : null)} />
            </div>
            <div>
              <label>Peso Máximo (kg)</label>
              <input
              type="number"
              placeholder="Ex: 500"
              value={filtroPesoMax || ''}
              onChange={(e) => setFiltroPesoMax(e.target.value ? Number(e.target.value) : null)} />
            </div>
          </div>
        </div>
      }
    </div>);

}

function LegendaItem({ cor, label }) {
  return (
    <div className="flex items-center gap-2">
      <div className="w-3 h-3 rounded-full border border-[var(--ds-borda)]" style={{ backgroundColor: cor }} />
      <span className="text-xs text-[var(--ds-texto)]">{label}</span>
    </div>);

}
