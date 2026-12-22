/**
 * MAK IA — a conta a pagar que nasce com a entrada no estoque (D-PROD-757).
 *
 * A rota (D-PROD-673) grava a entrada e a conta numa transação só, mas aceita as duas metades escritas em separado e não
 * confere uma contra a outra. Pela conversa, a segunda metade não se escreve: produto, quantidade, valor, desconto, despesa,
 * fornecedor e documento saem da própria entrada. A IA informa só o que a entrada não tem: vencimentos, condição e rateio.
 */
import { arredondar, escreverDecimal, lerDecimal } from '../../../../compartilhado/plataforma/decimal.js';
import { FINANCEIRO_LIGADO_AO_ESTOQUE } from '../financeiro/operacaoFinanceiraRoutes.js';

export const OPERACAO_DA_ENTRADA = 'estoque.entrada.confirmar';
/** O que a pessoa informa da conta. */
export const DA_PESSOA = Object.freeze(['condicao', 'data_emissao', 'descricao', 'metodo_preferido', 'rateio_modo', 'rateios', 'parcelas']);
const CASAS_DO_PRECO = 6;

const so = (/** @type {any} */ o, /** @type {readonly string[]} */ campos) => Object.fromEntries(Object.entries(o ?? {}).filter(([k]) => campos.includes(k)));
const { documento: DOCUMENTO, ...RESTO } = /** @type {any} */ (FINANCEIRO_LIGADO_AO_ESTOQUE).properties;

/** O formato que a IA vê: na entrada, a conta só com o que é da pessoa. @param {string} opId @param {any} schema */
export const formatoComConta = (opId, schema) => (opId !== OPERACAO_DA_ENTRADA || !schema?.properties?.financeiro ? schema : {
  ...schema,
  properties: {
    ...schema.properties,
    financeiro: {
      type: 'object', required: ['documento'], additionalProperties: false, description: 'A conta a pagar desta compra, gravada junto. Itens, valores, descontos, despesas, fornecedor e documento o sistema copia da entrada: não mande.',
      properties: { documento: { ...DOCUMENTO, required: DOCUMENTO.required.filter((/** @type {string} */ c) => DA_PESSOA.includes(c)), properties: so(DOCUMENTO.properties, DA_PESSOA) }, ...RESTO },
    },
  },
});

const preco = (/** @type {any} */ v) => { try { return escreverDecimal(arredondar(lerDecimal(v), CASAS_DO_PRECO)); } catch { return v; } };
/** O geral da entrada nos dois campos da Central. @param {any} a @param {'desconto'|'acrescimo'} nome */
const geral = (a, nome) => (!a ? {} : a.tipo === 'PERCENTUAL' ? { [`${nome}_percentual`]: a.percentual } : { [`valor_${nome}`]: a.valor });

/** O pedido com a conta montada da própria entrada. O que a IA escreveu nesses campos é trocado. @template {Record<string, any>} T @param {string} opId @param {T} pedido @returns {T} */
export const comContaDaEntrada = (opId, pedido) => {
  const f = pedido.financeiro;
  if (opId !== OPERACAO_DA_ENTRADA || !f || typeof f !== 'object') return pedido;
  const itens = Array.isArray(pedido.itens) ? pedido.itens : [];
  const documento = {
    ...so(f.documento, DA_PESSOA),
    // Mais de um vencimento é parcelado, diga a IA o que disser.
    ...(f.documento?.parcelas?.length > 1 ? { condicao: 'PARCELADO' } : {}),
    conteudo: 'COM_PRODUTOS', parceiro_id: pedido.fornecedor_id, documento_referencia: pedido.documento_numero ?? null, data_emissao: f.documento?.data_emissao ?? pedido.data_entrada, data_operacional: pedido.data_entrada, efeito_fisico_confirmado: true,
    // Bonificação não se paga.
    itens: itens.filter((i) => !i?.custo_zero).map((i) => ({
      tipo_item: 'MERCADORIA', produto_id: i?.produto_id, local_estoque_id: i?.local_estoque_id, unidade: i?.unidade, quantidade: i?.quantidade, valor_unitario: preco(i?.custo_unitario),
      ...so(i, ['desconto', 'acrescimo', 'lote_fabricante', 'data_validade']),
    })),
    ...geral(pedido.desconto_geral, 'desconto'), ...geral(pedido.acrescimo_geral, 'acrescimo'),
    // Despesa de outro fornecedor ou com documento próprio entra no custo, mas não se paga nesta conta.
    despesas: (Array.isArray(pedido.despesas) ? pedido.despesas : []).map((d) => ({ ...d, criterio: d?.criterio ?? 'VALOR', cobranca: d?.fornecedor_id || d?.documento_numero ? 'FORA_DO_DOCUMENTO' : 'NESTE_DOCUMENTO' })),
  };
  return { ...pedido, financeiro: { ...so(f, Object.keys(RESTO)), documento } };
};
/** O pedido como o cartão mostra: da conta, só o que não está na entrada logo acima. @param {string} opId @param {Record<string, any>} pedido */
export const semRepetirAConta = (opId, pedido) => (opId === OPERACAO_DA_ENTRADA && pedido.financeiro?.documento ? { ...pedido, financeiro: { ...pedido.financeiro, documento: so(pedido.financeiro.documento, DA_PESSOA) } } : pedido);
