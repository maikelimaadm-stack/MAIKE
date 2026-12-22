import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useCabecalhoDoSistema } from "@/lib/nativo/useTopoNativoIos";
import { useQueryClient } from "@tanstack/react-query";
import { X, Plus, Check, Hexagon, MapPin, Spline, Undo2, Package, Flag, PenLine, FileText, Trash2, Loader2, Ruler, Magnet, Layers, Move, ListPlus, List } from "lucide-react";
import { toast } from "sonner";

import { MobileSheetPortalCtx, useCelular } from "@/components/common/MobileSheet";
import { B1LinhaAcao } from "@/components/cadastro/base1/B1Linha";
import { confirmar, confirmarExclusao } from "@/lib/maikeConfirmar";
import FormularioArea, { FORMULARIO_AREA_ID } from "./FormularioArea";
import FormularioPonto, { FORMULARIO_PONTO_ID } from "./FormularioPonto";
import FormularioLinha, { FORMULARIO_LINHA_ID } from "./FormularioLinha";
import PainelPontosEmLote from "./PainelPontosEmLote";
import FaixaEscolhaNoMapa from "./FaixaEscolhaNoMapa";
import { useLoteDePontos } from "./useLoteDePontos";
import { invalidarCachesDoMapa } from "./invalidarCachesMapa";
import { areaHectares, comprimentoMetros, perimetroMetros, validateLineForSave, validatePolygonForSave } from "@/lib/geografia/medidas.js";
import { anelSeAutoIntersecta } from "@/lib/geografia/topologia.js";
import { parseVertices, stripClosingVertex, toPersistedCoords } from "@/lib/geografia/coords.js";
import { atualizarArea, atualizarLinha, excluirArea, excluirLinha, excluirPontoComCascata, pontoComLigacoes } from "@/services/mapaService";
import { getApiErrorMessage, hasApiErrorCode, API_ERROR_CODES } from "@/apis/_core/ApiError";
import { versaoVista } from "@/lib/offline/versaoVista";
import { useEmpresaSelecionadaId } from "@/hooks/useEmpresaSelecionadaId";
import { COR_DESENHO } from "@/lib/maplibre/estiloAreas.js";
import { CLIQUE_MAXIMO_PX, MEDIDA_VISUAL, VISUAL, alvoNaTela, alvosDoIma, cabeNaTela, grudar, hectaresDepoisDaForma, mesmosPontos, metrosDoLado, pontosDoMeio, temMouse } from "@/lib/mapaNativo/editorNoMapa.js";
import "@/styles/editor-no-mapa.css";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { useVoltar } from "@/lib/app/botaoVoltar";
import { CLASSE_PAINEL_EDITOR, CLASSE_PAINEL_ESCOLHENDO, usePainelDoMapa } from "@/lib/painelDoMapa";
import { numeroNaTela } from "@/lib/regional/formato";
import { distanciaNaTela } from "@/lib/regional/medidas";
import { vinculosDoPonto } from "@/lib/vinculos/vinculosDaLinha";
import { abrirVinculos } from "@/lib/vinculos/vinculosBus";
import { t, tn } from "@/lib/i18n";

const CHAVES_DOS_PONTOS = ["pontos", "pontos-suplementacao", "mapa-pontos", "mapa-pontos-supl"];
/** O que o Mapa Geral relê depois de cada gravação daqui: só o que mudou (e não as doze leituras do mapa). */
const RELER = { area: ["areas"], linha: ["linhas"], ponto: ["pontos", "pontosSuplementacao"] };
const TUDO_LIBERADO = Object.freeze({ novo: true, editar: true, excluir: true });
const Vinculos = ICONE_DA_ACAO.vinculos.web;
/** D-PROD-408: o zoom (do MapLibre) com que o ponto pedido pelo Cadastro do Mapa abre na mira. */
const ZOOM_DO_PONTO_PEDIDO = 18;

/**
 * D-PROD-408: o desenho com que o editor abre por um pedido do Cadastro do Mapa (sem a permissão, nenhum: o editor
 * abre parado e o Mapa Geral já barrou o pedido antes). A forma do pasto e da linha começa depois, no efeito de abrir.
 * @param {{ acao: "lote" | "novo" | "editar", tipo?: string | null, item?: any } | null} pedido
 * @param {{ novo?: boolean, editar?: boolean } | undefined} pode
 * @returns {null | { tipo: "area" | "linha" | "ponto" | "lote", mover?: any }}
 */
function modoDoPedido(pedido, pode) {
  if (!pedido) return null;
  if (pedido.acao === "lote") return pode?.novo ? { tipo: "lote" } : null;
  if (pedido.acao === "novo") return pode?.novo && (pedido.tipo === "area" || pedido.tipo === "linha" || pedido.tipo === "ponto") ? { tipo: pedido.tipo } : null;
  if (pedido.acao === "editar" && pedido.tipo === "ponto" && pedido.item) return pode?.editar ? { tipo: "ponto", mover: pedido.item } : null;
  return null;
}

/**
 * D-PROD-385 — o editor do mapa EM CIMA do Mapa Geral: tudo acontece no mesmo mapa (não troca de tela, de imagem, de
 * posição nem de zoom) e nada leva à tela de cadastro.
 *
 * - "+": abre para cima Área · Ponto · Linha, com o mapa escurecido; Ponto abre os dois tipos.
 * - Desenho pela MIRA fixa no meio: arrasta o mapa e toca em Adicionar. Uma linha tracejada liga o último ponto à mira
 *   enquanto o mapa anda. Barra de baixo: Adicionar · Desfazer · Salvar; a medida aparece ao vivo.
 * - Ferramentas à direita, todas do mesmo tamanho: régua (medir sem gravar), imagem (satélite ou mapa), ímã (a mira
 *   gruda em ponto ou divisa que já existe). A minha localização fica no alto do mapa, a mesma do Mapa Geral.
 * - Salvar abre a janela dos dados por cima do mapa (✕ Descartar · título · ✓ Salvar) com o formulário de sempre.
 * - Tocar num pasto, num ponto ou numa linha: as ações dele. A forma do pasto e da linha é editada no próprio mapa
 *   (tocar num ponto e arrastar o mapa; tocar num pontinho do meio inclui um ponto ali; Estender inclui pontos no
 *   fim); o ponto é movido pela mira; excluir confirma aqui mesmo, com a conferência de sempre do sistema.
 *
 * D-PROD-402:
 * - Toque (celular, site e app): os pontos respondem ao toque também no desenho NOVO (pasto, linha, régua), não só no
 *   "Editar forma": tocar num ponto seleciona (o mapa leva o ponto à mira; Confirmar ponto / Excluir ponto); o
 *   pontinho do meio inclui um ponto. A seleção é uma só (`selecionado`), para o desenho novo e para a forma. No
 *   site sem o Google, o dedo também arrasta o ponto direto (`DesenhoNaTela` manda `arrasto`).
 * - Computador (mouse, `temMouse`): sem mira. O clique no mapa inclui o ponto onde clicou (com o ímã); no ponto novo
 *   ou ao mover um ponto, marca o lugar e abre os dados; clicar no primeiro ponto de um pasto com 3 pontos ou mais
 *   fecha (abre os dados, como o Salvar). Apertar num ponto e arrastar move o ponto (o mapa fica parado); o pontinho
 *   do meio inclui um ponto já sendo arrastado. Soltar é um passo no Desfazer. A linha tracejada e a metragem ao vivo
 *   seguem o cursor. O editor ouve o mouse no elemento do mapa (`mapa.elemento()`) e converte px em lugar pela
 *   câmera (`camera.desprojetar(x, y)`); os dois adaptadores do site têm os dois. O app (mapa nativo) não tem
 *   `elemento`: lá fica sempre o jeito do toque.
 *
 * @param {{
 *   mapa: any,
 *   onFechar: () => void,
 *   onDesenho: (d: any) => void,
 *   itemTocado?: { tipo: "area" | "ponto" | "linha", item: any } | { tipo: "deposito", item: any } | null,
 *   onLimparItemTocado?: () => void,
 *   toqueNoDesenhoRef?: { current: null | ((alvo: { tipo: "ponto" | "meio", i: number, arrasto?: "comeca" | "move" | "solta", x?: number, y?: number }) => void) },
 *   areas?: any[],
 *   linhas?: any[],
 *   tipoMapa?: string,
 *   onTrocarTipoMapa?: ((tipo: string) => void) | null,
 *   soRegua?: boolean,
 *   pontosDoMapa?: any[],
 *   pode?: { novo?: boolean, editar?: boolean, excluir?: boolean },
 *   comMouse?: boolean,
 *   pedido?: { acao: "lote" | "novo" | "editar", tipo?: string | null, item?: any } | null,
 *   onEscolhaNoMapa?: (escolha: null | { tipo: "areas" | "deposito", ids: string[] }) => void,
 *   tipos?: readonly string[] | null,
 * }} props `onEscolhaNoMapa` (D-PROD-471): avisa o Mapa Geral que o formulário do ponto está escolhendo no mapa os pastos do cocho (com os já marcados) ou o depósito de origem; `comMouse` (D-PROD-402): força o jeito do computador (true) ou do toque (false); sem ele, pela mídia do aparelho; `pontosDoMapa`: os pontos de referência do mapa (para abrir sempre o registro mais novo); `pode`: o que a
 *   permissão do Cadastro do Mapa deixa fazer aqui (sem ela, a ação não aparece); `soRegua`: abre direto na régua e fecha ao concluir ou descartar (a régua das abas do Mapa Geral); `mapa`: o objeto do `MapaGoogleNativo` (`centro()`, `centrar()`, `aoMudarCamera()`); `areas` e `linhas`:
 *   o que já existe no mapa (os alvos do ímã)
 *
 * D-PROD-405 — pontos em lote (o "Ponto" do "+" e o "Cadastrar em lote" do Cadastro do Mapa, `pedido` lote): marcar
 * vários pontos seguidos (no computador pelo clique; no celular pela mira e Adicionar), ver a lista, dar o tipo e o
 * nome a cada um (ou um tipo para todos, com nomes em sequência) e salvar todos. A regra é a de `cadastroPontosEmLote`
 * e a gravação a do cadastro de um ponto (`pontosEmLoteService`). No computador a lista fica num painel à esquerda,
 * com o mapa à vista; no celular, na janela por cima do mapa ("Lista" na barra de baixo).
 *
 * D-PROD-408 — `pedido`: o editor aberto pelo Cadastro do Mapa (`pedidoDoEditor`) já começa no que foi pedido — o lote
 * de pontos; desenhando um pasto, uma linha ou um ponto ("+ Novo"); editando a forma de um pasto ou de uma linha
 * ("Editar no mapa", com o desenho enquadrado) ou movendo um ponto (a mira em cima dele). Como a régua das abas, não
 * tem "editor parado" para onde voltar: salvar, descartar ou fechar fecha o editor (e o Mapa Geral volta ao cadastro).
 */
