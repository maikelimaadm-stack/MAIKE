import React from "react";
import { Cartao, Linha, Linhas, Nota } from "./PecasDoStudio";
import { ICONE_DO_MODULO } from "@/lib/icones/iconesDoSistema";
import { t } from "@/lib/i18n";

/** @typedef {import("@/domain/makStudio/aplicativoNaTela").ItemNaTela} ItemNaTela @typedef {import("@/domain/makStudio/aplicativoNaTela").AtalhoNaTela} AtalhoNaTela */

/**
 * O início de um aplicativo: o nome, os atalhos, a sincronização em palavras, os itens e os números do dia. O mesmo desenho em uso e na
 * prévia de quem monta.
 * @param {{ doc: any, itens: ItemNaTela[], atalhos: AtalhoNaTela[], detalhes?: Record<string, string>, hoje?: Array<{ id: string, nome: string, texto: string }>|null,
 *   faixa?: React.ReactNode, abrir?: (item: ItemNaTela, nova: boolean) => void }} props `faixa`: em que pé está o envio
 */
export default function DesenhoDoInicio({ doc, itens, atalhos, detalhes = {}, hoje = null, faixa = null, abrir = () => {} }) {
  const Icone = ICONE_DO_MODULO[/** @type {keyof typeof ICONE_DO_MODULO} */ (doc.icone)]?.web;
  return (
    <>
      <section className="mk-studio__cartao" data-testid="inicio-topo">
        <div className="mk-studio__cab"><h3 className="mk-studio__posicao">{Icone ? <Icone className="h-5 w-5" aria-hidden /> : null}{doc.nome}</h3></div>
        {doc.descricao ? <Nota>{doc.descricao}</Nota> : null}
        {atalhos.length ? (
          <div className="mk-studio__conta-acoes" style={{ marginTop: 8 }}>
            {atalhos.map((a, i) => <button key={a.id} type="button" className={`tb-btn ${i ? "tb-btn-gray" : "tb-btn-green"}`} onClick={() => abrir(a.item, a.nova)} data-testid={`inicio-atalho-${a.id}`}>{a.rotulo}</button>)}
          </div>
        ) : null}
      </section>
      {faixa}
      <div data-testid="inicio-itens">
        {itens.map((i) => (
          <button key={i.id} type="button" className="mk-studio__modelo" onClick={() => abrir(i, false)} data-testid={`inicio-item-${i.id}`}>
            <b>{i.nome}</b>{detalhes[i.id] ? <span>{detalhes[i.id]}</span> : null}
          </button>
        ))}
        {itens.length ? null : <Nota>{t("studio.nadaNoAplicativo", "Nada deste aplicativo está liberado para você.")}</Nota>}
      </div>
      {hoje ? (
        <Cartao titulo={t("studio.lancadoHoje", "Lançado hoje")} testId="inicio-hoje">
          {hoje.length ? <Linhas>{hoje.map((h) => <Linha key={h.id} nome={h.nome} detalhe={h.texto} />)}</Linhas> : <Nota>{t("studio.nadaHoje", "Nenhum lançamento hoje.")}</Nota>}
        </Cartao>
      ) : null}
    </>
  );
}
