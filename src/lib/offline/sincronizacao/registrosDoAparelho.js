/**
 * D-PROD-691 — os lançamentos que ainda só existem neste aparelho, dentro das listas das telas.
 *
 * Uma regra só para bebedouro, atividade, diário e manutenção: o que espera envio aparece no topo com `_aguardando` e um
 * id próprio (`aguardando:<código>`); excluir um deles o tira da fila. O que já subiu entra enquanto a cópia guardada,
 * sem internet, ainda não o traz. A lista do servidor nunca é alterada nem regravada aqui.
 */
import { alterarNaFila, descartarDaFila, enviarOuGuardar, registroNaFila, registrosDoAparelhoDoTipo } from './motorDeSincronizacao.js';
import { t } from '@/lib/i18n';

const PREFIXO = 'aguardando:';

/** O registro só existe neste aparelho? @param {unknown} id */
export const soNoAparelho = (id) => String(id ?? '').startsWith(PREFIXO);

/**
 * Grava pelo motor. Enviado: a resposta do servidor. Guardado no aparelho: `{ _aguardando: true }`, para a tela avisar.
 * @param {string} tipo @param {any} payload @param {{ empresaId?: string|null, operationId?: string|null }} opcoes
 * @returns {Promise<any>}
 */
export const gravarOuGuardar = async (tipo, payload, { empresaId = null, operationId = null }) => {
  const r = await enviarOuGuardar(tipo, payload, { empresaId, ...(operationId ? { operationId } : {}) });
  return r.estado === 'enviado' ? r.resultado : { _aguardando: true };
};

/**
 * @template T
 * @param {string} tipo
 * @param {T[]} doServidor
 * @param {{ paraTela: (payload: any) => any, doResultado?: (resultado: any) => any[] }} como `paraTela`: o payload no
 *   formato da lista, ou `null` para não mostrar; `doResultado`: os registros dentro da resposta do servidor.
 * @returns {Promise<T[]>}
 */
export const comOsDoAparelho = async (tipo, doServidor, { paraTela, doResultado = (r) => [r] }) => {
  const registros = await registrosDoAparelhoDoTipo(tipo).catch(() => []);
  if (!registros.length) return doServidor;
  const ids = new Set(doServidor.map((/** @type {any} */ i) => String(i?.id)));
  const codigos = new Set(doServidor.map((/** @type {any} */ i) => i?.operation_id).filter(Boolean));
  const semInternet = typeof navigator !== 'undefined' && navigator.onLine === false;
  const novos = registros.flatMap((r) => {
    if (codigos.has(r.operationId)) return [];
    if (r.estado === 'enviado') return semInternet ? doResultado(r.resultado).filter((/** @type {any} */ x) => x?.id && !ids.has(String(x.id))) : [];
    // Recusado: fica na janela Sincronização, com o motivo. Já tentado e com internet: a lista do servidor pode tê-lo.
    if (r.estado === 'atencao' || (r.tentado && !semInternet)) return [];
    const item = paraTela(r.payload);
    return item ? [{ ...item, id: `${PREFIXO}${r.operationId}`, createdAt: r.criado_em, created_date: r.criado_em, _aguardando: true }] : [];
  });
  return [...novos.reverse(), ...doServidor];
};

/** Tira da fila o registro que só existe neste aparelho. @param {string} id */
export const excluirDoAparelho = async (id) => {
  if (await descartarDaFila(String(id).slice(PREFIXO.length))) return;
  throw new Error(t("sync.esteLancamentoJaEstaSendoEnviadoEspere2", "Este lançamento já está sendo enviado. Espere a sincronização terminar para excluir."));
};

/** Completa um registro que ainda não subiu (ex.: a chegada do deslocamento). @param {string} id @param {(payload: any) => any} mudar */
export const alterarNoAparelho = async (id, mudar) => {
  const codigo = String(id).slice(PREFIXO.length);
  const registro = await registroNaFila(codigo);
  if (registro && (await alterarNaFila(codigo, mudar(registro.payload)))) return { _aguardando: true };
  throw new Error(t("sync.esteLancamentoJaEstaSendoEnviadoEspere", "Este lançamento já está sendo enviado. Espere a sincronização terminar."));
};
