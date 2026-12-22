import React, { useState } from "react";
import B1Field, { B1_FIELD_CTL_CLS, DENSIDADE_BASE1 } from "@/components/cadastro/base1/B1Field";
import { B1ChaveRow } from "@/components/cadastro/base1/Base1Ui";
import CadastroFormShell from "@/components/cadastro/base1/CadastroFormShell";
import CadastroFormActions from "@/components/cadastro/base1/CadastroFormActions";
import { notifyWarning } from "@/lib/maikeNotify";
import B1Select from "@/components/cadastro/base1/B1Select";
import { t } from "@/lib/i18n";

export const FORMULARIO_TIPO_TAREFA_ID = "formulario-tipo-tarefa-base1";

const SELECT_EMPTY = "__VAZIO__";
/** ATIVIDADES-A: "Gera atividade" vazio é uma escolha ("NÃO GERA"), mostrada no campo. */
const NAO_GERA = "__NAO_GERA__";
const UPPERCASE_FIELDS = ["nome_tipo", "descricao"];

export default function FormularioTipoTarefa({
  initialData,
  grupos = [],
  tiposAtividade = [],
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
    nome_tipo: initialData?.nome_tipo || "",
    grupo_atividade_id: initialData?.grupo_atividade_id || "",
    grupo_atividade_nome: initialData?.grupo_atividade_nome || "",
    ativo: initialData?.ativo ?? true,
    descricao: initialData?.descricao || "",
    tipo_atividade_id: initialData?.tipo_atividade_id || "",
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
    const missing = [];
    if (!formData.nome_tipo?.trim()) missing.push("nome_tipo");
    if (!formData.grupo_atividade_id?.trim()) missing.push("grupo_atividade_id");
    if (missing.length) {
      setInvalidFields(missing);
      notifyWarning(t("common.atencao", "Atenção"), t("inventory.preenchaOsCamposObrigatoriosTipoEGrupo", "Preencha os campos obrigatórios: Tipo e Grupo."));
      return;
    }
    const grupo = grupos.find((item) => item.id === formData.grupo_atividade_id);
    onSubmit({
      ...formData,
      nome_tipo: String(formData.nome_tipo || "").toUpperCase(),
      descricao: String(formData.descricao || "").toUpperCase(),
      grupo_atividade_nome: grupo?.nome_grupo || formData.grupo_atividade_nome || "",
      // "NÃO GERA" vai como null (tira o vínculo).
      tipo_atividade_id: formData.tipo_atividade_id || null,
    });
  };

  // ATIVIDADES-A: os tipos de atividade ATIVOS; o gravado, se inativo (ou ainda fora da lista), continua visível.
  const tipoAtividadeGravado = tiposAtividade.find((t) => t.id === formData.tipo_atividade_id);
  const opcoesTipoAtividade = tiposAtividade
    .filter((t) => t.ativo !== false || t.id === formData.tipo_atividade_id)
    .map((t) => ({ id: t.id, nome: `${String(t.nome || "").toUpperCase()}${t.ativo === false ? " (INATIVO)" : ""}` }));
  if (formData.tipo_atividade_id && !tipoAtividadeGravado && initialData?.tipo_atividade_id === formData.tipo_atividade_id) {
    opcoesTipoAtividade.push({
      id: formData.tipo_atividade_id,
      nome: String(initialData?.tipo_atividade_nome || "").toUpperCase(),
    });
  }
  const tipoAtividadeLabel = formData.tipo_atividade_id
    ? opcoesTipoAtividade.find((t) => t.id === formData.tipo_atividade_id)?.nome || ""
    : t("inventory.naoGera", "Não gera");

  const grupoLabel =
    grupos.find((g) => g.id === formData.grupo_atividade_id)?.nome_grupo ||
    formData.grupo_atividade_nome ||
    "";

  const formBody = (
    <form
      id={FORMULARIO_TIPO_TAREFA_ID}
      onSubmit={handleSubmit}
      className="b1 mg-b1-form-grid w-full min-h-0"
      noValidate
      data-testid="b1-form-tipo-tarefa"
      data-densidade={DENSIDADE_BASE1}
    >
      <B1Field
        label={t("inventory.tipoDeTarefa", "Tipo de Tarefa")}
        required
        span={6}
        hasValue={Boolean(formData.nome_tipo?.trim())}
        locked={readOnly}
        disabled={readOnly || isSubmitting}
        error={invalidFields.includes("nome_tipo") ? t("inventory.obrigatorio", "Obrigatório") : undefined}
      >
        <input
          type="text"
          value={formData.nome_tipo}
          onChange={(e) => handleChange("nome_tipo", e.target.value)}
          placeholder={t("inventory.nomeDoTipo", "Nome do tipo")}
          className={`${B1_FIELD_CTL_CLS} uppercase`}
          readOnly={readOnly}
        />
      </B1Field>

      <B1Field
        label={t("inventory.grupo", "Grupo")}
        required
        span={6}
        hasValue={Boolean(formData.grupo_atividade_id)}
        locked={readOnly}
        disabled={readOnly || isSubmitting}
        error={invalidFields.includes("grupo_atividade_id") ? t("inventory.obrigatorio", "Obrigatório") : undefined}
      >
        {readOnly ? (
          <input type="text" readOnly value={grupoLabel.toUpperCase()} className={B1_FIELD_CTL_CLS} />
        ) : (
          <B1Select
            value={formData.grupo_atividade_id || ""}
            onChange={(e) =>
              handleChange("grupo_atividade_id", e.target.value === SELECT_EMPTY ? "" : e.target.value)
            }
            className={B1_FIELD_CTL_CLS}
          >
            <option value="">{t("common.selecione", "Selecione")}</option>
            {grupos.map((grupo) => (
              <option key={grupo.id} value={grupo.id}>
                {String(grupo.nome_grupo || "").toUpperCase()}
                {grupo.ativo === false ? t("inventory.inativo", " (INATIVO)") : ""}
              </option>
            ))}
          </B1Select>
        )}
      </B1Field>

      <B1Field
        label={t("inventory.geraAtividade", "Gera atividade")}
        span={6}
        hasValue
        locked={readOnly}
        disabled={readOnly || isSubmitting}
      >
        {readOnly ? (
          <input type="text" readOnly value={tipoAtividadeLabel} className={B1_FIELD_CTL_CLS} />
        ) : (
          <B1Select
            value={formData.tipo_atividade_id || NAO_GERA}
            onChange={(e) => handleChange("tipo_atividade_id", e.target.value === NAO_GERA ? "" : e.target.value)}
            className={B1_FIELD_CTL_CLS}
            aria-label={t("inventory.geraAtividade", "Gera atividade")}
          >
            <option value={NAO_GERA}>{t("inventory.naoGera", "Não gera")}</option>
            {opcoesTipoAtividade.map((tipo) => (
              <option key={tipo.id} value={tipo.id}>
                {tipo.nome}
              </option>
            ))}
          </B1Select>
        )}
      </B1Field>

      <B1ChaveRow
        label={t("common.ativo", "Ativo")}
        span={6}
        checked={formData.ativo}
        onChange={readOnly ? undefined : (v) => handleChange("ativo", v)}
        disabled={readOnly || isSubmitting}
        ariaLabel={t("inventory.tipoAtivo", "Tipo ativo")}
      />

      <B1Field
        label={t("inventory.descricao", "Descrição")}
        span={12}
        hasValue={Boolean(formData.descricao?.trim())}
        locked={readOnly}
        disabled={readOnly || isSubmitting}
      >
        <textarea
          value={formData.descricao}
          onChange={(e) => handleChange("descricao", e.target.value)}
          placeholder={t("inventory.descricaoDoTipo", "Descrição do tipo")}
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
      title={isEditing ? t("inventory.editarTipoDeTarefa", "Editar Tipo de Tarefa") : t("inventory.novoTipoDeTarefa", "Novo Tipo de Tarefa")}
    >
      {formBody}
    </CadastroFormShell>
  );
}
