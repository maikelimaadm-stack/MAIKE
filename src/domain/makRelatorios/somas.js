/** O que se soma e o que só se lê, para relatórios, indicadores e automações começarem do mesmo jeito. */
import { ehNumerico } from '../../../compartilhado/plataforma/index.js';

/** Somar leitura de medidor ou peso médio não quer dizer nada: começam pela média. */
const camposDeSaldo = Object.freeze(['numero', 'peso_medio', 'medidor', 'medidor_inicial', 'medidor_final', 'leitura', 'proxima_leitura', 'faltam_medidor', 'custo_unitario', 'valor_unitario', 'altura_media', 'massa_verde', 'massa_seca', 'parcela', 'faltam_dias', 'carencia_dias', 'custo_por_cabeca', 'custo_por_arroba', 'desvio']);
/** O que vem de outro registro (o limite do cliente em cada venda) se repete de linha em linha: somar contaria várias vezes. `leitura`: horímetro, quilometragem ou percentual de um módulo criado. */
export const campoSeSoma = (/** @type {import('../../../compartilhado/plataforma/automacoes/definicao.js').CampoVisto} */ c) => ehNumerico(c.tipo) && c.ligado !== true && c.leitura !== true && !camposDeSaldo.includes(c.id);
