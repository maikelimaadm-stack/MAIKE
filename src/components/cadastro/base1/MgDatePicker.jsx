import React, { useEffect, useRef, useState } from "react";
import * as Popover from "@radix-ui/react-popover";
import { ICONE_DA_ACAO, ICONE_DO_CONTROLE } from "@/lib/icones/iconesDoSistema";
import { cn } from "@/lib/utils";
import { painelCalendarioCentralVendas } from "./B1CalendarioDoSistema";
import { diasAntesDoMes, lerDataDigitada, mascaraDaData, mesEAno, mesesNaTela, modeloDaData, semanaNaTela } from "@/lib/regional/calendario";
import { diaNaTela } from "@/lib/regional/formato";
import { notifyWarning } from "@/lib/maikeNotify";
import { t } from "@/lib/i18n";

// D-PROD-570 (R17): os ícones vêm da biblioteca única (o mesmo desenho de antes).
const Calendar = ICONE_DA_ACAO.escolherData.web;
const ChevronLeft = ICONE_DO_CONTROLE.anterior.web;
const ChevronRight = ICONE_DO_CONTROLE.seguinte.web;

const MONTHS = [
  "janeiro",
  "fevereiro",
  "março",
  "abril",
  "maio",
  "junho",
  "julho",
  "agosto",
  "setembro",
  "outubro",
  "novembro",
  "dezembro",
];
const MONTHS_SHORT = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
const WEEKDAYS = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
const pad = (n) => String(n).padStart(2, "0");

// D-PROD-711: a ordem do dia e do mês é a da empresa (no Brasil, dd/mm/aaaa); os nomes ficaram os de antes.
export const isoToBR = diaNaTela;
export const brToISO = lerDataDigitada;

/** Data dentro do intervalo (`min`/`max` em AAAA-MM-DD; vazio = sem limite). */
export const dentroDoIntervalo = (iso, min, max) => Boolean(iso) && (!min || iso >= min) && (!max || iso <= max);

/** Diz por que a data digitada não ficou. @param {string|undefined} min @param {string|undefined} max */
const avisarForaDoIntervalo = (min, max) => {
  const de = isoToBR(min);
  const ate = isoToBR(max);
  notifyWarning(
    t("common.dataForaDoPeriodo", "Data fora do período aceito"),
    de && ate
      ? t("common.dataEntre", "Use uma data de {{de}} a {{ate}}.", { de, ate })
      : de
        ? t("common.dataAPartirDe", "Use uma data a partir de {{de}}.", { de })
        : t("common.dataAte", "Use uma data até {{ate}}.", { ate }),
  );
};

/**
 * O que foi digitado ou colado no campo: AAAA-MM-DD colado vira a data na hora; o resto é formatado na
 * ordem da empresa (dd/mm/aaaa no Brasil) e, completo e válido, também vale na hora (sem precisar sair do campo).
 * @param {string} raw
 * @returns {{ texto: string, iso: string }}
 */
export const lerDigitacaoDaData = (raw) => {
  const colado = String(raw ?? "").trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (colado) {
    const iso = brToISO(isoToBR(colado[0]));
    if (iso) return { texto: isoToBR(iso), iso };
  }
  const texto = mascaraDaData(String(raw ?? ""));
  return { texto, iso: texto.length === 10 ? brToISO(texto) : "" };
};

