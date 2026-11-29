import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { X, Plus, Check, Hexagon, MapPin, Spline, Undo2, LocateFixed, ChevronRight, ChevronLeft, Package, Flag, PenLine, FileText, Trash2 } from "lucide-react";
import { toast } from "sonner";

import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { MobileSheetPortalCtx } from "@/components/common/MobileSheet";
import MapaFiltrosPainel from "./MapaFiltrosPainel";
import FormularioArea from "./FormularioArea";
import FormularioPonto from "./FormularioPonto";
import FormularioLinha from "./FormularioLinha";
import { invalidarCachesDoMapa } from "./invalidarCachesMapa";
import { areaHectares, comprimentoMetros, perimetroMetros } from "@/lib/geografia/medidas.js";
import "@/styles/editor-no-mapa.css";

/**
 * D-PROD-385 — o cadastro EM CIMA do Mapa Geral (o mesmo mapa: não troca de tela, de imagem, de posição nem de zoom).
 *
 * - O "+" abre Área · Ponto · Linha; Ponto abre duas opções (Ponto de referência · Cocho ou depósito).
 * - Desenho pela MIRA fixa no meio da tela: arrasta o mapa e toca em Adicionar (o dedo não cobre o lugar do ponto).
 *   Área e linha: Adicionar · Desfazer · Salvar, com a medida ao vivo; ponto: um botão só.
 * - Salvar abre o formulário de sempre do sistema (`FormularioArea`, `FormularioPonto`, `FormularioLinha`), com o
 *   desenho já pronto; o salvamento, as cores e os botões são os de hoje.
 * - Tocar num pasto no editor: Editar detalhes · Editar forma (o editor completo de hoje) · Excluir (no cadastro).
 *
 * O mapa (`mapa`) é o objeto que o `MapaGoogleNativo` entrega (`centro()` dá o ponto da mira).
 *
 * @param {{
 *   mapa: any,
 *   onFechar: () => void,
 *   onDesenho: (d: { tipo: string, pontos: Array<{ lat: number, lng: number }> } | null) => void,
 *   areaTocada?: any,
 *   onLimparAreaTocada?: () => void,
 *   onEditarForma?: (area: any, acao?: "excluir") => void,
 * }} props
 */
