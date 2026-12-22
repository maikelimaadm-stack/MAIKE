/**
 * D-PROD-504 — as leituras da tela Início (só leitura, das rotas que já existem).
 *
 * Cada leitura é independente: se uma falha (sem internet, sem permissão da tela de origem), ela devolve `null` e
 * o bloco dela some ou diz que não há dado; os outros blocos continuam.
 */
import { API_ERROR_CODES, hasApiErrorCode } from '@/apis/_core/ApiError';
import { listarPosicoesRebanhoServidor, consultarSaldosRebanhoPorDatasServidor, consultarSaldosRebanhoServidor } from '@/apis/lotes';
import { listAreas } from '@/apis/areas';
import { listProdutos } from '@/apis/produtos';
import { listLancamentos } from '@/apis/tarefas';
import { obterRelatorioEstoqueAtual } from '@/services/estoqueConsultaService';
import { datasDaSerie } from '@/domain/inicio/resumoInicio';

/** @template T @param {() => Promise<T>} ler @returns {Promise<T|null>} */
const semDerrubar = async (ler) => {
  try {
    return await ler();
  } catch {
    return null;
  }
};

/** Os grupos do rebanho da fazenda (`[]` sem dado). */
export const lerRebanhoDoInicio = async (/** @type {string} */ empresaId) => {
  const r = /** @type {any} */ (await semDerrubar(() => listarPosicoesRebanhoServidor(empresaId)));
  return Array.isArray(r?.itens) ? r.itens : [];
};

/**
 * Total de cabeças em 7 datas dos últimos 30 dias; as datas que falharem ficam de fora.
 *
 * D-PROD-701: uma ida ao servidor traz as 7. Só um servidor que ainda não conhece o pedido de várias datas (o app
 * atualizado antes dele) é lido data a data; sem internet ou fora do ar não há por que repetir 7 vezes.
 */
export const lerSerieDoRebanho = async (/** @type {string} */ empresaId, agora = new Date()) => {
  const datas = datasDaSerie(agora);
  /** @type {any} */
  let resposta = null;
  try {
    resposta = await consultarSaldosRebanhoPorDatasServidor(empresaId, datas);
  } catch (erro) {
    if (hasApiErrorCode(erro, API_ERROR_CODES.PROVIDER_UNAVAILABLE)) return [];
  }
  const totais = Array.isArray(resposta?.totais)
    ? resposta.totais
    : await Promise.all(datas.map(async (data) => ({ .../** @type {any} */ (await semDerrubar(() => consultarSaldosRebanhoServidor(empresaId, data))), data })));
  return totais
    .filter((/** @type {any} */ p) => p?.total != null)
    .map((/** @type {any} */ p) => ({ data: String(p.data), total: Number(p.total) }))
    .filter((/** @type {any} */ p) => Number.isFinite(p.total));
};

/** As áreas (todas do cliente; o recorte da fazenda é na conta) ou `null`. */
export const lerAreasDoInicio = () => semDerrubar(() => listAreas());

/** O relatório do estoque atual e o cadastro de produtos, ou `null` (sem permissão do estoque o bloco some). */
export const lerEstoqueDoInicio = async (/** @type {string} */ empresaId) => {
  const relatorio = await semDerrubar(() => obterRelatorioEstoqueAtual(empresaId, { somenteComSaldo: false }));
  if (!relatorio) return null;
  const produtos = await semDerrubar(() => listProdutos());
  return { relatorio, produtos: Array.isArray(produtos) ? produtos : [] };
};

/** As tarefas (todas do cliente; o recorte da fazenda é na conta) ou `null`. */
export const lerTarefasDoInicio = () => semDerrubar(() => listLancamentos());
