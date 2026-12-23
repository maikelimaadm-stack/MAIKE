import React, { useState } from "react";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { CampoSelect, CampoTexto } from "@/components/gestao/GestaoFormParts";
import { Nota } from "./PecasDoStudio";
import { CONTAGEM, alteracoesDoTotal, listasDeItens, numerosDoItem, operacoesDoTotal, totalEmPalavras } from "@/domain/makStudio/listaDeItens";
import { campoComONome, gruposHerdados } from "@/domain/makStudio/montagem";
import { notifyInfo } from "@/lib/maikeNotify";
import { t } from "@/lib/i18n";
import { LIMITES } from "../../../compartilhado/makStudio/constantes.js";

/**
 * O total de uma lista de itens, novo ou que já existe: de que lista, que conta e de que campo.
 * @param {{ def: Record<string, any>, campo: Record<string, any>|null, lista: string, salvar: (alteracoes: any[]) => Promise<string|null>, aoFechar: () => void }} props
 */
export default function JanelaDoTotal({ def, campo, lista, salvar, aoFechar }) {
  const listas = listasDeItens(def);
  const comeco = (/** @type {string} */ id) => numerosDoItem(listas.find((l) => l.id === id));
  // O último número do item é, quase sempre, o resultado dele.
  const [f, setF] = useState(() => ({ rotulo: campo?.rotulo ?? "", lista, operacao: campo?.total?.operacao ?? (campo || comeco(lista).length ? "soma" : CONTAGEM), campo: campo?.total?.campo ?? comeco(lista).at(-1)?.id ?? "" }));
  const [mexeuNoNome, setMexeuNoNome] = useState(Boolean(campo));
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  const daqui = listas.find((l) => l.id === f.lista);
  const numeros = comeco(f.lista);
  const total = { itens: f.lista, operacao: f.operacao, ...(f.operacao === CONTAGEM ? {} : { campo: f.campo }) };
  const nome = mexeuNoNome ? f.rotulo : f.operacao === CONTAGEM ? t("studio.quantidadeDe", "Quantidade de {{lista}}", { lista: String(daqui?.rotulo ?? "").toLocaleLowerCase() }) : f.campo ? totalEmPalavras(daqui, total) : "";
  const enviar = async (/** @type {React.FormEvent} */ e) => {
    e.preventDefault();
    const outro = nome.trim() !== campo?.rotulo ? campoComONome(def, nome, campo?.id) : null;
    const falta = !nome.trim() ? t("studio.digaONomeDoTotal", "Diga o nome do total.") : f.operacao !== CONTAGEM && !numeros.some((c) => c.id === f.campo) ? t("studio.escolhaOCampoDoTotal", "Escolha o campo do item que entra na conta.")
      : outro ? t("studio.jaExisteOCampo", "Já existe o campo \"{{campo}}\". Dê outro nome.", { campo: outro.rotulo }) : "";
    if (falta) { setErro(falta); return; }
    const feito = alteracoesDoTotal(def, campo, { ...f, rotulo: nome });
    // O total de uma lista restrita fica restrito também, e quem já usava este total vai junto.
    const herdado = gruposHerdados(def, feito.campo);
    if ("problema" in herdado) { setErro(herdado.problema); return; }
    const grupos = Object.entries(herdado.grupos).map(([id, grupo]) => ({ op: "alterar_campo", campo: id, dados: { grupo_acesso: grupo } }));
    if (!feito.alteracoes.length && !grupos.length) { aoFechar(); return; }
    setSalvando(true);
    const problema = await salvar([...feito.alteracoes, ...grupos]);
    setSalvando(false);
    if (problema) { setErro(problema); return; }
    if (herdado.grupos[feito.id]) notifyInfo(t("studio.ficouRestrito", "{{campo}} ficou restrito", { campo: nome.trim() }), t("studio.ficouRestritoNota", "Ele usa um valor que só algumas pessoas veem, então só elas veem este também."));
    aoFechar();
  };
  return (
    <B1Janela
      aberto
      onFechar={aoFechar}
      podeFechar={!salvando}
      titulo={campo ? t("studio.alterarTotal", "Alterar total") : t("studio.novoTotal", "Novo total")}
      testId="studio-janela-total"
      rodape={(
        <>
          <button type="button" className="tb-btn tb-btn-gray" onClick={aoFechar} disabled={salvando}>{t("common.cancelar", "Cancelar")}</button>
          <button type="submit" form="studio-total" className="tb-btn tb-btn-green" disabled={salvando}>{salvando ? t("common.salvando", "Salvando…") : t("common.salvar", "Salvar")}</button>
        </>
      )}
    >
      <form id="studio-total" onSubmit={enviar} noValidate>
        <div className="b1 mg-b1-form-grid" style={/** @type {any} */ ({ "--b1-colunas": 1 })}>
          {listas.length > 1 ? <CampoSelect label={t("studio.listaDeItens", "Lista de itens")} value={f.lista} onChange={(/** @type {string} */ v) => setF((x) => ({ ...x, lista: v, campo: comeco(v).at(-1)?.id ?? "" }))} options={listas.map((l) => ({ value: l.id, label: l.rotulo }))} required span={12} /> : null}
          <CampoSelect label={t("studio.contaDoTotal", "Conta")} value={f.operacao} onChange={(/** @type {string} */ v) => setF((x) => ({ ...x, operacao: v }))} options={operacoesDoTotal()} required span={12} />
          {f.operacao === CONTAGEM ? null : <CampoSelect label={t("studio.campoDoItem", "Campo do item")} value={f.campo} onChange={(/** @type {string} */ v) => setF((x) => ({ ...x, campo: v }))} options={numeros.map((c) => ({ value: c.id, label: c.rotulo }))} placeholder={t("studio.escolha", "Escolha")} required span={12} dica={numeros.length ? undefined : t("studio.semNumeroNoItem", "Este item ainda não tem um campo de número.")} />}
          <CampoTexto label={t("common.nome", "Nome")} value={nome} onChange={(/** @type {string} */ v) => { setMexeuNoNome(true); setF((x) => ({ ...x, rotulo: v })); }} required keepCase maxLength={LIMITES.rotulo} span={12} testId="studio-total-nome" />
        </div>
        <Nota>{t("studio.totalNaConta", "O total aparece junto da lista e pode entrar nas contas e nas regras do módulo.")}</Nota>
        {erro ? <p role="alert" className="mg-b1-field-msg">{erro}</p> : null}
      </form>
    </B1Janela>
  );
}
