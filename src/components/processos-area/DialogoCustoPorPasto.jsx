import React from "react";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { useCelular } from "@/components/common/MobileSheet";
import { custoPorPasto, formatarHectares, formatarReais } from "@/components/processos-area/opcoesProcessoArea";
import { simboloDaEmpresa } from "@/lib/regional/formato";
import { t, tn } from "@/lib/i18n";

/**
 * ATIVIDADES-F1 — o custo por pasto: a soma dos processos de cada área (todos, inclusive concluídos e cancelados) e dos
 * lançamentos sem planejamento feitos nela, com o R$/ha pelo tamanho da área e o rateio produto · máquina · mão de obra. Só abre para quem pode ver custo (o servidor
 * não manda os valores aos outros).
 *
 * D-PROD-568: no celular, uma lista agrupada (um bloco, uma linha por área: o total em destaque e o R$/ha embaixo),
 * sem a tabela de 7 colunas com rolagem para o lado.
 *
 * `avulsos`: `undefined` enquanto carregam; `null` quando não puderam ser lidos (sem permissão ou sem rede): a soma sai só
 * dos planejamentos e a janela diz isso.
 *
 * @param {{ aberto: boolean, processos: readonly any[], avulsos: readonly any[]|null|undefined, onFechar: () => void }} props
 */
export default function DialogoCustoPorPasto({ aberto, processos, avulsos, onFechar }) {
  const linhas = custoPorPasto(processos, avulsos ?? []);
  const semPlanejamento = (/** @type {number} */ n) =>
    n ? t("activities.atividadesSemPlanejamentoCount", { one: "{{count}} atividade sem planejamento", other: "{{count}} atividades sem planejamento" }, { count: n }) : null;
  const celular = useCelular();
  return (
    <B1Janela
      aberto={aberto}
      onFechar={onFechar}
      titulo={t("activities.custoPorPasto", "Custo por pasto")}
      descricao={avulsos === null
          ? t("activities.custoPorPastoSoPlanejamentos", "Soma só dos planejamentos de cada área: não foi possível ler as atividades sem planejamento.")
          : t("activities.custoPorPastoSomaTudo", "Soma dos planejamentos e das atividades sem planejamento de cada área: produtos gastos, máquinas e mão de obra.")}
      testId="dialogo-custo-por-pasto"
      rodape={
        <button type="button" className="tb-btn" onClick={onFechar}>
          {t("common.fechar", "Fechar")}
        </button>
      }
    >
      {avulsos === undefined ? (
        <p className="text-[12px] text-[var(--mg-text-2,#475569)]">{t("common.carregando", "Carregando…")}</p>
      ) : linhas.length === 0 ? (
        <p className="text-[12px] text-[var(--mg-text-2,#475569)]" data-testid="custo-por-pasto-vazio">
          {t("activities.nenhumaAtividadeComCusto", "Nenhuma atividade com custo.")}
        </p>
      ) : (
        <div className="min-w-0 overflow-x-auto">
          {celular ? (
            <div className="ds-lista" data-testid="custo-por-pasto-celular">
              <div className="ds-lista__bloco">
                {linhas.map((l, n) => (
                  <div key={l.area_id} className="ds-linha" data-testid={`custo-por-pasto-celular-${n}`}>
                    <span className="ds-linha__texto">
                      <span className="ds-linha__titulo">
                        <span className="ds-linha__nome uppercase">{l.area_nome || "—"}</span>
                      </span>
                      <span className="ds-linha__detalhe">
                        {[l.area_tamanho_ha ? formatarHectares(l.area_tamanho_ha) : null, l.processos ? `${l.processos} ${l.processos === 1 ? "planejamento" : "planejamentos"}` : null, semPlanejamento(l.avulsos)].filter(Boolean).join(" · ")}
                      </span>
                      <span className="ds-linha__detalhe tabular-nums">
                        {tn("activities.produtosMaquinasMaoDeObra", "Produtos {{produtos}} · Máquinas {{maquinas}} · Mão de obra {{mao_de_obra}}", { produtos: formatarReais(l.produtos), maquinas: formatarReais(l.maquinas), mao_de_obra: formatarReais(l.mao_de_obra) })}
                      </span>
                    </span>
                    <span className="ds-linha__valor">
                      <span className="ds-linha__numero">{formatarReais(l.total)}</span>
                      <span className="ds-linha__rotulo">{l.por_ha === null ? "— /ha" : `${formatarReais(l.por_ha)}/ha`}</span>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : (
          <table className="w-full text-[12px]">
            <thead>
              <tr className="text-left text-[var(--mg-text-2,#475569)]">
                <th className="py-1 pr-2">{t("activities.area", "Área")}</th>
                <th className="py-1 pr-2 text-right">{t("activities.planejamentos", "Planejamentos")}</th>
                <th className="py-1 pr-2 text-right">{t("activities.produtos", "Produtos")}</th>
                <th className="py-1 pr-2 text-right">{t("activities.maquinas", "Máquinas")}</th>
                <th className="py-1 pr-2 text-right">{t("activities.maoDeObra", "Mão de obra")}</th>
                <th className="py-1 pr-2 text-right">{t("activities.total", "Total")}</th>
                <th className="py-1 text-right">{simboloDaEmpresa()}/ha</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((l, n) => (
                <tr key={l.area_id} className="border-t border-[var(--ds-linha)] align-top" data-testid={`custo-por-pasto-${n}`}>
                  <td className="py-1 pr-2 uppercase">
                    {l.area_nome || "—"}
                    {l.area_tamanho_ha || l.avulsos ? (
                      <span className="block text-[11px] normal-case text-[var(--mg-text-2,#475569)]">
                        {[l.area_tamanho_ha ? formatarHectares(l.area_tamanho_ha) : null, semPlanejamento(l.avulsos)].filter(Boolean).join(" · ")}
                      </span>
                    ) : null}
                  </td>
                  <td className="py-1 pr-2 text-right tabular-nums">{l.processos}</td>
                  <td className="py-1 pr-2 text-right tabular-nums whitespace-nowrap">{formatarReais(l.produtos)}</td>
                  <td className="py-1 pr-2 text-right tabular-nums whitespace-nowrap">{formatarReais(l.maquinas)}</td>
                  <td className="py-1 pr-2 text-right tabular-nums whitespace-nowrap">{formatarReais(l.mao_de_obra)}</td>
                  <td className="py-1 pr-2 text-right font-semibold tabular-nums whitespace-nowrap" data-testid={`custo-por-pasto-${n}-total`}>
                    {formatarReais(l.total)}
                  </td>
                  <td className="py-1 text-right tabular-nums whitespace-nowrap" data-testid={`custo-por-pasto-${n}-por-ha`}>
                    {l.por_ha === null ? "—" : formatarReais(l.por_ha)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          )}
          {linhas.some((l) => l.linhas_sem_custo > 0) ? (
            <p className="mt-2 text-[11px] text-[var(--ds-aviso-texto)]" data-testid="custo-por-pasto-aviso">
              {t("activities.haLancamentosComMaquinaPessoaOuProduto", "Há lançamentos com máquina, pessoa ou produto sem custo cadastrado; eles não entram na soma.")}
            </p>
          ) : null}
        </div>
      )}
    </B1Janela>
  );
}
