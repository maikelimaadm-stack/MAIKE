import React, { useState } from "react";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { CampoSelect, CampoTexto } from "@/components/gestao/GestaoFormParts";
import { CampoTextoLongo } from "@/components/patrimonio/PatrimonioFormParts";
import { iconesParaEscolher, opcoesDeCategoria } from "@/domain/makStudio/identidade";
import { cn } from "@/lib/utils";
import { t } from "@/lib/i18n";
import { LIMITES } from "../../../compartilhado/makStudio/constantes.js";

/** @param {{ titulo: string, valor: string, escolher: (id: string) => void }} props */
const EscolhaDoIcone = ({ titulo, valor, escolher }) => (
  <div className="mk-studio__nova-parte" role="radiogroup" aria-label={titulo}>
    <p className="mk-studio__nota">{titulo}</p>
    <div className="mk-studio__conta-acoes">
      {iconesParaEscolher().map(({ id, rotulo, Icone }) => (
        <button key={id} type="button" role="radio" aria-checked={valor === id} className={cn("tb-btn", valor === id ? "tb-btn-green" : "tb-btn-gray")} onClick={() => escolher(id)}><Icone className="h-4 w-4" aria-hidden /> {rotulo}</button>
      ))}
    </div>
  </div>
);

/**
 * O nome, a descrição, a categoria e o ícone do módulo (D-PROD-811). O aplicativo feito com ele acompanha o nome, e tem o ícone dele.
 * @param {{ mesa: import("./useMesaDoStudio").MesaDoStudio, aoFechar: () => void }} props
 */
export default function JanelaDoNome({ mesa, aoFechar }) {
  const def = /** @type {Record<string, any>} */ (mesa.modulo);
  const [nome, setNome] = useState(String(def.nome ?? ""));
  const [descricao, setDescricao] = useState(String(def.descricao ?? ""));
  const [categoria, setCategoria] = useState(String(def.categoria ?? "outros"));
  const [icone, setIcone] = useState(String(def.icone ?? ""));
  const app = mesa.aplicativo;
  const [doApp, setDoApp] = useState(String(app?.icone ?? ""));
  const [erro, setErro] = useState("");
  const enviar = async (/** @type {React.FormEvent} */ e) => {
    e.preventDefault();
    const novo = nome.trim();
    if (!novo) { setErro(t("studio.digaONomeDoModulo", "Diga o nome.")); return; }
    const noApp = { ...(app?.nome === def.nome && novo !== def.nome ? { nome: novo } : {}), ...(app && doApp !== (app.icone ?? "") ? { icone: doApp } : {}) };
    // O plural é do nome antigo, e o menu mostra o plural: sem ele, vale o nome novo.
    const plural = def.nome_plural !== undefined && novo !== def.nome ? { nome_plural: null } : {};
    // Só o que mudou: abrir e salvar não pode deixar o módulo publicado com mudança por testar.
    const dados = {
      ...(novo !== def.nome ? { nome: novo } : {}), ...(descricao.trim() !== (def.descricao ?? "") ? { descricao: descricao.trim() || null } : {}), ...(categoria !== (def.categoria ?? "outros") ? { categoria } : {}),
      ...(icone !== (def.icone ?? "") ? { icone } : {}), ...plural,
    };
    const partes = /** @type {any[]} */ ([
      ...(Object.keys(dados).length ? [["modulo", [{ op: "definir_dados", dados }]]] : []),
      ...(Object.keys(noApp).length ? [["aplicativo", [{ op: "definir_dados", dados: noApp }]]] : []),
    ]);
    if (!partes.length) { aoFechar(); return; }
    const problema = await mesa.mudarJuntos(partes);
    if (problema) setErro(problema); else aoFechar();
  };
  return (
    <B1Janela
      aberto
      onFechar={aoFechar}
      podeFechar={!mesa.guardando}
      titulo={t("studio.nomeCategoriaIcone", "Nome, categoria e ícone")}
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
          <CampoSelect label={t("studio.categoria", "Categoria")} value={categoria} onChange={setCategoria} options={opcoesDeCategoria()} span={12} />
        </div>
        <EscolhaDoIcone titulo={t("studio.icone", "Ícone")} valor={icone} escolher={setIcone} />
        {app ? <EscolhaDoIcone titulo={t("studio.iconeDoAplicativo", "Ícone do aplicativo")} valor={doApp} escolher={setDoApp} /> : null}
        {erro ? <p role="alert" className="mg-b1-field-msg">{erro}</p> : null}
      </form>
    </B1Janela>
  );
}