export default function EditorNoMapa({ mapa, onFechar, onDesenho, areaTocada = null, onLimparAreaTocada = () => {}, onEditarForma = () => {} }) {
  const queryClient = useQueryClient();
  /** @type {[null | "menu" | "pontos", any]} */
  const [menu, setMenu] = useState(/** @type {null | "menu" | "pontos"} */ (null));
  /** o que está sendo desenhado: área, linha ou ponto (com o tipo inicial do ponto) */
  const [modo, setModo] = useState(/** @type {null | { tipo: "area" | "linha" | "ponto", tipoPonto?: string }} */ (null));
  const [pontos, setPontos] = useState(/** @type {Array<{ lat: number, lng: number }>} */ ([]));
  const [formulario, setFormulario] = useState(/** @type {null | "area" | "linha" | "ponto"} */ (null));
  const [detalhesDe, setDetalhesDe] = useState(/** @type {any} */ (null));
  const [alvoFolha, setAlvoFolha] = useState(/** @type {HTMLElement | null} */ (null));

  // o rascunho vai para o mapa (linha, preenchimento e pontos)
  useEffect(() => {
    onDesenho(modo && modo.tipo !== "ponto" && pontos.length ? { tipo: modo.tipo, pontos } : null);
  }, [modo, pontos, onDesenho]);
  useEffect(() => () => onDesenho(null), [onDesenho]);

  const comecar = (tipo, tipoPonto) => {
    setMenu(null);
    setPontos([]);
    setModo({ tipo, tipoPonto });
  };
  const cancelarDesenho = useCallback(() => {
    setModo(null);
    setPontos([]);
    setFormulario(null);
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
  const desfazer = () => setPontos((v) => v.slice(0, -1));
  const minimo = modo?.tipo === "area" ? 3 : 2;
  const podeSalvar = modo && modo.tipo !== "ponto" && pontos.length >= minimo;
  const salvarDesenho = () => {
    if (!podeSalvar || !modo) return;
    setFormulario(modo.tipo);
  };
  const colocarPonto = () => {
    const p = pontoDaMira();
    if (!p) return;
    setPontos([p]);
    setFormulario("ponto");
  };

  const medida = useMemo(() => {
    if (!modo || modo.tipo === "ponto" || pontos.length < 2) return null;
    if (modo.tipo === "area") {
      const ha = pontos.length >= 3 ? areaHectares(pontos) : 0;
      return [
        { rotulo: "Área", valor: `${ha.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ha` },
        { rotulo: "Perímetro", valor: metros(perimetroMetros(pontos)) },
      ];
    }
    return [{ rotulo: "Comprimento", valor: metros(comprimentoMetros(pontos)) }];
  }, [modo, pontos]);

  const aoSalvar = (chaves) => {
    invalidarCachesDoMapa(queryClient, chaves);
    window.dispatchEvent(new CustomEvent("atualizar-mapa"));
    setFormulario(null);
    setDetalhesDe(null);
    cancelarDesenho();
  };

  const titulo = detalhesDe
    ? "Editar pasto"
    : modo?.tipo === "area" ? "Nova área" : modo?.tipo === "linha" ? "Nova linha" : modo?.tipo === "ponto" ? (modo.tipoPonto === "Cocho" ? "Novo cocho ou depósito" : "Novo ponto") : "Editor do mapa";

  const dica = modo?.tipo === "ponto"
    ? "Arraste o mapa até o lugar do ponto"
    : modo
      ? pontos.length === 0 ? "Arraste o mapa até o primeiro canto e toque em Adicionar" : pontos.length < minimo ? "Arraste o mapa até o próximo ponto e toque em Adicionar" : "Continue adicionando ou toque em Salvar"
      : null;

  return (
    <div className="mk-editor-mapa" data-testid="editor-no-mapa">
      <div className="mk-editor-mapa__cab">
        <button type="button" className="mk-mhdr__round mk-editor-mapa__redondo" aria-label={modo ? "Cancelar desenho" : "Fechar editor"} onClick={() => (modo ? cancelarDesenho() : onFechar())}>
          <X size={20} aria-hidden />
        </button>
        <b>{titulo}</b>
        <span style={{ width: 40 }} />
      </div>

      {dica && !formulario && <div className="mk-editor-mapa__dica" role="status">{dica}</div>}
      {medida && !formulario && (
        <div className="mk-editor-mapa__medida" data-testid="editor-medida">
          {medida.map((m) => (
            <div key={m.rotulo}>
              <span>{m.rotulo}</span>
              <b>{m.valor}</b>
            </div>
          ))}
        </div>
      )}

      {modo && !formulario && <Mira />}

      {/* sem desenho: o "+" e a dica de tocar num pasto */}
      {!modo && !menu && !areaTocada && (
        <>
          <div className="mk-editor-mapa__coluna">
            <button type="button" className="mk-mapa-novo-ponto" aria-label="Adicionar no mapa" data-testid="editor-mais" onClick={() => setMenu("menu")}>
              <Plus size={30} strokeWidth={2.6} aria-hidden />
            </button>
          </div>
          <div className="mk-editor-mapa__rodape mk-editor-mapa__rodape--aviso">Toque num pasto para editar</div>
        </>
      )}

      {/* o "+" abre a listagem no mesmo painel dos Filtros do mapa */}
      <MapaFiltrosPainel open={menu != null} onOpenChange={(aberto) => { if (!aberto) setMenu(null); }} side="right"
        titulo={menu === "pontos" ? "Novo ponto" : "Adicionar no mapa"} fecharLabel="Fechar">
        <div className="mk-map-filters mk-map-filters--clean" data-testid="editor-menu">
          <div className="mk-map-filter-section">
            <div className="mk-map-filter-heading">
              <span>{menu === "pontos" ? "Que ponto?" : "O que adicionar"}</span>
            </div>
            <div className="mk-map-layer-list" role="menu" aria-label="O que adicionar">
              {menu === "pontos" ? (
                <>
                  <Linha icone={<Flag size={20} aria-hidden />} texto="Ponto de referência" sub="Bebedouro, porteira, sede" onClick={() => comecar("ponto")} />
                  <Linha icone={<Package size={20} aria-hidden />} texto="Cocho ou depósito" sub="Suplementação" onClick={() => comecar("ponto", "Cocho")} />
                  <Linha icone={<ChevronLeft size={20} aria-hidden />} texto="Voltar" onClick={() => setMenu("menu")} />
                </>
              ) : (
                <>
                  <Linha icone={<Hexagon size={20} aria-hidden />} texto="Área" sub="Pasto, curral, reserva" onClick={() => comecar("area")} />
                  <Linha icone={<MapPin size={20} aria-hidden />} texto="Ponto" sub="Referência, cocho, depósito" onClick={() => setMenu("pontos")} />
                  <Linha icone={<Spline size={20} aria-hidden />} texto="Linha" sub="Cerca, estrada, rio" onClick={() => comecar("linha")} />
                </>
              )}
            </div>
          </div>
        </div>
      </MapaFiltrosPainel>

      {/* desenhando: localização à direita e a barra de baixo (some com o formulário aberto) */}
      {modo && !formulario && (
        <>
          <div className="mk-editor-mapa__coluna">
            <button type="button" className="mk-mapa-regua" aria-label="Minha localização" onClick={() => window.dispatchEvent(new CustomEvent("maike:localizar"))}>
              <LocateFixed size={22} aria-hidden />
            </button>
          </div>
          <div className="mk-editor-mapa__rodape" data-testid="editor-barra">
            {modo.tipo === "ponto" ? (
              <>
                <button type="button" className="tb-btn tb-btn-gray mk-editor-mapa__bt" onClick={cancelarDesenho}>
                  <X size={16} aria-hidden /> Cancelar
                </button>
                <button type="button" className="tb-btn tb-btn-green mk-editor-mapa__bt" onClick={colocarPonto}>
                  <Check size={16} aria-hidden /> Colocar aqui
                </button>
              </>
            ) : (
              <>
                <button type="button" className="tb-btn tb-btn-gray mk-editor-mapa__bt" onClick={adicionar} data-testid="editor-adicionar">
                  <Plus size={16} aria-hidden /> Adicionar
                </button>
                <button type="button" className="tb-btn tb-btn-gray mk-editor-mapa__bt" onClick={desfazer} disabled={!pontos.length}>
                  <Undo2 size={16} aria-hidden /> Desfazer
                </button>
                <button type="button" className="tb-btn tb-btn-green mk-editor-mapa__bt" onClick={salvarDesenho} disabled={!podeSalvar} data-testid="editor-salvar">
                  <Check size={16} aria-hidden /> Salvar
                </button>
              </>
            )}
          </div>
        </>
      )}

      {/* tocou num pasto: as ações dele, na mesma listagem do painel */}
      <MapaFiltrosPainel open={!modo && Boolean(areaTocada)} onOpenChange={(aberto) => { if (!aberto) onLimparAreaTocada(); }} side="right"
        titulo={areaTocada?.nome || "Pasto"} fecharLabel="Fechar">
        <div className="mk-map-filters mk-map-filters--clean" data-testid="editor-acoes-pasto">
          <div className="mk-map-filter-section">
            <div className="mk-map-filter-heading">
              <span>
                {Number(areaTocada?.tamanho_hectares) > 0
                  ? `${Number(areaTocada.tamanho_hectares).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ha`
                  : "Pasto"}
              </span>
            </div>
            <div className="mk-map-layer-list">
              <Linha icone={<PenLine size={20} aria-hidden />} texto="Editar forma" sub="Os pontos da divisa" onClick={() => { const a = areaTocada; onLimparAreaTocada(); onEditarForma(a); }} />
              <Linha icone={<FileText size={20} aria-hidden />} texto="Editar detalhes" sub="Nome, uso e cor" onClick={() => { setDetalhesDe(areaTocada); onLimparAreaTocada(); setFormulario("area"); }} />
              <Linha icone={<Trash2 size={20} aria-hidden />} texto="Excluir" sub="Confere lotes e histórico" onClick={() => { const a = areaTocada; onLimparAreaTocada(); onEditarForma(a, "excluir"); }} perigo />
            </div>
          </div>
        </div>
      </MapaFiltrosPainel>

      {/* os formulários de sempre, com o desenho pronto */}
      <Sheet open={formulario != null} onOpenChange={(aberto) => { if (!aberto) { setFormulario(null); setDetalhesDe(null); } }}>
        <SheetContent side="right" className="mk-form-mapa-host w-[320px] sm:w-[400px] overflow-y-auto">
          <SheetHeader className="">
            <SheetTitle>
              {formulario === "area" ? (detalhesDe ? "Editar Área" : "Cadastrar Área") : formulario === "linha" ? "Cadastrar Linha" : "Cadastrar Ponto"}
            </SheetTitle>
          </SheetHeader>
          <div ref={setAlvoFolha} />
          <MobileSheetPortalCtx.Provider value={alvoFolha}>
            {formulario === "area" && (
              <FormularioArea
                coordenadas={detalhesDe ? undefined : pontos}
                item={detalhesDe}
                onSave={() => aoSalvar(["areas"])}
                onCancel={() => { setFormulario(null); setDetalhesDe(null); }}
              />
            )}
            {formulario === "linha" && (
              <FormularioLinha coordenadas={pontos} onSave={() => aoSalvar(["linhas"])} onCancel={() => setFormulario(null)} />
            )}
            {formulario === "ponto" && (
              <FormularioPonto
                coordenadas={pontos[0]}
                tipoInicial={modo?.tipoPonto || ""}
                onSave={() => aoSalvar(["pontos", "pontos-suplementacao", "mapa-pontos", "mapa-pontos-supl"])}
                onCancel={() => setFormulario(null)}
              />
            )}
          </MobileSheetPortalCtx.Provider>
        </SheetContent>
      </Sheet>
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

/** Uma linha da listagem do painel (o mesmo `mk-map-layer-row` dos Filtros), com ícone, texto, explicação e a seta.
 * @param {{ icone: React.ReactNode, texto: string, sub?: string, onClick: () => void, perigo?: boolean }} p */
function Linha({ icone, texto, sub = "", onClick, perigo = false }) {
  return (
    <button type="button" role="menuitem" className={`mk-map-layer-row mk-editor-mapa__linha${perigo ? " is-perigo" : ""}`} onClick={onClick}>
      <i aria-hidden>{icone}</i>
      <span className="mk-map-layer-row__txt">
        {texto}
        {sub ? <small>{sub}</small> : null}
      </span>
      <ChevronRight size={18} aria-hidden />
    </button>
  );
}
