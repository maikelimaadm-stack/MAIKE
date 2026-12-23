/**
 * MAK Studio — os comentários e as visões guardadas no banco (D-PROD-817). Toda leitura e toda gravação levam o `cliente_id` da
 * sessão. As tabelas chegaram depois das outras: quem chama pergunta antes se elas já existem.
 */
import { guardarPosicao, instante, lerPosicao } from './armazemDosRegistros.js';

/** @param {any} l */
const comentario = ({ id, empresa_id, registro_id, autor_id, texto, marcados, criado_em, apagado_em }) => ({ id, empresa_id, registro_id, autor_id, texto, marcados: marcados ?? [], criado_em: criado_em.toISOString(), apagado_em: apagado_em?.toISOString() ?? null });
const DA_VISAO = Object.freeze({ id: true, definicao_id: true, empresa_id: true, ambiente: true, dono_id: true, de_todos: true, nome: true, dados: true, versao: true });

/** @param {any} tx @param {string} cliente_id @param {(tabela: 'RegistroStudioComentario'|'VisaoStudio') => Promise<boolean>} tem */
export const criarArmazemDosComentarios = (tx, cliente_id, tem) => ({
  /** Também de quem já saiu da conta: o que escreveu continua com o nome. @param {string[]} ids @returns {Promise<Record<string, string>>} */
  nomesDasPessoas: async (ids) => Object.fromEntries((await tx.usuario.findMany({ where: { cliente_id, id: { in: ids } }, select: { id: true, nome: true } })).map((/** @type {any} */ u) => [u.id, u.nome])),

  temComentarios: () => tem('RegistroStudioComentario'),
  comentariosDoRegistro: async (/** @type {string} */ registro_id, /** @type {{ cursor: string|null, limite: number }} */ { cursor, limite }) => {
    const aqui = lerPosicao(cursor);
    const antes = aqui && { criado_em: instante(aqui[0]), id: String(aqui[1]) };
    const achados = await tx.registroStudioComentario.findMany({
      where: { cliente_id, registro_id, ...(antes ? { OR: [{ criado_em: { lt: antes.criado_em } }, { criado_em: antes.criado_em, id: { lt: antes.id } }] } : {}) }, orderBy: [{ criado_em: 'desc' }, { id: 'desc' }], take: limite + 1,
    });
    const linhas = achados.slice(0, limite).map(comentario);
    const ultima = linhas[linhas.length - 1];
    return { linhas, proximo: achados.length > limite ? guardarPosicao([ultima.criado_em, ultima.id]) : null };
  },
  lerComentario: async (/** @type {string} */ id) => { const l = await tx.registroStudioComentario.findFirst({ where: { cliente_id, id } }); return l && comentario(l); },
  criarComentario: async (/** @type {any} */ c) => { await tx.registroStudioComentario.create({ data: { ...c, cliente_id, criado_em: new Date(c.criado_em) } }); },
  apagarComentario: async (/** @type {string} */ id, /** @type {string} */ em) => { await tx.registroStudioComentario.updateMany({ where: { cliente_id, id }, data: { apagado_em: new Date(em), texto: '', marcados: [] } }); },

  temVisoes: () => tem('VisaoStudio'),
  visoesDoModulo: (/** @type {{ definicao_id: string, empresa_id: string, ambiente: string, pessoa: string }} */ { definicao_id, empresa_id, ambiente, pessoa }) => tx.visaoStudio.findMany({ where: { cliente_id, definicao_id, empresa_id, ambiente, OR: [{ de_todos: true }, { dono_id: pessoa }] }, select: DA_VISAO }),
  lerVisao: (/** @type {string} */ id) => tx.visaoStudio.findFirst({ where: { cliente_id, id }, select: DA_VISAO }),
  criarVisao: async (/** @type {any} */ v) => { await tx.visaoStudio.create({ data: { ...v, cliente_id } }); },
  alterarVisao: async (/** @type {string} */ id, /** @type {number} */ esperada, /** @type {any} */ dados) => (await tx.visaoStudio.updateMany({ where: { cliente_id, id, versao: esperada }, data: dados })).count === 1,
  apagarVisao: async (/** @type {string} */ id) => { await tx.visaoStudio.deleteMany({ where: { cliente_id, id } }); },
});
