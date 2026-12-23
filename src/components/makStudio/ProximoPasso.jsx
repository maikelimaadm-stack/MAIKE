import React from "react";
import { Botao } from "./PecasDoStudio";
import { faltaTestar } from "@/services/makStudioService";
import { t } from "@/lib/i18n";

/**
 * D-PROD-746 — onde o módulo está e o que falta para usar, com o botão que faz isso. Sem ele, o módulo salvo parecia não ter
 * sido criado: o rascunho não aparece no menu e nada dizia o passo seguinte.
 * @param {{ mesa: import("./useMesaDoStudio").MesaDoStudio, testar: () => void, usar: (ambiente: "teste"|"real") => void }} props
 */
export default function ProximoPasso({ mesa, testar, usar }) {
  const { conjunto, pendente, guardando } = mesa;
  const definicao = conjunto?.pecas.find((p) => p.chave === "modulo")?.definicao;
  if (!conjunto || !definicao || pendente || ["desativado", "arquivado"].includes(definicao.situacao)) return null;
  const testarELancar = <Principal rotulo={t("studio.testarELancar", "Testar e lançar")} onClick={testar} disabled={guardando} testId="studio-passo-testar" />;
  const [texto, botao] = definicao.versao_teste === null
    ? [t("studio.criadoComoRascunho", "Módulo criado e salvo como rascunho. Falta testar para poder lançar nele."), testarELancar]
    : faltaTestar(conjunto)
      ? [t("studio.mudouDesdeOTeste", "As mudanças estão salvas no rascunho. Teste para poder usar."), testarELancar]
      : definicao.versao_teste !== definicao.versao_real
        ? [t("studio.prontoParaPublicar", "Já dá para lançar em teste. Quando estiver do seu jeito, toque em Publicar."), <Botao key="teste" rotulo={t("studio.lancarEmTeste", "Lançar em teste")} onClick={() => usar("teste")} disabled={guardando} testId="studio-passo-usar-teste" />]
        : [t("studio.estaNoMenu", "Publicado. Está no menu, em Módulos criados."), <Principal key="abrir" rotulo={t("studio.abrirELancar", "Abrir e lançar")} onClick={() => usar("real")} disabled={guardando} testId="studio-passo-abrir" />];
  return (
    <div className="mk-studio__passo" role="status" data-testid="studio-proximo-passo">
      <span>{texto}</span>
      <div className="mk-studio__acoes">{botao}</div>
    </div>
  );
}

/** @param {{ rotulo: string, onClick: () => void, disabled: boolean, testId: string }} props */
const Principal = ({ rotulo, onClick, disabled, testId }) => <button type="button" className="tb-btn tb-btn-green" onClick={onClick} disabled={disabled} data-testid={testId}>{rotulo}</button>;
