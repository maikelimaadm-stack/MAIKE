import React from "react";
import { t } from "@/lib/i18n";

/**
 * Aviso padrão de leitura que falhou, com "Tentar novamente" (lista, opções do formulário).
 * @param {{ children: React.ReactNode, aoTentar: () => void }} props
 */
export default function AvisoDeLeitura({ children, aoTentar }) {
  return (
    <div className="cadastro-b1 mg-card p-3 text-xs text-amber-800 bg-amber-50 border border-amber-200 mb-2 flex flex-wrap items-center gap-2">
      <span>{children}</span>
      <button type="button" className="tb-btn tb-btn-gray" onClick={aoTentar}>
        {t("common.tentarNovamente", "Tentar novamente")}
      </button>
    </div>
  );
}
