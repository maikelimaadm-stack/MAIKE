/**
 * Estoque → Novo movimento (D-PROD-257, D-PROD-259): regras PURAS do formulário da Entrada e da Transferência, e os
 * rótulos. Sem rede e sem aritmética de ponto flutuante: decimais são TEXTO (lidos com `lerNumeroLocal`, que nunca
 * arredonda; contas em BigInt por `dinheiroDecimal`). O servidor repete todas as regras (e é quem bloqueia de fato);
 * aqui elas só evitam a ida e a volta e dizem ao usuário o que falta.
 *
 * D-PROD-259: o motivo vem do CADASTRO de motivos (natureza SALDO_IMPLANTACAO ou ENTRADA); a entrada tem cabeçalho
 * (data, motivo, fornecedor, documento, centros, observação) e VÁRIOS produtos (produto, unidade, depósito,
 * quantidade, valor unitário, valor total, lote, validade). O saldo de implantação não tem fornecedor nem documento.
 *
 * D-PROD-271: a edição completa reabre o mesmo formulário preenchido com a versão vigente (`formularioDaEntrada`) e
 * manda o corpo da criação + `versao` e `motivo_edicao` (`montarCorpoEdicaoEntrada`); o servidor estorna e refaz os
 * lançamentos só se nada mexeu no estoque da entrada depois.
 */
import { getApiErrorMessage } from '@/apis/_core/ApiError';
import { lerErroGestao } from '@/lib/gestaoErros';
import { arredondar, deUnidades, dividirArredondar, lerNumeroLocal, multiplicarArredondar, paraUnidades } from '@/lib/dinheiroDecimal';
import { corpoDosLotes, escolhaDosGravados, linhaGravadaDe } from './estoqueLotesRegras.js';
import { ajusteEmBranco, ajusteParaCampo, lerAjusteDigitado } from './ajusteDigitado.js';
import { corpoDasDespesas, despesasDaEntrada, ratearDespesasPrevia, validarDespesas } from './estoqueDespesasRegras.js';
import { formatarDia, formatarQtd, formatarReais } from '@/lib/estoqueConsultaRegras';
import { mensagemRecusaRecalculo } from '@/lib/estoqueRecalculoExclusao';
import { mensagemDoDocumentoLigado } from '@/lib/vinculoEstoqueRegras';
import { comSimbolo, numeroNaTela, sinalDecimal } from '@/lib/regional/formato';
import { t } from '@/lib/i18n';

export const LOCALE_ENTRADA = undefined; // D-PROD-711: sem formato fixo, vale o da empresa aberta
export const LIMITES_ENTRADA = Object.freeze({ inteiros: 10, casas: 4 });
export const LIMITES_TOTAL = Object.freeze({ inteiros: 14, casas: 4 });
/** D-PROD-552: o valor unitário da entrada tem 8 casas (o tipo da coluna no servidor); a quantidade segue com 4. */
export const LIMITES_CUSTO = Object.freeze({ inteiros: 10, casas: 8 });
export const MAX_ITENS_ENTRADA = 50;
export const TAMANHO_LOTE = 64;

/** As 2 naturezas do motivo (o nome vem do cadastro). */
export const MOTIVO_IMPLANTACAO = 'SALDO_IMPLANTACAO';
export const MOTIVO_ENTRADA = 'ENTRADA';
export const ROTULO_NATUREZA = Object.freeze({ get [MOTIVO_IMPLANTACAO]() { return t("inventory.saldoDeImplantacao", "Saldo de implantação"); }, get [MOTIVO_ENTRADA]() { return t("inventory.entrada", "Entrada"); } });

/**
 * Os tipos do "Novo movimento" desta versão e a ação da tela que cada um exige (D-PROD-264: a Saída tem a ação
 * própria `saida`; Entrada e Transferência seguem com `entrada`; D-PROD-272: o Ajuste de inventário, a ação `ajuste`).
 */
export const TIPO_ENTRADA = 'entrada';
export const TIPO_SAIDA = 'saida';
export const TIPO_AJUSTE = 'ajuste';
export const TIPO_TRANSFERENCIA = 'transferencia';
export const TIPOS_DE_MOVIMENTO = Object.freeze([
  { value: TIPO_ENTRADA, get label() { return t("inventory.entrada", "Entrada"); }, acao: /** @type {'entrada'|'saida'|'ajuste'} */ ('entrada') },
  { value: TIPO_SAIDA, get label() { return t("inventory.saida", "Saída"); }, acao: /** @type {'entrada'|'saida'|'ajuste'} */ ('saida') },
  { value: TIPO_AJUSTE, get label() { return t("inventory.ajuste", "Ajuste"); }, acao: /** @type {'entrada'|'saida'|'ajuste'} */ ('ajuste') },
  { value: TIPO_TRANSFERENCIA, get label() { return t("inventory.transferencia", "Transferência"); }, acao: /** @type {'entrada'|'saida'|'ajuste'} */ ('entrada') },
]);

/** Tipos que o usuário pode lançar, pelas ações da tela. @param {{ entrada?: boolean, saida?: boolean, ajuste?: boolean }} acoes */
export const tiposPermitidos = (acoes) => TIPOS_DE_MOVIMENTO.filter((t) => Boolean(acoes?.[t.acao]));

export const ROTULO_STATUS_ENTRADA = Object.freeze({ get CONFIRMADA() { return t("inventory.confirmada", "Confirmada"); }, get EXCLUIDA() { return t("inventory.excluida", "Excluída"); } });
export const MOTIVO_ACAO_MINIMO = 3;

let sequenciaDeLinha = 0;
/** Uma linha de produto vazia (a `chave` é só da tela, para o React). */
export const linhaVaziaEntrada = () => ({
  chave: `l${++sequenciaDeLinha}`,
  produto: /** @type {null | { id: string, rotulo: string, unidade_estoque: string, peso_por_saco_kg: string|null }} */ (null),
  deposito: /** @type {null | { id: string, rotulo: string }} */ (null),
  unidade: '',
  quantidade: '',
  custo: '',
  total: '',
  custo_zero: false,
  lote: '',
  validade: '',
});

/** @param {string} hoje AAAA-MM-DD */
export const formularioVazioEntrada = (hoje) => ({
  motivo: /** @type {null | { id: string, nome: string, natureza: string }} */ (null),
  data_entrada: hoje,
  fornecedor: /** @type {null | { id: string, rotulo: string }} */ (null),
  documento_numero: '',
  centro_custo: /** @type {null | { id: string, rotulo: string }} */ (null),
  centro_resultado: /** @type {null | { id: string, rotulo: string }} */ (null),
  observacao: '',
  itens: [linhaVaziaEntrada()],
  // D-PROD-580: frete, seguro, imposto… rateados entre os produtos (D-PROD-576).
  despesas: /** @type {any[]} */ ([]),
});

/** A entrada é saldo de implantação? (sem fornecedor nem documento). @param {any} form */
export const ehImplantacao = (form) => form?.motivo?.natureza === MOTIVO_IMPLANTACAO;

/**
 * Unidades que o produto aceita: a de estoque (litros ou quilo) e, D-PROD-288, as unidades de conversão ATIVAS do
 * cadastro com o uso pedido ('compra' na entrada, 'venda' na saída; sem uso, todas — o ajuste). O SACO legado (peso
 * por saco sem a conversão SACO) continua oferecido.
 * @param {{ unidade_estoque?: string, peso_por_saco_kg?: string|null, unidades_conversao?: any[] }|null} produto
 * @param {'compra'|'venda'|null} [uso]
 */
export const unidadesDoProduto = (produto, uso = null) => {
  if (!produto) return [];
  const estoque = unidadeEstoqueDe(produto);
  const unidades = [estoque === 'L' ? { value: 'L', label: t("common.litrosL", "Litros (L)") } : estoque === 'KG' ? { value: 'KG', label: t("common.quilosKg", "Quilos (kg)") } : { value: estoque, label: estoque }];
  for (const c of conversoesDoProduto(produto)) {
    if (uso === 'compra' && c.uso_compra === false) continue;
    if (uso === 'venda' && c.uso_venda === false) continue;
    unidades.push({ value: c.sigla, label: `${c.sigla} (${c.equivalencia ?? equivalenciaDaConversao(c, estoque)})` });
  }
  if (estoque === 'KG' && !unidades.some((u) => u.value === 'SACO') && produto.peso_por_saco_kg && produto.peso_por_saco_kg !== '0.0000') {
    unidades.push({ value: 'SACO', label: t("inventory.sacos2", "Sacos") });
  }
  return unidades;
};

/**
 * D-PROD-371: a unidade de estoque do produto (`unidade_estoque` do servidor): a sigla real, em maiúsculas (KG, L, SC,
 * UN...); KG para o SACO legado e para o vazio.
 * @param {any} produto @returns {string}
 */
export const unidadeEstoqueDe = (produto) => siglaDeEstoque(produto?.unidade_estoque);
/** @param {unknown} u @returns {string} */
const siglaDeEstoque = (u) => {
  const s = String(u ?? '').trim().toUpperCase();
  return !s || s === 'SACO' ? 'KG' : s;
};
/** "kg", "L" ou a sigla (a unidade de estoque na frase). @param {string} estoque */
const rotuloEstoque = (estoque) => (estoque === 'KG' ? 'kg' : estoque);

/**
 * D-PROD-424 — o nome da unidade de ESTOQUE num rótulo ("Quantidade (litros)", "Quantidade (LT)", "Quantidade (kg)"):
 * a do cadastro do produto, nunca "kg" só por não ser "L" (o produto em LT, UN ou SC aparecia como kg).
 * @param {unknown} sigla
 */
export const nomeDaUnidadeDeEstoque = (sigla) => {
  const s = siglaDeEstoque(sigla);
  return s === 'L' ? 'litros' : rotuloEstoque(s);
};
/** "por litro", "por kg", "por LT" (custo por unidade de estoque). @param {unknown} sigla */
export const custoPorUnidadeDeEstoque = (sigla) => {
  const s = siglaDeEstoque(sigla);
  return s === 'L' ? 'litro' : rotuloEstoque(s);
};

