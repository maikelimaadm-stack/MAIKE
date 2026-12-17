import React, { useCallback, useEffect, useRef, useState } from "react";
import { listarAreasAtivas, atualizarArea, renumerarAreas } from "@/services/mapaService";
import { mensagemErroRenumeracao } from "@/domain/areas/mensagemErroRenumeracao";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { X, CheckSquare, Palette, Layers, Flag } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toast } from "sonner";
import { useEmpresaSelecionadaId } from "@/hooks/useEmpresaSelecionadaId";
import {
  BASEMAP_IDS,
  CENTRO_PADRAO,
  getSatelliteProvider,
  mensagemSateliteNaoConfigurado,
} from "@/lib/maplibre/basemap.js";
import { createEditorMap, maplibregl, setSourceData } from "@/lib/maplibre/lifecycle.js";
import {
  SELECAO_LAYER_IDS,
  SELECAO_SOURCE_IDS,
  buildColorBatchPayload,
  buildSelecaoAreasCollection,
  ensureSelecaoAreasLayers,
  planRenumeracao,
  summarizeBatchResults,
  syncSelectedIds,
} from "@/lib/maplibre/selecaoAreasMapa.js";
import { mensagemFalhaMapa } from "@/lib/maplibre/falhaWebGL";
import { planejarLoteUsoCultura, textoDasIgnoradas } from "@/domain/areas/loteUsoCulturaAreas";
import { invalidarCachesDoMapa } from "@/components/mapa/invalidarCachesMapa";
import { useMapLibrePronta } from "@/lib/maplibre/carregarMapLibre.js";
import FolhaDeMenu from "@/components/common/FolhaDeMenu";
import MobileSheet, { useCelular } from "@/components/common/MobileSheet";
import { B1Apoio, B1LinhaEscolha, B1LinhaTexto, B1LinhasGrupo, B1LinhasTela } from "@/components/cadastro/base1/B1Linhas";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";

// R17: o ✓ do topo da folha vem da biblioteca única.
const Concluir = ICONE_DA_ACAO.salvar.web;

const CORES_DISPONIVEIS = [
  { nome: "Branco", cor: "#f8f9fa" },
  { nome: "Cinza claro", cor: "#d8dee2" },
  { nome: "Preto", cor: "#2c303e" },
  { nome: "Azul escuro", cor: "#0d67ad" },
  { nome: "Azul celeste", cor: "#61aad9" },
  { nome: "Amarelo", cor: "#efcb19" },
  { nome: "Verde claro", cor: "#92ca25" },
  { nome: "Laranja", cor: "#f5a01b" },
  { nome: "Roxo", cor: "#966fe1" },
];

const TIPOS_USO = ["Pastagem", "Agricultura", "Reserva", "APP", "Infraestrutura"];
/** As ações em lote, na ordem do menu (o da página e o do sistema no iPhone usam esta lista). */
const ACOES_EM_LOTE = [
  { id: "aproveitamento", rotulo: "Definir Aproveitamento", Icone: CheckSquare },
  { id: "uso", rotulo: "Definir Tipo de Uso", Icone: Flag },
  { id: "cultura", rotulo: "Definir Tipo de Cultura", Icone: Flag },
  { id: "cor", rotulo: "Definir Cor", Icone: Palette },
  { id: "renumerar", rotulo: "Reatribuir Códigos", Icone: Layers },
];
const APROVEITAMENTO = ["Alta", "Média", "Baixa"];
const TIPOS_CULTURAS = [
  "Brachiaria", "Mombaça", "Tanzânia", "Tifton", "Piatã", "Marandu", "Panicum", "Elefante",
  "Milho", "Soja", "Sorgo", "Arroz", "Trigo", "Cevada", "Cana-de-açúcar", "Algodão",
  "Feijão", "Girassol", "Aveia", "Café", "Eucalipto", "Floresta", "Outros",
];
/** No celular (modelo Base1): o título da folha, o nome do campo e as opções de cada ação em lote. */
const TITULO_DA_ACAO = { aproveitamento: "Definir Aproveitamento", uso: "Definir Tipo de Uso", cultura: "Definir Tipo de Cultura", cor: "Definir Cor no Mapa", renumerar: "Reatribuir Códigos" };
const ROTULO_DO_CAMPO = { aproveitamento: "Aproveitamento", uso: "Tipo de Uso", cultura: "Tipo de Cultura", cor: "Cor" };
const OPCOES_DA_ACAO = { aproveitamento: APROVEITAMENTO, uso: TIPOS_USO, cultura: TIPOS_CULTURAS };

