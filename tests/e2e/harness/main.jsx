import React from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "sonner";
import { MemoryRouter } from "react-router-dom";
import "../../../src/index.css";
import MapaDesenho from "@/components/mapa/MapaDesenho";
import CapturaGPSPoligono from "@/components/mapa/CapturaGPSPoligono";
import MapaGeral from "@/pages/MapaGeral";
import EditorNoMapa from "@/components/mapa/EditorNoMapa";
import HistoricoMovimentacoes from "@/components/lotes/HistoricoMovimentacoes";
import { AREAS } from "./dados.js";
import { lerAreasSalvas } from "./stubs/mapaService.js";
import maplibregl from "maplibre-gl";

// Só no harness: registra instâncias MapLibre para provas visuais
// (queryRenderedFeatures / project). Código de produção não expõe nada.
window.__E2E_MAPS__ = [];
const addLayerOrig = maplibregl.Map.prototype.addLayer;
maplibregl.Map.prototype.addLayer = function (...a) {
  if (!window.__E2E_MAPS__.includes(this)) window.__E2E_MAPS__.push(this);
  return addLayerOrig.apply(this, a);
};

const cena = new URLSearchParams(location.search).get("cena") || "desenho";
const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
window.__E2E__ = { salvos: 0, cancelados: 0 };

function App() {
  // Como `MapaCadastro`: salvar ou cancelar fecha o editor (volta à listagem).
  const [fechado, setFechado] = React.useState(null);
  // D-PROD-123 (H2): histórico por ocorrência, larguras 390/412/768/1440.
  if (cena === "historico") return <div style={{ padding: 8 }}><HistoricoMovimentacoes lotes={[{ id: "l1", nome: "Lote A", area_atual_id: "a1" }]} areaId="a1" /></div>;
  if (cena === "geral") return <div style={{ height: "100vh" }}><MapaGeral /></div>;
  // D-PROD-385: o editor no mapa por cima do Mapa Geral (a mira lê o centro do mapa do harness).
  if (cena === "editor") return <EditorHarness />;
  // D-PROD-363: captura por GPS (gravar caminhando), com a posição dada pelo Playwright.
  if (cena === "captura") return <CapturaGPSPoligono tipo="area" onSalvar={(p) => { window.__E2E__.capturados = p; setFechado("salvo"); }} onCancelar={() => setFechado("cancelado")} />;
  if (fechado) return <div data-testid="harness-listagem">listagem ({fechado})</div>;
  // GEO-08: "editar-salva" reabre a última área gravada no store local.
  const editar = cena === "editar" ? AREAS[1] : cena === "editar-salva" ? lerAreasSalvas().at(-1) || null : null;
  return (
    <MapaDesenho
      tipoDesenho="area"
      itemEditando={editar}
      onSalvar={() => { window.__E2E__.salvos += 1; setFechado("salvo"); }}
      onCancelar={() => { window.__E2E__.cancelados += 1; setFechado("cancelado"); }}
    />
  );
}
function EditorHarness() {
  const [area, setArea] = React.useState(null);
  const [desenho, setDesenho] = React.useState(null);
  window.__E2E__.desenho = desenho;
  window.__E2E__.tocarArea = () => setArea(AREAS[0]);
  const mapa = { centro: () => { const m = (window.__E2E_MAPS__ || []).at(-1); const c = m?.getCenter?.(); return c ? { lat: c.lat, lng: c.lng } : null; } };
  return (
    <div className="mk-mapa--editando" style={{ height: "100vh", position: "relative" }}>
      <MapaGeral />
      <div style={{ position: "absolute", inset: 0, pointerEvents: "none" }}>
        <EditorNoMapa mapa={mapa} onFechar={() => {}} onDesenho={setDesenho} areaTocada={area} onLimparAreaTocada={() => setArea(null)} />
      </div>
    </div>
  );
}
createRoot(document.getElementById("root")).render(<MemoryRouter><QueryClientProvider client={qc}><App /><Toaster /></QueryClientProvider></MemoryRouter>);
