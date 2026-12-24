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
 *   acoesDoCadastro: (alvo: string) => readonly string[], fazendaPadrao: () => string,
 *   gruposDoModulo: (definicaoId: string) => import('../acesso.js').GruposDaPessoa,
 *   hoje: (empresaId: string, instante: string) => string, fuso?: (empresaId: string) => string|null,
 * }} Acesso  `acoesDoCadastro`: o que a pessoa pode num cadastro do sistema (visualizar, novo, editar); `fazendaPadrao`: a primeira, para o que é de todas; relido do sistema DENTRO da transação de cada pedido, nunca do corpo
 *
 * @typedef {{
 *   id: string, tipo: string, nome: string, situacao: string, rascunho: any, versao: number,
 *   versao_teste: number|null, versao_real: number|null, acesso: { empresas: string[]|null, testadores: string[] },
 * }} LinhaDaDefinicao  `versao`: sobe a cada gravação (trava de edição ao mesmo tempo)
 * @typedef {Omit<LinhaDaDefinicao, 'rascunho'>} ResumoDaDefinicao
 * @typedef {{ definicao_id: string, numero: number, documento: any, criado_por: string, criado_em: string }} LinhaDaVersao
 * @typedef {Omit<LinhaDaVersao, 'documento'>} ResumoDaVersao
 * @typedef {{
 *   id: string, empresa_id: string, definicao_id: string, ambiente: 'teste'|'real', numero: number, versao: number,
 *   versao_criacao: number, versao_atual: number, versao_indice: number, situacao: string, valores: Record<string, any>, titulo: string, busca: string,
 *   indice: Array<Record<string, any>>, revisar: string[], motivo: string|null, criado_por: string, criado_em: string, alterado_por: string, alterado_em: string, excluido_em: string|null,
 * }} LinhaDoRegistro
 * @typedef {{ definicao_id: string, ambiente: string, empresa_id: string }} Escopo
 * @typedef {Escopo & { nenhum: boolean, mexido_desde: string|null, pendentes: string[], criado_por: string|null, maximo: number }} Recorte  o que o aparelho guarda: o mexido desde a data, mais o pendente de qualquer data, até `maximo`
 * @typedef {{ id: string, rotulo: string, ativo?: boolean, dados: Record<string, any>, listas?: Record<string, string[]> }} ItemDeCadastro
 * @typedef {{ chave: string, registro_id: string, integracao_id: string, tipo: string, modo: 'simulado'|'proposta', estado: 'simulado'|'proposto'|'lancado'|'recusado'|'vencido'|'desfeito'|'desligado', rascunho?: boolean, destino?: { id: string, numero: string|null }, pedido: any, criado_em: string }} LinhaDoEfeito  `rascunho`: lançado, e ainda falta alguém confirmar no destino; `destino`: qual lançamento é, lá
 * @typedef {{ id: string, empresa_id: string, registro_id: string, autor_id: string, texto: string, marcados: string[], criado_em: string, apagado_em: string|null }} LinhaDoComentario
 * @typedef {{ id: string, definicao_id: string, empresa_id: string, ambiente: string, dono_id: string, de_todos: boolean, nome: string, dados: any, versao: number }} LinhaDaVisao
 *
 * @typedef {{
 *   lerDefinicao: (id: string) => Promise<LinhaDaDefinicao|null>, listarDefinicoes: () => Promise<ResumoDaDefinicao[]>,
 *   detalhesDaLista: () => Promise<Array<{ id: string, rascunho: any, alterado_em: string, registros: Array<{ empresa_id: string, quantos: number }> }>>,
 *   criarDefinicao: (d: LinhaDaDefinicao, autor: string) => Promise<void>, idDaChave: (chave: string) => string,
 *   alterarDefinicao: (id: string, versaoEsperada: number, dados: Partial<LinhaDaDefinicao>, autor: string) => Promise<boolean>,
 *   lerVersoes: (quais: Array<{ definicao_id: string, numero: number }>) => Promise<LinhaDaVersao[]>, ultimaVersao: (definicaoId: string) => Promise<LinhaDaVersao|null>,
 *   listarVersoes: (definicaoId: string) => Promise<ResumoDaVersao[]>, criarVersao: (v: LinhaDaVersao) => Promise<void>,
 *   pessoasQueExistem: (ids: string[]) => Promise<string[]>,
 *   lerRegistro: (id: string) => Promise<LinhaDoRegistro|null>, lerRegistros: (ids: string[]) => Promise<LinhaDoRegistro[]>, criarRegistro: (r: LinhaDoRegistro) => Promise<void>,
 *   alterarRegistro: (id: string, versaoEsperada: number, dados: Partial<LinhaDoRegistro>) => Promise<boolean>,
 *   listarRegistros: (f: Escopo & { sem_busca_em?: number[], consulta: import('../consulta.js').Consulta, limite: number, cursor: string|null }) => Promise<{ registros: LinhaDoRegistro[], proximo: string|null }>,
 *   somarRegistros: (f: Escopo & { sem_busca_em?: number[], consulta: import('../consulta.js').Consulta }) => Promise<{ quantidade: number, totais: Record<string, string> }>,
 *   mudancasDosRegistros: (f: Recorte & { desde: string|null, cursor: string|null, limite: number }) => Promise<{ registros: LinhaDoRegistro[], excluidos: string[], proximo: string|null }>,
 *   registrosNoRecorte: (f: Recorte & { ids: string[] }) => Promise<string[]>,
 *   versoesDoIndice: (definicaoId: string, ambiente: string) => Promise<number[]>,
 *   registrosPorVersao: (definicaoId: string, ambiente: string, versoes: number[], limite: number) => Promise<{ registros: LinhaDoRegistro[], quantos: number }>,
 *   guardarIndice: (id: string, versao: number, dados: Pick<LinhaDoRegistro, 'titulo'|'busca'|'indice'|'versao_indice'>) => Promise<void>,
 *   proximoNumero: (chave: string) => Promise<number>,
 *   efeitosDoRegistro: (id: string) => Promise<LinhaDoEfeito[]>, criarEfeito: (e: LinhaDoEfeito) => Promise<void>, desfazerEfeito: (chave: string) => Promise<void>,
 *   donoDoArquivo: (id: string) => Promise<string|null>, lerArquivo: (id: string) => Promise<{ id: string, registro_id: string, campo_id: string, mime: string, tamanho: number, conteudo: string }|null>, criarArquivo: (f: any) => Promise<void>,
 *   lerCadastro: (alvo: string, id: string, empresaId: string, o: { so_nome: boolean }) => Promise<ItemDeCadastro|null>,
 *   listarCadastro: (alvo: string, empresaId: string, o: { so_nome: boolean, busca?: string, limite: number }) => Promise<{ itens: ItemDeCadastro[], completo: boolean }>,
 *   umaVezSo: (tipo: string, operationId: string, conteudo: any, fazer: () => Promise<any>) => Promise<{ repetido: boolean, resposta: any }>,
 *   anotar: (evento: { acao: string, entidade: string, id: string, antes?: any, depois?: any }) => Promise<void>,
 *   trilhaDoRegistro: (id: string, o: { entidade: string, cursor: string|null, limite: number }) => Promise<{ linhas: Array<{ id: string, acao: string, quem: string|null, em: string, antes: any, depois: any }>, proximo: string|null }>,
 *   acessosDaConta: () => Promise<Acesso[]>, nomesDasPessoas: (ids: string[]) => Promise<Record<string, string>>,
 *   temComentarios: () => Promise<boolean>, comentariosDoRegistro: (registroId: string, o: { cursor: string|null, limite: number }) => Promise<{ linhas: LinhaDoComentario[], proximo: string|null }>,
 *   lerComentario: (id: string) => Promise<LinhaDoComentario|null>, criarComentario: (c: LinhaDoComentario) => Promise<void>, apagarComentario: (id: string, em: string) => Promise<void>,
 *   avisarMarcados?: (o: { comentario_id: string, pessoas: string[], titulo: string, texto: string, registro: LinhaDoRegistro }) => Promise<void>,
 *   temVisoes: () => Promise<boolean>, visoesDoModulo: (f: Escopo & { pessoa: string }) => Promise<LinhaDaVisao[]>,
 *   lerVisao: (id: string) => Promise<LinhaDaVisao|null>, criarVisao: (v: LinhaDaVisao) => Promise<void>,
 *   alterarVisao: (id: string, versaoEsperada: number, dados: Partial<LinhaDaVisao>) => Promise<boolean>, apagarVisao: (id: string) => Promise<void>,
 *   contexto?: () => Promise<Record<string, any>>,
 *   proporEfeito?: (e: { chave: string, tipo: string, pedido: any, unidades: Record<string, string>, campos: string[], registro: LinhaDoRegistro, modulo: { id: string, nome: string, documento: any }, hoje: string }) => Promise<void>,
 *   desfazerProposta?: (e: LinhaDoEfeito) => Promise<{ impede: string|null }>,
 * }} Armazem  sempre preso a UM cliente e dentro de UMA transação. `lerCadastro` respeita a permissão da tela de origem; com `so_nome`, basta existir, e só volta o nome. `acessosDaConta`: o acesso de cada pessoa que ainda usa a conta. `temComentarios` e `temVisoes`: a tabela já existe neste banco? Sem ela, nada mais é chamado. `visoesDoModulo`: as da pessoa e as de todos. `contexto`: o que a conferência de outros tipos precisa saber desta pessoa
 *
 * @typedef {{
 *   catalogo: import('../catalogo.js').CatalogoDoHospedeiro,
 *   ciclo?: ReturnType<typeof import('../definicoes.js').criarCicloDeDefinicoes>,
 *   agora: () => string, novoId: () => string,
 *   efeitoLigado?: (tipo: string) => boolean,
 *   transacao: <T>(quem: any, fazer: (a: Armazem, acesso: Acesso) => Promise<T>) => Promise<T>,
 * }} PortaDoSistema  `quem`: o que o sistema usa para saber quem pede (no MAIKE, a sessão); o serviço só repassa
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
