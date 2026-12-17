import React from "react";
import { ICONE_DO_STATUS } from "@/lib/icones/iconesDoSistema";
import { cn } from "@/lib/utils";
import B1Switch from "./B1Switch";
import { useCelular } from "@/components/common/MobileSheet";
import B1Linha from "./B1Linha";

// D-PROD-570 (R17): os ícones vêm da biblioteca única (o mesmo desenho de antes).
const CircleAlert = ICONE_DO_STATUS.campoInvalido.web;

const SPAN = {
  1: "md:col-span-1",
  2: "md:col-span-2",
  3: "md:col-span-3",
  4: "md:col-span-4",
  5: "md:col-span-5",
  6: "md:col-span-6",
  7: "md:col-span-7",
  8: "md:col-span-8",
  9: "md:col-span-9",
  10: "md:col-span-10",
  11: "md:col-span-11",
  12: "md:col-span-12",
};

/** Largura própria do desktop (≥ 1024px), quando difere da do tablet. */
/**
 * Explícito igual ao padrão do motor ({@link b1SpanLgMotor}) — use só para spread ou clareza.
 * Campos `B1Field` com `span` 6 já ganham `lg:col-span-3` sem passar `spanLg`.
 */
export const B1_GRADE_CAMPO_QUAD = Object.freeze({ span: 6, spanLg: 3 });
/** Ocupa a linha inteira a partir do tablet. */
export const B1_GRADE_CAMPO_LARGO = Object.freeze({ span: 12, spanLg: 12 });
/** Três colunas no desktop (tipo, direção+conteúdo+condição). */
export const B1_GRADE_CAMPO_TERCO = Object.freeze({ span: 12, spanLg: 4 });

const SPAN_LG = {
  1: "lg:col-span-1",
  2: "lg:col-span-2",
  3: "lg:col-span-3",
  4: "lg:col-span-4",
  5: "lg:col-span-5",
  6: "lg:col-span-6",
  7: "lg:col-span-7",
  8: "lg:col-span-8",
  9: "lg:col-span-9",
  10: "lg:col-span-10",
  11: "lg:col-span-11",
  12: "lg:col-span-12",
};

/**
 * Largura lg padrão do motor Base1 (tablet/desktop). Sem `spanLg` explícito: meia linha no
 * tablet (`span` 6) vira 4 colunas no desktop (lg 3); linha inteira (`span` 12) permanece 12.
 * Celular ignora — continua `B1Linha`.
 * @param {number} span
 * @param {number | undefined} spanLg
 * @returns {number | undefined}
 */
export function b1SpanLgMotor(span, spanLg) {
  if (spanLg != null) return spanLg;
  if (span === 12) return 12;
  if (span === 6) return 3;
  return undefined;
}

/**
 * Classes Tailwind da coluna na grade Base1 (somente tablet/desktop; o celular usa `B1Linha`).
 * @param {{ span?: number, spanLg?: number }} [largura]
 */
export function b1ClassesColunaGrade({ span = 6, spanLg = undefined } = {}) {
  const lg = b1SpanLgMotor(span, spanLg);
  return cn("col-span-12 min-w-0", SPAN[span] ?? "md:col-span-6", lg ? SPAN_LG[lg] : null);
}

/**
 * Campo flutuante Modelo Base1 (paridade CONTROLE-DE-ESTOQUE / B1Field).
 *
 * @param {object} props
 * @param {string} props.label
 * @param {boolean} [props.required]
 * @param {string | boolean} [props.error] texto do erro; `true` mostra "Campo obrigatório"
 * @param {number} [props.span]
 * @param {number} [props.spanLg] largura no desktop (≥ 1024px); omitido usa {@link b1SpanLgMotor}
 * @param {boolean} [props.hasValue]
 * @param {boolean} [props.multiline]
 * @param {boolean} [props.disabled]
 * @param {boolean} [props.locked]
 * @param {boolean} [props.open] seletor aberto (`is-open`)
 * @param {'default'|'switch'} [props.variant] `switch` para Sim/Não (B1Switch)
 * @param {import('react').ReactNode} props.children
 * @param {string} [props.className] classe da coluna (div externa)
 * @param {string} [props.fieldClassName] classe extra do `.mg-field` (ex.: `b1-campo--num`)
 * @param {import('react').ReactNode} [props.dica] linha de apoio sob o campo (some quando há erro)
 * @param {string} [props.controlId]
 */
