import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { cabecalhoDaEmpresa, formatarDataHora } from "@/lib/estoqueRelatorioRegras";
import { listEmpresas } from "@/services/empresaService";
import { queryClientInstance } from "@/lib/query-client";
import { useEmpresaSelecionadaId } from "@/hooks/useEmpresaSelecionadaId";
import "@/styles/estoque-relatorio.css";

/**
 * Monta o texto da linha de filtros no topo da folha impressa.
 * @param {{ busca?: string, filtersActive?: boolean, codigo?: string, modo?: "lista"|"registro" }} args
 */
export function textoFiltrosImpressaoCadastro({ busca, filtersActive, codigo, modo }) {
  if (modo === "registro") {
    return codigo ? `Código: ${codigo}` : "";
  }
  return [
    busca ? `Busca: ${busca}` : "",
    filtersActive ? "Filtros aplicados na tela" : "",
  ]
    .filter(Boolean)
    .join(" · ");
}

/**
 * Folha padrão de impressão de cadastros Base1 no mesmo desenho visual do relatório "Estoque atual"
 * (`estoque-relatorio.css`: cabeçalho com logo, empresa e emissão; tabela ou ficha limpa em A4 retrato).
 *
 * @param {{
 *   empresa?: any,
 *   titulo: string,
 *   filtrosTexto?: string,
 *   modo: "lista"|"registro",
 *   colunas: Array<{ id: string, label: string }>,
 *   linhas?: object[],
 *   registro?: object|null,
 *   getFieldValue: (item: any, colId: string) => string,
 *   geradoEm: string,
 * }} props
 */
export function FolhaCadastroBase1({
  empresa,
  titulo,
  filtrosTexto = "",
  modo,
  colunas,
  linhas = [],
  registro = null,
  getFieldValue,
  geradoEm,
}) {
  const cab = cabecalhoDaEmpresa(empresa);
  const logo =
    typeof empresa?.logotipo_url === "string" && empresa.logotipo_url
      ? empresa.logotipo_url
      : null;

  const colsVisiveis = useMemo(
    () => (colunas ?? []).filter((c) => c && c.id !== "selecao" && c.id !== "acoes"),
    [colunas],
  );

  return (
    <article
      className="er-folha"
      id="relatorio-cadastro-folha"
      data-testid="relatorio-cadastro-folha"
    >
      <header className="er-topo">
        <div className="er-logo">
          {logo ? <img src={logo} alt={`Logo ${cab.titulo}`} /> : null}
        </div>
        <div className="er-empresa">
          <b>{cab.titulo}</b>
          {cab.fazenda ? <span>{cab.fazenda}</span> : null}
          {cab.endereco ? <span>{cab.endereco}</span> : null}
        </div>
        <div className="er-emissao">
          Emitido em <b>{formatarDataHora(geradoEm)}</b>
        </div>
        <h2 className="er-titulo">{titulo}</h2>
        {filtrosTexto ? <p className="er-filtros">{filtrosTexto}</p> : null}
      </header>

      {modo === "registro" && registro ? (
        <section className="er-sec" style={{ breakInside: "auto" }}>
          <table style={{ tableLayout: "fixed" }}>
            <colgroup>
              <col style={{ width: "32%" }} />
              <col style={{ width: "68%" }} />
            </colgroup>
            <thead>
              <tr>
                <th>Campo</th>
                <th>Valor</th>
              </tr>
            </thead>
            <tbody>
              {colsVisiveis.map((col) => {
                const valor = getFieldValue ? getFieldValue(registro, col.id) : "";
                return (
                  <tr key={col.id}>
                    <td className="er-m">{col.label}</td>
                    <td>{valor || "—"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      ) : linhas.length === 0 ? (
        <p className="er-vazio">Nenhum registro encontrado com os filtros atuais.</p>
      ) : (
        <>
          <section className="er-sec" style={{ breakInside: "auto" }}>
            <table style={{ tableLayout: "auto" }}>
              <thead>
                <tr>
                  {colsVisiveis.map((col) => (
                    <th key={col.id}>{col.label}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {linhas.map((linha, idx) => (
                  <tr key={linha?.id ?? idx}>
                    {colsVisiveis.map((col) => (
                      <td key={col.id}>
                        {(getFieldValue ? getFieldValue(linha, col.id) : "") || "—"}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <div className="er-total">
            <span>Total de registros</span>
            <b>{linhas.length}</b>
          </div>
        </>
      )}

      <footer className="er-rod">
        <span>MAIKE · {titulo}</span>
        <span>Impresso em {formatarDataHora(geradoEm)}</span>
      </footer>
    </article>
  );
}

/**
 * Monta a folha fora da tela (portal no `body`), carrega a empresa selecionada para o cabeçalho,
 * dispara `window.print()` e avisa `onFim` quando a impressão termina.
 */
export default function ImpressaoCadastroBase1({
  titulo,
  filtrosTexto,
  modo,
  colunas,
  linhas,
  registro,
  getFieldValue,
  geradoEm,
  onFim,
}) {
  const empresaId = useEmpresaSelecionadaId();
  const [empresa, setEmpresa] = useState(null);
  const [pronto, setPronto] = useState(false);

  useEffect(() => {
    let ativo = true;
    queryClientInstance
      .fetchQuery({
        queryKey: ["empresas"],
        queryFn: () => listEmpresas(),
        staleTime: 5 * 60 * 1000,
      })
      .then((lista) => {
        if (!ativo) return;
        const arr = Array.isArray(lista) ? lista : [];
        const atual = arr.find((e) => e?.id === empresaId) || arr[0] || null;
        setEmpresa(atual);
        setPronto(true);
      })
      .catch(() => {
        if (!ativo) return;
        setPronto(true);
      });
    return () => {
      ativo = false;
    };
  }, [empresaId]);

  useEffect(() => {
    if (!pronto) return undefined;
    const fim = () => onFim();
    const alvos = [document.documentElement, document.body];
    for (const el of alvos) el.classList.add("er-imprimindo");
    window.addEventListener("afterprint", fim);
    const t = window.setTimeout(() => window.print(), 80);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener("afterprint", fim);
      for (const el of alvos) el.classList.remove("er-imprimindo");
    };
  }, [pronto, onFim]);

  return createPortal(
    <div className="er-print-root" data-testid="cadastro-impressao">
      <FolhaCadastroBase1
        empresa={empresa}
        titulo={titulo}
        filtrosTexto={filtrosTexto}
        modo={modo}
        colunas={colunas}
        linhas={linhas}
        registro={registro}
        getFieldValue={getFieldValue}
        geradoEm={geradoEm}
      />
    </div>,
    document.body,
  );
}
