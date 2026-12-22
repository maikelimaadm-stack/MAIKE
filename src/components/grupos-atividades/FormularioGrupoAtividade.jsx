import React, { useState } from "react";
import B1Field, { B1_FIELD_CTL_CLS, DENSIDADE_BASE1 } from "@/components/cadastro/base1/B1Field";
import { B1ChaveRow } from "@/components/cadastro/base1/Base1Ui";
import CadastroFormShell from "@/components/cadastro/base1/CadastroFormShell";
import CadastroFormActions from "@/components/cadastro/base1/CadastroFormActions";
import { notifyWarning } from "@/lib/maikeNotify";
import { t } from "@/lib/i18n";

export const FORMULARIO_GRUPO_ATIVIDADE_ID = "formulario-grupo-atividade-base1";

const UPPERCASE_FIELDS = ["nome_grupo", "descricao", "observacoes"];

export default function FormularioGrupoAtividade({
  initialData,
  isEditing,
  onSubmit,
  onCancel,
  variant = "card",
  toolbarActions = false,
  isSubmitting = false,
  readOnly = false,
}) {
  const embedded = variant === "embedded";
  const isExistingRecord = Boolean(initialData?.id);
  const [invalidFields, setInvalidFields] = useState([]);
  const [formData, setFormData] = useState(() => ({
    nome_grupo: initialData?.nome_grupo || "",
    ativo: initialData?.ativo ?? true,
    descricao: initialData?.descricao || "",
    observacoes: initialData?.observacoes || "",
  }));

  const handleChange = (field, value) => {
    const normalizedValue =
      UPPERCASE_FIELDS.includes(field) && typeof value === "string" ? value.toUpperCase() : value;
    setInvalidFields((prev) => prev.filter((f) => f !== field));
    setFormData((prev) => ({ ...prev, [field]: normalizedValue }));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (readOnly) return;
    if (!formData.nome_grupo?.trim()) {
      setInvalidFields(["nome_grupo"]);
      notifyWarning(t("common.atencao", "Atenção"), t("inventory.preenchaOCampoObrigatorioNomeDoGrupo", "Preencha o campo obrigatório: Nome do Grupo."));
      return;
    }
    onSubmit({
      ...formData,
      nome_grupo: String(formData.nome_grupo || "").toUpperCase(),
      descricao: String(formData.descricao || "").toUpperCase(),
      observacoes: String(formData.observacoes || "").toUpperCase(),
    });
  };

  const formBody = (
    <form
      id={FORMULARIO_GRUPO_ATIVIDADE_ID}
      onSubmit={handleSubmit}
      className="b1 mg-b1-form-grid w-full min-h-0"
      noValidate
      data-testid="b1-form-grupo-atividade"
      data-densidade={DENSIDADE_BASE1}
    >
      <B1Field
        label={t("inventory.nomeDoGrupo2", "Nome do Grupo")}
        required
        span={6}
        hasValue={Boolean(formData.nome_grupo?.trim())}
        locked={readOnly}
        disabled={readOnly || isSubmitting}
        error={invalidFields.includes("nome_grupo") ? t("inventory.obrigatorio", "Obrigatório") : undefined}
      >
        <input
          type="text"
          value={formData.nome_grupo}
          onChange={(e) => handleChange("nome_grupo", e.target.value)}
          placeholder={t("inventory.nomeDoGrupo", "Nome do grupo")}
          className={`${B1_FIELD_CTL_CLS} uppercase`}
          readOnly={readOnly}
          data-field="nome_grupo"
        />
      </B1Field>

      <B1ChaveRow
        label={t("common.ativo", "Ativo")}
        span={6}
        checked={formData.ativo}
        onChange={readOnly ? undefined : (v) => handleChange("ativo", v)}
        disabled={readOnly || isSubmitting}
        ariaLabel={t("inventory.grupoAtivo", "Grupo ativo")}
      />

      <B1Field
        label={t("inventory.descricao", "Descrição")}
        span={6}
        hasValue={Boolean(formData.descricao?.trim())}
        locked={readOnly}
        disabled={readOnly || isSubmitting}
      >
        <textarea
          value={formData.descricao}
          onChange={(e) => handleChange("descricao", e.target.value)}
          placeholder={t("inventory.descricaoDoGrupo", "Descrição do grupo")}
          className={`${B1_FIELD_CTL_CLS} uppercase min-h-[3rem] resize-y`}
          rows={2}
          readOnly={readOnly}
        />
      </B1Field>

      <B1Field
        label={t("common.observacoes", "Observações")}
        span={6}
        hasValue={Boolean(formData.observacoes?.trim())}
        locked={readOnly}
        disabled={readOnly || isSubmitting}
      >
        <textarea
          value={formData.observacoes}
          onChange={(e) => handleChange("observacoes", e.target.value)}
          placeholder={t("inventory.observacoesGerais2", "Observações gerais...")}
          className={`${B1_FIELD_CTL_CLS} uppercase min-h-[3rem] resize-y`}
          rows={2}
          readOnly={readOnly}
        />
      </B1Field>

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
      title={isEditing ? t("inventory.editarGrupoDeAtividades", "Editar Grupo de Atividades") : t("inventory.novoGrupoDeAtividades", "Novo Grupo de Atividades")}
    >
      {formBody}
    </CadastroFormShell>
  );
}
