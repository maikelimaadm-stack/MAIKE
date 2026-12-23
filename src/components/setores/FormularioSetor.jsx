import React, { useRef, useState } from "react";
import B1Field, { B1_FIELD_CTL_CLS, DENSIDADE_BASE1 } from "@/components/cadastro/base1/B1Field";
import { B1ChaveRow } from "@/components/cadastro/base1/Base1Ui";
import SecaoMaisCampos from "@/components/cadastro/base1/SecaoMaisCampos";
import CadastroFormShell from "@/components/cadastro/base1/CadastroFormShell";
import CadastroFormActions from "@/components/cadastro/base1/CadastroFormActions";
import { notifyWarning } from "@/lib/maikeNotify";
import B1Select from "@/components/cadastro/base1/B1Select";
import { t } from "@/lib/i18n";
import { mostrarGravado } from "@/lib/i18n/gravados";
import { lerDigitado } from "@/domain/numeroPtBR";
import { decimalNoCampo } from "@/lib/regional/formato";

export const FORMULARIO_SETOR_ID = "formulario-setor-base1";

const TIPOS_SETOR = ["Próprio", "Arrendado", "Parceria", "Terceiros"];
const ESTADOS_BR = [
  "AC", "AL", "AP", "AM", "BA", "CE", "DF", "ES", "GO", "MA", "MT", "MS", "MG", "PA", "PB", "PR", "PE", "PI",
  "RJ", "RN", "RS", "RO", "RR", "SC", "SP", "SE", "TO",
];
const UPPERCASE_FIELDS = ["nome", "sigla", "responsavel", "endereco", "cidade", "observacoes"];
const CAMPOS_DE_NUMERO = ["area_total", "capacidade_animais"];
/** Número gravado → texto do campo, no formato da empresa. @param {unknown} v */
const numeroNoCampo = (v) => (v === null || v === undefined || v === "" ? "" : decimalNoCampo(v));
const REQUIRED_FIELDS = ["nome", "sigla", "endereco", "cidade", "estado", "tipo"];

