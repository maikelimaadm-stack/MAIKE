import React from "react";
import { Selo } from "@/components/financeiroGestao/ConsultaLancamento";
import { situacaoDoRegistro } from "@/domain/makStudio/usoNaTela";

/** A situação de um registro de um módulo criado, com os selos que o sistema já tem. @param {{ registro: any }} props */
export default function SeloDoRegistro({ registro }) {
  const { rotulo, cor } = situacaoDoRegistro(registro);
  return <Selo status={cor} rotulo={rotulo} testId="uso-situacao" />;
}
