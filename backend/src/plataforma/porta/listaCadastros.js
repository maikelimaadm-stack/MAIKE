/**
 * Os itens ativos de um cadastro do MAIKE que a pessoa pode escolher num formulário criado, com o mesmo contrato e a
 * mesma permissão de `lerCadastro`. Sem permissão na tela de origem, a lista vem vazia, a não ser com `so_nome`.
 */
import { CADASTROS } from './leituraCadastros.js';

/**
 * @param {any} db @param {{ clienteId: string, permite: (e: [string, string]) => boolean }} pessoa
 * @param {string} codigo @param {string} empresaId @param {{ so_nome?: boolean, busca?: string, limite: number }} o
 * @returns {Promise<{ itens: Array<{ id: string, rotulo: string, dados: Record<string, any>, listas: Record<string, string[]> }>, completo: boolean }>}
 */
export const listarCadastro = async (db, pessoa, codigo, empresaId, { so_nome = false, busca = '', limite }) => {
  const c = Object.hasOwn(CADASTROS, codigo) ? CADASTROS[codigo] : null;
  const ve = c && pessoa.permite([c.tela, 'visualizar']);
  if (!c || (!ve && !so_nome)) return { itens: [], completo: true };
  // A primeira coluna declarada é a do nome.
  const [nome] = Object.keys(c.campos);
  const linhas = await db[c.modelo].findMany({
    where: {
      cliente_id: pessoa.clienteId, ...(c.empresa ? { empresa_id: empresaId } : {}), ...(c.campos.ativo ? { ativo: true } : {}), ...(c.filtro ?? {}),
      ...(busca.trim() ? { [nome]: { contains: busca.trim(), mode: 'insensitive' } } : {}),
    },
    select: { id: true, ...c.campos }, orderBy: [{ [nome]: 'asc' }, { id: 'asc' }], take: limite + 1,
  });
  return {
    itens: linhas.slice(0, limite).map((/** @type {any} */ l) => ({ id: l.id, rotulo: c.rotulo(l), dados: ve && !so_nome && c.dados ? c.dados(l) : {}, listas: ve && !so_nome && c.listas ? c.listas(l) : {} })),
    completo: linhas.length <= limite,
  };
};
