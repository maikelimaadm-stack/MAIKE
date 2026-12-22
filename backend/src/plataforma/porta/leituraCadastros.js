/**
 * Ler UM cadastro do MAIKE citado por um registro: existe neste cliente e nesta fazenda, a pessoa pode ver, e o que se
 * copia dele é o valor de hoje. Os códigos são os do catálogo do sistema; os que ainda não estão lá entram com o mesmo
 * código daqui. Documento, telefone e e-mail não saem por esta leitura.
 *
 *  - `tela`: sem permissão de ver essa tela, o cadastro não existe para a pessoa (`null`), a não ser com `so_nome`;
 *  - `empresa`: o cadastro é de uma fazenda, e só vale na dela;
 *  - `dados`: o que se pode copiar; `listas`: ids que dependem do escolhido (os combustíveis da máquina). Lista é só para
 *    conferir no servidor e volta também com `so_nome`; `dados`, não.
 */
const texto = (/** @type {any} */ v) => (v === null || v === undefined ? null : String(v));
const nome = (/** @type {any} */ l) => l.nome;

/** @typedef {{ modelo: string, tela: string, empresa: boolean, campos: Record<string, any>, rotulo: (l: any) => string, dados?: (l: any) => Record<string, any>, listas?: (l: any) => Record<string, string[]>, filtro?: Record<string, any> }} CadastroDaPorta */
/** @type {Readonly<Record<string, CadastroDaPorta>>} */
export const CADASTROS = Object.freeze({
  empresa: { modelo: 'empresa', tela: 'EMPRESA', empresa: false, campos: { apelido: true }, rotulo: (l) => l.apelido },
  setor: { modelo: 'setor', tela: 'SETORES', empresa: true, campos: { nome: true, ativo: true }, rotulo: nome },
  parceiro: { modelo: 'fornecedor', tela: 'PARCEIROS', empresa: true, campos: { nome: true, ativo: true }, rotulo: nome },
  produto: {
    modelo: 'produto', tela: 'PRODUTOS', empresa: true, campos: { nome_produto: true, ativo: true, unidade_principal_estoque: true },
    rotulo: (l) => l.nome_produto, dados: (l) => ({ unidade: l.unidade_principal_estoque }),
  },
  local_estoque: { modelo: 'localEstoque', tela: 'LOCAIS', empresa: false, campos: { nome: true, ativo: true }, rotulo: nome },
  bem_patrimonial: {
    modelo: 'bemPatrimonial', tela: 'PATRIMONIO_BENS', empresa: true,
    campos: {
      nome: true, ativo: true, placa: true, codigo_frota: true, medidor_leitura_atual: true,
      tanques: { where: { ativo: true }, select: { produtos: { where: { ativo: true }, select: { produto_id: true } } } },
    },
    rotulo: nome,
    dados: (l) => ({ placa: l.placa, codigo_frota: l.codigo_frota, medidor: texto(l.medidor_leitura_atual) }),
    listas: (l) => ({ combustiveis: [...new Set(l.tanques.flatMap((/** @type {any} */ t) => t.produtos.map((/** @type {any} */ p) => p.produto_id)))].sort() }),
  },
  area: { modelo: 'areaPastagem', tela: 'MAPA_GERAL', empresa: true, campos: { nome: true, ativo: true, tamanho_hectares: true }, rotulo: nome, dados: (l) => ({ hectares: texto(l.tamanho_hectares) }) },
  ponto_mapa: { modelo: 'pontoReferencia', tela: 'MAPA_GERAL', empresa: true, campos: { nome: true, ativo: true }, rotulo: nome },
  centro_custo: { modelo: 'centroCusto', tela: 'CENTROS_CUSTO', empresa: true, campos: { nome: true, ativo: true }, rotulo: nome },
  centro_resultado: { modelo: 'centroResultado', tela: 'CENTROS_RESULTADO', empresa: true, campos: { nome: true, ativo: true }, rotulo: nome },
  categoria_financeira: { modelo: 'naturezaFinanceira', tela: 'NATUREZAS_FINANCEIRAS', empresa: true, campos: { nome: true, ativo: true }, rotulo: nome },
  usuario: { modelo: 'usuario', tela: 'EMPRESA', empresa: false, campos: { nome: true, ativo: true }, rotulo: nome, filtro: { excluido_em: null } },
});

/**
 * @param {any} db @param {{ clienteId: string, permite: (e: [string, string]) => boolean }} pessoa
 * @param {string} codigo @param {string} id @param {string} empresaId @param {{ so_nome?: boolean }} [o]
 * @returns {Promise<{ id: string, rotulo: string, ativo: boolean, dados: Record<string, any>, listas: Record<string, string[]> }|null>}
 */
export const lerCadastro = async (db, pessoa, codigo, id, empresaId, { so_nome = false } = {}) => {
  const c = Object.hasOwn(CADASTROS, codigo) ? CADASTROS[codigo] : null;
  if (!c || typeof id !== 'string' || !id || typeof empresaId !== 'string' || !empresaId) return null;
  const ve = pessoa.permite([c.tela, 'visualizar']);
  if (!ve && !so_nome) return null;
  const l = await db[c.modelo].findFirst({
    where: { cliente_id: pessoa.clienteId, id, ...(c.empresa ? { empresa_id: empresaId } : {}), ...(c.filtro ?? {}) },
    select: { id: true, ...c.campos },
  });
  if (!l) return null;
  return { id: l.id, rotulo: c.rotulo(l), ativo: l.ativo !== false, dados: !so_nome && c.dados ? c.dados(l) : {}, listas: c.listas ? c.listas(l) : {} };
};
