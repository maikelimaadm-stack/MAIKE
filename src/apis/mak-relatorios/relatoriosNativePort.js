/**
 * MAK Studio, relatórios e indicadores (D-PROD-738) — a porta HTTP: listar, montar com prévia, guardar só para si, publicar para
 * todos, abrir e baixar. Tudo com internet: nada aqui entra na fila de envio.
 */
import { nativeRequest } from '../_core/nativeHttpClient.js';
import { comMotivo, definicoesDoStudio } from '../mak-studio/index.js';

const RESOURCE = 'RelatorioStudio';
/** O servidor pode ler um ano inteiro da fazenda para um relatório. */
const TEMPO_DO_RELATORIO_MS = 60_000;
/** @param {string} caminho @param {string} operation @param {Record<string, any>} [opcoes] @returns {Promise<any>} */
const pedir = (caminho, operation, opcoes = {}) =>
  nativeRequest(caminho, { ...opcoes, autenticado: true, somenteRede: true }, { operation, resource: RESOURCE }).catch((e) => { throw comMotivo(e); });
const de = (/** @type {string} */ id) => `/${encodeURIComponent(id)}`;
/** @typedef {{ empresa_id: string, documento?: any, id?: string, ajustes?: { periodo?: any, comparar?: string|null } }} QualRelatorio */

export const relatoriosDoStudio = Object.freeze({
  /** @param {string} empresaId @returns {Promise<{ publicados: any[], meus: any[], montados: any[] }>} */
  listar: (empresaId) => pedir(`/plataforma/relatorios?empresa_id=${encodeURIComponent(empresaId)}`, 'listarRelatorios'),
  /** @param {string} empresaId @returns {Promise<any[]>} os que saíram da lista */
  arquivados: async (empresaId) => (await pedir(`/plataforma/relatorios/arquivados?empresa_id=${encodeURIComponent(empresaId)}`, 'relatoriosArquivados')).arquivados,
  /** O que a pessoa pode citar e fazer. @returns {Promise<{ existe: any, pode: { ver: boolean, montar: boolean, publicar: boolean } }>} */
  montador: () => pedir('/plataforma/relatorios/montador', 'montadorDoRelatorio'),
  /** @param {QualRelatorio & { pagina?: number, por_pagina?: number }} p */
  gerar: (p) => pedir('/plataforma/relatorios/gerar', 'gerarRelatorio', { method: 'POST', body: p, timeoutMs: TEMPO_DO_RELATORIO_MS }),
  /** @param {QualRelatorio & { formato: 'csv'|'xlsx' }} p @returns {Promise<{ tipo: string, bytes: ArrayBuffer }>} */
  baixar: (p) => pedir('/plataforma/relatorios/exportar', 'baixarRelatorio', { method: 'POST', body: p, arquivo: true, timeoutMs: TEMPO_DO_RELATORIO_MS }),

  // Os guardados só para a pessoa.
  /** @param {string} id */
  abrirGuardado: (id) => pedir(`/plataforma/relatorios/meus${de(id)}`, 'abrirRelatorioGuardado'),
  /** @param {any} documento @param {string|null} id o que já existe, ou nulo para um novo */
  guardar: (documento, id) => pedir(`/plataforma/relatorios/meus${id ? de(id) : ''}`, 'guardarRelatorio', { method: id ? 'PUT' : 'POST', body: { documento } }),
  /** @param {string} id */
  excluirGuardado: (id) => pedir(`/plataforma/relatorios/meus${de(id)}`, 'excluirRelatorioGuardado', { method: 'DELETE' }),

  // O de todos é uma definição como as outras: rascunho, versões e publicação são as do Studio.
  abrir: definicoesDoStudio.abrir,
  criar: definicoesDoStudio.criar,
  publicar: definicoesDoStudio.publicar,
  voltar: definicoesDoStudio.voltar,
  mudarSituacao: definicoesDoStudio.mudarSituacao,
  /** @param {{ operation_id: string, empresa_id?: string, id: string, versao: number, documento: any }} p */
  trocar: ({ id, ...p }) => pedir(`/studio/definicoes${de(id)}/rascunho`, 'trocarRascunhoDoRelatorio', { method: 'PUT', body: p }),

  /** Os indicadores que a pessoa vê, com a conta por extenso, e os que ela criou nesta fazenda. @param {string} empresaId */
  indicadores: async (empresaId) => /** @type {any[]} */ ((await pedir(`/plataforma/indicadores?${new URLSearchParams({ empresa_id: empresaId })}`, 'listarIndicadores')).indicadores),
  /** @param {string} empresaId @param {string[]} ids até 20 @param {any} periodo @param {string|null} comparar @param {Record<string, string>} [recorte] */
  valores: async (empresaId, ids, periodo, comparar, recorte = {}) => {
    const q = new URLSearchParams({ empresa_id: empresaId, ids: ids.join(',') });
    if (periodo) { q.set('periodo', periodo.tipo); for (const k of ['dias', 'de', 'ate']) if (periodo[k]) q.set(k, String(periodo[k])); }
    if (comparar) q.set('comparar', comparar);
    for (const [campo, id] of Object.entries(recorte)) q.set(campo, id);
    return /** @type {any[]} */ ((await pedir(`/plataforma/indicadores/valores?${q}`, 'valoresDosIndicadores', { timeoutMs: TEMPO_DO_RELATORIO_MS })).indicadores);
  },
});
