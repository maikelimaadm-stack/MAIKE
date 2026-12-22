import React from "react";
import { Check, X } from "lucide-react";
import { t } from "@/lib/i18n";

/**
 * D-PROD-471 / D-PROD-474 — a faixa que avisa que o formulário do ponto está escolhendo no mapa (os pastos do cocho
 * ou o depósito de origem). A mesma na janela dos dados de um ponto e no painel dos pontos em lote.
 *
 * @param {{ tipo: "areas" | "deposito", marcados?: number, onConcluir: () => void }} p
 */
export default function FaixaEscolhaNoMapa({ tipo, marcados = 0, onConcluir }) {
  const pastos = tipo === "areas";
  return (
    <div className="mk-editor-escolha" role="status" data-testid="editor-escolha">
      <span className="mk-editor-escolha__texto">
        <strong>{pastos ? t("maps.toqueNosPastosNoMapa", "Toque nos pastos no mapa") : t("maps.toqueNoDepositoNoMapa", "Toque no depósito no mapa")}</strong>
        <small>{pastos ? (marcados === 1 ? t("maps.n1PastoMarcado", "1 pasto marcado") : t("maps.pastosMarcados", "{{marcados}} pastos marcados", { marcados })) : t("maps.oMapaMostraSoOsDepositos", "O mapa mostra só os depósitos")}</small>
      </span>
      <button type="button" className="mk-editor-escolha__ok" onClick={onConcluir} data-testid="editor-escolha-concluir">
        {pastos ? <><Check size={16} aria-hidden /> {t("common.concluir", "Concluir")}</> : <><X size={16} aria-hidden /> {t("common.cancelar", "Cancelar")}</>}
      </button>
    </div>
  );
}