export default function B1Field({
  label,
  required = false,
  error,
  span = 6,
  spanLg = undefined,
  hasValue = true,
  multiline = false,
  disabled = false,
  locked = false,
  open = false,
  variant = "default",
  children,
  className,
  fieldClassName = undefined,
  dica = undefined,
  controlId,
}) {
  const generated = React.useId();
  const id = controlId ?? generated;
  const errId = `${id}-error`;
  const childExistingId =
    React.isValidElement(children) ? /** @type {{ id?: string }} */ (children.props).id : undefined;
  const child = React.isValidElement(children)
    ? React.cloneElement(children, {
        ...(childExistingId ? {} : { id }),
        ...(error
          ? {
              "aria-invalid": true,
              "aria-describedby": errId,
            }
          : {}),
      })
    : children;

  const spanLgEfetivo = b1SpanLgMotor(span, spanLg);

  // MODELO BASE1 DO CELULAR: no celular o campo é desenhado pela peça única de linha (`B1Linha`), a mesma de todas
  // as telas. Aqui não há desenho próprio: nome, valor, quebra, erro e nota são da peça.
  const celular = useCelular();
  if (celular) {
    return (
      <div className={cn("col-span-12", className)} data-b1-campo="">
        <B1Linha
          rotulo={label}
          obrigatorio={required}
          erro={error || false}
          nota={error ? null : dica}
          className={locked || disabled ? "is-leitura" : ""}
          tipo={variant === "switch" ? "chave" : multiline ? "longo" : "auto"}
          htmlFor={id}
          idMensagem={errId}
        >
          {child}
        </B1Linha>
      </div>
    );
  }

  return (
    <div className={cn("col-span-12", SPAN[span] ?? "md:col-span-6", spanLgEfetivo ? SPAN_LG[spanLgEfetivo] : null, className)}>
      <div
        className={cn(
          "mg-field",
          variant === "switch" && "mg-field--switch",
          disabled && "mg-field--disabled",
          locked && !disabled && "mg-field--locked",
          (hasValue || variant === "switch") && "mg-has-value",
          multiline && "mg-field--multiline",
          open && "is-open",
          error && "is-invalid",
          fieldClassName,
        )}
      >
        <label htmlFor={id} className="mg-field__label">
          {label}
          {required ? <span className="req">{"\u00A0*"}</span> : null}
        </label>
        <div className="mg-field__control">{child}</div>
      </div>
      {error ? (
        <p id={errId} className="mg-b1-field-msg" role="alert">
          <CircleAlert className="b1-msg-ic" size={12} aria-hidden />
          {error === true || error === "true" ? "Campo obrigatório" : String(error)}
        </p>
      ) : null}
      {!error && dica ? (typeof dica === "string" ? <p className="b1-campo-dica">{dica}</p> : dica) : null}
    </div>
  );
}

/**
 * Chave Sim/Não em caixa, na mesma linha de base dos campos (D-PROD-164: "chave (Ativo) em caixa").
 *
 * @param {object} props
 * @param {string} props.label
 * @param {number} [props.span]
 * @param {number} [props.spanLg]
 * @param {boolean} props.checked
 * @param {(v: boolean) => void} [props.onChange]
 * @param {boolean} [props.disabled]
 * @param {string} [props.dataField]
 * @param {string} [props.controlId]
 */
