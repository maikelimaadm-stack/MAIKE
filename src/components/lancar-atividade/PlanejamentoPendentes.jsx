import React from "react";
import { formatarData, rotuloSituacaoEtapa } from "@/components/processos-area/opcoesProcessoArea";

/**
 * ATIVIDADES-G1 (D-PROD-510) — "Do planejamento": as etapas pendentes de todos os planejamentos abertos da fazenda,
 * em Atrasadas (primeiro), Hoje e Próximas. Tocar numa etapa abre o MESMO formulário de lançar do Planejamento.
 *
 * @param {{ grupos: { atrasadas: any[], hoje: any[], proximas: any[] }, carregando?: boolean, onLancar: (item: any) => void }} props
 */
export default function PlanejamentoPendentes({ grupos, carregando = false, onLancar }) {
  if (carregando) return <p className="text-[13px] text-[var(--mg-text-2,#475569)]">Carregando os planejamentos…</p>;
  const total = grupos.atrasadas.length + grupos.hoje.length + grupos.proximas.length;
  if (total === 0) {
    return (
      <p className="text-[13px] text-[var(--mg-text-2,#475569)]" data-testid="lancar-planejamento-vazio">
        Nenhuma etapa pendente nos planejamentos abertos. Para lançar algo que não está no planejamento, use Sem planejamento.
      </p>
    );
  }
  const secoes = [
    { id: "atrasadas", titulo: "Atrasadas", itens: grupos.atrasadas, tom: "text-[var(--ds-erro)]" },
    { id: "hoje", titulo: "Hoje", itens: grupos.hoje, tom: "text-[var(--mg-text-1,#0f172a)]" },
    { id: "proximas", titulo: "Próximas", itens: grupos.proximas, tom: "text-[var(--mg-text-1,#0f172a)]" },
  ];
  return (
    <div className="space-y-4" data-testid="lancar-planejamento-lista">
      {secoes
        .filter((s) => s.itens.length > 0)
        .map((s) => (
          <section key={s.id} aria-label={s.titulo} data-testid={`lancar-planejamento-${s.id}`}>
            <h3 className={`mb-2 text-[12px] font-semibold uppercase ${s.tom}`}>
              {s.titulo} ({s.itens.length})
            </h3>
            <ul className="space-y-2">
              {s.itens.map((item) => (
                <li key={item.chave}>
                  <button
                    type="button"
                    onClick={() => onLancar(item)}
                    className="flex w-full min-w-0 flex-col items-start gap-0.5 rounded-lg border border-[var(--mg-divider,#cbd5e1)] px-3 py-2 text-left max-lg:min-h-[44px]"
                    data-testid={`lancar-pendente-${item.chave}`}
                  >
                    <span className="text-[14px] font-semibold">{String(item.area_nome || "—").toUpperCase()}</span>
                    <span className="text-[13px]">
                      Etapa {item.etapa?.ordem} · {String(item.tipo_nome || "").toUpperCase()}
                    </span>
                    <span className="text-[12px] text-[var(--mg-text-2,#475569)]">
                      Prevista para {formatarData(item.data_prevista) || "—"}
                      {item.dias_atraso > 0 ? ` · ${item.dias_atraso} ${item.dias_atraso === 1 ? "dia" : "dias"} de atraso` : ""}
                      {item.etapa?.situacao ? ` · ${rotuloSituacaoEtapa(item.etapa.situacao)}` : ""}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
    </div>
  );
}
