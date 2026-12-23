import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { Botao, Nota } from "@/components/makStudio/PecasDoStudio";
import { CHAVE_DAS_AUTOMACOES } from "./useMesaDaAutomacao";
import { Resumo } from "./PecasDaAutomacao";
import { CHAVE_DO_USO, CHAVE_DOS_RELATORIOS } from "@/domain/makStudio/chaves";
import { nomeDaOpcao } from "@/domain/makAutomacoes/palavras";
import { confirmarProposta, fraseDaRecusa, listarPropostas, recusarProposta } from "@/services/makAutomacoesService";
import { notifySuccess } from "@/lib/maikeNotify";
import { confirmar } from "@/lib/maikeConfirmar";
import { dataNaTela } from "@/lib/regional/formato";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { t } from "@/lib/i18n";

const Pronto = ICONE_DA_ACAO.camposDaLista.web;

/** @typedef {{ modulo_id?: string, registro_id?: string }} DeOnde só os deste módulo criado, ou deste registro dele */
/** Os lançamentos prontos nesta fazenda que a pessoa pode decidir. @param {string} empresaId @param {DeOnde} [de] */
export const usePropostas = (empresaId, de) => useQuery({ queryKey: [CHAVE_DAS_AUTOMACOES, "propostas", empresaId, de ?? null], queryFn: () => listarPropostas(empresaId, de), ...(de ? { retry: false } : {}) });

/** O aviso de que há lançamento esperando, com o caminho para conferir. @param {{ quantos: number, aoVer: () => void }} props */
export const LancamentosEsperando = ({ quantos, aoVer }) => (
  <div className="mk-aut__esperando" role="status" data-testid="automacao-esperando">
    <Pronto className="h-5 w-5" aria-hidden />
    <span>{t("automation.esperamVoce", { one: "{{count}} lançamento pronto espera a sua confirmação.", other: "{{count}} lançamentos prontos esperam a sua confirmação." }, { count: quantos })}</span>
    <Botao rotulo={t("automation.ver", "Ver")} onClick={aoVer} />
  </div>
);

/** Confere e decide um por um: confirmar grava o lançamento, com o nome de quem confirmou. @param {{ empresaId: string, de?: DeOnde, aoFechar: () => void }} props */
export default function JanelaDePropostas({ empresaId, de, aoFechar }) {
  const cliente = useQueryClient();
  const lista = usePropostas(empresaId, de);
  const [ocupada, setOcupada] = useState(/** @type {string|null} */ (null));
  const [recusas, setRecusas] = useState(/** @type {Record<string, string>} */ ({}));
  const decidir = async (/** @type {any} */ p, /** @type {"confirmar"|"recusar"} */ como) => {
    if (como === "recusar" && !(await confirmar({ titulo: t("automation.recusarPergunta", "Recusar este lançamento?"), descricao: t("automation.recusarNota", "{{titulo}} sai da lista e nada é gravado.", { titulo: p.titulo }), textoConfirmar: t("automation.recusar", "Recusar"), perigo: true }))) return;
    setOcupada(p.id);
    try {
      const r = /** @type {any} */ (como === "confirmar" ? await confirmarProposta(p.id, empresaId) : await recusarProposta(p.id, empresaId));
      // A rota do lançamento recusou: nada foi gravado, e ele continua aqui com o motivo.
      if (como === "confirmar" && !r.confirmada) { setRecusas((x) => ({ ...x, [p.id]: r.motivo || t("automation.naoGravou", "O lançamento não foi aceito.") })); return; }
      notifySuccess(como === "confirmar" ? t("automation.lancado", "Lançado: {{titulo}}", { titulo: p.titulo }) : t("automation.recusado", "Recusado"));
      setRecusas(({ [p.id]: _, ...x }) => x);
    } catch (e) {
      setRecusas((x) => ({ ...x, [p.id]: fraseDaRecusa(e, t("automation.confiraAInternet", "Confira a internet e tente de novo.")) }));
    } finally {
      // O que foi lançado aparece na hora na lista do módulo, no painel e nos relatórios.
      await Promise.all([CHAVE_DAS_AUTOMACOES, ...(como === "confirmar" ? [CHAVE_DO_USO, CHAVE_DOS_RELATORIOS] : [])].map((k) => cliente.invalidateQueries({ queryKey: [k] })));
      setOcupada(null);
    }
  };
  return (
    <B1Janela aberto onFechar={aoFechar} podeFechar={!ocupada} titulo={t("automation.lancamentosProntos", "Lançamentos prontos")} testId="automacao-janela-propostas">
      {lista.error && !lista.data ? <><Nota>{fraseDaRecusa(lista.error, t("automation.confiraAInternet", "Confira a internet e tente de novo."))}</Nota><Botao rotulo={t("common.tentarNovamente", "Tentar novamente")} onClick={() => void lista.refetch()} /></> : null}
      {lista.isPending ? <Nota>{t("common.carregando", "Carregando…")}</Nota> : null}
      {lista.data && !lista.data.length ? <Nota>{t("automation.nadaPronto", "Nenhum lançamento esperando.")}</Nota> : null}
      {(lista.data ?? []).map((p) => (
        <section key={p.id} className="mk-aut__proposta" data-testid="automacao-proposta">
          <b>{p.titulo}</b>
          <small>{[p.operacao_nome, t("automation.valeAte", "vale até {{data}}", { data: dataNaTela(new Date(p.vence_em)) })].filter(Boolean).join(" · ")}</small>
          <Resumo linhas={(p.linhas ?? []).map((/** @type {any} */ l) => ({ ...l, valor: nomeDaOpcao(l.valor) }))} />
          {recusas[p.id] ? <p role="alert" className="mg-b1-field-msg">{recusas[p.id]}</p> : null}
          <div className="mk-aut__decidir">
            <Botao rotulo={t("automation.recusar", "Recusar")} onClick={() => void decidir(p, "recusar")} disabled={Boolean(ocupada)} />
            <button type="button" className="tb-btn tb-btn-green" onClick={() => void decidir(p, "confirmar")} disabled={Boolean(ocupada)}>{ocupada === p.id ? t("automation.lancando", "Lançando…") : t("automation.confirmarELancar", "Confirmar e lançar")}</button>
          </div>
        </section>
      ))}
    </B1Janela>
  );
}
