import React, { useMemo, useState } from "react";
import B1Field, { B1_FIELD_CTL_CLS } from "@/components/cadastro/base1/B1Field";
import B1Select from "@/components/cadastro/base1/B1Select";
import { CampoDia } from "@/components/financeiroGestao/CamposLancamento";
import { filtrarHistorico, historicoDeLancamentos } from "@/domain/atividades/lancarAtividadeLogica";
import { formatarData, formatarQuantidade, formatarReais } from "@/components/processos-area/opcoesProcessoArea";

const FILTRO_VAZIO = Object.freeze({ area_id: "", tipo_id: "", de: "", ate: "", parceiro_id: "", bem_id: "" });

/**
 * ATIVIDADES-G1 (D-PROD-508) — Histórico de lançamentos: os do planejamento e os avulsos, filtrados por pasto, período,
 * tipo de atividade, funcionário e máquina. Tocar num item abre a ação (editar ou excluir) pelos fluxos existentes.
 * O R$ só aparece quando o servidor mandou o custo (permissão "ver custos").
 *
 * @param {{ planejamentos: any[], avulsos: any[], areas: any[], tipos: any[], funcionarios: any[], maquinas: any[],
 *   mostrarCusto: boolean, avisoAvulsos?: string|null, onAbrir: (item: any) => void }} props
 */
export default function HistoricoLancamentos({ planejamentos, avulsos, areas, tipos, funcionarios, maquinas, mostrarCusto, avisoAvulsos = null, onAbrir }) {
  const [filtros, setFiltros] = useState(FILTRO_VAZIO);
  const itens = useMemo(() => historicoDeLancamentos(planejamentos, avulsos), [planejamentos, avulsos]);
  const visiveis = useMemo(() => filtrarHistorico(itens, filtros), [itens, filtros]);
  const mudar = (campo) => (valor) => setFiltros((f) => ({ ...f, [campo]: valor }));

  return (
    <div className="space-y-3" data-testid="lancar-historico">
      {avisoAvulsos ? (
        <p role="status" className="text-[12px] text-amber-900" data-testid="lancar-historico-aviso-avulsos">
          Os lançamentos avulsos não carregaram: {avisoAvulsos}
        </p>
      ) : null}
      <div className="grid grid-cols-12 gap-2" data-testid="lancar-historico-filtros">
        <B1Field label="Pasto" span={6} hasValue={Boolean(filtros.area_id)}>
          <B1Select value={filtros.area_id} onChange={(e) => mudar("area_id")(e.target.value)} className={B1_FIELD_CTL_CLS} aria-label="Filtrar por pasto" pesquisa="sempre" maiusculas>
            <option value="">TODOS</option>
            {areas.map((a) => (
              <option key={a.id} value={String(a.id)}>{String(a.nome || "").toUpperCase()}</option>
            ))}
          </B1Select>
        </B1Field>
        <B1Field label="Tipo" span={6} hasValue={Boolean(filtros.tipo_id)}>
          <B1Select value={filtros.tipo_id} onChange={(e) => mudar("tipo_id")(e.target.value)} className={B1_FIELD_CTL_CLS} aria-label="Filtrar por tipo" pesquisa="sempre" maiusculas>
            <option value="">TODOS</option>
            {tipos.map((t) => (
              <option key={t.id} value={String(t.id)}>{String(t.nome || "").toUpperCase()}</option>
            ))}
          </B1Select>
        </B1Field>
        <CampoDia label="De" span={6} value={filtros.de} onChange={mudar("de")} testId="lancar-historico-de" />
        <CampoDia label="Até" span={6} value={filtros.ate} onChange={mudar("ate")} testId="lancar-historico-ate" />
        <B1Field label="Funcionário" span={6} hasValue={Boolean(filtros.parceiro_id)}>
          <B1Select value={filtros.parceiro_id} onChange={(e) => mudar("parceiro_id")(e.target.value)} className={B1_FIELD_CTL_CLS} aria-label="Filtrar por funcionário" pesquisa="sempre" maiusculas>
            <option value="">TODOS</option>
            {funcionarios.map((p) => (
              <option key={p.id} value={String(p.id)}>{String(p.nome || "").toUpperCase()}</option>
            ))}
          </B1Select>
        </B1Field>
        <B1Field label="Máquina" span={6} hasValue={Boolean(filtros.bem_id)}>
          <B1Select value={filtros.bem_id} onChange={(e) => mudar("bem_id")(e.target.value)} className={B1_FIELD_CTL_CLS} aria-label="Filtrar por máquina" pesquisa="sempre" maiusculas>
            <option value="">TODAS</option>
            {maquinas.map((m) => (
              <option key={m.id} value={String(m.id)}>{String(m.nome || m.codigo_frota || "").toUpperCase()}</option>
            ))}
          </B1Select>
        </B1Field>
      </div>
      {visiveis.length === 0 ? (
        <p className="text-[13px] text-[var(--mg-text-2,#475569)]" data-testid="lancar-historico-vazio">
          Nenhum lançamento com esses filtros.
        </p>
      ) : (
        <ul className="space-y-2" data-testid="lancar-historico-lista">
          {visiveis.map((item) => (
            <li key={item.chave}>
              <button
                type="button"
                onClick={() => onAbrir(item)}
                className="flex w-full min-w-0 flex-col items-start gap-0.5 rounded-lg border border-[var(--mg-divider,#cbd5e1)] px-3 py-2 text-left max-lg:min-h-[44px]"
                data-testid={`lancar-historico-item-${item.chave}`}
              >
                <span className="text-[13px] font-semibold">
                  {formatarData(item.data)} · {String(item.area_nome || "—").toUpperCase()}
                  {item.origem === "avulsa" ? " · AVULSA" : ""}
                </span>
                <span className="text-[13px]">
                  {String(item.tipo_nome || "").toUpperCase()} · {formatarQuantidade(item.quantidade, item.medido_em)}
                </span>
                <span className="text-[12px] text-[var(--mg-text-2,#475569)]">
                  {item.mao_de_obra.length ? `${item.mao_de_obra.length} funcionário(s)` : "Sem funcionário"}
                  {item.maquinas.length ? ` · ${item.maquinas.length} máquina(s)` : ""}
                  {item.produtos.length ? ` · ${item.produtos.length} produto(s)` : ""}
                  {mostrarCusto && item.custo && typeof item.custo.total !== "undefined" ? ` · ${formatarReais(item.custo.total)}` : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
