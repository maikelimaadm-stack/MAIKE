import React from "react";
import { useCelular } from "@/components/common/MobileSheet";
import { B1LinhaTexto } from "@/components/cadastro/base1/B1Linhas";
import { BotaoDeTexto, Dado } from "@/components/lancar-atividade/TelasDosItens";
import { RodapeBotoes } from "@/components/mapa/detalhes-lote/blocos";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { t } from "@/lib/i18n";

/**
 * As peças pequenas das telas das máquinas do serviço. No celular cada uma é a peça do modelo Base1 (grupo, linha de
 * digitar, linha de ação, nota); no computador e no tablet, o desenho de sempre (`mk-atp__*`). O dado do resumo, o
 * invólucro e o botão de texto são os do lançamento (`Dado`, `Embrulho`, `BotaoDeTexto` de `TelasDosItens`).
 */

/** O dado do resumo (rótulo e valor) com o nome que o painel do pasto usa: é o `Dado` do lançamento. */
export const DadoDoResumo = Dado;

// R17: os ícones vêm da biblioteca única.
const Mais = ICONE_DA_ACAO.novo.web;
const Lixeira = ICONE_DA_ACAO.excluir.web;

/**
 * O quadro do resumo (os dados juntos). No celular, um grupo de linhas.
 * @param {{ children?: React.ReactNode, testId?: string }} props
 */
export function ResumoDoServico({ children, testId = undefined }) {
  const celular = useCelular();
  return (
    <div className={celular ? "b1l-grupo" : "mk-atp__resumo"} data-testid={testId}>
      {children}
    </div>
  );
}

/**
 * O texto de quando não há nada (ex.: "Nada lançado para esta máquina."). No celular, a nota do modelo.
 * @param {{ children?: React.ReactNode }} props
 */
export function TextoVazio({ children }) {
  const celular = useCelular();
  if (celular) return <p className="b1l-apoio">{children}</p>;
  return <div className="mk-atp__vazio">{children}</div>;
}

/**
 * Campo de digitar texto (motivo, o que foi feito, hora). No celular, a linha de digitar do modelo; no computador, o
 * campo cinza com o rótulo em cima (o "*" quando `obrigatorio`).
 * @param {{ rotulo: string, valor: string, onMudar: (v: string) => void, erro?: boolean, testId?: string, placeholder?: string, obrigatorio?: boolean, tipo?: string }} props
 */
export function CampoTexto({ rotulo, valor, onMudar, erro = false, testId = undefined, placeholder = undefined, obrigatorio = true, tipo = "text" }) {
  const celular = useCelular();
  if (celular) return <B1LinhaTexto rotulo={rotulo} valor={valor} onMudar={onMudar} erro={erro} testId={testId} placeholder={placeholder} obrigatorio={obrigatorio} tipo={tipo} />;
  return (
    <label className={`mk-mv__campo mk-ati__entrada${erro ? " mk-ati__campo--erro" : ""}`}>
      <span className="mk-mv__rotulo">
        {rotulo}
        {obrigatorio ? <> <span className="req">*</span></> : null}
      </span>
      <input type={tipo} value={valor} placeholder={placeholder} onChange={(e) => onMudar(e.target.value)} data-testid={testId} />
    </label>
  );
}

/**
 * Tirar a linha de produto da receita: no celular, a linha de ação vermelha "Tirar o produto"; no computador, a lixeira.
 * @param {{ onClick: () => void }} props
 */
export function BotaoTirarProduto({ onClick }) {
  const celular = useCelular();
  if (celular) return <BotaoDeTexto classeNoComputador="mk-atp__tirar" tom="erro" onClick={onClick}>{t("machinery.tirarOProduto", "Tirar o produto")}</BotaoDeTexto>;
  return (
    <button type="button" className="mk-atp__tirar" aria-label={t("machinery.tirarOProduto", "Tirar o produto")} onClick={onClick}>
      <Lixeira size={18} aria-hidden />
    </button>
  );
}

/** O "+" do botão de acrescentar no computador (no celular a linha de ação já desenha o dela). */
export function IconeMais() {
  const celular = useCelular();
  return celular ? null : <Mais size={18} aria-hidden />;
}

/**
 * O rodapé de UMA ação de gravar (`chave` "ok"): dentro do diálogo vira o ✓ do topo. É uma função (não um componente)
 * porque a casca (`CascaDetalhe`) lê os `itens` do elemento do rodapé para achar a ação de gravar.
 * @param {{ rotulo: string, enviando: boolean, onClick: () => void }} opcoes
 */
export const rodapeDeGravar = ({ rotulo, enviando, onClick }) => (
  <RodapeBotoes itens={[{ chave: "ok", rotulo: enviando ? t("machinery.gravando", "Gravando…") : rotulo, tom: "verde", desabilitado: enviando, onClick }]} />
);
