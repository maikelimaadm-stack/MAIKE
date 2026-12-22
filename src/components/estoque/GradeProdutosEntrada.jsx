import React, { useEffect, useRef } from "react";
import { ChevronRight } from "lucide-react";
import { iconeDaAcao } from "@/lib/icones/iconesDoSistema";
import { t, tn } from "@/lib/i18n";

const IconeNovo = iconeDaAcao("novo");
const IconeDuplicar = iconeDaAcao("duplicar");
const IconeExcluir = iconeDaAcao("excluir");

/**
 * D-PROD-583 — a tabela de produtos da ENTRADA do Estoque no desenho da grade de itens do app de referência do
 * proprietário: no computador, uma barra de botões redondos (Adicionar, Duplicar, Remover a linha marcada), uma grade
 * compacta em que as linhas mostram só o texto e SÓ a linha marcada vira campos, as linhas com falta em vermelho com a
 * lista "Item N: ..." embaixo, e o rodapé "Itens (N)" com o total da entrada. No celular (iPhone e Android), uma lista
 * agrupada: cada produto é uma linha (nome, quantidade e local, total) e a linha tocada abre os campos logo abaixo, com
 * Duplicar e Remover; "Adicionar produto" fecha a lista.
 * Os campos são os mesmos componentes do formulário (D-PROD-285): regra, conta e envio não mudaram.
 *
 * @param {{
 *   prefixo: string,
 *   linhas: any[],
 *   colunas: Array<{ id: string, titulo: string, numero?: boolean, largura?: number }>,
 *   celula: (linha: any, indice: number, colunaId: string) => React.ReactNode,
 *   texto: (linha: any, indice: number, colunaId: string) => string,
 *   selecionada: number,
 *   onSelecionar: (indice: number) => void,
 *   onAdicionar: () => void,
 *   onDuplicar: (indice: number) => void,
 *   onRemover: (indice: number) => void,
 *   podeAdicionar: boolean,
 *   errosDaLinha: (indice: number) => string[],
 *   total: string,
 *   rotuloTotal: string,
 *   celular: boolean,
 *   detalhe?: ((linha: any, indice: number) => React.ReactNode) | null,
 * }} props
 *   `detalhe` (D-PROD-721): o detalhe da linha marcada (desconto, acréscimo, custo final), embaixo da tabela no
 *   computador e depois dos campos da linha aberta no celular.
 */
