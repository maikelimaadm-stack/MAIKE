/** Importar produtos: a operação é a do cadastro de produto, com as regras dela. */
import { listaDeNomes } from '../../../../../compartilhado/plataforma/importador/index.js';
import { CARENCIA_MAXIMA_DIAS, UNIDADES_ESTOQUE, UNIDADE_ESTOQUE_MAX } from '../../../modules/produtos/produtoService.js';
import { TETO_DE_CADASTROS, comoNaTela, mesmo, mudarPelaTela, nomeParecido, osQueExistem, porChave } from './comum.js';
import { desfazerPelaTela } from './desfazer.js';

/** As opções da tela do produto (a rota aceita qualquer texto; a importação só estas, para não criar outra grafia). */
const TIPOS_DE_USO = ['Administrativo', 'Infraestrutura', 'Investimento', 'Lavoura', 'Manutenção', 'Máquinas', 'Nutrição Animal', 'Operacional', 'Outros', 'Produção Animal'];
export const COMO_SE_ESCREVE = Object.freeze({ KG: ['quilo', 'quilos', 'quilograma', 'quilogramas', 'kilo', 'kilos', 'kgs'], L: ['litro', 'litros', 'lt', 'lts'] });

/** @param {any} p */
const chaves = (p) => [...mesmo('nome', 'mesmo nome', p.nome_produto?.trim().toUpperCase()), ...mesmo('barras', 'mesmo código de barras', p.codigo_barras?.trim()), ...nomeParecido(p.nome_produto)];

/** Os textos e os números como o cadastro os recebe da tela. @param {Record<string, any>} v */
const corpoDoProduto = ({ estoque_minimo: minimo, carencia_dias: carencia, ...resto }) => ({ ...comoNaTela(resto, ['descricao', 'observacoes']), ...(minimo === undefined ? {} : { estoque_minimo: Number(minimo) }), ...(carencia === undefined ? {} : { carencia_dias: Number(carencia) }) });