/** D-PROD-288: as conversões ativas do produto (o servidor manda só as ativas nas opções). @param {any} produto */
export const conversoesDoProduto = (produto) => (Array.isArray(produto?.unidades_conversao) ? produto.unidades_conversao.filter((c) => c && c.ativa !== false) : []);

/** "1 SACO = 25 KG" a partir da operação e do fator. @param {any} c @param {string} estoque */
export const equivalenciaDaConversao = (c, estoque) => {
  const fator = Number(c?.fator);
  if (!Number.isFinite(fator) || fator <= 0) return '';
  const um = c.operacao === 'DIVIDE' ? 1 / fator : fator;
  return `1 ${c.sigla} = ${numeroNaTela(um, { maximumFractionDigits: 6 })} ${estoque}`;
};

/**
 * D-PROD-288: a quantidade da linha na unidade de ESTOQUE (texto canônico, 4 casas), pela mesma conta do servidor
 * (multiplica ou divide, arredondado uma vez); `null` se ainda não dá para saber.
 * @param {any} produto @param {string} unidade @param {string} quantidadeCanonica
 */
export const emUnidadeDeEstoque = (produto, unidade, quantidadeCanonica) => {
  if (!produto || !unidade || !quantidadeCanonica) return null;
  const estoque = unidadeEstoqueDe(produto);
  try {
    if (unidade === estoque) return multiplicarArredondar(quantidadeCanonica, '1', 4);
    const c = conversoesDoProduto(produto).find((x) => x.sigla === unidade);
    if (c) return c.operacao === 'DIVIDE' ? dividirArredondar(quantidadeCanonica, String(c.fator), 4) : multiplicarArredondar(quantidadeCanonica, String(c.fator), 4);
    if (unidade === 'SACO' && produto.peso_por_saco_kg) return multiplicarArredondar(quantidadeCanonica, String(produto.peso_por_saco_kg), 4);
  } catch {
    return null;
  }
  return null;
};

/** D-PROD-288: "10 SACO = 250 kg" (vazio quando a unidade já é a de estoque ou falta dado). @param {any} linha */
export const equivalenciaDaLinha = (linha) => {
  const q = lerDecimal(linha?.quantidade ?? linha?.contado ?? '');
  const estoque = unidadeEstoqueDe(linha?.produto);
  if (!q.ok || !q.valor || !linha?.unidade || linha.unidade === estoque) return '';
  const total = emUnidadeDeEstoque(linha.produto, linha.unidade, q.valor);
  if (total == null) return '';
  const fmt = (/** @type {string} */ v) => numeroNaTela(Number(v), { maximumFractionDigits: 4 });
  return `${fmt(q.valor)} ${linha.unidade} = ${fmt(total)} ${rotuloEstoque(estoque)}`;
};

/** Ao escolher o produto, a unidade vira a de estoque dele (a única, ou o quilo). @param {any} linha @param {any} produto */
export const comProduto = (linha, produto, uso = null) => {
  const unidades = unidadesDoProduto(produto, uso);
  const manter = unidades.some((u) => u.value === linha.unidade);
  return { ...linha, produto, unidade: manter ? linha.unidade : (unidades[0]?.value ?? '') };
};

/** @param {string} texto */
const lerDecimal = (texto) => lerNumeroLocal(texto, LOCALE_ENTRADA, LIMITES_ENTRADA);
/** @param {string} texto */
const lerCusto = (texto) => lerNumeroLocal(texto, LOCALE_ENTRADA, LIMITES_CUSTO);
/** @param {string} texto */
const lerTotal = (texto) => lerNumeroLocal(texto, LOCALE_ENTRADA, LIMITES_TOTAL);
const tamanho = (/** @type {string} */ t) => [...String(t ?? '').trim()].length;
const ehZeroCanonico = (/** @type {string} */ v) => /^0(\.0*)?$/.test(v);
const ehDiaIso = (/** @type {string} */ v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v ?? ''));

/** a ÷ b com `casas` decimais (HALF_UP); mora em `dinheiroDecimal` e segue exportado daqui. */
export { dividirArredondar };

/** Formata um canônico para o campo de edição (o decimal da empresa, sem milhar e sem zeros à direita). @param {string} canonico */
export const paraCampo = (canonico) => {
  const [i, f = ''] = String(canonico).split('.');
  const fracao = f.replace(/0+$/, '');
  return fracao ? `${i}${sinalDecimal()}${fracao}` : i;
};

/** Os dois textos são o mesmo número (o campo só foi reescrito no formato do locale ao sair dele)? */
const mesmoNumero = (/** @type {any} */ a, /** @type {any} */ b) => {
  const x = lerNumeroLocal(String(a ?? ''), LOCALE_ENTRADA, { inteiros: 14, casas: 8 });
  const y = lerNumeroLocal(String(b ?? ''), LOCALE_ENTRADA, { inteiros: 14, casas: 8 });
  return x.ok && y.ok && paraUnidades(x.valor, 8) === paraUnidades(y.valor, 8);
};

/**
 * D-PROD-721 — a linha guarda qual valor a pessoa digitou (`origem_valor`: 'unitario' ou 'total') e só o OUTRO é
 * recalculado: total = quantidade × unitário (2 casas); unitário = total ÷ quantidade (8 casas, D-PROD-552). Mudar a
 * quantidade preserva o que foi digitado. Reescrever o mesmo número (sair do campo) não recalcula nada. Sem
 * quantidade, o outro fica como está; com o total apagado ou inválido, o unitário fica vazio (D-PROD-723).
 * @param {any} linha @param {'quantidade'|'custo'|'total'} campo @param {string} valor
 */
export const comValor = (linha, campo, valor) => {
  const nova = { ...linha, [campo]: valor };
  if (nova.custo_zero) return { ...nova, custo: '', total: '' };
  if (mesmoNumero(linha[campo], valor)) return nova;
  if (campo !== 'quantidade') nova.origem_valor = campo === 'total' ? 'total' : 'unitario';
  const q = lerDecimal(nova.quantidade);
  if (nova.origem_valor === 'total') {
    const t = lerTotal(nova.total);
    // D-PROD-723: sem um total que valha, o unitário de antes não fica: ele seria gravado com o total errado na tela.
    if (!t.ok) nova.custo = '';
    else if (q.ok && !ehZeroCanonico(q.valor)) nova.custo = paraCampo(dividirArredondar(t.valor, q.valor, LIMITES_CUSTO.casas));
    return nova;
  }
  const c = lerCusto(nova.custo);
  if (q.ok && c.ok) nova.total = paraCampo(multiplicarArredondar(q.valor, c.valor, 2));
  return nova;
};

/**
 * D-PROD-551 — o valor total que o SERVIDOR grava para a linha: ele recebe só o valor unitário (8 casas desde a D-PROD-552, o tipo da
 * coluna) e grava quantidade × unitário em 4 casas. Texto canônico, ou `null` sem quantidade ou unitário válidos
 * ("Sem custo": zero). Pode diferir do total digitado: o unitário de total ÷ quantidade é arredondado para 8 casas.
 * @param {any} linha
 */
export const totalGravadoDaLinha = (linha) => {
  if (linha?.custo_zero) return '0.0000';
  const q = lerDecimal(linha?.quantidade ?? '');
  const c = lerCusto(linha?.custo ?? '');
  if (!q.ok || !c.ok) return null;
  return multiplicarArredondar(q.valor, c.valor, 4);
};

/**
 * D-PROD-551 — o total digitado não cabe exatamente em quantidade × unitário de 8 casas: diz o total que será
 * gravado. Vazio quando bate nos centavos, sem total digitado ou com "Sem custo".
 * @param {any} linha
 */
export const avisoDoTotalDaLinha = (linha) => {
  if (linha?.custo_zero) return '';
  const tt = lerTotal(linha?.total ?? '');
  const gravado = totalGravadoDaLinha(linha);
  if (!tt.ok || gravado == null) return '';
  if (arredondar(tt.valor, 2) === arredondar(gravado, 2)) return '';
  return t("inventory.seraGravadoOValorUnitarioEGravado", "Será gravado {{gravado}}: o valor unitário é gravado com 8 casas.", { gravado: formatarReais(gravado) });
};

/**
 * Confere o formulário. `{ erros, ok }`: `erros` do cabeçalho por campo (`motivo`, `data_entrada`, `fornecedor`,
 * `documento_numero`, `itens`) e de cada linha como `itens.<i>.<campo>`, em português. @param {any} form @param {string} hoje
 */
