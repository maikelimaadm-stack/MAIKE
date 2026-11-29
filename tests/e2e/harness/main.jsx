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
  const [, redesenhar] = React.useReducer((n) => n + 1, 0);
  const toqueRef = React.useRef(null);
  const m = () => (window.__E2E_MAPS__ || []).at(-1);
  window.__E2E__.desenho = desenho;
  window.__E2E__.tocarArea = (i = 0) => setArea(AREAS[i]);
  // o mesmo contrato do mapa do Google (`centro`, `centrar`, `aoMudarCamera`), em cima do mapa do harness
  const mapa = React.useMemo(() => ({
    centro: () => { const c = m()?.getCenter?.(); return c ? { lat: c.lat, lng: c.lng } : null; },
    centrar: (lat, lng) => m()?.jumpTo({ center: [lng, lat] }),
    aoMudarCamera: (f) => {
      const h = () => f({ final: true });
      m()?.on("moveend", h);
      h();
      return () => m()?.off("moveend", h);
    },
  }), []);
  React.useEffect(() => {
    const t = setInterval(() => { const mp = m(); if (mp && !mp.__ed) { mp.__ed = true; mp.on("move", redesenhar); } }, 300);
    return () => clearInterval(t);
  }, []);
  const px = (p) => { const q = m()?.project?.([p.lng, p.lat]); return q ? [q.x, q.y] : [0, 0]; };
  const pts = (desenho?.pontos || []).map(px);
  return (
    <div className="mk-mapa--editando" style={{ height: "100vh", position: "relative" }}>
      <MapaGeral />
      <div style={{ position: "absolute", left: 0, right: 0, top: 55, bottom: 0, pointerEvents: "none" }}>
        {/* o rascunho, que no app é o próprio mapa do Google quem desenha */}
        <svg style={{ position: "absolute", inset: 0, width: "100%", height: "100%", zIndex: 39 }}>
          {desenho?.tipo === "area" && pts.length >= 3 && <polygon points={pts.map((q) => q.join(",")).join(" ")} fill="#f5a01b" fillOpacity="0.22" stroke="#f5a01b" strokeWidth="3" />}
          {(desenho?.tipo !== "area" || pts.length < 3) && pts.length >= 2 && <polyline points={pts.map((q) => q.join(",")).join(" ")} fill="none" stroke="#f5a01b" strokeWidth="3" />}
          {pts.map(([x, y], i) => (
            <circle key={i} data-testid={`ponto-do-desenho-${i}`} cx={x} cy={y} r={i === desenho?.selecionado ? 8 : 6.5} fill="#fff" stroke="#f5a01b" strokeWidth={i === desenho?.selecionado ? 4 : 3}
              style={{ pointerEvents: desenho?.tocavel ? "auto" : "none", cursor: "pointer" }} onClick={() => toqueRef.current?.(i)} />
          ))}
        </svg>
        <EditorNoMapa mapa={mapa} onFechar={() => {}} onDesenho={setDesenho} areaTocada={area} onLimparAreaTocada={() => setArea(null)} toqueNoPontoRef={toqueRef} />
      </div>
    </div>
  );
}
createRoot(document.getElementById("root")).render(<MemoryRouter><QueryClientProvider client={qc}><App /><Toaster /></QueryClientProvider></MemoryRouter>);
