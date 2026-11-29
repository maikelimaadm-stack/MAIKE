import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useQueryClient } from "@tanstack/react-query";
import { X, Plus, Check, Hexagon, MapPin, Spline, Undo2, LocateFixed, Package, Flag, PenLine, FileText, Trash2, Loader2 } from "lucide-react";
import { toast } from "sonner";

import { MobileSheetPortalCtx } from "@/components/common/MobileSheet";
import ConfirmDialog from "@/components/common/ConfirmDialog";
import FormularioArea, { FORMULARIO_AREA_ID } from "./FormularioArea";
import FormularioPonto, { FORMULARIO_PONTO_ID } from "./FormularioPonto";
import FormularioLinha, { FORMULARIO_LINHA_ID } from "./FormularioLinha";
import { invalidarCachesDoMapa } from "./invalidarCachesMapa";
import { areaHectares, comprimentoMetros, perimetroMetros, validatePolygonForSave } from "@/lib/geografia/medidas.js";
import { parseVertices, stripClosingVertex, toPersistedCoords } from "@/lib/geografia/coords.js";
import { atualizarArea, excluirArea } from "@/services/mapaService";
import { getApiErrorMessage, hasApiErrorCode, API_ERROR_CODES } from "@/apis/_core/ApiError";
import { versaoVista } from "@/lib/offline/versaoVista";
import { useEmpresaSelecionadaId } from "@/hooks/useEmpresaSelecionadaId";
import "@/styles/editor-no-mapa.css";

/**
 * D-PROD-385 — o editor do mapa EM CIMA do Mapa Geral: tudo acontece no mesmo mapa (não troca de tela, de imagem, de
 * posição nem de zoom) e nada leva à tela de cadastro.
 *
 * - "+": abre para cima as opções Área · Ponto · Linha, com o mapa escurecido; Ponto abre os dois tipos.
 * - Desenho pela MIRA fixa no meio: arrasta o mapa e toca em Adicionar. Barra de baixo: Adicionar · Desfazer · Salvar;
 *   a medida aparece ao vivo. Ponto: a mira e "Fixar ponto".
 * - Salvar abre a janela dos dados por cima do mapa, com o cabeçalho dos formulários do sistema (✕ Descartar · título ·
 *   ✓ Salvar) e o formulário de sempre (as regras e o salvamento são os dele); "Salvar e adicionar outra" volta ao
 *   desenho.
 * - Tocar num pasto: Editar detalhes · Editar forma · Excluir. A forma é editada no próprio mapa (tocar num ponto e
 *   arrastar o mapa; Estender inclui pontos); excluir confirma aqui mesmo, com a conferência de sempre do sistema.
 *
 * @param {{
 *   mapa: any,
 *   onFechar: () => void,
 *   onDesenho: (d: { tipo: string, pontos: Array<{ lat: number, lng: number }>, selecionado?: number | null, tocavel?: boolean } | null) => void,
 *   areaTocada?: any,
 *   onLimparAreaTocada?: () => void,
 *   toqueNoPontoRef?: { current: null | ((i: number) => void) },
 * }} props `mapa`: o objeto do `MapaGoogleNativo` (`centro()`, `centrar()`, `aoMudarCamera()`); `toqueNoPontoRef`:
 *   onde o editor deixa o que fazer quando um ponto do desenho é tocado no mapa
 */
