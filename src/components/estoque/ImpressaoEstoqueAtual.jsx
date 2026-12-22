import React, { useEffect } from "react";
import { createPortal } from "react-dom";
import {
  cabecalhoDaEmpresa,
  formatarData,
  formatarDataHora,
  formatarPercentual,
  formatarReais,
  formatarSaldo,
  formatarValor,
  textoCategorias,
  textoDosFiltros,
  textoProdutos,
} from "@/lib/estoqueRelatorioRegras";
import "@/styles/estoque-relatorio.css";
import { podeImprimirEExportar } from "@/lib/nativo/imprimirEExportar";
import { simboloDaEmpresa } from "@/lib/regional/formato";
import { t, tn } from "@/lib/i18n";

/** As colunas da folha, as mesmas em todas as categorias (por isso alinham). */
const Colunas = () => (
  <colgroup>
    <col className="er-w-sub" />
    <col className="er-w-cod" />
    <col className="er-w-pro" />
    <col className="er-w-un" />
    <col className="er-w-sal" />
    <col className="er-w-cus" />
    <col className="er-w-val" />
  </colgroup>
);

/**
 * D-PROD-388 — a folha "Estoque atual" aprovada pelo proprietário (o "Relatório C"): cabeçalho da empresa (logo, NOME,
 * fazenda e endereço; a emissão à direita; o nome do relatório embaixo do logo), cada CATEGORIA PRINCIPAL como uma
 * seção com o subtotal, a SUBCATEGORIA na frente do produto, o quadro "Resumo por categoria" e o total geral.
 * @param {{ r: any }} props o relatório do servidor
 */
