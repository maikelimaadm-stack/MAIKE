import React, { useEffect, useRef } from "react";
import { ICONE_DA_ACAO, ICONE_DO_CONTROLE } from "@/lib/icones/iconesDoSistema";
import { cn } from "@/lib/utils";
import { useCelular } from "@/components/common/MobileSheet";
import { IconBtn, MgCheck } from "./Base1Ui";
import { useListaAosPoucos } from "./listaAosPoucos";
import { selectClickOf, ehToqueDuplo, useBlockNativeTextSelection } from "./selectClick";
import {
  ConfiguracaoCamposCardsB1Dialog,
  ConfiguracaoLayoutCardsB1Dialog,
} from "./ConfiguracaoCardsB1Dialogs";
import { t } from "@/lib/i18n";

// D-PROD-570 (R17): os ícones vêm da biblioteca única (o mesmo desenho de antes).
const Check = ICONE_DO_CONTROLE.marcado.web;
const ChevronRight = ICONE_DO_CONTROLE.seguinte.web;
const LayoutGrid = ICONE_DA_ACAO.layoutDosCartoes.web;
const ListChecks = ICONE_DA_ACAO.camposDaLista.web;

const initials = (s) =>
  String(s || "")
    .replace(/[^\p{L}\p{N} ]/gu, "")
    .trim()
    .slice(0, 3)
    .toUpperCase() || "—";

const gridCls = {
  1: "grid-cols-1",
  2: "md:grid-cols-2",
  3: "md:grid-cols-2 xl:grid-cols-3",
  4: "md:grid-cols-2 xl:grid-cols-4",
};

/** Valor que não diz nada: não entra no detalhe da linha. */
const SEM_VALOR = new Set(["", "–", "-", "—"]);

/** Coluna de número (a que a tabela alinha à direita): é dela o valor à direita da linha. */
const ehNumero = (/** @type {{ align?: string; filterKind?: string }} */ c) => c.align === "right" || c.filterKind === "num";

/** Número, data e Sim/Não sozinhos não dizem de quê: no detalhe vão com o rótulo da coluna na frente. */
const pedeRotulo = (/** @type {{ align?: string; filterKind?: string }} */ c, /** @type {string} */ v) =>
  ehNumero(c) || !/\p{L}/u.test(v) || /^(sim|não)$/i.test(v);

/** Coluna de situação: a única que entra desenhada no detalhe da linha. */
const ehSituacao = (/** @type {{ id: string; cellKind?: string }} */ c) =>
  Boolean(c.cellKind) || /^(situacao|status|ativo)$/.test(c.id);

/**
 * "Rótulo valor" curto não quebra no meio (espaços que não quebram); texto comprido quebra normalmente.
 * @param {string} rotulo
 * @param {string} valor
 */
const comRotulo = (rotulo, valor) => {
  const junto = `${rotulo} ${valor}`.trim();
  return junto.length <= 28 ? junto.replace(/ /g, "\u00A0") : junto;
};

