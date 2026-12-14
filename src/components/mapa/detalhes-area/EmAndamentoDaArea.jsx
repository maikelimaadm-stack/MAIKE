import React from "react";
import "@/styles/lancar-atividade.css";
import { Cartao } from "@/components/lotes/LancLotePadrao";
import { diaMesBr, numeroBr } from "@/components/lancar-atividade/regrasDaTela";

/**
 * O cartão "Em andamento" do pasto: o que a pessoa começou nele e ainda não terminou (as etapas do planejamento
 * começadas e os lançamentos sem planejamento salvos com "ainda não terminei"), logo que a área é tocada no Mapa Geral.
 * Cada linha abre as Atividades do pasto, onde a atividade continua ou é finalizada. Sem nada em andamento, o cartão
 * não aparece.
 *
 * @param {{ itens: { planejamento: any[], avulsos: any[], total: number }, onAbrir: (item: any) => void }} props
 */
export default function EmAndamentoDaArea({ itens, onAbrir }) {
  if (!itens || !itens.total) return null;
  const linhas = [
    ...itens.planejamento.map((i) => ({
      ...i,
      nome: i.tipo_nome.toUpperCase(),
      sub: ["Planejamento", i.ordem ? `Etapa ${i.ordem}` : null, i.medido_em === "HA" && i.feito > 0 ? `${numeroBr(i.feito)} ha feitos` : null]
        .filter(Boolean)
        .join(" · "),
    })),
    ...itens.avulsos.map((i) => ({
      ...i,
      nome: i.tipo_nome.toUpperCase(),
      sub: ["Sem planejamento", diaMesBr(i.data), i.medido_em === "HA" && i.quantidade > 0 ? `${numeroBr(i.quantidade)} ha` : null]
        .filter(Boolean)
        .join(" · "),
    })),
  ];
  return (
    <Cartao titulo="Em andamento" testId="area-em-andamento">
      {linhas.map((l) => (
        <button
          key={l.chave}
          type="button"
          className="mk-ati__aberto mk-ati__aberto--toque"
          onClick={() => onAbrir(l)}
          aria-label={`Continuar ${l.nome}`}
          data-testid="area-em-andamento-item"
        >
          <span className="mk-ati__aberto-txt">
            <span className="mk-ati__linha-nome">{l.nome}</span>
            <span className="mk-ati__linha-sub">{l.sub}</span>
          </span>
          <span className="mk-ati__linha-chev" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.25" strokeLinecap="round" strokeLinejoin="round"><path d="m9 6 6 6-6 6" /></svg>
          </span>
        </button>
      ))}
    </Cartao>
  );
}
