/*
 * GUIA DE EDIÇÃO — BOTÕES DO MAPA: ordem, ícones e ações.
 * - Faixa branca acima do mapa (D-PROD-285): trilho filtro (ícone) · Lotes · Pontos · Tarefas · Atividades · Visualização (ícone).
 *   Com quatro abas a barra leva .mk-mapa-barra--4 (mais larga e com a letra menor no celular, D-PROD-561).
 *   Os segmentos e o que cada foco mostra vêm de src/lib/mapaFoco.js.
 * - Visualização fica no fim da barra escura (D-PROD-235). D-PROD-602: no celular ela sai da barra (no fim de uma barra
 *   de quatro abas ela ficava escondida) e vira o botão do olho, o primeiro da pilha de cima à direita, na altura da
 *   faixa do filtro; o toque abre a mesma folha de Visualização.
 * - Canto de baixo à direita: a ação da aba (régua, "+") e Mover lotes (só na aba Lotes), verde quando ligado.
 *   D-PROD-602: no celular, um "+" só (MaisDoMapa) com as ações da aba e "Medir distância" (a régua saiu da pilha).
 * - Canto de cima à direita do mapa (MapaBotoesLocalizacao): no celular, o olho (Visualização) primeiro; Minha
 *   localização liga e desliga (verde quando ligada); ligada, aparece embaixo o botão de centralizar o mapa em mim.
 *   D-PROD-602: no celular, centralizar é em dois toques (1º: em mim, nível de rua; 2º: a fazenda inteira).
 * - Não há botão Atualizar: o mapa se atualiza sozinho ao voltar para a tela (D-PROD-385).
 * Posição e espaçamento: mapa-controles-v13.css (por cima de mapa-geral.css e mk-mapa-superficie.css).
 * Índice completo: docs/design/GUIA-MAPA-E-ICONES.md
 */
import React from "react";
import MapaFiltrosPainel from "./MapaFiltrosPainel";
import { Filter, Map, Move, Navigation } from "lucide-react";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { FOCOS_MAPA } from "@/lib/mapaFoco";
import { useCelular } from "@/components/common/MobileSheet";
import { B1LinhaEscolha, B1LinhasGrupo } from "@/components/cadastro/base1/B1Linhas";
import "@/styles/mapa-controles-v13.css";
import { t } from "@/lib/i18n";

const CAMADAS = [
  { id: "roadmap", get label() { return t("common.mapa", "Mapa"); } },
  { id: "satellite", get label() { return t("maps.satelite", "Satélite"); } },
];

/** Setas, Home e End passam de um botão da barra para outro (`role="toolbar"`). */
function andarNaBarra(event) {
  const botoes = Array.from(event.currentTarget.querySelectorAll("button"));
  const atual = botoes.indexOf(document.activeElement);
  if (atual < 0) return;
  const destino = {
    ArrowRight: (atual + 1) % botoes.length,
    ArrowLeft: (atual - 1 + botoes.length) % botoes.length,
    Home: 0,
    End: botoes.length - 1,
  }[event.key];
  if (destino === undefined) return;
  event.preventDefault();
  botoes[destino].focus();
}

/**
 * Controles flutuantes do Mapa Geral (D-PROD-132), iguais no celular, tablet e computador.
 *
 * - Alto, no centro (celular: da esquerda até a coluna da direita): a barra do
 *   v12 (D-PROD-218) no lugar dos antigos botões Tarefas e Filtros.
 *   - filtro "Filtros" (`showFiltrosButton`) abre o painel Filtro de hoje (`onOpenFiltros`).
 *   - Segmentos `focosPermitidos` (Lotes sempre; Pastos e Tarefas pela
 *     permissão), com `aria-pressed` no `foco` atual; o toque chama `onFoco(id)`.
 *     Tarefas só muda o foco (D-PROD-321): a lista abre pelo cartão de baixo do mapa.
 *   - Visualização fecha a barra, inclusive quando só Lotes está liberado.
 * - Visualização (tipo, estilo e cores — `painel`) fica no fim da barra.
 * - À direita, embaixo: a ação da aba (`acimaDaPilha`) e Mover lotes.
 */
