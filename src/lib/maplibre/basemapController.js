/**
 * Controle Mapa ↔ Satélite sobre UMA instância MapLibre (D-PROD-65).
 *
 * - Mapa (ruas): estilo vetorial OpenFreeMap Liberty, carregado na criação.
 * - Satélite (preferência): camada raster da Google Map Tiles API inserida
 *   ACIMA do estilo-base e ABAIXO das camadas de negócio. Trocar de base só
 *   liga/desliga visibilidade: polígonos, desenho, histórico, centro e zoom
 *   ficam intactos (sem setStyle, sem remontar).
 * - Alternativa: `VITE_MAP_SATELLITE_STYLE_URL` (estilo licenciado), via
 *   setStyle + callback `reaplicarCamadas` da superfície.
 * - Falha (sem chave, 401/403/429, rede): volta para Mapa com estado `erro`
 *   e mensagem visível — nunca deixa "Satélite" ativo sem imagem.
 */
import { BASEMAP_IDS, getSatelliteProvider, PROVIDER_RUAS } from "./basemap.js";
import { getMapTilerKey, isAppNativo } from "@/config/runtimeConfig";
import { ATRIBUICAO_MAPTILER_TEXTO, fonteRasterMapTiler } from "./sateliteGuardado.js";
import {
  ATRIBUICAO_GOOGLE,
  SAT_LAYER_ID,
  SAT_SOURCE_ID,
  classificarFalhaMapTiles,
  descartarSessoesMapTiles,
  fonteRasterMapTiles,
  mapTilesConfigurado,
  obterSessaoMapTiles,
  textoAtribuicaoGoogle,
  urlViewportMapTiles,
} from "./googleMapTiles.js";
import { t } from "@/lib/i18n";

/** Prefixos das fontes de negócio (camadas do produto, nunca do estilo-base). */
export const PREFIXOS_FONTES_NEGOCIO = Object.freeze(["m1-", "maike-", "mg-", "selecao-", "task-", "gps-"]);

/**
 * @typedef {{
 *   basemapId: string,
 *   status: "pronto" | "carregando" | "erro",
 *   provedor: "openfreemap" | "google-map-tiles" | "maptiler" | "estilo-licenciado" | "indisponivel",
 *   mensagem: string | null,
 *   atribuicao: string | null,
 * }} EstadoBasemap
 */

/**
 * Provedor de satélite que será usado neste build.
 * D-PROD-294: no app Android/iOS com chave da MapTiler, o satélite é da
 * MapTiler — o único cujos termos permitem guardar no aparelho o que já foi
 * visto, para mostrar sem internet. No site continua o Google.
 */
export function provedorSatelite() {
  if (isAppNativo() && getMapTilerKey()) return "maptiler";
  if (mapTilesConfigurado()) return "google-map-tiles";
  if (getSatelliteProvider().configured) return "estilo-licenciado";
  return "indisponivel";
}

/**
 * Primeiro layer de negócio (para inserir o raster logo abaixo dele).
 * @param {{ getStyle: () => any }} map
 * @param {readonly string[]} [prefixos]
 * @returns {string | undefined}
 */
export function primeiraCamadaDeNegocio(map, prefixos = PREFIXOS_FONTES_NEGOCIO) {
  const layers = map.getStyle?.()?.layers || [];
  for (const l of layers) {
    if (l.id === SAT_LAYER_ID) continue;
    if (ehCamadaDeNegocio(l, prefixos)) return l.id;
  }
  return undefined;
}

/**
 * Camada do produto (pela fonte ou pelo id), nunca do estilo-base.
 * @param {{ id: string, source?: unknown }} l
 * @param {readonly string[]} [prefixos]
 */
export function ehCamadaDeNegocio(l, prefixos = PREFIXOS_FONTES_NEGOCIO) {
  const src = typeof l.source === "string" ? l.source : "";
  return prefixos.some((p) => src.startsWith(p) || String(l.id).startsWith(p));
}

/**
 * @param {import('maplibre-gl').Map} map
 * @param {{
 *   onState?: (s: EstadoBasemap) => void,
 *   fetchImpl?: typeof fetch,
 *   reaplicarCamadas?: () => void,
 *   prefixosNegocio?: readonly string[],
 *   timeoutProvaMs?: number,
 * }} [opts]
 */
