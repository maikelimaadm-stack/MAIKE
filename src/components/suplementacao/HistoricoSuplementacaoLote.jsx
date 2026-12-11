import React, { useEffect, useMemo, useState } from "react";
import { EVENTO_TEMA } from "@/lib/tema";

// D-PROD-542: o gráfico com as cores do sistema (linha, texto e texto secundário), relidas quando o tema muda.
// O SVG recebe a cor já resolvida; sem o token, vale a cor do texto em volta.
const RESERVA_CORES = { linha: "currentColor", texto: "currentColor", texto2: "currentColor", texto3: "currentColor" };
function lerCoresDoGrafico() {
  if (typeof window === "undefined" || !window.getComputedStyle) return RESERVA_CORES;
  const css = window.getComputedStyle(document.documentElement);
  const ler = (nome, reserva) => css.getPropertyValue(nome).trim() || reserva;
  return {
    linha: ler("--ds-linha", RESERVA_CORES.linha),
    texto: ler("--ds-texto", RESERVA_CORES.texto),
    texto2: ler("--ds-texto-2", RESERVA_CORES.texto2),
    texto3: ler("--ds-texto-3", RESERVA_CORES.texto3),
  };
}
const DICA_GRAFICO = { fontSize: 11, background: "var(--ds-superficie)", border: "1px solid var(--ds-linha)", borderRadius: 12, color: "var(--ds-texto)" };
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { LancLoteSegmento } from "@/components/lotes/LancamentoLoteUi";
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer, BarChart, Bar } from "recharts";
import { getMapaCachedData, refreshMapaCacheEntry } from "@/services/mapaCacheService";
import { formatDateBR } from "../utils/pecuariaUtils";
import { formatConsumoGramasCabDia, formatConsumoKgCabDia, formatQuantidadeTecnica } from "./formatters";
import { calcularResumoHistorico, filtrarHistoricoPorMeses, montarSerieConsumoDiario, montarSerieMensal } from "./suplementacaoResumoUtils";
import { linhasParaContar } from "@/domain/suplementacao/passagensDoCocho";
function DesvioIndicador({ real, esperado }) {
  if (!esperado || esperado <= 0 || !real) return <span className="text-[color:var(--ds-texto-3)]">-</span>;
  const desvio = ((real - esperado) / esperado) * 100;
  return (
    <div className="inline-flex items-center px-1.5 py-0.5 rounded-[var(--ds-r-pill)] border border-[color:var(--ds-borda)] bg-[var(--ds-superficie-suave)] text-[10px] font-semibold text-[color:var(--ds-texto)]">
      {desvio > 0 ? "+" : ""}{desvio.toFixed(0)}%
    </div>
  );
}

