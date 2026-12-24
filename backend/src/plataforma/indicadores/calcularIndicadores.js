/**
 * Indicadores — o cálculo. Somente leitura, tudo numa fotografia só do banco (dois indicadores da mesma resposta nunca
 * veem dados diferentes), com a permissão de quem pede, relida a cada chamada.
 *
 * Cada item volta com a sua `situacao`:
 *   OK            — tem valor;
 *   SEM_VALOR     — a conta não tem resposta; `motivo` diz por quê (VALOR_AUSENTE, DIVISAO_POR_ZERO, UNIDADES_MISTURADAS,
 *                   MOEDAS_MISTURADAS, SEM_DADOS, PERIODO_FUTURO, CONSULTA_GRANDE_DEMAIS). Nunca vira zero;
 *   SEM_PERMISSAO — a pessoa não vê alguma fonte ou campo da conta.
 */
import {
  ErroPlataforma, VERSAO_MOTOR, avaliarFormula, compilarFormula, diasEntre, periodoDeComparacao, periodoDeComparacaoAteHoje, resolverPeriodo, mesmoPeriodo, unidadeCanonica,
} from '../../../../compartilhado/plataforma/index.js';
import { camposPermitidos, citadosPor, podeExportar } from '../catalogoDados/catalogoDados.js';
import { lerFonte } from '../catalogoDados/leitorFonte.js';
import { contextoDoIndicador } from './contratoIndicador.js';

export const MAXIMO_POR_CHAMADA = 20;

/** @typedef {import('./contratoIndicador.js').IndicadorPronto} IndicadorPronto @typedef {import('../../../../compartilhado/plataforma/periodos.js').Periodo} Periodo */

/** Campos que as contas de um indicador usam em cada tabela. @param {IndicadorPronto} i @returns {Record<string, Set<string>>} */
export const camposPorTabela = (i) => {
  const r = Object.fromEntries(Object.entries(i.tabelas).map(([nome, t]) => [nome, new Set([...citadosPor(t.onde), ...Object.keys(t.recorte ?? {}), ...(t.data ? [t.data] : []), ...(i.unidades?.somados.map((u) => u.unidade_de) ?? [])])]));
  const andar = (no) => {
    if (!no || typeof no !== 'object') return;
    if (typeof no.tabela === 'string') { [no.valor, no.peso, no.onde].flatMap(citadosPor).forEach((c) => r[no.tabela].add(c)); return; }
    Object.values(no).forEach(andar);
  };
  andar(i.formula);
  andar(i.alternativa);
  return r;
};

/** Os cadastros por onde o indicador inteiro pode ser recortado (o mesmo campo em todas as fontes). @param {IndicadorPronto} i @param {ReadonlyMap<string, any>} catalogo */
export const recortesDo = (i, catalogo) => {
  // Pelo que já vem escolhido na definição não se separa de novo.
  const fixos = new Set(Object.values(i.tabelas).flatMap((t) => Object.keys(t.recorte ?? {})));
  const [primeira, ...outras] = i.fontes.map((f) => catalogo.get(f).campos.filter((c) => c.cadastro && !fixos.has(c.id)));
  return primeira.filter((c) => outras.every((o) => o.some((x) => x.id === c.id && x.cadastro === c.cadastro))).map((c) => ({ campo: c.id, cadastro: c.cadastro }));
};

/** A pessoa vê tudo que a conta usa? */
export const indicadorPermitido = (i, { indicadores, catalogo, permite }) => i.ordem.every((id) => {
  const parte = indicadores.get(id);
  return Object.entries(camposPorTabela(parte)).every(([nome, usados]) => {
    const vistos = camposPermitidos(catalogo.get(parte.tabelas[nome].fonte), permite);
    return vistos !== null && [...usados].every((c) => vistos.some((v) => v.id === c));
  });
});

/** Pode levar para fora do sistema tudo que a conta usa? @param {string} id @param {{ indicadores: ReadonlyMap<string, any>, catalogo: ReadonlyMap<string, any>, permite: any }} o */
export const indicadorExportavel = (id, { indicadores, catalogo, permite }) => indicadores.get(id).ordem.every((/** @type {string} */ parte) => {
  const i = indicadores.get(parte);
  return Object.entries(camposPorTabela(i)).every(([nome, usados]) => podeExportar(catalogo.get(i.tabelas[nome].fonte), usados, permite));
});

