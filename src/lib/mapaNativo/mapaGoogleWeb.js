/**
 * Mapa do Google no SITE, direto pela Maps JavaScript API (D-PROD-369). O app continua no mapa nativo do plugin
 * `@capacitor/google-maps` (D-PROD-366).
 *
 * Por que não a versão web do plugin: ela não dá acesso ao mapa e só põe marcador com a ponta embaixo, sem
 * deslocamento nem a ordem de cada um. Os lotes, cochos, pontos e tarefas do Mapa Geral ficam centrados (ou deslocados
 * em px, como no MapLibre) e numa ordem fixa. Aqui eles são imagens numa camada `OverlayView`, posicionadas em px
 * a cada quadro: a mesma posição e o mesmo desenho do MapLibre.
 *
 * O objeto devolvido tem os nomes de método do `GoogleMap` do plugin que o `MapaGoogleNativo` usa, então o
 * componente é o mesmo no app e no site. `definirMarcadores` só existe aqui.
 *
 * Carregador: o canônico do produto (`loadGoogleMaps`, chave `VITE_GOOGLE_MAPS_API_KEY`).
 */
import { loadGoogleMaps } from "@/lib/googleMaps";

import { caixaDoMarcador, porNaCaixa } from "./posicaoDoMarcador.js";

/**
 * Marcador numa imagem: posição, imagem já pronta (URL), tamanho em px da página, deslocamento do CENTRO da imagem
 * em relação ao ponto (px), ordem (maior por cima), título (dica do mouse) e o clique. D-PROD-374: `escala` (o
 * tamanho segue o zoom do MapLibre), `ancora` ("centro" ou "topo") e `semToque` (o nome do pasto: o clique passa
 * para a área), ver `posicaoDoMarcador.js`. D-PROD-375: `zNativo` (a ordem no mapa nativo do app, quando difere).
 * D-PROD-384: `oculto` (no app: o marcador fica no mapa escondido, pronto para aparecer sem ser refeito).
 * D-PROD-430: `arrastavel` e `aoSoltar(lat, lng)`: o ícone do lote arrasta. D-PROD-445: no site também, com a mesma
 * regra do app (mouse: segurar e arrastar; dedo: segurar um instante e arrastar).
 * @typedef {{ id: string, lat: number, lng: number, url: string, w: number, h: number, dx?: number, dy?: number, z?: number, titulo?: string, onClick?: () => void, escala?: (zoom: number) => number, ancora?: "centro" | "topo", semToque?: boolean, zNativo?: number, oculto?: boolean, arrastavel?: boolean, aoSoltar?: (lat: number, lng: number) => void }} MarcadorWeb
 */

/** D-PROD-445: dedo parado por este tempo em cima do ícone que arrasta começa o arrasto (antes disso, é o mapa). */
export const ESPERA_SEGURAR_MS = 350;
/** D-PROD-445: o mouse andou isto com o botão apertado: virou arrasto. O dedo andou isto antes do tempo: é o mapa. */
export const FOLGA_ARRASTO_PX = 5;

/** @param {string} tipo "Satellite" | "Normal" (os nomes do plugin) */
const tipoDaApi = (tipo) => (String(tipo).toLowerCase() === "satellite" ? "satellite" : "roadmap");

/**
 * Camada dos marcadores: um `div` no painel que recebe o mouse, uma imagem por marcador, reposicionadas no `draw`.
 * A classe nasce depois que a API carregou (`google.maps.OverlayView` não existe antes).
 * D-PROD-445: `arrasto` liga o ícone que arrasta ao mapa: o lugar do mapa num ponto da tela e a trava dos gestos do
 * mapa enquanto o ícone anda.
 * @param {any} g `google.maps`
 * @param {{ lugarNaTela: (x: number, y: number) => ({ lat: number, lng: number } | null), travarMapa: (travar: boolean) => void }} [arrasto]
 */