export default function MapaControlesMobile({
  mapType, setMapType,
  onToggleDrag,
  dragEnabled = false,
  onOpenTarefas, onOpenFiltros,
  showFiltrosButton = true,
  foco = "lotes",
  onFoco = null,
  // Fecha por padrão: Pastos e Tarefas só entram com a permissão (D-PROD-218, B2).
  focosPermitidos = ["lotes"],
  // Fecha por padrão (D-PROD-137, PREF-04): sem a permissão, Mover só mudaria
  // uma preferência gravada sem efeito.
  showMoverButton = false,
  painel = null,
  // D-PROD-340: ação principal da aba (a régua e o "+" de Pontos), na coluna da direita, acima de Mover.
  acimaDaPilha = null,
  // D-PROD-602: a folha de Visualização pode ser controlada por fora (no celular o botão do olho mora na pilha de cima
  // à direita, fora deste componente) e o botão dela pode sair da barra (`visualizacaoNaBarra`).
  visualizacaoAberta = undefined,
  onVisualizacaoAberta = undefined,
  visualizacaoNaBarra = true
}) {
  const [camadasAbertoLocal, setCamadasAbertoLocal] = React.useState(false);
  const controlada = typeof visualizacaoAberta === "boolean";
  const camadasAberto = controlada ? visualizacaoAberta : camadasAbertoLocal;
  const setCamadasAberto = React.useCallback((/** @type {boolean | ((v: boolean) => boolean)} */ v) => {
    const proximo = typeof v === "function" ? v(camadasAberto) : v;
    if (!controlada) setCamadasAbertoLocal(proximo);
    onVisualizacaoAberta?.(proximo);
  }, [camadasAberto, controlada, onVisualizacaoAberta]);

  // D-PROD-321: Tarefas volta à barra (Lotes · Pontos · Tarefas), com a permissão das tarefas no mapa.
  const segmentos = FOCOS_MAPA.filter((f) => focosPermitidos.includes(f.id));

  const camadaAtual = CAMADAS.find((c) => c.id === mapType) || CAMADAS[0];
  const celular = useCelular();

  // Sem o painel de Visualização: só o tipo de mapa. No celular, a linha de escolha do modelo Base1 (D-PROD-593).
  const conteudoCamadas = painel || (celular ? (
                  <B1LinhasGrupo titulo={t("common.mapa", "Mapa")}>
                    <B1LinhaEscolha rotulo={t("maps.tipoDeMapa", "Tipo de mapa")} valor={mapType} opcoes={CAMADAS.map((c) => ({ id: c.id, rotulo: c.label }))} onEscolher={setMapType} obrigatorio semPesquisa />
                  </B1LinhasGrupo>
                ) : (
                  <div className="mk-mapa-camadas__opcoes" role="group" aria-label={t("maps.tipoDeMapa", "Tipo de mapa")}>
                    {CAMADAS.map((c) => (
                      <button
                        key={c.id}
                        type="button"
                        aria-pressed={mapType === c.id}
                        className={`mk-mapa-camada${mapType === c.id ? " is-on" : ""}`}
                        onClick={() => setMapType(c.id)}>
                        <span className={`mk-mapa-camada__mini mk-mapa-camada__mini--${c.id}`} aria-hidden />
                        {c.label}
                      </button>
                    ))}
                  </div>
                ));

  return (
    <>
      {/* D-PROD-285: faixa branca fixa acima do mapa (fora da área do mapa) com o trilho
          Filtro · Lotes · Pontos · Visualização no estilo segmentado. */}
      <div className="mk-mapa-faixa">
      <div
        className={`mk-mapa-barra${showFiltrosButton ? "" : " mk-mapa-barra--sem-cfg"}${segmentos.length >= 4 ? " mk-mapa-barra--4" : ""}${segmentos.length >= 5 ? " mk-mapa-barra--5" : ""}`}
        role="toolbar"
        aria-label={t("common.mapa", "Mapa")}
        onKeyDown={andarNaBarra}>
        {showFiltrosButton ? (
          <button type="button" className="mk-mapa-barra__cfg" onClick={onOpenFiltros} aria-label={t("common.filtros", "Filtros")} title={t("common.filtros", "Filtros")}>
            <Filter size={19} aria-hidden />
          </button>
        ) : null}
        {segmentos.map((f) => (
          <button
            key={f.id}
            type="button"
            className="mk-mapa-barra__seg"
            aria-pressed={foco === f.id}
            onClick={() => onFoco?.(f.id)}>
            {f.rotulo}
          </button>
        ))}
        {visualizacaoNaBarra ? (
          <button
            type="button"
            className="mk-mapa-barra__cfg mk-mapa-barra__visualizacao"
            onClick={() => setCamadasAberto((v) => !v)}
            aria-expanded={camadasAberto}
            aria-haspopup="true"
            aria-label={t("maps.visualizacaoDoMapa", "Visualização do mapa: {{label}}", { label: camadaAtual.label })}
            title={t("common.visualizacao", "Visualização")}>
            <Map size={19} aria-hidden />
          </button>
        ) : null}
      </div>
      </div>

      <div className="mk-mapa-dir">
        {acimaDaPilha}
        {showMoverButton ? (
          <div className="mk-mapa-pilha mk13-pilha">
            <button
              type="button"
              className={`mk13-btn${dragEnabled ? " is-on" : ""}`}
              onClick={onToggleDrag}
              aria-pressed={dragEnabled}
              aria-label={dragEnabled ? t("maps.arrastoAtivo", "Arrasto ativo") : t("maps.ativarArrasto", "Ativar arrasto")}
              title={dragEnabled ? t("maps.moverLotesLigado", "Mover lotes: ligado") : t("maps.moverLotes", "Mover lotes")}>
              <Move size={19} aria-hidden />
            </button>
          </div>
        ) : null}
      </div>
      <MapaFiltrosPainel open={camadasAberto} onOpenChange={setCamadasAberto} side="right" titulo={t("common.visualizacao", "Visualização")} fecharLabel={t("maps.fecharVisualizacao", "Fechar visualização")}>
        {conteudoCamadas}
      </MapaFiltrosPainel>
    </>
  );
}


