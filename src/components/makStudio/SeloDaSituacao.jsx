import React from "react";
import { Selo } from "@/components/financeiroGestao/ConsultaLancamento";
import { ROTULO_DA_SITUACAO } from "@/domain/makStudio/textosDoStudio";

/** A cor vem dos selos que o sistema já tem: cinza, amarelo e verde; o que saiu de uso, no cinza forte. */
const COR = Object.freeze({ rascunho: "RASCUNHO", teste: "ABERTO", publicado: "CONFIRMADO", desativado: "EXCLUIDO", arquivado: "EXCLUIDO" });

/** @param {{ situacao: import("@/domain/makStudio/listaDoStudio").SituacaoDaLinha }} props */
export default function SeloDaSituacao({ situacao }) {
  return <Selo status={COR[situacao]} rotulo={ROTULO_DA_SITUACAO[situacao]} testId="studio-situacao" />;
}
