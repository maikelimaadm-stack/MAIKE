import React from "react";
import "@/styles/lancar-atividade.css";
import { useCelular } from "@/components/common/MobileSheet";
import { B1LinhaAcao, B1LinhaAviso, B1LinhasGrupo } from "@/components/cadastro/base1/B1Linhas";
import { Nota } from "@/components/lotes/LancLotePadrao";

/**
 * D-PROD-567 — a leitura que falhou (sem internet ou erro do servidor) não vira lista vazia: a nota de alerta de
 * sempre (`Nota alerta`) e o link "Tentar de novo" (o mesmo `mk-ati__link` da tela).
 *
 * MODELO BASE1 DO CELULAR (D-PROD-593): no celular, o aviso vermelho do modelo (que já é `role="alert"`, uma vez só) e "Tentar de novo" como linha de ação.
 * @param {{ texto: string, onTentarDeNovo?: (() => void) | null, testId?: string }} props
 */
export default function ErroDeLeitura({ texto, onTentarDeNovo = null, testId = "atividade-erro-leitura" }) {
  const celular = useCelular();
  if (celular) {
    return (
      <div data-testid={testId}>
        <B1LinhaAviso tom="erro">{texto}</B1LinhaAviso>
        {onTentarDeNovo ? (
          <B1LinhasGrupo>
            <B1LinhaAcao rotulo="Tentar de novo" aoTocar={onTentarDeNovo} semIcone testId={`${testId}-tentar`} />
          </B1LinhasGrupo>
        ) : null}
      </div>
    );
  }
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
