import React from "react";
import { ValorCalculado } from "@/components/financeiroGestao/CamposLancamento";

/**
 * D-PROD-721 — o resumo da compra, igual nas duas portas: só entram as linhas que têm valor (sem desconto, não há linha
 * de desconto), e a última é a que fecha a conta.
 * @param {{ linhas: Array<{ rotulo: string, valor: string, testId: string, destaque?: boolean } | null> }} props
 */
export default function ResumoDeValores({ linhas }) {
  return (
    <>
      {linhas.map((l) => (l ? <ValorCalculado key={l.testId} label={l.rotulo} valor={l.valor} span={l.destaque ? 12 : 4} destaque={Boolean(l.destaque)} testId={l.testId} /> : null))}
    </>
  );
}
