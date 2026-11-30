import React from "react";
import { useQuery } from "@tanstack/react-query";
import { FileDown, FileSpreadsheet, Loader2, Printer } from "lucide-react";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import AbasEstoque from "@/components/estoque/AbasEstoque";
import { exportCadastroCsv } from "@/components/cadastro/base1/cadastroExportCsv";
import {
  COLUNAS_PLANILHA,
  cabecalhoDaEmpresa,
  formatarData,
  formatarDataHora,
  formatarReais,
  formatarSaldo,
  formatarValor,
  linhasDaPlanilha,
  textoCategorias,
  textoProdutos,
} from "@/lib/estoqueRelatorioRegras";
import { obterRelatorioEstoqueAtual } from "@/services/estoqueConsultaService";
import "@/styles/estoque-relatorio.css";

/** Chave do relatório no cache (some ao lançar, excluir ou editar: todos invalidam ["estoque"]). */
export const chaveRelatorioEstoque = (/** @type {string|null} */ empresaId) => ["estoque", "relatorio-atual", empresaId];

/** As colunas da folha, as mesmas em todas as categorias (por isso alinham). */
const Colunas = () => (
  <colgroup>
    <col className="er-w-cod" />
    <col className="er-w-pro" />
    <col className="er-w-un" />
    <col className="er-w-sal" />
    <col className="er-w-cus" />
    <col className="er-w-val" />
  </colgroup>
);

/**
 * D-PROD-386 — aba "Relatório" do Estoque: o relatório "Estoque atual" no desenho aprovado pelo proprietário.
 * Cabeçalho com o logo e a fazenda (o mesmo da ficha do produto e do MAKGESTÃO), cada categoria como uma seção com
 * o subtotal, e o total geral no fim. Só produtos com saldo, somando os depósitos. "Imprimir" e "Salvar PDF" abrem a
 * impressão do navegador só com a folha (no PDF, escolher "Salvar como PDF"); "Excel" baixa a planilha (CSV com
 * ponto e vírgula, que o Excel em português abre direto).
 * @param {{ empresaId: string|null, aba: 'saldo'|'movimentos'|'relatorio', onAba: (a: 'saldo'|'movimentos'|'relatorio') => void }} props
 */
export default function RelatorioEstoque({ empresaId, aba, onAba }) {
  const consulta = useQuery({
    queryKey: chaveRelatorioEstoque(empresaId),
    queryFn: () => obterRelatorioEstoqueAtual(empresaId),
    enabled: Boolean(empresaId),
    staleTime: 30 * 1000,
    refetchOnWindowFocus: false,
  });
  const r = /** @type {any} */ (consulta.data ?? null);
  const pronto = Boolean(r) && !consulta.isFetching;

  const imprimir = () => window.print();
  const baixarPlanilha = () => {
    if (!r) return;
    const dia = (r.gerado_em ?? new Date().toISOString()).slice(0, 10);
    exportCadastroCsv(`estoque-atual-${dia}`, [...COLUNAS_PLANILHA], linhasDaPlanilha(r), (linha, col) => /** @type {any} */ (linha)[col] ?? "");
  };

  return (
    <div className="er-tela" data-testid="estoque-relatorio">
      <AbasEstoque aba={aba} onChange={onAba} />
      {!empresaId ? (
        <div className="er-area"><p className="er-aviso">Selecione uma fazenda.</p></div>
      ) : (
        <>
          <div className="er-barra">
            <button type="button" className="er-btn" onClick={baixarPlanilha} disabled={!pronto} data-testid="relatorio-excel">
              <FileSpreadsheet size={16} aria-hidden />
              Excel
            </button>
            <button type="button" className="er-btn" onClick={imprimir} disabled={!pronto} data-testid="relatorio-pdf" title="Abre a impressão; escolha “Salvar como PDF”">
              <FileDown size={16} aria-hidden />
              Salvar PDF
            </button>
            <button type="button" className="er-btn er-btn--verde" onClick={imprimir} disabled={!pronto} data-testid="relatorio-imprimir">
              <Printer size={16} aria-hidden />
              Imprimir
            </button>
          </div>
          <div className="er-area">
            {consulta.isError ? (
              <p className="er-aviso" role="alert" data-testid="relatorio-erro">
                {getApiErrorMessage(consulta.error, "Não foi possível gerar o relatório. Verifique sua conexão e tente novamente.")}
              </p>
            ) : !r ? (
              <p className="er-aviso" data-testid="relatorio-carregando">
                <Loader2 size={16} className="animate-spin inline-block mr-2" aria-hidden />
                Gerando o relatório…
              </p>
            ) : (
              <Folha r={r} />
            )}
          </div>
        </>
      )}
    </div>
  );
}

/** A folha impressa. @param {{ r: any }} props */
function Folha({ r }) {
  const cab = cabecalhoDaEmpresa(r.empresa);
  const logo = typeof r.empresa?.logotipo_url === "string" && r.empresa.logotipo_url ? r.empresa.logotipo_url : null;
  const total = r.total ?? {};
  return (
    <article className="er-folha" id="relatorio-estoque-folha" data-testid="relatorio-folha">
      <header className="er-topo">
        <div className="er-logo">{logo ? <img src={logo} alt={`Logo ${cab.titulo}`} data-testid="relatorio-logo" /> : null}</div>
        <div className="er-empresa">
          <b data-testid="relatorio-empresa">{cab.titulo}</b>
          {cab.fazenda ? <span data-testid="relatorio-fazenda">{cab.fazenda}</span> : null}
          {cab.endereco ? <span data-testid="relatorio-endereco">{cab.endereco}</span> : null}
        </div>
        <div className="er-emissao">
          Posição em <b>{formatarData(r.gerado_em)}</b>
          <br />
          Emitido em {formatarDataHora(r.gerado_em)}
        </div>
        {/* O nome do relatório fica no cabeçalho, embaixo do logo (como no MAKGESTÃO). */}
        <h2 className="er-titulo">Estoque atual</h2>
      </header>

      {r.categorias.length === 0 ? (
        <p className="er-vazio" data-testid="relatorio-vazio">Nenhum produto com saldo nesta fazenda.</p>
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
                  <th>Cód.</th>
                  <th>Produto</th>
                  <th className="er-c">Un.</th>
                  <th className="er-n">Saldo</th>
                  <th className="er-n">Custo médio (R$)</th>
                  <th className="er-n">Valor (R$)</th>
                </tr>
              </thead>
              <tbody>
                {g.itens.map((/** @type {any} */ i) => (
                  <tr key={i.produto_id} data-testid="relatorio-linha">
                    <td className="er-cod">{i.codigo ?? ""}</td>
                    <td className="er-pn">{i.nome}</td>
                    <td className="er-c">{i.unidade}</td>
                    <td className="er-n">{formatarSaldo(i.saldo)}</td>
                    <td className="er-n">{formatarValor(i.custo_medio)}</td>
                    <td className="er-n">{formatarValor(i.valor)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))
      )}

      <div className="er-total" data-testid="relatorio-total">
        <span>
          Total geral
          <small>
            {textoCategorias(Number(total.categorias) || 0)} · {textoProdutos(Number(total.produtos) || 0)}
          </small>
        </span>
        <b>{formatarReais(total.valor)}</b>
      </div>
      <footer className="er-rod">
        <span>MAIKE · Estoque › Relatório</span>
        <span>Impresso em {formatarDataHora(new Date().toISOString())}</span>
      </footer>
    </article>
  );
}
