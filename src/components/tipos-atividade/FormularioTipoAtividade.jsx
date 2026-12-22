import React, { useState } from "react";
import B1Field, { B1_FIELD_CTL_CLS, B1TituloGrupo, DENSIDADE_BASE1 } from "@/components/cadastro/base1/B1Field";
import { B1ChaveRow } from "@/components/cadastro/base1/Base1Ui";
import CadastroFormShell from "@/components/cadastro/base1/CadastroFormShell";
import CadastroFormActions from "@/components/cadastro/base1/CadastroFormActions";
import { notifyWarning } from "@/lib/maikeNotify";
import B1Select from "@/components/cadastro/base1/B1Select";
import {
  MEDIDO_EM_OPCOES,
  MEDIDO_EM_PADRAO,
  VALE_PARA_OPCOES,
  VALE_PARA_PADRAO,
  erroDosDiasDeCarencia,
  rotuloMedidoEm,
  rotuloValePara,
} from "@/components/tipos-atividade/opcoesTipoAtividade";
import { t } from "@/lib/i18n";

export const FORMULARIO_TIPO_ATIVIDADE_ID = "formulario-tipo-atividade-base1";

const SELECT_EMPTY = "__VAZIO__";
const UPPERCASE_FIELDS = ["nome", "descricao"];

