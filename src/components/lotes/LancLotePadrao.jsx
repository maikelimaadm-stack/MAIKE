import React from "react";
import { Input } from "@/components/ui/input";
import { Lock } from "lucide-react";
import LancField from "@/components/cadastro/base1/LancField";
import { B1DatePicker } from "@/components/cadastro/base1/MgDatePicker";
import { LL_CTL } from "@/components/lotes/LancamentoLoteUi";

/**
 * D-PROD-434 — peças do padrão visual do Mover (D-PROD-432) para os demais
 * lançamentos de lote: card da data, linha de categoria "X de 🔒Y", botões de
 * escolha (verdes quando marcados) e observações. Usam as classes `mk-mv__*`.
 */

/**
 * D-PROD-435 — o nome que a pessoa cadastrou (Categoria de Manejo); sem ela, a
 * categoria oficial (dado antigo). Nunca os dois juntos.
 * @param {any} l
 */
export const nomeDaCategoria = (l) => String(l?.categoria_manejo_nome ?? "").trim() || String(l?.categoria ?? "").trim() || "SEM CATEGORIA";

/**
 * Grupos dos lotes por CATEGORIA DO CADASTRO (D-PROD-435): `{ chave, nome,
 * categoria (oficial), categoriaManejoId, sexo, lotes, total }`, por nome.
 * "BEZERRO MAMANDO" e "BEZERRO 09 A 12 MESES" são duas linhas, mesmo com a
 * mesma categoria oficial por trás.
 * @param {any[]} lotes
 * @param {(lote: any) => boolean} [filtro]
 */
export function agruparPorCategoria(lotes, filtro = (_lote) => true) {
  /** @type {Record<string, { chave: string, nome: string, categoria: string, categoriaManejoId: string|null, sexo: string|null, lotes: any[], total: number }>} */
  const g = {};
  for (const l of lotes || []) {
    if (!l || !filtro(l)) continue;
    const cm = l.categoria_manejo_id ? String(l.categoria_manejo_id) : null;
    const chave = cm ? `cm:${cm}` : `cat:${l.categoria || "SEM CATEGORIA"}`;
    (g[chave] ||= { chave, nome: nomeDaCategoria(l), categoria: l.categoria || "SEM CATEGORIA", categoriaManejoId: cm, sexo: l.sexo || null, lotes: [], total: 0 }).lotes.push(l);
    g[chave].total += Number(l.quantidade_cabecas) || 0;
  }
  return Object.values(g).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
}

/** Ids dos lotes (posições) dos grupos. @param {Array<{ lotes: any[] }>} grupos */
export const idsDosGrupos = (grupos) => [...new Set(grupos.flatMap((g) => g.lotes.map((l) => String(l.id)).filter(Boolean)))];

/**
 * Duas linhas marcadas da MESMA categoria oficial com quantidade parcial: o
 * servidor baixa por categoria oficial e não saberia de qual das duas tirar.
 * Devolve os nomes, ou `null` quando está tudo certo.
 * @param {Array<{ categoria: string, nome: string, total: number }>} grupos
 * @param {(g: any) => number} quantidade
 */
export const mesmaFaixaParcial = (grupos, quantidade) => {
  for (const g of grupos) {
    const irmaos = grupos.filter((x) => x.categoria === g.categoria);
    if (irmaos.length > 1 && irmaos.some((x) => quantidade(x) < x.total)) return irmaos.map((x) => x.nome);
  }
  return null;
};

/**
 * D-PROD-567 (item 2): o campo de cabeças da linha só aceita número INTEIRO, de 0 até o total — a mesma regra de
 * `quantidadeDeCabecasDigitada` do Mover (D-PROD-538), sem importar o formulário do Mover para cá. "" limpa; decimal,
 * negativo, "1e1" ou acima do total → null (o campo fica como estava).
 * @param {string} texto @param {number} total @returns {string|null}
 */
export const cabecasDigitadasNaLinha = (texto, total) => {
  const v = String(texto ?? "").trim();
  if (v === "") return "";
  if (!/^\d+$/.test(v)) return null;
  return Number(v) <= Number(total) ? String(Number(v)) : null;
};

/**
 * D-PROD-567 (item 2, a D-PROD-538 nas linhas de Morte e Saída) — confere as quantidades das linhas marcadas antes de
 * enviar: só número INTEIRO de cabeças, maior que zero e até o total da categoria. Linha marcada sem quantidade não é
 * mais descartada em silêncio e "2,5" não vira 2: recusa com aviso e nada é enviado.
 * @param {Array<{ chave: string, nome: string, total: number }>} marcados
 * @param {(g: any) => unknown} textoDe  o que foi digitado na linha
 * @returns {{ erro: string, validos: null } | { erro: null, validos: Array<{ grupo: any, quantidade: number }> }}
 */