/** A lista para a tela e para a IA: o que é, como se calcula, e por onde se recorta. */
export const listarIndicadores = ({ indicadores, catalogo, permite }) => [...indicadores.values()].filter((i) => indicadorPermitido(i, { indicadores, catalogo, permite })).map((i) => ({
  id: i.id, modulo: i.modulo, nome: i.nome, descricao: i.descricao, versao: i.versao, unidade: i.unidade ?? (unidadeCanonica(i.grandeza) || null), casas: i.casas,
  periodo_padrao: i.periodo?.padrao ?? null, recortes: recortesDo(i, catalogo), exportavel: indicadorExportavel(i.id, { indicadores, catalogo, permite }),
  ...(i.proprio ? { proprio: true, meta: i.objetivo ?? null, relatorio: i.relatorio } : {}),
  parametros: Object.entries(i.parametros ?? {}).map(([id, p]) => ({ id, nome: p.nome, padrao: p.padrao, minimo: p.minimo, maximo: p.maximo })),
}));

const DA_META = Object.freeze({ campos: { valor: { tipo: 'decimal' }, meta: { tipo: 'decimal' } }, casas: 1 });
/**
 * Como o valor está em relação à meta. A meta do mês não se compara com o valor do dia, nem a da fazenda com o de uma máquina só,
 * nem a em reais com o que saiu em dólar.
 * @param {IndicadorPronto} i @param {string|null} valor @param {{ doRelatorio?: { valor: string, quando: string }, pedido?: any, recorte: Record<string, string>, moeda: string, moedaDaFazenda: string }} o  `doRelatorio`: a meta escrita no relatório que o mostra, já no período e no recorte dele (D-PROD-854)
 */
const metaDe = (i, valor, { doRelatorio, pedido, recorte, moeda, moedaDaFazenda }) => {
  const dele = (pedido && i.periodo && !mesmoPeriodo(pedido, i.periodo.padrao)) || Object.keys(recorte).length ? null : i.objetivo;
  const objetivo = doRelatorio ?? dele;
  if (!objetivo || moeda !== moedaDaFazenda) return null;
  if (valor === null) return { ...objetivo, percentual: null, bateu: null };
  const contas = { valor, meta: objetivo.valor };
  const op = objetivo.quando === 'ate' ? 'menor_igual' : 'maior_igual';
  const bateu = avaliarFormula({ op: 'se', condicao: { campo: 'valor', op, valor: { campo: 'meta' } }, args: [{ valor: '1' }, { valor: '0' }] }, contas, DA_META);
  // De uma meta zero ou negativa não há porcentagem que se entenda.
  const parte = Number(objetivo.valor) <= 0 ? { ok: false, valor: null } : avaliarFormula({ op: 'percentual', args: [{ campo: 'valor' }, { campo: 'meta' }] }, contas, DA_META);
  return { ...objetivo, percentual: parte.ok ? parte.valor : null, bateu: bateu.ok ? Number(bateu.valor) === 1 : null };
};

/**
 * Calcula indicadores.
 * @param {{
 *   tx: any, clienteId: string, empresaId: string, hoje: string, moeda: string, casasDaMoeda: (moeda: string|null) => number,
 *   indicadores: ReadonlyMap<string, IndicadorPronto>, catalogo: ReadonlyMap<string, any>, permite: (e: [string, string]) => boolean,
 *   ids: string[], periodo?: any, comparar?: string|null, recorte?: Record<string, string>, parametros?: Record<string, string>, limite?: number, objetivos?: Record<string, { valor: string, quando: string }>,
 * }} p
 */
