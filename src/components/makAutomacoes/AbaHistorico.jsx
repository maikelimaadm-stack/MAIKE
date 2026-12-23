import React from "react";
import { useQuery } from "@tanstack/react-query";
import { Botao, Cartao, Linha, Linhas, Nota } from "@/components/makStudio/PecasDoStudio";
import { CHAVE_DAS_AUTOMACOES } from "./useMesaDaAutomacao";
import { fraseDaRecusa, historicoDaAutomacao } from "@/services/makAutomacoesService";
import { dataHoraNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

/** @param {any} r */
const oQueFez = (r) => {
  if (r.resultado === "PAROU") return t("automation.falhouEParou", "Falhou várias vezes e foi desligada");
  if (r.resultado === "FALHOU") return t("automation.naoRodou", "Não rodou");
  if (r.resultado === "VOLTOU") return t("automation.voltouARodar", "Voltou a rodar");
  return [
    r.avisos ? t("automation.avisouN", { one: "{{count}} aviso", other: "{{count}} avisos" }, { count: r.avisos }) : "",
    r.propostas ? t("automation.prontosN", { one: "{{count}} lançamento pronto", other: "{{count}} lançamentos prontos" }, { count: r.propostas }) : "",
  ].filter(Boolean).join(" · ");
};

/** As vezes em que ela fez alguma coisa, ou não conseguiu. @param {{ andamentoId: string|null, empresaId: string }} props */
export default function AbaHistorico({ andamentoId, empresaId }) {
  const lista = useQuery({ queryKey: [CHAVE_DAS_AUTOMACOES, "historico", andamentoId, empresaId], queryFn: () => historicoDaAutomacao(/** @type {string} */ (andamentoId), empresaId), enabled: Boolean(andamentoId) });
  const titulo = t("common.historico", "Histórico");
  if (!andamentoId) return <Cartao titulo={titulo}><Nota>{t("automation.semHistorico", "O histórico começa depois de publicar e ligar.")}</Nota></Cartao>;
  if (lista.error && !lista.data) return <Cartao titulo={titulo} acao={<Botao rotulo={t("common.tentarNovamente", "Tentar novamente")} onClick={() => void lista.refetch()} />}><Nota>{fraseDaRecusa(lista.error, t("automation.confiraAInternet", "Confira a internet e tente de novo."))}</Nota></Cartao>;
  if (!lista.data) return <Cartao titulo={titulo}><Nota>{t("common.carregando", "Carregando…")}</Nota></Cartao>;
  return (
    <Cartao titulo={titulo} testId="automacao-historico">
      {lista.data.length ? <Linhas>{lista.data.map((r) => <Linha key={r.id} nome={oQueFez(r)} detalhe={[dataHoraNaTela(new Date(r.em), { dateStyle: "short", timeStyle: "short" }), r.erro].filter(Boolean).join(" · ")} />)}</Linhas> : null}
      <Nota>{lista.data.length ? t("automation.soOQueFez", "As vezes em que ela rodou e não achou caso novo não aparecem aqui.") : t("automation.aindaNaoFez", "Ela ainda não achou nenhum caso.")}</Nota>
    </Cartao>
  );
}
