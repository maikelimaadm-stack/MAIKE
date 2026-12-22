import React, { useState } from "react";
import B1Field, { B1_FIELD_CTL_CLS, DENSIDADE_BASE1 } from "@/components/cadastro/base1/B1Field";
import { B1ChaveRow } from "@/components/cadastro/base1/Base1Ui";
import CadastroFormShell from "@/components/cadastro/base1/CadastroFormShell";
import CadastroFormActions from "@/components/cadastro/base1/CadastroFormActions";
import { notifyWarning } from "@/lib/maikeNotify";
import { t } from "@/lib/i18n";

export const FORMULARIO_MARCA_ID = "formulario-marca-base1";

export default function FormularioMarca({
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
    nome: initialData?.nome || "",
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
    if (!form.nome?.trim()) {
      setInvalidFields(["nome"]);
      notifyWarning(t("common.atencao", "Atenção"), t("inventory.preenchaOCampoObrigatorioNome", "Preencha o campo obrigatório: Nome."));
      return;
    }
    onSubmit({
      nome: form.nome.toUpperCase(),
      descricao: form.descricao?.toUpperCase() || undefined,
      ativo: form.ativo,
    });
  };

  const formBody = (
    <form
      id={FORMULARIO_MARCA_ID}
      onSubmit={handleSubmit}
      className="b1 mg-b1-form-grid w-full min-h-0"
      noValidate
      data-testid="b1-form"
      data-densidade={DENSIDADE_BASE1}
    >
      <B1Field
        label={t("common.nome", "Nome")}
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
          className={B1_FIELD_CTL_CLS}
          autoComplete="off"
          readOnly={readOnly}
        />
      </B1Field>
      <B1Field
        label={t("inventory.descricao", "Descrição")}
        span={6}
        hasValue={Boolean(form.descricao?.trim())}
        locked={readOnly}
        disabled={readOnly}
      >
        <input
          type="text"
          value={form.descricao}
          onChange={(e) => handleChange("descricao", e.target.value)}
          className={B1_FIELD_CTL_CLS}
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
        ariaLabel={t("inventory.marcaAtiva", "Marca ativa")}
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
    <CadastroFormShell embedded={embedded} title={isExistingRecord ? t("inventory.editarMarca", "Editar Marca") : t("inventory.novaMarca", "Nova Marca")}>
      <div className={embedded ? "mg-b1-record-form" : undefined}>{formBody}</div>
    </CadastroFormShell>
  );
}
