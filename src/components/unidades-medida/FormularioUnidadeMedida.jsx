import React, { useState } from "react";
import B1Field, { B1_FIELD_CTL_CLS, DENSIDADE_BASE1 } from "@/components/cadastro/base1/B1Field";
import { B1ChaveRow } from "@/components/cadastro/base1/Base1Ui";
import CadastroFormShell from "@/components/cadastro/base1/CadastroFormShell";
import CadastroFormActions from "@/components/cadastro/base1/CadastroFormActions";
import { notifyWarning } from "@/lib/maikeNotify";
import { t } from "@/lib/i18n";

export const FORMULARIO_UNIDADE_MEDIDA_ID = "formulario-unidade-medida-base1";

export default function FormularioUnidadeMedida({
  onSubmit,
  onCancel,
  initialData,
  variant = "card",
  toolbarActions = false,
  isSubmitting = false,
  readOnly = false,
}) {
  const isExistingRecord = Boolean(initialData?.id);
  const embedded = variant === "embedded";
  const [form, setForm] = useState(() => ({
    sigla: initialData?.sigla || "",
    descricao: initialData?.descricao || "",
    ativo: initialData?.ativo !== false,
  }));
  const [invalidFields, setInvalidFields] = useState([]);

  const handleChange = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setInvalidFields((prev) => prev.filter((f) => f !== field));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const missing = [];
    if (!form.sigla?.trim()) missing.push("sigla");
    if (!form.descricao?.trim()) missing.push("descricao");
    if (missing.length) {
      setInvalidFields(missing);
      notifyWarning(t("common.atencao", "Atenção"), t("inventory.preenchaOsCamposObrigatoriosSiglaEDescricao", "Preencha os campos obrigatórios: Sigla e Descrição."));
      return;
    }
    onSubmit({
      sigla: form.sigla.toUpperCase(),
      descricao: form.descricao.toUpperCase(),
      ativo: form.ativo,
    });
  };

  const formBody = (
    <form
      id={FORMULARIO_UNIDADE_MEDIDA_ID}
      onSubmit={handleSubmit}
      className="b1 mg-b1-form-grid w-full min-h-0"
      noValidate
      data-testid="b1-form-unidade"
      data-densidade={DENSIDADE_BASE1}
    >
      <B1Field
        label={t("inventory.sigla", "Sigla")}
        required
        span={4}
        hasValue={Boolean(form.sigla?.trim())}
        locked={readOnly}
        disabled={readOnly}
        error={invalidFields.includes("sigla") ? t("inventory.obrigatorio", "Obrigatório") : undefined}
      >
        <input
          type="text"
          value={form.sigla}
          onChange={(e) => handleChange("sigla", e.target.value)}
          placeholder={t("inventory.exKg", "Ex.: KG")}
          className={`${B1_FIELD_CTL_CLS} uppercase font-mono placeholder:normal-case`}
          autoComplete="off"
          readOnly={readOnly}
        />
      </B1Field>
      <B1Field
        label={t("inventory.descricao", "Descrição")}
        required
        span={8}
        hasValue={Boolean(form.descricao?.trim())}
        locked={readOnly}
        disabled={readOnly}
        error={invalidFields.includes("descricao") ? t("inventory.obrigatorio", "Obrigatório") : undefined}
      >
        <input
          type="text"
          value={form.descricao}
          onChange={(e) => handleChange("descricao", e.target.value)}
          placeholder={t("inventory.exQuilograma", "Ex.: Quilograma")}
          className={`${B1_FIELD_CTL_CLS} uppercase placeholder:normal-case`}
          autoComplete="off"
          readOnly={readOnly}
        />
      </B1Field>
      <B1ChaveRow
        label={t("common.ativo", "Ativo")}
        span={6}
        checked={form.ativo}
        onChange={readOnly ? undefined : (v) => handleChange("ativo", v)}
        disabled={readOnly}
        ariaLabel={t("inventory.unidadeAtiva", "Unidade ativa")}
      />
      {!toolbarActions ? (
        <div className="col-span-12">
          <CadastroFormActions
            onCancel={onCancel}
            submitLabel={isExistingRecord ? t("common.atualizar", "Atualizar") : t("common.salvar", "Salvar")}
            isSubmitting={isSubmitting}
          />
        </div>
      ) : null}
    </form>
  );

  return (
    <CadastroFormShell
      embedded={embedded}
      title={isExistingRecord ? t("inventory.editarUnidade", "Editar unidade") : t("common.novaUnidadeDeMedida", "Nova unidade de medida")}
    >
      <div className={embedded ? "mg-b1-record-form" : undefined}>{formBody}</div>
    </CadastroFormShell>
  );
}
