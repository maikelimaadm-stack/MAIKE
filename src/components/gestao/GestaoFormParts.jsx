import React from "react";
import B1Field, { B1_FIELD_CTL_CLS, B1TituloGrupo } from "@/components/cadastro/base1/B1Field";
import B1Select from "@/components/cadastro/base1/B1Select";
import { B1DatePicker } from "@/components/cadastro/base1/MgDatePicker";
import { useCelular } from "@/components/common/MobileSheet";

/**
 * D-PROD-452 — cartão branco com título, o mesmo dos lançamentos de lote (`Cartao` do LancLotePadrao), para os
 * formulários de Gestão e Patrimônio que dependem de outro cadastro (abastecimento, movimento de estoque, lançamento
 * financeiro). O corpo continua sendo a grade Base1 (`mg-b1-form-grid`): os campos, as larguras e as regras de cada tela
 * não mudam, só passam a viver dentro do cartão. A grade que recebe os cartões (o `<form>` ou o painel da aba) leva `mk-gf__cartoes` (fundo cinza).
 * @param {{ titulo?: React.ReactNode, acao?: React.ReactNode, testId?: string, children: React.ReactNode }} props
 */
export function CartaoForm({ titulo = null, acao = null, testId = undefined, children }) {
  const celular = useCelular();
  // MODELO BASE1 DO CELULAR: o título do modelo em cima e o cartão do modelo com os campos (as linhas únicas).
  if (celular) {
    return (
      <div className="col-span-12 min-w-0" data-testid={testId}>
        {titulo || acao ? (
          <div className={`b1l-secao${acao ? " b1l-secao--acao" : ""}`} role="heading" aria-level={3}>
            <span>{titulo}</span>
            {acao}
          </div>
        ) : null}
        <div className="b1l-grupo">{children}</div>
      </div>
    );
  }
  return (
    <section className="col-span-12 min-w-0 mk-mv__card mk-lt__cartao mk-gf__cartao" data-testid={testId}>
      {titulo || acao ? (
        <div className="mk-lt__cartao-cab">
          {titulo ? <h3 className="mk-mv__card-tit">{titulo}</h3> : <span />}
          {acao}
        </div>
      ) : null}
      <div className="b1 mg-b1-form-grid mk-gf__cartao-grade">{children}</div>
    </section>
  );
}

/**
 * Título de seção do formulário Base1 (ocupa a linha inteira). Desde a D-PROD-165 é o título de grupo do
 * design "Cadastro de Lote" (`B1TituloGrupo`): nome do grupo e uma linha fina até o fim.
 */
export function SecaoForm({ titulo, children = null }) {
  return (
    <B1TituloGrupo titulo={titulo} secao>
      {children}
    </B1TituloGrupo>
  );
}

/**
 * Campo de texto Base1.
 * @param {{ label: string, value: string, onChange: (v: string) => void, readOnly?: boolean, required?: boolean,
 *   error?: string, span?: number, spanLg?: number, type?: string, placeholder?: string, maxLength?: number, inputMode?: string, keepCase?: boolean,
 *   multiline?: boolean, dica?: React.ReactNode, testId?: string, min?: string, max?: string }} props `dica` (D-PROD-274): a linha de ajuda embaixo do campo (sem erro).
 */
export function CampoTexto({
  label,
  value,
  onChange,
  readOnly = false,
  required = false,
  error = undefined,
  span = 6,
  spanLg = undefined,
  type = "text",
  placeholder = undefined,
  maxLength = undefined,
  inputMode = undefined,
  keepCase = false,
  multiline = false,
  dica = undefined,
  testId = undefined,
  min = undefined,
  max = undefined,
}) {
  const ctlCls = keepCase ? B1_FIELD_CTL_CLS.replace(" uppercase", " normal-case") : B1_FIELD_CTL_CLS;
  return (
    <B1Field label={label} required={required} span={span} spanLg={spanLg} multiline={multiline} hasValue={Boolean(String(value ?? "").trim())} locked={readOnly} disabled={readOnly} error={error} dica={dica}>
      {type === "date" ? (
        <B1DatePicker
          value={value ?? ""}
          onChange={onChange}
          disabled={readOnly}
          min={min}
          max={max}
          className={B1_FIELD_CTL_CLS}
          data-testid={testId}
        />
      ) : multiline ? (
        <textarea
          data-testid={testId}
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className={ctlCls}
          autoComplete="off"
          readOnly={readOnly}
          maxLength={maxLength}
          rows={3}
        />
      ) : (
        <input
          data-testid={testId}
          type={type}
          value={value ?? ""}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className={ctlCls}
          autoComplete="off"
          readOnly={readOnly}
          maxLength={maxLength}
          inputMode={/** @type {any} */ (inputMode)}
        />
      )}
    </B1Field>
  );
}