/**
 * D-PROD-385 — a localização fica no alto do mapa, à direita, fora da coluna das ações.
 * O primeiro botão LIGA e DESLIGA a minha localização (verde quando ligada). Ligada, aparece embaixo dele o botão de
 * centralizar o mapa em mim: ligar não tira o mapa do lugar.
 * D-PROD-602: no celular a pilha começa pelo olho (Visualização, `onVisualizacao`), na altura da faixa do filtro; o
 * olho aparece mesmo sem a permissão da localização (`mostrarLocalizacao` falso: só ele).
 * D-PROD-646 (visual): com `onMedir`, a régua entra na pilha como ferramenta geral, logo abaixo do olho (a aba
 * Atividades no celular, onde o "+" ficou só com a ação da aba).
 * @param {{ ligada?: boolean, onAlternar?: () => void, onCentralizar?: () => void, mostrarLocalizacao?: boolean, onVisualizacao?: (() => void) | null, visualizacaoAberta?: boolean, onMedir?: (() => void) | null }} p
 */
export function MapaBotoesLocalizacao({ ligada = false, onAlternar, onCentralizar, mostrarLocalizacao = true, onVisualizacao = null, visualizacaoAberta = false, onMedir = null }) {
  if (!mostrarLocalizacao && !onVisualizacao && !onMedir) return null;
  const IconeVisualizacao = ICONE_DA_ACAO.visualizacao.web;
  const IconeCentralizar = ICONE_DA_ACAO.centralizarEmMim.web;
  const IconeMedir = ICONE_DA_ACAO.medirDistancia.web;
  return (
    <div className="mk-mapa-local" data-testid="mapa-localizacao">
      {onVisualizacao ? (
        <button
          type="button"
          className={`mk13-btn mk-mapa-local__visualizacao${visualizacaoAberta ? " is-aberta" : ""}`}
          onClick={onVisualizacao}
          aria-expanded={visualizacaoAberta}
          aria-haspopup="dialog"
          aria-label={t("common.visualizacao", "Visualização")}
          title={t("maps.visualizacaoTipoDeMapaECamadas", "Visualização: tipo de mapa e camadas")}
          data-topo-simbolo={ICONE_DA_ACAO.visualizacao.sf}
          data-testid="mapa-visualizacao">
          <IconeVisualizacao size={22} aria-hidden />
        </button>
      ) : null}
      {onMedir ? (
        <button
          type="button"
          className="mk13-btn mk-mapa-local__medir"
          onClick={onMedir}
          aria-label={ICONE_DA_ACAO.medirDistancia.rotulo}
          title={ICONE_DA_ACAO.medirDistancia.rotulo}
          data-topo-simbolo={ICONE_DA_ACAO.medirDistancia.sf}
          data-testid="mapa-medir">
          <IconeMedir size={22} aria-hidden />
        </button>
      ) : null}
      {mostrarLocalizacao ? <button
        type="button"
        className={`mk13-btn${ligada ? " is-on" : ""}`}
        onClick={onAlternar}
        aria-pressed={ligada}
        aria-label={t("maps.minhaLocalizacao", "Minha localização")}
        title={ligada ? t("maps.minhaLocalizacaoLigada", "Minha localização: ligada") : t("maps.ligarMinhaLocalizacao", "Ligar minha localização")}>
        <Navigation size={22} aria-hidden />
      </button> : null}
      {mostrarLocalizacao && ligada ? (
        <button type="button" className="mk13-btn" onClick={onCentralizar} aria-label={ICONE_DA_ACAO.centralizarEmMim.rotulo} title={ICONE_DA_ACAO.centralizarEmMim.rotulo}>
          <IconeCentralizar size={22} aria-hidden />
        </button>
      ) : null}
    </div>
  );
}