export default function HistoricoSuplementacaoLote({ loteId, loteNome }) {
  // PR174-R1 (D-PROD-107): no ledger o id recebido é de POSIÇÃO; o registro
  // guarda posicao_id (operacional) e lote_id = entrada (cadastro).
  const doLote = (h) => h.lote_id === loteId || h.posicao_id === loteId;
  const empresaSelecionadaId = localStorage.getItem('empresa_selecionada_id');
  const [periodoMeses, setPeriodoMeses] = useState("3");

  const queryClient = useQueryClient();
  const [cores, setCores] = useState(lerCoresDoGrafico);
  useEffect(() => {
    const aoTrocarTema = () => setCores(lerCoresDoGrafico());
    window.addEventListener(EVENTO_TEMA, aoTrocarTema);
    return () => window.removeEventListener(EVENTO_TEMA, aoTrocarTema);
  }, []);
  const { data: historico = [], isLoading } = useQuery({
    queryKey: ['suplementacao-lote', empresaSelecionadaId, loteId],
    queryFn: async () => {
      const cached = await getMapaCachedData('suplementacaoLote', empresaSelecionadaId);
      
      if (navigator.onLine) {
        if (cached?.length) {
          refreshMapaCacheEntry('suplementacaoLote', empresaSelecionadaId).then(fresh => {
            if (fresh?.length) queryClient.setQueryData(['suplementacao-lote', empresaSelecionadaId, loteId], fresh.filter(h => doLote(h)));
          });
          return cached.filter(h => doLote(h));
        } else {
          const fresh = await refreshMapaCacheEntry('suplementacaoLote', empresaSelecionadaId);
          return fresh.filter(h => doLote(h));
        }
      }
      return (cached || []).filter(h => doLote(h));
    },
    enabled: !!empresaSelecionadaId && !!loteId,
  });

  // D-PROD-440: as passagens do mesmo grupo no mesmo ciclo contam como UMA linha (sem somar as cabeças em dobro).
  const historicoFiltrado = useMemo(() => filtrarHistoricoPorMeses(linhasParaContar(historico), periodoMeses), [historico, periodoMeses]);
  const resumo = useMemo(() => calcularResumoHistorico(historicoFiltrado), [historicoFiltrado]);
  const dadosGraficoConsumo = useMemo(() => montarSerieConsumoDiario(historicoFiltrado), [historicoFiltrado]);
  const dadosGraficoMensal = useMemo(() => montarSerieMensal(historicoFiltrado), [historicoFiltrado]);

  // Enriquecer dados do gráfico com consumo esperado (quando disponível)
  const dadosGraficoComEsperado = useMemo(() => {
    return dadosGraficoConsumo.map((item) => {
      const registro = historicoFiltrado.find(h => {
        const dt = new Date(h.data_lancamento).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
        return dt === item.data;
      });
      const esperado = registro?.consumo_esperado_pv_lote_kg && registro?.cabecas_na_area > 0
        ? registro.consumo_esperado_pv_lote_kg / registro.cabecas_na_area
        : 0;
      return { ...item, esperado: esperado > 0 ? esperado : undefined };
    });
  }, [dadosGraficoConsumo, historicoFiltrado]);

  return (
    <div className="mk-hist">
      {/* D-PROD-117: o título "Histórico de Suplementação" é do diálogo; aqui só o lote e o período. */}
      <div className="mk-hist__secao-head">
        <h3 className="mk-hist__secao-titulo">{loteNome}</h3>
        <div className="mk-hist__periodo">
          <LancLoteSegmento
            rotulo="Período"
            valor={periodoMeses}
            onChange={setPeriodoMeses}
            opcoes={[
              { value: "1", label: "1 mês" },
              { value: "3", label: "3 meses" },
              { value: "6", label: "6 meses" },
              { value: "12", label: "1 ano" },
            ]}
          />
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        <div className="mk-hist__kpi"><div className="text-xs text-[color:var(--ds-texto-2)]">Lançamentos</div><div className="text-2xl font-bold text-[color:var(--ds-texto)]">{resumo.lancamentos}</div></div>
        <div className="mk-hist__kpi"><div className="text-xs text-[color:var(--ds-texto-2)]">Períodos fechados</div><div className="text-2xl font-bold text-[color:var(--ds-texto)]">{resumo.periodosValidos}</div></div>
        <div className="mk-hist__kpi"><div className="text-xs text-[color:var(--ds-texto-2)]">Média kg/cab/dia</div><div className="text-xl font-bold text-[color:var(--ds-texto)]">{formatConsumoKgCabDia(resumo.consumoMedioKgCabDia)}</div></div>
        <div className="mk-hist__kpi"><div className="text-xs text-[color:var(--ds-texto-2)]">Média g/cab/dia</div><div className="text-xl font-bold text-[color:var(--ds-texto)]">{formatConsumoGramasCabDia(resumo.consumoMedioKgCabDia)} g</div></div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-2">
        <div className="mk-hist__kpi lg:col-span-2"><div className="text-xs text-[color:var(--ds-texto-2)]">Consumo total do período</div><div className="text-2xl font-bold text-[color:var(--ds-texto)]">{formatQuantidadeTecnica(resumo.consumoTotalKg, 1)} kg</div><div className="text-[10px] text-[color:var(--ds-texto-2)]">Último lançamento: {resumo.ultimoLancamento ? formatDateBR(resumo.ultimoLancamento.data_lancamento) : '-'}</div></div>
        <div className="mk-hist__kpi"><div className="text-xs text-[color:var(--ds-texto-2)]">Último produto</div><div className="text-sm font-bold text-[color:var(--ds-texto)] break-words">{resumo.ultimoLancamento?.produto || '-'}</div></div>
      </div>

      {historicoFiltrado.length > 0 && (
        <>
          <section className="mk-ll__item">
            <header className="mk-ll__item-head"><div className="mk-ll__item-titulo">Consumo Real vs. Esperado</div></header>
            <div>
              <ResponsiveContainer width="100%" height={250}>
                <LineChart data={dadosGraficoComEsperado}>
                  <CartesianGrid strokeDasharray="3 3" stroke={cores.linha} />
                  <XAxis dataKey="data" tick={{ fontSize: 10, fill: cores.texto2 }} />
                  <YAxis tick={{ fontSize: 10, fill: cores.texto2 }} label={{ value: 'kg/cab/dia', angle: -90, position: 'insideLeft', fontSize: 10 }} />
                  <Tooltip contentStyle={DICA_GRAFICO} formatter={(value, name) => [`${Number(value).toFixed(3)} kg/cab/dia`, name]} />
                  <Legend wrapperStyle={{ fontSize: 10 }} />
                  <Line type="monotone" dataKey="consumo" stroke={cores.texto} strokeWidth={2} name="Consumo Real" />
                  <Line type="monotone" dataKey="esperado" stroke={cores.texto3} strokeWidth={2} strokeDasharray="5 5" name="Esperado (%PV)" connectNulls={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </section>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
            <section className="mk-ll__item">
            <header className="mk-ll__item-head"><div className="mk-ll__item-titulo">Consumo total por mês</div></header>
            <div>
                <ResponsiveContainer width="100%" height={250}>
                  <BarChart data={dadosGraficoMensal}>
                    <CartesianGrid strokeDasharray="3 3" stroke={cores.linha} />
                    <XAxis dataKey="mes" tick={{ fontSize: 10, fill: cores.texto2 }} />
                    <YAxis tick={{ fontSize: 10, fill: cores.texto2 }} label={{ value: 'kg', angle: -90, position: 'insideLeft', fontSize: 10 }} />
                    <Tooltip contentStyle={DICA_GRAFICO} formatter={(value) => [`${formatQuantidadeTecnica(value, 1)} kg`, 'Total']} />
                    <Legend wrapperStyle={{ fontSize: 10 }} />
                    <Bar dataKey="totalKg" fill={cores.texto2} name="Consumo Total (kg)" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
          </section>

            <section className="mk-ll__item">
            <header className="mk-ll__item-head"><div className="mk-ll__item-titulo">Produtos mais usados</div></header>
            <div>
                <div className="space-y-2 max-h-64 overflow-y-auto">
                  {resumo.consumoPorProduto.length === 0 ? (
                    <div className="text-center py-8 text-xs text-[color:var(--ds-texto-2)]">Sem períodos fechados.</div>
                  ) : resumo.consumoPorProduto.map((item) => (
                    <div key={item.produto} className="border border-[color:var(--ds-linha)] rounded-[var(--ds-r-card)] p-2 bg-[var(--ds-superficie)]">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-[color:var(--ds-texto)] break-words">{item.produto}</div>
                          <div className="text-[10px] text-[color:var(--ds-texto-2)]">{item.lancamentos} lançamento(s)</div>
                        </div>
                        <Badge variant="outline" className="text-xs">{formatQuantidadeTecnica(item.totalKg, 1)} kg</Badge>
                      </div>
                      <div className="text-[10px] text-[color:var(--ds-texto-2)] mt-1">Média: {formatConsumoKgCabDia(item.mediaKgCabDia)} kg/cab/dia</div>
                    </div>
                  ))}
                </div>
              </div>
          </section>
          </div>
        </>
      )}

      <section className="mk-ll__item">
            <header className="mk-ll__item-head"><div className="mk-ll__item-titulo">Detalhamento dos lançamentos</div></header>
            <div>
          {isLoading ? (
            <div className="text-center py-8 text-xs text-[color:var(--ds-texto-2)]">Carregando...</div>
          ) : historicoFiltrado.length === 0 ? (
            <div className="text-center py-8 text-xs text-[color:var(--ds-texto-2)]">Nenhum lançamento encontrado</div>
          ) : (
            <div className="mk-hist__lista">
              {historicoFiltrado.map((item) => {
                const periodoFechado = (item.dias_periodo || 0) > 0;
                const consumoReal = item.consumo_por_cabeca_dia_kg || 0;
                const consumoEsperado = item.consumo_esperado_pv_lote_kg && item.cabecas_na_area > 0
                  ? item.consumo_esperado_pv_lote_kg / item.cabecas_na_area
                  : 0;
                const pesoMedio = item.peso_medio_lote_kg || 0;

                return (
                  <div key={item.id} className="border border-[color:var(--ds-linha)] rounded-[var(--ds-r-card)] p-3 bg-[var(--ds-superficie)] hover:bg-[var(--ds-superficie-suave)] transition-colors">
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <div>
                        <div className="text-xs font-semibold text-[color:var(--ds-texto)]">{item.produto}</div>
                        <div className="text-[10px] text-[color:var(--ds-texto-2)]">{formatDateBR(item.data_lancamento)}</div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        {periodoFechado && consumoEsperado > 0 && (
                          <DesvioIndicador real={consumoReal} esperado={consumoEsperado} />
                        )}
                        <Badge variant="outline" className="text-[10px] text-[color:var(--ds-texto)] border-[color:var(--ds-borda)] bg-[var(--ds-superficie)]">
                          {periodoFechado ? 'Fechado' : 'Em aberto'}
                        </Badge>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-2 text-[10px]">
                      <div className="rounded-[var(--ds-r-campo)] border border-[color:var(--ds-linha)] bg-[var(--ds-superficie-suave)] p-1.5">
                        <div className="text-[color:var(--ds-texto-2)]">Cabeças</div>
                        <div className="font-bold text-[color:var(--ds-texto)]">{formatQuantidadeTecnica(item.cabecas_na_area || 0, 0)}</div>
                      </div>
                      <div className="rounded-[var(--ds-r-campo)] border border-[color:var(--ds-linha)] bg-[var(--ds-superficie-suave)] p-1.5">
                        <div className="text-[color:var(--ds-texto-2)]">Dias</div>
                        <div className="font-bold text-[color:var(--ds-texto)]">{formatQuantidadeTecnica(item.dias_periodo || 0, 0)}</div>
                      </div>
                      <div className="rounded-[var(--ds-r-campo)] border border-[color:var(--ds-linha)] bg-[var(--ds-superficie-suave)] p-1.5">
                        <div className="text-[color:var(--ds-texto-2)]">Peso médio</div>
                        <div className="font-bold text-[color:var(--ds-texto)]">{pesoMedio > 0 ? `${formatQuantidadeTecnica(pesoMedio, 0)} kg` : '-'}</div>
                      </div>
                      <div className="rounded-[var(--ds-r-campo)] border border-[color:var(--ds-linha)] bg-[var(--ds-superficie-suave)] p-1.5">
                        <div className="text-[color:var(--ds-texto-2)]">Realizado</div>
                        <div className="font-bold text-[color:var(--ds-texto)]">{periodoFechado ? `${formatConsumoKgCabDia(consumoReal)} kg` : '-'}</div>
                      </div>
                      <div className="rounded-[var(--ds-r-campo)] border border-[color:var(--ds-linha)] bg-[var(--ds-superficie-suave)] p-1.5">
                        <div className="text-[color:var(--ds-texto-2)]">Esperado (%PV)</div>
                        <div className="font-bold text-[color:var(--ds-texto)]">{consumoEsperado > 0 ? `${consumoEsperado.toFixed(3)} kg` : '-'}</div>
                      </div>
                      <div className="rounded-[var(--ds-r-campo)] border border-[color:var(--ds-linha)] bg-[var(--ds-superficie-suave)] p-1.5">
                        <div className="text-[color:var(--ds-texto-2)]">Total lote</div>
                        <div className="font-bold text-[color:var(--ds-texto)]">{formatQuantidadeTecnica(item.consumo_total_lote_periodo_kg || 0, 1)} kg</div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
          </section>
    </div>
  );
}