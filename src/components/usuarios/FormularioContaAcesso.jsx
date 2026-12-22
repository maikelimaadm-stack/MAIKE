import React, { useState } from "react";
import B1Field, { B1_FIELD_CTL_CLS, DENSIDADE_BASE1 } from "@/components/cadastro/base1/B1Field";
import { B1ChaveRow } from "@/components/cadastro/base1/Base1Ui";
import CadastroFormShell from "@/components/cadastro/base1/CadastroFormShell";
import CadastroFormActions from "@/components/cadastro/base1/CadastroFormActions";
import { toast } from "sonner";
import { t } from "@/lib/i18n";

export const FORMULARIO_CONTA_ACESSO_ID = "formulario-conta-acesso-base1";

export default function FormularioContaAcesso({
  onSubmit,
  onCancel,
  initialData,
  variant = "card",
  toolbarActions = false,
  isSubmitting = false,
  readOnly = false,
  ehPropriaConta = false,
}) {
  const embedded = variant === "embedded";
  const isEditing = Boolean(initialData?.id);
  const [form, setForm] = useState(() => ({
    nome: initialData?.nome || initialData?.full_name || "",
    login: initialData?.login || initialData?.email || "",
    senha: "",
    nova_senha: "",
    senha_atual: "",
    ativo: initialData?.ativo !== false,
  }));
  const [invalidFields, setInvalidFields] = useState([]);

  const handleChange = (field, value) => {
    if (readOnly) return;
    setForm((prev) => ({ ...prev, [field]: value }));
    setInvalidFields((prev) => prev.filter((f) => f !== field));
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (readOnly) return;
    const invalid = [];
    if (!form.nome?.trim()) invalid.push("nome");
    if (!isEditing) {
      if (!form.login?.trim()) invalid.push("login");
      if (!form.senha || form.senha.length < 8) invalid.push("senha");
    } else if (form.nova_senha && form.nova_senha.length < 8) {
      invalid.push("nova_senha");
    } else if (form.nova_senha && ehPropriaConta && !form.senha_atual) {
      // PR145-R4: o servidor exige a senha atual para trocar a PRÓPRIA senha.
      invalid.push("senha_atual");
    }
    if (invalid.length) {
      setInvalidFields(invalid);
      toast.error(t("inventory.preenchaOsCamposObrigatoriosASenhaPrecisa", "Preencha os campos obrigatórios. A senha precisa ter pelo menos 8 caracteres."));
      return;
    }

    if (isEditing) {
      const patch = { nome: form.nome.trim(), ativo: form.ativo };
      if (form.nova_senha) patch.nova_senha = form.nova_senha;
      if (form.nova_senha && ehPropriaConta) patch.senha_atual = form.senha_atual;
      onSubmit(patch);
      setForm((prev) => ({ ...prev, senha: "", nova_senha: "", senha_atual: "" }));
      return;
    }

    onSubmit({
      nome: form.nome.trim(),
      login: form.login.trim(),
      senha: form.senha,
    });
    setForm((prev) => ({ ...prev, senha: "" }));
  };

  const fieldError = (name) => (invalidFields.includes(name) ? "invalid" : undefined);

  const loginField = isEditing ? (
    <B1Field label={t("inventory.loginImutavel", "Login (imutável)")} locked>
      <input
        type="text"
        readOnly
        value={form.login}
        className={`${B1_FIELD_CTL_CLS} font-mono opacity-80`}
        tabIndex={-1}
      />
    </B1Field>
  ) : (
    <B1Field label={t("inventory.loginUsuario", "Login (usuário)")} required error={fieldError("login")} disabled={readOnly} hasValue={Boolean(form.login)}>
      <input
        type="text"
        value={form.login}
        onChange={(e) => handleChange("login", e.target.value)}
        placeholder={t("inventory.identificadorDeEntrada", "Identificador de entrada")}
        className={B1_FIELD_CTL_CLS}
        autoComplete="off"
        readOnly={readOnly}
        disabled={readOnly}
      />
    </B1Field>
  );

  return (
    <CadastroFormShell
      embedded={embedded}
      title={isEditing ? t("inventory.editarConta", "Editar conta") : t("inventory.novaConta", "Nova conta")}
      subtitle={t("inventory.loginESenhaDaEntradaDoMak", "Login e senha da entrada do MAK Gestão. Permissões de menu ficam em Administração › Permissões.")}
    >
      <form id={FORMULARIO_CONTA_ACESSO_ID} onSubmit={handleSubmit} className="b1 mg-b1-form-grid w-full min-h-0" data-densidade={DENSIDADE_BASE1}>
        <B1Field label={t("common.nome", "Nome")} required error={fieldError("nome")} disabled={readOnly}>
          <input
            type="text"
            value={form.nome}
            onChange={(e) => handleChange("nome", e.target.value)}
            placeholder={t("inventory.nomeDeExibicao", "Nome de exibição")}
            className={B1_FIELD_CTL_CLS}
            readOnly={readOnly}
            disabled={readOnly}
          />
        </B1Field>
        {loginField}
        {!isEditing ? (
          <B1Field label={t("inventory.senhaInicial", "Senha inicial")} required error={fieldError("senha")} disabled={readOnly}>
            <input
              type="password"
              value={form.senha}
              onChange={(e) => handleChange("senha", e.target.value)}
              placeholder={t("inventory.minimo8Caracteres", "Mínimo 8 caracteres")}
              className={B1_FIELD_CTL_CLS}
              autoComplete="new-password"
              readOnly={readOnly}
              disabled={readOnly}
            />
          </B1Field>
        ) : (
          <B1Field label={t("inventory.novaSenhaOpcional", "Nova senha (opcional)")} error={fieldError("nova_senha")} disabled={readOnly}>
            <input
              type="password"
              value={form.nova_senha}
              onChange={(e) => handleChange("nova_senha", e.target.value)}
              placeholder={t("inventory.deixeEmBrancoParaManter", "Deixe em branco para manter")}
              className={B1_FIELD_CTL_CLS}
              autoComplete="new-password"
              readOnly={readOnly}
              disabled={readOnly}
            />
          </B1Field>
        )}
        {isEditing && ehPropriaConta && form.nova_senha ? (
          <B1Field label={t("inventory.senhaAtual", "Senha atual")} required error={fieldError("senha_atual")} disabled={readOnly}>
            <input
              type="password"
              value={form.senha_atual}
              onChange={(e) => handleChange("senha_atual", e.target.value)}
              placeholder={t("inventory.necessariaParaTrocarASuaSenha", "Necessária para trocar a sua senha")}
              className={B1_FIELD_CTL_CLS}
              autoComplete="current-password"
              readOnly={readOnly}
              disabled={readOnly}
            />
          </B1Field>
        ) : null}
        {isEditing ? (
          <B1ChaveRow
            label={t("inventory.contaAtiva", "Conta ativa")}
            span={6}
            checked={form.ativo}
            onChange={(checked) => handleChange("ativo", checked)}
            disabled={readOnly}
          />
        ) : null}
        {!toolbarActions ? (
          <div className="col-span-12">
            <CadastroFormActions
              onCancel={onCancel}
              submitLabel={isEditing ? t("inventory.salvarConta", "Salvar conta") : t("inventory.criarConta", "Criar conta")}
              isSubmitting={isSubmitting}
            />
          </div>
        ) : null}
      </form>
    </CadastroFormShell>
  );
}