const toISO = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function PainelMgDpPadrao({ cursor, setCursor, view, setView, sel, today, pick }) {
  const y = cursor.getFullYear();
  const m = cursor.getMonth();
  const first = new Date(y, m, 1);
  const start = new Date(y, m, 1 - diasAntesDoMes(first));
  const cells = Array.from({ length: 42 }, (_, i) => new Date(start.getFullYear(), start.getMonth(), start.getDate() + i));
  const yearStart = y - 5;
  const title =
    view === "days" ? mesEAno(MONTHS, m, y) : view === "months" ? String(y) : `${yearStart} – ${yearStart + 11}`;
  const nav = (dir) =>
    setCursor(view === "days" ? new Date(y, m + dir, 1) : view === "months" ? new Date(y + dir, m, 1) : new Date(y + dir * 12, m, 1));
  const layerOffset = { days: 0, months: 1, years: 2 }[view];

  return (
    <>
      <div className="mg-dp-header">
        <button type="button" className="mg-dp-nav" aria-label={t("common.anterior", "Anterior")} onClick={() => nav(-1)}>
          <ChevronLeft />
        </button>
        <button type="button" className="mg-dp-title" onClick={() => setView(view === "days" ? "months" : "years")}>
          {title}
        </button>
        <button type="button" className="mg-dp-nav" aria-label={t("common.proximo", "Próximo")} onClick={() => nav(1)}>
          <ChevronRight />
        </button>
      </div>
      <div className="mg-dp-body">
        <div className="mg-dp-viewport">
          <div className="mg-dp-view-track" style={{ transform: `translate3d(0, -${layerOffset * 272}px, 0)` }}>
            <div className="mg-dp-view-layer mg-dp-view-layer--days">
              <div className="mg-dp-weekdays">
                {semanaNaTela(WEEKDAYS, "short").map((w) => (
                  <div key={w} className="mg-dp-wd">{w}</div>
                ))}
              </div>
              <div className="mg-dp-days">
                {cells.map((d) => {
                  const other = d.getMonth() !== m;
                  const isSel = sel ? toISO(d) === toISO(sel) : false;
                  const isToday = toISO(d) === toISO(today);
                  return (
                    <button
                      type="button"
                      key={toISO(d)}
                      disabled={other}
                      className={cn("mg-dp-day", other && "other", isToday && "today", isSel && "selected")}
                      onClick={() => pick(d)}
                    >
                      {d.getDate()}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="mg-dp-view-layer mg-dp-view-layer--grid">
              <div className="mg-dp-grid">
                {mesesNaTela(MONTHS_SHORT, "short").map((mm, i) => (
                  <button
                    type="button"
                    key={mm}
                    className={cn("mg-dp-pick", i === m && "selected")}
                    onClick={() => {
                      setCursor(new Date(y, i, 1));
                      setView("days");
                    }}
                  >
                    {mm}
                  </button>
                ))}
              </div>
            </div>
            <div className="mg-dp-view-layer mg-dp-view-layer--grid">
              <div className="mg-dp-grid">
                {Array.from({ length: 12 }, (_, i) => yearStart + i).map((yy) => (
                  <button
                    type="button"
                    key={yy}
                    className={cn("mg-dp-pick", yy === y && "selected")}
                    onClick={() => {
                      setCursor(new Date(yy, m, 1));
                      setView("months");
                    }}
                  >
                    {yy}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

/**
 * Calendário Base1 (port `MgDatePicker` — valor ISO AAAA-MM-DD).
 *
 * @param {object} props
 * @param {string} props.value
 * @param {(iso: string) => void} props.onChange
 * @param {boolean} [props.disabled]
 * @param {string} [props.id]
 * @param {string} [props.name]
 * @param {string} [props.className]
 * @param {(o: boolean) => void} [props.onOpenChange]
 * @param {string} [props.placeholder]
 * @param {string} [props.min] primeiro dia aceito (AAAA-MM-DD); fora dele o dia não vale
 * @param {string} [props.max] último dia aceito (AAAA-MM-DD)
 * @param {'central'|'mg'} [props.variant] `central` = painel vidro da central de vendas
 * @param {boolean} [props.required] obrigatório (vai para o campo de texto)
 */
export function MgDatePicker({
  value,
  onChange,
  disabled,
  id,
  name,
  className,
  onOpenChange,
  placeholder = modeloDaData(),
  variant = "central",
  min = undefined,
  max = undefined,
  ...rest
}) {
  const painel = variant === "central" ? painelCalendarioCentralVendas : null;
  const [open, setOpenState] = useState(false);
  const [view, setView] = useState("days");
  const ancora = useRef(null);
  const [text, setText] = useState(isoToBR(value));
  useEffect(() => {
    setText(isoToBR(value));
  }, [value]);

  const today = new Date();
  const sel = value && /^\d{4}-\d{2}-\d{2}/.test(value) ? new Date(`${value.slice(0, 10)}T00:00:00`) : null;
  const [cursor, setCursor] = useState(sel ?? today);

  const setOpen = (o) => {
    if (disabled) return;
    if (o) {
      setCursor(sel ?? today);
      setView("days");
    }
    setOpenState(o);
    onOpenChange?.(o);
  };

  const pick = (d) => {
    const iso = toISO(d);
    if (!dentroDoIntervalo(iso, min, max)) return;
    onChange(iso);
    setOpen(false);
  };

  const commitText = () => {
    if (!text) {
      if (value) onChange("");
      return;
    }
    const iso = brToISO(text);
    if (iso && dentroDoIntervalo(iso, min, max)) {
      if (iso !== value) onChange(iso);
      return;
    }
    if (iso) avisarForaDoIntervalo(min, max);
    setText(isoToBR(value));
  };

  const onKey = (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      commitText();
      setOpen(false);
      return;
    }
    if (e.key === "Escape") {
      setOpen(false);
      return;
    }
    // Com o calendário fechado a seta não mexe na data: a pessoa não veria o que mudou.
    if (open && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      const base = sel ?? today;
      const d = new Date(base);
      d.setDate(d.getDate() + (e.key === "ArrowUp" ? -7 : 7));
      if (dentroDoIntervalo(toISO(d), min, max)) onChange(toISO(d));
    }
  };

  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Anchor asChild>
        <div ref={ancora} className={cn("relative flex h-full w-full min-w-0 items-center overflow-hidden", className)}>
          <input
            id={id}
            name={name}
            type="text"
            inputMode="numeric"
            className="mg-dp-field min-w-0"
            value={text}
            placeholder={placeholder ?? " "}
            disabled={disabled}
            onChange={(e) => {
              const { texto, iso } = lerDigitacaoDaData(e.target.value);
              setText(texto);
              if (iso && iso !== value && dentroDoIntervalo(iso, min, max)) onChange(iso);
            }}
            onBlur={commitText}
            onKeyDown={onKey}
            onClick={() => setOpen(true)}
            onFocus={(e) => {
              if (!open && e.currentTarget.matches(":focus-visible")) setOpen(true);
            }}
            autoComplete="off"
            data-min={min || undefined}
            data-max={max || undefined}
            {...rest}
          />
          {!painel?.semIcone ? (
            <button
              type="button"
              tabIndex={-1}
              className="mg-dp-icon"
              aria-label={t("common.abrirCalendario", "Abrir calendário")}
              disabled={disabled}
              onClick={() => setOpen(!open)}
            >
              <Calendar />
            </button>
          ) : null}
        </div>
      </Popover.Anchor>
      <Popover.Portal>
        {painel ? (
          <Popover.Content
            align="start"
            sideOffset={6}
            collisionPadding={12}
            avoidCollisions
            className={painel.className}
            aria-label={painel.rotulo}
            onOpenAutoFocus={(e) => e.preventDefault()}
            onInteractOutside={(e) => {
              if (e.target instanceof Node && ancora.current?.contains(e.target)) e.preventDefault();
            }}
          >
            {painel.desenhar({
              valor: value,
              min,
              max,
              escolher: (iso) => {
                if (iso && !dentroDoIntervalo(iso, min, max)) return;
                onChange(iso);
                setOpen(false);
              },
            })}
          </Popover.Content>
        ) : (
          <Popover.Content
            align="start"
            sideOffset={6}
            collisionPadding={12}
            avoidCollisions
            className="mg-b1-glass-pop mg-dp-panel outline-none"
            onOpenAutoFocus={(e) => e.preventDefault()}
          >
            <PainelMgDpPadrao
              cursor={cursor}
              setCursor={setCursor}
              view={view}
              setView={setView}
              sel={sel}
              today={today}
              pick={pick}
            />
          </Popover.Content>
        )}
      </Popover.Portal>
    </Popover.Root>
  );
}

/**
 * Campo de data para formulários Base1 (hidden ISO + picker central de vendas).
 *
 * @param {object} props
 * @param {string} props.value
 * @param {(iso: string) => void} props.onChange
 * @param {boolean} [props.disabled]
 * @param {string} [props.id]
 * @param {string} [props.className]
 * @param {(o: boolean) => void} [props.onOpenChange]
 * @param {string} [props.placeholder]
 * @param {string} [props.min] primeiro dia aceito (AAAA-MM-DD)
 * @param {string} [props.max] último dia aceito (AAAA-MM-DD)
 * @param {boolean} [props.required] obrigatório (vai para o campo de texto, como no `<input>`)
 */
export function B1DatePicker({
  value,
  onChange,
  disabled = false,
  id = undefined,
  className = undefined,
  onOpenChange = undefined,
  placeholder = modeloDaData(),
  min = undefined,
  max = undefined,
  ...rest
}) {
  return (
    <>
      <input type="hidden" value={value ?? ""} readOnly />
      <MgDatePicker
        id={id}
        className={className}
        value={value ?? ""}
        onChange={onChange}
        disabled={disabled}
        onOpenChange={onOpenChange}
        placeholder={placeholder}
        min={min}
        max={max}
        variant="central"
        {...rest}
      />
    </>
  );
}
