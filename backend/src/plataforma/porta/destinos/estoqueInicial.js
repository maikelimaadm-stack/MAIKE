/**
 * Importar o estoque inicial: o que havia em cada depósito quando a fazenda começou a usar o sistema. A operação é a entrada de
 * estoque com o motivo "Saldo de implantação", com as regras dela: uma por produto, e só para produto que nunca se moveu. Por isso
 * as linhas do mesmo produto, uma para cada depósito ou lote, entram juntas na mesma entrada, ou não entra nenhuma.
 */
import { absoluto, arredondar, comparar, dividir, ehZero, escreverDecimal, lerDecimal, multiplicar, subtrair } from '../../../../../compartilhado/plataforma/decimal.js';
import { listaDeNomes } from '../../../../../compartilhado/plataforma/importador/index.js';
import { MAX_ITENS, MOTIVO_IMPLANTACAO, TIPO_CRIAR, efeitoDoItem } from '../../../modules/estoqueEntradas/entradaEstoqueRegras.js';
import { listarMotivos } from '../../../modules/estoqueEntradas/motivoEntradaEstoqueService.js';
import { SELECT_CONVERSOES, listarConversoesPublicas, unidadeEstoqueEfetiva } from '../../../modules/produtos/produtoUnidadesConversao.js';
import { TETO_DE_CADASTROS, comARegraDoCadastro } from './comum.js';
import { desfazerEntrada } from './desfazer.js';
import { COMO_SE_ESCREVE } from './produtos.js';

const OBSERVACAO = 'Estoque inicial, importado de planilha';
const CASAS_DO_CUSTO = 8;
/** Diferença entre o total da planilha e quantidade × custo que ainda é arredondamento. */
const FOLGA = lerDecimal('0.01');

/** O custo de uma unidade: o escrito, ou o total dividido pela quantidade. @param {string} quantidade @param {string|undefined} custo @param {string|undefined} total */
const custoDe = (quantidade, custo, total) => {
  if (custo === undefined) return { custo: escreverDecimal(arredondar(dividir(lerDecimal(total ?? '0'), lerDecimal(quantidade)), CASAS_DO_CUSTO)), avisos: [] };
  const conta = multiplicar(lerDecimal(quantidade), lerDecimal(custo));
  const longe = total !== undefined && comparar(absoluto(subtrair(conta, lerDecimal(total))), multiplicar(absoluto(conta), FOLGA)) > 0;
  return { custo, avisos: longe ? ['o valor total não fecha com a quantidade vezes o custo; vale o custo unitário'] : [] };
};

/** A entrada que cada recibo já lançou: o id está na resposta guardada. @param {any} db @param {import('./comum.js').Onde} onde @param {string[]} recibos @returns {Promise<Map<string, string>>} */
const entradasDosRecibos = async (db, { clienteId }, recibos) => {
  const feitas = await db.operacaoIdempotente.findMany({ where: { cliente_id: clienteId, tipo_operacao: TIPO_CRIAR, operation_key: { in: recibos } }, select: { operation_key: true, response_json: true } });
  return new Map(feitas.flatMap((/** @type {any} */ x) => (x.response_json?.id ? [[x.operation_key, x.response_json.id]] : [])));
};

