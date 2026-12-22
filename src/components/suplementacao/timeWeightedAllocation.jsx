import { safeDivide } from "../utils/pecuariaUtils";
import { diasDeRelogio } from "@/lib/diaCivil";
import { ratearCicloPelasPassagens } from "@/domain/suplementacao/saldoDoCocho";


const parseDateLocal = (value) => {
  if (!value) return null;
  if (value instanceof Date) return new Date(value.getFullYear(), value.getMonth(), value.getDate());
  if (typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [ano, mes, dia] = value.split("-").map(Number);
    return new Date(ano, mes - 1, dia);
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
};

const diffDays = (start, end) => Math.max(0, Math.ceil(diasDeRelogio(start, end)));

export function buildTimeWeightedLoteAllocations({
  lotes = [],
  movimentacoes = [],
  areaIds = [],
  dataInicio,
  dataFim,
  consumoTotalPeriodo = 0,
}) {
  const inicio = parseDateLocal(dataInicio);
  const fim = parseDateLocal(dataFim);

  if (!inicio || !fim || fim <= inicio || !lotes.length) {
    return lotes.map((lote) => ({
      loteId: lote.id,
      cabecasAtuais: Number(lote.quantidade_cabecas || 0),
      diasAtivos: 0,
      animalDias: 0,
      percentualParticipacao: 0,
      consumoTotalLotePeriodoKg: 0,
      consumoPorCabecaDiaKg: 0,
      timeline: [],
    }));
  }

  const areaIdsSet = new Set(areaIds.filter(Boolean));
  const lotesMap = new Map(lotes.map((lote) => [lote.id, lote]));
  const movimentosOrdenados = movimentacoes
    .filter((mov) => lotesMap.has(mov.lote_id))
    .map((mov) => ({ ...mov, data: parseDateLocal(mov.data_movimentacao) }))
    .filter((mov) => mov.data)
    .sort((a, b) => a.data - b.data);

  const allocations = lotes.map((lote) => {
    const loteMovs = movimentosOrdenados.filter((mov) => mov.lote_id === lote.id);
    let cursor = inicio;
    let cabecasAtivas = Number(lote.quantidade_cabecas || 0);

    for (let i = loteMovs.length - 1; i >= 0; i -= 1) {
      const mov = loteMovs[i];
      if (mov.data >= fim) {
        const quantidade = Number(mov.quantidade_animais || 0);
        if (mov.tipo === "Entrada") cabecasAtivas -= quantidade;
        if (mov.tipo === "Saída") cabecasAtivas += quantidade;
      }
    }

    cabecasAtivas = Math.max(0, cabecasAtivas);
    const timeline = [];

    loteMovs.forEach((mov) => {
      if (mov.data < inicio || mov.data >= fim) return;
      const intervaloDias = diffDays(cursor, mov.data);
      if (intervaloDias > 0 && cabecasAtivas > 0) {
        timeline.push({
          inicio: cursor,
          fim: mov.data,
          dias: intervaloDias,
          cabecas: cabecasAtivas,
          animalDias: cabecasAtivas * intervaloDias,
        });
      }

      const quantidade = Number(mov.quantidade_animais || 0);
      const envolveArea = areaIdsSet.size === 0
        || areaIdsSet.has(mov.area_origem_id)
        || areaIdsSet.has(mov.area_destino_id);

      if (envolveArea) {
        if (mov.tipo === "Entrada") cabecasAtivas += quantidade;
        if (mov.tipo === "Saída") cabecasAtivas = Math.max(0, cabecasAtivas - quantidade);
      }

      cursor = mov.data;
    });

    const diasRestantes = diffDays(cursor, fim);
    if (diasRestantes > 0 && cabecasAtivas > 0) {
      timeline.push({
        inicio: cursor,
        fim,
        dias: diasRestantes,
        cabecas: cabecasAtivas,
        animalDias: cabecasAtivas * diasRestantes,
      });
    }

    const animalDias = timeline.reduce((sum, item) => sum + item.animalDias, 0);
    const diasAtivos = timeline.reduce((sum, item) => sum + item.dias, 0);

    return {
      loteId: lote.id,
      cabecasAtuais: Number(lote.quantidade_cabecas || 0),
      diasAtivos,
      animalDias,
      percentualParticipacao: 0,
      consumoTotalLotePeriodoKg: 0,
      consumoPorCabecaDiaKg: 0,
      timeline,
    };
  });

  const totalAnimalDias = allocations.reduce((sum, item) => sum + item.animalDias, 0);

  return allocations.map((item) => {
    const percentualParticipacao = safeDivide(item.animalDias, totalAnimalDias);
    const consumoTotalLotePeriodoKg = Number(consumoTotalPeriodo || 0) * percentualParticipacao;
    const consumoPorCabecaDiaKg = safeDivide(consumoTotalLotePeriodoKg, item.animalDias);

    return {
      ...item,
      percentualParticipacao,
      consumoTotalLotePeriodoKg,
      consumoPorCabecaDiaKg,
    };
  });
}

/**
 * Etapa 5 (D-PROD-412) — a mesma alocação ponderada por tempo, a partir do REBANHO do pasto: para cada grupo (pasto ×
 * categoria) do período, as cabeças × dias que o servidor somou do saldo do rebanho (`GET /rebanho/periodo`). Substitui
 * a reconstrução pelo cadastro de entrada congelado e pelas movimentações antigas. A chave de cada alocação é o id do
 * grupo (`posicao_id` da linha de suplementação).
 *
 * @param {object} p
 * @param {Array<{posicao_id: string, cabecas_dia: number, dias_ativos: number, cabecas_inicio: number, peso_medio_kg?: number|null}>} p.periodos
 * @param {number} [p.consumoTotalPeriodo]
 */
export function alocacoesPeloRebanhoDoPasto({ periodos = [], consumoTotalPeriodo = 0 }) {
  const lista = (Array.isArray(periodos) ? periodos : []).filter((p) => p && typeof p.posicao_id === "string");
  const totalAnimalDias = lista.reduce((t, p) => t + Math.max(0, Number(p.cabecas_dia || 0)), 0);
  return lista.map((p) => {
    const animalDias = Math.max(0, Number(p.cabecas_dia || 0));
    const percentualParticipacao = safeDivide(animalDias, totalAnimalDias);
    const consumoTotalLotePeriodoKg = Number(consumoTotalPeriodo || 0) * percentualParticipacao;
    return {
      loteId: p.posicao_id,
      cabecasAtuais: Number(p.cabecas_inicio || 0),
      diasAtivos: Number(p.dias_ativos || 0),
      animalDias,
      percentualParticipacao,
      consumoTotalLotePeriodoKg,
      consumoPorCabecaDiaKg: safeDivide(consumoTotalLotePeriodoKg, animalDias),
      pesoMedioKg: p.peso_medio_kg ?? null,
      timeline: [],
    };
  });
}
/**
 * D-PROD-440 (fatia 4) — a alocação do período pelas PASSAGENS do cocho (as linhas com `passagem_de`, gravadas pelo
 * servidor quando o gado entra ou sai do pasto): quem saiu fica com o consumo estimado dele e as demais dividem o
 * resto pelo esperado/dia × dias de cada uma (`ratearCicloPelasPassagens`, a mesma conta do servidor). A chave de
 * cada alocação é o id da LINHA (`loteId` = `linhaId`): a mesma posição pode ter mais de uma passagem no ciclo.
 *
 * @param {object} p
 * @param {Array<any>} p.passagens linhas de suplementação com `passagem_de`
 * @param {string} p.inicio dia do lançamento (AAAA-MM-DD)
 * @param {string} p.fim dia do fechamento (exclusivo)
 * @param {number} [p.consumoTotalPeriodo]
 * @param {number} [p.vazioDias]
 */
export function alocacoesPelasPassagens({ passagens = [], inicio, fim, consumoTotalPeriodo = 0, vazioDias = 0 }) {
  const r = ratearCicloPelasPassagens({ baseKg: Number(consumoTotalPeriodo || 0), sobraMedidaKg: 0, passagens, inicio, fim, vazioDias });
  return r.linhas.map((l) => ({
    loteId: l.passagemId,
    linhaId: l.passagemId,
    posicaoId: l.posicaoId,
    cabecasAtuais: l.cabecas,
    diasAtivos: l.dias,
    animalDias: l.cabecas * l.dias,
    percentualParticipacao: l.percentual,
    consumoTotalLotePeriodoKg: l.consumoKg,
    consumoPorCabecaDiaKg: l.porCabecaDiaKg ?? 0,
    esperadoKg: l.esperadoKg,
    estimada: l.estimada,
    timeline: [],
  }));
}
