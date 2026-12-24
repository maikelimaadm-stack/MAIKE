import React, { useState } from "react";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { Botao, Nota } from "@/components/makStudio/PecasDoStudio";
import CorrigirPronto from "./CorrigirPronto";
import { CHAVE_DAS_AUTOMACOES } from "./useMesaDaAutomacao";
import { useAbrirDestino } from "./useAbrirDestino";
import { Resumo, Segmento } from "./PecasDaAutomacao";
import { CHAVE_DO_USO, CHAVE_DOS_RELATORIOS } from "@/domain/makStudio/chaves";
import { destinoDoAviso } from "@/domain/makAutomacoes/avisos";
import { nomeDaOpcao } from "@/domain/makAutomacoes/palavras";
import { confirmarProposta, fraseDaRecusa, listarDecididas, listarPropostas, recusarProposta } from "@/services/makAutomacoesService";
import { notifySuccess } from "@/lib/maikeNotify";
import { confirmar } from "@/lib/maikeConfirmar";
import { dataNaTela } from "@/lib/regional/formato";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { t } from "@/lib/i18n";

const Pronto = ICONE_DA_ACAO.camposDaLista.web;

/** @typedef {{ modulo_id?: string, registro_id?: string }} DeOnde só os deste módulo criado, ou deste registro dele */
/** Os lançamentos prontos nesta fazenda que a pessoa pode decidir, em páginas; `data` é a lista. @param {string} empresaId @param {DeOnde} [de] */
export const usePropostas = (empresaId, de) => useInfiniteQuery({
  queryKey: [CHAVE_DAS_AUTOMACOES, "propostas", empresaId, de ?? null], initialPageParam: /** @type {string|null} */ (null), queryFn: ({ pageParam }) => listarPropostas(empresaId, de, pageParam),
  getNextPageParam: (/** @type {any} */ u) => u.proximo ?? undefined, select: (d) => /** @type {any[]} */ (d.pages.flatMap((x) => x.propostas)), ...(de ? { retry: false } : {}),
});

/** O aviso de que há lançamento esperando, com o caminho para conferir. @param {{ quantos: number, mais?: boolean, aoVer: () => void }} props `mais`: há outros além destes */
export const LancamentosEsperando = ({ quantos, mais = false, aoVer }) => (
  <div className="mk-aut__esperando" role="status" data-testid="automacao-esperando">
    <Pronto className="h-5 w-5" aria-hidden />
    <span>{mais ? t("automation.maisDeEsperamVoce", "Mais de {{count}} lançamentos prontos esperam a sua confirmação.", { count: quantos }) : t("automation.esperamVoce", { one: "{{count}} lançamento pronto espera a sua confirmação.", other: "{{count}} lançamentos prontos esperam a sua confirmação." }, { count: quantos })}</span>
    <Botao rotulo={t("automation.ver", "Ver")} onClick={aoVer} />
  </div>
);

/** O que está escrito no lançamento, com os nomes. @param {{ p: any }} props */
const Conteudo = ({ p }) => <Resumo linhas={(p.linhas ?? []).map((/** @type {any} */ l) => ({ ...l, valor: nomeDaOpcao(l.valor) }))} />;

/** Como um lançamento terminou. @param {any} p */
const desfecho = (p) => {
  const o = { nome: p.decidida_por_nome ?? "", data: p.decidida_em ? dataNaTela(new Date(p.decidida_em)) : "" };
  if (p.desfeita) return o.nome ? t("automation.desfeitoPor", "lançado por {{nome}} em {{data}} e depois desfeito", o) : t("automation.desfeitoEm", "lançado em {{data}} e depois desfeito", o);
  switch (p.situacao) {
    case "CONFIRMADA": return o.nome ? t("automation.lancadoPor", "lançado por {{nome}} em {{data}}", o) : t("automation.lancadoEm", "lançado em {{data}}", o);
    case "RECUSADA": return o.nome ? t("automation.recusadoPor", "recusado por {{nome}} em {{data}}", o) : t("automation.recusadoEm", "recusado em {{data}}", o);
    case "VENCIDA": return t("automation.venceuEm", "venceu em {{data}} sem ninguém decidir", { data: dataNaTela(new Date(p.vence_em)) });
    default: return t("automation.situacaoAcabou", "a situação acabou antes de alguém decidir");
  }
};

