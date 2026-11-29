import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQueryClient } from "@tanstack/react-query";
import { X, Plus, Check, Hexagon, MapPin, Spline, Undo2, Package, Flag, PenLine, FileText, Trash2, Loader2, Ruler, Magnet, Layers, Move } from "lucide-react";
import { toast } from "sonner";

import { MobileSheetPortalCtx } from "@/components/common/MobileSheet";
import ConfirmDialog from "@/components/common/ConfirmDialog";
import FormularioArea, { FORMULARIO_AREA_ID } from "./FormularioArea";
import FormularioPonto, { FORMULARIO_PONTO_ID } from "./FormularioPonto";
import FormularioLinha, { FORMULARIO_LINHA_ID } from "./FormularioLinha";
import { invalidarCachesDoMapa } from "./invalidarCachesMapa";
import { areaHectares, comprimentoMetros, perimetroMetros, validatePolygonForSave } from "@/lib/geografia/medidas.js";
import { parseVertices, stripClosingVertex, toPersistedCoords } from "@/lib/geografia/coords.js";
import { atualizarArea, atualizarLinha, excluirArea, excluirLinha, excluirPontoComCascata } from "@/services/mapaService";
import { getApiErrorMessage, hasApiErrorCode, API_ERROR_CODES } from "@/apis/_core/ApiError";
import { versaoVista } from "@/lib/offline/versaoVista";
import { useEmpresaSelecionadaId } from "@/hooks/useEmpresaSelecionadaId";
import { COR_DESENHO } from "@/lib/maplibre/estiloAreas.js";
import { VISUAL, alvosDoIma, grudar } from "@/lib/mapaNativo/editorNoMapa.js";
import "@/styles/editor-no-mapa.css";

