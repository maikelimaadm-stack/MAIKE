import React from "react";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { custoPorPasto, formatarHectares, formatarReais } from "@/components/processos-area/opcoesProcessoArea";

/**
 * ATIVIDADES-F1 — o custo por pasto: a soma dos processos de cada área (todos, inclusive concluídos e cancelados), com
 * o R$/ha pelo tamanho da área e o rateio produto · máquina · mão de obra. Só abre para quem pode ver custo (o servidor
 * não manda os valores aos outros).
 *
 * ATIVIDADES-G1: os lançamentos avulsos (pasto + tipo) somam no mesmo pasto.
 *
 * @param {{ aberto: boolean, processos: readonly any[], avulsos?: readonly any[], onFechar: () => void }} props
 */
export default function DialogoCustoPorPasto({ aberto, processos, avulsos = [], onFechar }) {
  const linhas = custoPorPasto(processos, avulsos);
  return (
    <B1Janela
      aberto={aberto}
      onFechar={onFechar}
      titulo="Custo por pasto"
      descricao="Soma de todos os planejamentos de cada área: produtos gastos, máquinas e mão de obra."
      testId="dialogo-custo-por-pasto"
      rodape={
        <button type="button" className="tb-btn" onClick={onFechar}>
          Fechar
        </button>
      }
    >
      {linhas.length === 0 ? (
        <p className="text-[12px] text-[var(--mg-text-2,#475569)]" data-testid="custo-por-pasto-vazio">
          Nenhum planejamento com custo.
        </p>
      ) : (
        <div className="min-w-0 overflow-x-auto">
          <table className="w-full text-[12px]">
            <thead>
              <tr className="text-left text-[var(--mg-text-2,#475569)]">
                <th className="py-1 pr-2">Área</th>
                <th className="py-1 pr-2 text-right">Planejamentos</th>
                <th className="py-1 pr-2 text-right">Produtos</th>
                <th className="py-1 pr-2 text-right">Máquinas</th>
                <th className="py-1 pr-2 text-right">Mão de obra</th>
                <th className="py-1 pr-2 text-right">Total</th>
                <th className="py-1 text-right">R$/ha</th>
              </tr>
            </thead>
            <tbody>
              {linhas.map((l, n) => (
                <tr key={l.area_id} className="border-t border-slate-100 align-top" data-testid={`custo-por-pasto-${n}`}>
                  <td className="py-1 pr-2 uppercase">
                    {l.area_nome || "—"}
                    {l.area_tamanho_ha ? (
                      <span className="block text-[11px] normal-case text-[var(--mg-text-2,#475569)]">{formatarHectares(l.area_tamanho_ha)}</span>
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
          {linhas.some((l) => l.linhas_sem_custo > 0) ? (
            <p className="mt-2 text-[11px] text-amber-700" data-testid="custo-por-pasto-aviso">
              Há lançamentos com máquina, pessoa ou produto sem custo cadastrado; eles não entram na soma.
            </p>
          ) : null}
        </div>
      )}
    </B1Janela>
  );
}
