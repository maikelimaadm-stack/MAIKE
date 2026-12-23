import React from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { movimentoBase1Ligado } from "@/components/cadastro/base1/movimentoBase1";
import { useVoltar } from "@/lib/app/botaoVoltar";
import { campoEmFoco, escolherDetente, useAbrirGrandeAoFocar } from "@/components/common/folhaDetentes";
import { CONSULTA_DO_CELULAR } from "@/lib/base1/modeloMobile";
import { t } from "@/lib/i18n";
import { usePermissaoExplicita } from "@/components/common/PermissaoExplicita";

/** Altura média ao abrir (cartão flutuante); a grande vai até perto do topo. */
const FRACAO_MEDIA = 0.62;
const FOLGA_TOPO = 10;

/**
 * D-PROD-571 — as folhas abertas, da mais antiga à de cima. O Esc fecha só a de cima (antes cada folha aberta
 * ouvia o Esc na janela e um Esc fechava todas).
 * @type {object[]}
 */
const pilhaDeFolhas = [];

/** Alvos que nunca começam o arraste da folha (digitar, rolar horizontal…). */
const NAO_ARRASTA = "input, textarea, select, [contenteditable='true'], [data-no-sheet-drag]";

/** Mede uma altura CSS exatamente como a folha a calcula (dvh, área segura). */
const medirAltura = (expr) => {
  if (typeof document === "undefined") return 0;
  const sonda = document.createElement("div");
  sonda.style.cssText = `position:fixed;top:0;left:0;width:1px;visibility:hidden;pointer-events:none;height:${expr}`;
  document.body.appendChild(sonda);
  const h = sonda.getBoundingClientRect().height;
  sonda.remove();
  return h;
};
/** Mesmas contas do CSS (`.mk-sheet.is-large` e `.mk-sheet`) — sem salto ao trocar a altura no fim. */
const alturaGrande = () => medirAltura(`calc(100 * var(--mk-dvh, 1dvh) - ${FOLGA_TOPO}px - env(safe-area-inset-top, 0px))`) || window.innerHeight - FOLGA_TOPO;
const alturaMedia = () =>
  medirAltura("calc(62 * var(--mk-dvh, 1dvh) + 8px + env(safe-area-inset-bottom, 0px))") || window.innerHeight * FRACAO_MEDIA;

/**
 * Onde a folha é montada. Padrão: `document.body`. Dentro de um diálogo do
 * Radix (ex.: lançamentos de lote, D-PROD-116) a folha precisa nascer DENTRO
 * do diálogo, senão o diálogo bloqueia toque e foco fora dele.
 * @type {React.Context<HTMLElement | null>}
 */
export const MobileSheetPortalCtx = React.createContext(/** @type {HTMLElement | null} */ (null));

/**
 * Folha que abre de baixo no celular (padrão único das aberturas do app),
 * no comportamento das folhas do iOS / app do Claude (D-PROD-95):
 *
 * - **Média** (62%): cartão flutuante, com margem e os quatro cantos redondos.
 * - **Grande**: vai até perto do topo e encosta nas bordas da tela.
 * - A largura nunca muda: o "flutuante" é um recorte (clip-path), que anima
 *   sem redesenhar o conteúdo (D-PROD-102 — fim da piscada ao descer).
 * - Arrasta-se pela alça, pelo cabeçalho ou pela própria lista quando ela está
 *   no topo — não é preciso mirar na alça. Para cima expande; para baixo
 *   reduz e, já na média, fecha. Tocar na alça alterna.
 * - Fundo escuro; tocar fora ou Esc fecha.
 *
 * @param {{
 *   open: boolean,
 *   onClose: () => void,
 *   label: string,
 *   title?: React.ReactNode,
 *   aside?: React.ReactNode,
 *   headerAction?: React.ReactNode,
 *   headerStart?: React.ReactNode,
 *   children: React.ReactNode,
 *   footer?: React.ReactNode,
 *   className?: string,
 *   role?: string,
 *   initialLarge?: boolean,
 *   permissaoExplicita?: boolean,
 *   concluir?: boolean,
 * }} props
 */
