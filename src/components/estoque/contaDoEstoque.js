/**
 * D-PROD-724 — "Gerar conta a pagar" na entrada e "Gerar conta a receber" na saída do Estoque (D-PROD-673). A conta é um
 * lançamento financeiro comum: aqui o movimento digitado vira o MESMO formulário da Central (`lancamentoModelo`), que
 * faz as contas, confere e monta o documento. Nada é refeito: produto, quantidade, valor, desconto e despesa vêm do
 * movimento; a pessoa só informa vencimentos, natureza e, na venda, o cliente e o preço.
 */
import { LIMITES, arredondar, lerNumeroLocal, multiplicarArredondar, paraTextoDeEdicao } from '@/lib/dinheiroDecimal';
import { LIMITES_CUSTO, LIMITES_ENTRADA, LIMITES_TOTAL, LOCALE_ENTRADA, TIPO_ENTRADA } from '@/lib/estoqueEntradasRegras';
import { AJUSTE_EM_PERCENTUAL, ajusteParaCampo } from '@/lib/ajusteDigitado';
import { COBRANCA_NESTE_DOCUMENTO, LIMITES_DESPESA, LOCALE_DESPESA } from '@/lib/estoqueDespesasRegras';
import { t } from '@/lib/i18n';
import { calcularResumo, comValorDoItem, conversaoDoProduto, formularioVazio, itemVazio, montarDocumento } from '@/components/financeiroGestao/lancamentoModelo';

/** O que a pessoa informa da conta. `valores`: na venda, o preço de cada linha, pela chave dela. @param {string} hoje */
export const contaVazia = (hoje) => {
  const base = formularioVazio({ hoje });
  return {
    ligada: false,
    parceiro: /** @type {null | { id: string, rotulo: string }} */ (null),
    data_emissao: '',
    condicao: base.condicao,
    prazo_vencimento: base.prazo_vencimento,
    parcelas: base.parcelas,
    gerador: base.gerador,
    rateio_modo: base.rateio_modo,
    rateios: base.rateios,
    valores: /** @type {Record<string, { valor_unitario: string, valor_total: string, origem_valor: string }>} */ ({}),
  };
};

/** Os campos da conta que as seções da Central (vencimentos e rateio) mudam. @param {any} form */
export const daConta = (form) => ({
  prazo_vencimento: form.prazo_vencimento, parcelas: form.parcelas, gerador: form.gerador, rateio_modo: form.rateio_modo, rateios: form.rateios,
});

/** @typedef {{ locale: string, casas: number, moeda?: string, hoje?: string }} ContextoDaConta */

/** Número digitado no Estoque → o mesmo número no formato do perfil financeiro; '' se não vale. @param {any} texto @param {string} de @param {any} limites @param {string} locale @param {number} casas */
const traduzir = (texto, de, limites, locale, casas) => {
  const r = lerNumeroLocal(String(texto ?? ''), de, limites);
  if (!r.ok) return '';
  return paraTextoDeEdicao(arredondar(r.valor, casas), locale, { casasMin: 0, casasMax: casas });
};

/** O produto do Estoque no formato da Central. @param {any} linha */
const produtoDaConta = (linha) => {
  const p = linha.produto;
  if (!p) return null;
  // SACO legado (peso no cadastro, sem conversão): na Central ele é a unidade principal do produto.
  const sacoLegado = linha.unidade === 'SACO' && !conversaoDoProduto(p, 'SACO') && p.peso_por_saco_kg;
  return { id: p.id, rotulo: p.rotulo, unidade_principal_estoque: sacoLegado ? 'SACO' : p.unidade_estoque, peso_por_saco_kg: p.peso_por_saco_kg ?? null, unidades_conversao: p.unidades_conversao ?? [] };
};

/** @param {any} linha @param {ContextoDaConta} c */
const itemBase = (linha, c) => ({
  ...itemVazio('MERCADORIA'),
  chave: linha.chave,
  produto: produtoDaConta(linha),
  local: linha.deposito ? { id: linha.deposito.id, rotulo: linha.deposito.rotulo } : null,
  unidade: linha.unidade,
  quantidade: traduzir(linha.quantidade, LOCALE_ENTRADA, LIMITES_ENTRADA, c.locale, LIMITES.QUANTIDADE.casas),
});

/** @param {any} linha @param {ContextoDaConta} c */
const itemDaCompra = (linha, c) => {
  const item = itemBase(linha, c);
  const ajustes = {
    desconto: ajusteParaCampo(linha.desconto, c.locale, { casasMin: c.casas, casas: c.casas }),
    acrescimo: ajusteParaCampo(linha.acrescimo, c.locale, { casasMin: c.casas, casas: c.casas }),
  };
  if (linha.origem_valor === 'total') {
    return { ...comValorDoItem(item, 'valor_total', traduzir(linha.total, LOCALE_ENTRADA, LIMITES_TOTAL, c.locale, c.casas), c), ...ajustes };
  }
  // O Estoque aceita 8 casas no valor unitário; a Central, 6.
  const r = lerNumeroLocal(String(linha.custo ?? ''), LOCALE_ENTRADA, LIMITES_CUSTO);
  const unitario = r.ok ? paraTextoDeEdicao(multiplicarArredondar(r.valor, '1', LIMITES.PRECO.casas), c.locale, { casasMin: 0, casasMax: LIMITES.PRECO.casas }) : '';
  return { ...item, valor_unitario: unitario, ...ajustes };
};

