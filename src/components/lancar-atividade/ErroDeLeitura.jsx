import React from "react";
import "@/styles/lancar-atividade.css";
import { Nota } from "@/components/lotes/LancLotePadrao";

/**
 * D-PROD-567 — a leitura que falhou (sem internet ou erro do servidor) não vira lista vazia: a nota de alerta de
 * sempre (`Nota alerta`) e o link "Tentar de novo" (o mesmo `mk-ati__link` da tela).
 * @param {{ texto: string, onTentarDeNovo?: (() => void) | null, testId?: string }} props
 */
export default function ErroDeLeitura({ texto, onTentarDeNovo = null, testId = "atividade-erro-leitura" }) {
  return (
    <div role="alert" data-testid={testId}>
      <Nota alerta>{texto}</Nota>
      {onTentarDeNovo ? (
        <button type="button" className="mk-ati__link" onClick={onTentarDeNovo} data-testid={`${testId}-tentar`}>
          Tentar de novo
        </button>
      ) : null}
    </div>
  );
}
