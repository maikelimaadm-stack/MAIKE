import React from "react";
import { Cartao, Nota } from "@/components/makStudio/PecasDoStudio";
import { Resumo } from "./PecasDaAutomacao";
import { paraResumir } from "@/domain/makAutomacoes/editor";
import { quandoEmPalavras } from "@/domain/makAutomacoes/palavras";
import { ICONE_DO_STATUS } from "@/lib/icones/iconesDoSistema";
import { t } from "@/lib/i18n";
import { resumirAutomacao } from "../../../compartilhado/plataforma/automacoes/index.js";

const Atencao = ICONE_DO_STATUS.erro.web;

/** A automação em palavras, sem o nome (que está no alto). @param {any} doc @param {any} existe */
export const linhasDoResumo = (doc, existe) => {
  const p = paraResumir(doc, existe);
  return resumirAutomacao(p.doc, p.existe).slice(1).map((l, i) => (i === 0 && doc.quando ? { ...l, valor: quandoEmPalavras(doc.quando, existe.fatos) } : l));
};

/** O que a simulação achou, em uma ou duas linhas. @param {any} s @returns {string[]} */
export const simulacaoEmFrases = (s) => [
  ...(s.agora ? [!s.agora.total ? t("automation.acharaNada", "Se rodasse agora, não acharia nada.") : t("automation.achariaCasos", { one: "Se rodasse agora, acharia {{count}} caso.", other: "Se rodasse agora, acharia {{count}} casos." }, { count: s.agora.total })] : []),
  ...(s.historico ? [!s.historico.avisos ? t("automation.nadaNosUltimosDias", "Nos últimos {{dias}} dias, não teria avisado.", { dias: s.historico.dias }) : t("automation.teriaAvisado", { one: "Nos últimos {{dias}} dias, teria avisado {{count}} vez.", other: "Nos últimos {{dias}} dias, teria avisado {{count}} vezes." }, { count: s.historico.avisos, dias: s.historico.dias })] : []),
];

/** O que ela faz, o que falta e o que a simulação achou. @param {{ mesa: import("./useMesaDaAutomacao").MesaDaAutomacao }} props */
export default function PainelDaAutomacao({ mesa }) {
  const { doc, existe, problemas, simulacao } = mesa;
  return (
    <aside className="mk-aut__painel">
      <Cartao titulo={t("automation.emPalavras", "Em palavras")} testId="automacao-em-palavras">
        <Resumo linhas={linhasDoResumo(doc, existe)} />
        {problemas.length ? (
          <ul className="mk-aut__falta" data-testid="automacao-falta">
            {[...new Set(problemas.map((p) => p.mensagem))].slice(0, 5).map((m) => <li key={m}><Atencao className="h-4 w-4" aria-hidden /> {m}</li>)}
          </ul>
        ) : null}
      </Cartao>
      <Cartao titulo={t("automation.simulacao", "Simulação")} acao={simulacao ? <small className="mk-studio__nota">{t("automation.nadaFoiEnviado", "Nada foi enviado")}</small> : null} testId="automacao-simulacao">
        {!simulacao ? <Nota>{t("automation.toqueEmSimular", "Toque em Simular para ver o que ela acharia agora. Nada é enviado nem gravado.")}</Nota> : (
          <>
            {simulacao.antiga ? <Nota>{t("automation.mudouDepois", "Você mudou a automação depois desta simulação. Toque em Simular de novo.")}</Nota> : null}
            {simulacaoEmFrases(simulacao).map((f, i) => <p key={f} className={i ? "mk-studio__nota" : "mk-aut__achado"}>{f}</p>)}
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
