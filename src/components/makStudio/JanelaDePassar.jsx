import React from "react";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { quantosRegistros } from "@/domain/makStudio/visoes";
import { t } from "@/lib/i18n";

/**
 * Para que etapa passar o que está marcado.
 * @param {{ destinos: Array<{ id: string, rotulo: string, quantos: number }>, total: number, salvando: boolean, aoEscolher: (id: string) => void, aoFechar: () => void }} props `quantos`: dos marcados, os que podem ir para lá
 */
export default function JanelaDePassar({ destinos, total, salvando, aoEscolher, aoFechar }) {
  return (
    <B1Janela aberto onFechar={aoFechar} podeFechar={!salvando} titulo={t("studio.passarPara", "Passar para")} testId="uso-janela-passar">
      {destinos.map((o) => (
        <button key={o.id} type="button" className="mk-studio__modelo" disabled={salvando} onClick={() => aoEscolher(o.id)} data-testid={`uso-passar-${o.id}`}>
          <b>{o.rotulo}</b>
          {total > 1 ? <span>{o.quantos === total ? quantosRegistros(total) : t("studio.podemPassar", "{{quantos}} de {{total}} podem ir para esta", { quantos: o.quantos, total })}</span> : null}
        </button>
      ))}
    </B1Janela>
  );
}