/** O preço digitado de uma linha da venda. @param {any} conta @param {string} chave */
export const valorDaLinha = (conta, chave) => conta.valores?.[chave] ?? { valor_unitario: '', valor_total: '', origem_valor: 'unitario' };

/** @param {any} linha @param {any} conta @param {ContextoDaConta} c */
const itemDaVenda = (linha, conta, c) => {
  const item = itemBase(linha, c);
  const v = valorDaLinha(conta, linha.chave);
  // Com o total digitado, o unitário sai dele e da quantidade de agora (que pode ter mudado depois).
  return v.origem_valor === 'total' ? comValorDoItem({ ...item, origem_valor: 'total' }, 'valor_total', v.valor_total, c) : { ...item, valor_unitario: v.valor_unitario, origem_valor: 'unitario' };
};

/**
 * O formulário da Central a partir do movimento. As linhas "Sem custo" da entrada (bonificação) não entram na conta: não
 * há o que pagar por elas. @param {any} conta @param {string} tipo 'entrada' ou 'saida' @param {any} movimento
 * @param {ContextoDaConta} c
 */
export const formularioDaConta = (conta, tipo, movimento, c) => {
  const entrada = tipo === TIPO_ENTRADA;
  const data = entrada ? movimento.data_entrada : movimento.data_saida;
  const geral = (/** @type {'desconto'|'acrescimo'} */ campo) => {
    const a = ajusteParaCampo(entrada ? movimento[`${campo}_geral`] : null, c.locale, { casasMin: c.casas, casas: c.casas });
    const percentual = a.tipo === AJUSTE_EM_PERCENTUAL;
    return { [`${campo}_tipo`]: a.tipo, [`${campo}_percentual`]: percentual ? a.texto : '', [`valor_${campo}`]: percentual ? '' : a.texto };
  };
  return {
    ...formularioVazio({ hoje: c.hoje || data }),
    ...daConta(conta),
    direcao: entrada ? 'PAGAR' : 'RECEBER',
    conteudo: 'COM_PRODUTOS',
    condicao: conta.condicao,
    parceiro: entrada ? movimento.fornecedor : conta.parceiro,
    data_emissao: conta.data_emissao || data,
    data_operacional: data,
    // A entrada (ou a saída) está sendo lançada agora: a mercadoria já se moveu.
    efeito_fisico_confirmado: true,
    documento_referencia: String(movimento.documento_numero ?? ''),
    itens: entrada ? movimento.itens.filter((/** @type {any} */ l) => !l.custo_zero).map((/** @type {any} */ l) => itemDaCompra(l, c)) : movimento.itens.map((/** @type {any} */ l) => itemDaVenda(l, conta, c)),
    ...geral('desconto'),
    ...geral('acrescimo'),
    despesas: entrada
      ? (movimento.despesas ?? []).map((/** @type {any} */ d) => ({ ...d, valor: traduzir(d.valor, LOCALE_DESPESA, LIMITES_DESPESA, c.locale, c.casas), cobranca: d.cobranca ?? COBRANCA_NESTE_DOCUMENTO }))
      : [],
  };
};

/**
 * Tudo da conta de uma vez: o formulário, as contas e, quando vale, o `financeiro` do corpo.
 * @param {any} conta @param {string} tipo @param {any} movimento @param {ContextoDaConta} c
 */
export const prepararConta = (conta, tipo, movimento, c) => {
  const form = formularioDaConta(conta, tipo, movimento, c);
  const resumo = calcularResumo(form, c);
  if (!resumo.valido) return { form, resumo, financeiro: null };
  // A fazenda e a direção são as do movimento (o servidor não aceita as duas aqui).
  const { direcao: _direcao, ...documento } = montarDocumento(form, resumo);
  return { form, resumo, financeiro: { documento } };
};

/** Onde o erro aparece no cartão da conta; os outros vêm do movimento e são escritos por extenso. */
const NO_CARTAO = /^(rateio|rateios\.|parcelas|prazo_vencimento|total$|data_emissao|parceiro)/;

/**
 * Os erros da conta que não têm campo no cartão ("Ureia: …"), sem repetir. @param {any} form @param {Record<string, string>} erros
 * @param {boolean} venda na venda, o preço tem campo no cartão
 */
export const errosForaDoCartao = (form, erros, venda) => {
  const textos = Object.entries(erros).flatMap(([chave, texto]) => {
    if (chave === 'itens') return [t("finance.osProdutosEstaoSemCustoNaoHa", "Os produtos estão sem custo: não há o que pagar. Desligue a conta.")];
    if (NO_CARTAO.test(chave) || (venda && /^itens\.\d+\.valor_/.test(chave))) return [];
    const m = /^itens\.(\d+)\./.exec(chave);
    const nome = m ? form.itens[Number(m[1])]?.produto?.rotulo || t("finance.produtoN", "Produto {{numero}}", { numero: Number(m[1]) + 1 }) : '';
    return [nome ? `${nome}: ${texto}` : texto];
  });
  return [...new Set(textos)];
};