const CHAVES_DOS_PONTOS = ["pontos", "pontos-suplementacao", "mapa-pontos", "mapa-pontos-supl"];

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
 * @param {{
 *   mapa: any,
 *   onFechar: () => void,
 *   onDesenho: (d: any) => void,
 *   itemTocado?: { tipo: "area" | "ponto" | "linha", item: any } | null,
 *   onLimparItemTocado?: () => void,
 *   toqueNoDesenhoRef?: { current: null | ((alvo: { tipo: "ponto" | "meio", i: number }) => void) },
 *   areas?: any[],
 *   linhas?: any[],
 *   tipoMapa?: string,
 *   onTrocarTipoMapa?: ((tipo: string) => void) | null,
 *   soRegua?: boolean,
 * }} props `soRegua`: abre direto na régua e fecha ao concluir ou descartar (a régua das abas do Mapa Geral); `mapa`: o objeto do `MapaGoogleNativo` (`centro()`, `centrar()`, `aoMudarCamera()`); `areas` e `linhas`:
 *   o que já existe no mapa (os alvos do ímã)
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
}) {
  const queryClient = useQueryClient();
  const empresaId = useEmpresaSelecionadaId();
  const [menu, setMenu] = useState(/** @type {null | "mais" | "pontos"} */ (null));
  /** o que está sendo desenhado (ou medido); `mover`: o ponto que já existe e está sendo levado a outro lugar */
  const [modo, setModo] = useState(/** @type {null | { tipo: "area" | "linha" | "ponto" | "medir", tipoPonto?: string, mover?: any }} */ (soRegua ? { tipo: "medir" } : null));
  const onFecharRef = useRef(onFechar);
  onFecharRef.current = onFechar;
  const [pontos, setPontos] = useState(/** @type {Array<{ lat: number, lng: number }>} */ ([]));
  /** a janela dos dados: de um desenho novo ou de um item que já existe (`item`) */
  const [janela, setJanela] = useState(/** @type {null | { tipo: "area" | "linha" | "ponto", item?: any }} */ (null));
  /** a forma de um pasto ou de uma linha em edição no mapa */
  const [forma, setForma] = useState(/** @type {null | { tipo: "area" | "linha", item: any, selecionado: number | null, estendendo: boolean, inicio: number }} */ (null));
  const [excluindo, setExcluindo] = useState(/** @type {null | { tipo: "area" | "ponto" | "linha", item: any }} */ (null));
  const [salvando, setSalvando] = useState(false);
  const [ima, setIma] = useState(true);
  const [alvoFolha, setAlvoFolha] = useState(/** @type {HTMLElement | null} */ (null));
  const adicionarOutraRef = useRef(false);
  const cameraRef = useRef(/** @type {any} */ (null));

  const fechado = forma ? forma.tipo === "area" : modo?.tipo === "area";
  const alvos = useMemo(() => alvosDoIma(areas, linhas, parseVertices, forma?.item?.id ?? null), [areas, linhas, forma?.item?.id]);

  // a câmera de agora (para o ímã na hora de pôr o ponto); quem desenha a linha elástica é o <Elastico>
  useEffect(() => {
    if (!mapa?.aoMudarCamera) return undefined;
    return mapa.aoMudarCamera((/** @type {any} */ c) => {
      cameraRef.current = c;
    });
  }, [mapa]);

  // o rascunho vai para o mapa (linha, preenchimento e pontos; na edição da forma, os pontos recebem o toque)
  useEffect(() => {
    if (forma) onDesenho({ tipo: forma.tipo, pontos, selecionado: forma.selecionado, tocavel: !forma.estendendo && forma.selecionado == null });
    else if (modo && modo.tipo !== "ponto" && pontos.length) onDesenho({ tipo: modo.tipo === "medir" ? "linha" : modo.tipo, pontos });
    else onDesenho(null);
  }, [modo, forma, pontos, onDesenho]);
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

  // tocar num ponto da forma: seleciona e leva o mapa até ele (a mira fica em cima do ponto); tocar num pontinho do
  // meio: inclui um ponto ali, já selecionado
  useEffect(() => {
    toqueNoDesenhoRef.current = (alvo) => {
      if (!forma || forma.estendendo || forma.selecionado != null) return;
      if (alvo?.tipo === "meio") {
        const a = pontos[alvo.i];
        const b = pontos[(alvo.i + 1) % pontos.length];
        if (!a || !b) return;
        const novo = { lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 };
        setPontos((v) => [...v.slice(0, alvo.i + 1), novo, ...v.slice(alvo.i + 1)]);
        setForma((f) => (f ? { ...f, selecionado: alvo.i + 1 } : f));
        mapa?.centrar?.(novo.lat, novo.lng);
        return;
      }
      const p = pontos[alvo?.i];
      if (!p) return;
      setForma((f) => (f ? { ...f, selecionado: alvo.i } : f));
      mapa?.centrar?.(p.lat, p.lng);
    };
    return () => {
      toqueNoDesenhoRef.current = null;
    };
  }, [forma, pontos, mapa, toqueNoDesenhoRef]);

  // ponto selecionado: cada vez que o mapa para, o ponto vai para a mira. Só depois de o mapa chegar ao ponto (ou de um
  // instante de espera): a câmera de antes de centralizar não pode puxar o ponto.
  const selecionado = forma?.selecionado ?? null;
  const pontoDaMiraRef = useRef(pontoDaMira);
  pontoDaMiraRef.current = pontoDaMira;
  useEffect(() => {
    if (selecionado == null || !mapa?.aoMudarCamera) return undefined;
    const alvo = pontos[selecionado];
    let armado = false;
    const espera = setTimeout(() => {
      armado = true;
    }, 1500);
    const desligar = mapa.aoMudarCamera((/** @type {any} */ c) => {
      if (!c?.final) return;
      cameraRef.current = c;
      const centro = mapa.centro?.();
      if (!centro) return;
      if (!armado) {
        if (alvo && Math.abs(centro.lat - alvo.lat) < 3e-5 && Math.abs(centro.lng - alvo.lng) < 3e-5) armado = true;
        return;
      }
      const p = pontoDaMiraRef.current();
      if (p) setPontos((v) => v.map((q, i) => (i === selecionado ? p : q)));
    });
    return () => {
      clearTimeout(espera);
      desligar?.();
    };
    // só quando muda o ponto selecionado: os pontos mudam a cada parada do mapa
  }, [selecionado, mapa]);

  const comecar = (tipo, extra = {}) => {
    setMenu(null);
    setPontos([]);
    setModo({ tipo, ...extra });
  };
  const sairDoDesenho = useCallback(() => {
    // a régua das abas não tem "editor parado" para onde voltar: sair fecha
    if (soRegua) {
      onFecharRef.current();
      return;
    }
    setModo(null);
    setForma(null);
    setPontos([]);
    setJanela(null);
  }, [soRegua]);

  const adicionar = () => {
    const p = pontoDaMira();
    if (!p) {
      toast.error("O mapa ainda está abrindo. Tente de novo.");
      return;
    }
    const ultimo = pontos[pontos.length - 1];
    if (ultimo && Math.abs(ultimo.lat - p.lat) < 1e-7 && Math.abs(ultimo.lng - p.lng) < 1e-7) {
      toast("Arraste o mapa até o próximo ponto.");
      return;
    }
    setPontos((v) => [...v, p]);
  };
  const minimo = modo?.tipo === "area" ? 3 : 2;
  const podeSalvar = Boolean(modo && (modo.tipo === "area" || modo.tipo === "linha") && pontos.length >= minimo);
  const fixarPonto = () => {
    const p = pontoDaMira();
    if (!p) {
      toast.error("O mapa ainda está abrindo. Tente de novo.");
      return;
    }
    setPontos([p]);
    // ponto novo: os dados; ponto que já existe: os dados dele, com o lugar novo (o formulário grava com as regras dele)
    setJanela({ tipo: "ponto", item: modo?.mover || undefined });
  };

  // ─── a forma de um pasto ou de uma linha ───
  const editarForma = (tipo, item) => {
    const lidos = parseVertices(item?.coordenadas?.coords);
    const vertices = (tipo === "area" ? stripClosingVertex(lidos) : lidos).map((p) => ({ lat: p.lat, lng: p.lng }));
    if (vertices.length < (tipo === "area" ? 3 : 2)) {
      toast.error("Não há um desenho para editar aqui.");
      return;
    }
    setPontos(vertices);
    setForma({ tipo, item, selecionado: null, estendendo: false, inicio: vertices.length });
    // o desenho vai para o meio da tela: todos os pontos à vista
    mapa?.centrar?.(vertices.reduce((s, p) => s + p.lat, 0) / vertices.length, vertices.reduce((s, p) => s + p.lng, 0) / vertices.length);
  };
  const concluirForma = async () => {
    if (!forma || salvando) return;
    if (forma.tipo === "area") {
      const confere = validatePolygonForSave(pontos);
      if (!confere.ok) {
        toast.error(confere.reason || "O desenho do pasto não fecha uma área válida.");
        return;
      }
    }
    setSalvando(true);
    try {
      const cor = forma.item.cor || forma.item.coordenadas?.cor;
      if (forma.tipo === "area") {
        const hectares = parseFloat(areaHectares(pontos).toFixed(2));
        const pastejada = Number(forma.item.area_pastejada);
        await atualizarArea(forma.item.id, {
          ...versaoVista(forma.item),
          coordenadas: { coords: toPersistedCoords(pontos), cor },
          tamanho_hectares: hectares,
          // a pastejada nunca passa da área total (a mesma regra do formulário)
          ...(Number.isFinite(pastejada) && pastejada > hectares ? { area_pastejada: hectares } : {}),
        });
        toast.success("Forma do pasto atualizada!");
        invalidarCachesDoMapa(queryClient, ["areas"]);
      } else {
        await atualizarLinha(forma.item.id, {
          ...versaoVista(forma.item),
          comprimento_metros: comprimentoMetros(pontos),
          coordenadas: { coords: toPersistedCoords(pontos), cor },
        });
        toast.success("Traçado da linha atualizado!");
        invalidarCachesDoMapa(queryClient, ["linhas"]);
      }
      window.dispatchEvent(new CustomEvent("atualizar-mapa"));
      sairDoDesenho();
    } catch (erro) {
      toast.error(getApiErrorMessage(erro, "Erro ao salvar o desenho"));
    } finally {
      setSalvando(false);
    }
  };
  const excluir = async ({ tipo, item }) => {
    try {
      if (tipo === "area") await excluirArea(item.id, empresaId);
      else if (tipo === "linha") await excluirLinha(item.id);
      else await excluirPontoComCascata(item.id, empresaId, item);
      toast.success(tipo === "area" ? "Área excluída!" : tipo === "linha" ? "Linha excluída!" : "Ponto excluído!");
      invalidarCachesDoMapa(queryClient, tipo === "area" ? ["areas"] : tipo === "linha" ? ["linhas"] : CHAVES_DOS_PONTOS);
      window.dispatchEvent(new CustomEvent("atualizar-mapa"));
    } catch (erro) {
      // o bloqueio (lote dentro, histórico, ligação) vem do sistema, com a mensagem dele
      if (hasApiErrorCode(erro, API_ERROR_CODES.MAPA_DELETE_BLOCKED)) toast.error(getApiErrorMessage(erro));
      else toast.error(getApiErrorMessage(erro, "Erro ao excluir"));
    }
  };

  const medida = useMemo(() => {
    const tipo = forma ? forma.tipo : modo?.tipo;
    if (!tipo || tipo === "ponto" || pontos.length < 2) return null;
    const lista = [];
    if (tipo === "area" || (tipo === "medir" && pontos.length >= 3)) {
      const ha = pontos.length >= 3 ? areaHectares(pontos) : 0;
      lista.push({ rotulo: "Área", valor: `${ha.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ha` });
    }
    if (tipo === "area") lista.push({ rotulo: "Perímetro", valor: metros(perimetroMetros(pontos)) });
    else lista.unshift({ rotulo: tipo === "medir" ? "Distância" : "Comprimento", valor: metros(comprimentoMetros(pontos)) });
    return lista;
  }, [modo, forma, pontos]);

  const aoSalvarJanela = (chaves) => {
    invalidarCachesDoMapa(queryClient, chaves);
    window.dispatchEvent(new CustomEvent("atualizar-mapa"));
    setSalvando(false);
    if (adicionarOutraRef.current && modo && !modo.mover) {
      // salvar e adicionar outra: volta ao desenho do mesmo tipo
      adicionarOutraRef.current = false;
      setJanela(null);
      setPontos([]);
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
    if (forma?.selecionado != null) {
      const i = forma.selecionado;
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
  }, [janela, forma, modo, pontos, fechado]);

  const nomes = { area: "área", linha: "linha", ponto: modo?.tipoPonto === "Cocho" ? "cocho ou depósito" : "ponto" };
  const titulo = forma
    ? forma.tipo === "area" ? "Editar forma" : "Editar traçado"
    : modo?.tipo === "medir" ? "Régua" : modo?.mover ? "Mover ponto" : modo ? `Adicionar ${nomes[modo.tipo]}` : "Editor do mapa";
  const dica = forma
    ? forma.selecionado != null
      ? "Arraste o mapa para levar o ponto ao lugar certo e toque em Salvar ponto."
      : forma.estendendo
        ? "Arraste o mapa e toque em Adicionar para incluir pontos."
        : "Toque num ponto para movê-lo, ou num pontinho do meio para incluir um ponto ali."
    : modo?.tipo === "ponto"
      ? "Arraste o mapa para posicionar a mira e toque em Fixar ponto."
      : modo
        ? pontos.length === 0
          ? "Arraste o mapa para posicionar a mira e toque em Adicionar para colocar um ponto."
          : pontos.length < minimo
            ? "Arraste o mapa até o próximo ponto e toque em Adicionar."
            : modo.tipo === "medir" ? "Continue adicionando pontos ou toque em Concluir." : "Continue adicionando pontos ou toque em Salvar."
        : null;
  const comMira = Boolean(modo || (forma && (forma.estendendo || forma.selecionado != null)));
  const parado = !modo && !forma;
  const idFormulario = janela?.tipo === "area" ? FORMULARIO_AREA_ID : janela?.tipo === "linha" ? FORMULARIO_LINHA_ID : FORMULARIO_PONTO_ID;
  const tocado = parado && !menu ? itemTocado : null;
  const minimoDaForma = forma?.tipo === "area" ? 3 : 2;

  const ferramentas = (
    <>
      {parado && (
        <button type="button" className="mk-mapa-regua" aria-label="Régua" title="Medir distância ou área" data-testid="editor-regua" onClick={() => comecar("medir")}>
          <Ruler size={22} aria-hidden />
        </button>
      )}
      {onTrocarTipoMapa && (
        <button type="button" className="mk-mapa-regua" aria-label={tipoMapa === "satellite" ? "Ver o mapa" : "Ver o satélite"} title="Imagem: satélite ou mapa" data-testid="editor-imagem"
          onClick={() => onTrocarTipoMapa(tipoMapa === "satellite" ? "roadmap" : "satellite")}>
          <Layers size={22} aria-hidden />
        </button>
      )}
      {!parado && (
        <button type="button" className="mk-mapa-regua" aria-pressed={ima} aria-label="Ímã" title="Ímã: a mira gruda em ponto ou divisa que já existe" data-testid="editor-ima" onClick={() => setIma((v) => !v)}>
          <Magnet size={22} aria-hidden />
        </button>
      )}
    </>
  );

  return (
    <div className="mk-editor-mapa" data-testid="editor-no-mapa">
      {/* cabeçalho dos formulários do sistema: ✕ à esquerda, título no meio */}
      <div className="mk-mhdr mk-mhdr--edit mk-editor-mapa__cab">
        <button type="button" className="mk-mhdr__round" aria-label={parado ? "Fechar editor" : soRegua ? "Fechar régua" : "Descartar"} title={parado ? "Fechar editor" : soRegua ? "Fechar régua" : "Descartar"} onClick={() => (parado ? onFechar() : sairDoDesenho())}>
          <X size={20} aria-hidden />
        </button>
        <div className="mk-mhdr__center">
          <span className="mk-mhdr__title">{titulo}</span>
        </div>
        <span className="mk-mhdr__round-gap" aria-hidden />
      </div>

      {!janela && <Elastico mapa={mapa} ancoras={ancoras} alvos={ima && comMira ? alvos : null} />}
      {dica && !janela && <div className="mk-editor-mapa__dica" role="status"><span>{dica}</span></div>}
      {medida && !janela && (
        <div className="mk-editor-mapa__medida" data-testid="editor-medida">
          {medida.map((m) => (
            <div key={m.rotulo}>
              <span>{m.rotulo}</span>
              <b>{m.valor}</b>
            </div>
          ))}
        </div>
      )}
      {comMira && !janela && <Mira />}

      {/* parado: as ferramentas e o "+" (com as opções que sobem dele, com o mapa escurecido) */}
      {parado && !tocado && menu !== "pontos" && (
        <>
          {menu === "mais" && <div className="mk-editor-mapa__fundo" onClick={() => setMenu(null)} />}
          <div className="mk-editor-mapa__coluna">
            {menu !== "mais" && ferramentas}
            {menu === "mais" && (
              <div className="mk-editor-mapa__opcoes" role="menu" aria-label="O que adicionar">
                <Opcao icone={<Hexagon size={22} aria-hidden />} texto="Área" onClick={() => comecar("area")} />
                <Opcao icone={<MapPin size={22} aria-hidden />} texto="Ponto" onClick={() => setMenu("pontos")} />
                <Opcao icone={<Spline size={22} aria-hidden />} texto="Linha" onClick={() => comecar("linha")} />
              </div>
            )}
            <button type="button" className="mk-mapa-novo-ponto" aria-label={menu === "mais" ? "Fechar" : "Adicionar no mapa"} aria-expanded={menu === "mais"} data-testid="editor-mais"
              onClick={() => setMenu((m) => (m === "mais" ? null : "mais"))}>
              {menu === "mais" ? <X size={24} strokeWidth={2.4} aria-hidden /> : <Plus size={26} strokeWidth={2.4} aria-hidden />}
            </button>
          </div>
          {menu !== "mais" && <div className="mk-editor-mapa__rodape mk-editor-mapa__rodape--aviso">Toque num pasto, ponto ou linha para editar</div>}
        </>
      )}

      {/* Ponto: os dois tipos, na folha de baixo */}
      {menu === "pontos" && (
        <Folha titulo="Adicionar ponto" onFechar={() => setMenu(null)} testId="editor-tipos-de-ponto">
          <Bloco icone={<Flag size={24} aria-hidden />} texto="Ponto de referência" onClick={() => comecar("ponto")} />
          <Bloco icone={<Package size={24} aria-hidden />} texto="Cocho ou depósito" onClick={() => comecar("ponto", { tipoPonto: "Cocho" })} />
        </Folha>
      )}

      {/* tocou num pasto, num ponto ou numa linha: as ações dele, na folha de baixo */}
      {tocado && (
        <Folha titulo={tocado.item?.nome || tocado.item?.nome_ponto || (tocado.tipo === "area" ? "Pasto" : tocado.tipo === "linha" ? "Linha" : "Ponto")} onFechar={onLimparItemTocado} testId="editor-acoes">
          <Bloco icone={<FileText size={24} aria-hidden />} texto="Editar detalhes" onClick={() => { const t = tocado; onLimparItemTocado(); setJanela({ tipo: t.tipo, item: t.item }); }} />
          {tocado.tipo === "ponto" ? (
            <Bloco icone={<Move size={24} aria-hidden />} texto="Mover" onClick={() => { const t = tocado; onLimparItemTocado(); comecar("ponto", { mover: t.item }); const c = t.item?.coordenadas; if (c) mapa?.centrar?.(Number(c.lat), Number(c.lng)); }} />
          ) : (
            <Bloco icone={<PenLine size={24} aria-hidden />} texto={tocado.tipo === "area" ? "Editar forma" : "Editar traçado"} onClick={() => { const t = tocado; onLimparItemTocado(); editarForma(t.tipo, t.item); }} />
          )}
          <Bloco icone={<Trash2 size={24} aria-hidden />} texto="Excluir" perigo onClick={() => { const t = tocado; onLimparItemTocado(); setExcluindo(t); }} />
        </Folha>
      )}

      {/* desenhando, medindo ou editando a forma: as ferramentas à direita e a barra de baixo */}
      {!parado && !janela && (
        <>
          <div className="mk-editor-mapa__coluna">{ferramentas}</div>
          <div className="mk-editor-mapa__rodape" data-testid="editor-barra">
            {modo?.tipo === "ponto" && (
              <button type="button" className="tb-btn tb-btn-green mk-editor-mapa__bt" onClick={fixarPonto} data-testid="editor-fixar">
                <Check size={16} aria-hidden /> Fixar ponto
              </button>
            )}
            {modo && modo.tipo !== "ponto" && (
              <>
                <button type="button" className="tb-btn tb-btn-gray mk-editor-mapa__bt" onClick={adicionar} data-testid="editor-adicionar">
                  <Plus size={16} aria-hidden /> Adicionar
                </button>
                <button type="button" className="tb-btn tb-btn-gray mk-editor-mapa__bt" onClick={() => setPontos((v) => v.slice(0, -1))} disabled={!pontos.length}>
                  <Undo2 size={16} aria-hidden /> Desfazer
                </button>
                {modo.tipo === "medir" ? (
                  <button type="button" className="tb-btn tb-btn-green mk-editor-mapa__bt" onClick={sairDoDesenho} data-testid="editor-concluir-medida">
                    <Check size={16} aria-hidden /> Concluir
                  </button>
                ) : (
                  <button type="button" className="tb-btn tb-btn-green mk-editor-mapa__bt" onClick={() => setJanela({ tipo: /** @type {"area" | "linha"} */ (modo.tipo) })} disabled={!podeSalvar} data-testid="editor-salvar">
                    <Check size={16} aria-hidden /> Salvar
                  </button>
                )}
              </>
            )}
            {forma && forma.selecionado == null && !forma.estendendo && (
              <>
                <button type="button" className="tb-btn tb-btn-gray mk-editor-mapa__bt" onClick={() => setForma((f) => (f ? { ...f, estendendo: true, inicio: pontos.length } : f))} data-testid="editor-estender">
                  <Plus size={16} aria-hidden /> Estender
                </button>
                <button type="button" className="tb-btn tb-btn-green mk-editor-mapa__bt" onClick={concluirForma} disabled={salvando} data-testid="editor-concluir">
                  {salvando ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Check size={16} aria-hidden />} Concluir
                </button>
              </>
            )}
            {forma && forma.selecionado != null && (
              <>
                {pontos.length > minimoDaForma && (
                  <button type="button" className="tb-btn tb-btn-red mk-editor-mapa__bt" data-testid="editor-tirar-ponto"
                    onClick={() => { const i = forma.selecionado; setPontos((v) => v.filter((_, k) => k !== i)); setForma((f) => (f ? { ...f, selecionado: null } : f)); }}>
                    <Trash2 size={16} aria-hidden /> Excluir ponto
                  </button>
                )}
                <button type="button" className="tb-btn tb-btn-green mk-editor-mapa__bt" onClick={() => setForma((f) => (f ? { ...f, selecionado: null } : f))} data-testid="editor-salvar-ponto">
                  <Check size={16} aria-hidden /> Salvar ponto
                </button>
              </>
            )}
            {forma && forma.estendendo && (
              <>
                <button type="button" className="tb-btn tb-btn-gray mk-editor-mapa__bt" onClick={adicionar} data-testid="editor-adicionar">
                  <Plus size={16} aria-hidden /> Adicionar
                </button>
                <button type="button" className="tb-btn tb-btn-gray mk-editor-mapa__bt" onClick={() => setPontos((v) => (v.length > forma.inicio ? v.slice(0, -1) : v))} disabled={pontos.length <= forma.inicio}>
                  <Undo2 size={16} aria-hidden /> Desfazer
                </button>
                <button type="button" className="tb-btn tb-btn-green mk-editor-mapa__bt" onClick={() => setForma((f) => (f ? { ...f, estendendo: false } : f))}>
                  <Check size={16} aria-hidden /> Salvar
                </button>
              </>
            )}
          </div>
        </>
      )}

      {/* a janela dos dados, por cima do mapa: ✕ Descartar · título · ✓ Salvar, e o formulário de sempre */}
      {janela && createPortal(
        <div className="mk-editor-janela" role="dialog" aria-modal="true" aria-label="Dados" data-testid="editor-janela">
          <div className="mk-mhdr mk-mhdr--edit mk-editor-janela__cab">
            <button type="button" className="mk-mhdr__round" aria-label="Descartar" title="Descartar" onClick={descartarJanela}>
              <X size={20} aria-hidden />
            </button>
            <div className="mk-mhdr__center">
              <span className="mk-mhdr__title">{`${janela.item ? "Editar" : "Adicionar"} ${janela.tipo === "area" ? "área" : janela.tipo === "linha" ? "linha" : "ponto"}`}</span>
            </div>
            <button type="submit" form={idFormulario} className="mk-mhdr__round mk-mhdr__round--salvar" disabled={salvando} aria-label={salvando ? "Salvando…" : "Salvar"} title="Salvar"
              onClick={() => { adicionarOutraRef.current = false; }} data-testid="editor-janela-salvar">
              {salvando ? <Loader2 size={20} className="animate-spin" aria-hidden /> : <Check size={22} aria-hidden />}
            </button>
          </div>
          <div className="mk-editor-janela__corpo cadastro-b1 b1ref">
            <MobileSheetPortalCtx.Provider value={alvoFolha}>
              {janela.tipo === "area" && (
                <FormularioArea layout="registro" coordenadas={janela.item ? undefined : pontos} item={janela.item} pastejadaIgualTotal
                  onSalvandoChange={setSalvando} onSave={() => aoSalvarJanela(["areas"])} onCancel={descartarJanela} />
              )}
              {janela.tipo === "linha" && (
                <FormularioLinha layout="registro" coordenadas={janela.item ? undefined : pontos} item={janela.item} onSalvandoChange={setSalvando}
                  onSave={() => aoSalvarJanela(["linhas"])} onCancel={descartarJanela} />
              )}
              {janela.tipo === "ponto" && (
                <FormularioPonto layout="registro" coordenadas={pontos[0] || undefined} item={janela.item || null} tipoInicial={modo?.tipoPonto || ""} onSalvandoChange={setSalvando}
                  onSave={() => aoSalvarJanela(CHAVES_DOS_PONTOS)} onCancel={descartarJanela} />
              )}
            </MobileSheetPortalCtx.Provider>
            {!janela.item && (
              <button type="submit" form={idFormulario} className="tb-btn tb-btn-gray mk-editor-janela__outra" disabled={salvando} data-testid="editor-janela-outra"
                onClick={() => { adicionarOutraRef.current = true; }}>
                <Plus size={16} aria-hidden /> Salvar e adicionar {janela.tipo === "area" ? "outra área" : janela.tipo === "linha" ? "outra linha" : "outro ponto"}
              </button>
            )}
          </div>
          <div ref={setAlvoFolha} />
        </div>,
        document.body
      )}

      <ConfirmDialog
        open={Boolean(excluindo)}
        onOpenChange={(aberto) => { if (!aberto) setExcluindo(null); }}
        title={`Excluir "${excluindo?.item?.nome || excluindo?.item?.nome_ponto || "item"}"?`}
        description={`Tem certeza que deseja excluir ${excluindo?.tipo === "linha" ? "esta linha" : excluindo?.tipo === "ponto" ? "este ponto" : "esta área"}? Esta ação não pode ser desfeita.`}
        variant="destructive"
        onConfirm={() => { const e = excluindo; if (e) void excluir(e); }}
      />
    </div>
  );
}

/** @param {number} m */
function metros(m) {
  if (!(m > 0)) return "0 m";
  return m >= 1000 ? `${(m / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} km` : `${Math.round(m).toLocaleString("pt-BR")} m`;
}

/**
 * O que acompanha o mapa a cada quadro, sem refazer nada no mapa: a linha tracejada que liga os pontos de antes à mira
 * (o lado que está sendo desenhado) e o anel do ímã quando a mira gruda num ponto ou numa divisa.
 * @param {{ mapa: any, ancoras: Array<{ lat: number, lng: number }>, alvos: any[] | null }} p
 */
function Elastico({ mapa, ancoras, alvos }) {
  const [camera, setCamera] = useState(/** @type {any} */ (null));
  useEffect(() => {
    if (!mapa?.aoMudarCamera) return undefined;
    return mapa.aoMudarCamera((/** @type {any} */ c) => setCamera(c));
  }, [mapa]);
  if (!camera?.projetar || !(camera.largura > 0) || (!ancoras.length && !alvos)) return null;
  const mira = { x: camera.largura / 2, y: camera.altura / 2 };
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
      {preso && <circle data-testid="editor-anel-do-ima" cx={preso.x} cy={preso.y} r={v.ima.anel} fill="none" stroke={COR_DESENHO} strokeWidth={v.ima.anelBorda} opacity={v.ima.anelOpacidade} />}
    </svg>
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

/** Uma opção do "+": o nome numa etiqueta escura e o botão redondo branco com o ícone.
 * @param {{ icone: React.ReactNode, texto: string, onClick: () => void }} p */
function Opcao({ icone, texto, onClick }) {
  return (
    <button type="button" role="menuitem" className="mk-editor-mapa__opcao" onClick={onClick}>
      <span>{texto}</span>
      <i aria-hidden>{icone}</i>
    </button>
  );
}

/** A folha de baixo das escolhas: ✕, o título e os blocos (ícone em cima, nome embaixo), lado a lado.
 * @param {{ titulo: string, onFechar: () => void, children: React.ReactNode, testId?: string }} p */
function Folha({ titulo, onFechar, children, testId }) {
  return (
    <div className="mk-editor-mapa__fundo mk-editor-mapa__fundo--leve" onClick={onFechar}>
      <div className="mk-editor-mapa__folha" onClick={(e) => e.stopPropagation()} data-testid={testId} role="dialog" aria-label={titulo}>
        <div className="mk-editor-mapa__folha-cab">
          <button type="button" className="mk-mhdr__round" aria-label="Fechar" onClick={onFechar}>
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
