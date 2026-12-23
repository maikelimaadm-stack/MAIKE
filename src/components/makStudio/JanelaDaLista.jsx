import React, { useState } from "react";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { B1CampoChave } from "@/components/cadastro/base1/B1Field";
import { CampoSelect, CampoTexto } from "@/components/gestao/GestaoFormParts";
import { CampoTextoLongo } from "@/components/patrimonio/PatrimonioFormParts";
import { Nota } from "./PecasDoStudio";
import { novaListaDeItens } from "@/domain/makStudio/listaDeItens";
import { campoComONome } from "@/domain/makStudio/montagem";
import { t } from "@/lib/i18n";
import { LIMITES, semAcento } from "../../../compartilhado/makStudio/constantes.js";

/**
 * Uma lista de itens nova: o nome dela e o que cada item tem. O tipo de cada campo nasce do nome, e se ajusta depois.
 * @param {{ def: Record<string, any>, secoes: Array<{ id: string, rotulo: string }>, salvar: (alteracoes: any[]) => Promise<string|null>, aoFechar: () => void }} props
 */
export default function JanelaDaLista({ def, secoes, salvar, aoFechar }) {
  const [f, setF] = useState({ rotulo: "", nomes: "", obrigatorio: false, secao: secoes[0]?.id ?? "" });
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  const por = (/** @type {string} */ k) => (/** @type {any} */ v) => setF((x) => ({ ...x, [k]: v }));
  const enviar = async (/** @type {React.FormEvent} */ e) => {
    e.preventDefault();
    const outro = f.rotulo.trim() ? campoComONome(def, f.rotulo) : null;
    const nomes = [...new Set(f.nomes.split("\n").map((x) => x.trim()).filter(Boolean))];
    const quantos = nomes.length;
    const repetido = nomes.find((x, i) => nomes.findIndex((y) => semAcento(y) === semAcento(x)) !== i);
    const falta = !f.rotulo.trim() ? t("studio.digaONomeDaLista", "Diga o nome da lista.") : outro ? t("studio.jaExisteOCampo", "Já existe o campo \"{{campo}}\". Dê outro nome.", { campo: outro.rotulo })
      : !quantos ? t("studio.escrevaOsCamposDoItem", "Escreva pelo menos um campo do item.") : quantos > LIMITES.camposNaLinha ? t("studio.camposDemaisNoItem", "Cada item aceita até {{quantos}} campos.", { quantos: LIMITES.camposNaLinha })
        : repetido ? t("studio.jaExisteOCampo", "Já existe o campo \"{{campo}}\". Dê outro nome.", { campo: repetido }) : "";
    if (falta) { setErro(falta); return; }
    setSalvando(true);
    const problema = await salvar(novaListaDeItens(f));
    setSalvando(false);
    if (problema) setErro(problema); else aoFechar();
  };
  return (
    <B1Janela
      aberto
      onFechar={aoFechar}
      podeFechar={!salvando}
      titulo={t("studio.novaListaDeItens", "Nova lista de itens")}
      testId="studio-janela-lista"
      rodape={(
        <>
          <button type="button" className="tb-btn tb-btn-gray" onClick={aoFechar} disabled={salvando}>{t("common.cancelar", "Cancelar")}</button>
          <button type="submit" form="studio-lista" className="tb-btn tb-btn-green" disabled={salvando}>{salvando ? t("common.salvando", "Salvando…") : t("common.salvar", "Salvar")}</button>
        </>
      )}
    >
      <form id="studio-lista" onSubmit={enviar} noValidate>
        <div className="b1 mg-b1-form-grid" style={/** @type {any} */ ({ "--b1-colunas": 1 })}>
          <CampoTexto label={t("studio.nomeDaLista", "Nome da lista")} value={f.rotulo} onChange={por("rotulo")} required keepCase maxLength={LIMITES.rotulo} span={12} testId="studio-lista-nome" />
          <CampoTextoLongo label={t("studio.camposDoItemUmPorLinha", "O que cada item tem, um por linha")} value={f.nomes} onChange={por("nomes")} maxLength={LIMITES.textoLongo} />
          {secoes.length > 1 ? <CampoSelect label={t("studio.parteDoFormulario", "Parte do formulário")} value={f.secao} onChange={por("secao")} options={secoes.map((s) => ({ value: s.id, label: s.rotulo }))} span={12} /> : null}
          <B1CampoChave label={t("studio.pedePeloMenosUmItem", "Pede pelo menos um item")} span={12} checked={f.obrigatorio} onChange={por("obrigatorio")} />
        </div>
        <Nota>{t("studio.listaDeItensExemplo", "Por exemplo: Produto, Quantidade, Preço. Depois de salvar, ajuste cada campo e faça a conta do item.")}</Nota>
        {erro ? <p role="alert" className="mg-b1-field-msg">{erro}</p> : null}
      </form>
    </B1Janela>
  );
}
