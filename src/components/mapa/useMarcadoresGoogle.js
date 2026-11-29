/*
 * GUIA DE EDIÇÃO — MARCADORES NO MAPA DO GOOGLE DO SITE (D-PROD-369): o que vai em cada marcador sai de
 * src/lib/maplibre/itensDoMapaGeral.js (o mesmo do MapLibre); a imagem, do mesmo desenho e cache (lotesNoMapa.js,
 * pontosNoMapa.js); a posição e a ordem, das constantes daqui (iguais às camadas do MapLibre). A camada que mostra
 * as imagens fica em src/lib/mapaNativo/mapaGoogleWeb.js.
 */
import { useEffect, useMemo, useRef } from "react";

import { itensDaSuplementacao, itensDasTarefas, itensDosLotes, itensDosPontos } from "@/lib/maplibre/itensDoMapaGeral.js";
import { NIVEIS, colocacaoDoNome, montarNomes, nivelDosNomes } from "@/lib/mapaNativo/nomesGoogle.js";
import { DESLOC_NOME_COM_LOTE_PX, avisarFalhaNome, esperarFonteDosNomes, pedidoImagemNome } from "@/lib/maplibre/nomesNoMapa.js";
import { centroideArea, siglaDaArea } from "@/lib/maplibre/mapaGeralRender.js";
import { MS_ESPERA_PARADO, MUITOS_PASTOS, estadoDoNome, fatorDaLetra, hectaresDoPasto, nomeNoMapa, textoDaArea } from "@/lib/mapaNativo/regrasDosNomes.js";
import { chaveDaImagemDoNome, linhasDaImagem, pedidoDaImagemDoNome } from "@/lib/mapaNativo/imagemDoNome.js";
import { ZOOM_SEM_GRUPO, agruparLotes, chaveDoGrupo, idDoGrupo, pedidoDaImagemDoGrupo, zoomQueSepara } from "@/lib/mapaNativo/agrupamentoDosLotes.js";
import {
  DESLOC_IDENT_PX,
  OFFSET_LOTE_COM_NOME_PX,
  OFFSET_LOTE_PX,
  desenharImagemReserva,
  garantirImagens,
  imagemPronta,
  pixelRatioDaTela,
} from "@/lib/maplibre/lotesNoMapa.js";
import { avisarFalhaPonto } from "@/lib/maplibre/pontosNoMapa.js";

/**
 * Ordem dos marcadores (maior por cima), a mesma das camadas do MapLibre e dos z-index de antes:
 * cocho 500 < ponto 800 < lote 1000 (com alerta por cima) < identificador < tarefa 2500 < tarefa Urgente 3000.
 */
/** O nome do pasto fica POR BAIXO dos ícones (D-PROD-382: no site, a letra cobria lote, cocho e ponto). */
export const ORDEM_GOOGLE = Object.freeze({ supl: 500, pontos: 800, lote: 1000, loteComAlerta: 1001, ident: 1002, grupo: 1003, tarefa: 2500, urgente: 3000, nome: 100 });
/** Durante o movimento o nível dos nomes é revisto no máximo a cada tanto (ms), só pelos pastos à vista (D-PROD-347). */
export const MS_NIVEL_NO_MOVIMENTO = 120;

/** Imagens já convertidas em URL, por chave e densidade (a conversão é feita uma vez). */
const urls = new Map();
/** Quanto um grupo de pontos espera as figuras antes de sair com a reserva no que faltar (ms), como no MapLibre. */
export const MS_ESPERA_IMAGENS = 250;
/** No app (marcadores do mapa nativo), a espera pela figura antes de pôr a reserva (D-PROD-382). */
export const MS_ESPERA_IMAGENS_APP = 1500;
/** Passou disso, o cache de URLs recomeça (as imagens em uso são refeitas na próxima publicação). */
const MAX_URLS = 600;

/**
 * Imagem desenhada (pixels) → URL `data:` para o `<img>` do mapa.
 * @param {import('@/lib/maplibre/lotesNoMapa.js').Raster} r @param {string} chave
 * @returns {string | null}
 */
