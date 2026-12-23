import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { fichaDoRegistro } from "@/domain/makStudio/fichaDoRegistro";
import { useEmpresaDaFolhaImpressa } from "@/hooks/useEmpresaDaFolhaImpressa";
import SelosDaOpcao from "./SelosDaOpcao";
import { cabecalhoDaEmpresa, formatarDataHora } from "@/lib/estoqueRelatorioRegras";
import { notifyInfo } from "@/lib/maikeNotify";
import { podeImprimirEExportar } from "@/lib/nativo/imprimirEExportar";
import { imagemDoArquivo, quemLancou } from "@/services/usoDoStudioService";
import { t, tn } from "@/lib/i18n";

/** @typedef {import("@/domain/makStudio/fichaDoRegistro").Ficha} Ficha */
const VAZIO = "—";

/** As fotos ou a assinatura de um campo; a que não está ao alcance é dita, nunca some. @param {{ campo: Ficha["partes"][number]["campos"][number], imagens: Map<string, string|null> }} props */
function Imagens({ campo, imagens }) {
  const arquivos = campo.arquivos ?? [];
  const faltam = arquivos.filter((a) => !imagens.get(a.arquivo_id)).length;
  return (
    <>
      <div className="mk-ficha__imagens">
        {arquivos.map((a) => { const url = imagens.get(a.arquivo_id); return url ? <img key={a.arquivo_id} src={url} alt={campo.rotulo} /> : null; })}
      </div>
      {faltam ? (
        <span className="er-m">
          {campo.assinatura ? t("studio.fichaSemAAssinatura", "Assinado, mas a assinatura não está neste aparelho.")
            : t("studio.fichaSemAsFotos", { one: "{{count}} foto não está neste aparelho.", other: "{{count}} fotos não estão neste aparelho." }, { count: faltam })}
        </span>
      ) : null}
    </>
  );
}

/** Os itens de uma lista, com os totais no pé. @param {{ lista: Ficha["partes"][number]["listas"][number] }} props */
function Itens({ lista }) {
  return (
    <section className="er-sec" style={{ breakInside: "auto" }} data-testid={`ficha-${lista.id}`}>
      <div className="er-sech"><h3>{lista.rotulo}<small>{t("studio.fichaItens", { one: "{{count}} item", other: "{{count}} itens" }, { count: lista.linhas.length })}</small></h3></div>
      {lista.linhas.length ? (
        <table style={{ tableLayout: "auto" }}>
          <thead><tr>{lista.colunas.map((c) => <th key={c.id} className={c.numero ? "er-n" : undefined}>{c.rotulo}</th>)}</tr></thead>
          <tbody>{lista.linhas.map((l, i) => <tr key={i}>{l.map((texto, n) => <td key={lista.colunas[n].id} className={lista.colunas[n].numero ? "er-n" : undefined}>{texto || VAZIO}</td>)}</tr>)}</tbody>
        </table>
      ) : null}
      {lista.totais.map((x) => <div key={x.rotulo} className="er-total" style={{ marginTop: 6 }}><span>{x.rotulo}</span><b>{x.texto || VAZIO}</b></div>)}
    </section>
  );
}

/**
 * A ficha A4 de um registro, no desenho das folhas do sistema.
 * @param {{ ficha: Ficha, empresa: any, imagens: Map<string, string|null>, autor: string|null, lancadoEm: string|null, geradoEm: string }} props
 */
