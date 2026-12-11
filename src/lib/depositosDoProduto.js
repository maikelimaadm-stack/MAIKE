/**
 * D-PROD-530 — a regra do dono para TODA lista de depósitos de um produto em que se escolhe de onde o produto SAI
 * (lançamento de atividade, saída do estoque, origem da transferência, local da venda): a lista mostra SÓ os depósitos
 * que têm registro de estoque daquele produto, MESMO COM SALDO ZERO. Depósito sem registro do produto não aparece.
 *
 * O registro vem do servidor em cada produto das opções (`locais_estoque_ids`: os depósitos com camada do produto nesta
 * fazenda, `Disponivel` ou `Esgotado`; ver `backend/src/modules/estoqueFisico/locaisComRegistro.js`). Este arquivo só
 * filtra: não muda a ordem, os nomes nem o desenho da lista.
 *
 * Onde a pessoa coloca o produto num depósito (entrada, compra, destino da transferência, ajuste de inventário), a
 * lista continua com todos: é ali que o registro nasce.
 *
 * Produto sem a informação (`locais_estoque_ids` ausente: opção antiga em cache, servidor de antes) mostra a lista
 * inteira, como antes; o servidor confere o saldo ao gravar.
 */

/**
 * Os ids dos depósitos com registro do produto, ou `null` quando o produto não traz a informação.
 * @param {any} produto @returns {Set<string>|null}
 */
export const idsComRegistro = (produto) => {
  const lista = produto?.locais_estoque_ids;
  if (!Array.isArray(lista)) return null;
  return new Set(lista.filter((v) => v !== null && v !== undefined && v !== '').map(String));
};

/** O id de um depósito em qualquer dos formatos das telas (`id` ou `local_estoque_id`). @param {any} deposito */
const idDoDeposito = (deposito) => String(deposito?.id ?? deposito?.local_estoque_id ?? '');

/**
 * Os depósitos do produto: só os com registro de estoque dele (mesmo com saldo zero), na ordem em que vieram. Sem
 * produto escolhido, nenhum (a lista é "do produto").
 * @template T
 * @param {T[]} depositos @param {any} produto o produto escolhido (com `locais_estoque_ids`), ou nulo
 * @returns {T[]}
 */
export const depositosDoProduto = (depositos, produto) => {
  const lista = Array.isArray(depositos) ? depositos : [];
  if (!produto) return [];
  const ids = idsComRegistro(produto);
  if (!ids) return lista;
  return lista.filter((d) => ids.has(idDoDeposito(d)));
};

/**
 * Os depósitos de onde TODOS os produtos escolhidos podem sair (a origem única da transferência de vários produtos):
 * os que têm registro de cada um. Sem produto escolhido ainda, a lista inteira (nada a restringir).
 * @template T
 * @param {T[]} depositos @param {any[]} produtos
 * @returns {T[]}
 */
export const depositosDosProdutos = (depositos, produtos) => {
  const lista = Array.isArray(depositos) ? depositos : [];
  const escolhidos = (Array.isArray(produtos) ? produtos : []).filter(Boolean);
  return escolhidos.reduce((restantes, produto) => depositosDoProduto(restantes, produto), lista);
};

/**
 * A mesma regra numa página de opções (`{ itens, has_more, next_cursor }`) do seletor paginado.
 * @template {{ itens: any[] }} P
 * @param {P} pagina @param {any} produto
 * @returns {P}
 */
export const paginaDeDepositosDoProduto = (pagina, produto) => ({ ...pagina, itens: depositosDoProduto(pagina?.itens ?? [], produto) });

/**
 * A página para a origem de vários produtos (`depositosDosProdutos`).
 * @template {{ itens: any[] }} P
 * @param {P} pagina @param {any[]} produtos
 * @returns {P}
 */
export const paginaDeDepositosDosProdutos = (pagina, produtos) => ({ ...pagina, itens: depositosDosProdutos(pagina?.itens ?? [], produtos) });

/**
 * O depósito escolhido ainda vale para o produto? (trocar o produto limpa um depósito que saiu da lista.)
 * @param {string|null|undefined} depositoId @param {any} produto
 */
export const depositoValeParaProduto = (depositoId, produto) => {
  if (!depositoId) return false;
  const ids = idsComRegistro(produto);
  return ids ? ids.has(String(depositoId)) : true;
};
