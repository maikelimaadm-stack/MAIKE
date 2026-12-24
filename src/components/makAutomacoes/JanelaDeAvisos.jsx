import React, { useState } from "react";
import { useInfiniteQuery, useQuery, useQueryClient } from "@tanstack/react-query";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { Botao, MenuDaLinha, Nota } from "@/components/makStudio/PecasDoStudio";
import OQueMeAvisa from "./OQueMeAvisa";
import { useAbrirDestino } from "./useAbrirDestino";
import { Campos, Escolha, Segmento } from "./PecasDaAutomacao";
import { CHAVE_DAS_AUTOMACOES } from "./useMesaDaAutomacao";
import { ADIAR, NOME_DA_VISTA, VAZIO_DA_VISTA, VISTAS, destinoDoAviso, nomeDaCategoria, tiposDeAviso, voltaEm } from "@/domain/makAutomacoes/avisos";
import { contarAvisosNovos, fraseDaRecusa, listarAvisosDaFazenda, marcarAvisos, marcarTodosLidos } from "@/services/makAutomacoesService";
import { ICONE_DO_STATUS } from "@/lib/icones/iconesDoSistema";
import { dataHoraNaTela, dataNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

/** @typedef {import("@/domain/makAutomacoes/avisos").Aviso} Aviso */
/** @typedef {import("@/domain/makAutomacoes/avisos").VistaDosAvisos} VistaDosAvisos */
const CHAVE = "avisos";
const TODOS = "todos";
const semNet = () => t("automation.confiraAInternet", "Confira a internet e tente de novo.");
const Alerta = ICONE_DO_STATUS.erro.web;

/** Quantos avisos novos a pessoa tem nesta fazenda. @param {string} empresaId */
export const useAvisosNovos = (empresaId) => useQuery({ queryKey: [CHAVE_DAS_AUTOMACOES, CHAVE, empresaId, "quantos"], queryFn: () => contarAvisosNovos(empresaId), retry: false });

/** @param {{ quantos: number, criticos: number, aoVer: () => void }} props */
export const AvisosEsperando = ({ quantos, criticos, aoVer }) => (
  <div className="mk-aut__esperando" role="status" data-testid="automacao-avisos-novos">
    <Alerta className="h-5 w-5" aria-hidden />
    <span>
      {t("automation.temAvisosNovos", { one: "{{count}} aviso novo", other: "{{count}} avisos novos" }, { count: quantos })}
      {criticos ? t("automation.sendoCriticos", { one: ", {{count}} crítico", other: ", {{count}} críticos" }, { count: criticos }) : ""}
    </span>
    <Botao rotulo={t("automation.verAvisos", "Ver avisos")} onClick={aoVer} />
  </div>
);

/** @param {Aviso} a */
const detalhe = (a) => [
  dataHoraNaTela(new Date(a.criado_em), { dateStyle: "short", timeStyle: "short" }), nomeDaCategoria(a.categoria), a.prioridade === "critica" ? t("automation.critico", "Crítico") : "",
  a.resolvido_em ? t("automation.jaResolvido", "já resolvido") : "", a.adiado_ate && new Date(a.adiado_ate) > new Date() ? t("automation.voltaEm", "volta em {{data}}", { data: dataNaTela(new Date(a.adiado_ate)) }) : "",
].filter(Boolean).join(" · ");

/**
 * D-PROD-805 — o que as automações avisaram: ler, abrir o registro, adiar e arquivar. O que cada um vê, o servidor decide a cada consulta.
 * @param {{ empresaId: string, aoVerPropostas: () => void, aoFechar: () => void }} props
 */
export default function JanelaDeAvisos({ empresaId, aoVerPropostas, aoFechar }) {
  const cliente = useQueryClient();
  const abrirDestino = useAbrirDestino();
  const [vista, setVista] = useState(/** @type {VistaDosAvisos} */ ("novos"));
  const [tipo, setTipo] = useState("");
  const [escolhendo, setEscolhendo] = useState(false);
  const [ocupada, setOcupada] = useState(false);
  const [recusa, setRecusa] = useState("");
  const consulta = useInfiniteQuery({
    queryKey: [CHAVE_DAS_AUTOMACOES, CHAVE, empresaId, vista, tipo], initialPageParam: /** @type {string|null} */ (null),
    queryFn: ({ pageParam }) => listarAvisosDaFazenda(empresaId, vista, pageParam, tipo), getNextPageParam: (u) => u.proximo ?? undefined,
  });
  const avisos = consulta.data?.pages.flatMap((p) => p.itens) ?? [];

  const mudar = async (/** @type {() => Promise<unknown>} */ fazer) => {
    setOcupada(true);
    setRecusa("");
    try { await fazer(); } catch (e) { setRecusa(`${t("automation.naoDeu", "Não deu para mudar")}. ${fraseDaRecusa(e, semNet())}`); }
    await cliente.invalidateQueries({ queryKey: [CHAVE_DAS_AUTOMACOES, CHAVE] });
    setOcupada(false);
  };
  const marcar = (/** @type {string[]} */ ids, /** @type {Parameters<typeof marcarAvisos>[2]} */ acao, /** @type {string} */ ate = "") => mudar(() => marcarAvisos(empresaId, ids, acao, ate));
  const abrir = (/** @type {Aviso} */ a, /** @type {NonNullable<ReturnType<typeof destinoDoAviso>>} */ para) => {
    if (a.novo) void marcar([a.id], "ler");
    aoFechar();
    if (para.tipo === "propostas") { aoVerPropostas(); return; }
    abrirDestino(para);
  };
  const itensDo = (/** @type {Aviso} */ a) => [
    ...(vista === "arquivados" || vista === "adiados" ? [{ id: "restaurar", titulo: t("automation.devolver", "Devolver para a lista"), fazer: () => void marcar([a.id], "restaurar") }] : [
      a.novo ? { id: "ler", titulo: t("automation.marcarLido", "Marcar como lido"), fazer: () => void marcar([a.id], "ler") } : { id: "nao_ler", titulo: t("automation.marcarNaoLido", "Marcar como não lido"), fazer: () => void marcar([a.id], "nao_ler") },
      ...ADIAR.map((x) => ({ id: `adiar-${x.dias}`, titulo: x.rotulo, fazer: () => void marcar([a.id], "adiar", voltaEm(x.dias)) })),
    ]),
    ...(vista === "arquivados" ? [] : [{ id: "arquivar", titulo: t("automation.arquivar", "Arquivar"), fazer: () => void marcar([a.id], "arquivar") }]),
  ];

  if (escolhendo) return <OQueMeAvisa aoFechar={() => setEscolhendo(false)} aoGuardar={() => { setEscolhendo(false); void cliente.invalidateQueries({ queryKey: [CHAVE_DAS_AUTOMACOES, CHAVE] }); }} />;
  return (
    <B1Janela
      aberto onFechar={aoFechar} titulo={t("automation.avisos", "Avisos")} testId="automacao-janela-avisos"
      rodape={(
        <>
          <Botao rotulo={t("automation.oQueMeAvisa", "O que me avisa")} onClick={() => setEscolhendo(true)} />
          <Botao rotulo={t("automation.marcarTodosLidos", "Marcar todos como lidos")} onClick={() => void mudar(() => marcarTodosLidos(empresaId, tipo))} disabled={ocupada || !avisos.some((a) => a.novo)} />
        </>
      )}
    >
      <Segmento rotulo={t("automation.quaisAvisos", "Quais avisos")} testId="avisos-vistas" value={vista} onChange={(v) => setVista(/** @type {VistaDosAvisos} */ (v))} opcoes={VISTAS.map((v) => ({ value: v, label: NOME_DA_VISTA[v] }))} />
      <Campos><Escolha label={t("automation.tipoDeAviso", "Tipo de aviso")} value={tipo || TODOS} span={12} onChange={(v) => setTipo(v === TODOS ? "" : v)} options={[{ value: TODOS, label: t("automation.todosOsTipos", "Todos os tipos") }, ...tiposDeAviso()]} /></Campos>
      {recusa ? <p role="alert" className="mg-b1-field-msg">{recusa}</p> : null}
      {consulta.isPending ? <Nota>{t("common.carregando", "Carregando…")}</Nota> : null}
      {consulta.error && !consulta.data ? <><Nota>{fraseDaRecusa(consulta.error, semNet())}</Nota><Botao rotulo={t("common.tentarNovamente", "Tentar novamente")} onClick={() => void consulta.refetch()} /></> : null}
      {consulta.data && !avisos.length ? <Nota>{tipo ? t("automation.nenhumDesteTipo", "Nenhum aviso deste tipo aqui.") : VAZIO_DA_VISTA[vista]}</Nota> : null}
      <ul className="mk-aut__avisos">
        {avisos.map((a) => {
          const para = destinoDoAviso(a, empresaId);
          return (
            <li key={a.id} className={a.novo ? "mk-aut__proposta is-novo" : "mk-aut__proposta"} data-testid="automacao-aviso">
              <div className="mk-aut__cab-aviso">
                <b>{a.novo ? <span className="mk-aut__ponto" role="img" aria-label={t("automation.novoAviso", "Novo")} /> : null}{a.titulo}</b>
                <MenuDaLinha rotulo={t("automation.opcoesDoAviso", "Opções de {{titulo}}", { titulo: a.titulo })} itens={itensDo(a)} />
              </div>
              <small>{detalhe(a)}</small>
              {a.texto ? <p>{a.texto}</p> : null}
              {para ? <div className="mk-aut__decidir"><Botao rotulo={para.tipo === "propostas" ? t("automation.verLancamentos", "Ver lançamentos") : para.tipo === "relatorio" ? t("reports.abrirRelatorio", "Abrir o relatório") : t("automation.abrirRegistro", "Abrir registro")} nome={`${para.tipo === "relatorio" ? t("reports.abrirRelatorio", "Abrir o relatório") : t("automation.abrirRegistro", "Abrir registro")}: ${a.titulo}`} onClick={() => abrir(a, para)} /></div> : null}
            </li>
          );
        })}
      </ul>
      {consulta.isFetchNextPageError ? <p role="alert" className="mg-b1-field-msg">{fraseDaRecusa(consulta.error, semNet())}</p> : null}
      {consulta.hasNextPage ? <Botao rotulo={t("common.carregarMais", "Carregar mais")} onClick={() => void consulta.fetchNextPage()} disabled={consulta.isFetchingNextPage} /> : null}
    </B1Janela>
  );
}
