/**
 * A fazenda dos documentos JSON (D-PROD-702).
 *
 * `montarDocumento` só exige que `empresa_id` venha preenchido; o banco não tem FK dessas tabelas para `Empresa`. Aqui
 * ela é conferida contra as fazendas do cliente: a inexistente ou de outro cliente é recusada com 404
 * `EMPRESA_NOT_FOUND`, recusa definitiva para a fila do aparelho (o item para em "precisa de atenção", com o motivo).
 */

import { exigirEmpresaDoCadastro, exigirEmpresaSeMudou } from '../../modules/gestao/gestaoComum.js';

/**
 * Criação: cada fazenda citada é lida uma vez só, também num pedido com muitos registros.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 * @param {Array<{empresa_id?: unknown}>} documentos já montados
 */
export const exigirEmpresaDosDocumentos = async (tx, clienteId, documentos) => {
  for (const empresaId of new Set(documentos.map((d) => d.empresa_id))) await exigirEmpresaDoCadastro(tx, clienteId, empresaId);
};

/**
 * Edição: só quando a fazenda muda.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx
 * @param {string} clienteId
 * @param {{empresa_id?: unknown}} documento já montado
 * @param {{empresa_id?: unknown}} existente
 */
export const exigirEmpresaDoDocumentoEditado = (tx, clienteId, documento, existente) =>
  exigirEmpresaSeMudou(tx, clienteId, documento.empresa_id, existente.empresa_id);
