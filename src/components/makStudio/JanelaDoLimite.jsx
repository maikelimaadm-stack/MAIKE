import React, { useState } from "react";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { CampoSelect, CampoTexto } from "@/components/gestao/GestaoFormParts";
import CondicaoDoCampo, { CondicaoPropria, condicaoPronta } from "./CondicaoDoCampo";
import { camposDaCondicao, comCampo, condicaoNaTela, regraVazia } from "@/domain/makStudio/montagem";
import { condicaoEmPalavras } from "@/domain/makStudio/textosDoStudio";
import { t } from "@/lib/i18n";
import { LIMITES, iguais, novoIdDe } from "../../../compartilhado/makStudio/constantes.js";
import { camposVivos } from "../../../compartilhado/makStudio/definicao.js";
import { motorDe } from "../../../compartilhado/makStudio/motor.js";
import { tipoDe } from "../../../compartilhado/makStudio/tipos.js";

/** O começo de uma condição nova: o primeiro número, que é o que mais se limita. @param {ReadonlyArray<Record<string, any>>} campos */
const condicaoNova = (campos) => { const c = campos.find((x) => tipoDe(x.tipo)?.base === "numero"); return c ? comCampo(c.id, campos) : regraVazia(); };

/**
 * Tira ou põe a aprovação sem mexer no resto do fluxo: `definir_fluxo` só junta, então tirar é apagar e escrever o que fica.
 * @param {Record<string, any>} def @param {any} [aprovacao] sem ela, ninguém aprova @returns {any[]}
 */
export const comAprovacao = (def, aprovacao = undefined) => {
  const { aprovacao: _antes, ...resto } = def.fluxo ?? {};
  return [{ op: "definir_fluxo", fluxo: null }, { op: "definir_fluxo", fluxo: { ...resto, confirmacao: true, ...(aprovacao ? { aprovacao } : {}) } }];
};

/**
 * Uma regra (avisa ou recusa) ou a aprovação, com qualquer condição: nova ou a que já existe.
 * @param {{ definicao: Record<string, any>, uso: "aprovacao"|"regra", item?: any, salvar: (alteracoes: any[]) => Promise<string|null>, aoFechar: () => void }} props `item`: a regra que está sendo mudada
 */
export default function JanelaDoLimite({ definicao, uso, item = null, salvar, aoFechar }) {
  const campos = camposDaCondicao(definicao);
  const daRegra = uso === "regra";
  const aprovacao = definicao.fluxo?.aprovacao;
  const guardada = daRegra ? item?.quando : aprovacao?.quando;
  const [entao, setEntao] = useState(item?.entao ?? "avisar");
  const [pede, setPede] = useState(aprovacao?.sempre ? "sempre" : "quando");
  const [escolha, setEscolha] = useState(() => (guardada === undefined ? condicaoNova(campos) : condicaoNaTela(guardada, campos)));
  const [mensagem, setMensagem] = useState(item?.mensagem ?? "");
  // Até a pessoa escolher, a mensagem aparece no campo da condição.
  const [onde, setOnde] = useState(/** @type {string|null} */ (item ? item.campo ?? "" : null));
  const [erro, setErro] = useState("");
  const [salvando, setSalvando] = useState(false);

  const comCondicao = daRegra || pede === "quando";
  // A que a tela não monta, e a que ninguém mudou, vão como estavam.
  const montadaAgora = escolha && condicaoPronta(escolha, campos);
  const quando = !escolha || (guardada !== undefined && iguais(montadaAgora, condicaoPronta(condicaoNaTela(guardada, campos) ?? regraVazia(), campos))) ? guardada : montadaAgora;
  const lugares = camposVivos(definicao);
  const citados = quando ? motorDe(lugares).conferirCondicao(quando).dependencias : [];
  const lugar = onde ?? citados.find((id) => lugares.some((c) => c.id === id)) ?? "";

  const enviar = async (/** @type {React.FormEvent} */ e) => {
    e.preventDefault();
    if (comCondicao && !quando) { setErro(t("studio.completeAsCondicoes", "Complete as condições: falta escolher ou escrever um valor.")); return; }
    /** @returns {any[]} */
    const alteracoes = () => {
      if (!daRegra) {
        const nova = pede === "nunca" ? undefined : pede === "sempre" ? { sempre: true } : { quando };
        return iguais(nova, aprovacao) ? [] : comAprovacao(definicao, nova);
      }
      const dita = mensagem.trim() || condicaoEmPalavras(quando, definicao.campos ?? []).slice(0, LIMITES.ajuda);
      const { campo: _campo, ...resto } = item ?? { id: novoIdDe(`${entao} ${lugares.find((c) => c.id === citados[0])?.rotulo ?? ""}`, (definicao.regras ?? []).map((/** @type {any} */ r) => r.id), "r") };
      const nova = { ...resto, quando, entao, mensagem: dita, ...(lugar ? { campo: lugar } : {}) };
      return iguais(nova, item) ? [] : [{ op: "definir_regra", item: nova }];
    };
    const mudancas = alteracoes();
    if (!mudancas.length) { aoFechar(); return; }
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
      titulo={!daRegra ? t("studio.aprovacao", "Aprovação") : item ? t("studio.mudarRegra", "Mudar a regra") : t("studio.novaRegra", "Nova regra")}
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
          {daRegra
            ? <CampoSelect label={t("studio.oQueFazer", "O que fazer")} value={entao} onChange={setEntao} span={12} options={[{ value: "avisar", label: t("studio.soAvisar", "Só avisar") }, { value: "recusar", label: t("studio.naoDeixarSalvar", "Não deixar salvar") }]} />
            : <CampoSelect label={t("studio.pedirAprovacao", "Pedir aprovação")} value={pede} onChange={setPede} span={12} options={[{ value: "sempre", label: t("studio.sempre", "Sempre") }, ...(campos.length || guardada ? [{ value: "quando", label: t("studio.soQuando", "Só quando…") }] : []), { value: "nunca", label: t("studio.nunca", "Nunca") }]} />}
          {!comCondicao ? null : escolha
            ? <CondicaoDoCampo escolha={escolha} campos={campos} aoMudar={setEscolha} />
            : <CondicaoPropria condicao={guardada} campos={definicao.campos ?? []} aoRefazer={() => setEscolha(condicaoNova(campos))} />}
          {daRegra ? (
            <>
              <CampoTexto label={t("studio.mensagem", "Mensagem para quem lança")} value={mensagem} onChange={setMensagem} keepCase maxLength={LIMITES.ajuda} span={12} testId="studio-regra-mensagem" />
              <CampoSelect label={t("studio.ondeAMensagemAparece", "Onde a mensagem aparece")} value={lugar || "alto"} onChange={(/** @type {string} */ v) => setOnde(v === "alto" ? "" : v)} span={12} options={[{ value: "alto", label: t("studio.noAltoDoRegistro", "No alto do registro") }, ...lugares.map((c) => ({ value: c.id, label: c.rotulo }))]} />
            </>
          ) : null}
        </div>
        {erro ? <p role="alert" className="mg-b1-field-msg">{erro}</p> : null}
      </form>
    </B1Janela>
  );
}
