import React, { createContext } from "react";
import ImpressaoCadastroBase1 from "@/components/cadastro/base1/ImpressaoCadastroBase1";
import { periodoNaTela } from "@/domain/makRelatorios/palavras";

/** @typedef {{ nome: string, em: string, aoFim: () => void }} OQueImprimir o painel, a hora em que se pediu e o que fazer no fim */
/** No papel, o que não veio continua dito: tentar de novo agora sairia impresso como "Fazendo as contas…". */
export const NoPapel = createContext(false);
const nada = () => "";

/**
 * O painel no papel (D-PROD-860): o que está na tela, um embaixo do outro, com o período e a escolha no alto.
 * @param {{ folha: OQueImprimir, periodo: any, soDe: string, children: React.ReactNode }} props
 */
export default function FolhaDoPainel({ folha, periodo, soDe, children }) {
  return (
    <ImpressaoCadastroBase1 titulo={folha.nome} modo="lista" geradoEm={folha.em} onFim={folha.aoFim} filtrosTexto={[periodo ? periodoNaTela(periodo) : "", soDe].filter(Boolean).join(" · ")} registro={null} colunas={[]} linhas={[]} getFieldValue={nada}>
      <NoPapel.Provider value><div className="mk-pnl">{children}</div></NoPapel.Provider>
    </ImpressaoCadastroBase1>
  );
}
