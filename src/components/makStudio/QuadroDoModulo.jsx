import React, { useState } from "react";
import { DragDropContext, Draggable, Droppable } from "@hello-pangea/dnd";
import { MgCheck } from "@/components/cadastro/base1/Base1Ui";
import MenuSuspenso from "@/components/common/MenuSuspenso";
import { useCelular } from "@/components/common/MobileSheet";
import { SeloDaCor } from "./SelosDaOpcao";
import SeloDoRegistro from "./SeloDoRegistro";
import { colunasDoQuadro, quantosRegistros } from "@/domain/makStudio/visoes";
import { linhaDoCelular } from "@/domain/makStudio/usoNaTela";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { t } from "@/lib/i18n";

const Passar = ICONE_DA_ACAO.trocarImplemento.web;
const Novo = ICONE_DA_ACAO.novo.web;
/** Mais do que isso numa coluna pesa no aparelho e ninguém lê: o resto vem a pedido. */
const [NO_COMPUTADOR, NO_CELULAR] = [50, 20];

/**
 * O que foi lançado em colunas: uma por etapa, ou por opção de uma lista. No computador se arrasta; em todo lugar, o menu
 * do cartão passa para outra coluna. Quem confere se pode é quem grava.
 * @param {{ definicao: Record<string, any>, lista: any, campoId: string, linhas: any[], marcados: Set<string>, aoMarcar: (id: string) => void, aoAbrir: (r: any) => void,
 *   destinos: (r: any) => Array<{ id: string, rotulo: string }>, aoMover: (r: any, para: string) => Promise<unknown>, vazio: string, aoIncluir?: ((coluna: string) => (() => void)|null) }} props `destinos`: para onde esta pessoa pode levar o registro;
 *   `aoIncluir`: abre um registro novo já nesta coluna; `null` onde não se começa
 */