export default function FormularioTipoAtividade({
  initialData,
  grupos = [],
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
  const [invalidFields, setInvalidFields] = useState(/** @type {string[]} */ ([]));
  const [formData, setFormData] = useState(() => ({
    nome: initialData?.nome || "",
    grupo_atividade_id: initialData?.grupo_atividade_id || "",
    grupo_atividade_nome: initialData?.grupo_atividade_nome || "",
    vale_para: initialData?.vale_para || VALE_PARA_PADRAO,
    medido_em: initialData?.medido_em || MEDIDO_EM_PADRAO,
    pede_produto: initialData?.pede_produto === true,
    pede_maquina: initialData?.pede_maquina === true,
    pede_mao_de_obra: initialData?.pede_mao_de_obra === true,
    tem_carencia: initialData?.tem_carencia === true,
    dias_carencia: initialData?.dias_carencia ? String(initialData.dias_carencia) : "",
    ativo: initialData?.ativo ?? true,
    descricao: initialData?.descricao || "",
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
    if (!formData.nome?.trim()) missing.push("nome");
    if (!formData.grupo_atividade_id?.trim()) missing.push("grupo_atividade_id");
    if (missing.length) {
      setInvalidFields(missing);
      notifyWarning(t("common.atencao", "Atenção"), t("inventory.preenchaOsCamposObrigatoriosNomeEGrupo", "Preencha os campos obrigatórios: Nome e Grupo."));
      return;
    }
    if (formData.tem_carencia && erroDosDiasDeCarencia(formData.dias_carencia)) {
      setInvalidFields(["dias_carencia"]);
      notifyWarning(t("common.atencao", "Atenção"), t("inventory.comCarenciaInformeOsDiasDe1", "Com carência, informe os dias (de 1 a 365)."));
      return;
    }
    const grupo = grupos.find((item) => item.id === formData.grupo_atividade_id);
    onSubmit({
      ...formData,
      nome: String(formData.nome || "").toUpperCase(),
      descricao: String(formData.descricao || "").toUpperCase(),
      // Sem carência, os dias saem (null apaga o que estava gravado).
      dias_carencia: formData.tem_carencia ? Number(formData.dias_carencia) : null,
      grupo_atividade_nome: grupo?.nome_grupo || formData.grupo_atividade_nome || "",
    });
  };

  const grupoLabel =
    grupos.find((g) => g.id === formData.grupo_atividade_id)?.nome_grupo ||
    formData.grupo_atividade_nome ||
    "";

  const chave = (campo, label) => (
    <B1ChaveRow
      label={label}
      span={4}
      checked={formData[campo]}
      onChange={readOnly ? undefined : (v) => handleChange(campo, v)}
      disabled={readOnly || isSubmitting}
      ariaLabel={t("inventory.pede", "Pede {{label}}", { label: label.toLowerCase() })}
    />
  );

  const formBody = (
    <form
      id={FORMULARIO_TIPO_ATIVIDADE_ID}
      onSubmit={handleSubmit}
      className="b1 mg-b1-form-grid w-full min-h-0"
      noValidate
      data-testid="b1-form-tipo-atividade"
      data-densidade={DENSIDADE_BASE1}
    >
      <B1Field
        label={t("common.nome", "Nome")}
        required
        span={6}
        hasValue={Boolean(formData.nome?.trim())}
        locked={readOnly}
        disabled={readOnly || isSubmitting}
        error={invalidFields.includes("nome") ? t("inventory.obrigatorio", "Obrigatório") : undefined}
      >
        <input
          type="text"
          value={formData.nome}
          onChange={(e) => handleChange("nome", e.target.value)}
          placeholder={t("inventory.nomeDoTipoDeAtividade", "Nome do tipo de atividade")}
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
            aria-label={t("inventory.grupo", "Grupo")}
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

      <B1Field label={t("inventory.valePara", "Vale para")} span={6} hasValue locked={readOnly} disabled={readOnly || isSubmitting}>
        {readOnly ? (
          <input type="text" readOnly value={rotuloValePara(formData.vale_para)} className={B1_FIELD_CTL_CLS} />
        ) : (
          <B1Select
            value={formData.vale_para}
            onChange={(e) => handleChange("vale_para", e.target.value)}
            className={B1_FIELD_CTL_CLS}
            aria-label={t("inventory.valePara", "Vale para")}
          >
            {VALE_PARA_OPCOES.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </B1Select>
        )}
      </B1Field>

      <B1Field label={t("inventory.medidoEm", "Medido em")} span={6} hasValue locked={readOnly} disabled={readOnly || isSubmitting}>
        {readOnly ? (
          <input type="text" readOnly value={rotuloMedidoEm(formData.medido_em)} className={B1_FIELD_CTL_CLS} />
        ) : (
          <B1Select
            value={formData.medido_em}
            onChange={(e) => handleChange("medido_em", e.target.value)}
            className={B1_FIELD_CTL_CLS}
            aria-label={t("inventory.medidoEm", "Medido em")}
          >
            {MEDIDO_EM_OPCOES.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </B1Select>
        )}
      </B1Field>

      <B1TituloGrupo titulo={t("inventory.oLancamentoPede", "O lançamento pede")} secao />
      {chave("pede_produto", t("inventory.produto", "Produto"))}
      {chave("pede_maquina", t("inventory.maquina", "Máquina"))}
      {chave("pede_mao_de_obra", t("activities.maoDeObra", "Mão de obra"))}

      <B1ChaveRow
        label={t("inventory.carencia", "Carência")}
        span={6}
        checked={formData.tem_carencia}
        onChange={
          readOnly
            ? undefined
            : (v) => {
                handleChange("tem_carencia", v);
                if (!v) handleChange("dias_carencia", "");
              }
        }
        disabled={readOnly || isSubmitting}
        ariaLabel={t("inventory.temCarencia", "Tem carência")}
      />
      {formData.tem_carencia ? (
        <B1Field
          label={t("common.dias", "Dias")}
          required
          span={6}
          hasValue={Boolean(String(formData.dias_carencia ?? "").trim())}
          locked={readOnly}
          disabled={readOnly || isSubmitting}
          error={invalidFields.includes("dias_carencia") ? erroDosDiasDeCarencia(formData.dias_carencia) || undefined : undefined}
          dica={<p className="mt-1 px-1 text-[12px] text-[var(--ds-texto-2)]">{t("inventory.de1A365Dias", "de 1 a 365 dias")}</p>}
        >
          <input
            type="text"
            inputMode="numeric"
            value={formData.dias_carencia}
            onChange={(e) => handleChange("dias_carencia", e.target.value.replace(/[^0-9]/g, "").slice(0, 3))}
            placeholder={t("inventory.ex30", "Ex.: 30")}
            className={`${B1_FIELD_CTL_CLS} text-right tabular-nums`}
            readOnly={readOnly}
            aria-label={t("inventory.diasDeCarencia", "Dias de carência")}
            aria-invalid={invalidFields.includes("dias_carencia")}
          />
        </B1Field>
      ) : null}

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
          placeholder={t("inventory.descricaoDoTipoDeAtividade", "Descrição do tipo de atividade")}
          className={`${B1_FIELD_CTL_CLS} uppercase min-h-[3rem] resize-y`}
          rows={2}
          readOnly={readOnly}
        />
      </B1Field>

      <B1ChaveRow
        label={t("common.ativo", "Ativo")}
        span={6}
        checked={formData.ativo}
        onChange={readOnly ? undefined : (v) => handleChange("ativo", v)}
        disabled={readOnly || isSubmitting}
        ariaLabel={t("inventory.tipoDeAtividadeAtivo", "Tipo de atividade ativo")}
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
      title={isEditing ? t("inventory.editarTipoDeAtividade", "Editar Tipo de Atividade") : t("inventory.novoTipoDeAtividade", "Novo Tipo de Atividade")}
    >
      {formBody}
    </CadastroFormShell>
  );
}
