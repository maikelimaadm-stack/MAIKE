import React, { useRef, useState } from "react";
import B1Field, { B1_FIELD_CTL_CLS, DENSIDADE_BASE1 } from "@/components/cadastro/base1/B1Field";
import { B1ChaveRow } from "@/components/cadastro/base1/Base1Ui";
import SecaoMaisCampos from "@/components/cadastro/base1/SecaoMaisCampos";
import CadastroFormShell from "@/components/cadastro/base1/CadastroFormShell";
import CadastroFormActions from "@/components/cadastro/base1/CadastroFormActions";
import { notifyWarning } from "@/lib/maikeNotify";
import { t } from "@/lib/i18n";

export const FORMULARIO_LOCAL_ESTOQUE_ID = "formulario-local-estoque-base1";

export default function FormularioLocalEstoque({
  onSubmit,
  onCancel,
  initialData,
  variant = "card",
  toolbarActions = false,
  isSubmitting = false,
  readOnly = false,
  mais = null,
}) {
  const isExistingRecord = Boolean(initialData?.id);
  const embedded = variant === "embedded";
  const [form, setForm] = useState(() => ({
    nome: initialData?.nome || "",
    descricao: initialData?.descricao || "",
    capacidade: initialData?.capacidade || "",
    ativo: initialData?.ativo !== false,
  }));
  const [invalidFields, setInvalidFields] = useState([]);
  const maisRef = useRef(/** @type {import("@/components/makStudio/maisCampos").ControleDoBloco|null} */ (null));

  const handleChange = (field, value) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    setInvalidFields((prev) => prev.filter((f) => f !== field));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const missing = [];
    if (!form.nome?.trim()) missing.push("nome");
    // D-PROD-774: o que falta nos campos criados já fica vermelho lá; o conjunto só vai no envio se algo mudou.
    const doStudio = maisRef.current ? maisRef.current.conferir() : {};
    if (missing.length || !doStudio) {
      setInvalidFields(missing);
      notifyWarning(t("common.atencao", "Atenção"), missing.length ? t("inventory.preenchaOCampoObrigatorioNome", "Preencha o campo obrigatório: Nome.") : t("inventory.reviseOsCamposDestacados", "Revise os campos destacados."));
      return;
    }
    onSubmit({
      nome: form.nome.toUpperCase(),
      descricao: form.descricao?.trim() ? form.descricao.toUpperCase() : undefined,
      capacidade: form.capacidade?.trim() ? form.capacidade.toUpperCase() : undefined,
      ativo: form.ativo,
      ...doStudio,
    });
  };

  const formBody = (
    <form
      id={FORMULARIO_LOCAL_ESTOQUE_ID}
      onSubmit={handleSubmit}
      className="b1 mg-b1-form-grid w-full min-h-0"
      noValidate
      data-testid="b1-form-local-estoque"
      data-densidade={DENSIDADE_BASE1}
    >
      <B1Field
        label={t("common.nome", "Nome")}
        required
        span={4}
        hasValue={Boolean(form.nome?.trim())}
        locked={readOnly}
        disabled={readOnly}
        error={invalidFields.includes("nome") ? t("inventory.obrigatorio", "Obrigatório") : undefined}
      >
        <input
          type="text"
          value={form.nome}
          onChange={(e) => handleChange("nome", e.target.value)}
          placeholder={t("inventory.exGalpao1", "Ex.: Galpão 1")}
          className={`${B1_FIELD_CTL_CLS} uppercase placeholder:normal-case`}
          autoComplete="off"
          readOnly={readOnly}
        />
      </B1Field>
      <B1Field label={t("inventory.capacidade", "Capacidade")} span={4} hasValue={Boolean(form.capacidade?.trim())} locked={readOnly} disabled={readOnly}>
        <input
          type="text"
          value={form.capacidade}
          onChange={(e) => handleChange("capacidade", e.target.value)}
          placeholder={t("inventory.ex500Sacas", "Ex.: 500 sacas")}
          className={`${B1_FIELD_CTL_CLS} uppercase placeholder:normal-case`}
          autoComplete="off"
          readOnly={readOnly}
        />
      </B1Field>
      <B1Field label={t("inventory.descricao", "Descrição")} span={4} hasValue={Boolean(form.descricao?.trim())} locked={readOnly} disabled={readOnly}>
        <textarea
          value={form.descricao}
          onChange={(e) => handleChange("descricao", e.target.value)}
          className={`${B1_FIELD_CTL_CLS} uppercase min-h-[2.5rem] resize-y`}
          rows={2}
          readOnly={readOnly}
        />
      </B1Field>
      <B1ChaveRow
        label={t("common.ativo", "Ativo")}
        span={6}
        checked={form.ativo}
        onChange={readOnly ? undefined : (v) => handleChange("ativo", v)}
        disabled={readOnly}
        ariaLabel={t("inventory.localAtivo", "Local ativo")}
      />
      <SecaoMaisCampos mais={mais} registro={initialData ?? null} editando={!readOnly} controle={maisRef} />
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
      title={isExistingRecord ? t("inventory.editarLocal", "Editar local") : t("inventory.novoLocalDeEstoque", "Novo local de estoque")}
    >
      <div className={embedded ? "mg-b1-record-form" : undefined}>{formBody}</div>
    </CadastroFormShell>
  );
}
