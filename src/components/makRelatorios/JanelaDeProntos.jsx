import React from "react";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { Nota } from "@/components/makStudio/PecasDoStudio";
import { semInternet, useMontadorDoRelatorio } from "./useMesaDoRelatorio";
import { documentoPronto, prontosQueServem } from "@/domain/makRelatorios/prontos";
import { t } from "@/lib/i18n";

/** Começar de um relatório pronto. @param {{ comecar: (documento: any) => void, aoFechar: () => void }} props */
export default function JanelaDeProntos({ comecar, aoFechar }) {
  const montador = useMontadorDoRelatorio();
  return (
    <B1Janela aberto onFechar={aoFechar} titulo={t("reports.relatoriosProntos", "Relatórios prontos")} testId="relatorio-janela-prontos">
      {montador.data ? prontosQueServem(montador.data.existe).map((p) => (
        <button key={p.id} type="button" className="mk-studio__modelo" onClick={() => comecar(documentoPronto(p.id))}><b>{p.nome}</b><span>{p.descricao}</span></button>
      )) : <Nota>{montador.error ? semInternet() : t("common.carregando", "Carregando…")}</Nota>}
    </B1Janela>
  );
}
