import React, { useEffect, useRef, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { cn } from "@/lib/utils";
import MobileSheet, { useCelular } from "@/components/common/MobileSheet";
import PainelSelecao from "@/components/common/PainelSelecao";
import { useEscolhaNativaIos } from "@/lib/nativo/useEscolhaNativaIos";
import { useListaDoSistema } from "@/lib/nativo/listaDoSistema";
import { usePortalComprasSkin } from "./portalComprasSkinContext";

/**
 * @param {object} props
 * @param {{ value: string; label: string; code?: string | null; title?: string | null }[]} props.options
 * @param {string} [props.value]
 * @param {(o: { value: string; label: string }) => void} props.onPick
 * @param {string} props.search
 * @param {(s: string) => void} props.onSearch
 * @param {boolean} [props.searchable]
 * @param {boolean} [props.loading]
 * @param {string} [props.emptyText]
 * @param {string} [props.placeholder]
 * @param {boolean} [props.autoFocus]
 * @param {number} [props.destaqueAoAbrir]
 */
function CmdPanel({
  options,
  value,
  onPick,
  search,
  onSearch,
  searchable = true,
  loading,
  emptyText = "Nenhuma opção",
  placeholder = "Pesquisar...",
  autoFocus = true,
  destaqueAoAbrir = 0,
}) {
  const [hi, setHi] = useState(destaqueAoAbrir);
  useEffect(() => {
    setHi(search ? 0 : destaqueAoAbrir);
  }, [search, options.length, destaqueAoAbrir]);
  const listRef = useRef(null);
  useEffect(() => {
    const el = listRef.current?.children[hi];
    el?.scrollIntoView?.({ block: "nearest" });
  }, [hi]);

  const onKey = (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setHi((h) => Math.min(options.length - 1, h + 1));
    }
    if (e.key === "ArrowUp") {
      e.preventDefault();
      setHi((h) => Math.max(0, h - 1));
    }
    if (e.key === "Enter") {
      e.preventDefault();
      const o = options[hi];
      if (o) onPick(o);
    }
  };

  return (
    <div onKeyDown={onKey}>
      {searchable ? (
        <input
          autoFocus={autoFocus}
          className="cmd-panel__search"
          placeholder={placeholder}
          value={search}
          onChange={(e) => onSearch(e.target.value)}
          aria-label="Pesquisar opção"
        />
      ) : null}
      <div ref={listRef} className="cmd-panel-options flex flex-col" role="listbox">
        {loading ? <div className="cmd-panel__empty">Carregando…</div> : null}
        {!loading && options.length === 0 ? <div className="cmd-panel__empty">{emptyText}</div> : null}
        {options.map((o, i) => (
          <button
            type="button"
            key={o.value}
            role="option"
            aria-selected={o.value === value}
            className={cn(
              "cmd-option flex w-full min-w-0 items-center",
              o.value === value && "selected",
              i === hi && "highlighted",
            )}
            title={o.title ?? undefined}
            onMouseEnter={() => setHi(i)}
            onClick={() => onPick(o)}
          >
            {o.code ? <span className="cmd-option__code">{o.code}</span> : null}
            <span className="truncate">{o.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** @type {import('react').ForwardRefRenderFunction<HTMLButtonElement, import('react').ComponentPropsWithoutRef<'button'> & { className?: string; placeholder?: string; empty?: boolean; onClear?: () => void; children?: React.ReactNode; disabled?: boolean; wrapClassName?: string }>} */
const CmdDisplayRender = (
  { className, placeholder = "Selecione", empty, onClear, children, disabled, wrapClassName, ...p },
  ref,
) => (
    <span className={cn("relative flex w-full min-w-0 items-center", wrapClassName)}>
      <button
        ref={ref}
        type="button"
        role="combobox"
        disabled={disabled}
        className={cn("cmd-display", empty && "is-empty", className)}
        {...p}
      >
        {empty ? <span className="cmd-display-placeholder">{placeholder}</span> : children}
      </button>
      {!empty && onClear && !disabled ? (
        <X
          className="cmd-clear"
          aria-label="Limpar"
          role="button"
          onClick={(e) => {
            e.stopPropagation();
            onClear();
          }}
        />
      ) : null}
      <ChevronDown className="cmd-chevron" aria-hidden />
    </span>
);
const CmdDisplay = React.forwardRef(CmdDisplayRender);
CmdDisplay.displayName = "CmdDisplay";

/** Teto de opções desenhadas no celular — listas de cadastro podem ter milhares. */
const LIMITE_CELULAR = 100;

/**
 * Lista do seletor no celular, dentro da folha de baixo. Com mais de 8 opções
 * aparece a pesquisa (mesma pílula das outras pesquisas) e o total.
 * @param {{ label: string, options: Array<{ value: string, label: string, code?: string | null }>, value?: string, onPick: (o: { value: string, label: string }) => void, onClose: () => void }} props
 */
function MgSelectSheet({ label, options, value, onPick, onClose }) {
  const [busca, setBusca] = useState("");
  const pesquisavel = options.length > 8;
  const termo = busca.trim().toLowerCase();
  const encontradas = termo
    ? options.filter((o) => `${o.label} ${o.code ?? ""}`.toLowerCase().includes(termo))
    : options;
  const vistas = encontradas.slice(0, LIMITE_CELULAR);
  const fmt = (n) => n.toLocaleString("pt-BR");
  return (
    <MobileSheet
      className="mk-base1-sheet"
      open
      onClose={onClose}
      label={label}
      title={label}
      aside={pesquisavel ? `${fmt(options.length)} registros` : null}
      footer={
        encontradas.length > LIMITE_CELULAR ? (
          <span className="mgs__mais">
            Mostrando {LIMITE_CELULAR} de {fmt(encontradas.length)} · refine a pesquisa
          </span>
        ) : null
      }
    >
      {pesquisavel ? (
        <>
          <div className="mk-pill mgs__busca">
            {busca ? (
              <button type="button" className="mk-pill__clear" aria-label="Limpar pesquisa" onClick={() => setBusca("")}>
                <X size={14} />
              </button>
            ) : (
              <span className="mk-pill__icon" aria-hidden>
                <Search size={14} />
              </span>
            )}
            <input
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder={`Pesquisar ${label}…`}
              aria-label={`Pesquisar ${label}`}
              onKeyDown={(e) => {
                if (e.key === "Enter" && vistas[0]) {
                  e.preventDefault();
                  onPick(vistas[0]);
                }
              }}
            />
          </div>
          {termo ? (
            <div className="mgs__count">
              {fmt(encontradas.length)} encontrado{encontradas.length === 1 ? "" : "s"}
            </div>
          ) : null}
        </>
      ) : null}
      <div className="mgs__lista" role="listbox" aria-label={label}>
        {!vistas.length ? <div className="mgs__vazio">Nenhum registro encontrado</div> : null}
        {vistas.map((o) => {
          const on = o.value === value;
          return (
            <button
              key={o.value}
              type="button"
              role="option"
              aria-selected={on}
              className={cn("mgs__op", on && "is-on")}
              onClick={() => onPick(o)}
            >
              {o.code ? <span className="mgs__code">{o.code}</span> : null}
              <span className="mgs__label">{o.label}</span>
              {on ? <Check size={14} aria-hidden /> : null}
            </button>
          );
        })}
      </div>
    </MobileSheet>
  );
}

/**
 * Seletor Base1 com painel vidro (port `MgSelect` / cmd-display — CONTROLE-DE-ESTOQUE).
 *
 * @param {object} props
 * @param {string} props.value
 * @param {(v: string) => void} props.onChange
 * @param {{ value: string; label: string; code?: string | null; title?: string | null }[]} props.options
 * @param {string} [props.placeholder]
 * @param {boolean} [props.disabled]
 * @param {boolean} [props.allowEmpty]
 * @param {string} [props.id]
 * @param {(o: boolean) => void} [props.onOpenChange]
 * @param {string} [props.className]
 * @param {string} [props.wrapClassName]
 * @param {string} [props.contentClassName]
 * @param {import("@radix-ui/react-popover").PopoverContentProps["side"]} [props.popoverSide]
 * @param {string} [props.ariaLabel]
 */
export function MgSelect({
  value,
  onChange,
  options,
  placeholder = "Selecione",
  disabled,
  allowEmpty,
  id,
  onOpenChange,
  className,
  wrapClassName,
  contentClassName,
  popoverSide = "bottom",
  ariaLabel,
}) {
  const portalSkin = usePortalComprasSkin();
  const celular = useCelular();
  const isPillPanel = Boolean(contentClassName?.includes("mg-pill-select-panel"));
  const [open, setOpenState] = useState(false);
  const [search, setSearch] = useState("");
  const setOpen = (o) => {
    if (disabled) return;
    setOpenState(o);
    onOpenChange?.(o);
    if (!o) setSearch("");
  };
  const displayRef = useRef(/** @type {HTMLButtonElement | null} */ (null));
  const ancora = React.useCallback(() => displayRef.current?.closest(".mg-field") ?? displayRef.current, []);
  const cur = options.find((o) => o.value === value);
  const filtered = search
    ? options.filter((o) => o.label.toLowerCase().includes(search.toLowerCase()))
    : options;

  // iPhone/iPad (app): lista curta (sem pesquisa, ≤ 8) → folha de ações nativa. O painel em pílula segue o seu desenho.
  const folhaNativa = useEscolhaNativaIos({
    titulo: () =>
      ariaLabel ||
      (id && typeof document !== "undefined" ? document.querySelector(`label[for="${id}"]`)?.textContent?.replace(/\s*\*\s*$/, "") : "") ||
      undefined,
    opcoes: options.map((o) => ({ valor: o.value, rotulo: o.code ? `${o.code} · ${o.label}` : o.label })),
    onEscolher: (v) => onChange(v),
    disabled: disabled || isPillPanel || options.length > 8,
  });

  const rotulo =
    celular && open
      ? ariaLabel ||
        (id && typeof document !== "undefined" ? document.querySelector(`label[for="${id}"]`)?.textContent?.replace(/\s*\*\s*$/, "") : "") ||
        placeholder
      : "";
  // iPhone (app): a lista que abriria a folha da página abre na lista do sistema (D-PROD-485).
  const noSistema = useListaDoSistema({
    aberta: celular && open,
    titulo: rotulo || "Selecione",
    opcoes: options.map((o) => ({ id: o.value, rotulo: o.label, detalhe: o.code || undefined })),
    marcados: cur ? [cur.value] : [],
    pesquisa: options.length > 8,
    vazio: "Nenhum registro encontrado",
    aoEscolher: (v) => onChange(v),
    aoFechar: () => setOpen(false),
  });

  if (celular) {
    return (
      <>
        <CmdDisplay
          id={id}
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-label={ariaLabel}
          disabled={disabled}
          empty={!cur}
          placeholder={placeholder}
          onClear={allowEmpty ? () => onChange("") : undefined}
          className={className}
          wrapClassName={cn(wrapClassName, open && "is-open")}
          onClick={() => {
            if (folhaNativa()) return;
            setOpen(true);
          }}
        >
          {cur?.label}
        </CmdDisplay>
        {open && !noSistema ? (
          <MgSelectSheet
            label={rotulo || "Selecione"}
            options={options}
            value={value}
            onClose={() => setOpen(false)}
            onPick={(o) => {
              onChange(o.value);
              setOpen(false);
            }}
          />
        ) : null}
      </>
    );
  }

  // Campo de formulário no desktop/tablet (D-PROD-106): o mesmo painel das
  // outras listas, logo abaixo do campo. O painel em pílula (ex.: itens por
  // página) segue o seu próprio desenho.
  if (!isPillPanel) {
    return (
      <PainelSelecao
        open={open}
        onOpenChange={setOpen}
        ancora={ancora}
        itens={options.map((o) => ({
          value: o.value,
          label: o.code ? `${o.code} · ${o.label}` : o.label,
          texto: [o.code, o.label].filter(Boolean).join(" "),
        }))}
        valor={value ?? null}
        onEscolher={(v) => onChange(v)}
        pesquisavel={options.length > 8}
        rotulo={ariaLabel || placeholder}
      >
        <CmdDisplay
          ref={displayRef}
          id={id}
          aria-expanded={open}
          aria-haspopup="listbox"
          aria-label={ariaLabel}
          disabled={disabled}
          empty={!cur}
          placeholder={placeholder}
          onClear={allowEmpty ? () => onChange("") : undefined}
          className={className}
          wrapClassName={wrapClassName}
          onClick={() => {
            if (!open && folhaNativa()) return;
            setOpen(!open);
          }}
        >
          {cur?.label}
        </CmdDisplay>
      </PainelSelecao>
    );
  }

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <CmdDisplay
          id={id}
          aria-expanded={open}
          aria-label={ariaLabel}
          disabled={disabled}
          empty={!cur}
          placeholder={placeholder}
          onClear={allowEmpty ? () => onChange("") : undefined}
          className={className}
          wrapClassName={wrapClassName}
        >
          {cur?.label}
        </CmdDisplay>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          align="start"
          side={popoverSide}
          sideOffset={4}
          className={cn(
            "cadastro-b1 cmd-panel z-[10000] w-[var(--radix-popover-trigger-width)] min-w-[220px] outline-none",
            !isPillPanel && "mg-b1-glass-pop",
            portalSkin && "b1-portal-compras",
            contentClassName,
          )}
          onOpenAutoFocus={(e) => {
            if (options.length <= 8) e.preventDefault();
          }}
        >
          <CmdPanel
            options={filtered}
            value={value}
            search={search}
            onSearch={setSearch}
            searchable={options.length > 8}
            autoFocus={options.length > 8}
            onPick={(o) => {
              onChange(o.value);
              setOpen(false);
            }}
          />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
