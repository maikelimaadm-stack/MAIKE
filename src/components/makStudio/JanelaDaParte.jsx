import React, { useState } from "react";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { CampoTexto } from "@/components/gestao/GestaoFormParts";
import { t } from "@/lib/i18n";
import { LIMITES } from "../../../compartilhado/makStudio/constantes.js";

/**
 * O nome de uma parte do formulário, nova ou que já existe.
 * @param {{ nome: string|null, salvando: boolean, salvar: (nome: string) => Promise<string|null>, aoFechar: () => void }} props `nome` nulo = nova
 */
export default function JanelaDaParte({ nome, salvando, salvar, aoFechar }) {
  const [texto, setTexto] = useState(nome ?? "");
  const [erro, setErro] = useState("");
  const enviar = async (/** @type {React.FormEvent} */ e) => {
    e.preventDefault();
    if (!texto.trim()) { setErro(t("studio.digaONomeDaParte", "Diga o nome da parte.")); return; }
    if (texto.trim() === nome) { aoFechar(); return; }
    const problema = await salvar(texto.trim());
    if (problema) setErro(problema); else aoFechar();
  };
  return (
    <B1Janela
      aberto
      onFechar={aoFechar}
      podeFechar={!salvando}
      titulo={nome === null ? t("studio.novaParte", "Nova parte") : t("studio.renomearParte", "Renomear parte")}
      testId="studio-janela-parte"
      rodape={(
        <>
          <button type="button" className="tb-btn tb-btn-gray" onClick={aoFechar} disabled={salvando}>{t("common.cancelar", "Cancelar")}</button>
          <button type="submit" form="studio-parte" className="tb-btn tb-btn-green" disabled={salvando}>{salvando ? t("common.salvando", "Salvando…") : t("common.salvar", "Salvar")}</button>
        </>
      )}
    >
      <form id="studio-parte" onSubmit={enviar} noValidate>
        <div className="b1 mg-b1-form-grid" style={/** @type {any} */ ({ "--b1-colunas": 1 })}>
          <CampoTexto label={t("common.nome", "Nome")} value={texto} onChange={setTexto} required keepCase maxLength={LIMITES.rotulo} span={12} error={erro || undefined} testId="studio-parte-nome" />
        </div>
      </form>
    </B1Janela>
  );
}
