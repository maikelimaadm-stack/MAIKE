import React from "react";
import { Selo } from "@/components/financeiroGestao/ConsultaLancamento";
import { opcoesComCor } from "@/domain/makStudio/usoNaTela";

/** A cor da opção nos selos que o sistema já tem. @type {Record<string, string>} */
const SELO_DA_COR = { verde: "CONFIRMADO", amarelo: "ABERTO", vermelho: "CANCELADO", azul: "PARCIAL", cinza: "RASCUNHO" };
/** Uma opção na cor dela; sem cor, no cinza. @param {{ cor?: string, rotulo: string }} props */
export const SeloDaCor = ({ cor = "cinza", rotulo }) => <span className={cor === "azul" ? "mk-studio__azul" : undefined}><Selo status={SELO_DA_COR[cor] ?? SELO_DA_COR.cinza} rotulo={rotulo} /></span>;

/** As opções escolhidas num registro, cada uma na sua cor; a que não tem cor fica em texto. @param {{ campo: Record<string, any>, valor: any } & Record<string, any>} props */
export default function SelosDaOpcao({ campo, valor, ...resto }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1" {...resto}>
      {(opcoesComCor(campo, valor) ?? []).map((o) => (o.cor ? <SeloDaCor key={o.id} cor={o.cor} rotulo={o.rotulo} /> : <span key={o.id}>{o.rotulo}</span>))}
    </span>
  );
}
