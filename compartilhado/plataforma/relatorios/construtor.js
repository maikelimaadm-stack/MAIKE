/**
 * Relatório — o que a conversa e a tela precisam para montar um: as sete funções do construtor (alteracoes, vazia, aplicar,
 * conferir, vocabulario, resumir, simular). Sem sessão nem banco: quem liga ao sistema entrega o que existe.
 */
import { AGREGACOES, TIPOS_COMPARACAO, TIPOS_PERIODO, agregacoesDoTipo } from '../index.js';
import { doMapa, nomeDoRecorte } from '../leitura.js';
import { condicaoEmPalavras, criarComparar, dadosParaMontar, indicadoresParaMontar, lista, operadoresParaMontar, periodoEmPalavras } from '../palavras.js';
import { ALTERACOES_DO_RELATORIO, OPERACOES_DO_RELATORIO, aplicarNoRelatorio } from './alteracoes.js';
import { TIPOS_DE_GRAFICO } from './grafico.js';
import { CORES_DO_DESTAQUE, QUANDO_DESTACA } from './destaques.js';
import { METAS } from './indicador.js';
import { DERIVADAS, LIMITES_RELATORIO, PARTES_DA_DATA, TIPO_RELATORIO, TOTAIS_DA_LISTA, colunasDoRelatorio, conferirRelatorio, relatorioVazio } from './definicao.js';

/** @typedef {import('./definicao.js').OQueExiste} OQueExiste */

const GRAFICO = Object.freeze(/** @type {Record<string, string>} */ ({ colunas: 'colunas', barras: 'barras', linha: 'linha', pizza: 'pizza' }));
const POR = Object.freeze(/** @type {Record<string, string>} */ ({ dia: 'por dia', mes: 'por mês', ano: 'por ano' }));

/** O número como se escreve: 5.000,5. @param {string} v */
const emPalavras = (v) => { const [inteiro, casas] = String(v).split('.'); return inteiro.replace(/\B(?=(\d{3})+$)/g, '.') + (casas ? `,${casas}` : ''); };

/** @param {{ valor: string, quando: string }|undefined} m */
const metaEmPalavras = (m) => (m ? `meta: ${m.quando === 'ate' ? 'até' : 'a partir de'} ${emPalavras(m.valor)}` : '');

/** As linhas que a pessoa lê, sem código técnico. @param {any} d @param {OQueExiste} nomes @returns {Array<{ rotulo: string, valor: string }>} */
export const resumirRelatorio = (d, nomes) => {
  const fonte = doMapa(nomes.fontes, d.fonte);
  const colunas = colunasDoRelatorio(d, nomes);
  const nome = (/** @type {string} */ id) => colunas.find((c) => c.id === id)?.nome ?? id;
  const grupos = (d.grupos ?? []).map((/** @type {any} */ g) => [fonte?.campos.find((c) => c.id === g.campo)?.nome ?? g.campo, POR[g.por]].filter(Boolean).join(' '));
  const recorte = Object.keys(d.recorte ?? {}).map((k) => nomeDoRecorte(k));
  return [
    { rotulo: 'Nome', valor: String(d.nome ?? '') },
    { rotulo: 'Dados', valor: [fonte?.nome ?? d.fonte ?? 'ainda não escolhidos', periodoEmPalavras(d.periodo, fonte)].filter(Boolean).join(', ') },
    ...(d.comparar ? [{ rotulo: 'Compara com', valor: d.comparar === 'periodo_anterior' ? 'o período anterior' : 'o mesmo período do ano anterior' }] : []),
    ...(recorte.length ? [{ rotulo: 'Só de', valor: lista(recorte) }] : []),
    ...(d.se ? [{ rotulo: 'Filtro', valor: condicaoEmPalavras(d.se, fonte?.campos ?? []) }] : []),
    ...(grupos.length ? [{ rotulo: 'Agrupa por', valor: `${lista(grupos)}${d.subtotais ? ', com subtotal' : ''}` }] : []),
    ...(d.cruzar ? [{ rotulo: 'Cruza', valor: `uma coluna para cada ${nome(d.cruzar).toLowerCase()}${colunas.find((c) => c.id === d.cruzar)?.por ? `, ${POR[/** @type {string} */ (colunas.find((c) => c.id === d.cruzar)?.por)]}` : ''}` }] : []),
    { rotulo: 'Colunas', valor: lista(colunas.filter((c) => !c.grupo).map((c) => c.nome)) || 'nenhuma ainda' },
    ...(d.ordenar?.length ? [{ rotulo: 'Ordem', valor: lista(d.ordenar.map((/** @type {any} */ o) => `${nome(o.coluna)}, ${o.sentido === 'decresce' ? 'do maior para o menor' : 'do menor para o maior'}`)) }] : []),
    ...(d.limite ? [{ rotulo: 'Mostra', valor: `só as ${d.limite} primeiras linhas; o total é de tudo` }] : []),
    ...(d.grafico ? [{ rotulo: 'Gráfico', valor: `${GRAFICO[d.grafico.tipo] ?? d.grafico.tipo}, de ${lista((d.grafico.colunas ?? []).map(nome))}` }] : []),
    ...(d.indicador ? [{ rotulo: 'Indicador', valor: `o total de ${nome(d.indicador.coluna)}${d.indicador.meta ? `, com ${metaEmPalavras(d.indicador.meta)}` : ''}` }] : []),
    ...(d.destaques?.length ? [{ rotulo: 'Destaca', valor: lista(d.destaques.map((/** @type {any} */ x) => `${nome(x.coluna)} ${x.quando === 'abaixo' ? 'abaixo de' : 'a partir de'} ${emPalavras(x.valor)} em ${x.cor}`)) }] : []),
    ...(d.indicadores?.length ? [{ rotulo: 'No alto', valor: lista(d.indicadores.map((/** @type {string} */ id) => { const i = doMapa(nomes.indicadores, id); const m = doMapa(d.metas ?? {}, id); return i ? `${i.nome}${m ? ` (${metaEmPalavras(m)})` : ''}` : id; })) }] : []),
  ];
};

