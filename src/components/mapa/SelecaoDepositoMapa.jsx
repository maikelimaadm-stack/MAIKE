import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { listarPontosSuplementacaoDaEmpresa, listarPontosDaEmpresa } from "@/services/mapaService";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { X, Check } from "lucide-react";
import { useEmpresaSelecionadaId } from "@/hooks/useEmpresaSelecionadaId";
import { parseVertex } from "@/lib/geografia/coords.js";
import {
  BASEMAP_IDS,
  CENTRO_PADRAO,
  getSatelliteProvider,
  mensagemSateliteNaoConfigurado,
} from "@/lib/maplibre/basemap.js";
import { createEditorMap, maplibregl, setSourceData } from "@/lib/maplibre/lifecycle.js";
import {
  DEPOSITO_CORES,
  DEPOSITO_SOURCE_IDS,
  AREA_TOQUE_MIN_PX,
  ICONE_TAMANHO,
  boundsLngLats,
  buildDepositos,
  buildLinhaCollection,
  distanciaCochoDeposito,
  ensureDepositoLayers,
  estadoDeposito,
  formatDistanciaMetros,
  iconSizePreservingAspect,
  mesmoId,
  resolverDepositoSelecionado,
} from "@/lib/maplibre/selecaoDepositoMapa.js";
import { mensagemFalhaMapa } from "@/lib/maplibre/falhaWebGL";
import { useMapLibrePronta } from "@/lib/maplibre/carregarMapLibre.js";
import { t, tn } from "@/lib/i18n";

const CORES_ESTADO = {
  selecionado: DEPOSITO_CORES.SELECIONADO,
  destaque: DEPOSITO_CORES.DESTAQUE,
  normal: DEPOSITO_CORES.DEPOSITO,
};

/**
 * Pinta o marcador de um depósito conforme estado. Sem ícone (ou ícone quebrado)
 * cai no círculo colorido estável; com ícone, preserva aspecto.
 * @param {{ el: HTMLButtonElement, dot: HTMLSpanElement, img: HTMLImageElement | null, natural: { w: number, h: number } | null, broken: boolean }} entry
 * @param {"selecionado" | "destaque" | "normal"} estado
 */
function pintarMarcador(entry, estado) {
  const ativo = estado !== "normal";
  entry.el.dataset.estado = estado;
  entry.el.setAttribute("aria-pressed", estado === "selecionado" ? "true" : "false");
  entry.el.style.zIndex = ativo ? "2" : "1";
  const usarIcone = entry.img && entry.natural && !entry.broken;
  if (usarIcone) {
    const base = ativo ? ICONE_TAMANHO.DESTAQUE : ICONE_TAMANHO.BASE;
    const { width, height } = iconSizePreservingAspect(entry.natural.w, entry.natural.h, base);
    entry.img.style.display = "block";
    entry.img.style.width = `${width}px`;
    entry.img.style.height = `${height}px`;
    entry.img.style.outline = ativo ? `3px solid ${CORES_ESTADO[estado]}` : "none";
    entry.img.style.borderRadius = "4px";
    entry.dot.style.display = "none";
  } else {
    if (entry.img) entry.img.style.display = "none";
    const size = ativo ? 20 : 16;
    entry.dot.style.display = "block";
    entry.dot.style.width = `${size}px`;
    entry.dot.style.height = `${size}px`;
    entry.dot.style.background = CORES_ESTADO[estado];
  }
}

