import React from "react";
import { ICONE_DO_CONTROLE } from "@/lib/icones/iconesDoSistema";

/**
 * As peças pequenas das telas da manutenção, do plano e do histórico: a linha da lista (no padrão da lista do diário
 * da máquina, `mk-atp__linha`, que no celular e no app vira a linha do modelo Base1 com o fundo cinza do grupo e a
 * divisória suave), o título da seção com o botão à direita e a pílula da situação.
 */

// R17: os ícones vêm da biblioteca única.
const Seta = ICONE_DO_CONTROLE.seguinte.web;

/**
 * Uma linha da lista: o título e a frase embaixo, o valor à direita e, quando abre algo, a seta.
 * @param {{ titulo: React.ReactNode, texto?: React.ReactNode, valor?: React.ReactNode, pilula?: React.ReactNode, alerta?: boolean,
 *   onClick?: (() => void) | null, testId?: string }} props
 */
export function LinhaDaLista({ titulo, texto = null, valor = null, pilula = null, alerta = false, onClick = null, testId = undefined }) {
  const corpo = (
    <>
      <span className="mk-atp__linha-txt">
        <strong>
          {titulo}
          {pilula}
        </strong>
        {texto ? <small className={alerta ? "is-alerta" : undefined}>{texto}</small> : null}
      </span>
      {valor !== null && valor !== undefined && valor !== "" ? <span className="mk-atp__linha-val">{valor}</span> : null}
      {onClick ? <Seta size={18} aria-hidden /> : null}
    </>
  );
  if (onClick) {
    return (
      <button type="button" className="mk-atp__linha" onClick={onClick} data-testid={testId}>
        {corpo}
      </button>
    );
  }
  return (
    <div className="mk-atp__linha mk-atp__linha--fixa" data-testid={testId}>
      {corpo}
    </div>
  );
}

/**
 * A pílula da situação (Vencido, Próximo, Em dia; Aberta, Concluída).
 * @param {{ tom?: "ok"|"atencao"|"neutro"|"perigo", children: React.ReactNode, testId?: string }} props
 */
export function Pilula({ tom = "atencao", children, testId = undefined }) {
  return (
    <span className={`mk-atp__pilula mk-atp__pilula--mini${tom === "atencao" ? "" : ` is-${tom}`}`} data-testid={testId}>
      {children}
    </span>
  );
}

/**
 * O título de uma seção ("Planos de preventiva") com um botão à direita ("Novo plano"), quando vier.
 * @param {{ children: React.ReactNode, botao?: { rotulo: string, onClick: () => void, testId?: string } | null }} props
 */
export function TituloDaSecao({ children, botao = null }) {
  if (!botao) return <div className="mk-atp__titulo">{children}</div>;
  return (
    <div className="mk-atp__titulo mk-atp__titulo-linha">
      <span>{children}</span>
      <button type="button" className="mk-atp__botao" onClick={botao.onClick} data-testid={botao.testId}>
        {botao.rotulo}
      </button>
    </div>
  );
}
