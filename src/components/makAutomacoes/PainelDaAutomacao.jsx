import React from "react";
import { Botao, Cartao, Nota } from "@/components/makStudio/PecasDoStudio";
import { Resumo } from "./PecasDaAutomacao";
import { paraResumir } from "@/domain/makAutomacoes/editor";
import { quandoEmPalavras } from "@/domain/makAutomacoes/palavras";
import { ICONE_DO_STATUS } from "@/lib/icones/iconesDoSistema";
import { numeroNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";
import { resumirAutomacao } from "../../../compartilhado/plataforma/automacoes/index.js";

const Atencao = ICONE_DO_STATUS.erro.web;

/** A automação em palavras, sem o nome (que está no alto). @param {any} doc @param {any} existe */
export const linhasDoResumo = (doc, existe) => {
  const p = paraResumir(doc, existe);
  return resumirAutomacao(p.doc, p.existe).slice(1).map((l, i) => (i === 0 && doc.quando ? { ...l, valor: quandoEmPalavras(doc.quando, existe.fatos) } : l));
};

/** @param {number} n */
const vezes = (n) => t("automation.nVezes", { one: "{{count}} vez", other: "{{count}} vezes" }, { count: n });
/**
 * O que a simulação achou, em uma ou duas linhas. Por acontecimento, o "agora" de quem só olha o que acabou de acontecer são os casos
 * dos últimos dias; e quem olha outros dados não tem como saber o que teria avisado: diz quantas vezes teria rodado.
 * @param {any} s @param {any} doc @returns {string[]}
 */
export const simulacaoEmFrases = (s, doc) => {
  const porFato = doc.quando?.tipo === "fato";
  const doFato = porFato && (!doc.olhar || doc.olhar.so_do_fato === true);
  const avisa = doc.entao.some((/** @type {any} */ a) => a.tipo === "avisar");
  const { agora, historico: h } = s;
  const dias = h?.dias;
  const total = agora?.total ?? 0;
  return [
    ...(!agora ? [] : doFato && h ? [total ? t("automation.casosNosDias", { one: "Nos últimos {{dias}} dias, houve {{count}} caso.", other: "Nos últimos {{dias}} dias, houve {{count}} casos." }, { count: total, dias }) : t("automation.nenhumCasoNosDias", "Nos últimos {{dias}} dias, nenhum caso.", { dias })]
      : [total ? t("automation.achariaCasos", { one: "Se rodasse agora, acharia {{count}} caso.", other: "Se rodasse agora, acharia {{count}} casos." }, { count: total }) : t("automation.acharaNada", "Se rodasse agora, não acharia nada.")]),
    ...(!h ? [] : porFato && (!doFato || !avisa) ? [h.fatos ? t("automation.teriaRodado", "Nos últimos {{dias}} dias, teria rodado {{vezes}}.", { dias, vezes: h.cortado ? t("automation.maisDeVezes", "mais de {{vezes}}", { vezes: vezes(h.fatos) }) : vezes(h.fatos) }) : t("automation.naoTeriaRodado", "Nos últimos {{dias}} dias, não teria rodado.", { dias })]
      : !avisa ? [] : [h.avisos ? t("automation.teriaAvisado", { one: "Nos últimos {{dias}} dias, teria avisado {{count}} vez.", other: "Nos últimos {{dias}} dias, teria avisado {{count}} vezes." }, { count: h.avisos, dias }) : t("automation.nadaNosUltimosDias", "Nos últimos {{dias}} dias, não teria avisado.", { dias })]),
  ];
};

/** Quais casos ela achou, quando o aviso ao lado não os mostra: o que só deixa pronto, ou o que avisa um por um. @param {any} s @param {any} doc @returns {string[]} */
export const casosDaSimulacao = (s, doc) => {
  const { exemplos = [], total = 0, aviso = null } = s.agora ?? {};
  const umPorUm = doc.entao.some((/** @type {any} */ a) => a.tipo === "avisar" && a.juntar === false);
  if (aviso && (!umPorUm || total < 2)) return [];
  return [...new Set(/** @type {string[]} */ (exemplos).map((x) => String(x).split("\n").filter(Boolean).join(" · ")).filter(Boolean))];
};

/** O que ela faz, o que falta e o que a simulação achou. @param {{ mesa: import("./useMesaDaAutomacao").MesaDaAutomacao, aoMudar?: () => void }} props `aoMudar`: abre as etapas, quando só o resumo aparece */
export default function PainelDaAutomacao({ mesa, aoMudar = undefined }) {
  const { doc, existe, problemas, simulacao } = mesa;
  const casos = simulacao ? casosDaSimulacao(simulacao, doc) : [];
  return (
    <aside className="mk-aut__painel">
      <Cartao titulo={t("automation.oQueElaFaz", "O que ela faz")} acao={aoMudar ? <Botao rotulo={t("studio.mudar", "Mudar")} onClick={aoMudar} testId="automacao-mudar" /> : null} testId="automacao-em-palavras">
        <Resumo linhas={linhasDoResumo(doc, existe)} />
        {problemas.length ? (
          <ul className="mk-aut__falta" data-testid="automacao-falta">
            {[...new Set(problemas.map((p) => p.mensagem))].slice(0, 5).map((m) => <li key={m}><Atencao className="h-4 w-4" aria-hidden /> {m}</li>)}
          </ul>
        ) : null}
      </Cartao>
      <Cartao titulo={t("automation.oQueAchariaAgora", "O que ela acharia agora")} acao={simulacao ? <small className="mk-studio__nota">{t("automation.nadaFoiEnviado", "Nada foi enviado")}</small> : null} testId="automacao-simulacao">
        {!simulacao ? <Nota>{mesa.ocupada === "simular" ? t("automation.olhando", "Olhando os dados…") : t("automation.toqueParaVer", "Toque em Ver o que acharia. Nada é enviado nem gravado.")}</Nota> : (
          <>
            {simulacao.antiga ? <Nota>{t("automation.mudouDepoisDeVer", "Você mudou a automação depois disso. Toque em Ver o que acharia de novo.")}</Nota> : null}
            {simulacaoEmFrases(simulacao, doc).map((f, i) => <p key={f} className={i ? "mk-studio__nota" : "mk-aut__achado"}>{f}</p>)}
            {casos.length ? <ul className="mk-aut__casos" data-testid="automacao-casos">{casos.map((c) => <li key={c}>{c}</li>)}{simulacao.agora.total > casos.length ? <li>{t("automation.eMais", "e mais {{n}}", { n: numeroNaTela(simulacao.agora.total - casos.length) })}</li> : null}</ul> : null}
            {simulacao.avisos.map((/** @type {string} */ a) => <Nota key={a}>{a.charAt(0).toUpperCase() + a.slice(1)}.</Nota>)}
            {simulacao.agora?.aviso ? (
              <>
                <p className="mk-aut__legenda">{t("automation.oAvisoChegaAssim", "O aviso chega assim")}</p>
                <div className="mk-aut__aviso"><b>{simulacao.agora.aviso.titulo}</b>{String(simulacao.agora.aviso.texto).split("\n").slice(0, 5).map((l, i) => <span key={i}>{l}</span>)}</div>
              </>
            ) : null}
          </>
        )}
      </Cartao>
    </aside>
  );
}
