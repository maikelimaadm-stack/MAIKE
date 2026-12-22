import React, { useState } from "react";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { CampoTexto } from "@/components/gestao/GestaoFormParts";
import { CampoTextoLongo } from "@/components/patrimonio/PatrimonioFormParts";
import { t } from "@/lib/i18n";
import { LIMITES } from "../../../compartilhado/makStudio/constantes.js";

/**
 * O nome e a descrição do módulo; o aplicativo feito com ele acompanha o nome.
 * @param {{ mesa: import("./useMesaDoStudio").MesaDoStudio, aoFechar: () => void }} props
 */
export default function JanelaDoNome({ mesa, aoFechar }) {
  const def = /** @type {Record<string, any>} */ (mesa.modulo);
  const [nome, setNome] = useState(String(def.nome ?? ""));
  const [descricao, setDescricao] = useState(String(def.descricao ?? ""));
  const [erro, setErro] = useState("");
  const enviar = async (/** @type {React.FormEvent} */ e) => {
    e.preventDefault();
    const novo = nome.trim();
    if (!novo) { setErro(t("studio.digaONomeDoModulo", "Diga o nome.")); return; }
    const acompanha = mesa.aplicativo?.nome === def.nome && novo !== def.nome;
    const problema = await mesa.mudarJuntos([
      ["modulo", [{ op: "definir_dados", dados: { nome: novo, descricao: descricao.trim() || null } }]],
      ...(acompanha ? /** @type {const} */ ([["aplicativo", [{ op: "definir_dados", dados: { nome: novo } }]]]) : []),
    ]);
    if (problema) setErro(problema); else aoFechar();
  };
  return (
    <B1Janela
      aberto
      onFechar={aoFechar}
      podeFechar={!mesa.guardando}
      titulo={t("studio.nomeEDescricao", "Nome e descrição")}
      testId="studio-janela-nome"
      rodape={(
        <>
          <button type="button" className="tb-btn tb-btn-gray" onClick={aoFechar} disabled={mesa.guardando}>{t("common.cancelar", "Cancelar")}</button>
          <button type="submit" form="studio-nome" className="tb-btn tb-btn-green" disabled={mesa.guardando}>{mesa.guardando ? t("common.salvando", "Salvando…") : t("common.salvar", "Salvar")}</button>
        </>
      )}
    >
      <form id="studio-nome" onSubmit={enviar} noValidate>
        <div className="b1 mg-b1-form-grid" style={/** @type {any} */ ({ "--b1-colunas": 1 })}>
          <CampoTexto label={t("common.nome", "Nome")} value={nome} onChange={setNome} required keepCase maxLength={LIMITES.nome} span={12} testId="studio-nome-campo" />
          <CampoTextoLongo label={t("studio.descricao", "Descrição")} value={descricao} onChange={setDescricao} maxLength={LIMITES.descricao} />
        </div>
        {erro ? <p role="alert" className="mg-b1-field-msg">{erro}</p> : null}
      </form>
    </B1Janela>
  );
}