/**
 * A lista em cartões. No celular (D-PROD-497) os mesmos registros viram **linhas**, no modelo do aparelho: o nome, o
 * detalhe embaixo (os campos escolhidos e, por último, o código, separados por "·"), o valor à direita (o primeiro
 * campo de número entre os escolhidos, com o rótulo dele) e a setinha, que abre o registro com um toque. Tocar na
 * linha continua marcando e dois toques continuam abrindo (D-PROD-86). O selo não aparece nas linhas: no lugar dele, um
 * ponto na cor do registro, que vira o círculo verde com o visto quando a linha está marcada (D-PROD-525).
 *
 * @param {object} props
 * @param {object[]} props.rows
 * @param {Array<{ id: string; label: string; align?: string; filterKind?: string; cellKind?: string }>} props.columns
 * @param {string[]} props.fields
 * @param {1|2|3|4} props.perRow
 * @param {boolean} [props.loading]
 * @param {(row: object) => void} [props.onOpen]
 * @param {Set<string>} props.selected
 * @param {(id: string, mod: { ctrl: boolean; shift: boolean }) => void} props.onSelectClick
 * @param {(id: string) => void} [props.onToggle]
 * @param {(row: object, colId: string) => string} props.getFieldValue
 * @param {(row: object, colId: string) => import('react').ReactNode} [props.renderCell]
 * @param {(row: object) => string} [props.rowKey]
 * @param {string} [props.titleColId]
 * @param {string} [props.codeColId]
 * @param {(item: object) => boolean} [props.isInactive] mostra a tag "Inativo" ao lado do código
 * @param {string} [props.emptyText]
 * @param {() => void} [props.onClearFilters]
 * @param {(row: object) => import('react').ReactNode} [props.renderAcoesDaLinha] opt-in (D-PROD-232): o botão ⚡ das ações
 *   do card, no topo, ao lado da caixa de marcar
 * @param {(row: object) => ({ texto: string, cor?: string } | null)} [props.avatar] opt-in (D-PROD-237): o selo do card
 *   (texto e cor) — padrão: as 3 primeiras letras do título, na cor de destaque
 * @param {(row: object) => import('react').ReactNode} [props.subtitle] opt-in (D-PROD-237): a linha abaixo do título —
 *   padrão: "<rótulo do código> <código>"
 * @param {(row: object, anterior: object|null) => import('react').ReactNode} [props.separador] opt-in (D-PROD-394): uma
 *   faixa na largura toda ANTES do card (título de grupo), quando devolve algo. A tela entrega as linhas já na ordem.
 * @param {(row: object) => import('react').ReactNode} [props.corpo] opt-in (D-PROD-267): o corpo do card desenhado pela
 *   tela (no lugar do selo, título, subtítulo e campos); o card continua com a seleção, o abrir e o ⚡ do motor
 * @param {(row: object) => string | null} [props.nota] opt-in (D-PROD-735): no celular, um aviso curto embaixo do
 *   detalhe da linha, por inteiro (o detalhe corta numa linha só)
 */
