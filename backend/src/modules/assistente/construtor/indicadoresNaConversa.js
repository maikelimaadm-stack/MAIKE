/**
 * MAK IA — os indicadores pela conversa (D-PROD-834): quanto está agora, no período pedido, e como está em relação à meta. O
 * número sai da mesma rota da tela, com a permissão de quem pergunta; aqui só se acha pelo nome e se escreve em palavras. Só
 * leitura.
 */
import { AppError } from '../../../shared/errors/AppError.js';
import { portaMaike } from '../../../plataforma/porta/portaMaike.js';
import { metaEscrita } from '../../../../../compartilhado/plataforma/relatorios/index.js';
import { ehObjeto } from '../../../../../compartilhado/makStudio/index.js';
import { comoPeriodo } from './escritaDaPlataforma.js';
import { listar, porNome } from './valorDito.js';

const erro = (/** @type {string} */ mensagem) => new AppError('REQUEST_VALIDATION_FAILED', mensagem);
const POR_VEZ = 10;
/** O formatador da fazenda arredonda acima disto. */
const CASAS_NO_TEXTO = 2;
const PORQUE = Object.freeze(/** @type {Record<string, string>} */ ({
  UNIDADES_MISTURADAS: 'junta unidades diferentes, que não se somam', MOEDAS_MISTURADAS: 'junta moedas diferentes, que não se somam', CONSULTA_GRANDE_DEMAIS: 'são dados demais: use um período menor',
  PERIODO_FUTURO: 'este período ainda não começou', SEM_DADOS: 'ainda não há dados', VALOR_AUSENTE: 'falta um dado da conta', DIVISAO_POR_ZERO: 'falta um dado da conta',
}));
const dia = (/** @type {string} */ d) => d.split('-').reverse().join('/');
const intervalo = (/** @type {any} */ p) => `${dia(p.de)} a ${dia(p.ate)}`;
const porcento = (/** @type {any} */ v) => `${String(v).replace('.', ',')}%`;

/** @param {any} i o resultado da rota @param {any} visto o que ele mede @param {(campo: any, valor: any, linha: any) => string} formatar */
const emPalavras = (i, visto, formatar) => {
  const escrever = (/** @type {any} */ v, casas = i.casas ?? visto.casas ?? 2) => (v === null || v === undefined ? null : formatar({ tipo: 'decimal', casas, grandeza: visto.grandeza, unidade_de: 'u' }, v, { u: i.moeda ?? i.unidade }));
  const meta = /** @type {any} */ (metaEscrita(i));
  // De quantos se conta inteiro, mas a meta pode ser 1,5: vale com as casas que a pessoa escreveu, sem arredondar.
  const casasDaMeta = meta?.valor.split('.')[1]?.length ?? 0;
  const alvo = () => (casasDaMeta > CASAS_NO_TEXTO ? meta.valor.replace('.', ',') : escrever(meta.valor, Math.max(i.casas ?? 0, casasDaMeta)));
  return {
    nome: i.nome, valor: escrever(i.valor), ...(i.valor === null ? { sem_valor_porque: PORQUE[i.motivo] ?? 'a conta não tem resposta' } : {}),
    periodo: i.periodo ? intervalo(i.periodo) : 'situação de agora',
    ...(i.comparacao ? { antes: { periodo: intervalo(i.comparacao.periodo), valor: escrever(i.comparacao.valor), ...(i.comparacao.variacao_percentual === null ? {} : { variacao: porcento(i.comparacao.variacao_percentual) }) } } : {}),
    ...(meta ? { meta: { alvo: `${meta.quando === 'ate' ? 'até' : 'a partir de'} ${alvo()}`, ...((meta.percentual ?? null) === null ? {} : { ja_foi: porcento(meta.percentual) }), ...((meta.bateu ?? null) === null ? {} : { situacao: meta.bateu ? (meta.quando === 'ate' ? 'dentro da meta' : 'chegou na meta') : meta.quando === 'ate' ? 'passou da meta' : 'ainda não chegou na meta' }) } }
      : metaEscrita(visto) ? { observacao: 'a meta dele vale no período do próprio indicador; neste período não se compara' } : {}),
    ...(i.avisos?.some((/** @type {any} */ a) => a.codigo === 'ESTIMADO') ? { estimado: true } : {}),
  };
};

/**
 * @param {{ indicadores: string[], periodo?: any, comparar?: string }} e  lista vazia: os que a pessoa criou
 * @param {{ contexto: any, empresaId: string, ler: (url: string, query: Record<string, any>) => Promise<any>, formatar: () => Promise<(campo: any, valor: any, linha: any) => string> }} o
 */
export const verIndicadores = async ({ indicadores, periodo, comparar }, { contexto, empresaId, ler, formatar }) => {
  const vistos = Object.entries(portaMaike.existePara(await portaMaike.pessoaComOsMeus(contexto, empresaId)).indicadores).map(([id, i]) => ({ .../** @type {any} */ (i), id }));
  const meus = vistos.filter((i) => i.proprio);
  if (!indicadores.length && !meus.length) return { calculado: false, observacao: `Esta pessoa ainda não criou nenhum indicador. Dá para criar um a partir de um relatório (definir_indicador). Os do sistema: ${vistos.map((i) => i.nome).join(', ')}` };
  const pedidos = indicadores.length ? indicadores.map((dito) => {
    const achados = porNome(vistos, dito, (i) => [i.id, i.nome]);
    if (achados.length === 1) return achados[0];
    throw erro(achados.length ? `"${dito}" serve para mais de um: ${listar(achados.map((i) => `${i.nome} (${i.id})`))}. Pergunte qual e mande o código` : `não achei o indicador "${dito}"; há: ${vistos.map((i) => i.nome).join(', ')}`);
  }) : meus;
  const p = periodo === undefined ? null : comoPeriodo(periodo);
  if (p !== null && !ehObjeto(p)) throw erro('periodo é { "tipo": "mes_anterior" } ou { "tipo": "intervalo", "de": "2026-01-01", "ate": "2026-06-30" }');
  const ids = [...new Set(pedidos.map((i) => i.id))].slice(0, POR_VEZ);
  const r = await ler('/plataforma/indicadores/valores', { ids: ids.join(','), ...(p ? { periodo: p.tipo, dias: p.dias, de: p.de, ate: p.ate } : {}), comparar });
  const escrever = await formatar();
  return { calculado: true, indicadores: r.indicadores.map((/** @type {any} */ i) => emPalavras(i, vistos.find((v) => v.id === i.id), escrever)), ...(pedidos.length > ids.length ? { observacao: `mostrei ${ids.length} de ${pedidos.length}` } : {}) };
};
