/**
 * Indicadores — o contrato de um indicador oficial: uma fórmula escrita e versionada sobre as fontes do catálogo.
 *
 *   tabelas     — as listas que a conta usa: `{ mov: { fonte: 'rebanho.movimentos', onde?: <condição>, ler?: 'periodo'|'ate_o_fim'|'tudo' } }`.
 *                 `periodo` (o padrão de quem tem período): só o que caiu nele; `ate_o_fim`: desde o começo até o fim do
 *                 período (saldo); `tudo`: sem corte de data. `data`: outra data da fonte; `recorte`: só de um cadastro;
 *   formula     — a conta. Os parâmetros `de`, `ate` e `dias` valem em quem tem período;
 *   alternativa — conta de reserva, usada só quando a principal não tem valor; o resultado sai marcado `ESTIMADO`;
 *   periodo     — `{ padrao, ate_hoje? }`; sem ele, o indicador é a situação de agora. `ate_hoje`: um período que ainda não
 *                 acabou conta só até hoje; `comparar_ate_hoje`: conta inteiro, e só a comparação usa o mesmo trecho;
 *   comeca_em   — tabela cujos dados podem começar depois do período: a conta parte do primeiro dia com dado, com aviso;
 *   parametros  — números que a fazenda pode mudar na consulta, com valor padrão e faixa;
 *   proprio     — a pessoa criou, de um relatório (`indicadorDaPessoa.js`): o código não leva o módulo dos dados;
 *   unidades    — `{ somados, mostra }`: os campos que se somam e a coluna da unidade de cada um; misturou, não há número;
 *   objetivo    — a meta que ela escreveu: `{ valor, quando: 'ate'|'a_partir' }`, só no período padrão;
 *   unidade     — nome da unidade quando a grandeza não o diz (`UA/ha`, `%`);
 *   usa         — outros indicadores citados na conta (`{ indicador: 'rebanho.mortes' }`).
 *
 * Mudou a conta → sobe `versao`: o resultado guardado diz com qual foi feito.
 */
import { TIPOS_PERIODO, ordenarDependencias, validarCondicao, validarFormula } from '../../../../compartilhado/plataforma/index.js';
import { camposDoMotor, datasDaFonte } from '../catalogoDados/catalogoDados.js';

const ID = /^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/;
const LEITURAS = Object.freeze(['periodo', 'ate_o_fim', 'tudo']);
/** Parâmetros que todo indicador com período recebe. */
export const DO_PERIODO = Object.freeze({ de: { tipo: 'data' }, ate: { tipo: 'data' }, dias: { tipo: 'inteiro', grandeza: 'dias' } });

/**
 * @typedef {{ fonte: string, onde?: any, ler?: 'periodo'|'ate_o_fim'|'tudo', data?: string, recorte?: Record<string, string> }} TabelaDoIndicador
 * @typedef {{ nome: string, tipo: string, casas?: number, grandeza?: any, padrao: string, minimo: string, maximo: string }} ParametroDoIndicador
 * @typedef {{
 *   id: string, modulo: string, nome: string, descricao: string, versao: number, casas: number|'moeda', unidade?: string,
 *   tabelas: Record<string, TabelaDoIndicador>, formula: any, alternativa?: any, usa?: string[],
 *   periodo?: { padrao: import('../../../../compartilhado/plataforma/periodos.js').PeriodoDefinido, ate_hoje?: boolean, comparar_ate_hoje?: boolean },
 *   proprio?: boolean, unidades?: { somados: Array<{ campo: string, unidade_de: string }>, mostra: string|null }, objetivo?: { valor: string, quando: 'ate'|'a_partir' }, relatorio?: { de: 'publicado'|'salvo', id: string },
 *   comeca_em?: string, parametros?: Record<string, ParametroDoIndicador>,
 * }} Indicador
 * @typedef {Indicador & { tipo: string, grandeza: any, ordem: string[], fontes: string[] }} IndicadorPronto
 */

/** O que a conta de um indicador pode citar. @param {Indicador} i @param {ReadonlyMap<string, import('../catalogoDados/contratoFonte.js').Fonte>} catalogo @param {Record<string, any>} outros */
export const contextoDoIndicador = (i, catalogo, outros = {}) => ({
  campos: Object.fromEntries(Object.entries(i.tabelas).map(([nome, t]) => [nome, { tipo: 'tabela', campos: camposDoMotor(catalogo.get(t.fonte)?.campos ?? []) }])),
  parametros: { ...(i.periodo ? DO_PERIODO : {}), ...(i.parametros ?? {}) },
  indicadores: Object.fromEntries((i.usa ?? []).filter((id) => outros[id]).map((id) => [id, { tipo: outros[id].tipo, grandeza: outros[id].grandeza }])),
});