export function Base1Cards({
  rows,
  columns,
  fields,
  perRow,
  loading,
  onOpen,
  selected,
  onSelectClick,
  onToggle,
  getFieldValue,
  renderCell,
  rowKey,
  titleColId,
  codeColId,
  isInactive,
  emptyText = t("common.nenhumRegistroEncontrado", "Nenhum registro encontrado"),
  onClearFilters,
  renderAcoesDaLinha = undefined,
  avatar = undefined,
  subtitle = undefined,
  corpo = undefined,
  separador = undefined,
  nota = undefined,
}) {
  const celular = useCelular();
  const comAcoes = typeof renderAcoesDaLinha === "function";
  const byKey = new Map(columns.map((c) => [c.id, c]));
  const idOf = rowKey ?? ((r) => String(r.id));
  const titleCol =
    (titleColId && byKey.get(titleColId)) ||
    byKey.get("nome") ||
    byKey.get("name") ||
    byKey.get("descricao") ||
    columns.find((c) => c.id !== codeColId) ||
    columns[0];
  const codeCol = (codeColId && byKey.get(codeColId)) || byKey.get("numero") || byKey.get("code");
  const shown = fields
    .map((k) => byKey.get(k))
    .filter((c) => c && c !== titleCol && c !== codeCol);

  const refs = useRef(/** @type {Record<string, HTMLDivElement | null>} */ ({}));
  const listRef = useRef(/** @type {HTMLDivElement|null} */ (null));
  useBlockNativeTextSelection(listRef);

  // Rola até o selecionado só quando a seleção vem de fora (ex.: voltar do
  // registro). Quando a pessoa toca/clica num card, a lista NÃO se mexe: antes
  // ela pulava para o PRIMEIRO selecionado e o próximo toque caía em outro card.
  const selecaoPeloCard = useRef(false);
  const marcarSelecaoPeloCard = () => {
    selecaoPeloCard.current = true;
  };
  useEffect(() => {
    if (selecaoPeloCard.current) {
      selecaoPeloCard.current = false;
      return;
    }
    const ids = [...selected];
    const alvo = ids[ids.length - 1];
    if (alvo) refs.current[alvo]?.scrollIntoView({ block: "nearest" });
  }, [selected]);
  const [marcado] = selected.size === 1 ? selected : [];
  const { aVista, fim } = useListaAosPoucos(rows, marcado === undefined ? -1 : rows.findIndex((r) => idOf(r) === marcado));

  if (loading && !rows.length) {
    return (
      <div className="cadastro-b1 mg-empty-state" role="status" aria-live="polite">
        {t("common.carregando", "Carregando…")}
      </div>
    );
  }
  if (!rows.length) {
    return (
      <div className="cadastro-b1 mg-empty-state">
        {emptyText}
        {onClearFilters ? (
          <button type="button" className="mk-vazio__limpar" onClick={onClearFilters}>
            {t("common.limparFiltros", "Limpar filtros")}
          </button>
        ) : null}
      </div>
    );
  }

  const text = (col, r) => {
    if (renderCell) {
      const node = renderCell(r, col.id);
      if (node != null && typeof node !== "object") return String(node);
    }
    return getFieldValue(r, col.id) || "–";
  };

  /** Toque/clique no registro: dois toques abrem; um marca (no toque, marca ou desmarca). */
  const aoClicar = (/** @type {React.MouseEvent} */ e, /** @type {object} */ r, /** @type {string} */ id) => {
    if (ehToqueDuplo(e, id)) {
      onOpen?.(r);
      return;
    }
    marcarSelecaoPeloCard();
    onSelectClick(id, selectClickOf(e));
  };
  const aoTeclar = (/** @type {React.KeyboardEvent} */ e, /** @type {object} */ r, /** @type {string} */ id) => {
    if (e.target instanceof HTMLInputElement) return;
    // Enter/Espaço no ⚡, na setinha ou num item de menu (que borbulha pelo portal) não abre nem marca o registro.
    if (e.target instanceof HTMLButtonElement) return;
    if (e.key === "Enter") {
      e.preventDefault();
      onOpen?.(r);
    } else if (e.key === " ") {
      e.preventDefault();
      marcarSelecaoPeloCard();
      onSelectClick(id, selectClickOf(e));
    }
  };
  const semBorbulhar = (/** @type {React.SyntheticEvent} */ e) => e.stopPropagation();

  if (celular) {
    const comCorpo = typeof corpo === "function";
    const valorCol = comCorpo ? undefined : shown.find(ehNumero);
    const doDetalhe = shown.filter((c) => c !== valorCol);
    // Um bloco de cantos redondos por grupo: a faixa de grupo (quando a tela tem) abre um bloco novo.
    /** @type {Array<{ faixa: import('react').ReactNode, linhas: object[] }>} */
    const blocos = [];
    aVista.forEach((r, indice) => {
      const faixa = separador ? separador(r, indice > 0 ? rows[indice - 1] : null) : null;
      const temFaixa = faixa != null && faixa !== false;
      if (temFaixa || !blocos.length) blocos.push({ faixa: temFaixa ? faixa : null, linhas: [] });
      blocos[blocos.length - 1].linhas.push(r);
    });
    return (
      <div ref={listRef} className="mg-b1-cards-grid ds-lista" role="listbox" aria-multiselectable data-testid="b1-linhas">
        {blocos.map((bloco) => (
          <React.Fragment key={idOf(bloco.linhas[0])}>
            {bloco.faixa != null ? (
              <div className="ds-lista__faixa min-w-0" role="presentation" data-testid="b1-card-separador">
                {bloco.faixa}
              </div>
            ) : null}
            <div className="ds-lista__bloco" role="presentation">
              {bloco.linhas.map((r) => {
                const id = idOf(r);
                const on = selected.has(id);
                const tt = titleCol ? text(titleCol, r) : "";
                const nome = typeof tt === "string" && tt ? tt : id;
                const code = codeCol ? text(codeCol, r) : "";
                const sub = subtitle ? subtitle(r) : null;
                /** @type {import('react').ReactNode[]} */
                const partes = [];
                if (sub != null && sub !== "") partes.push(sub);
                for (const c of doDetalhe) {
                  const v = String(text(c, r) ?? "").trim();
                  if (SEM_VALOR.has(v)) continue;
                  // A situação entra desenhada, como na tabela (o ponto de Ativo, a etiqueta de Cancelado ou Excluído);
                  // as outras etiquetas viram texto, para a linha não ficar carregada.
                  const desenho = renderCell && ehSituacao(c) ? renderCell(r, c.id) : null;
                  if (React.isValidElement(desenho)) {
                    partes.push(
                      <span className="ds-linha__desenho" key={c.id}>
                        {pedeRotulo(c, v) ? `${c.label}\u00A0` : null}
                        {desenho}
                      </span>,
                    );
                  } else partes.push(pedeRotulo(c, v) ? comRotulo(c.label, v) : v);
                }
                // O código vai por último: quando o espaço acaba, quem fica são os campos que a pessoa escolheu.
                if ((sub == null || sub === "") && code && !SEM_VALOR.has(code)) partes.push(comRotulo(codeCol?.label ?? "", code));
                const valorTexto = valorCol ? String(text(valorCol, r) ?? "").trim() : "";
                const temValor = Boolean(valorCol) && !SEM_VALOR.has(valorTexto);
                const valorDesenhado = temValor && renderCell ? renderCell(r, /** @type {{ id: string }} */ (valorCol).id) : null;
                // A marca à esquerda (D-PROD-525): o ponto na cor do registro (a que a tela dá ao selo; sem ela, o
                // verde do sistema) e, com a linha marcada, o círculo verde com o visto no lugar do ponto.
                const corDaMarca = avatar ? avatar(r)?.cor : undefined;
                return (
                  <div
                    key={id}
                    ref={(el) => {
                      refs.current[id] = el;
                    }}
                    data-testid="b1-card"
                    role="option"
                    tabIndex={0}
                    aria-selected={on}
                    className={cn("ds-linha", on && "is-selected")}
                    onClick={(e) => aoClicar(e, r, id)}
                    onDoubleClick={() => onOpen?.(r)}
                    onKeyDown={(e) => aoTeclar(e, r, id)}
                  >
                    <span className="ds-linha__marca" data-testid="b1-linha-marca" aria-hidden>
                      {on ? (
                        <span className="ds-linha__visto">
                          <Check className="h-3 w-3" strokeWidth={3} />
                        </span>
                      ) : (
                        <span className="ds-linha__ponto" style={corDaMarca ? { backgroundColor: corDaMarca } : undefined} />
                      )}
                    </span>
                    {comCorpo ? (
                      <div className="ds-linha__texto ds-linha__corpo" data-testid="b1-card-corpo">
                        {corpo(r)}
                      </div>
                    ) : (
                      <span className="ds-linha__texto">
                        <span className="ds-linha__titulo">
                          <span className="ds-linha__nome">{tt}</span>
                          {isInactive?.(r) ? <span className="b1-tag-inativo">{t("common.inativo", "Inativo")}</span> : null}
                        </span>
                        {partes.length ? (
                          <span className="ds-linha__detalhe" data-testid="b1-linha-detalhe">
                            {partes.map((parte, i) => (
                              <React.Fragment key={i}>
                                {i > 0 ? " · " : null}
                                {parte}
                              </React.Fragment>
                            ))}
                          </span>
                        ) : null}
                        {nota?.(r) ? <span className="ds-linha__nota" data-testid="b1-linha-nota">{nota(r)}</span> : null}
                      </span>
                    )}
                    {temValor ? (
                      <span className="ds-linha__valor" data-testid="b1-linha-valor">
                        <span className="ds-linha__numero">{valorDesenhado ?? valorTexto}</span>
                        <span className="ds-linha__rotulo">{valorCol?.label}</span>
                      </span>
                    ) : null}
                    {comAcoes ? (
                      <span className="ds-linha__acoes" onClick={semBorbulhar} onDoubleClick={semBorbulhar}>
                        {renderAcoesDaLinha(r)}
                      </span>
                    ) : null}
                    {onOpen ? (
                      <button
                        type="button"
                        className="ds-linha__abrir"
                        aria-label={t("common.abrir", "Abrir {{nome}}", { nome })}
                        data-testid="b1-linha-abrir"
                        onClick={(e) => {
                          e.stopPropagation();
                          onOpen(r);
                        }}
                        onDoubleClick={semBorbulhar}
                      >
                        <ChevronRight className="h-5 w-5" aria-hidden />
                      </button>
                    ) : null}
                  </div>
                );
              })}
            </div>
          </React.Fragment>
        ))}
        {fim}
      </div>
    );
  }

  return (
    <div
      ref={listRef}
      className={cn("mg-b1-cards-grid grid grid-cols-1 gap-3", gridCls[perRow] || gridCls[4])}
      role="listbox"
      aria-multiselectable
    >
      {aVista.map((r, indice) => {
        const id = idOf(r);
        const faixa = separador ? separador(r, indice > 0 ? rows[indice - 1] : null) : null;
        const on = selected.has(id);
        const tt = titleCol ? text(titleCol, r) : "";
        const code = codeCol ? text(codeCol, r) : "";
        const selo = avatar ? avatar(r) : null;
        const sub = subtitle ? subtitle(r) : null;
        return (
          <React.Fragment key={id}>
          {faixa != null && faixa !== false ? (
            <div className="col-span-full min-w-0" role="presentation" data-testid="b1-card-separador">
              {faixa}
            </div>
          ) : null}
          <div
            ref={(el) => {
              refs.current[id] = el;
            }}
            data-testid="b1-card"
            role="option"
            tabIndex={0}
            aria-selected={on}
            className={cn(
              "mg-card b1-card group relative cursor-pointer select-none p-4",
              on && "is-selected",
            )}
            onClick={(e) => aoClicar(e, r, id)}
            onDoubleClick={() => onOpen?.(r)}
            onKeyDown={(e) => aoTeclar(e, r, id)}
          >
            <div
              className={cn("b1-card__select absolute right-3 top-3 z-[1]", comAcoes && "b1-selacoes")}
              onClick={semBorbulhar}
              onDoubleClick={semBorbulhar}
            >
              {comAcoes ? renderAcoesDaLinha(r) : null}
              <MgCheck
                aria-label={t("common.selecionar", "Selecionar {{valor}}", { valor: typeof tt === "string" && tt ? tt : id })}
                checked={on}
                onChange={() => {
                  marcarSelecaoPeloCard();
                  if (onToggle) onToggle(id);
                  else onSelectClick(id, { ctrl: true, shift: false });
                }}
              />
            </div>
            {typeof corpo === "function" ? (
              <div className="b1-card__corpo min-w-0" data-testid="b1-card-corpo">
                {corpo(r)}
              </div>
            ) : (
            <>
            <div className={cn("flex items-center gap-2", comAcoes ? "pr-12 sm:pr-24" : "pr-7")}>
              <span
                className="b1-card__avatar inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-[var(--mg-accent)] text-[11px] font-bold text-white"
                style={selo?.cor ? { backgroundColor: selo.cor } : undefined}
                data-testid="b1-card-avatar"
                aria-hidden={selo ? true : undefined}
              >
                {selo ? selo.texto || "—" : initials(typeof tt === "string" ? tt : getFieldValue(r, titleCol?.id))}
              </span>
              <span className="mg-b1-card__head">
                <span className="mg-b1-card__title">{tt}</span>
                {sub != null && sub !== "" ? (
                  <span className="mg-b1-card__sub b1-card__sub" data-testid="b1-card-sub">
                    {sub}
                    {isInactive?.(r) ? <span className="b1-tag-inativo">{t("common.inativo", "Inativo")}</span> : null}
                  </span>
                ) : code || isInactive?.(r) ? (
                  <span className="mg-b1-card__sub b1-card__sub">
                    {code ? `${codeCol?.label ?? ""} ${code}`.trim() : null}
                    {isInactive?.(r) ? <span className="b1-tag-inativo">{t("common.inativo", "Inativo")}</span> : null}
                  </span>
                ) : null}
              </span>
            </div>
            <dl className="mg-b1-card__fields">
              {shown.map((c) => (
                <div className="b1-card__par" key={c.id}>
                  <dt className="mg-b1-card__label">{c.label}</dt>
                  <dd className="mg-b1-card__value" title={String(text(c, r))}>
                    {renderCell ? renderCell(r, c.id) : text(c, r)}
                  </dd>
                </div>
              ))}
            </dl>
            </>
            )}
          </div>
          </React.Fragment>
        );
      })}
      {fim}
    </div>
  );
}

