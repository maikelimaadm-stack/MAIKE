import React, { useCallback, useMemo } from "react";
import CadastroBase1Grade from "@/components/cadastro/base1/CadastroBase1Grade";
import { BASE1_LISTA_INTEGRADA_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import { comparar, ehCanonico, somar } from "@/lib/dinheiroDecimal";
import { formatarCustoUnitario, formatarQtd, formatarReais } from "@/lib/estoqueConsultaRegras";
import { t, tn } from "@/lib/i18n";

/** Chave nova a cada mudança do conjunto de colunas (uma preferência antiga não ressuscita coluna que saiu). */
export const SALDO_ESTOQUE_STORAGE_KEY = "colunas_estoque_saldo_v2";

/**
 * Produto × depósito, derivado das camadas disponíveis (D-PROD-255). Quantidade na unidade do
 * produto; Custo = custo médio ponderado das camadas que restam (método oficial do estoque desde a D-PROD-256);
 * Valor = Σ(quantidade da camada × custo da camada).
 */
export const SALDO_ESTOQUE_COLUNAS = [
  { id: "produto", get label() { return t("inventory.produto", "Produto"); }, default: true, sortable: true, width: 240 },
  { id: "deposito", get label() { return t("inventory.deposito", "Depósito"); }, default: true, sortable: true, width: 200 },
  { id: "quantidade", get label() { return t("inventory.quantidade", "Quantidade"); }, default: true, sortable: true, align: "right", width: 130 },
  { id: "custo", get label() { return t("inventory.custo", "Custo"); }, default: true, sortable: true, align: "right", width: 120 },
  { id: "valor", get label() { return t("inventory.valor3", "Valor"); }, default: true, sortable: true, align: "right", width: 130 },
  { id: "codigo", get label() { return t("inventory.codigo", "Código"); }, default: false, sortable: true, width: 100 },
  { id: "camadas", get label() { return t("inventory.camadas", "Camadas"); }, default: false, sortable: true, align: "right", width: 100 },
];

/** Os filtros da faixa são os da tela (depósito, saldo); nada automático por coluna. */
const SEM_FILTROS_AUTOMATICOS = /** @type {string[]} */ ([]);

/** D-PROD-388: o cartão traz as informações do "Cartão 3" aprovado: quantidade, custo médio, valor e depósito. */
export const SALDO_ESTOQUE_CAMPOS_CARD = ["produto", "quantidade", "custo", "valor", "deposito"];

/** @param {any} item @param {string} id */
export const valorDoCampoSaldo = (item, id) => {
  if (id === "produto") return String(item.produto_nome ?? "");
  if (id === "deposito") return String(item.local_estoque_nome ?? "");
  if (id === "quantidade") return formatarQtd(item.quantidade, item.unidade);
  if (id === "custo") return item.custo_medio ? formatarCustoUnitario(item.custo_medio) : "";
  if (id === "valor") return formatarReais(item.valor);
  if (id === "codigo") return String(item.produto_codigo ?? "");
  if (id === "camadas") return item.camadas == null ? "" : String(item.camadas);
  return "";
};

const CAMPO_DECIMAL = Object.freeze({ quantidade: "quantidade", custo: "custo_medio", valor: "valor" });

/**
 * Decimais pelo valor CANÔNICO do servidor, nunca pelo texto formatado; vazio por último. Demais colunas: regra da grade.
 * @param {any} a @param {any} b @param {string} colId @returns {number|null}
 */
export const compararSaldoParaOrdenar = (a, b, colId) => {
  if (colId === "camadas") return Number(a?.camadas ?? 0) - Number(b?.camadas ?? 0);
  const campo = /** @type {Record<string, string>} */ (CAMPO_DECIMAL)[colId];
  if (!campo) return null;
  const va = ehCanonico(a?.[campo]) ? a[campo] : null;
  const vb = ehCanonico(b?.[campo]) ? b[campo] : null;
  if (va === null || vb === null) return va === vb ? 0 : va === null ? 1 : -1;
  // L e kg não se comparam: agrupa pela unidade ao ordenar a quantidade.
  if (colId === "quantidade" && a?.unidade !== b?.unidade) return String(a?.unidade).localeCompare(String(b?.unidade));
  return comparar(va, vb);
};

/** @param {any} item */
export const textoBuscaSaldo = (item) => [item.produto_nome, item.produto_codigo, item.local_estoque_nome].filter(Boolean).join(" ");

const semCategoria = () => t("inventory.semCategoria", "Sem categoria");
/** @param {any} item */
const categoriaDe = (item) => String(item?.categoria || semCategoria());
/** Subcategoria (quando há) na frente do depósito: "Herbicidas · Galpão sede". @param {any} item */
const textoDaSegundaLinha = (item) => [item?.subcategoria, item?.local_estoque_nome].filter(Boolean).join(" · ");

/**
 * D-PROD-394 — ordem dos CARTÕES: a categoria principal primeiro ("Sem categoria" por último), depois a ordenação
 * escolhida; assim cada categoria vira um bloco só, com o título em cima.
 * @param {any} a @param {any} b @param {string} colId @returns {number}
 */
export const compararSaldoEmCartoes = (a, b, colId) => {
  const ca = categoriaDe(a);
  const cb = categoriaDe(b);
  if (ca !== cb) return Number(ca === semCategoria()) - Number(cb === semCategoria()) || ca.localeCompare(cb, "pt-BR");
  const proprio = compararSaldoParaOrdenar(a, b, colId);
  if (proprio !== null) return proprio;
  return valorDoCampoSaldo(a, colId).localeCompare(valorDoCampoSaldo(b, colId), "pt-BR", { numeric: true })
    || String(a?.subcategoria ?? "").localeCompare(String(b?.subcategoria ?? ""), "pt-BR");
};

/** Soma dos valores canônicos das linhas. @param {any[]} linhas */
const valorDe = (linhas) => somar(linhas.map((l) => (ehCanonico(l?.valor) ? l.valor : null)), 4);

/**
 * D-PROD-394 — o título de cada categoria nos cartões (com o subtotal) e, no topo, o valor em estoque. Com mais
 * páginas por carregar, os valores ficam de fora (somar só o que já veio enganaria).
 * @param {any[]} linhas @param {boolean} completo
 * @returns {(item: any, anterior: any) => import('react').ReactNode}
 */
export const separadorDosCartoesSaldo = (linhas, completo) => {
  /** @type {Map<string, any[]>} */
  const grupos = new Map();
  for (const l of linhas) grupos.set(categoriaDe(l), [...(grupos.get(categoriaDe(l)) ?? []), l]);
  return (item, anterior) => {
    const categoria = categoriaDe(item);
    if (anterior && categoriaDe(anterior) === categoria) return null;
    const doGrupo = grupos.get(categoria) ?? [];
    return (
      <div className="flex flex-col gap-2">
        {!anterior && completo ? (
          <div className="mg-card flex items-baseline justify-between gap-3 px-4 py-3" data-testid="saldo-cartoes-total">
            <span className="min-w-0 truncate text-[12.5px] text-[var(--ds-texto-3)]">{tn("inventory.valorEmEstoqueItens", { one: "Valor em estoque · {{count}} item", other: "Valor em estoque · {{count}} itens" }, { count: linhas.length })}</span>
            <b className="shrink-0 whitespace-nowrap text-[15px] font-bold tabular-nums">{formatarReais(valorDe(linhas))}</b>
          </div>
        ) : null}
        <div className="flex items-baseline justify-between gap-3 px-1 pt-2" data-testid="saldo-cartoes-categoria">
          <span className="min-w-0 truncate text-[12.5px] font-semibold text-[var(--ds-texto-3)]">{categoria}</span>
          {completo ? <span className="shrink-0 whitespace-nowrap text-[12.5px] font-semibold tabular-nums text-[var(--ds-texto-3)]">{formatarReais(valorDe(doGrupo))}</span> : null}
        </div>
      </div>
    );
  };
};

/**
 * D-PROD-394 — o corpo do cartão do Saldo, no desenho do "Cartão 1" aprovado e no visual da casa: o produto com a
 * quantidade em verde; o depósito com o valor; e o custo médio. Sem selo, sem rótulos empilhados e sem ações.
 * @param {any} item
 */
export const corpoDoCartaoSaldo = (item) => {
  const linha = "flex items-baseline justify-between gap-3";
  const apagado = "min-w-0 truncate text-[12.5px] text-[var(--ds-texto-3)]";
  const numero = "shrink-0 whitespace-nowrap text-[12.5px] tabular-nums";
  return (
    <div className="flex flex-col gap-1.5" data-testid="saldo-cartao">
      <div className={`${linha} pr-7`}>
        <span className="min-w-0 truncate text-[14px] font-semibold" title={valorDoCampoSaldo(item, "produto")}>{valorDoCampoSaldo(item, "produto") || "–"}</span>
        <span className="shrink-0 whitespace-nowrap text-[14px] font-semibold tabular-nums text-[var(--ds-acento-texto)]" data-testid="saldo-quantidade">{valorDoCampoSaldo(item, "quantidade") || "–"}</span>
      </div>
      <div className={linha}>
        <span className={apagado} title={textoDaSegundaLinha(item)}>{textoDaSegundaLinha(item) || "–"}</span>
        <span className={numero}>{valorDoCampoSaldo(item, "valor") || "–"}</span>
      </div>
      <div className={linha}>
        <span className={apagado}>{t("inventory.custoMedio2", "Custo médio")}</span>
        <span className={numero}>{valorDoCampoSaldo(item, "custo") || "–"}</span>
      </div>
    </div>
  );
};

/**
 * D-PROD-397: nos cartões, tocar duas vezes (ou Enter) NÃO abre nada; a tabela continua abrindo os Movimentos.
 * D-PROD-567: os cartões (o padrão no celular) também levam o ⚡ da linha, com "Ver movimentos" e "Ver lotes e validade":
 * sem ele, no celular não havia caminho para essas telas.
 * @param {any} props
 */
export default function TabelaSaldoEstoque(props) {
  const emCartoes = props.viewMode === "cards";
  const separador = useMemo(() => separadorDosCartoesSaldo(props.rows ?? [], !props.temMais), [props.rows, props.temMais]);
  // D-PROD-388: a quantidade em verde e destaque (como no cartão aprovado); o resto, texto simples.
  const renderCell = useCallback((/** @type {any} */ item, /** @type {string} */ colId) => {
    const texto = valorDoCampoSaldo(item, colId) || "–";
    return colId === "quantidade" ? <span className="font-semibold text-[var(--ds-acento-texto)]" data-testid="saldo-quantidade">{texto}</span> : texto;
  }, []);
  return (
    <CadastroBase1Grade
      rows={props.rows}
      columns={SALDO_ESTOQUE_COLUNAS}
      storageKey={SALDO_ESTOQUE_STORAGE_KEY}
      droppableId="colunas-estoque-saldo"
      getFieldValue={valorDoCampoSaldo}
      compararParaOrdenar={emCartoes ? compararSaldoEmCartoes : compararSaldoParaOrdenar}
      renderCell={renderCell}
      defaultSortKey="produto"
      defaultSortDir="asc"
      emptyText={props.emptyText}
      isLoading={props.isLoading}
      onOpen={emCartoes ? undefined : props.onOpen}
      renderAcoesDaLinha={props.renderAcoesDaLinha}
      cardsBody={corpoDoCartaoSaldo}
      cardsSeparador={emCartoes ? separador : undefined}
      showConfigColunas={props.showConfigColunas}
      setShowConfigColunas={props.setShowConfigColunas}
      searchQuery=""
      matchesSearch={props.matchesSearch}
      resetFiltersKey={props.resetFiltersKey}
      onSelectionChange={props.onSelectionChange}
      onFiltersActiveChange={props.onFiltersActiveChange}
      viewMode={props.viewMode}
      cardFields={props.cardFields}
      cardsPerRow={props.cardsPerRow}
      quickFilterIds={SEM_FILTROS_AUTOMATICOS}
      cardsTitleColId="produto"
      cardsCodeColId="deposito"
      {...BASE1_LISTA_INTEGRADA_VISUAL.grade}
      configureColumnsAnchorRef={props.configureColumnsAnchorRef}
    />
  );
}