export function FolhaDoRegistro({ ficha, empresa, imagens, autor, lancadoEm, geradoEm }) {
  const cab = cabecalhoDaEmpresa(empresa);
  const quando = formatarDataHora(lancadoEm);
  return (
    <article className="er-folha" data-testid="ficha-do-registro">
      <header className="er-topo">
        <div className="er-logo">{empresa?.logotipo_url ? <img src={empresa.logotipo_url} alt="" /> : null}</div>
        <div className="er-empresa"><b>{cab.titulo}</b>{cab.fazenda ? <span>{cab.fazenda}</span> : null}{cab.endereco ? <span>{cab.endereco}</span> : null}</div>
        <div className="er-emissao">{t("reports.emitidoEm", "Emitido em")} <b>{formatarDataHora(geradoEm)}</b></div>
        <h2 className="er-titulo">{ficha.titulo}</h2>
        <p className="er-filtros">{[
          t("studio.fichaSituacao", "Situação: {{situacao}}", { situacao: ficha.situacao }),
          ficha.motivo ? t("studio.motivoDado", "Motivo: {{motivo}}", { motivo: ficha.motivo }) : "",
          autor ? t("studio.fichaLancadoPor", "Lançado por {{nome}} em {{quando}}", { nome: autor, quando }) : t("studio.fichaLancadoEm", "Lançado em {{quando}}", { quando }),
        ].filter(Boolean).join(" · ")}</p>
      </header>
      {ficha.teste ? <p className="mk-ficha__teste" data-testid="ficha-teste">{t("studio.fichaTeste", "TESTE")}</p> : null}
      {ficha.partes.map((p) => (
        <React.Fragment key={p.id}>
          {p.campos.length ? (
            <section className="er-sec" style={{ breakInside: "auto" }}>
              {p.rotulo ? <div className="er-sech"><h3>{p.rotulo}</h3></div> : null}
              <table>
                <colgroup><col style={{ width: "32%" }} /><col style={{ width: "68%" }} /></colgroup>
                <tbody>
                  {p.campos.map((c) => (
                    <tr key={c.id}>
                      <td className="er-m">{c.rotulo}</td>
                      <td style={{ whiteSpace: "pre-line" }}>{c.arquivos ? <Imagens campo={c} imagens={imagens} /> : c.comCor ? <SelosDaOpcao {...c.comCor} /> : c.texto || VAZIO}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          ) : null}
          {p.listas.map((l) => <Itens key={l.id} lista={l} />)}
        </React.Fragment>
      ))}
      <footer className="er-rod">
        <span>MAIKE · {ficha.titulo}{ficha.teste ? ` · ${t("studio.fichaTeste", "TESTE")}` : ""}</span>
        <span>{tn("reports.impressoEm", "Impresso em {{geradoEm}}", { geradoEm: formatarDataHora(geradoEm) })}</span>
      </footer>
    </article>
  );
}

/**
 * Junta o que a ficha precisa (as fotos, a assinatura, quem lançou), monta a folha fora da tela, abre a impressão e avisa
 * quando ela fecha. Sem internet, sai com o que está no aparelho. No aplicativo o sistema não imprime (D-PROD-567).
 * @param {{ modulo: import("@/services/usoDoStudioService").Disponivel, quem: import("@/services/usoDoStudioService").Quem, registro: any, onFim: () => void }} props
 */
export default function ImpressaoDoRegistro({ modulo, quem, registro, onFim }) {
  const { empresa, pronto } = useEmpresaDaFolhaImpressa();
  const [junto, setJunto] = useState(/** @type {{ ficha: Ficha, imagens: Map<string, string|null>, autor: string|null, geradoEm: string }|null} */ (null));
  const folha = useRef(/** @type {HTMLDivElement|null} */ (null));

  // O registro é o de quando se tocou em Imprimir: a lista recarregar no meio não recomeça a ficha.
  useEffect(() => {
    if (!podeImprimirEExportar()) { onFim(); return undefined; }
    let vale = true;
    const geradoEm = new Date().toISOString();
    const ficha = fichaDoRegistro(modulo.documento, registro, { hoje: quem.hoje, agora: geradoEm, usuario: quem.usuario, grupos: modulo.grupos ?? null }, quem.ambiente);
    const demora = window.setTimeout(() => notifyInfo(t("studio.preparandoFicha", "Preparando a ficha…")), 800);
    const uso = { modulo, quem, registroId: registro.id };
    void Promise.all([quemLancou(modulo, quem, registro), ...ficha.arquivos.map(async (a) => /** @type {[string, string|null]} */ ([a.arquivo_id, await imagemDoArquivo(uso, a).catch(() => null)]))]).then(([autor, ...imagens]) => {
      window.clearTimeout(demora);
      if (vale) setJunto({ ficha, imagens: new Map(/** @type {Array<[string, string|null]>} */ (imagens)), autor: /** @type {string|null} */ (autor), geradoEm });
    });
    return () => { vale = false; window.clearTimeout(demora); };
  }, [registro.id, registro.versao, onFim]);

  useEffect(() => {
    if (!junto || !pronto) return undefined;
    let vale = true;
    const alvos = [document.documentElement, document.body];
    for (const el of alvos) el.classList.add("er-imprimindo");
    window.addEventListener("afterprint", onFim);
    // A foto precisa estar desenhada antes: o navegador imprime o que houver na hora.
    const prontas = Promise.all(Array.from(folha.current?.querySelectorAll("img") ?? []).map((img) => (img.decode ? img.decode().catch(() => {}) : null)));
    void Promise.race([prontas, new Promise((r) => { window.setTimeout(r, 5000); })]).then(() => { window.setTimeout(() => { if (vale) window.print(); }, 80); });
    return () => {
      vale = false;
      window.removeEventListener("afterprint", onFim);
      for (const el of alvos) el.classList.remove("er-imprimindo");
    };
  }, [junto, pronto, onFim]);

  if (!junto || !pronto) return null;
  return createPortal(
    <div className="er-print-root" ref={folha} data-testid="impressao-do-registro">
      <FolhaDoRegistro ficha={junto.ficha} empresa={empresa} imagens={junto.imagens} autor={junto.autor} lancadoEm={registro.criado_em} geradoEm={junto.geradoEm} />
    </div>,
    document.body,
  );
}
