/**
 * D-PROD-703 — as 4 colunas de rastreabilidade da AuditLog, tiradas do contexto e do próprio retrato gravado.
 *
 *  - `empresa_id`: a fazenda do registro auditado, lida do retrato que o serviço montou (a dele mesmo, na `Empresa`); retrato
 *    sem ela, a fazenda que a requisição conferiu no cliente da sessão (`fazendaDaRequisicao.js`). Cadastro do cliente
 *    inteiro (usuário, grupo, tipo) não tem fazenda;
 *  - `origem`: do contexto, que só o servidor marca (`origemDaRequisicao.js`);
 *  - `operacao_id`: o `operation_id` do comando;
 *  - `aparelho_id`: o aparelho que mandou, como no `registro_global`.
 *
 * São rótulos: nenhum deles decide tenant nem permissão, e um valor que falta ou não cabe na coluna vira nulo em vez de
 * derrubar a operação.
 */

import { fazendaDaRequisicao } from '../../shared/request/fazendaDaRequisicao.js';
import { ORIGENS } from '../../shared/request/origemDaRequisicao.js';

/** @type {Set<string>} */
const VALIDAS = new Set(Object.values(ORIGENS));

/** @param {unknown} valor @param {number} maximo */
const rotulo = (valor, maximo) => (typeof valor === 'string' && valor !== '' && valor.length <= maximo ? valor : null);

/** @param {unknown} retrato @param {string} chave @returns {unknown} */
const campo = (retrato, chave) =>
  retrato !== null && typeof retrato === 'object' && !Array.isArray(retrato) ? /** @type {Record<string, unknown>} */ (retrato)[chave] : undefined;

/**
 * @param {{ origem?: unknown, operacaoId?: unknown, aparelhoId?: unknown } | null | undefined} contexto
 * @param {{ entidade: string, entidadeId?: string|null, dadosAnteriores?: unknown, dadosNovos?: unknown }} evento
 */
export const metadadosDaTrilha = (contexto, evento) => {
  const { entidade, entidadeId, dadosAnteriores, dadosNovos } = evento;
  const empresa = entidade === 'Empresa' ? entidadeId : campo(dadosNovos, 'empresa_id') ?? campo(dadosAnteriores, 'empresa_id') ?? fazendaDaRequisicao();
  const origem = rotulo(contexto?.origem, 16);
  return {
    empresa_id: rotulo(empresa, 64),
    origem: origem && VALIDAS.has(origem) ? origem : null,
    operacao_id: rotulo(contexto?.operacaoId, 128) ?? rotulo(campo(dadosNovos, 'operation_id'), 128),
    aparelho_id: rotulo(contexto?.aparelhoId, 64),
  };
};