export function B1CampoChave({ label, span = 6, spanLg = undefined, checked, onChange, disabled = false, dataField, controlId }) {
  const generated = React.useId();
  const id = controlId ?? generated;
  const spanLgEfetivo = b1SpanLgMotor(span, spanLg);
  const celular = useCelular();
  if (celular) {
    return (
      <div className="col-span-12" data-field={dataField} data-b1-campo="">
        <B1Linha rotulo={label} tipo="chave" htmlFor={id}>
          <B1Switch id={id} checked={checked} onChange={onChange} disabled={disabled} ariaLabel={label} />
        </B1Linha>
      </div>
    );
  }
  return (
    <div className={cn("col-span-12", SPAN[span] ?? "md:col-span-6", spanLgEfetivo ? SPAN_LG[spanLgEfetivo] : null)} data-field={dataField}>
      <div className={cn("mg-field mg-field--switch mg-has-value", disabled && "mg-field--disabled")} data-chave-row="">
        <span className="mg-field__label" id={`${id}-label`}>
          {label}
        </span>
        <div className="mg-field__control">
          <B1Switch id={id} checked={checked} onChange={onChange} disabled={disabled} ariaLabel={label} />
        </div>
      </div>
    </div>
  );
}

/**
 * Título de grupo dentro do formulário Base1 (linha inteira): o do design "Cadastro de Lote" (D-PROD-165) —
 * nome do grupo e uma linha fina até o fim. `secao`: título de seção dos formulários de gestão (`SecaoForm`), que no
 * sistema tem letra menor (11px) que o título de grupo (D-PROD-166: o tamanho de fonte é o do sistema).
 * @param {{ titulo: import("react").ReactNode, children?: import("react").ReactNode, secao?: boolean }} props
 */
export function B1TituloGrupo({ titulo, children = null, secao = false }) {
  const celular = useCelular();
  // Modelo Base1 do celular: título de grupo dentro do cartão (pequeno, cinza, sem traço).
  if (celular) {
    return (
      <div className="col-span-12 b1l-secao b1l-secao--dentro" role="heading" aria-level={4}>
        {titulo}
        {children}
      </div>
    );
  }
  return (
    <div className="col-span-12 b1-grupo__cab b1-secao-form">
      <h3 className={cn("b1-grupo__titulo", secao && "b1-grupo__titulo--secao")}>{titulo}</h3>
      <span className="b1-grupo__linha" aria-hidden="true" />
      {children}
    </div>
  );
}

/**
 * Cartão de campos do formulário Base1 (linha inteira): no design todo campo fica dentro de um cartão branco
 * (o cartão da aba). Para campos que ficam fora das abas — ex.: a identificação da empresa acima delas (D-PROD-165).
 * @param {{ children: import("react").ReactNode, className?: string }} props
 */
export function B1CartaoCampos({ children, className = undefined }) {
  return (
    <div className={cn("col-span-12 b1-aba-cartao b1-cartao-campos", className)}>
      <div className="b1 mg-b1-form-grid">{children}</div>
    </div>
  );
}

/**
 * Densidade do formulário Base1 (D-PROD-165): a do design "Cadastro de Lote" é `compacto` — campo em caixa
 * branca com o rótulo no topo, por dentro. O CSS do design só vale para `<form data-densidade>`; todo
 * formulário do motor leva `data-densidade={DENSIDADE_BASE1}` (sem ela o campo fica no desenho antigo).
 */
export const DENSIDADE_BASE1 = "compacto";

/**
 * Controle dentro de `.mg-field` — paridade `ctl` do ResourceForm (CONTROLE-DE-ESTOQUE).
 * Preferir esta classe em formulários Base1 novos; `B1_FIELD_INPUT_CLS` permanece para legado.
 */
export const B1_FIELD_CTL_CLS =
  "h-5 w-full rounded-none border-0 bg-transparent px-0 text-[13px] font-medium uppercase text-[var(--mg-text-1)] shadow-none focus:ring-0 focus:outline-none read-only:bg-transparent disabled:bg-transparent disabled:text-[var(--mg-text-1)]";

/** @deprecated Use `B1_FIELD_CTL_CLS` em cadastros Base1 alinhados ao MG. */
export const B1_FIELD_INPUT_CLS = "mg-input uppercase";
