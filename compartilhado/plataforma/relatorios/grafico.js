/**
 * Relatório — o gráfico (D-PROD-799): o mesmo relatório agrupado, desenhado. Não tem conta própria: cada ponto é o valor de
 * uma coluna numa linha da tabela, e por isso o gráfico e a tabela nunca discordam.
 *
 *   grafico: { tipo: 'colunas'|'barras'|'linha'|'pizza', colunas: ['m3', 'total'] }
 *
 * O primeiro grupo é o eixo. Com um grupo só, cada coluna escolhida é uma série; com dois, o segundo grupo separa as séries
 * de uma coluna. Medidas diferentes não dividem o mesmo eixo. A pizza é uma coluna que se soma, partida pelo primeiro grupo.
 */
import { ZERO, comparar, escreverDecimal, lerDecimal, somar } from '../decimal.js';
import { ehNumerico } from '../campos.js';
import { somarDias } from '../periodos.js';

export const TIPOS_DE_GRAFICO = Object.freeze(['colunas', 'barras', 'linha', 'pizza']);
/** `series`: quantas cores se distinguem; o que passa vira "Outros" ou fica de fora. `pontos`: quantos cabem no eixo, por tipo. */
export const LIMITES_DO_GRAFICO = Object.freeze({ series: 6, pontos: Object.freeze({ colunas: 40, barras: 30, linha: 400, pizza: 6 }) });
/** A fatia, ou a série, que junta as que não couberam. */
export const OUTROS = '#outros';

/** @typedef {import('./definicao.js').ColunaPronta} ColunaPronta @typedef {import('./montar.js').LinhaPronta} LinhaPronta */
/**
 * @typedef {{ id: string, nome: string|null, coluna: string }} Serie `nome` nulo: o valor do segundo grupo é vazio
 * @typedef {{ tipo: string, eixo: string, separa: string|null, series: Serie[], pontos: Array<{ valor: any, valores: Record<string, string|null> }>, empilha: boolean, unidade: string|null, fora: number, motivo: string|null }} GraficoPronto
 *   `eixo` e `separa`: as colunas de grupo, para a tela escrever os nomes; `empilha`: as séries são partes de um todo; `fora`: quantos grupos não couberam; `motivo`: por que não há desenho
 */

const texto = (/** @type {any} */ v) => JSON.stringify(v ?? null);
/** "Sal" e "SAL" são o mesmo ponto, como já são o mesmo grupo na tabela. */
const chaveDe = (/** @type {any} */ v) => texto(typeof v === 'string' ? v.toLocaleLowerCase('pt-BR') : v);

/** O que se escreve sem citar coluna nenhuma. @param {any} no @returns {boolean} */
const constante = (no) => !no || typeof no !== 'object' || (no.campo === undefined && no.agregar === undefined && Object.values(no).every(constante));
/**
 * A fórmula dá o mesmo resultado somando as partes ou calculando o todo? Preço médio (total ÷ quantidade) não dá.
 * @param {any} no @param {(id: string) => boolean} coluna
 * @returns {boolean}
 */
const formulaSoma = (no, coluna) => {
  if (!no || typeof no !== 'object') return false;
  if (typeof no.campo === 'string') return coluna(no.campo);
  if (no.agregar !== undefined) return no.agregar === 'soma' || no.agregar === 'contagem';
  const args = Array.isArray(no.args) ? no.args : [];
  const soma = (/** @type {any} */ x) => formulaSoma(x, coluna);
  if (['somar', 'subtrair', 'negativo', 'arredondar', 'converter', 'em_unidade'].includes(no.op)) return args.length > 0 && args.every(soma);
  if (no.op === 'multiplicar') return args.filter((/** @type {any} */ x) => !constante(x)).length === 1 && args.every((/** @type {any} */ x) => constante(x) || soma(x));
  return no.op === 'dividir' && soma(args[0]) && constante(args[1]);
};
/**
 * As partes desta coluna somadas dão o todo? É o que deixa juntar "Outros", empilhar e partir em fatias. O acumulado não: cada
 * ponto já traz os de antes.
 * @param {readonly any[]} colunas do documento @param {string} id
 * @returns {boolean}
 */
