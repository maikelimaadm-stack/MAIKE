import React from "react";
import { ValorCalculado } from "@/components/financeiroGestao/CamposLancamento";
import { formatarMoeda, formatarNumero } from "@/lib/dinheiroDecimal";
import { LOCALE_BEM } from "@/components/patrimonio/bemFormulario";
import { t } from "@/lib/i18n";

/** @param {unknown} v */
const moeda = (v) => formatarMoeda(v);

/** "2026-11" → "11/2026". @param {unknown} c */
const competencia = (c) => (typeof c === "string" && /^\d{4}-\d{2}$/.test(c) ? `${c.slice(5)}/${c.slice(0, 4)}` : "—");

/**
 * Resultado da prévia de depreciação linear (§6) devolvido pelo servidor. É uma
 * SIMULAÇÃO gerencial: não grava nada e não mostra valor contábil nem
 * depreciação acumulada (o ledger é de um slice futuro).
 *
 * @param {{ previa: any }} props
 */
export default function PreviaDepreciacaoBem({ previa }) {
  if (!previa || typeof previa !== "object") return null;
  const meses = Number.isInteger(previa.vida_util_meses) ? previa.vida_util_meses : null;
  return (
    <section
      className="col-span-12 mt-1 rounded-lg !rounded-[var(--ds-r-card)] border border-[var(--ds-info-borda)] bg-[var(--ds-info-fundo)] p-2"
      aria-label={t("machinery.previaSimuladaNaoELancamentoContabil", "Prévia simulada — não é lançamento contábil")}
      data-testid="bem-previa-depreciacao"
    >
      <h4 className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-[var(--ds-info)]">{t("machinery.previaSimuladaNaoELancamentoContabil", "Prévia simulada — não é lançamento contábil")}</h4>
      <div className="mg-b1-form-grid grid grid-cols-12 gap-x-3 gap-y-2">
        <ValorCalculado label={t("machinery.custoBase", "Custo base")} valor={moeda(previa.custo_base)} testId="bem-previa-custo-base" />
        <ValorCalculado label={t("machinery.valorResidual", "Valor residual")} valor={moeda(previa.valor_residual)} testId="bem-previa-residual" />
        <ValorCalculado label={t("machinery.valorDepreciavel", "Valor depreciável")} valor={moeda(previa.valor_depreciavel)} testId="bem-previa-depreciavel" />
        <ValorCalculado label={t("machinery.quotaMensal", "Quota mensal")} valor={moeda(previa.quota_mensal)} testId="bem-previa-quota-mensal" destaque />
        <ValorCalculado label={t("machinery.ultimaQuota", "Última quota")} valor={moeda(previa.ultima_quota)} testId="bem-previa-ultima-quota" />
        <ValorCalculado label={t("machinery.quotaAnual", "Quota anual")} valor={moeda(previa.quota_anual)} testId="bem-previa-quota-anual" />
        <ValorCalculado
          label={t("machinery.taxaAnual", "Taxa anual")}
          valor={typeof previa.taxa_anual_percentual === "string" ? `${formatarNumero(previa.taxa_anual_percentual, { locale: LOCALE_BEM, casasMax: 4 })} %` : "—"}
          testId="bem-previa-taxa"
        />
        <ValorCalculado label={t("machinery.vidaUtil", "Vida útil")} valor={meses === null ? "—" : t("machinery.meses2", { one: "{{count}} mês", other: "{{count}} meses" }, { count: meses })} testId="bem-previa-vida" />
        <ValorCalculado
          label={t("machinery.competencias", "Competências")}
          valor={`${competencia(previa.primeira_competencia)} a ${competencia(previa.ultima_competencia)}`}
          testId="bem-previa-competencias"
        />
      </div>
      <p className="mt-2 text-[11px] text-[var(--ds-texto-2)]">
        {t("machinery.metodoLinearSemProRataAPrimeira", "Método linear, sem pró-rata: a primeira quota é a do mês de início e a diferença de arredondamento fica na última. Não gera lançamento, título, despesa nem movimento de estoque.")}
      </p>
    </section>
  );
}
