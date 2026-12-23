import React, { useMemo, useState } from "react";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { CampoSelect, CampoTexto } from "@/components/gestao/GestaoFormParts";
import { Nota } from "./PecasDoStudio";
import { DO_CAMPO, definirEfeito, escolhasDoEfeito, faltaParaOEfeito, informacoesDoEfeito, problemaDasEscolhas } from "@/domain/makStudio/efeitos";
import { nomeDoEfeito } from "@/domain/makStudio/textosDoStudio";
import { t } from "@/lib/i18n";
import { LIMITES, iguais } from "../../../compartilhado/makStudio/constantes.js";

/** O que vale quando não se escreve nada. @type {Record<string, string>} */
const PADRAO = { get motivo() { return t("studio.consumoInterno", "Consumo interno"); }, get unidade() { return t("studio.aUnidadeDoProduto", "A do campo ou a do produto"); } };

/**
 * De que campos sai cada informação do lançamento que o módulo deixa pronto em outro módulo.
 * @param {{ definicao: Record<string, any>, tipo: string, item?: any, salvar: (alteracoes: any[]) => Promise<string|null>, aoFechar: () => void }} props
 */
export default function JanelaDoEfeito({ definicao, tipo, item, salvar, aoFechar }) {
  const infos = useMemo(() => informacoesDoEfeito(definicao, tipo), [definicao, tipo]);
  const falta = faltaParaOEfeito(infos);
  const [f, setF] = useState(() => escolhasDoEfeito(infos, item));
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);
  const por = (/** @type {string} */ k) => (/** @type {string} */ v) => setF((x) => ({ ...x, [k]: v }));
  const enviar = async (/** @type {React.FormEvent} */ e) => {
    e.preventDefault();
    const errado = problemaDasEscolhas(infos, f);
    if (errado) { setErro(errado); return; }
    const mudancas = definirEfeito(definicao, tipo, f, item);
    if (mudancas.length === 1 && iguais(mudancas[0].item, item)) { aoFechar(); return; }
    setSalvando(true);
    const problema = await salvar(mudancas);
    setSalvando(false);
    if (problema) setErro(problema); else aoFechar();
  };
  return (
    <B1Janela
      aberto
      onFechar={aoFechar}
      podeFechar={!salvando}
      titulo={nomeDoEfeito(tipo)}
      testId="studio-janela-efeito"
      rodape={(
        <>
          <button type="button" className="tb-btn tb-btn-gray" onClick={aoFechar} disabled={salvando}>{t("common.cancelar", "Cancelar")}</button>
          <button type="submit" form="studio-efeito" className="tb-btn tb-btn-green" disabled={salvando || falta.length > 0}>{salvando ? t("common.salvando", "Salvando…") : t("common.salvar", "Salvar")}</button>
        </>
      )}
    >
      {falta.length ? <Nota>{t("studio.faltaCampoParaOEfeito", "Falta no módulo um campo para: {{nomes}}. Crie em Campos e volte aqui.", { nomes: falta.join(", ") })}</Nota> : (
        <form id="studio-efeito" onSubmit={enviar} noValidate>
          <p className="mk-studio__nota">{tipo === "estoque.saida"
            ? t("studio.efeitoNota", "Escolha de que campo do módulo sai cada informação. Ao confirmar um registro, a saída fica pronta, e nada muda até alguém conferir e confirmar.")
            : t("studio.efeitoNotaLancamento", "Escolha de que campo do módulo sai cada informação. Ao confirmar um registro, o lançamento fica pronto, e nada muda até alguém conferir e confirmar.")}
          {tipo.startsWith("financeiro.") ? ` ${t("studio.efeitoNotaFinanceiro", "Depois disso ele entra no Financeiro como rascunho, e só vale quando for confirmado lá.")}` : ""}</p>
          <div className="b1 mg-b1-form-grid" style={/** @type {any} */ ({ "--b1-colunas": 1 })}>
            {infos.map((i) => {
              const doCampo = i.texto && f[i.id].startsWith(DO_CAMPO);
              return (
                <React.Fragment key={i.id}>
                  {!i.texto ? <CampoSelect label={i.nome} value={f[i.id]} onChange={por(i.id)} span={12} options={i.opcoes ?? [...(i.vazio ? [{ value: "", label: i.vazio }] : []), ...i.campos]} /> : null}
                  {i.texto && i.campos.length ? <CampoSelect label={t("studio.deOndeSai", "De onde sai: {{nome}}", { nome: i.nome })} value={doCampo ? f[i.id] : ""} onChange={por(i.id)} span={12} options={[{ value: "", label: t("studio.escrevoAqui", "Escrevo aqui, igual para todos") }, ...i.campos.map((c) => ({ value: `${DO_CAMPO}${c.value}`, label: c.label }))]} /> : null}
                  {i.texto && !doCampo ? <CampoTexto label={i.nome} value={f[i.id]} onChange={por(i.id)} keepCase maxLength={LIMITES.rotulo} placeholder={PADRAO[i.id]} span={12} /> : null}
                </React.Fragment>
              );
            })}
          </div>
          {erro ? <p role="alert" className="mg-b1-field-msg">{erro}</p> : null}
        </form>
      )}
    </B1Janela>
  );
}