export function urlDaImagem(r, chave) {
  const k = `${chave}@${r.pixelRatio}`;
  const pronta = urls.get(k);
  if (pronta) return pronta;
  if (typeof document === "undefined") return null;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = r.imagem.width;
    canvas.height = r.imagem.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(r.imagem.data), r.imagem.width, r.imagem.height), 0, 0);
    const url = canvas.toDataURL("image/png");
    if (urls.size >= MAX_URLS) urls.clear();
    urls.set(k, url);
    return url;
  } catch {
    return null;
  }
}

/**
 * Marcador de uma imagem pronta, ou null se não há imagem.
 * @param {{ id: string, lngLat: [number, number], r: any, chave: string, dx?: number, dy?: number, z: number, titulo?: string, onClick?: () => void, escala?: (zoom: number) => number, ancora?: "centro" | "topo", semToque?: boolean, fator?: number }} p
 * @returns {import('@/lib/mapaNativo/mapaGoogleWeb.js').MarcadorWeb | null}
 */
function marcador({ id, lngLat, r, chave, dx = 0, dy = 0, z, titulo, onClick, escala, ancora, semToque, fator = 1 }) {
  if (!r) return null;
  const url = urlDaImagem(r, chave);
  if (!url) return null;
  /** @type {import('@/lib/mapaNativo/mapaGoogleWeb.js').MarcadorWeb} */
  // `fator`: a imagem foi desenhada com essa parte dos pixels (o nome menor do app): o tamanho na tela acompanha
  const m = { id, lat: lngLat[1], lng: lngLat[0], url, w: r.w * fator, h: r.h * fator, dx, dy, z, titulo, onClick };
  if (escala) m.escala = escala;
  if (ancora) m.ancora = ancora;
  if (semToque) m.semToque = true;
  return m;
}

/**
 * Lotes, cochos, pontos e tarefas no mapa do Google do SITE (D-PROD-369), com o mesmo contrato do `useMapRenderer`
 * (`syncLotes`, `syncPontos`, `syncPontosSuplementacao`, `syncTarefas`): o `MapaGeral` chama com os mesmos filtros,
 * permissões e cliques. Sem o mapa do Google do site (ainda abrindo, ou o mapa nativo do app, que não tem
 * `definirMarcadores`), não faz nada.
 *
 * D-PROD-374: os nomes dos pastos (`syncLabels`), com o nível revisto a cada câmera (`aoMudarCamera` do mapa).
 * Ainda não: arrastar lote, piscar o identificador do lote com alerta.
 * @param {any} mapa o objeto de `criarMapaGoogleWeb` (ou null)
 */
/**
 * Um pasto no mapa do app (D-PROD-384): o ponto do nome, o nome e a sigla já cortados, os hectares (para a faixa da
 * tabela) e a linha de baixo — a extra do modo de cor (lotação, situação) ou, sem ela, os hectares.
 * @typedef {{ id: string, lat: number, lng: number, nome: string, sigla: string, hectares: number | null, embaixo: string | null }} PastoDoApp
 */

/**
 * Os pastos do app a partir das áreas.
 * @param {any[]} areas @param {((area: any) => string | null) | null | undefined} extraTextFn @param {boolean} showHectares
 * @returns {Map<string, PastoDoApp>}
 */
export function pastosDoApp(areas, extraTextFn, showHectares) {
  /** @type {Map<string, PastoDoApp>} */
  const pastos = new Map();
  for (const area of areas || []) {
    const centro = centroideArea(area);
    if (!centro || area?.id == null) continue;
    const hectares = hectaresDoPasto(area);
    const extra = (extraTextFn ? extraTextFn(area) : null) || null;
    const id = String(area.id);
    pastos.set(id, {
      id,
      lat: centro.lat,
      lng: centro.lng,
      nome: nomeNoMapa(area.nome || ""),
      sigla: nomeNoMapa(siglaDaArea(area)),
      hectares,
      embaixo: extra || (showHectares ? textoDaArea(hectares) : null),
    });
  }
  return pastos;
}