export const validarFormularioEntrada = (form, hoje) => {
  /** @type {Record<string, string>} */
  const erros = {};
  if (!form.motivo?.id) erros.motivo = t("inventory.escolhaOMotivoDaEntrada", "Escolha o motivo da entrada.");
  if (!form.data_entrada) erros.data_entrada = t("inventory.informeAData", "Informe a data.");
  else if (form.data_entrada > hoje) erros.data_entrada = t("inventory.aDataNaoPodeSerPosteriorA", "A data não pode ser posterior a hoje.");
  if (ehImplantacao(form)) {
    if (form.fornecedor?.id) erros.fornecedor = t("inventory.oSaldoDeImplantacaoNaoTemFornecedor", "O saldo de implantação não tem fornecedor.");
    if (tamanho(form.documento_numero)) erros.documento_numero = t("inventory.oSaldoDeImplantacaoNaoTemDocumento", "O saldo de implantação não tem documento.");
  }
  const itens = Array.isArray(form.itens) ? form.itens : [];
  if (!itens.length) erros.itens = t("inventory.incluaAoMenosUmProduto", "Inclua ao menos um produto.");
  if (itens.length > MAX_ITENS_ENTRADA) erros.itens = t("inventory.noMaximoProdutosPorEntrada", "No máximo {{MAX_ITENS_ENTRADA}} produtos por entrada.", { MAX_ITENS_ENTRADA });
  itens.forEach((/** @type {any} */ l, i) => {
    const p = `itens.${i}.`;
    if (!l.produto?.id) erros[`${p}produto`] = t("inventory.escolhaOProduto2", "Escolha o produto.");
    if (!l.deposito?.id) erros[`${p}deposito`] = t("inventory.escolhaODeposito", "Escolha o depósito.");
    if (!l.unidade) erros[`${p}unidade`] = t("inventory.escolhaAUnidade", "Escolha a unidade.");
    const quantidade = lerDecimal(l.quantidade);
    if (!quantidade.ok) erros[`${p}quantidade`] = quantidade.motivo === 'vazio' ? t("inventory.informeAQuantidade", "Informe a quantidade.") : t("inventory.quantidadeInvalidaAte4CasasDecimais", "Quantidade inválida (até 4 casas decimais).");
    else if (ehZeroCanonico(quantidade.valor)) erros[`${p}quantidade`] = t("inventory.aQuantidadeDeveSerMaiorQueZero", "A quantidade deve ser maior que zero.");
    if (!l.custo_zero) {
      const custo = lerCusto(l.custo);
      const digitado = l.origem_valor === 'total' ? lerTotal(l.total) : null;
      if (digitado && !digitado.ok && digitado.motivo !== 'vazio') erros[`${p}total`] = t("common.valorInvalidoAteCasasDecimais", "Valor inválido (até {{casas}} casas decimais).", { casas: LIMITES_TOTAL.casas });
      else if (!custo.ok) erros[`${p}custo`] = custo.motivo === 'vazio' ? t("inventory.informeOValorUnitarioOuMarqueSem", "Informe o valor unitário ou marque \"Sem custo\".") : t("inventory.valorInvalidoAte8CasasDecimais", "Valor inválido (até 8 casas decimais).");
      else if (ehZeroCanonico(custo.valor)) {
        // D-PROD-551: total digitado > 0 que dá unitário 0,0000 (quantidade grande) não é "valor zero".
        const total = lerTotal(l.total);
        erros[`${p}custo`] = total.ok && !ehZeroCanonico(total.valor)
          ? t("inventory.oTotalDaMenosDePorUnidade", "O total dá menos de {{valor}} por unidade (o valor unitário é gravado com 8 casas): confira o total ou lance noutra unidade.", { valor: comSimbolo(numeroNaTela(0.00000001, { maximumFractionDigits: 8 })) })
          : t("inventory.valorZeroSoComSemCustoMarcado2", "Valor zero só com \"Sem custo\" marcado.");
      }
    }
    if (tamanho(l.lote) > TAMANHO_LOTE) erros[`${p}lote`] = t("inventory.noMaximoCaracteres2", "No máximo {{TAMANHO_LOTE}} caracteres.", { TAMANHO_LOTE });
    // D-PROD-282: produto com controle de lote exige o lote (e a validade, se controla).
    else if (l.produto?.controla_lote && !tamanho(l.lote)) erros[`${p}lote`] = t("inventory.esteProdutoControlaLoteInformeOLote", "Este produto controla lote: informe o lote.");
    if (l.produto?.controla_validade && !l.validade) erros[`${p}validade`] = t("inventory.esteProdutoControlaValidadeInformeAValidade", "Este produto controla validade: informe a validade.");
    if (l.validade && !ehDiaIso(l.validade)) erros[`${p}validade`] = t("inventory.dataDeValidadeInvalida", "Data de validade inválida.");
    // D-PROD-574: o mesmo produto no mesmo depósito pode repetir em outra linha (outro lote, validade ou custo).
  });
  // D-PROD-580: as despesas (o saldo de implantação não tem despesas).
  const despesas = Array.isArray(form.despesas) ? form.despesas : [];
  if (ehImplantacao(form) && despesas.length) erros.despesas = t("inventory.oSaldoDeImplantacaoNaoTemDespesas", "O saldo de implantação não tem despesas.");
  else Object.assign(erros, validarDespesas(despesas));
  Object.assign(erros, errosDosAjustes(form));
  return { erros, ok: Object.keys(erros).length === 0 };
};

/** Corpo do POST (decimais como TEXTO canônico). @param {string} empresaId @param {any} form @param {string} operationId */
export const montarCorpoEntrada = (empresaId, form, operationId) => {
  const texto = (/** @type {string} */ t) => (tamanho(t) ? String(t).trim() : null);
  const implantacao = ehImplantacao(form);
  return {
    empresa_id: empresaId,
    operation_id: operationId,
    motivo_id: form.motivo.id,
    data_entrada: form.data_entrada,
    fornecedor_id: implantacao ? null : (form.fornecedor?.id ?? null),
    documento_numero: implantacao ? null : texto(form.documento_numero),
    centro_custo_id: form.centro_custo?.id ?? null,
    centro_resultado_id: form.centro_resultado?.id ?? null,
    observacao: texto(form.observacao),
    itens: form.itens.map((/** @type {any} */ l) => ({
      produto_id: l.produto.id,
      local_estoque_id: l.deposito.id,
      unidade: l.unidade,
      quantidade: /** @type {any} */ (lerDecimal(l.quantidade)).valor,
      custo_unitario: l.custo_zero ? '0' : /** @type {any} */ (lerCusto(l.custo)).valor,
      ...(l.custo_zero ? { custo_zero: true } : {}),
      lote_fabricante: texto(l.lote),
      data_validade: l.validade || null,
      // D-PROD-672: só na linha com ajuste (já no formato do corpo: `{ tipo, valor }` ou `{ tipo, percentual }`).
      ...(!implantacao && !l.custo_zero && l.desconto ? { desconto: l.desconto } : {}),
      ...(!implantacao && !l.custo_zero && l.acrescimo ? { acrescimo: l.acrescimo } : {}),
    })),
    // D-PROD-580: só com despesa (sem nenhuma, o corpo é o de sempre).
    ...(!implantacao && Array.isArray(form.despesas) && form.despesas.length ? { despesas: corpoDasDespesas(form.despesas) } : {}),
    // D-PROD-672: só com ajuste geral.
    ...(!implantacao && form.desconto_geral ? { desconto_geral: form.desconto_geral } : {}),
    ...(!implantacao && form.acrescimo_geral ? { acrescimo_geral: form.acrescimo_geral } : {}),
  };
};

// ─── edição completa (D-PROD-271) ──────────────────────────────────────────

/**
 * O produto de uma linha GRAVADA (entrada ou saída), para a edição: a unidade de estoque real (D-PROD-371) e, quando a
 * linha foi lançada noutra unidade, essa unidade com o fator GRAVADO (o SACO legado de produto em kg vira o peso do
 * saco, como antes). @param {any} i
 */
export const produtoDaLinhaGravada = (i) => {
  const estoque = siglaDeEstoque(i?.unidade_estoque);
  const unidade = String(i?.unidade ?? '');
  const sacoLegado = unidade === 'SACO' && estoque === 'KG';
  return {
    id: String(i.produto_id),
    rotulo: String(i.produto_nome ?? ''),
    unidade_estoque: estoque,
    peso_por_saco_kg: sacoLegado ? (i.fator_kg ?? null) : null,
    unidades_conversao: unidade && unidade !== estoque && !sacoLegado && i.fator_kg ? [{ sigla: unidade, operacao: 'MULTIPLICA', fator: String(i.fator_kg), ativa: true }] : [],
  };
};

/** @param {any} id @param {any} nome */
const opcaoOuNada = (id, nome) => (id ? { id: String(id), rotulo: String(nome ?? '') } : null);

/**
 * D-PROD-271 — o formulário do "Novo movimento" preenchido com a versão VIGENTE de uma entrada (o detalhe do
 * servidor), para a edição completa. Decimais canônicos viram texto de campo ("1500.0000" → "1500", "3.4000" →
 * "3,4"). O produto em saco traz o peso do saco pelo fator da linha (para a unidade "Sacos" continuar oferecida).
 * @param {any} e detalhe da entrada
 */
export const formularioDaEntrada = (e) => {
  const itens = (Array.isArray(e?.itens) ? e.itens : []).map((/** @type {any} */ i) => ({
    ...linhaVaziaEntrada(),
    produto: produtoDaLinhaGravada(i),
    deposito: { id: String(i.local_estoque_id), rotulo: String(i.local_estoque_nome ?? '') },
    unidade: String(i.unidade ?? ''),
    quantidade: i.quantidade != null ? paraCampo(i.quantidade) : '',
    custo: i.custo_zero || i.custo_unitario == null ? '' : paraCampo(i.custo_unitario),
    total: i.custo_zero || i.valor_total == null ? '' : paraCampo(i.valor_total),
    custo_zero: Boolean(i.custo_zero),
    lote: String(i.lote_fabricante ?? ''),
    validade: String(i.data_validade ?? ''),
    // D-PROD-672: o desconto e o acréscimo gravados seguem na versão nova (a edição não os perde).
    ...(i.desconto ? { desconto: i.desconto } : {}),
    ...(i.acrescimo ? { acrescimo: i.acrescimo } : {}),
  }));
  return {
    motivo: e?.motivo_id ? { id: String(e.motivo_id), nome: rotuloDoMotivo(e), natureza: String(e.motivo ?? MOTIVO_ENTRADA) } : null,
    data_entrada: String(e?.data_entrada ?? ''),
    fornecedor: opcaoOuNada(e?.fornecedor_id, e?.fornecedor_nome),
    documento_numero: String(e?.documento_numero ?? ''),
    centro_custo: opcaoOuNada(e?.centro_custo_id, e?.centro_custo_nome),
    centro_resultado: opcaoOuNada(e?.centro_resultado_id, e?.centro_resultado_nome),
    observacao: String(e?.observacao ?? ''),
    itens: itens.length ? itens : [linhaVaziaEntrada()],
    despesas: despesasDaEntrada(e), // D-PROD-580
    ...(e?.desconto_geral ? { desconto_geral: e.desconto_geral } : {}), // D-PROD-672
    ...(e?.acrescimo_geral ? { acrescimo_geral: e.acrescimo_geral } : {}),
  };
};

/** O motivo da edição (≥ 3 caracteres): a mensagem do que falta, ou `null`. @param {string} texto */
export const erroDoMotivoDaEdicao = (texto) =>
  tamanho(texto) < MOTIVO_ACAO_MINIMO ? t("inventory.informeOMotivoDaEdicaoAoMenos", "Informe o motivo da edição (ao menos {{MOTIVO_ACAO_MINIMO}} caracteres).", { MOTIVO_ACAO_MINIMO }) : null;

