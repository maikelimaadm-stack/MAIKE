/**
 * Catálogo do sistema — módulo Estoque (tela `sup-estoque`).
 *
 * Só declara: as rotas, as guardas, os recibos e as auditorias citados aqui são os que já existem
 * (D-PROD-255/257/264/272/578). Os tipos de recibo vêm das próprias regras do módulo, para não divergirem.
 */

import * as entrada from '../../modules/estoqueEntradas/entradaEstoqueRegras.js';
import * as saida from '../../modules/estoqueSaidas/saidaEstoqueRegras.js';
import * as ajuste from '../../modules/estoqueAjustes/ajusteEstoqueRegras.js';
import { CAMPO_RECIBO } from '../contratoCatalogo.js';

const ver = { guarda: /** @type {[string, string]} */ (['estoque', 'ver']), exige: /** @type {Array<[string, string]>} */ ([['ESTOQUE', 'visualizar']]) };
const pela = (acao) => ({ guarda: /** @type {[string, string]} */ (['estoque', acao]), exige: /** @type {Array<[string, string]>} */ ([['ESTOQUE', acao]]) });
const recibo = (tipo) => ({ tipo_operacao: tipo, campo: CAMPO_RECIBO });

/** @type {import('../contratoCatalogo.js').ModuloDeclarado} */
export const MODULO_ESTOQUE = Object.freeze({
  id: 'estoque',
  nome: 'Estoque',
  versao: 1,
  descricao: 'Saldo, movimentos, entradas, saídas, ajustes de inventário e ponto de reposição por depósito, sempre da empresa da sessão.',
  dados: [
    { entidade: 'MovimentacaoEstoque', descricao: 'Movimento do estoque (kardex): cada entrada, saída, ajuste ou estorno, por produto, lote e depósito.' },
    { entidade: entrada.ENTIDADE, descricao: 'Entrada manual documentada (nota, motivo, itens, despesas).' },
    { entidade: saida.ENTIDADE, descricao: 'Saída manual (motivo, itens, lote mais antigo primeiro).' },
    { entidade: ajuste.ENTIDADE, descricao: 'Ajuste de inventário (sobra ou falta contra o saldo contado).' },
    { entidade: 'ProdutoReposicaoLocal', descricao: 'Ponto de reposição do produto em cada depósito.' },
    { entidade: 'LocalEstoque', descricao: 'Depósito (local de estoque).' },
    { entidade: 'Produto', descricao: 'Produto do estoque (insumo, combustível, medicamento…).' },
  ],
  // Códigos FIXOS: uma etiqueta gravada hoje tem de abrir o mesmo cadastro daqui a anos. Nunca renomear.
  cadastros: [
    { id: 'local_estoque', entidade: 'LocalEstoque', descricao: 'Um depósito: o saldo dele, os movimentos e o que lançar nele.' },
    { id: 'produto', entidade: 'Produto', descricao: 'Um produto: o saldo dele em cada depósito e os movimentos.' },
  ],
  operacoes: [
    { id: 'estoque.saldo.consultar', tipo: 'leitura', descricao: 'Saldo atual por produto, lote e depósito.', rota: { metodo: 'GET', url: '/estoque/saldo' }, permissao: ver, alvos: [{ cadastro: 'local_estoque', campo: 'local_estoque_id' }, { cadastro: 'produto', campo: 'produto_id' }] },
    { id: 'estoque.movimentos.consultar', tipo: 'leitura', descricao: 'Movimentos do estoque (kardex) com filtros.', rota: { metodo: 'GET', url: '/estoque/movimentos' }, permissao: ver, alvos: [{ cadastro: 'local_estoque', campo: 'local_estoque_id' }, { cadastro: 'produto', campo: 'produto_id' }] },
    { id: 'estoque.reposicao.consultar', tipo: 'leitura', descricao: 'Produtos que pedem reposição em cada depósito.', rota: { metodo: 'GET', url: '/estoque/reposicao' }, permissao: ver, alvos: [{ cadastro: 'local_estoque', campo: 'local_estoque_id' }, { cadastro: 'produto', campo: 'produto_id' }] },
    {
      id: 'estoque.entrada.confirmar', tipo: 'confirmacao', descricao: 'Lança uma entrada manual e soma ao saldo.',
      rota: { metodo: 'POST', url: '/estoque/entradas' }, permissao: pela('entrada'),
      recibo: recibo(entrada.TIPO_CRIAR), alvos: [{ cadastro: 'local_estoque', campo: 'itens[].local_estoque_id' }, { cadastro: 'produto', campo: 'itens[].produto_id' }],
      auditoria: ['entrada_estoque.confirmar'], emite: ['estoque.entrada_confirmada'],
    },
    {
      id: 'estoque.entrada.excluir', tipo: 'exclusao', descricao: 'Exclui uma entrada, estornando o saldo, com motivo.',
      rota: { metodo: 'POST', url: '/estoque/entradas/:id/excluir' }, permissao: pela('entrada'),
      recibo: recibo(entrada.TIPO_EXCLUIR), auditoria: ['entrada_estoque.excluir'], emite: ['estoque.entrada_excluida'],
    },
    {
      id: 'estoque.saida.confirmar', tipo: 'confirmacao', descricao: 'Lança uma saída manual e baixa do saldo.',
      rota: { metodo: 'POST', url: '/estoque/saidas' }, permissao: pela('saida'),
      recibo: recibo(saida.TIPO_CRIAR), alvos: [{ cadastro: 'local_estoque', campo: 'itens[].local_estoque_id' }, { cadastro: 'produto', campo: 'itens[].produto_id' }],
      auditoria: ['saida_estoque.confirmar'], emite: ['estoque.saida_confirmada'],
    },
    {
      id: 'estoque.saida.excluir', tipo: 'exclusao', descricao: 'Exclui uma saída, devolvendo ao saldo, com motivo.',
      rota: { metodo: 'POST', url: '/estoque/saidas/:id/excluir' }, permissao: pela('saida'),
      recibo: recibo(saida.TIPO_EXCLUIR), auditoria: ['saida_estoque.excluir'], emite: ['estoque.saida_excluida'],
    },
    {
      id: 'estoque.ajuste.confirmar', tipo: 'confirmacao', descricao: 'Lança um ajuste de inventário (sobra ou falta).',
      rota: { metodo: 'POST', url: '/estoque/ajustes' }, permissao: pela('ajuste'),
      recibo: recibo(ajuste.TIPO_CRIAR), alvos: [{ cadastro: 'local_estoque', campo: 'itens[].local_estoque_id' }, { cadastro: 'produto', campo: 'itens[].produto_id' }],
      auditoria: ['ajuste_estoque.confirmar'], emite: ['estoque.ajuste_confirmado'],
    },
    {
      id: 'estoque.ajuste.excluir', tipo: 'exclusao', descricao: 'Exclui um ajuste de inventário, com motivo.',
      rota: { metodo: 'POST', url: '/estoque/ajustes/:id/excluir' }, permissao: pela('ajuste'),
      recibo: recibo(ajuste.TIPO_EXCLUIR), auditoria: ['ajuste_estoque.excluir'], emite: ['estoque.ajuste_excluido'],
    },
  ],
  eventos: [
    { id: 'estoque.entrada_confirmada', descricao: 'Uma entrada somou ao saldo.', entidade: entrada.ENTIDADE, origem: 'estoque.entrada.confirmar' },
    { id: 'estoque.entrada_excluida', descricao: 'Uma entrada foi excluída e estornada.', entidade: entrada.ENTIDADE, origem: 'estoque.entrada.excluir' },
    { id: 'estoque.saida_confirmada', descricao: 'Uma saída baixou do saldo.', entidade: saida.ENTIDADE, origem: 'estoque.saida.confirmar' },
    { id: 'estoque.saida_excluida', descricao: 'Uma saída foi excluída e devolvida.', entidade: saida.ENTIDADE, origem: 'estoque.saida.excluir' },
    { id: 'estoque.ajuste_confirmado', descricao: 'Um ajuste de inventário mudou o saldo.', entidade: ajuste.ENTIDADE, origem: 'estoque.ajuste.confirmar' },
    { id: 'estoque.ajuste_excluido', descricao: 'Um ajuste de inventário foi excluído.', entidade: ajuste.ENTIDADE, origem: 'estoque.ajuste.excluir' },
  ],
});
