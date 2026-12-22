import React from "react";
import CadastroBase1Grade from "@/components/cadastro/base1/CadastroBase1Grade";
import { CADASTRO_BASE1_CELL_KIND } from "@/components/cadastro/base1/cadastroBase1CellKind";
import { BASE1_LISTA_INTEGRADA_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import { getCadastroAtivoFieldValue } from "@/lib/cadastroAtivoStatus";
import { useCelular } from "@/components/common/MobileSheet";
import { estoqueAbaixoDoMinimo, formatarEstoqueDoProduto, unidadeDeEstoqueDoProduto } from "@/lib/produtoEstoqueExibicao";
import { casasDaEmpresa, comSimbolo, numeroNaTela } from "@/lib/regional/formato";

export const PRODUTOS_COLUNAS = [
  { id: "numero", label: "Nº", default: true, sortable: true, width: 70 },
  { id: "nome", label: "Nome do Produto", default: true, sortable: true, width: 260 },
  { id: "tipo_uso", label: "Tipo de Uso", default: true, sortable: true, width: 130 },
  { id: "codigo", label: "Código Interno", default: true, sortable: true, width: 120 },
  { id: "categoria", label: "Categoria", default: true, sortable: true, width: 140 },
  { id: "marca", label: "Marca", default: true, sortable: true, width: 140 },
  { id: "unidade", label: "Unidade", default: true, sortable: true, width: 80 },
  // D-PROD-567: os preços saíram do cadastro (D-PROD-288) e o servidor não os grava mais: fora da lista por padrão.
  { id: "preco_custo", label: "Preço Custo", default: false, sortable: true, align: "right", width: 110 },
  { id: "preco_venda", label: "Preço Venda", default: false, sortable: true, align: "right", width: 110 },
  { id: "estoque", label: "Estoque Atual", default: true, sortable: true, align: "right", width: 110 },
  { id: "estoque_min", label: "Estoque Mínimo", default: false, sortable: true, align: "right", width: 110 },
  { id: "barras", label: "Cód. Barras", default: false, sortable: true, width: 140 },
  { id: "local", label: "Local Estoque", default: false, sortable: true, width: 140 },
  { id: "tipo_consumo", label: "Tipo Consumo", default: false, sortable: true, width: 120 },
  {
    id: "ativo",
    label: "Ativo",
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
  if (colunaId === "tipo_uso") return item.tipo_uso || "";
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
  if (colunaId === "tipo_uso") return produto.tipo_uso || "–";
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
 * @param {any} item
 */
function ProdutoLinhaCelular(item) {
  const status = statusEstoqueProduto(item);
  const nome = item.nome_produto || "–";
  // D-PROD-567: a unidade de ESTOQUE (D-PROD-371) e sem o preço de custo antigo (saiu do cadastro, D-PROD-288).
  const unidade = unidadeDeEstoqueDoProduto(item);
  const partes = [
    item.categoria,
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
          {status === "zerado" ? <span className="mk-pcard__tag mk-pcard__tag--zerado">Zerado</span> : null}
          {status === "baixo" ? <span className="mk-pcard__tag mk-pcard__tag--baixo">Estoque baixo</span> : null}
          {item.ativo === false ? <span className="mk-pcard__tag">Inativo</span> : null}
        </span>
        {partes.length ? <span className="ds-linha__detalhe">{partes.join(" · ")}</span> : null}
      </span>
      <span className="ds-linha__valor">
        <span className={`ds-linha__numero${status === "ok" ? "" : " is-falta"}`} data-testid="produto-estoque-celular">
          {formatarEstoqueDoProduto(item.estoque_atual)}
          {unidade ? <small>{unidade}</small> : null}
        </span>
        <span className="ds-linha__rotulo">Estoque</span>
      </span>
    </div>
  );
}

export default function TabelaProdutos(props) {
  const celular = useCelular();
  return (
    <CadastroBase1Grade
      rows={props.produtos}
      columns={PRODUTOS_COLUNAS}
      storageKey="colunas_produtos_v2"
      droppableId="colunas-produtos"
      getFieldValue={getProdutoFieldValue}
      renderCell={renderCell}
      defaultSortKey="nome"
      emptyText="Nenhum produto encontrado"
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
      cardsBody={celular ? ProdutoLinhaCelular : undefined}
      cardsCodeColId="numero"
      {...BASE1_LISTA_INTEGRADA_VISUAL.grade}
      configureColumnsAnchorRef={props.configureColumnsAnchorRef}
    />
  );
}
