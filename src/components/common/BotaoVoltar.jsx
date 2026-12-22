import React from "react";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { t } from "@/lib/i18n";

/** O ícone da ação Voltar, da biblioteca única (R17). */
const IconeVoltar = ICONE_DA_ACAO.voltar.web;

/**
 * D-PROD-565 (R16) — o "Voltar" de um passo dentro de uma janela (editar → ver, excluir → ver, revisão → formulário):
 * só o ícone, sempre à esquerda do rodapé, como o voltar das telas (D-PROD-564). O nome continua para quem ouve a
 * tela (`rotulo`). Na web, no celular e no app (iPhone e Android) o desenho é o mesmo: círculo de 40 px (44 no
 * toque) com a seta, fundo cinza do sistema.
 *
 * @param {{ onClick: () => void, disabled?: boolean, rotulo?: string, testId?: string, className?: string }} props
 */
export default function BotaoVoltar({ onClick, disabled = false, rotulo = t("common.voltar", "Voltar"), testId, className = "" }) {
  return (
    <button
      type="button"
      className={`mk-voltar-icone${className ? ` ${className}` : ""}`}
      onClick={onClick}
      disabled={disabled}
      aria-label={rotulo}
      title={rotulo}
      data-testid={testId}
    >
      <IconeVoltar size={20} aria-hidden />
    </button>
  );
}
