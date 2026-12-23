import React from "react";
import { B1TituloGrupo } from "@/components/cadastro/base1/B1Field";
import { t } from "@/lib/i18n";

/**
 * D-PROD-773 — os campos criados no MAK Studio num formulário sem guias: uma parte com título, depois dos campos do sistema.
 * Sem campo criado, nada aparece. `b1-cartao-campos`: no celular, as linhas ficam no mesmo recuo das de cima.
 * @param {{
 *   mais: import("@/components/makStudio/maisCampos").MaisCamposDoCadastro|null, registro: any, editando: boolean,
 *   controle: React.RefObject<import("@/components/makStudio/maisCampos").ControleDoBloco|null>,
 * }} props `controle`: o formulário pergunta a ele, na hora de salvar, o que vai no envio
 */
export default function SecaoMaisCampos({ mais, registro, editando, controle }) {
  if (!mais) return null;
  return (
    <>
      <B1TituloGrupo titulo={t("studio.maisCampos", "Mais campos")} secao />
      <div className="col-span-12 b1-cartao-campos"><mais.Bloco ref={controle} mais={mais} registro={registro} editando={editando} /></div>
    </>
  );
}