export default function EditorNoMapa({
  mapa,
  onFechar,
  onDesenho,
  itemTocado = null,
  onLimparItemTocado = () => {},
  toqueNoDesenhoRef = { current: null },
  areas = [],
  linhas = [],
  tipoMapa = "satellite",
  onTrocarTipoMapa = null,
  soRegua = false,
  pontosDoMapa = [],
  pode = TUDO_LIBERADO,
  comMouse,
  pedido = null,
  onEscolhaNoMapa = () => {},
  tipos = null,
}) {
  /** D-PROD-642: aberto pelo "+" de uma aba do Mapa Geral, o editor oferece e deixa mexer só nos itens dela
   *  (`["area", "linha"]` na aba Áreas, `["ponto"]` na aba Pontos); `null` = todos (régua e pedidos do cadastro). */
  const usaTipo = (/** @type {string} */ tipo) => !Array.isArray(tipos) || tipos.includes(tipo);
  /** D-PROD-402: computador com mouse (o teste injeta `comMouse`) */
  const [mouseNoAparelho] = useState(() => (typeof comMouse === "boolean" ? comMouse : temMouse()));
  const queryClient = useQueryClient();
  const empresaId = useEmpresaSelecionadaId();
  const [menu, setMenu] = useState(/** @type {null | "mais" | "pontos"} */ (null));
  /** o que está sendo desenhado (ou medido); `mover`: o ponto que já existe e está sendo levado a outro lugar */
  const [modo, setModo] = useState(/** @type {null | { tipo: "area" | "linha" | "ponto" | "medir" | "lote", tipoPonto?: string, mover?: any }} */ (soRegua ? { tipo: "medir" } : modoDoPedido(pedido, pode)));
  const onFecharRef = useRef(onFechar);
  onFecharRef.current = onFechar;
  const [pontos, setPontos] = useState(/** @type {Array<{ lat: number, lng: number }>} */ ([]));
  /** a janela dos dados: de um desenho novo ou de um item que já existe (`item`) */
  const [janela, setJanela] = useState(/** @type {null | { tipo: "area" | "linha" | "ponto", item?: any }} */ (null));
  // D-PROD-462 (fase 6): no computador, a janela dos dados é o painel do mapa à direita, abaixo da barra do mapa.
  usePainelDoMapa(Boolean(janela), CLASSE_PAINEL_EDITOR);
  /** a forma de um pasto ou de uma linha em edição no mapa */
  const [forma, setForma] = useState(/** @type {null | { tipo: "area" | "linha", item: any, estendendo: boolean, inicio: number, original?: Array<{ lat: number, lng: number }> }} */ (null));
  /** D-PROD-402: o ponto tocado (no desenho novo ou na forma), que vai com a mira até Confirmar ponto */
  const [selecionado, setSelecionado] = useState(/** @type {number | null} */ (null));
  // D-PROD-471: o formulário do ponto escolhe no PRÓPRIO mapa os pastos do cocho ou o depósito de origem — a janela
  // dos dados continua aberta (no celular ela encolhe para uma faixa embaixo, para o mapa aparecer)
  const [escolha, setEscolha] = useState(/** @type {null | "areas" | "deposito"} */ (null));
  const [idsDaEscolha, setIdsDaEscolha] = useState(/** @type {string[]} */ ([]));
  const [toqueDaEscolha, setToqueDaEscolha] = useState(/** @type {null | { n: number, tipo: "area" | "deposito", item: any }} */ (null));
  const [salvando, setSalvando] = useState(false);
  const [ima, setIma] = useState(true);
  /** como o desenho estava antes de cada mudança (o Desfazer volta uma): na forma e, desde a D-PROD-402, no desenho novo */
  const [historico, setHistorico] = useState(/** @type {Array<Array<{ lat: number, lng: number }>>} */ ([]));
  /** pedido de confirmação antes de jogar fora o que foi desenhado */
  /** o mapa já chegou ao ponto selecionado: dali em diante a mira é o lugar do ponto */
  const armadoRef = useRef(false);
  const [alvoFolha, setAlvoFolha] = useState(/** @type {HTMLElement | null} */ (null));
  const adicionarOutraRef = useRef(false);
  const cameraRef = useRef(/** @type {any} */ (null));

  const fechado = forma ? forma.tipo === "area" : modo?.tipo === "area";
  /** D-PROD-405: o lote de pontos */
  const lote = useLoteDePontos({ empresaId, areasDoMapa: areas, pontosDoMapa });
  const emLote = modo?.tipo === "lote";
  /** quem está escolhendo no mapa (D-PROD-471): a janela dos dados de um ponto ou, no lote, o ponto aberto (D-PROD-474) */
  const donoDaEscolha = janela?.tipo === "ponto" ? "janela" : emLote && lote.aberto ? String(lote.aberto.tempId) : null;
  const escolhendo = donoDaEscolha ? escolha : null;
  /** no computador (mouse e o mapa do site) a lista do lote fica ao lado; no toque, numa janela aberta pela "Lista" */
  const loteAoLado = Boolean(mouseNoAparelho && typeof mapa?.elemento === "function");
  const [listaDoLote, setListaDoLote] = useState(false);
  const indiceAbertoNoLote = lote.aberto ? lote.itens.findIndex((i) => i.tempId === lote.aberto.tempId) : -1;
  const alvos = useMemo(() => alvosDoIma(areas, linhas, parseVertices, forma?.item?.id ?? null), [areas, linhas, forma?.item?.id]);

  // a câmera de agora (para o ímã na hora de pôr o ponto); quem desenha a linha elástica é o <Elastico>
  useEffect(() => {
    if (!mapa?.aoMudarCamera) return undefined;
    return mapa.aoMudarCamera((/** @type {any} */ c) => {
      cameraRef.current = c;
    });
  }, [mapa]);

  // o rascunho vai para o mapa (linha, preenchimento, pontos e a metragem de cada lado, presa ao mapa; na edição da
  // forma, os pontos recebem o toque). Com a janela dos dados aberta, as metragens saem.
  const medidas = !janela;
  const parado = !modo && !forma;
  /** D-PROD-402: o computador cuida do clique e do arrasto com o mouse (só no mapa do site, que tem o elemento) */
  // D-PROD-474: escolhendo no mapa (ponto aberto do lote), o clique é do mapa — marca o pasto ou o depósito, e não um ponto novo
  const mouseAtivo = Boolean(mouseNoAparelho && typeof mapa?.elemento === "function" && !janela && !parado && !escolhendo);
  /** D-PROD-402: os pontos do desenho podem ser tocados ou arrastados (desenho novo ou forma, sem ponto em mãos) */
  const mexePontos = Boolean(!janela && selecionado == null && ((forma && !forma.estendendo) || (modo && modo.tipo !== "ponto" && modo.tipo !== "lote")));
  const pontosDoLote = useMemo(() => lote.itens.map((i) => i.coordenadas), [lote.itens]);
  useEffect(() => {
    const extra = mouseAtivo ? { mouse: true } : {};
    // D-PROD-405: os pontos do lote, soltos (sem linha); o que está aberto para editar fica destacado
    if (emLote) onDesenho(pontosDoLote.length ? { tipo: "pontos", pontos: pontosDoLote, selecionado: indiceAbertoNoLote >= 0 ? indiceAbertoNoLote : null, tocavel: false, medidas: false, ...extra } : null);
    else if (forma) onDesenho({ tipo: forma.tipo, pontos, selecionado, tocavel: mexePontos, medidas, ...extra });
    else if (modo && modo.tipo !== "ponto" && pontos.length) onDesenho({ tipo: modo.tipo === "medir" ? "linha" : modo.tipo, pontos, selecionado, tocavel: mexePontos, medidas, ...extra });
    else onDesenho(null);
  }, [modo, forma, pontos, selecionado, mexePontos, mouseAtivo, medidas, onDesenho, emLote, pontosDoLote, indiceAbertoNoLote]);
  useEffect(() => () => onDesenho(null), [onDesenho]);

  /** O ponto da mira: o centro do mapa ou, com o ímã, o ponto ou a divisa que está perto dela. */
  const pontoDaMira = useCallback(() => {
    const c = mapa?.centro?.();
    if (!c || !Number.isFinite(c.lat) || !Number.isFinite(c.lng)) return null;
    const cam = cameraRef.current;
    if (ima && cam?.projetar && cam.largura > 0) {
      const g = grudar({ x: cam.largura / 2, y: cam.altura / 2 }, alvos, cam.projetar);
      if (g) return { lat: g.lat, lng: g.lng };
    }
    return { lat: c.lat, lng: c.lng };
  }, [mapa, ima, alvos]);

  /** D-PROD-402: o lugar do mapa num ponto da tela (px), com o ímã: o clique e o arrasto com o mouse, o arrasto do dedo. */
  const lugarNaTela = useCallback((/** @type {number} */ x, /** @type {number} */ y) => {
    const cam = cameraRef.current;
    if (!cam || !Number.isFinite(x) || !Number.isFinite(y)) return null;
    if (ima && cam.projetar) {
      const g = grudar({ x, y }, alvos, cam.projetar);
      if (g) return { lat: g.lat, lng: g.lng };
    }
    const p = cam.desprojetar?.(x, y);
    return p && Number.isFinite(p.lat) && Number.isFinite(p.lng) ? { lat: p.lat, lng: p.lng } : null;
  }, [ima, alvos]);

  /** Um ponto no meio do lado que sai do ponto `i`. */
  const meioDoLado = (/** @type {Array<{ lat: number, lng: number }>} */ v, /** @type {number} */ i) => {
    const a = v[i];
    const b = v[(i + 1) % v.length];
    return a && b ? { lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 } : null;
  };

  // D-PROD-402: o arrasto de um ponto (mouse no computador, dedo no site sem o Google). Começar num pontinho do meio
  // inclui o ponto ali; soltar é UM passo no Desfazer (nada mudou: nenhum passo). Os pontos de agora ficam num ref:
  // o arrasto chega a cada movimento, mais rápido que a tela.
  const pontosVivosRef = useRef(pontos);
  pontosVivosRef.current = pontos;
  const arrastoRef = useRef(/** @type {null | { i: number, antes: Array<{ lat: number, lng: number }> }} */ (null));
  const comecarArrasto = (/** @type {{ tipo: "ponto" | "meio", i: number }} */ alvo) => {
    if (!mexePontos || arrastoRef.current) return false;
    const antes = pontosVivosRef.current;
    if (alvo?.tipo === "meio") {
      const novo = meioDoLado(antes, alvo.i);
      if (!novo) return false;
      const novos = [...antes.slice(0, alvo.i + 1), novo, ...antes.slice(alvo.i + 1)];
      pontosVivosRef.current = novos;
      setPontos(novos);
      arrastoRef.current = { i: alvo.i + 1, antes };
      return true;
    }
    if (!antes[alvo?.i]) return false;
    arrastoRef.current = { i: alvo.i, antes };
    return true;
  };
  const moverArrasto = (/** @type {number} */ x, /** @type {number} */ y) => {
    const a = arrastoRef.current;
    const p = a ? lugarNaTela(x, y) : null;
    if (!a || !p) return;
    const novos = pontosVivosRef.current.map((q, k) => (k === a.i ? p : q));
    pontosVivosRef.current = novos;
    setPontos(novos);
  };
  const soltarArrasto = () => {
    const a = arrastoRef.current;
    arrastoRef.current = null;
    if (a && !mesmosPontos(a.antes, pontosVivosRef.current)) setHistorico((h) => [...h, a.antes]);
  };

  // tocar num ponto do desenho (novo ou forma): seleciona e leva o mapa até ele (a mira fica em cima do ponto); tocar
  // num pontinho do meio: inclui um ponto ali, já selecionado. Com `arrasto` (o dedo arrastando o ponto, D-PROD-402):
  // o ponto vai junto com o dedo.
  const maoRef = useRef(/** @type {any} */ ({}));
  useEffect(() => {
    toqueNoDesenhoRef.current = (alvo) => {
      const m = maoRef.current;
      if (alvo?.arrasto === "comeca") return void m.comecarArrasto(alvo);
      if (alvo?.arrasto === "move") return void m.moverArrasto(Number(alvo.x), Number(alvo.y));
      if (alvo?.arrasto === "solta") return void m.soltarArrasto();
      if (!m.mexePontos) return;
      const v = m.pontos;
      if (alvo?.tipo === "meio") {
        const novo = meioDoLado(v, alvo.i);
        if (!novo) return;
        setHistorico((h) => [...h, v]);
        setPontos([...v.slice(0, alvo.i + 1), novo, ...v.slice(alvo.i + 1)]);
        setSelecionado(alvo.i + 1);
        m.mapa?.centrar?.(novo.lat, novo.lng);
        return;
      }
      const p = v[alvo?.i];
      if (!p) return;
      setHistorico((h) => [...h, v]);
      setSelecionado(alvo.i);
      m.mapa?.centrar?.(p.lat, p.lng);
    };
    return () => {
      toqueNoDesenhoRef.current = null;
    };
  }, [toqueNoDesenhoRef]);

  // ponto selecionado: cada vez que o mapa para, o ponto vai para a mira. Só depois de o mapa chegar ao ponto (ou de um
  // instante de espera): a câmera de antes de centralizar não pode puxar o ponto.
  const pontoDaMiraRef = useRef(pontoDaMira);
  pontoDaMiraRef.current = pontoDaMira;
  useEffect(() => {
    if (selecionado == null || !mapa?.aoMudarCamera) return undefined;
    const alvo = pontos[selecionado];
    armadoRef.current = false;
    const espera = setTimeout(() => {
      armadoRef.current = true;
    }, 1500);
    const desligar = mapa.aoMudarCamera((/** @type {any} */ c) => {
      if (!c?.final) return;
      cameraRef.current = c;
      const centro = mapa.centro?.();
      if (!centro) return;
      if (!armadoRef.current) {
        if (alvo && Math.abs(centro.lat - alvo.lat) < 3e-5 && Math.abs(centro.lng - alvo.lng) < 3e-5) armadoRef.current = true;
        return;
      }
      const p = pontoDaMiraRef.current();
      if (p) setPontos((v) => v.map((q, i) => (i === selecionado ? p : q)));
    });
    return () => {
      clearTimeout(espera);
      armadoRef.current = false;
      desligar?.();
    };
    // só quando muda o ponto selecionado: os pontos mudam a cada parada do mapa
  }, [selecionado, mapa]);

  const comecar = (tipo, extra = {}) => {
    setMenu(null);
    lote.limpar();
    setListaDoLote(false);
    setPontos([]);
    setHistorico([]);
    setSelecionado(null);
    setModo({ tipo, ...extra });
  };
  const limparLote = lote.limpar;
  const sairDoDesenho = useCallback(() => {
    // a régua das abas e o editor aberto pelo Cadastro do Mapa (D-PROD-408) não têm "editor parado" para onde voltar:
    // sair fecha
    if (soRegua || pedido) {
      onFecharRef.current();
      return;
    }
    limparLote();
    setListaDoLote(false);
    setModo(null);
    setForma(null);
    setSelecionado(null);
    setPontos([]);
    setJanela(null);
    setHistorico([]);
  }, [soRegua, pedido, limparLote]);

  /** O registro mais novo do item (a lista do mapa se atualiza depois de cada gravação): é a versão dele que o
   *  servidor confere ao gravar. Sem ele na lista, o que foi tocado. */
  const maisNovo = useCallback((tipo, item) => {
    const lista = tipo === "area" ? areas : tipo === "linha" ? linhas : pontosDoMapa;
    return (lista || []).find((x) => x?.id != null && x.id === item?.id) || item;
  }, [areas, linhas, pontosDoMapa]);

  /** Depois de gravar área ou linha, ou de excluir: o mapa mostra na hora o que mudou e relê do servidor só aquilo. */
  const aposGravar = useCallback((tipo, registro, idExcluido = null) => {
    const chave = tipo === "area" ? "areas" : tipo === "linha" ? "linhas" : "pontos";
    if (empresaId && (registro?.id != null || idExcluido != null)) {
      queryClient.setQueriesData({ queryKey: ["mapa-cache", chave, empresaId] }, (/** @type {any} */ lista) => {
        if (!Array.isArray(lista)) return lista;
        if (idExcluido != null) return lista.filter((x) => x?.id !== idExcluido);
        return lista.some((x) => x?.id === registro.id) ? lista.map((x) => (x?.id === registro.id ? { ...x, ...registro } : x)) : [...lista, registro];
      });
    }
    invalidarCachesDoMapa(queryClient, tipo === "area" ? ["areas"] : tipo === "linha" ? ["linhas"] : CHAVES_DOS_PONTOS);
    window.dispatchEvent(new CustomEvent("atualizar-mapa", { detail: { cacheKeys: RELER[tipo] } }));
  }, [queryClient, empresaId]);

  /** Inclui um ponto no fim do desenho: pela mira (Adicionar) ou pelo clique do mouse (D-PROD-402). No desenho novo
   *  cada ponto é um passo no Desfazer; na extensão da forma, o Desfazer dela tira só os pontos incluídos agora. */
  const incluirPonto = (/** @type {{ lat: number, lng: number }} */ p, /** @type {string | null} */ avisoSeRepetido) => {
    const ultimo = pontos[pontos.length - 1];
    if (ultimo && Math.abs(ultimo.lat - p.lat) < 1e-7 && Math.abs(ultimo.lng - p.lng) < 1e-7) {
      if (avisoSeRepetido) toast(avisoSeRepetido);
      return;
    }
    if (!forma) setHistorico((h) => [...h, pontos]);
    setPontos((v) => [...v, p]);
  };
  const adicionar = () => {
    const p = pontoDaMira();
    if (!p) {
      toast.error(t("maps.oMapaAindaEstaAbrindoTenteDe", "O mapa ainda está abrindo. Tente de novo."));
      return;
    }
    if (emLote) {
      const ultimo = lote.itens[lote.itens.length - 1]?.coordenadas;
      if (ultimo && Math.abs(ultimo.lat - p.lat) < 1e-7 && Math.abs(ultimo.lng - p.lng) < 1e-7) toast(t("maps.arrasteOMapaAteOProximoPonto2", "Arraste o mapa até o próximo ponto."));
      else lote.adicionar(p);
      return;
    }
    incluirPonto(p, t("maps.arrasteOMapaAteOProximoPonto2", "Arraste o mapa até o próximo ponto."));
  };
  /** D-PROD-405: salvar todos os pontos do lote; com tudo gravado, sai do lote (aberto pelo Cadastro do Mapa: fecha) */
  const salvarLote = async () => {
    const ok = await lote.salvar();
    if (ok) sairDoDesenho();
    else if (!loteAoLado) setListaDoLote(true);
  };
  /** uma confirmação do sistema por vez (descartar ou excluir) */
  const confirmandoRef = useRef(false);
  const minimo = modo?.tipo === "area" ? 3 : 2;
  const podeSalvar = Boolean(modo && (modo.tipo === "area" || modo.tipo === "linha") && pontos.length >= minimo);
  /** Salvar do desenho novo: confere o desenho ANTES de abrir os dados (e não depois de a pessoa preencher tudo). */
  const abrirDadosDoDesenho = () => {
    if (!modo || !podeSalvar) return;
    if (modo.tipo === "area") {
      const confere = validatePolygonForSave(pontos);
      if (!confere.ok) {
        toast.error(confere.reason || t("maps.oDesenhoNaoFechaUmaAreaValida", "O desenho não fecha uma área válida."));
        return;
      }
      if (anelSeAutoIntersecta(pontos)) {
        toast.error(t("maps.asDivisasDoDesenhoSeCruzamDesfaca", "As divisas do desenho se cruzam. Desfaça o último ponto e ajuste antes de salvar."));
        return;
      }
    } else {
      const confere = validateLineForSave(pontos);
      if (!confere.ok) {
        toast.error(confere.reason || t("maps.aLinhaPrecisaDePeloMenos2", "A linha precisa de pelo menos 2 pontos em lugares diferentes."));
        return;
      }
    }
    setJanela({ tipo: /** @type {"area" | "linha"} */ (modo.tipo) });
  };
  const fixarPonto = (/** @type {{ lat: number, lng: number } | null} */ lugar = null) => {
    const p = lugar || pontoDaMira();
    if (!p) {
      toast.error(t("maps.oMapaAindaEstaAbrindoTenteDe", "O mapa ainda está abrindo. Tente de novo."));
      return;
    }
    setPontos([p]);
    // ponto novo: os dados; ponto que já existe: os dados dele, com o lugar novo (o formulário grava com as regras dele)
    setJanela({ tipo: "ponto", item: modo?.mover || undefined });
  };

  // ─── a forma de um pasto ou de uma linha ───
  const editarForma = (tipo, tocadoAgora) => {
    const item = maisNovo(tipo, tocadoAgora);
    const lidos = parseVertices(item?.coordenadas?.coords);
    const vertices = (tipo === "area" ? stripClosingVertex(lidos) : lidos).map((p) => ({ lat: p.lat, lng: p.lng }));
    if (vertices.length < (tipo === "area" ? 3 : 2)) {
      toast.error(t("maps.naoHaUmDesenhoParaEditarAqui", "Não há um desenho para editar aqui."));
      return false;
    }
    setPontos(vertices);
    setHistorico([]);
    setSelecionado(null);
    setForma({ tipo, item, estendendo: false, inicio: vertices.length, original: vertices });
    // o desenho inteiro já está à vista: o mapa não sai do lugar. Senão, o mapa enquadra o desenho (ou, sem isso,
    // leva o meio dele ao meio da tela)
    if (cabeNaTela(vertices, cameraRef.current)) return true;
    if (typeof mapa?.enquadrar === "function") mapa.enquadrar(vertices);
    else mapa?.centrar?.(vertices.reduce((t, q) => t + q.lat, 0) / vertices.length, vertices.reduce((t, q) => t + q.lng, 0) / vertices.length);
    return true;
  };
  /**
   * Mover um ponto que já existe: a mira em cima dele (no pedido do cadastro, já com o zoom de perto).
   * @param {any} item @param {number} [zoom]
   */
  const centrarNoPonto = (item, zoom) => {
    const c = item?.coordenadas;
    if (!c || !Number.isFinite(Number(c.lat)) || !Number.isFinite(Number(c.lng))) return;
    if (zoom === undefined) mapa?.centrar?.(Number(c.lat), Number(c.lng));
    else mapa?.centrar?.(Number(c.lat), Number(c.lng), zoom);
  };

  // D-PROD-408: a edição pedida pelo Cadastro do Mapa começa uma vez, ao abrir: a forma do pasto ou da linha (enquadrada)
  // ou o ponto na mira. Um desenho que não dá para editar fecha (o Mapa Geral avisa a volta ao cadastro).
  const pedidoComecouRef = useRef(false);
  useEffect(() => {
    if (pedidoComecouRef.current || pedido?.acao !== "editar" || !pedido.item || !pode?.editar) return;
    pedidoComecouRef.current = true;
    if (pedido.tipo === "ponto") centrarNoPonto(pedido.item, ZOOM_DO_PONTO_PEDIDO);
    else if (!editarForma(pedido.tipo, pedido.item)) onFecharRef.current();
    // só ao abrir: o pedido não muda com o editor aberto (outro pedido remonta o editor)
  }, []);
  /** Solta o ponto selecionado onde a mira está AGORA (mesmo que o mapa ainda não tenha avisado que parou). */
  const confirmarPonto = () => {
    if (selecionado == null) return;
    const i = selecionado;
    const p = armadoRef.current ? pontoDaMira() : null;
    const novos = p ? pontos.map((q, k) => (k === i ? p : q)) : pontos;
    if (p) setPontos(novos);
    // nada mudou (tocou e confirmou no mesmo lugar): não fica um passo vazio no Desfazer
    setHistorico((h) => (h.length && mesmosPontos(h[h.length - 1], novos) ? h.slice(0, -1) : h));
    setSelecionado(null);
  };
  const tirarPonto = () => {
    if (selecionado == null) return;
    const i = selecionado;
    const novos = pontos.filter((_, k) => k !== i);
    setPontos(novos);
    // tirar o ponto que acabou de entrar pelo pontinho do meio é voltar a como estava
    setHistorico((h) => (h.length && mesmosPontos(h[h.length - 1], novos) ? h.slice(0, -1) : h));
    setSelecionado(null);
  };
  const comecarAEstender = () => {
    setHistorico((h) => [...h, pontos]);
    setForma((f) => (f ? { ...f, estendendo: true, inicio: pontos.length } : f));
  };
  const confirmarExtensao = () => {
    setHistorico((h) => (h.length && mesmosPontos(h[h.length - 1], pontos) ? h.slice(0, -1) : h));
    setForma((f) => (f ? { ...f, estendendo: false } : f));
  };
  /** Desfazer: volta a última mudança (incluir, mover, excluir ponto ou estender), no desenho novo e na forma. */
  const desfazer = () => {
    const antes = historico[historico.length - 1];
    if (!antes) return;
    setPontos(antes);
    setHistorico((h) => h.slice(0, -1));
  };
  const concluirForma = async () => {
    if (!forma || salvando) return;
    // nada mudou: não grava (gravar de novo só mudaria a versão do registro à toa)
    if (!historico.length || mesmosPontos(forma.original || [], pontos)) {
      sairDoDesenho();
      return;
    }
    const infraestrutura = forma.tipo === "area" && forma.item?.tipo_cultura === "Infraestrutura";
    if (forma.tipo === "area") {
      const confere = validatePolygonForSave(pontos);
      // a infraestrutura (curral, sede…) não tem área mínima, como no formulário
      if (!confere.ok && !infraestrutura) {
        toast.error(confere.reason || t("maps.oDesenhoDoPastoNaoFechaUma", "O desenho do pasto não fecha uma área válida."));
        return;
      }
      // um desenho que já se cruzava (importado assim) continua editável; o que passou a se cruzar agora, não
      if (anelSeAutoIntersecta(pontos) && !anelSeAutoIntersecta(forma.original || [])) {
        toast.error(t("maps.asDivisasDoDesenhoSeCruzamAjuste", "As divisas do desenho se cruzam. Ajuste os pontos (ou toque em Desfazer) antes de salvar."));
        return;
      }
    } else {
      const confere = validateLineForSave(pontos);
      if (!confere.ok) {
        toast.error(confere.reason || t("maps.aLinhaPrecisaDePeloMenos2", "A linha precisa de pelo menos 2 pontos em lugares diferentes."));
        return;
      }
    }
    setSalvando(true);
    try {
      const cor = forma.item.cor || forma.item.coordenadas?.cor;
      const coordenadas = { coords: toPersistedCoords(pontos), cor };
      if (forma.tipo === "area") {
        const medidas = hectaresDepoisDaForma(forma.item, areaHectares(pontos));
        const gravada = await atualizarArea(forma.item.id, { ...versaoVista(forma.item), coordenadas, ...medidas });
        toast.success(infraestrutura ? t("maps.formaAtualizada", "Forma atualizada!") : t("maps.formaDoPastoAtualizadaHa", "Forma do pasto atualizada: {{tamanho_hectares}} ha", { tamanho_hectares: numeroNaTela(medidas.tamanho_hectares, { minimumFractionDigits: 2, maximumFractionDigits: 2 }) }));
        aposGravar("area", { ...forma.item, coordenadas, ...medidas, ...(gravada && typeof gravada === "object" ? gravada : {}) });
      } else {
        const comprimento_metros = comprimentoMetros(pontos);
        const gravada = await atualizarLinha(forma.item.id, { ...versaoVista(forma.item), comprimento_metros, coordenadas });
        toast.success(t("maps.tracadoDaLinhaAtualizado", "Traçado da linha atualizado!"));
        aposGravar("linha", { ...forma.item, coordenadas, comprimento_metros, ...(gravada && typeof gravada === "object" ? gravada : {}) });
      }
      sairDoDesenho();
    } catch (erro) {
      // conflito de versão, permissão, validação: a mensagem vem do sistema; o desenho continua aqui para tentar de novo
      toast.error(getApiErrorMessage(erro, t("maps.naoFoiPossivelSalvarODesenhoTente", "Não foi possível salvar o desenho. Tente de novo.")));
    } finally {
      setSalvando(false);
    }
  };
  /** D-PROD-771: o que prende o pasto, ou o cocho, depósito ou bebedouro ligado ao ponto. @param {string} tipo @param {any} item */
  const verVinculos = async (tipo, item) => {
    if (tipo === "area") return abrirVinculos({ entidade: "AreaPastagem", id: String(item.id), nome: item.nome ?? null });
    try {
      const alvo = vinculosDoPonto(await pontoComLigacoes(item, empresaId));
      if (alvo) abrirVinculos(alvo);
      else toast.info(t("maps.pontoSemVinculos", "Nada impede a exclusão deste ponto."));
    } catch (erro) {
      toast.error(getApiErrorMessage(erro, t("common.vincErroAoLer", "Não foi possível ler os vínculos agora.")));
    }
    return undefined;
  };
  const excluindoAgoraRef = useRef(false);
  const excluir = async ({ tipo, item }) => {
    if (excluindoAgoraRef.current) return;
    excluindoAgoraRef.current = true;
    try {
      if (tipo === "area") await excluirArea(item.id, empresaId);
      else if (tipo === "linha") await excluirLinha(item.id);
      else await excluirPontoComCascata(item.id, empresaId, item);
      toast.success(tipo === "area" ? t("maps.areaExcluida", "Área excluída!") : tipo === "linha" ? t("maps.linhaExcluida", "Linha excluída!") : t("maps.pontoExcluido", "Ponto excluído!"));
      aposGravar(tipo, null, item.id);
    } catch (erro) {
      // o bloqueio (lote dentro, histórico, ligação) vem do sistema, com a mensagem dele
      if (hasApiErrorCode(erro, API_ERROR_CODES.MAPA_DELETE_BLOCKED)) toast.error(getApiErrorMessage(erro));
      else toast.error(getApiErrorMessage(erro, t("maps.naoFoiPossivelExcluirTenteDeNovo", "Não foi possível excluir. Tente de novo.")));
    } finally {
      excluindoAgoraRef.current = false;
    }
  };

  const medida = useMemo(() => {
    const tipo = forma ? forma.tipo : modo?.tipo;
    if (!tipo || tipo === "ponto" || pontos.length < 2) return null;
    const lista = [];
    // a régua mede só distância (metros); hectares só no desenho de área
    if (tipo === "area") {
      const ha = pontos.length >= 3 ? areaHectares(pontos) : 0;
      // D-PROD-711: a área segue em hectare, como o campo do cadastro logo depois; a distância, na medida de quem lê.
      lista.push({ rotulo: t("maps.area", "Área"), valor: `${numeroNaTela(ha, { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ha` });
    }
    if (tipo === "area") lista.push({ rotulo: t("maps.perimetro", "Perímetro"), valor: metros(perimetroMetros(pontos)) });
    else {
      const m = comprimentoMetros(pontos);
      // passou de 1 km: o km e, embaixo, os metros
      lista.unshift({ rotulo: tipo === "medir" ? t("maps.distancia", "Distância") : t("maps.comprimento", "Comprimento"), valor: metros(m), extra: m >= 1000 ? distanciaNaTela(m, { soMenor: true }) : null });
    }
    return lista;
  }, [modo, forma, pontos]);

  const aoSalvarJanela = (tipo, gravada) => {
    // o formulário do ponto já avisa o mapa (ele grava o ponto e o cocho/depósito/bebedouro ligado a ele)
    if (tipo !== "ponto") aposGravar(tipo, gravada && typeof gravada === "object" ? gravada : null);
    setSalvando(false);
    if (adicionarOutraRef.current && modo && !modo.mover) {
      // salvar e adicionar outra: volta ao desenho do mesmo tipo
      adicionarOutraRef.current = false;
      setJanela(null);
      setPontos([]);
      setHistorico([]);
      return;
    }
    sairDoDesenho();
  };
  const descartarJanela = () => {
    adicionarOutraRef.current = false;
    // os dados de um item que já existe: fecha; de um desenho novo: volta ao desenho, que continua no mapa
    setJanela(null);
    if (modo?.tipo === "ponto") setPontos([]);
  };

  // as âncoras da linha elástica: de onde sai o tracejado que vai até a mira enquanto o mapa anda
  const ancoras = useMemo(() => {
    if (janela) return [];
    if (selecionado != null) {
      const i = selecionado;
      const n = pontos.length;
      const antes = i > 0 ? pontos[i - 1] : fechado ? pontos[n - 1] : null;
      const depois = i < n - 1 ? pontos[i + 1] : fechado ? pontos[0] : null;
      return [antes, depois].filter(Boolean);
    }
    const desenhando = (modo && modo.tipo !== "ponto") || forma?.estendendo;
    if (!desenhando || !pontos.length) return [];
    const lista = [pontos[pontos.length - 1]];
    if (fechado && pontos.length >= 2) lista.push(pontos[0]);
    return lista;
  }, [janela, forma, modo, pontos, fechado, selecionado]);

  const nomes = { area: t("maps.area3", "área"), linha: t("maps.linha2", "linha"), ponto: modo?.tipoPonto === "Cocho" ? t("maps.cochoOuDeposito2", "cocho ou depósito") : t("maps.ponto2", "ponto") };
  const titulo = forma
    ? forma.tipo === "area" ? t("maps.editarForma", "Editar forma") : t("maps.editarTracado", "Editar traçado")
    : modo?.tipo === "medir" ? t("maps.regua", "Régua") : emLote ? t("maps.pontosEmLote", "Pontos em lote") : modo?.mover ? t("maps.moverPonto", "Mover ponto") : modo ? t("maps.adicionar", "Adicionar {{nomes}}", { nomes: nomes[modo.tipo] }) : t("maps.editorDoMapa", "Editor do mapa");
  const dicaDoMouse = !mouseAtivo
    ? null
    : forma
      ? forma.estendendo
        ? t("maps.cliqueNoMapaParaIncluirPontosNo", "Clique no mapa para incluir pontos no fim.")
        : historico.length
          ? t("maps.cliqueEmSalvarParaGravarAsMudancas", "Clique em Salvar para gravar as mudanças, ou continue ajustando os pontos.")
          : t("maps.arrasteUmPontoParaMudarOLugar", "Arraste um ponto para mudar o lugar. Arraste o pontinho do meio para incluir um ponto.")
      : emLote
        ? t("maps.cliqueNoMapaParaMarcarCadaPonto", "Clique no mapa para marcar cada ponto. Depois dê o tipo e o nome na lista e salve todos.")
      : modo?.tipo === "ponto"
        ? t("maps.cliqueNoMapaParaMarcarOLugar", "Clique no mapa para marcar o lugar do ponto.")
        : modo?.tipo === "area" && pontos.length >= 3
          ? t("maps.cliqueNoMapaParaIncluirPontosOu", "Clique no mapa para incluir pontos, ou no primeiro ponto para fechar. Arraste um ponto para mudar o lugar.")
          : t("maps.cliqueNoMapaParaIncluirPontosArraste", "Clique no mapa para incluir pontos. Arraste um ponto para mudar o lugar.");
  const dica = dicaDoMouse || (selecionado != null
    ? t("maps.arrasteOMapaParaLevarOPonto", "Arraste o mapa para levar o ponto ao lugar certo e toque em Confirmar ponto.")
    : forma
      ? forma.estendendo
        ? t("maps.arrasteOMapaEToqueEmAdicionar", "Arraste o mapa e toque em Adicionar para incluir pontos.")
        : historico.length
          ? t("maps.toqueEmSalvarParaGravarAsMudancas", "Toque em Salvar para gravar as mudanças, ou continue ajustando os pontos.")
          : t("maps.toqueNumPontoParaMoveLoOu", "Toque num ponto para movê-lo, ou num pontinho do meio para incluir um ponto ali.")
    : emLote
      ? lote.itens.length ? t("maps.pontosMarcadosArrasteOMapaEToque", { one: "{{count}} ponto marcado. Arraste o mapa e toque em Adicionar, ou abra a Lista.", other: "{{count}} pontos marcados. Arraste o mapa e toque em Adicionar, ou abra a Lista." }, { count: lote.itens.length }) : t("maps.arrasteOMapaParaPosicionarAMira3", "Arraste o mapa para posicionar a mira e toque em Adicionar para marcar cada ponto.")
    : modo?.tipo === "ponto"
      ? t("maps.arrasteOMapaParaPosicionarAMira2", "Arraste o mapa para posicionar a mira e toque em Fixar ponto.")
      : modo
        ? pontos.length === 0
          ? t("maps.arrasteOMapaParaPosicionarAMira", "Arraste o mapa para posicionar a mira e toque em Adicionar para colocar um ponto.")
          : pontos.length < minimo
            ? t("maps.arrasteOMapaAteOProximoPonto", "Arraste o mapa até o próximo ponto e toque em Adicionar.")
            : modo.tipo === "medir" ? t("maps.continueAdicionandoPontosOuToqueEmConcluir", "Continue adicionando pontos ou toque em Concluir.") : t("maps.continueAdicionandoPontosOuToqueEmSalvar", "Continue adicionando pontos ou toque em Salvar.")
        : null);
  const comMira = Boolean(modo || (forma && (forma.estendendo || selecionado != null)));
  const idFormulario = janela?.tipo === "area" ? FORMULARIO_AREA_ID : janela?.tipo === "linha" ? FORMULARIO_LINHA_ID : FORMULARIO_PONTO_ID;
  const celular = useCelular();
  // D-PROD-602: a altura da folha das ações do item tocado (o "+" do celular fica logo acima dela)
  const [folhaAlto, setFolhaAlto] = useState(0);
  const podeMexer = Boolean(pode?.editar || pode?.excluir);
  // o depósito só é tocado durante a escolha do depósito (D-PROD-471): nunca abre as ações do item
  const tocado = parado && !menu && !janela && podeMexer && itemTocado && itemTocado.tipo !== "deposito" && usaTipo(itemTocado.tipo) ? itemTocado : null;
  const minimoDaForma = forma?.tipo === "area" ? 3 : 2;

  // Toque num pasto, ponto ou linha FORA de hora (desenhando, medindo, com a janela dos dados ou um menu aberto) não
  // fica guardado: sem isto, as ações dele apareciam sozinhas quando o desenho terminava.
  // no celular a janela dos dados põe um véu por cima do mapa (ds-mapa.css): escolhendo no mapa, o véu sai
  usePainelDoMapa(Boolean(escolhendo), CLASSE_PAINEL_ESCOLHENDO);
  useEffect(() => {
    if (!itemTocado || tocado) return;
    // D-PROD-471: escolhendo no mapa, o toque no pasto (ou no depósito) vai para o formulário do ponto
    const tipoDoToque = escolhendo === "areas" && itemTocado.tipo === "area" ? "area" : escolhendo === "deposito" && itemTocado.tipo === "deposito" ? "deposito" : null;
    if (tipoDoToque) setToqueDaEscolha((antes) => ({ n: (antes?.n || 0) + 1, tipo: tipoDoToque, item: itemTocado.item }));
    onLimparItemTocado();
  }, [itemTocado, tocado, escolhendo, onLimparItemTocado]);
  // a janela fechou (salvou ou descartou) ou o ponto aberto do lote mudou: a escolha acaba
  useEffect(() => {
    setEscolha(null);
  }, [donoDaEscolha]);
  const onEscolhaRef = useRef(onEscolhaNoMapa);
  onEscolhaRef.current = onEscolhaNoMapa;
  useEffect(() => {
    onEscolhaRef.current(escolhendo ? { tipo: escolhendo, ids: idsDaEscolha } : null);
  }, [escolhendo, idsDaEscolha]);
  useEffect(() => () => onEscolhaRef.current(null), []);
  const escolhaNoMapa = useMemo(() => ({ ativa: escolhendo, pedir: setEscolha, toque: toqueDaEscolha, aoMudar: setIdsDaEscolha }), [escolhendo, toqueDaEscolha]);

  const passoAtras = Boolean(selecionado != null || forma?.estendendo);
  /** O ✕ do cabeçalho volta UM passo: o ponto em mãos, os pontos da extensão, o desenho (com confirmação) e o editor. */
  const voltar = () => {
    if (passoAtras) {
      const antes = historico[historico.length - 1];
      if (antes) setPontos(antes);
      setHistorico((h) => h.slice(0, -1));
      setSelecionado(null);
      setForma((f) => (f ? { ...f, estendendo: false } : f));
      return;
    }
    if (parado) {
      onFechar();
      return;
    }
    const temTrabalho = forma ? historico.length > 0 : emLote ? lote.itens.length > 0 : modo?.tipo !== "medir" && modo?.tipo !== "ponto" && pontos.length > 0;
    if (!temTrabalho) {
      sairDoDesenho();
      return;
    }
    // R16: a confirmação é a do sistema (no iPhone, o aviso nativo); um toque a mais no ✕ não abre outra
    if (confirmandoRef.current) return;
    confirmandoRef.current = true;
    void confirmar({
      titulo: forma ? t("maps.descartarAsMudancas", "Descartar as mudanças?") : emLote ? t("maps.descartarOsPontosDoLote", "Descartar os pontos do lote?") : t("maps.descartarODesenho", "Descartar o desenho?"),
      descricao: forma ? t("maps.asMudancasNoDesenhoAindaNaoForam", "As mudanças no desenho ainda não foram salvas e serão perdidas.") : emLote ? t("maps.osPontosMarcadosNoLoteAindaNao", "Os pontos marcados no lote ainda não foram salvos e serão perdidos.") : t("maps.osPontosQueVoceColocouNoMapa", "Os pontos que você colocou no mapa serão perdidos."),
      textoConfirmar: t("maps.descartar", "Descartar"),
      textoCancelar: t("maps.continuarEditando", "Continuar editando"),
      perigo: true,
    }).then((ok) => {
      confirmandoRef.current = false;
      if (ok) sairDoDesenho();
    });
  };
  /** Excluir o item tocado: confirmação do sistema (R16) e a exclusão de sempre. */
  const pedirExclusao = (/** @type {{ tipo: "area" | "ponto" | "linha", item: any }} */ alvo) => {
    if (confirmandoRef.current) return;
    confirmandoRef.current = true;
    const nome = alvo.item?.nome || alvo.item?.nome_ponto || "item";
    const oQue = alvo.tipo === "linha" ? t("maps.estaLinha", "esta linha") : alvo.tipo === "ponto" ? t("maps.estePonto", "este ponto") : t("maps.estaArea", "esta área");
    void confirmarExclusao(t("maps.temCertezaQueDesejaExcluirEstaAcao", "Tem certeza que deseja excluir {{oQue}}? Esta ação não pode ser desfeita.", { oQue }), { titulo: t("maps.excluir2", "Excluir \"{{nome}}\"?", { nome }) }).then((ok) => {
      confirmandoRef.current = false;
      if (ok) void excluir(alvo);
    });
  };
  const rotuloDoVoltar = passoAtras ? t("common.cancelar", "Cancelar") : parado ? t("maps.fecharEditor", "Fechar editor") : soRegua ? t("maps.fecharRegua", "Fechar régua") : pedido?.acao === "lote" && !lote.itens.length ? t("common.fechar", "Fechar") : t("maps.descartar", "Descartar");
  // D-PROD-427: o voltar do Android é o mesmo ✕ do cabeçalho do editor (um passo de cada vez); com a janela dos dados
  // aberta por cima, ela recebe o voltar (como o ✕ Descartar dela).
  useVoltar(voltar);
  const janelaRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  // D-PROD-484: no iPhone, o cabeçalho do editor e o da janela de dados são a barra de cima do sistema.
  const cabDoEditor = useCabecalhoDoSistema();
  const cabDaJanela = useCabecalhoDoSistema();
  // escolhendo no mapa, o voltar do aparelho só termina a escolha (os dados continuam na janela)
  useVoltar(() => (escolhendo ? setEscolha(null) : descartarJanela()), { ativo: Boolean(janela), camada: janelaRef });

  // o que os ouvintes (toque no desenho, mouse no mapa) usam: sempre o de agora, sem religar a cada mudança
  maoRef.current = {
    mapa,
    pontos,
    mexePontos,
    comecarArrasto,
    moverArrasto,
    soltarArrasto,
    /** o ponto ou pontinho do meio debaixo do mouse (px da tela) */
    alvoEm: (/** @type {number} */ x, /** @type {number} */ y) => {
      const cam = cameraRef.current;
      if (!mexePontos || !cam?.projetar) return null;
      const meios = pontosDoMeio(pontos, fechado && pontos.length >= 3);
      return alvoNaTela({ x, y }, pontos, meios, cam.projetar, VISUAL.acerto.mouse);
    },
    /** clique (sem arrastar) num ponto: o primeiro ponto de um pasto novo com 3 pontos ou mais fecha o desenho */
    cliqueNoPonto: (/** @type {number} */ i) => {
      if (i === 0 && modo?.tipo === "area" && !forma && pontos.length >= 3) abrirDadosDoDesenho();
    },
    /** clique (sem arrastar) no mapa: inclui o ponto ali; no ponto novo ou ao mover um ponto, marca o lugar */
    cliqueNoMapa: (/** @type {number} */ x, /** @type {number} */ y) => {
      if (selecionado != null || janela) return;
      if (!modo && !forma?.estendendo) return;
      const p = lugarNaTela(x, y);
      if (!p) return;
      if (modo?.tipo === "ponto") fixarPonto(p);
      else if (modo?.tipo === "lote") lote.adicionar(p);
      else incluirPonto(p, null);
    },
  };

  // D-PROD-402: o mouse no elemento do mapa (computador). Na fase de captura, antes do mapa: apertar num ponto do
  // desenho segura o gesto (o mapa não anda) e o arrasto move o ponto; apertar fora e soltar quase no mesmo lugar é
  // clique (inclui o ponto); passou de CLIQUE_MAXIMO_PX, o gesto é do mapa (arrastar o mapa). O clique que o navegador
  // manda depois não chega ao mapa: um pasto, ponto ou linha clicado enquanto desenha não abre as ações dele.
  useEffect(() => {
    if (!mouseAtivo) return undefined;
    const el = mapa.elemento();
    if (!el?.addEventListener) return undefined;
    /** @type {null | { x: number, y: number, alvo: null | { tipo: "ponto" | "meio", i: number }, arrastando: boolean, moveu: boolean }} */
    let aperto = null;
    let engolirClique = false;
    const naTela = (/** @type {any} */ e) => {
      const r = el.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const segurar = (/** @type {any} */ e) => {
      e.stopPropagation();
      if (e.cancelable) e.preventDefault();
    };
    const aoApertar = (/** @type {any} */ e) => {
      if (e.pointerType === "touch" || (e.button ?? 0) !== 0) return;
      engolirClique = false;
      const q = naTela(e);
      const alvo = maoRef.current.alvoEm(q.x, q.y);
      aperto = { ...q, alvo, arrastando: false, moveu: false };
      if (alvo) segurar(e);
    };
    // o mapa também ouve o `mousedown` (o MapLibre arrasta por ele): apertando num ponto, ele não chega lá
    const aoApertarMouse = (/** @type {any} */ e) => {
      if (aperto?.alvo) segurar(e);
    };
    const aoMover = (/** @type {any} */ e) => {
      if (!aperto) return;
      const q = naTela(e);
      const longe = Math.hypot(q.x - aperto.x, q.y - aperto.y) > CLIQUE_MAXIMO_PX;
      if (!aperto.alvo) {
        if (longe) aperto.moveu = true;
        return;
      }
      if (!aperto.arrastando) {
        if (!longe) return;
        aperto.arrastando = maoRef.current.comecarArrasto(aperto.alvo);
        if (!aperto.arrastando) return;
      }
      maoRef.current.moverArrasto(q.x, q.y);
    };
    const aoSoltar = (/** @type {any} */ e) => {
      const a = aperto;
      aperto = null;
      if (!a) return;
      const m = maoRef.current;
      if (a.alvo) {
        engolirClique = true;
        if (a.arrastando) m.soltarArrasto();
        else if (a.alvo.tipo === "meio") {
          // clique no pontinho do meio: inclui o ponto ali (um passo no Desfazer)
          if (m.comecarArrasto(a.alvo)) m.soltarArrasto();
        } else m.cliqueNoPonto(a.alvo.i);
        return;
      }
      const q = naTela(e);
      if (a.moveu || Math.hypot(q.x - a.x, q.y - a.y) > CLIQUE_MAXIMO_PX) return;
      engolirClique = true;
      m.cliqueNoMapa(q.x, q.y);
    };
    const aoClicar = (/** @type {any} */ e) => {
      if (!engolirClique) return;
      engolirClique = false;
      segurar(e);
    };
    // dois cliques seguidos incluem dois pontos: o mapa não dá zoom
    const aoClicarDuasVezes = (/** @type {any} */ e) => segurar(e);
    const janelaDaPagina = el.ownerDocument?.defaultView || window;
    el.addEventListener("pointerdown", aoApertar, true);
    el.addEventListener("mousedown", aoApertarMouse, true);
    el.addEventListener("click", aoClicar, true);
    el.addEventListener("dblclick", aoClicarDuasVezes, true);
    janelaDaPagina.addEventListener("pointermove", aoMover, true);
    janelaDaPagina.addEventListener("pointerup", aoSoltar, true);
    el.classList?.add("mk-editor-mapa--mouse");
    return () => {
      // saiu do desenho no meio de um arrasto: o que já moveu fica (um passo no Desfazer)
      if (aperto?.arrastando) maoRef.current.soltarArrasto();
      el.removeEventListener("pointerdown", aoApertar, true);
      el.removeEventListener("mousedown", aoApertarMouse, true);
      el.removeEventListener("click", aoClicar, true);
      el.removeEventListener("dblclick", aoClicarDuasVezes, true);
      janelaDaPagina.removeEventListener("pointermove", aoMover, true);
      janelaDaPagina.removeEventListener("pointerup", aoSoltar, true);
      el.classList?.remove("mk-editor-mapa--mouse");
    };
  }, [mouseAtivo, mapa]);

  // D-PROD-602: no celular a régua sai da coluna e vira a opção "Medir distância" do "+". O "+" aparece mesmo sem poder
  // criar (só com "Medir distância") e continua com um pasto, ponto ou linha tocado (as ações dele na folha de baixo):
  // é por ele que se chega na régua. Desenhando, nada de "+", como já era.
  const reguaNoMais = celular;
  const temMais = Boolean(pode?.novo) || reguaNoMais;
  const IconeMedir = ICONE_DA_ACAO.medirDistancia.web;
  const ferramentas = (
    <>
      {parado && !reguaNoMais && (
        <button type="button" className="mk-mapa-regua" aria-label={t("maps.regua", "Régua")} title={ICONE_DA_ACAO.medirDistancia.rotulo} data-testid="editor-regua" onClick={() => comecar("medir")}>
          <Ruler size={22} aria-hidden />
        </button>
      )}
      {onTrocarTipoMapa && (
        <button type="button" className="mk-mapa-regua" aria-label={tipoMapa === "satellite" ? t("maps.verOMapa", "Ver o mapa") : t("maps.verOSatelite", "Ver o satélite")} title={t("maps.imagemSateliteOuMapa", "Imagem: satélite ou mapa")} data-testid="editor-imagem"
          onClick={() => onTrocarTipoMapa(tipoMapa === "satellite" ? "roadmap" : "satellite")}>
          <Layers size={22} aria-hidden />
        </button>
      )}
      {!parado && (
        <button type="button" className="mk-mapa-regua" aria-pressed={ima} aria-label={t("maps.ima", "Ímã")} title={t("maps.imaAMiraGrudaEmPontoOu", "Ímã: a mira gruda em ponto ou divisa que já existe")} data-testid="editor-ima" onClick={() => setIma((v) => !v)}>
          <Magnet size={22} aria-hidden />
        </button>
      )}
    </>
  );

  return (
    <div className={`mk-editor-mapa${mouseNoAparelho ? " mk-editor-mapa--computador" : ""}${emLote && loteAoLado ? " mk-editor-mapa--lote-lado" : ""}`} data-testid="editor-no-mapa">
      {/* cabeçalho dos formulários do sistema: ✕ à esquerda, título no meio */}
      <div className="mk-mhdr mk-mhdr--edit mk-editor-mapa__cab" {...cabDoEditor}>
        <button type="button" className="mk-mhdr__round" aria-label={rotuloDoVoltar} title={rotuloDoVoltar} onClick={voltar} data-testid="editor-voltar">
          <X size={20} aria-hidden />
          {/* D-PROD-405: no computador o botão diz o que faz (no celular fica só o ✕) */}
          <span className="mk-editor-mapa__voltar-rotulo">{rotuloDoVoltar}</span>
        </button>
        <div className="mk-mhdr__center">
          <span className="mk-mhdr__title">{titulo}</span>
        </div>
        <span className="mk-mhdr__round-gap" aria-hidden />
      </div>

      {!janela && <Elastico mapa={mapa} ancoras={ancoras} alvos={ima && comMira ? alvos : null} medirAoVivo={Boolean(comMira && ancoras.length)} seguirMouse={mouseAtivo} />}
      {dica && !janela && <div className="mk-editor-mapa__dica" role="status"><span>{dica}</span></div>}
      {medida && !janela && (
        <div className="mk-editor-mapa__medida" data-testid="editor-medida">
          {medida.map((m) => (
            <div key={m.rotulo}>
              <span>{m.rotulo}</span>
              <b>{m.valor}</b>
              {m.extra && <small data-testid="editor-medida-metros">{m.extra}</small>}
            </div>
          ))}
        </div>
      )}
      {comMira && !janela && !mouseAtivo && <Mira />}

      {/* parado: as ferramentas e o "+" (com as opções que sobem dele, com o mapa escurecido) */}
      {parado && !tocado && menu !== "pontos" && (
        <>
          {/* D-PROD-449: o mesmo botão flutuante dos cadastros (.mk-dial): véu com desfoque, as opções sobem uma a uma
              (etiqueta branca + botão redondo branco) e o + gira até virar ✕, com o fundo escuro. */}
          {menu === "mais" && <div className="mk-editor-mapa__fundo mk-dial-mapa__veu" onClick={() => setMenu(null)} />}
          <div className={menu === "mais" ? "mk-editor-mapa__coluna mk-dial-mapa is-open" : "mk-editor-mapa__coluna mk-dial-mapa"}>
            {menu !== "mais" && ferramentas}
            {menu === "mais" && (
              <div className="mk-editor-mapa__opcoes" role="menu" aria-label={t("maps.oQueAdicionar", "O que adicionar")}>
                {pode?.novo && usaTipo("area") && <Opcao icone={<Hexagon aria-hidden />} texto={t("maps.area", "Área")} atraso={reguaNoMais ? 3 : 2} onClick={() => comecar("area")} />}
                {pode?.novo && usaTipo("ponto") && <Opcao icone={<MapPin aria-hidden />} texto={t("maps.ponto", "Ponto")} atraso={reguaNoMais ? 2 : 1} onClick={() => setMenu("pontos")} />}
                {pode?.novo && usaTipo("linha") && <Opcao icone={<Spline aria-hidden />} texto={t("maps.linha", "Linha")} atraso={reguaNoMais ? 1 : 0} onClick={() => comecar("linha")} />}
                {reguaNoMais && <Opcao icone={<IconeMedir aria-hidden />} texto={ICONE_DA_ACAO.medirDistancia.rotulo} atraso={0} testId="editor-medir" onClick={() => comecar("medir")} />}
              </div>
            )}
            {temMais && (
              <button type="button" className="mk-mapa-novo-ponto" aria-label={menu === "mais" ? t("common.fechar", "Fechar") : t("maps.adicionarNoMapa", "Adicionar no mapa")} aria-expanded={menu === "mais"} data-testid="editor-mais"
                onClick={() => setMenu((m) => (m === "mais" ? null : "mais"))}>
                <Plus size={26} strokeWidth={2.4} aria-hidden />
              </button>
            )}
          </div>
          {menu !== "mais" && (
            <div className="mk-editor-mapa__rodape mk-editor-mapa__rodape--aviso">
              {/* D-PROD-405: no computador, "Clique" (o "Toque" é do celular) */}
              {podeMexer ? t("maps.numPastoPontoOuLinhaPara", "{{valor}} num pasto, ponto ou linha para {{valor2}}", { valor: mouseNoAparelho ? t("maps.clique", "Clique") : t("maps.toque", "Toque"), valor2: pode?.editar ? t("maps.editar", "editar") : t("maps.excluir", "excluir") }) : (mouseNoAparelho ? t("maps.cliqueNoParaAdicionarAoMapa", "Clique no + para adicionar ao mapa") : t("maps.toqueNoParaAdicionarAoMapa", "Toque no + para adicionar ao mapa"))}
            </div>
          )}
        </>
      )}

      {/* Ponto: os dois tipos, na folha de baixo */}
      {menu === "pontos" && (
        <Folha titulo={t("maps.adicionarPonto", "Adicionar ponto")} onFechar={() => setMenu(null)} testId="editor-tipos-de-ponto">
          <Bloco icone={<Flag size={24} aria-hidden />} texto={t("maps.pontoDeReferencia", "Ponto de referência")} onClick={() => comecar("ponto")} />
          <Bloco icone={<Package size={24} aria-hidden />} texto={t("maps.cochoOuDeposito", "Cocho ou depósito")} onClick={() => comecar("ponto", { tipoPonto: "Cocho" })} />
          <Bloco icone={<ListPlus size={24} aria-hidden />} texto={t("maps.pontosEmLote", "Pontos em lote")} onClick={() => comecar("lote")} />
        </Folha>
      )}

      {/* tocou num pasto, num ponto ou numa linha: as ações dele, na folha de baixo */}
      {tocado && (
        <Folha titulo={tocado.item?.nome || tocado.item?.nome_ponto || (tocado.tipo === "area" ? t("maps.pasto", "Pasto") : tocado.tipo === "linha" ? t("maps.linha", "Linha") : t("maps.ponto", "Ponto"))} onFechar={onLimparItemTocado} testId="editor-acoes" aoMedir={reguaNoMais ? setFolhaAlto : undefined}>
{pode?.editar && (
            <Bloco icone={<FileText size={24} aria-hidden />} texto={t("maps.editarDetalhes", "Editar detalhes")} onClick={() => { const t = tocado; onLimparItemTocado(); setJanela({ tipo: t.tipo, item: maisNovo(t.tipo, t.item) }); }} />
          )}
          {pode?.editar && (tocado.tipo === "ponto" ? (
            <Bloco icone={<Move size={24} aria-hidden />} texto={t("maps.mover", "Mover")} onClick={() => { const t = tocado; const item = maisNovo("ponto", t.item); onLimparItemTocado(); comecar("ponto", { mover: item }); centrarNoPonto(item); }} />
          ) : (
            <Bloco icone={<PenLine size={24} aria-hidden />} texto={tocado.tipo === "area" ? t("maps.editarForma", "Editar forma") : t("maps.editarTracado", "Editar traçado")} onClick={() => { const t = tocado; onLimparItemTocado(); editarForma(t.tipo, t.item); }} />
          ))}
          {pode?.excluir && tocado.tipo !== "linha" && (
            <Bloco icone={<Vinculos size={24} aria-hidden />} texto={t("common.vinculos", "Vínculos")} onClick={() => { const { tipo, item } = tocado; onLimparItemTocado(); void verVinculos(tipo, maisNovo(tipo, item)); }} />
          )}
          {pode?.excluir && (
            <Bloco icone={<Trash2 size={24} aria-hidden />} texto={t("common.excluir", "Excluir")} perigo onClick={() => { const t = tocado; onLimparItemTocado(); pedirExclusao({ tipo: t.tipo, item: maisNovo(t.tipo, t.item) }); }} />
          )}
        </Folha>
      )}
      {/* D-PROD-602: no celular, com um pasto (ponto, linha) tocado, o "+" continua, logo acima da folha das ações. O toque
          nele fecha a folha e abre as opções (com "Medir distância"). */}
      {tocado && reguaNoMais && temMais && (
        <div className="mk-editor-mapa__coluna mk-dial-mapa mk-editor-mapa__coluna--sobre-folha"
          style={/** @type {React.CSSProperties} */ ({ "--mk-editor-folha-alto": `${folhaAlto}px` })}>
          <button type="button" className="mk-mapa-novo-ponto" aria-label={t("maps.adicionarNoMapa", "Adicionar no mapa")} aria-expanded={false} data-testid="editor-mais"
            onClick={() => { onLimparItemTocado?.(); setMenu("mais"); }}>
            <Plus size={26} strokeWidth={2.4} aria-hidden />
          </button>
        </div>
      )}

      {/* desenhando, medindo ou editando a forma: as ferramentas à direita e a barra de baixo */}
      {!parado && !janela && (
        <>
          <div className="mk-editor-mapa__coluna">{ferramentas}</div>
          <div className="mk-editor-mapa__rodape" data-testid="editor-barra">
            {modo?.tipo === "ponto" && !mouseAtivo && (
              <button type="button" className="tb-btn tb-btn-green mk-editor-mapa__bt" onClick={() => fixarPonto()} data-testid="editor-fixar">
                <Check size={16} aria-hidden /> {t("maps.fixarPonto", "Fixar ponto")}
              </button>
            )}
            {emLote && (
              <>
                {!mouseAtivo && (
                  <button type="button" className="tb-btn tb-btn-gray mk-editor-mapa__bt" onClick={adicionar} disabled={lote.salvando} data-testid="editor-adicionar">
                    <Plus size={16} aria-hidden /> {t("common.adicionar", "Adicionar")}
                  </button>
                )}
                <button type="button" className="tb-btn tb-btn-gray mk-editor-mapa__bt" onClick={lote.tirarUltimo} disabled={!lote.itens.length || lote.salvando} data-testid="editor-desfazer">
                  <Undo2 size={16} aria-hidden /> {t("maps.desfazer", "Desfazer")}
                </button>
                {loteAoLado ? (
                  <button type="button" className="tb-btn tb-btn-green mk-editor-mapa__bt" onClick={salvarLote} disabled={!lote.itens.length || lote.salvando} data-testid="editor-salvar-lote">
                    {lote.salvando ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Check size={16} aria-hidden />} {lote.salvando ? t("common.salvando", "Salvando…") : t("maps.salvar", "Salvar ({{nItens}})", { nItens: lote.itens.length })}
                  </button>
                ) : (
                  <button type="button" className="tb-btn tb-btn-green mk-editor-mapa__bt" onClick={() => setListaDoLote(true)} disabled={!lote.itens.length} data-testid="editor-lista-lote">
                    <List size={16} aria-hidden /> {tn("maps.lista", "Lista ({{nItens}})", { nItens: lote.itens.length })}
                  </button>
                )}
              </>
            )}
            {modo && modo.tipo !== "ponto" && modo.tipo !== "lote" && selecionado == null && (
              <>
                {!mouseAtivo && (
                  <button type="button" className="tb-btn tb-btn-gray mk-editor-mapa__bt" onClick={adicionar} data-testid="editor-adicionar">
                    <Plus size={16} aria-hidden /> {t("common.adicionar", "Adicionar")}
                  </button>
                )}
                <button type="button" className="tb-btn tb-btn-gray mk-editor-mapa__bt" onClick={desfazer} disabled={!historico.length} data-testid="editor-desfazer">
                  <Undo2 size={16} aria-hidden /> {t("maps.desfazer", "Desfazer")}
                </button>
                {modo.tipo === "medir" ? (
                  <button type="button" className="tb-btn tb-btn-green mk-editor-mapa__bt" onClick={sairDoDesenho} data-testid="editor-concluir-medida">
                    <Check size={16} aria-hidden /> {t("common.concluir", "Concluir")}
                  </button>
                ) : (
                  <button type="button" className="tb-btn tb-btn-green mk-editor-mapa__bt" onClick={abrirDadosDoDesenho} disabled={!podeSalvar} data-testid="editor-salvar">
                    <Check size={16} aria-hidden /> {t("common.salvar", "Salvar")}
                  </button>
                )}
              </>
            )}
            {forma && selecionado == null && !forma.estendendo && (
              <>
                <button type="button" className="tb-btn tb-btn-gray mk-editor-mapa__bt" onClick={comecarAEstender} disabled={salvando} data-testid="editor-estender">
                  <Plus size={16} aria-hidden /> {t("maps.estender", "Estender")}
                </button>
                <button type="button" className="tb-btn tb-btn-gray mk-editor-mapa__bt" onClick={desfazer} disabled={!historico.length || salvando} data-testid="editor-desfazer-forma">
                  <Undo2 size={16} aria-hidden /> {t("maps.desfazer", "Desfazer")}
                </button>
                <button type="button" className="tb-btn tb-btn-green mk-editor-mapa__bt" onClick={concluirForma} disabled={salvando} data-testid="editor-concluir">
                  {salvando ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Check size={16} aria-hidden />} {salvando ? t("common.salvando", "Salvando…") : t("common.salvar", "Salvar")}
                </button>
              </>
            )}
            {selecionado != null && (
              <>
                {(forma ? pontos.length > minimoDaForma : pontos.length > 0) && (
                  <button type="button" className="tb-btn tb-btn-red mk-editor-mapa__bt" data-testid="editor-tirar-ponto" onClick={tirarPonto}>
                    <Trash2 size={16} aria-hidden /> {t("maps.excluirPonto", "Excluir ponto")}
                  </button>
                )}
                <button type="button" className="tb-btn tb-btn-green mk-editor-mapa__bt" onClick={confirmarPonto} data-testid="editor-salvar-ponto">
                  <Check size={16} aria-hidden /> {t("maps.confirmarPonto", "Confirmar ponto")}
                </button>
              </>
            )}
            {forma && forma.estendendo && (
              <>
                {!mouseAtivo && (
                  <button type="button" className="tb-btn tb-btn-gray mk-editor-mapa__bt" onClick={adicionar} data-testid="editor-adicionar">
                    <Plus size={16} aria-hidden /> {t("common.adicionar", "Adicionar")}
                  </button>
                )}
                <button type="button" className="tb-btn tb-btn-gray mk-editor-mapa__bt" onClick={() => setPontos((v) => (v.length > forma.inicio ? v.slice(0, -1) : v))} disabled={pontos.length <= forma.inicio}>
                  <Undo2 size={16} aria-hidden /> {t("maps.desfazer", "Desfazer")}
                </button>
                <button type="button" className="tb-btn tb-btn-green mk-editor-mapa__bt" onClick={confirmarExtensao} data-testid="editor-confirmar-extensao">
                  <Check size={16} aria-hidden /> {t("common.confirmar", "Confirmar")}
                </button>
              </>
            )}
          </div>
        </>
      )}

      {/* D-PROD-405: a lista do lote — no computador, o painel à esquerda (o mapa continua à vista e recebe o clique);
          no celular, a janela por cima do mapa, aberta pela "Lista" */}
      {emLote && loteAoLado && <PainelPontosEmLote lote={lote} aoLado onSalvar={salvarLote} escolhaNoMapa={escolhaNoMapa} marcadosNaEscolha={idsDaEscolha.length} />}
      {emLote && !loteAoLado && listaDoLote && createPortal(
        <PainelPontosEmLote lote={lote} aoLado={false} onVoltarAoMapa={() => { lote.abrir(null); setListaDoLote(false); }} onSalvar={salvarLote} escolhaNoMapa={escolhaNoMapa} marcadosNaEscolha={idsDaEscolha.length} />,
        document.body
      )}

      {/* a janela dos dados, por cima do mapa: ✕ Descartar · título · ✓ Salvar, e o formulário de sempre */}
      {janela && createPortal(
        <div ref={janelaRef} className={`mk-editor-janela${escolhendo ? " mk-editor-janela--escolhendo" : ""}`} role="dialog" aria-modal={escolhendo ? "false" : "true"} aria-label={t("maps.dados", "Dados")} data-testid="editor-janela">
          {escolhendo && <FaixaEscolhaNoMapa tipo={escolhendo} marcados={idsDaEscolha.length} onConcluir={() => setEscolha(null)} />}
          <div className="mk-mhdr mk-mhdr--edit mk-editor-janela__cab" {...cabDaJanela}>
            <button type="button" className="mk-mhdr__round" aria-label={t("maps.descartar", "Descartar")} title={t("maps.descartar", "Descartar")} onClick={descartarJanela}>
              <X size={20} aria-hidden />
            </button>
            <div className="mk-mhdr__center">
              <span className="mk-mhdr__title">{janela.item
                ? janela.tipo === "area" ? t("maps.editarArea", "Editar área") : janela.tipo === "linha" ? t("maps.editarLinha", "Editar linha") : t("maps.editarPonto", "Editar ponto")
                : janela.tipo === "area" ? t("maps.adicionarArea", "Adicionar área") : janela.tipo === "linha" ? t("finance.adicionarLinha", "Adicionar linha") : t("maps.adicionarPonto", "Adicionar ponto")}</span>
            </div>
            <button type="submit" form={idFormulario} className="mk-mhdr__round mk-mhdr__round--salvar" disabled={salvando} aria-label={salvando ? t("common.salvando", "Salvando…") : t("common.salvar", "Salvar")} title={t("common.salvar", "Salvar")}
              onClick={() => { adicionarOutraRef.current = false; }} data-testid="editor-janela-salvar">
              {salvando ? <Loader2 size={20} className="animate-spin" aria-hidden /> : <Check size={22} aria-hidden />}
            </button>
          </div>
          <div className="mk-editor-janela__corpo cadastro-b1 b1ref">
            <MobileSheetPortalCtx.Provider value={alvoFolha}>
              {janela.tipo === "area" && (
                <FormularioArea layout="registro" coordenadas={janela.item ? undefined : pontos} item={janela.item} pastejadaIgualTotal
                  onSalvandoChange={setSalvando} onSave={(gravada) => aoSalvarJanela("area", gravada)} onCancel={descartarJanela} />
              )}
              {janela.tipo === "linha" && (
                <FormularioLinha layout="registro" coordenadas={janela.item ? undefined : pontos} item={janela.item} onSalvandoChange={setSalvando}
                  onSave={(gravada) => aoSalvarJanela("linha", gravada)} onCancel={descartarJanela} />
              )}
              {janela.tipo === "ponto" && (
                <FormularioPonto layout="registro" coordenadas={pontos[0] || undefined} item={janela.item || null} tipoInicial={modo?.tipoPonto || ""} onSalvandoChange={setSalvando}
                  escolhaNoMapa={escolhaNoMapa} onSave={() => aoSalvarJanela("ponto")} onCancel={descartarJanela} />
              )}
            </MobileSheetPortalCtx.Provider>
            {!janela.item && (celular ? (
              // MODELO BASE1 DO CELULAR (D-PROD-593): o salvar é o ✓ do topo; "Salvar e adicionar outra" é a linha de
              // ação do modelo (envia o mesmo formulário).
              <B1LinhaAcao
                rotulo={t("maps.salvarEAdicionar", "Salvar e adicionar {{valor}}", { valor: janela.tipo === "area" ? t("maps.outraArea", "outra área") : janela.tipo === "linha" ? t("maps.outraLinha", "outra linha") : t("maps.outroPonto", "outro ponto") })}
                desabilitado={salvando}
                testId="editor-janela-outra"
                aoTocar={() => {
                  const formulario = /** @type {HTMLFormElement|null} */ (document.getElementById(idFormulario));
                  if (!formulario) return;
                  adicionarOutraRef.current = true;
                  formulario.requestSubmit();
                }}
              />
            ) : (
              <button type="submit" form={idFormulario} className="tb-btn tb-btn-gray mk-editor-janela__outra" disabled={salvando} data-testid="editor-janela-outra"
                onClick={() => { adicionarOutraRef.current = true; }}>
                <Plus size={16} aria-hidden /> {tn("maps.salvarEAdicionar", "Salvar e adicionar {{valor}}", { valor: janela.tipo === "area" ? t("maps.outraArea", "outra área") : janela.tipo === "linha" ? t("maps.outraLinha", "outra linha") : t("maps.outroPonto", "outro ponto") })}
              </button>
            ))}
          </div>
          <div ref={setAlvoFolha} />
        </div>,
        document.body
      )}

    </div>
  );
}

/** @param {number} m */
function metros(m) {
  if (!(m > 0)) return "0 m";
  return distanciaNaTela(m);
}

/**
 * O que segue a MIRA a cada quadro, por cima do mapa: a linha tracejada que liga os pontos de antes à mira (o lado que
 * está sendo desenhado), o anel do ímã quando a mira gruda num ponto ou numa divisa e, com `medirAoVivo`, a metragem
 * desse lado, numa pílula logo abaixo da mira (lugar fixo da tela: não treme enquanto o mapa anda). A metragem dos
 * lados já postos fica no próprio mapa (`marcadoresDasMedidas`), presa a ele.
 *
 * D-PROD-402: com `seguirMouse` (computador), quem a linha e a metragem seguem é o CURSOR, não o meio da tela; com o
 * cursor fora do mapa, não há linha.
 * @param {{ mapa: any, ancoras: Array<{ lat: number, lng: number }>, alvos: any[] | null, medirAoVivo?: boolean, seguirMouse?: boolean }} p
 */
function Elastico({ mapa, ancoras, alvos, medirAoVivo = false, seguirMouse = false }) {
  const [camera, setCamera] = useState(/** @type {any} */ (null));
  const [cursor, setCursor] = useState(/** @type {null | { x: number, y: number }} */ (null));
  useEffect(() => {
    if (!mapa?.aoMudarCamera) return undefined;
    return mapa.aoMudarCamera((/** @type {any} */ c) => setCamera(c));
  }, [mapa]);
  useEffect(() => {
    setCursor(null);
    const el = seguirMouse ? mapa?.elemento?.() : null;
    if (!el?.addEventListener) return undefined;
    const aoMover = (/** @type {any} */ e) => {
      if (e.pointerType === "touch") return;
      const r = el.getBoundingClientRect();
      setCursor({ x: e.clientX - r.left, y: e.clientY - r.top });
    };
    const aoSair = () => setCursor(null);
    el.addEventListener("pointermove", aoMover);
    el.addEventListener("pointerleave", aoSair);
    return () => {
      el.removeEventListener("pointermove", aoMover);
      el.removeEventListener("pointerleave", aoSair);
    };
  }, [mapa, seguirMouse]);
  if (!camera?.projetar || !(camera.largura > 0) || (!ancoras.length && !alvos)) return null;
  const mira = seguirMouse ? cursor : { x: camera.largura / 2, y: camera.altura / 2 };
  if (!mira) return null;
  const preso = alvos ? grudar(mira, alvos, camera.projetar) : null;
  const fim = preso || mira;
  const v = VISUAL;
  return (
    <svg className="mk-editor-mapa__elastico" width={camera.largura} height={camera.altura} aria-hidden data-testid="editor-elastico">
      {ancoras.map((p, i) => {
        const a = camera.projetar(p.lat, p.lng);
        if (!a) return null;
        return <line key={i} x1={a.x} y1={a.y} x2={fim.x} y2={fim.y} stroke={COR_DESENHO} strokeWidth={v.linha} strokeDasharray="6 5" strokeLinecap="round" opacity={i === 0 ? 1 : 0.6} />;
      })}
      {medirAoVivo && ancoras[0] && (() => {
        // o lado que está sendo desenhado: do último ponto até a mira, ao vivo
        const a = camera.projetar(ancoras[0].lat, ancoras[0].lng);
        // o lugar da mira (ou do cursor): pelo caminho de volta da câmera, se ela tem; senão pela própria projeção
        // (escala local em volta do ponto), sem pedir nada ao mapa a cada quadro
        const d = 0.001;
        const q = camera.projetar(ancoras[0].lat + d, ancoras[0].lng + d);
        const volta = !preso && camera.desprojetar ? camera.desprojetar(fim.x, fim.y) : null;
        const c = preso || volta || (a && q && q.x !== a.x && q.y !== a.y
          ? { lat: ancoras[0].lat + ((fim.y - a.y) * d) / (q.y - a.y), lng: ancoras[0].lng + ((fim.x - a.x) * d) / (q.x - a.x) }
          : null);
        if (!a || !c || !Number.isFinite(c.lat)) return null;
        return <MedidaAoVivo x={mira.x} y={mira.y + DISTANCIA_DA_MEDIDA_A_MIRA_PX} texto={metrosDoLado(comprimentoMetros([ancoras[0], { lat: c.lat, lng: c.lng }]))} />;
      })()}
      {preso && <circle data-testid="editor-anel-do-ima" cx={preso.x} cy={preso.y} r={v.ima.anel} fill="none" stroke={COR_DESENHO} strokeWidth={v.ima.anelBorda} opacity={v.ima.anelOpacidade} />}
    </svg>
  );
}

/** A metragem ao vivo fica a esta distância abaixo do centro da mira (px): fora dos braços dela. */
const DISTANCIA_DA_MEDIDA_A_MIRA_PX = 40;

/** A metragem do lado que está sendo desenhado, numa pílula laranja. @param {{ x: number, y: number, texto: string }} p */
function MedidaAoVivo({ x, y, texto }) {
  const m = MEDIDA_VISUAL;
  const largura = texto.length * (m.letra * 0.6) + 2 * m.margem;
  return (
    <g data-testid="editor-trecho-ao-vivo" transform={`translate(${x}, ${y})`}>
      <rect x={-largura / 2} y={-m.altura / 2} width={largura} height={m.altura} rx={m.altura / 2} fill={COR_DESENHO} opacity={0.95} />
      <text textAnchor="middle" dominantBaseline="central" fontSize={m.letra} fontWeight="700" fill="#fff">{texto}</text>
    </g>
  );
}

/** A mira fixa no meio do mapa: o ponto entra onde ela está. */
function Mira() {
  return (
    <svg className="mk-editor-mapa__mira" viewBox="0 0 56 56" aria-hidden data-testid="editor-mira">
      <circle cx="28" cy="28" r="15" fill="none" stroke="#fff" strokeWidth="2.5" />
      <path d="M28 2v15M28 39v15M2 28h15M39 28h15" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="28" cy="28" r="3" fill={COR_DESENHO} stroke="#fff" strokeWidth="1.5" />
    </svg>
  );
}

/** Uma opção do "+", no desenho do botão flutuante dos cadastros (`.mk-dial__item`): etiqueta branca e botão redondo.
 * `atraso`: a ordem em que sobe (0 = a mais perto do +).
 * @param {{ icone: React.ReactNode, texto: string, onClick: () => void, atraso?: number, testId?: string }} p */
function Opcao({ icone, texto, onClick, atraso = 0, testId = undefined }) {
  return (
    <button type="button" role="menuitem" className="mk-editor-mapa__opcao mk-dial__item" onClick={onClick} data-testid={testId}
      style={/** @type {React.CSSProperties} */ ({ "--d": `${atraso * 38}ms` })}>
      <span className="mk-dial__rotulo">{texto}</span>
      <span className="mk-dial__ic" aria-hidden>{icone}</span>
    </button>
  );
}

/** A folha de baixo das escolhas: ✕, o título e os blocos (ícone em cima, nome embaixo), lado a lado.
 * D-PROD-602: `aoMedir` recebe a altura da folha (px), para o "+" ficar logo acima dela no celular.
 * @param {{ titulo: string, onFechar: () => void, children: React.ReactNode, testId?: string, aoMedir?: (alto: number) => void }} p */
function Folha({ titulo, onFechar, children, testId, aoMedir }) {
  const folhaRef = useRef(/** @type {HTMLDivElement | null} */ (null));
  // D-PROD-427: o voltar do Android fecha a folha (o mesmo ✕).
  useVoltar(onFechar, { camada: folhaRef });
  const aoMedirRef = useRef(aoMedir);
  aoMedirRef.current = aoMedir;
  const medir = Boolean(aoMedir);
  React.useLayoutEffect(() => {
    const el = folhaRef.current;
    if (!medir || !el) return undefined;
    const avisar = () => aoMedirRef.current?.(Math.round(el.getBoundingClientRect().height));
    avisar();
    if (typeof ResizeObserver === "undefined") return undefined;
    const obs = new ResizeObserver(avisar);
    obs.observe(el);
    return () => obs.disconnect();
  }, [medir]);
  return (
    <div className="mk-editor-mapa__fundo mk-editor-mapa__fundo--leve" onClick={onFechar}>
      <div ref={folhaRef} className="mk-editor-mapa__folha" onClick={(e) => e.stopPropagation()} data-testid={testId} role="dialog" aria-label={titulo}>
        <div className="mk-editor-mapa__folha-cab">
          <button type="button" className="mk-mhdr__round" aria-label={t("common.fechar", "Fechar")} onClick={onFechar}>
            <X size={20} aria-hidden />
          </button>
          <b>{titulo}</b>
          <span aria-hidden />
        </div>
        <div className="mk-editor-mapa__blocos">{children}</div>
      </div>
    </div>
  );
}

/** @param {{ icone: React.ReactNode, texto: string, onClick: () => void, perigo?: boolean }} p */
function Bloco({ icone, texto, onClick, perigo = false }) {
  return (
    <button type="button" className={`mk-editor-mapa__bloco${perigo ? " is-perigo" : ""}`} onClick={onClick}>
      <i aria-hidden>{icone}</i>
      <span>{texto}</span>
    </button>
  );
}