/**
 * D-PROD-721 — os ajustes na edição vão SEMPRE, mesmo vazios (`null` tira o que havia): a edição troca o documento
 * inteiro e o servidor recusa a que deixa de fora um ajuste gravado (D-PROD-670). @param {any} form
 */
const ajustesDaEdicao = (form) => {
  const vale = !ehImplantacao(form);
  const corpo = montarCorpoEntrada('', form, '');
  return {
    itens: corpo.itens.map((/** @type {any} */ item) => ({ desconto: null, acrescimo: null, ...item })),
    desconto_geral: vale ? (form.desconto_geral ?? null) : null,
    acrescimo_geral: vale ? (form.acrescimo_geral ?? null) : null,
  };
};

/**
 * D-PROD-271 — corpo do PATCH de SUBSTITUIÇÃO: o MESMO corpo da criação (`montarCorpoEntrada`: a versão nova
 * completa; opcional vazio vai `null`) + a versão lida e o motivo da edição.
 * @param {string} empresaId @param {any} form @param {{ versao: number, motivoEdicao: string }} edicao @param {string} operationId
 */
export const montarCorpoEdicaoEntrada = (empresaId, form, edicao, operationId) => ({
  ...montarCorpoEntrada(empresaId, form, operationId),
  // D-PROD-580: na edição a lista vai sempre (vazia tira as despesas que havia).
  despesas: ehImplantacao(form) ? [] : corpoDasDespesas(form.despesas),
  ...ajustesDaEdicao(form),
  versao: edicao.versao,
  motivo_edicao: String(edicao.motivoEdicao ?? '').trim(),
});

/** `operation_id` estável enquanto o conteúdo é o mesmo (reenvio sem resposta = replay), novo quando muda. @param {string} [prefixo] */
export const chaveDeOperacao = (prefixo = 'ent') =>
  typeof crypto !== 'undefined' && crypto.randomUUID ? `${prefixo}-${crypto.randomUUID()}` : `${prefixo}-${Date.now()}-${Math.random().toString(16).slice(2)}`;

// ─── transferência ─────────────────────────────────────────────────────────

/** @param {string} hoje */
export const formularioVazioTransferencia = (hoje) => ({
  data: hoje,
  produto: /** @type {null | { id: string, rotulo: string, unidade_estoque: string, controla_lote?: boolean, unidades_conversao?: any[], peso_por_saco_kg?: any }} */ (null),
  origem: /** @type {null | { id: string, rotulo: string }} */ (null),
  destino: /** @type {null | { id: string, rotulo: string }} */ (null),
  quantidade: '',
  // D-PROD-310: a unidade da quantidade ('' = a de estoque; ou a sigla de uma conversão do produto).
  unidade: '',
  observacao: '',
  // D-PROD-421: os produtos (uma linha cada); o produto/quantidade/unidade de cima ficam só para as regras de um produto.
  itens: /** @type {any[]} */ ([linhaVaziaTransferencia()]),
});

let sequenciaTransf = 0;
/**
 * D-PROD-421 — uma linha de produto da transferência (a transferência leva vários produtos entre os mesmos dois
 * depósitos, como a entrada). A `chave` é só da tela.
 */
export const linhaVaziaTransferencia = () => ({
  chave: `t${++sequenciaTransf}`,
  produto: /** @type {null | { id: string, rotulo: string, unidade_estoque: string, controla_lote?: boolean, unidades_conversao?: any[], peso_por_saco_kg?: any }} */ (null),
  quantidade: '',
  unidade: '',
  lotes: /** @type {any} */ (null),
  confirmaVencido: false,
});
/** D-PROD-421: no máximo tantos produtos numa transferência (o mesmo teto do servidor). */
export const MAX_ITENS_TRANSFERENCIA = 50;

/** A linha vista como o formulário de um produto só (as regras de sempre: unidade, lotes, conta). @param {any} form @param {any} linha */
export const transferenciaDaLinha = (form, linha) => ({ ...form, ...linha, itens: undefined });

/**
 * D-PROD-417/419 — o formulário da transferência a partir de uma linha de Movimentos (qualquer perna), para "Editar" (a
 * data do lançamento) e "Duplicar" (`hoje`). A observação e a unidade digitada vêm juntas; se a conversão mudou no cadastro
 * (ou saiu dele), a quantidade vai na unidade de estoque, como o movimento guarda.
 * @param {any} m a linha da lista @param {string} dia a data do formulário (AAAA-MM-DD)
 */
export const formularioDaTransferencia = (m, dia) => {
  const deMovimento = (/** @type {any} */ x) => {
    // D-PROD-550: a unidade de estoque e o lote do cadastro (UN, SC, LT…; antes só L ou KG, e o lote sumia na edição).
    const produto = x?.produto_id
      ? {
          id: String(x.produto_id),
          rotulo: String(x.produto_nome ?? ''),
          unidade_estoque: x?.produto_unidade_estoque ? siglaDeEstoque(x.produto_unidade_estoque) : String(x.unidade ?? '').toUpperCase().startsWith('L') ? 'L' : 'KG',
          controla_lote: x?.produto_controla_lote === true,
          unidades_conversao: Array.isArray(x.produto_unidades_conversao) ? x.produto_unidades_conversao : [],
          peso_por_saco_kg: x.produto_peso_por_saco_kg ?? null,
        }
      : null;
    return { ...linhaVaziaTransferencia(), produto, ...quantidadeDigitada(x, produto) };
  };
  // D-PROD-421: o documento (lista por documento) traz os produtos em `itens`; a linha da lista por produto, um só.
  const itens = Array.isArray(m?.itens) && m.itens.length ? m.itens.map(deMovimento) : [deMovimento(m)];
  return {
    ...formularioVazioTransferencia(dia),
    origem: m?.local_origem_id ? { id: String(m.local_origem_id), rotulo: String(m.local_origem ?? '') } : null,
    destino: m?.local_destino_id ? { id: String(m.local_destino_id), rotulo: String(m.local_destino ?? '') } : null,
    observacao: String(m?.observacao ?? ''),
    itens,
  };
};

/** A quantidade como a pessoa digitou ("10 SACO"), se a conversão de hoje ainda dá a mesma do estoque. @param {any} x @param {any} produto */
const quantidadeDigitada = (x, produto) => {
  const unidade = String(x?.unidade_lancamento ?? '');
  const convertida = unidade && x.quantidade_lancamento != null ? emUnidadeDeEstoque(produto, unidade, String(x.quantidade_lancamento)) : null;
  if (convertida != null && paraUnidades(convertida, 4) === paraUnidades(String(x.quantidade ?? '0'), 4)) return { quantidade: paraCampo(String(x.quantidade_lancamento)), unidade };
  return { quantidade: x?.quantidade ? paraCampo(String(x.quantidade)) : '', unidade: '' };
};

/**
 * O formulário para EDITAR a transferência: o de cima com os lotes de onde ela saiu já escolhidos. `gravadas` diz o que
 * volta à origem quando a antiga é desfeita (`devolvidosDaEdicao`).
 * @param {any} m @param {string} dia
 */
export const formularioDaEdicaoDaTransferencia = (m, dia) => {
  const form = formularioDaTransferencia(m, dia);
  const movimentos = Array.isArray(m?.itens) && m.itens.length ? m.itens : [m];
  const gravadas = movimentos.map((/** @type {any} */ x) => linhaGravadaDe(x, m?.local_origem_id));
  const itens = form.itens.map((/** @type {any} */ l, /** @type {number} */ i) => {
    if (!l.produto?.controla_lote || !gravadas[i].lotes.length) return l;
    const linha = { ...l, gravada: gravadas[i] };
    return { ...linha, ...lotesNaQuantidade({ ...linha, lotes: null, lotes_ajustados: null }) };
  });
  return { ...form, itens, gravadas };
};

/**
 * Enquanto a pessoa não mexe nos lotes, os da transferência editada acompanham a quantidade da linha. Devolve o que muda na
 * linha ({} = nada: outra escolha, ou quantidade ainda por digitar). @param {any} linha
 */
export const lotesNaQuantidade = (linha) => {
  if (!linha?.gravada?.lotes?.length || (linha.lotes ?? null) !== (linha.lotes_ajustados ?? null)) return {};
  const total = Number(quantidadeDaTransferencia(linha).quantidade ?? 0);
  if (!(total > 0)) return {};
  const lotes = escolhaDosGravados(linha.gravada.lotes, total);
  return { lotes, lotes_ajustados: lotes };
};

/**
 * D-PROD-421 — a validação da transferência de vários produtos: o cabeçalho (data, origem, destino) uma vez e, por
 * linha, as regras de sempre (produto, quantidade, unidade, lotes), com o erro em `linha-<k>-<campo>`. O mesmo produto
 * pode vir em várias linhas (D-PROD-574).
 * @param {any} form @param {string} hoje
 */
export const validarTransferenciaVarios = (form, hoje) => {
  /** @type {Record<string, string>} */
  const erros = {};
  const itens = Array.isArray(form?.itens) ? form.itens : [];
  if (!itens.length) erros.itens = t("inventory.incluaPeloMenosUmProduto", "Inclua pelo menos um produto.");
  else if (itens.length > MAX_ITENS_TRANSFERENCIA) erros.itens = t("inventory.noMaximoProdutosPorTransferencia", "No máximo {{MAX_ITENS_TRANSFERENCIA}} produtos por transferência.", { MAX_ITENS_TRANSFERENCIA });
  itens.forEach((/** @type {any} */ linha, /** @type {number} */ k) => {
    const { erros: e } = validarTransferencia(transferenciaDaLinha(form, linha), hoje);
    for (const campo of ['data', 'origem', 'destino']) if (e[campo]) erros[campo] = e[campo];
    for (const campo of ['produto', 'quantidade', 'lotes']) if (e[campo]) erros[`linha-${k}-${campo}`] = e[campo];
  });
  return { erros, ok: Object.keys(erros).length === 0 };
};

/**
 * D-PROD-421 — o corpo do comando de vários produtos: o cabeçalho e, por linha, o produto, a quantidade (como no
 * comando de um produto), os lotes escolhidos e a unidade de conversão.
 * @param {any} form @param {string} operationId
 */
