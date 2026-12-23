/**
 * D-PROD-504 — as leituras da tela Início (só leitura, das rotas que já existem).
 *
 * Cada leitura é independente. A que falha (sem internet, servidor fora do ar) REJEITA, e o bloco dela diz que não
 * conseguiu ler; a que a conta não pode fazer devolve `null`, e o bloco diz que não há acesso. Nunca uma lista vazia no
 * lugar do erro: a tela mostraria "0 cabeças" como se fosse verdade. O estoque é a exceção: sem leitura, o bloco some.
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

const semPermissao = (/** @type {unknown} */ erro) => hasApiErrorCode(erro, API_ERROR_CODES.ACAO_NAO_PERMITIDA);

/** `null` só quando a conta não pode ler; as outras falhas sobem. @template T @param {() => Promise<T>} ler @returns {Promise<T|null>} */
const ouSemAcesso = async (ler) => {
  try {
    return await ler();
  } catch (erro) {
    if (semPermissao(erro)) return null;
    throw erro;
  }
};

/** Os grupos do rebanho da fazenda, ou `null` sem acesso ao rebanho. */
export const lerRebanhoDoInicio = (/** @type {string} */ empresaId) =>
  ouSemAcesso(async () => {
    const r = /** @type {any} */ (await listarPosicoesRebanhoServidor(empresaId));
    return Array.isArray(r?.itens) ? r.itens : [];
  });

/**
 * Total de cabeças em 7 datas dos últimos 30 dias; as datas que falharem ficam de fora (se falharem todas, rejeita).
 * `null` sem acesso ao rebanho.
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
    if (semPermissao(erro)) return null;
    if (hasApiErrorCode(erro, API_ERROR_CODES.PROVIDER_UNAVAILABLE)) throw erro;
  }
  let totais = resposta?.totais;
  if (!Array.isArray(totais)) {
    const lidas = await Promise.allSettled(datas.map(async (data) => ({ .../** @type {any} */ (await consultarSaldosRebanhoServidor(empresaId, data)), data })));
    const falhou = lidas.find((l) => l.status === 'rejected');
    totais = lidas.flatMap((l) => (l.status === 'fulfilled' ? [l.value] : []));
    if (!totais.length && falhou) throw /** @type {PromiseRejectedResult} */ (falhou).reason;
  }
  return totais
    .filter((/** @type {any} */ p) => p?.total != null)
    .map((/** @type {any} */ p) => ({ data: String(p.data), total: Number(p.total) }))
    .filter((/** @type {any} */ p) => Number.isFinite(p.total));
};

/** As áreas (todas do cliente; o recorte da fazenda é na conta) ou `null` sem acesso. */
export const lerAreasDoInicio = () => ouSemAcesso(() => listAreas());

/** O relatório do estoque atual e o cadastro de produtos, ou `null` (sem permissão do estoque o bloco some). */
export const lerEstoqueDoInicio = async (/** @type {string} */ empresaId) => {
  const relatorio = await semDerrubar(() => obterRelatorioEstoqueAtual(empresaId, { somenteComSaldo: false }));
  if (!relatorio) return null;
  const produtos = await semDerrubar(() => listProdutos());
  return { relatorio, produtos: Array.isArray(produtos) ? produtos : [] };
};

/** As tarefas (todas do cliente; o recorte da fazenda é na conta) ou `null` sem acesso. */
export const lerTarefasDoInicio = () => ouSemAcesso(() => listLancamentos());
