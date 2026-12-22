/**
 * Alertas de suplementação do Mapa Geral.
 *
 * D-PROD-178: os alertas de PONTO (cocho e depósito) vêm do SSOT
 * `src/domain/suplementacao/nivelSuplementacao.js` — o mesmo dia civil
 * (`hoje`), a mesma taxa (`consumo_esperado_pv_kg` do lançamento) e o mesmo
 * saldo (depósito sem Produto em L, P-11) do marcador e dos detalhes. Sem
 * estimativa não há "Cocho sem produto".
 *
 * Os alertas de LOTE (`suplementacao_pendente`) ficam como estavam — fora do
 * escopo da D-PROD-178 — e DIVERGEM conscientemente do SSOT num ponto: sem
 * `consumo_esperado_pv_kg` no evento, usam como taxa o MAIOR %PV entre todos os
 * produtos da empresa aplicado às cabeças da área. Os dias contam em dias civis
 * contra o mesmo `hoje` dos alertas de ponto (antes, blocos de 24 h desde a
 * meia-noite UTC da data: no Brasil, o lançamento de hoje já contava 1 dia às 21h).
 * O fallback do "maior %PV" só considera produtos ATIVOS: o mapa passa o
 * cadastro inteiro (inativos inclusive), porque a unidade de um lote de
 * estoque não depende de o produto estar ativo (P-11), e os alertas de lote
 * continuam como eram.
 */
