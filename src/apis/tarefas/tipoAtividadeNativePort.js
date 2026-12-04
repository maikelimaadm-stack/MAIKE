/**
 * Porta nativa de TipoAtividade (ATIVIDADES-A — recomeço depois da D-PROD-383).
 *
 * Escrita SÓ com internet: sem `createOfflineEntityAdapter`, de propósito. A fila antiga do aparelho ainda pode ter
 * itens da entidade "TipoAtividade" de antes da D-PROD-383 (D-PROD-428: ficam retidos como "saiu do sistema") e eles
 * não podem ser reenviados para esta rota nova. A leitura usa a cópia guardada como as outras listas.
 */

import { nativeRequest } from '../_core/nativeHttpClient.js';
import { registrarLeiturasOffline } from '@/lib/offline/leiturasOffline';

const RESOURCE = 'TipoAtividade';
const CAMINHO = '/tipos-atividade';

const ctx = (operation) => ({ operation, resource: RESOURCE });

/** Os campos que o servidor aceita (`additionalProperties: false`: campo a mais é recusado). */
const CAMPOS_GRAVAVEIS = Object.freeze([
  'nome',
  'grupo_atividade_id',
  'vale_para',
  'medido_em',
  'pede_produto',
  'pede_maquina',
  'pede_mao_de_obra',
  'tem_carencia',
  'dias_carencia',
  'descricao',
  'ativo',
]);

const valorDeEnvio = (valor) => {
  if (valor === undefined) return undefined;
  if (typeof valor === 'string' && valor.trim() === '') return null;
  return valor;
};

/** @param {Record<string, unknown>} dados */
export const corpoDeEnvio = (dados) => {
  /** @type {Record<string, unknown>} */
  const corpo = {};
  for (const campo of CAMPOS_GRAVAVEIS) {
    if (!Object.prototype.hasOwnProperty.call(dados ?? {}, campo)) continue;
    const valor = valorDeEnvio(/** @type {Record<string, unknown>} */ (dados)[campo]);
    if (valor !== undefined) corpo[campo] = valor;
  }
  return corpo;
};

export const tipoAtividadePort = Object.freeze({
  list: () => nativeRequest(CAMINHO, { autenticado: true }, ctx('listTiposAtividade')),

  create: (dados) =>
    nativeRequest(
      CAMINHO,
      { method: 'POST', body: corpoDeEnvio(dados), autenticado: true },
      ctx('createTipoAtividade')
    ),

  update: (id, dados) =>
    nativeRequest(
      `${CAMINHO}/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: corpoDeEnvio(dados), autenticado: true },
      ctx('updateTipoAtividade')
    ),

  delete: (id) =>
    nativeRequest(
      `${CAMINHO}/${encodeURIComponent(id)}`,
      { method: 'DELETE', autenticado: true },
      ctx('deleteTipoAtividade')
    ),
});

// D-PROD-294: a lista é baixada antes de o app abrir pela primeira vez (o formulário do tipo de tarefa também a usa).
registrarLeiturasOffline([
  '/tipos-atividade',
]);