export function FolhaEstoqueAtual({ r }) {
  const cab = cabecalhoDaEmpresa(r.empresa);
  const logo = typeof r.empresa?.logotipo_url === "string" && r.empresa.logotipo_url ? r.empresa.logotipo_url : null;
  const total = r.total ?? {};
  const filtros = textoDosFiltros(r.filtros);
  return (
    <article className="er-folha" id="relatorio-estoque-folha" data-testid="relatorio-folha">
      <header className="er-topo">
        <div className="er-logo">{logo ? <img src={logo} alt={t("inventory.logo", "Logo {{titulo}}", { titulo: cab.titulo })} data-testid="relatorio-logo" /> : null}</div>
        <div className="er-empresa">
          <b data-testid="relatorio-empresa">{cab.titulo}</b>
          {cab.fazenda ? <span data-testid="relatorio-fazenda">{cab.fazenda}</span> : null}
          {cab.endereco ? <span data-testid="relatorio-endereco">{cab.endereco}</span> : null}
        </div>
        <div className="er-emissao">
          {t("inventory.posicaoEm", "Posição em")} <b>{formatarData(r.gerado_em)}</b>
          <br />
          {tn("inventory.emitidoEm", "Emitido em {{gerado_em}}", { gerado_em: formatarDataHora(r.gerado_em) })}
        </div>
        <h2 className="er-titulo">{t("inventory.estoqueAtual", "Estoque atual")}</h2>
        {filtros ? <p className="er-filtros" data-testid="relatorio-filtros">{filtros}</p> : null}
      </header>

      {r.categorias.length === 0 ? (
        <p className="er-vazio" data-testid="relatorio-vazio">{t("inventory.nenhumProdutoComEstesFiltros", "Nenhum produto com estes filtros.")}</p>
      ) : (
        r.categorias.map((/** @type {any} */ g) => (
          <section className="er-sec" key={g.categoria} data-testid="relatorio-categoria">
            <div className="er-sech">
              <h3>
                {g.categoria}
                <small>{textoProdutos(Number(g.produtos) || g.itens.length)}</small>
              </h3>
              <div className="er-sub" data-testid="relatorio-subtotal">{formatarReais(g.valor)}</div>
            </div>
            <table>
              <Colunas />
              <thead>
                <tr>
                  <th>{t("inventory.subcategoria", "Subcategoria")}</th>
                  <th>{t("inventory.cod", "Cód.")}</th>
                  <th>{t("inventory.produto", "Produto")}</th>
                  <th className="er-c">{t("inventory.un", "Un.")}</th>
                  <th className="er-n">{t("inventory.saldo", "Saldo")}</th>
                  <th className="er-n">{tn("inventory.custoMedio", "Custo médio ({{valor}})", { valor: simboloDaEmpresa() })}</th>
                  <th className="er-n">{tn("inventory.valor2", "Valor ({{valor}})", { valor: simboloDaEmpresa() })}</th>
                </tr>
              </thead>
              <tbody>
                {g.itens.map((/** @type {any} */ i) => (
                  <tr key={i.produto_id} data-testid="relatorio-linha">
                    <td className="er-m">{i.subcategoria ?? ""}</td>
                    <td className="er-cod">{i.codigo ?? ""}</td>
                    <td>{i.nome}</td>
                    <td className="er-c">{i.unidade}</td>
                    <td className="er-n">{formatarSaldo(i.saldo)}</td>
                    <td className="er-n">{i.custo_medio == null ? "" : formatarValor(i.custo_medio)}</td>
                    <td className="er-n">{formatarValor(i.valor)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))
      )}

      {r.categorias.length > 0 ? (
        <section className="er-res" data-testid="relatorio-resumo">
          <h4>{t("inventory.resumoPorCategoria", "Resumo por categoria")}</h4>
          <table>
            <colgroup>
              <col style={{ width: "46%" }} />
              <col style={{ width: "16%" }} />
              <col style={{ width: "20%" }} />
              <col style={{ width: "18%" }} />
            </colgroup>
            <thead>
              <tr>
                <th>{t("common.categoria", "Categoria")}</th>
                <th className="er-n">{t("inventory.produtos", "Produtos")}</th>
                <th className="er-n">{tn("inventory.valor2", "Valor ({{valor}})", { valor: simboloDaEmpresa() })}</th>
                <th className="er-n">{t("inventory.doTotal", "% do total")}</th>
              </tr>
            </thead>
            <tbody>
              {r.categorias.map((/** @type {any} */ g) => (
                <tr key={g.categoria} data-testid="relatorio-resumo-linha">
                  <td>{g.categoria}</td>
                  <td className="er-n">{Number(g.produtos) || g.itens.length}</td>
                  <td className="er-n">{formatarValor(g.valor)}</td>
                  <td className="er-n">{formatarPercentual(g.valor, total.valor)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}

      <div className="er-total" data-testid="relatorio-total">
        <span>
          {t("inventory.totalGeral", "Total geral")}
          <small>
            {textoCategorias(Number(total.categorias) || 0)} · {textoProdutos(Number(total.produtos) || 0)}
          </small>
        </span>
        <b>{formatarReais(total.valor)}</b>
      </div>
      <footer className="er-rod">
        <span>{t("inventory.maikeEstoque", "MAIKE · Estoque")}</span>
        <span>{tn("inventory.impressoEm", "Impresso em {{valor}}", { valor: formatarDataHora(new Date().toISOString()) })}</span>
      </footer>
    </article>
  );
}

/**
 * D-PROD-388 — imprime a folha: monta-a direto no `body` (fora da tela: só existe no papel), abre a impressão do
 * navegador e avisa quando ela fecha (`onFim`), para a tela desmontar a folha. Na impressão, só a folha aparece.
 * @param {{ relatorio: any, onFim: () => void }} props
 */
export default function ImpressaoEstoqueAtual({ relatorio, onFim }) {
  useEffect(() => {
    // D-PROD-567: o app do aparelho não imprime; a folha não fica montada à espera.
    if (!podeImprimirEExportar()) {
      onFim();
      return undefined;
    }
    const fim = () => onFim();
    // A classe (e não um seletor :has, que recalcula a página inteira) esconde o resto da tela no papel.
    const alvos = [document.documentElement, document.body];
    for (const el of alvos) el.classList.add("er-imprimindo");
    window.addEventListener("afterprint", fim);
    const t = window.setTimeout(() => window.print(), 80);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("afterprint", fim);
      for (const el of alvos) el.classList.remove("er-imprimindo");
    };
  }, [onFim]);
  return createPortal(
    <div className="er-print-root" data-testid="estoque-impressao">
      <FolhaEstoqueAtual r={relatorio} />
    </div>,
    document.body,
  );
}
