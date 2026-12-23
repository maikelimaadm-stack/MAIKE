/**
 * O relatório cruzado (D-PROD-841): um dos grupos vira colunas. "Custo por máquina, uma coluna para cada mês". Chave opcional do
 * documento, com o id de um dos grupos:
 *
 *   cruzar?: 'data_mes'
 *
 * Não há conta nova: cada célula, cada total de linha e cada total de coluna sai do mesmo montador, sobre as linhas dele. Por
 * isso a média do total é a média de tudo, e nunca a média das médias.
 */
import { ErroPlataforma } from '../index.js';
import { LIMITES_DO_CRUZAMENTO, idDoGrupo } from './colunas.js';

/** @typedef {import('./montar.js').RelatorioPronto} RelatorioPronto @typedef {import('./montar.js').LinhaPronta} LinhaPronta */

const semCaixa = (/** @type {any} */ v) => (typeof v === 'string' ? v.toLocaleLowerCase('pt-BR') : v ?? null);
/** A coluna de uma medida num valor do grupo. O valor vai no id: a largura que a pessoa deu a "julho" não passa para agosto. @param {string} medida @param {any} valor */
export const idCruzado = (medida, valor) => `${medida}::${JSON.stringify(semCaixa(valor))}`;

/**
 * As linhas que o gráfico desenha: sem cruzar, com a coluna de volta como grupo. "As 2 primeiras" vale para as linhas da
 * tabela, e não para cada célula: ficam só as que a tabela mostra, na ordem dela.
 * @param {any} doc @param {any} dados @param {any} o @param {RelatorioPronto} pronto o cruzado
 * @param {(doc: any, dados: any, o: any) => RelatorioPronto} montar @returns {RelatorioPronto}
 */
export const planoDoCruzado = (doc, dados, o, pronto, montar) => {
  const plano = montar({ ...doc, cruzar: undefined, limite: null, subtotais: false }, dados, o);
  const ids = doc.grupos.map(idDoGrupo).filter((/** @type {string} */ id) => id !== doc.cruzar);
  const chave = (/** @type {LinhaPronta} */ l) => JSON.stringify(ids.map((/** @type {string} */ id) => semCaixa(l.valores[id])));
  const lugar = new Map(pronto.linhas.map((l, i) => [chave(l), i]));
  const onde = (/** @type {LinhaPronta} */ l) => /** @type {number} */ (lugar.get(chave(l)));
  return { ...plano, linhas: plano.linhas.filter((l) => lugar.has(chave(l))).sort((a, b) => onde(a) - onde(b)), cortadas: pronto.cortadas };
};
/** A coluna conta por si (o total, ou a de um relatório sem cruzar)? A célula de um mês já está dentro do total dela. @param {{ cruza?: { total?: boolean } }} c */
export const contaPorSi = (c) => !c.cruza || c.cruza.total === true;

const doisDigitos = (/** @type {number} */ n) => String(n).padStart(2, '0');
/** O dia, o mês ou o ano que vem depois deste. @param {string} v @param {string} por */
const seguinte = (v, por) => {
  if (por === 'ano') return String(Number(v) + 1);
  const [ano, mes, dia] = v.split('-').map(Number);
  if (por === 'mes') return mes === 12 ? `${ano + 1}-01` : `${ano}-${doisDigitos(mes + 1)}`;
  const d = new Date(Date.UTC(ano, mes - 1, dia + 1));
  return `${d.getUTCFullYear()}-${doisDigitos(d.getUTCMonth() + 1)}-${doisDigitos(d.getUTCDate())}`;
};
const FORMA = Object.freeze(/** @type {Record<string, RegExp>} */ ({ ano: /^\d{4}$/, mes: /^\d{4}-\d{2}$/, dia: /^\d{4}-\d{2}-\d{2}$/ }));
/**
 * O mês em que nada aconteceu também é uma coluna, entre o primeiro e o último: junho ao lado de setembro esconderia dois meses
 * parados. Quando não cabem todos, ficam só os que têm valor. @param {any[]} valores em ordem @param {any} grupo @param {number} cabem @returns {any[]}
 */
