import React, { useState } from "react";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { CampoTexto } from "@/components/gestao/GestaoFormParts";
import { CADASTROS_DO_STUDIO } from "@/domain/makStudio/cadastrosDoStudio";
import { t } from "@/lib/i18n";
import { CATALOGO_DO_MAIKE } from "../../../compartilhado/makStudio/hospedeiro/maike.js";
import { MODELOS_DO_MAIKE } from "../../../compartilhado/makStudio/hospedeiro/modelos/index.js";
import { LIMITES } from "../../../compartilhado/makStudio/constantes.js";
import { modelosQueServem } from "../../../compartilhado/makStudio/modelos.js";

/**
 * Começar em branco (pede só o nome), de um modelo pronto, ou escolher o cadastro que ganha campos (D-PROD-749).
 * @param {{ como: "branco"|"modelo"|"cadastro", escolherCadastro: (alvo: string) => void, comecar: (fazer: (c: any) => any) => void, aoFechar: () => void }} props
 */
export default function JanelaDeComeco({ como, escolherCadastro, comecar, aoFechar }) {
  const [nome, setNome] = useState("");
  const [erro, setErro] = useState("");
  if (como === "cadastro") {
    return (
      <B1Janela aberto onFechar={aoFechar} titulo={t("studio.camposNumCadastro", "Campos num cadastro")} testId="studio-janela-cadastro">
        {CADASTROS_DO_STUDIO.map((c) => (
          <button key={c.alvo} type="button" className="mk-studio__modelo" onClick={() => escolherCadastro(c.alvo)}>
            <b>{c.nome}</b><span>{t("studio.camposNumCadastroNota", "Os campos que você criar entram na ficha, na tabela e nos filtros.")}</span>
          </button>
        ))}
      </B1Janela>
    );
  }
  if (como === "modelo") {
    return (
      <B1Janela aberto onFechar={aoFechar} titulo={t("studio.modelosProntos", "Modelos prontos")} testId="studio-janela-modelos">
        {modelosQueServem(MODELOS_DO_MAIKE, { catalogo: CATALOGO_DO_MAIKE }).map((m) => (
          <button key={m.id} type="button" className="mk-studio__modelo" onClick={() => comecar((c) => c.doModelo(MODELOS_DO_MAIKE.find((x) => x.id === m.id)))}>
            <b>{m.nome}</b><span>{m.descricao}</span>
          </button>
        ))}
      </B1Janela>
    );
  }
  return (
    <B1Janela
      aberto
      onFechar={aoFechar}
      titulo={t("studio.novoModulo", "Novo módulo")}
      testId="studio-janela-branco"
      rodape={(
        <>
          <button type="button" className="tb-btn tb-btn-gray" onClick={aoFechar}>{t("common.cancelar", "Cancelar")}</button>
          <button type="submit" form="studio-branco" className="tb-btn tb-btn-green">{t("studio.comecar", "Começar")}</button>
        </>
      )}
    >
      <form
        id="studio-branco"
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (!nome.trim()) { setErro(t("studio.digaONomeDoModulo", "Diga o nome.")); return; }
          comecar((c) => c.emBranco(nome.trim()));
        }}
      >
        <div className="b1 mg-b1-form-grid" style={/** @type {any} */ ({ "--b1-colunas": 1 })}>
          <CampoTexto label={t("common.nome", "Nome")} value={nome} onChange={setNome} required keepCase maxLength={LIMITES.nome} span={12} error={erro || undefined} testId="studio-branco-nome" />
        </div>
      </form>
    </B1Janela>
  );
}
