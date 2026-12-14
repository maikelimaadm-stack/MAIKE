import React from "react";
import { createPortal } from "react-dom";
import { ICONE_DA_ACAO, ICONE_DO_CONTROLE } from "@/lib/icones/iconesDoSistema";
import { cn } from "@/lib/utils";
import { usePortalComprasSkin } from "./portalComprasSkinContext";
import { RadioRow } from "./Base1Ui";
import MobileSheet, { useCelular } from "@/components/common/MobileSheet";

// D-PROD-570 (R17): os ícones vêm da biblioteca única (o mesmo desenho de antes).
const Check = ICONE_DA_ACAO.salvar.web;
const RotateCcw = ICONE_DA_ACAO.restaurarPadrao.web;
const X = ICONE_DA_ACAO.fechar.web;
const Marcado = ICONE_DO_CONTROLE.marcado.web;

const PER_ROW = [
  { n: 1, hint: "Até 5 campos por linha no card" },
  { n: 2, hint: "Até 2 campos por linha no card" },
  { n: 3, hint: "1 campo por linha no card" },
  { n: 4, hint: "1 campo por linha no card" },
];
const MAX_CARD_FIELDS = 10;

/**
 * @param {object} props
 * @param {boolean} props.open
 * @param {() => void} props.onFechar descarta rascunho
 * @param {import('react').ReactNode} props.children
 * @param {() => void} props.onAplicar
 * @param {string} props.titulo
 * @param {string} [props.testId]
 * @param {() => void} [props.onRestaurarRascunho]
 */
function CardsB1DialogShell({ open, onFechar, titulo, children, onAplicar, testId, onRestaurarRascunho }) {
  const portalSkin = usePortalComprasSkin();
  const celular = useCelular();
  if (!open) return null;

  if (celular) {
    return (
      <MobileSheet open onClose={onFechar} label={titulo} title={titulo} className="mk-config-sheet" headerAction={
        <button type="button" className="mk-sheet__new" aria-label="Aplicar" title="Aplicar" onClick={onAplicar}><Check aria-hidden /></button>
      }>
        <div className="cadastro-b1 mk-config-body" data-testid={testId}>
          {children}
          {onRestaurarRascunho ? (
            <button type="button" className="mk-config-restore" onClick={onRestaurarRascunho}><RotateCcw aria-hidden />Restaurar padrão</button>
          ) : null}
        </div>
      </MobileSheet>
    );
  }

  return createPortal(
    <div className={cn("b1ref cadastro-b1", portalSkin && "b1-portal-compras")}>
      <div className="mdl" data-testid={testId}>
        <div className="mdlc mk-config-dialog" role="dialog" aria-modal="true" aria-label={titulo}>
          <div className="mdl-h">
            <span className="mdl-t">{titulo}</span>
            <span style={{ flexGrow: 1 }} />
            {onRestaurarRascunho ? (
              <button
                type="button"
                className="tb-btn tb-btn-icon tb-btn-sm"
                aria-label="Restaurar padrão"
                title="Restaurar padrão"
                onClick={onRestaurarRascunho}
              >
                <RotateCcw className="h-4 w-4" />
              </button>
            ) : null}
            <button
              type="button"
              className="tb-btn tb-btn-icon tb-btn-sm"
              aria-label="Fechar"
              title="Fechar"
              onClick={onFechar}
            >
              <X size={14} />
            </button>
          </div>
          <div className="mdl-b">{children}</div>
          <div className="mdl-f">{dialogFooter(onAplicar)}</div>
        </div>
      </div>
    </div>,
    document.body,
  );
}

const dialogFooter = (onOk) => (
  <>
    <span style={{ flexGrow: 1 }} />
    <button
      type="button"
      className="tb-btn tb-btn-icon tb-btn-green"
      aria-label="Pronto"
      title="Pronto"
      onClick={onOk}
    >
      <Check className="h-4 w-4" />
    </button>
  </>
);

/**
 * @param {object} props
 * @param {boolean} props.open
 * @param {() => void} props.onFechar
 * @param {1|2|3|4} props.value
 * @param {(n: 1|2|3|4) => void} props.onAplicar
 * @param {() => void} props.onRestaurar
 */
export function ConfiguracaoLayoutCardsB1Dialog({ open, onFechar, value, onAplicar, onRestaurar }) {
  const [draft, setDraft] = React.useState(value);
  const [aplicarPadrao, setAplicarPadrao] = React.useState(false);
  const semeado = React.useRef(false);

  React.useEffect(() => {
    if (!open) {
      semeado.current = false;
      return;
    }
    if (semeado.current) return;
    semeado.current = true;
    setDraft(value);
    setAplicarPadrao(false);
  }, [open, value]);

  const restaurarRascunho = () => {
    setAplicarPadrao(true);
    setDraft(4);
  };

  const salvar = () => {
    if (aplicarPadrao) {
      onRestaurar();
      onFechar();
      return;
    }
    onAplicar(draft);
    onFechar();
  };

  return (
    <CardsB1DialogShell
      open={open}
      onFechar={onFechar}
      titulo="Layout dos cartões"
      testId="b1-cards-layout-dialog"
      onRestaurarRascunho={restaurarRascunho}
      onAplicar={salvar}
    >
      <div role="radiogroup" aria-label="Cards por linha" className="mk-config-options mk-cfg-grupo min-h-0 overflow-auto">
        {PER_ROW.map((o) => (
          <RadioRow
            key={o.n}
            checked={draft === o.n}
            onClick={() => {
              setAplicarPadrao(false);
              setDraft(/** @type {1|2|3|4} */ (o.n));
            }}
            title={`${o.n} card${o.n > 1 ? "s" : ""} por linha`}
            hint={o.hint}
          />
        ))}
      </div>
    </CardsB1DialogShell>
  );
}