/**
 * Seletor Base1 (`B1Select`: painel no desktop, folha no celular), no desenho do campo de escolha do motor
 * (D-PROD-172): "Pesquisar…" só em lista longa (mais de 8; lista curta abre sem pesquisa, D-PROD-555), opções em MAIÚSCULAS e sem a opção vazia — o `placeholder` só diz
 * que o campo aceita ficar vazio, e quem limpa é o ✕ do campo.
 * @param {{ label: string, value: string, onChange: (v: string) => void, options: Array<{ value: string, label: string }>,
 *   readOnly?: boolean, required?: boolean, error?: string, span?: number, spanLg?: number, placeholder?: string, dica?: React.ReactNode }} props
 *   `dica` (D-PROD-274): a linha de ajuda embaixo do campo (sem erro).
 */
export function CampoSelect({ label, value, onChange, options, readOnly = false, required = false, error = undefined, span = 6, spanLg = undefined, placeholder = undefined, dica = undefined }) {
  return (
    <B1Field label={label} required={required} span={span} spanLg={spanLg} hasValue={Boolean(value)} locked={readOnly} disabled={readOnly} error={error} dica={dica}>
      <B1Select
        aria-label={label}
        value={value ?? ""}
        onChange={(e) => onChange(e.target.value)}
        disabled={readOnly}
        className={B1_FIELD_CTL_CLS}
        semOpcaoVazia
        maiusculas
      >
        {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </B1Select>
    </B1Field>
  );
}

/** Aviso fixo da tela (empresa ausente, sem permissão…). */
export function AvisoGestao({ children, tone = "amber", testId = undefined }) {
  const cls =
    tone === "blue"
      ? "text-[var(--ds-info)] bg-[var(--ds-info-fundo)] border-[var(--ds-info-borda)]"
      : "text-[var(--ds-aviso-texto)] bg-[var(--ds-aviso-fundo)] border-[var(--ds-aviso-borda)]";
  return (
    <div role="status" data-testid={testId} className={`cadastro-b1 mg-card p-3 text-xs border mb-2 ${cls}`}>
      {children}
    </div>
  );
}

/** Situações de um cadastro na consulta ao servidor (ativos / inativos / todos). */
export const OPCOES_SITUACAO_CADASTRO = Object.freeze([
  { value: "ativos", label: "Ativos" },
  { value: "inativos", label: "Inativos" },
  { value: "todos", label: "Todos" },
]);

/**
 * Filtro de situação da tela (consulta ao servidor), como pílula na faixa de filtros do motor — e não mais na barra
 * ao lado do "+ Novo" (D-PROD-172). Padrão "Ativos"; cobre a coluna "Ativo" da grade.
 * @param {string} valor @param {(v: string) => void} onChange
 * @returns {import("@/components/cadastro/base1/FiltrosRapidos").FiltroDaTela}
 */
export const filtroSituacaoDaTela = (valor, onChange) => ({
  id: "situacao",
  rotulo: "Situação",
  nome: "Filtrar por situação",
  opcoes: [...OPCOES_SITUACAO_CADASTRO],
  valor,
  padrao: "ativos",
  onChange,
  coluna: "ativo",
});

/** @param {string} situacao @returns {boolean|undefined} */
export const ativoDoFiltro = (situacao) => (situacao === "ativos" ? true : situacao === "inativos" ? false : undefined);
