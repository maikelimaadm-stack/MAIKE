import React, { useState } from "react";
import { ArrowLeft, Check, Loader2, Pencil, Trash2, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/cadastro/base1/SelectDoMotor";
import LancField from "@/components/cadastro/base1/LancField";
import { MobileSheetPortalCtx } from "@/components/common/MobileSheet";
import { conferirPonto } from "@/domain/mapa/cadastroPontosEmLote";
import FormularioPonto, { FORMULARIO_PONTO_ID } from "./FormularioPonto";
import { useTiposDePonto } from "./useTiposDePonto";

/** O formulário de um ponto do lote (o mesmo do cadastro de um ponto), com id próprio. */
export const FORMULARIO_PONTO_DO_LOTE_ID = `${FORMULARIO_PONTO_ID}-lote`;

/**
 * D-PROD-405 — a lista do lote de pontos, no editor do Mapa Geral: um tipo para todos (com nomes em sequência), cada
 * ponto com o que falta, e o formulário de sempre para os dados de cada um.
 *
 * No computador (`aoLado`) é um painel à esquerda, com o mapa à vista: o clique no mapa continua marcando pontos. No
 * celular é a janela por cima do mapa (✕ volta ao mapa, ✓ salva todos), aberta pela "Lista" da barra de baixo.
 *
 * @param {{
 *   lote: ReturnType<typeof import("./useLoteDePontos").useLoteDePontos>,
 *   aoLado: boolean,
 *   onVoltarAoMapa?: () => void,
 *   onSalvar: () => void,
 * }} p
 */
export default function PainelPontosEmLote({ lote, aoLado, onVoltarAoMapa = () => {}, onSalvar }) {
  const { itens, aberto, abrir, remover, alterar, aplicarATodos, salvando, progresso, conferido } = lote;
  const { tiposPonto } = useTiposDePonto();
  const [comum, setComum] = useState({ valor: "", nomeBase: "", siglaBase: "" });
  const [alvoFolha, setAlvoFolha] = useState(/** @type {HTMLElement | null} */ (null));
  const indiceAberto = aberto ? itens.findIndex((i) => i.tempId === aberto.tempId) : -1;
  // no computador o cabeçalho do editor já diz "Pontos em lote": o painel diz quantos foram marcados
  const titulo = aberto ? `Ponto ${indiceAberto + 1} de ${itens.length}` : aoLado ? `Pontos marcados (${itens.length})` : `Pontos em lote (${itens.length})`;

  const aplicar = () => {
    const opcao = tiposPonto.find((t) => t.valor === comum.valor);
    aplicarATodos({ tipo: opcao?.categoria || "", configuracao_icone_id: opcao?.iconeId || "", nomeBase: comum.nomeBase, siglaBase: comum.siglaBase });
  };
  const podeAplicar = Boolean(itens.length && (comum.valor || comum.nomeBase.trim() || comum.siglaBase.trim()));

  return (
    <div className={`mk-editor-lote${aoLado ? " mk-editor-lote--lado" : " mk-editor-janela"}`} role={aoLado ? "region" : "dialog"} aria-label="Pontos em lote" data-testid="editor-lote">
      <div className="mk-mhdr mk-mhdr--edit mk-editor-janela__cab">
        {aberto ? (
          <button type="button" className="mk-mhdr__round" aria-label="Voltar à lista" title="Voltar à lista" onClick={() => abrir(null)} data-testid="lote-voltar-lista">
            <ArrowLeft size={20} aria-hidden />
          </button>
        ) : aoLado ? (
          <span className="mk-mhdr__round-gap" aria-hidden />
        ) : (
          <button type="button" className="mk-mhdr__round" aria-label="Voltar ao mapa" title="Voltar ao mapa" onClick={onVoltarAoMapa} data-testid="lote-voltar-mapa">
            <X size={20} aria-hidden />
          </button>
        )}
        <div className="mk-mhdr__center">
          <span className="mk-mhdr__title">{titulo}</span>
        </div>
        {aberto ? (
          <button type="submit" form={FORMULARIO_PONTO_DO_LOTE_ID} className="mk-mhdr__round mk-mhdr__round--salvar" aria-label="Confirmar ponto" title="Confirmar ponto" data-testid="lote-confirmar-ponto-topo">
            <Check size={22} aria-hidden />
          </button>
        ) : (
          <button type="button" className="mk-mhdr__round mk-mhdr__round--salvar" disabled={salvando || !itens.length} aria-label={salvando ? "Salvando…" : "Salvar todos"} title="Salvar todos" onClick={onSalvar} data-testid="lote-salvar-topo">
            {salvando ? <Loader2 size={20} className="animate-spin" aria-hidden /> : <Check size={22} aria-hidden />}
          </button>
        )}
      </div>

      <div className="mk-editor-janela__corpo cadastro-b1 b1ref">
        <MobileSheetPortalCtx.Provider value={alvoFolha}>
          {aberto ? (
            <>
              <FormularioPonto
                key={aberto.tempId}
                layout="registro"
                formId={FORMULARIO_PONTO_DO_LOTE_ID}
                item={aberto}
                coordenadas={aberto.coordenadas}
                suggestedDepositoId={aberto.deposito_origem_id || ""}
                onBatchUpdate={(dados) => {
                  alterar(aberto.tempId, dados);
                  abrir(null);
                }}
                onCancel={() => abrir(null)}
              />
              <div className="mk-editor-lote__acoes">
                <button type="button" className="tb-btn tb-btn-red mk-editor-janela__outra" onClick={() => remover(aberto.tempId)} data-testid="lote-remover-aberto">
                  <Trash2 size={16} aria-hidden /> Tirar do lote
                </button>
                <button type="submit" form={FORMULARIO_PONTO_DO_LOTE_ID} className="tb-btn tb-btn-green mk-editor-janela__outra" data-testid="lote-confirmar-ponto">
                  <Check size={16} aria-hidden /> Confirmar ponto
                </button>
              </div>
            </>
          ) : (
            <>
              {!itens.length && (
                <p className="mk-editor-lote__vazio" data-testid="lote-vazio">
                  {aoLado ? "Clique no mapa para marcar os pontos. Cada clique é um ponto." : "Arraste o mapa até o lugar e toque em Adicionar. Cada toque é um ponto."}
                </p>
              )}

              <fieldset className="mk-editor-lote__comum" disabled={!itens.length || salvando}>
                <legend>Para todos: tipo e nomes em sequência</legend>
                <LancField label="Tipo do ponto">
                  <Select value={comum.valor} onValueChange={(valor) => setComum((c) => ({ ...c, valor }))} aria-label="Tipo para todos">
                    <SelectTrigger className="h-7 text-xs border-0 shadow-none focus:ring-0 bg-transparent"><SelectValue placeholder="Selecione o tipo" /></SelectTrigger>
                    <SelectContent>{tiposPonto.map((t) => <SelectItem key={t.valor} value={t.valor} className="text-xs">{t.categoria}</SelectItem>)}</SelectContent>
                  </Select>
                </LancField>
                <div className="mk-editor-lote__dois">
                  <LancField label="Nome">
                    <Input value={comum.nomeBase} onChange={(e) => setComum((c) => ({ ...c, nomeBase: e.target.value }))} className="h-7 text-xs uppercase border-0 shadow-none focus-visible:ring-0 bg-transparent" aria-label="Nome base" data-testid="lote-nome-base" />
                  </LancField>
                  <LancField label="Sigla">
                    <Input value={comum.siglaBase} onChange={(e) => setComum((c) => ({ ...c, siglaBase: e.target.value }))} className="h-7 text-xs uppercase border-0 shadow-none focus-visible:ring-0 bg-transparent" maxLength={8} aria-label="Sigla base" data-testid="lote-sigla-base" />
                  </LancField>
                </div>
                <button type="button" className="tb-btn tb-btn-gray mk-editor-janela__outra" disabled={!podeAplicar} onClick={aplicar} data-testid="lote-aplicar">
                  <Check size={16} aria-hidden /> Aplicar a todos
                </button>
              </fieldset>

              <ol className="mk-editor-lote__lista" data-testid="lote-lista">
                {itens.map((item, i) => {
                  const falta = conferirPonto(item);
                  return (
                    <li key={item.tempId} className={`mk-editor-lote__item${falta ? " is-pendente" : " is-pronto"}`} data-testid={`lote-item-${i + 1}`}>
                      <button type="button" className="mk-editor-lote__abrir" onClick={() => abrir(item.tempId)} disabled={salvando} aria-label={`Editar ${item.nome || `ponto ${i + 1}`}`}>
                        <b className="mk-editor-lote__num">{i + 1}</b>
                        <span className="mk-editor-lote__texto">
                          <span className="mk-editor-lote__nome">{item.nome || `Ponto ${i + 1}`}{item.sigla ? ` · ${item.sigla}` : ""}</span>
                          <small className={falta && conferido ? "is-erro" : ""}>{falta ? (item.tipo ? `${item.tipo} — ${falta}` : falta) : item.tipo}</small>
                        </span>
                        <Pencil size={16} aria-hidden />
                      </button>
                      <button type="button" className="mk-editor-lote__tirar" onClick={() => remover(item.tempId)} disabled={salvando} aria-label={`Tirar ${item.nome || `o ponto ${i + 1}`} do lote`} title="Tirar do lote">
                        <Trash2 size={16} aria-hidden />
                      </button>
                    </li>
                  );
                })}
              </ol>

              {itens.length > 0 && (
                <button type="button" className="tb-btn tb-btn-green mk-editor-janela__outra" disabled={salvando} onClick={onSalvar} data-testid="lote-salvar">
                  {salvando ? <Loader2 size={16} className="animate-spin" aria-hidden /> : <Check size={16} aria-hidden />}
                  {salvando ? `Salvando ${Math.min(progresso.feitos + 1, progresso.total || itens.length)} de ${progresso.total || itens.length}…` : `Salvar ${itens.length === 1 ? "o ponto" : `os ${itens.length} pontos`}`}
                </button>
              )}
            </>
          )}
        </MobileSheetPortalCtx.Provider>
      </div>
      <div ref={setAlvoFolha} />
    </div>
  );
}
