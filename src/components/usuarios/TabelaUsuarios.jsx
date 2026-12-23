import React, { useMemo } from "react";
import { Badge } from "@/components/ui/badge";
import { Shield, User, Lock } from "lucide-react";
import CadastroBase1Grade from "@/components/cadastro/base1/CadastroBase1Grade";
import { getPermissionDisplayName } from "@/lib/userDisplayName";
import { permissaoDoUsuario } from "@/services/sessionService";
import { t } from "@/lib/i18n";

export const USUARIOS_LIST_COLUNAS = [
  { id: "usuario", get label() { return t("settings.usuario", "Usuário"); }, default: true, sortable: true, width: 220 },
  { id: "email", get label() { return t("settings.email", "Email"); }, default: true, sortable: true, width: 220 },
  { id: "perfil", get label() { return t("settings.perfil", "Perfil"); }, default: true, sortable: true, width: 130 },
  { id: "nivel", get label() { return t("settings.nivelDeAcesso", "Nível de Acesso"); }, default: true, sortable: true, width: 160 },
  { id: "modulos", get label() { return t("common.modulos", "Módulos"); }, default: true, sortable: true, align: "center", width: 90 },
  { id: "telas", get label() { return t("settings.telas2", "Telas"); }, default: true, sortable: true, align: "center", width: 80 },
];

