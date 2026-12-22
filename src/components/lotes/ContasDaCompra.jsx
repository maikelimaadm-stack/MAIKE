import React from "react";
import { casasDaEmpresa, comSimbolo, numeroNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

/** @param {number|null|undefined} v @param {number} casas */
const num = (v, casas = 2) =>
  v === null || v === undefined || !Number.isFinite(v) ? "—" : numeroNaTela(v, { minimumFractionDigits: casas, maximumFractionDigits: casas });
/** @param {number|null|undefined} v */
const reais = (v) => (v === null || v === undefined || !Number.isFinite(v) ? "—" : comSimbolo(num(v, casasDaEmpresa())));

/**
 * As contas da compra, na hora (rebanho por pasto × categoria, etapa 2): quebra de peso, preço total, custo total
 * e o custo por cabeça, por @ e por kg, com e sem as despesas. Os números vêm de `contasDaCompra` (o mesmo código
 * do servidor, que refaz e grava ao salvar).
 * @param {{ contas: ReturnType<typeof import('@/domain/rebanho/compraDaEntrada').contasDaCompra> }} props
 */
export default function ContasDaCompra({ contas }) {
  const c = contas;
  const itens = [
    [t("livestock.quebraDePeso", "Quebra de peso"), c.quebra_kg === null ? "—" : `${num(c.quebra_kg, 1)} kg (${num(c.quebra_percentual, 2)}%)`, "quebra"],
    [t("livestock.arrobas", "Arrobas"), num(c.arrobas, 2), "arrobas"],
    [t("livestock.precoTotal", "Preço total"), reais(c.preco_total), "preco_total"],
    [t("inventory.despesas", "Despesas"), reais(c.despesas), "despesas"],
    [t("finance.custoTotal", "Custo total"), reais(c.custo_total), "custo_total"],
    [t("livestock.porCabecaSemComDespesas", "Por cabeça (sem / com despesas)"), `${reais(c.preco_por_cabeca)} / ${reais(c.custo_por_cabeca)}`, "por_cabeca"],
    [t("livestock.porSemComDespesas", "Por @ (sem / com despesas)"), `${reais(c.preco_por_arroba)} / ${reais(c.custo_por_arroba)}`, "por_arroba"],
    [t("livestock.porKgSemComDespesas", "Por kg (sem / com despesas)"), `${reais(c.preco_por_kg)} / ${reais(c.custo_por_kg)}`, "por_kg"],
  ];
  return (
    <section className="b1-grupo" data-testid="contas-da-compra" aria-label={t("livestock.contasDaCompra", "Contas da compra")}>
      <div className="px-1 pb-2 text-[var(--ds-t-rotulo)] font-semibold text-[var(--ds-texto-2)]">{t("livestock.contasDaCompraCalculadas", "Contas da compra (calculadas)")}</div>
      <dl className="grid grid-cols-1 gap-x-4 gap-y-0.5 px-1 text-xs md:grid-cols-2">
        {itens.map(([rotulo, valor, chave]) => (
          <div key={chave} className="flex items-baseline justify-between gap-2 border-b border-[var(--ds-linha)] py-1" data-conta={chave}>
            <dt className="text-[var(--ds-texto-2)]">{rotulo}</dt>
            <dd className="tabular-nums text-[var(--ds-texto)]">{valor}</dd>
          </div>
        ))}
      </dl>
    </section>
  );
}