import { consumoEsperadoGrupoDia } from "../suplementacao/consumoPVUtils";
import { normalizeText } from "../suplementacao/estoqueSuplementacaoUtils";
import { calcularNivelCocho, calcularNivelDeposito, consumoDiarioDosRebanhos } from "@/domain/suplementacao/nivelSuplementacao";
import { diasEntre, ehDiaValido, hojeNoFuso } from "@/lib/diaCivil";
import { numeroNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

/**
 * O dia civil (AAAA-MM-DD) da data do lançamento, pelos números do texto (sem fuso). Sem dia válido → null.
 * @param {unknown} value
 */
const diaDaData = (value) => {
  const dia = /^(\d{4}-\d{2}-\d{2})/.exec(String(value ?? ""))?.[1] ?? "";
  return ehDiaValido(dia) ? dia : null;
};

/**
 * Dias civis passados desde a data até `hoje` (AAAA-MM-DD, o dia da fazenda). Antes eram blocos de 24 h desde a
 * meia-noite UTC: no Brasil, o lançamento de hoje já contava 1 dia depois das 21h. Sem data → Infinity (como antes).
 * @param {unknown} from @param {string} hoje
 */
const diffDays = (from, hoje) => {
  const dia = diaDaData(from);
  const n = dia ? diasEntre(dia, hoje) : null;
  return n === null ? Infinity : Math.max(0, n);
};

const getAreaIdsFromPonto = (ponto) => {
  if (Array.isArray(ponto.area_vinculada_ids) && ponto.area_vinculada_ids.length) return ponto.area_vinculada_ids;
  if (ponto.area_vinculada_id) return [ponto.area_vinculada_id];
  if (ponto.area_id) return [ponto.area_id];
  return [];
};

const buildAreaConsumoMap = (lotes = [], produtos = []) => {
  const produtosMap = new Map(produtos.filter((produto) => produto?.ativo !== false).map((produto) => [produto.id, produto]));
  const areaMap = new Map();

  lotes.forEach((lote) => {
    if (!lote.area_atual_id || lote.status !== "Ativo") return;
    const current = areaMap.get(lote.area_atual_id) || {
      areaId: lote.area_atual_id,
      cabecas: 0,
      pesoTotal: 0,
      lotes: [],
      consumoDiarioEstimadoKg: 0,
    };

    const cabecas = Number(lote.quantidade_cabecas || 0);
    const peso = Number(lote.peso_medio_kg || 0);
    current.cabecas += cabecas;
    current.pesoTotal += peso * cabecas;
    current.lotes.push(lote);
    areaMap.set(lote.area_atual_id, current);
  });

  areaMap.forEach((item) => {
    const pesoMedio = item.cabecas > 0 ? item.pesoTotal / item.cabecas : 0;
    let maiorConsumo = 0;

    produtosMap.forEach((produto) => {
      const percentual = Number(produto.percentual_consumo_pv || 0);
      if (percentual <= 0) return;
      const consumo = consumoEsperadoGrupoDia(pesoMedio, percentual, item.cabecas);
      if (consumo > maiorConsumo) maiorConsumo = consumo;
    });

    item.pesoMedio = pesoMedio;
    item.consumoDiarioEstimadoKg = maiorConsumo;
  });

  return areaMap;
};

const buildEventoCobertura = (evento, fallbackConsumoDiario, hoje) => {
  const quantidade = Number(evento.quantidade_total_kg || 0);
  const sobra = Number(evento.sobra_kg || 0);
  const consumo = Number(evento.consumo_esperado_pv_kg || fallbackConsumoDiario || 0);
  const total = quantidade + sobra;
  const diasCobertura = consumo > 0 ? total / consumo : 0;
  const diasPassados = diffDays(evento.data_lancamento, hoje);
  const diasRestantes = Math.max(0, diasCobertura - diasPassados);

  return {
    quantidade,
    sobra,
    consumo,
    total,
    diasCobertura,
    diasPassados,
    diasRestantes,
  };
};

/** Dias com até 1 casa, em pt-BR ("2", "0,8"). @param {number} dias */
const formatarDias = (dias) => numeroNaTela(dias, { minimumFractionDigits: 0, maximumFractionDigits: 1 });

/**
 * @param {{ lotes?: any[], pontosSuplementacao?: any[], eventosSupl?: any[], estoqueLotes?: any[], produtos?: any[], hoje?: string }} entrada
 *   `hoje`: dia civil AAAA-MM-DD no fuso da fazenda (padrão: `hojeNoFuso(null)`,
 *   o relógio do navegador). Os alertas de ponto e os de lote usam este dia.
 * @returns {{ alertasLote: Map<any, any[]>, alertasPonto: Map<any, any> }}
 */
export function buildMapaAlertasSuplementacao({
  lotes = [],
  pontosSuplementacao = [],
  eventosSupl = [],
  estoqueLotes = [],
  produtos = [],
  hoje = hojeNoFuso(null),
}) {
  const areaConsumoMap = buildAreaConsumoMap(lotes, produtos);
  const cochos = pontosSuplementacao.filter((ponto) => normalizeText(ponto.categoria_ponto || "COCHO") !== "DEPOSITO");
  const depositos = pontosSuplementacao.filter((ponto) => normalizeText(ponto.categoria_ponto || "") === "DEPOSITO");

  const alertasLote = new Map();
  const alertasPonto = new Map();

  areaConsumoMap.forEach((areaInfo, areaId) => {
    const cochosDaArea = cochos.filter((ponto) => getAreaIdsFromPonto(ponto).includes(areaId));
    const eventosDaArea = eventosSupl
      .filter((evento) => cochosDaArea.some((ponto) => ponto.id === evento.ponto_suplementacao_id))
      .sort((a, b) => new Date(b.data_lancamento).getTime() - new Date(a.data_lancamento).getTime());

    const ultimoEvento = eventosDaArea[0] || null;
    const cobertura = ultimoEvento ? buildEventoCobertura(ultimoEvento, areaInfo.consumoDiarioEstimadoKg, hoje) : null;
    const semCocho = cochosDaArea.length === 0;
    const semHistorico = !ultimoEvento;
    const semCobertura = cobertura ? cobertura.diasRestantes <= 0 : true;
    const semLancamentoRecente = ultimoEvento ? diffDays(ultimoEvento.data_lancamento, hoje) >= 2 : true;
    const precisaSuplementacao = semCocho || semHistorico || (semCobertura && semLancamentoRecente);

    areaInfo.lotes.forEach((lote) => {
      const alertas = [];
      if (precisaSuplementacao) {
        alertas.push({
          tipo: "suplementacao_pendente",
          severidade: semCocho || semHistorico ? "critico" : "alerta",
          titulo: semCocho ? t("livestock.areaSemCochoVinculado", "Área sem cocho vinculado") : semHistorico ? t("livestock.semHistoricoDeSuplementacao", "Sem histórico de suplementação") : t("livestock.reposicaoDeSuplementacaoPendente", "Reposição de suplementação pendente"),
          descricao: semCocho
            ? t("livestock.oLoteEstaEmUmaAreaSem", "O lote está em uma área sem cocho cadastrado.")
            : semHistorico
              ? t("livestock.oLotePrecisaDeSuplementacaoEAinda", "O lote precisa de suplementação e ainda não possui lançamento registrado.")
              : t("livestock.aCoberturaEstimadaAcabouHaDiaS", "A cobertura estimada acabou há {{data_lancamento}} dia(s).", { data_lancamento: Math.max(0, diffDays(ultimoEvento?.data_lancamento, hoje) - Math.floor(cobertura?.diasCobertura || 0)) }),
          diasSemLancamento: ultimoEvento ? diffDays(ultimoEvento.data_lancamento, hoje) : null,
          diasCoberturaRestante: cobertura?.diasRestantes ?? 0,
        });
      }
      alertasLote.set(lote.id, alertas);
    });
  });

  cochos.forEach((cocho) => {
    const nivel = calcularNivelCocho({ ponto: cocho, eventos: eventosSupl, hoje, pontos: pontosSuplementacao });
    const estimada = nivel.confiabilidade === "estimada" && nivel.taxaConsumoKgDia != null;
    const consumoDiario = estimada ? nivel.taxaConsumoKgDia : 0;
    const base = nivel.baseCicloKg ?? 0;
    const cobertura = nivel.evento ? {
      quantidade: nivel.fornecidoKg ?? 0,
      sobra: nivel.sobraAnteriorKg ?? 0,
      consumo: consumoDiario,
      total: base,
      diasCobertura: estimada && consumoDiario > 0 ? base / consumoDiario : null,
      diasPassados: nivel.diasDecorridos,
      diasRestantes: nivel.diasRestantesEstimados,
    } : null;

    alertasPonto.set(cocho.id, { consumoDiario, cobertura, alertas: nivel.alertas, nivel });
  });

  depositos.forEach((deposito) => {
    const nivel = calcularNivelDeposito({ deposito, estoqueLotes, produtos });
    const saldoAtual = nivel.saldoKg;

    // Cobertura: o consumo do rebanho puxado pelos cochos ligados, uma taxa
    // por rebanho (cochos do mesmo produto nas mesmas áreas são o mesmo
    // rebanho — somar seria dupla contagem). Ver `consumoDiarioDosRebanhos`.
    const cochosDoDeposito = cochos.filter((cocho) => cocho.deposito_origem_id === deposito.id);
    const consumoDiario = consumoDiarioDosRebanhos(cochosDoDeposito.map((cocho) => ({ ponto: cocho, nivel: alertasPonto.get(cocho.id)?.nivel })).filter((item) => item.nivel));
    const estoqueMinimo = nivel.estoqueMinimoKg ?? 0;
    const diasCobertura = consumoDiario > 0 ? saldoAtual / consumoDiario : null;
    const alertasNivel = nivel.alertas.filter((alerta) => alerta.tipo !== "deposito_acima_limite");
    const alertasExcesso = nivel.alertas.filter((alerta) => alerta.tipo === "deposito_acima_limite");
    const alertas = [...alertasNivel];

    if (diasCobertura != null && diasCobertura <= 2) {
      alertas.push({ tipo: "deposito_cobertura_baixa", severidade: diasCobertura <= 1 ? "critico" : "alerta", titulo: t("livestock.baixaCoberturaDoDeposito", "Baixa cobertura do depósito"), descricao: t("livestock.saldoCobreCercaDeDiaS", "Saldo cobre cerca de {{diasCobertura}} dia(s).", { diasCobertura: formatarDias(diasCobertura) }) });
    }

    alertasPonto.set(deposito.id, { saldoAtual, estoqueMinimo, consumoDiario, diasCobertura, alertas: [...alertas, ...alertasExcesso], isDeposito: true, nivel });
  });

  return { alertasLote, alertasPonto };
}