/** O que já se decidiu, do mais novo para o mais antigo (D-PROD-843). @param {{ empresaId: string, situacao: "LANCADA"|"NAO_LANCADA", de?: DeOnde, aoFechar: () => void }} props */
function Decididos({ empresaId, situacao, de, aoFechar }) {
  const abrir = useAbrirDestino();
  const consulta = useInfiniteQuery({
    queryKey: [CHAVE_DAS_AUTOMACOES, "decididas", empresaId, situacao, de ?? null], initialPageParam: /** @type {string|null} */ (null),
    queryFn: ({ pageParam }) => listarDecididas(empresaId, situacao, de, pageParam), getNextPageParam: (u) => u.proximo ?? undefined,
  });
  const itens = consulta.data?.pages.flatMap((x) => x.propostas) ?? [];
  if (consulta.isPending) return <Nota>{t("common.carregando", "Carregando…")}</Nota>;
  if (consulta.error && !consulta.data) return <><Nota>{fraseDaRecusa(consulta.error, t("automation.confiraAInternet", "Confira a internet e tente de novo."))}</Nota><Botao rotulo={t("common.tentarNovamente", "Tentar novamente")} onClick={() => void consulta.refetch()} /></>;
  return (
    <>
      {itens.length || consulta.hasNextPage ? null : <Nota>{situacao === "LANCADA" ? t("automation.nenhumLancado", "Nenhum lançado ainda.") : t("automation.nenhumSemLancar", "Nenhum terminou sem lançar.")}</Nota>}
      {itens.map((p) => {
        const para = p.registro ? destinoDoAviso({ registro_tipo: p.registro.tipo, registro_id: p.registro.id, numero: p.registro.numero }, empresaId) : null;
        return (
          <section key={p.id} className="mk-aut__proposta" data-testid="automacao-decidida">
            <b>{p.titulo}</b>
            <small>{[p.operacao_nome, desfecho(p)].filter(Boolean).join(" · ")}</small>
            <Conteudo p={p} />
            {para && para.tipo !== "propostas" ? <div className="mk-aut__decidir"><Botao rotulo={t("automation.abrirRegistro", "Abrir registro")} nome={`${t("automation.abrirRegistro", "Abrir registro")}: ${p.titulo}`} onClick={() => { aoFechar(); abrir(para); }} /></div> : null}
          </section>
        );
      })}
      {consulta.isFetchNextPageError ? <p role="alert" className="mg-b1-field-msg">{fraseDaRecusa(consulta.error, t("automation.confiraAInternet", "Confira a internet e tente de novo."))}</p> : null}
      {consulta.hasNextPage ? <Botao rotulo={t("common.carregarMais", "Carregar mais")} onClick={() => void consulta.fetchNextPage()} disabled={consulta.isFetchingNextPage} /> : null}
    </>
  );
}