export const dadosDaTransferenciaVarios = (form, operationId) => {
  const itens = (form.itens ?? []).map((/** @type {any} */ linha) => {
    const d = dadosDaTransferencia(transferenciaDaLinha(form, linha), '');
    return {
      produto_id: d.produtoId,
      quantidade: d.quantidade,
      ...(d.lotes ? { lotes: d.lotes } : {}),
      ...(d.unidadeLancamento ? { unidade_lancamento: d.unidadeLancamento, quantidade_lancamento: d.quantidadeLancamento } : {}),
    };
  });
  return {
    operationId,
    origemId: form.origem.id,
    destinoId: form.destino.id,
    data: form.data || null,
    observacao: tamanho(form.observacao) ? String(form.observacao).trim() : null,
    itens,
  };
};

/**
 * D-PROD-310 — a quantidade da transferência na unidade de ESTOQUE (texto canônico) e a unidade de conversão escolhida
 * (null na de estoque). `null` na quantidade se ainda não dá para saber.
 * @param {any} form
 * @returns {{ quantidade: string|null, unidade: string|null, digitada: string|null }}
 */
export const quantidadeDaTransferencia = (form) => {
  const q = lerDecimal(form?.quantidade ?? '');
  const estoque = unidadeEstoqueDe(form?.produto);
  const unidade = form?.unidade && form.unidade !== estoque && unidadesDoProduto(form?.produto).some((u) => u.value === form.unidade) ? String(form.unidade) : null;
  if (!q.ok || !q.valor) return { quantidade: null, unidade, digitada: null };
  return { quantidade: unidade ? emUnidadeDeEstoque(form.produto, unidade, q.valor) : q.valor, unidade, digitada: q.valor };
};

/** @param {any} form @param {string} hoje */
export const validarTransferencia = (form, hoje) => {
  /** @type {Record<string, string>} */
  const erros = {};
  if (!form.data) erros.data = t("inventory.informeAData", "Informe a data.");
  else if (form.data > hoje) erros.data = t("inventory.aDataNaoPodeSerPosteriorA", "A data não pode ser posterior a hoje.");
  if (!form.produto?.id) erros.produto = t("inventory.escolhaOProduto2", "Escolha o produto.");
  if (!form.origem?.id) erros.origem = t("inventory.escolhaODepositoDeOrigem", "Escolha o depósito de origem.");
  if (!form.destino?.id) erros.destino = t("inventory.escolhaODepositoDeDestino", "Escolha o depósito de destino.");
  else if (form.origem?.id && form.origem.id === form.destino.id) erros.destino = t("inventory.oDestinoTemDeSerOutroDeposito", "O destino tem de ser outro depósito.");
  const q = lerDecimal(form.quantidade);
  if (!q.ok) erros.quantidade = q.motivo === 'vazio' ? t("inventory.informeAQuantidade", "Informe a quantidade.") : t("inventory.quantidadeInvalidaAte4CasasDecimais", "Quantidade inválida (até 4 casas decimais).");
  else if (ehZeroCanonico(q.valor)) erros.quantidade = t("inventory.aQuantidadeDeveSerMaiorQueZero", "A quantidade deve ser maior que zero.");
  else {
    // D-PROD-310: numa unidade de conversão, a conta para a unidade de estoque tem de dar mais que zero.
    const tt = quantidadeDaTransferencia(form);
    if (tt.unidade && (tt.quantidade == null || ehZeroCanonico(tt.quantidade))) erros.quantidade = (unidadeEstoqueDe(form.produto) === 'L' ? t("inventory.aQuantidadeEmLitros4CasasDa", "A quantidade em litros (4 casas) dá zero.") : t("inventory.aQuantidadeEm4CasasDaZero", "A quantidade em {{produto}} (4 casas) dá zero.", { produto: rotuloEstoque(unidadeEstoqueDe(form.produto)) }));
  }
  // D-PROD-282: produto com lote — a escolha tem de fechar e o lote vencido, ser confirmado.
  if (form.produto?.controla_lote && form.erroLote) erros.lotes = form.erroLote;
  return { erros, ok: Object.keys(erros).length === 0 };
};

/**
 * Dados do comando (a quantidade vai como número: o comando de transferência recebe número). D-PROD-310: numa unidade
 * de conversão, a quantidade vai na unidade de estoque (a conta que a tela mostrou, que o servidor confere) junto da
 * unidade e da quantidade digitada.
 * @param {any} form @param {string} operationId
 * @returns {{ operationId: string, produtoId: string, origemId: string, destinoId: string, quantidade: number, data: string|null, observacao: string|null,
 *   unidadeLancamento?: string, quantidadeLancamento?: string, lotes?: Array<{ estoque_lote_nota_id: string, quantidade: string }> }}
 */
export const dadosDaTransferencia = (form, operationId) => {
  const t = quantidadeDaTransferencia(form);
  return {
    operationId,
    produtoId: form.produto.id,
    origemId: form.origem.id,
    destinoId: form.destino.id,
    quantidade: t.unidade ? Number(t.quantidade) : Number(/** @type {any} */ (lerDecimal(form.quantidade)).valor),
    data: form.data || null,
    observacao: tamanho(form.observacao) ? String(form.observacao).trim() : null,
    // D-PROD-282: só com escolha manual (sem ela, FEFO no servidor).
    ...corpoDosLotes({ ...form, unidade: 'KG', deposito: form.origem }),
    // D-PROD-310: só com uma unidade de conversão escolhida (sem ela, os dados de sempre).
    ...(t.unidade && t.digitada ? { unidadeLancamento: t.unidade, quantidadeLancamento: t.digitada } : {}),
  };
};

// ─── apresentação ───────────────────────────────────────────────────────────

/**
 * As linhas da entrada por versão (D-PROD-271): `itens` são as da versão mostrada (as vigentes; na excluída, as da
 * última versão, encerradas pela exclusão) e `anteriores` as versões substituídas por edições, da mais nova para a
 * mais antiga (`revisao` = a revisão em que a versão nasceu).
 * @param {any} e
 * @returns {{ itens: any[], anteriores: Array<{ revisao: number, itens: any[] }> }}
 */
export const versoesDaEntrada = (e) => {
  const vigentes = Array.isArray(e?.itens) ? e.itens : [];
  const historico = Array.isArray(e?.itens_historico) ? e.itens_historico : [];
  const fim = (/** @type {any} */ i) => Number(i?.revisao_fim ?? 0);
  const ultima = historico.reduce((/** @type {number} */ m, /** @type {any} */ i) => Math.max(m, fim(i)), 0);
  const itens = vigentes.length ? vigentes : historico.filter((/** @type {any} */ i) => fim(i) === ultima);
  /** @type {Map<number, any[]>} */
  const grupos = new Map();
  for (const i of historico) {
    if (itens.includes(i)) continue;
    const r = Number(i?.revisao_inicio ?? 0);
    grupos.set(r, [...(grupos.get(r) ?? []), i]);
  }
  const anteriores = [...grupos.entries()].sort((a, b) => b[0] - a[0]).map(([revisao, linhas]) => ({ revisao, itens: linhas }));
  return { itens, anteriores };
};

/** Itens da entrada (os vigentes; a excluída mostra os da última versão). @param {any} e */
export const itensParaMostrar = (e) => versoesDaEntrada(e).itens;

/**
 * Rótulo de um evento do histórico (entrada e saída). D-PROD-271: a edição com substituição diz que os lançamentos
 * de estoque foram refeitos; a de observação segue "Editada".
 * @param {{ tipo?: string, modo?: string|null }} v
 */
export const rotuloDoEventoEstoque = (v) => {
  if (v?.tipo === 'EDICAO' && v?.modo === 'SUBSTITUICAO') return t("inventory.editadoLancamentosRefeitos", "Editado (lançamentos refeitos)");
  return /** @type {Record<string, string>} */ ({ CONFIRMACAO: t("inventory.lancada", "Lançada"), EDICAO: t("inventory.editada", "Editada"), EXCLUSAO: t("inventory.excluida", "Excluída") })[String(v?.tipo)] ?? String(v?.tipo ?? '');
};

/** Nome do motivo (do cadastro) ou, sem ele, a natureza. @param {any} e */
export const rotuloDoMotivo = (e) => String(e?.motivo_nome ?? ROTULO_NATUREZA[/** @type {keyof typeof ROTULO_NATUREZA} */ (e?.motivo)] ?? e?.motivo ?? '');

/** @param {any} e */
export const valorTotalDaEntrada = (e) => {
  const itens = itensParaMostrar(e);
  if (!itens.length) return '';
  try {
    const soma = itens.reduce((/** @type {bigint} */ s, /** @type {any} */ i) => s + paraUnidades(i.valor_total ?? '0', 4), 0n);
    return formatarReais(deUnidades(soma, 4));
  } catch {
    return '';
  }
};

/** @param {any} item */
export const quantidadeDoItem = (item) => formatarQtd(item.quantidade_estoque, item.unidade_estoque);
/** @param {string|null|undefined} dia */
export const formatarValidade = (dia) => (dia ? formatarDia(dia) : '');

/** Quando a recusa foi a de uma regra de dependência da exclusão (`details.reason`). */
const DEPENDENCIA = /** @type {Record<string, string>} */ ({
  get camada_consumida() { return t("inventory.oEstoqueDestaEntradaJaFoiUsado2", "O estoque desta entrada já foi usado (venda, abastecimento, atividade, transferência ou suplementação)."); },
  get consumo_estornado() { return t("inventory.oEstoqueDestaEntradaJaFoiUsado", "O estoque desta entrada já foi usado em uma baixa que depois foi cancelada."); },
  get camada_citada_em_baixa() { return t("inventory.oEstoqueDestaEntradaJaApareceEm", "O estoque desta entrada já aparece em uma baixa."); },
  get custo_reavaliado() { return t("inventory.oCustoDoEstoqueDesteProdutoJa", "O custo do estoque deste produto já foi recalculado por uma baixa."); },
  get prova_indeterminada() { return t("inventory.haMovimentosDemaisParaProvarQueEste", "Há movimentos demais para provar que este estoque nunca foi usado."); },
});

