import React from "react";
import { Input } from "@/components/ui/input";
import { Calendar, Lock } from "lucide-react";
import LancField from "@/components/cadastro/base1/LancField";
import { LL_CTL } from "@/components/lotes/LancamentoLoteUi";

/**
 * D-PROD-434 — peças do padrão visual do Mover (D-PROD-432) para os demais
 * lançamentos de lote: card da data, linha de categoria "X de 🔒Y", botões de
 * escolha (verdes quando marcados) e observações. Usam as classes `mk-mv__*`.
 */

/**
 * Categorias dos lotes: `{ categoria, lotes, total }`, em ordem alfabética.
 * @param {any[]} lotes
 * @param {(lote: any) => boolean} [filtro]
 */
export function agruparPorCategoria(lotes, filtro = (_lote) => true) {
  /** @type {Record<string, { categoria: string, lotes: any[], total: number }>} */
  const g = {};
  for (const l of lotes || []) {
    if (!l || !filtro(l)) continue;
    const cat = l.categoria || "SEM CATEGORIA";
    (g[cat] ||= { categoria: cat, lotes: [], total: 0 }).lotes.push(l);
    g[cat].total += Number(l.quantidade_cabecas) || 0;
  }
  return Object.keys(g).sort().map((k) => g[k]);
}

/**
 * Card com a data (ícone de calendário) e, embaixo, o que vier em `children`.
 * @param {{ rotulo: string, value: string, onChange: (v: string) => void, children?: React.ReactNode }} props
 */
export function CardData({ rotulo, value, onChange, children }) {
  return (
    <section className="mk-mv__card">
      <div className="mk-mv__data">
        <LancField label={rotulo} required>
          <Input type="date" value={value} onChange={(e) => onChange(e.target.value)} className={LL_CTL} required />
        </LancField>
        <Calendar size={18} className="mk-mv__data-ic" aria-hidden />
      </div>
      {children}
    </section>
  );
}

/** Botões de escolha única (radiogroup), verdes quando marcados. */
export function Escolhas({ titulo, opcoes, value, onChange }) {
  return (
    <div className="mk-lt__grupo">
      <div className="mk-mv__card-tit">{titulo}</div>
      <div className="mk-mv__setores mk-lt__chips" role="radiogroup" aria-label={titulo}>
        {opcoes.map((o) => (
          <button key={o} type="button" role="radio" aria-checked={value === o} className={`mk-mv__setor${value === o ? " is-on" : ""}`} onClick={() => onChange(o)}>
            {o}
          </button>
        ))}
      </div>
    </div>
  );
}

/**
 * Linha de categoria: caixa de marcar; marcada mostra "quantidade de 🔒total"
 * (e `children` embaixo); desmarcada fica apagada com "N cab".
 * @param {{ verbo: string, categoria: string, total: number, marcada: boolean, onMarcar: (sim: boolean) => void,
 *   quantidade?: string, onQuantidade?: (v: string) => void, children?: React.ReactNode, semQuantidade?: boolean }} props
 */
export function LinhaCategoria({ verbo, categoria, total, marcada, onMarcar, quantidade, onQuantidade, children, semQuantidade = false }) {
  return (
    <div className={`mk-mv__cat-bloco${marcada ? "" : " mk-mv__cat--fora"}`} data-testid="lt-linha">
      <div className={`mk-mv__cat${marcada ? "" : " mk-mv__cat--fora"}`}>
        <input type="checkbox" className="mk-mv__check" aria-label={`${verbo} ${categoria}`} checked={marcada} onChange={(e) => onMarcar(e.target.checked)} />
        <span className="mk-mv__cat-txt">
          <span className="mk-mv__cat-nome">{categoria}</span>
          {!marcada && <span className="mk-mv__cat-sub">{total} cab</span>}
        </span>
        {marcada && !semQuantidade && (
          <span className="mk-mv__qtd">
            <input type="number" inputMode="numeric" min="1" max={total} aria-label={`Quantidade de ${categoria}`} className="mk-mv__qtd-ed" value={quantidade}
              onChange={(e) => { const v = e.target.value; if (v === "" || parseFloat(v) <= total) onQuantidade(v); }} />
            <span className="mk-mv__de">de</span>
            <span className="mk-mv__qtd-max" aria-readonly="true" aria-label={`total ${total}`}><Lock size={12} aria-hidden />{total}</span>
          </span>
        )}
      </div>
      {marcada && children ? <div className="mk-lt__sob">{children}</div> : null}
    </div>
  );
}

/** Rodapé do card de categorias: "Rótulo ........ valor". */
export function Resumo({ rotulo, children, testId }) {
  return <div className="mk-mv__resumo" data-testid={testId}><span>{rotulo}</span><strong>{children}</strong></div>;
}

/** Card de Observações (campo de uma linha, "Opcional"). */
export function CardObservacoes({ value, onChange }) {
  return (
    <section className="mk-mv__card">
      <LancField label="Observações">
        <Input value={value} onChange={(e) => onChange(e.target.value)} className={LL_CTL} placeholder="Opcional" />
      </LancField>
    </section>
  );
}

/** Número > 0 ou `null`. */
export const positivo = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};
