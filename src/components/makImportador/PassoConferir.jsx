import React, { useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import Base1Grid from "@/components/cadastro/base1/Base1Grid";
import { PortalComprasSkinContext } from "@/components/cadastro/base1/portalComprasSkinContext";
import { B1Switch } from "@/components/cadastro/base1/Base1Ui";
import { useCelular } from "@/components/common/MobileSheet";
import { Segmento } from "@/components/makAutomacoes/PecasDaAutomacao";
import { Botao, paradoEnquanto } from "@/components/makStudio/PecasDoStudio";
import { Numeros, Olhe, SeloDaLinha } from "./PecasDaImportacao";
import { CHAVE_DO_IMPORTADOR, semInternet } from "./useMesaDaImportacao";
import { campoDoNome, planilhaDeFora, valorDaCelula } from "@/domain/makImportador/colunas";
import { ROTULO_DA_LINHA, frase, motivoDaLinha, situacaoDaLinha } from "@/domain/makImportador/palavras";
import { fraseDaRecusa, linhasDaImportacao, linhasDeFora } from "@/services/makImportadorService";
import { baixarArquivo } from "@/lib/baixarArquivo";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { avisar } from "@/lib/maikeConfirmar";
import { podeImprimirEExportar } from "@/lib/nativo/imprimirEExportar";
import { sinalDecimal } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

/** @typedef {{ mesa: import("./useMesaDaImportacao").MesaDaImportacao }} PropsDoPasso */
const NADA_MARCADO = /** @type {Set<string>} */ (new Set());
const Baixar = ICONE_DA_ACAO.exportar.web;
const nada = () => {};
/** Além do nome, quantos campos da linha pronta aparecem. */
const CAMPOS_NA_LISTA = 5;

/** Os números de antes de gravar. @param {any} i */
const contas = (i) => i.simulacao?.por_situacao ?? {};

/**
 * As linhas de uma situação: a tabela do sistema no computador, uma por linha no celular.
 * @param {PropsDoPasso & { empresaId: string, quais: "FORA"|"PRONTA"|"GRAVADA", total: number }} props
 */
function Linhas({ mesa, empresaId, quais, total }) {
  const celular = useCelular();
  const { id, importacao, entra, sugestao } = mesa;
  const [baixando, setBaixando] = useState(false);
  const consulta = useInfiniteQuery({
    queryKey: [CHAVE_DO_IMPORTADOR, "linhas", empresaId, id, importacao.simulacao?.digest ?? null, quais], initialPageParam: 0, retry: false, refetchOnWindowFocus: false,
    queryFn: ({ pageParam }) => linhasDaImportacao(empresaId, id, quais, pageParam), getNextPageParam: (/** @type {any} */ u) => u.proxima ?? undefined,
  });
  const linhas = consulta.data?.pages.flatMap((/** @type {any} */ p) => p.linhas) ?? [];
  const nome = campoDoNome(entra);
  const falhou = consulta.error ? fraseDaRecusa(consulta.error, semInternet()) : "";
  const vazio = falhou || (quais === "FORA" ? t("importer.nadaDeFora", "Nenhuma linha fica de fora") : t("importer.nadaPronto", "Nenhuma linha pronta"));
  const nomeDa = (/** @type {any} */ l) => valorDaCelula(nome, l) || t("importer.vazio", "(vazio)");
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
  const pe = <div className="mk-rel__pe"><span>{quais === "FORA" ? t("importer.nDeFora", { one: "{{count}} linha fica de fora", other: "{{count}} linhas ficam de fora" }, { count: total }) : t("importer.nLinhas", { one: "{{count}} linha", other: "{{count}} linhas" }, { count: total })}{falhou && linhas.length ? ` · ${falhou}` : ""}</span>{deNovo ?? mais}{baixar}</div>;

  if (celular) {
    return (
      <div className="mk-rel__tabela" data-testid="importacao-linhas">
        {linhas.length ? (
          <ul className="mk-rel__linhas">
            {linhas.map((/** @type {any} */ l) => (
              <li key={l.numero} data-testid="importacao-linha">
                <b>{l.numero}. {nomeDa(l)}</b><span className="mk-imp__selo"><SeloDaLinha situacao={situacaoDaLinha(l)} /></span>
                <span>{quais === "FORA" ? motivoDaLinha(l) : [...outros.map((e) => valorDaCelula(e, l)), observacao(l)].filter(Boolean).join(" · ")}</span>
              </li>
            ))}
          </ul>
        ) : <p className="mk-studio__nota mk-imp__vazio">{consulta.isPending ? t("common.carregando", "Carregando…") : vazio}</p>}
        {linhas.length || falhou ? pe : null}
      </div>
    );
  }
  const coluna = (/** @type {string} */ key, /** @type {string} */ label, /** @type {number} */ width, /** @type {(l: any) => string} */ text, /** @type {any} */ o = {}) => ({ key, label, width, text, render: (/** @type {any} */ l) => text(l) || "–", ...o });
  const doNome = coluna("nome", nome?.campo.nome ?? sugestao.destino.nome, 240, nomeDa, { render: (/** @type {any} */ l) => <b className="mk-imp__nome">{nomeDa(l)}</b> });
  const colunas = [
    coluna("numero", t("importer.linha", "Linha"), 70, (l) => String(l.numero), { align: "right" }), doNome,
    ...(quais === "FORA"
      ? [coluna("situacao", t("common.situacao", "Situação"), 130, (l) => ROTULO_DA_LINHA[situacaoDaLinha(l)], { render: (/** @type {any} */ l) => <SeloDaLinha situacao={situacaoDaLinha(l)} /> }), coluna("motivo", t("importer.motivo", "Motivo"), 460, motivoDaLinha)]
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

/** Segundo passo: o que entra e o que fica de fora, com o motivo de cada linha. @param {PropsDoPasso & { empresaId: string }} props */
export default function PassoConferir({ mesa, empresaId }) {
  const celular = useCelular();
  const { importacao, situacao, rascunho } = mesa;
  const gravou = situacao !== "espera" && situacao !== "venceu";
  const n = contas(importacao);
  const { relatorio } = importacao;
  const prontas = gravou ? relatorio.gravadas : n.PRONTA ?? 0;
  const repetidas = gravou ? relatorio.repetidas : n.DUPLICADA ?? 0;
  const comErro = gravou ? relatorio.com_erro + relatorio.recusadas : n.ERRO ?? 0;
  const fora = repetidas + comErro;
  const [vendo, setVendo] = useState(/** @type {"FORA"|"DENTRO"|null} */ (null));
  const qual = vendo ?? (fora ? "FORA" : "DENTRO");
  const campos = new Map((mesa.sugestao?.destino.campos ?? []).map((/** @type {any} */ c) => [c.id, c.nome]));
  const mudam = (gravou ? (relatorio.atualizadas ?? 0) - (relatorio.iguais ?? 0) : importacao.simulacao?.atualizam) ?? 0;
  const avisos = [
    ...(mudam ? [gravou ? t("importer.mudaram", { one: "{{count}} mudou quem já estava no cadastro.", other: "{{count}} mudaram quem já estava no cadastro." }, { count: mudam }) : t("importer.vaoMudar", { one: "{{count}} linha muda quem já está no cadastro. Veja qual em Prontas, na coluna Observação.", other: "{{count}} linhas mudam quem já está no cadastro. Veja quais em Prontas, na coluna Observação." }, { count: mudam })] : []),
    ...(importacao.simulacao?.nao_cadastrados ?? []).map((/** @type {any} */ x) => t("importer.naoCadastrado", { one: "{{campo}} \"{{valor}}\" não está no cadastro: {{count}} linha", other: "{{campo}} \"{{valor}}\" não está no cadastro: {{count}} linhas" }, { campo: campos.get(x.campo) ?? x.campo, valor: x.valor, count: x.linhas })),
    ...(importacao.simulacao?.avisos ?? []).map(frase),
  ];
  const trocarParecidas = async (/** @type {boolean} */ parecidas) => { const r = await mesa.conferir({ parecidas }); if (!r.ok) await avisar(t("importer.naoConferiu", "Não deu para conferir"), r.mensagem ?? ""); };
  return (
    <div className="mk-rel__ver" {...paradoEnquanto(mesa.ocupada === "conferir")}>
      <Numeros testId="importacao-numeros" itens={[
        { rotulo: gravou ? t("importer.gravadas", "Gravadas") : celular ? t("importer.prontas", "Prontas") : t("importer.prontasParaGravar", "Prontas para gravar"), valor: prontas, tom: "bom" },
        { rotulo: celular ? t("importer.repetidas", "Repetidas") : t("importer.existemOuRepetidas", "Já existem ou repetidas"), valor: repetidas }, { rotulo: t("importer.comErro", "Com erro"), valor: comErro, tom: "ruim" },
      ]} />
      <Olhe frases={avisos} testId="importacao-avisos" />
      {situacao === "espera" && importacao.simulacao?.nao_cadastrados?.length ? <div className="mk-studio__aviso" role="status"><span>{t("importer.cadastrouOQueFaltava", "Cadastrou o que faltava? Confira de novo antes de gravar.")}</span><Botao rotulo={mesa.ocupada === "conferir" ? t("importer.conferindo", "Conferindo…") : t("importer.conferirDeNovo", "Conferir de novo")} onClick={() => void trocarParecidas(Boolean(rascunho?.parecidas))} disabled={Boolean(mesa.ocupada) || mesa.semPoderMudar} testId="importacao-conferir-de-novo" /></div> : null}
      <div className="mk-rel__troca">
        <Segmento rotulo={t("importer.quaisLinhas", "Quais linhas")} value={qual} onChange={(v) => setVendo(/** @type {any} */ (v))} testId="importacao-quais" opcoes={[{ value: "FORA", label: gravou ? t("importer.ficaramDeFora", "Ficaram de fora") : t("importer.ficamDeFora", "Ficam de fora") }, { value: "DENTRO", label: gravou ? t("importer.gravadas", "Gravadas") : t("importer.prontas", "Prontas") }]} />
        {gravou ? null : <small>{t("importer.nadaGravadoAinda", "Nada foi gravado ainda. Só as prontas entram.")}</small>}
        {situacao === "espera" && !rascunho?.atualizar && (repetidas || rascunho?.parecidas) ? <span className="mk-aut__ligada mk-imp__parecidas">{t("importer.gravarParecidas", "Gravar também as de nome parecido")}<B1Switch checked={Boolean(rascunho?.parecidas)} onChange={(/** @type {boolean} */ v) => void trocarParecidas(v)} disabled={Boolean(mesa.ocupada)} ariaLabel={t("importer.gravarParecidas", "Gravar também as de nome parecido")} testId="importacao-parecidas" /></span> : null}
      </div>
      <Linhas mesa={mesa} empresaId={empresaId} quais={qual === "FORA" ? "FORA" : gravou ? "GRAVADA" : "PRONTA"} total={qual === "FORA" ? fora : prontas} />
    </div>
  );
}
