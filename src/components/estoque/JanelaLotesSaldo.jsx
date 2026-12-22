import React from "react";
import { useQuery } from "@tanstack/react-query";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { useCelular } from "@/components/common/MobileSheet";
import { listarLotesDisponiveis } from "@/services/estoqueConsultaService";
import { formatarCustoUnitario, formatarQtd } from "@/lib/estoqueConsultaRegras";
import { avisoDoLote } from "@/lib/estoqueLotesRegras";
import { diaNaTela } from "@/lib/regional/formato";
import { t, tn } from "@/lib/i18n";

const dataBr = (/** @type {string|null} */ d) => (d ? diaNaTela(d) : "—");

/**
 * D-PROD-282 — detalhe do saldo POR LOTE (produto que controla lote) num depósito: lote, validade, saldo, custo do lote
 * e o aviso de vencido / vencendo em até 30 dias. Lista agrupada (cabe em 390 px), já na ordem FEFO.
 * @param {{ empresaId: string, alvo: null | { produto_id: string, produto_nome: string, local_estoque_id: string, local_estoque_nome: string }, onFechar: () => void }} props
 */
export default function JanelaLotesSaldo({ empresaId, alvo, onFechar }) {
  const celular = useCelular();
  const { data, isLoading } = useQuery({
    queryKey: ["estoque", "lotes-disponiveis", empresaId, alvo?.produto_id, alvo?.local_estoque_id],
    queryFn: () => listarLotesDisponiveis(empresaId, alvo?.produto_id, alvo?.local_estoque_id),
    enabled: Boolean(alvo),
  });
  const lotes = data?.lotes ?? [];
  return (
    <B1Janela
      aberto={Boolean(alvo)}
      onFechar={onFechar}
      titulo={alvo ? t("livestock.lotes2", "Lotes — {{produto_nome}}", { produto_nome: alvo.produto_nome }) : t("livestock.lotes", "Lotes")}
      testId="janela-lotes-saldo"
      className={celular ? "b1-janela--tela-cheia" : ""}
      contentProps={{ className: celular ? "b1-janela__camada--tela-cheia" : "" }}
    >
      <div className="min-w-0 text-[13px]" data-testid="lotes-saldo">
        <p className="mb-2 text-[12px] text-[var(--ds-texto-2)]">{tn("livestock.oQueVencePrimeiroAparecePrimeiro", "{{local_estoque_nome}} · o que vence primeiro aparece primeiro", { local_estoque_nome: alvo?.local_estoque_nome })}</p>
        {isLoading ? <p>{t("common.carregando", "Carregando…")}</p> : null}
        {!isLoading && !lotes.length ? <p>{t("livestock.nenhumLoteComSaldo", "Nenhum lote com saldo.")}</p> : null}
        {/* D-PROD-568: lista agrupada do sistema (fundo cinza, linha cinza suave entre os lotes), não caixas com borda. */}
        <ul className={lotes.length ? "divide-y divide-[var(--ds-linha)] rounded-[var(--ds-r-campo)] bg-[var(--ds-bg)] px-3" : ""}>
          {lotes.map((l) => (
            <li key={l.id} className="py-2.5" data-testid={`lote-saldo-${l.id}`}>
              <div className="flex flex-wrap justify-between gap-x-2 font-semibold">
                <span>{tn("livestock.lote2", "Lote {{lote_fabricante}}", { lote_fabricante: l.lote_fabricante ?? "—" })}</span>
                <span className="tabular-nums">{formatarQtd(l.quantidade_disponivel, data?.unidade)}</span>
              </div>
              <div className="flex flex-wrap justify-between gap-x-2 text-[12px] text-[var(--ds-texto-2)]">
                <span>{tn("livestock.validade", "Validade {{data_validade}}", { data_validade: dataBr(l.data_validade) })}</span>
                <span>{tn("livestock.custo2", "Custo {{custo_unitario}}", { custo_unitario: formatarCustoUnitario(l.custo_unitario) })}</span>
              </div>
              {avisoDoLote(l) ? (
                <p className={`mt-1 text-[12px] font-semibold ${l.vencido ? "text-[var(--ds-erro)]" : "text-[var(--ds-aviso-texto)]"}`} data-testid={`lote-saldo-aviso-${l.id}`}>{avisoDoLote(l)}</p>
              ) : null}
            </li>
          ))}
        </ul>
      </div>
    </B1Janela>
  );
}
