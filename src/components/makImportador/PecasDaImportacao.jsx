import React from "react";
import { Selo } from "@/components/financeiroGestao/ConsultaLancamento";
import { ROTULO_DA_LINHA, ROTULO_DA_SITUACAO } from "@/domain/makImportador/palavras";
import { ICONE_DO_STATUS } from "@/lib/icones/iconesDoSistema";
import { numeroNaTela } from "@/lib/regional/formato";

const Aviso = ICONE_DO_STATUS.erro.web;
/** A cor vem dos selos que o sistema já tem. */
const COR = Object.freeze({ espera: "ABERTO", faltou: "ABERTO", concluida: "CONFIRMADO", cancelada: "RASCUNHO", venceu: "RASCUNHO", desfeita: "RASCUNHO" });
const COR_DA_LINHA = Object.freeze({ pronta: "CONFIRMADO", gravada: "CONFIRMADO", existe: "RASCUNHO", repetida: "RASCUNHO", erro: "VENCIDO", recusada: "VENCIDO", desfeita: "RASCUNHO" });
/** @param {{ situacao: import("@/domain/makImportador/palavras").SeloDaPlanilha }} props */
export const SeloDaImportacao = ({ situacao }) => <Selo status={COR[situacao]} rotulo={ROTULO_DA_SITUACAO[situacao]} testId="importacao-situacao" />;
/** @param {{ situacao: import("@/domain/makImportador/palavras").SituacaoDaLinha }} props */
export const SeloDaLinha = ({ situacao }) => <Selo status={COR_DA_LINHA[situacao]} rotulo={ROTULO_DA_LINHA[situacao]} />;

/** Os números da conferência ou do resultado. @param {{ itens: Array<{ rotulo: string, valor: number, tom?: "bom"|"ruim" }>, testId: string }} props */
export const Numeros = ({ itens, testId }) => (
  <ul className="mk-imp__numeros" data-testid={testId}>
    {itens.map((i) => <li key={i.rotulo}><span>{i.rotulo}</span><b className={i.valor && i.tom ? `is-${i.tom}` : undefined}>{numeroNaTela(i.valor)}</b></li>)}
  </ul>
);

/** O que merece um olhar antes de seguir. @param {{ frases: string[], testId?: string }} props */
export const Olhe = ({ frases, testId = undefined }) => (frases.length ? (
  <ul className="mk-aut__falta" data-testid={testId}>{[...new Set(frases)].map((f) => <li key={f}><Aviso size={15} aria-hidden /> <span>{f}</span></li>)}</ul>
) : null);