export const seSomaNoGrafico = (colunas, id) => {
  const i = colunas.findIndex((x) => x?.id === id);
  const c = colunas[i];
  if (!c || c.acumulado !== undefined || c.variacao !== undefined) return false;
  if (c.conta !== undefined) return c.conta === 'soma' || c.conta === 'contagem';
  const antes = (/** @type {string} */ x) => seSomaNoGrafico(colunas.slice(0, i), x);
  const de = c.percentual ?? c.anterior;
  return de !== undefined ? antes(de) : c.formula !== undefined && formulaSoma(c.formula, antes);
};
/** O mês sem registro vale zero? O do período anterior não se sabe: o registro que falta é deste. @param {readonly any[]} colunas @param {string} id @returns {boolean} */
const vazioEhZero = (colunas, id) => {
  const doAnterior = (/** @type {string} */ x, resta = colunas.length) => {
    const c = colunas.find((y) => y?.id === x);
    if (!c || !resta) return false;
    if (c.anterior !== undefined) return true;
    return colunas.some((y) => (c.percentual === y?.id || (c.formula !== undefined && JSON.stringify(c.formula).includes(`"campo":${texto(y?.id)}`))) && doAnterior(y.id, resta - 1));
  };
  return seSomaNoGrafico(colunas, id) && !doAnterior(id);
};
/** A medida de uma coluna: só a mesma divide um eixo. @param {any} c */
export const medidaDaColuna = (c) => texto([c.porcento ?? null, c.grandeza ?? null, c.unidade ?? null, Boolean(c.unidade_de)]);

/** Os grupos que o gráfico usa: a unidade que uma conta obriga a agrupar (KG, L) não é escolha de quem montou. @param {readonly any[]} prontas @returns {any[]} */
const gruposDoGrafico = (prontas) => {
  const grupos = prontas.filter((c) => c.grupo);
  const outros = grupos.filter((g) => !prontas.some((c) => c.unidade_de === g.campo));
  return outros.length ? outros : grupos;
};

/**
 * O que falta para o gráfico, sobre as colunas prontas do relatório.
 * @param {any} grafico @param {{ grupos: any[], colunas: any[] }} doc @param {readonly ColunaPronta[]} prontas
 * @param {{ barra: (c: string, onde: string, m: string) => void, falta: (c: string, onde: string, m: string) => void }} o
 */
export const conferirGrafico = (grafico, doc, prontas, { barra, falta }) => {
  if (!grafico || typeof grafico !== 'object' || Array.isArray(grafico)) { barra('formato', 'grafico', 'o gráfico é { tipo, colunas }'); return; }
  for (const k of Object.keys(grafico)) if (!['tipo', 'colunas'].includes(k)) barra('formato', `grafico.${k}`, `"${k}" não é aceito aqui`);
  if (!TIPOS_DE_GRAFICO.includes(grafico.tipo)) barra('formato', 'grafico.tipo', `tipo: ${TIPOS_DE_GRAFICO.join(', ')}`);
  const ids = grafico.colunas;
  if (!Array.isArray(ids) || !ids.every((x) => typeof x === 'string') || new Set(ids).size !== ids.length || ids.length > LIMITES_DO_GRAFICO.series) { barra('formato', 'grafico.colunas', `de 1 a ${LIMITES_DO_GRAFICO.series} colunas, sem repetir`); return; }
  if (!ids.length) { falta('falta', 'grafico.colunas', 'escolha a coluna que o gráfico mostra'); return; }
  if (!doc.grupos.length) { falta('grafico', 'grafico', 'o gráfico pede um relatório agrupado: diga "uma linha para cada"'); return; }
  const dele = ids.map((id) => prontas.find((c) => c.id === id && !c.grupo));
  dele.forEach((c, i) => {
    if (!c) falta('campo_desconhecido', `grafico.colunas[${i}]`, `não há a coluna ${ids[i]}`);
    else if (!ehNumerico(c.tipo)) falta('grafico', `grafico.colunas[${i}]`, `"${c.nome}" não é um número`);
  });
  if (dele.some((c) => !c || !ehNumerico(c.tipo))) return;
  if (ids.length > 1 && grafico.tipo === 'pizza') falta('grafico', 'grafico.colunas', 'a pizza mostra uma coluna só');
  else if (ids.length > 1 && gruposDoGrafico(prontas).length > 1) falta('grafico', 'grafico.colunas', 'com dois grupos, o gráfico mostra uma coluna: o segundo grupo já separa as cores');
  else if (new Set(dele.map(medidaDaColuna)).size > 1) falta('grafico', 'grafico.colunas', 'estas colunas têm medidas diferentes e não cabem no mesmo gráfico');
  if (grafico.tipo === 'pizza' && !seSomaNoGrafico(doc.colunas, ids[0])) falta('grafico', 'grafico.colunas', `"${dele[0]?.nome}" não se soma: não dá para partir em fatias`);
};

