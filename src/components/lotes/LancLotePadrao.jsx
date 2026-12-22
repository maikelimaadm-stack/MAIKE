import React from "react";
import { Input } from "@/components/ui/input";
import { Lock } from "lucide-react";
import LancField from "@/components/cadastro/base1/LancField";
import { B1DatePicker } from "@/components/cadastro/base1/MgDatePicker";
import { LL_CTL } from "@/components/lotes/LancamentoLoteUi";
import { textoDeLinha } from "@/components/cadastro/base1/B1MenuDeEscolha";
import { useCelular } from "@/components/common/MobileSheet";
import B1Linha, { B1CaixaDeObservacao } from "@/components/cadastro/base1/B1Linha";
import B1LinhaEscolha from "@/components/cadastro/base1/B1LinhaEscolha";
import { t, tn } from "@/lib/i18n";
import { mostrarGravado } from "@/lib/i18n/gravados";

// MODELO BASE1 DO CELULAR: no celular, todas as peças daqui desenham com a linha única (`B1Linha`) dentro do cartão
// do modelo (`.b1l-grupo`), com o título em cima (`.b1l-secao`). No computador fica o desenho de sempre (`mk-mv__*`).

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
export const nomeDaCategoria = (l) => String(l?.categoria_manejo_nome ?? "").trim() || mostrarGravado(String(l?.categoria ?? "").trim() || "SEM CATEGORIA", "categoria");

/**
 * Grupos dos lotes por CATEGORIA DO CADASTRO (D-PROD-435): `{ chave, nome,
 * categoria (oficial), categoriaManejoId, sexo, lotes, total }`, por nome.
 * "BEZERRO MAMANDO" e "BEZERRO 09 A 12 MESES" são duas linhas, mesmo com a
 * mesma categoria oficial por trás.
 * @param {any[]} lotes
 * @param {(lote: any) => boolean} [filtro]
 */