export default function EditorNoMapa({ mapa, onFechar, onDesenho, areaTocada = null, onLimparAreaTocada = () => {}, toqueNoPontoRef = { current: null } }) {
  const queryClient = useQueryClient();
  const empresaId = useEmpresaSelecionadaId();
  const [menu, setMenu] = useState(/** @type {null | "mais" | "pontos"} */ (null));
  const [modo, setModo] = useState(/** @type {null | { tipo: "area" | "linha" | "ponto", tipoPonto?: string }} */ (null));
  const [pontos, setPontos] = useState(/** @type {Array<{ lat: number, lng: number }>} */ ([]));
  /** a janela dos dados: de um desenho novo ou de um pasto que já existe (`item`) */
  const [janela, setJanela] = useState(/** @type {null | { tipo: "area" | "linha" | "ponto", item?: any }} */ (null));
  /** a forma de um pasto em edição no mapa */
  const [forma, setForma] = useState(/** @type {null | { area: any, selecionado: number | null, estendendo: boolean, inicio: number }} */ (null));
  const [excluindo, setExcluindo] = useState(/** @type {any} */ (null));
  const [salvando, setSalvando] = useState(false);
  const [alvoFolha, setAlvoFolha] = useState(/** @type {HTMLElement | null} */ (null));
  const adicionarOutraRef = useRef(false);

  // o rascunho vai para o mapa (linha, preenchimento e pontos; na edição da forma, os pontos recebem o toque)
  useEffect(() => {
    if (forma) onDesenho({ tipo: "area", pontos, selecionado: forma.selecionado, tocavel: !forma.estendendo && forma.selecionado == null });
    else if (modo && modo.tipo !== "ponto" && pontos.length) onDesenho({ tipo: modo.tipo, pontos });
    else onDesenho(null);
  }, [modo, forma, pontos, onDesenho]);
  useEffect(() => () => onDesenho(null), [onDesenho]);

  // tocar num ponto da forma: seleciona e leva o mapa até ele (a mira fica em cima do ponto)
  useEffect(() => {
    toqueNoPontoRef.current = (i) => {
      const p = pontos[i];
      if (!forma || forma.estendendo || !p) return;
      setForma((f) => (f ? { ...f, selecionado: i } : f));
      mapa?.centrar?.(p.lat, p.lng);
    };
    return () => {
      toqueNoPontoRef.current = null;
    };
  }, [forma, pontos, mapa, toqueNoPontoRef]);

  // ponto selecionado: cada vez que o mapa para, o ponto vai para a mira. Só depois de o mapa chegar ao ponto (ou de um
  // instante de espera): a câmera de antes de centralizar não pode puxar o ponto.
  const selecionado = forma?.selecionado ?? null;
  useEffect(() => {
    if (selecionado == null || !mapa?.aoMudarCamera) return undefined;
    const alvo = pontos[selecionado];
    let armado = false;
    const espera = setTimeout(() => {
      armado = true;
    }, 1500);
    const desligar = mapa.aoMudarCamera((/** @type {any} */ c) => {
      if (!c?.final) return;
      const centro = mapa.centro?.();
      if (!centro) return;
      if (!armado) {
        if (alvo && Math.abs(centro.lat - alvo.lat) < 3e-5 && Math.abs(centro.lng - alvo.lng) < 3e-5) armado = true;
        return;
      }
      setPontos((v) => v.map((p, i) => (i === selecionado ? { lat: centro.lat, lng: centro.lng } : p)));
    });
    return () => {
      clearTimeout(espera);
      desligar?.();
    };
    // só quando muda o ponto selecionado: os pontos mudam a cada parada do mapa
  }, [selecionado, mapa]);

  const comecar = (tipo, tipoPonto) => {
    setMenu(null);
    setPontos([]);
    setModo({ tipo, tipoPonto });
  };
  const sairDoDesenho = useCallback(() => {
    setModo(null);
    setForma(null);
    setPontos([]);
    setJanela(null);
  }, []);

  const pontoDaMira = () => {
    const c = mapa?.centro?.();
    if (!c || !Number.isFinite(c.lat) || !Number.isFinite(c.lng)) {
      toast.error("O mapa ainda está abrindo. Tente de novo.");
      return null;
    }
    return { lat: c.lat, lng: c.lng };
  };
  const adicionar = () => {
    const p = pontoDaMira();
    if (!p) return;
    const ultimo = pontos[pontos.length - 1];
    if (ultimo && Math.abs(ultimo.lat - p.lat) < 1e-7 && Math.abs(ultimo.lng - p.lng) < 1e-7) {
      toast("Arraste o mapa até o próximo ponto.");
      return;
    }
    setPontos((v) => [...v, p]);
  };
  const minimo = modo?.tipo === "linha" ? 2 : 3;
  const podeSalvar = Boolean(modo && modo.tipo !== "ponto" && pontos.length >= minimo);
  const fixarPonto = () => {
    const p = pontoDaMira();
    if (!p) return;
    setPontos([p]);
    setJanela({ tipo: "ponto" });
  };

  // ─── a forma de um pasto ───
  const editarForma = (area) => {
    const vertices = stripClosingVertex(parseVertices(area?.coordenadas?.coords)).map((p) => ({ lat: p.lat, lng: p.lng }));
    if (vertices.length < 3) {
      toast.error("Este pasto não tem um desenho para editar.");
      return;
    }
    setPontos(vertices);
    setForma({ area, selecionado: null, estendendo: false, inicio: vertices.length });
    // o pasto vai para o meio da tela: todos os pontos da divisa à vista
    mapa?.centrar?.(vertices.reduce((s, p) => s + p.lat, 0) / vertices.length, vertices.reduce((s, p) => s + p.lng, 0) / vertices.length);
  };
  const concluirForma = async () => {
    if (!forma || salvando) return;
    const confere = validatePolygonForSave(pontos);
    if (!confere.ok) {
      toast.error(confere.reason || "O desenho do pasto não fecha uma área válida.");
      return;
    }
    setSalvando(true);
    try {
      const hectares = parseFloat(areaHectares(pontos).toFixed(2));
      const pastejada = Number(forma.area.area_pastejada);
      await atualizarArea(forma.area.id, {
        ...versaoVista(forma.area),
        coordenadas: { coords: toPersistedCoords(pontos), cor: forma.area.cor || forma.area.coordenadas?.cor },
        tamanho_hectares: hectares,
        // a pastejada nunca passa da área total (a mesma regra do formulário)
        ...(Number.isFinite(pastejada) && pastejada > hectares ? { area_pastejada: hectares } : {}),
      });
      toast.success("Forma do pasto atualizada!");
      invalidarCachesDoMapa(queryClient, ["areas"]);
      window.dispatchEvent(new CustomEvent("atualizar-mapa"));
      sairDoDesenho();
    } catch (erro) {
      toast.error(getApiErrorMessage(erro, "Erro ao salvar a forma do pasto"));
    } finally {
      setSalvando(false);
    }
  };
  const excluir = async (area) => {
    try {
      await excluirArea(area.id, empresaId);
      toast.success("Área excluída!");
      invalidarCachesDoMapa(queryClient, ["areas"]);
      window.dispatchEvent(new CustomEvent("atualizar-mapa"));
    } catch (erro) {
      // o bloqueio (lote dentro, histórico) vem do sistema, com a mensagem dele
      if (hasApiErrorCode(erro, API_ERROR_CODES.MAPA_DELETE_BLOCKED)) toast.error(getApiErrorMessage(erro));
      else toast.error(getApiErrorMessage(erro, "Erro ao excluir área"));
    }
  };

  const medida = useMemo(() => {
    const tipo = forma ? "area" : modo?.tipo;
    if (!tipo || tipo === "ponto" || pontos.length < 2) return null;
    if (tipo === "area") {
      const ha = pontos.length >= 3 ? areaHectares(pontos) : 0;
      return [
        { rotulo: "Área", valor: `${ha.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ha` },
        { rotulo: "Perímetro", valor: metros(perimetroMetros(pontos)) },
      ];
    }
    return [{ rotulo: "Comprimento", valor: metros(comprimentoMetros(pontos)) }];
  }, [modo, forma, pontos]);

  const aoSalvarJanela = (chaves) => {
    invalidarCachesDoMapa(queryClient, chaves);
    window.dispatchEvent(new CustomEvent("atualizar-mapa"));
    setSalvando(false);
    if (adicionarOutraRef.current && modo) {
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
    // os dados de um pasto que já existe: fecha; de um desenho novo: volta ao desenho, que continua no mapa
    setJanela(null);
    if (modo?.tipo === "ponto") setPontos([]);
  };

  const nomeDoTipo = modo?.tipo === "linha" ? "linha" : modo?.tipo === "ponto" ? (modo.tipoPonto === "Cocho" ? "cocho ou depósito" : "ponto") : "área";
  const titulo = forma ? "Editar forma" : modo ? `Adicionar ${nomeDoTipo}` : "Editor do mapa";
  const dica = forma
    ? forma.selecionado != null
      ? "Arraste o mapa para levar o ponto ao lugar certo e toque em Salvar ponto."
      : forma.estendendo
        ? "Arraste o mapa e toque em Adicionar para incluir pontos na divisa."
        : "Toque num ponto para movê-lo. Toque em Estender para incluir pontos."
    : modo?.tipo === "ponto"
      ? "Arraste o mapa para posicionar a mira e toque em Fixar ponto."
      : modo
        ? pontos.length === 0
          ? "Arraste o mapa para posicionar a mira e toque em Adicionar para colocar um ponto."
          : pontos.length < minimo
            ? "Arraste o mapa até o próximo ponto e toque em Adicionar."
            : "Continue adicionando pontos ou toque em Salvar."
        : null;
  const comMira = Boolean(modo || (forma && (forma.estendendo || forma.selecionado != null)));
  const parado = !modo && !forma;
  const idFormulario = janela?.tipo === "area" ? FORMULARIO_AREA_ID : janela?.tipo === "linha" ? FORMULARIO_LINHA_ID : FORMULARIO_PONTO_ID;

  return (
    <div className="mk-editor-mapa" data-testid="editor-no-mapa">
      {/* cabeçalho dos formulários do sistema: ✕ à esquerda, título no meio */}
      <div className="mk-mhdr mk-mhdr--edit mk-editor-mapa__cab">
        <button type="button" className="mk-mhdr__round" aria-label={parado ? "Fechar editor" : "Descartar"} title={parado ? "Fechar editor" : "Descartar"} onClick={() => (parado ? onFechar() : sairDoDesenho())}>
          <X size={20} aria-hidden />
        </button>
        <div className="mk-mhdr__center">
          <span className="mk-mhdr__title">{titulo}</span>
        </div>
        <span className="mk-mhdr__round-gap" aria-hidden />
      </div>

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

      {/* o "+" e as opções que sobem dele, com o mapa escurecido */}
      {parado && !areaTocada && menu !== "pontos" && (
        <>
          {menu === "mais" && <div className="mk-editor-mapa__fundo" onClick={() => setMenu(null)} />}
          <div className="mk-editor-mapa__coluna mk-editor-mapa__coluna--mais">
            {menu === "mais" && (
              <div className="mk-editor-mapa__opcoes" role="menu" aria-label="O que adicionar">
                <Opcao icone={<Hexagon size={22} aria-hidden />} texto="Área" onClick={() => comecar("area")} />
                <Opcao icone={<MapPin size={22} aria-hidden />} texto="Ponto" onClick={() => setMenu("pontos")} />
                <Opcao icone={<Spline size={22} aria-hidden />} texto="Linha" onClick={() => comecar("linha")} />
              </div>
            )}
            <button type="button" className="mk-mapa-novo-ponto" aria-label={menu === "mais" ? "Fechar" : "Adicionar no mapa"} aria-expanded={menu === "mais"} data-testid="editor-mais"
              onClick={() => setMenu((m) => (m === "mais" ? null : "mais"))}>
              {menu === "mais" ? <X size={28} strokeWidth={2.6} aria-hidden /> : <Plus size={30} strokeWidth={2.6} aria-hidden />}
            </button>
          </div>
          {menu !== "mais" && <div className="mk-editor-mapa__rodape mk-editor-mapa__rodape--aviso">Toque num pasto para editar</div>}
        </>
      )}

      {/* Ponto: os dois tipos, na folha de baixo */}
      {menu === "pontos" && (
        <Folha titulo="Adicionar ponto" onFechar={() => setMenu(null)} testId="editor-tipos-de-ponto">
          <Bloco icone={<Flag size={24} aria-hidden />} texto="Ponto de referência" onClick={() => comecar("ponto")} />
          <Bloco icone={<Package size={24} aria-hidden />} texto="Cocho ou depósito" onClick={() => comecar("ponto", "Cocho")} />
        </Folha>
      )}

      {/* tocou num pasto: as ações dele, na folha de baixo */}
      {parado && areaTocada && (
        <Folha titulo={areaTocada.nome || "Pasto"} onFechar={onLimparAreaTocada} testId="editor-acoes-pasto">
          <Bloco icone={<FileText size={24} aria-hidden />} texto="Editar detalhes" onClick={() => { const a = areaTocada; onLimparAreaTocada(); setJanela({ tipo: "area", item: a }); }} />
          <Bloco icone={<PenLine size={24} aria-hidden />} texto="Editar forma" onClick={() => { const a = areaTocada; onLimparAreaTocada(); editarForma(a); }} />
          <Bloco icone={<Trash2 size={24} aria-hidden />} texto="Excluir" perigo onClick={() => { const a = areaTocada; onLimparAreaTocada(); setExcluindo(a); }} />
        </Folha>
      )}

      {/* desenhando ou editando a forma: localização à direita e a barra de baixo */}
      {!parado && !janela && (
        <>
          <div className="mk-editor-mapa__coluna">
            <button type="button" className="mk-mapa-regua" aria-label="Minha localização" title="Minha localização" onClick={() => window.dispatchEvent(new CustomEvent("maike:localizar"))}>
              <LocateFixed size={22} aria-hidden />
            </button>
          </div>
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
                <button type="button" className="tb-btn tb-btn-green mk-editor-mapa__bt" onClick={() => setJanela({ tipo: modo.tipo })} disabled={!podeSalvar} data-testid="editor-salvar">
                  <Check size={16} aria-hidden /> Salvar
                </button>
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
                {pontos.length > 3 && (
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
              <span className="mk-mhdr__title">
                {janela.item ? "Editar área" : janela.tipo === "area" ? "Adicionar área" : janela.tipo === "linha" ? "Adicionar linha" : "Adicionar ponto"}
              </span>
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
                <FormularioLinha layout="registro" coordenadas={pontos} onSalvandoChange={setSalvando} onSave={() => aoSalvarJanela(["linhas"])} onCancel={descartarJanela} />
              )}
              {janela.tipo === "ponto" && (
                <FormularioPonto layout="registro" coordenadas={pontos[0]} tipoInicial={modo?.tipoPonto || ""} onSalvandoChange={setSalvando}
                  onSave={() => aoSalvarJanela(["pontos", "pontos-suplementacao", "mapa-pontos", "mapa-pontos-supl"])} onCancel={descartarJanela} />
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
        title={`Excluir "${excluindo?.nome || "pasto"}"?`}
        description="Tem certeza que deseja excluir esta área? Esta ação não pode ser desfeita."
        variant="destructive"
        onConfirm={() => { const a = excluindo; if (a) void excluir(a); }}
      />
    </div>
  );
}

/** @param {number} m */
function metros(m) {
  if (!(m > 0)) return "0 m";
  return m >= 1000 ? `${(m / 1000).toLocaleString("pt-BR", { maximumFractionDigits: 2 })} km` : `${Math.round(m).toLocaleString("pt-BR")} m`;
}

/** A mira fixa no meio do mapa: o ponto entra onde ela está. */
function Mira() {
  return (
    <svg className="mk-editor-mapa__mira" viewBox="0 0 56 56" aria-hidden data-testid="editor-mira">
      <circle cx="28" cy="28" r="15" fill="none" stroke="#fff" strokeWidth="2.5" />
      <path d="M28 2v15M28 39v15M2 28h15M39 28h15" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" />
      <circle cx="28" cy="28" r="3" fill="#f5a01b" stroke="#fff" strokeWidth="1.5" />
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
