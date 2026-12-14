/**
 * D-PROD-531 — a regra do dono para TODA lista de depósitos de um produto em que se escolhe de onde o produto SAI
 * (lançamento de atividade, saída do estoque, origem da transferência, local da venda): a lista mostra SÓ os depósitos
 * que têm registro de estoque daquele produto, MESMO COM SALDO ZERO. Depósito sem registro do produto não aparece.
 *
 * O registro vem do servidor em cada produto das opções (`locais_estoque_ids`: os depósitos com camada do produto nesta
 * fazenda, `Disponivel` ou `Esgotado`; ver `backend/src/modules/estoqueFisico/locaisComRegistro.js`). Este arquivo só
 * filtra: não muda a ordem, os nomes nem o desenho da lista.
 *
 * Onde a pessoa coloca o produto num depósito (entrada, compra, destino da transferência), a lista continua com todos:
 * é ali que o registro nasce. O ajuste de inventário mexe num saldo que já existe: lista só os do produto.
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
 * produto escolhido, nenhum (a lista é "do produto"). `manter`: o depósito já gravado na linha (edição) continua na
 * lista mesmo sem registro, para a tela não perder o que foi lançado.
 * @template T
 * @param {T[]} depositos @param {any} produto o produto escolhido (com `locais_estoque_ids`), ou nulo
 * @param {{ manter?: string|null }} [opcoes]
 * @returns {T[]}
 */
export const depositosDoProduto = (depositos, produto, { manter = null } = {}) => {
  const lista = Array.isArray(depositos) ? depositos : [];
  const fica = manter ? String(manter) : null;
  if (!produto) return fica ? lista.filter((d) => idDoDeposito(d) === fica) : [];
  const ids = idsComRegistro(produto);
  if (!ids) return lista;
  return lista.filter((d) => ids.has(idDoDeposito(d)) || idDoDeposito(d) === fica);
};

/**
 * O depósito que já vem escolhido para o produto: o único com registro dele; com mais de um (ou nenhum), vazio.
 * @param {any[]} depositos @param {any} produto @returns {string}
 */
export const depositoInicialDoProduto = (depositos, produto) => {
  const lista = depositosDoProduto(depositos, produto);
  return lista.length === 1 ? idDoDeposito(lista[0]) : '';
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
 * A lista de um FILTRO de depósito que acompanha um filtro de produto (ex.: Movimentos do Estoque): sem produto, todos
 * os depósitos; com produto, só os com registro dele. `manter`: o depósito já filtrado continua na lista.
 * @template T
 * @param {T[]} depositos @param {any} produto @param {{ manter?: string|null }} [opcoes]
 * @returns {T[]}
 */
export const depositosDoFiltro = (depositos, produto, { manter = null } = {}) => {
  const lista = Array.isArray(depositos) ? depositos : [];
  return produto ? depositosDoProduto(lista, produto, { manter }) : lista;
};

/**
 * O depósito escolhido ainda vale para o produto? (trocar o produto limpa um depósito que saiu da lista.)
 * @param {string|null|undefined} depositoId @param {any} produto
 */
export const depositoValeParaProduto = (depositoId, produto) => {
  if (!depositoId) return false;
  const ids = idsComRegistro(produto);
  return ids ? ids.has(String(depositoId)) : true;
};
