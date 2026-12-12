import React, { useEffect, useRef, useState } from "react";
import { GoogleMap } from "@capacitor/google-maps";

import { getGoogleMapsApiKey, getGoogleMapsIosKey } from "@/config/runtimeConfig";
import { lerVisaoSalva } from "@/lib/maplibre/mapaGeralRender.js";
import { COR_DESENHO, COR_VERTICE_FILL, COR_VERTICE_STROKE, EDITOR_VISUAL, OPACIDADE_FILL_DESENHO } from "@/lib/maplibre/estiloAreas.js";
import { ladosDoDesenho, MEDIDA_ACIMA_DO_MEIO_PX, MEDIDA_VISUAL, metrosDoLado, pontosDoMeio } from "@/lib/mapaNativo/editorNoMapa.js";
import { comprimentoMetros } from "@/lib/geografia/medidas.js";
import { FAMILIA_NOME } from "@/lib/maplibre/nomesNoMapa.js";
import {
  areaNoPonto,
  caixaDosPoligonos,
  chaveDaVistaSalva,
  circuloDaLocalizacao,
  configDoMapaGoogle,
  CONTROLES_SOBRE_O_MAPA,
  ehMapaGoogleNativo,
  escalaDoMapaGoogle,
  folgaDoLogo,
  limparMapaGoogleOrfao,
  marcadorDaLocalizacao,
  APK_MARCADORES_NATIVOS,
  novoIdDoMapaGoogle,
  numeroDoApk,
  pluginDoMapaGoogle,
  planejarPoligonos,
  poligonosDasAreas,
  polilinhasDasLinhas,
  registrarMapaGoogleAberto,
  tipoDoMapaGoogle,
  zoomDoGoogle,
  zoomDoMapLibre,
} from "@/lib/mapaNativo/mapaGoogleNativo.js";
import { religarMapaGoogleNoIos } from "@/lib/mapaNativo/religarMapaIos.js";
import { criarMapaGoogleWeb } from "@/lib/mapaNativo/mapaGoogleWeb.js";
import { marcarTempoDeAbertura } from "@/lib/app/temposDeAbertura";
import { criarCamadaDeImagens, projetarNaCamera } from "@/lib/mapaNativo/camadaDeImagens.js";
import { criarMarcadoresNativos } from "@/lib/mapaNativo/marcadoresNativos.js";
import { APK_CAMADA_NATIVA, camadaNativaDisponivel, criarCamadaNativa } from "@/lib/mapaNativo/camadaNativa.js";

const CENTRO_PADRAO = { lat: -15.78, lng: -47.93 };
/** Margem em volta da fazenda ao enquadrar (px da página). */
const MARGEM_ENQUADRAR = 40;
/** Margem em volta de um desenho ao enquadrá-lo para editar (px da página): sobra para a barra de baixo e a dica. */
const MARGEM_ENQUADRAR_DESENHO = 80;

/**
 * O mapa nativo fica ATRÁS da página (o plugin deixa a WebView transparente): todo elemento entre o mapa e a raiz
 * precisa estar sem fundo, senão ele cobre o mapa. Guarda o fundo de cada um e devolve ao fechar.
 * @param {HTMLElement | null} el
 */
function abrirJanelaParaOMapa(el) {
  /** @type {Array<[HTMLElement, string]>} */
  const antes = [];
  for (let n = el?.parentElement; n; n = n.parentElement) {
    antes.push([n, n.style.background]);
    n.style.background = "transparent";
  }
  return () => {
    for (const [n, fundo] of antes) n.style.background = fundo;
  };
}

/**
 * Mapa Geral no Google Maps (D-PROD-366, etapa 1): nativo no app Android/iOS, Maps JavaScript API no site. Satélite do
 * Google, áreas com as cores e o estilo do Mapa Geral, toque na área abre o mesmo detalhe. A vista (centro e zoom)
 * usa a mesma chave do MapLibre.
 *
 * @param {{
 *   areas: any[],
 *   areasDaFazenda?: any[],
 *   areasCarregadas?: boolean,
 *   mostrarAreas: boolean,
 *   corDaArea: (area: any) => string | null | undefined,
 *   estiloPasto?: string,
 *   tipoMapa: string,
 *   empresaId?: string | null,
 *   ativo?: boolean,
 *   onClickArea?: (area: any) => void,
 *   onTocarMapa?: null | ((lugar: { lat: number, lng: number }) => void),
 *   onFalha?: (erro: unknown) => void,
 *   onMapa?: (mapa: any) => void,
 *   linhas?: any[],
 *   onClickLinha?: (linha: any) => void,
 *   localizacao?: { lat: number, lng: number, accuracy?: number | null } | null,
 * }} props `linhas` e `localizacao` (D-PROD-375): as linhas do Mapa Geral e o ponto azul com o círculo da precisão.
 */
/** D-PROD-385: a cor do rascunho do editor no mapa (a mesma do desenho no cadastro, `COR_DESENHO`). */
export const COR_DO_DESENHO = COR_DESENHO;

/**
 * As imagens dos pontos do rascunho, no mesmo desenho do cadastro (`EDITOR_VISUAL`): o ponto (branco, borda laranja), o
 * ponto selecionado (maior, com o anel) e o pontinho do meio de cada lado (laranja). Com `tocavel`, a imagem tem uma
 * margem transparente em volta: o dedo acerta com folga (alvo de 44 px).
 */
