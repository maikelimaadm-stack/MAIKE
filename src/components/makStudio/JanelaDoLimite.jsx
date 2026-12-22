import React, { useState } from "react";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { CampoSelect, CampoTexto } from "@/components/gestao/GestaoFormParts";
import { CampoNumero } from "@/components/financeiroGestao/CamposLancamento";
import { lerNumeroLocal } from "@/lib/dinheiroDecimal";
import { condicaoEmPalavras } from "@/domain/makStudio/textosDoStudio";
import { t } from "@/lib/i18n";
import { LIMITES, novoIdDe } from "../../../compartilhado/makStudio/constantes.js";
import { camposVivos } from "../../../compartilhado/makStudio/definicao.js";
import { casasDoCampo, tipoDe } from "../../../compartilhado/makStudio/tipos.js";

/** @param {Record<string, any>} def */
export const camposDeNumero = (def) => camposVivos(def).filter((c) => tipoDe(c.tipo)?.base === "numero");

/**
 * Um limite de um campo de número: pede aprovação, avisa ou recusa.
 * @param {{ definicao: Record<string, any>, uso: "aprovacao"|"regra", salvar: (alteracoes: any[]) => Promise<string|null>, aoFechar: () => void }} props
 */
export default function JanelaDoLimite({ definicao, uso, salvar, aoFechar }) {
  const campos = camposDeNumero(definicao);
  const [f, setF] = useState({ entao: "avisar", campo: campos[0]?.id ?? "", op: "maior", valor: "", mensagem: "" });
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  const por = (/** @type {string} */ k) => (/** @type {string} */ v) => setF((x) => ({ ...x, [k]: v }));
  const campo = campos.find((c) => c.id === f.campo);
  const limites = { casas: campo ? casasDoCampo(campo) : 2, inteiros: 14 };

  const enviar = async (/** @type {React.FormEvent} */ e) => {
    e.preventDefault();
    const lido = lerNumeroLocal(f.valor, undefined, limites);
    if (!campo || !lido.ok) { setErro(t("studio.escrevaOLimite", "Escreva o limite em número.")); return; }
    const quando = { campo: campo.id, op: f.op, valor: lido.valor };
    const usados = (definicao.regras ?? []).map((/** @type {any} */ r) => r.id);
    setSalvando(true);
    const problema = await salvar(uso === "aprovacao"
      ? [{ op: "definir_fluxo", fluxo: { confirmacao: true, aprovacao: { quando } } }]
      : [{ op: "definir_regra", item: { id: novoIdDe(`${f.entao} ${campo.rotulo}`, usados, "r"), quando, entao: f.entao, mensagem: f.mensagem.trim() || condicaoEmPalavras(quando, campos), campo: campo.id } }]);
    setSalvando(false);
    if (problema) setErro(problema); else aoFechar();
  };
  return (
    <B1Janela
      aberto
      onFechar={aoFechar}
      podeFechar={!salvando}
      titulo={uso === "aprovacao" ? t("studio.pedirAprovacao", "Pedir aprovação") : t("studio.novaRegra", "Nova regra")}
      testId="studio-janela-limite"
      rodape={(
        <>
          <button type="button" className="tb-btn tb-btn-gray" onClick={aoFechar} disabled={salvando}>{t("common.cancelar", "Cancelar")}</button>
          <button type="submit" form="studio-limite" className="tb-btn tb-btn-green" disabled={salvando}>{salvando ? t("common.salvando", "Salvando…") : t("common.salvar", "Salvar")}</button>
        </>
      )}
    >
      <form id="studio-limite" onSubmit={enviar} noValidate>
        <div className="b1 mg-b1-form-grid" style={/** @type {any} */ ({ "--b1-colunas": 1 })}>
          {uso === "regra" ? <CampoSelect label={t("studio.oQueFazer", "O que fazer")} value={f.entao} onChange={por("entao")} span={12} options={[{ value: "avisar", label: t("studio.soAvisar", "Só avisar") }, { value: "recusar", label: t("studio.naoDeixarSalvar", "Não deixar salvar") }]} /> : null}
          <CampoSelect label={t("studio.campo", "Campo")} value={f.campo} onChange={por("campo")} span={12} options={campos.map((c) => ({ value: c.id, label: c.rotulo }))} />
          <CampoSelect label={t("studio.quandoEstiver", "Quando estiver")} value={f.op} onChange={por("op")} span={12} options={[{ value: "maior", label: t("studio.acimaDoLimite", "Acima do limite") }, { value: "menor", label: t("studio.abaixoDoLimite", "Abaixo do limite") }]} />
          <CampoNumero label={t("studio.limite", "Limite")} value={f.valor} onChange={por("valor")} locale={/** @type {any} */ (undefined)} limites={limites} span={12} testId="studio-limite-valor" />
          {uso === "regra" ? <CampoTexto label={t("studio.mensagem", "Mensagem para quem lança")} value={f.mensagem} onChange={por("mensagem")} keepCase maxLength={LIMITES.rotulo} span={12} /> : null}
        </div>
        {erro ? <p role="alert" className="mg-b1-field-msg">{erro}</p> : null}
      </form>
    </B1Janela>
  );
}
