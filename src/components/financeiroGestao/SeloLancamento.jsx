import React from "react";
import { ROTULO_STATUS } from "@/services/operacaoFinanceiraService";
import { t } from "@/lib/i18n";

/**
 * Rótulo do selo de situação do registro (D-PROD-158: excluído e substituído têm selo próprio).
 * @type {Record<string, string>}
 */
export const ROTULO_SITUACAO_REGISTRO = /** @type {any} */ ({
  // O protótipo mantém os rótulos lidos na hora, no idioma da tela.
  __proto__: ROTULO_STATUS,
  get EXCLUIDO() { return t("finance.excluido", "Excluído"); },
  get SUBSTITUIDO() { return t("finance.substituido", "Substituído"); },
  get VENCIDO() { return t("common.vencido", "Vencido"); },
});

const COR_STATUS = /** @type {Record<string, string>} */ ({
  RASCUNHO: "bg-[var(--ds-superficie-2)] text-[var(--ds-texto-2)] border-[var(--ds-borda)]",
  CONFIRMADO: "bg-[color-mix(in_srgb,var(--ds-acento)_12%,transparent)] text-[var(--ds-acento-texto)] border-[color-mix(in_srgb,var(--ds-acento)_35%,transparent)]",
  CANCELADO: "bg-[var(--ds-erro-fundo)] text-[var(--ds-erro)] border-[var(--ds-erro-borda)]",
  PREVISTO: "bg-[var(--ds-superficie-2)] text-[var(--ds-texto-2)] border-[var(--ds-borda)]",
  ABERTO: "bg-[var(--ds-aviso-fundo)] text-[var(--ds-aviso-texto)] border-[var(--ds-aviso-borda)]",
  PARCIAL: "bg-[var(--ds-info-fundo)] text-[var(--ds-info)] border-[var(--ds-info-borda)]",
  QUITADO: "bg-[color-mix(in_srgb,var(--ds-acento)_12%,transparent)] text-[var(--ds-acento-texto)] border-[color-mix(in_srgb,var(--ds-acento)_35%,transparent)]",
  EXCLUIDO: "bg-[var(--ds-superficie-3)] text-[var(--ds-texto-forte)] border-[var(--ds-borda-forte)]",
  SUBSTITUIDO: "bg-[var(--ds-superficie-2)] text-[var(--ds-texto-2)] border-[var(--ds-borda)]",
});
// D-PROD-567: parcela vencida usa o selo de erro que já existe (o mesmo do Cancelado).
COR_STATUS.VENCIDO = COR_STATUS.CANCELADO;

/** @param {{ status: string, rotulo: string, testId?: string }} props */
export function Selo({ status, rotulo, testId = undefined }) {
  return (
    <span data-testid={testId} className={`inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase ${COR_STATUS[status] ?? "bg-[var(--ds-superficie-2)] border-[var(--ds-borda)]"}`}>
      {rotulo}
    </span>
  );
}