export default function QuadroDoModulo({ definicao, lista, campoId, linhas, marcados, aoMarcar, aoAbrir, destinos, aoMover, vazio, aoIncluir = () => null }) {
  const celular = useCelular();
  const POR_COLUNA = celular ? NO_CELULAR : NO_COMPUTADOR;
  /** Onde a pessoa soltou, até a gravação responder: sem isso o cartão voltaria e sairia de novo. */
  const [movidos, setMovidos] = useState(/** @type {Record<string, string>} */ ({}));
  const [limites, setLimites] = useState(/** @type {Record<string, number>} */ ({}));
  if (!linhas.length) return <div className="cadastro-b1 mg-empty-state">{vazio}</div>;
  const colunas = colunasDoQuadro(definicao, campoId, linhas, lista.totais, movidos);
  const mover = async (/** @type {any} */ r, /** @type {string} */ para) => {
    setMovidos((m) => ({ ...m, [r.id]: para }));
    try { await aoMover(r, para); } finally { setMovidos(({ [r.id]: _foi, ...m }) => m); }
  };
  const noCartao = lista.colunas.filter((/** @type {any} */ c) => c.id !== campoId);
  const menu = (/** @type {any} */ r, /** @type {string} */ nome) => {
    const para = destinos(r);
    return para.length ? (
      <MenuSuspenso
        className="tb-btn tb-btn-icon" rotulo={t("studio.passarNome", "Passar {{nome}} para…", { nome })} titulo={t("studio.passarPara", "Passar para")} testId={`quadro-passar-${r.id}`}
        icone={<Passar className="h-4 w-4" aria-hidden />} menu={{ itens: para.map((o) => ({ id: o.id, titulo: o.rotulo })), aoEscolher: (id) => void mover(r, id) }}
      />
    ) : null;
  };
  const cabeca = (/** @type {typeof colunas[number]} */ c) => {
    const incluir = aoIncluir(c.id);
    const nome = t("studio.novoEm", "Novo em {{coluna}}", { coluna: c.rotulo });
    return (
      <div className="mk-studio__texto" style={{ flex: "none", padding: "2px 4px 8px" }}>
        <div className="flex items-center gap-2">
          <SeloDaCor cor={c.cor} rotulo={c.rotulo} /><span style={{ marginLeft: "auto" }} aria-label={quantosRegistros(c.registros.length)} data-testid={`quadro-conta-${c.id}`}>{c.registros.length}</span>
          {incluir ? <button type="button" className="tb-btn tb-btn-icon" aria-label={nome} title={nome} onClick={incluir} data-testid={`quadro-novo-${c.id}`}><Novo className="h-4 w-4" aria-hidden /></button> : null}
        </div>
        {c.registros.length && c.somas.length ? <span data-testid={`quadro-soma-${c.id}`}>{c.somas.map((s) => `${s.rotulo} ${s.texto}`).join(" · ")}</span> : null}
      </div>
    );
  };
  const mais = (/** @type {typeof colunas[number]} */ c) => {
    const limite = limites[c.id] ?? POR_COLUNA;
    return c.registros.length > limite ? <button type="button" className="tb-btn tb-btn-gray" onClick={() => setLimites((l) => ({ ...l, [c.id]: limite + POR_COLUNA }))}>{t("studio.mostrarMais", "Mostrar mais {{quantidade}}", { quantidade: Math.min(POR_COLUNA, c.registros.length - limite) })}</button> : null;
  };
  // A situação de sempre não precisa de selo em cada cartão; a que pede olho, sim.
  const selo = (/** @type {any} */ r) => (r.situacao === "aberto" && (r._estado === "sincronizado" || !r._estado) ? null : <SeloDoRegistro registro={r} />);

  if (celular) {
    return (
      <div className="ds-lista" data-testid="uso-quadro">
        {colunas.map((c) => (
          <section key={c.id} aria-label={c.rotulo} data-testid={`quadro-coluna-${c.id}`}>
            <div className="ds-lista__faixa min-w-0">{cabeca(c)}</div>
            {c.registros.length ? (
              <div className="ds-lista__bloco">
                {c.registros.slice(0, limites[c.id] ?? POR_COLUNA).map((r) => {
                  const { titulo, detalhe } = linhaDoCelular(definicao, noCartao, r);
                  return (
                    <div key={r.id} className="ds-linha" data-testid="quadro-cartao">
                      <button type="button" className="ds-linha__texto" style={{ textAlign: "left" }} onClick={() => aoAbrir(r)}>
                        <span className="ds-linha__titulo"><span className="ds-linha__nome">{titulo}</span></span>
                        {detalhe ? <span className="ds-linha__detalhe">{detalhe}</span> : null}
                      </button>
                      {selo(r)}
                      {menu(r, titulo)}
                    </div>
                  );
                })}
              </div>
            ) : null}
            {mais(c)}
          </section>
        ))}
      </div>
    );
  }
  return (
    <DragDropContext
      dragHandleUsageInstructions={t("studio.comoArrastarNoQuadro", "Pressione Espaço para levantar o cartão, use as setas para mudar de coluna e Espaço para soltar. Escape cancela.")}
      onDragEnd={({ draggableId, source, destination }) => {
        const r = linhas.find((x) => x.id === draggableId);
        if (r && destination && destination.droppableId !== source.droppableId) void mover(r, destination.droppableId);
      }}
    >
      {/* Quem rola é a caixa da lista, para os dois lados: o arrastar não aceita uma rolagem dentro da outra. */}
      <div className="flex gap-3" style={{ alignItems: "flex-start", width: "max-content", minWidth: "100%", paddingBottom: 8 }} data-testid="uso-quadro">
        {colunas.map((c) => (
          <section key={c.id} aria-label={c.rotulo} data-testid={`quadro-coluna-${c.id}`} style={{ flex: "1 0 260px", width: 260, maxWidth: 360, padding: 8, borderRadius: 12, background: "var(--ds-superficie-2)" }}>
            {cabeca(c)}
            <Droppable droppableId={c.id}>
              {(solta) => (
                <div ref={solta.innerRef} {...solta.droppableProps} style={{ minHeight: 80 }}>
                  {c.registros.slice(0, limites[c.id] ?? POR_COLUNA).map((r, i) => {
                    const { titulo, detalhe } = linhaDoCelular(definicao, noCartao, r);
                    return (
                      <Draggable key={r.id} draggableId={r.id} index={i} isDragDisabled={!destinos(r).length || r.id in movidos}>
                        {(arraste) => (
                          <div
                            ref={arraste.innerRef} {...arraste.draggableProps} {...arraste.dragHandleProps}
                            className={`mg-card b1-card group relative cursor-pointer select-none p-3${marcados.has(r.id) ? " is-selected" : ""}`}
                            style={{ ...arraste.draggableProps.style, marginBottom: 8 }} role="button" tabIndex={0} aria-label={titulo} data-testid="quadro-cartao"
                            onClick={() => aoAbrir(r)} onKeyDown={(e) => { if (e.key === "Enter" && e.target === e.currentTarget) aoAbrir(r); }}
                          >
                            <div className="flex items-center gap-2">
                              <span onClick={(e) => e.stopPropagation()}><MgCheck aria-label={t("common.selecionar", "Selecionar {{valor}}", { valor: titulo })} checked={marcados.has(r.id)} onChange={() => aoMarcar(r.id)} /></span>
                              <span className="mk-studio__texto"><b>{titulo}</b>{detalhe ? <span>{detalhe}</span> : null}</span>
                              <span onClick={(e) => e.stopPropagation()}>{menu(r, titulo)}</span>
                            </div>
                            {selo(r)}
                          </div>
                        )}
                      </Draggable>
                    );
                  })}
                  {solta.placeholder}
                </div>
              )}
            </Droppable>
            {mais(c)}
          </section>
        ))}
      </div>
    </DragDropContext>
  );
}