export default function MobileSheet({
  open,
  onClose,
  label,
  title = null,
  aside = null,
  headerAction = null,
  headerStart = null,
  children,
  footer = null,
  className,
  role = "dialog",
  initialLarge = false,
  concluir = false,
  permissaoExplicita = false,
}) {
  const marcaHerdada = usePermissaoExplicita();
  const marcaDaPermissao = permissaoExplicita ? { "data-permissao-explicita": "" } : marcaHerdada;
  const alvoPortal = React.useContext(MobileSheetPortalCtx);
  const [grande, setGrande] = React.useState(initialLarge);
  const [saindo, setSaindo] = React.useState(false);
  const sheetRef = React.useRef(/** @type {HTMLDivElement | null} */ (null));
  const bodyRef = React.useRef(/** @type {HTMLDivElement | null} */ (null));
  const fecharRef = React.useRef(onClose);
  fecharRef.current = onClose;
  const grandeRef = React.useRef(grande);
  grandeRef.current = grande;
  /** D-PROD-571 — o relógio da saída animada (200 ms). Cancelado ao fechar por fora, ao reabrir e ao desmontar. */
  const saidaRef = React.useRef(/** @type {ReturnType<typeof setTimeout> | null} */ (null));
  const cancelarSaida = React.useCallback(() => {
    if (saidaRef.current !== null) {
      clearTimeout(saidaRef.current);
      saidaRef.current = null;
    }
  }, []);

  const fecharAnimado = React.useCallback(() => {
    const folha = sheetRef.current;
    // Com tela Base1 aberta, a saída é a do design (D-PROD-165): a folha sai na hora e a cópia deixada
    // pelo movimento desce (`mk-folha-sai`), partindo de onde o dedo largou.
    if (!folha || !window.matchMedia?.(CONSULTA_DO_CELULAR).matches || movimentoBase1Ligado()) {
      cancelarSaida();
      fecharRef.current?.();
      return;
    }
    // Já saindo (dois toques no ✕, ✕ e fundo): uma saída só.
    if (saidaRef.current !== null) return;
    setSaindo(true);
    saidaRef.current = setTimeout(() => {
      saidaRef.current = null;
      fecharRef.current?.();
    }, 200);
  }, [cancelarSaida]);

  // Desmontou com a saída correndo: o relógio não fecha mais nada.
  React.useEffect(() => cancelarSaida, [cancelarSaida]);

  // Celular: campo focado dentro da folha abre em "grande" (o teclado cobriria a média).
  useAbrirGrandeAoFocar(sheetRef, open, setGrande);

  // D-PROD-427: o voltar do Android fecha esta folha (quando ela é a de cima), com a mesma saída do ✕.
  useVoltar(fecharAnimado, { ativo: open, camada: sheetRef });

  React.useEffect(() => {
    // Fechou (ou reabriu): a saída de uma abertura anterior não fecha esta.
    cancelarSaida();
    if (!open) {
      setGrande(initialLarge);
      setSaindo(false);
      return undefined;
    }
    setSaindo(false);
    const esta = {};
    pilhaDeFolhas.push(esta);
    const onKey = (event) => {
      // D-PROD-571: o Esc fecha só a folha de cima.
      if (event.key === "Escape" && pilhaDeFolhas[pilhaDeFolhas.length - 1] === esta) fecharRef.current?.();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      const i = pilhaDeFolhas.indexOf(esta);
      if (i >= 0) pilhaDeFolhas.splice(i, 1);
    };
  }, [open, initialLarge, cancelarSaida]);

  // Arraste por toque/caneta/mouse em qualquer ponto da folha (D-PROD-96):
  // durante o arraste só `transform` muda (sem recalcular layout a cada
  // movimento). No início a folha média ganha a altura da grande, deslocada
  // para baixo pelo que falta — visualmente igual; no fim anima até o destino
  // e só então troca a altura.
  React.useEffect(() => {
    const folha = sheetRef.current;
    if (!open || !folha) return undefined;
    const celular = () => window.matchMedia?.(CONSULTA_DO_CELULAR).matches;
    const CURVA = "transform 0.34s cubic-bezier(0.32, 0.72, 0, 1)";

    /** @type {null | { y0: number, x0: number, h0: number, max: number, base: number, desloc: number, decidido: boolean, arrastando: boolean, ultimoY: number, ultimoT: number, vel: number, noCorpo: boolean, quadro: number }} */
    let g = null;
    // D-PROD-571 — relógios e ouvintes deste arraste: tudo sai quando a folha fecha ou desmonta, para nada de uma
    // abertura antiga mexer (ou fechar) a próxima.
    /** @type {Set<ReturnType<typeof setTimeout>>} */
    const relogios = new Set();
    /** @type {Set<() => void>} */
    const desligar = new Set();
    const depoisDe = (ms, fn) => {
      const id = setTimeout(() => {
        relogios.delete(id);
        fn();
      }, ms);
      relogios.add(id);
    };

    const pintar = () => {
      if (!g) return;
      g.quadro = 0;
      const d = g.desloc < 0 ? g.desloc * 0.18 : g.desloc;
      folha.style.transform = `translate3d(0, ${d}px, 0)`;
    };

    const iniciar = (x, y, alvo) => {
      if (!celular()) return;
      if (alvo instanceof Element && alvo.closest(NAO_ARRASTA)) return;
      if (campoEmFoco(folha)) return; // teclado aberto: o gesto não arrasta a folha
      g = {
        y0: y,
        x0: x,
        h0: 0,
        max: 0,
        base: 0,
        desloc: 0,
        decidido: false,
        arrastando: false,
        ultimoY: y,
        ultimoT: performance.now(),
        vel: 0,
        noCorpo: Boolean(alvo instanceof Element && bodyRef.current?.contains(alvo)),
        quadro: 0,
      };
    };

    const mover = (x, y, ev) => {
      if (!g) return;
      const dy = y - g.y0;
      const dx = x - g.x0;
      if (!g.decidido) {
        // iOS: se o primeiro touchmove não for cancelado a lista começa a rolar
        // e o arraste da folha engasga. Cancela já no primeiro milímetro quando
        // o gesto só pode ser da folha (cabeçalho/alça, lista no topo puxando
        // para baixo, média puxando para cima).
        if (ev?.cancelable && Math.abs(dy) >= Math.abs(dx)) {
          const corpo = bodyRef.current;
          const daFolha = !g.noCorpo || (dy > 0 && (!corpo || corpo.scrollTop <= 0)) || (dy < 0 && !grandeRef.current);
          if (daFolha) ev.preventDefault();
        }
        if (Math.abs(dy) < 7 && Math.abs(dx) < 7) return;
        g.decidido = true;
        if (Math.abs(dx) > Math.abs(dy)) {
          g = null;
          return;
        }
        const corpo = bodyRef.current;
        const noTopo = !corpo || corpo.scrollTop <= 0;
        // Na lista: puxar para baixo só com a lista no topo; para cima só expande a média.
        g.arrastando = !g.noCorpo || (dy > 0 && noTopo) || (dy < 0 && !grandeRef.current);
        if (!g.arrastando) {
          g = null;
          return;
        }
        g.h0 = folha.getBoundingClientRect().height;
        g.max = alturaGrande();
        folha.classList.add("is-dragging");
        folha.style.transition = "none";
        // Altura fixa na da grande durante todo o arraste (a média fica deslocada
        // para baixo: mesma aparência). Assim só `transform` muda até soltar.
        folha.style.height = `${g.max}px`;
        folha.style.maxHeight = "none";
        g.base = grandeRef.current ? 0 : g.max - g.h0;
      }
      if (ev?.cancelable) ev.preventDefault();
      const agora = performance.now();
      g.vel = (y - g.ultimoY) / Math.max(1, agora - g.ultimoT);
      g.ultimoY = y;
      g.ultimoT = agora;
      g.desloc = g.base + dy;
      if (!g.quadro) g.quadro = requestAnimationFrame(pintar);
    };

    /** Anima até `alvo` px e chama `depois` ao terminar. O recorte (cartão
     *  flutuante ↔ borda a borda) anima junto e não mexe no layout (D-PROD-102). */
    const animarAte = (alvo, depois) => {
      folha.classList.remove("is-dragging");
      folha.style.transition = t("common.clipPath034sCubicBezier0", "{{CURVA}}, clip-path 0.34s cubic-bezier(0.32, 0.72, 0, 1)", { CURVA });
      folha.style.transform = `translate3d(0, ${alvo}px, 0)`;
      let feito = false;
      const tirar = () => {
        folha.removeEventListener("transitionend", fim);
        desligar.delete(tirar);
      };
      const fim = () => {
        if (feito) return;
        feito = true;
        tirar();
        depois();
      };
      folha.addEventListener("transitionend", fim);
      desligar.add(tirar);
      depoisDe(380, fim);
    };

    const limpar = () => {
      // Altura volta para a da classe e o deslocamento zera no mesmo quadro:
      // a borda de cima não se mexe. A leitura de layout ABAIXO aplica isso
      // SEM transição antes de religá-la. Antes a transição era religada num
      // requestAnimationFrame e o Safari juntava as duas mudanças: o
      // deslocamento "voltava" animado — a folha descia ~500 px num quadro e
      // subia de novo (a "travinha" do vídeo do proprietário, D-PROD-103).
      folha.style.transition = "none";
      folha.style.height = "";
      folha.style.maxHeight = "";
      folha.style.transform = "";
      void folha.getBoundingClientRect();
      folha.style.transition = "";
    };

    const soltar = () => {
      if (!g) return;
      const estado = g;
      g = null;
      if (estado.quadro) cancelAnimationFrame(estado.quadro);
      if (!estado.arrastando) return;
      // Evita que o clique que encerra o arraste escolha uma opção.
      const engolir = (e) => {
        e.stopPropagation();
        e.preventDefault();
      };
      folha.addEventListener("click", engolir, { capture: true, once: true });
      const semEngolir = () => {
        folha.removeEventListener("click", engolir, { capture: true });
        desligar.delete(semEngolir);
      };
      desligar.add(semEngolir);
      depoisDe(350, semEngolir);

      const media = alturaMedia();
      const visivel = estado.max - Math.max(0, estado.desloc);
      const destino = escolherDetente({ visivel, media, max: estado.max, velocidade: estado.vel, grande: grandeRef.current });
      if (destino === "grande") {
        // Troca a classe já: margens e cantos animam junto com o deslizamento.
        setGrande(true);
        animarAte(0, limpar);
      } else if (destino === "media") {
        setGrande(false);
        animarAte(estado.max - media, limpar);
      } else {
        animarAte(estado.max + 40, () => fecharRef.current?.());
      }
    };

    const onTouchStart = (e) => iniciar(e.touches[0].clientX, e.touches[0].clientY, e.target);
    const onTouchMove = (e) => mover(e.touches[0].clientX, e.touches[0].clientY, e);
    const onTouchEnd = () => soltar();
    const onPointerDown = (e) => {
      if (e.pointerType === "touch" || e.button !== 0) return;
      iniciar(e.clientX, e.clientY, e.target);
      const pm = (ev) => mover(ev.clientX, ev.clientY, ev);
      const tirar = () => {
        window.removeEventListener("pointermove", pm);
        window.removeEventListener("pointerup", pu);
        desligar.delete(tirar);
      };
      const pu = () => {
        tirar();
        soltar();
      };
      window.addEventListener("pointermove", pm);
      window.addEventListener("pointerup", pu);
      desligar.add(tirar);
    };

    folha.addEventListener("touchstart", onTouchStart, { passive: true });
    folha.addEventListener("touchmove", onTouchMove, { passive: false });
    folha.addEventListener("touchend", onTouchEnd);
    folha.addEventListener("touchcancel", onTouchEnd);
    folha.addEventListener("pointerdown", onPointerDown);
    return () => {
      folha.removeEventListener("touchstart", onTouchStart);
      folha.removeEventListener("touchmove", onTouchMove);
      folha.removeEventListener("touchend", onTouchEnd);
      folha.removeEventListener("touchcancel", onTouchEnd);
      folha.removeEventListener("pointerdown", onPointerDown);
      if (g?.quadro) cancelAnimationFrame(g.quadro);
      g = null;
      for (const id of relogios) clearTimeout(id);
      relogios.clear();
      for (const tirar of [...desligar]) tirar();
    };
  }, [open, fecharAnimado]);

  if (!open || typeof document === "undefined") return null;

  return createPortal(
    <div {...marcaDaPermissao} className={cn("mk-sheet-root", saindo && "is-leaving")}>
      <div className="mk-sheet-scrim" onClick={() => fecharAnimado()} aria-hidden />
      <div
        ref={sheetRef}
        role={role}
        aria-modal="true"
        aria-label={label}
        data-detent={grande ? "large" : "medium"}
        className={cn("mk-sheet", grande ? "is-large" : "is-medium", className)}
      >
        <div
          className="mk-sheet__handle"
          role="button"
          tabIndex={0}
          aria-label={grande ? t("common.reduzirPainel", "Reduzir painel") : t("common.expandirPainel", "Expandir painel")}
          onClick={() => setGrande((v) => !v)}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              setGrande((v) => !v);
            }
          }}
        >
          <span aria-hidden />
        </div>
        {/* Cabeçalho das folhas: ✕ redondo à esquerda, título ao centro, ação à direita. Com `headerStart`
            (D-PROD-495: o "Limpar" dos filtros) o que vem à esquerda é ele; a folha fecha pelo ✓, arrastando ou
            tocando fora. */}
        {concluir ? (
          // D-PROD-521 — o modelo único das folhas de menu do celular: o título à esquerda e o "Concluído" em
          // cápsula à direita, que fecha a folha (igual no app do iPhone, no Android e no site no celular).
          <div className="mk-sheet__head mk-sheet__head--concluir">
            <span className="mk-sheet__title">{title || label}</span>
            <button type="button" className="mk-sheet__concluido" onClick={() => fecharAnimado()} data-testid="folha-concluido">
              {t("common.concluido", "Concluído")}
            </button>
          </div>
        ) : (
        <div className={cn("mk-sheet__head", headerStart && "mk-sheet__head--inicio")}>
          {headerStart ? (
            <span className="mk-sheet__start">{headerStart}</span>
          ) : (
            <button type="button" className="mk-sheet__close" onClick={() => fecharAnimado()} aria-label={t("common.fechar", "Fechar")} title={t("common.fechar", "Fechar")}>
              <X size={20} aria-hidden />
            </button>
          )}
          <span className="mk-sheet__title">{title || label}</span>
          {headerAction ? <span className="mk-sheet__action">{headerAction}</span> : <span className="mk-sheet__close-gap" aria-hidden />}
        </div>
        )}
        {aside ? <div className="mk-sheet__aside">{aside}</div> : null}
        <div className="mk-sheet__body" ref={bodyRef}>
          {children}
        </div>
        {footer ? <div className="mk-sheet__footer">{footer}</div> : null}
      </div>
    </div>,
    alvoPortal ?? document.body,
  );
}

/** Acompanha uma media query (atualiza ao girar/redimensionar). */
export function useMediaQuery(consulta) {
  const ler = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia(consulta).matches;
  const [casa, setCasa] = React.useState(ler);
  React.useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return undefined;
    const mq = window.matchMedia(consulta);
    const onChange = () => setCasa(mq.matches);
    onChange();
    mq.addEventListener?.("change", onChange);
    return () => mq.removeEventListener?.("change", onChange);
  }, [consulta]);
  return casa;
}

/** `true` abaixo de 640px (breakpoint `639px` do Base1). */
export function useCelular() {
  return useMediaQuery(CONSULTA_DO_CELULAR);
}
