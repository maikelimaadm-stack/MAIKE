import React from "react";
import { Check } from "lucide-react";
import { cn } from "@/lib/utils";
import { B1Popover } from "@/components/cadastro/base1/Base1Ui";
import { focoFicaOndeEsta } from "@/components/cadastro/base1/janelaUnica";
import { abrirMenuDoSistema, menuDoSistemaLigado } from "@/lib/nativo/menuDoSistema";

/**
 * D-PROD-535 — lista curta (sem pesquisa) no celular: o pop-up preso ao campo, como o menu de escolha do sistema.
 *
 * No app do iPhone com o pop-up do sistema (`menuDoSistema`, D-PROD-505) é ele que abre, preso ao próprio campo e com
 * a marca na opção atual. No site, no Android, num app sem o pop-up ou se o sistema não abrir (`null`), abre o pop-up
 * da página com o mesmo desenho do menu "⋯" das colunas (`B1Popover` + `.mg-b1-menuitem`): preso ao campo, sobe se não
 * couber embaixo, fecha ao tocar fora ou com Esc, o ✓ à esquerda da opção marcada (como no sistema), foco nela e ↑ ↓ Home End entre as opções.
 *
 * Uso: `const naPagina = useMenuPresoAoCampo({...})` e, com `naPagina`, `<MenuPresoAoCampo aberto ... />`.
 *
 * @typedef {{ id: string, rotulo: string, desativada?: boolean }} OpcaoDoMenuPreso
 */

/**
 * Abre o pop-up do sistema quando há; devolve `true` quando a página deve desenhar o dela.
 * @param {{
 *   aberto: boolean,
 *   ancora: () => Element | null,
 *   opcoes: OpcaoDoMenuPreso[],
 *   marcado?: string | null,
 *   titulo?: string,
 *   aoEscolher: (id: string) => void,
 *   aoFechar: () => void,
 * }} p
 * @returns {boolean}
 */
export function useMenuPresoAoCampo(p) {
  const ref = React.useRef(p);
  ref.current = p;
  const [naPagina, setNaPagina] = React.useState(false);
  const aberto = Boolean(p.aberto);

  React.useEffect(() => {
    if (!aberto) {
      setNaPagina(false);
      return undefined;
    }
    if (!menuDoSistemaLigado()) return undefined;
    let vivo = true;
    // D-PROD-571: fechou por fora ou saiu da tela com o pop-up do sistema aberto → ele fecha também.
    const desistencia = new AbortController();
    const agora = ref.current;
    abrirMenuDoSistema(/** @type {HTMLElement | null} */ (agora.ancora()), {
      titulo: agora.titulo || "",
      opcoes: agora.opcoes
        .filter((o) => !o.desativada)
        .map((o) => ({ id: o.id, titulo: o.rotulo, ...(o.id === agora.marcado ? { marcado: true } : {}) })),
    }, { sinal: desistencia.signal }).then((r) => {
      if (!vivo) return;
      if (r === null) {
        setNaPagina(true);
        return;
      }
      if ("id" in r) ref.current.aoEscolher(r.id);
      ref.current.aoFechar();
    });
    return () => {
      vivo = false;
      desistencia.abort();
    };
  }, [aberto]);

  return aberto && (naPagina || !menuDoSistemaLigado());
}

/**
 * O pop-up da página preso ao campo.
 * @param {{
 *   aberto: boolean,
 *   aoFechar: () => void,
 *   ancora: () => Element | null,
 *   voltarFoco?: () => HTMLElement | null,
 *   rotulo: string,
 *   opcoes: OpcaoDoMenuPreso[],
 *   marcado?: string | null,
 *   aoEscolher: (id: string) => void,
 *   className?: string,
 *   testId?: string,
 * }} props
 */
export default function MenuPresoAoCampo({ aberto, aoFechar, ancora, voltarFoco = undefined, rotulo, opcoes, marcado = null, aoEscolher, className = undefined, testId = undefined }) {
  const ancoraRef = React.useRef(/** @type {Element | null} */ (null));
  const menuRef = React.useRef(/** @type {HTMLDivElement | null} */ (null));
  if (aberto) ancoraRef.current = ancora();
  if (!aberto) return null;

  const itens = () => /** @type {HTMLElement[]} */ (Array.from(menuRef.current?.querySelectorAll("[role='menuitemradio']:not(:disabled)") ?? []));

  /** @param {React.KeyboardEvent<HTMLDivElement>} e */
  const andar = (e) => {
    // O Esc fecha só o pop-up (o Radix já o fechou): não chega à folha ou ao diálogo de baixo.
    if (e.key === "Escape") {
      e.stopPropagation();
      return;
    }
    const lista = itens();
    if (!lista.length || !["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
    e.preventDefault();
    const i = lista.indexOf(/** @type {HTMLElement} */ (document.activeElement));
    const prox =
      e.key === "Home" ? 0 : e.key === "End" ? lista.length - 1 : e.key === "ArrowDown" ? (i + 1) % lista.length : (i - 1 + lista.length) % lista.length;
    lista[prox]?.focus();
  };

  return (
    <B1Popover
      open
      onOpenChange={(o) => {
        if (!o) aoFechar();
      }}
      ancoraRef={ancoraRef}
      align="start"
      className={cn("mk-menu-preso z-[10000] w-auto min-w-[12rem] p-1", className)}
      onOpenAutoFocus={(e) => {
        e.preventDefault();
        const lista = itens();
        (lista.find((el) => el.getAttribute("aria-checked") === "true") ?? lista[0])?.focus();
      }}
      onCloseAutoFocus={(e) => {
        if (focoFicaOndeEsta(e)) return;
        e.preventDefault();
        /** @type {HTMLElement | null} */ ((voltarFoco ?? ancora)())?.focus();
      }}
    >
      <div ref={menuRef} role="menu" aria-label={rotulo} className="flex flex-col" data-testid={testId} onKeyDown={andar}>
        {opcoes.map((o) => {
          const on = o.id === marcado;
          return (
            <button
              key={o.id}
              type="button"
              role="menuitemradio"
              aria-checked={on}
              disabled={o.desativada}
              className={cn("mg-b1-menuitem", on && "is-on")}
              data-opcao={o.id}
              onClick={() => {
                aoFechar();
                aoEscolher(o.id);
              }}
            >
              <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center" aria-hidden>
                {on ? <Check className="h-4 w-4" /> : null}
              </span>
              <span className="min-w-0 flex-1 truncate text-left">{o.rotulo}</span>
            </button>
          );
        })}
      </div>
    </B1Popover>
  );
}