export default function GradeProdutosEntrada({
  prefixo,
  linhas,
  colunas,
  celula,
  texto,
  selecionada,
  onSelecionar,
  onAdicionar,
  onDuplicar,
  onRemover,
  podeAdicionar,
  errosDaLinha,
  total,
  rotuloTotal,
  celular,
  detalhe = null,
}) {
  const podeRemover = linhas.length > 1;
  const focoRef = useRef(/** @type {string|null} */ (null));
  const tabelaRef = useRef(/** @type {HTMLTableElement|null} */ (null));

  // Ao marcar uma linha pelo clique numa célula, o foco vai para o campo daquela célula (como na grade de referência).
  useEffect(() => {
    const coluna = focoRef.current;
    focoRef.current = null;
    if (!coluna || !tabelaRef.current) return;
    const alvo = tabelaRef.current.querySelector(`tr[data-linha="${selecionada}"] td[data-coluna="${coluna}"]`);
    const campo = alvo?.querySelector("input:not([readonly]), button, select, textarea");
    if (campo instanceof HTMLElement) campo.focus();
  }, [selecionada]);

  const falta = linhas.map((_, i) => errosDaLinha(i)).map((msgs, i) => ({ i, msgs })).filter((x) => x.msgs.length > 0);
  const listaDeFaltas = falta.length ? (
    <ul className="col-span-12 b1-grade__erros" data-testid={`${prefixo}-grade-erros`}>
      {falta.map(({ i, msgs }) => (
        <li key={i}>
          <button type="button" onClick={() => onSelecionar(i)}>
            {tn("inventory.item", "Item {{i}}: {{msgs}}", { i: i + 1, msgs: msgs.join("; ") })}
          </button>
        </li>
      ))}
    </ul>
  ) : null;

  if (celular) {
    return (
      <div className="col-span-12 min-w-0 b1-grade-lista">
        <ul className="b1-grade-lista__grupo" data-testid={`${prefixo}-tabela`}>
          {linhas.map((linha, i) => {
            const aberta = i === selecionada;
            const nome = texto(linha, i, "produto") || `Produto ${i + 1}`;
            const qtd = texto(linha, i, "quantidade");
            const un = texto(linha, i, "unidade");
            const local = texto(linha, i, "deposito");
            const sub = [qtd ? `${qtd} ${un}`.trim() : "", local].filter(Boolean).join(" · ");
            const erro = errosDaLinha(i).length > 0;
            return (
              <li key={linha.chave ?? i} className={`b1-grade-lista__item${aberta ? " is-aberta" : ""}${erro ? " tem-erro" : ""}`} data-testid={`${prefixo}-linha-${i}`}>
                <button type="button" className="b1-grade-lista__linha" aria-expanded={aberta} onClick={() => onSelecionar(i)} data-testid={`${prefixo}-linha-${i}-abrir`}>
                  <span className="b1-grade-lista__textos">
                    <span className="b1-grade-lista__titulo">{nome}</span>
                    {sub ? <span className="b1-grade-lista__sub">{sub}</span> : null}
                  </span>
                  <span className="b1-grade-lista__valor">{texto(linha, i, "total")}</span>
                  <ChevronRight className="b1-grade-lista__seta" size={16} aria-hidden />
                </button>
                {aberta ? (
                  <div className="b1-grade-lista__campos">
                    <div className="grid min-w-0 grid-cols-12 gap-x-3 gap-y-2">
                      {colunas.map((c) => (
                        <React.Fragment key={c.id}>{c.id === "codigo" ? null : celula(linha, i, c.id)}</React.Fragment>
                      ))}
                      {detalhe ? detalhe(linha, i) : null}
                    </div>
                    <div className="b1-grade-lista__acoes">
                      <button type="button" disabled={!podeAdicionar} onClick={() => onDuplicar(i)} data-testid={`${prefixo}-linha-${i}-duplicar`}>
                        <IconeDuplicar size={16} aria-hidden /> {t("common.duplicar", "Duplicar")}
                      </button>
                      {podeRemover ? (
                        <button type="button" className="is-perigo" onClick={() => onRemover(i)} aria-label={t("inventory.removerOProduto", "Remover o produto {{i}}", { i: i + 1 })} data-testid={`${prefixo}-linha-${i}-remover`}>
                          <IconeExcluir size={16} aria-hidden /> {t("common.remover", "Remover")}
                        </button>
                      ) : null}
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
          <li className="b1-grade-lista__item">
            <button type="button" className="b1-grade-lista__linha b1-grade-lista__adicionar" disabled={!podeAdicionar} onClick={onAdicionar} data-testid={`${prefixo}-adicionar-produto`}>
              <IconeNovo size={16} aria-hidden /> {t("inventory.adicionarProduto", "Adicionar produto")}
            </button>
          </li>
        </ul>
        {listaDeFaltas}
        <div className="b1-grade-lista__total" data-testid={`${prefixo}-tabela-total`}>
          <span>{tn("inventory.itens", "Itens ({{nLinhas}})", { nLinhas: linhas.length })}</span>
          <span>
            {rotuloTotal} <b data-testid={`${prefixo}-valor-total`}>{total}</b>
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="col-span-12 min-w-0 b1-grade">
      <div className="b1-grade__barra" role="toolbar" aria-label={t("inventory.produtos", "Produtos")}>
        <button type="button" className="b1-grade__btn" disabled={!podeAdicionar} onClick={onAdicionar} aria-label={t("inventory.adicionarProduto", "Adicionar produto")} title={t("inventory.adicionarProduto", "Adicionar produto")} data-testid={`${prefixo}-adicionar-produto`}>
          <IconeNovo size={14} aria-hidden />
        </button>
        <button type="button" className="b1-grade__btn" disabled={!podeAdicionar} onClick={() => onDuplicar(selecionada)} aria-label={t("inventory.duplicarOProdutoMarcado", "Duplicar o produto marcado")} title={t("common.duplicar", "Duplicar")} data-testid={`${prefixo}-duplicar-produto`}>
          <IconeDuplicar size={14} aria-hidden />
        </button>
        <button type="button" className="b1-grade__btn" disabled={!podeRemover} onClick={() => onRemover(selecionada)} aria-label={t("inventory.removerOProdutoMarcado", "Remover o produto marcado")} title={t("common.remover", "Remover")} data-testid={`${prefixo}-remover-produto`}>
          <IconeExcluir size={14} aria-hidden />
        </button>
      </div>
      <div className="b1-grade__rolagem">
        <table className="b1-grade__tabela" data-testid={`${prefixo}-tabela`} ref={tabelaRef}>
          <thead>
            <tr>
              {colunas.map((c) => (
                <th key={c.id} scope="col" className={c.numero ? "is-numero" : undefined} style={c.largura ? { minWidth: c.largura } : undefined}>
                  {c.titulo}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {linhas.map((linha, i) => {
              const marcada = i === selecionada;
              const erro = errosDaLinha(i).length > 0;
              return (
                <tr
                  key={linha.chave ?? i}
                  data-linha={i}
                  className={[marcada ? "is-marcada" : "", erro ? "tem-erro" : ""].filter(Boolean).join(" ") || undefined}
                  aria-selected={marcada}
                  tabIndex={marcada ? undefined : 0}
                  onKeyDown={
                    marcada
                      ? undefined
                      : (ev) => {
                          if (ev.key !== "Enter" && ev.key !== " ") return;
                          ev.preventDefault();
                          focoRef.current = colunas[0]?.id ?? null;
                          onSelecionar(i);
                        }
                  }
                  onClick={
                    marcada
                      ? undefined
                      : (ev) => {
                          const td = /** @type {HTMLElement} */ (ev.target).closest?.("td");
                          focoRef.current = td?.getAttribute("data-coluna") ?? null;
                          onSelecionar(i);
                        }
                  }
                  data-testid={`${prefixo}-linha-${i}`}
                >
                  {colunas.map((c) => (
                    <td key={c.id} data-coluna={c.id} className={c.numero ? "is-numero" : undefined}>
                      {marcada ? <div className="b1-grade__entrada">{celula(linha, i, c.id)}</div> : <span className="b1-grade__texto">{texto(linha, i, c.id)}</span>}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {detalhe && linhas[selecionada] ? (
        <div className="b1-grade__detalhe mg-b1-form-grid grid grid-cols-12 gap-x-3 gap-y-2" role="group" aria-label={t("inventory.valoresDoItem", "Valores do item {{selecionada}}", { selecionada: selecionada + 1 })} data-testid={`${prefixo}-detalhe-marcada`}>
          <React.Fragment key={linhas[selecionada].chave ?? selecionada}>{detalhe(linhas[selecionada], selecionada)}</React.Fragment>
        </div>
      ) : null}
      {listaDeFaltas}
      <div className="b1-grade__rodape" data-testid={`${prefixo}-tabela-total`}>
        <span>{tn("inventory.itens", "Itens ({{nLinhas}})", { nLinhas: linhas.length })}</span>
        <span>
          {rotuloTotal} <b data-testid={`${prefixo}-valor-total`}>{total}</b>
        </span>
      </div>
    </div>
  );
}