/** O passo seguinte de um eixo de datas. */
const SEGUINTE = Object.freeze(/** @type {Record<string, (v: string) => string>} */ ({
  dia: (v) => somarDias(v, 1),
  mes: (v) => { const [a, m] = v.split('-').map(Number); return m === 12 ? `${String(a + 1).padStart(4, '0')}-01` : `${v.slice(0, 5)}${String(m + 1).padStart(2, '0')}`; },
  ano: (v) => String(Number(v) + 1).padStart(4, '0'),
}));
/** Todos os dias, meses ou anos entre o primeiro e o último; `null` se passar do que cabe. @param {string[]} valores em ordem @param {string} por @param {number} cabem */
const semBuracos = (valores, por, cabem) => {
  const r = [];
  for (let v = valores[0]; v <= valores[valores.length - 1]; v = SEGUINTE[por](v)) { if (r.length === cabem) return null; r.push(v); }
  return r;
};

/**
 * O gráfico a partir das linhas já prontas da tabela.
 * @param {any} doc @param {{ colunas: ColunaPronta[], linhas: LinhaPronta[], cortadas?: number }} pronto
 * @returns {GraficoPronto|null}
 */
export const montarGrafico = (doc, { colunas, linhas, cortadas = 0 }) => {
  if (!doc.grafico) return null;
  const { tipo, colunas: ids } = doc.grafico;
  const [eixo, segundo] = gruposDoGrafico(colunas);
  const separa = tipo !== 'pizza' && segundo ? segundo.id : null;
  const dele = linhas.filter((l) => l.tipo === 'linha');
  const vazio = (/** @type {string|null} */ motivo) => ({ tipo, eixo: eixo.id, separa, series: [], pontos: [], empilha: false, unidade: null, fora: 0, motivo });

  // Quilo com litro, ou real com dólar: não há um eixo que sirva para os dois.
  const unidades = new Set(dele.flatMap((l) => ids.filter((/** @type {string} */ id) => l.valores[id] !== null && l.valores[id] !== undefined).map((/** @type {string} */ id) => l.unidades[id] ?? '')));
  if (unidades.size > 1) return vazio('UNIDADES_MISTURADAS');
  const soSoma = ids.every((/** @type {string} */ id) => seSomaNoGrafico(doc.colunas, id));

  /** @type {Map<string, { valor: any, partes: Map<string, any>, semConta: Set<string>, vazias: Set<string> }>} `semConta`: a tabela deixou vazio, com motivo; `vazias`: nenhum valor preenchido */
  const pontos = new Map();
  /** @type {Map<string, { id: string, nome: any, coluna: string, total: any }>} */
  const series = new Map(separa ? [] : ids.map((/** @type {string} */ id) => [id, { id, nome: colunas.find((c) => c.id === id)?.nome ?? id, coluna: id, total: ZERO }]));
  const juntar = (/** @type {Map<string, any>} */ em, /** @type {string} */ k, /** @type {any} */ v) => em.set(k, em.has(k) ? somar(em.get(k), v) : v);
  for (const l of dele) {
    const chave = chaveDe(l.valores[eixo.id]);
    if (!pontos.has(chave)) pontos.set(chave, { valor: l.valores[eixo.id] ?? null, partes: new Map(), semConta: new Set(), vazias: new Set() });
    const p = /** @type {{ valor: any, partes: Map<string, any>, semConta: Set<string>, vazias: Set<string> }} */ (pontos.get(chave));
    for (const id of ids) {
      const v = l.valores[id] ?? null;
      const serie = separa ? chaveDe(l.valores[separa]) : id;
      if (separa && !series.has(serie)) series.set(serie, { id: serie, nome: l.valores[separa] ?? null, coluna: id, total: ZERO });
      if (v === null) { (l.motivos[id] && l.motivos[id] !== 'VALOR_AUSENTE' ? p.semConta : p.vazias).add(serie); continue; }
      const lido = lerDecimal(v);
      // Três grupos ou mais: o que divide o mesmo ponto só se junta quando é soma.
      if (p.partes.has(serie) && !soSoma) return vazio('GRUPOS_DEMAIS');
      juntar(p.partes, serie, lido);
      const s = /** @type {any} */ (series.get(serie));
      s.total = somar(s.total, comparar(lido, ZERO) < 0 ? { n: -lido.n, d: lido.d } : lido);
    }
  }
  if (!pontos.size) return vazio('SEM_DADOS');

  // As séries maiores ficam com cor própria; as outras se juntam, quando se somam, ou ficam de fora.
  const { series: cores } = LIMITES_DO_GRAFICO;
  let deCor = [...series.values()];
  let fora = 0;
  if (deCor.length > cores) {
    const maiores = new Set([...deCor].sort((a, b) => comparar(b.total, a.total)).slice(0, soSoma ? cores - 1 : cores).map((s) => s.id));
    const resto = deCor.filter((s) => !maiores.has(s.id));
    deCor = deCor.filter((s) => maiores.has(s.id));
    if (soSoma) {
      for (const p of pontos.values()) for (const s of resto) if (p.partes.has(s.id)) juntar(p.partes, OUTROS, p.partes.get(s.id)); else if (p.semConta.has(s.id)) p.semConta.add(OUTROS);
      deCor.push({ id: OUTROS, nome: OUTROS, coluna: ids[0], total: ZERO });
    } else fora += resto.length;
  }

  let lista = [...pontos.values()];
  const cabem = LIMITES_DO_GRAFICO.pontos[/** @type {keyof typeof LIMITES_DO_GRAFICO.pontos} */ (tipo)];
  if (tipo === 'pizza') {
    fora += lista.filter((p) => p.semConta.has(ids[0])).length;
    lista = lista.filter((p) => p.partes.has(ids[0]) && comparar(p.partes.get(ids[0]), ZERO) !== 0);
    if (lista.some((p) => comparar(p.partes.get(ids[0]), ZERO) < 0)) return vazio('VALOR_NEGATIVO');
    if (!lista.length) return vazio('SEM_DADOS');
    lista.sort((a, b) => comparar(b.partes.get(ids[0]), a.partes.get(ids[0])));
    if (lista.length > cabem) {
      const resto = lista.slice(cabem - 1).reduce((t, p) => somar(t, p.partes.get(ids[0])), ZERO);
      lista = [...lista.slice(0, cabem - 1), { valor: OUTROS, partes: new Map([[ids[0], resto]]), semConta: new Set(), vazias: new Set() }];
    }
  } else if (eixo.tipo === 'data') {
    // O tempo anda para a frente, seja qual for a ordem da tabela, e o mês sem nada aparece vazio.
    const comData = lista.filter((p) => p.valor !== null).sort((a, b) => (a.valor < b.valor ? -1 : 1));
    fora += lista.length - comData.length;
    if (!comData.length) return vazio('SEM_DADOS');
    const todos = semBuracos(comData.map((p) => p.valor), eixo.por ?? 'dia', cabem);
    const achar = new Map(comData.map((p) => [p.valor, p]));
    lista = todos ? todos.map((v) => achar.get(v) ?? { valor: v, partes: new Map(), semConta: new Set(), vazias: new Set() }) : comData;
    if (lista.length > cabem) { fora += lista.length - cabem; lista = lista.slice(-cabem); }
  } else if (lista.length > cabem) { fora += lista.length - cabem; lista = lista.slice(0, cabem); }

  const casas = (/** @type {string} */ id) => colunas.find((c) => c.id === id)?.casas ?? 0;
  // Sem registro num mês, a soma e a contagem são zero; a média não existe. O mês que "só as primeiras" cortou, e o que a tabela
  // deixou sem conta, também ficam sem valor: zero ali seria mentira.
  const semNada = eixo.tipo === 'data' && !cortadas && ids.every((/** @type {string} */ id) => vazioEhZero(doc.colunas, id)) ? ZERO : null;
  const valorDe = (/** @type {{ partes: Map<string, any>, semConta: Set<string>, vazias: Set<string> }} */ p, /** @type {{ id: string, coluna: string }} */ s) => { const v = p.semConta.has(s.id) ? null : p.partes.get(s.id) ?? (p.vazias.has(s.id) ? null : semNada); return v === null ? null : escreverDecimal(v, casas(s.coluna)); };
  return {
    tipo, eixo: eixo.id, separa, series: deCor.map(({ id, nome, coluna }) => ({ id, nome, coluna })),
    pontos: lista.map((p) => ({ valor: p.valor, valores: Object.fromEntries(deCor.map((s) => [s.id, valorDe(p, s)])) })),
    empilha: Boolean(separa) && soSoma && !lista.some((p) => [...p.partes.values()].some((v) => comparar(v, ZERO) < 0)), unidade: [...unidades][0] || null, fora, motivo: null,
  };
};
