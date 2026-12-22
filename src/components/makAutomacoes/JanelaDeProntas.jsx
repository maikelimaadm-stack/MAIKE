import React from "react";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { Nota } from "@/components/makStudio/PecasDoStudio";
import { useMontador } from "./useMesaDaAutomacao";
import { documentoPronto, prontasQueServem } from "@/domain/makAutomacoes/prontas";
import { t } from "@/lib/i18n";

/** Começar de uma automação pronta. @param {{ comecar: (documento: any) => void, aoFechar: () => void }} props */
export default function JanelaDeProntas({ comecar, aoFechar }) {
  const montador = useMontador();
  return (
    <B1Janela aberto onFechar={aoFechar} titulo={t("automation.automacoesProntas", "Automações prontas")} testId="automacao-janela-prontas">
      {montador.data ? prontasQueServem(montador.data.existe).map((p) => (
        <button key={p.id} type="button" className="mk-studio__modelo" onClick={() => comecar(documentoPronto(p.id))}><b>{p.nome}</b><span>{p.descricao}</span></button>
      )) : <Nota>{montador.error ? t("automation.confiraAInternet", "Confira a internet e tente de novo.") : t("common.carregando", "Carregando…")}</Nota>}
    </B1Janela>
  );
}
