import React, { useCallback, useMemo } from "react";
import CadastroBase1Grade from "@/components/cadastro/base1/CadastroBase1Grade";
import { CADASTRO_BASE1_CELL_KIND } from "@/components/cadastro/base1/cadastroBase1CellKind";
import { BASE1_LISTA_INTEGRADA_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import { getCadastroAtivoFieldValue } from "@/lib/cadastroAtivoStatus";
import { useCelular } from "@/components/common/MobileSheet";
import { comMaisColunas, comMaisValores } from "@/hooks/useMaisCampos";
import { estoqueAbaixoDoMinimo, formatarEstoqueDoProduto, unidadeDeEstoqueDoProduto } from "@/lib/produtoEstoqueExibicao";
import { casasDaEmpresa, comSimbolo, numeroNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";
import { mostrarGravado } from "@/lib/i18n/gravados";

export const PRODUTOS_COLUNAS = [
  { id: "numero", label: "Nº", default: true, sortable: true, width: 70 },
  { id: "nome", get label() { return t("inventory.nomeDoProduto", "Nome do Produto"); }, default: true, sortable: true, width: 260 },
  { id: "tipo_uso", get label() { return t("inventory.tipoDeUso2", "Tipo de Uso"); }, default: true, sortable: true, width: 130 },
  { id: "codigo", get label() { return t("inventory.codigoInterno", "Código Interno"); }, default: true, sortable: true, width: 120 },
  { id: "categoria", get label() { return t("common.categoria", "Categoria"); }, default: true, sortable: true, width: 140 },
  { id: "marca", get label() { return t("inventory.marca", "Marca"); }, default: true, sortable: true, width: 140 },
  { id: "unidade", get label() { return t("common.unidade", "Unidade"); }, default: true, sortable: true, width: 80 },
  // D-PROD-567: os preços saíram do cadastro (D-PROD-288) e o servidor não os grava mais: fora da lista por padrão.
  { id: "preco_custo", get label() { return t("inventory.precoCusto", "Preço Custo"); }, default: false, sortable: true, align: "right", width: 110 },
  { id: "preco_venda", get label() { return t("inventory.precoVenda", "Preço Venda"); }, default: false, sortable: true, align: "right", width: 110 },
  { id: "estoque", get label() { return t("inventory.estoqueAtual2", "Estoque Atual"); }, default: true, sortable: true, align: "right", width: 110 },
  { id: "estoque_min", get label() { return t("inventory.estoqueMinimo", "Estoque Mínimo"); }, default: false, sortable: true, align: "right", width: 110 },
  { id: "barras", get label() { return t("inventory.codBarras", "Cód. Barras"); }, default: false, sortable: true, width: 140 },
  { id: "local", get label() { return t("inventory.localEstoque", "Local Estoque"); }, default: false, sortable: true, width: 140 },
  { id: "tipo_consumo", get label() { return t("inventory.tipoConsumo", "Tipo Consumo"); }, default: false, sortable: true, width: 120 },
  {
    id: "ativo",
    get label() { return t("common.ativo", "Ativo"); },
    default: true,
    sortable: true,
    align: "center",
    width: 80,
    cellKind: CADASTRO_BASE1_CELL_KIND.ATIVO_BADGE,
  },
];

const formatarNumero = (numero, casas = 2) => numeroNaTela(Number(Number(numero || 0).toFixed(casas)), { minimumFractionDigits: casas, maximumFractionDigits: casas });
const formatarPreco = (preco) => comSimbolo(formatarNumero(preco, casasDaEmpresa()));

export function getProdutoFieldValue(item, colunaId) {
  if (colunaId === "numero") return item.numero_produto || "";
  if (colunaId === "nome") return item.nome_produto || "";
  if (colunaId === "tipo_uso") return mostrarGravado(item.tipo_uso) || "";
  if (colunaId === "codigo") return item.codigo_interno || "";
  if (colunaId === "categoria") return item.categoria || "";
  if (colunaId === "marca") return item.marca || "";
  if (colunaId === "unidade") return item.unidade_medida || "";
  if (colunaId === "preco_custo") return String(item.preco_custo || 0);
  if (colunaId === "preco_venda") return String(item.preco_venda || 0);
  if (colunaId === "estoque") return String(item.estoque_atual || 0);
  if (colunaId === "estoque_min") return String(item.estoque_minimo || 0);
  if (colunaId === "barras") return item.codigo_barras || "";
  if (colunaId === "local") return item.local_estoque || "";
  if (colunaId === "tipo_consumo") return item.tipo_consumo || "";
  if (colunaId === "ativo") return getCadastroAtivoFieldValue(item, "ativo");
  return "";
}

function renderCell(produto, colunaId) {
  // D-PROD-567: vermelho só com mínimo cadastrado e saldo abaixo dele (mínimo 0 e saldo 0 não é alerta).
  const estoqueAbaixoMinimo = estoqueAbaixoDoMinimo(produto);
  if (colunaId === "numero") return <span className="font-mono">{produto.numero_produto || "–"}</span>;
  if (colunaId === "nome")
    return (
      <span className={`uppercase ${produto.ativo === false ? "text-[var(--ds-texto-3)] line-through" : ""}`}>
        {produto.nome_produto || "–"}
      </span>
    );
  if (colunaId === "tipo_uso") return mostrarGravado(produto.tipo_uso) || "–";
  if (colunaId === "codigo") return produto.codigo_interno || "–";
  if (colunaId === "categoria") return produto.categoria || "–";
  if (colunaId === "marca") return produto.marca || "–";
  if (colunaId === "unidade") return produto.unidade_medida || "–";
  if (colunaId === "preco_custo") return formatarPreco(produto.preco_custo);
  if (colunaId === "preco_venda") return formatarPreco(produto.preco_venda);
  if (colunaId === "estoque")
    return (
      <span className={estoqueAbaixoMinimo ? "text-red-600 font-semibold" : "font-semibold"}>
        {formatarEstoqueDoProduto(produto.estoque_atual)}
      </span>
    );
  if (colunaId === "estoque_min") return formatarEstoqueDoProduto(produto.estoque_minimo);
  if (colunaId === "barras") return produto.codigo_barras || "–";
  if (colunaId === "local") return produto.local_estoque || "–";
  if (colunaId === "tipo_consumo") return produto.tipo_consumo || "–";
  return "–";
}

function statusEstoqueProduto(item) {
  const atual = Number(item.estoque_atual || 0);
  if (atual <= 0) return "zerado";
  if (estoqueAbaixoDoMinimo(item)) return "baixo";
  return "ok";
}

/**
 * D-PROD-497 — o produto na lista do celular, em linha (o mesmo modelo das outras listas): o nome com a situação do
 * estoque (Zerado, Estoque baixo, Inativo), o detalhe embaixo e o estoque à direita, em vermelho quando falta.
 * @param {any} item @param {string[]} [doStudio] o que os campos criados no MAK Studio dizem, logo depois da categoria: no fim, a linha corta antes deles (D-PROD-749)
 */
function ProdutoLinhaCelular(item, doStudio = []) {
  const status = statusEstoqueProduto(item);
  const nome = item.nome_produto || "–";
  // D-PROD-567: a unidade de ESTOQUE (D-PROD-371) e sem o preço de custo antigo (saiu do cadastro, D-PROD-288).
  const unidade = unidadeDeEstoqueDoProduto(item);
  const partes = [
    item.categoria,
    ...doStudio,
    item.marca,
    item.tipo_uso,
    item.numero_produto ? `Nº\u00A0${item.numero_produto}` : "",
  ]
    .map((parte) => String(parte ?? "").trim())
    .filter(Boolean);
  return (
    <div className="mk-pcard ds-linha__conteudo" data-testid="produto-card-celular">
      <span className="ds-linha__texto">
        <span className="ds-linha__titulo">
          <span className={`ds-linha__nome${item.ativo === false ? " is-inativo" : ""}`}>{nome}</span>
          {status === "zerado" ? <span className="mk-pcard__tag mk-pcard__tag--zerado">{t("inventory.zerado", "Zerado")}</span> : null}
          {status === "baixo" ? <span className="mk-pcard__tag mk-pcard__tag--baixo">{t("inventory.estoqueBaixo", "Estoque baixo")}</span> : null}
          {item.ativo === false ? <span className="mk-pcard__tag">{t("common.inativo", "Inativo")}</span> : null}
        </span>
        {partes.length ? <span className="ds-linha__detalhe">{partes.join(" · ")}</span> : null}
      </span>
      <span className="ds-linha__valor">
        <span className={`ds-linha__numero${status === "ok" ? "" : " is-falta"}`} data-testid="produto-estoque-celular">
          {formatarEstoqueDoProduto(item.estoque_atual)}
          {unidade ? <small>{unidade}</small> : null}
        </span>
        <span className="ds-linha__rotulo">{t("common.estoque", "Estoque")}</span>
      </span>
    </div>
  );
}

export default function TabelaProdutos(props) {
  const celular = useCelular();
  const mais = props.mais ?? null;
  const colunas = useMemo(() => comMaisColunas(PRODUTOS_COLUNAS, mais), [mais]);
  const valor = useMemo(() => comMaisValores(getProdutoFieldValue, mais), [mais]);
  const celula = useCallback((/** @type {any} */ item, /** @type {string} */ id) => (mais?.temColuna(id) ? mais.celula(item, id) || "–" : renderCell(item, id)), [mais]);
  const linhaCelular = useCallback((/** @type {any} */ item) => ProdutoLinhaCelular(item, mais?.naLinha(item)), [mais]);
  return (
    <CadastroBase1Grade
      rows={props.produtos}
      key={mais ? `v${mais.extensao.versao}` : ""}
      columns={colunas}
      storageKey="colunas_produtos_v2"
      droppableId="colunas-produtos"
      getFieldValue={valor}
      renderCell={celula}
      compararParaOrdenar={mais?.comparar}
      defaultSortKey="nome"
      emptyText={t("inventory.nenhumProdutoEncontrado", "Nenhum produto encontrado")}
      isLoading={props.isLoading}
      onOpen={props.onEdit}
      showConfigColunas={props.showConfigColunas}
      setShowConfigColunas={props.setShowConfigColunas}
      searchQuery={props.searchQuery}
      matchesSearch={props.matchesSearch}
      resetFiltersKey={props.resetFiltersKey}
      onSelectionChange={props.onSelectionChange}
      onFiltersActiveChange={props.onFiltersActiveChange}
      viewMode={props.viewMode}
      cardFields={props.cardFields}
      cardsPerRow={props.cardsPerRow}
      cardsTitleColId="nome"
      cardsBody={celular ? linhaCelular : undefined}
      cardsCodeColId="numero"
      {...BASE1_LISTA_INTEGRADA_VISUAL.grade}
      configureColumnsAnchorRef={props.configureColumnsAnchorRef}
    />
  );
}