/** Recusas de campo da entrada (`details.reason`). */
const INVALIDA = /** @type {Record<string, string>} */ ({
  get peso_por_saco_ausente() { return t("inventory.oProdutoNaoTemOPesoDo", "O produto não tem o peso do saco cadastrado: informe em quilos."); },
  get unidade_incompativel() { return t("inventory.aUnidadeEscolhidaNaoCombinaComO", "A unidade escolhida não combina com o estoque do produto."); },
  get data_futura() { return t("inventory.aDataDaEntradaEPosteriorA", "A data da entrada é posterior a hoje na fazenda."); },
  get produto_inativo() { return t("inventory.oProdutoEstaInativo", "O produto está inativo."); },
  get produto_inexistente() { return t("inventory.oProdutoNaoExisteNestaFazenda", "O produto não existe nesta fazenda."); },
  get motivo_inexistente() { return t("inventory.oMotivoNaoExisteMaisEscolhaOutro", "O motivo não existe mais. Escolha outro."); },
  get motivo_inativo() { return t("inventory.oMotivoEstaInativoEscolhaOutroOu", "O motivo está inativo. Escolha outro ou reative-o em \"Motivos\"."); },
  get fornecedor_inexistente() { return t("inventory.oFornecedorNaoExisteNestaFazenda", "O fornecedor não existe nesta fazenda."); },
  get fornecedor_inativo() { return t("inventory.oFornecedorEstaInativo", "O fornecedor está inativo."); },
  get fornecedor_sem_papel() { return t("inventory.oParceiroEscolhidoNaoTemOPapel", "O parceiro escolhido não tem o papel de fornecedor."); },
  get centro_custo_inexistente() { return t("inventory.oCentroDeCustoNaoExisteNesta", "O centro de custo não existe nesta fazenda."); },
  get centro_custo_inativo() { return t("inventory.oCentroDeCustoEstaInativo", "O centro de custo está inativo."); },
  get centro_resultado_inexistente() { return t("inventory.oCentroDeResultadoNaoExisteNesta", "O centro de resultado não existe nesta fazenda."); },
  get centro_resultado_inativo() { return t("inventory.oCentroDeResultadoEstaInativo", "O centro de resultado está inativo."); },
  get implantacao_sem_fornecedor() { return t("inventory.oSaldoDeImplantacaoNaoTemFornecedor", "O saldo de implantação não tem fornecedor."); },
  get implantacao_sem_documento() { return t("inventory.oSaldoDeImplantacaoNaoTemDocumento", "O saldo de implantação não tem documento."); },
  get par_duplicado() { return t("inventory.oMesmoProdutoApareceDuasVezesNo2", "O mesmo produto aparece duas vezes no mesmo depósito: some as quantidades."); },
  // D-PROD-580: as despesas (D-PROD-576).
  get implantacao_sem_despesas() { return t("inventory.oSaldoDeImplantacaoNaoTemDespesas", "O saldo de implantação não tem despesas."); },
  get despesa_zero() { return t("inventory.oValorDaDespesaDeveSerMaior", "O valor da despesa deve ser maior que zero."); },
  get tipo_despesa() { return t("inventory.escolhaOTipoDaDespesa", "Escolha o tipo da despesa."); },
  get criterio() { return t("inventory.escolhaComoADespesaERateada", "Escolha como a despesa é rateada."); },
  // D-PROD-721: desconto e acréscimo.
  get ajuste_em_custo_zero() { return t("inventory.aLinhaSemCustoNaoTemDesconto", "A linha \"Sem custo\" não tem desconto nem acréscimo."); },
  get implantacao_sem_ajustes() { return t("inventory.oSaldoDeImplantacaoNaoTemDesconto", "O saldo de implantação não tem desconto nem acréscimo."); },
  get ajuste_geral_sem_linha() { return t("inventory.oDescontoEOAcrescimoGeraisPrecisam", "O desconto e o acréscimo gerais precisam de ao menos um produto com custo."); },
  get liquido_nao_positivo() { return t("inventory.oDescontoDeixaUmProdutoComValor", "O desconto deixa um produto com valor zero ou negativo: diminua o desconto."); },
  get ajustes_ausentes_na_edicao() { return t("inventory.aEntradaTemDescontoAcrescimoOuDespesa", "A entrada tem desconto, acréscimo ou despesa que esta tela não carregou. Feche e abra de novo."); },
  get quantidade_de_despesas() { return t("inventory.noMaximo20DespesasPorEntrada", "No máximo 20 despesas por entrada."); },
});

/**
 * Mensagem em português de um erro das Entradas, pelo CÓDIGO do servidor (a `message` do servidor nunca é exibida).
 * @param {unknown} erro @param {string} padrao
 */
export const mensagemErroEntrada = (erro, padrao) => {
  // D-PROD-273 (fatia 5): recusas da exclusão com recálculo (saldo negativo, contagem depois, inviável).
  const recalculo = mensagemRecusaRecalculo(erro);
  if (recalculo) return recalculo;
  const { code, field, reason, details } = lerErroGestao(erro);
  switch (code) {
    case 'ENTRADA_ESTOQUE_NOT_FOUND':
      return t("inventory.entradaNaoEncontradaNestaFazendaALista", "Entrada não encontrada nesta fazenda. A lista será atualizada.");
    case 'ENTRADA_ESTOQUE_INVALIDA':
      if (reason === 'nada_a_alterar') return t("inventory.nadaMudouNaObservacao", "Nada mudou na observação.");
      return t("inventory.nadaFoiGravado2", "{{INVALIDA}} Nada foi gravado.", { INVALIDA: INVALIDA[String(reason)] ?? t("inventory.aEntradaFoiRecusada", "A entrada foi recusada ({{field}}).", { field: field ?? t("inventory.dadosInvalidos", "dados inválidos") }) });
    case 'ENTRADA_ESTOQUE_CUSTO_ZERO':
      return t("inventory.valorZeroSoComSemCustoMarcado", "Valor zero só com \"Sem custo\" marcado. Nada foi gravado.");
    case 'ENTRADA_ESTOQUE_MOTIVO_IMUTAVEL':
      return t("inventory.oMotivoDaEntradaNuncaMudaExclua", "O motivo da entrada nunca muda: exclua a entrada e lance outra. Nada foi alterado.");
    case 'ENTRADA_ESTOQUE_IMPLANTACAO_COM_HISTORICO':
      if (reason === 'implantacao_ativa') return t("inventory.esteProdutoJaTemUmaImplantacaoAtiva", "Este produto já tem uma implantação ativa: corrija-a (exclua) em vez de lançar outra. Nada foi gravado.");
      return t("inventory.oSaldoDeImplantacaoSoValePara", "O saldo de implantação só vale para produto sem histórico de estoque, e este produto já teve movimento. Use outro motivo (Compra, Doação…). Nada foi gravado.");
    case 'ENTRADA_ESTOQUE_DEPENDENCIAS_FISICAS':
      return t("inventory.aEntradaNaoPodeSerExcluidaNada", "{{DEPENDENCIA}} A entrada não pode ser excluída. Nada foi alterado.", { DEPENDENCIA: DEPENDENCIA[String(reason)] ?? t("inventory.oEstoqueDestaEntradaNaoSeProva", "O estoque desta entrada não se prova intocado.") });
    case 'ENTRADA_ESTOQUE_STATUS_INVALIDO':
      return t("inventory.estaEntradaJaFoiExcluidaNadaFoi", "Esta entrada já foi excluída. Nada foi alterado.");
    case 'ENTRADA_ESTOQUE_VERSAO_CONFLITO':
      return t("inventory.aEntradaMudouDesdeQueFoiAberta2", "A entrada mudou desde que foi aberta. Feche e abra de novo. Nada foi alterado.");
    case 'ENTRADA_ESTOQUE_DOCUMENTO_CONFLITANTE':
      if (reason === 'documento_de_compra' || reason === 'documento_de_venda') {
        return (reason === 'documento_de_venda' ? t("inventory.esteDocumentoJaEstaEmUmLancamento", "Este documento já está em um lançamento de venda com produtos: a mercadoria entra por ele, não por entrada manual. Nada foi gravado.") : t("inventory.esteDocumentoJaEstaEmUmLancamento2", "Este documento já está em um lançamento de compra com produtos: a mercadoria entra por ele, não por entrada manual. Nada foi gravado."));
      }
      return t("inventory.jaExisteUmaEntradaConfirmadaComEste", "Já existe uma entrada confirmada com este documento. Nada foi gravado.");
    case 'ENTRADA_ESTOQUE_VINCULADA': // D-PROD-724
      return t("inventory.nadaFoiAlterado", "{{reason}} Nada foi alterado.", { reason: mensagemDoDocumentoLigado(reason, details, t("inventory.entradaMinusculo", "entrada")) });
    case 'ENTRADA_ESTOQUE_EDICAO_FISICA_NAO_SUPORTADA':
      return t("inventory.soAObservacaoSeEditaParaMudar2", "Só a observação se edita. Para mudar o resto, exclua a entrada e lance outra.");
    case 'MOTIVO_ENTRADA_DUPLICADO':
      return t("inventory.jaExisteUmMotivoComEsteNome", "Já existe um motivo com este nome. Nada foi gravado.");
    case 'MOTIVO_ENTRADA_PADRAO_FIXO':
      return t("inventory.oMotivoSaldoDeImplantacaoEFixo", "O motivo \"Saldo de implantação\" é fixo: não se renomeia nem se desativa.");
    case 'MOTIVO_ENTRADA_NOT_FOUND':
      return t("inventory.motivoNaoEncontradoAListaSeraAtualizada", "Motivo não encontrado. A lista será atualizada.");
    case 'OPERACAO_VALORES_INVALIDOS':
      if (reason === 'custo_negativo') return t("inventory.oValorNaoPodeSerNegativoNada", "O valor não pode ser negativo. Nada foi gravado.");
      if (reason === 'valor_excede_limite_estoque') return t("inventory.aQuantidadeOuOValorPassaDo2", "A quantidade ou o valor passa do limite do estoque. Nada foi gravado.");
      return t("inventory.quantidadeOuValorInvalidosNadaFoiGravado", "Quantidade ou valor inválidos. Nada foi gravado.");
    case 'ESTOQUE_LOCAL_INVALIDO':
      return t("inventory.oDepositoNaoExisteMaisOuEsta", "O depósito não existe mais ou está inativo. Nada foi gravado.");
    case 'ESTOQUE_SALDO_INSUFICIENTE':
      return t("inventory.naoHaSaldoSuficienteDesteProdutoNo", "Não há saldo suficiente deste produto no depósito de origem. Nada foi gravado.");
    case 'EMPRESA_FUSO_NAO_CONFIGURADO':
      return t("inventory.oFusoHorarioDaFazendaNaoEsta", "O fuso horário da fazenda não está configurado (Empresa). Nada foi gravado.");
    case 'IDEMPOTENCY_CONFLICT':
      return t("inventory.estaOperacaoJaFoiEnviadaComOutro", "Esta operação já foi enviada com outro conteúdo. Feche a janela e abra de novo. Nada foi gravado.");
    default:
      return getApiErrorMessage(erro, padrao);
  }
};