export const DESTINO_PRODUTOS = Object.freeze({
  id: 'produtos',
  nome: 'Produtos',
  operacao: 'cadastros.produto.criar',
  cadastro: 'produto',
  campos: [
    { id: 'nome_produto', nome: 'Nome do produto', tipo: 'texto', obrigatorio: true, maximo_de_letras: 255, sinonimos: ['Produto', 'Nome', 'Item', 'Material', 'Mercadoria', 'Insumo', 'Artigo', 'Descrição do produto', 'Descrição do item', 'Descrição do material', 'Descrição', 'Product', 'Product name', 'Item name', 'Producto', 'Nombre', 'Nombre del producto'] },
    { id: 'unidade_medida', nome: 'Unidade de medida', tipo: 'opcao', obrigatorio: true, sinonimos: ['Unidade', 'Un', 'Und', 'Unid', 'UM', 'Medida', 'Unidade de estoque', 'Unit', 'Unidad'] },
    { id: 'categoria', nome: 'Categoria', tipo: 'opcao', sinonimos: ['Grupo', 'Grupo de produto', 'Categoria do produto', 'Família', 'Category', 'Categoría'] },
    { id: 'marca', nome: 'Marca', tipo: 'opcao', sinonimos: ['Fabricante', 'Laboratório', 'Brand'] },
    { id: 'codigo_barras', nome: 'Código de barras', tipo: 'codigo', maximo_de_letras: 64, sinonimos: ['EAN', 'GTIN', 'Cód. barras', 'Barras', 'Barcode'] },
    { id: 'tipo_uso', nome: 'Tipo de uso', tipo: 'opcao', sinonimos: ['Uso', 'Finalidade'] },
    { id: 'descricao', nome: 'Descrição', tipo: 'texto', maximo_de_letras: 2000, sinonimos: ['Descrição completa', 'Descrição detalhada', 'Detalhes', 'Complemento', 'Description'] },
    { id: 'estoque_minimo', nome: 'Estoque mínimo', tipo: 'decimal', casas: 4, minimo: '0', maximo: '9999999999', sinonimos: ['Mínimo', 'Qtd mínima', 'Quantidade mínima', 'Minimum stock'] },
    { id: 'carencia_dias', nome: 'Carência (dias)', tipo: 'inteiro', minimo: '0', maximo: String(CARENCIA_MAXIMA_DIAS), sinonimos: ['Carência', 'Dias de carência', 'Período de carência'] },
    { id: 'controla_lote', nome: 'Controla lote', tipo: 'booleano', sinonimos: ['Tem lote', 'Lote'] },
    { id: 'controla_validade', nome: 'Controla validade', tipo: 'booleano', sinonimos: ['Tem validade'] },
    { id: 'observacoes', nome: 'Observações', tipo: 'texto', maximo_de_letras: 2000, sinonimos: ['Observação', 'Obs', 'Notas', 'Anotações', 'Notes'] },
    { id: 'ativo', nome: 'Ativo', tipo: 'booleano', sinonimos: ['Situação', 'Status'] },
  ],
  fora: [
    { sinonimos: ['Código', 'Cód', 'Cod.', 'Código do produto', 'Código interno', 'SKU', 'ID', 'Code'], motivo: 'o código do produto é dado pelo sistema' },
    { sinonimos: ['Preço', 'Preço de custo', 'Preço custo', 'Preço de venda', 'Preço venda', 'Preço unitário', 'Custo', 'Custo unitário', 'Custo médio', 'Valor', 'Valor unitário', 'Price', 'Cost'], motivo: 'o preço vem das entradas de estoque, não do cadastro' },
    { sinonimos: ['Saldo', 'Saldo atual', 'Estoque', 'Estoque atual', 'Quantidade', 'Qtd', 'Qtde', 'Quantity', 'Stock', 'Depósito', 'Local'], motivo: 'o saldo entra pela entrada de estoque, não pelo cadastro' },
  ],
  /** @param {any} db @param {import('./comum.js').Onde} onde */
  listas: async (db, { clienteId, empresaId }) => {
    const [unidades, categorias, marcas] = await Promise.all([
      db.unidadeMedida.findMany({ where: { cliente_id: clienteId, ativo: true }, select: { sigla: true, descricao: true } }),
      db.categoria.findMany({ where: { cliente_id: clienteId, ativo: true }, select: { nome: true } }),
      db.marca.findMany({ where: { cliente_id: clienteId, empresa_id: empresaId, ativo: true }, select: { nome: true } }),
    ]);
    // As que o cadastro do produto aceita: KG, L e as ativas com a sigla no formato dele (o SACO é só do produto antigo).
    const aceitas = unidades.filter((/** @type {any} */ u) => u.sigla.length <= UNIDADE_ESTOQUE_MAX && u.sigla === u.sigla.trim().toUpperCase() && u.sigla !== 'SACO');
    const siglas = new Set(aceitas.map((/** @type {any} */ u) => u.sigla.toLowerCase()));
    return {
      unidade_medida: listaDeNomes([
        ...UNIDADES_ESTOQUE.map((u) => ({ valor: u, nomes: [u, ...COMO_SE_ESCREVE[/** @type {'KG'|'L'} */ (u)].filter((n) => !siglas.has(n))] })),
        ...aceitas.map((/** @type {any} */ u) => ({ valor: u.sigla, nomes: [u.sigla, u.descricao] })),
      ]),
      categoria: listaDeNomes(categorias.map((/** @type {any} */ c) => ({ valor: c.nome, nomes: [c.nome] }))),
      marca: listaDeNomes(marcas.map((/** @type {any} */ m) => ({ valor: m.nome, nomes: [m.nome] }))),
      tipo_uso: listaDeNomes(TIPOS_DE_USO.map((t) => ({ valor: t, nomes: [t] }))),
    };
  },
  /** @param {any} db @param {import('./comum.js').Onde} onde */
  existentes: async (db, { clienteId, empresaId }) => porChave(
    await db.produto.findMany({ where: { cliente_id: clienteId, empresa_id: empresaId }, select: { id: true, nome_produto: true, codigo_barras: true, numero_produto: true }, take: TETO_DE_CADASTROS }),
    chaves, (p) => `nº ${p.numero_produto}`,
  ),
  /** @param {any} db @param {import('./comum.js').Onde} onde @param {string[]} recibos */
  gravados: (db, onde, recibos) => osQueExistem(db.produto, onde, recibos),
  chaves,
  desfazer: desfazerPelaTela({ tabela: 'produto', url: '/produtos', tela: 'PRODUTOS' }),
  mudar: mudarPelaTela({ url: '/produtos', telas: ['PRODUTOS'], tabela: 'produto', nome: 'nome_produto', identifica: ['nome_produto', 'codigo_barras'], montar: (v) => ({ corpo: corpoDoProduto(v) }) }),
  /** @param {Record<string, any>} v */
  montar: (v) => {
    const corpo = corpoDoProduto(v);
    return { corpo, erros: v.controla_validade && !v.controla_lote ? [{ campo: 'controla_validade', mensagem: 'para controlar a validade, o produto precisa controlar lote' }] : [] };
  },
});
