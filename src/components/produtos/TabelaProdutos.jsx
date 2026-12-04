import React from "react";
import CadastroBase1Grade from "@/components/cadastro/base1/CadastroBase1Grade";
import { CADASTRO_BASE1_CELL_KIND } from "@/components/cadastro/base1/cadastroBase1CellKind";
import { BASE1_LISTA_INTEGRADA_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import { getCadastroAtivoFieldValue } from "@/lib/cadastroAtivoStatus";
import { useCelular } from "@/components/common/MobileSheet";

export const PRODUTOS_COLUNAS = [
  { id: "numero", label: "Nº", default: true, sortable: true, width: 70 },
  { id: "nome", label: "Nome do Produto", default: true, sortable: true, width: 260 },
  { id: "tipo_uso", label: "Tipo de Uso", default: true, sortable: true, width: 130 },
  { id: "codigo", label: "Código Interno", default: true, sortable: true, width: 120 },
  { id: "categoria", label: "Categoria", default: true, sortable: true, width: 140 },
  { id: "marca", label: "Marca", default: true, sortable: true, width: 140 },
  { id: "unidade", label: "Unidade", default: true, sortable: true, width: 80 },
  { id: "preco_custo", label: "Preço Custo", default: true, sortable: true, align: "right", width: 110 },
  { id: "preco_venda", label: "Preço Venda", default: true, sortable: true, align: "right", width: 110 },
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

const formatarNumero = (numero) => {
  if (numero === null || numero === undefined || numero === "") return "0,00";
  return Number(numero).toFixed(2).replace(".", ",").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
};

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
  const estoqueAbaixoMinimo = Number(produto.estoque_atual || 0) <= Number(produto.estoque_minimo || 0);
  if (colunaId === "numero") return <span className="font-mono">{produto.numero_produto || "–"}</span>;
  if (colunaId === "nome")
    return (
      <span className={`uppercase ${produto.ativo === false ? "text-slate-400 line-through" : ""}`}>
        {produto.nome_produto || "–"}
      </span>
    );
  if (colunaId === "tipo_uso") return produto.tipo_uso || "–";
  if (colunaId === "codigo") return produto.codigo_interno || "–";
  if (colunaId === "categoria") return produto.categoria || "–";
  if (colunaId === "marca") return produto.marca || "–";
  if (colunaId === "unidade") return produto.unidade_medida || "–";
  if (colunaId === "preco_custo") return `R$ ${formatarNumero(produto.preco_custo || 0)}`;
  if (colunaId === "preco_venda") return `R$ ${formatarNumero(produto.preco_venda || 0)}`;
  if (colunaId === "estoque")
    return (
      <span className={estoqueAbaixoMinimo ? "text-red-600 font-semibold" : "font-semibold"}>
        {formatarNumero(produto.estoque_atual || 0)}
      </span>
    );
  if (colunaId === "estoque_min") return formatarNumero(produto.estoque_minimo || 0);
  if (colunaId === "barras") return produto.codigo_barras || "–";
  if (colunaId === "local") return produto.local_estoque || "–";
  if (colunaId === "tipo_consumo") return produto.tipo_consumo || "–";
  return "–";
}

const SELO_CORES = ["#3fd95f", "#0ea5e9", "#8b5cf6", "#f97316", "#14b8a6", "#ec4899", "#6366f1", "#64748b"];

function corSeloCategoria(categoria) {
  const txt = String(categoria || "").trim().toUpperCase();
  if (!txt) return SELO_CORES[SELO_CORES.length - 1];
  let hash = 0;
  for (const ch of txt) hash = (hash * 31 + ch.codePointAt(0)) % 9973;
  return SELO_CORES[hash % SELO_CORES.length];
}

function statusEstoqueProduto(item) {
  const atual = Number(item.estoque_atual || 0);
  const min = Number(item.estoque_minimo || 0);
  if (atual <= 0) return "zerado";
  if (min > 0 && atual <= min) return "baixo";
  return "ok";
}

function ProdutoCardCelular(item) {
  const status = statusEstoqueProduto(item);
  const nome = item.nome_produto || "–";
  const unidade = item.unidade_medida || "";
  const selo = nome.replace(/[^\p{L}\p{N} ]/gu, "").trim().slice(0, 3).toUpperCase() || "—";
  const campo = (rotulo, valor) => (
    <span className="mk-pcard__campo">
      <span className="mk-pcard__rot">{rotulo}</span>
      <span className="mk-pcard__val" title={String(valor)}>
        {valor}
      </span>
    </span>
  );
  return (
    <div className="mk-pcard" data-testid="produto-card-celular">
      <div className="mk-pcard__topo">
        <span className="mk-pcard__selo" style={{ backgroundColor: corSeloCategoria(item.categoria) }} aria-hidden="true">
          {selo}
        </span>
        <span className="mk-pcard__meio">
          <span className={`mk-pcard__nome${item.ativo === false ? " is-inativo" : ""}`}>{nome}</span>
          <span className="mk-pcard__sub">
            Nº {item.numero_produto || "–"}
            {status === "zerado" ? <span className="mk-pcard__tag mk-pcard__tag--zerado">Zerado</span> : null}
            {status === "baixo" ? <span className="mk-pcard__tag mk-pcard__tag--baixo">Estoque baixo</span> : null}
            {item.ativo === false ? <span className="mk-pcard__tag">Inativo</span> : null}
          </span>
        </span>
        <span className="mk-pcard__fim">
          <span className="mk-pcard__rot">Estoque</span>
          <span className={`mk-pcard__estoque mk-pcard__estoque--${status}`}>
            {formatarNumero(item.estoque_atual || 0)}
            <small>{unidade}</small>
          </span>
        </span>
      </div>
      <div className="mk-pcard__campos">
        {campo("Categoria", item.categoria || "–")}
        {campo("Marca", item.marca || "–")}
        {campo("Preço Custo", `R$ ${formatarNumero(item.preco_custo || 0)}`)}
        {campo("Tipo de Uso", item.tipo_uso || "–")}
        {campo("Estoque Mínimo", `${formatarNumero(item.estoque_minimo || 0)} ${unidade}`.trim())}
        {campo("Preço Venda", `R$ ${formatarNumero(item.preco_venda || 0)}`)}
      </div>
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
      cardsBody={celular ? ProdutoCardCelular : undefined}
      cardsCodeColId="numero"
      {...BASE1_LISTA_INTEGRADA_VISUAL.grade}
      configureColumnsAnchorRef={props.configureColumnsAnchorRef}
    />
  );
}
