/**
 * Service das Entradas do Estoque (D-PROD-257). Sem fazenda real selecionada, nada é lido (página vazia).
 * Decimais são TEXTO canônico: nada aqui faz aritmética de ponto flutuante.
 */
import {
  listEntradasEstoque,
  getEntradaEstoque,
  createEntradaEstoque,
  updateEntradaEstoque,
  updateDespesasEntradaEstoque,
  deleteEntradaEstoque,
  listOpcoesProdutosEntrada,
  listOpcoesLocaisEntrada,
  listOpcoesFornecedoresEntrada,
  listOpcoesCentrosEntrada,
  listMotivosEntrada,
  createMotivoEntrada,
  updateMotivoEntrada,
} from '@/apis/estoque-entradas';
import { cancelarTransferenciaGrupo, comandoTransferenciaEntreLocais, comandoTransferenciaVarios } from '@/apis/movimentacoes-estoque';
import { exigirEmpresa, paginaVazia } from './gestaoCadastroComum.js';
import { paginaDeDepositosDoProduto, paginaDeDepositosDosProdutos } from '@/lib/depositosDoProduto';
import { t } from '@/lib/i18n';

const RESOURCE = 'EntradaEstoque';
export const POR_PAGINA_ENTRADAS = 100;

/** @param {unknown} v */
const textoOuIndefinido = (v) => (typeof v === 'string' && v.trim() ? v.trim() : undefined);

/**
 * @param {string|null} empresaId
 * @param {{ limit?: number, cursor?: string|null, q?: string, status?: string|null, motivo?: string|null, motivoId?: string|null, produtoId?: string|null,
 *   dataDe?: string|null, dataAte?: string|null, semLancamento?: boolean }} [opts] `semLancamento` (D-PROD-724): só os que podem ser ligados a um lançamento
 */
export const listarEntradasEstoque = async (empresaId, opts = {}) => {
  const limit = opts.limit ?? POR_PAGINA_ENTRADAS;
  if (!empresaId) return paginaVazia(limit);
  return listEntradasEstoque({
    empresa_id: empresaId,
    status: textoOuIndefinido(opts.status),
    motivo: textoOuIndefinido(opts.motivo),
    motivo_id: textoOuIndefinido(opts.motivoId),
    produto_id: textoOuIndefinido(opts.produtoId),
    data_de: textoOuIndefinido(opts.dataDe),
    data_ate: textoOuIndefinido(opts.dataAte),
    sem_lancamento: opts.semLancamento ? 'true' : undefined,
    q: textoOuIndefinido(opts.q),
    limit,
    cursor: textoOuIndefinido(opts.cursor),
  });
};

/** @param {string|null} empresaId @param {string} id */
export const detalharEntradaEstoque = async (empresaId, id) => getEntradaEstoque(id, exigirEmpresa(empresaId, 'detalharEntradaEstoque', RESOURCE));

/** Corpo já montado por `montarCorpoEntrada`. @param {Record<string, unknown>} corpo */
export const criarEntradaEstoque = async (corpo) => createEntradaEstoque(corpo);

/** @param {string|null} empresaId @param {{ id: string, versao: number }} entrada @param {{ motivoEdicao: string, observacao: string|null }} dados */
export const editarEntradaEstoque = async (empresaId, entrada, dados) =>
  updateEntradaEstoque(entrada.id, {
    empresa_id: exigirEmpresa(empresaId, 'editarEntradaEstoque', RESOURCE),
    versao: entrada.versao,
    motivo_edicao: dados.motivoEdicao,
    observacao: dados.observacao,
  });

/**
 * D-PROD-271 — edição completa (SUBSTITUIÇÃO): o corpo já montado por `montarCorpoEdicaoEntrada` (a versão nova
 * completa + `empresa_id`, `versao`, `motivo_edicao` e `operation_id`). @param {string} id @param {Record<string, unknown>} corpo
 */
export const substituirEntradaEstoque = async (id, corpo) => updateEntradaEstoque(id, corpo);

/**
 * D-PROD-580 — a fatura que chega depois (frete, seguro…): a lista NOVA e completa de despesas da entrada, com o motivo
 * da mudança; o servidor refaz o custo das linhas e de tudo que veio depois.
 * @param {string|null} empresaId @param {{ id: string, versao: number }} entrada
 * @param {{ motivo: string, operationId: string, despesas: any[] }} dados `despesas` já no formato do corpo
 */
export const lancarDespesasDaEntrada = async (empresaId, entrada, dados) =>
  updateDespesasEntradaEstoque(entrada.id, {
    empresa_id: exigirEmpresa(empresaId, 'lancarDespesasDaEntrada', RESOURCE),
    versao: entrada.versao,
    motivo: dados.motivo,
    operation_id: dados.operationId,
    despesas: dados.despesas,
  });

