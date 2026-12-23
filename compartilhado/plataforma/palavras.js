/** A definição em palavras, o que se pode citar e o que muda entre versões: igual na automação e no relatório. */
import { operadoresDoTipo } from './condicoes.js';
import { emTexto } from './erros.js';
import { nomeDaOpcao } from './opcoes.js';

/** @typedef {import('./automacoes/definicao.js').OQueExiste} OQueExiste */

const OPS = Object.freeze(/** @type {Record<string, string>} */ ({
  igual: 'é', diferente: 'não é', maior: 'maior que', menor: 'menor que', maior_igual: 'a partir de', menor_igual: 'até', entre: 'entre', contem: 'contém', nao_contem: 'não contém', comeca_com: 'começa com', em: 'é um de', nao_em: 'não é nenhum de', vazio: 'está vazio', nao_vazio: 'está preenchido',
}));
const PERIODOS = Object.freeze(/** @type {Record<string, string>} */ ({ hoje: 'hoje', ontem: 'ontem', mes_atual: 'este mês', mes_ate_hoje: 'este mês até hoje', mes_anterior: 'mês passado', ano_atual: 'este ano', ano_ate_hoje: 'este ano até hoje', ano_anterior: 'ano passado' }));
export const lista = (/** @type {any[]} */ v) => (v.length < 2 ? String(v[0] ?? '') : `${v.slice(0, -1).join(', ')} e ${v[v.length - 1]}`);

const diaEmPalavras = (/** @type {any} */ d) => String(d).split('-').reverse().join('/');
/** O dia e as casas de um valor, como se escreve; num texto, fica o que a pessoa pôs. */
const comoSeEscreve = (/** @type {string} */ t, /** @type {string|undefined} */ tipo) => (/^\d{4}-\d{2}-\d{2}$/.test(t) ? diaEmPalavras(t) : /^-?\d+\.\d+$/.test(t) && !/^texto/.test(String(tipo)) ? t.replace('.', ',') : t);
/** @param {any} p @param {OQueExiste['fontes'][string]|null} [fonte]  para dizer por qual data, quando a pessoa escolheu uma */
export const periodoEmPalavras = (p, fonte = null) => (!p ? '' : p.campo ? `${periodoEmPalavras({ ...p, campo: undefined })}, por ${fonte?.campos.find((c) => c.id === p.campo)?.nome ?? p.campo}` : p.tipo === 'ultimos_dias' ? `últimos ${p.dias} dias` : p.tipo === 'proximos_dias' ? `próximos ${p.dias} dias` : p.tipo === 'intervalo' ? `de ${diaEmPalavras(p.de)} a ${diaEmPalavras(p.ate)}` : PERIODOS[p.tipo] ?? p.tipo);

/** A condição escrita por extenso. @param {any} c @param {readonly import('./automacoes/definicao.js').CampoVisto[]} campos @returns {string} */
export const condicaoEmPalavras = (c, campos, dentro = false) => {
  if (!c) return '';
  // O rascunho pode estar pela metade: o resumo diz isso, não cai.
  if (typeof c !== 'object' || (c.e ?? c.ou) !== undefined && !Array.isArray(c.e ?? c.ou)) return '(incompleta)';
  if (c.nao) return `não (${condicaoEmPalavras(c.nao, campos)})`;
  for (const [g, liga] of /** @type {const} */ ([['e', ' e '], ['ou', ' ou ']])) {
    if (!c[g]) continue;
    const t = c[g].map((/** @type {any} */ x) => condicaoEmPalavras(x, campos, true)).join(liga);
    return dentro && c[g].length > 1 ? `(${t})` : t;
  }
  const doCampo = campos.find((x) => x.id === c.campo);
  const nome = (/** @type {string} */ id) => campos.find((x) => x.id === id)?.nome ?? emTexto(id);
  const valor = (/** @type {any} */ v) => {
    if (v?.hoje) return !v.dias ? 'hoje' : v.dias > 0 ? `hoje mais ${v.dias} dias` : `hoje menos ${-v.dias} dias`;
    return v?.campo ? nome(v.campo) : typeof v === 'boolean' ? (v ? 'sim' : 'não') : doCampo?.tipo === 'opcao' ? nomeDaOpcao(emTexto(v), doCampo) : comoSeEscreve(emTexto(v), doCampo?.tipo);
  };
  return [nome(c.campo), OPS[emTexto(c.op)] ?? emTexto(c.op), c.valor === undefined ? '' : Array.isArray(c.valor) ? lista(c.valor.map(valor)) : valor(c.valor)].filter(Boolean).join(' ');
};

/** As listas de dados que a pessoa pode citar. @param {OQueExiste} existe */
export const dadosParaMontar = (existe) => Object.entries(existe.fontes).map(([id, f]) => ({
  id, nome: f.nome, campo_do_periodo: f.data ?? null, ...((f.datas?.length ?? 0) > (f.data ? 1 : 0) ? { outras_datas: f.datas?.filter((d) => d !== f.data) } : {}),
  campos: f.campos.map((c) => ({ id: c.id, nome: c.nome, tipo: c.tipo, ...(c.opcoes ? { opcoes: c.opcoes } : {}), ...(c.unidade_de ? { unidade_de: c.unidade_de } : {}), ...(c.cadastro ? { cadastro: c.cadastro } : {}) })),
}));
/** @param {OQueExiste} existe */
export const indicadoresParaMontar = (existe) => Object.entries(existe.indicadores).map(([id, i]) => ({ id, nome: i.nome, com_periodo: i.com_periodo, recortes: i.recortes }));
/** Os operadores de condição de cada tipo de campo. */
export const operadoresParaMontar = () => Object.fromEntries(['texto', 'opcao', 'inteiro', 'decimal', 'booleano', 'data'].map((t) => [t, operadoresDoTipo(t)]));

/**
 * O que muda entre duas versões. Nem automação nem relatório tem registro gravado: nada aqui estraga dado.
 * @param {Readonly<Record<string, string>>} comEfeito  a parte do documento → o que ela muda, por extenso
 * @returns {(antes: any, depois: any) => Array<{ nivel: 'livre'|'atencao', codigo: string, campo: string|null, mensagem: string }>}
 */
export const criarComparar = (comEfeito) => (antes, depois) => {
  if (!antes) return [];
  const mudou = (/** @type {string} */ k) => JSON.stringify(antes[k] ?? null) !== JSON.stringify(depois[k] ?? null);
  return [
    ...['nome', 'descricao', 'icone', 'categoria'].filter(mudou).map((k) => ({ nivel: /** @type {const} */ ('livre'), codigo: k, campo: null, mensagem: `muda ${k === 'nome' ? 'o nome' : k === 'descricao' ? 'a descrição' : `o ${k}`}` })),
    ...Object.entries(comEfeito).filter(([k]) => mudou(k)).map(([k, oque]) => ({ nivel: /** @type {const} */ ('atencao'), codigo: k, campo: null, mensagem: `muda ${oque}` })),
  ];
};
