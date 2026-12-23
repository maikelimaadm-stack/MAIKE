/**
 * Catálogo do sistema — módulo Financeiro (tela `ges-lancamentos-financeiros`), D-PROD-597.
 *
 * Só declara o que já existe: o lançamento nasce como rascunho (POST com recibo), a prévia mostra o plano e os
 * bloqueios, a confirmação grava os títulos (e o estoque, quando tem produto); depois vêm a baixa de um título e o
 * estorno dela. Retificar e excluir confirmado ficam fora do chat (pedem duas permissões ao mesmo tempo e refazem
 * efeitos já confirmados). Recibos e entidade vêm do próprio serviço, para não divergirem.
 */

import { ENTIDADE, TIPO_CANCELAR, TIPO_CONFIRMAR, TIPO_CRIAR, TIPO_ESTORNAR, TIPO_LIQUIDAR } from '../../modules/financeiro/operacaoFinanceiraService.js';
import { CAMPO_RECIBO } from '../contratoCatalogo.js';

const TELA = 'LANCAMENTOS_FINANCEIROS';
const g = (acao) => /** @type {[string, string]} */ (['operacaoFinanceira', acao]);
/** @param {string} guarda @param {...string} acoes */
const perm = (guarda, ...acoes) => ({ guarda: g(guarda), exige: /** @type {Array<[string, string]>} */ (acoes.map((a) => [TELA, a])) });
const ver = perm('ver', 'visualizar');
const recibo = (tipo) => ({ tipo_operacao: tipo, campo: CAMPO_RECIBO });

