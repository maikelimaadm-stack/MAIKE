import React from "react";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { Botao, Nota } from "@/components/makStudio/PecasDoStudio";
import { useMontador } from "./useMesaDaAutomacao";
import { documentoPronto, prontasQueServem } from "@/domain/makAutomacoes/prontas";
import { fraseDaRecusa } from "@/services/makAutomacoesService";
import { t } from "@/lib/i18n";

/** Começar de uma automação pronta. @param {{ comecar: (documento: any) => void, aoFechar: () => void }} props */
export default function JanelaDeProntas({ comecar, aoFechar }) {
  const montador = useMontador();
  const servem = montador.data ? prontasQueServem(montador.data.existe) : [];
  return (
    <B1Janela aberto onFechar={aoFechar} titulo={t("automation.automacoesProntas", "Automações prontas")} testId="automacao-janela-prontas">
      {servem.map((p) => (
        <button key={p.id} type="button" className="mk-studio__modelo" onClick={() => comecar(documentoPronto(p.id))}><b>{p.nome}</b><span>{p.descricao}</span></button>
      ))}
      {montador.data && !servem.length ? <Nota>{t("automation.nenhumaPronta", "Nenhuma destas usa dados que você vê. Comece em branco.")}</Nota> : null}
      {montador.data ? null : <Nota>{montador.error ? fraseDaRecusa(montador.error, t("automation.confiraAInternet", "Confira a internet e tente de novo.")) : t("common.carregando", "Carregando…")}</Nota>}
      {montador.error && !montador.data ? <Botao rotulo={t("common.tentarNovamente", "Tentar novamente")} onClick={() => void montador.refetch()} /> : null}
    </B1Janela>
  );
}