export const calcularIndicadores = async (p) => {
  const { tx, clienteId, empresaId, hoje, indicadores, catalogo, recorte = {}, parametros = {}, objetivos = {} } = p;
  if (!p.ids.length || p.ids.length > MAXIMO_POR_CHAMADA) throw new ErroPlataforma('LIMITE_EXCEDIDO', `de 1 a ${MAXIMO_POR_CHAMADA} indicadores por vez`, 'ids');
  for (const id of p.ids) if (!indicadores.has(id)) throw new ErroPlataforma('INDICADOR_DESCONHECIDO', `indicador desconhecido: ${id}`, 'ids');

  /** Leituras já feitas nesta chamada: a mesma fonte, com o mesmo corte, vai ao banco uma vez. @type {Map<string, Promise<any[]>>} */
  const lidas = new Map();
  const ler = (/** @type {IndicadorPronto} */ i, nome, usados, periodo) => {
    const t = i.tabelas[nome];
    const fonte = catalogo.get(t.fonte);
    const corte = (fonte.natureza !== 'fato' && !t.data) || t.ler === 'tudo' ? null : { de: t.ler === 'ate_o_fim' ? null : periodo.de, ate: periodo.ate, ...(t.data ? { campo: t.data } : {}) };
    const de = { ...recorte, ...t.recorte };
    const campos = [...usados].sort();
    const chave = JSON.stringify([t.fonte, campos, t.onde ?? null, corte, de]);
    if (!lidas.has(chave)) lidas.set(chave, lerFonte(fonte, { tx, clienteId, empresaId, campos, periodo: corte, recorte: de, condicao: t.onde, hoje, limite: p.limite }));
    return /** @type {Promise<any[]>} */ (lidas.get(chave));
  };

  const lerParametros = (/** @type {IndicadorPronto} */ i) => Object.fromEntries(Object.entries(i.parametros ?? {}).map(([id, def]) => {
    const texto = parametros[id] ?? def.padrao;
    const fora = avaliarFormula({ op: 'se', condicao: { campo: 'v', op: 'entre', valor: [def.minimo, def.maximo] }, args: [{ valor: '1' }, { valor: '0' }] }, { v: texto }, { campos: { v: { tipo: def.tipo } } });
    if (!fora.ok || fora.valor !== '1') throw new ErroPlataforma('PARAMETRO_INVALIDO', `${def.nome}: de ${def.minimo} a ${def.maximo}`, id);
    return [id, texto];
  }));

  /** Há registro dele para a frente (vencimento, prazo)? O resto do período também já está escrito. @param {IndicadorPronto} i */
  const temAdiante = async (i, periodo) => {
    const usados = camposPorTabela(i);
    for (const [nome, t] of Object.entries(i.tabelas)) {
      if (!t.data) continue;
      if (catalogo.get(t.fonte).campos.find((c) => c.id === t.data)?.adiante) return true;
      if ((await ler(i, nome, usados[nome], periodo)).some((l) => l[/** @type {string} */ (t.data)] > hoje)) return true;
    }
    return false;
  };

  /** Um indicador num período. `casas` nulo = exato, para entrar na conta de outro. */
  const calcular = async (/** @type {IndicadorPronto} */ i, periodo, casas) => {
    /** @type {Record<string, string|null>} */
    const outros = {};
    const avisos = [];
    for (const id of i.usa ?? []) {
      const r = await calcular(/** @type {IndicadorPronto} */ (indicadores.get(id)), periodo, null);
      if (r.valor === null) return { ...r, avisos };
      outros[id] = r.valor;
      avisos.push(...r.avisos);
    }
    const usados = camposPorTabela(i);
    /** @type {Record<string, any[]>} */
    const valores = {};
    for (const nome of Object.keys(i.tabelas)) {
      const campoDoDia = nome === i.comeca_em ? [catalogo.get(i.tabelas[nome].fonte).data] : [];
      valores[nome] = await ler(i, nome, new Set([...usados[nome], ...campoDoDia]), periodo);
    }
    /** @type {string|null} */
    let unidade = null;
    for (const { campo, unidade_de } of i.unidades?.somados ?? []) {
      if (unidade_de !== i.unidades?.mostra) continue;
      // Só para mostrar: quem recusa unidades diferentes é o motor. Como nele, o zero não diz a unidade se houver quem diga.
      const comValor = Object.values(valores).flat().filter((l) => l[campo] !== null && l[campo] !== undefined);
      unidade = (comValor.find((l) => Number(l[campo]) !== 0) ?? comValor[0])?.[unidade_de] || null;
    }
    let efetivo = periodo;
    if (i.comeca_em) {
      const dia = catalogo.get(i.tabelas[i.comeca_em].fonte).data;
      const primeiro = valores[i.comeca_em].reduce((m, l) => (l[dia] && (m === null || l[dia] < m) ? l[dia] : m), null);
      if (primeiro === null) return { valor: null, motivo: 'SEM_DADOS', moeda: null, avisos };
      if (primeiro > periodo.de) {
        efetivo = { de: primeiro, ate: periodo.ate };
        avisos.push({ codigo: 'PERIODO_COMECA_EM', desde: primeiro });
      }
    }
    const daConta = { ...lerParametros(i), ...(efetivo ? { de: efetivo.de, ate: efetivo.ate, dias: diasEntre(efetivo.de, efetivo.ate) + 1 } : {}) };
    const contexto = contextoDoIndicador(i, catalogo, Object.fromEntries(indicadores));
    const fazer = (formula) => compilarFormula(formula, contexto, { hoje, casas })(valores, { parametros: daConta, indicadores: outros });
    let r = fazer(i.formula);
    if (r.valor === null && i.alternativa && (r.motivo === 'VALOR_AUSENTE' || r.motivo === 'DIVISAO_POR_ZERO')) {
      const alt = fazer(i.alternativa);
      if (alt.valor !== null) { r = alt; avisos.push({ codigo: 'ESTIMADO' }); }
    }
    return { valor: r.valor, motivo: r.motivo, moeda: r.moeda, unidade, avisos: [...avisos, ...r.avisos] };
  };

  const itens = [];
  for (const id of p.ids) {
    const i = /** @type {IndicadorPronto} */ (indicadores.get(id));
    const base = { id, nome: i.nome, versao: i.versao };
    if (!indicadorPermitido(i, p)) { itens.push({ ...base, situacao: 'SEM_PERMISSAO', valor: null }); continue; }
    const aceitos = recortesDo(i, catalogo).map((r) => r.campo);
    for (const campo of Object.keys(recorte)) if (!aceitos.includes(campo)) throw new ErroPlataforma('RECORTE_NAO_ACEITO', `"${i.nome}" não pode ser recortado por ${campo}`, campo);

    const pedido = i.periodo ? resolverPeriodo(p.periodo ?? i.periodo.padrao, hoje) : null;
    const periodo = pedido && i.periodo?.ate_hoje && pedido.ate > hoje ? { de: pedido.de, ate: hoje } : pedido;
    const sem = (motivo) => ({ valor: null, motivo, moeda: null, avisos: [] });
    const comLimite = async (per, casas) => {
      if (per && per.de > per.ate) return sem('PERIODO_FUTURO');
      try { return await calcular(i, per, casas); } catch (e) {
        if (e instanceof ErroPlataforma && ['CONSULTA_GRANDE_DEMAIS', 'NUMERO_GRANDE_DEMAIS'].includes(e.codigo)) return sem('CONSULTA_GRANDE_DEMAIS');
        throw e;
      }
    };
    const dinheiro = Boolean(i.grandeza.dinheiro);
    // As casas do dinheiro dependem da moeda, que só se conhece depois de ler: a leitura fica guardada, a conta se refaz.
    let casas = i.casas === 'moeda' ? p.casasDaMoeda(p.moeda) : i.casas;
    let r = await comLimite(periodo, casas);
    if (i.casas === 'moeda' && r.moeda && r.moeda !== p.moeda) {
      casas = p.casasDaMoeda(r.moeda);
      r = await comLimite(periodo, casas);
    }
    const moeda = dinheiro ? r.moeda ?? p.moeda : null;
    let comparacao = null;
    if (p.comparar && periodo && periodo.de <= periodo.ate) {
      const ateHoje = i.periodo?.ate_hoje || (i.periodo?.comparar_ate_hoje && r.motivo !== 'CONSULTA_GRANDE_DEMAIS' && (p.periodo ?? i.periodo.padrao).tipo !== 'proximos_dias' && !(await temAdiante(i, periodo)));
      let antes = null;
      // Um período que começa no ano 1026 não tem anterior: este fica sem comparação, e os outros da lista não caem junto.
      try { antes = pedido && ateHoje ? periodoDeComparacaoAteHoje(pedido, hoje, p.comparar) : periodoDeComparacao(periodo, p.comparar); } catch (e) { if (!(e instanceof ErroPlataforma)) throw e; }
      let a = antes ? await comLimite(antes, casas) : sem('SEM_DADOS');
      // Litro neste mês e quilo no anterior: não há o que comparar.
      if (a.unidade && r.unidade && a.unidade !== r.unidade && Number(a.valor) !== 0 && Number(r.valor) !== 0) a = sem('UNIDADES_MISTURADAS');
      const mesmaMoeda = !dinheiro || (a.moeda ?? p.moeda) === moeda;
      const v = r.valor !== null && a.valor !== null && mesmaMoeda
        ? avaliarFormula({ op: 'variacao_percentual', args: [{ campo: 'a' }, { campo: 'b' }] }, { a: r.valor, b: a.valor }, { campos: { a: { tipo: 'decimal' }, b: { tipo: 'decimal' } }, casas: 1 }) : null;
      if (antes) comparacao = { periodo: antes, valor: a.valor, motivo: a.motivo, avisos: a.avisos, variacao_percentual: v?.valor ?? null };
    }
    itens.push({
      ...base, situacao: r.valor === null ? 'SEM_VALOR' : 'OK', valor: r.valor, motivo: r.motivo, casas, unidade: i.unidade ?? (unidadeCanonica(i.grandeza) || r.unidade || null), moeda,
      periodo, comparacao, avisos: r.avisos, ...(i.proprio ? { proprio: true } : {}),
      ...(i.proprio || Object.hasOwn(objetivos, i.id) ? { meta: metaDe(i, r.valor, { doRelatorio: Object.hasOwn(objetivos, i.id) ? objetivos[i.id] : undefined, pedido: p.periodo, recorte, moeda: moeda ?? p.moeda, moedaDaFazenda: p.moeda }) } : {}),
    });
  }
  return { empresa_id: empresaId, hoje, versao_motor: VERSAO_MOTOR, recorte, indicadores: itens };
};
