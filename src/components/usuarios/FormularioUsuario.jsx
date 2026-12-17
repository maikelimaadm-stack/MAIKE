import React, { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { CADASTRO_INPUT_CLS, CADASTRO_SELECT_CLS } from "@/components/cadastro/base1/CadastroFormField";
import CadastroFormShell from "@/components/cadastro/base1/CadastroFormShell";
import CadastroFormActions from "@/components/cadastro/base1/CadastroFormActions";

const NOME_INPUT_CLS = `${CADASTRO_INPUT_CLS} w-full px-2 uppercase`;

/** Campo flutuante Base1 (rótulo dentro) — D-PROD-88. */
const FL = LancField;
const SELECT_CLS = CADASTRO_SELECT_CLS;
/** Mostra o texto guardado em maiúsculas com só a primeira letra grande (D-PROD-555; o texto não muda). */
const CAIXA_NORMAL = "inline-block lowercase first-letter:uppercase";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/cadastro/base1/SelectDoMotor";
import { Badge } from "@/components/ui/badge";
import { Shield, Lock } from "lucide-react";
import { toast } from "sonner";
import ConfiguracaoPermissoesTelas from "@/components/usuarios/ConfiguracaoPermissoesTelas";
import { DEFAULT_MENU, getPermissionModules } from "@/lib/menuConfig";
import { DEFAULT_MAPA_GERAL_PERMISSIONS, normalizeMapaGeralPermissions } from "@/lib/mapaGeralPermissions";
import { createRestrictedPagePermission } from "@/lib/permissions";
import { getUserDisplayName, isExcludedSystemUser } from "@/lib/userDisplayName";
import LancField from "@/components/cadastro/base1/LancField";
import SimNao from "@/components/common/SimNao";

// D-PROD-595: os módulos do menu e as permissões sem tela (chat do MAK IA).
const MENU_MODULES = getPermissionModules(DEFAULT_MENU);
const RESTRICTED_MAPA_GERAL_PERMISSIONS = Object.fromEntries(
  Object.keys(DEFAULT_MAPA_GERAL_PERMISSIONS).map((key) => [key, false])
);
const RESTRICTED_PAGE_PERMISSIONS = MENU_MODULES.flatMap((module) =>
  module.pages.map((page) => createRestrictedPagePermission(module.id, module.title, page))
);

const createInitialFormData = (initialData) => ({
  user_email: initialData?.user_email || initialData?.email || "",
  user_nome: initialData?.user_nome || initialData?.nome || initialData?.full_name || "",
  modulos_permitidos: initialData?.modulos_permitidos || [],
  permissoes_telas: initialData?.permissoes_telas || RESTRICTED_PAGE_PERMISSIONS,
  mobile_menu_ids: initialData?.mobile_menu_ids || [],
  is_admin: initialData?.is_admin || false,
  // R2: a mesma regra da aplicação (servidor e mapa). Antes o formulário
  // mesclava os padrões `true`: editar um registro antigo sem a chave de ação
  // gravava a ação como LIGADA sem o administrador ter marcado.
  mapa_geral_permissoes: initialData?.mapa_geral_permissoes
    ? normalizeMapaGeralPermissions(initialData.mapa_geral_permissoes)
    : RESTRICTED_MAPA_GERAL_PERMISSIONS,
});

export default function FormularioUsuario({ onSubmit, onCancel, initialData, usuarios }) {
  const [formData, setFormData] = useState(createInitialFormData(initialData));

  const usuariosDisponiveis = useMemo(
    () => usuarios.filter((user) => user.email && !isExcludedSystemUser(user)),
    [usuarios]
  );

  const handleChange = (field, value) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const handleSubmit = (e) => {
    e.preventDefault();

    if (!formData.user_email?.trim()) {
      toast.error("Selecione um usuário.");
      return;
    }

    if (!formData.user_nome?.trim()) {
      toast.error("Informe o nome do usuário.");
      return;
    }

    onSubmit(formData);
  };

  return (
    <motion.div initial={{ opacity: 0, y: -20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -20 }}>
      <CadastroFormShell
        embedded
        title={initialData?.user_email ? "Editar permissões" : "Configurar permissões de usuário"}
      >
          <form onSubmit={handleSubmit} className="space-y-3">
            <FL label="Usuário" required>
              <Select
                value={formData.user_email}
                onValueChange={(value) => {
                  const selectedUser = usuariosDisponiveis.find((user) => user.email === value);
                  setFormData((prev) => ({
                    ...prev,
                    user_email: value,
                    user_nome: prev.user_nome || getUserDisplayName(selectedUser),
                  }));
                }}
                disabled={!!initialData?.user_email}
              >
                <SelectTrigger className={`${SELECT_CLS} uppercase`}>
                  <SelectValue placeholder="Selecione um usuário" />
                </SelectTrigger>
                <SelectContent>
                  {usuariosDisponiveis.map((user) => (
                    <SelectItem key={user.email} value={user.email} className="text-xs uppercase">
                      {getUserDisplayName(user)} ({user.email})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </FL>

            <FL label="Nome do usuário" required>
              <input
                type="text"
                value={formData.user_nome}
                onChange={(e) => handleChange("user_nome", e.target.value.toUpperCase())}
                className={NOME_INPUT_CLS}
                placeholder="Nome exibido no sistema"
                style={{ textTransform: "uppercase" }}
              />
            </FL>

            {/* D-PROD-555: o nível de acesso é um grupo da lista de ajustes, nas cores do tema. */}
            <section className="mk-fm__secao" aria-label="Nível de acesso">
              <div className="mk-fm__titulo flex items-center gap-2">
                <Lock className="w-3.5 h-3.5" aria-hidden="true" />
                NÍVEL DE ACESSO
              </div>

              <div className="mk-fm__grupo">
                <label className="mk-simnao mk-fm__linha">
                  <SimNao
                    checked={Boolean(formData.is_admin)}
                    onChange={(v) => handleChange("is_admin", v)}
                    ariaLabel="Administrador"
                    caixa={<Checkbox checked={formData.is_admin} onCheckedChange={(checked) => handleChange("is_admin", checked)} />}
                  />
                  <div className="mk-fm__textos">
                    <div className="flex items-center gap-2">
                      <Badge tom="info">
                        <Shield className="w-3 h-3" aria-hidden="true" />
                        <span className={CAIXA_NORMAL}>ADMINISTRADOR</span>
                      </Badge>
                    </div>
                    <p className={`mk-fm__sub mt-1 ${CAIXA_NORMAL}`}>ACESSO TOTAL A MÓDULOS, TELAS, AÇÕES E MENU MOBILE</p>
                  </div>
                </label>
              </div>
            </section>

            {!formData.is_admin && (
              <ConfiguracaoPermissoesTelas formData={formData} onChange={handleChange} modules={MENU_MODULES} />
            )}

            <div className="space-y-1 rounded-2xl border border-[color:var(--ds-info-borda)] bg-[color:var(--ds-info-fundo)] px-4 py-3 text-[13px] text-[color:var(--ds-texto)]">
              <p className={CAIXA_NORMAL}>
                IMPORTANTE: NOVOS USUÁRIOS COMEÇAM COM TUDO BLOQUEADO.
              </p>
              <p className={CAIXA_NORMAL}>
                DEPOIS VOCÊ LIBERA MÓDULOS, TELAS, AÇÕES E BOTÕES DO MENU MOBILE CONFORME PRECISAR.
              </p>
            </div>

            <CadastroFormActions onCancel={onCancel} submitLabel="Salvar permissões" />
          </form>
      </CadastroFormShell>
    </motion.div>
  );
}