/** Confere e decide um por um: confirmar grava o lançamento, com o nome de quem confirmou. @param {{ empresaId: string, de?: DeOnde, aoFechar: () => void }} props */
export default function JanelaDePropostas({ empresaId, de, aoFechar }) {
  const cliente = useQueryClient();
  const lista = usePropostas(empresaId, de);
  const [vista, setVista] = useState(/** @type {"PENDENTE"|"LANCADA"|"NAO_LANCADA"} */ ("PENDENTE"));
  const [ocupada, setOcupada] = useState(/** @type {string|null} */ (null));
  const [recusas, setRecusas] = useState(/** @type {Record<string, string>} */ ({}));
  /** O que a pessoa mudou em cada um; o que ela está corrigindo tem uma entrada aqui, mesmo vazia. */
  const [correcoes, setCorrecoes] = useState(/** @type {Record<string, Record<string, any>>} */ ({}));
  /** As correções deste, se ele ainda aceita alguma: o que ficou no meio de uma confirmação volta sem. @param {any} p */
  const corrigindo = (p) => (p.corrigir?.length ? correcoes[p.id] : undefined);
  const pararDeCorrigir = (/** @type {string} */ id) => setCorrecoes(({ [id]: _, ...x }) => x);
  const decidir = async (/** @type {any} */ p, /** @type {"confirmar"|"recusar"} */ como) => {
    if (como === "recusar" && !(await confirmar({ titulo: t("automation.recusarPergunta", "Recusar este lançamento?"), descricao: t("automation.recusarNota", "{{titulo}} sai da lista e nada é gravado.", { titulo: p.titulo }), textoConfirmar: t("automation.recusar", "Recusar"), perigo: true }))) return;
    setOcupada(p.id);
    try {
      const r = /** @type {any} */ (como === "confirmar" ? await confirmarProposta(p.id, empresaId, { visto: p.visto, corrigir: Object.entries(corrigindo(p) ?? {}).map(([id, valor]) => ({ id, valor })) }) : await recusarProposta(p.id, empresaId));
      // A rota do lançamento recusou: nada foi gravado, e ele continua aqui com o motivo.
      if (como === "confirmar" && !r.confirmada) { setRecusas((x) => ({ ...x, [p.id]: r.motivo || t("automation.naoGravou", "O lançamento não foi aceito.") })); return; }
      notifySuccess(como === "confirmar" ? t("automation.lancado", "Lançado: {{titulo}}", { titulo: p.titulo }) : t("automation.recusado", "Recusado"));
      setRecusas(({ [p.id]: _, ...x }) => x);
      pararDeCorrigir(p.id);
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
      <Segmento
        rotulo={t("automation.quaisLancamentos", "Quais lançamentos")} testId="propostas-vistas" value={vista} onChange={(v) => { if (!ocupada) setVista(/** @type {any} */ (v)); }}
        opcoes={[{ value: "PENDENTE", label: t("automation.esperando", "Esperando") }, { value: "LANCADA", label: t("automation.lancados", "Lançados") }, { value: "NAO_LANCADA", label: t("automation.naoLancados", "Não lançados") }]}
      />
      {vista === "PENDENTE" ? (
        <>
          {lista.error && !lista.data ? <><Nota>{fraseDaRecusa(lista.error, t("automation.confiraAInternet", "Confira a internet e tente de novo."))}</Nota><Botao rotulo={t("common.tentarNovamente", "Tentar novamente")} onClick={() => void lista.refetch()} /></> : null}
          {lista.isPending ? <Nota>{t("common.carregando", "Carregando…")}</Nota> : null}
          {lista.data && !lista.data.length ? <Nota>{t("automation.nadaPronto", "Nenhum lançamento esperando.")}</Nota> : null}
          {(lista.data ?? []).map((p) => (
            <section key={p.id} className="mk-aut__proposta" data-testid="automacao-proposta">
              <b>{p.titulo}</b>
              <small>{[p.operacao_nome, t("automation.valeAte", "vale até {{data}}", { data: dataNaTela(new Date(p.vence_em)) })].filter(Boolean).join(" · ")}</small>
              {p.de_antes ? <small data-testid="automacao-de-antes">{t("automation.prontoDeAntes", "Ficou pronto antes da última mudança na automação: confira se ainda está certo.")}</small> : null}
              {/* Corrigindo, o que virou campo sai do resumo. */}
              <Conteudo p={corrigindo(p) ? { ...p, linhas: p.linhas_fixas } : p} />
              {corrigindo(p) ? <CorrigirPronto campos={p.corrigir} mudados={correcoes[p.id]} aoMudar={(id, v) => setCorrecoes((x) => ({ ...x, [p.id]: { ...x[p.id], [id]: v } }))} /> : null}
              {recusas[p.id] ? <p role="alert" className="mg-b1-field-msg">{recusas[p.id]}</p> : null}
              <div className="mk-aut__decidir">
                {!p.corrigir?.length ? null : corrigindo(p) ? <Botao rotulo={t("automation.pararDeCorrigir", "Deixar como estava")} onClick={() => { pararDeCorrigir(p.id); setRecusas(({ [p.id]: _, ...x }) => x); }} disabled={Boolean(ocupada)} /> : <Botao rotulo={t("automation.corrigir", "Corrigir")} nome={`${t("automation.corrigir", "Corrigir")}: ${p.titulo}`} onClick={() => setCorrecoes((x) => ({ ...x, [p.id]: {} }))} disabled={Boolean(ocupada)} />}
                <Botao rotulo={t("automation.recusar", "Recusar")} onClick={() => void decidir(p, "recusar")} disabled={Boolean(ocupada)} />
                <button type="button" className="tb-btn tb-btn-green" onClick={() => void decidir(p, "confirmar")} disabled={Boolean(ocupada)}>{ocupada === p.id ? t("automation.lancando", "Lançando…") : t("automation.confirmarELancar", "Confirmar e lançar")}</button>
              </div>
            </section>
          ))}
          {lista.isFetchNextPageError ? <p role="alert" className="mg-b1-field-msg">{fraseDaRecusa(lista.error, t("automation.confiraAInternet", "Confira a internet e tente de novo."))}</p> : null}
          {lista.hasNextPage ? <Botao rotulo={t("common.carregarMais", "Carregar mais")} onClick={() => void lista.fetchNextPage()} disabled={lista.isFetchingNextPage || Boolean(ocupada)} /> : null}
        </>
      ) : <Decididos key={vista} empresaId={empresaId} situacao={vista} de={de} aoFechar={aoFechar} />}
    </B1Janela>
  );
}
