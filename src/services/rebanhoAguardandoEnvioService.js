/**
 * D-PROD-429 — os grupos do rebanho com os manejos que esperam envio, para o mapa, o resumo e os formulários.
 *
 * Lê a fila do aparelho (tipo `rebanho.comando`) e aplica por cima da cópia do servidor (`aplicarManejosNoAparelho`).
 * Nunca grava: a cópia continua só com o que o servidor respondeu (ver `VISAO_DO_QUE_ESPERA_ENVIO` no
 * `mapaCacheService`). Entra só o que o servidor ainda não tem, pela regra do motor (`mostrarComoAguardando`): o
 * que nunca tentou subir e, sem internet, o que tentou sem resposta. O recusado ("precisa de atenção") não entra.
 */
import {
  mostrarComoAguardando,
  operacaoDaReferencia,
  referenciaAoResultado,
  registrosDoAparelhoDoTipo,
} from '@/lib/offline/sincronizacao/motorDeSincronizacao';
import { TIPO_COMANDO_REBANHO } from '@/lib/offline/sincronizacao/tiposDeEnvio';
import { aplicarManejosNoAparelho } from '@/domain/rebanho/manejosNoAparelho';

/** @param {unknown} obj @param {string} caminho */
const lerCaminho = (obj, caminho) =>
  caminho.split('.').reduce((/** @type {any} */ atual, chave) => (atual == null ? undefined : atual[chave]), obj);

/**
 * Troca, para a TELA, as referências a manejos já confirmados pelo id real (o grupo que nasceu deles já está na lista
 * do servidor). As outras ficam como estão (o grupo ainda só existe no aparelho).
 * @param {unknown} valor @param {Map<string, unknown>} resultados
 * @returns {unknown}
 */
export const trocarReferenciasConfirmadas = (valor, resultados) => {
  if (typeof valor === 'string') {
    const id = operacaoDaReferencia(valor);
    if (!id || !resultados.has(id)) return valor;
    const caminho = valor.slice(valor.indexOf(`${id}:`) + id.length + 1);
    const achado = lerCaminho(resultados.get(id), caminho);
    return typeof achado === 'string' ? achado : valor;
  }
  if (Array.isArray(valor)) return valor.map((v) => trocarReferenciasConfirmadas(v, resultados));
  if (valor && typeof valor === 'object') {
    return Object.fromEntries(Object.entries(valor).map(([k, v]) => [k, trocarReferenciasConfirmadas(v, resultados)]));
  }
  return valor;
};

/**
 * Os grupos da fazenda com os manejos que esperam envio aplicados por cima. Nunca lança: sem fila, a lista como veio.
 * @param {any[]} grupos a cópia do servidor
 * @param {string|null} empresaId
 * @returns {Promise<any[]>}
 */
export const comManejosDoRebanhoAguardando = async (grupos, empresaId) => {
  const lista = Array.isArray(grupos) ? grupos : [];
  let registros;
  try {
    registros = await registrosDoAparelhoDoTipo(TIPO_COMANDO_REBANHO);
  } catch {
    return lista;
  }
  if (!registros.length) return lista;
  /** @type {Map<string, unknown>} */
  const resultados = new Map(registros.filter((r) => r.estado === 'enviado').map((r) => [r.operationId, r.resultado]));
  const manejos = registros
    .filter((r) => mostrarComoAguardando(r))
    .filter((r) => {
      const daEmpresa = /** @type {any} */ (r.payload)?.corpo?.empresa_id;
      return !empresaId || !daEmpresa || daEmpresa === empresaId;
    })
    .map((r) => ({ operationId: r.operationId, payload: /** @type {any} */ (trocarReferenciasConfirmadas(r.payload, resultados)) }));
  if (!manejos.length) return lista;
  return aplicarManejosNoAparelho(lista, manejos, { referencia: referenciaAoResultado });
};

/**
 * Quantos manejos do rebanho desta fazenda esperam envio (o aviso dos detalhes do pasto). Nunca lança.
 * @param {string|null} empresaId
 */
export const manejosDoRebanhoAguardando = async (empresaId) => {
  try {
    const registros = await registrosDoAparelhoDoTipo(TIPO_COMANDO_REBANHO);
    return registros.filter(
      (r) => mostrarComoAguardando(r) && (!empresaId || /** @type {any} */ (r.payload)?.corpo?.empresa_id === empresaId)
    ).length;
  } catch {
    return 0;
  }
};