export default function FormularioSetor({
  initialData,
  onSubmit,
  onCancel,
  variant = "card",
  toolbarActions = false,
  isSubmitting = false,
  readOnly = false,
  mais = null,
}) {
  const embedded = variant === "embedded";
  const [form, setForm] = useState(() => ({
    nome: initialData?.nome || "",
    sigla: initialData?.sigla || "",
    tipo: initialData?.tipo || "Próprio",
    responsavel: initialData?.responsavel || "",
    telefone: initialData?.telefone || "",
    endereco: initialData?.endereco || "",
    cidade: initialData?.cidade || "",
    estado: initialData?.estado || "",
    area_total: numeroNoCampo(initialData?.area_total),
    capacidade_animais: numeroNoCampo(initialData?.capacidade_animais),
    observacoes: initialData?.observacoes || "",
    ativo: initialData?.ativo !== false,
  }));
  const [invalidFields, setInvalidFields] = useState([]);
  const maisRef = useRef(/** @type {import("@/components/makStudio/maisCampos").ControleDoBloco|null} */ (null));

  const handleChange = (field, value) => {
    const nextValue =
      UPPERCASE_FIELDS.includes(field) && typeof value === "string" ? value.toUpperCase() : value;
    setForm((prev) => ({ ...prev, [field]: nextValue }));
    setInvalidFields((prev) => prev.filter((item) => item !== field));
  };

  const isEmptyValue = (value) => {
    if (typeof value === "string") return value.trim() === "";
    return value === undefined || value === null || value === "";
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const missingFields = REQUIRED_FIELDS.filter((field) => isEmptyValue(form[field]));
    // Número que não dá para ler ("1.2,3") não vira vazio em silêncio: o campo fica vermelho.
    const numerosInvalidos = CAMPOS_DE_NUMERO.filter((field) => !isEmptyValue(form[field]) && lerDigitado(form[field]) === null);
    // D-PROD-774: o que falta nos campos criados já fica vermelho lá; o conjunto só vai no envio se algo mudou.
    const doStudio = maisRef.current ? maisRef.current.conferir() : {};
    if (missingFields.length > 0 || !doStudio) {
      setInvalidFields(missingFields);
      notifyWarning(t("common.atencao", "Atenção"), t("inventory.preenchaOsCamposObrigatorios", "Preencha os campos obrigatórios."));
      return;
    }
    if (numerosInvalidos.length > 0) {
      setInvalidFields(numerosInvalidos);
      notifyWarning(t("common.atencao", "Atenção"), t("livestock.numeroInvalido", "Número inválido"));
      return;
    }
    // Sai número, não o texto do campo: a página junta estes dados ao registro da tela ("1.250" ali viraria 1,25).
    onSubmit({ ...form, area_total: lerDigitado(form.area_total), capacidade_animais: lerDigitado(form.capacidade_animais), ...doStudio });
  };

  const selectClass = `${B1_FIELD_CTL_CLS} appearance-none`;

  const formBody = (
    <form
      id={FORMULARIO_SETOR_ID}
      onSubmit={handleSubmit}
      className="b1 mg-b1-form-grid w-full min-h-0"
      noValidate
      data-testid="b1-form-setor"
      data-densidade={DENSIDADE_BASE1}
    >
      <B1Field
        label={t("inventory.nomeDoSetorFazenda2", "Nome do Setor/Fazenda")}
        required
        span={6}
        hasValue={Boolean(form.nome?.trim())}
        locked={readOnly}
        disabled={readOnly}
        error={invalidFields.includes("nome") ? t("inventory.obrigatorio", "Obrigatório") : undefined}
      >
        <input
          type="text"
          value={form.nome}
          onChange={(e) => handleChange("nome", e.target.value)}
          placeholder={t("inventory.nomeDoSetorFazenda", "Nome do setor / fazenda")}
          className={`${B1_FIELD_CTL_CLS} uppercase`}
          autoComplete="off"
          readOnly={readOnly}
        />
      </B1Field>
      <B1Field
        label={t("inventory.sigla", "Sigla")}
        required
        span={3}
        hasValue={Boolean(form.sigla?.trim())}
        locked={readOnly}
        disabled={readOnly}
        error={invalidFields.includes("sigla") ? t("inventory.obrigatorio", "Obrigatório") : undefined}
      >
        <input
          type="text"
          value={form.sigla}
          onChange={(e) => handleChange("sigla", e.target.value)}
          placeholder={t("inventory.sigla", "Sigla")}
          className={`${B1_FIELD_CTL_CLS} uppercase font-mono`}
          maxLength={10}
          autoComplete="off"
          readOnly={readOnly}
        />
      </B1Field>
      <B1Field
        label={t("inventory.tipo", "Tipo")}
        required
        span={3}
        hasValue={Boolean(form.tipo)}
        locked={readOnly}
        disabled={readOnly}
        error={invalidFields.includes("tipo") ? t("inventory.obrigatorio", "Obrigatório") : undefined}
      >
        {readOnly ? (
          <input type="text" value={mostrarGravado(form.tipo)} className={B1_FIELD_CTL_CLS} readOnly tabIndex={-1} />
        ) : (
          <B1Select
            value={form.tipo}
            onChange={(e) => handleChange("tipo", e.target.value)}
            className={selectClass}
          >
            {TIPOS_SETOR.map((tipo) => (
              <option key={tipo} value={tipo}>
                {mostrarGravado(tipo)}
              </option>
            ))}
          </B1Select>
        )}
      </B1Field>
      <B1Field label={t("inventory.responsavel", "Responsável")} span={4} hasValue={Boolean(form.responsavel?.trim())} locked={readOnly} disabled={readOnly}>
        <input
          type="text"
          value={form.responsavel}
          onChange={(e) => handleChange("responsavel", e.target.value)}
          placeholder={t("inventory.responsavel", "Responsável")}
          className={`${B1_FIELD_CTL_CLS} uppercase`}
          autoComplete="off"
          readOnly={readOnly}
        />
      </B1Field>
      <B1Field label={t("inventory.telefone", "Telefone")} span={4} hasValue={Boolean(form.telefone?.trim())} locked={readOnly} disabled={readOnly}>
        <input
          type="text"
          value={form.telefone}
          onChange={(e) => handleChange("telefone", e.target.value)}
          placeholder="(00) 00000-0000"
          className={B1_FIELD_CTL_CLS}
          autoComplete="off"
          readOnly={readOnly}
        />
      </B1Field>
      <B1Field
        label={t("inventory.areaTotalHa2", "Área Total (ha)")}
        span={4}
        hasValue={form.area_total !== "" && form.area_total != null}
        locked={readOnly}
        disabled={readOnly}
        error={invalidFields.includes("area_total") ? t("livestock.numeroInvalido", "Número inválido") : undefined}
      >
        <input
          type="text"
          inputMode="decimal"
          value={form.area_total}
          onChange={(e) => handleChange("area_total", e.target.value)}
          placeholder="0,00"
          className={B1_FIELD_CTL_CLS}
          autoComplete="off"
          readOnly={readOnly}
        />
      </B1Field>
      <B1Field
        label={t("inventory.capacidadeAnimais", "Capacidade (animais)")}
        span={4}
        hasValue={form.capacidade_animais !== "" && form.capacidade_animais != null}
        locked={readOnly}
        disabled={readOnly}
        error={invalidFields.includes("capacidade_animais") ? t("livestock.numeroInvalido", "Número inválido") : undefined}
      >
        <input
          type="text"
          inputMode="numeric"
          value={form.capacidade_animais}
          onChange={(e) => handleChange("capacidade_animais", e.target.value)}
          placeholder="0"
          className={B1_FIELD_CTL_CLS}
          autoComplete="off"
          readOnly={readOnly}
        />
      </B1Field>
      <B1Field
        label={t("inventory.endereco", "Endereço")}
        required
        span={8}
        hasValue={Boolean(form.endereco?.trim())}
        locked={readOnly}
        disabled={readOnly}
        error={invalidFields.includes("endereco") ? t("inventory.obrigatorio", "Obrigatório") : undefined}
      >
        <input
          type="text"
          value={form.endereco}
          onChange={(e) => handleChange("endereco", e.target.value)}
          placeholder={t("inventory.enderecoCompleto", "Endereço completo")}
          className={`${B1_FIELD_CTL_CLS} uppercase`}
          autoComplete="off"
          readOnly={readOnly}
        />
      </B1Field>
      <B1Field
        label={t("inventory.cidade", "Cidade")}
        required
        span={4}
        hasValue={Boolean(form.cidade?.trim())}
        locked={readOnly}
        disabled={readOnly}
        error={invalidFields.includes("cidade") ? t("inventory.obrigatorio", "Obrigatório") : undefined}
      >
        <input
          type="text"
          value={form.cidade}
          onChange={(e) => handleChange("cidade", e.target.value)}
          placeholder={t("inventory.cidade", "Cidade")}
          className={`${B1_FIELD_CTL_CLS} uppercase`}
          autoComplete="off"
          readOnly={readOnly}
        />
      </B1Field>
      <B1Field
        label={t("inventory.estado", "Estado")}
        required
        span={4}
        hasValue={Boolean(form.estado?.trim())}
        locked={readOnly}
        disabled={readOnly}
        error={invalidFields.includes("estado") ? t("inventory.obrigatorio", "Obrigatório") : undefined}
      >
        {readOnly ? (
          <input type="text" value={form.estado} className={B1_FIELD_CTL_CLS} readOnly tabIndex={-1} />
        ) : (
          <B1Select
            value={form.estado || ""}
            onChange={(e) => handleChange("estado", e.target.value)}
            className={selectClass}
          >
            <option value="">{t("common.selecione", "Selecione")}</option>
            {ESTADOS_BR.map((uf) => (
              <option key={uf} value={uf}>
                {uf}
              </option>
            ))}
          </B1Select>
        )}
      </B1Field>
      <B1ChaveRow
        label={t("inventory.setorAtivo2", "Setor Ativo")}
        span={4}
        checked={form.ativo}
        onChange={readOnly ? undefined : (v) => handleChange("ativo", v)}
        disabled={readOnly}
        ariaLabel={t("inventory.setorAtivo", "Setor ativo")}
      />
      <B1Field
        label={t("common.observacoes", "Observações")}
        span={12}
        multiline
        hasValue={Boolean(form.observacoes?.trim())}
        locked={readOnly}
        disabled={readOnly}
      >
        <textarea
          value={form.observacoes}
          onChange={(e) => handleChange("observacoes", e.target.value)}
          placeholder={t("inventory.observacoesGerais2", "Observações gerais...")}
          className={`${B1_FIELD_CTL_CLS} uppercase min-h-[4rem]`}
          rows={2}
          readOnly={readOnly}
        />
      </B1Field>
      <SecaoMaisCampos mais={mais} registro={initialData ?? null} editando={!readOnly} controle={maisRef} />
      {!toolbarActions ? (
        <div className="col-span-12">
          <CadastroFormActions
            onCancel={onCancel}
            submitLabel={initialData?.id ? t("common.atualizar", "Atualizar") : t("common.salvar", "Salvar")}
            isSubmitting={isSubmitting}
          />
        </div>
      ) : null}
    </form>
  );

  return (
    <CadastroFormShell embedded={embedded} title={null}>
      {formBody}
    </CadastroFormShell>
  );
}