function criarCamada(g, arrasto) {
  class CamadaDeMarcadores extends g.OverlayView {
    constructor() {
      super();
      this.div = document.createElement("div");
      this.div.style.cssText = "position:absolute;left:0;top:0;";
      this.div.dataset.testid = "mapa-google-marcadores";
      /** @type {Map<string, { m: MarcadorWeb, el: HTMLImageElement }>} */
      this.itens = new Map();
      /** D-PROD-445: um ícone está sendo arrastado (um de cada vez) */
      this.arrastando = false;
      /** D-PROD-445: o arrasto acabou de soltar (o clique que vem junto não abre o detalhe) */
      this.acabouDeArrastar = false;
    }

    onAdd() {
      this.getPanes()?.overlayMouseTarget?.appendChild(this.div);
    }

    onRemove() {
      this.div.remove();
    }

    draw() {
      const proj = this.getProjection();
      if (!proj) return;
      for (const { m, el } of this.itens.values()) this.posicionar(proj, m, el);
    }

    /** Zoom do MapLibre (o do Google − 1): a conta dos nomes é a do Mapa Geral. */
    zoomML() {
      const z = this.getMap?.()?.getZoom?.();
      return Number.isFinite(z) ? z - 1 : 14;
    }

    /** @param {any} proj @param {MarcadorWeb} m @param {HTMLImageElement} el */
    posicionar(proj, m, el) {
      const p = proj.fromLatLngToDivPixel(new g.LatLng(m.lat, m.lng));
      if (!p) return;
      porNaCaixa(el, caixaDoMarcador(m, p, this.zoomML()));
    }

    /**
     * Troca os marcadores de um grupo (os outros grupos ficam): o que saiu some, o que entrou aparece, o resto é
     * atualizado no lugar (sem piscar).
     * @param {string} grupo @param {MarcadorWeb[]} lista
     */
    definir(grupo, lista) {
      const novos = new Map(lista.map((m) => [`${grupo}|${m.id}`, m]));
      for (const [k, it] of this.itens) {
        if (k.startsWith(`${grupo}|`) && !novos.has(k)) {
          it.el.remove();
          this.itens.delete(k);
        }
      }
      const proj = this.getProjection();
      for (const [k, m] of novos) {
        let it = this.itens.get(k);
        if (!it) {
          const el = document.createElement("img");
          el.alt = "";
          el.draggable = false;
          // `touch-action: none`: a pinça e o arrasto com o dedo em cima do ícone são do mapa; sem isso o navegador do
          // celular dava zoom na página inteira
          el.style.cssText = "position:absolute;left:0;top:0;cursor:pointer;user-select:none;-webkit-user-drag:none;";
          el.style.touchAction = "none";
          el.dataset.marcador = k;
          // A roda do mouse, o arrasto e a pinça em cima do marcador continuam do mapa (como no MapLibre): só o
          // clique é do marcador. O Google não usa o clique do DOM para o polígono: quem decide se o clique no
          // polígono é do marcador é o gesto que o começou (`gestoNoMarcador`, no mapa).
          el.addEventListener("click", (e) => {
            e.stopPropagation();
            // o clique que o navegador manda depois de soltar um arrasto não abre o detalhe
            if (this.acabouDeArrastar) return;
            this.itens.get(k)?.m.onClick?.();
          });
          if (arrasto) this.ligarArrasto(k, el);
          this.div.appendChild(el);
          it = { m, el };
          this.itens.set(k, it);
        }
        it.m = m;
        const { el } = it;
        if (el.getAttribute("src") !== m.url) el.src = m.url;
        if (!m.escala) {
          el.style.width = `${m.w}px`;
          el.style.height = `${m.h}px`;
        }
        // o nome do pasto não pega o clique: ele passa para a área por baixo
        el.style.pointerEvents = m.semToque ? "none" : "";
        el.style.cursor = m.semToque ? "" : m.arrastavel && m.aoSoltar ? "grab" : "pointer";
        el.style.zIndex = String(m.z ?? 0);
        el.title = m.titulo || "";
        if (proj) this.posicionar(proj, m, el);
      }
    }

    /**
     * D-PROD-445: o ícone com `arrastavel` + `aoSoltar` arrasta, como no app (D-PROD-430). Mouse: apertou no ícone e
     * andou {@link FOLGA_ARRASTO_PX}, arrasta (o mapa não anda a partir do ícone). Dedo: parado {@link ESPERA_SEGURAR_MS}
     * em cima do ícone, arrasta; andou antes disso, o gesto é do mapa (como o mapa do Google do app decide). Enquanto
     * arrasta, os gestos do mapa ficam travados. Ao soltar, o ícone volta ao lugar dele (o mapa só muda quando a
     * movimentação for gravada) e `aoSoltar` recebe o lugar do mapa onde ele foi solto.
     * @param {string} k @param {HTMLImageElement} el
     */
    ligarArrasto(k, el) {
      if (!arrasto) return;
      const ctx = arrasto;
      /** @type {null | { id: number, x0: number, y0: number, mouse: boolean, ativo: boolean, timer: any }} */
      let gesto = null;
      const pode = () => {
        const m = this.itens.get(k)?.m;
        return Boolean(m && !m.semToque && m.arrastavel && typeof m.aoSoltar === "function");
      };
      const soltarOuvintes = () => {
        window.removeEventListener("pointermove", aoMover, true);
        window.removeEventListener("pointerup", aoSoltar, true);
        window.removeEventListener("pointercancel", aoCancelar, true);
      };
      const terminar = () => {
        if (!gesto) return;
        clearTimeout(gesto.timer);
        const estavaAtivo = gesto.ativo;
        gesto = null;
        soltarOuvintes();
        el.style.translate = "";
        if (estavaAtivo) {
          el.style.cursor = pode() ? "grab" : "pointer";
          ctx.travarMapa(false);
          this.arrastando = false;
        }
      };
      const comecar = () => {
        if (!gesto || gesto.ativo || !pode()) return;
        gesto.ativo = true;
        this.arrastando = true;
        el.style.cursor = "grabbing";
        ctx.travarMapa(true);
      };
      /** @param {PointerEvent} e */
      const aoMover = (e) => {
        if (!gesto || e.pointerId !== gesto.id) return;
        const dx = e.clientX - gesto.x0;
        const dy = e.clientY - gesto.y0;
        if (!gesto.ativo) {
          if (Math.hypot(dx, dy) < FOLGA_ARRASTO_PX) return;
          if (gesto.mouse) comecar();
          else {
            // o dedo andou antes do tempo: é o mapa que anda
            terminar();
            return;
          }
        }
        if (!gesto?.ativo) return;
        e.preventDefault();
        e.stopPropagation();
        el.style.translate = `${dx.toFixed(1)}px ${dy.toFixed(1)}px`;
      };
      /** @param {PointerEvent} e */
      const aoSoltar = (e) => {
        if (!gesto || e.pointerId !== gesto.id) return;
        const ativo = gesto.ativo;
        const m = this.itens.get(k)?.m;
        terminar();
        if (!ativo) return;
        e.preventDefault();
        e.stopPropagation();
        this.acabouDeArrastar = true;
        setTimeout(() => {
          this.acabouDeArrastar = false;
        }, 0);
        const lugar = ctx.lugarNaTela(e.clientX, e.clientY);
        if (lugar && typeof m?.aoSoltar === "function") m.aoSoltar(lugar.lat, lugar.lng);
      };
      const aoCancelar = () => terminar();
      el.addEventListener("pointerdown", (e) => {
        if (gesto || this.arrastando || !pode()) return;
        if (e.pointerType === "mouse" && e.button !== 0) return;
        const mouse = e.pointerType === "mouse";
        // mouse: o arrasto que começa no ícone é do ícone (o mapa não anda); dedo: o mapa decide até o tempo passar
        if (mouse) e.stopPropagation();
        gesto = { id: e.pointerId, x0: e.clientX, y0: e.clientY, mouse, ativo: false, timer: 0 };
        if (!mouse) gesto.timer = setTimeout(comecar, ESPERA_SEGURAR_MS);
        window.addEventListener("pointermove", aoMover, true);
        window.addEventListener("pointerup", aoSoltar, true);
        window.addEventListener("pointercancel", aoCancelar, true);
      });
      // o mouse apertado no ícone que arrasta não chega ao mapa (senão o mapa anda junto)
      el.addEventListener("mousedown", (e) => {
        if (pode()) e.stopPropagation();
      });
      // enquanto o ícone anda com o dedo, a página e o mapa não rolam
      el.addEventListener(
        "touchmove",
        (e) => {
          if (gesto?.ativo) {
            e.preventDefault();
            e.stopPropagation();
          }
        },
        { passive: false }
      );
      // segurar o dedo no ícone não abre o menu da imagem do navegador
      el.addEventListener("contextmenu", (e) => {
        if (pode()) e.preventDefault();
      });
    }
  }
  return new CamadaDeMarcadores();
}