/**
 * Seleção / lote de áreas — MapLibre M2-B2.
 *
 * API pública (congelada):
 * `<SelecaoAreasMapa onClose selectedIds={[]} selectionMode={false} onConfirmSelection={null} />`
 *
 * @param {{
 *   onClose?: () => void,
 *   selectedIds?: Array<string|number>,
 *   selectionMode?: boolean,
 *   onConfirmSelection?: ((ids: string[]) => void) | null,
 * }} props
 */
export default function SelecaoAreasMapa({
  onClose,
  selectedIds = [],
  selectionMode = false,
  onConfirmSelection = null,
}) {
  const mapRef = useRef(null);
  const mapLibrePronta = useMapLibrePronta();
  const mapInstanceRef = useRef(null);
  const disposeRef = useRef(null);
  const labelMarkersRef = useRef([]);
  const selecionadosRef = useRef(new Set());
  const userTouchedRef = useRef(false);
  const didFitBoundsRef = useRef(false);
  const confirmedRef = useRef(false);
  const areasRef = useRef(/** @type {object[]} */ ([]));
  const mountedRef = useRef(true);

  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState(/** @type {string | null} */ (null));
  const [mapEpoch, setMapEpoch] = useState(0);
  const [selectionTick, setSelectionTick] = useState(0);
  const [batchType, setBatchType] = useState(/** @type {string | null} */ (null));
  const [menuDeAcoes, setMenuDeAcoes] = useState(false);
  const celular = useCelular();
  const [batchValue, setBatchValue] = useState("");
  const [startNumber, setStartNumber] = useState("");
  /** Abre a janela da ação escolhida no menu, com o valor de partida de sempre. */
  const acaoEmLote = (/** @type {string} */ id) => {
    setMenuDeAcoes(false);
    setBatchType(id);
    if (id === "aproveitamento") setBatchValue("Alta");
    else if (id === "uso") setBatchValue("Pastagem");
    else if (id === "cultura") setBatchValue("Brachiaria");
    else if (id === "cor") setBatchValue(CORES_DISPONIVEIS[4].cor);
    else if (id === "renumerar") setStartNumber("1");
  };
  const [batchBusy, setBatchBusy] = useState(false);
  const [satNote] = useState(() => {
    const sat = getSatelliteProvider();
    return sat.configured ? null : mensagemSateliteNaoConfigurado();
  });

  const queryClient = useQueryClient();
  const empresaId = useEmpresaSelecionadaId();

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  // Preselect: sincroniza props sem resetar toggles da sessão
  useEffect(() => {
    const { next, changed } = syncSelectedIds(selecionadosRef.current, selectedIds, {
      userTouched: userTouchedRef.current,
    });
    selecionadosRef.current = next;
    if (changed) setSelectionTick((n) => n + 1);
  }, [selectedIds]);

  const { data: areas = [] } = useQuery({
    queryKey: ["areas", empresaId],
    queryFn: async () => listarAreasAtivas(empresaId),
    enabled: !!empresaId,
  });

  useEffect(() => {
    areasRef.current = areas;
  }, [areas]);

  const clearLabels = useCallback(() => {
    labelMarkersRef.current.forEach((m) => {
      try {
        m.remove();
      } catch {
        /* best-effort */
      }
    });
    labelMarkersRef.current = [];
  }, []);

  const applyFeatureStates = useCallback((map) => {
    if (!map) return;
    for (const area of areasRef.current || []) {
      if (area?.id == null) continue;
      const id = String(area.id);
      try {
        map.setFeatureState(
          { source: SELECAO_SOURCE_IDS.AREAS, id },
          { selected: selecionadosRef.current.has(id) }
        );
      } catch {
        /* ignore missing feature */
      }
    }
  }, []);

  const disposeMap = useCallback(() => {
    clearLabels();
    disposeRef.current?.();
    disposeRef.current = null;
    mapInstanceRef.current = null;
    if (mountedRef.current) setMapReady(false);
  }, [clearLabels]);

  // Mapa MapLibre — uma instância; dispose no unmount / retry
  useEffect(() => {
    // D-PROD-426: a biblioteca do mapa carrega só agora (fora do pacote inicial).
    if (!mapLibrePronta) return undefined;
    let cancelled = false;
    setMapReady(false);
    setMapError(null);
    didFitBoundsRef.current = false;

    const boot = () => {
      if (cancelled || !mapRef.current || !mountedRef.current) return;
      let created;
      try {
        created = createEditorMap(mapRef.current, {
          basemapId: BASEMAP_IDS.RUAS,
          center: CENTRO_PADRAO,
          zoom: 14,
        });
      } catch (err) {
        if (mountedRef.current) {
          setMapError(mensagemFalhaMapa(err, "Falha ao criar o mapa."));
        }
        return;
      }

      mapInstanceRef.current = created.map;
      const map = created.map;

      const onLoad = () => {
        if (cancelled || created.getCancelled() || !mountedRef.current) return;
        try {
          ensureSelecaoAreasLayers(map);
          try {
            map.resize();
          } catch {
            /* ignore */
          }
          setMapReady(true);
        } catch (err) {
          if (mountedRef.current) {
            setMapError(err?.message || "Falha ao preparar camadas");
          }
        }
      };

      const onError = (e) => {
        if (cancelled || !mountedRef.current) return;
        // D-PROD-294: sem internet o mapa abre com o fundo local; não é falha.
        if (created?.erroContornado?.()) return;
        const msg = e?.error?.message || e?.message || "Erro de estilo/tiles";
        if (/style|tile|fetch|network|xhr|401|403|404/i.test(String(msg))) {
          setMapError("Falha ao carregar o estilo ou tiles do mapa. Tente novamente.");
        }
      };

      map.on("load", onLoad);
      map.on("error", onError);

      const resizeTimers = [40, 200, 450].map((ms) =>
        window.setTimeout(() => {
          if (cancelled || !mapInstanceRef.current) return;
          try {
            mapInstanceRef.current.resize();
          } catch {
            /* ignore */
          }
        }, ms)
      );

      disposeRef.current = () => {
        resizeTimers.forEach((id) => window.clearTimeout(id));
        try {
          map.off("load", onLoad);
          map.off("error", onError);
        } catch {
          /* ignore */
        }
        created.dispose();
      };
    };

    const t = window.setTimeout(boot, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(t);
      disposeMap();
    };
  }, [mapEpoch, disposeMap, mapLibrePronta]);

  // Clique: toggle seleção (sem double-fire — um handler)
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !mapReady) return undefined;

    const onClick = (e) => {
      const feats = map.queryRenderedFeatures(e.point, {
        layers: [SELECAO_LAYER_IDS.AREAS_FILL],
      });
      const rawId = feats[0]?.properties?.id ?? feats[0]?.id;
      if (rawId == null) return;
      const id = String(rawId);
      userTouchedRef.current = true;
      const set = selecionadosRef.current;
      if (set.has(id)) set.delete(id);
      else set.add(id);
      try {
        map.setFeatureState(
          { source: SELECAO_SOURCE_IDS.AREAS, id },
          { selected: set.has(id) }
        );
      } catch {
        /* ignore */
      }
      setSelectionTick((n) => n + 1);
    };

    map.on("click", onClick);
    map.getCanvas().style.cursor = "pointer";
    return () => {
      map.off("click", onClick);
      try {
        map.getCanvas().style.cursor = "";
      } catch {
        /* ignore */
      }
    };
  }, [mapReady]);

  // Redesenho GeoJSON + labels; fitBounds só na 1ª vez
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !mapReady) return;

    const fc = buildSelecaoAreasCollection(areas);
    setSourceData(map, SELECAO_SOURCE_IDS.AREAS, fc);

    // feature-state após setData (próximo frame)
    window.requestAnimationFrame(() => applyFeatureStates(map));

    clearLabels();
    for (const f of fc.features) {
      const lat = f.properties?.labelLat;
      const lng = f.properties?.labelLng;
      if (typeof lat !== "number" || typeof lng !== "number") continue;
      const el = document.createElement("div");
      el.className =
        "pointer-events-none whitespace-nowrap text-xs font-bold uppercase tracking-[0.02em] text-white";
      el.textContent = String(f.properties?.nome || "ÁREA");
      const marker = new maplibregl.Marker({ element: el, anchor: "center" })
        .setLngLat([lng, lat])
        .addTo(map);
      labelMarkersRef.current.push(marker);
    }

    if (!didFitBoundsRef.current && fc.features.length > 0) {
      /** @type {[number, number][]} */
      const lngLats = [];
      for (const f of fc.features) {
        const ring = f.geometry?.type === "Polygon" ? f.geometry.coordinates?.[0] : null;
        if (!Array.isArray(ring)) continue;
        for (const pair of ring) {
          if (Array.isArray(pair) && pair.length >= 2) lngLats.push([pair[0], pair[1]]);
        }
      }
      if (lngLats.length > 0) {
        const bounds = lngLats.reduce(
          (b, ll) => b.extend(ll),
          new maplibregl.LngLatBounds(lngLats[0], lngLats[0])
        );
        try {
          map.fitBounds(bounds, { padding: 50, maxZoom: 17, duration: 0 });
          didFitBoundsRef.current = true;
        } catch {
          map.jumpTo({ center: lngLats[0], zoom: 14 });
          didFitBoundsRef.current = true;
        }
      }
    }

    try {
      map.resize();
    } catch {
      /* ignore */
    }
  }, [areas, mapReady, clearLabels, applyFeatureStates]);

  // Reaplica selected state quando tick muda (toggle) sem refit
  useEffect(() => {
    const map = mapInstanceRef.current;
    if (!map || !mapReady) return;
    applyFeatureStates(map);
  }, [selectionTick, mapReady, applyFeatureStates]);

  // Lista de áreas daqui e do cadastro + leituras do Mapa Geral ('mapa-cache').
  const invalidateAreas = () => {
    void invalidarCachesDoMapa(queryClient, ["areas"]);
  };

  const aplicarLote = async () => {
    if (batchBusy) return;
    const ids = Array.from(selecionadosRef.current);
    if (ids.length === 0) {
      toast.error("Selecione áreas no mapa");
      return;
    }

    setBatchBusy(true);
    try {
      /** @type {Promise<unknown>[]} */
      const jobs = [];
      /** Áreas que a regra do cadastro deixou de fora (uso/cultura). */
      let avisoIgnoradas = "";

      if (batchType === "aproveitamento") {
        for (const id of ids) {
          jobs.push(atualizarArea(id, { aproveitamento_classificacao: batchValue }));
        }
      } else if (batchType === "uso" || batchType === "cultura") {
        // Mesma regra do cadastro: uso e cultura andam juntos (em Infraestrutura o
        // tipo_pastagem guarda o tipo da infraestrutura) — combinação inválida fica de fora.
        const plano = planejarLoteUsoCultura({ areas: areasRef.current, ids, tipo: batchType, valor: batchValue });
        if (plano.erro) {
          toast.error(plano.erro);
          return;
        }
        avisoIgnoradas = textoDasIgnoradas(plano.ignoradas);
        for (const { id, dados } of plano.aplicar) {
          jobs.push(atualizarArea(id, dados));
        }
      } else if (batchType === "cor") {
        if (!batchValue) {
          toast.error("Selecione uma cor");
          return;
        }
        for (const id of ids) {
          const area = areasRef.current.find((a) => String(a.id) === String(id));
          if (!area) {
            jobs.push(Promise.reject(new Error(`Área ${id} não encontrada`)));
            continue;
          }
          jobs.push(atualizarArea(id, buildColorBatchPayload(area, batchValue)));
        }
      } else {
        return;
      }

      const results = await Promise.allSettled(jobs);
      const summary = summarizeBatchResults(results);

      if (summary.allOk && avisoIgnoradas) {
        // Parte da seleção não aceitava a alteração: aplica no resto e mantém a seleção.
        toast.success(`Atualizado (${summary.ok})`);
        toast.error(avisoIgnoradas);
        setBatchType(null);
        setBatchValue("");
        invalidateAreas();
      } else if (summary.allOk) {
        toast.success(`Atualizado (${summary.ok})`);
        setBatchType(null);
        setBatchValue("");
        selecionadosRef.current.clear();
        userTouchedRef.current = false;
        setSelectionTick((n) => n + 1);
        invalidateAreas();
      } else if (summary.partial) {
        toast.error(
          `Atualização parcial: ${summary.ok} ok, ${summary.fail} falharam. Seleção preservada.`
        );
        invalidateAreas();
      } else {
        toast.error("Falha ao aplicar alterações");
      }
    } catch {
      toast.error("Falha ao aplicar alterações");
    } finally {
      setBatchBusy(false);
    }
  };

  const aplicarRenumeracao = async () => {
    if (batchBusy) return;
    const ids = Array.from(selecionadosRef.current);
    const start = Number.parseInt(startNumber || "1", 10);
    const planned = planRenumeracao(areasRef.current, ids, start);
    if (planned.ok !== true) {
      toast.error(planned.reason || "Renumeração inválida");
      return;
    }
    const plan = planned.plan;
    // A renumeração é só online (não tem fila offline): avisa antes de tentar.
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      toast.error("Reatribuir códigos precisa de conexão com a internet. Tente de novo quando estiver online.");
      return;
    }

    setBatchBusy(true);
    try {
      // Uma operação só, atômica no servidor (POST /areas-pastagem/renumerar): troca 1↔2
      // entre áreas da seleção funciona, e uma recusa não deixa códigos pela metade.
      await renumerarAreas(plan);
      toast.success("Códigos reatribuídos");
      setBatchType(null);
      setStartNumber("");
      selecionadosRef.current.clear();
      userTouchedRef.current = false;
      setSelectionTick((n) => n + 1);
      invalidateAreas();
    } catch (erro) {
      toast.error(`${mensagemErroRenumeracao(erro)} Seleção preservada.`);
      invalidateAreas();
    } finally {
      setBatchBusy(false);
    }
  };

  const handleConfirmSelection = () => {
    if (confirmedRef.current) return;
    const ids = Array.from(selecionadosRef.current);
    if (ids.length === 0) {
      toast.error("Selecione áreas no mapa");
      return;
    }
    confirmedRef.current = true;
    onConfirmSelection?.(ids);
  };

  const retryMap = () => {
    disposeMap();
    setMapError(null);
    setMapEpoch((n) => n + 1);
  };

  const selectedCount = selecionadosRef.current.size;

  return (
    <div className="fixed inset-0 z-50 bg-[var(--ds-bg)]">
      <div ref={mapRef} className="absolute inset-0 touch-manipulation" />

      {!mapReady && !mapError && (
        <div className="absolute inset-0 flex items-center justify-center bg-white/70 z-10 pointer-events-none">
          <span className="text-sm font-semibold text-[var(--ds-texto-2)]">Carregando mapa…</span>
        </div>
      )}

      {mapError && (
        <div className="absolute inset-x-4 top-1/3 z-30 mx-auto max-w-md space-y-2 rounded-[var(--ds-r-painel)] bg-[var(--ds-superficie)] p-4 shadow-[var(--ds-s2)]">
          <p className="text-sm font-semibold text-[var(--ds-texto)]">Mapa indisponível</p>
          <p className="text-xs text-[var(--ds-texto-2)]">{mapError}</p>
          {satNote ? <p className="text-xs text-[var(--ds-texto-3)]">{satNote}</p> : null}
          <Button type="button" onClick={retryMap} className="w-full">
            Tentar novamente
          </Button>
        </div>
      )}

      <Button
        onClick={onClose}
        variant="secondary"
        size="icon"
        aria-label="Fechar"
        className="ds-botao--mapa inline-flex items-center justify-center gap-2 whitespace-nowrap text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 text-secondary-foreground absolute top-1 left-1 z-20 rounded-full bg-[var(--ds-superficie)] shadow-[var(--ds-s-flutuante)] hover:bg-[var(--ds-superficie-2)]"
      >
        <X className="w-5 h-5 text-[var(--ds-texto)]" />
      </Button>

      {selectionMode ? (
        <div className="absolute top-4 right-4 z-20 rounded-[var(--ds-r-campo)] bg-white/95 ds-cor-cheia max-md:bg-[var(--ds-superficie)] max-md:backdrop-blur-none px-3 py-2 text-xs text-[var(--ds-texto)] shadow-[var(--ds-s-flutuante)] max-w-[min(90vw,18rem)]">
          Clique nas áreas do mapa para vincular ao cocho
          {selectedCount > 0 ? ` · ${selectedCount} selecionada(s)` : ""}
          {satNote ? (
            <div className="mt-1 text-xs text-[var(--ds-texto-3)]">
              Basemap: ruas (OpenFreeMap). Legado usava satélite.
            </div>
          ) : null}
        </div>
      ) : (
        <div className="absolute top-4 right-4 z-20 flex flex-col items-end gap-2">
          {/* D-PROD-495: no celular as ações abrem na folha de menu (igual no app e no site), com as mesmas ações. */}
          <DropdownMenu open={menuDeAcoes && !celular} onOpenChange={setMenuDeAcoes}>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm" className="ds-botao--mapa bg-white/90 ds-cor-cheia max-md:bg-[var(--ds-superficie)] max-md:backdrop-blur-none">
                <Layers className="w-3.5 h-3.5 mr-2" /> Ações em Lote
                {selectedCount > 0 ? ` (${selectedCount})` : ""}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {ACOES_EM_LOTE.map((a) => (
                <React.Fragment key={a.id}>
                  <DropdownMenuItem onClick={() => acaoEmLote(a.id)} className="cursor-pointer">
                    <a.Icone className="w-4 h-4 mr-2" /> {a.rotulo}
                  </DropdownMenuItem>
                </React.Fragment>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <FolhaDeMenu
            aberta={celular && menuDeAcoes}
            aoFechar={() => setMenuDeAcoes(false)}
            titulo="Ações em Lote"
            itens={ACOES_EM_LOTE.map((a) => ({ id: a.id, titulo: a.rotulo }))}
            iconeDe={(id) => {
              const Icone = ACOES_EM_LOTE.find((a) => a.id === id)?.Icone;
              return Icone ? <Icone aria-hidden="true" /> : null;
            }}
            aoEscolher={acaoEmLote}
            testId="acoes-em-lote"
          />
          {satNote ? (
            <div className="rounded-[var(--ds-r-campo)] bg-white/90 ds-cor-cheia max-md:bg-[var(--ds-superficie)] max-md:backdrop-blur-none px-2 py-1 text-xs text-[var(--ds-texto-3)] shadow-[var(--ds-s-flutuante)] max-w-[14rem] text-right">
              Ruas (OpenFreeMap). {satNote}
            </div>
          ) : null}
        </div>
      )}

      {selectionMode && (
        <div className="absolute bottom-4 right-4 z-20 flex items-center gap-2" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
          <Button type="button" variant="outline" size="sm" className="ds-botao--mapa bg-white/95 ds-cor-cheia max-md:bg-[var(--ds-superficie)] max-md:backdrop-blur-none" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={handleConfirmSelection}
          >
            Usar áreas selecionadas
          </Button>
        </div>
      )}

      {celular ? (
        // MODELO BASE1 DO CELULAR (D-PROD-593): a ação em lote abre na folha com o ✓ do topo (o "Aplicar") e o campo
        // é a linha do modelo (escolha em linha de escolha, nunca botões lado a lado).
        <MobileSheet
          open={!selectionMode && !!batchType}
          onClose={() => {
            setBatchType(null);
            setBatchValue("");
          }}
          label={TITULO_DA_ACAO[batchType] || "Ações em Lote"}
          title={TITULO_DA_ACAO[batchType] || "Ações em Lote"}
          headerAction={
            <button
              type="button"
              className="mk-sheet__new mk-sheet__new--salvar"
              aria-label="Aplicar"
              title="Aplicar"
              data-testid="acao-em-lote-aplicar"
              disabled={batchBusy || (batchType === "cor" && !batchValue) || (batchType === "renumerar" && !startNumber)}
              onClick={batchType === "renumerar" ? aplicarRenumeracao : aplicarLote}
            >
              <Concluir size={22} aria-hidden />
            </button>
          }
        >
          <B1LinhasTela data-testid="acao-em-lote-folha">
            {batchType && batchType !== "renumerar" ? (
              <B1LinhasGrupo>
                <B1LinhaEscolha
                  rotulo={ROTULO_DO_CAMPO[batchType]}
                  valor={batchValue}
                  opcoes={(batchType === "cor" ? CORES_DISPONIVEIS.map((c) => ({ id: c.cor, rotulo: c.nome })) : (OPCOES_DA_ACAO[batchType] || []).map((v) => ({ id: v, rotulo: v })))}
                  onEscolher={setBatchValue}
                  obrigatorio
                  testId={`acao-em-lote-${batchType}`}
                />
              </B1LinhasGrupo>
            ) : null}
            {batchType === "renumerar" ? (
              <>
                <B1LinhasGrupo>
                  <B1LinhaTexto
                    rotulo="Iniciar numeração a partir de"
                    modo="numeric"
                    valor={startNumber}
                    onMudar={(v) => setStartNumber(v.replace(/[^0-9]/g, ""))}
                    testId="acao-em-lote-inicio"
                  />
                </B1LinhasGrupo>
                <B1Apoio>
                  As áreas selecionadas serão ordenadas por Nome (A→Z) e receberão códigos sequenciais.
                  Conflitos com códigos existentes abortam sem aplicar.
                </B1Apoio>
              </>
            ) : null}
          </B1LinhasTela>
        </MobileSheet>
      ) : (
      <Dialog
        open={!selectionMode && !!batchType}
        onOpenChange={(open) => {
          if (!open) {
            setBatchType(null);
            setBatchValue("");
          }
        }}
      >
        <DialogContent className="max-w-sm">
          <DialogHeader>
            <DialogTitle>
              {batchType === "aproveitamento" && "Definir Aproveitamento"}
              {batchType === "uso" && "Definir Tipo de Uso"}
              {batchType === "cultura" && "Definir Tipo de Cultura"}
              {batchType === "cor" && "Definir Cor no Mapa"}
              {batchType === "renumerar" && "Reatribuir Códigos"}
            </DialogTitle>
          </DialogHeader>
          {batchType === "aproveitamento" && (
            <div className="space-y-2">
              <Label className="block">Aproveitamento</Label>
              <Select value={batchValue} onValueChange={setBatchValue}>
                <SelectTrigger className="min-w-0">
                  <SelectValue placeholder="Selecione" />
                </SelectTrigger>
                <SelectContent>
                  {APROVEITAMENTO.map((v) => (
                    <SelectItem key={v} value={v} className="cursor-pointer">
                      {v}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" size="sm" className="shrink-0" onClick={() => setBatchType(null)}>
                  Cancelar
                </Button>
                <Button
                  size="sm"
                  onClick={aplicarLote}
                  disabled={batchBusy}
                >
                  Aplicar
                </Button>
              </div>
            </div>
          )}
          {batchType === "uso" && (
            <div className="space-y-2">
              <Label className="block">Tipo de Uso</Label>
              <Select value={batchValue} onValueChange={setBatchValue}>
                <SelectTrigger className="min-w-0">
                  <SelectValue placeholder="Selecione" />
                </SelectTrigger>
                <SelectContent>
                  {TIPOS_USO.map((v) => (
                    <SelectItem key={v} value={v} className="cursor-pointer">
                      {v}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" size="sm" className="shrink-0" onClick={() => setBatchType(null)}>
                  Cancelar
                </Button>
                <Button
                  size="sm"
                  onClick={aplicarLote}
                  disabled={batchBusy}
                >
                  Aplicar
                </Button>
              </div>
            </div>
          )}
          {batchType === "cultura" && (
            <div className="space-y-2">
              <Label className="block">Tipo de Cultura</Label>
              <Select value={batchValue} onValueChange={setBatchValue}>
                <SelectTrigger className="min-w-0">
                  <SelectValue placeholder="Selecione" />
                </SelectTrigger>
                <SelectContent>
                  {TIPOS_CULTURAS.map((v) => (
                    <SelectItem key={v} value={v} className="cursor-pointer">
                      {v}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" size="sm" className="shrink-0" onClick={() => setBatchType(null)}>
                  Cancelar
                </Button>
                <Button
                  size="sm"
                  onClick={aplicarLote}
                  disabled={batchBusy}
                >
                  Aplicar
                </Button>
              </div>
            </div>
          )}
          {batchType === "cor" && (
            <div className="space-y-3">
              <Label className="block">Cor</Label>
              <div className="grid grid-cols-5 gap-2">
                {CORES_DISPONIVEIS.map((c) => (
                  <button
                    key={c.cor}
                    type="button"
                    onClick={() => setBatchValue(c.cor)}
                    className={`h-8 rounded-[var(--ds-r-pill)] border border-[var(--ds-borda)] ${batchValue === c.cor ? "ring-2 ring-[var(--ds-acento)] ring-offset-2 ring-offset-[var(--ds-superficie)]" : ""}`}
                    style={{ backgroundColor: c.cor }}
                    title={c.nome}
                    aria-label={c.nome}
                  />
                ))}
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" size="sm" className="shrink-0" onClick={() => setBatchType(null)}>
                  Cancelar
                </Button>
                <Button
                  size="sm"
                  onClick={aplicarLote}
                  disabled={!batchValue || batchBusy}
                >
                  Aplicar
                </Button>
              </div>
            </div>
          )}
          {batchType === "renumerar" && (
            <div className="space-y-2">
              <Label className="block">Iniciar numeração a partir de</Label>
              <Input
                value={startNumber}
                onChange={(e) => setStartNumber(e.target.value.replace(/[^0-9]/g, ""))}
                placeholder="1"
              />
              <p className="text-xs text-[var(--ds-texto-3)]">
                As áreas selecionadas serão ordenadas por Nome (A→Z) e receberão códigos sequenciais.
                Conflitos com códigos existentes abortam sem aplicar.
              </p>
              <div className="flex justify-end gap-2 pt-2">
                <Button variant="outline" size="sm" className="shrink-0" onClick={() => setBatchType(null)}>
                  Cancelar
                </Button>
                <Button
                  size="sm"
                  onClick={aplicarRenumeracao}
                  disabled={!startNumber || batchBusy}
                >
                  Aplicar
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>
      )}
    </div>
  );
}
