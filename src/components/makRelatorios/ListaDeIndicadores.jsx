import React, { useCallback, useMemo, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import CadastroBase1Grade from "@/components/cadastro/base1/CadastroBase1Grade";
import CadastroBase1Screen from "@/components/cadastro/base1/CadastroBase1Screen";
import { FiltrosDaTelaContext } from "@/components/cadastro/base1/FiltrosRapidos";
import { exportCadastroCsv } from "@/components/cadastro/base1/cadastroExportCsv";
import { BASE1_LISTA_INTEGRADA_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import { useCelular } from "@/components/common/MobileSheet";
import JanelaDoIndicador from "./JanelaDoIndicador";
import { COMPARACOES, Variacao, escolhaDoPeriodo, escolhasDePeriodo } from "./PecasDoRelatorio";
import { CHAVE_DOS_RELATORIOS } from "./useMesaDoRelatorio";
import { useCadastroBase1Controller } from "@/hooks/useCadastroBase1Controller";
import { periodoDoTipo } from "@/domain/makRelatorios/editor";
import { periodoDoIndicador, sentidoDaMeta, valorDoIndicador, variacaoDe } from "@/domain/makRelatorios/indicador";
import { nomeDaComparacao, periodoNaTela } from "@/domain/makRelatorios/palavras";
import { avisosDoIndicador } from "@/domain/makRelatorios/valores";
import { fraseDaRecusa, indicadoresDaFazenda } from "@/services/makRelatoriosService";
import { ICONE_DO_STATUS } from "@/lib/icones/iconesDoSistema";
import { hojeNoFuso } from "@/lib/diaCivil";
import { avisar } from "@/lib/maikeConfirmar";
import { t } from "@/lib/i18n";
import { semAcento } from "../../../compartilhado/makStudio/constantes.js";

export const INDICADORES_COLUNAS = [
  { id: "nome", get label() { return t("reports.indicador", "Indicador"); }, default: true, sortable: true, width: 260 },
  { id: "area", get label() { return t("reports.area", "Área"); }, default: true, sortable: true, width: 140 },
  { id: "valor", get label() { return t("reports.valor", "Valor"); }, default: true, sortable: false, align: "right", width: 150, filterKind: /** @type {const} */ ("num") },
  { id: "periodo", get label() { return t("automation.periodo", "Período"); }, default: true, sortable: true, width: 170 },
  { id: "meta", get label() { return t("reports.meta", "Meta"); }, default: true, sortable: false, align: "right", width: 190, filterKind: /** @type {const} */ ("num") },
  { id: "antes", get label() { return t("reports.contaAntes", "Antes"); }, default: true, sortable: false, align: "right", width: 150, filterKind: /** @type {const} */ ("num") },
  { id: "variacao", get label() { return t("reports.contaVariacao", "Variação"); }, default: true, sortable: true, align: "right", width: 120, filterKind: /** @type {const} */ ("num") },
];
/** A meta só aparece a quem criou um indicador com meta. */
const SEM_META = INDICADORES_COLUNAS.filter((x) => x.id !== "meta");
const FILTROS = ["area"];
/** Cada um no período dele: a natalidade é de doze meses, e no dia 3 a deste mês não diz nada. */
const PADRAO = "de_cada_um";
const NAO = "nao";
const nada = () => {};
const Atencao = ICONE_DO_STATUS.erro.web;
/** O valor, com o sinal de atenção quando há algo a saber; o texto inteiro está na janela. @param {{ i: any }} props */
const Valor = ({ i }) => {
  const avisos = avisosDoIndicador(i).join(" ");
  return <b>{avisos ? <span role="img" aria-label={avisos} title={avisos}><Atencao className="mr-1 inline h-3.5 w-3.5" aria-hidden /></span> : null}{valorDoIndicador(i, "valor") || "–"}</b>;
};
/** @param {{ i: any }} props */
const Meta = ({ i }) => { const s = sentidoDaMeta(i); return <span className={s ? `mk-rel__var is-${s}` : undefined}>{valorDoIndicador(i, "meta")}</span>; };
/** @param {any} i @param {string} coluna */
const celula = (i, coluna) => (coluna === "variacao" && variacaoDe(i) !== null ? <Variacao id={i.id} variacao={variacaoDe(i)} /> : coluna === "valor" ? <Valor i={i} /> : coluna === "meta" && i.meta ? <Meta i={i} /> : valorDoIndicador(i, coluna) || "–");
/** O arquivo leva só o que ela pode exportar, como nos relatórios. @param {any} i */
const podeSair = (i) => i.exportavel !== false;
/** O que não acumula no período mostra o que há agora. @param {any} i */
const detalhe = (i) => [periodoDoIndicador(i), i.periodo && valorDoIndicador(i, "antes") ? t("reports.antesValor", "Antes: {{valor}}", { valor: valorDoIndicador(i, "antes") }) : "", i.meta ? t("reports.metaValor", "Meta: {{valor}}", { valor: valorDoIndicador(i, "meta") }) : ""].filter(Boolean).join(" · ");
/** @param {any} i */
const LinhaCelular = (i) => (
  <div className="ds-linha__conteudo" data-testid="studio-linha-celular">
    <span className="ds-linha__texto"><span className="ds-linha__titulo"><span className="ds-linha__nome">{i.nome}</span></span><span className="ds-linha__detalhe">{[detalhe(i), ...avisosDoIndicador(i)].join(" · ")}</span></span>
    <span className="ds-linha__valor mk-rel__lado"><b>{valorDoIndicador(i, "valor") || "–"}</b><Variacao id={i.id} variacao={variacaoDe(i)} /></span>
  </div>
);
const comparar = (/** @type {any} */ a, /** @type {any} */ b, /** @type {string} */ coluna) => (coluna === "variacao" ? Number(variacaoDe(a) ?? -Infinity) - Number(variacaoDe(b) ?? -Infinity) || 0 : null);

/** As contas prontas do sistema e as que a pessoa criou, no período escolhido. @param {{ alto: (nota: string) => React.ReactNode, empresaId: string, criar: () => void, abrirRelatorio: (chave: string) => void }} props `alto`: a troca de parte, com o período que está valendo ao lado */
export default function ListaDeIndicadores({ alto, empresaId, criar, abrirRelatorio }) {
  const cliente = useQueryClient();
  const celular = useCelular();
  const [periodo, setPeriodo] = useState(/** @type {any} */ (null));
  const [comparacao, setComparacao] = useState(/** @type {string} */ (COMPARACOES[0]));
  const [aberto, setAberto] = useState(/** @type {any} */ (null));
  const novo = t("common.novo", "Novo");
  const buscar = t("reports.buscarIndicadores", "Buscar indicadores…");
  const invertido = periodo?.tipo === "intervalo" && periodo.de > periodo.ate;
  const chave = JSON.stringify([periodo, comparacao]);
  const fetchPage = useCallback(async (/** @type {{ limit: number, q?: string }} */ { limit, q }) => {
    const [per, comp] = JSON.parse(chave);
    const linhas = await cliente.fetchQuery({ queryKey: [CHAVE_DOS_RELATORIOS, "indicadores", empresaId, chave], queryFn: async () => (await indicadoresDaFazenda(empresaId, per, comp === NAO ? null : comp)).map((i) => ({ ...i, escolhido: per })), staleTime: 60_000 });
    const termo = semAcento(q ?? "");
    const items = linhas.filter((i) => semAcento(i.nome).includes(termo));
    return { items, next_cursor: null, has_more: false, total: items.length, limit };
  }, [cliente, empresaId, chave]);
  const c = useCadastroBase1Controller({
    storageKey: "colunas_mak_indicadores", columnIds: INDICADORES_COLUNAS.map((x) => x.id), queryKey: [CHAVE_DOS_RELATORIOS, "lista-indicadores", empresaId, chave], fetchPage,
    duplicateLabelField: "nome", searchPlaceholder: buscar, exportFileName: "indicadores.csv", exportColumns: INDICADORES_COLUNAS, getExportFieldValue: valorDoIndicador,
    getRecordTitle: (i) => i?.nome ?? "", getRecordCode: () => undefined, getSearchHaystack: (i) => i.nome, mapSearchSuggestion: (i) => ({ id: i.id, label: i.nome }),
    matchRowId: (i, id) => i.id === id, getRowId: (i) => i.id, findRowById: (linhas, id) => linhas.find((i) => i.id === id),
    onSubmitRecord: nada, onRequestDeleteMutation: nada,
  });
  // Decide por todos, e não pelos que o filtro deixou à vista: a grade não se refaz no meio de uma busca.
  const temMeta = useRef(false);
  const todos = cliente.getQueryData([CHAVE_DOS_RELATORIOS, "indicadores", empresaId, chave]);
  if (Array.isArray(todos)) temMeta.current = todos.some((i) => i.tem_meta);
  const colunas = temMeta.current ? INDICADORES_COLUNAS : SEM_META;
  // A grade lembra as colunas de quem a usa: com a meta, a lembrança é outra, senão ela nasceria escondida.
  const guardaDasColunas = colunas === SEM_META ? "colunas_mak_indicadores" : "colunas_mak_indicadores_meta";
  const abrirMarcado = () => { const i = c.recordNavRows.find((/** @type {any} */ x) => x.id === c.chrome.selectedIds[0]) ?? c.recordNavRows[0]; if (i) setAberto(i); return Boolean(i); };
  const exportar = async () => {
    const fora = c.visibleRows.filter((/** @type {any} */ i) => !podeSair(i)).length;
    if (fora && fora === c.visibleRows.length) { await avisar(t("reports.naoSaiu", "Não deu para gerar"), t("reports.indicadoresSemExportar", "Você pode ver estes indicadores, mas não exportar.")); return; }
    exportCadastroCsv("indicadores.csv", colunas, c.visibleRows.filter(podeSair), valorDoIndicador);
    if (fora) await avisar(t("reports.exportado", "Arquivo pronto"), t("reports.indicadoresForaDoArquivo", { one: "{{count}} indicador ficou de fora: você pode ver, mas não exportar.", other: "{{count}} indicadores ficaram de fora: você pode ver, mas não exportar." }, { count: fora }));
  };
  const filtros = useMemo(() => /** @type {any[]} */ ([
    { id: "periodo", rotulo: t("automation.periodo", "Período"), nome: t("reports.escolherPeriodo", "Escolher o período"), opcoes: [{ value: PADRAO, label: t("reports.oDeCadaUm", "O de cada um") }, ...escolhasDePeriodo(periodo)], valor: escolhaDoPeriodo(periodo) || PADRAO, padrao: PADRAO, onChange: (/** @type {string} */ v) => setPeriodo(v === PADRAO ? null : periodoDoTipo(v, periodo, hojeNoFuso(undefined))) },
    ...(periodo?.tipo === "intervalo" ? [{ id: "datas", tipo: "periodo", rotulo: t("reports.datas", "Datas"), nome: t("reports.escolherDatas", "Escolher as datas"), de: periodo.de, ate: periodo.ate, testId: "indicadores-datas", onChange: (/** @type {{ de: string, ate: string }} */ { de, ate }) => setPeriodo(de && ate ? { tipo: "intervalo", de, ate } : null) }] : []),
    { id: "comparar", rotulo: t("reports.compararCom", "Comparar com"), nome: t("reports.compararCom", "Comparar com"), opcoes: [...COMPARACOES.map((x) => ({ value: x, label: nomeDaComparacao(x) })), { value: NAO, label: nomeDaComparacao(null) }], valor: comparacao, padrao: COMPARACOES[0], onChange: setComparacao },
  ]), [periodo, comparacao]);
  return (
    <FiltrosDaTelaContext.Provider value={filtros}>
      <CadastroBase1Screen
        workspaceTitle="MAK Studio" searchPlaceholder={buscar} columnsForCardsToolbar={colunas}
        controller={{ ...c, saving: false, handleEdit: setAberto, handleEditSelected: abrirMarcado, onViewModeChange: (/** @type {string} */ m) => (m === "record" ? void abrirMarcado() : c.onViewModeChange(m)) }}
        listErrorMessage={fraseDaRecusa(c.listaQueryError, invertido ? t("reports.periodoInvertido", "O fim vem antes do começo.") : t("reports.indicadoresNaoCarregaram", "Não foi possível carregar os indicadores. Confira a internet e tente de novo."))}
        recordForm={null} onExportCsv={() => void exportar()} createLabel={novo} createText={novo} onCreate={criar} showEdit={false} showDelete={false} showDuplicate={false} deleteDialog={{ title: "", descriptionOne: "", descriptionMany: () => "" }}
        contagemNomes={{ um: t("reports.indicadorMinusculo", "indicador"), varios: t("reports.indicadoresMinusculo", "indicadores") }} listBanner={alto([periodo ? periodoNaTela(periodo) : t("reports.cadaUmNoSeu", "cada um no período dele"), comparacao === NAO ? "" : t("reports.comparandoCom", "comparando com: {{qual}}", { qual: nomeDaComparacao(comparacao).toLowerCase() })].filter(Boolean).join(", "))}
        listSlot={(
          <CadastroBase1Grade
            key={guardaDasColunas} rows={c.visibleRows} columns={colunas} storageKey={guardaDasColunas} droppableId="colunas-mak-indicadores" getFieldValue={valorDoIndicador} renderCell={celula}
            defaultSortKey="area" quickFilterIds={FILTROS} compararParaOrdenar={comparar} emptyText={t("reports.nenhumIndicador", "Nenhum indicador para os dados que você vê")} cardsTitleColId="nome" cardsBody={celular ? LinhaCelular : undefined}
            onOpen={setAberto} isLoading={c.isLoading} showConfigColunas={c.showConfigColunas} setShowConfigColunas={c.setShowConfigColunas} searchQuery="" matchesSearch={c.matchesSearch}
            resetFiltersKey={c.chrome.resetFiltersKey} onSelectionChange={c.chrome.onSelectionChange} onFiltersActiveChange={c.chrome.setFiltersActive} viewMode={c.chrome.viewMode === "cards" ? "cards" : "table"}
            cardFields={c.cardsPrefs.cardFields} cardsPerRow={c.cardsPrefs.cardsPerRow} configureColumnsAnchorRef={c.configureColumnsAnchorRef} {...BASE1_LISTA_INTEGRADA_VISUAL.grade}
          />
        )}
      />
      {aberto ? <JanelaDoIndicador indicador={aberto} empresaId={empresaId} comparar={comparacao === NAO ? null : comparacao} abrirRelatorio={abrirRelatorio} aoFechar={() => setAberto(null)} /> : null}
    </FiltrosDaTelaContext.Provider>
  );
}
