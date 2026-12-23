/**
 * Catálogo do sistema — módulo Cadastros e atividades do campo (D-PROD-600).
 *
 * Só declara as rotas de criação que as telas já usam: produto, pessoa (fornecedor, cliente, funcionário), depósito,
 * pasto, setor, entrada de animais (lote), máquina ou veículo (bem), marca e categoria; e dois lançamentos do campo:
 * a leitura de cocho e a atividade avulsa. Cada criação usa o id gerado no aparelho como recibo (repetir não duplica);
 * depósito e categoria valem para o tenant inteiro e não levam empresa. A permissão é a mesma da tela de cadastro.
 * Os códigos de cadastro (`produto`, `local_estoque`) continuam declarados no módulo Estoque.
 */

import { CAMPO_ID_DO_APARELHO, CAMPO_RECIBO, ESCOPO_TENANT } from '../contratoCatalogo.js';
import { TIPO_OPERACAO_CRIAR as TIPO_LEITURA_COCHO } from '../../modules/leiturasCocho/leituraCochoService.js';
import { TIPO_AVULSO_LANCAR } from '../../modules/processosArea/apontamentoAvulsoService.js';

/** @param {[string, string]} guarda @param {Array<[string, string]>} exige */
const perm = (guarda, exige) => ({ guarda, exige });
/** Quem vê o rebanho e o cocho no mapa. */
const REBANHO = /** @type {Array<[string, string]>} */ ([['MAPA_GERAL', 'visualizar'], ['LOTES', 'visualizar']]);
const MAPA = /** @type {Array<[string, string]>} */ ([['MAPA_GERAL', 'visualizar'], ['MAPA_CADASTRO', 'visualizar']]);
/** Criação na tela: `novo` ou `salvar`. @param {string} tela */
const naTela = (tela) => /** @type {Array<[string, string]>} */ ([[tela, 'novo'], [tela, 'salvar']]);
/** @param {string} entidade */
const peloId = (entidade) => ({ tipo_operacao: entidade, campo: CAMPO_ID_DO_APARELHO });
/** @param {string} id @param {string} descricao @param {string} url @param {any} permissao @param {string} entidade @param {object} [extra] */
const criar = (id, descricao, url, permissao, entidade, extra = {}) => ({
  id, tipo: 'confirmacao', descricao, rota: { metodo: 'POST', url }, permissao, recibo: peloId(entidade), auditoria: ['create'], ...extra,
});

