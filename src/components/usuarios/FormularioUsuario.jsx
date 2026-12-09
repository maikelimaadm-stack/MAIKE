import React, { useMemo, useState } from "react";
import { motion } from "framer-motion";
import { CADASTRO_INPUT_CLS, CADASTRO_SELECT_CLS } from "@/components/cadastro/base1/CadastroFormField";
import CadastroFormShell from "@/components/cadastro/base1/CadastroFormShell";
import CadastroFormActions from "@/components/cadastro/base1/CadastroFormActions";

const NOME_INPUT_CLS = `${CADASTRO_INPUT_CLS} w-full px-2 uppercase`;

/** Campo flutuante Base1 (rótulo dentro) — D-PROD-88. */
const FL = LancField;
const SELECT_CLS = CADASTRO_SELECT_CLS;
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Shield, Lock } from "lucide-react";
import { toast } from "sonner";
import ConfiguracaoPermissoesTelas from "@/components/usuarios/ConfiguracaoPermissoesTelas";
import { DEFAULT_MENU, getMenuModules } from "@/lib/menuConfig";
import { DEFAULT_MAPA_GERAL_PERMISSIONS, normalizeMapaGeralPermissions } from "@/lib/mapaGeralPermissions";
import { createRestrictedPagePermission } from "@/lib/permissions";
import { getUserDisplayName, isExcludedSystemUser } from "@/lib/userDisplayName";
import LancField from "@/components/cadastro/base1/LancField";
import SimNao from "@/components/common/SimNao";

const MENU_MODULES = getMenuModules(DEFAULT_MENU);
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
                  <SelectValue placeholder="SELECIONE UM USUÁRIO" />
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
                placeholder="NOME EXIBIDO NO SISTEMA"
                style={{ textTransform: "uppercase" }}
              />
            </FL>

            <div className="border rounded-lg p-3 bg-[#FAFCFE]">
              <p className="text-xs font-semibold flex items-center gap-2 uppercase mb-3 text-slate-700">
                <Lock className="w-3.5 h-3.5" />
                NÍVEL DE ACESSO
              </p>

              <label className="mk-simnao flex items-center gap-2 p-2 rounded bg-white border cursor-pointer hover:bg-violet-50 transition-colors">
                <SimNao
                  checked={Boolean(formData.is_admin)}
                  onChange={(v) => handleChange("is_admin", v)}
                  ariaLabel="Administrador"
                  caixa={<Checkbox checked={formData.is_admin} onCheckedChange={(checked) => handleChange("is_admin", checked)} />}
                />
                <div className="flex-1">
                  <div className="flex items-center gap-2">
                    <Badge className="bg-violet-100 text-violet-800 border-violet-300 text-xs uppercase">
                      ADMINISTRADOR
                    </Badge>
                  </div>
                  <p className="text-xs text-slate-600 mt-1 uppercase">ACESSO TOTAL A MÓDULOS, TELAS, AÇÕES E MENU MOBILE</p>
                </div>
              </label>
            </div>

            {!formData.is_admin && (
              <ConfiguracaoPermissoesTelas formData={formData} onChange={handleChange} modules={MENU_MODULES} />
            )}

            <div className="bg-blue-50 border border-blue-200 rounded-lg p-3 space-y-1">
              <p className="text-xs text-blue-800 uppercase">
                IMPORTANTE: NOVOS USUÁRIOS COMEÇAM COM TUDO BLOQUEADO.
              </p>
              <p className="text-xs text-blue-800 uppercase">
                DEPOIS VOCÊ LIBERA MÓDULOS, TELAS, AÇÕES E BOTÕES DO MENU MOBILE CONFORME PRECISAR.
              </p>
            </div>

            <CadastroFormActions onCancel={onCancel} submitLabel="Salvar permissões" />
          </form>
      </CadastroFormShell>
    </motion.div>
  );
}