/** @param {string|null} empresaId @param {{ id: string, versao: number }} entrada @param {{ motivo: string, operationId: string }} dados */
export const excluirEntradaEstoque = async (empresaId, entrada, dados) =>
  deleteEntradaEstoque(entrada.id, {
    empresa_id: exigirEmpresa(empresaId, 'excluirEntradaEstoque', RESOURCE),
    versao: entrada.versao,
    motivo: dados.motivo,
    operation_id: dados.operationId,
  });

/** Produtos ativos da fazenda para o formulário. @param {string|null} empresaId @param {{ q?: string, cursor?: string|null, limit?: number }} [opts] */
export const listarProdutosDaEntrada = async (empresaId, opts = {}) => {
  if (!empresaId) return { itens: [], has_more: false, next_cursor: null };
  return listOpcoesProdutosEntrada({ empresa_id: empresaId, q: textoOuIndefinido(opts.q), cursor: textoOuIndefinido(opts.cursor), limit: opts.limit ?? 50 });
};

/** Depósitos ativos para o formulário. @param {{ q?: string, cursor?: string|null, limit?: number }} [opts] */
export const listarDepositosDaEntrada = async (opts = {}) =>
  listOpcoesLocaisEntrada({ q: textoOuIndefinido(opts.q), cursor: textoOuIndefinido(opts.cursor), limit: opts.limit ?? 50 });

/**
 * D-PROD-567 — os depósitos com registro de estoque dos produtos, filtrados NO SERVIDOR (antes da página): com o filtro
 * no aparelho, a página de 50 podia vir vazia com "Carregar mais". Sem a fazenda, a regra antiga sobre a página.
 * @param {string[]} produtoIds @param {{ q?: string, cursor?: string|null, limit?: number, empresaId?: string|null }} opts
 */
const depositosComRegistro = async (produtoIds, opts) =>
  listOpcoesLocaisEntrada({
    q: textoOuIndefinido(opts.q),
    cursor: textoOuIndefinido(opts.cursor),
    limit: opts.limit ?? 50,
    empresa_id: opts.empresaId,
    produto_ids: produtoIds.join(','),
  });

/** O id do produto da linha (ou ''). @param {any} produto */
const idDoProduto = (produto) => (produto?.id ? String(produto.id) : '');

/**
 * D-PROD-531 — os depósitos de onde o produto SAI (linha da saída manual): só os com registro de estoque do produto,
 * mesmo com saldo zero (`src/lib/depositosDoProduto.js`). O ajuste de inventário usa a mesma lista (mexe num saldo que
 * já existe). A entrada e o destino da transferência continuam com `listarDepositosDaEntrada` (todos): é ali que o
 * registro nasce. D-PROD-567: com a fazenda (`opts.empresaId`), o servidor filtra; sem produto, nenhum depósito.
 * @param {any} produto o produto da linha (com `locais_estoque_ids`) @param {{ q?: string, cursor?: string|null, limit?: number, empresaId?: string|null }} [opts]
 */
export const listarDepositosDaSaida = async (produto, opts = {}) => {
  if (!produto) return VAZIA;
  const id = idDoProduto(produto);
  if (opts.empresaId && id) return depositosComRegistro([id], opts);
  return paginaDeDepositosDoProduto(await listarDepositosDaEntrada(opts), produto);
};

/**
 * D-PROD-531 — a origem da transferência de vários produtos: só os depósitos com registro de estoque de TODOS os
 * produtos já escolhidos (nenhum escolhido: todos). D-PROD-567: com a fazenda (`opts.empresaId`), o servidor filtra.
 * @param {any[]} produtos @param {{ q?: string, cursor?: string|null, limit?: number, empresaId?: string|null }} [opts]
 */
export const listarOrigensDaTransferencia = async (produtos, opts = {}) => {
  const ids = [...new Set((Array.isArray(produtos) ? produtos : []).map(idDoProduto).filter(Boolean))];
  if (!ids.length) return listarDepositosDaEntrada(opts);
  if (opts.empresaId) return depositosComRegistro(ids, opts);
  return paginaDeDepositosDosProdutos(await listarDepositosDaEntrada(opts), produtos);
};

/** D-PROD-567: o aviso da lista de depósitos do produto quando ela vem vazia (sem busca). */
export const textoProdutoSemDeposito = () => t("inventory.esteProdutoAindaNaoTemRegistroEm", "Este produto ainda não tem registro em nenhum depósito.");

// ─── D-PROD-259 ─────────────────────────────────────────────────────────────