export function createBasemapController(map, opts = {}) {
  const fetchImpl = opts.fetchImpl || (typeof fetch === "function" ? fetch.bind(globalThis) : undefined);
  let disposed = false;
  let pedido = 0;
  /** @type {{ session: string, key: string } | null} */
  let sessaoAtiva = null;
  /** @type {AbortController | null} */
  let viewportAbort = null;
  /** @type {ReturnType<typeof setTimeout> | null} */
  let viewportTimer = null;
  /** Prova de raster: só "pronto" depois de tile real carregado (R1-01). */
  let prova = { pedido: 0, ok: 0, erros: 0, errosSeguidos: 0, renovou: false };
  /** @type {ReturnType<typeof setTimeout> | null} */
  let provaTimer = null;
  let viewportSeq = 0;
  const limparProvaTimer = () => {
    if (provaTimer) clearTimeout(provaTimer);
    provaTimer = null;
  };

  /** @type {EstadoBasemap} */
  let estado = {
    basemapId: BASEMAP_IDS.RUAS,
    status: "pronto",
    provedor: "openfreemap",
    mensagem: null,
    atribuicao: null,
  };

  const emit = (patch) => {
    estado = { ...estado, ...patch };
    if (!disposed) opts.onState?.(estado);
  };

  /**
   * D-PROD-360: com o satélite pronto e carregado na tela, o mapa de ruas que fica POR BAIXO dele é escondido. Ele não aparece (o
   * satélite cobre a tela), mas continuava baixando, processando e desenhando ~110 camadas a cada passo do zoom.
   * Escondidas, a fonte de ruas deixa de ser usada e o MapLibre para de pedir os tiles dela. Só as camadas abaixo
   * do satélite, que não são de negócio nem o fundo; a visibilidade de cada uma é guardada e volta igual no Mapa.
   * @type {Map<string, string>}
   */
  const baseOculta = new Map();
  const ocultarEstiloBase = () => {
    try {
      const layers = map.getStyle?.()?.layers || [];
      const iSat = layers.findIndex((l) => l.id === SAT_LAYER_ID);
      if (iSat < 0) return;
      const prefixos = opts.prefixosNegocio || PREFIXOS_FONTES_NEGOCIO;
      for (const l of layers.slice(0, iSat)) {
        if (l.type === "background" || ehCamadaDeNegocio(l, prefixos)) continue;
        const vis = String(l.layout?.visibility ?? "visible");
        if (vis === "none") continue;
        if (!baseOculta.has(l.id)) baseOculta.set(l.id, vis);
        map.setLayoutProperty(l.id, "visibility", "none");
      }
    } catch {
      /* best-effort: no pior caso o mapa de ruas continua por baixo, como antes */
    }
  };
  /**
   * Esconde só quando o satélite cobriu a tela: no `idle` do mapa, com a fonte do satélite carregada (não no primeiro
   * tile, nem pelo `isSourceLoaded` dos atalhos, que vale `true` para fonte ainda sem uso). Até lá, as ruas aparecem.
   */
  let ocultarPendente = false;
  const ocultarQuandoCarregar = () => {
    ocultarPendente = true;
  };
  const onIdle = () => {
    if (disposed || !ocultarPendente || estado.basemapId !== BASEMAP_IDS.SATELITE || estado.status !== "pronto") return;
    try {
      if (!map.getLayer(SAT_LAYER_ID) || map.getLayoutProperty?.(SAT_LAYER_ID, "visibility") === "none") return;
      if (map.isSourceLoaded && !map.isSourceLoaded(SAT_SOURCE_ID)) return;
    } catch {
      return;
    }
    ocultarPendente = false;
    ocultarEstiloBase();
  };
  const mostrarEstiloBase = () => {
    ocultarPendente = false;
    for (const [id, vis] of baseOculta) {
      try {
        if (map.getLayer(id)) map.setLayoutProperty(id, "visibility", vis);
      } catch {
        /* ignore */
      }
    }
    baseOculta.clear();
  };

  const setSatVisivel = (visivel) => {
    try {
      if (map.getLayer(SAT_LAYER_ID)) map.setLayoutProperty(SAT_LAYER_ID, "visibility", visivel ? "visible" : "none");
    } catch {
      /* ignore */
    }
    if (!visivel) mostrarEstiloBase();
  };

  const atualizarAtribuicao = () => {
    if (disposed || !sessaoAtiva || estado.basemapId !== BASEMAP_IDS.SATELITE || !fetchImpl) return;
    // Copyright dinâmico é só do Google (endpoint de viewport).
    if (estado.provedor !== "google-map-tiles") return;
    if (viewportTimer) clearTimeout(viewportTimer);
    viewportTimer = setTimeout(async () => {
      viewportTimer = null;
      if (disposed || !sessaoAtiva) return;
      viewportAbort?.abort();
      const ctrl = typeof AbortController === "function" ? new AbortController() : null;
      viewportAbort = ctrl;
      try {
        const b = map.getBounds();
        const url = urlViewportMapTiles(sessaoAtiva, {
          zoom: map.getZoom(),
          north: b.getNorth(),
          south: b.getSouth(),
          east: b.getEast(),
          west: b.getWest(),
        });
        const seq = ++viewportSeq;
        const sessao = sessaoAtiva.session;
        const r = await fetchImpl(url, ctrl ? { signal: ctrl.signal } : undefined);
        if (!r || !r.ok) return;
        const j = await r.json();
        // Resposta atrasada (outra câmera/sessão/base) não sobrescreve a mais recente.
        if (disposed || ctrl?.signal.aborted || seq !== viewportSeq) return;
        if (estado.basemapId !== BASEMAP_IDS.SATELITE || sessaoAtiva?.session !== sessao) return;
        emit({ atribuicao: textoAtribuicaoGoogle(j?.copyright) });
      } catch {
        /* atribuição mínima "Google Maps" já exibida */
      }
    }, 400);
  };

  const falhar = (mensagem) => {
    limparProvaTimer();
    prova = { ...prova, pedido: -1 };
    viewportAbort?.abort();
    setSatVisivel(false);
    sessaoAtiva = null;
    emit({ basemapId: BASEMAP_IDS.RUAS, status: "erro", provedor: provedorSatelite(), mensagem, atribuicao: null });
  };

  /**
   * Erro pertence ao satélite? MapLibre nem sempre preenche `sourceId`
   * (falha de rede/CORS de tile chega só com a URL na mensagem).
   */
  const ehErroDoSatelite = (e) => {
    if (e?.sourceId === SAT_SOURCE_ID || e?.source?.id === SAT_SOURCE_ID) return true;
    if (e?.sourceId) return false;
    const txt = `${e?.error?.url || ""} ${e?.error?.message || ""} ${e?.message || ""}`;
    return txt.includes("tile.googleapis.com");
  };

  const statusDoErro = (e) => {
    const n = Number(e?.error?.status ?? e?.status);
    if (Number.isFinite(n) && n > 0) return n;
    const m = /\b(4\d\d|5\d\d)\b/.exec(String(e?.error?.message || e?.message || ""));
    return m ? Number(m[1]) : null;
  };

  const onMapError = (e) => {
    if (disposed || !ehErroDoSatelite(e)) return;
    // Sem internet, imagem não guardada falha: não é motivo para tirar o
    // satélite — as que estão no aparelho continuam aparecendo (D-PROD-294).
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    if (prova.pedido !== pedido || prova.pedido < 0) return;
    const status = statusDoErro(e);
    prova.erros += 1;
    prova.errosSeguidos += 1;
    // 401/403: sessão expirada/recusada → renova UMA vez; se repetir, falha.
    if ((status === 401 || status === 403) && !prova.renovou && sessaoAtiva) {
      prova.renovou = true;
      descartarSessoesMapTiles();
      void ativarSateliteGoogle(true, { renovacao: true });
      return;
    }
    if (status === 401 || status === 403 || status === 429) {
      falhar(classificarFalhaMapTiles(status).mensagem);
      return;
    }
    // 404/5xx/rede/CORS: antes de qualquer tile ok, 3 erros bastam; depois,
    // só uma sequência longa sem sucesso (falha isolada/retry não derruba).
    const limite = prova.ok === 0 ? 3 : 8;
    if (prova.errosSeguidos >= limite) falhar(classificarFalhaMapTiles(status).mensagem);
  };

  const onSourceData = (e) => {
    if (disposed || e?.sourceId !== SAT_SOURCE_ID || !e?.tile) return;
    if (prova.pedido !== pedido || prova.pedido < 0) return;
    prova.ok += 1;
    prova.errosSeguidos = 0;
    if (estado.status === "carregando") {
      limparProvaTimer();
      ocultarQuandoCarregar();
      emit({ basemapId: BASEMAP_IDS.SATELITE, status: "pronto", mensagem: null, atribuicao: estado.atribuicao || atribuicaoPadrao() });
      atualizarAtribuicao();
    }
  };

  const atribuicaoPadrao = () => (estado.provedor === "maptiler" ? ATRIBUICAO_MAPTILER_TEXTO : ATRIBUICAO_GOOGLE);

  /** D-PROD-294: satélite MapTiler (sem sessão; imagens guardadas no aparelho). */
  const ativarSateliteMapTiler = () => {
    const meu = ++pedido;
    limparProvaTimer();
    emit({ status: "carregando", provedor: "maptiler", mensagem: null, atribuicao: null });
    try {
      const src = map.getSource(SAT_SOURCE_ID);
      const mesmaFonte = sessaoAtiva && sessaoAtiva.session === "maptiler";
      if (src && !mesmaFonte) {
        mostrarEstiloBase();
        if (map.getLayer(SAT_LAYER_ID)) map.removeLayer(SAT_LAYER_ID);
        map.removeSource(SAT_SOURCE_ID);
      }
      if (!map.getSource(SAT_SOURCE_ID)) map.addSource(SAT_SOURCE_ID, /** @type {any} */ (fonteRasterMapTiler(String(getMapTilerKey()))));
      if (!map.getLayer(SAT_LAYER_ID)) {
        map.addLayer(
          { id: SAT_LAYER_ID, type: "raster", source: SAT_SOURCE_ID, paint: { "raster-fade-duration": 0 } },
          primeiraCamadaDeNegocio(map, opts.prefixosNegocio)
        );
      }
      sessaoAtiva = { session: "maptiler", key: "" };
      // `renovou: true`: não há sessão para renovar; 401/403 é chave recusada.
      prova = { pedido: meu, ok: 0, erros: 0, errosSeguidos: 0, renovou: true };
      setSatVisivel(true);
      if (mesmaFonte && map.isSourceLoaded?.(SAT_SOURCE_ID)) {
        prova.ok = 1;
        ocultarQuandoCarregar();
        emit({ basemapId: BASEMAP_IDS.SATELITE, status: "pronto", mensagem: null, atribuicao: ATRIBUICAO_MAPTILER_TEXTO });
        return;
      }
      provaTimer = setTimeout(() => {
        provaTimer = null;
        if (disposed || meu !== pedido || prova.ok > 0) return;
        // Sem internet e nada guardado aqui: mantém a camada (o que estiver no
        // aparelho aparece ao mover o mapa), sem dar erro.
        if (typeof navigator !== "undefined" && navigator.onLine === false) return;
        falhar(t("maps.sateliteIndisponivelImagensNaoChegaram", "Satélite indisponível: as imagens não chegaram a tempo (rede ou provedor)."));
      }, opts.timeoutProvaMs ?? 15000);
    } catch (err) {
      falhar(err instanceof Error && err.message ? t("maps.sateliteIndisponivelPor", "Satélite indisponível: {{motivo}}", { motivo: err.message }) : t("maps.sateliteIndisponivel", "Satélite indisponível."));
    }
  };

  map.on("moveend", atualizarAtribuicao);
  map.on("error", onMapError);
  map.on("sourcedata", onSourceData);
  map.on("idle", onIdle);

  const ativarSateliteGoogle = async (forcar, extra = {}) => {
    const meu = ++pedido;
    limparProvaTimer();
    emit({ status: "carregando", provedor: "google-map-tiles", mensagem: null });
    const s = await obterSessaoMapTiles({ fetchImpl, forcar });
    if (disposed || meu !== pedido) return;
    if (!s.ok) {
      falhar(s.mensagem);
      return;
    }
    try {
      const src = map.getSource(SAT_SOURCE_ID);
      const novaFonte = /** @type {any} */ (fonteRasterMapTiles({ session: String(s.session), key: String(s.key), tileSize: s.tileSize }));
      const mesmaSessao = sessaoAtiva && sessaoAtiva.session === s.session;
      if (src && !mesmaSessao) {
        // fonte nova (sessão renovada, retry): as ruas voltam enquanto ela carrega; o próximo `idle` esconde de novo
        mostrarEstiloBase();
        if (map.getLayer(SAT_LAYER_ID)) map.removeLayer(SAT_LAYER_ID);
        map.removeSource(SAT_SOURCE_ID);
      }
      if (!map.getSource(SAT_SOURCE_ID)) map.addSource(SAT_SOURCE_ID, novaFonte);
      if (!map.getLayer(SAT_LAYER_ID)) {
        map.addLayer(
          { id: SAT_LAYER_ID, type: "raster", source: SAT_SOURCE_ID, paint: { "raster-fade-duration": 0 } },
          primeiraCamadaDeNegocio(map, opts.prefixosNegocio)
        );
      }
      sessaoAtiva = { session: String(s.session), key: String(s.key) };
      prova = { pedido: meu, ok: 0, erros: 0, errosSeguidos: 0, renovou: !!extra.renovacao };
      setSatVisivel(true);
      // Mesma sessão já com tiles em cache do MapLibre: a fonte pode já estar carregada.
      if (mesmaSessao && map.isSourceLoaded?.(SAT_SOURCE_ID)) {
        prova.ok = 1;
        ocultarQuandoCarregar();
        emit({ basemapId: BASEMAP_IDS.SATELITE, status: "pronto", mensagem: null, atribuicao: estado.atribuicao || ATRIBUICAO_GOOGLE });
        atualizarAtribuicao();
        return;
      }
      provaTimer = setTimeout(() => {
        provaTimer = null;
        if (disposed || meu !== pedido || prova.ok > 0) return;
        // Sem internet: mantém a camada; as imagens ainda no cache aparecem.
        if (typeof navigator !== "undefined" && navigator.onLine === false) return;
        falhar(t("maps.sateliteIndisponivelImagensNaoChegaram", "Satélite indisponível: as imagens não chegaram a tempo (rede ou provedor)."));
      }, opts.timeoutProvaMs ?? 15000);
    } catch (err) {
      falhar(err instanceof Error && err.message ? t("maps.sateliteIndisponivelPor", "Satélite indisponível: {{motivo}}", { motivo: err.message }) : t("maps.sateliteIndisponivel", "Satélite indisponível."));
    }
  };

  const ativarEstiloLicenciado = () => {
    const meu = ++pedido;
    const sat = getSatelliteProvider();
    emit({ status: "carregando", provedor: "estilo-licenciado", mensagem: null });
    const onStyle = () => {
      if (disposed || meu !== pedido) return;
      try {
        opts.reaplicarCamadas?.();
      } catch {
        /* superfície reporta */
      }
      emit({ basemapId: BASEMAP_IDS.SATELITE, status: "pronto", atribuicao: sat.attribution });
    };
    map.once("style.load", onStyle);
    try {
      map.setStyle(/** @type {string} */ (sat.styleUrl));
    } catch {
      falhar(t("maps.sateliteIndisponivelEstiloNaoCarregou", "Satélite indisponível: estilo licenciado não carregou."));
    }
  };

  /**
   * @param {string} id
   * @param {{ forcar?: boolean }} [o]
   */
  const setBasemap = (id, o = {}) => {
    if (disposed) return;
    if (id === BASEMAP_IDS.SATELITE) {
      const prov = provedorSatelite();
      if (prov === "maptiler") {
        ativarSateliteMapTiler();
        return;
      }
      if (prov === "google-map-tiles") {
        void ativarSateliteGoogle(!!o.forcar);
        return;
      }
      if (prov === "estilo-licenciado") {
        ativarEstiloLicenciado();
        return;
      }
      emit({
        basemapId: BASEMAP_IDS.RUAS,
        status: "erro",
        provedor: "indisponivel",
        mensagem: t("maps.sateliteNaoConfiguradoDefinaViteGoogleMaps", "Satélite não configurado: defina VITE_GOOGLE_MAPS_API_KEY com acesso à Map Tiles API."),
        atribuicao: null,
      });
      return;
    }
    pedido++;
    if (estado.provedor === "estilo-licenciado" && estado.basemapId === BASEMAP_IDS.SATELITE) {
      const meu = pedido;
      map.once("style.load", () => {
        if (disposed || meu !== pedido) return;
        try {
          opts.reaplicarCamadas?.();
        } catch {
          /* ignore */
        }
      });
      try {
        map.setStyle(/** @type {string} */ (PROVIDER_RUAS.styleUrl));
      } catch {
        /* ignore */
      }
    }
    limparProvaTimer();
    prova = { ...prova, pedido: -1 };
    viewportAbort?.abort();
    setSatVisivel(false);
    emit({ basemapId: BASEMAP_IDS.RUAS, status: "pronto", provedor: "openfreemap", mensagem: null, atribuicao: null });
  };

  return {
    setBasemap,
    retry: () => setBasemap(BASEMAP_IDS.SATELITE, { forcar: true }),
    getState: () => estado,
    dispose: () => {
      disposed = true;
      pedido++;
      if (viewportTimer) clearTimeout(viewportTimer);
      limparProvaTimer();
      viewportAbort?.abort();
      try {
        map.off("moveend", atualizarAtribuicao);
        map.off("error", onMapError);
        map.off("sourcedata", onSourceData);
        map.off("idle", onIdle);
      } catch {
        /* ignore */
      }
    },
  };
}
