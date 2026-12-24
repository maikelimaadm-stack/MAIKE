/**
 * MAK Studio — a porta HTTP de quem CRIA (D-PROD-743): definições, versões e publicação. Tudo com internet: montar um
 * módulo mexe no que os outros usam, e aqui nada entra na fila de envio.
 */
import { nativeRequest } from '../_core/nativeHttpClient.js';
import { comMotivo } from './motivoDoServidor.js';

const RESOURCE = 'DefinicaoStudio';
/** @param {string} caminho @param {string} operation @param {Record<string, any>} [opcoes] @returns {Promise<any>} */
const pedir = (caminho, operation, opcoes = {}) =>
  nativeRequest(`/studio/definicoes${caminho}`, { ...opcoes, autenticado: true, somenteRede: true }, { operation, resource: RESOURCE }).catch((e) => { throw comMotivo(e); });
const de = (/** @type {string} */ id) => `/${encodeURIComponent(id)}`;

export const definicoesDoStudio = Object.freeze({
  listar: async () => /** @type {any[]} */ ((await pedir('', 'listarDefinicoesStudio')).definicoes),
  /** @param {string} id */
  abrir: (id) => pedir(de(id), 'abrirDefinicaoStudio'),
  /** Sem `ate`, até o rascunho. @param {string} id @param {{ de: number, ate?: number }} p */
  comparar: async (id, { de: desde, ate }) => /** @type {any[]} */ ((await pedir(`${de(id)}/comparar?de=${desde}${ate === undefined ? '' : `&ate=${ate}`}`, 'compararDefinicaoStudio')).mudancas),
  /** @param {{ operation_id: string, empresa_id?: string, documento: any }} p */
  criar: (p) => pedir('', 'criarDefinicaoStudio', { method: 'POST', body: p }),
  /** @param {{ operation_id: string, empresa_id?: string, id: string, versao: number, alteracoes: any[] }} p */
  alterar: ({ id, ...p }) => pedir(de(id), 'alterarDefinicaoStudio', { method: 'PATCH', body: p }),
  /** @param {{ operation_id: string, empresa_id?: string, id: string, versao: number, para: 'teste'|'todos' }} p */
  publicar: ({ id, ...p }) => pedir(`${de(id)}/publicar`, 'publicarDefinicaoStudio', { method: 'POST', body: p }),
  /** Mais um lote dos filtros dos registros antigos, depois de publicar. @param {string} id @returns {Promise<{ feitos: number, faltam: number }>} */
  refazerIndice: (id) => pedir(`${de(id)}/indice`, 'indiceDefinicaoStudio', { method: 'POST', body: {} }),
  /** Troca o rascunho inteiro: por uma versão, ou pelo documento de antes (desfazer). @param {{ operation_id: string, empresa_id?: string, id: string, versao: number, da_versao?: number, documento?: any }} p */
  voltar: ({ id, ...p }) => pedir(`${de(id)}/rascunho`, 'voltarDefinicaoStudio', { method: 'PUT', body: p }),
  /** @param {{ operation_id: string, empresa_id?: string, id: string, versao: number, situacao: 'publicado'|'desativado'|'arquivado'|'rascunho' }} p */
  mudarSituacao: ({ id, ...p }) => pedir(`${de(id)}/situacao`, 'situacaoDefinicaoStudio', { method: 'PUT', body: p }),
});
