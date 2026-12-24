import React, { useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import Base1Grid from "@/components/cadastro/base1/Base1Grid";
import { PortalComprasSkinContext } from "@/components/cadastro/base1/portalComprasSkinContext";
import { useCelular } from "@/components/common/MobileSheet";
import { Botao } from "@/components/makStudio/PecasDoStudio";
import { SeloDaLinha } from "./PecasDaImportacao";
import { CHAVE_DO_IMPORTADOR, semInternet } from "./useMesaDaImportacao";
import { campoDoNome, planilhaDeFora, valorDaCelula } from "@/domain/makImportador/colunas";
import { ROTULO_DA_LINHA, frase, motivoDaLinha, motivoDeFicar, situacaoDaLinha } from "@/domain/makImportador/palavras";
import { fraseDaRecusa, linhasDaImportacao, linhasDeFora } from "@/services/makImportadorService";
import { baixarArquivo } from "@/lib/baixarArquivo";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { avisar } from "@/lib/maikeConfirmar";
import { podeImprimirEExportar } from "@/lib/nativo/imprimirEExportar";
import { sinalDecimal } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

const NADA_MARCADO = /** @type {Set<string>} */ (new Set());
const Baixar = ICONE_DA_ACAO.exportar.web;
const nada = () => {};
/** Além do nome, quantos campos da linha pronta aparecem. */
const CAMPOS_NA_LISTA = 5;

/**
 * As linhas de uma situação: a tabela do sistema no computador, uma por linha no celular.
 * @param {{ mesa: import("./useMesaDaImportacao").MesaDaImportacao, empresaId: string, quais: "FORA"|"PRONTA"|"GRAVADA"|"FICOU", total: number }} props
 */
export default function LinhasDaImportacao({ mesa, empresaId, quais, total }) {
  const celular = useCelular();
  const { id, importacao, entra, sugestao } = mesa;
  const [baixando, setBaixando] = useState(false);
  const consulta = useInfiniteQuery({
    queryKey: [CHAVE_DO_IMPORTADOR, "linhas", empresaId, id, importacao.simulacao?.digest ?? null, quais, importacao.relatorio.desfeitas ?? 0], initialPageParam: 0, retry: false, refetchOnWindowFocus: false,
    queryFn: ({ pageParam }) => linhasDaImportacao(empresaId, id, quais, pageParam), getNextPageParam: (/** @type {any} */ u) => u.proxima ?? undefined,
  });
  const linhas = consulta.data?.pages.flatMap((/** @type {any} */ p) => p.linhas) ?? [];
  /** O porquê de cada linha, onde a lista é de linhas com problema. */
  const motivo = quais === "FORA" ? motivoDaLinha : quais === "FICOU" ? motivoDeFicar : null;
  const nome = campoDoNome(entra);
  const falhou = consulta.error ? fraseDaRecusa(consulta.error, semInternet()) : "";
  const vazio = falhou || (quais === "FORA" ? t("importer.nadaDeFora", "Nenhuma linha fica de fora") : t("importer.nadaPronto", "Nenhuma linha pronta"));
  const nomeDa = (/** @type {any} */ l) => (nome ? valorDaCelula(nome, l) : l.celulas.find(Boolean)) || t("importer.vazio", "(vazio)");
  const mais = consulta.hasNextPage ? <Botao rotulo={consulta.isFetchingNextPage ? t("common.carregando", "Carregando…") : t("common.mostrarMais", "Mostrar mais")} onClick={() => void consulta.fetchNextPage()} disabled={consulta.isFetchingNextPage} testId="importacao-mais" /> : null;
  const deNovo = falhou ? <Botao rotulo={t("common.tentarNovamente", "Tentar novamente")} onClick={() => void (linhas.length ? consulta.fetchNextPage() : consulta.refetch())} disabled={consulta.isFetching} testId="importacao-linhas-de-novo" /> : null;
  const observacao = (/** @type {any} */ l) => frase(l.avisos.map((/** @type {any} */ a) => a.mensagem).join("; "));
  const outros = entra.filter((e) => e !== nome).slice(0, CAMPOS_NA_LISTA);
  const baixarDeFora = async () => {
    setBaixando(true);
    try {
      baixarArquivo(`${importacao.arquivo.nome.replace(/\.[^.]+$/, "")} - ${t("importer.corrigir", "corrigir")}.csv`, "text/csv;charset=utf-8", planilhaDeFora(sugestao, await linhasDeFora(empresaId, id), sinalDecimal() === "," ? ";" : ",", entra));
    } catch (e) {
      await avisar(t("importer.naoBaixou", "Não deu para baixar"), fraseDaRecusa(e, semInternet()));
    } finally {
      setBaixando(false);
    }
  };
  const baixar = quais === "FORA" && linhas.length && podeImprimirEExportar() ? <button type="button" className="mk-aut__mais" onClick={() => void baixarDeFora()} disabled={baixando} data-testid="importacao-baixar-fora"><Baixar className="h-4 w-4" aria-hidden /> {baixando ? t("reports.baixando", "Baixando…") : t("importer.baixarParaCorrigir", "Baixar para corrigir")}</button> : null;
  const pe = <div className="mk-rel__pe"><span>{quais === "FICOU" ? t("importer.nFicaram", { one: "{{count}} linha ficou no cadastro", other: "{{count}} linhas ficaram no cadastro" }, { count: total }) : quais === "FORA" ? t("importer.nDeFora", { one: "{{count}} linha fica de fora", other: "{{count}} linhas ficam de fora" }, { count: total }) : t("importer.nLinhas", { one: "{{count}} linha", other: "{{count}} linhas" }, { count: total })}{falhou && linhas.length ? ` · ${falhou}` : ""}</span>{deNovo ?? mais}{baixar}</div>;

  if (celular) {
    return (
      <div className="mk-rel__tabela" data-testid="importacao-linhas">
        {linhas.length ? (
          <ul className="mk-rel__linhas">
            {linhas.map((/** @type {any} */ l) => (
              <li key={l.numero} data-testid="importacao-linha">
                <b>{l.numero}. {nomeDa(l)}</b><span className="mk-imp__selo"><SeloDaLinha situacao={situacaoDaLinha(l)} /></span>
                <span>{motivo ? motivo(l) : [...outros.map((e) => valorDaCelula(e, l)), observacao(l)].filter(Boolean).join(" · ")}</span>
              </li>
            ))}
          </ul>
        ) : <p className="mk-studio__nota mk-imp__vazio">{consulta.isPending ? t("common.carregando", "Carregando…") : vazio}</p>}
        {linhas.length || falhou ? pe : null}
      </div>
    );
  }
  const coluna = (/** @type {string} */ key, /** @type {string} */ label, /** @type {number} */ width, /** @type {(l: any) => string} */ text, /** @type {any} */ o = {}) => ({ key, label, width, text, render: (/** @type {any} */ l) => text(l) || "–", ...o });
  const doNome = coluna("nome", nome?.campo.nome ?? importacao.destino_nome, 240, nomeDa, { render: (/** @type {any} */ l) => <b className="mk-imp__nome">{nomeDa(l)}</b> });
  const colunas = [
    coluna("numero", t("importer.linha", "Linha"), 70, (l) => String(l.numero), { align: "right" }), doNome,
    ...(motivo
      ? [...(quais === "FICOU" ? [] : [coluna("situacao", t("common.situacao", "Situação"), 130, (l) => ROTULO_DA_LINHA[situacaoDaLinha(l)], { render: (/** @type {any} */ l) => <SeloDaLinha situacao={situacaoDaLinha(l)} /> })]), coluna("motivo", t("importer.motivo", "Motivo"), 460, motivo)]
      : [...outros.map((e) => coluna(e.campo.id, e.campo.nome, 150, (l) => valorDaCelula(e, l))), ...(linhas.some((/** @type {any} */ l) => l.avisos.length) ? [coluna("observacao", t("importer.observacao", "Observação"), 320, observacao)] : [])]),
  ];
  return (
    <div className="mk-rel__tabela" data-testid="importacao-linhas">
      <PortalComprasSkinContext.Provider value>
        <Base1Grid
          columns={colunas} rows={linhas.map((/** @type {any} */ l) => ({ ...l, id: String(l.numero) }))} loading={consulta.isPending} referenceHeaders colunaSelecao={false} selecaoSticky={false} emptyText={vazio}
          selected={NADA_MARCADO} onSelectClick={nada} onToggle={nada} onToggleAll={nada}
        />
      </PortalComprasSkinContext.Provider>
      {pe}
    </div>
  );
}
