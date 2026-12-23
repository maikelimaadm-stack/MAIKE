import React, { useEffect, useId, useRef, useState } from "react";
import { ICONE_DA_ACAO, ICONE_DO_CONTROLE } from "@/lib/icones/iconesDoSistema";
import { cn } from "@/lib/utils";
import { t } from "@/lib/i18n";

// D-PROD-570 (R17): os ícones vêm da biblioteca única (o mesmo desenho de antes).
const Check = ICONE_DA_ACAO.salvar.web;
const CircleX = ICONE_DO_CONTROLE.limparCampo.web;
const Search = ICONE_DA_ACAO.buscar.web;
const X = ICONE_DA_ACAO.fechar.web;

/**
 * Campo de busca em pílula (Modelo Base1).
 * Digitação mostra listagem; Enter / Confirmar aplica filtro na grade (não abre 1 registro).
 * Clique em um item da listagem filtra só aquele registro (permanece na visão atual).
 *
 * @param {object} props
 * @param {string} props.value
 * @param {(v: string) => void} props.onChange
 * @param {(v?: string) => void} [props.onApply]
 * @param {string} [props.committedValue] valor já aplicado (restaurado no Cancelar)
 * @param {string} [props.placeholder]
 * @param {boolean} [props.active]
 * @param {boolean} [props.autoFocus]
 * @param {{ id: string; label: string; secondary?: string }[]} [props.suggestions]
 * @param {(item: { id: string; label: string; secondary?: string }) => void} [props.onPickSuggestion]
 * @param {boolean} [props.doSistema] D-PROD-491: o desenho do campo de busca do iPhone (lupa à esquerda e o ⓧ de
 *   limpar à direita), usado na lista do celular. A regra (Enter aplica, a lista de sugestões, Cancelar) é a mesma.
 * @param {() => void} [props.onDone] D-PROD-564: depois do ✓ (ou do Enter) — a lista recolhe a pesquisa de volta à lupa.
 *   O X de limpar fica só dentro do campo (o "Cancelar" de fora saiu; o Esc continua voltando ao que estava aplicado).
 */
export default function CadastroSearchPill({
  value,
  onChange,
  onApply,
  committedValue = "",
  placeholder = t("common.buscar", "Buscar…"),
  active = false,
  autoFocus = false,
  suggestions = [],
  onPickSuggestion,
  doSistema = false,
  onDone = undefined,
}) {
  const listId = useId();
  const wrapRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [highlight, setHighlight] = useState(0);
  const q = value.trim();
  const showPanel = open && q.length > 0;

  useEffect(() => {
    setHighlight(0);
  }, [q, suggestions.length]);

  const cancelar = () => {
    onChange(committedValue);
    setOpen(false);
  };

  const aplicar = (texto) => {
    onApply?.(typeof texto === "string" ? texto : value);
    setOpen(false);
    onDone?.();
  };

  useEffect(() => {
    if (!showPanel) return;
    const fora = (e) => {
      if (!wrapRef.current?.contains(e.target)) cancelar();
    };
    document.addEventListener("mousedown", fora);
    return () => document.removeEventListener("mousedown", fora);
  }, [showPanel, committedValue]);

  const escolher = (item) => {
    if (onPickSuggestion) {
      onPickSuggestion(item);
      setOpen(false);
      return;
    }
    onChange(item.label);
    aplicar(item.label);
  };

  const handleKeyDown = (e) => {
    if (e.key === "ArrowDown" && showPanel && suggestions.length) {
      e.preventDefault();
      setHighlight((h) => Math.min(h + 1, suggestions.length - 1));
      return;
    }
    if (e.key === "ArrowUp" && showPanel && suggestions.length) {
      e.preventDefault();
      setHighlight((h) => Math.max(h - 1, 0));
      return;
    }
    if (e.key === "Escape") {
      if (showPanel) {
        e.preventDefault();
        cancelar();
      }
      return;
    }
    if (e.key === "Enter") {
      e.preventDefault();
      // Enter só aplica o filtro na listagem — nunca abre um único registro.
      aplicar();
    }
  };

  return (
    <div data-permissao-explicita="" className="mg-search-pill-wrap" ref={wrapRef}>
      <div className={cn("mg-search-pill", active && "is-active")} role="search">
        <Search className="mg-search-pill-icon" aria-hidden />
        <input
          type="text"
          inputMode="search"
          enterKeyHint="search"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          autoFocus={autoFocus}
          value={value}
          onChange={(e) => {
            onChange(e.target.value);
            setOpen(true);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          aria-label={placeholder}
          aria-autocomplete="list"
          aria-controls={showPanel ? listId : undefined}
          aria-expanded={showPanel}
        />
        {!doSistema && value ? (
          <button
            type="button"
            className="mg-search-pill-clear"
            aria-label={t("common.limparBusca", "Limpar busca")}
            onClick={() => {
              onChange("");
              onApply?.("");
              setOpen(false);
            }}
          >
            <X className="mg-search-pill-icon" aria-hidden />
          </button>
        ) : null}
        {doSistema && value ? (
          <button
            type="button"
            className="mk-busca-limpar"
            aria-label={t("common.limparBusca", "Limpar busca")}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => {
              onChange("");
              onApply?.("");
              setOpen(false);
            }}
          >
            <CircleX aria-hidden />
          </button>
        ) : null}
      </div>
      {showPanel ? (
        <div className="mg-search-suggest" role="dialog" aria-label={t("common.sugestoesDeBusca", "Sugestões de busca")}>
          <ul id={listId} className="mg-search-suggest__list" role="listbox">
            {suggestions.length === 0 ? (
              <li className="mg-search-suggest__empty">{t("common.nenhumRegistroEncontrado", "Nenhum registro encontrado")}</li>
            ) : (
              suggestions.map((item, i) => (
                <li key={item.id} role="presentation">
                  <button
                    type="button"
                    role="option"
                    aria-selected={i === highlight}
                    className={cn("mg-search-suggest__item", i === highlight && "is-active")}
                    onMouseEnter={() => setHighlight(i)}
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => escolher(item)}
                  >
                    <span className="mg-search-suggest__label">{item.label}</span>
                    {item.secondary ? (
                      <span className="mg-search-suggest__sec">{item.secondary}</span>
                    ) : null}
                  </button>
                </li>
              ))
            )}
          </ul>
          <div className="mg-search-suggest__footer">
            <span style={{ flexGrow: 1 }} />
            <button
              type="button"
              className="tb-btn tb-btn-icon tb-btn-green tb-btn-sm shrink-0"
              title={t("common.confirmar", "Confirmar")}
              aria-label={t("common.confirmar", "Confirmar")}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => aplicar()}
            >
              <Check className="h-4 w-4" />
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