/** "Ureia no depósito Galpão insumos" da linha vigente citada pela recusa (`details.item_ordem`, 1-based). @param {Record<string, any>} details @param {any[]} vigentes */
const linhaVigenteCitada = (details, vigentes) => {
  const ordem = Number.isInteger(details?.item_ordem) ? details.item_ordem : null;
  const linha = ordem == null ? null : (vigentes.find((i) => i?.ordem === ordem) ?? vigentes[ordem - 1] ?? null);
  if (!linha) return '';
  const produto = linha.produto_nome ? String(linha.produto_nome) : t("inventory.oProduto", "o produto");
  return linha.local_estoque_nome ? t("inventory.produtoNoDeposito", "{{produto}} no depósito {{deposito}}", { produto, deposito: linha.local_estoque_nome }) : produto;
};

/** Causas de "algo mexeu depois" na EDIÇÃO (`details.reason` de ENTRADA_ESTOQUE_DEPENDENCIAS_FISICAS). */
const DEPENDENCIA_EDICAO = /** @type {Record<string, string>} */ ({
  get camada_consumida() { return t("inventory.jaFoiUsadoDepoisDestaEntradaPorOutroLancamento", "já foi usado depois desta entrada (venda, abastecimento, atividade, transferência ou suplementação)"); },
  get consumo_estornado() { return t("inventory.jaFoiUsadoDepoisDestaEntradaNumaBaixaCancelada", "já foi usado depois desta entrada, numa baixa que depois foi cancelada"); },
  get camada_citada_em_baixa() { return t("inventory.jaApareceNumaBaixaDepoisDestaEntrada", "já aparece numa baixa feita depois desta entrada"); },
  get custo_reavaliado() { return t("inventory.teveOCustoRecalculadoDepoisDestaEntrada", "teve o custo recalculado por uma baixa feita depois desta entrada"); },
  get prova_indeterminada() { return t("inventory.temMovimentosDemaisDepoisDestaEntrada", "tem movimentos demais para provar que nada mexeu nele depois desta entrada"); },
  get camada_inexistente() { return t("inventory.naoSeProvaIntocadoDepoisDestaEntrada", "não se prova intocado depois desta entrada"); },
  get estoque_ja_consumido() { return t("inventory.jaFoiUsadoDepoisDestaEntrada", "já foi usado depois desta entrada"); },
});

/**
 * D-PROD-271 — mensagem em português de uma recusa da EDIÇÃO COMPLETA da entrada (pelo código; a `message` do
 * servidor nunca aparece). `vigentes` são as linhas da versão que estava sendo editada (para dizer o produto e o
 * depósito em que algo mexeu depois). O resto cai nas mensagens da criação (`mensagemErroEntrada`).
 * @param {unknown} erro @param {string} padrao @param {any[]} [vigentes]
 */
export const mensagemErroEdicaoEntrada = (erro, padrao, vigentes = []) => {
  const { code, reason, details } = lerErroGestao(erro);
  switch (code) {
    case 'ENTRADA_ESTOQUE_DEPENDENCIAS_FISICAS': {
      const onde = linhaVigenteCitada(details, vigentes);
      const causa = DEPENDENCIA_EDICAO[String(reason)] ?? t("inventory.naoSeProvaIntocadoDepoisDestaEntrada", "não se prova intocado depois desta entrada");
      return (onde ? t("inventory.naoDaParaEditarOEstoqueDe", "Não dá para editar: o estoque de {{onde}} {{causa}}. Os lançamentos não foram refeitos. Nada foi alterado.", { onde, causa }) : t("inventory.naoDaParaEditarOEstoqueDesta", "Não dá para editar: o estoque desta entrada {{causa}}. Os lançamentos não foram refeitos. Nada foi alterado.", { causa }));
    }
    case 'ENTRADA_ESTOQUE_INVALIDA':
      if (reason === 'nada_a_alterar') return t("inventory.nadaMudouNaEntradaAltereAlgumCampo", "Nada mudou na entrada: altere algum campo antes de salvar.");
      return mensagemErroEntrada(erro, padrao);
    case 'ENTRADA_ESTOQUE_STATUS_INVALIDO':
      return t("inventory.estaEntradaNaoPodeMaisSerEditada", "Esta entrada não pode mais ser editada (já foi excluída). Nada foi alterado.");
    case 'ENTRADA_ESTOQUE_VERSAO_CONFLITO':
      return t("inventory.aEntradaMudouDesdeQueFoiAberta", "A entrada mudou desde que foi aberta (outra edição ou exclusão). Feche e abra de novo. Nada foi alterado.");
    case 'ESTOQUE_SALDO_INSUFICIENTE':
      return t("inventory.naoHaSaldoSuficienteParaRefazerOs", "Não há saldo suficiente para refazer os lançamentos desta entrada. Nada foi alterado.");
    case 'IDEMPOTENCY_CONFLICT':
      return t("inventory.estaEdicaoJaFoiEnviadaComOutro", "Esta edição já foi enviada com outro conteúdo. Feche a janela e abra de novo. Nada foi alterado.");
    default:
      return mensagemErroEntrada(erro, padrao);
  }
};

// ─── desconto e acréscimo (D-PROD-672) ─────────────────────────────────────

export const TIPO_AJUSTE_VALOR = 'VALOR';
export const TIPO_AJUSTE_PERCENTUAL = 'PERCENTUAL';
/** Valor com até 4 casas (o Estoque guarda 4); percentual de 0 a 100 com até 6. */
export const LIMITES_AJUSTE_VALOR = Object.freeze({ inteiros: 14, casas: 4 });
export const LIMITES_AJUSTE_PERCENTUAL = Object.freeze({ inteiros: 3, casas: 6 });

/**
 * O que a pessoa digitou num ajuste → o formato do corpo (`{ tipo: 'VALOR', valor }` | `{ tipo: 'PERCENTUAL',
 * percentual }`), `null` (vazio ou zero = nenhum) ou `{ erro }` com a mensagem.
 * @param {string} tipo VALOR | PERCENTUAL @param {string} texto
 */
export const lerAjuste = (tipo, texto) => {
  const { ajuste, erro } = lerAjusteDigitado({ tipo, texto }, LOCALE_ENTRADA, LIMITES_AJUSTE_VALOR);
  return erro ? { erro } : ajuste;
};

/**
 * D-PROD-721 — o que o campo mostra de um ajuste (da linha ou do cabeçalho): o que está sendo digitado ou, sem nada
 * digitado ainda, o gravado. @param {any} dono a linha ou o formulário @param {string} campo
 */
export const ajusteDoCampo = (dono, campo) =>
  dono?.[`${campo}_digitado`] ?? (dono?.[campo] ? ajusteParaCampo(dono[campo], LOCALE_ENTRADA, { casasMin: 2, casas: LIMITES_AJUSTE_VALOR.casas }) : ajusteEmBranco());

/**
 * D-PROD-721 — digitou um ajuste: guarda o texto (`<campo>_digitado`) e, já lido, o formato do corpo (`<campo>`; nulo
 * se vazio ou inválido, e aí a conferência aponta o campo). @param {any} dono @param {string} campo @param {{ tipo: string, texto: string }} digitado
 */
export const comAjuste = (dono, campo, digitado) => ({
  ...dono, [`${campo}_digitado`]: digitado, [campo]: lerAjusteDigitado(digitado, LOCALE_ENTRADA, LIMITES_AJUSTE_VALOR).ajuste,
});

/** Divisão HALF_UP em BigInt (não negativos). @param {bigint} n @param {bigint} d */
const divHalfUp = (n, d) => {
  const q = n / d;
  return (n % d) * 2n >= d ? q + 1n : q;
};

/**
 * Valor de um ajuste (formato do corpo) sobre uma base, em unidades de 0,0001: o valor como veio; o percentual
 * HALF_UP sobre a base (o mesmo `valorDoAjuste` do servidor). @param {any} ajuste @param {bigint} base
 */
const unidadesDoAjuste = (ajuste, base) => {
  if (!ajuste) return 0n;
  if (ajuste.tipo === TIPO_AJUSTE_PERCENTUAL) return divHalfUp(base * paraUnidades(ajuste.percentual, 6), 100000000n);
  return paraUnidades(ajuste.valor, 4);
};

/** Maiores restos em BigInt: Σ = alvo; empate → menor índice. @param {bigint} alvo @param {bigint[]} pesos */
const maioresRestos = (alvo, pesos) => {
  const base = pesos.reduce((t, p) => t + p, 0n);
  if (alvo === 0n || base <= 0n) return pesos.map(() => 0n);
  const partes = pesos.map((p) => (alvo * p) / base);
  const restos = pesos.map((p) => (alvo * p) % base);
  let faltam = alvo - partes.reduce((t, p) => t + p, 0n);
  const ordem = pesos.map((_, i) => i).sort((a, b) => (restos[b] > restos[a] ? 1 : restos[b] < restos[a] ? -1 : a - b));
  for (let k = 0; faltam > 0n; k += 1, faltam -= 1n) partes[ordem[k % ordem.length]] += 1n;
  return partes;
};

