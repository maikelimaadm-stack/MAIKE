/**
 * As peças da Minha conta (D-PROD-564 e D-PROD-729), as mesmas em cada guia do computador e em cada tela do celular.
 */
import React from "react";
import { ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import B1Field, { B1_FIELD_CTL_CLS, DENSIDADE_BASE1 } from "@/components/cadastro/base1/B1Field";
import { SecaoForm } from "@/components/gestao/GestaoFormParts";

export const CLASSE_SUCESSO = "rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800";
export const CLASSE_AVISO = "rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800";
export const CLASSE_ERRO = "text-sm text-red-600";
/** Computador e tablet: os mesmos avisos nas cores do sistema (acompanham o tema escuro). */
export const CLASSE_SUCESSO_PC = "m-0 rounded-[var(--ds-r-card)] border border-[var(--ds-borda)] bg-[var(--ds-superficie-2)] p-3 text-[13px] text-[var(--ds-acento-texto)]";
export const CLASSE_AVISO_PC = "m-0 rounded-[var(--ds-r-card)] border border-[var(--ds-aviso-borda)] bg-[var(--ds-aviso-fundo)] p-3 text-[13px] text-[var(--ds-aviso-texto)]";
export const CLASSE_ERRO_PC = "m-0 text-[13px] text-[var(--ds-erro)]";
/** O campo Base1 sem as maiúsculas: e-mail, senha e a palavra da confirmação aparecem como foram escritos. */
export const CLASSE_CAMPO_PC = B1_FIELD_CTL_CLS.replace(" uppercase", " normal-case");

/**
 * Um bloco da conta. Celular: o cartão da folha (o título está no topo da tela). Computador: a grade de campos dos
 * cadastros com o título do grupo. O Enter num campo não envia nada, a não ser no formulário da senha (`onSubmit`).
 *
 * @param {{
 *   celular: boolean,
 *   titulo: string,
 *   children: React.ReactNode,
 *   testId?: string,
 *   formId?: string,
 *   onSubmit?: (evento: React.FormEvent) => void,
 * }} props
 */
export function Bloco({ celular, titulo, children, testId, formId, onSubmit }) {
  if (celular) {
    return (
      <div className="mk-fm__grupo">
        {onSubmit ? (
          <form id={formId} onSubmit={onSubmit} className="mk-conta__bloco" data-testid={testId} noValidate>{children}</form>
        ) : (
          <div className="mk-conta__bloco" data-testid={testId}>{children}</div>
        )}
      </div>
    );
  }
  return (
    <form
      id={formId}
      data-densidade={DENSIDADE_BASE1}
      data-testid={testId}
      className="b1 mg-b1-form-grid b1-form-embutido grid grid-cols-12 gap-x-3 gap-y-2"
      onSubmit={onSubmit ?? ((e) => e.preventDefault())}
      aria-label={titulo}
      noValidate
    >
      <SecaoForm titulo={titulo} />
      {children}
    </form>
  );
}

/**
 * Textos e botões do bloco: no computador ocupam a linha inteira da grade; no celular seguem soltos no cartão.
 *
 * @param {{ celular: boolean, children: React.ReactNode, testId?: string }} props
 */
export function Linha({ celular, children, testId }) {
  if (celular) return <>{children}</>;
  return <div className="col-span-12 flex min-w-0 flex-col gap-2.5" data-testid={testId}>{children}</div>;
}

/**
 * O botão de ação do bloco: o do celular (`Button`) ou o das telas de cadastro (`tb-btn`).
 *
 * @param {{
 *   celular: boolean,
 *   papel?: 'principal' | 'secundario' | 'perigo',
 *   tipo?: 'button' | 'submit',
 *   disabled?: boolean,
 *   onClick?: () => void,
 *   testId?: string,
 *   children: React.ReactNode,
 * }} props
 */
export function Acao({ celular, papel = "principal", tipo = "button", disabled = false, onClick, testId, children }) {
  if (celular) {
    const variante = /** @type {const} */ ({ principal: "default", secundario: "outline", perigo: "destructive" })[papel];
    return <Button type={tipo} variant={variante} disabled={disabled} onClick={onClick} data-testid={testId}>{children}</Button>;
  }
  const cor = { principal: "tb-btn-green", secundario: "tb-btn-gray", perigo: "tb-btn-red" }[papel];
  return <button type={tipo} className={`tb-btn ${cor}`} disabled={disabled} onClick={onClick} data-testid={testId}>{children}</button>;
}

/**
 * Campo de texto do bloco: no computador é o campo dos cadastros, com o nome sempre à vista.
 *
 * @param {{
 *   celular: boolean,
 *   rotulo: string,
 *   nomeAcessivel?: string,
 *   exemplo?: string,
 *   valor: string,
 *   onValor: (valor: string) => void,
 *   tipo?: string,
 *   autoComplete?: string,
 *   disabled?: boolean,
 *   testId: string,
 * }} props
 */
export function CampoDeTexto({ celular, rotulo, nomeAcessivel = rotulo, exemplo = rotulo, valor, onValor, tipo = "text", autoComplete = "off", disabled = false, testId }) {
  const comuns = {
    type: tipo,
    value: valor,
    onChange: (/** @type {React.ChangeEvent<HTMLInputElement>} */ e) => onValor(e.target.value),
    "aria-label": nomeAcessivel,
    autoComplete,
    disabled,
    "data-testid": testId,
  };
  if (celular) return <Input {...comuns} placeholder={exemplo} />;
  return (
    <B1Field label={rotulo} span={4} hasValue={valor.length > 0} disabled={disabled}>
      <input {...comuns} className={CLASSE_CAMPO_PC} />
    </B1Field>
  );
}

/** `rotuloNoCelular`: o nome à esquerda do valor, quando o título do bloco não diz o que se escolhe.
 * @param {{ celular: boolean, rotulo: string, children: React.ReactNode, rotuloNoCelular?: boolean }} props */
export function CampoDeEscolha({ celular, rotulo, children, rotuloNoCelular = false }) {
  if (celular) return rotuloNoCelular ? <div className="mk-conta__escolha"><span className="mk-conta__texto" aria-hidden>{rotulo}</span>{children}</div> : <>{children}</>;
  return <B1Field label={rotulo} span={4} hasValue>{children}</B1Field>;
}

/**
 * Dado só de leitura (computador), no campo desativado dos cadastros.
 *
 * @param {{ rotulo: string, valor: string, testId?: string, dica?: React.ReactNode }} props
 */
export function DadoFixo({ rotulo, valor, testId, dica }) {
  return (
    <B1Field label={rotulo} span={4} hasValue disabled dica={dica}>
      <input type="text" readOnly value={valor} title={valor} className={CLASSE_CAMPO_PC} data-testid={testId} />
    </B1Field>
  );
}

/**
 * Linha da lista do celular que abre uma tela (com a seta).
 *
 * @param {{ icone: React.ReactNode, texto: string, onClick: () => void, testId: string, valor?: string|null, destrutivo?: boolean, disabled?: boolean }} props
 */
export function LinhaQueAbre({ icone, texto, onClick, testId, valor = null, destrutivo = false, disabled = false }) {
  return (
    <button
      type="button"
      className={`mk-fm__linha${destrutivo ? " is-destrutivo" : ""}`}
      onClick={onClick}
      disabled={disabled}
      data-testid={testId}
    >
      <span className="mk-fm__icone" aria-hidden="true">{icone}</span>
      <span className="mk-fm__textos"><span className="mk-fm__nome">{texto}</span></span>
      {valor ? <span className="mk-fm__valor">{valor}</span> : null}
      <ChevronRight className="mk-fm__seta" aria-hidden="true" />
    </button>
  );
}
