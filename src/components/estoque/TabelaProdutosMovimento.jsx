import React from "react";
import { X } from "lucide-react";
import { B1LinhaValor } from "@/components/cadastro/base1/B1Linhas";
import { B1TituloInterno } from "@/components/cadastro/base1/B1Linha";
import { t } from "@/lib/i18n";

/**
 * D-PROD-285 — a lista de produtos do "Novo movimento" do Estoque no MESMO desenho da tabela "Áreas" do cadastro de
 * atividades (`SeletorAreasDaAtividade`, D-PROD-249): no computador, uma tabela `b1-tipo-tabela` (cabeçalho, uma linha
 * por produto com os campos editáveis nas células, números à direita, o ✕ de tirar no fim e a linha de total no
 * rodapé); no celular vale o modelo de linhas do motor: cada produto é um título interno do cartão ("Produto 1", com
 * "Tirar" à direita) seguido das linhas dos campos, e o total é uma linha só de leitura.
 * Os campos são os mesmos componentes do formulário (o rótulo de cada um continua no DOM para leitor de tela e testes;
 * na tabela ele some da vista porque o cabeçalho da coluna já diz o que é).
 *
 * @param {{
 *   prefixo: string,
 *   linhas: any[],
 *   colunas: Array<{ id: string, titulo: string, numero?: boolean, largura?: number }>,
 *   celula: (linha: any, indice: number, colunaId: string) => React.ReactNode,
 *   detalhe?: (linha: any, indice: number) => React.ReactNode,
 *   podeRemover: boolean,
 *   onRemover: (indice: number) => void,
 *   total?: { rotulo: string, porColuna?: Record<string, React.ReactNode> },
 *   celular: boolean,
 * }} props `prefixo` forma os testids (`<prefixo>-tabela`, `<prefixo>-linha-<i>`, `<prefixo>-linha-<i>-remover`,
 *   `<prefixo>-tabela-total`). `detalhe` é o que não cabe numa célula (ex.: os lotes da saída): vai numa linha própria,
 *   logo abaixo da linha do produto (no cartão do celular, no fim do cartão).
 */
export default function TabelaProdutosMovimento({ prefixo, linhas, colunas, celula, detalhe = undefined, podeRemover, onRemover, total = undefined, celular }) {
  const botaoRemover = (/** @type {number} */ i) =>
    podeRemover ? (
      <button
        type="button"
        className="tb-btn tb-btn-icon"
        aria-label={t("inventory.removerOProduto", "Remover o produto {{i}}", { i: i + 1 })}
        title={t("inventory.tirarDoMovimento", "Tirar do movimento")}
        onClick={() => onRemover(i)}
        data-testid={`${prefixo}-linha-${i}-remover`}
      >
        <X className="h-4 w-4" aria-hidden />
      </button>
    ) : null;

  // Celular (modelo de linhas do motor): cada produto é um título interno do cartão ("Produto 1", com "Tirar" à direita)
  // e as linhas dos campos dele; o total é uma linha só de leitura. Nada de cartão dentro de cartão nem de faixa própria.
  if (celular) {
    const valoresDoTotal = Object.entries(total?.porColuna ?? {}).filter(([, v]) => v);
    return (
      <ul className="col-span-12 min-w-0" data-testid={`${prefixo}-tabela`}>
        {linhas.map((linha, i) => {
          const extra = detalhe ? detalhe(linha, i) : null;
          return (
            <li key={linha.chave ?? i} className="min-w-0" data-testid={`${prefixo}-linha-${i}`}>
              <B1TituloInterno
                titulo={t("inventory.produto2", "Produto {{i}}", { i: i + 1 })}
                acao={podeRemover ? { rotulo: t("inventory.tirar", "Tirar"), tom: "erro", onClick: () => onRemover(i), ariaLabel: t("inventory.removerOProduto", "Remover o produto {{i}}", { i: i + 1 }), titulo: t("inventory.tirarDoMovimento", "Tirar do movimento"), testId: `${prefixo}-linha-${i}-remover` } : null}
              />
              {colunas.map((c) => (
                <React.Fragment key={c.id}>{celula(linha, i, c.id)}</React.Fragment>
              ))}
              {extra}
            </li>
          );
        })}
        {total ? (
          <li className="min-w-0" data-testid={`${prefixo}-tabela-total`}>
            <B1LinhaValor rotulo={total.rotulo} valor={valoresDoTotal.length ? valoresDoTotal.map(([k, v], n) => <React.Fragment key={k}>{n ? " · " : ""}{v}</React.Fragment>) : "—"} />
          </li>
        ) : null}
      </ul>
    );
  }

  return (
    <div className="col-span-12 min-w-0 b1-tipo-tabela__rolagem">
      <table className="b1-tipo-tabela b1-mov-tabela" data-testid={`${prefixo}-tabela`}>
        <thead>
          <tr>
            {colunas.map((c) => (
              <th key={c.id} scope="col" className={c.numero ? "is-numero" : undefined} style={c.largura ? { minWidth: c.largura } : undefined}>
                {c.titulo}
              </th>
            ))}
            <th scope="col" className="b1-tipo-tabela__acoes" aria-label={t("inventory.tirar", "Tirar")} />
          </tr>
        </thead>
        <tbody>
          {linhas.map((linha, i) => {
            const extra = detalhe ? detalhe(linha, i) : null;
            return (
              <React.Fragment key={linha.chave ?? i}>
                <tr className={extra ? "tem-detalhe" : undefined} data-testid={`${prefixo}-linha-${i}`}>
                  {colunas.map((c) => (
                    <td key={c.id} className={c.numero ? "is-numero" : undefined}>
                      {celula(linha, i, c.id)}
                    </td>
                  ))}
                  <td className="b1-tipo-tabela__acoes">{botaoRemover(i)}</td>
                </tr>
                {extra ? (
                  <tr className="b1-mov-tabela__detalhe" data-testid={`${prefixo}-linha-${i}-detalhe`}>
                    <td colSpan={colunas.length + 1}>
                      <div className="grid grid-cols-12 gap-x-3 gap-y-2">{extra}</div>
                    </td>
                  </tr>
                ) : null}
              </React.Fragment>
            );
          })}
        </tbody>
        {total ? (
          <tfoot>
            <tr data-testid={`${prefixo}-tabela-total`}>
              {colunas.map((c, j) => (
                <td key={c.id} className={c.numero ? "is-numero" : undefined}>
                  {j === 0 ? total.rotulo : total.porColuna?.[c.id] ?? null}
                </td>
              ))}
              <td />
            </tr>
          </tfoot>
        ) : null}
      </table>
    </div>
  );
}
