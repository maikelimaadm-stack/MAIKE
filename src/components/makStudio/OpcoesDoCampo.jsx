import React, { useState } from "react";
import { CampoSelect, CampoTexto } from "@/components/gestao/GestaoFormParts";
import { Botao, Linha, Linhas, Nota } from "./PecasDoStudio";
import { SeloDaCor } from "./SelosDaOpcao";
import { coresDaOpcao } from "@/domain/makStudio/campoCompleto";
import { trocarLugar } from "@/domain/makStudio/lista";
import { t } from "@/lib/i18n";
import { LIMITES } from "../../../compartilhado/makStudio/constantes.js";

/** @typedef {import("@/domain/makStudio/campoCompleto").OpcaoNaTela} OpcaoNaTela */
const INTEIRA = { gridColumn: "1 / -1" };
/** A lista de escolha não mostra a opção vazia: ela precisa de um nome. */
const SEM_COR = "#sem";

/**
 * As opções de uma lista, uma por uma: nome, cor, ordem, retirar e trazer de volta. Trocar o nome não desliga o que já foi gravado.
 * @param {{ opcoes: OpcaoNaTela[], aoMudar: (o: OpcaoNaTela[]) => void }} props
 */
export default function OpcoesDoCampo({ opcoes, aoMudar }) {
  const [editando, setEditando] = useState(/** @type {string|null} */ (null));
  const vivas = opcoes.filter((o) => o.inativa !== true);
  const fora = opcoes.filter((o) => o.inativa === true);
  const por = (/** @type {string} */ chave, /** @type {Partial<OpcaoNaTela>} */ dados) => aoMudar(opcoes.map((o) => (o.chave === chave ? { ...o, ...dados } : o)));
  const incluir = () => {
    let n = opcoes.length + 1;
    while (opcoes.some((o) => o.chave === `#${n}`)) n += 1;
    aoMudar([...opcoes, { chave: `#${n}`, rotulo: "" }]);
    setEditando(`#${n}`);
  };
  /** Troca de lugar com a vizinha à vista; a retirada fica onde está. */
  const mover = (/** @type {number} */ i, /** @type {-1|1} */ passo) => { const nova = trocarLugar(vivas, i, passo); let n = 0; aoMudar(opcoes.map((o) => (o.inativa === true ? o : nova[n++]))); };
  /** A que nunca foi guardada some; a outra só deixa de ser oferecida. */
  const retirar = (/** @type {OpcaoNaTela} */ o) => (o.id ? por(o.chave, { inativa: true }) : aoMudar(opcoes.filter((x) => x !== o)));
  const nome = (/** @type {OpcaoNaTela} */ o) => o.rotulo.trim() || t("studio.opcaoNova", "Opção nova");
  const linha = (/** @type {OpcaoNaTela} */ o, /** @type {number} */ i) => (
    <Linha
      key={o.chave}
      testId={`studio-opcao-${o.chave}`}
      nome={o.cor ? <SeloDaCor cor={o.cor} rotulo={nome(o)} /> : nome(o)}
      rotuloDoMenu={t("studio.opcoesDoCampo", "Opções de {{campo}}", { campo: nome(o) })}
      itens={[
        { id: "editar", titulo: t("studio.nomeECor", "Nome e cor"), simbolo: "pencil", fazer: () => setEditando(o.chave) },
        { id: "subir", titulo: t("studio.subir", "Subir"), simbolo: "arrow.up", desativado: i === 0, fazer: () => mover(i, -1) },
        { id: "descer", titulo: t("studio.descer", "Descer"), simbolo: "arrow.down", desativado: i === vivas.length - 1, fazer: () => mover(i, 1) },
        { id: "retirar", titulo: t("studio.retirar", "Retirar"), simbolo: "trash", destrutivo: true, fazer: () => retirar(o) },
      ]}
    />
  );
  const corte = vivas.findIndex((o) => o.chave === editando) + 1;
  const aberta = corte ? vivas[corte - 1] : null;
  const [antes, depois] = aberta ? [vivas.slice(0, corte), vivas.slice(corte)] : [vivas, []];
  return (
    <>
      <div className="mk-studio__conta" style={INTEIRA}>
        <Nota>{t("studio.opcoesDaLista", "Opções da lista")}</Nota>
        <Botao comMais rotulo={t("studio.opcao", "Opção")} onClick={incluir} disabled={opcoes.length >= LIMITES.opcoes} testId="studio-nova-opcao" />
      </div>
      <div style={INTEIRA}><Linhas>{antes.map(linha)}</Linhas></div>
      {aberta ? (
        <>
          <CampoTexto label={t("studio.nomeDaOpcao", "Nome da opção")} value={aberta.rotulo} onChange={(/** @type {string} */ v) => por(aberta.chave, { rotulo: v })} required keepCase maxLength={LIMITES.rotulo} span={12} testId="studio-opcao-nome" />
          <CampoSelect label={t("studio.cor", "Cor")} value={aberta.cor || SEM_COR} onChange={(/** @type {string} */ v) => por(aberta.chave, { cor: v === SEM_COR ? "" : v })} options={coresDaOpcao().map((c) => ({ ...c, value: c.value || SEM_COR }))} span={12} />
        </>
      ) : null}
      {depois.length ? <div style={INTEIRA}><Linhas>{depois.map((o, i) => linha(o, i + corte))}</Linhas></div> : null}
      {fora.length ? (
        <div style={INTEIRA}>
          <Nota>{t("studio.opcoesRetiradas", "Retiradas: não aparecem para escolher, e quem já as usou continua com elas.")}</Nota>
          <Linhas>{fora.map((o) => <Linha key={o.chave} testId={`studio-opcao-${o.chave}`} nome={o.rotulo} lado={<Botao rotulo={t("studio.trazerDeVolta", "Trazer de volta")} onClick={() => por(o.chave, { inativa: false })} />} />)}</Linhas>
        </div>
      ) : null}
    </>
  );
}
