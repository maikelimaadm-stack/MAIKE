import React, { useCallback, useMemo } from "react";
import CadastroBase1Grade from "@/components/cadastro/base1/CadastroBase1Grade";
import { BASE1_LISTA_INTEGRADA_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import { comparar, ehCanonico } from "@/lib/dinheiroDecimal";
import { ehDiaValido } from "@/lib/diaCivil";
import {
  UNIDADE_MEDIDOR,
  formatarCusto,
  formatarDiaAbastecimento,
  formatarLeitura,
  formatarQuantidade,
  rotuloDaOrigem,
  rotuloDoBem,
  snapshotDoMedidor,
  textoDoIntervaloConfiavel,
} from "@/lib/abastecimentoRegras";
import { ROTULO_STATUS_ABASTECIMENTO } from "@/services/abastecimentoService";
import { useGradeComMaisCampos } from "@/hooks/useMaisCampos";
import { t } from "@/lib/i18n";

/**
 * Preferências de coluna em chave NOVA a cada mudança do conjunto de colunas:
 * a v1 guardava "Combustível" (saiu na UX-02, D-PROD-160) e a v2 guardava
 * "Litros" e "KG" (D-PROD-162: viraram UMA coluna "Quantidade", número + a
 * unidade do Produto). Uma preferência antiga não ressuscita coluna que saiu.
 */
export const ABASTECIMENTOS_STORAGE_KEY = "colunas_abastecimentos_v3";

/**
 * Padrão: Data | Máquina/Veículo | Produto | Quantidade | Medidor | Situação.
 * Os dados técnicos ficam como colunas opcionais (desligadas).
 *
 * Larguras (tablet, 820 px): a grade tem ~712 px úteis; tirando a coluna de
 * seleção (36) e a barra de rolagem vertical (~15), sobram ~660 px, e as 6
 * colunas padrão somam 655. A Situação aparece sem rolar a tabela por dentro.
 * Medido no Chromium com DM Sans 14 px (≤ 1023 px). A célula gasta 19 px
 * (padding 0 9px + borda) e o cabeçalho 43 px (+ gap 4 + menu 20; +16 com a
 * seta de ordenação).
 *
 * Prioridade: o PRODUTO vem antes do rótulo inteiro do cabeçalho
 * "Máquina/Veículo" (os Produtos de um tanque se distinguem pela última
 * palavra e no tablet não há hover para o `title`): o Produto tem 130 (até
 * ~111 px de texto). D-PROD-162: a coluna "Quantidade" (número + "L"/"kg")
 * tem 124 — o RÓTULO "Quantidade" inteiro (pede ~123) e até "999,9999 kg"
 * (pede ~102). Quem cede é a Máquina/Veículo, com 97: o RÓTULO dela sai com
 * reticências no tablet (exceção já aceita na UX-02) e a célula mostra o
 * código da frota, que vem primeiro ("TP-02 — Tr…"; tudo no `title`). A Data
 * cabe inteira (a mais larga de 2026, "04/04/2026", pede 101). As larguras
 * são mínimas: no desktop a grade estica as colunas para ocupar a linha.
 */
export const ABASTECIMENTOS_COLUNAS = [
  { id: "data_operacional", get label() { return t("machinery.data", "Data"); }, default: true, sortable: true, width: 101 },
  { id: "bem", get label() { return t("machinery.maquinaVeiculo", "Máquina/Veículo"); }, default: true, sortable: true, width: 97 },
  { id: "produto", get label() { return t("machinery.produto", "Produto"); }, default: true, sortable: true, width: 130 },
  { id: "quantidade", get label() { return t("machinery.quantidade2", "Quantidade"); }, default: true, sortable: true, align: "right", width: 124 },
  { id: "leitura", get label() { return t("machinery.medidor", "Medidor"); }, default: true, sortable: true, align: "right", width: 100 },
  { id: "status", get label() { return t("common.situacao", "Situação"); }, default: true, sortable: true, width: 103 },
  { id: "numero", label: "Nº", default: false, sortable: true, width: 70 },
  { id: "tanque", get label() { return t("machinery.tanque", "Tanque"); }, default: false, sortable: true, width: 140 },
  { id: "custo_total", get label() { return t("machinery.custo", "Custo"); }, default: false, sortable: true, align: "right", width: 120 },
  { id: "tanque_cheio", get label() { return t("machinery.tanqueCheio", "Tanque cheio"); }, default: false, sortable: true, align: "center", width: 100 },
  { id: "referencia_externa", get label() { return t("machinery.referencia", "Referência"); }, default: false, sortable: true, width: 120 },
  // D-PROD-211 (opcionais, desligadas: o padrão do tablet não muda).
  { id: "origem", get label() { return t("machinery.origem", "Origem"); }, default: false, sortable: true, width: 130 },
  { id: "centro_custo", get label() { return t("machinery.centroDeCusto", "Centro de custo"); }, default: false, sortable: true, width: 140 },
  { id: "leitura_anterior", get label() { return t("machinery.leituraAnterior", "Leitura anterior"); }, default: false, sortable: true, align: "right", width: 110 },
  { id: "medidor_delta", get label() { return t("machinery.avancoDoMedidor", "Avanço do medidor"); }, default: false, sortable: true, align: "right", width: 110 },
  { id: "intervalo_confiavel", get label() { return t("machinery.intervaloConfiavel", "Intervalo confiável"); }, default: false, sortable: true, align: "center", width: 110 },
];

/**
 * Cards (celular): a máquina é o título e a Situação vai no subtítulo
 * (`cardsCodeColId="status"`); os campos são Produto, Quantidade e Data. No celular
 * a grade só mostra 3 campos (D-PROD-88), então a Situação não pode depender
 * da lista de campos: sem ela um Cancelado não se distingue de um Confirmado.
 */
export const ABASTECIMENTOS_CAMPOS_CARD = ["produto", "quantidade", "data_operacional", "status"];

const COLUNAS_DECIMAIS = Object.freeze({ quantidade: "quantidade", custo_total: "custo_total", numero: "numero" });
/** L antes de KG (e qualquer outra por último) ao ordenar a Quantidade. @param {unknown} u */
const ordemDaUnidade = (u) => (u === "L" ? 0 : u === "KG" ? 1 : 2);

/** @param {any} item @param {string} colId */
const canonicoDa = (item, colId) => {
  if (colId === "leitura") return ehCanonico(item?.medidor?.leitura) ? item.medidor.leitura : null;
  if (colId === "leitura_anterior" || colId === "medidor_delta") {
    const s = snapshotDoMedidor(item);
    const v = colId === "leitura_anterior" ? s?.anterior : s?.delta;
    return ehCanonico(v) ? v : null;
  }
  const campo = /** @type {Record<string, string>} */ (COLUNAS_DECIMAIS)[colId];
  if (!campo) return null;
  const v = item?.[campo];
  return ehCanonico(v) ? v : null;
};

/**
 * Ordenação de decimal e de dia pelo valor CANÔNICO do servidor ("80.0000",
 * "2027-06-10"), nunca pelo texto formatado. Vazio por último. Demais colunas:
 * regra da grade.
 * @param {any} a @param {any} b @param {string} colId
 * @returns {number|null}
 */
export const compararAbastecimentosParaOrdenar = (a, b, colId) => {
  // D-PROD-691: sem número ainda; na ordem padrão (Nº do maior para o menor) o que espera envio fica no topo.
  if (colId === "numero" && Boolean(a?._aguardando) !== Boolean(b?._aguardando)) return a?._aguardando ? 1 : -1;
  if (colId === "data_operacional") {
    const va = ehDiaValido(a?.data_operacional) ? a.data_operacional : null;
    const vb = ehDiaValido(b?.data_operacional) ? b.data_operacional : null;
    if (va === null || vb === null) return va === vb ? 0 : va === null ? 1 : -1;
    if (va !== vb) return va < vb ? -1 : 1;
    // Mesmo dia: o nº (sequência do servidor) desempata.
    const na = ehCanonico(a?.numero) ? a.numero : null;
    const nb = ehCanonico(b?.numero) ? b.numero : null;
    return na === null || nb === null ? 0 : comparar(na, nb);
  }
  if (!["leitura", "leitura_anterior", "medidor_delta"].includes(colId) && !Object.prototype.hasOwnProperty.call(COLUNAS_DECIMAIS, colId)) return null;
  const va = canonicoDa(a, colId);
  const vb = canonicoDa(b, colId);
  if (va === null || vb === null) return va === vb ? 0 : va === null ? 1 : -1;
  // Quantidade: litros e quilos não se comparam — agrupa pela unidade (L antes de kg) e ordena pelo número dentro dela.
  if (colId === "quantidade" && a?.unidade !== b?.unidade) return ordemDaUnidade(a?.unidade) - ordemDaUnidade(b?.unidade);
  return comparar(va, vb);
};

/** @param {any} item @param {string} id */
export const valorDoCampoAbastecimento = (item, id) => {
  if (id === "numero") return item.numero != null ? String(item.numero) : "";
  if (id === "data_operacional") return item.data_operacional ? formatarDiaAbastecimento(item.data_operacional) : "";
  if (id === "bem") return rotuloDoBem(item.bem);
  if (id === "tanque") return String(item.tanque?.identificador ?? "");
  if (id === "produto") return String(item.produto?.nome ?? "");
  if (id === "quantidade") return item.quantidade ? formatarQuantidade(item.quantidade, item.unidade) : "";
  if (id === "custo_total") return item.custo_total ? formatarCusto(item.custo_total) : "";
  if (id === "leitura") {
    const leitura = item.medidor?.leitura;
    if (!leitura) return "";
    const unidade = UNIDADE_MEDIDOR[String(item.medidor?.tipo ?? "")];
    return `${formatarLeitura(leitura)}${unidade ? ` ${unidade}` : ""}`;
  }
  if (id === "status") return /** @type {Record<string, string>} */ (ROTULO_STATUS_ABASTECIMENTO)[item.status] ?? String(item.status ?? "");
  if (id === "tanque_cheio") return item.tanque_cheio ? t("common.sim", "Sim") : t("common.nao", "Não");
  if (id === "referencia_externa") return String(item.referencia_externa ?? "");
  if (id === "origem") return rotuloDaOrigem(item);
  if (id === "centro_custo") return String(item.centro_custo?.nome ?? "");
  if (id === "leitura_anterior" || id === "medidor_delta" || id === "intervalo_confiavel") {
    const s = item.medidor?.leitura ? snapshotDoMedidor(item) : null;
    if (!s) return "";
    if (id === "intervalo_confiavel") return textoDoIntervaloConfiavel(s);
    const v = id === "leitura_anterior" ? s.anterior : s.delta;
    const unidade = UNIDADE_MEDIDOR[String(item.medidor?.tipo ?? "")];
    return v ? `${formatarLeitura(v)}${unidade ? ` ${unidade}` : ""}` : "";
  }
  return "";
};

/** @param {{ status: string, testId?: string }} props */
export function SeloAbastecimento({ status, testId = undefined }) {
  const cancelado = status === "CANCELADO";
  return (
    <span
      data-testid={testId}
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
        cancelado ? "border-[var(--ds-borda)] bg-[var(--ds-superficie-2)] text-[var(--ds-texto-2)]" : "border-[color-mix(in_srgb,var(--ds-acento)_35%,transparent)] bg-[color-mix(in_srgb,var(--ds-acento)_12%,transparent)] text-[var(--ds-acento-texto)]"
      }`}
    >
      {/** @type {Record<string, string>} */ (ROTULO_STATUS_ABASTECIMENTO)[status] ?? status}
    </span>
  );
}

/** @param {any} item @param {string} colId */
function renderCell(item, colId) {
  if (colId === "numero") return <span className="font-mono" data-testid={`abastecimento-numero-${item.id}`}>{item.numero ?? "–"}</span>;
  if (colId === "bem") return <span data-testid={`abastecimento-bem-${item.id}`}>{rotuloDoBem(item.bem) || "–"}</span>;
  if (colId === "status") return <SeloAbastecimento status={item.status} testId={`abastecimento-situacao-${item.id}`} />;
  return valorDoCampoAbastecimento(item, colId) || "–";
}

/**
 * Lista de abastecimentos (tabela no desktop, cards no celular). Ordem padrão:
 * Nº desc (coluna oculta), a mesma em que o servidor pagina: o Nº é reservado
 * na criação e acompanha `createdAt desc`. Ordenar por Data no padrão poria no
 * topo só a data mais recente das linhas JÁ carregadas (a data pode ser
 * retroativa) e a página seguinte "pularia" para o topo. Ordenar por Data é
 * escolha do operador no cabeçalho (o nº desempata no mesmo dia). D-PROD-875: `mais` são os campos criados no MAK Studio.
 * @param {any} props
 */
export default function TabelaAbastecimentos(props) {
  const mais = props.mais ?? null;
  const grade = useGradeComMaisCampos({ colunas: ABASTECIMENTOS_COLUNAS, valor: valorDoCampoAbastecimento, celula: renderCell, mais });
  // No celular a linha corta cedo: o combustível vem primeiro e os campos criados logo depois dele.
  const linhaDoCelular = useMemo(() => {
    const { naLinha } = grade;
    return naLinha && ((/** @type {any} */ item) => [valorDoCampoAbastecimento(item, "produto"), naLinha(item)].filter(Boolean).join(" · "));
  }, [grade]);
  const camposDoCard = useMemo(() => (linhaDoCelular ? props.cardFields?.filter((/** @type {string} */ id) => id !== "produto") : props.cardFields), [linhaDoCelular, props.cardFields]);
  const compararParaOrdenar = useCallback((/** @type {any} */ a, /** @type {any} */ b, /** @type {string} */ id) => (mais?.temColuna(id) ? mais.comparar(a, b, id) : compararAbastecimentosParaOrdenar(a, b, id)), [mais]);
  return (
    <CadastroBase1Grade
      key={grade.chave}
      rows={props.rows}
      columns={grade.colunas}
      storageKey={ABASTECIMENTOS_STORAGE_KEY}
      droppableId="colunas-abastecimentos"
      getFieldValue={grade.valor}
      compararParaOrdenar={compararParaOrdenar}
      renderCell={grade.celula}
      cardsSubtitle={linhaDoCelular}
      defaultSortKey="numero"
      defaultSortDir="desc"
      emptyText={props.emptyText}
      isLoading={props.isLoading}
      onOpen={props.onEdit}
      showConfigColunas={props.showConfigColunas}
      setShowConfigColunas={props.setShowConfigColunas}
      searchQuery=""
      matchesSearch={props.matchesSearch}
      resetFiltersKey={props.resetFiltersKey}
      onSelectionChange={props.onSelectionChange}
      onFiltersActiveChange={props.onFiltersActiveChange}
      viewMode={props.viewMode}
      cardFields={camposDoCard}
      cardsPerRow={props.cardsPerRow}
      cardsTitleColId="bem"
      cardsCodeColId="status"
      {...BASE1_LISTA_INTEGRADA_VISUAL.grade}
      configureColumnsAnchorRef={props.configureColumnsAnchorRef}
    />
  );
}