const imagensDoPonto = new Map();
function imagemDoPontoDoDesenho(tipo, tocavel) {
  const k = `${tipo}${tocavel ? "-toque" : ""}`;
  if (imagensDoPonto.has(k)) return imagensDoPonto.get(k);
  if (typeof document === "undefined") return null;
  const pr = Math.max(1, Math.min(4, Number(globalThis.devicePixelRatio) || 1));
  const v = EDITOR_VISUAL;
  const visivel = tipo === "selecionado" ? 2 * (v.selecao.raio + v.selecao.borda) : tipo === "meio" ? 2 * (v.meio.raio + 1) : 2 * (v.vertice.raio + v.vertice.borda / 2);
  const lado = Math.ceil(tocavel ? Math.max(44, visivel) : visivel) + 2;
  const c = document.createElement("canvas");
  c.width = Math.round(lado * pr);
  c.height = Math.round(lado * pr);
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  ctx.scale(pr, pr);
  const m = lado / 2;
  if (tipo === "meio") {
    ctx.beginPath();
    ctx.arc(m, m, v.meio.raio, 0, Math.PI * 2);
    ctx.fillStyle = COR_DESENHO;
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "#ffffff";
    ctx.stroke();
  } else {
    if (tipo === "selecionado") {
      ctx.beginPath();
      ctx.arc(m, m, v.selecao.raio, 0, Math.PI * 2);
      ctx.lineWidth = v.selecao.borda;
      ctx.strokeStyle = COR_DESENHO;
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.arc(m, m, tipo === "selecionado" ? v.vertice.raioAtivo : v.vertice.raio, 0, Math.PI * 2);
    ctx.fillStyle = COR_VERTICE_FILL;
    ctx.fill();
    ctx.lineWidth = v.vertice.borda;
    ctx.strokeStyle = COR_VERTICE_STROKE;
    ctx.stroke();
  }
  const r = { url: c.toDataURL("image/png"), lado };
  imagensDoPonto.set(k, r);
  return r;
}

/**
 * Os pontos do rascunho como marcadores, por cima de tudo. Com `aoTocar` (edição da forma), cada ponto e cada
 * pontinho do meio recebe o toque.
 * @param {any[]} pontos @param {number | null} [selecionado]
 * @param {null | ((alvo: { tipo: "ponto" | "meio", i: number }) => void)} [aoTocar]
 * @param {Array<{ lat: number, lng: number, depoisDe: number }>} [meios]
 */
export function marcadoresDoDesenho(pontos, selecionado, aoTocar = null, meios = []) {
  const lista = [];
  const por = (id, p, tipo, z, alvo) => {
    const img = imagemDoPontoDoDesenho(tipo, Boolean(aoTocar));
    if (!img) return;
    /** @type {any} */
    const m = { id, lat: p.lat, lng: p.lng, url: img.url, w: img.lado, h: img.lado, z };
    if (aoTocar) m.onClick = () => aoTocar(alvo);
    else m.semToque = true;
    lista.push(m);
  };
  (meios || []).forEach((p) => por(`desenho-m${p.depoisDe}`, p, "meio", 3990, { tipo: "meio", i: p.depoisDe }));
  (pontos || []).forEach((p, i) => por(`desenho-${i}`, p, i === selecionado ? "selecionado" : "ponto", 4000, { tipo: "ponto", i }));
  return lista;
}

/**
 * A imagem da metragem de um lado: o texto numa pílula branca, na densidade da tela. Mesmo texto = mesma imagem.
 * Sem canvas (teste), o tamanho vem de uma estimativa e a imagem fica sem URL (o marcador não entra).
 */
const imagensDaMedida = new Map();
function imagemDaMedida(texto) {
  if (imagensDaMedida.has(texto)) return imagensDaMedida.get(texto);
  if (typeof document === "undefined") return null;
  const v = MEDIDA_VISUAL;
  const pr = Math.max(1, Math.min(4, Number(globalThis.devicePixelRatio) || 1));
  const c = document.createElement("canvas");
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  const fonte = `700 ${v.letra}px ${FAMILIA_NOME}`;
  ctx.font = fonte;
  const medida = Number(ctx.measureText?.(texto)?.width);
  const w = Math.ceil((Number.isFinite(medida) ? medida : 0.6 * v.letra * texto.length) + 2 * v.margem);
  const h = v.altura;
  c.width = Math.round(w * pr);
  c.height = Math.round(h * pr);
  ctx.scale(pr, pr);
  const r = h / 2;
  ctx.beginPath();
  ctx.moveTo(r, 0);
  ctx.lineTo(w - r, 0);
  ctx.arc(w - r, r, r, -Math.PI / 2, Math.PI / 2);
  ctx.lineTo(r, h);
  ctx.arc(r, r, r, Math.PI / 2, (3 * Math.PI) / 2);
  ctx.closePath();
  ctx.fillStyle = v.fundo;
  ctx.fill();
  ctx.font = fonte;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = v.cor;
  ctx.fillText(texto, w / 2, h / 2 + 0.5);
  const img = { url: c.toDataURL("image/png"), w, h };
  imagensDaMedida.set(texto, img);
  return img;
}

/**
 * A metragem de cada lado do rascunho como marcador PRESO ao mapa, no meio do lado (antes era desenhada por cima do
 * mapa e corria atrás dele com atraso ao arrastar). Não recebe toque. Com os pontinhos do meio à mostra (`comMeios`),
 * fica um pouco acima do meio, para não cobri-los.
 * @param {Array<{ lat: number, lng: number }>} pontos @param {boolean} fechado @param {boolean} [comMeios]
 */
export function marcadoresDasMedidas(pontos, fechado, comMeios = false) {
  const lista = [];
  ladosDoDesenho(pontos, fechado).forEach((lado, i) => {
    const img = imagemDaMedida(metrosDoLado(comprimentoMetros([lado.a, lado.b])));
    if (!img) return;
    lista.push({ id: `desenho-t${i}`, lat: lado.lat, lng: lado.lng, url: img.url, w: img.w, h: img.h, dy: comMeios ? -MEDIDA_ACIMA_DO_MEIO_PX : 0, z: 3980, semToque: true });
  });
  return lista;
}

/** D-PROD-384: a cor do fundo enquanto o mapa do app abre. */
export const COR_MAPA_CARREGANDO = "#1f2937";

/**
 * D-PROD-567: as linhas do mapa. Marcando o local da tarefa (`marcandoLocal`), nenhuma pega o toque: o toque cai no
 * mapa, que sempre traz o lugar do dedo (o toque na linha do iPhone não traz).
 * @param {any[]} lista @param {number} escala @param {boolean} marcandoLocal
 */
export function linhasDoMapa(lista, escala, marcandoLocal) {
  const polilinhas = polilinhasDasLinhas(lista, escala);
  return marcandoLocal ? polilinhas.map((p) => ({ ...p, clickable: false })) : polilinhas;
}

/** D-PROD-384: a câmera parou girada ou inclinada (mais do que um resto de arredondamento)? @param {any} e */
export function precisaEndireitar(e) {
  const giro = Math.abs(Number(e?.bearing) || 0);
  return Math.min(giro, 360 - giro) > 0.5 || Math.abs(Number(e?.tilt) || 0) > 0.5;
}

export default function MapaGoogleNativo({ areas, areasDaFazenda, areasCarregadas = true, mostrarAreas, corDaArea, estiloPasto, tipoMapa, empresaId, ativo = true, onClickArea, onFalha, onMapa, linhas, onClickLinha, localizacao, desenho = null, onTocarDesenho = null, cameraAoVivo = false, onTocarMapa = null }) {
  // D-PROD-387: com `onTocarMapa` (marcando o ponto da tarefa), todo toque no mapa vai para ele com o lugar do dedo
  // (ou do ícone tocado), e nada abre detalhe
  const tocarMapaRef = useRef(onTocarMapa);
  tocarMapaRef.current = onTocarMapa;
  const elRef = useRef(/** @type {HTMLElement | null} */ (null));
  const mapaRef = useRef(/** @type {GoogleMap | null} */ (null));
  const idsRef = useRef(/** @type {string[]} */ ([]));
  /** D-PROD-384: o que está no mapa, chave do polígono → id nativo (para trocar só o que mudou) */
  const poligonosNoMapaRef = useRef(/** @type {Map<string, string>} */ (new Map()));
  const linhasNoMapaRef = useRef(/** @type {Map<string, string>} */ (new Map()));
  // as trocas de polígonos rodam uma de cada vez: a seguinte sempre tira o que a anterior pôs
  const filaRef = useRef(/** @type {Promise<void>} */ (Promise.resolve()));
  const areasPorIdRef = useRef(new Map());
  const cliqueRef = useRef(onClickArea);
  cliqueRef.current = onClickArea;
  const falhaRef = useRef(onFalha);
  falhaRef.current = onFalha;
  const mapaProntoRef = useRef(onMapa);
  mapaProntoRef.current = onMapa;
  const enquadrouRef = useRef(false);
  const tipoMapaInicialRef = useRef(tipoMapa);
  // App: os marcadores ficam num div por cima do mapa nativo (D-PROD-372)
  const camadaElRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  const camadaRef = useRef(/** @type {ReturnType<typeof criarCamadaDeImagens> | null} */ (null));
  const nativosRef = useRef(/** @type {ReturnType<typeof criarMarcadoresNativos> | null} */ (null));
  // D-PROD-376: a camada desenhada pelo Android (APK 1.0.9 em diante)
  const camadaNativaRef = useRef(/** @type {Awaited<ReturnType<typeof criarCamadaNativa>> | null} */ (null));
  const ouvinteMovimentoRef = useRef(/** @type {{ remove: () => any } | null} */ (null));
  // App: os polígonos postos (para achar a área do toque; lá eles não são clicáveis)
  const poligonosRef = useRef(/** @type {any[]} */ ([]));
  // D-PROD-375: as linhas postas (ids e a linha de cada `tag`), o círculo da localização e quem põe os marcadores
  const linhasIdsRef = useRef(/** @type {string[]} */ ([]));
  const linhasPorIdRef = useRef(new Map());
  const circuloIdsRef = useRef(/** @type {string[]} */ ([]));
  const definirRef = useRef(/** @type {null | ((grupo: string, lista: any[]) => any)} */ (null));
  const linhaRef = useRef(onClickLinha);
  // D-PROD-385: o rascunho do editor no mapa (linha, preenchimento e pontos), trocado inteiro a cada mudança
  const tocarDesenhoRef = useRef(onTocarDesenho);
  tocarDesenhoRef.current = onTocarDesenho;
  // D-PROD-385: com o editor aberto, a câmera chega a cada quadro (a linha elástica e o ímã acompanham o mapa)
  const aoMoverRef = useRef(/** @type {null | ((e: any) => void)} */ (null));
  const desenhoIdsRef = useRef(/** @type {{ linhas: string[], areas: string[] }} */ ({ linhas: [], areas: [] }));
  linhaRef.current = onClickLinha;
  const [pronto, setPronto] = useState(false);

  // cria o mapa uma vez por fazenda
  useEffect(() => {
    const el = elRef.current;
    if (!el) return undefined;
    marcarTempoDeAbertura('mapa-cria');
    let cancelado = false;
    const nativo = ehMapaGoogleNativo();
    /** @type {any} */
    let vista = null;
    try {
      vista = lerVisaoSalva(localStorage.getItem(chaveDaVistaSalva(empresaId)));
    } catch {
      vista = null;
    }
    enquadrouRef.current = !!vista;
    idsRef.current = [];
    poligonosNoMapaRef.current = new Map();
    filaRef.current = Promise.resolve();
    (async () => {
      try {
        // um mapa nativo que ficou vivo de uma recarga no meio sai antes: o id novo apaga a única referência a ele
        await limparMapaGoogleOrfao();
        if (cancelado) return;
        const config = configDoMapaGoogle(
          { center: vista?.center || CENTRO_PADRAO, zoom: zoomDoGoogle(vista?.zoom ?? 14) },
          tipoMapaInicialRef.current
        );
        // App: o mapa nativo do plugin. Site: a Maps JavaScript API direto (D-PROD-369), com os marcadores do Mapa Geral.
        const mapa = /** @type {any} */ (
          nativo
            ? await GoogleMap.create({
                id: novoIdDoMapaGoogle(),
                element: el,
                // Android lê a chave do AndroidManifest (segredo do build do APK); o iOS recebe aqui.
                apiKey: getGoogleMapsIosKey() || getGoogleMapsApiKey() || "",
                forceCreate: true,
                config: /** @type {any} */ (config),
              })
            : await criarMapaGoogleWeb({ element: el, config })
        );
        if (cancelado) {
          await mapa.destroy().catch(() => {});
          return;
        }
        mapaRef.current = mapa;
        registrarMapaGoogleAberto(mapa);
        // App: os ícones do Mapa Geral.
        // - APK 1.0.8 em diante (D-PROD-374): marcadores do PRÓPRIO mapa nativo, com a mesma imagem do site; andam colados
        //   no mapa.
        // - APK mais antigo (D-PROD-372/373): imagens num div por cima do mapa, posicionadas pela câmera (com o
        //   `onCameraMove` do 1.0.7, a cada quadro do ecrã; no 1.0.6, somem enquanto o mapa se mexe).
        // - APK 1.0.9 em diante (D-PROD-376): a camada desenhada pelo próprio Android, colada no mapa; os nomes mudam
        //   de tamanho junto com o zoom. Se ela não ligar, os marcadores do mapa.
        const camadaEl = camadaElRef.current;
        const apk = nativo ? await numeroDoApk() : 0;
        const camadaNativa = nativo && apk >= APK_CAMADA_NATIVA && camadaNativaDisponivel() ? await criarCamadaNativa(mapa.id) : null;
        if (cancelado) {
          await camadaNativa?.limpar();
          return;
        }
        camadaNativaRef.current = camadaNativa;
        const nativos = nativo && !camadaNativa && apk >= APK_MARCADORES_NATIVOS ? criarMarcadoresNativos(mapa, {
              // D-PROD-384: mostrar e esconder o que já está no mapa (o APK anterior não tem o método: recusa)
              mostrar: async (entram, saem, ms) => /** @type {any} */ (pluginDoMapaGoogle()).maikeMostrar({ id: mapa.id, mostrar: entram, esconder: saem, ms }),
            })
          : null;
        nativosRef.current = nativos;
        const camada = nativo && !camadaNativa && !nativos && camadaEl ? criarCamadaDeImagens(camadaEl) : null;
        camadaRef.current = camada;
        if (camadaEl && (nativos || camadaNativa)) camadaEl.style.display = "none";
        /** @type {Set<(c: any) => void>} quem quer a câmera (os nomes dos pastos) */
        const ouvintesCamera = new Set();
        /** @type {ReturnType<typeof projetarNaCamera>} */
        let projecao = null;
        let recebeMovimento = false;
        // D-PROD-384: a câmera em que o mapa abriu. Quem começa a ouvir a câmera a recebe na hora: os nomes dos pastos
        // aparecem ao abrir o mapa, sem esperar o primeiro toque (o mapa só avisa a câmera quando para de mexer).
        /** @type {any} */
        let ultimaParada = { latitude: config.center.lat, longitude: config.center.lng, zoom: config.zoom, bearing: 0 };
        // D-PROD-385: a câmera de agora (a cada quadro com o editor aberto; senão, a da última parada)
        /** @type {any} */
        let cameraViva = null;
        let quadroVivo = 0;
        aoMoverRef.current = (e) => {
          cameraViva = e;
          if (quadroVivo) return;
          quadroVivo = requestAnimationFrame(() => {
            quadroVivo = 0;
            if (cameraViva) avisarCamera(cameraViva, false);
          });
        };
        /** @param {any} camera @param {boolean} final */
        const avisarCamera = (camera, final) => {
          if (final && Number.isFinite(camera?.latitude)) ultimaParada = camera;
          if (!ouvintesCamera.size || !el) return;
          const largura = el.clientWidth;
          const altura = el.clientHeight;
          const projetar = projetarNaCamera(camera, largura, altura);
          if (!projetar) return;
          const c = { zoom: zoomDoMapLibre(camera.zoom), projetar, largura, altura, final };
          ouvintesCamera.forEach((f) => f(c));
        };
        /** @param {any} camera */
        const mostrarNaCamera = (camera) => {
          if (!camada || !camadaEl) return;
          projecao = projetarNaCamera(camera, camadaEl.clientWidth, camadaEl.clientHeight);
          // inclinado: sem projeção plana, os ícones ficam escondidos
          if (!projecao) {
            camadaEl.style.visibility = "hidden";
            return;
          }
          camada.posicionarTodos(projecao, zoomDoMapLibre(camera.zoom));
          camadaEl.style.visibility = "visible";
        };
        // a câmera a cada quadro chega em rajadas: só a última de cada quadro da tela é usada (o ícone não treme)
        /** @type {any} */
        let ultimaCamera = null;
        let quadro = 0;
        let aoVivo = false;
        const noQuadro = () => {
          quadro = 0;
          if (!ultimaCamera) return;
          mostrarNaCamera(ultimaCamera);
          // com os ícones no mapa nativo, os nomes são revistos no meio do gesto só com o APK que mostra e esconde
          // (D-PROD-384: a troca é leve); no APK anterior, só quando o mapa para
          if (camada || aoVivo) avisarCamera(ultimaCamera, false);
        };
        if (nativo) {
          if (camada) mostrarNaCamera({ latitude: config.center.lat, longitude: config.center.lng, zoom: config.zoom, bearing: 0 });
          await mapa.setOnCameraMoveStartedListener(() => {
            if (camadaEl && camada && !recebeMovimento) camadaEl.style.visibility = "hidden";
          });
          // a câmera a cada quadro serve aos ícones por cima do mapa (APK antigo) e, com o APK que mostra e esconde
          // (D-PROD-384), aos nomes: eles se ajustam enquanto o mapa mexe. Os marcadores do mapa andam sozinhos.
          // desligado (D-PROD-384, teste no celular): rever os nomes no meio do gesto travava o zoom; só quando o mapa para
          aoVivo = false;
          if (cancelado) return;
          if (camada || aoVivo) {
            try {
              ouvinteMovimentoRef.current = await pluginDoMapaGoogle().addListener("onCameraMove", (/** @type {any} */ e) => {
                if (e?.mapId !== mapa.id) return;
                recebeMovimento = true;
                ultimaCamera = e;
                if (!quadro) quadro = requestAnimationFrame(noQuadro);
              });
            } catch {
              ouvinteMovimentoRef.current = null; // plugin sem o evento: os ícones somem durante o movimento
            }
          }
          // O toque no ícone nativo (APK 1.0.8): abre o detalhe dele; no nome do pasto, abre o pasto.
          if (nativos) {
            await mapa.setOnMarkerClickListener((/** @type {any} */ e) => {
              const m = nativos.marcadorDoToque(e?.markerId);
              if (!m) return;
              if (tocarMapaRef.current) {
                if (Number.isFinite(m.lat) && Number.isFinite(m.lng)) tocarMapaRef.current({ lat: m.lat, lng: m.lng });
                return;
              }
              if (m.onClick) {
                m.onClick();
                return;
              }
              const tag = areaNoPonto(poligonosRef.current, m.lat, m.lng);
              const area = tag != null ? areasPorIdRef.current.get(String(tag)) : null;
              if (area) cliqueRef.current?.(area);
            });
            // D-PROD-430: o ícone do lote arrastado (com o "Mover" ligado) foi solto: ele volta para o lugar dele e quem
            // o pôs recebe o lugar onde o dedo soltou (o Mapa Geral abre a movimentação para o pasto desse lugar).
            if (typeof mapa.setOnMarkerDragEndListener === "function") {
              await mapa.setOnMarkerDragEndListener((/** @type {any} */ e) => {
                const m = nativos.marcadorDoToque(e?.markerId);
                nativos.devolver(e?.markerId);
                if (m?.aoSoltar && Number.isFinite(e?.latitude) && Number.isFinite(e?.longitude)) m.aoSoltar(e.latitude, e.longitude);
              });
            }
          }
          // Todo toque fora de ícone nativo vai para o mapa: no APK antigo, o ícone de cima nesse ponto abre o detalhe
          // dele; sem ícone, a área nesse ponto.
          /** @param {any} e */
          const tocarSemCamadaNativa = (e) => {
            const p = projecao?.(e?.latitude, e?.longitude);
            if (camada && p && camada.tocar(p.x, p.y)) return;
            const tag = areaNoPonto(poligonosRef.current, e?.latitude, e?.longitude);
            const area = tag != null ? areasPorIdRef.current.get(String(tag)) : null;
            if (area) cliqueRef.current?.(area);
          };
          await mapa.setOnMapClickListener((/** @type {any} */ e) => {
            if (tocarMapaRef.current) {
              if (Number.isFinite(e?.latitude) && Number.isFinite(e?.longitude)) tocarMapaRef.current({ lat: e.latitude, lng: e.longitude });
              return;
            }
            if (!camadaNativa) {
              tocarSemCamadaNativa(e);
              return;
            }
            // D-PROD-376: o Android diz qual item da camada está no ponto (o de cima que recebe toque); sem item, a área
            void camadaNativa.tocar(e?.latitude, e?.longitude).then((m) => {
              if (m?.onClick) m.onClick();
              else tocarSemCamadaNativa(e);
            });
          });
        } else if (typeof mapa.setOnMapClickListener === "function") {
          // site: o toque fora de pasto e de linha só serve para marcar o ponto da tarefa
          await mapa.setOnMapClickListener((/** @type {any} */ e) => {
            if (tocarMapaRef.current && Number.isFinite(e?.latitude)) tocarMapaRef.current({ lat: e.latitude, lng: e.longitude });
          });
        }
        const alvoDosMarcadores = camadaNativa || nativos || camada;
        definirRef.current = alvoDosMarcadores
          ? (g, l) => alvoDosMarcadores.definir(g, l)
          : typeof mapa.definirMarcadores === "function"
            ? (g, l) => mapa.definirMarcadores(g, l)
            : null;
        mapaProntoRef.current?.(
          alvoDosMarcadores
            ? {
                definirMarcadores: (/** @type {string} */ g, /** @type {any[]} */ l) => alvoDosMarcadores.definir(g, l),
                // D-PROD-430: os ícones dos lotes arrastam (marcadores do próprio mapa nativo)
                arrastaLotes: Boolean(nativos && typeof mapa.setOnMarkerDragEndListener === "function"),
                // D-PROD-379/384: nos marcadores do mapa nativo, o nome tem tamanho fixo e segue a tabela (regrasDosNomes.js)
                nomesFixos: Boolean(nativos),
                /** D-PROD-385: o ponto do mapa no meio da tela (a mira do editor), da última vez que o mapa parou. */
                centro: () => {
                  const c = Number.isFinite(cameraViva?.latitude) ? cameraViva : ultimaParada;
                  return Number.isFinite(c?.latitude) ? { lat: c.latitude, lng: c.longitude } : null;
                },
                /** "Localizar" (D-PROD-375): centraliza num ponto, no zoom do MapLibre. */
                centrar: (/** @type {number} */ lat, /** @type {number} */ lng, /** @type {number} */ zoom) =>
                  mapa
                    .setCamera({ coordinate: { lat, lng }, ...(Number.isFinite(zoom) ? { zoom: zoomDoGoogle(zoom) } : {}), animate: false })
                    ?.catch?.(() => {}),
                /** D-PROD-385: enquadra um desenho (os pontos dele) na tela, com folga para a barra e a dica do editor. */
                enquadrar: (/** @type {Array<{ lat: number, lng: number }>} */ pts) => {
                  const caixa = caixaDosPoligonos(/** @type {any} */ ([{ paths: pts || [] }]));
                  return caixa ? mapa.fitBounds(/** @type {any} */ (caixa), MARGEM_ENQUADRAR_DESENHO * escalaDoMapaGoogle())?.catch?.(() => {}) : undefined;
                },
                /** @param {(c: any) => void} f */
                aoMudarCamera: (f) => {
                  ouvintesCamera.add(f);
                  const projetar = el ? projetarNaCamera(ultimaParada, el.clientWidth, el.clientHeight) : null;
                  marcarTempoDeAbertura('parou');
                  if (projetar) f({ zoom: zoomDoMapLibre(ultimaParada.zoom), projetar, largura: el.clientWidth, altura: el.clientHeight, final: true });
                  return () => ouvintesCamera.delete(f);
                },
              }
            : mapa
        );
        await mapa.setOnPolygonClickListener((e) => {
          if (tocarMapaRef.current) {
            if (Number.isFinite(e?.latitude)) tocarMapaRef.current({ lat: e.latitude, lng: e.longitude });
            return;
          }
          const area = areasPorIdRef.current.get(String(e?.tag));
          if (area) cliqueRef.current?.(area);
        });
        // D-PROD-375: o toque na linha mostra o nome e o tipo dela
        if (typeof mapa.setOnPolylineClickListener === "function") {
          await mapa.setOnPolylineClickListener((/** @type {any} */ e) => {
            if (tocarMapaRef.current) {
              if (Number.isFinite(e?.latitude)) tocarMapaRef.current({ lat: e.latitude, lng: e.longitude });
              return;
            }
            const linha = linhasPorIdRef.current.get(String(e?.tag));
            if (linha) linhaRef.current?.(linha);
          });
        }
        await mapa.setOnCameraIdleListener((e) => {
          if (quadro) cancelAnimationFrame(quadro);
          quadro = 0;
          ultimaCamera = null;
          mostrarNaCamera(e);
          if (Number.isFinite(e?.latitude)) cameraViva = e;
          if (nativos) nativos.aoParar(zoomDoMapLibre(e?.zoom));
          avisarCamera(e, true);
          // D-PROD-384: no app o mapa fica sempre com o norte para cima e reto; parou girado ou inclinado, volta
          if (nativo && precisaEndireitar(e)) mapa.setCamera({ bearing: 0, angle: 0, animate: true })?.catch?.(() => {});
          if (!enquadrouRef.current || !Number.isFinite(e?.latitude)) return;
          try {
            localStorage.setItem(
              chaveDaVistaSalva(empresaId),
              JSON.stringify({ center: { lat: e.latitude, lng: e.longitude }, zoom: zoomDoMapLibre(e.zoom) })
            );
          } catch {
            /* armazenamento indisponível */
          }
        });
        marcarTempoDeAbertura('mapa');
        if (!cancelado) setPronto(true);
      } catch (erro) {
        if (!cancelado) falhaRef.current?.(erro);
      }
    })();
    return () => {
      cancelado = true;
      aoMoverRef.current = null;
      setPronto(false);
      idsRef.current = [];
      poligonosNoMapaRef.current = new Map();
      const mapa = mapaRef.current;
      mapaRef.current = null;
      registrarMapaGoogleAberto(null);
      if (mapa) mapaProntoRef.current?.(null);
      camadaRef.current?.limpar();
      camadaRef.current = null;
      void nativosRef.current?.limpar();
      nativosRef.current = null;
      void camadaNativaRef.current?.limpar();
      camadaNativaRef.current = null;
      ouvinteMovimentoRef.current?.remove();
      ouvinteMovimentoRef.current = null;
      poligonosRef.current = [];
      linhasIdsRef.current = [];
      linhasNoMapaRef.current = new Map();
      circuloIdsRef.current = [];
      definirRef.current = null;
      mapa?.destroy().catch(() => {});
    };
  }, [empresaId]);

  // App: com o Mapa Geral à vista, a página fica transparente em volta do mapa e o mapa recebe o toque; fora dela
  // (D-PROD-305: o Mapa Geral fica montado e escondido) o fundo volta e o mapa para de pegar os toques das outras telas.
  useEffect(() => {
    if (!pronto || !ehMapaGoogleNativo()) return undefined;
    const mapa = mapaRef.current;
    if (!ativo) {
      mapa?.disableTouch().catch(() => {});
      return undefined;
    }
    const fechar = abrirJanelaParaOMapa(elRef.current);
    mapa?.enableTouch().catch(() => {});
    // iOS: o WebKit pode recriar o scroll do mapa escondido; religa o mapa nativo ao contêiner (só no iOS)
    const cancelarReligar = religarMapaGoogleNoIos(mapa, elRef.current);
    return () => {
      cancelarReligar();
      fechar?.();
    };
  }, [pronto, ativo]);

  // D-PROD-567 (licença do Google): o logo e os termos do mapa nativo ficam à vista, fora do resumo e da coluna de
  // botões. A folga acompanha o tamanho do mapa e dos controles (e quando eles aparecem ou somem); os controles não mudam.
  useEffect(() => {
    if (!pronto || !ativo || !ehMapaGoogleNativo()) return undefined;
    const mapa = /** @type {any} */ (mapaRef.current);
    const el = elRef.current;
    if (!mapa || !el || typeof mapa.setPadding !== "function") return undefined;
    const raiz = el.closest(".mk-mapa") || el.parentElement?.parentElement || el;
    let ultima = "";
    let quadro = 0;
    /** @type {ResizeObserver | null} */
    const tamanhos = typeof ResizeObserver === "function" ? new ResizeObserver(() => agendar()) : null;
    const observados = new Set();
    const aplicar = () => {
      quadro = 0;
      if (mapaRef.current !== mapa) return;
      const controles = Array.from(raiz.querySelectorAll(CONTROLES_SOBRE_O_MAPA));
      for (const c of controles) {
        if (tamanhos && !observados.has(c)) {
          observados.add(c);
          tamanhos.observe(c);
        }
      }
      const folga = folgaDoLogo(el.getBoundingClientRect(), controles.map((c) => c.getBoundingClientRect()), escalaDoMapaGoogle());
      if (!folga) return;
      const chave = JSON.stringify(folga);
      if (chave === ultima) return;
      ultima = chave;
      mapa.setPadding(folga)?.catch?.(() => {});
    };
    function agendar() {
      if (!quadro) quadro = requestAnimationFrame(aplicar);
    }
    tamanhos?.observe(el);
    const mudancas = typeof MutationObserver === "function" ? new MutationObserver(agendar) : null;
    mudancas?.observe(raiz, { childList: true, subtree: true });
    window.addEventListener("resize", agendar);
    aplicar();
    return () => {
      if (quadro) cancelAnimationFrame(quadro);
      tamanhos?.disconnect();
      mudancas?.disconnect();
      window.removeEventListener("resize", agendar);
    };
  }, [pronto, ativo]);

  // D-PROD-385: com o editor aberto, o app pede a câmera a cada quadro (só então: fora do editor ela não é pedida,
  // para o mapa não pagar por isso). No site a câmera já chega no arrasto.
  useEffect(() => {
    if (!pronto || !cameraAoVivo || !ehMapaGoogleNativo()) return undefined;
    const idDoMapa = /** @type {any} */ (mapaRef.current)?.id;
    /** @type {{ remove: () => any } | null} */
    let ouvinte = null;
    let vivo = true;
    Promise.resolve(pluginDoMapaGoogle().addListener("onCameraMove", (/** @type {any} */ e) => {
      if (e?.mapId === idDoMapa) aoMoverRef.current?.(e);
    })).then((o) => {
      if (vivo) ouvinte = o;
      else o?.remove?.();
    }).catch(() => {
      /* APK sem o evento: a mira vale pela câmera da última parada */
    });
    return () => {
      vivo = false;
      ouvinte?.remove?.();
    };
  }, [pronto, cameraAoVivo]);

  // satélite ou mapa
  useEffect(() => {
    const mapa = mapaRef.current;
    if (!pronto || !mapa) return;
    mapa.setMapType(/** @type {any} */ (tipoDoMapaGoogle(tipoMapa))).catch(() => {});
  }, [pronto, tipoMapa]);

  // áreas: refeitas quando mudam as áreas, as cores (coloração) ou o estilo dos pastos
  useEffect(() => {
    const mapa = mapaRef.current;
    if (!pronto || !mapa) return undefined;
    let superada = false;
    const lista = mostrarAreas ? areas || [] : [];
    const escala = escalaDoMapaGoogle();
    const nativo = ehMapaGoogleNativo();
    // App (D-PROD-373): o polígono não pega o toque (o clique do mapa acha a área); no site, o Google acha
    const poligonos = poligonosDasAreas(lista, corDaArea, estiloPasto, escala).map((p) => (nativo ? { ...p, clickable: false } : p));
    filaRef.current = filaRef.current.then(async () => {
      if (mapaRef.current !== mapa) return;
      // uma troca mais nova já está na fila: ela põe os polígonos dela
      if (superada) return;
      try {
        // D-PROD-384: só o pasto que mudou sai e entra; o novo entra ANTES do velho sair (nada pisca)
        const { entram, saem, ficam } = planejarPoligonos(poligonosNoMapaRef.current, poligonos);
        areasPorIdRef.current = new Map(lista.map((a) => [String(a.id), a]));
        poligonosRef.current = poligonos;
        if (entram.length) {
          const ids = await mapa.addPolygons(/** @type {any} */ (entram.map((e) => e.poligono)));
          marcarTempoDeAbertura('desenho');
          entram.forEach((e, i) => ids[i] != null && ficam.set(e.chave, String(ids[i])));
        }
        poligonosNoMapaRef.current = ficam;
        idsRef.current = [...ficam.values()];
        if (saem.length && mapaRef.current === mapa) await mapa.removePolygons(saem);
      } catch (erro) {
        if (!superada && mapaRef.current === mapa) falhaRef.current?.(erro);
      }
    });
    return () => {
      superada = true;
    };
  }, [pronto, areas, mostrarAreas, corDaArea, estiloPasto]);

  // linhas (D-PROD-375): refeitas quando mudam (a fila é a mesma dos polígonos)
  // D-PROD-567: marcando o local da tarefa, a linha não pega o toque: ele vai para o mapa com o lugar do dedo (no
  // iPhone o toque na linha não traz o lugar, e o local não era marcado)
  const marcandoLocal = Boolean(onTocarMapa);
  useEffect(() => {
    const mapa = mapaRef.current;
    if (!pronto || !mapa || typeof mapa.addPolylines !== "function") return undefined;
    let superada = false;
    const lista = linhas || [];
    const polilinhas = linhasDoMapa(lista, escalaDoMapaGoogle(), marcandoLocal);
    filaRef.current = filaRef.current.then(async () => {
      if (mapaRef.current !== mapa) return;
      if (superada) return;
      try {
        // D-PROD-384: como nos pastos, só a linha que mudou sai e entra (a nova antes da velha sair)
        const { entram, saem, ficam } = planejarPoligonos(linhasNoMapaRef.current, polilinhas);
        linhasPorIdRef.current = new Map(lista.map((l) => [String(l.id), l]));
        if (entram.length) {
          const ids = await mapa.addPolylines(/** @type {any} */ (entram.map((e) => e.poligono)));
          entram.forEach((e, i) => ids[i] != null && ficam.set(e.chave, String(ids[i])));
        }
        linhasNoMapaRef.current = ficam;
        linhasIdsRef.current = [...ficam.values()];
        if (saem.length && mapaRef.current === mapa) await mapa.removePolylines(saem);
      } catch {
        /* mapa fechado no meio */
      }
    });
    return () => {
      superada = true;
    };
  }, [pronto, linhas, marcandoLocal]);

  // D-PROD-385: o rascunho do editor no mapa — a linha que liga os pontos, o preenchimento da área (3 pontos ou mais),
  // os pontos como marcadores (bolinha branca de borda laranja) e, com `medidas`, a metragem de cada lado. Na mesma fila dos polígonos: o novo entra, o velho sai.
  const desenhoChave = desenho ? JSON.stringify(desenho) : "";
  useEffect(() => {
    const mapa = mapaRef.current;
    if (!pronto || !mapa) return;
    const d = desenhoChave ? JSON.parse(desenhoChave) : null;
    const pontos = Array.isArray(d?.pontos) ? d.pontos.filter((p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lng)) : [];
    const escala = escalaDoMapaGoogle();
    const ehArea = d?.tipo === "area";
    const fechado = ehArea && pontos.length >= 3;
    // o mesmo desenho do cadastro: linha de 2,2 px, preenchimento leve, pontos brancos de borda laranja
    // D-PROD-405: os pontos do lote (`tipo: "pontos"`) são soltos: só os marcadores, sem a linha que os liga
    const soltos = d?.tipo === "pontos";
    const linhasNovas = pontos.length >= 2 && !soltos
      ? [{ path: fechado ? [...pontos, pontos[0]] : pontos, strokeColor: COR_DESENHO, strokeOpacity: 1, strokeWeight: EDITOR_VISUAL.linha * escala, clickable: false, zIndex: 50, tag: "desenho" }]
      : [];
    const areasNovas = fechado
      ? [{ paths: pontos, fillColor: COR_DESENHO, fillOpacity: OPACIDADE_FILL_DESENHO, strokeWeight: 0, strokeColor: COR_DESENHO, clickable: false, zIndex: 49, tag: "desenho" }]
      : [];
    void definirRef.current?.("desenho", [
      // a metragem de cada lado, presa ao mapa (embaixo dos pontos)
      ...(d?.medidas ? marcadoresDasMedidas(pontos, fechado, Boolean(d?.tocavel)) : []),
      ...marcadoresDoDesenho(pontos, d?.selecionado, d?.tocavel ? (alvo) => tocarDesenhoRef.current?.(alvo) : null, d?.tocavel ? pontosDoMeio(pontos, fechado) : []),
    ]);
    filaRef.current = filaRef.current.then(async () => {
      if (mapaRef.current !== mapa) return;
      try {
        const velhos = desenhoIdsRef.current;
        const linhasIds = linhasNovas.length && typeof mapa.addPolylines === "function" ? await mapa.addPolylines(/** @type {any} */ (linhasNovas)) : [];
        const areasIds = areasNovas.length ? await mapa.addPolygons(/** @type {any} */ (areasNovas)) : [];
        desenhoIdsRef.current = { linhas: (linhasIds || []).map(String), areas: (areasIds || []).map(String) };
        if (velhos.linhas.length) await mapa.removePolylines(velhos.linhas);
        if (velhos.areas.length) await mapa.removePolygons(velhos.areas);
      } catch {
        /* mapa fechado no meio */
      }
    });
  }, [pronto, desenhoChave]);

  // minha localização (D-PROD-375): o ponto azul (marcador, por cima de tudo) e o círculo da precisão. O círculo novo
  // entra antes do velho sair (não pisca a cada leitura do GPS).
  const latLocal = localizacao?.lat;
  const lngLocal = localizacao?.lng;
  const precisaoLocal = localizacao?.accuracy;
  useEffect(() => {
    const mapa = mapaRef.current;
    if (!pronto || !mapa) return;
    const pos = Number.isFinite(latLocal) && Number.isFinite(lngLocal) ? { lat: /** @type {number} */ (latLocal), lng: /** @type {number} */ (lngLocal), accuracy: precisaoLocal } : null;
    const ponto = marcadorDaLocalizacao(pos);
    void definirRef.current?.("localizacao", ponto ? [ponto] : []);
    if (typeof mapa.addCircles !== "function") return;
    const circulos = pos ? [circuloDaLocalizacao(pos, escalaDoMapaGoogle())] : [];
    filaRef.current = filaRef.current.then(async () => {
      if (mapaRef.current !== mapa) return;
      try {
        const velhos = circuloIdsRef.current;
        circuloIdsRef.current = circulos.length ? await mapa.addCircles(/** @type {any} */ (circulos)) : [];
        if (velhos.length) await mapa.removeCircles(velhos);
      } catch {
        /* mapa fechado no meio */
      }
    });
  }, [pronto, latLocal, lngLocal, precisaoLocal]);

  // primeira abertura sem vista salva: enquadra todas as áreas da fazenda (como o MapLibre, sem filtro nem camada).
  // Enquanto a consulta das áreas não termina, fica pendente e a vista não é gravada; fazenda sem áreas de fato:
  // a vista passa a ser gravada como está.
  const paraEnquadrar = areasDaFazenda ?? areas;
  useEffect(() => {
    const mapa = mapaRef.current;
    if (!pronto || !mapa || enquadrouRef.current) return;
    const escala = escalaDoMapaGoogle();
    const caixa = caixaDosPoligonos(poligonosDasAreas(paraEnquadrar || [], () => null, undefined, escala));
    if (!caixa && !areasCarregadas) return;
    enquadrouRef.current = true;
    if (!caixa) return;
    filaRef.current = filaRef.current.then(async () => {
      if (mapaRef.current !== mapa) return;
      await mapa.fitBounds(/** @type {any} */ (caixa), MARGEM_ENQUADRAR * escala).catch(() => {});
    });
  }, [pronto, paraEnquadrar, areasCarregadas]);

  // App: o elemento do plugin (ele abre o "buraco" para o mapa nativo). Site: um div comum (o elemento do plugin
  // apaga o conteúdo quando volta à página, e o mapa do site mora dentro dele).
  // `isolation: isolate` nos dois, como no MapLibre: a ordem dos marcadores (z-index 500 a 3000) fica dentro do mapa e
  // não passa por cima da barra, do resumo e das janelas do Mapa Geral.
  const estilo = { display: "block", width: "100%", height: "100%" };
  return ehMapaGoogleNativo() ? (
    <div style={{ position: "relative", width: "100%", height: "100%", isolation: "isolate" }}>
      <capacitor-google-map ref={elRef} data-testid="mapa-geral-google" style={estilo} />
      {/* os marcadores por cima do mapa nativo: o div não pega o toque (vai para o mapa); só a imagem pega */}
      <div
        ref={camadaElRef}
        data-testid="mapa-google-marcadores-app"
        style={{ position: "absolute", inset: 0, overflow: "hidden", pointerEvents: "none" }}
      />
      {/* D-PROD-384: fundo escuro enquanto o mapa abre (em vez do claro); some quando o mapa fica pronto */}
      <div
        data-testid="mapa-google-carregando"
        aria-hidden="true"
        style={{ position: "absolute", inset: 0, pointerEvents: "none", background: COR_MAPA_CARREGANDO, opacity: pronto ? 0 : 1, transition: "opacity 250ms ease-out" }}
      />
    </div>
  ) : (
    <div ref={/** @type {any} */ (elRef)} data-testid="mapa-geral-google" style={{ ...estilo, isolation: "isolate" }} />
  );
}
