/** Fontes calculadas do consumo das máquinas, sobre a mesma conta de tanque cheio da tela de Abastecimentos. */
import { ErroPlataforma } from '../../../../compartilhado/plataforma/index.js';
import { dec } from '../../modules/financeiro/decimalFinanceiro.js';
import { intervalosDaFazenda, metricaDoMedidor } from '../../modules/patrimonio/abastecimentoConsumo.js';

/** @typedef {import('../catalogoDados/contratoFonte.js').PedidoDeLeitura} PedidoDeLeitura */

const unidadeDoUso = (/** @type {string} */ medida) => (medida.endsWith('_HORA') ? 'h' : 'km');
/** O tanque; no lançamento sem tanque (D-PROD-760), o produto. */
const tanqueOuProduto = (/** @type {{ tanque_id: string|null, produto_id: string }} */ a) => a.tanque_id ?? `produto:${a.produto_id}`;
const demais = () => new ErroPlataforma('CONSULTA_GRANDE_DEMAIS', 'abastecimentos demais; use um período menor');

/** Os intervalos com leitura válida (sem ela não há consumo: ficam de fora, nunca viram zero). @param {PedidoDeLeitura} pedido */
const intervalosValidos = async ({ tx, clienteId, empresaId, periodo, recorte, limite }) => {
  const lidos = await intervalosDaFazenda(tx, clienteId, empresaId, { bemId: recorte.bem_id ?? null, de: periodo?.de ?? null, ate: periodo?.ate ?? '9999-12-31', limite });
  if (lidos.length >= limite) throw demais();
  return lidos.filter((i) => i.situacao === 'CALCULADO');
};
/** @param {PedidoDeLeitura} pedido @param {string[]} ids @returns {Promise<Map<string, string>>} */
const nomesDosBens = async ({ tx, clienteId, empresaId }, ids) => new Map(ids.length
  ? (await tx.bemPatrimonial.findMany({ where: { cliente_id: clienteId, empresa_id: empresaId, id: { in: ids } }, select: { id: true, nome: true } })).map((/** @type {any} */ b) => [b.id, b.nome]) : []);

/** Uma linha por intervalo de cada tanque. @param {PedidoDeLeitura} pedido */
export const lerConsumo = async (pedido) => {
  const intervalos = await intervalosValidos(pedido);
  const nomes = await nomesDosBens(pedido, [...new Set(intervalos.map((i) => i.bem_id))]);
  return intervalos.map((i) => ({
    data: i.data, bem_id: i.bem_id, bem: nomes.get(i.bem_id) ?? null, medida: i.metrica,
    quantidade: i.quantidade, unidade: i.unidade, uso: i.intervalo, uso_unidade: unidadeDoUso(i.metrica),
  }));
};

/** Tanque que gasta menos de um décimo do que mais gasta na máquina é de aditivo (como o Arla), não de combustível. */
const DE_ADITIVO = '0.1';

/**
 * Uma linha por máquina e medida. As horas (ou os quilômetros) contam uma vez só, mesmo com vários tanques: o gasto da
 * máquina é a soma do gasto por hora de cada tanque. Com dois tanques cheios no período, a conta é a deles; sem nenhum, é
 * estimada: o que entrou depois do primeiro abastecimento ÷ o que o medidor andou do primeiro ao último.
 * @param {PedidoDeLeitura} pedido
 */