/**
 * Uma seção da lista agrupada (D-PROD-564): título cinza em cima e um grupo branco com uma linha por campo; o ✓ fica à
 * direita, alinhado em todas as linhas.
 * @param {{ titulo: string, aviso?: string, vazio: string, campos: Array<{ id: string; label: string }>, marcados: boolean,
 *   bloqueado: boolean, aoMarcar: (id: string, on: boolean) => void }} props
 */
function SecaoDeCampos({ titulo, aviso = "", vazio, campos, marcados, bloqueado, aoMarcar }) {
  return (
    <section className="mk-cfg-secao" aria-label={titulo}>
      <div className="mk-cfg-secao__titulo">
        <span>{titulo}</span>
        {aviso ? <span className="mk-cfg-secao__aviso">{aviso}</span> : null}
      </div>
      <div className="mk-cfg-grupo">
        {campos.length === 0 ? <div className="mk-cfg-vazio">{vazio}</div> : null}
        {campos.map((c) => (
          <LinhaDeCampo key={c.id} campo={c} marcado={marcados} desativado={bloqueado} aoMarcar={aoMarcar} />
        ))}
      </div>
    </section>
  );
}

/**
 * @param {{ campo: { id: string; label: string }, marcado: boolean, desativado: boolean, aoMarcar: (id: string, on: boolean) => void }} props
 */
function LinhaDeCampo({ campo, marcado, desativado, aoMarcar }) {
  // Um botão com papel de caixa de marcar (sem a caixa solta: a marca é o ✓ à direita da linha).
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={marcado}
      disabled={desativado}
      className={cn("mk-cfg-linha", marcado && "is-on", desativado && "is-disabled")}
      onClick={() => aoMarcar(campo.id, !marcado)}
    >
      <span className="mk-cfg-linha__nome">{campo.label}</span>
      {desativado ? <span className="mk-cfg-linha__aviso">{`Máximo ${MAX_CARD_FIELDS}`}</span> : null}
      <span className="mk-cfg-linha__marca" aria-hidden="true">
        {marcado ? <Marcado /> : null}
      </span>
    </button>
  );
}

/**
 * @param {object} props
 * @param {boolean} props.open
 * @param {() => void} props.onFechar
 * @param {Array<{ id: string; label: string }>} props.columns
 * @param {string[]} props.value
 * @param {(ids: string[]) => void} props.onAplicar
 * @param {() => void} props.onRestaurar
 */
export function ConfiguracaoCamposCardsB1Dialog({
  open,
  onFechar,
  columns,
  value,
  onAplicar,
  onRestaurar,
}) {
  // D-PROD-497: no celular os cartões são a lista em linhas, e a janela leva o nome dela.
  const celular = useCelular();
  const [draft, setDraft] = React.useState(value);
  const [aplicarPadrao, setAplicarPadrao] = React.useState(false);
  const semeado = React.useRef(false);
  const padraoIds = React.useMemo(
    () => columns.slice(0, MAX_CARD_FIELDS).map((c) => c.id),
    [columns],
  );

  React.useEffect(() => {
    if (!open) {
      semeado.current = false;
      return;
    }
    if (semeado.current) return;
    semeado.current = true;
    setDraft(value.slice(0, MAX_CARD_FIELDS));
    setAplicarPadrao(false);
  }, [open, value]);

  const restaurarRascunho = () => {
    setAplicarPadrao(true);
    setDraft(padraoIds);
  };

  const salvar = () => {
    if (aplicarPadrao) {
      onRestaurar();
      onFechar();
      return;
    }
    onAplicar(draft);
    onFechar();
  };

  // D-PROD-564: duas seções agrupadas — os campos escolhidos na ordem em que aparecem e os outros em ordem alfabética.
  const porId = new Map(columns.map((c) => [c.id, c]));
  const noCartao = draft.map((id) => porId.get(id)).filter(Boolean);
  const outros = columns.filter((c) => !draft.includes(c.id)).sort((a, b) => a.label.localeCompare(b.label, "pt-BR"));
  /** @param {string} id @param {boolean} on */
  const marcar = (id, on) => {
    setAplicarPadrao(false);
    setDraft((d) => {
      if (on && d.length >= MAX_CARD_FIELDS) return d;
      return on ? [...d, id] : d.filter((k) => k !== id);
    });
  };

  return (
    <CardsB1DialogShell
      open={open}
      onFechar={onFechar}
      titulo={celular ? "Campos da lista" : "Campos dos cartões"}
      testId="b1-cards-fields-dialog"
      onRestaurarRascunho={restaurarRascunho}
      onAplicar={salvar}
    >
      <div className="mk-cfg-grupos">
        <SecaoDeCampos
          titulo={`${celular ? "Na lista" : "No cartão"} (${draft.length} de ${Math.min(columns.length, MAX_CARD_FIELDS)})`}
          aviso={draft.length >= MAX_CARD_FIELDS ? "Máximo atingido" : ""}
          vazio="Nenhum campo escolhido"
          campos={noCartao}
          marcados
          bloqueado={false}
          aoMarcar={marcar}
        />
        <SecaoDeCampos
          titulo="Outros campos"
          vazio="Todos os campos já estão escolhidos"
          campos={outros}
          marcados={false}
          bloqueado={draft.length >= MAX_CARD_FIELDS}
          aoMarcar={marcar}
        />
      </div>
    </CardsB1DialogShell>
  );
}