/**
 * Confere e monta os indicadores (fail-closed: um com problema derruba a lista inteira).
 * @param {ReadonlyArray<Indicador>} definicoes @param {ReadonlyMap<string, import('../catalogoDados/contratoFonte.js').Fonte>} catalogo
 * @returns {ReadonlyMap<string, IndicadorPronto>}
 */
export const montarIndicadores = (definicoes, catalogo) => {
  /** @type {string[]} */
  const problemas = [];
  const porId = Object.fromEntries(definicoes.map((d) => [d.id, d]));
  if (Object.keys(porId).length !== definicoes.length) problemas.push('indicador repetido');
  const { ok, ordem, ciclo, desconhecidas } = ordenarDependencias(Object.fromEntries(definicoes.map((d) => [d.id, d.usa ?? []])));
  if (!ok) throw new Error(`Indicadores inválidos: ${ciclo ? `referência em círculo ${ciclo.join(' → ')}` : `indicador desconhecido ${desconhecidas.join(', ')}`}`);

  /** @type {Record<string, IndicadorPronto>} */
  const prontos = {};
  for (const id of ordem) {
    const i = porId[id];
    const erro = (m) => problemas.push(`${id}: ${m}`);
    if (!ID.test(id) || (!i.proprio && !id.startsWith(`${i.modulo}.`))) erro('id deve ser "modulo.indicador"');
    if (!i.nome || !i.descricao) erro('sem nome ou descrição');
    if (!Number.isInteger(i.versao) || i.versao < 1) erro('versão inválida');
    if (i.casas !== 'moeda' && !(Number.isInteger(i.casas) && i.casas >= 0 && i.casas <= 8)) erro('casas inválidas');
    if (i.periodo && !TIPOS_PERIODO.includes(i.periodo.padrao?.tipo)) erro('período padrão inválido');
    for (const [nome, t] of Object.entries(i.tabelas)) {
      const f = catalogo.get(t.fonte);
      if (!f) { erro(`fonte desconhecida ${t.fonte}`); continue; }
      if (t.ler && !LEITURAS.includes(t.ler)) erro(`${nome}: leitura inválida ${t.ler}`);
      if (f.natureza === 'fato' && !i.periodo && t.ler !== 'tudo') erro(`${nome}: sem período, um fato só se lê inteiro (ler: 'tudo')`);
      if (t.data && !datasDaFonte(f).includes(t.data)) erro(`${nome}: não dá para ler por ${t.data}`);
      if (f.natureza !== 'fato' && t.ler && t.ler !== 'tudo') erro(`${nome}: ${t.fonte} não tem período`);
      if (t.onde) for (const e of validarCondicao(t.onde, { campos: camposDoMotor(f.campos) }).erros) erro(`${nome}.onde: ${e.caminho} ${e.mensagem}`);
    }
    if (i.comeca_em && catalogo.get(i.tabelas[i.comeca_em]?.fonte)?.natureza !== 'fato') erro('comeca_em aponta para tabela que não é fato');
    const contexto = contextoDoIndicador(i, catalogo, prontos);
    const r = validarFormula(i.formula, contexto);
    for (const e of r.erros) erro(`formula: ${e.caminho} ${e.mensagem}`);
    if (i.alternativa) {
      const alt = validarFormula(i.alternativa, contexto);
      for (const e of alt.erros) erro(`alternativa: ${e.caminho} ${e.mensagem}`);
      if (r.ok && alt.ok && JSON.stringify(alt.grandeza) !== JSON.stringify(r.grandeza)) erro('a alternativa está em outra medida');
    }
    if (i.casas === 'moeda' && r.ok && !r.grandeza?.dinheiro) erro('casas da moeda em número que não é dinheiro');
    const usados = [id, ...(i.usa ?? []).flatMap((u) => [u, ...(prontos[u]?.ordem ?? [])])];
    prontos[id] = {
      ...i, tipo: r.tipo ?? 'decimal', grandeza: r.grandeza ?? {},
      // Tudo que é preciso calcular antes, na ordem, terminando nele.
      ordem: ordem.filter((x) => usados.includes(x)),
      fontes: [...new Set(usados.flatMap((x) => Object.values(porId[x].tabelas).map((t) => t.fonte)))],
    };
  }
  if (problemas.length) throw new Error(`Indicadores inválidos:\n - ${problemas.join('\n - ')}`);
  return new Map(definicoes.map((d) => [d.id, prontos[d.id]]));
};