export const lerConsumoPorMaquina = async (pedido) => {
  const { tx, clienteId, empresaId, periodo, recorte, limite } = pedido;
  /** @type {Map<string, { bem_id: string, medida: string, unidade: string, data: string, metodo: string, tanques: Map<string, { quantidade: any, uso: any }> }>} */
  const maquinas = new Map();
  const juntar = (/** @type {any} */ x, /** @type {string} */ metodo) => {
    const chave = `${x.bem_id}|${x.medida}`;
    const m = maquinas.get(chave) ?? { bem_id: x.bem_id, medida: x.medida, unidade: x.unidade, data: x.data, metodo, tanques: new Map() };
    const tanque = tanqueOuProduto(x);
    const t = m.tanques.get(tanque) ?? { quantidade: dec(0), uso: dec(0) };
    m.tanques.set(tanque, { quantidade: t.quantidade.plus(x.quantidade), uso: t.uso.plus(x.uso) });
    if (x.data > m.data) m.data = x.data;
    maquinas.set(chave, m);
  };
  for (const i of await intervalosValidos(pedido)) juntar({ ...i, medida: i.metrica, uso: i.intervalo }, 'TANQUE_CHEIO');
  const comCheio = new Set([...maquinas.values()].map((m) => m.bem_id));

  const lancados = await tx.abastecimentoBem.findMany({
    where: {
      cliente_id: clienteId, empresa_id: empresaId, status: 'CONFIRMADO', medidor_tipo: { in: ['HORIMETRO', 'ODOMETRO'] },
      ...(recorte.bem_id ? { bem_id: recorte.bem_id } : {}),
      ...(periodo ? { data_operacional: { ...(periodo.de ? { gte: new Date(`${periodo.de}T00:00:00.000Z`) } : {}), lte: new Date(`${periodo.ate}T00:00:00.000Z`) } } : {}),
    },
    select: { bem_id: true, tanque_id: true, produto_id: true, unidade: true, medidor_tipo: true, medidor_leitura: true, quantidade: true, data_operacional: true },
    orderBy: [{ data_operacional: 'asc' }, { medidor_leitura: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }], take: limite,
  });
  if (lancados.length >= limite) throw demais();
  /** @type {Map<string, any[]>} */
  const porTanque = new Map();
  for (const a of lancados) {
    if (comCheio.has(a.bem_id)) continue;
    const chave = [a.bem_id, tanqueOuProduto(a), a.unidade, a.medidor_tipo].join('|');
    porTanque.set(chave, [...(porTanque.get(chave) ?? []), a]);
  }
  for (const linhas of porTanque.values()) {
    // Sem leitura (D-PROD-760), o abastecimento não marca o começo nem o fim, mas o que entrou no meio conta.
    const comLeitura = linhas.filter((a) => a.medidor_leitura !== null);
    const [primeira, ultima] = [comLeitura[0], comLeitura[comLeitura.length - 1]];
    if (!primeira || primeira === ultima) continue;
    const uso = dec(ultima.medidor_leitura).minus(dec(primeira.medidor_leitura));
    const medida = metricaDoMedidor(primeira.medidor_tipo, primeira.unidade)?.metrica;
    if (!medida || !uso.gt(0)) continue;
    const quantidade = linhas.slice(linhas.indexOf(primeira) + 1, linhas.indexOf(ultima) + 1).reduce((t, a) => t.plus(dec(a.quantidade)), dec(0));
    juntar({ ...primeira, medida, quantidade, uso, data: ultima.data_operacional.toISOString().slice(0, 10) }, 'ESTIMADO');
  }

  const nomes = await nomesDosBens(pedido, [...new Set([...maquinas.values()].map((m) => m.bem_id))]);
  return [...maquinas.values()].map((m) => {
    const tanques = [...m.tanques.values()].map((t) => ({ ...t, ritmo: t.quantidade.dividedBy(t.uso) }));
    const maior = tanques.reduce((a, t) => (t.ritmo.gt(a) ? t.ritmo : a), dec(0));
    const usados = tanques.filter((t) => t.ritmo.gte(maior.times(DE_ADITIVO)));
    const uso = usados.reduce((a, t) => (t.uso.gt(a) ? t.uso : a), dec(0));
    const quantidade = usados.length === 1 ? usados[0].quantidade : usados.reduce((a, t) => a.plus(t.ritmo), dec(0)).times(uso);
    return {
      data: m.data, bem_id: m.bem_id, bem: nomes.get(m.bem_id) ?? null, medida: m.medida, metodo: m.metodo, tanques: usados.length,
      quantidade: quantidade.toFixed(8), unidade: m.unidade, uso: uso.toFixed(8), uso_unidade: unidadeDoUso(m.medida),
    };
  });
};
