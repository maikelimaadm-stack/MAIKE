import React, { useContext } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Botao, Nota } from "@/components/makStudio/PecasDoStudio";
import { NoPapel } from "./FolhaDoPainel";
import { CartaoDoRelatorio, NumerosDeAntes, emFila } from "./PainelDaFonte";
import { CartoesDeIndicadores } from "./PecasDoRelatorio";
import { useIndicadoresQueVe, useRelatoriosDaFazenda } from "./usePaineis";
import { CHAVE_DOS_RELATORIOS, semInternet } from "./useMesaDoRelatorio";
import { blocosDoPainel, pedidoDaParte, quandoDoIndicador, soDeDoIndicador, tituloDaParte } from "@/domain/makRelatorios/meuPainel";
import { comAEscolha, segueAEscolha } from "@/domain/makRelatorios/painel";
import { fraseDaRecusa, indicadoresDaFazenda } from "@/services/makRelatoriosService";
import { t } from "@/lib/i18n";

const LINHAS = 10;
const SEM_RECORTE = Object.freeze({});

/** Os indicadores seguidos, na ordem do painel. `ids`: os do painel inteiro, numa consulta só. @param {{ empresaId: string, quais: any[], ids: string[], partes: any[], periodo: any, recorte: Record<string, string>, acaoDe: null|((parte: any, nome: string) => React.ReactNode) }} props */
function Indicadores({ empresaId, quais, ids, partes, periodo, recorte, acaoDe }) {
  const { data, error, refetch, isPlaceholderData: antigo } = useQuery({
    queryKey: [CHAVE_DOS_RELATORIOS, "indicadores-do-painel", empresaId, JSON.stringify([periodo, ids, recorte])], retry: false, retryOnMount: !useContext(NoPapel), staleTime: 60_000, refetchOnWindowFocus: false, placeholderData: keepPreviousData,
    queryFn: () => emFila(async () => {
      if (!Object.keys(recorte).length) return indicadoresDaFazenda(empresaId, periodo, "periodo_anterior", ids);
      // Os que não se separam por isso continuam da fazenda toda, e o nome diz.
      const [segue, nao] = [true, false].map((s) => ids.filter((id) => segueAEscolha(soDeDoIndicador(quais.find((i) => i.id === id) ?? {}), recorte) === s));
      return (await Promise.all([segue.length ? indicadoresDaFazenda(empresaId, periodo, "periodo_anterior", segue, recorte) : [], nao.length ? indicadoresDaFazenda(empresaId, periodo, "periodo_anterior", nao) : []])).flat().map((i) => ({ ...i, nome: comAEscolha(i.nome, soDeDoIndicador(i), recorte) }));
    }),
  });
  if (error && !data) return <div className="mk-studio__cartao is-inteira" role="alert"><Nota>{fraseDaRecusa(error, semInternet())}</Nota><Botao rotulo={t("common.tentarNovamente", "Tentar novamente")} onClick={() => void refetch()} /></div>;
  if (!data) return <div className="mk-studio__cartao is-inteira" role="status"><Nota>{t("reports.fazendoAsContas", "Fazendo as contas…")}</Nota></div>;
  const porId = new Map(data.map((i) => [i.id, i]));
  const lista = partes.flatMap((p) => { const i = porId.get(p.indicador); return i ? [{ ...i, escolhido: periodo, quando: quandoDoIndicador(i, periodo), acao: acaoDe?.(p, i.nome) }] : []; });
  return <div className="is-inteira" aria-busy={antigo}><CartoesDeIndicadores indicadores={lista} /><NumerosDeAntes erro={error} tentar={refetch} /></div>;
}

/**
 * D-PROD-857 — o painel montado pela pessoa: indicadores, gráficos, tabelas e títulos na ordem dela, cada um com a permissão de quem abre.
 * @param {{ doc: any, empresaId: string, periodo: any, recorte?: Record<string, string>, acaoDe?: null|((parte: any, nome: string) => React.ReactNode) }} props `acaoDe`: o menu de cada parte, para quem está montando
 */
export default function MeuPainel({ doc, empresaId, periodo, recorte = SEM_RECORTE, acaoDe = null }) {
  const relatorios = useRelatoriosDaFazenda(empresaId);
  const indicadores = useIndicadoresQueVe(empresaId);
  const erro = relatorios.error ?? indicadores.error;
  if (!relatorios.data || !indicadores.data) {
    return (
      <div className="mk-studio__cartao" role="status">
        <Nota>{erro ? fraseDaRecusa(erro, semInternet()) : t("common.carregando", "Carregando…")}</Nota>
        {erro ? <Botao rotulo={t("common.tentarNovamente", "Tentar novamente")} onClick={() => { void relatorios.refetch(); void indicadores.refetch(); }} /> : null}
      </div>
    );
  }
  const { blocos, fora } = blocosDoPainel(doc, relatorios.data, indicadores.data);
  const ids = [...new Set(blocos.flatMap((b) => (b.tipo === "indicadores" ? b.partes.map((p) => p.indicador) : [])))].sort();
  return (
    <>
      <div className="mk-pnl__cartoes" data-testid="meu-painel">
        {blocos.map((b) => {
          if (b.tipo === "titulo") return <div key={b.id} className="mk-pnl__titulo is-inteira"><h3>{b.parte.texto}</h3>{acaoDe?.(b.parte, b.parte.texto)}</div>;
          if (b.tipo === "indicadores") return <Indicadores key={b.id} empresaId={empresaId} quais={indicadores.data} recorte={recorte} ids={ids} partes={b.partes} periodo={periodo} acaoDe={acaoDe} />;
          const l = /** @type {import("@/domain/makRelatorios/lista").LinhaDoRelatorio} */ (b.linha);
          return <CartaoDoRelatorio key={b.id} empresaId={empresaId} titulo={tituloDaParte(l, periodo, recorte)} pedido={pedidoDaParte(l, periodo, recorte)} soTabela={b.parte.mostra === "tabela"} inteira={b.parte.largura === "inteira"} linhas={LINHAS} acao={acaoDe?.(b.parte, l.nome)} />;
        })}
      </div>
      {fora.length ? <Nota>{t("reports.partesForaDoPainel", { one: "{{count}} parte não aparece: saiu de uso, ou você não vê esses dados.", other: "{{count}} partes não aparecem: saíram de uso, ou você não vê esses dados." }, { count: fora.length })}{acaoDe ? <> {fora.map((p) => <React.Fragment key={p.id}>{acaoDe(p, t("reports.parteQueSaiu", "Parte que não aparece"))}</React.Fragment>)}</> : null}</Nota> : null}
    </>
  );
}
