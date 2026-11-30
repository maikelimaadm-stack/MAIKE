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
import { AREAS, LINHAS } from "./dados.js";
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
// as mesmas regras do app (src/lib/query-client.js): leituras e gravações rodam sem internet (D-PROD-387)
const qc = new QueryClient({ defaultOptions: { queries: { retry: false, networkMode: "always" }, mutations: { networkMode: "always" } } });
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
  const [item, setItem] = React.useState(null);
  const [desenho, setDesenho] = React.useState(null);
  const [, redesenhar] = React.useReducer((n) => n + 1, 0);
  const toqueRef = React.useRef(null);
  const m = () => (window.__E2E_MAPS__ || []).at(-1);
  window.__E2E__.desenho = desenho;
  window.__E2E__.tocarArea = (i = 0) => setItem({ tipo: "area", item: AREAS[i] });
  window.__E2E__.tocarLinha = () => setItem({ tipo: "linha", item: LINHAS[0] });
  // o mesmo contrato do mapa do Google (`centro`, `centrar`, `aoMudarCamera` a cada quadro), em cima do mapa do harness
  const mapa = React.useMemo(() => ({
    centro: () => { const c = m()?.getCenter?.(); return c ? { lat: c.lat, lng: c.lng } : null; },
    centrar: (lat, lng) => m()?.jumpTo({ center: [lng, lat] }),
    aoMudarCamera: (f) => {
      const avisar = (final) => {
        const mp = m();
        if (!mp) return;
        const el = mp.getContainer();
        f({ final, largura: el.clientWidth, altura: el.clientHeight, projetar: (lat, lng) => mp.project([lng, lat]) });
      };
      const aoMover = () => avisar(false);
      const aoParar = () => avisar(true);
      let ligado = null;
      const t = setInterval(() => {
        const mp = m();
        if (!mp || ligado) return;
        ligado = mp;
        mp.on("move", aoMover);
        mp.on("moveend", aoParar);
        avisar(true);
      }, 200);
      return () => { clearInterval(t); ligado?.off("move", aoMover); ligado?.off("moveend", aoParar); };
    },
  }), []);
  React.useEffect(() => {
    const t = setInterval(() => { const mp = m(); if (mp && !mp.__ed) { mp.__ed = true; mp.on("move", redesenhar); } }, 300);
    return () => clearInterval(t);
  }, []);
  const px = (p) => { const q = m()?.project?.([p.lng, p.lat]); return q ? [q.x, q.y] : [0, 0]; };
  const pts = (desenho?.pontos || []).map(px);
  const fechado = desenho?.tipo === "area" && pts.length >= 3;
  const meios = desenho?.tocavel ? pts.map((q, i) => (i + 1 < pts.length || fechado ? [(q[0] + pts[(i + 1) % pts.length][0]) / 2, (q[1] + pts[(i + 1) % pts.length][1]) / 2, i] : null)).filter(Boolean) : [];
  return (
    <div className="mk-mapa--editando" style={{ height: "100vh", position: "relative" }}>
      <MapaGeral />
      <div className="mk-mapa--v13" style={{ position: "absolute", left: 0, right: 0, top: 55, bottom: 0, pointerEvents: "none" }}>
        {/* o rascunho, que no app é o próprio mapa do Google quem desenha (mesmas medidas do EDITOR_VISUAL) */}
        <svg style={{ position: "absolute", inset: 0, width: "100%", height: "100%", zIndex: 39 }}>
          {fechado && <polygon points={pts.map((q) => q.join(",")).join(" ")} fill="#f5a01b" fillOpacity="0.18" stroke="#f5a01b" strokeWidth="2.2" />}
          {!fechado && pts.length >= 2 && <polyline points={pts.map((q) => q.join(",")).join(" ")} fill="none" stroke="#f5a01b" strokeWidth="2.2" />}
          {meios.map(([x, y, i]) => (
            <circle key={`m${i}`} data-testid={`meio-do-desenho-${i}`} cx={x} cy={y} r="2.8" fill="#f5a01b" stroke="#fff" strokeWidth="1" style={{ pointerEvents: "auto", cursor: "pointer" }} onClick={() => toqueRef.current?.({ tipo: "meio", i })} />
          ))}
          {pts.map(([x, y], i) => (
            <g key={i} data-testid={`ponto-do-desenho-${i}`} style={{ pointerEvents: desenho?.tocavel ? "auto" : "none", cursor: "pointer" }} onClick={() => toqueRef.current?.({ tipo: "ponto", i })}>
              {i === desenho?.selecionado && <circle cx={x} cy={y} r="8" fill="none" stroke="#f5a01b" strokeWidth="1.6" />}
              <circle cx={x} cy={y} r={i === desenho?.selecionado ? 5.6 : 5} fill="#fff" stroke="#f5a01b" strokeWidth="2.4" />
              <circle cx={x} cy={y} r="14" fill="transparent" />
            </g>
          ))}
        </svg>
        <EditorNoMapa mapa={mapa} onFechar={() => {}} onDesenho={setDesenho} itemTocado={item} onLimparItemTocado={() => setItem(null)} toqueNoDesenhoRef={toqueRef}
          areas={AREAS} linhas={LINHAS} tipoMapa="satellite" onTrocarTipoMapa={() => {}}
          soRegua={new URLSearchParams(location.search).get("regua") === "1"} />
      </div>
    </div>
  );
}
createRoot(document.getElementById("root")).render(<MemoryRouter><QueryClientProvider client={qc}><App /><Toaster /></QueryClientProvider></MemoryRouter>);
