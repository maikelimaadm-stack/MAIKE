/*
 * GUIA DE EDIÇÃO — BOTÕES DO MAPA: ordem, ícones e ações.
 * - Faixa branca acima do mapa (D-PROD-285): trilho filtro (ícone) · Lotes · Pontos · Tarefas · Atividades · Visualização (ícone).
 *   Com quatro abas a barra leva .mk-mapa-barra--4 (mais larga e com a letra menor no celular, D-PROD-561).
 *   Os segmentos e o que cada foco mostra vêm de src/lib/mapaFoco.js.
 * - Visualização fica no fim da barra escura (D-PROD-235).
 * - Canto de baixo à direita: a ação da aba (régua, "+") e Mover lotes (só na aba Lotes), verde quando ligado.
 * - Canto de cima à direita do mapa (MapaBotoesLocalizacao): Minha localização liga e desliga (verde quando
 *   ligada); ligada, aparece embaixo o botão de centralizar o mapa em mim.
 * - Não há botão Atualizar: o mapa se atualiza sozinho ao voltar para a tela (D-PROD-385).
 * Posição e espaçamento: mapa-controles-v13.css (por cima de mapa-geral.css e mk-mapa-superficie.css).
 * Índice completo: docs/design/GUIA-MAPA-E-ICONES.md
 */
import React from "react";
import MapaFiltrosPainel from "./MapaFiltrosPainel";
import { Filter, LocateFixed, Map, Move, Navigation } from "lucide-react";
import { FOCOS_MAPA } from "@/lib/mapaFoco";
import { useCelular } from "@/components/common/MobileSheet";
import { B1LinhaEscolha, B1LinhasGrupo } from "@/components/cadastro/base1/B1Linhas";
import "@/styles/mapa-controles-v13.css";

const CAMADAS = [
  { id: "roadmap", label: "Mapa" },
  { id: "satellite", label: "Satélite" },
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
  acimaDaPilha = null
}) {
  const [camadasAberto, setCamadasAberto] = React.useState(false);

  // D-PROD-321: Tarefas volta à barra (Lotes · Pontos · Tarefas), com a permissão das tarefas no mapa.
  const segmentos = FOCOS_MAPA.filter((f) => focosPermitidos.includes(f.id));

  const camadaAtual = CAMADAS.find((c) => c.id === mapType) || CAMADAS[0];
  const celular = useCelular();

  // Sem o painel de Visualização: só o tipo de mapa. No celular, a linha de escolha do modelo Base1 (D-PROD-593).
  const conteudoCamadas = painel || (celular ? (
                  <B1LinhasGrupo titulo="Mapa">
                    <B1LinhaEscolha rotulo="Tipo de mapa" valor={mapType} opcoes={CAMADAS.map((c) => ({ id: c.id, rotulo: c.label }))} onEscolher={setMapType} obrigatorio semPesquisa />
                  </B1LinhasGrupo>
                ) : (
                  <div className="mk-mapa-camadas__opcoes" role="group" aria-label="Tipo de mapa">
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
        className={`mk-mapa-barra${showFiltrosButton ? "" : " mk-mapa-barra--sem-cfg"}${segmentos.length >= 4 ? " mk-mapa-barra--4" : ""}`}
        role="toolbar"
        aria-label="Mapa"
        onKeyDown={andarNaBarra}>
        {showFiltrosButton ? (
          <button type="button" className="mk-mapa-barra__cfg" onClick={onOpenFiltros} aria-label="Filtros" title="Filtros">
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
            {f.id === "pastos" ? "Pontos" : f.rotulo}
          </button>
        ))}
        <button
          type="button"
          className="mk-mapa-barra__cfg mk-mapa-barra__visualizacao"
          onClick={() => setCamadasAberto((v) => !v)}
          aria-expanded={camadasAberto}
          aria-haspopup="true"
          aria-label={`Visualização do mapa: ${camadaAtual.label}`}
          title="Visualização">
          <Map size={19} aria-hidden />
        </button>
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
              aria-label={dragEnabled ? "Arrasto ativo" : "Ativar arrasto"}
              title={dragEnabled ? "Mover lotes: ligado" : "Mover lotes"}>
              <Move size={19} aria-hidden />
            </button>
          </div>
        ) : null}
      </div>
      <MapaFiltrosPainel open={camadasAberto} onOpenChange={setCamadasAberto} side="right" titulo="Visualização" fecharLabel="Fechar visualização">
        {conteudoCamadas}
      </MapaFiltrosPainel>
    </>
  );
}


/**
 * D-PROD-385 — a localização fica no alto do mapa, à direita, fora da coluna das ações.
 * O primeiro botão LIGA e DESLIGA a minha localização (verde quando ligada). Ligada, aparece embaixo dele o botão de
 * centralizar o mapa em mim: ligar não tira o mapa do lugar.
 * @param {{ ligada?: boolean, onAlternar: () => void, onCentralizar: () => void }} p
 */
export function MapaBotoesLocalizacao({ ligada = false, onAlternar, onCentralizar }) {
  return (
    <div className="mk-mapa-local" data-testid="mapa-localizacao">
      <button
        type="button"
        className={`mk13-btn${ligada ? " is-on" : ""}`}
        onClick={onAlternar}
        aria-pressed={ligada}
        aria-label="Minha localização"
        title={ligada ? "Minha localização: ligada" : "Ligar minha localização"}>
        <Navigation size={22} aria-hidden />
      </button>
      {ligada ? (
        <button type="button" className="mk13-btn" onClick={onCentralizar} aria-label="Centralizar na minha localização" title="Centralizar na minha localização">
          <LocateFixed size={22} aria-hidden />
        </button>
      ) : null}
    </div>
  );
}