/** @type {import('../contratoCatalogo.js').ModuloDeclarado} */
export const MODULO_CADASTROS = Object.freeze({
  id: 'cadastros',
  nome: 'Cadastros e atividades do campo',
  versao: 1,
  descricao: 'Cria produto, pessoa (fornecedor, cliente, funcionário), depósito, pasto, setor, entrada de animais, máquina, marca e categoria; lança leitura de cocho e atividade avulsa no pasto.',
  dados: [
    { entidade: 'Produto', descricao: 'Item de estoque: nome, unidade, categoria, marca, código.' },
    { entidade: 'Fornecedor', descricao: 'Pessoa ou empresa da fazenda (fornecedor, cliente, funcionário, transportador), com os seus papéis.' },
    { entidade: 'LocalEstoque', descricao: 'Depósito onde o estoque fica (vale para todas as fazendas do tenant).' },
    { entidade: 'AreaPastagem', descricao: 'Pasto de um setor, com o tamanho em hectares.' },
    { entidade: 'Setor', descricao: 'Agrupamento de pastos (retiro, invernada).' },
    { entidade: 'LoteOperacional', descricao: 'Lote de animais que entrou na fazenda (compra, transferência, saldo inicial), com categoria e cabeças.' },
    { entidade: 'BemPatrimonial', descricao: 'Máquina, veículo, implemento ou outro bem, com o tipo.' },
    { entidade: 'Marca', descricao: 'Marca de produto.' },
    { entidade: 'Categoria', descricao: 'Categoria de produto (vale para todas as fazendas do tenant).' },
    { entidade: 'EventoRebanho', descricao: 'O que a entrada de animais grava no livro do rebanho.' },
    { entidade: 'LeituraCocho', descricao: 'Nota do cocho de um ponto de suplementação num dia.' },
    { entidade: 'ApontamentoAvulso', descricao: 'Atividade feita num pasto (roçada, adubação, reforma), com produtos, máquinas e mão de obra.' },
  ],
  operacoes: [
    criar('cadastros.produto.criar', 'Cadastra um produto (nome_produto obrigatório; unidade, categoria e marca de consultas).',
      '/produtos', perm(['produto', 'criar'], naTela('PRODUTOS')), 'Produto'),
    criar('cadastros.parceiro.criar', 'Cadastra uma pessoa ou empresa (tipo_pessoa, nome e papeis: fornecedor, cliente, funcionário…).',
      '/parceiros', perm(['parceiro', 'criar'], naTela('PARCEIROS')), 'Fornecedor'),
    criar('cadastros.local_estoque.criar', 'Cadastra um depósito (nome). Vale para todas as fazendas.',
      '/locais-estoque', perm(['localEstoque', 'criar'], [...naTela('LOCAIS'), ...naTela('MAPA_CADASTRO')]), 'LocalEstoque', { escopo: ESCOPO_TENANT }),
    criar('cadastros.pasto.criar', 'Cadastra um pasto num setor (setor_id, nome e tamanho_hectares como texto).',
      '/areas-pastagem', perm(['areaPastagem', 'criar'], [['MAPA_CADASTRO', 'novo']]), 'AreaPastagem'),
    criar('cadastros.setor.criar', 'Cadastra um setor (nome e tipo).',
      '/setores', perm(['setor', 'criar'], [...naTela('SETORES'), ['LOTES', 'novo'], ['LOTES', 'editar'], ['LOTES', 'salvar']]), 'Setor'),
    criar('cadastros.lote.criar', 'Lança a entrada de animais na fazenda (tipo: compra, transferência…; linhas com categoria e cabeças; pasto de destino).',
      '/lotes', perm(['loteEntrada', 'criar'], [['LOTES', 'novo']]), 'LoteOperacional', { emite: ['cadastros.animais_entraram'] }),
    criar('cadastros.bem.criar', 'Cadastra uma máquina, veículo ou outro bem (nome e tipo_id da consulta de tipos).',
      '/bens-patrimoniais', perm(['patrimonioBens', 'criar'], naTela('PATRIMONIO_BENS')), 'BemPatrimonial'),
    criar('cadastros.marca.criar', 'Cadastra uma marca de produto (nome).',
      '/marcas', perm(['marca', 'criar'], naTela('MARCAS')), 'Marca'),
    criar('cadastros.categoria.criar', 'Cadastra uma categoria de produto (nome). Vale para todas as fazendas.',
      '/categorias', perm(['categoria', 'criar'], naTela('CATEGORIAS')), 'Categoria', { escopo: ESCOPO_TENANT }),
    {
      id: 'cadastros.bem.tipos', tipo: 'leitura', descricao: 'Tipos de bem (trator, caminhonete, implemento…) para cadastrar uma máquina.',
      rota: { metodo: 'GET', url: '/bens-patrimoniais-opcoes/tipos' }, permissao: perm(['patrimonioBens', 'opcoesCatalogo'], [['PATRIMONIO_BENS', 'visualizar']]),
    },
    {
      id: 'cadastros.leitura_cocho.confirmar', tipo: 'confirmacao', descricao: 'Lança a leitura de cocho de um ponto de suplementação (data_leitura e escore).',
      rota: { metodo: 'POST', url: '/leituras-cocho' }, permissao: perm(['leituraCocho', 'criar'], [['MAPA', 'lancar_suplementacao']]),
      recibo: { tipo_operacao: TIPO_LEITURA_COCHO, campo: CAMPO_RECIBO }, auditoria: ['create'], emite: ['cadastros.cocho_lido'],
    },
    {
      id: 'cadastros.atividade.confirmar', tipo: 'confirmacao', descricao: 'Lança uma atividade feita num pasto (tipo_atividade_id, data, pasto; produtos, máquinas e mão de obra opcionais).',
      rota: { metodo: 'POST', url: '/processos-area/avulsos' }, permissao: perm(['lancarAtividade', 'criar'], [['LANCAR_ATIVIDADE', 'novo']]),
      recibo: { tipo_operacao: TIPO_AVULSO_LANCAR, campo: CAMPO_RECIBO }, auditoria: ['create'],
    },
  ],
  // D-PROD-842: a entrada grava o acontecimento no livro do rebanho; a que só abriu o livro (saldo antigo) não é compra nem chegada.
  eventos: [
    { id: 'cadastros.animais_entraram', descricao: 'Animais entraram na fazenda.', entidade: 'EventoRebanho', origem: 'cadastros.lote.criar', onde: { campo: 'tipo', valor: 'ENTRADA', sem: 'ativacao' }, exige: REBANHO },
    { id: 'cadastros.cocho_lido', descricao: 'Um cocho foi lido.', entidade: 'LeituraCocho', origem: 'cadastros.leitura_cocho.confirmar', exige: MAPA },
  ],
  // D-PROD-753: como a conversa conhece este módulo. Tipo, obrigatório e limites dos campos vêm do schema da rota.
  conversa: {
    nomes: { 'pt-BR': 'Cadastros', en: 'Records' },
    sinonimos: { 'pt-BR': ['cadastrar'] },
    // D-PROD-757: como achar, pelo que está no papel, quem não é um cadastro de etiqueta.
    procuras: [
      { id: 'parceiro', entidade: 'Fornecedor', leitor: { campo: 'parceiro_id', tambem: ['fornecedor_id'], modelo: 'fornecedor', nome: 'nome', outros_nomes: ['razao_social'], por_empresa: true, codigos: ['cnpj', 'cpf'], ativo: 'ativo' } },
    ],
    operacoes: {
      'cadastros.produto.criar': { nomes: { 'pt-BR': 'Novo produto', en: 'New product' },
        documentos: [
          { tipo: 'embalagem', formas: ['imagem'], campos: ['nome_produto', 'marca'] },
        ],
      },
      'cadastros.parceiro.criar': { nomes: { 'pt-BR': 'Nova pessoa ou empresa', en: 'New person or company' }, sinonimos: { 'pt-BR': ['fornecedor', 'cliente', 'funcionário'] } },
      'cadastros.local_estoque.criar': { nomes: { 'pt-BR': 'Novo depósito', en: 'New warehouse' } },
      'cadastros.pasto.criar': { nomes: { 'pt-BR': 'Novo pasto', en: 'New pasture' } },
      'cadastros.setor.criar': { nomes: { 'pt-BR': 'Novo setor', en: 'New sector' } },
      'cadastros.lote.criar': { nomes: { 'pt-BR': 'Entrada de animais', en: 'Animal intake' } },
      'cadastros.bem.criar': { nomes: { 'pt-BR': 'Nova máquina ou bem', en: 'New machine or asset' } },
      'cadastros.marca.criar': { nomes: { 'pt-BR': 'Nova marca', en: 'New brand' } },
      'cadastros.categoria.criar': { nomes: { 'pt-BR': 'Nova categoria de produto', en: 'New product category' } },
      'cadastros.leitura_cocho.confirmar': { nomes: { 'pt-BR': 'Leitura de cocho', en: 'Bunk reading' }, sinonimos: { 'pt-BR': ['nota do cocho'] } },
      'cadastros.atividade.confirmar': { nomes: { 'pt-BR': 'Atividade no pasto', en: 'Pasture activity' }, sinonimos: { 'pt-BR': ['roçada', 'adubação'] } },
    },
  },
});
