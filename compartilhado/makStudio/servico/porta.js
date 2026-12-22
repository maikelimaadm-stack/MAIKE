/**
 * MAK Studio — a porta única entre o Studio e o sistema em que ele roda.
 *
 * O serviço (definições e registros) é código puro: não conhece banco, sessão, rota nem tela. Tudo que é do sistema
 * chega por aqui. No MAIKE a porta é ligada ao que já existe (sessão, permissões, recibo de operação, auditoria,
 * numeração, cadastros); em outro sistema, escreve-se outra porta e o Studio não muda.
 *
 * @typedef {{ id: string, rotulo: string }} Pessoa
 * @typedef {{
 *   clienteId: string, usuario: Pessoa,
 *   construtor: readonly string[],
 *   podeNaEmpresa: (empresaId: string) => boolean,
 *   acoesDoModulo: (definicaoId: string) => readonly string[],
 *   gruposDoModulo: (definicaoId: string) => import('../acesso.js').GruposDaPessoa,
 * }} Acesso  relido do sistema a cada pedido, nunca do corpo
 *
 * @typedef {{
 *   id: string, tipo: string, nome: string, situacao: string, rascunho: any, versao: number,
 *   versao_teste: number|null, versao_real: number|null, acesso: { empresas: string[]|null, testadores: string[] },
 * }} LinhaDaDefinicao  `versao`: sobe a cada gravação do rascunho (trava de edição ao mesmo tempo)
 * @typedef {{ definicao_id: string, numero: number, documento: any, criado_por: string, criado_em: string }} LinhaDaVersao
 * @typedef {{
 *   id: string, empresa_id: string, definicao_id: string, ambiente: 'teste'|'real', numero: number, versao: number,
 *   versao_criacao: number, versao_atual: number, situacao: string, valores: Record<string, any>, titulo: string, busca: string,
 *   indice: Array<Record<string, any>>, revisar: string[], motivo: string|null, criado_por: string, criado_em: string, alterado_por: string, alterado_em: string, excluido_em: string|null,
 * }} LinhaDoRegistro
 * @typedef {{ chave: string, registro_id: string, integracao_id: string, tipo: string, modo: 'simulado', estado: 'simulado'|'desfeito', pedido: any, criado_em: string }} LinhaDoEfeito
 *
 * @typedef {{
 *   lerDefinicao: (id: string) => Promise<LinhaDaDefinicao|null>, listarDefinicoes: () => Promise<LinhaDaDefinicao[]>,
 *   criarDefinicao: (d: LinhaDaDefinicao) => Promise<void>,
 *   alterarDefinicao: (id: string, versaoEsperada: number, dados: Partial<LinhaDaDefinicao>) => Promise<boolean>,
 *   lerVersao: (definicaoId: string, numero: number) => Promise<LinhaDaVersao|null>, listarVersoes: (definicaoId: string) => Promise<LinhaDaVersao[]>, criarVersao: (v: LinhaDaVersao) => Promise<void>,
 *   lerRegistro: (id: string) => Promise<LinhaDoRegistro|null>, criarRegistro: (r: LinhaDoRegistro) => Promise<void>,
 *   alterarRegistro: (id: string, versaoEsperada: number, dados: Partial<LinhaDoRegistro>) => Promise<boolean>,
 *   listarRegistros: (f: { definicao_id: string, ambiente: string, empresa_id: string, busca?: string, filtros?: any[], ordem?: any, limite: number, cursor?: string|null }) => Promise<{ registros: LinhaDoRegistro[], proximo: string|null }>,
 *   proximoNumero: (chave: string) => Promise<number>,
 *   efeitosDoRegistro: (id: string) => Promise<LinhaDoEfeito[]>, criarEfeito: (e: LinhaDoEfeito) => Promise<void>, desfazerEfeito: (chave: string) => Promise<void>,
 *   lerArquivo: (id: string) => Promise<{ id: string, registro_id: string, campo_id: string, mime: string, tamanho: number, conteudo: string }|null>, criarArquivo: (f: any) => Promise<void>,
 *   umaVezSo: (operationId: string, conteudo: any, fazer: () => Promise<any>) => Promise<{ repetido: boolean, resposta: any }>,
 *   anotar: (evento: { acao: string, entidade: string, id: string, antes?: any, depois?: any }) => Promise<void>,
 * }} Armazem  sempre preso a UM cliente e dentro de UMA transação
 *
 * @typedef {{
 *   catalogo: import('../catalogo.js').CatalogoDoHospedeiro,
 *   ciclo?: ReturnType<typeof import('../definicoes.js').criarCicloDeDefinicoes>,
 *   agora: () => string, hoje: (empresaId: string, instante: string) => string, novoId: () => string,
 *   transacao: <T>(clienteId: string, fazer: (a: Armazem) => Promise<T>) => Promise<T>,
 *   lerCadastro: (acesso: Acesso, alvo: string, id: string, empresaId: string, o: { so_nome: boolean }) => Promise<{ id: string, rotulo: string, dados: Record<string, any>, listas?: Record<string, string[]> }|null>,
 * }} PortaDoSistema  `lerCadastro` respeita a permissão da tela de origem; com `so_nome`, basta existir, e só volta o nome
 */

/** Recusa do Studio: o sistema a traduz para o erro HTTP dele. */
export class RecusaDoStudio extends Error {
  /** @param {string} codigo @param {string} mensagem @param {Record<string, any>} [detalhes] @param {'invalido'|'proibido'|'nao_encontrado'|'conflito'} [especie] */
  constructor(codigo, mensagem, detalhes = {}, especie = 'invalido') {
    super(mensagem);
    this.name = 'RecusaDoStudio';
    this.codigo = codigo;
    this.detalhes = detalhes;
    this.especie = especie;
  }
}
/** @returns {never} */
export const negarAcao = () => { throw new RecusaDoStudio('sem_permissao', 'você não tem permissão para esta ação', {}, 'proibido'); };
/** @param {string} oque @returns {never} */
export const naoAchei = (oque) => { throw new RecusaDoStudio('nao_encontrado', `${oque} não existe`, {}, 'nao_encontrado'); };
