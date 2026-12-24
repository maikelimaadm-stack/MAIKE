import React, { useContext, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import "@/styles/mak-studio.css";
import "@/styles/mak-automacoes.css";
import "@/styles/mak-relatorios.css";
import { Botao, Nota } from "@/components/makStudio/PecasDoStudio";
import GraficoDoRelatorio from "./GraficoDoRelatorio";
import FolhaDoPainel, { NoPapel } from "./FolhaDoPainel";
import JanelaDosRegistros from "./JanelaDosRegistros";
import { PilulaDePeriodo, Variacao } from "./PecasDoRelatorio";
import PilulaSoDe, { useNomesDoRecorte } from "./PilulaSoDe";
import { separaPor } from "./SoDeUm";
import { TabelaDaPrevia } from "./TabelaDoRelatorio";
import { CHAVE_DOS_RELATORIOS, semInternet, useMontadorDoRelatorio } from "./useMesaDoRelatorio";
import { doPainel } from "@/domain/makRelatorios/lista";
import { PERIODO_DO_PAINEL, cartoesDoPainel, comAEscolha, painelPronto, pedidoDoCartao } from "@/domain/makRelatorios/painel";
import { celulaNaTela } from "@/domain/makRelatorios/valores";
import { fraseDaRecusa, gerarRelatorio, listarRelatorios } from "@/services/makRelatoriosService";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { criarFila } from "@/lib/filaDePedidos";
import { t } from "@/lib/i18n";

/** @typedef {import("@/domain/makRelatorios/painel").CartaoDoPainel} CartaoDoPainel */
const Editar = ICONE_DA_ACAO.editar.web;
const LINHAS = 5;
export const emFila = criarFila(4);
/** @param {string} empresaId @param {any} pedido @param {number} [linhas] */
const useResultado = (empresaId, pedido, linhas = LINHAS) => useQuery({
  queryKey: [CHAVE_DOS_RELATORIOS, "painel", empresaId, JSON.stringify(pedido), linhas], enabled: Boolean(pedido), retry: false, retryOnMount: !useContext(NoPapel), staleTime: 60_000, refetchOnWindowFocus: false, placeholderData: keepPreviousData,
  queryFn: () => emFila(() => gerarRelatorio(empresaId, pedido, { por_pagina: linhas })),
});

/** Atualizar que falha não pode deixar os números de antes passarem por novos. @param {{ erro: unknown, tentar: () => unknown }} props */
export const NumerosDeAntes = ({ erro, tentar }) => (erro ? <div role="alert"><Nota>{t("reports.numerosDeAntes", "Não deu para atualizar: estes números são os de antes. {{motivo}}", { motivo: fraseDaRecusa(erro, semInternet()) })}</Nota><Botao rotulo={t("common.tentarNovamente", "Tentar novamente")} onClick={() => void tentar()} /></div> : null);

/** Os números do período, com quanto mudaram. @param {{ empresaId: string, pedido: any }} props */
function Numeros({ empresaId, pedido }) {
  const { data: r, error, refetch, isPlaceholderData: antigo } = useResultado(empresaId, pedido);
  if (error && !r) return <div className="mk-studio__cartao" role="alert"><Nota>{fraseDaRecusa(error, semInternet())}</Nota><Botao rotulo={t("common.tentarNovamente", "Tentar novamente")} onClick={() => void refetch()} /></div>;
  const [linha] = r?.linhas ?? [];
  const contas = pedido.documento.colunas.filter((/** @type {any} */ c) => c.variacao === undefined);
  return (
    <>
    <ul className="mk-rel__indicadores" data-testid="painel-numeros" aria-busy={!r || antigo}>
      {contas.map((/** @type {any} */ c) => {
        const coluna = r?.colunas.find((/** @type {any} */ x) => x.id === c.id);
        return (
          <li key={c.id}>
            <span>{c.nome}</span>
            <div><b>{(coluna && linha && celulaNaTela(coluna, linha)) || (!r ? "…" : linha ? t("reports.semDados", "Sem dados") : "0")}</b><Variacao id={c.id} variacao={linha?.valores[`${c.id}_var`]} /></div>
          </li>
        );
      })}
    </ul>
    <NumerosDeAntes erro={error} tentar={refetch} />
    </>
  );
}
/**
 * Um relatório dentro de um painel: o gráfico dele ou as primeiras linhas; o toque numa linha mostra os registros dela.
 * @param {{ empresaId: string, titulo: string, pedido: any, acao?: React.ReactNode, soTabela?: boolean, inteira?: boolean, linhas?: number }} props `acao`: o que fica no canto
 */
export function CartaoDoRelatorio({ empresaId, titulo, pedido, acao = null, soTabela = false, inteira = false, linhas = LINHAS }) {
  const { data, error, refetch, isPlaceholderData: antigo } = useResultado(empresaId, pedido, linhas);
  const r = data && soTabela ? { ...data, grafico: null } : data;
  const [linha, setLinha] = useState(/** @type {null|import("./TabelaDoRelatorio").QualLinha} */ (null));
  return (
    <section className={inteira ? "mk-pnl__cartao is-inteira" : "mk-pnl__cartao"} data-testid="painel-cartao" aria-label={titulo} aria-busy={antigo || (!r && !error)}>
      {acao ? <div className="mk-pnl__ajustar">{acao}</div> : null}
      {r?.grafico ? <GraficoDoRelatorio grafico={r.grafico} colunas={r.colunas} titulo={titulo} aoAbrirLinha={antigo ? null : setLinha} /> : null}
      {r?.grafico && r.cortadas ? <Nota>{t("reports.soAsPrimeiras", { one: "São as primeiras; {{count}} ficou de fora.", other: "São as primeiras; {{count}} ficaram de fora." }, { count: r.cortadas })}</Nota> : null}
      {r?.grafico ? null : (
        <div className="mk-graf">
          <h4>{titulo}</h4>
          {error && !r ? <><Nota>{fraseDaRecusa(error, semInternet())}</Nota><Botao rotulo={t("common.tentarNovamente", "Tentar novamente")} onClick={() => void refetch()} /></>
            : !r ? <Nota>{t("reports.fazendoAsContas", "Fazendo as contas…")}</Nota>
              : r.linhas.length ? <TabelaDaPrevia resultado={r} /> : <Nota>{soTabela ? t("reports.nadaNestePeriodo", "Nada neste período.") : t("reports.graficoVazio", "Nada para desenhar neste período.")}</Nota>}
        </div>
      )}
      {r ? <NumerosDeAntes erro={error} tentar={refetch} /> : null}
      {linha ? <JanelaDosRegistros empresaId={empresaId} pedido={pedido} marca={r?.marca} linha={linha} pendente={false} baixar={null} saindo={false} aoFechar={() => setLinha(null)} /> : null}
    </section>
  );
}

/** Abre o relatório do cartão. @param {{ nome: string, aoAbrir: () => void }} props */
export const AjustarCartao = ({ nome, aoAbrir }) => <button type="button" className="tb-btn tb-btn-icon" aria-label={t("reports.ajustarNome", "Ajustar {{nome}}", { nome })} title={t("reports.ajustar", "Ajustar")} onClick={aoAbrir}><Editar className="h-4 w-4" aria-hidden /></button>;

/**
 * O painel de uma lista de dados: serve a um módulo criado no Studio e a qualquer lista do sistema.
 * @param {{ fonte: string, empresaId: string, alto?: React.ReactNode, lado?: React.ReactNode, ajustar?: (c: CartaoDoPainel) => void, folha?: import("./FolhaDoPainel").OQueImprimir|null }} props `alto` e `lado`: antes e depois do período; `folha`: está imprimindo; `ajustar`: quem monta relatórios abre o cartão para mudar
 */
export default function PainelDaFonte({ fonte, empresaId, alto = null, lado = null, ajustar, folha = null }) {
  const [periodo, setPeriodo] = useState(/** @type {any} */ (PERIODO_DO_PAINEL));
  const [recorte, setRecorte] = useState(/** @type {Record<string, string>} */ ({}));
  const nomes = useNomesDoRecorte(empresaId, recorte);
  const montador = useMontadorDoRelatorio();
  const lista = useQuery({ queryKey: [CHAVE_DOS_RELATORIOS, "linhas", empresaId], queryFn: () => listarRelatorios(empresaId) });
  const existe = montador.data?.existe;
  if (!existe) return <div className="mk-studio__cartao" role="status"><Nota>{montador.error ? fraseDaRecusa(montador.error, semInternet()) : t("common.carregando", "Carregando…")}</Nota>{montador.error ? <Botao rotulo={t("common.tentarNovamente", "Tentar novamente")} onClick={() => void montador.refetch()} /> : null}</div>;
  const pronto = painelPronto(fonte, existe);
  // A escolha de outra lista continua no alto: é a saída daqui.
  if (!pronto) return <div className="mk-pnl">{alto ? <div className="mk-rel__pilulas">{alto}{lado}</div> : null}<div className="mk-studio__cartao" data-testid="painel-sem-dados"><Nota>{t("reports.painelForaDoAlcance", "Estes dados não estão disponíveis para você.")}</Nota></div></div>;
  // Sem a lista dos relatórios, os prontos ainda servem; esperar por ela evita trocar um cartão pelo outro na frente da pessoa.
  const cartoes = lista.isPending ? [] : cartoesDoPainel(doPainel(lista.data ?? [], fonte), pronto.graficos);
  const soDe = separaPor(pronto.so_de.aceita);
  const conteudo = (/** @type {typeof ajustar} */ mexer) => (
    <>
      {pronto.numeros ? <Numeros empresaId={empresaId} pedido={pedidoDoCartao({ id: "numeros", grupo: null, titulo: "", por_tempo: false, documento: pronto.numeros, so_de: pronto.so_de }, periodo, recorte)} /> : null}
      <div className="mk-pnl__cartoes">{cartoes.map((c) => <CartaoDoRelatorio key={c.id} empresaId={empresaId} titulo={comAEscolha(c.titulo, c.so_de, recorte)} pedido={pedidoDoCartao(c, periodo, recorte)} acao={mexer ? <AjustarCartao nome={c.titulo} aoAbrir={() => mexer(c)} /> : null} />)}</div>
    </>
  );
  return (
    <div className="mk-pnl" data-testid="painel-da-fonte">
      <div className="mk-rel__pilulas">{alto}{pronto.numeros?.periodo ? <PilulaDePeriodo periodo={periodo} onChange={setPeriodo} /> : null}{soDe.length ? <PilulaSoDe aceitos={soDe} recorte={recorte} nomes={nomes} empresaId={empresaId} onChange={setRecorte} /> : null}{lado}</div>
      {conteudo(ajustar)}
      {folha ? <FolhaDoPainel folha={folha} periodo={pronto.numeros?.periodo ? periodo : null} soDe={nomes}>{conteudo(undefined)}</FolhaDoPainel> : null}
    </div>
  );
}