/**
 * D-PROD-672 — a PRÉVIA dos ajustes da entrada, a mesma conta do servidor (`calcularAjustes`), em 0,0001 e sem
 * `Number`: bruto (`valor_total`) → desconto/acréscimo da linha (valor, ou percentual sobre o bruto) → subtotal → geral
 * (valor, ou percentual sobre a soma dos subtotais das linhas com custo), rateado pelo subtotal pelos maiores restos →
 * líquido. A linha "sem custo" não aceita ajuste nem entra no rateio. `erros` lista o que o servidor recusaria
 * (`ajuste_em_custo_zero`, `ajuste_geral_sem_linha`, `liquido_nao_positivo`, com `indice`).
 * @param {Array<{ valor_total: string, custo_zero?: boolean, desconto?: any, acrescimo?: any }>} linhas
 * @param {{ desconto_geral?: any, acrescimo_geral?: any }} [geral]
 */
export const calcularAjustesEntrada = (linhas, geral = {}) => {
  const lista = Array.isArray(linhas) ? linhas : [];
  /** @type {Array<{ reason: string, indice?: number }>} */
  const erros = [];
  const calc = lista.map((l, indice) => {
    const bruto = paraUnidades(l.valor_total || '0', 4);
    if (l.custo_zero && (l.desconto || l.acrescimo)) erros.push({ reason: 'ajuste_em_custo_zero', indice });
    const desconto = l.custo_zero ? 0n : unidadesDoAjuste(l.desconto, bruto);
    const acrescimo = l.custo_zero ? 0n : unidadesDoAjuste(l.acrescimo, bruto);
    return { bruto, desconto, acrescimo, subtotal: bruto - desconto + acrescimo };
  });
  const elegiveis = lista.map((l, i) => (l.custo_zero ? -1 : i)).filter((i) => i >= 0);
  const baseGeral = elegiveis.reduce((t, i) => t + calc[i].subtotal, 0n);
  const rateio = (/** @type {any} */ ajuste) => {
    const partes = lista.map(() => 0n);
    if (!ajuste) return { valor: null, partes };
    if (!elegiveis.length || baseGeral <= 0n) {
      erros.push({ reason: 'ajuste_geral_sem_linha' });
      return { valor: null, partes };
    }
    const valor = unidadesDoAjuste(ajuste, baseGeral);
    const daLinha = maioresRestos(valor, elegiveis.map((i) => calc[i].subtotal));
    elegiveis.forEach((i, j) => { partes[i] = daLinha[j]; });
    return { valor, partes };
  };
  const dg = rateio(geral?.desconto_geral);
  const ag = rateio(geral?.acrescimo_geral);
  const txt = (/** @type {bigint} */ u) => deUnidades(u, 4);
  const porLinha = calc.map((c, indice) => {
    const valorDesconto = c.desconto + dg.partes[indice];
    const valorAcrescimo = c.acrescimo + ag.partes[indice];
    const liquido = c.subtotal - dg.partes[indice] + ag.partes[indice];
    const ajustada = valorDesconto > 0n || valorAcrescimo > 0n;
    if (ajustada && liquido <= 0n) erros.push({ reason: 'liquido_nao_positivo', indice });
    return {
      bruto: txt(c.bruto), desconto_item: txt(c.desconto), acrescimo_item: txt(c.acrescimo), subtotal: txt(c.subtotal),
      desconto_geral: txt(dg.partes[indice]), acrescimo_geral: txt(ag.partes[indice]), valor_desconto: txt(valorDesconto), valor_acrescimo: txt(valorAcrescimo),
      liquido: txt(liquido), ajustada,
    };
  });
  const soma = (/** @type {(c: any, i: number) => bigint} */ f) => txt(calc.reduce((t, c, i) => t + f(c, i), 0n));
  return {
    linhas: porLinha,
    valor_desconto_geral: dg.valor === null ? null : txt(dg.valor),
    valor_acrescimo_geral: ag.valor === null ? null : txt(ag.valor),
    resumo: {
      subtotal_bruto: soma((c) => c.bruto), descontos_itens: soma((c) => c.desconto), acrescimos_itens: soma((c) => c.acrescimo), subtotal: soma((c) => c.subtotal),
      desconto_geral: txt(dg.valor ?? 0n), acrescimo_geral: txt(ag.valor ?? 0n),
      valor_liquido_produtos: soma((c, i) => c.subtotal - dg.partes[i] + ag.partes[i]),
    },
    erros,
  };
};

/**
 * D-PROD-672 — a PRÉVIA do custo de cada linha com ajustes e despesas, como o servidor grava: despesas rateadas
 * (`ratearDespesasPrevia`, no VALOR pelo líquido), custo total = líquido + despesas e custo por unidade de estoque =
 * custo total ÷ `quantidade_estoque` (8 casas, HALF_UP). Linha sem ajuste nem despesa: `custo_kg` nulo (vale o custo
 * digitado, convertido para a unidade de estoque, como sempre). Mais o resumo (`resumo_valores` do detalhe).
 * @param {{ linhas: Array<{ valor_total: string, quantidade_estoque: string, custo_zero?: boolean, desconto?: any, acrescimo?: any }>,
 *   desconto_geral?: any, acrescimo_geral?: any, despesas?: Array<{ valor: string, criterio?: string }> }} entrada
 */
export const previaCustosEntrada = (entrada) => {
  const linhas = Array.isArray(entrada?.linhas) ? entrada.linhas : [];
  const ajustes = calcularAjustesEntrada(linhas, entrada);
  const despesas = Array.isArray(entrada?.despesas) ? entrada.despesas : [];
  const partes = ratearDespesasPrevia(linhas.map((l, i) => ({
    valor_total: l.valor_total || '0', quantidade_estoque: l.quantidade_estoque || '0', ...(ajustes.linhas[i].ajustada ? { valor_liquido: ajustes.linhas[i].liquido } : {}),
  })), despesas);
  const itens = linhas.map((l, i) => {
    const a = ajustes.linhas[i];
    const parte = partes[i] ?? '0.0000';
    const comDespesa = paraUnidades(parte, 4) > 0n;
    const custoTotal = deUnidades(paraUnidades(a.liquido, 4) + paraUnidades(parte, 4), 4);
    const qtd = l.quantidade_estoque || '0';
    const custoKg = (a.ajustada || comDespesa) && paraUnidades(qtd, 4) > 0n ? dividirArredondar(custoTotal, qtd, 8) : null;
    return { ...a, custo_despesas: comDespesa ? parte : null, custo_total: custoTotal, custo_kg: custoKg };
  });
  const despesasTotal = deUnidades(partes.reduce((t, p) => t + paraUnidades(p, 4), 0n), 4);
  return {
    itens,
    valor_desconto_geral: ajustes.valor_desconto_geral,
    valor_acrescimo_geral: ajustes.valor_acrescimo_geral,
    resumo: {
      ...ajustes.resumo, despesas: despesasTotal,
      custo_total_aquisicao: deUnidades(paraUnidades(ajustes.resumo.valor_liquido_produtos, 4) + paraUnidades(despesasTotal, 4), 4),
    },
    erros: ajustes.erros,
  };
};

// ─── a prévia do formulário (D-PROD-721) ───────────────────────────────────

/**
 * D-PROD-721 — a prévia dos custos do que está na tela (`previaCustosEntrada`), ou `null` enquanto algum produto não
 * tem quantidade e valor. As despesas ainda incompletas ficam de fora. @param {any} form
 */
export const previaDoFormulario = (form) => {
  const itens = Array.isArray(form?.itens) ? form.itens : [];
  if (!itens.length) return null;
  const linhas = [];
  for (const l of itens) {
    const total = totalGravadoDaLinha(l);
    const q = lerDecimal(l.quantidade ?? '');
    if (total == null || !q.ok) return null;
    linhas.push({
      valor_total: total, quantidade_estoque: emUnidadeDeEstoque(l.produto, l.unidade, q.valor) ?? q.valor, custo_zero: Boolean(l.custo_zero),
      desconto: l.custo_zero ? null : l.desconto, acrescimo: l.custo_zero ? null : l.acrescimo,
    });
  }
  const vale = !ehImplantacao(form);
  const despesas = (vale && Array.isArray(form.despesas) ? form.despesas : []).filter((/** @type {any} */ d) => !Object.keys(validarDespesas([d])).some((k) => k.endsWith('.valor')));
  return previaCustosEntrada({
    linhas, desconto_geral: vale ? form.desconto_geral : null, acrescimo_geral: vale ? form.acrescimo_geral : null, despesas: corpoDasDespesas(despesas),
  });
};

/** O que os descontos e acréscimos do formulário têm de errado, por campo. @param {any} form */
const errosDosAjustes = (form) => {
  /** @type {Record<string, string>} */
  const erros = {};
  if (ehImplantacao(form)) return erros;
  const conferir = (/** @type {any} */ dono, /** @type {string} */ campo, /** @type {string} */ chave) => {
    const { erro } = lerAjusteDigitado(dono?.[`${campo}_digitado`], LOCALE_ENTRADA, LIMITES_AJUSTE_VALOR);
    if (erro) erros[chave] = erro;
  };
  for (const campo of ['desconto_geral', 'acrescimo_geral']) conferir(form, campo, campo);
  (Array.isArray(form.itens) ? form.itens : []).forEach((/** @type {any} */ l, /** @type {number} */ i) => {
    if (l.custo_zero) return;
    for (const campo of ['desconto', 'acrescimo']) conferir(l, campo, `itens.${i}.${campo}`);
  });
  if (Object.keys(erros).length) return erros;
  for (const e of previaDoFormulario(form)?.erros ?? []) {
    if (e.reason === 'liquido_nao_positivo') {
      // Quem zerou a linha: o desconto dela ou, sem ele, o desconto geral.
      const daLinha = Boolean(form.itens[/** @type {number} */ (e.indice)]?.desconto);
      erros[daLinha ? `itens.${e.indice}.desconto` : 'desconto_geral'] = t("inventory.oDescontoDeixaOProdutoComValor", "O desconto deixa o produto com valor zero ou negativo.");
    } else if (e.reason === 'ajuste_geral_sem_linha') {
      erros[form.desconto_geral ? 'desconto_geral' : 'acrescimo_geral'] = t("inventory.soComAoMenosUmProdutoCom", "Só com ao menos um produto com custo.");
    }
  }
  return erros;
};
