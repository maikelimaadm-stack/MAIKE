import React from "react";
import MenuSuspenso from "@/components/common/MenuSuspenso";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { t } from "@/lib/i18n";

const Mais = ICONE_DA_ACAO.maisOpcoes.web;
const Novo = ICONE_DA_ACAO.novo.web;

/** @param {{ titulo: string, acao?: React.ReactNode, testId?: string, children: React.ReactNode }} props */
export function Cartao({ titulo, acao = null, testId = undefined, children }) {
  return (
    <section className="mk-studio__cartao" data-testid={testId}>
      <div className="mk-studio__cab"><h3>{titulo}</h3>{acao}</div>
      {children}
    </section>
  );
}

/** @param {{ rotulo: string, nome?: string, onClick: () => void, disabled?: boolean, comMais?: boolean, testId?: string }} props `nome`: para o leitor de tela, quando há vários iguais */
export function Botao({ rotulo, nome = undefined, onClick, disabled = false, comMais = false, testId = undefined }) {
  return (
    <button type="button" className="tb-btn tb-btn-gray" aria-label={nome} onClick={onClick} disabled={disabled} data-testid={testId}>
      {comMais ? <Novo className="h-4 w-4" aria-hidden /> : null} {rotulo}
    </button>
  );
}

/** @typedef {import("@/components/common/MenuSuspenso").ItemDeMenu & { fazer: () => void }} ItemDaLinha */
/** Os três pontos com o que dá para fazer. @param {{ rotulo: string, itens: ItemDaLinha[] }} props */
export const MenuDaLinha = ({ rotulo, itens }) => (
  <MenuSuspenso
    className="tb-btn tb-btn-icon"
    rotulo={rotulo}
    icone={<Mais className="h-4 w-4" aria-hidden />}
    menu={{ itens: itens.map(({ fazer: _fazer, ...i }) => i), aoEscolher: (id) => itens.find((i) => i.id === id)?.fazer() }}
  />
);

/**
 * Uma linha com o nome, o detalhe e, se houver, o menu do que dá para fazer com ela.
 * @param {{ nome: React.ReactNode, detalhe?: React.ReactNode, lado?: React.ReactNode, itens?: ItemDaLinha[], rotuloDoMenu?: string, testId?: string }} props
 */
export function Linha({ nome, detalhe = null, lado = null, itens = [], rotuloDoMenu = "", testId = undefined }) {
  return (
    <li className="mk-studio__linha" data-testid={testId}>
      <div className="mk-studio__texto"><b>{nome}</b>{detalhe ? <span>{detalhe}</span> : null}</div>
      {lado}
      {itens.length ? <MenuDaLinha rotulo={rotuloDoMenu || t("common.maisOpcoes", "Mais opções")} itens={itens} /> : null}
    </li>
  );
}
/** @param {{ children: React.ReactNode }} props */
export const Linhas = ({ children }) => <ul className="mk-studio__linhas">{children}</ul>;
/** @param {{ children: React.ReactNode }} props */
export const Nota = ({ children }) => <p className="mk-studio__nota">{children}</p>;

/** O que não aceita toque nem tecla enquanto algo é gravado. @param {boolean} sim @returns {any} */
export const paradoEnquanto = (sim) => (sim ? { inert: "", "aria-busy": true } : {});

const primeiraMaiuscula = (/** @type {string} */ s) => s.charAt(0).toUpperCase() + s.slice(1);
/** O que mudou de uma versão para outra. @param {{ mudancas: any[], vazio: string }} props */
export const Mudancas = ({ mudancas, vazio }) => (mudancas.length ? <Linhas>{mudancas.map((m, i) => <Linha key={i} nome={primeiraMaiuscula(m.mensagem)} detalhe={m.nivel === "incompativel" ? t("studio.impedePublicar", "Impede publicar") : null} />)}</Linhas> : <Nota>{vazio}</Nota>);
