/**
 * D-PROD-756 — a conta foi excluída: o número ligado, as mensagens e o que esperava confirmação saem do banco, e os
 * documentos da conversa vencem já (a próxima passada tira os arquivos). Dentro da transação de quem anonimiza.
 * @param {import('@prisma/client').Prisma.TransactionClient} tx @param {string} clienteId @param {readonly string[]} ids
 */
export const esquecerPessoaNosCanais = async (tx, clienteId, ids) => {
  if (!ids.length) return;
  // Banco ainda sem as tabelas: não há o que esquecer, e a exclusão da conta não pode parar por isso.
  const [tem] = /** @type {Array<{ canais: boolean, documentos: boolean }>} */ (await tx.$queryRaw`SELECT to_regclass('public."VinculoCanal"') IS NOT NULL AS canais, to_regclass('public."DocumentoAssistente"') IS NOT NULL AS documentos`);
  const dela = { cliente_id: clienteId, usuario_id: { in: [...ids] } };
  if (tem?.documentos) await tx.documentoAssistente.updateMany({ where: dela, data: { expira_em: new Date() } });
  if (!tem?.canais) return;
  const vinculos = (await tx.vinculoCanal.findMany({ where: dela, select: { id: true } })).map((v) => v.id);
  const deles = { cliente_id: clienteId, vinculo_id: { in: vinculos } };
  await tx.mensagemCanal.deleteMany({ where: deles });
  await tx.envioCanal.deleteMany({ where: deles });
  await tx.propostaCanal.deleteMany({ where: dela });
  await tx.codigoCanal.deleteMany({ where: dela });
  await tx.vinculoCanal.deleteMany({ where: dela });
};
