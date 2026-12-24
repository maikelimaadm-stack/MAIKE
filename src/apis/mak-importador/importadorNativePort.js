/**
 * MAK Studio, importar planilha (D-PROD-739) — a porta HTTP do importador: enviar o arquivo, dizer qual coluna é qual campo,
 * conferir e gravar em pedaços. Tudo com internet: nada aqui entra na fila de envio.
 */
import { nativeRequest } from '../_core/nativeHttpClient.js';
import { comMotivo } from '../mak-studio/index.js';

const RESOURCE = 'Importacao';
/** Ler e conferir cinco mil linhas demora mais do que um pedido comum. */
const TEMPO_MS = 60_000;
const BASE = '/plataforma/importacoes';
/** @param {string} caminho @param {string} operation @param {Record<string, any>} [opcoes] @returns {Promise<any>} */
const pedir = (caminho, operation, opcoes = {}) =>
  nativeRequest(`${BASE}${caminho}`, { ...opcoes, autenticado: true, somenteRede: true, timeoutMs: TEMPO_MS }, { operation, resource: RESOURCE }).catch((e) => { throw comMotivo(e); });
const enviar = (/** @type {string} */ caminho, /** @type {string} */ operation, /** @type {any} */ body, method = 'POST') => pedir(caminho, operation, { method, body });
const de = (/** @type {string} */ id) => `/${encodeURIComponent(id)}`;
/** @param {Record<string, string|number|null|undefined>} p */
const busca = (p) => { const q = new URLSearchParams(); for (const [k, v] of Object.entries(p)) if (v !== null && v !== undefined) q.set(k, String(v)); return `?${q}`; };

export const importadorDoStudio = Object.freeze({
  /** Os cadastros que recebem planilha e que ela pode preencher. @param {string} empresaId @returns {Promise<{ destinos: any[], limites: { bytes: number, linhas: number, colunas: number, abas: number } }>} */
  destinos: (empresaId) => pedir(`/destinos${busca({ empresa_id: empresaId })}`, 'listarDestinosDaImportacao'),
  /** @param {string} empresaId @param {string|null} antes @returns {Promise<{ importacoes: any[], proxima: string|null }>} */
  listar: (empresaId, antes) => pedir(busca({ empresa_id: empresaId, limite: 100, antes }), 'listarImportacoes'),
  /** @param {{ empresa_id: string, operation_id: string, destino: string, nome: string, conteudo: string }} p @returns {Promise<{ importacao: any, sugestao: any }>} */
  ler: (p) => enviar('', 'lerPlanilha', p),
  /** @param {string} empresaId @param {string} id */
  abrir: (empresaId, id) => pedir(`${de(id)}${busca({ empresa_id: empresaId })}`, 'abrirImportacao'),
  /** @param {string} empresaId @param {string} id @param {{ aba?: number, cabecalho?: number }} lugar */
  sugestao: (empresaId, id, lugar) => pedir(`${de(id)}/sugestao${busca({ empresa_id: empresaId, ...lugar })}`, 'sugerirCorrespondencia'),
  /** @param {string} id @param {any} p @returns {Promise<{ ok: boolean, problemas: any[], importacao: any }>} */
  corresponder: (id, p) => enviar(`${de(id)}/correspondencia`, 'guardarCorrespondencia', p, 'PUT'),
  /** @param {string} empresaId @param {string} id */
  simular: (empresaId, id) => enviar(`${de(id)}/simular`, 'conferirImportacao', { empresa_id: empresaId }),
  /** @param {string} empresaId @param {string} id @param {string} simulacao */
  gravar: (empresaId, id, simulacao) => enviar(`${de(id)}/gravar`, 'gravarImportacao', { empresa_id: empresaId, simulacao, confirmo: true }),
  /** @param {string} empresaId @param {string} id */
  cancelar: (empresaId, id) => enviar(`${de(id)}/cancelar`, 'cancelarImportacao', { empresa_id: empresaId }),
  /** Tira do cadastro um pedaço do que ela criou. @param {string} empresaId @param {string} id @param {number} depois a última linha já vista */
  desfazer: (empresaId, id, depois) => enviar(`${de(id)}/desfazer`, 'desfazerImportacao', { empresa_id: empresaId, confirmo: true, depois }),
  /** @param {string} empresaId @param {string} id @param {{ situacao: string, depois: number, limite: number }} o @returns {Promise<{ linhas: any[], proxima: number|null }>} */
  linhas: (empresaId, id, o) => pedir(`${de(id)}/linhas${busca({ empresa_id: empresaId, ...o })}`, 'lerLinhasDaImportacao'),
  /** Sem `destino`, os de todos os cadastros que ela importa. @param {string} empresaId @param {string} [destino] @returns {Promise<{ modelos: any[] }>} */
  modelos: (empresaId, destino) => pedir(`/modelos${busca({ empresa_id: empresaId, destino })}`, 'listarModelosDeImportacao'),
  /** @param {{ empresa_id: string, importacao_id: string, nome: string }} p */
  guardarModelo: (p) => enviar('/modelos', 'guardarModeloDeImportacao', p),
  /** @param {string} empresaId @param {string} id */
  excluirModelo: (empresaId, id) => pedir(`/modelos${de(id)}${busca({ empresa_id: empresaId })}`, 'excluirModeloDeImportacao', { method: 'DELETE' }),
});