/**
 * Diálogos de layout/campos dos cards (menu Mais opções / faixa Base1).
 *
 * @param {object} props
 * @param {Array<{ id: string; label: string }>} props.columns
 * @param {ReturnType<import('@/hooks/useCadastroCardsPrefs').useCadastroCardsPrefs>} props.cardsPrefs
 * @param {boolean} [props.layoutOpen]
 * @param {(open: boolean) => void} [props.onLayoutOpenChange]
 * @param {boolean} [props.fieldsOpen]
 * @param {(open: boolean) => void} [props.onFieldsOpenChange]
 * @param {boolean} [props.showToolbarTriggers] botões na faixa (fora do menu ⚡)
 */
export function Base1CardsToolbar({
  columns,
  cardsPrefs,
  layoutOpen,
  onLayoutOpenChange,
  fieldsOpen,
  onFieldsOpenChange,
  showToolbarTriggers = false,
}) {
  const { cardsPerRow, setCardsPerRow, cardFields, setCardFields, restoreLayout, restoreFields } =
    cardsPrefs;

  const [layoutInternal, setLayoutInternal] = React.useState(false);
  const [fieldsInternal, setFieldsInternal] = React.useState(false);

  const layoutDialogOpen = layoutOpen ?? layoutInternal;
  const setLayoutDialogOpen = onLayoutOpenChange ?? setLayoutInternal;
  const fieldsDialogOpen = fieldsOpen ?? fieldsInternal;
  const setFieldsDialogOpen = onFieldsOpenChange ?? setFieldsInternal;

  return (
    <>
      {showToolbarTriggers ? (
        <>
          <IconBtn
            size="sm"
            aria-label={t("common.configurarLayoutDosCartoes", "Configurar layout dos cartões")}
            title={t("common.configurarLayoutDosCartoes", "Configurar layout dos cartões")}
            active={layoutDialogOpen}
            onClick={() => setLayoutDialogOpen(true)}
          >
            <LayoutGrid className="h-4 w-4" />
          </IconBtn>
          <IconBtn
            size="sm"
            aria-label={t("common.configurarCamposDosCartoes", "Configurar campos dos cartões")}
            title={t("common.configurarCamposDosCartoes", "Configurar campos dos cartões")}
            active={fieldsDialogOpen}
            onClick={() => setFieldsDialogOpen(true)}
          >
            <ListChecks className="h-4 w-4" />
          </IconBtn>
        </>
      ) : null}
      <ConfiguracaoLayoutCardsB1Dialog
        open={layoutDialogOpen}
        onFechar={() => setLayoutDialogOpen(false)}
        value={cardsPerRow}
        onAplicar={setCardsPerRow}
        onRestaurar={restoreLayout}
      />
      <ConfiguracaoCamposCardsB1Dialog
        open={fieldsDialogOpen}
        onFechar={() => setFieldsDialogOpen(false)}
        columns={columns}
        value={cardFields}
        onAplicar={setCardFields}
        onRestaurar={restoreFields}
      />
    </>
  );
}