export default function SelecaoDepositoMapa({ cochoCoords, depositoSelecionadoId, onSelect, onClose }) {
  const empresaSelecionadaId = useEmpresaSelecionadaId();
  const mapRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const mapLibrePronta = useMapLibrePronta();
  const mapInstanceRef = useRef(/** @type {import('maplibre-gl').Map | null} */ (null));
  const disposeRef = useRef(/** @type {(() => void) | null} */ (null));
  const markersRef = useRef(/** @type {Map<unknown, any>} */ (new Map()));
  const cochoMarkerRef = useRef(/** @type {import('maplibre-gl').Marker | null} */ (null));
  const didFitRef = useRef(false);
  const mountedRef = useRef(true);
  const onSelectRef = useRef(onSelect);
  const estadoRef = useRef({ selecionadoId: /** @type {unknown} */ (null), destaqueId: /** @type {unknown} */ (null) });
  // Último id emitido por onSelect: dupla ativação rápida no mesmo depósito não reemite.
  const ultimoEmitidoRef = useRef(/** @type {unknown} */ (depositoSelecionadoId ?? null));

  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState(/** @type {string | null} */ (null));
  const [mapEpoch, setMapEpoch] = useState(0);
  const [hoveredDepositoId, setHoveredDepositoId] = useState(/** @type {unknown} */ (null));
  const [satNote] = useState(() => {
    const sat = getSatelliteProvider();
    return sat.configured ? null : mensagemSateliteNaoConfigurado();
  });

  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  useEffect(() => {
    ultimoEmitidoRef.current = depositoSelecionadoId ?? null;
  }, [depositoSelecionadoId]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // cochoCoords chega como objeto novo a cada render do caller: derivar chave estável.
  const cocho = parseVertex(cochoCoords);
  const cochoKey = cocho ? `${cocho.lat},${cocho.lng}` : "";
  const cochoEstavel = useMemo(() => cocho, [cochoKey]);

  const suplementacaoQuery = useQuery({
    queryKey: ["pontos-suplementacao-mapa-selecao", empresaSelecionadaId],
    queryFn: async () => {
      const all = await listarPontosSuplementacaoDaEmpresa(empresaSelecionadaId);
      return all.filter((ponto) => ponto.empresa_id === empresaSelecionadaId && ponto.status === "Ativo");
    },
    enabled: !!empresaSelecionadaId,
  });

  const referenciaQuery = useQuery({
    queryKey: ["pontos-referencia-mapa-selecao", empresaSelecionadaId],
    queryFn: async () => {
      const all = await listarPontosDaEmpresa(empresaSelecionadaId);
      return all.filter((ponto) => ponto.empresa_id === empresaSelecionadaId && ponto.ativo !== false);
    },
    enabled: !!empresaSelecionadaId,
  });

  const pontosSuplementacao = suplementacaoQuery.data;
  const pontosReferencia = referenciaQuery.data;
  const depositos = useMemo(
    () => buildDepositos(pontosSuplementacao || [], pontosReferencia || [], empresaSelecionadaId),
    [pontosSuplementacao, pontosReferencia, empresaSelecionadaId]
  );

  // Seleção recebida do formulário só conta se existir na lista da empresa atual.
  const depositoSelecionado = resolverDepositoSelecionado(depositos, depositoSelecionadoId);
  const selecionadoEfetivoId = depositoSelecionado ? depositoSelecionado.id : null;
  const destaqueId = hoveredDepositoId ?? selecionadoEfetivoId;
  const depositoEmDestaque = depositos.find((d) => mesmoId(d.id, destaqueId)) || null;
  const distanciaMetros = depositoEmDestaque
    ? distanciaCochoDeposito(cochoEstavel, depositoEmDestaque.coords)
    : null;

  const carregandoDados = suplementacaoQuery.isLoading || referenciaQuery.isLoading;
  const erroDados = suplementacaoQuery.isError || referenciaQuery.isError;

  // Troca de empresa: refaz fit e limpa hover (dados antigos já saem pela queryKey).
  useEffect(() => {
    didFitRef.current = false;
    setHoveredDepositoId(null);
  }, [empresaSelecionadaId]);

  const clearDepositoMarkers = useCallback(() => {
    markersRef.current.forEach((entry) => {
      entry.dead = true;
      if (entry.img) {
        entry.img.onload = null;
        entry.img.onerror = null;
      }
      entry.cleanup?.();
      try {
        entry.marker.remove();
      } catch {
        /* best-effort */
      }
    });
    markersRef.current.clear();
  }, []);

  const disposeMap = useCallback(() => {
    clearDepositoMarkers();
    try {
      cochoMarkerRef.current?.remove();
    } catch {
      /* best-effort */
    }
    cochoMarkerRef.current = null;
    disposeRef.current?.();
    disposeRef.current = null;
    mapInstanceRef.current = null;
    if (mountedRef.current) setMapReady(false);
  }, [clearDepositoMarkers]);

  // Instância única; recriada só por retry (mapEpoch).
  useEffect(() => {
    // D-PROD-426: a biblioteca do mapa carrega só agora (fora do pacote inicial).
    if (!mapLibrePronta) return undefined;
    let cancelled = false;
    setMapReady(false);
    setMapError(null);
    didFitRef.current = false;

    const boot = () => {
      if (cancelled || !mapRef.current || !mountedRef.current) return;
      let created;
      try {
        created = createEditorMap(mapRef.current, {
          basemapId: BASEMAP_IDS.RUAS,
          center: cochoEstavel || CENTRO_PADRAO,
          zoom: 17,
        });
      } catch (err) {
        if (mountedRef.current) setMapError(mensagemFalhaMapa(err, t("inventory.falhaAoCriarOMapa", "Falha ao criar o mapa.")));
        return;
      }
      const map = created.map;
      mapInstanceRef.current = map;

      const onLoad = () => {
        if (cancelled || created.getCancelled() || !mountedRef.current) return;
        try {
          ensureDepositoLayers(map);
          try {
            map.resize();
          } catch {
            /* ignore */
          }
          setMapReady(true);
        } catch (err) {
          if (mountedRef.current) setMapError(err?.message || t("inventory.falhaAoPrepararCamadas", "Falha ao preparar camadas"));
        }
      };
      const onError = (e) => {
        if (cancelled || !mountedRef.current) return;
        // D-PROD-294: sem internet o mapa abre com o fundo local; não é falha.
        if (created?.erroContornado?.()) return;
        const msg = e?.error?.message || e?.message || "Erro de estilo/tiles";
        if (/style|tile|fetch|network|xhr|401|403|404/i.test(String(msg))) {
          setMapError(t("inventory.falhaAoCarregarOEstiloOuTiles", "Falha ao carregar o estilo ou tiles do mapa. Tente novamente."));
        }
      };
      map.on("load", onLoad);
      map.on("error", onError);

      disposeRef.current = () => {
        try {
          map.off("load", onLoad);
          map.off("error", onError);
        } catch {
          /* ignore */
        }
        created.dispose();
      };
    };

    const tt = window.setTimeout(boot, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(tt);
      disposeMap();
    };
    // cochoEstavel só define o centro inicial; mudança posterior não recria o mapa.
  }, [mapEpoch, disposeMap, mapLibrePronta]);

  // Marcador do cocho.
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !mapReady) return undefined;
    if (!cochoEstavel) return undefined;
    const el = document.createElement("div");
    el.setAttribute("role", "img");
    el.setAttribute("aria-label", t("inventory.cocho", "Cocho"));
    el.style.cssText = `width:20px;height:20px;border-radius:9999px;background:${DEPOSITO_CORES.COCHO};border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.5);`;
    const marker = new maplibregl.Marker({ element: el, anchor: "center" })
      .setLngLat([cochoEstavel.lng, cochoEstavel.lat])
      .addTo(map);
    cochoMarkerRef.current = marker;
    return () => {
      try {
        marker.remove();
      } catch {
        /* ignore */
      }
      if (cochoMarkerRef.current === marker) cochoMarkerRef.current = null;
    };
  }, [cochoEstavel, mapReady]);

  // Marcadores de depósito: recriados só quando a lista muda.
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !mapReady) return undefined;
    clearDepositoMarkers();

    for (const deposito of depositos) {
      const el = document.createElement("button");
      el.type = "button";
      el.className = "maike-deposito-marker";
      el.setAttribute("aria-label", t("inventory.selecionarDeposito", "Selecionar depósito {{nome}}", { nome: deposito.nome_ponto || "" }).trim());
      el.title = String(deposito.nome_ponto || "");
      el.style.cssText =
        `display:flex;align-items:center;justify-content:center;min-width:${AREA_TOQUE_MIN_PX}px;min-height:${AREA_TOQUE_MIN_PX}px;padding:0;background:transparent;border:0;cursor:pointer;touch-action:manipulation;`;
      const dot = document.createElement("span");
      dot.style.cssText = "display:block;border-radius:9999px;border:2px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.5);";
      el.appendChild(dot);

      const entry = { id: deposito.id, el, dot, img: null, natural: null, broken: false, dead: false, marker: null, cleanup: null };

      if (deposito.icone_url) {
        const img = document.createElement("img");
        img.alt = "";
        img.draggable = false;
        img.style.display = "none";
        img.style.objectFit = "contain";
        img.onload = () => {
          if (entry.dead) return;
          entry.natural = { w: img.naturalWidth, h: img.naturalHeight };
          const s = estadoRef.current;
          pintarMarcador(entry, estadoDeposito(entry.id, s.selecionadoId, s.destaqueId));
        };
        img.onerror = () => {
          if (entry.dead) return;
          entry.broken = true;
          const s = estadoRef.current;
          pintarMarcador(entry, estadoDeposito(entry.id, s.selecionadoId, s.destaqueId));
        };
        img.src = deposito.icone_url;
        el.appendChild(img);
        entry.img = img;
      }

      const onClick = (ev) => {
        ev.stopPropagation();
        setHoveredDepositoId(deposito.id);
        if (mesmoId(ultimoEmitidoRef.current, deposito.id)) return;
        ultimoEmitidoRef.current = deposito.id;
        onSelectRef.current?.(deposito.id);
      };
      const onEnter = () => setHoveredDepositoId(deposito.id);
      const onLeave = () => setHoveredDepositoId((prev) => (prev === deposito.id ? null : prev));
      el.addEventListener("click", onClick);
      el.addEventListener("mouseenter", onEnter);
      el.addEventListener("mouseleave", onLeave);
      el.addEventListener("focus", onEnter);
      el.addEventListener("blur", onLeave);
      entry.cleanup = () => {
        el.removeEventListener("click", onClick);
        el.removeEventListener("mouseenter", onEnter);
        el.removeEventListener("mouseleave", onLeave);
        el.removeEventListener("focus", onEnter);
        el.removeEventListener("blur", onLeave);
      };

      const s = estadoRef.current;
      pintarMarcador(entry, estadoDeposito(entry.id, s.selecionadoId, s.destaqueId));
      entry.marker = new maplibregl.Marker({ element: el, anchor: "center" })
        .setLngLat([deposito.coords.lng, deposito.coords.lat])
        .addTo(map);
      markersRef.current.set(deposito.id, entry);
    }

    return () => clearDepositoMarkers();
  }, [depositos, mapReady, clearDepositoMarkers]);

  // Restyle sem recriar marcadores.
  useEffect(() => {
    estadoRef.current = { selecionadoId: selecionadoEfetivoId, destaqueId: hoveredDepositoId };
    markersRef.current.forEach((entry) => {
      pintarMarcador(entry, estadoDeposito(entry.id, selecionadoEfetivoId, hoveredDepositoId));
    });
  }, [selecionadoEfetivoId, hoveredDepositoId, depositos, mapReady]);

  // Linha cocho → depósito em destaque.
  const linhaDestinoCoords = depositoEmDestaque?.coords || null;
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !mapReady) return;
    setSourceData(map, DEPOSITO_SOURCE_IDS.LINHA, buildLinhaCollection(cochoEstavel, linhaDestinoCoords));
  }, [cochoEstavel, linhaDestinoCoords, mapReady]);

  // fitBounds uma vez por empresa/instância, quando há dados.
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !mapReady || didFitRef.current) return;
    if (carregandoDados) return;
    const pts = boundsLngLats(cochoEstavel, depositos);
    if (pts.length === 0) return;
    didFitRef.current = true;
    try {
      if (pts.length === 1) {
        map.jumpTo({ center: pts[0], zoom: 18 });
      } else {
        const bounds = pts.reduce((b, ll) => b.extend(ll), new maplibregl.LngLatBounds(pts[0], pts[0]));
        map.fitBounds(bounds, { padding: 60, maxZoom: 19, duration: 0 });
      }
    } catch {
      /* ignore */
    }
  }, [cochoEstavel, depositos, mapReady, carregandoDados]);

  const retryMap = () => {
    disposeMap();
    setMapError(null);
    setMapEpoch((n) => n + 1);
  };

  const retryDados = () => {
    if (suplementacaoQuery.isError) suplementacaoQuery.refetch();
    if (referenciaQuery.isError) referenciaQuery.refetch();
  };

  return (
    <div className="fixed inset-0 z-50 bg-[var(--ds-superficie)]">
      <div className="relative h-full w-full">
        <div ref={mapRef} data-testid="deposito-map" className="absolute inset-0 bg-[var(--ds-superficie-3)] touch-manipulation" />

        {!mapReady && !mapError && (
          <div className="absolute inset-0 z-10 flex items-center justify-center bg-white/70 pointer-events-none">
            <span className="text-sm font-semibold text-[var(--ds-texto)]">{t("inventory.carregandoMapa", "Carregando mapa…")}</span>
          </div>
        )}

        {mapError && (
          <div role="alert" className="absolute inset-x-4 top-1/3 z-30 mx-auto max-w-md space-y-2 rounded-[var(--ds-r-campo)] bg-[var(--ds-superficie)] p-4 shadow-[var(--ds-s2)]">
            <p className="text-sm font-semibold text-[var(--ds-texto)]">{t("inventory.mapaIndisponivel", "Mapa indisponível")}</p>
            <p className="text-xs text-[var(--ds-texto-2)]">{mapError}</p>
            <Button type="button" onClick={retryMap} className="w-full">
              {t("common.tentarNovamente", "Tentar novamente")}
            </Button>
          </div>
        )}

        <Button
          onClick={onClose}
          variant="secondary"
          size="icon"
          aria-label={t("inventory.fecharSelecaoDeDeposito", "Fechar seleção de depósito")}
          className="ds-botao--mapa absolute left-4 z-20 h-12 w-12 rounded-full bg-white/90 shadow-[var(--ds-s2)] backdrop-blur-sm hover:bg-[var(--ds-superficie)] ds-cor-cheia max-md:bg-[var(--ds-superficie)] max-md:backdrop-blur-none"
          style={{ top: "max(1rem, env(safe-area-inset-top))" }}
        >
          <X className="h-6 w-6 text-[var(--ds-texto)]" />
        </Button>

        <div
          className="absolute right-4 z-20 w-[min(280px,calc(100vw-6rem))] max-h-[50vh] space-y-2 overflow-y-auto rounded-[var(--ds-r-campo)] border bg-white/95 p-3 shadow-[var(--ds-s2)] backdrop-blur-sm ds-cor-cheia max-md:bg-[var(--ds-superficie)] max-md:backdrop-blur-none"
          style={{ top: "max(1rem, env(safe-area-inset-top))" }}
        >
          <div>
            <p className="text-xs font-bold uppercase text-[var(--ds-texto)]">{t("inventory.selecionarDepositoNoMapa", "Selecionar depósito no mapa")}</p>
            <p className="text-xs text-[var(--ds-texto-2)]">{t("inventory.toqueEmUmDepositoParaVincularAo", "Toque em um depósito para vincular ao cocho.")}</p>
          </div>

          <div className="space-y-1 rounded-[var(--ds-r-campo)] border border-[var(--ds-borda)] bg-[var(--ds-superficie-2)] p-2 text-xs">
            <div className="flex items-center gap-2 text-[var(--ds-texto)]"><span className="h-2 w-2 rounded-full bg-emerald-600" /> {t("inventory.cocho", "Cocho")}</div>
            <div className="flex items-center gap-2 text-[var(--ds-texto)]"><span className="h-2 w-2 rounded-full bg-red-600" /> {t("inventory.depositos", "Depósitos")}</div>
            <div className="flex items-center gap-2 text-[var(--ds-texto)]"><span className="h-2 w-2 rounded-full bg-blue-600" /> {t("inventory.selecionado", "Selecionado")}</div>
          </div>

          {!cochoEstavel && (
            <p className="text-xs text-[var(--ds-aviso-texto)]">{t("inventory.cochoSemCoordenadaValidaDistanciaIndisponivel", "Cocho sem coordenada válida — distância indisponível.")}</p>
          )}

          {carregandoDados && <p className="text-xs text-[var(--ds-texto-2)]">{t("inventory.carregandoDepositos", "Carregando depósitos…")}</p>}

          {erroDados && (
            <div role="alert" className="space-y-1 rounded-[var(--ds-r-campo)] border border-[var(--ds-erro-borda)] bg-[var(--ds-erro-fundo)] p-2 text-xs text-[var(--ds-erro)]">
              <p>{t("inventory.falhaAoCarregarDepositos", "Falha ao carregar depósitos.")}</p>
              <Button type="button" variant="outline" size="sm" className="h-7 text-xs" onClick={retryDados}>
                {t("common.tentarNovamente", "Tentar novamente")}
              </Button>
            </div>
          )}

          {!carregandoDados && !erroDados && depositos.length === 0 && (
            <p className="text-xs text-[var(--ds-texto-2)]">{t("inventory.nenhumDepositoAtivoComCoordenadasNestaEmpresa", "Nenhum depósito ativo com coordenadas nesta empresa.")}</p>
          )}

          {depositoSelecionadoId != null && depositoSelecionadoId !== "" && !depositoSelecionado && !carregandoDados && !erroDados && (
            <p data-testid="deposito-obsoleto" className="text-xs text-[var(--ds-aviso-texto)]">
              {t("inventory.oDepositoVinculadoNaoEstaDisponivelNesta", "O depósito vinculado não está disponível nesta empresa. Selecione um depósito no mapa.")}
            </p>
          )}

          {depositoEmDestaque && (
            <div data-testid="deposito-destaque" className="space-y-1 rounded-[var(--ds-r-campo)] border border-[var(--ds-aviso-borda)] bg-[var(--ds-aviso-fundo)] p-2 text-xs">
              <div className="font-semibold text-[var(--ds-aviso-texto)]">{depositoEmDestaque.nome_ponto}</div>
              {distanciaMetros !== null && (
                <div className="text-[var(--ds-aviso-texto)]">{tn("inventory.distancia", "Distância: {{distanciaMetros}}", { distanciaMetros: formatDistanciaMetros(distanciaMetros) })}</div>
              )}
            </div>
          )}

          {satNote ? <p className="text-xs text-[var(--ds-texto-2)]">{satNote}</p> : null}
        </div>

        <div
          className="absolute left-1/2 z-20 -translate-x-1/2 rounded-full border bg-white/95 px-3 py-2 shadow-[var(--ds-s2)] backdrop-blur-sm ds-cor-cheia max-md:bg-[var(--ds-superficie)] max-md:backdrop-blur-none"
          style={{ bottom: "max(1.5rem, env(safe-area-inset-bottom))" }}
        >
          <div className="flex items-center gap-2">
            <Button type="button" variant="outline" size="sm" onClick={onClose}>{t("common.cancelar", "Cancelar")}</Button>
            <Button
              type="button"
              size="sm"
              disabled={!depositoSelecionado || carregandoDados || erroDados}
              onClick={onClose}
            >
              <Check className="mr-1.5 h-3.5 w-3.5" /> {t("inventory.confirmado", "Confirmado")}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