/**
 * Cria o mapa do Google do site dentro de `element`.
 * @param {{ element: HTMLElement, config: { center: { lat: number, lng: number }, zoom: number, mapTypeId?: string } & Record<string, any> }} p
 */
export async function criarMapaGoogleWeb({ element, config }) {
  await loadGoogleMaps();
  const g = /** @type {any} */ (globalThis).google.maps;
  const div = document.createElement("div");
  div.style.cssText = "width:100%;height:100%;";
  element.appendChild(div);
  const mapa = new g.Map(div, { ...config, tilt: 0, rotateControl: false });
  /** @type {Map<string, any>} */
  const poligonos = new Map();
  /** @type {any[]} */
  const ouvintes = [];
  let proximoId = 1;
  /** @type {null | ((e: { polygonId: string, tag?: string }) => void)} */
  let aoClicarPoligono = null;
  /** O lugar do clique do Google (`latLng`), no formato do plugin. @param {any} ev */
  const lugarDoClique = (ev) => {
    const ll = ev?.latLng;
    return ll && typeof ll.lat === "function" ? { latitude: ll.lat(), longitude: ll.lng() } : {};
  };
  // D-PROD-375: linhas e o círculo da localização
  /** @type {Map<string, any>} */
  const polilinhas = new Map();
  /** @type {Map<string, any>} */
  const circulos = new Map();
  /** @type {null | ((e: { polylineId: string, tag?: string }) => void)} */
  let aoClicarLinha = null;
  // D-PROD-445: os gestos do mapa como foram criados (o site usa "greedy"), para voltar depois do arrasto de um ícone
  const gestosDoMapa = config.gestureHandling ?? "greedy";
  const camada = criarCamada(g, {
    lugarNaTela: (x, y) => {
      const proj = camada.getProjection?.();
      const caixa = div.getBoundingClientRect();
      const ll = proj?.fromContainerPixelToLatLng?.(new g.Point(x - caixa.left, y - caixa.top));
      return ll && typeof ll.lat === "function" ? { lat: ll.lat(), lng: ll.lng() } : null;
    },
    travarMapa: (travar) => mapa.setOptions?.({ gestureHandling: travar ? "none" : gestosDoMapa }),
  });
  camada.setMap(mapa);
  // Cada gesto (mouse, dedo ou caneta) que começa no mapa diz se começou num marcador; o clique no polígono que esse
  // gesto gerar é ignorado. Um arrasto que saiu do marcador não gera clique, e o próximo gesto, fora dele, libera a
  // área de novo; segurar o marcador por quanto tempo for não deixa a área abrir junto.
  let gestoNoMarcador = false;
  /** @param {PointerEvent} e */
  const aoComecarGesto = (e) => {
    const alvo = /** @type {any} */ (e.target);
    gestoNoMarcador = Boolean(alvo?.closest?.("[data-marcador]"));
  };
  div.addEventListener("pointerdown", aoComecarGesto, true);

  /**
   * A câmera para os nomes dos pastos (D-PROD-374): zoom do MapLibre, ponto → px do mapa e o tamanho do mapa.
   * @param {boolean} final o mapa parou
   */
  const camera = (final) => {
    const proj = camada.getProjection?.();
    const z = mapa.getZoom?.();
    if (!proj || !Number.isFinite(z)) return null;
    return {
      zoom: z - 1,
      projetar: (/** @type {number} */ lat, /** @type {number} */ lng) => proj.fromLatLngToContainerPixel(new g.LatLng(lat, lng)),
      // D-PROD-402: o caminho de volta (px da tela → lugar no mapa), para o clique e o arrasto com o mouse no editor
      desprojetar: (/** @type {number} */ x, /** @type {number} */ y) => {
        const ll = proj.fromContainerPixelToLatLng?.(new g.Point(x, y));
        return ll && typeof ll.lat === "function" ? { lat: ll.lat(), lng: ll.lng() } : null;
      },
      largura: div.clientWidth,
      altura: div.clientHeight,
      final,
    };
  };

  return {
    /**
     * Avisa a câmera: durante o zoom (`zoom_changed`) e quando o mapa para (`idle`). Devolve como desligar.
     * @param {(camera: any) => void} cb
     */
    aoMudarCamera(cb) {
      const avisar = (/** @type {boolean} */ final) => {
        const c = camera(final);
        if (c) cb(c);
      };
      const l1 = mapa.addListener("zoom_changed", () => avisar(false));
      const l2 = mapa.addListener("idle", () => avisar(true));
      // D-PROD-385: também no arrasto (a linha elástica e o ímã do editor acompanham o mapa)
      const l3 = mapa.addListener("center_changed", () => avisar(false));
      avisar(true);
      return () => {
        l1?.remove?.();
        l2?.remove?.();
        l3?.remove?.();
      };
    },
    /** @param {string} tipo */
    async setMapType(tipo) {
      mapa.setMapTypeId(tipoDaApi(tipo));
    },
    /** @param {Array<{ paths: any[], tag?: string } & Record<string, any>>} lista */
    async addPolygons(lista) {
      return lista.map(({ tag, ...opcoes }) => {
        const id = String(proximoId++);
        const p = new g.Polygon({ ...opcoes, map: mapa });
        p.addListener("click", (/** @type {any} */ ev) => {
          // o gesto começou num marcador: o clique é dele (ele já abriu o detalhe dele), não da área por baixo
          if (gestoNoMarcador) return;
          aoClicarPoligono?.({ polygonId: id, tag, ...lugarDoClique(ev) });
        });
        poligonos.set(id, p);
        return id;
      });
    },
    /** @param {string[]} ids */
    async removePolygons(ids) {
      for (const id of ids) {
        poligonos.get(id)?.setMap(null);
        poligonos.delete(id);
      }
    },
    /** Linhas (D-PROD-375), as opções do `Polyline` do plugin. @param {Array<{ path: any[], tag?: string } & Record<string, any>>} lista */
    async addPolylines(lista) {
      return lista.map(({ tag, ...opcoes }) => {
        const id = `l${proximoId++}`;
        const p = new g.Polyline({ ...opcoes, map: mapa });
        p.addListener("click", (/** @type {any} */ ev) => {
          if (gestoNoMarcador) return;
          aoClicarLinha?.({ polylineId: id, tag, ...lugarDoClique(ev) });
        });
        polilinhas.set(id, p);
        return id;
      });
    },
    /** @param {string[]} ids */
    async removePolylines(ids) {
      for (const id of ids) {
        polilinhas.get(id)?.setMap(null);
        polilinhas.delete(id);
      }
    },
    /** @param {(e: { polylineId: string, tag?: string }) => void} cb */
    async setOnPolylineClickListener(cb) {
      aoClicarLinha = cb;
    },
    /** Círculos (a precisão da localização), as opções do `Circle` do plugin. @param {Array<{ center: any, radius: number, tag?: string } & Record<string, any>>} lista */
    async addCircles(lista) {
      return lista.map(({ tag: _tag, ...opcoes }) => {
        const id = `c${proximoId++}`;
        circulos.set(id, new g.Circle({ ...opcoes, map: mapa }));
        return id;
      });
    },
    /** @param {string[]} ids */
    async removeCircles(ids) {
      for (const id of ids) {
        circulos.get(id)?.setMap(null);
        circulos.delete(id);
      }
    },
    /**
     * Centraliza o mapa num ponto, num zoom do MapLibre ("Localizar", D-PROD-375).
     * @param {number} lat @param {number} lng @param {number} [zoom] zoom do MapLibre
     */
    centrar(lat, lng, zoom) {
      mapa.setCenter({ lat, lng });
      if (Number.isFinite(zoom)) mapa.setZoom(/** @type {number} */ (zoom) + 1);
    },
    /** @param {{ southwest: { lat: number, lng: number }, northeast: { lat: number, lng: number } }} caixa @param {number} [margem] */
    async fitBounds(caixa, margem = 0) {
      mapa.fitBounds(new g.LatLngBounds(caixa.southwest, caixa.northeast), margem);
    },
    /** D-PROD-385: enquadra um desenho (os pontos dele) na tela, com folga para a barra e a dica do editor. @param {Array<{ lat: number, lng: number }>} pts */
    enquadrar(pts) {
      if (!pts?.length) return;
      const caixa = new g.LatLngBounds();
      for (const q of pts) caixa.extend({ lat: q.lat, lng: q.lng });
      mapa.fitBounds(caixa, 80);
    },
    /** D-PROD-387: o toque no mapa fora de pasto e de linha (marcar o ponto da tarefa). @param {(e: { latitude: number, longitude: number }) => void} cb */
    async setOnMapClickListener(cb) {
      ouvintes.push(
        mapa.addListener("click", (/** @type {any} */ ev) => {
          if (gestoNoMarcador) return;
          const lugar = lugarDoClique(ev);
          if (Number.isFinite(lugar.latitude)) cb(/** @type {any} */ (lugar));
        })
      );
    },
    /** @param {(e: { polygonId: string, tag?: string, latitude?: number, longitude?: number }) => void} cb */
    async setOnPolygonClickListener(cb) {
      aoClicarPoligono = cb;
    },
    /** @param {(e: { latitude: number, longitude: number, zoom: number }) => void} cb */
    async setOnCameraIdleListener(cb) {
      ouvintes.push(
        mapa.addListener("idle", () => {
          const c = mapa.getCenter();
          if (c) cb({ latitude: c.lat(), longitude: c.lng(), zoom: mapa.getZoom() });
        })
      );
    },
    // no site o mapa fica dentro da página: não há toque para soltar ou pegar (só o mapa nativo do app precisa)
    async enableTouch() {},
    async disableTouch() {},
    /** @param {string} grupo @param {MarcadorWeb[]} lista */
    definirMarcadores(grupo, lista) {
      // D-PROD-384: no site o marcador escondido não entra (aqui pôr e tirar é barato; no app ele fica guardado)
      camada.definir(grupo, lista.filter((m) => !m.oculto));
    },
    /** D-PROD-402: o elemento do mapa (o editor ouve nele o clique e o arrasto com o mouse). */
    elemento() {
      return element;
    },
    /** D-PROD-385: o ponto do mapa no meio da tela (a mira do editor). */
    centro() {
      const c = mapa.getCenter?.();
      return c ? { lat: c.lat(), lng: c.lng() } : null;
    },
    /** D-PROD-384: os nomes dos pastos no site seguem a mesma tabela do app (tamanho fixo, letra com sombra). */
    nomesFixos: true,
    /** D-PROD-445: os ícones dos lotes arrastam no site, como no app (D-PROD-430): o mesmo "mover" nos dois. */
    arrastaLotes: true,
    async destroy() {
      div.removeEventListener("pointerdown", aoComecarGesto, true);
      ouvintes.forEach((o) => o.remove?.());
      poligonos.forEach((p) => p.setMap(null));
      poligonos.clear();
      polilinhas.forEach((p) => p.setMap(null));
      polilinhas.clear();
      circulos.forEach((c) => c.setMap(null));
      circulos.clear();
      camada.setMap(null);
      g.event?.clearInstanceListeners?.(mapa);
      div.remove();
    },
  };
}