export default function useMarcadoresGoogle(mapa) {
  const seqRef = useRef(/** @type {Record<string, number>} */ ({}));
  // nomes dos pastos (D-PROD-374): os nomes, o nível de agora, a última câmera e os ícones de lote (obstáculos)
  const nomesRef = useRef(/** @type {Map<string, import('@/lib/mapaNativo/nomesGoogle.js').NomeDoPasto>} */ (new Map()));
  const nivelRef = useRef(/** @type {import('@/lib/mapaNativo/nomesGoogle.js').NivelNome} */ ("tudo"));
  const cameraRef = useRef(/** @type {import('@/lib/mapaNativo/nomesGoogle.js').CameraNomes | null} */ (null));
  const lotesInfoRef = useRef(/** @type {Map<string, { lat: number, lng: number, tamanho: { w: number, h: number } }>} */ (new Map()));
  const argsLotesRef = useRef(/** @type {any[] | null} */ (null));
  const seqNomesRef = useRef(0);
  const ultimaRevisaoRef = useRef(0);
  // D-PROD-384 (app): a assinatura dos nomes publicados (só publica de novo se ela mudar) e a espera do mapa parado
  const assinaturaAppRef = useRef("");
  // D-PROD-384 (app): os marcadores dos lotes (todos, sem grupo), o ponto de cada lote e a assinatura dos grupos
  const lotesAppRef = useRef(/** @type {{ lista: any[], pontos: import('@/lib/mapaNativo/agrupamentoDosLotes.js').PontoDoLote[], versao: number }} */ ({ lista: [], pontos: [], versao: 0 }));
  const assinaturaGruposRef = useRef("");
  const esperaParadoRef = useRef(/** @type {ReturnType<typeof setTimeout> | null} */ (null));

  const api = useMemo(() => {
    const temMarcadores = Boolean(mapa && typeof mapa.definirMarcadores === "function");
    // D-PROD-379/384: no app (marcadores do mapa nativo) o nome tem tamanho fixo e segue a tabela (regrasDosNomes.js)
    const nomesFixos = Boolean(mapa?.nomesFixos);
    /**
     * App (D-PROD-384): cada pasto, pelo tamanho e pelo zoom em que o mapa parou, mostra o nome, a sigla ou nada
     * (`estadoDoNome`); a letra cresce em degraus de perto (`fatorDaLetra`). O nome e a sigla de cada pasto ficam no
     * mapa, o que não é do estado de agora escondido: trocar é só mostrar e esconder. Só publica se algo mudou.
     */
    const publicarNomesApp = () => {
      const camera = cameraRef.current;
      const pastos = /** @type {Map<string, PastoDoApp>} */ (/** @type {any} */ (nomesRef.current));
      const zoom = camera ? camera.zoom + 1 : NaN;
      const muitos = pastos.size > MUITOS_PASTOS;
      const fator = fatorDaLetra(zoom);
      const pr = pixelRatioDaTela();
      const itens = [];
      const pedidos = [];
      const partes = [String(fator)];
      for (const p of pastos.values()) {
        const estado = estadoDoNome(p.hectares, zoom, muitos);
        const comLote = lotesInfoRef.current.has(p.id);
        const nome = linhasDaImagem(p.nome, p.embaixo, fator);
        // a sigla vai sozinha, sem a linha de baixo (hectares ou extra): só o nome inteiro leva os hectares
        const sigla = linhasDaImagem(p.sigla, null, fator);
        itens.push({ p, estado, comLote, nome, sigla });
        pedidos.push(pedidoDaImagemDoNome(nome, pr), pedidoDaImagemDoNome(sigla, pr));
        partes.push(`${p.id}:${estado}:${comLote ? 1 : 0}:${chaveDaImagemDoNome(nome)}:${chaveDaImagemDoNome(sigla)}`);
      }
      const assinatura = partes.join("|");
      if (assinatura === assinaturaAppRef.current) return Promise.resolve();
      assinaturaAppRef.current = assinatura;
      return publicar(
        "nomes",
        pedidos,
        () => {
          const lista = [];
          for (const { p, estado, comLote, nome, sigla } of itens) {
            // sem lote, o nome no meio do ponto do pasto; com lote, o topo do nome logo abaixo do ícone
            const posicao = comLote ? { dy: DESLOC_NOME_COM_LOTE_PX[1], ancora: /** @type {const} */ ("topo") } : { dy: 0, ancora: /** @type {const} */ ("centro") };
            const kNome = chaveDaImagemDoNome(nome);
            const kSigla = chaveDaImagemDoNome(sigla);
            const mNome = marcador({ id: p.id, lngLat: [p.lng, p.lat], r: imagemPronta(kNome, pr), chave: kNome, z: ORDEM_GOOGLE.nome, semToque: true, ...posicao });
            if (mNome) {
              if (!(estado === "nome" || (estado === "sigla" && kSigla === kNome))) mNome.oculto = true;
              lista.push(mNome);
            }
            if (kSigla === kNome) continue;
            const mSigla = marcador({ id: `${p.id}|sg`, lngLat: [p.lng, p.lat], r: imagemPronta(kSigla, pr), chave: kSigla, z: ORDEM_GOOGLE.nome, semToque: true, ...posicao });
            if (mSigla) {
              if (estado !== "sigla") mSigla.oculto = true;
              lista.push(mSigla);
            }
          }
          if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("maike:nomes-por-tabela"));
          return lista;
        },
        () => {
          // um nome que não pôde ser desenhado: na próxima vez tenta de novo
          assinaturaAppRef.current = "";
          avisarFalhaNome();
        },
        [],
        pr
      );
    };
    /** Os grupos (de 2 ou mais lotes) no zoom inteiro da última câmera; sem câmera ou bem perto, nenhum. */
    const gruposAgora = (/** @type {import('@/lib/mapaNativo/agrupamentoDosLotes.js').PontoDoLote[]} */ pontos) => {
      const camera = cameraRef.current;
      const zoom = camera ? Math.floor(camera.zoom + 1) : NaN;
      const grupos = Number.isFinite(zoom) && zoom < ZOOM_SEM_GRUPO ? agruparLotes(pontos, zoom).filter((g) => g.ids.length > 1) : [];
      return { zoom, grupos };
    };
    /** Os marcadores dos lotes com os que estão num grupo escondidos (o lote e o identificador dele). */
    const esconderNoGrupo = (/** @type {any[]} */ lista, /** @type {any[]} */ grupos) => {
      const noGrupo = new Set(grupos.flatMap((g) => g.ids));
      return lista.map((m) => (noGrupo.has(String(m.id).split("|")[0]) ? { ...m, oculto: true } : m));
    };
    /**
     * App (D-PROD-384): os lotes perto um do outro, no zoom inteiro em que o mapa parou, viram um grupo (a bolinha com
     * o total de cabeças); os lotes do grupo ficam no mapa, escondidos. Do ZOOM_SEM_GRUPO em diante, nenhum grupo.
     * Só publica se os grupos mudaram.
     */
    const publicarGrupos = () => {
      if (!nomesFixos || !temMarcadores) return Promise.resolve();
      const { lista, pontos, versao } = lotesAppRef.current;
      const { zoom, grupos } = gruposAgora(pontos);
      const assinatura = `${versao}|${grupos.map((g) => `${g.ids.join(",")}:${g.cabecas}`).join(";")}`;
      if (assinatura === assinaturaGruposRef.current) return Promise.resolve();
      assinaturaGruposRef.current = assinatura;
      // os lotes: os mesmos marcadores; os que estão num grupo, escondidos (voltam sem ser refeitos)
      mapa.definirMarcadores("lotes", esconderNoGrupo(lista, grupos));
      const pr = pixelRatioDaTela();
      const porId = new Map(pontos.map((p) => [p.id, p]));
      return publicar(
        "grupos",
        grupos.map((g) => pedidoDaImagemDoGrupo(g.cabecas, pr)),
        () =>
          grupos.map((g) => {
            const membros = g.ids.map((id) => porId.get(id)).filter(Boolean);
            return marcador({
              id: idDoGrupo(g),
              lngLat: [g.lng, g.lat],
              r: imagemPronta(chaveDoGrupo(g.cabecas), pr),
              chave: chaveDoGrupo(g.cabecas),
              z: ORDEM_GOOGLE.grupo,
              // o toque aproxima até o zoom em que o grupo se separa (o `centrar` é no zoom do MapLibre)
              onClick: () => mapa.centrar?.(g.lat, g.lng, zoomQueSepara(/** @type {any[]} */ (membros), zoom) - 1),
            });
          }),
        () => {
          assinaturaGruposRef.current = "";
        },
        [],
        pr
      );
    };
    const proximo = (/** @type {string} */ grupo) => (seqRef.current[grupo] = (seqRef.current[grupo] || 0) + 1);

    /**
     * Desenha o que falta e publica o grupo; uma chamada mais nova descarta a anterior.
     * @param {string} grupo @param {any[]} pedidos @param {() => any[]} montar @param {() => void} [aoFalhar] @param {any[]} [reservas]
     */
    const publicar = (grupo, pedidos, montar, aoFalhar, reservas = [], prDoGrupo = 0) => {
      if (!temMarcadores) return Promise.resolve();
      const seq = proximo(grupo);
      const pr = prDoGrupo || pixelRatioDaTela();
      const aplicar = () => {
        if (seqRef.current[grupo] !== seq) return;
        const lista = montar().filter(Boolean);
        mapa.definirMarcadores(grupo, lista);
      };
      // Como o `sincronizarGrupo` do MapLibre: as reservas (desenhadas na hora) primeiro; as figuras esperam no máximo
      // MS_ESPERA_IMAGENS. Uma figura remota lenta não segura o grupo: ele sai com a reserva e é publicado de novo quando
      // ela chega.
      const esperaReservas = reservas.length ? garantirImagens(reservas, pr, aoFalhar) : null;
      const esperaImagens = garantirImagens(pedidos, pr, aoFalhar);
      if (!esperaReservas && !esperaImagens) {
        aplicar();
        return Promise.resolve();
      }
      // no app (D-PROD-382) espera mais a figura certa: o ícone entra uma vez, sem a troca reserva → figura
      const prazo = () => new Promise((r) => setTimeout(r, nomesFixos ? MS_ESPERA_IMAGENS_APP : MS_ESPERA_IMAGENS));
      return (esperaReservas || Promise.resolve())
        .then(() => (esperaImagens && reservas.length ? Promise.race([esperaImagens, prazo()]) : esperaImagens))
        .then(() => {
          aplicar();
          return reservas.length ? esperaImagens : null;
        })
        .then(() => {
          if (esperaImagens && reservas.length) aplicar();
        });
    };

    /** Cochos, pontos ou tarefas: a figura ou, sem ela, a reserva (o ponto nunca some). */
    const publicarPontos = (/** @type {string} */ grupo, /** @type {import('@/lib/maplibre/itensDoMapaGeral.js').PontoNoMapa[]} */ itens, /** @type {(ref: any, item: any) => number} */ ordem, /** @type {(ref: any) => void} */ aoClicar) => {
      const pr = pixelRatioDaTela();
      return publicar(
        grupo,
        itens.map((i) => i.pedidos.imagem),
        () =>
          itens.map(({ item, ref }) => {
            const pronta = imagemPronta(item.imagem, pr);
            const r = pronta || imagemPronta(item.reserva, pr);
            return marcador({ id: item.id, lngLat: item.lngLat, r, chave: pronta ? item.imagem : item.reserva, z: ordem(ref, item), titulo: item.titulo, onClick: () => aoClicar(ref) });
          }),
        avisarFalhaPonto,
        itens.map((i) => i.pedidos.reserva)
      );
    };

    /**
     * Publica os nomes no nível dado (ou no da última câmera). Os três níveis de cada pasto ficam desenhados, para a
     * troca de nível não esperar desenho.
     *
     * No app (D-PROD-384), os nomes da tabela (`publicarNomesApp`).
     * @param {any} [nivelDado] o nível (só no site)
     */
    const publicarNomes = (nivelDado) => {
      if (nomesFixos) return publicarNomesApp();
      const nomes = nomesRef.current;
      const camera = cameraRef.current;
      const nivel = nivelDado || (camera && nomes.size ? nivelDosNomes(nomes, camera, lotesInfoRef.current) : nivelRef.current);
      nivelRef.current = nivel;
      const pr = pixelRatioDaTela();
      const pedidos = [];
      for (const n of nomes.values()) {
        for (const nv of NIVEIS) if (n.niveis[nv].linhas.length) pedidos.push(pedidoImagemNome(n.niveis[nv].linhas, pr));
      }
      return publicar(
        "nomes",
        pedidos,
        () =>
          [...nomes.values()].map((n) => {
            const c = colocacaoDoNome(n, nivel, lotesInfoRef.current.has(n.id));
            if (!c.linhas.length) return null;
            return marcador({ id: n.id, lngLat: [n.lng, n.lat], r: imagemPronta(c.chave, pr), chave: c.chave, dy: c.dy, z: ORDEM_GOOGLE.nome, escala: c.escala, ancora: c.ancora, semToque: true });
          }),
        avisarFalhaNome,
        [],
        pr
      );
    };

    const api = {
      /** Mesmos argumentos do `useMapRenderer.syncLotes` (arrastar e piscar ficam para depois). */
      syncLotes(lotesFiltrados, areas, show, categoriasManejo, onClickLotes, _onDragLotes, _canDragLotes, blinkAlerts = false) {
        if (!temMarcadores) return Promise.resolve();
        argsLotesRef.current = [lotesFiltrados, areas, show, categoriasManejo, onClickLotes, _onDragLotes, _canDragLotes, blinkAlerts];
        const pr = pixelRatioDaTela();
        const { itens, pedidos } = itensDosLotes({ lotesFiltrados, areas, show, categoriasManejo, blinkAlerts, pixelRatio: pr });
        return publicar("lotes", pedidos, () => {
          const lista = [];
          /** @type {Map<string, { lat: number, lng: number, tamanho: { w: number, h: number } }>} */
          const info = new Map();
          for (const [areaId, l] of itens) {
            const { item } = l;
            // a imagem que falhou: o círculo verde (a reserva do MapLibre)
            const pronta = imagemPronta(item.imagem, pr);
            const r = pronta || desenharImagemReserva(pr);
            const aoClicar = () => onClickLotes?.(l.lotesNaArea);
            // pasto com nome: o par ícone + nome (o ícone sobe, D-PROD-128/349)
            const [dx, dy] = nomesRef.current.has(areaId) ? OFFSET_LOTE_COM_NOME_PX : OFFSET_LOTE_PX;
            if (r) info.set(areaId, { lat: item.lngLat[1], lng: item.lngLat[0], tamanho: { w: r.w, h: r.h } });
            lista.push(
              marcador({
                id: areaId,
                lngLat: item.lngLat,
                r,
                chave: pronta ? item.imagem : "mg-lote-reserva",
                dx,
                dy,
                z: item.alerta ? ORDEM_GOOGLE.loteComAlerta : ORDEM_GOOGLE.lote,
                onClick: aoClicar,
              })
            );
            if (item.ident) {
              lista.push(
                marcador({
                  id: `${areaId}|ident`,
                  lngLat: item.lngLat,
                  r: imagemPronta(item.ident, pr),
                  chave: item.ident,
                  dx: dx + DESLOC_IDENT_PX[0],
                  dy: dy + DESLOC_IDENT_PX[1],
                  z: ORDEM_GOOGLE.ident,
                  onClick: aoClicar,
                })
              );
            }
          }
          // quais pastos têm lote mudou: os nomes desses pastos mudam de lugar (embaixo do ícone)
          const mudou = [...info.keys()].sort().join(",") !== [...lotesInfoRef.current.keys()].sort().join(",");
          lotesInfoRef.current = info;
          if (mudou && nomesRef.current.size) queueMicrotask(() => void publicarNomes());
          if (nomesFixos) {
            // app: os grupos são refeitos com os lotes novos (os do grupo vão escondidos já nesta publicação)
            const pontos = [...itens.values()].map(({ item }) => ({ id: item.areaId, lat: item.lngLat[1], lng: item.lngLat[0], cabecas: item.cabecas }));
            lotesAppRef.current = { lista, pontos, versao: lotesAppRef.current.versao + 1 };
            queueMicrotask(() => void publicarGrupos());
            return esconderNoGrupo(lista, gruposAgora(pontos).grupos);
          }
          return lista;
        });
      },
      /** Pontos de referência (bebedouro incluído); sem callback, nada no clique (o popup é do MapLibre). */
      syncPontos(pontos, show, iconesConfig, onClickPonto) {
        if (!temMarcadores) return Promise.resolve();
        const itens = itensDosPontos({ pontos, show, iconesConfig, pixelRatio: pixelRatioDaTela() });
        return publicarPontos("pontos", itens, () => ORDEM_GOOGLE.pontos, (p) => onClickPonto?.(p));
      },
      syncPontosSuplementacao(pontosSupl, show, iconesConfig, onClick) {
        if (!temMarcadores) return Promise.resolve();
        const itens = itensDaSuplementacao({ pontosSupl, show, iconesConfig, pixelRatio: pixelRatioDaTela() });
        return publicarPontos("supl", itens, () => ORDEM_GOOGLE.supl, (p) => onClick?.(p));
      },
      syncTarefas(tarefasMapa, areas, iconesConfig, onClickTarefa, hoje) {
        if (!temMarcadores) return Promise.resolve();
        const itens = itensDasTarefas({ tarefasMapa, areas, iconesConfig, hoje, pixelRatio: pixelRatioDaTela() });
        return publicarPontos("tarefas", itens, (_t, item) => (item.urgente ? ORDEM_GOOGLE.urgente : ORDEM_GOOGLE.tarefa), (t) => onClickTarefa?.(t));
      },
      /**
       * Nomes dos pastos (D-PROD-374), mesmos argumentos do `useMapRenderer.syncLabels`. Espera a letra Inter (como o
       * MapLibre) antes de medir; o nível sai da última câmera.
       */
      syncLabels(areas, show, extraTextFn, showHectares = true) {
        if (!temMarcadores) return Promise.resolve();
        const seq = ++seqNomesRef.current;
        const montar = () => {
          if (seq !== seqNomesRef.current) return Promise.resolve();
          const antes = nomesRef.current;
          nomesRef.current = !show ? new Map() : nomesFixos ? /** @type {any} */ (pastosDoApp(areas, extraTextFn, showHectares)) : montarNomes(areas, { extraTextFn, showHectares });
          // quais pastos têm nome mudou: os lotes desses pastos mudam de posição (o par ícone + nome)
          const chaves = (/** @type {Map<string, any>} */ m) => [...m.keys()].sort().join(",");
          if (chaves(antes) !== chaves(nomesRef.current) && argsLotesRef.current) {
            void api.syncLotes(.../** @type {[any, any, any, any, any, any, any, any]} */ (argsLotesRef.current));
          }
          return publicarNomes();
        };
        const espera = esperarFonteDosNomes();
        return espera ? espera.then(montar) : montar();
      },
      /**
       * A câmera mudou (o mapa avisa): durante o movimento o nível é revisto só pelos pastos à vista e no máximo a cada
       * MS_NIVEL_NO_MOVIMENTO; quando o mapa para, por todos. Só publica se o nível mudou (o tamanho no zoom é a
       * `escala` do marcador).
       * @param {import('@/lib/mapaNativo/nomesGoogle.js').CameraNomes & { final?: boolean }} camera
       */
      revisarNomes(camera) {
        cameraRef.current = camera;
        if (!temMarcadores) return;
        if (nomesFixos) {
          // app (D-PROD-384): só com o mapa parado, e só depois de MS_ESPERA_PARADO parado (um toque rápido não refaz nada)
          if (!camera.final) return;
          if (esperaParadoRef.current) clearTimeout(esperaParadoRef.current);
          esperaParadoRef.current = setTimeout(() => {
            esperaParadoRef.current = null;
            if (nomesRef.current.size) void publicarNomesApp();
            void publicarGrupos();
          }, MS_ESPERA_PARADO);
          return;
        }
        if (!nomesRef.current.size) return;
        const agora = typeof performance !== "undefined" ? performance.now() : Date.now();
        if (!camera.final && agora - ultimaRevisaoRef.current < MS_NIVEL_NO_MOVIMENTO) return;
        ultimaRevisaoRef.current = agora;
        const nivel = nivelDosNomes(nomesRef.current, camera, lotesInfoRef.current, { soNaTela: !camera.final });
        if (nivel !== nivelRef.current) void publicarNomes(nivel);
      },
    };
    return api;
  }, [mapa]);

  // o mapa avisa a câmera (zoom, projeção, tamanho da tela): o nível dos nomes é revisto
  useEffect(() => {
    if (!mapa?.aoMudarCamera) return undefined;
    const desligar = mapa.aoMudarCamera((/** @type {any} */ camera) => api.revisarNomes(camera));
    return () => {
      desligar?.();
      if (esperaParadoRef.current) clearTimeout(esperaParadoRef.current);
      esperaParadoRef.current = null;
      assinaturaAppRef.current = "";
      assinaturaGruposRef.current = "";
    };
  }, [mapa, api]);

  return api;
}