/** @type {import('../contratoCatalogo.js').ModuloDeclarado} */
export const MODULO_FINANCEIRO = Object.freeze({
  id: 'financeiro',
  nome: 'Financeiro',
  versao: 1,
  descricao: 'Lançamentos financeiros (contas a pagar e a receber): rascunho, prévia, confirmação com títulos, baixa e estorno da baixa.',
  dados: [
    { entidade: ENTIDADE, descricao: 'Lançamento financeiro: direção (pagar ou receber), parceiro, itens, rateio por natureza e centro, parcelas.' },
    { entidade: 'TituloFinanceiro', descricao: 'Uma parcela a pagar ou a receber, com vencimento e valor.' },
    { entidade: 'LiquidacaoFinanceira', descricao: 'A baixa (pagamento ou recebimento) de um título.' },
  ],
  operacoes: [
    { id: 'financeiro.consultar', tipo: 'leitura', descricao: 'Lista os lançamentos financeiros com filtros.', rota: { metodo: 'GET', url: '/operacoes-financeiras' }, permissao: ver },
    { id: 'financeiro.detalhar', tipo: 'leitura', descricao: 'Um lançamento com itens, rateio, títulos (com id) e baixas; traz a versão pedida na confirmação.', rota: { metodo: 'GET', url: '/operacoes-financeiras/:id' }, permissao: ver },
    {
      id: 'financeiro.criar', tipo: 'edicao', descricao: 'Cria o lançamento como RASCUNHO (ainda sem títulos nem estoque); depois vem a confirmação.',
      rota: { metodo: 'POST', url: '/operacoes-financeiras' }, permissao: perm('criar', 'novo', 'salvar'),
      recibo: recibo(TIPO_CRIAR), auditoria: ['operacao_financeira.criar'],
    },
    {
      id: 'financeiro.previa', tipo: 'previa', descricao: 'Mostra o que a confirmação vai gravar e o que a impede, sem gravar nada.',
      rota: { metodo: 'POST', url: '/operacoes-financeiras/:id/previa' }, permissao: ver,
    },
    {
      id: 'financeiro.confirmar', tipo: 'confirmacao', descricao: 'Confirma o rascunho: gera os títulos e, se tiver produto, a entrada ou saída do estoque. Pede a versão lida no detalhe.',
      rota: { metodo: 'POST', url: '/operacoes-financeiras/:id/confirmar' }, permissao: perm('confirmar', 'confirmar'), previa: 'financeiro.previa',
      recibo: recibo(TIPO_CONFIRMAR), auditoria: ['operacao_financeira.confirmar'], emite: ['financeiro.confirmado', 'financeiro.baixado'],
    },
    {
      id: 'financeiro.cancelar', tipo: 'cancelamento', descricao: 'Cancela um lançamento confirmado, com motivo, desfazendo títulos e estoque.',
      rota: { metodo: 'POST', url: '/operacoes-financeiras/:id/cancelar' }, permissao: perm('cancelar', 'cancelar'),
      recibo: recibo(TIPO_CANCELAR), auditoria: ['operacao_financeira.cancelar'], emite: ['financeiro.cancelado'],
    },
    {
      id: 'financeiro.liquidar', tipo: 'confirmacao', descricao: 'Dá baixa (paga ou recebe) num título, total ou parcial: valor, data e forma de pagamento.',
      rota: { metodo: 'POST', url: '/titulos-financeiros/:id/liquidacoes' }, permissao: perm('liquidar', 'liquidar'),
      recibo: recibo(TIPO_LIQUIDAR), auditoria: ['titulo_financeiro.liquidar'], emite: ['financeiro.baixado'],
    },
    {
      id: 'financeiro.estornar_liquidacao', tipo: 'cancelamento', descricao: 'Estorna uma baixa de título, com motivo; o título volta a ficar em aberto.',
      rota: { metodo: 'POST', url: '/liquidacoes-financeiras/:id/estorno' }, permissao: perm('estornarLiquidacao', 'estornar_liquidacao'),
      recibo: recibo(TIPO_ESTORNAR), auditoria: ['liquidacao_financeira.estornar'],
    },
    // As listas do formulário, para o chat achar parceiro, natureza, centro, produto e depósito antes de lançar.
    { id: 'financeiro.opcoes_parceiros.consultar', tipo: 'leitura', descricao: 'Fornecedores ou clientes (precisa de direcao: PAGAR ou RECEBER), com id.', rota: { metodo: 'GET', url: '/operacoes-financeiras-opcoes/parceiros' }, permissao: ver },
    { id: 'financeiro.opcoes_naturezas.consultar', tipo: 'leitura', descricao: 'Naturezas financeiras (precisa de tipo: RECEITA ou DESPESA), com id.', rota: { metodo: 'GET', url: '/operacoes-financeiras-opcoes/naturezas' }, permissao: ver },
    { id: 'financeiro.opcoes_centros_custo.consultar', tipo: 'leitura', descricao: 'Centros de custo, com id.', rota: { metodo: 'GET', url: '/operacoes-financeiras-opcoes/centros-custo' }, permissao: ver },
    { id: 'financeiro.opcoes_centros_resultado.consultar', tipo: 'leitura', descricao: 'Centros de resultado, com id.', rota: { metodo: 'GET', url: '/operacoes-financeiras-opcoes/centros-resultado' }, permissao: ver },
    { id: 'financeiro.opcoes_produtos.consultar', tipo: 'leitura', descricao: 'Produtos que podem entrar num lançamento, com id.', rota: { metodo: 'GET', url: '/operacoes-financeiras-opcoes/produtos' }, permissao: ver },
    { id: 'financeiro.opcoes_locais.consultar', tipo: 'leitura', descricao: 'Depósitos (locais de estoque) ativos, com id; busca por nome ou número em q.', rota: { metodo: 'GET', url: '/operacoes-financeiras-opcoes/locais' }, permissao: ver },
  ],
  eventos: [
    { id: 'financeiro.confirmado', descricao: 'Um lançamento financeiro foi confirmado.', entidade: ENTIDADE, origem: 'financeiro.confirmar' },
    { id: 'financeiro.cancelado', descricao: 'Um lançamento financeiro foi cancelado.', entidade: ENTIDADE, origem: 'financeiro.cancelar' },
    // D-PROD-808: a auditoria da baixa é do lançamento; o fato é a baixa, que ela cita. O pago no ato nasce da confirmação.
    { id: 'financeiro.baixado', descricao: 'Uma conta foi paga ou recebida.', entidade: ENTIDADE, origem: 'financeiro.liquidar', tambem: ['financeiro.confirmar'], registro: { entidade: 'LiquidacaoFinanceira', em: 'liquidacao_id' } },
  ],
  // D-PROD-753: como a conversa conhece este módulo. Tipo, obrigatório e limites dos campos vêm do schema da rota.
  conversa: {
    nomes: { 'pt-BR': 'Financeiro', en: 'Finance' },
    sinonimos: { 'pt-BR': ['pagar', 'receber', 'parcela', 'título'] },
    operacoes: {
      'financeiro.criar': { nomes: { 'pt-BR': 'Lançamento financeiro (rascunho)', en: 'Financial entry (draft)' }, sinonimos: { 'pt-BR': ['conta a pagar', 'conta a receber', 'boleto', 'despesa', 'receita'] },
        documentos: [
          { tipo: 'nota_de_servico', nomes: { 'pt-BR': 'nota de serviço ou conta de consumo, sem mercadoria', en: 'service invoice or utility bill, no goods' }, formas: ['imagem', 'pdf'], conta: true, campos: ['parceiro_id', 'data_emissao', 'documento_referencia', 'descricao', 'valor_bruto', 'valor_desconto', 'valor_acrescimo', 'parcelas'] },
          // Quem não lança estoque prepara o rascunho; a confirmação, que mexe no estoque, é de quem pode.
          { tipo: 'nota_fiscal', nomes: { 'pt-BR': 'nota fiscal, cupom ou recibo de compra de mercadoria', en: 'goods invoice or receipt' }, reserva_de: 'estoque.entrada.confirmar', formas: ['imagem', 'pdf'], conta: true, campos: ['parceiro_id', 'data_emissao', 'documento_referencia', 'valor_desconto', 'valor_acrescimo', 'itens.produto_id', 'itens.unidade', 'itens.quantidade', 'itens.valor_unitario', 'itens.desconto', 'itens.acrescimo', 'despesas.tipo', 'despesas.descricao', 'despesas.valor', 'parcelas'] },
          { tipo: 'boleto', formas: ['imagem', 'pdf'], campos: ['parceiro_id', 'documento_referencia', 'valor_bruto', 'parcelas'] },
          { tipo: 'recibo', formas: ['imagem', 'pdf'], campos: ['parceiro_id', 'data_emissao', 'valor_bruto', 'descricao'] },
        ],
      },
      'financeiro.confirmar': { nomes: { 'pt-BR': 'Confirmar lançamento financeiro', en: 'Confirm financial entry' } },
      'financeiro.cancelar': { nomes: { 'pt-BR': 'Cancelar lançamento financeiro', en: 'Cancel financial entry' } },
      'financeiro.liquidar': { nomes: { 'pt-BR': 'Baixa de título', en: 'Settle bill' }, sinonimos: { 'pt-BR': ['paguei', 'recebi pagamento', 'dar baixa'] },
        documentos: [
          { tipo: 'comprovante_de_pagamento', formas: ['imagem', 'pdf'], campos: ['valor', 'data', 'referencia'] },
        ],
      },
      'financeiro.estornar_liquidacao': { nomes: { 'pt-BR': 'Estornar baixa de título', en: 'Reverse settlement' } },
    },
  },
});
