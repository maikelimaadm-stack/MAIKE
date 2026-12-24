import React from "react";
import { useQueryClient } from "@tanstack/react-query";
import VersoesDaDefinicao from "@/components/makStudio/VersoesDaDefinicao";
import { CHAVE_DAS_AUTOMACOES } from "./useMesaDaAutomacao";
import { fraseDaRecusa, mudarSituacao, voltarParaVersao } from "@/services/makAutomacoesService";
import { t } from "@/lib/i18n";

/** As versões publicadas, a volta a uma delas e tirar de uso. @param {{ mesa: import("./useMesaDaAutomacao").MesaDaAutomacao, empresaId: string, aoArquivar: () => void }} props */
export default function AbaVersoesDaAutomacao({ mesa, empresaId, aoArquivar }) {
  const cliente = useQueryClient();
  return (
    <VersoesDaDefinicao
      gravada={mesa.gravada} pendente={mesa.pendente} travada={Boolean(mesa.ocupada)} testId="automacao-versoes" empresaId={empresaId} aoArquivar={aoArquivar} aoMudar={() => cliente.invalidateQueries({ queryKey: [CHAVE_DAS_AUTOMACOES] })}
      porta={{ voltar: (d, numero) => voltarParaVersao(d, numero, empresaId), situacao: (d, s) => mudarSituacao(d, s, empresaId), frase: (e) => fraseDaRecusa(e, t("automation.confiraAInternet", "Confira a internet e tente de novo.")) }}
      textos={{
        voltar: (numero) => t("automation.voltarNota", "Ela volta a ser montada como na versão {{numero}}. O que está rodando só muda quando você tocar em Atualizar.", { numero }),
        tirar: t("automation.tirarDeUsoNota", "Ela para em todas as fazendas. Ligar de novo a traz de volta."), tirarDetalhe: t("automation.tirarDeUsoDetalhe", "Para em todas as fazendas e continua na lista."),
        arquivar: t("automation.arquivarNota", "Ela para, sai da lista e não recebe mais versões. Os avisos já enviados continuam."), arquivarDetalhe: t("automation.arquivarDetalhe", "Para e sai da lista."),
      }}
    />
  );
}