export function agruparPorCategoria(lotes, filtro = (_lote) => true) {
  const filtrados = (lotes || []).filter((l) => Boolean(l) && filtro(l));
  // MAIKE-REBANHO-LOTES-01-R1: se a mesma categoria existir em >1 lote operacional distinto no pasto
  // (ex.: LOTE 13 e LOTE 14 com GARROTE), separa as linhas por lote para seleção inequívoca sem alterar o caso simples.
  /** @type {Map<string, Set<string>>} */
  const lotesPorCat = new Map();
  for (const l of filtrados) {
    const cm = l.categoria_manejo_id ? String(l.categoria_manejo_id) : null;
    const base = cm ? `cm:${cm}` : `cat:${l.categoria || "SEM CATEGORIA"}`;
    const loteOp = String(l.lote_operacional_id ?? "").trim();
    if (!lotesPorCat.has(base)) lotesPorCat.set(base, new Set());
    lotesPorCat.get(base)?.add(loteOp);
  }
  /** @type {Record<string, { chave: string, nome: string, categoria: string, categoriaManejoId: string|null, loteOperacionalId: string|null, sexo: string|null, lotes: any[], total: number }>} */
  const g = {};
  for (const l of filtrados) {
    const cm = l.categoria_manejo_id ? String(l.categoria_manejo_id) : null;
    const base = cm ? `cm:${cm}` : `cat:${l.categoria || "SEM CATEGORIA"}`;
    const separaLote = (lotesPorCat.get(base)?.size ?? 0) > 1;
    const loteOpId = String(l.lote_operacional_id ?? "").trim() || null;
    const loteOpNome = loteOpId ? (String(l.lote_operacional_nome ?? "").trim() || t("livestock.lote", "Lote")) : t("livestock.semLote", "Sem lote");
    const chave = separaLote ? `${base}|lote:${loteOpId ?? ""}` : base;
    const nome = separaLote ? `${nomeDaCategoria(l)} · ${loteOpNome}` : nomeDaCategoria(l);
    (g[chave] ||= { chave, nome, categoria: l.categoria || "SEM CATEGORIA", categoriaManejoId: cm, loteOperacionalId: loteOpId, sexo: l.sexo || null, lotes: [], total: 0 }).lotes.push(l);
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
 * Menor data de entrada/ocupação entre os lotes (AAAA-MM-DD), para bloquear no calendário
 * datas anteriores à presença dos animais no pasto.
 * @param {any[]} lotes
 * @returns {string | undefined}
 */
export function minDataDosLotes(lotes) {
  const datas = [];
  for (const l of lotes || []) {
    if (!l) continue;
    // `l.data_entrada` no modelo pasto×categoria é a data de entrada neste pasto (`ocupacao`),
    // que pode ser posterior à `origens[].data_entrada` (entrada na fazenda).
    if (typeof l.data_entrada === "string" && /^\d{4}-\d{2}-\d{2}/.test(l.data_entrada)) {
      datas.push(l.data_entrada.slice(0, 10));
      continue;
    }
    const origens = Array.isArray(l.origens) ? l.origens : [];
    for (const o of origens) {
      if (typeof o?.data_entrada === "string" && /^\d{4}-\d{2}-\d{2}/.test(o.data_entrada)) {
        datas.push(o.data_entrada.slice(0, 10));
      }
    }
  }
  if (!datas.length) return undefined;
  datas.sort();
  return datas[0];
}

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
  if (!marcados.length) return { erro: t("livestock.marquePeloMenosUmaCategoriaComQuantidade", "Marque pelo menos uma categoria com quantidade"), validos: null };
  const validos = [];
  for (const g of marcados) {
    const texto = String(textoDe(g) ?? "").trim();
    if (texto === "") return { erro: t("livestock.informeAQuantidadeDe", "Informe a quantidade de {{nome}}", { nome: g.nome }), validos: null };
    if (!/^\d+$/.test(texto)) return { erro: t("livestock.aQuantidadeDeTemQueSerUm", "A quantidade de {{nome}} tem que ser um número inteiro de cabeças", { nome: g.nome }), validos: null };
    const quantidade = Number(texto);
    if (quantidade <= 0) return { erro: t("livestock.aQuantidadeDeTemQueSerMaior", "A quantidade de {{nome}} tem que ser maior que zero", { nome: g.nome }), validos: null };
    if (quantidade > Number(g.total)) return { erro: t("livestock.aQuantidadeDePassaDoTotalDa", "A quantidade de {{nome}} passa do total da categoria ({{total}})", { nome: g.nome, total: g.total }), validos: null };
    validos.push({ grupo: g, quantidade });
  }
  return { erro: null, validos };
}

/**
 * Card com a data (ícone de calendário) e, embaixo, o que vier em `children`.
 * D-PROD-567: `max` = hoje da fazenda (sem dia futuro).
 * @param {{ rotulo: string, value: string, onChange: (v: string) => void, min?: string, max?: string, children?: React.ReactNode }} props
 */
export function CardData({ rotulo, value, onChange, min = undefined, max = undefined, children }) {
  const celular = useCelular();
  if (celular) {
    return (
      <div className="b1l-grupo">
        <LancField label={rotulo} required>
          <B1DatePicker value={value} onChange={onChange} min={min} max={max} className={LL_CTL} required />
        </LancField>
        {children}
      </div>
    );
  }
  return (
    <section className="mk-mv__card">
      <div className="mk-mv__data">
        <LancField label={rotulo} required>
          <B1DatePicker value={value} onChange={onChange} min={min} max={max} className={LL_CTL} required />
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
  const celular = useCelular();
  // Poucas opções também são uma linha de escolha com menu (nunca botões lado a lado).
  if (celular) {
    return (
      <div className="b1l-grupo">
        <B1LinhaEscolha
          rotulo={titulo}
          valor={value}
          opcoes={opcoes.map((o) => (typeof o === "string" ? { id: o, rotulo: o } : { id: o.valor, rotulo: o.rotulo }))}
          onEscolher={onChange}
          semPesquisa
        />
      </div>
    );
  }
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
 *   quantidade?: string, onQuantidade?: (v: string) => void, children?: React.ReactNode, semQuantidade?: boolean, testId?: string }} props
 */
export function LinhaCategoria({ verbo, categoria, total, marcada, onMarcar, quantidade, onQuantidade, children, semQuantidade = false, testId = "lt-linha" }) {
  const celular = useCelular();
  const idMarca = React.useId();
  // Linha de item do modelo: a caixa de marcar e o nome à esquerda; marcada, a quantidade "X de total" à direita.
  if (celular) {
    return (
      <>
        <B1Linha
          tipo="item"
          testId={testId}
          className={marcada ? "" : "is-fora"}
          htmlFor={idMarca}
          antes={<input id={idMarca} type="checkbox" className="b1l__marca" aria-label={`${verbo} ${categoria}`} checked={marcada} onChange={(e) => onMarcar(e.target.checked)} />}
          rotulo={typeof categoria === "string" ? textoDeLinha(categoria) : categoria}
          detalhe={marcada ? null : t("livestock.cabecasCurto", "{{n}} cab", { n: total })}
        >
          {marcada && !semQuantidade ? (
            <span className="b1l__com-total">
              <input type="number" inputMode="numeric" min="1" max={total} aria-label={t("livestock.quantidadeDe", "Quantidade de {{categoria}}", { categoria })} value={quantidade}
                onChange={(e) => { const v = cabecasDigitadasNaLinha(e.target.value, total); if (v !== null) onQuantidade(v); }} />
              <span className="b1l__total" aria-readonly="true" aria-label={t("livestock.total4", "total {{total}}", { total })}>{tn("livestock.de3", "de {{total}}", { total })}</span>
            </span>
          ) : undefined}
        </B1Linha>
        {marcada && children ? <div className="b1l__sob">{children}</div> : null}
      </>
    );
  }
  return (
    <div className={`mk-mv__cat-bloco${marcada ? "" : " mk-mv__cat--fora"}`} data-testid={testId}>
      <div className={`mk-mv__cat${marcada ? "" : " mk-mv__cat--fora"}`}>
        {/* D-PROD-568 (item 9): a caixa e o nome num alvo de toque só, de 44 pt — tocar no nome também marca. */}
        <label className="mk-mv__cat-toque">
          <input type="checkbox" className="mk-mv__check" aria-label={`${verbo} ${categoria}`} checked={marcada} onChange={(e) => onMarcar(e.target.checked)} />
          <span className="mk-mv__cat-txt">
            <span className="mk-mv__cat-nome">{typeof categoria === "string" ? textoDeLinha(categoria) : categoria}</span>
            {!marcada && <span className="mk-mv__cat-sub">{total} cab</span>}
          </span>
        </label>
        {marcada && !semQuantidade && (
          <span className="mk-mv__qtd">
            <input type="number" inputMode="numeric" min="1" max={total} aria-label={t("livestock.quantidadeDe", "Quantidade de {{categoria}}", { categoria })} className="mk-mv__qtd-ed" value={quantidade}
              onChange={(e) => { const v = cabecasDigitadasNaLinha(e.target.value, total); if (v !== null) onQuantidade(v); }} />
            <span className="mk-mv__de">{t("livestock.de2", "de")}</span>
            <span className="mk-mv__qtd-max" aria-readonly="true" aria-label={t("livestock.total4", "total {{total}}", { total })}><Lock size={12} aria-hidden />{total}</span>
          </span>
        )}
      </div>
      {marcada && children ? <div className="mk-lt__sob">{children}</div> : null}
    </div>
  );
}

/**
 * Linha de ITEM de lista dentro do lançamento (categoria com peso, lote de estoque com quantidade): o nome e, embaixo,
 * o detalhe; à direita, a caixa de digitar que vier em `children` (com "de total" quando há `total`) ou o `valor` só
 * de leitura. No celular é a linha única do modelo (`B1Linha`, tipo "item"); no computador, o `mk-mv__cat` de sempre.
 * @param {{ nome: React.ReactNode, sub?: React.ReactNode, subClasse?: string, alerta?: boolean, valor?: React.ReactNode,
 *   total?: React.ReactNode, totalRotulo?: string, unidade?: string, className?: string, testId?: string, children?: React.ReactNode }} props
 *   `unidade`: no celular, a unidade do número digitado, ao lado do valor ("0,00 kg").
 */
export function LinhaItem({ nome, sub = null, subClasse = "mk-mv__cat-sub", alerta = false, valor = undefined, total = undefined, totalRotulo = undefined, unidade = undefined, className = "", testId = undefined, children = undefined }) {
  const celular = useCelular();
  const nomeEscrito = typeof nome === "string" ? textoDeLinha(nome) : nome;
  if (celular) {
    return (
      <B1Linha tipo="item" testId={testId} rotulo={nomeEscrito} detalhe={sub} detalheAlerta={alerta} valor={children === undefined ? valor : undefined} unidade={unidade} cinza>
        {children === undefined ? undefined : total === undefined ? children : (
          <span className="b1l__com-total">
            {children}
            <span className="b1l__total" aria-readonly="true" aria-label={totalRotulo}>{tn("livestock.de3", "de {{total}}", { total })}</span>
          </span>
        )}
      </B1Linha>
    );
  }
  return (
    <div className={`mk-mv__cat${className ? ` ${className}` : ""}`} data-testid={testId}>
      <span className="mk-mv__cat-txt">
        <span className="mk-mv__cat-nome">{nomeEscrito}</span>
        {sub ? <span className={subClasse}>{sub}</span> : null}
      </span>
      {children === undefined ? (
        <span className="mk-mv__cat-total">{valor}</span>
      ) : total === undefined ? (
        children
      ) : (
        <span className="mk-mv__qtd">
          {children}
          <span className="mk-mv__de">{t("livestock.de2", "de")}</span>
          <span className="mk-mv__qtd-max" aria-readonly="true" aria-label={totalRotulo}><Lock size={12} aria-hidden />{total}</span>
        </span>
      )}
    </div>
  );
}

/**
 * Linha de CHAVE (liga/desliga) dos lançamentos de lote. No celular é a linha única do modelo; no computador, o
 * `<label>` de sempre com a classe dele.
 * @param {{ rotulo: React.ReactNode, obrigatorio?: boolean, classeNoComputador: string, children: React.ReactNode }} props
 */
export function LinhaChave({ rotulo, obrigatorio = false, classeNoComputador, children }) {
  const celular = useCelular();
  if (celular) return <B1Linha rotulo={rotulo} obrigatorio={obrigatorio} tipo="chave">{children}</B1Linha>;
  return (
    <label className={classeNoComputador}>
      <span>{rotulo}{obrigatorio ? <> <span className="req">*</span></> : null}</span>
      {children}
    </label>
  );
}

/** Rodapé do card de categorias: "Rótulo ........ valor". */
export function Resumo({ rotulo, children, testId }) {
  const celular = useCelular();
  if (celular) return <B1Linha rotulo={rotulo} valor={children} cinza testId={testId} />;
  return <div className="mk-mv__resumo" data-testid={testId}><span>{rotulo}</span><strong>{children}</strong></div>;
}

/**
 * D-PROD-451 — cartão branco do padrão dos lançamentos de lote, para os registros que dependem de outro
 * (tarefa, cocho, bebedouro, forragem, identificador…): título opcional no mesmo cinza do "Categorias"
 * da Pesagem, os campos empilhados com 8 px, e `acao` opcional à direita do título.
 * @param {{ titulo?: React.ReactNode, acao?: React.ReactNode, className?: string, testId?: string, children?: React.ReactNode }} props
 */
export function Cartao({ titulo, acao, className = "", testId, children }) {
  const celular = useCelular();
  if (celular) {
    return (
      <>
        {titulo || acao ? (
          <div className={`b1l-secao${acao ? " b1l-secao--acao" : ""}`}>
            <span>{titulo}</span>
            {acao}
          </div>
        ) : null}
        <div className="b1l-grupo" data-testid={testId}>{children}</div>
      </>
    );
  }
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
 * O cartão simples dos lançamentos de lote (título opcional e o conteúdo). No celular é o cartão do modelo, com o
 * título em cima; no computador, o `section.mk-mv__card` de sempre, com o título dentro.
 * @param {{ titulo?: React.ReactNode, className?: string, children?: React.ReactNode, [k: string]: any }} props
 */
export function CartaoSimples({ titulo = null, className = "", children, ...resto }) {
  const celular = useCelular();
  if (celular) {
    return (
      <>
        {titulo ? <div className="b1l-secao">{titulo}</div> : null}
        <div className="b1l-grupo" {...resto}>{children}</div>
      </>
    );
  }
  return (
    <section className={`mk-mv__card${className ? ` ${className}` : ""}`} {...resto}>
      {titulo ? <div className="mk-mv__card-tit">{titulo}</div> : null}
      {children}
    </section>
  );
}

/**
 * D-PROD-451 — texto de apoio dentro do cartão (cinza, letra pequena); `alerta` deixa em amarelo.
 * @param {{ alerta?: boolean, testId?: string, children?: React.ReactNode }} props
 */
export function Nota({ alerta = false, testId, children, ...resto }) {
  const celular = useCelular();
  if (celular) return <p className={`b1l-apoio${alerta ? " is-alerta" : ""}`} data-testid={testId} {...resto}>{children}</p>;
  return <p className={`mk-lt__nota${alerta ? " mk-lt__nota--alerta" : ""}`} data-testid={testId} {...resto}>{children}</p>;
}

/**
 * Card de Observações. No computador, o campo de uma linha ("Opcional"); no celular, o texto longo do modelo
 * (várias linhas, cresce sozinho, com "Recolher").
 */
export function CardObservacoes({ value, onChange }) {
  const celular = useCelular();
  if (celular) {
    return (
      <div className="b1l-grupo">
        <LancField label={t("common.observacoes", "Observações")}>
          <B1CaixaDeObservacao value={value} onChange={onChange} aria-label={t("common.observacoes", "Observações")} noComputador={null} />
        </LancField>
      </div>
    );
  }
  return (
    <section className="mk-mv__card">
      <LancField label={t("common.observacoes", "Observações")}>
        <Input value={value} onChange={(e) => onChange(e.target.value)} className={LL_CTL} placeholder={t("livestock.opcional", "Opcional")} />
      </LancField>
    </section>
  );
}

/** Número > 0 ou `null`. */
export const positivo = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};
