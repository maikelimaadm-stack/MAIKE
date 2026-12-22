import React, { useState } from "react";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { CampoTextoLongo } from "@/components/patrimonio/PatrimonioFormParts";
import { t } from "@/lib/i18n";

/**
 * Pede o motivo antes de recusar ou cancelar um registro.
 * @param {{ titulo: string, confirmar: string, salvando: boolean, aoConfirmar: (motivo: string) => void, aoFechar: () => void }} props
 */
export default function JanelaDoMotivo({ titulo, confirmar, salvando, aoConfirmar, aoFechar }) {
  const [motivo, setMotivo] = useState("");
  const [erro, setErro] = useState("");
  const enviar = (/** @type {React.FormEvent} */ e) => {
    e.preventDefault();
    if (!motivo.trim()) { setErro(t("studio.escrevaOMotivo", "Escreva o motivo.")); return; }
    aoConfirmar(motivo.trim());
  };
  return (
    <B1Janela
      aberto
      onFechar={aoFechar}
      podeFechar={!salvando}
      titulo={titulo}
      testId="uso-janela-motivo"
      rodape={(
        <>
          <button type="button" className="tb-btn tb-btn-gray" onClick={aoFechar} disabled={salvando}>{t("common.voltar", "Voltar")}</button>
          <button type="submit" form="uso-motivo" className="tb-btn tb-btn-red" disabled={salvando}>{salvando ? t("common.salvando", "Salvando…") : confirmar}</button>
        </>
      )}
    >
      <form id="uso-motivo" onSubmit={enviar} noValidate>
        <div className="b1 mg-b1-form-grid" style={/** @type {any} */ ({ "--b1-colunas": 1 })}>
          <CampoTextoLongo label={t("studio.motivo", "Motivo")} value={motivo} onChange={setMotivo} maxLength={300} />
        </div>
        {erro ? <p role="alert" className="mg-b1-field-msg">{erro}</p> : null}
      </form>
    </B1Janela>
  );
}