/** O que esta pessoa pode citar. @param {{ existe: OQueExiste }} contexto */
export const vocabularioDoRelatorio = ({ existe }) => ({
  dados: dadosParaMontar(existe).map((f) => ({ ...f, pede_periodo: existe.fontes[f.id].natureza === 'fato' && !existe.fontes[f.id].periodo_livre })),
  indicadores: indicadoresParaMontar(existe),
  operadores: operadoresParaMontar(),
  contas: Object.fromEntries(['texto', 'inteiro', 'decimal', 'data'].map((t) => [t, agregacoesDoTipo(t)])),
  todas_as_contas: AGREGACOES, colunas_de_outra: DERIVADAS, totais_da_lista: TOTAIS_DA_LISTA,
  periodos: TIPOS_PERIODO, comparacoes: TIPOS_COMPARACAO, partes_da_data: PARTES_DA_DATA, graficos: TIPOS_DE_GRAFICO, metas: METAS, destaques: { quando: QUANDO_DESTACA, cores: CORES_DO_DESTAQUE }, limites: LIMITES_RELATORIO,
});

/** @param {{ nomes: () => OQueExiste, simular?: (doc: any, contexto: any) => any }} ligacao  `nomes`: tudo que existe, só para escrever o resumo */
export const criarConstrutorDoRelatorio = ({ nomes, simular }) => Object.freeze({
  tipo: TIPO_RELATORIO, nome: 'Relatório', alteracoes: ALTERACOES_DO_RELATORIO,
  vazia: relatorioVazio, aplicar: aplicarNoRelatorio, conferir: conferirRelatorio, vocabulario: vocabularioDoRelatorio,
  resumir: (/** @type {any} */ d) => resumirRelatorio(d, nomes()), ...(simular ? { simular } : {}),
});

export const compararRelatorios = criarComparar({
  fonte: 'os dados', periodo: 'o período', comparar: 'a comparação', recorte: 'o recorte', se: 'o filtro', grupos: 'os grupos', cruzar: 'o que vira coluna', colunas: 'as colunas', ordenar: 'a ordem', subtotais: 'os subtotais', totais: 'o total', limite: 'quantas linhas mostra', indicadores: 'os indicadores', metas: 'as metas dos indicadores', indicador: 'o indicador que sai dele', grafico: 'o gráfico', destaques: 'os números com cor', painel: 'se aparece no painel',
});

/** O tipo para o ciclo comum das definições. */
export const TIPO_DE_DEFINICAO_RELATORIO = Object.freeze({
  id: TIPO_RELATORIO, nome: 'Relatório', vazia: relatorioVazio, conferir: conferirRelatorio, operacoes: OPERACOES_DO_RELATORIO, comparar: compararRelatorios,
});
