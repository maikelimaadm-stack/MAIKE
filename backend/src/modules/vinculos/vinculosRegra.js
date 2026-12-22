/**
 * D-PROD-770 — a conferência dos vínculos, a mesma para recusar a exclusão e para listar.
 *
 * Este arquivo não importa nenhum módulo do negócio: quem exclui chama `vinculosQuePrendem` DENTRO da própria transação,
 * depois de travar o cadastro, e decide o erro que devolve.
 */

import { DOCUMENTOS } from './vinculosDocumentos.js';
import { TIPOS_COM_VINCULOS } from './vinculosTipos.js';

/** @typedef {import('./vinculosTipos.js').Fonte} Fonte */

/** O filtro completo da fonte (sempre dentro do cliente), ou null quando ela não se aplica. @param {string} clienteId @param {Fonte} fonte @param {any} registro */
export const filtroDaFonte = (clienteId, fonte, registro) => {
  const onde = fonte.onde(registro);
  return onde ? { AND: [{ cliente_id: clienteId }, onde] } : null;
};

/**
 * Quantos registros há em cada fonte, na ordem da regra; só as que têm algum.
 * @param {any} tx @param {string} clienteId @param {string} entidade @param {any} registro  a linha do cadastro, com id e colunas
 * @param {(f: Fonte) => boolean} [quais]
 * @returns {Promise<Array<{ fonte: Fonte, total: number }>>}
 */
export const contarFontes = async (tx, clienteId, entidade, registro, quais = () => true) => {
  const achadas = [];
  for (const fonte of TIPOS_COM_VINCULOS[entidade].fontes.filter(quais)) {
    const where = filtroDaFonte(clienteId, fonte, registro);
    const total = where ? await tx[DOCUMENTOS[fonte.doc].modelo].count({ where }) : 0;
    if (total > 0) achadas.push({ fonte, total });
  }
  return achadas;
};

/** A janela mostra que esta fonte impede a exclusão? @param {Fonte} f */
export const prende = (f) => f.prende !== false;

/**
 * O que impede ESTE cadastro de ser excluído pelo servidor. Vazio = pode excluir.
 * @param {any} tx @param {string} clienteId @param {string} entidade @param {any} registro
 * @returns {Promise<Array<{ chave: string, quantidade: number }>>}
 */
export const vinculosQuePrendem = async (tx, clienteId, entidade, registro) =>
  (await contarFontes(tx, clienteId, entidade, registro, (f) => prende(f) && !f.soNaTela)).map(({ fonte, total }) => ({ chave: fonte.chave, quantidade: total }));
