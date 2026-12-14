import React from "react";
import "@/styles/lancar-atividade.css";
import { Cartao } from "@/components/lotes/LancLotePadrao";
import { BOTAO_TOQUE } from "@/components/processos-area/opcoesProcessoArea";
import { diaMesBr, numeroBr } from "@/components/lancar-atividade/regrasDaTela";

/**
 * D-PROD-573 — o card "Em andamento" no topo da tela Atividades: o que a pessoa começou e ainda não terminou (as
 * etapas do planejamento começadas e os lançamentos sem planejamento salvos com "ainda não terminei"). Cada linha tem
 * **Continuar** (abre o lançamento de novo, com o pasto e o tipo) e **Finalizar** (marca a atividade como terminada e
 * ela sai do card). Sem nada em andamento, o card não aparece.
 *
 * @param {{ itens: { planejamento: any[], avulsos: any[], total: number }, onContinuar: (item: any) => void,
 *   onFinalizar: (item: any) => void, finalizando?: boolean }} props
 */
export default function EmAndamento({ itens, onContinuar, onFinalizar, finalizando = false }) {
  if (!itens || !itens.total) return null;
  const linhas = [
    ...itens.planejamento.map((i) => ({
      ...i,
      nome: [i.tipo_nome.toUpperCase(), i.ordem ? `Etapa ${i.ordem}` : ""].filter(Boolean).join(" · "),
      sub: [i.area_nome.toUpperCase(), i.medido_em === "HA" && i.feito > 0 ? `${numeroBr(i.feito)} ha feitos` : null].filter(Boolean).join(" · "),
    })),
    ...itens.avulsos.map((i) => ({
      ...i,
      nome: i.tipo_nome.toUpperCase(),
      sub: [
        (i.area_nome || (i.centro_custo_nome ? `Centro de custo ${i.centro_custo_nome}` : "")).toUpperCase(),
        diaMesBr(i.data),
        i.medido_em === "HA" && i.quantidade > 0 ? `${numeroBr(i.quantidade)} ha` : null,
      ]
        .filter(Boolean)
        .join(" · "),
    })),
  ];
  return (
    <Cartao titulo="Em andamento" testId="atividade-em-andamento">
      {linhas.map((l) => (
        <div key={l.chave} className="mk-ati__aberto" data-testid="atividade-em-andamento-item">
          <span className="mk-ati__aberto-txt">
            <span className="mk-ati__linha-nome">{l.nome}</span>
            <span className="mk-ati__linha-sub">{l.sub}</span>
          </span>
          <span className="mk-ati__aberto-acoes">
            <button type="button" className={`tb-btn tb-btn-green ${BOTAO_TOQUE}`} onClick={() => onContinuar(l)} data-testid="atividade-em-andamento-continuar">
              Continuar
            </button>
            <button type="button" className={`tb-btn ${BOTAO_TOQUE}`} onClick={() => onFinalizar(l)} disabled={finalizando} data-testid="atividade-em-andamento-finalizar">
              Finalizar
            </button>
          </span>
        </div>
      ))}
    </Cartao>
  );
}