export function conferirQuantidadesMarcadas(marcados, textoDe) {
  if (!marcados.length) return { erro: "Marque pelo menos uma categoria com quantidade", validos: null };
  const validos = [];
  for (const g of marcados) {
    const texto = String(textoDe(g) ?? "").trim();
    if (texto === "") return { erro: `Informe a quantidade de ${g.nome}`, validos: null };
    if (!/^\d+$/.test(texto)) return { erro: `A quantidade de ${g.nome} tem que ser um número inteiro de cabeças`, validos: null };
    const quantidade = Number(texto);
    if (quantidade <= 0) return { erro: `A quantidade de ${g.nome} tem que ser maior que zero`, validos: null };
    if (quantidade > Number(g.total)) return { erro: `A quantidade de ${g.nome} passa do total da categoria (${g.total})`, validos: null };
    validos.push({ grupo: g, quantidade });
  }
  return { erro: null, validos };
}

/**
 * Card com a data (ícone de calendário) e, embaixo, o que vier em `children`.
 * D-PROD-567: `max` = hoje da fazenda (sem dia futuro).
 * @param {{ rotulo: string, value: string, onChange: (v: string) => void, max?: string, children?: React.ReactNode }} props
 */
export function CardData({ rotulo, value, onChange, max = undefined, children }) {
  return (
    <section className="mk-mv__card">
      <div className="mk-mv__data">
        <LancField label={rotulo} required>
          <B1DatePicker value={value} onChange={onChange} max={max} className={LL_CTL} required />
        </LancField>
      </div>
      {children}
    </section>
  );
}

/**
 * Botões de escolha única (radiogroup), verdes quando marcados. Opção é um
 * texto ou `{ valor, rotulo }`.
 * @param {{ titulo: string, opcoes: Array<string | { valor: string, rotulo: string }>, value: string, onChange: (v: string) => void }} props
 */
export function Escolhas({ titulo, opcoes, value, onChange }) {
  return (
    <div className="mk-lt__grupo">
      <div className="mk-mv__card-tit">{titulo}</div>
      <div className="mk-mv__setores mk-lt__chips" role="radiogroup" aria-label={titulo}>
        {opcoes.map((o) => {
          const valor = typeof o === "string" ? o : o.valor;
          const rotulo = typeof o === "string" ? o : o.rotulo;
          return (
            <button key={valor} type="button" role="radio" aria-checked={value === valor} className={`mk-mv__setor${value === valor ? " is-on" : ""}`} onClick={() => onChange(valor)}>
              {rotulo}
            </button>
          );
        })}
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
        {/* D-PROD-568 (item 9): a caixa e o nome num alvo de toque só, de 44 pt — tocar no nome também marca. */}
        <label className="mk-mv__cat-toque">
          <input type="checkbox" className="mk-mv__check" aria-label={`${verbo} ${categoria}`} checked={marcada} onChange={(e) => onMarcar(e.target.checked)} />
          <span className="mk-mv__cat-txt">
            <span className="mk-mv__cat-nome">{categoria}</span>
            {!marcada && <span className="mk-mv__cat-sub">{total} cab</span>}
          </span>
        </label>
        {marcada && !semQuantidade && (
          <span className="mk-mv__qtd">
            <input type="number" inputMode="numeric" min="1" max={total} aria-label={`Quantidade de ${categoria}`} className="mk-mv__qtd-ed" value={quantidade}
              onChange={(e) => { const v = cabecasDigitadasNaLinha(e.target.value, total); if (v !== null) onQuantidade(v); }} />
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

/**
 * D-PROD-451 — cartão branco do padrão dos lançamentos de lote, para os registros que dependem de outro
 * (tarefa, cocho, bebedouro, forragem, identificador…): título opcional no mesmo cinza do "Categorias"
 * da Pesagem, os campos empilhados com 8 px, e `acao` opcional à direita do título.
 * @param {{ titulo?: React.ReactNode, acao?: React.ReactNode, className?: string, testId?: string, children?: React.ReactNode }} props
 */
export function Cartao({ titulo, acao, className = "", testId, children }) {
  return (
    <section className={`mk-mv__card mk-lt__cartao${className ? ` ${className}` : ""}`} data-testid={testId}>
      {titulo || acao ? (
        <div className="mk-lt__cartao-cab">
          {titulo ? <div className="mk-mv__card-tit">{titulo}</div> : <span />}
          {acao}
        </div>
      ) : null}
      <div className="mk-lt__cartao-corpo">{children}</div>
    </section>
  );
}

/**
 * D-PROD-451 — texto de apoio dentro do cartão (cinza, letra pequena); `alerta` deixa em amarelo.
 * @param {{ alerta?: boolean, testId?: string, children?: React.ReactNode }} props
 */
export function Nota({ alerta = false, testId, children }) {
  return <p className={`mk-lt__nota${alerta ? " mk-lt__nota--alerta" : ""}`} data-testid={testId}>{children}</p>;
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
