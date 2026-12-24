/** Importar depósitos: a operação é a do cadastro de depósito, que vale para todas as fazendas do cliente. */
import { TETO_DE_CADASTROS, comoNaTela, mudarPelaTela, nomeParecido, porChave } from './comum.js';
import { desfazerPelaTela } from './desfazer.js';

/** @param {any} d */
const chaves = (d) => nomeParecido(d.nome);
/** @param {Record<string, any>} v */
const montar = (v) => ({ corpo: comoNaTela(v, ['nome', 'descricao', 'capacidade']) });

export const DESTINO_DEPOSITOS = Object.freeze({
  id: 'depositos',
  nome: 'Depósitos',
  operacao: 'cadastros.local_estoque.criar',
  cadastro: 'local_estoque',
  do_cliente: true,
  campos: [
    { id: 'nome', nome: 'Nome do depósito', tipo: 'texto', obrigatorio: true, maximo_de_letras: 255, sinonimos: ['Nome', 'Depósito', 'Local', 'Local de estoque', 'Almoxarifado', 'Armazém', 'Galpão', 'Warehouse', 'Name', 'Nombre', 'Depósito/Local'] },
    { id: 'capacidade', nome: 'Capacidade', tipo: 'codigo', maximo_de_letras: 255, sinonimos: ['Capacidade máxima', 'Tamanho'] },
    { id: 'descricao', nome: 'Descrição', tipo: 'texto', maximo_de_letras: 2000, sinonimos: ['Observações', 'Observação', 'Obs', 'Detalhes', 'Localização'] },
    { id: 'ativo', nome: 'Ativo', tipo: 'booleano', sinonimos: ['Situação', 'Status'] },
  ],
  fora: [
    { sinonimos: ['Número', 'Nº', 'Código', 'Cód', 'ID'], motivo: 'o número do depósito é dado pelo sistema' },
    { sinonimos: ['Saldo', 'Quantidade', 'Qtd', 'Produto', 'Estoque'], motivo: 'o saldo entra pela entrada de estoque, não pelo cadastro' },
  ],
  depois: 'o depósito vale para todas as fazendas',
  listas: async () => ({}),
  /** @param {any} db @param {import('./comum.js').Onde} onde */
  existentes: async (db, { clienteId }) => porChave(await db.localEstoque.findMany({ where: { cliente_id: clienteId }, select: { id: true, nome: true, numero_local: true }, take: TETO_DE_CADASTROS }), chaves, (d) => `nº ${d.numero_local}`),
  /** @param {any} db @param {import('./comum.js').Onde} onde @param {string[]} recibos */
  gravados: async (db, { clienteId }, recibos) => (await db.localEstoque.findMany({ where: { cliente_id: clienteId, id: { in: recibos } }, select: { id: true } })).map((/** @type {any} */ x) => x.id),
  chaves,
  desfazer: desfazerPelaTela({ tabela: 'localEstoque', url: '/locais-estoque', tela: 'LOCAIS', comEmpresa: false }),
  mudar: mudarPelaTela({ url: '/locais-estoque', telas: ['LOCAIS'], tabela: 'localEstoque', nome: 'nome', identifica: ['nome'], montar, comEmpresa: false }),
  montar,
});