const VAZIA = Object.freeze({ itens: [], has_more: false, next_cursor: null });

/** Fornecedores da fazenda (papel de fornecedor/prestador). @param {string|null} empresaId @param {{ q?: string, cursor?: string|null, limit?: number }} [opts] */
export const listarFornecedoresDaEntrada = async (empresaId, opts = {}) =>
  empresaId ? listOpcoesFornecedoresEntrada({ empresa_id: empresaId, q: textoOuIndefinido(opts.q), cursor: textoOuIndefinido(opts.cursor), limit: opts.limit ?? 50 }) : VAZIA;

/** Centros de custo ou de resultado ativos. @param {'custo'|'resultado'} lado @param {string|null} empresaId @param {{ q?: string, cursor?: string|null, limit?: number }} [opts] */
export const listarCentrosDaEntrada = async (lado, empresaId, opts = {}) =>
  empresaId ? listOpcoesCentrosEntrada(lado, { empresa_id: empresaId, q: textoOuIndefinido(opts.q), cursor: textoOuIndefinido(opts.cursor), limit: opts.limit ?? 50 }) : VAZIA;

/** Motivos de entrada do cliente (os padrões nascem na 1ª leitura). @param {{ ativos?: boolean }} [opts] */
export const listarMotivosEntrada = async (opts = {}) => listMotivosEntrada({ ativos: opts.ativos === true });

/** @param {string} nome */
export const criarMotivoEntrada = async (nome) => createMotivoEntrada({ nome });

/** @param {string} id @param {{ nome?: string, ativo?: boolean }} dados */
export const editarMotivoEntrada = async (id, dados) => updateMotivoEntrada(id, dados);

/**
 * D-PROD-421 — transferência de VÁRIOS produtos entre os mesmos dois depósitos, pelo "Novo movimento" (um documento;
 * tudo ou nada no servidor).
 * @param {string|null} empresaId
 * @param {{ operationId: string, origemId: string, destinoId: string, data: string|null, observacao: string|null, itens: any[] }} dados
 */
export const transferirVariosEntreDepositos = async (empresaId, dados) =>
  comandoTransferenciaVarios({
    operation_id: dados.operationId,
    empresa_id: exigirEmpresa(empresaId, 'transferirVariosEntreDepositos', 'MovimentacaoEstoqueComando'),
    local_origem_id: dados.origemId,
    local_destino_id: dados.destinoId,
    data_movimentacao: dados.data,
    observacoes: dados.observacao,
    itens: dados.itens,
  });

/**
 * D-PROD-421 — exclui a transferência de vários produtos inteira.
 * @param {{ grupoId: string, empresaId: string, motivo: string, operationId: string }} a
 */
export const excluirTransferenciaGrupo = async ({ grupoId, empresaId, motivo, operationId }) =>
  cancelarTransferenciaGrupo(grupoId, { empresa_id: exigirEmpresa(empresaId, 'excluirTransferenciaGrupo', 'MovimentacaoEstoqueComando'), motivo, operation_id: operationId });

/**
 * Transferência entre depósitos pelo "Novo movimento" (o mesmo comando do Mapa; o servidor confere saldo, locais e a
 * permissão). `quantidade` na unidade de estoque do produto (kg ou L), como número do corpo do comando.
 * @param {string|null} empresaId
 * @param {{ operationId: string, produtoId: string, origemId: string, destinoId: string, quantidade: number, data: string|null, observacao: string|null, lotes?: Array<{ estoque_lote_nota_id: string, quantidade: string }>, unidadeLancamento?: string, quantidadeLancamento?: string }} dados `lotes` (D-PROD-282): só com escolha manual; `unidadeLancamento`/`quantidadeLancamento` (D-PROD-310): só numa unidade de conversão
 */
export const transferirEntreDepositos = async (empresaId, dados) =>
  comandoTransferenciaEntreLocais({
    operation_id: dados.operationId,
    empresa_id: exigirEmpresa(empresaId, 'transferirEntreDepositos', 'MovimentacaoEstoqueComando'),
    produto_id: dados.produtoId,
    local_origem_id: dados.origemId,
    local_destino_id: dados.destinoId,
    quantidade: dados.quantidade,
    data_movimentacao: dados.data,
    observacoes: dados.observacao,
    ...(dados.lotes ? { lotes: dados.lotes } : {}), // D-PROD-282
    // D-PROD-310: a quantidade digitada numa unidade de conversão (o servidor converte pelo cadastro e confere).
    ...(dados.unidadeLancamento ? { unidade_lancamento: dados.unidadeLancamento, quantidade_lancamento: dados.quantidadeLancamento } : {}),
  });