export const comOsVazios = (valores, grupo, cabem) => {
  const por = grupo.por ?? 'dia';
  const datas = valores.filter((v) => typeof v === 'string' && FORMA[por]?.test(v));
  if (datas.length < 2) return valores;
  const todas = [datas[0]];
  while (todas[todas.length - 1] < datas[datas.length - 1]) {
    todas.push(seguinte(todas[todas.length - 1], por));
    if (todas.length + valores.length - datas.length > cabem) return valores;
  }
  return valores.flatMap((v) => (v === datas[0] ? todas : datas.includes(v) ? [] : [v]));
};

/**
 * @param {any} doc com `cruzar` conferido @param {any} dados @param {any} o
 * @param {(doc: any, dados: any, o: any) => RelatorioPronto} montar o montador de sempre
 * @returns {RelatorioPronto}
 */
export const montarCruzado = (doc, dados, o, montar) => {
  const { cruzar, grafico: _g, ...resto } = doc;
  const deCima = doc.grupos.filter((/** @type {any} */ g) => idDoGrupo(g) === cruzar);
  const doLado = doc.grupos.filter((/** @type {any} */ g) => idDoGrupo(g) !== cruzar);
  const sem = { ...resto, subtotais: false };
  const porLinha = montar({ ...sem, grupos: doLado, ordenar: doc.ordenar.filter((/** @type {any} */ x) => x.coluna !== cruzar) }, dados, o);
  const porColuna = montar({ ...sem, grupos: deCima, ordenar: [{ coluna: cruzar, sentido: 'cresce' }], limite: null, totais: false }, dados, o);
  const de = /** @type {any} */ (porColuna.colunas.find((c) => c.id === cruzar));
  const medidas = porLinha.colunas.filter((c) => !c.grupo);
  const cabem = Math.floor(LIMITES_DO_CRUZAMENTO.colunas / medidas.length);
  if (porColuna.linhas.length > cabem) throw new ErroPlataforma('CRUZAMENTO_GRANDE', `"${de.nome}" tem ${porColuna.linhas.length} valores, e cabem ${cabem} colunas. Use um período menor, um filtro, ou junte a data por mês ou por ano`);
  const valores = de.tipo === 'data' ? comOsVazios(porColuna.linhas.map((l) => l.valores[cruzar] ?? null), deCima[0], cabem) : porColuna.linhas.map((l) => l.valores[cruzar] ?? null);
  const celulas = montar({ ...sem, grupos: [...doLado, ...deCima], ordenar: [], limite: null, totais: false }, dados, o);

  const ids = doLado.map(idDoGrupo);
  const chave = (/** @type {LinhaPronta} */ l) => JSON.stringify(ids.map((/** @type {string} */ id) => semCaixa(l.valores[id])));
  /** @type {Map<string, LinhaPronta[]>} */
  const daLinha = new Map();
  for (const c of celulas.linhas) { const k = chave(c); const g = daLinha.get(k); if (g) g.push(c); else daLinha.set(k, [c]); }
  /** Põe as medidas de uma célula na linha, na coluna do valor dela. @param {LinhaPronta} em @param {LinhaPronta} celula */
  const por = (em, celula) => {
    for (const m of medidas) {
      const id = idCruzado(m.id, celula.valores[cruzar]);
      em.valores[id] = celula.valores[m.id] ?? null;
      for (const parte of /** @type {const} */ (['motivos', 'unidades', 'vazios'])) if (celula[parte][m.id] !== undefined) /** @type {any} */ (em[parte])[id] = celula[parte][m.id];
    }
  };
  for (const l of porLinha.linhas) daLinha.get(chave(l))?.forEach((c) => por(l, c));
  if (porLinha.total) porColuna.linhas.forEach((c) => por(/** @type {LinhaPronta} */ (porLinha.total), c));
  return {
    ...porLinha,
    colunas: [
      ...porLinha.colunas.filter((c) => c.grupo),
      ...valores.flatMap((valor) => medidas.map((m) => ({ ...m, id: idCruzado(m.id, valor), cruza: { coluna: m.id, de, valor, so: medidas.length === 1 } }))),
      ...(doc.totais ? medidas.map((m) => ({ ...m, cruza: { coluna: m.id, de, total: true, so: medidas.length === 1 } })) : []),
    ],
  };
};
