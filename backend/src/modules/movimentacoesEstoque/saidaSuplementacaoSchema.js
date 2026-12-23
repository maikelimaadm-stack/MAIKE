/**
 * Corpo da baixa de suplementação do cocho: a rota `saida-suplementacao` (sozinha, com o código da operação) e o
 * `lancamento-com-lotes` (dentro do lançamento, em `saida`) aceitam o MESMO corpo.
 */
import { LOTES_ESCOLHIDOS } from '../estoqueFisico/loteEscolhaSchema.js';

/**
 * D-PROD-310: a quantidade numa unidade de conversão do produto (o id ou a sigla, e a quantidade nela). Com elas, a
 * `quantidade` (na unidade de estoque) é opcional: o servidor converte pelo cadastro e, se ela vier, confere.
 */
export const UNIDADE_LANCAMENTO = { type: ['string', 'null'], minLength: 1, maxLength: 64 };
// Texto primeiro: com a coerção do Fastify (`coerceTypes: 'array'`), o texto decimal fica exato (o número vira texto).
export const QUANTIDADE_LANCAMENTO = { anyOf: [{ type: 'string', minLength: 1, maxLength: 32 }, { type: 'number', exclusiveMinimum: 0 }, { type: 'null' }] };
export const QUANTIDADE_OU_UNIDADE = [{ required: ['quantidade'] }, { required: ['unidade_lancamento', 'quantidade_lancamento'] }];

export const CORPO_DA_SAIDA_SUPLEMENTACAO = {
  type: 'object',
  required: ['empresa_id', 'produto_id', 'local_origem_id'],
  anyOf: QUANTIDADE_OU_UNIDADE,
  additionalProperties: false,
  properties: {
    empresa_id: { type: 'string', minLength: 1, maxLength: 64 },
    produto_id: { type: 'string', minLength: 1, maxLength: 64 },
    local_origem_id: { type: 'string', minLength: 1, maxLength: 64 },
    local_origem_nome: { type: ['string', 'null'], maxLength: 255 },
    quantidade: { type: 'number', exclusiveMinimum: 0 },
    lotes: LOTES_ESCOLHIDOS, // D-PROD-282: só produto com lote; sem a lista, FEFO
    unidade_lancamento: UNIDADE_LANCAMENTO, // D-PROD-310
    quantidade_lancamento: QUANTIDADE_LANCAMENTO, // D-PROD-310
    area_id: { type: ['string', 'null'], maxLength: 64 },
    area_nome: { type: ['string', 'null'], maxLength: 255 },
    deposito_id: { type: ['string', 'null'], maxLength: 64 },
    ponto_suplementacao_id: { type: ['string', 'null'], maxLength: 64 },
    data_movimentacao: { type: ['string', 'null'], maxLength: 32 },
    observacoes: { type: ['string', 'null'], maxLength: 2000 },
  },
};