export const DESTINO_ESTOQUE_INICIAL = Object.freeze({
  id: 'estoque_inicial',
  nome: 'Estoque inicial',
  operacao: 'estoque.entrada.confirmar',
  campos: [
    { id: 'produto', nome: 'Produto', tipo: 'opcao', por_extenso: true, obrigatorio: true, sinonimos: ['Nome do produto', 'Nome', 'Item', 'Material', 'Mercadoria', 'Insumo', 'Descrição do produto', 'Descrição do item', 'Descrição', 'Código de barras', 'EAN', 'Product', 'Item name', 'Producto'] },
    { id: 'deposito', nome: 'Depósito', tipo: 'opcao', por_extenso: true, obrigatorio: true, sinonimos: ['Local', 'Local de estoque', 'Nome do depósito', 'Almoxarifado', 'Armazém', 'Galpão', 'Onde está', 'Warehouse', 'Location', 'Depósito/Local', 'Almacén'] },
    { id: 'quantidade', nome: 'Quantidade', tipo: 'decimal', obrigatorio: true, casas: 4, minimo: '0', maximo: '9999999999', sinonimos: ['Qtd', 'Qtde', 'Quant', 'Saldo', 'Saldo atual', 'Estoque', 'Estoque atual', 'Quantidade em estoque', 'Contagem', 'Quantity', 'Stock', 'Cantidad'] },
    { id: 'unidade', nome: 'Unidade', tipo: 'opcao', sinonimos: ['Un', 'Und', 'Unid', 'UM', 'Unidade de medida', 'Medida', 'Unit', 'Unidad'] },
    { id: 'custo_unitario', nome: 'Custo unitário', tipo: 'dinheiro', casas: CASAS_DO_CUSTO, minimo: '0', maximo: '9999999999', sinonimos: ['Custo', 'Custo médio', 'Preço', 'Preço unitário', 'Preço de custo', 'Valor unitário', 'Vlr unit', 'Unit cost', 'Cost', 'Costo'] },
    { id: 'valor_total', nome: 'Valor total', tipo: 'dinheiro', casas: 4, minimo: '0', maximo: '9999999999', sinonimos: ['Total', 'Valor', 'Custo total', 'Valor em estoque', 'Valor do estoque', 'Total cost'] },
    { id: 'lote_fabricante', nome: 'Lote', tipo: 'codigo', maximo_de_letras: 64, sinonimos: ['Lote do fabricante', 'Número do lote', 'Nº do lote', 'Batch', 'Lot'] },
    { id: 'data_validade', nome: 'Validade', tipo: 'data', sinonimos: ['Data de validade', 'Vencimento', 'Vence em', 'Expiry', 'Expiration date'] },
    { id: 'data', nome: 'Data', tipo: 'data', ate_hoje: true, sinonimos: ['Data do saldo', 'Data da contagem', 'Data de entrada', 'Data do inventário', 'Date', 'Fecha'] },
  ],
  um_destes: [{ campos: ['custo_unitario', 'valor_total'], mensagem: 'falta dizer qual coluna é o "Custo unitário" ou o "Valor total"' }],
  fora: [
    { sinonimos: ['Código', 'Cód', 'Cod.', 'Código do produto', 'Código interno', 'SKU', 'ID', 'Nº', 'Número'], motivo: 'o produto é achado pelo nome ou pelo código de barras' },
    { sinonimos: ['Categoria', 'Grupo', 'Marca', 'Fabricante', 'Estoque mínimo', 'Mínimo'], motivo: 'é do cadastro do produto; importe em "Produtos"' },
    { sinonimos: ['Fornecedor', 'Nota', 'Nota fiscal', 'NF', 'Documento'], motivo: 'o estoque inicial não tem compra; use a entrada de estoque' },
  ],
  depois: 'o que entrou é o ponto de partida: as próximas compras e saídas contam a partir dele',
  /** @param {any} contexto */
  preparar: async (contexto) => { await listarMotivos(contexto); },
  /** @param {any} db @param {import('./comum.js').Onde} onde */
  listas: async (db, { clienteId, empresaId }) => {
    const [produtos, depositos, unidades, motivo] = await Promise.all([
      db.produto.findMany({ where: { cliente_id: clienteId, empresa_id: empresaId, ativo: true }, select: { id: true, nome_produto: true, codigo_barras: true, numero_produto: true, unidade_principal_estoque: true, controla_lote: true, controla_validade: true, unidadesConversao: SELECT_CONVERSOES }, take: TETO_DE_CADASTROS }),
      db.localEstoque.findMany({ where: { cliente_id: clienteId, ativo: true }, select: { id: true, nome: true }, take: TETO_DE_CADASTROS }),
      db.unidadeMedida.findMany({ where: { cliente_id: clienteId, ativo: true }, select: { sigla: true, descricao: true } }),
      db.motivoEntradaEstoque.findFirst({ where: { cliente_id: clienteId, natureza: MOTIVO_IMPLANTACAO, ativo: true }, select: { id: true } }),
    ]);
    const siglas = new Map(unidades.map((/** @type {any} */ u) => [u.sigla.trim().toUpperCase(), u.descricao]));
    for (const u of ['KG', 'L']) if (!siglas.has(u)) siglas.set(u, u === 'KG' ? 'Quilo' : 'Litro');
    const quais = produtos.map((/** @type {any} */ p) => ({ ...p, unidade: unidadeEstoqueEfetiva(p), conversoes: listarConversoesPublicas(p).filter((c) => c.ativa && c.uso_compra).map((c) => c.sigla.toUpperCase()) }));
    for (const p of quais) for (const u of [p.unidade, ...p.conversoes]) if (!siglas.has(u)) siglas.set(u, null);
    /** @param {string} sigla @returns {string[]} */
    const escritas = (sigla) => (/** @type {Record<string, string[]>} */ (COMO_SE_ESCREVE)[sigla] ?? []).filter((n) => !siglas.has(n.toUpperCase()));
    // Pelo número do cadastro não: "Item 1, 2, 3" é a ordem da planilha, e o saldo iria para outro produto.
    return {
      produto: listaDeNomes(quais.map((/** @type {any} */ p) => ({ valor: { id: p.id, rotulo: p.nome_produto, motivo_id: motivo?.id ?? null, unidade: p.unidade, unidades: [p.unidade, ...p.conversoes], lote: p.controla_lote === true, validade: p.controla_lote === true && p.controla_validade === true, cadastro: p }, nomes: [p.nome_produto, p.codigo_barras] }))),
      deposito: listaDeNomes(depositos.map((/** @type {any} */ d) => ({ valor: { id: d.id, rotulo: d.nome }, nomes: [d.nome] }))),
      unidade: listaDeNomes([...siglas].map(([sigla, nome]) => ({ valor: sigla, nomes: [sigla, nome, ...escritas(sigla)] }))),
    };
  },
  /** Os produtos que já se moveram: a entrada de saldo recusa. A que foi lançada e desfeita não conta. @param {any} db @param {import('./comum.js').Onde} onde */
  existentes: async (db, { clienteId, empresaId }) => {
    const linhas = await db.$queryRaw`
      SELECT DISTINCT l.produto_id AS id, p.numero_produto AS numero FROM "EstoqueLoteNota" l JOIN "Produto" p ON p.cliente_id = l.cliente_id AND p.id = l.produto_id
       WHERE l.cliente_id = ${clienteId} AND p.empresa_id = ${empresaId}
         AND NOT EXISTS (SELECT 1 FROM "EntradaEstoqueItem" i WHERE i.cliente_id = l.cliente_id AND i.estoque_lote_nota_id = l.id AND i.movimentacao_estorno_id IS NOT NULL)`;
    return new Map(linhas.map((/** @type {any} */ x) => [`produto=${x.id}`, [{ id: x.id, rotulo: `nº ${x.numero}` }]]));
  },
  /** @param {any} db @param {import('./comum.js').Onde} onde @param {string[]} recibos */
  gravados: async (db, onde, recibos) => [...(await entradasDosRecibos(db, onde, recibos)).keys()],
  registros: entradasDosRecibos,
  desfazer: desfazerEntrada('Importação de planilha desfeita', { exige: [['ESTOQUE', 'entrada']] }),
  /** `valores`: o lote e a validade como estão na planilha; no produto que não controla lote eles não vão no pedido, mas dizem que são dois. @param {any} corpo @param {Record<string, any>} [valores] */
  chaves: ({ itens: [i] }, valores = i) => [
    { chave: `produto=${i.produto_id}`, nome: 'produto', forca: 'igual', ja_existe: 'este produto já tem estoque lançado; corrija pela entrada ou pela contagem' },
    { chave: `linha=${JSON.stringify([i.produto_id, i.local_estoque_id, i.unidade, i.quantidade, i.custo_unitario, valores.lote_fabricante ?? null, valores.data_validade ?? null])}`, nome: 'o mesmo saldo', forca: 'igual' },
  ],
  junta: Object.freeze({
    campo: 'produto', maximo: MAX_ITENS, quem: 'do mesmo produto',
    /** @param {any} corpo */
    chave: (corpo) => corpo.itens[0].produto_id,
    /** @param {any[]} corpos */
    corpo: (corpos) => ({ ...corpos[0], itens: corpos.flatMap((c) => c.itens) }),
    /** @param {any[]} corpos @returns {string|null} */
    impede: (corpos) => (corpos.some((c) => c.data_entrada !== corpos[0].data_entrada) ? 'as linhas deste produto têm datas diferentes, e o saldo dele entra numa data só' : null),
  }),
  // Sem data na planilha vale o dia em que se confere, que pode ser ontem quando se grava.
  /** @param {any} corpo */
  paraComparar: (corpo) => ({ ...corpo, data_entrada: undefined }),
  /** @param {Record<string, any>} v @param {any} contexto */
  montar: ({ produto, deposito, quantidade, unidade = produto.unidade, custo_unitario: escrito, valor_total: total, lote_fabricante: lote, data_validade: validade, data }, contexto) => {
    if (ehZero(lerDecimal(quantidade))) return { corpo: {}, pular: 'a quantidade é zero: não há saldo para lançar' };
    const { custo, avisos } = custoDe(quantidade, escrito, total);
    const zero = ehZero(lerDecimal(custo));
    /** @type {Array<{ campo: string, mensagem: string }>} */
    const erros = [];
    if (escrito === undefined && total === undefined) erros.push({ campo: 'custo_unitario', mensagem: 'falta o custo; escreva 0 se o produto entrou sem custo' });
    if (!produto.unidades.includes(unidade)) erros.push({ campo: 'unidade', mensagem: `este produto se conta em ${produto.unidades.join(' ou ')}` });
    if (produto.lote && !lote) erros.push({ campo: 'lote_fabricante', mensagem: 'este produto controla lote, e a linha não traz qual' });
    if (produto.validade && !validade) erros.push({ campo: 'data_validade', mensagem: 'este produto controla validade, e a linha não traz qual' });
    if (!produto.motivo_id) erros.push({ campo: 'produto', mensagem: 'o motivo "Saldo de implantação" está desativado nas entradas de estoque' });
    const item = {
      produto_id: produto.id, local_estoque_id: deposito.id, unidade, quantidade, custo_unitario: custo, ...(zero ? { custo_zero: true } : {}),
      ...(produto.lote && lote ? { lote_fabricante: lote } : {}), ...(produto.lote && lote && validade ? { data_validade: validade } : {}),
    };
    if (!erros.length) {
      const r = comARegraDoCadastro(() => efeitoDoItem(item, produto.cadastro));
      erros.push(...r.erros.map((e) => ({ campo: e.campo ?? 'unidade', mensagem: e.mensagem })));
      if (r.valor && r.valor.quantidadeEstoque.toFixed(4) === '0.0000') erros.push({ campo: 'quantidade', mensagem: `é pequena demais: em ${produto.unidade} dá zero` });
    }
    return {
      erros,
      avisos: [
        ...avisos, ...(zero && !erros.length ? ['entra sem custo'] : []),
        ...(!produto.lote && (lote || validade) ? ['este produto não controla lote; o lote e a validade não entram'] : []),
      ],
      corpo: {
        motivo_id: produto.motivo_id, data_entrada: data ?? contexto.hoje, observacao: OBSERVACAO,
        itens: [item],
      },
    };
  },
  campoDoPedido: { local_estoque_id: 'deposito', local_destino_id: 'deposito', produto_id: 'produto', data_entrada: 'data' },
});
