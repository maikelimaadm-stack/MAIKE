import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { casarNomes } from "@/domain/assistente/filtroTela";
import CadastroBase1Grade from "@/components/cadastro/base1/CadastroBase1Grade";
import { BASE1_LISTA_INTEGRADA_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import campoEngine from "@/services/campoEngine";
import { ehLoteDerivadoDeManejo, entradaHistoricaDoLote } from "@/domain/lotes/saldoLote";
import { decimalNoCampo, numeroNaTela } from "@/lib/regional/formato";
import { useGradeComMaisCampos } from "@/hooks/useMaisCampos";
import { t } from "@/lib/i18n";
import { mostrarGravado, mostrarListaGravada } from "@/lib/i18n/gravados";

/** Nome das cores do identificador (as mesmas do formulário), para a amostra da coluna Cor. */
const NOMES_DAS_CORES = Object.freeze({
  get "#f8f9fa"() { return t("common.branco", "Branco"); },
  get "#d8dee2"() { return t("common.cinzaClaro", "Cinza claro"); },
  get "#2c303e"() { return t("common.preto", "Preto"); },
  get "#0d67ad"() { return t("common.azulEscuro", "Azul escuro"); },
  get "#61aad9"() { return t("common.azulCeleste", "Azul celeste"); },
  get "#efcb19"() { return t("common.amarelo", "Amarelo"); },
  get "#92ca25"() { return t("common.verdeClaro", "Verde claro"); },
  get "#f5a01b"() { return t("common.laranja", "Laranja"); },
  get "#966fe1"() { return t("common.roxo", "Roxo"); },
});

export const COLUNAS_DISPONIVEIS = [
  { id: "codigo", get label() { return t("livestock.nDaEntrada", "Nº da entrada"); }, default: true, sortable: true, align: "left", width: 100 },
  // Etapa 2 (pasto × categoria): ninguém digita nome de lote; a coluna mostra o RÓTULO automático da entrada
  // ("Compra · Faz. Boa Vista · 10/08/2026"). O id "nome" é o do layout salvo.
  { id: "nome", get label() { return t("livestock.entrada", "Entrada"); }, default: true, sortable: true, align: "left", width: 240 },
  { id: "identificador", get label() { return t("livestock.identificador", "Identificador"); }, default: true, sortable: true, align: "left", width: 180 },
  { id: "sigla", get label() { return t("livestock.sigla", "Sigla"); }, default: true, sortable: true, align: "left", width: 90 },
  { id: "cor", get label() { return t("livestock.cor", "Cor"); }, default: true, sortable: true, align: "left", width: 130, cellKind: /** @type {'cor'} */ ("cor"), statusField: "identificador_cor", corNomes: NOMES_DAS_CORES },
  // Cadastro = lançamento da entrada (D-PROD-85): a quantidade lançada, que
  // nenhuma movimentação/saída do mapa altera. O id "cabecas" é o do layout salvo.
  { id: "cabecas", get label() { return t("livestock.qtdEntrada2", "Qtd. entrada"); }, default: true, sortable: true, align: "right", width: 110, filterKind: /** @type {"num"} */ ("num") },
  { id: "categoria", get label() { return t("common.categoria", "Categoria"); }, default: true, sortable: true, align: "left", width: 160 },
  // D-PROD-435: "Categoria" já mostra a do cadastro; esta só aparece se a pessoa ligar.
  { id: "categoria_manejo", get label() { return t("livestock.categoriaManejo", "Categoria Manejo"); }, default: false, sortable: true, align: "left", width: 180 },
  { id: "sexo", get label() { return t("livestock.sexo", "Sexo"); }, default: true, sortable: true, align: "left", width: 100 },
  { id: "peso", get label() { return t("livestock.pesoMedio2", "Peso Médio"); }, default: true, sortable: true, align: "right", width: 120, filterKind: /** @type {"num"} */ ("num") },
  { id: "setor", get label() { return t("livestock.setor", "Setor"); }, default: true, sortable: true, align: "left", width: 160 },
  { id: "area", get label() { return t("livestock.areaEntrada", "Área Entrada"); }, default: true, sortable: true, align: "left", width: 160 },
  { id: "sistema_produtivo", get label() { return t("livestock.sistemaReprodutivo", "Sistema Reprodutivo"); }, default: true, sortable: true, align: "left", width: 180 },
  { id: "motivo", get label() { return t("livestock.motivo", "Motivo"); }, default: true, sortable: true, align: "left", width: 140 },
  { id: "data", get label() { return t("livestock.dataEntrada", "Data Entrada"); }, default: true, sortable: true, align: "left", width: 120 },
  { id: "valor", get label() { return t("livestock.valorTotal2", "Valor Total"); }, default: true, sortable: true, align: "right", width: 140 },
  { id: "fornecedor", get label() { return t("livestock.fornecedor", "Fornecedor"); }, default: true, sortable: true, align: "left", width: 160 },
  { id: "origem", get label() { return t("livestock.origem2", "Origem"); }, default: true, sortable: true, align: "left", width: 140 },
  { id: "nota_fiscal", get label() { return t("livestock.notaFiscal", "Nota Fiscal"); }, default: true, sortable: true, align: "left", width: 130 },
  { id: "numero_gta", get label() { return t("livestock.gta", "GTA"); }, default: true, sortable: true, align: "left", width: 120 },
  { id: "cidade_origem", get label() { return t("livestock.cidadeOrigem", "Cidade Origem"); }, default: true, sortable: true, align: "left", width: 150 },
  { id: "estado_origem", get label() { return t("livestock.ufOrigem", "UF Origem"); }, default: true, sortable: true, align: "left", width: 90 },
  { id: "valor_por_cabeca", get label() { return t("livestock.valorCabeca", "Valor/Cabeça"); }, default: true, sortable: true, align: "right", width: 140 },
  { id: "valor_frete", get label() { return t("livestock.valorFrete", "Valor Frete"); }, default: true, sortable: true, align: "right", width: 130 },
  { id: "observacoes", get label() { return t("common.observacoes", "Observações"); }, default: true, sortable: false, align: "left", width: 220 },
];

/** Soma no rodapé: a quantidade lançada na entrada (cada cabeça entra uma vez). */
export const COLUNAS_TOTALIZADAS = Object.freeze(["cabecas"]);

/**
 * Valor exportado (CSV): número cru da quantidade de entrada.
 * @param {object} lote @param {string} colId
 */
export const getLoteFieldValue = (lote, colId) => {
  const coluna = COLUNAS_DISPONIVEIS.find((item) => item.id === colId);
  if (colId === "cabecas") return String(entradaHistoricaDoLote(lote));
  return String(campoEngine.getValorCampo(lote, coluna || { id: colId }, {}) ?? "");
};

const STORAGE_KEY = "colunas_cadastro_lotes";

/** Filtro do Assistente (D-PROD-230) → coluna da grade. */
const LISTAS_DO_ASSISTENTE = Object.freeze({
  categorias_manejo: "categoria_manejo",
  categorias: "categoria",
  sexos: "sexo",
  setores: "setor",
  areas: "area",
});

/** Número no formato que o filtro numérico da grade lê ("327,5"). @param {number} n */
const numeroDaGrade = (n) => decimalNoCampo(n);

/** @param {number|undefined} min @param {number|undefined} max */
const faixaDaGrade = (min, max) => {
  if (min !== undefined && max !== undefined) return { op: "entre", v1: numeroDaGrade(min), v2: numeroDaGrade(max), valores: null };
  if (min !== undefined) return { op: "maie", v1: numeroDaGrade(min), v2: "", valores: null };
  if (max !== undefined) return { op: "mene", v1: numeroDaGrade(max), v2: "", valores: null };
  return null;
};

/** Filtros que começam na faixa (D-PROD-164); o usuário troca em "+ Filtro". */
// Etapa 3C (D-PROD-413): sem "Status" — a entrada não tem situação (o saldo é dos grupos no mapa).
const FILTROS_RAPIDOS = ["categoria_manejo", "sexo", "setor"];

/** "Ordenar" da faixa em palavras (D-PROD-164). */
const ORDENS_DA_FAIXA = Object.freeze([
  { key: "nome", dir: /** @type {'asc'} */ ("asc"), get label() { return t("livestock.entradaAZ", "Entrada (A → Z)"); } },
  { key: "nome", dir: /** @type {'desc'} */ ("desc"), get label() { return t("livestock.entradaZA", "Entrada (Z → A)"); } },
  { key: "codigo", dir: /** @type {'asc'} */ ("asc"), get label() { return t("livestock.nDaEntradaMenorPrimeiro", "Nº da entrada (menor primeiro)"); } },
  { key: "codigo", dir: /** @type {'desc'} */ ("desc"), get label() { return t("livestock.nDaEntradaMaiorPrimeiro", "Nº da entrada (maior primeiro)"); } },
  { key: "cabecas", dir: /** @type {'desc'} */ ("desc"), get label() { return t("livestock.maisCabecasPrimeiro", "Mais cabeças primeiro"); } },
  { key: "cabecas", dir: /** @type {'asc'} */ ("asc"), get label() { return t("livestock.menosCabecasPrimeiro", "Menos cabeças primeiro"); } },
  { key: "data", dir: /** @type {'desc'} */ ("desc"), get label() { return t("livestock.entradaMaisRecente", "Entrada mais recente"); } },
  { key: "data", dir: /** @type {'asc'} */ ("asc"), get label() { return t("livestock.entradaMaisAntiga", "Entrada mais antiga"); } },
  { key: "peso", dir: /** @type {'desc'} */ ("desc"), get label() { return t("livestock.maisPesadosPrimeiro", "Mais pesados primeiro"); } },
  { key: "peso", dir: /** @type {'asc'} */ ("asc"), get label() { return t("livestock.maisLevesPrimeiro", "Mais leves primeiro"); } },
]);

/** Ordem dos campos em "+ Filtro" (D-PROD-164): primeiro os de escolha, depois o resto. */
const CAMPOS_DA_FAIXA = Object.freeze([
  "categoria_manejo", "categoria", "sexo", "setor", "area", "cabecas", "peso", "data", "sistema_produtivo", "motivo",
  "fornecedor", "identificador", "sigla", "cor", "valor", "valor_por_cabeca", "valor_frete", "cidade_origem",
  "estado_origem", "origem", "nota_fiscal", "numero_gta", "codigo", "nome", "observacoes",
]);

/** Referência estável quando a prop `lotes` é omitida (evita ciclo via matchesSearch). */
const EMPTY_LOTES = [];

/**
 * @param {{ rows: object[]; selectedIds: string[] }} prev
 * @param {{ rows: object[]; selectedIds: string[] }} next
 */
function displayPayloadEquivalent(prev, next) {
  if (prev.rows === next.rows && prev.selectedIds === next.selectedIds) return true;
  const { rows: prevRows, selectedIds: prevIds } = prev;
  const { rows: nextRows, selectedIds: nextIds } = next;
  if (prevRows.length !== nextRows.length || prevIds.length !== nextIds.length) return false;
  for (let i = 0; i < prevRows.length; i += 1) {
    if (prevRows[i] !== nextRows[i]) return false;
  }
  for (let i = 0; i < prevIds.length; i += 1) {
    if (prevIds[i] !== nextIds[i]) return false;
  }
  return true;
}

/**
 * @typedef {object} ColunaLote
 * @property {string} id
 * @property {string} label
 * @property {boolean} [default]
 * @property {string} [align]
 * @property {number} [width]
 * @property {string} [agregacao_tipo]
 * @property {'texto'|'num'|'data'} [filterKind]
 * @property {string} [cellKind]
 * @property {string} [statusField]
 * @property {Readonly<Record<string, string>>} [corNomes]
 * @property {string} [agregacao]
 * @property {string} [tipo]
 * @property {string} [field_type]
 * @property {string} [field_name]
 * @property {number} [decimal_places]
 * @property {number} [casas_decimais]
 * @property {boolean} [usar_decimal]
 * @property {boolean} [usar_mascara]
 */

/**
 * @param {number} valor
 * @param {ColunaLote} coluna
 */
const formatTotalValue = (valor, coluna) => {
  const tipo = String(coluna.tipo || coluna.field_type || "").toLowerCase();
  const integerColumns = ["cabecas", "quantidade_cabecas", "quantidade_entrada"];
  const isInteger = integerColumns.includes(coluna.id) || integerColumns.includes(coluna.field_name);
  const decimalPlaces = Math.min(6, Math.max(0, Number(coluna.decimal_places ?? coluna.casas_decimais ?? 2)));
  const isDecimal =
    !isInteger &&
    (coluna.usar_decimal === true ||
      tipo.includes("decimal") ||
      tipo.includes("moeda") ||
      tipo.includes("currency") ||
      ["peso", "valor", "valor_por_cabeca", "valor_frete"].includes(coluna.id));

  return numeroNaTela(Number(valor), isDecimal
      ? {
          minimumFractionDigits: decimalPlaces,
          maximumFractionDigits: decimalPlaces,
        }
      : {
          maximumFractionDigits: 0,
        });
};

/**
 * @param {ColunaLote[]} colunasDisponiveis
 * @returns {{ ordenadas: ColunaLote[]; todas: ColunaLote[]; widths: Record<string, number> }}
 */
function readColumnLayout(colunasDisponiveis) {
  const defaults = Object.fromEntries(colunasDisponiveis.map((c) => [c.id, c.width || 160]));
  let ordem = colunasDisponiveis.map((c) => c.id);
  let visiveis = colunasDisponiveis.filter((c) => c.default !== false).map((c) => c.id);
  let widths = { ...defaults };
  try {
    const savedOrdem = localStorage.getItem(`${STORAGE_KEY}_ordem`);
    if (savedOrdem) ordem = JSON.parse(savedOrdem);
    const savedVisiveis = localStorage.getItem(`${STORAGE_KEY}_visiveis`);
    if (savedVisiveis) visiveis = JSON.parse(savedVisiveis);
    const savedLargura = localStorage.getItem(`${STORAGE_KEY}_largura`);
    if (savedLargura) widths = { ...widths, ...JSON.parse(savedLargura) };
  } catch {
    /* layout best-effort */
  }
  const ordenadas = ordem
    .map((id) => colunasDisponiveis.find((c) => c.id === id))
    .filter((c) => c && visiveis.includes(c.id));
  const todas = ordem.map((id) => colunasDisponiveis.find((c) => c.id === id)).filter(Boolean);
  return { ordenadas, todas, widths };
}

export default function TabelaLotes({
  lotes = EMPTY_LOTES,
  areas: _areas = [],
  onEdit,
  showConfigColunas,
  setShowConfigColunas,
  searchTerm = "",
  searchQuery = "",
  selectedRecordId = undefined,
  onSelectionChange = undefined,
  onVisibleDataChange = undefined,
  resetFiltersKey = 0,
  onFiltersActiveChange,
  isLoading = false,
  viewMode,
  displayLimit = undefined,
  onListMetrics = undefined,
  cardFields,
  cardsPerRow,
  configureColumnsAnchorRef,
  filtroExterno = null,
  onFiltroExternoAplicado = undefined,
  mais = null,
}) {
  const globalSearch = searchQuery || searchTerm;

  const [layoutAggregationConfig, setLayoutAggregationConfig] = useState(() => {
    const saved = localStorage.getItem("cadastro_lotes_table_aggregation_config");
    if (!saved) return {};
    try {
      return JSON.parse(saved);
    } catch {
      return {};
    }
  });

  const [displayState, setDisplayState] = useState(/** @type {{ rows: object[]; selectedIds: string[] }} */ ({ rows: [], selectedIds: [] }));

  useEffect(() => {
    const handleStorage = () => {
      const saved = localStorage.getItem("cadastro_lotes_table_aggregation_config");
      try {
        setLayoutAggregationConfig(saved ? JSON.parse(saved) : {});
      } catch {
        setLayoutAggregationConfig({});
      }
    };
    window.addEventListener("storage", handleStorage);
    window.addEventListener("cadastro-lotes-layout-updated", handleStorage);
    return () => {
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener("cadastro-lotes-layout-updated", handleStorage);
    };
  }, []);

  const colunasDaTela = useMemo(() => {
    const formFieldToColumnId = {
      quantidade_cabecas: "cabecas",
      peso_medio_kg: "peso",
      valor_total_compra: "valor",
    };
    const aggregationByColumn = { ...layoutAggregationConfig };
    Object.entries(formFieldToColumnId).forEach(([fieldId, columnId]) => {
      if (layoutAggregationConfig[fieldId]?.enabled) aggregationByColumn[columnId] = layoutAggregationConfig[fieldId];
    });

    return COLUNAS_DISPONIVEIS.map((coluna) => {
      const config = aggregationByColumn[coluna.id];
      const base = { ...coluna, fixo: false };
      if (COLUNAS_TOTALIZADAS.includes(coluna.id)) {
        return { ...base, agregacao_tipo: "sum", agregacao: "sum" };
      }
      if (coluna.tipo === "number" && coluna.usar_mascara) {
        return { ...base, agregacao_tipo: "", agregacao: "", align: "left" };
      }
      return config?.enabled
        ? { ...base, agregacao_tipo: config.type, agregacao: config.type, usar_decimal: true }
        : { ...base, agregacao_tipo: "", agregacao: "" };
    });
  }, [layoutAggregationConfig]);

  const valorDaTela = useCallback(
    (lote, colunaId) => {
      const coluna = colunasDaTela.find((item) => item.id === colunaId);
      return campoEngine.getValorCampo(lote, coluna || { id: colunaId }, {});
    },
    [colunasDaTela],
  );

  const renderCell = useCallback(
    (lote, colunaId) => {
      if (colunaId === "cabecas") {
        // Lote gerado por manejo não é entrada (não aparece na lista do Cadastro).
        return ehLoteDerivadoDeManejo(lote) ? (
          <span title={t("livestock.geradoPorManejoAsCabecasJaExistiam", "Gerado por manejo: as cabeças já existiam no lote de origem")}>—</span>
        ) : (
          numeroNaTela(entradaHistoricaDoLote(lote), { maximumFractionDigits: 0 })
        );
      }
      const coluna = colunasDaTela.find((item) => item.id === colunaId);
      const valor = campoEngine.getValorCampo(lote, coluna || { id: colunaId }, {});
      // O filtro, a ordem e o CSV seguem com o valor gravado; só a célula muda de idioma.
      if (colunaId === "categoria") return mostrarGravado(valor, "categoria");
      return colunaId === "sexo" || colunaId === "motivo" || colunaId === "sistema_produtivo" ? mostrarListaGravada(valor) : valor;
    },
    [colunasDaTela],
  );
  // D-PROD-881: os campos criados no MAK Studio, no fim da tabela.
  const { chave, colunas: colunasDisponiveis, valor: getFieldValue, celula, naLinha } = useGradeComMaisCampos({ colunas: colunasDaTela, valor: valorDaTela, celula: renderCell, mais });
  // Os de escolha já começam na faixa; no celular, onde cabem poucos, na frente (`naLinha` só existe nele).
  const { filtros, camposDaFaixa } = useMemo(() => {
    const criadas = mais?.colunas ?? [];
    const deEscolha = criadas.filter((c) => c.filtroRapido).map((c) => c.id);
    return {
      filtros: !deEscolha.length ? FILTROS_RAPIDOS : naLinha ? [...deEscolha, ...FILTROS_RAPIDOS] : [...FILTROS_RAPIDOS, ...deEscolha],
      camposDaFaixa: criadas.length ? [...CAMPOS_DA_FAIXA, ...criadas.map((c) => c.id)] : CAMPOS_DA_FAIXA,
    };
  }, [mais, naLinha]);

  const { ordenadas: colunasVisiveisLayout } = useMemo(
    () => readColumnLayout(colunasDisponiveis),
    [colunasDisponiveis, displayState.rows],
  );

  const agregacoes = useMemo(
    () => campoEngine.calcularAgregacoes(displayState.rows, colunasVisiveisLayout),
    [displayState.rows, colunasVisiveisLayout],
  );

  const gridFooter = useMemo(() => {
    if (!Object.keys(agregacoes).length) return null;
    // Os ids vêm da tabela, na ordem em que as colunas aparecem: o total fica sempre debaixo da dele.
    return (/** @type {string[]} */ ids) => (
      <tr className="bg-[var(--ds-superficie-2)]">
        <td className="bg-[var(--ds-superficie-2)]" />
        {ids.map((id) => colunasDisponiveis.find((c) => c.id === id)).filter((c) => c !== undefined).map((coluna, index) => (
          <td
            key={`total-${coluna.id}`}
            className={`px-2 py-0 text-[11px] bg-[var(--ds-superficie-2)] text-[var(--ds-texto)] tabular-nums ${coluna.align === "right" ? "text-right" : coluna.align === "center" ? "text-center" : "text-left"}`}
          >
            {agregacoes[coluna.id] !== undefined
              ? formatTotalValue(agregacoes[coluna.id], coluna)
              : index === 0
                ? t("livestock.totais", "Totais")
                : ""}
          </td>
        ))}
      </tr>
    );
  }, [agregacoes, colunasDisponiveis]);

  const notifyVisibleDataChange = useCallback(
    (rows, selectedIds) => {
      if (!onVisibleDataChange) return;
      const { ordenadas, todas, widths } = readColumnLayout(colunasDisponiveis);
      const agreg = campoEngine.calcularAgregacoes(rows, ordenadas);
      const agregTodas = campoEngine.calcularAgregacoes(rows, todas);

      const buildColumns = (cols) =>
        cols.map((coluna) => ({
          id: coluna.id,
          label: coluna.label,
          width: widths[coluna.id] || coluna.width || 160,
        }));
      const buildRows = (items, cols) => items.map((lote) => cols.map((coluna) => getFieldValue(lote, coluna.id)));
      const buildTotalRow = (cols, totals) =>
        Object.keys(totals).length > 0
          ? cols.map((coluna, index) => {
              if (index === 0) return t("livestock.totais", "Totais");
              return totals[coluna.id] !== undefined ? formatTotalValue(totals[coluna.id], coluna) : "";
            })
          : null;

      const selectedSet = new Set(selectedIds.map(String));
      const selectedLotes = rows.filter((lote) => selectedSet.has(String(lote.id)));
      const totalRow = buildTotalRow(ordenadas, agreg);
      const allTotalRow = buildTotalRow(todas, agregTodas);

      onVisibleDataChange({
        columns: buildColumns(ordenadas),
        rows: buildRows(rows, ordenadas),
        selectedRows: buildRows(selectedLotes, ordenadas),
        totalRows: totalRow ? [totalRow] : [],
        allColumns: buildColumns(todas),
        allRows: buildRows(rows, todas),
        allSelectedRows: buildRows(selectedLotes, todas),
        allTotalRows: allTotalRow ? [allTotalRow] : [],
      });
    },
    [colunasDisponiveis, getFieldValue, onVisibleDataChange],
  );

  const handleDisplayChange = useCallback((payload) => {
    setDisplayState((prev) => (displayPayloadEquivalent(prev, payload) ? prev : payload));
  }, []);

  useEffect(() => {
    notifyVisibleDataChange(displayState.rows, displayState.selectedIds);
  }, [displayState, notifyVisibleDataChange]);

  useEffect(() => {
    if (!selectedRecordId) return;
    onSelectionChange?.([selectedRecordId]);
  }, [selectedRecordId, onSelectionChange]);

  // D-PROD-230: filtro do Assistente — vira filtros de cabeçalho da grade (substitui os
  // atuais) quando a lista termina de carregar; nomes casados sem acento e sem caixa
  // com os valores que a coluna mostra.
  const [filtrosExternos, setFiltrosExternos] = useState(/** @type {any} */ (null));
  const filtroAplicadoRef = useRef(/** @type {number|null} */ (null));
  useEffect(() => {
    if (!filtroExterno || filtroAplicadoRef.current === filtroExterno.id || isLoading) return;
    filtroAplicadoRef.current = filtroExterno.id;
    const f = filtroExterno.filtros || {};
    /** @type {Record<string, any>} */
    const filtros = {};
    const faltando = [];
    for (const [chave, colId] of Object.entries(LISTAS_DO_ASSISTENTE)) {
      if (!f[chave]?.length) continue;
      const opcoes = [...new Set(lotes.map((l) => String(getFieldValue(l, colId) ?? "")).filter(Boolean))];
      const r = casarNomes(f[chave], opcoes, (x) => x);
      faltando.push(...r.faltando);
      if (r.valores.length) filtros[colId] = { op: "", v1: "", v2: "", valores: new Set(r.valores) };
    }
    const peso = faixaDaGrade(f.peso_min, f.peso_max);
    if (peso) filtros.peso = peso;
    const cabecas = faixaDaGrade(f.cabecas_min, f.cabecas_max);
    if (cabecas) filtros.cabecas = cabecas;
    setFiltrosExternos({ chave: filtroExterno.id, filtros });
    onFiltroExternoAplicado?.({ faltando, vazio: Object.keys(f).length === 0 });
  }, [filtroExterno, isLoading, lotes, getFieldValue, onFiltroExternoAplicado]);

  const matchesSearch = useCallback(
    (lote, q) =>
      colunasDisponiveis.some((col) => String(getFieldValue(lote, col.id) || "").toLowerCase().includes(q)),
    [colunasDisponiveis, getFieldValue],
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-[var(--ds-superficie)] select-none">
      <CadastroBase1Grade
        key={chave}
        rows={lotes}
        columns={colunasDisponiveis}
        storageKey={STORAGE_KEY}
        droppableId="colunas-cadastro-lotes"
        getFieldValue={getFieldValue}
        renderCell={celula}
        compararParaOrdenar={mais?.comparar}
        cardsSubtitle={naLinha}
        defaultSortKey="nome"
        emptyText={t("livestock.nenhumLoteEncontrado", "Nenhum lote encontrado")}
        isLoading={isLoading}
        onOpen={onEdit}
        showConfigColunas={showConfigColunas}
        setShowConfigColunas={setShowConfigColunas}
        searchQuery={globalSearch}
        resetFiltersKey={resetFiltersKey}
        onSelectionChange={onSelectionChange}
        onFiltersActiveChange={onFiltersActiveChange}
        viewMode={viewMode}
        displayLimit={displayLimit}
        onListMetrics={onListMetrics}
        cardFields={cardFields}
        cardsPerRow={cardsPerRow}
        cardsTitleColId="nome"
        cardsCodeColId="codigo"
        quickFilterIds={filtros}
        quickSortOptions={/** @type {any} */ (ORDENS_DA_FAIXA)}
        quickFilterFieldOrder={/** @type {any} */ (camposDaFaixa)}
        referenceHeaders={BASE1_LISTA_INTEGRADA_VISUAL.grade.referenceHeaders}
        gridFooter={gridFooter}
        onDisplayChange={handleDisplayChange}
        matchesSearch={matchesSearch}
        configureColumnsAnchorRef={configureColumnsAnchorRef}
        filtrosExternos={filtrosExternos}
      />
    </div>
  );
}
