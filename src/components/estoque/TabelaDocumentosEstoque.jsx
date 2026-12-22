import React, { useCallback, useState } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import "@/styles/estoque-documentos.css";
import CadastroBase1Grade from "@/components/cadastro/base1/CadastroBase1Grade";
import { BASE1_LISTA_INTEGRADA_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import { EtiquetaExcluido } from "@/components/estoque/TabelaMovimentosEstoque";
import { comparar, ehCanonico } from "@/lib/dinheiroDecimal";
import {
  depositoDoMovimento,
  formatarCustoUnitario,
  formatarDia,
  formatarQtd,
  formatarReais,
  quantidadeComDigitada,
  rotuloDoMovimento,
  rotuloSituacao,
} from "@/lib/estoqueConsultaRegras";
import { t } from "@/lib/i18n";

/**
 * D-PROD-418 — Movimentos POR DOCUMENTO: uma linha por entrada, saída, ajuste ou transferência, e a seta ▸ abre a
 * subtabela com os produtos dela logo abaixo, na própria lista. Editar, Duplicar e Excluir agem no documento inteiro
 * (o ⚡ da linha). O movimento lançado por outro módulo (atividade, cocho, financeiro…) é um documento de um produto.
 */
export const DOCUMENTOS_ESTOQUE_STORAGE_KEY = "colunas_estoque_documentos_v1";

export const DOCUMENTOS_ESTOQUE_COLUNAS = [
  { id: "abrir", label: "", default: true, sortable: false, width: 44 },
  { id: "data", get label() { return t("inventory.data", "Data"); }, default: true, sortable: true, width: 101 },
  { id: "numero", label: "Nº", default: true, sortable: true, width: 80 },
  { id: "tipo", get label() { return t("inventory.tipo", "Tipo"); }, default: true, sortable: true, width: 190 },
  { id: "produtos", get label() { return t("inventory.produtos", "Produtos"); }, default: true, sortable: true, width: 240 },
  { id: "deposito", get label() { return t("inventory.deposito", "Depósito"); }, default: true, sortable: true, width: 220 },
  { id: "itens", get label() { return t("inventory.itens2", "Itens"); }, default: true, sortable: true, align: "right", width: 80 },
  { id: "valor_total", get label() { return t("inventory.valor3", "Valor"); }, default: true, sortable: true, align: "right", width: 130 },
  { id: "situacao", get label() { return t("common.situacao", "Situação"); }, default: true, sortable: true, width: 110 },
  { id: "motivo", get label() { return t("inventory.motivo", "Motivo"); }, default: false, sortable: true, width: 200 },
];

export const DOCUMENTOS_ESTOQUE_CAMPOS_CARD = ["produtos", "data", "tipo", "valor_total", "situacao"];

const ROTULO_DOCUMENTO = Object.freeze({ get entrada() { return t("inventory.entrada", "Entrada"); }, get saida() { return t("inventory.saida", "Saída"); }, get ajuste() { return t("inventory.ajusteDeInventario", "Ajuste de inventário"); }, get transferencia() { return t("inventory.transferencia", "Transferência"); } });

/** "Entrada — Compra", "Transferência", ou o rótulo do movimento avulso. @param {any} d */
export const rotuloDoDocumento = (d) => {
  const base = /** @type {Record<string, string>} */ (ROTULO_DOCUMENTO)[d?.tipo_documento];
  if (!base) return rotuloDoMovimento(d);
  const detalhe = d?.tipo_documento === "transferencia" ? "" : rotuloDoMovimento(d);
  if (!detalhe || detalhe === base) return base;
  // "Saída manual" já diz o tipo; "Entrada · Compra" não.
  return detalhe.toLowerCase().startsWith(base.toLowerCase().split(" ")[0]) ? detalhe : `${base} · ${detalhe}`;
};

/** O produto (um só) ou "Ureia e mais 2". @param {any} d */
export const produtosDoDocumento = (d) => {
  const itens = Array.isArray(d?.itens) ? d.itens : [];
  if (!itens.length) return String(d?.produto_nome ?? "");
  const primeiro = String(itens[0]?.produto_nome ?? "");
  return itens.length === 1 ? primeiro : t("inventory.eMaisN", "{{primeiro}} e mais {{n}}", { primeiro, n: itens.length - 1 });
};

/** @param {any} d @param {string} id */
export const valorDoCampoDocumento = (d, id) => {
  if (id === "data") return formatarDia(d.data);
  if (id === "numero") return String(d.numero ?? "");
  if (id === "tipo") return rotuloDoDocumento(d);
  if (id === "produtos") return produtosDoDocumento(d);
  if (id === "deposito") return depositoDoMovimento(d);
  if (id === "itens") return d.itens_quantidade == null ? "" : String(d.itens_quantidade);
  if (id === "valor_total") return d.valor_total ? formatarReais(d.valor_total) : "";
  if (id === "situacao") return rotuloSituacao(d);
  if (id === "motivo") return String(d.motivo ?? "");
  return "";
};

/** Data e número pelo canônico; itens e valor como número. @param {any} a @param {any} b @param {string} colId @returns {number|null} */
export const compararDocumentosParaOrdenar = (a, b, colId) => {
  if (colId === "data") return String(a?.data ?? "").localeCompare(String(b?.data ?? "")) || compararNumero(a, b);
  if (colId === "numero") return compararNumero(a, b);
  if (colId === "itens") return Number(a?.itens_quantidade ?? 0) - Number(b?.itens_quantidade ?? 0);
  if (colId === "valor_total") {
    const va = ehCanonico(a?.valor_total) ? a.valor_total : null;
    const vb = ehCanonico(b?.valor_total) ? b.valor_total : null;
    if (va === null || vb === null) return va === vb ? 0 : va === null ? 1 : -1;
    return comparar(va, vb);
  }
  return null;
};
const compararNumero = (/** @type {any} */ a, /** @type {any} */ b) => {
  const na = ehCanonico(a?.numero) ? a.numero : null;
  const nb = ehCanonico(b?.numero) ? b.numero : null;
  if (na === null || nb === null) return na === nb ? 0 : na === null ? 1 : -1;
  return comparar(na, nb);
};

/** @param {any} d */
export const textoBuscaDocumento = (d) =>
  [d.numero, rotuloDoDocumento(d), depositoDoMovimento(d), d.motivo, ...(Array.isArray(d.itens) ? d.itens.map((/** @type {any} */ i) => i.produto_nome) : [])]
    .filter(Boolean)
    .join(" ");

/**
 * A subtabela dos produtos do documento (debaixo da linha aberta).
 * @param {{ documento: any }} props
 */
export function ProdutosDoDocumento({ documento }) {
  const itens = Array.isArray(documento?.itens) ? documento.itens : [];
  const transferencia = documento?.tipo_documento === "transferencia";
  return (
    <div className="b1-subtabela" data-testid={`documento-produtos-${documento.id}`}>
      <table>
        <thead>
          <tr>
            <th>{t("inventory.produto", "Produto")}</th>
            <th>{transferencia ? t("inventory.origemDestino", "Origem → destino") : t("inventory.deposito", "Depósito")}</th>
            <th className="b1-subtabela__n">{t("inventory.quantidade", "Quantidade")}</th>
            <th className="b1-subtabela__n">{t("inventory.custo", "Custo")}</th>
            <th className="b1-subtabela__n">{t("inventory.valor3", "Valor")}</th>
            <th className="b1-subtabela__n">{t("inventory.saldoDepois", "Saldo depois")}</th>
          </tr>
        </thead>
        <tbody>
          {itens.map((/** @type {any} */ i) => (
            <tr key={i.id} data-testid="documento-produto">
              <td>
                {i.produto_nome ?? "–"}
                {i.produto_codigo ? <span className="b1-subtabela__cod">{i.produto_codigo}</span> : null}
              </td>
              <td>{depositoDoMovimento(i) || "–"}</td>
              <td className="b1-subtabela__n">{quantidadeComDigitada(i) || "–"}</td>
              <td className="b1-subtabela__n">{i.valor_unitario ? formatarCustoUnitario(i.valor_unitario) : "–"}</td>
              <td className="b1-subtabela__n">{i.valor_total ? formatarReais(i.valor_total) : "–"}</td>
              <td className="b1-subtabela__n">{i.saldo_depois ? formatarQtd(i.saldo_depois, i.unidade) : "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * D-PROD-568 — o corpo do cartão do documento (cartões, o padrão no celular): o produto (ou "Ureia e mais 2") com o
 * valor, a linha de apoio (data · tipo · situação) e, com mais de um produto, o toque "Ver os N produtos", que abre os
 * itens numa lista agrupada (fundo cinza, linhas separadas por `--ds-linha`), cada um com a quantidade à direita.
 * Na tabela continua a subtabela debaixo da linha.
 * @param {{ documento: any, aberto: boolean, onAlternar: () => void }} props
 */
export function CartaoDoDocumento({ documento: d, aberto, onAlternar }) {
  const itens = Array.isArray(d?.itens) ? d.itens : [];
  const valor = valorDoCampoDocumento(d, "valor_total");
  const apoio = [valorDoCampoDocumento(d, "data"), valorDoCampoDocumento(d, "tipo")].filter(Boolean).join(" · ");
  const parar = (/** @type {React.SyntheticEvent} */ e) => e.stopPropagation();
  return (
    <div className="flex min-w-0 flex-col gap-1" data-testid={`documento-cartao-${d.id}`}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="ds-linha__nome min-w-0 text-[15px] font-semibold text-[var(--ds-texto)]">{produtosDoDocumento(d) || "–"}</span>
        {valor ? <span className="shrink-0 whitespace-nowrap text-[14px] font-semibold tabular-nums text-[var(--ds-texto)]">{valor}</span> : null}
      </div>
      <div className="flex min-w-0 items-center gap-1.5 text-[13px] text-[var(--ds-texto-2)]">
        <span className="min-w-0 truncate">{apoio || "–"}</span>
        {d?.excluido === true ? <EtiquetaExcluido item={d} /> : null}
      </div>
      {itens.length > 1 ? (
        <button
          type="button"
          className="-ml-1 inline-flex min-h-11 items-center gap-1 self-start px-1 text-[13px] font-semibold text-[var(--ds-acento-texto)]"
          aria-expanded={aberto}
          data-testid={`documento-cartao-abrir-${d.id}`}
          onClick={(e) => {
            e.stopPropagation();
            onAlternar();
          }}
          onDoubleClick={parar}
        >
          {aberto ? <ChevronDown size={16} aria-hidden /> : <ChevronRight size={16} aria-hidden />}
          {aberto ? t("inventory.esconderOsProdutos", "Esconder os produtos") : t("inventory.verOsProdutos", "Ver os {{nItens}} produtos", { nItens: itens.length })}
        </button>
      ) : null}
      {aberto && itens.length > 1 ? (
        <ul className="mt-0.5 divide-y divide-[var(--ds-linha)] rounded-[var(--ds-r-campo)] bg-[var(--ds-bg)] px-3" data-testid={`documento-produtos-${d.id}`} onClick={parar} onDoubleClick={parar}>
          {itens.map((/** @type {any} */ i) => (
            <li key={i.id} className="flex min-h-11 items-center justify-between gap-3 py-1.5" data-testid="documento-produto">
              <span className="min-w-0">
                <span className="block truncate text-[14px] text-[var(--ds-texto)]">{i.produto_nome ?? "–"}</span>
                <span className="block truncate text-[12px] text-[var(--ds-texto-2)]">{depositoDoMovimento(i) || "–"}</span>
              </span>
              <span className="shrink-0 whitespace-nowrap text-right text-[14px] tabular-nums text-[var(--ds-texto)]">{quantidadeComDigitada(i) || "–"}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** @param {any} props */
export default function TabelaDocumentosEstoque(props) {
  const emCartoes = props.viewMode === "cards";
  const [abertos, setAbertos] = useState(() => /** @type {Set<string>} */ (new Set()));
  const alternar = useCallback((/** @type {string} */ id) => {
    setAbertos((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  }, []);
  const renderCell = useCallback(
    (/** @type {any} */ d, /** @type {string} */ colId) => {
      if (colId === "abrir") {
        const aberto = abertos.has(String(d.id));
        const Icone = aberto ? ChevronDown : ChevronRight;
        return (
          <button
            type="button"
            className="b1-abrir-linha"
            aria-expanded={aberto}
            aria-label={(aberto ? t("inventory.fecharOsProdutosDoDocumentoN", "Fechar os produtos do documento nº {{numero}}", { numero: d.numero ?? "" }) : t("inventory.verOsProdutosDoDocumentoN", "Ver os produtos do documento nº {{numero}}", { numero: d.numero ?? "" }))}
            data-testid={`documento-abrir-${d.id}`}
            onClick={(e) => {
              e.stopPropagation();
              alternar(String(d.id));
            }}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            <Icone size={16} aria-hidden />
          </button>
        );
      }
      if (colId === "situacao" && d?.excluido === true) return <EtiquetaExcluido item={d} />;
      return valorDoCampoDocumento(d, colId) || "–";
    },
    [abertos, alternar],
  );
  const renderDetalheDaLinha = useCallback(
    (/** @type {any} */ d) => (abertos.has(String(d.id)) ? <ProdutosDoDocumento documento={d} /> : null),
    [abertos],
  );
  const corpoDoCartao = useCallback(
    (/** @type {any} */ d) => <CartaoDoDocumento documento={d} aberto={abertos.has(String(d.id))} onAlternar={() => alternar(String(d.id))} />,
    [abertos, alternar],
  );
  return (
    <CadastroBase1Grade
      rows={props.rows}
      columns={DOCUMENTOS_ESTOQUE_COLUNAS}
      storageKey={DOCUMENTOS_ESTOQUE_STORAGE_KEY}
      droppableId="colunas-estoque-documentos"
      getFieldValue={valorDoCampoDocumento}
      compararParaOrdenar={compararDocumentosParaOrdenar}
      renderCell={renderCell}
      renderDetalheDaLinha={renderDetalheDaLinha}
      defaultSortKey="data"
      defaultSortDir="desc"
      emptyText={props.emptyText}
      isLoading={props.isLoading}
      onOpen={props.onOpen}
      renderAcoesDaLinha={props.renderAcoesDaLinha}
      cardsBody={emCartoes ? corpoDoCartao : undefined}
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
      quickFilterIds={["situacao"]}
      cardsTitleColId="produtos"
      cardsCodeColId="tipo"
      {...BASE1_LISTA_INTEGRADA_VISUAL.grade}
      configureColumnsAnchorRef={props.configureColumnsAnchorRef}
    />
  );
}
