/**
 * Catálogo do sistema — módulo Abastecimento (tela `pat-abastecimentos`).
 *
 * Só declara: prévia, confirmação com recibo e cancelamento já existem (D-PROD-159/162/211). Os tipos de recibo e a
 * entidade vêm do próprio plano do abastecimento, para não divergirem.
 */

import { ENTIDADE, TIPO_CANCELAR, TIPO_CONFIRMAR } from '../../modules/patrimonio/abastecimentoPlano.js';
import { CAMPO_RECIBO } from '../contratoCatalogo.js';

const g = (acao) => /** @type {[string, string]} */ (['patrimonioAbastecimentos', acao]);
const ver = { guarda: g('ver'), exige: /** @type {Array<[string, string]>} */ ([['PATRIMONIO_ABASTECIMENTOS', 'visualizar']]) };
const cancelar = { guarda: g('cancelar'), exige: /** @type {Array<[string, string]>} */ ([['PATRIMONIO_ABASTECIMENTOS', 'cancelar']]) };
const criar = { guarda: g('criar'), exige: /** @type {Array<[string, string]>} */ ([['PATRIMONIO_ABASTECIMENTOS', 'novo'], ['PATRIMONIO_ABASTECIMENTOS', 'salvar']]) };

/** @type {import('../contratoCatalogo.js').ModuloDeclarado} */
export const MODULO_ABASTECIMENTO = Object.freeze({
  id: 'abastecimento',
  nome: 'Abastecimento',
  versao: 1,
  descricao: 'Abastecimento de máquinas e veículos a partir de um tanque, com prévia antes de gravar e baixa no estoque do produto.',
  dados: [
    { entidade: ENTIDADE, descricao: 'Abastecimento de um bem: tanque, produto, quantidade na unidade do produto, leitura do medidor.' },
    { entidade: 'BemPatrimonial', descricao: 'A máquina ou o veículo abastecido.' },
    { entidade: 'TanqueBem', descricao: 'Tanque do bem, com o produto que ele recebe.' },
  ],
  // Códigos FIXOS (etiquetas). `bem_patrimonial` fica aqui até o Patrimônio entrar no catálogo; o código não muda.
  cadastros: [
    { id: 'bem_patrimonial', entidade: 'BemPatrimonial', descricao: 'Uma máquina ou veículo: os abastecimentos, o consumo e lançar um abastecimento.' },
  ],
  operacoes: [
    { id: 'abastecimento.consultar', tipo: 'leitura', descricao: 'Lista os abastecimentos com filtros.', rota: { metodo: 'GET', url: '/patrimonio-abastecimentos' }, permissao: ver, alvos: [{ cadastro: 'bem_patrimonial', campo: 'bem_id' }] },
    { id: 'abastecimento.detalhar', tipo: 'leitura', descricao: 'Um abastecimento com seus movimentos.', rota: { metodo: 'GET', url: '/patrimonio-abastecimentos/:id' }, permissao: ver },
    { id: 'abastecimento.consumo.consultar', tipo: 'leitura', descricao: 'Consumo do bem entre leituras do medidor.', rota: { metodo: 'GET', url: '/patrimonio-abastecimentos-consumo' }, permissao: ver, alvos: [{ cadastro: 'bem_patrimonial', campo: 'bem_id' }] },
    {
      id: 'abastecimento.previa', tipo: 'previa', descricao: 'Calcula o abastecimento sem gravar nada (saldo do tanque, quantidade, avisos).',
      rota: { metodo: 'POST', url: '/patrimonio-abastecimentos-previa' }, permissao: criar, alvos: [{ cadastro: 'bem_patrimonial', campo: 'bem_id' }],
    },
    {
      id: 'abastecimento.confirmar', tipo: 'confirmacao', descricao: 'Grava o abastecimento e baixa o produto do tanque.',
      rota: { metodo: 'POST', url: '/patrimonio-abastecimentos' }, permissao: criar, previa: 'abastecimento.previa', alvos: [{ cadastro: 'bem_patrimonial', campo: 'bem_id' }],
      recibo: { tipo_operacao: TIPO_CONFIRMAR, campo: CAMPO_RECIBO }, auditoria: ['abastecimento_bem.confirmar'], emite: ['abastecimento.confirmado'],
    },
    {
      id: 'abastecimento.cancelar', tipo: 'cancelamento', descricao: 'Cancela um abastecimento, devolvendo o produto ao tanque, com motivo.',
      rota: { metodo: 'POST', url: '/patrimonio-abastecimentos/:id/cancelar' },
      permissao: cancelar,
      recibo: { tipo_operacao: TIPO_CANCELAR, campo: CAMPO_RECIBO }, auditoria: ['abastecimento_bem.cancelar'], emite: ['abastecimento.cancelado'],
    },
    // D-PROD-596: as listas do formulário, para o chat achar bem, tanque e produto antes de lançar.
    { id: 'abastecimento.opcoes_bens.consultar', tipo: 'leitura', descricao: 'Máquinas e veículos que podem ser abastecidos, com id.', rota: { metodo: 'GET', url: '/patrimonio-abastecimentos-opcoes/bens' }, permissao: ver },
    { id: 'abastecimento.opcoes_tanques.consultar', tipo: 'leitura', descricao: 'Tanques de um bem (precisa de bem_id).', rota: { metodo: 'GET', url: '/patrimonio-abastecimentos-opcoes/tanques' }, permissao: ver },
    { id: 'abastecimento.opcoes_produtos.consultar', tipo: 'leitura', descricao: 'Produtos que o bem recebe (precisa de bem_id).', rota: { metodo: 'GET', url: '/patrimonio-abastecimentos-opcoes/produtos-do-bem' }, permissao: ver },
    { id: 'abastecimento.opcoes_locais.consultar', tipo: 'leitura', descricao: 'Depósitos de onde sai o produto (precisa de produto_id).', rota: { metodo: 'GET', url: '/patrimonio-abastecimentos-opcoes/locais' }, permissao: criar },
  ],
  eventos: [
    { id: 'abastecimento.confirmado', descricao: 'Um abastecimento foi gravado e baixou o estoque.', entidade: ENTIDADE, origem: 'abastecimento.confirmar' },
    { id: 'abastecimento.cancelado', descricao: 'Um abastecimento foi cancelado e devolveu o estoque.', entidade: ENTIDADE, origem: 'abastecimento.cancelar' },
  ],
  // D-PROD-753: como a conversa conhece este módulo. Tipo, obrigatório e limites dos campos vêm do schema da rota.
  conversa: {
    nomes: { 'pt-BR': 'Abastecimento', en: 'Fueling' },
    sinonimos: { 'pt-BR': ['diesel', 'combustível', 'tanque'] },
    operacoes: {
      'abastecimento.confirmar': { nomes: { 'pt-BR': 'Abastecimento', en: 'Fueling' }, sinonimos: { 'pt-BR': ['abastecer', 'abasteci', 'pus diesel', 'bomba'] },
        documentos: [
          { tipo: 'bomba_de_combustivel', formas: ['imagem'], campos: ['quantidade'] },
          { tipo: 'horimetro', formas: ['imagem'], campos: ['medidor_leitura'] },
        ],
      },
      'abastecimento.cancelar': { nomes: { 'pt-BR': 'Cancelar abastecimento', en: 'Cancel fueling' } },
    },
  },
});