export default function TabelaUsuarios({
  usuarios = [],
  permissoes = [],
  currentUser,
  onEdit,
  onDelete,
  isLoading,
  searchQuery = "",
  chromeLayout = false,
  selectedIds = [],
  onSelectionChange,
  viewMode,
  displayLimit,
  onListMetrics,
  cardFields,
  cardsPerRow,
  resetFiltersKey,
  onFiltersActiveChange,
}) {
  const getPermissaoUsuario = (userEmail) => permissaoDoUsuario(permissoes, userEmail);

  // G-16: a mesma regra de `permissaoEfetiva`: o administrador da fazenda entra em tudo; sem linha, em nada.
  const temAcessoTotal = (usuario) =>
    usuario?.papel_tenant === "administrador" || Boolean(getPermissaoUsuario(usuario?.email)?.is_admin);

  const getResumoAcesso = (usuario) => {
    const permissao = getPermissaoUsuario(usuario?.email);
    if (temAcessoTotal(usuario)) {
      return { modulos: t("common.todos", "Todos"), telas: t("activities.todas", "Todas") };
    }
    const telasVisiveis = (permissao?.permissoes_telas || []).filter((item) => item.visualizar !== false).length;
    return {
      modulos: String(permissao?.modulos_permitidos?.length || 0),
      telas: String(telasVisiveis),
    };
  };

  const getFieldValue = (usuario, colId) => {
    const permissao = getPermissaoUsuario(usuario.email);
    const resumo = getResumoAcesso(usuario);
    if (colId === "usuario") return getPermissionDisplayName(permissao, usuario);
    if (colId === "email") return usuario.email || "";
    if (colId === "perfil") return usuario.role === "admin" ? t("settings.admin", "Admin") : t("settings.usuario", "Usuário");
    if (colId === "nivel") {
      if (temAcessoTotal(usuario)) return t("settings.administrador", "Administrador");
      if (permissao) return t("settings.restrito", "Restrito");
      return t("settings.semAcesso", "Sem acesso");
    }
    if (colId === "modulos") return resumo.modulos;
    if (colId === "telas") return resumo.telas;
    return "";
  };

  const renderCell = (usuario, colId) => {
    const permissao = getPermissaoUsuario(usuario.email);
    const isCurrentUser = currentUser?.email === usuario.email;
    const resumo = getResumoAcesso(usuario);

    if (colId === "usuario") {
      return (
        <div className="flex items-center gap-2">
          <User className="w-3.5 h-3.5 shrink-0 text-[color:var(--ds-texto-3)]" />
          <span className="font-semibold">{getPermissionDisplayName(permissao, usuario)}</span>
          {isCurrentUser ? (
            <Badge variant="outline" tom="info">
              {t("settings.voce", "Você")}
            </Badge>
          ) : null}
        </div>
      );
    }
    if (colId === "email") return usuario.email || "–";
    if (colId === "perfil") {
      return (
        <Badge
          variant="outline"
          tom={usuario.role === "admin" ? "info" : "neutro"}
        >
          {usuario.role === "admin" ? t("settings.admin", "Admin") : t("settings.usuario", "Usuário")}
        </Badge>
      );
    }
    if (colId === "nivel") {
      if (temAcessoTotal(usuario)) {
        return (
          <Badge variant="secondary" tom="info">
            <Shield className="w-3 h-3" />
            {t("settings.administrador", "Administrador")}
          </Badge>
        );
      }
      if (permissao) {
        return (
          <Badge variant="outline" tom="ok">
            <Lock className="w-3 h-3" />
            {t("settings.restrito", "Restrito")}
          </Badge>
        );
      }
      return (
        <Badge variant="outline" tom="aviso">
          {t("settings.semAcesso", "Sem acesso")}
        </Badge>
      );
    }
    if (colId === "modulos") {
      return (
        <Badge variant="outline" className="text-xs font-mono">
          {resumo.modulos}
        </Badge>
      );
    }
    if (colId === "telas") {
      return (
        <Badge variant="outline" className="text-xs font-mono">
          {resumo.telas}
        </Badge>
      );
    }
    return "–";
  };

  const matchesSearch = useMemo(
    () => (usuario, q) => {
      const nomeExibido = getPermissionDisplayName(getPermissaoUsuario(usuario.email), usuario).toLowerCase();
      return (
        nomeExibido.includes(q) ||
        usuario.full_name?.toLowerCase().includes(q) ||
        usuario.email?.toLowerCase().includes(q)
      );
    },
    [permissoes],
  );

  if (chromeLayout) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <CadastroBase1Grade
          rows={usuarios}
          columns={USUARIOS_LIST_COLUNAS}
          storageKey="colunas_usuarios_v1"
          droppableId="colunas-usuarios"
          getFieldValue={getFieldValue}
          renderCell={renderCell}
          defaultSortKey="usuario"
          emptyText={t("settings.nenhumUsuario", "Nenhum usuário")}
          isLoading={isLoading}
          onOpen={onEdit}
          searchQuery={searchQuery}
          resetFiltersKey={resetFiltersKey}
          onFiltersActiveChange={onFiltersActiveChange}
          onSelectionChange={onSelectionChange}
          viewMode={viewMode}
          displayLimit={displayLimit}
          onListMetrics={onListMetrics}
          cardFields={cardFields}
          cardsPerRow={cardsPerRow}
          cardsTitleColId="usuario"
          rowKey={(usuario) => String(usuario.id || usuario.email)}
          matchesSearch={matchesSearch}
        />
      </div>
    );
  }

  const table = (
    <div className="cadastro-grade-viewport relative w-full overflow-auto">
      <table className="w-full min-w-[900px] border-separate border-spacing-0 text-xs table-fixed">
        <thead>
          <tr className="sticky top-0 z-40 bg-[color:var(--ds-superficie)]">
            <th className="h-7 w-[25px] border-r border-b border-[color:var(--ds-linha)] p-0" />
            <th className="h-7 px-2 text-left font-medium border-r border-b border-[color:var(--ds-linha)]">{t("settings.usuario", "Usuário")}</th>
            <th className="h-7 px-2 text-left font-medium border-r border-b border-[color:var(--ds-linha)]">{t("settings.email", "Email")}</th>
            <th className="h-7 px-2 text-left font-medium border-r border-b border-[color:var(--ds-linha)]">{t("settings.perfil", "Perfil")}</th>
            <th className="h-7 px-2 text-left font-medium border-r border-b border-[color:var(--ds-linha)]">{t("settings.nivelDeAcesso", "Nível de Acesso")}</th>
            <th className="h-7 px-2 text-center font-medium border-r border-b border-[color:var(--ds-linha)]">{t("common.modulos", "Módulos")}</th>
            <th className="h-7 px-2 text-center font-medium border-r border-b border-[color:var(--ds-linha)]">{t("settings.telas2", "Telas")}</th>
          </tr>
        </thead>
        <tbody>
          {isLoading ? (
            <tr>
              <td colSpan={7} className="text-center py-8 text-[color:var(--ds-texto-3)] border border-[color:var(--ds-linha)]">
                {t("common.carregando2", "Carregando...")}
              </td>
            </tr>
          ) : usuarios.length === 0 ? (
            <tr>
              <td colSpan={7} className="text-center py-8 text-[color:var(--ds-texto-3)] border border-[color:var(--ds-linha)]">
                {t("settings.nenhumUsuario", "Nenhum usuário")}
              </td>
            </tr>
          ) : (
            usuarios.map((usuario) => {
              const permissao = getPermissaoUsuario(usuario.email);
              const isCurrentUser = currentUser?.email === usuario.email;
              const resumo = getResumoAcesso(usuario);
              const rowId = usuario.id || usuario.email;

              return (
                <tr
                  key={rowId}
                  className="cursor-pointer border-b hover:bg-[color:var(--ds-superficie-2)]"
                  onDoubleClick={() => onEdit?.(usuario)}
                >
                  <td className="h-7 p-0 text-center border-r border-b border-[color:var(--ds-linha)]" />
                  <td className="h-7 px-2 font-semibold border-r border-b border-[color:var(--ds-linha)]">
                    <div className="flex items-center gap-2">
                      <User className="w-3.5 h-3.5 shrink-0 text-[color:var(--ds-texto-3)]" />
                      {getPermissionDisplayName(permissao, usuario)}
                      {isCurrentUser ? (
                        <Badge variant="outline" tom="info">
                          {t("settings.voce", "Você")}
                        </Badge>
                      ) : null}
                    </div>
                  </td>
                  <td className="h-7 px-2 border-r border-b border-[color:var(--ds-linha)]">{usuario.email}</td>
                  <td className="h-7 px-2 border-r border-b border-[color:var(--ds-linha)]">{renderCell(usuario, "perfil")}</td>
                  <td className="h-7 px-2 border-r border-b border-[color:var(--ds-linha)]">{renderCell(usuario, "nivel")}</td>
                  <td className="h-7 px-2 text-center border-r border-b border-[color:var(--ds-linha)]">{renderCell(usuario, "modulos")}</td>
                  <td className="h-7 px-2 text-center border-r border-b border-[color:var(--ds-linha)]">{renderCell(usuario, "telas")}</td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="cadastro-b1 overflow-hidden rounded-2xl border border-[color:var(--ds-borda-cartao)] bg-[color:var(--ds-superficie)]">
      {table}
    </div>
  );
}
