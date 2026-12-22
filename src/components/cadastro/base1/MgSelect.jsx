import React, { useEffect, useRef, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { ICONE_DA_ACAO, ICONE_DO_CONTROLE } from "@/lib/icones/iconesDoSistema";
import { cn } from "@/lib/utils";
import { useCelular } from "@/components/common/MobileSheet";
import B1Escolha from "@/components/cadastro/base1/B1Escolha";
import PainelSelecao from "@/components/common/PainelSelecao";
import { usePortalComprasSkin } from "./portalComprasSkinContext";
import { B1ValorEscolha } from "@/components/cadastro/base1/B1Linha";
import { textoDeLinha as textoDeLinhaB1 } from "@/components/cadastro/base1/B1MenuDeEscolha";
import { t } from "@/lib/i18n";

// D-PROD-570 (R17): os ícones vêm da biblioteca única (o mesmo desenho de antes).
const ChevronDown = ICONE_DO_CONTROLE.setaAbaixo.web;
const X = ICONE_DA_ACAO.fechar.web;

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
  emptyText = t("common.nenhumaOpcao", "Nenhuma opção"),
  placeholder = t("common.pesquisar5", "Pesquisar..."),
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
          aria-label={t("common.pesquisarOpcao", "Pesquisar opção")}
        />
      ) : null}
      <div ref={listRef} className="cmd-panel-options flex flex-col" role="listbox">
        {loading ? <div className="cmd-panel__empty">{t("common.carregando", "Carregando…")}</div> : null}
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
  { className, placeholder = t("common.selecione", "Selecione"), empty, onClear, children, disabled, wrapClassName, ...p },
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
          data-limpar="campo" aria-label={t("common.limpar", "Limpar")}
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
  placeholder = t("common.selecione", "Selecione"),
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
  const ancora = React.useCallback(() => /** @type {HTMLElement | null} */ (displayRef.current?.closest(".mg-field, [data-b1-linha]") ?? displayRef.current), []);
  const cur = options.find((o) => o.value === value);
  const filtered = search
    ? options.filter((o) => o.label.toLowerCase().includes(search.toLowerCase()))
    : options;

  const rotulo =
    celular && open
      ? ariaLabel ||
        (id && typeof document !== "undefined" ? document.querySelector(`label[for="${id}"]`)?.textContent?.replace(/\s*\*\s*$/, "") : "") ||
        placeholder
      : "";
  // Celular: quem abre é a peça única de escolha (`B1Escolha`); no app do iPhone, o menu e a lista do sistema (R16).
  if (celular) {
    return (
      <>
        {/* O valor de escolha é a peça única do modelo (`B1ValorEscolha`). */}
        <B1ValorEscolha
          ref={displayRef}
          id={id}
          role="combobox"
          aria-expanded={open}
          aria-haspopup="menu"
          aria-label={ariaLabel}
          disabled={disabled}
          texto={cur?.label ? textoDeLinhaB1(String(cur.label)) : ""}
          vazio={placeholder}
          onClick={() => setOpen(true)}
        />
        {/* A escolha (menu + lista com pesquisa) é a peça única do sistema, a mesma do "Adicionar máquina". */}
        <B1Escolha
          aberto={open}
          onFechar={() => setOpen(false)}
          ancora={ancora}
          titulo={rotulo || t("common.selecione", "Selecione")}
          valor={cur ? cur.value : null}
          opcoes={options.map((o) => ({ id: o.value, rotulo: o.label, detalhe: o.code || null }))}
          onEscolher={(v) => onChange(v)}
          textoVazio={t("common.nenhumRegistroEncontrado", "Nenhum registro encontrado")}
          aoLimpar={allowEmpty && !disabled ? () => onChange("") : null}
        />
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
          onClick={() => setOpen(!open)}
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
