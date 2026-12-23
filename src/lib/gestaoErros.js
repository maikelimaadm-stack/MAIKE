/**
 * Mensagens em português dos erros dos cadastros de Gestão Rural (D-PROD-146).
 *
 * O transporte nativo (`nativeHttpClient`) só preserva códigos catalogados; os
 * códigos novos de Gestão viajam no corpo do servidor, guardado em `erro.cause`
 * (não enumerável, nunca exibido cru). Aqui lemos SÓ `code`, `field`, `reason` e
 * `details` — a `message` do servidor continua descartada.
 *
 * O errorHandler do servidor sobe `field` e `reason` ao topo do corpo quando os
 * dois existem; senão ficam em `details`. Aceitamos os dois lugares.
 */

import { getApiErrorMessage } from '@/apis/_core/ApiError';
import { formatarMoeda, formatarNumero } from '@/lib/dinheiroDecimal';
import { formatarDia } from '@/lib/diaCivil';
import { mensagemDoVinculoInvalido } from '@/lib/vinculoEstoqueRegras';
import { t } from '@/lib/i18n';
import { semFechoDeComando } from '@/lib/i18n/frases';

/** @param {unknown} v @returns {v is Record<string, any>} */
const ehObjeto = (v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);

/**
 * @param {unknown} erro
 * @returns {{ code: string|null, field: string|null, reason: string|null, details: Record<string, any> }}
 */
export const lerErroGestao = (erro) => {
  const e = /** @type {any} */ (erro);
  const causa = ehObjeto(e?.cause) ? e.cause : {};
  const detalhesCausa = ehObjeto(causa.details) ? causa.details : {};
  const detalhesErro = ehObjeto(e?.details) ? e.details : {};
  const details = { ...detalhesErro, ...detalhesCausa };
  const code = typeof causa.code === 'string' ? causa.code : typeof e?.code === 'string' ? e.code : null;
  const field = [causa.field, detalhesCausa.field, detalhesErro.field].find((v) => typeof v === 'string') ?? null;
  const reason = [causa.reason, detalhesCausa.reason, detalhesErro.reason].find((v) => typeof v === 'string') ?? null;
  return { code, field, reason, details };
};

const ROTULO_DOCUMENTO = /** @type {Record<string, string>} */ ({ cpf: 'CPF', cnpj: 'CNPJ' });

const HIERARQUIA = /** @type {Record<string, string>} */ ({
  get ciclo() { return t("finance.oCentroEscolhidoComoPaiEstaAbaixo", "O centro escolhido como pai está abaixo deste centro na hierarquia (formaria um ciclo)."); },
  get profundidade_maxima() { return t("finance.aHierarquiaUltrapassariaONumeroMaximoDe2", "A hierarquia ultrapassaria o número máximo de níveis permitido."); },
  get pai_inativo() { return t("finance.oCentroEscolhidoComoPaiEstaInativo", "O centro escolhido como pai está inativo. Escolha um pai ativo."); },
  get pai_fora_da_empresa() { return t("finance.oCentroEscolhidoComoPaiNaoPertence", "O centro escolhido como pai não pertence a esta empresa (ou não existe mais)."); },
  get autorreferencia() { return t("finance.umCentroNaoPodeSerPaiDe", "Um centro não pode ser pai de si mesmo."); },
});

const HIERARQUIA_NATUREZA = /** @type {Record<string, string>} */ ({
  get ciclo() { return t("finance.aNaturezaEscolhidaComoPaiEstaAbaixo", "A natureza escolhida como pai está abaixo desta natureza na hierarquia (formaria um ciclo)."); },
  get profundidade_maxima() { return t("finance.aHierarquiaUltrapassariaONumeroMaximoDe2", "A hierarquia ultrapassaria o número máximo de níveis permitido."); },
  get pai_inativo() { return t("finance.aNaturezaEscolhidaComoPaiEstaInativa", "A natureza escolhida como pai está inativa. Escolha um pai ativo."); },
  get pai_fora_da_empresa() { return t("finance.aNaturezaEscolhidaComoPaiNaoPertence", "A natureza escolhida como pai não pertence a esta empresa (ou não existe mais)."); },
  get pai_de_outro_tipo() { return t("finance.aNaturezaPaiPrecisaSerDoMesmo", "A natureza pai precisa ser do mesmo tipo (Receita com Receita, Despesa com Despesa)."); },
  get autorreferencia() { return t("finance.umaNaturezaNaoPodeSerPaiDe", "Uma natureza não pode ser pai de si mesma."); },
});

// ─── D-PROD-155 — Central Única de Lançamentos ───────────────────────────

const LINHA_DA_COLECAO = /** @type {Record<string, (n: number) => string>} */ ({
  itens: (n) => t("finance.linhaDosItens", " (linha {{n}} dos itens)", { n }),
  rateios: (n) => t("finance.linhaDoRateio", " (linha {{n}} do rateio)", { n }),
  parcelas: (n) => t("finance.linhaDasParcelas", " (linha {{n}} das parcelas)", { n }),
});

/**
 * " (linha 2 dos itens)" a partir de `details.colecao` + `details.indice` (0-based).
 * No rateio POR ITEM (D-PROD-156: `colecao: 'itens'`, `subcolecao: 'rateios'`)
 * aponta o item e a linha: " (item 2, linha 3 do rateio)" ou só " (item 2)".
 * @param {Record<string, any>} details
 */
const ondeNaLinha = (details) => {
  const indice = Number.isInteger(details.indice) ? details.indice : Number.isInteger(details.item_ordem) ? details.item_ordem - 1 : null;
  if (indice == null) return '';
  if (details.subcolecao === 'rateios') {
    return Number.isInteger(details.subindice)
      ? t("finance.itemELinhaDoRateio", " (item {{item}}, linha {{linha}} do rateio)", { item: indice + 1, linha: details.subindice + 1 })
      : t("finance.itemN", " (item {{item}})", { item: indice + 1 });
  }
  const daColecao = LINHA_DA_COLECAO[String(details.colecao ?? (details.item_ordem != null ? 'itens' : ''))];
  return daColecao ? daColecao(indice + 1) : t("finance.linhaN", " (linha {{n}})", { n: indice + 1 });
};

/**
 * Formatação dos valores que o servidor manda em `details` (string canônica).
 * `comandoIdempotente`: a tela reenvia com o MESMO `operation_id` (Central de
 * Lançamentos) — só então a mensagem promete que a repetição não duplica.
 * @typedef {{ locale?: string, moeda?: string, casas?: number, comandoIdempotente?: boolean, direcao?: string|null }} ContextoMoeda
 */
/** @param {unknown} v @param {ContextoMoeda} c */
const dinheiro = (v, c) => (typeof v === 'string' && v ? (c.moeda ? formatarMoeda(v, { locale: c.locale, moeda: c.moeda, casas: c.casas ?? 2 }) : formatarNumero(v, { locale: c.locale, casasMin: 0, casasMax: 4 })) : '');
/** @param {unknown} v @param {ContextoMoeda} c */
const kg = (v, c) => (typeof v === 'string' && v ? `${formatarNumero(v, { locale: c.locale, casasMin: 0, casasMax: 4 })} kg` : '');
/** Dinheiro com mais casas quando o valor as tem (custo/kg com 4, diferença com 8). @param {unknown} v @param {ContextoMoeda} c @param {number} casasMax */
const dinheiroFino = (v, c, casasMax) =>
  typeof v === 'string' && v
    ? c.moeda
      ? formatarMoeda(v, { locale: c.locale, moeda: c.moeda, casas: c.casas ?? 2, casasMax })
      : formatarNumero(v, { locale: c.locale, casasMin: 0, casasMax })
    : '';

/**
 * Texto do motivo de uma linha recusada pela política de custo líquido
 * (`item_liquido_nao_positivo`, `custo_kg_nao_representavel`), com os valores
 * de `details`. O formulário usa o mesmo texto DENTRO do item (sem a linha e
 * sem o fecho "Nada foi gravado", porque nada foi tentado).
 * @param {string|null} reason @param {Record<string, any>} details @param {ContextoMoeda} [c] @param {string} [linha] " (linha N dos itens)"
 * @returns {string|null}
 */
export const mensagemDaLinhaDoRateio = (reason, details, c = {}, linha = '') => {
  if (reason === 'item_liquido_nao_positivo') {
    const valores =
      details.valor_liquido != null
        ? t("finance.subtotalDescontoAcrescimoLiquido", ": subtotal {{subtotal}}, desconto rateado {{desconto}}, acréscimo rateado {{acrescimo}}, líquido {{liquido}}", { subtotal: dinheiro(details.valor_total, c), desconto: dinheiro(details.valor_desconto_rateado, c), acrescimo: dinheiro(details.valor_acrescimo_rateado, c), liquido: dinheiro(details.valor_liquido, c) })
        : '';
    return t("finance.oDescontoRateadoDeixaOValorLiquido", "O desconto rateado deixa o valor líquido do item zero ou negativo{{linha}}{{valores}}. Diminua o desconto ou aumente o valor do item.", { linha, valores });
  }
  if (reason === 'custo_kg_nao_representavel') {
    const valores =
      details.valor_liquido != null
        ? t("finance.liquidoParaQuantidadeDaCusto", ": líquido {{liquido}} para {{quantidade}} dá {{custo}}/kg, e a diferença de {{diferenca}} ficaria fora do custo", { liquido: dinheiro(details.valor_liquido, c), quantidade: kg(details.quantidade_estoque, c), custo: dinheiroFino(details.custo_kg, c, 8), diferenca: dinheiroFino(details.residuo_custo, c, 8) })
        : '';
    return t("finance.oCustoPorKgNaoCabeNas", "O custo por kg não cabe nas 8 casas do estoque{{linha}}{{valores}} (o limite é 0,1% do valor líquido da linha, e nunca menos que 1 unidade mínima da moeda). Confira a quantidade, a unidade e o valor unitário do item.", { linha, valores });
  }
  return null;
};

const REFERENCIA_INVALIDA = /** @type {Record<string, string>} */ ({
  get parceiro_nao_encontrado() { return t("finance.oParceiroEscolhidoNaoExisteMaisNesta", "O parceiro escolhido não existe mais nesta empresa. Escolha outro."); },
  get parceiro_inativo() { return t("finance.oParceiroEscolhidoEstaInativoReativeO", "O parceiro escolhido está inativo. Reative-o em Parceiros ou escolha outro."); },
  get parceiro_sem_papel() { return t("finance.oParceiroEscolhidoNaoTemOPapel", "O parceiro escolhido não tem o papel exigido (a pagar: fornecedor ou prestador de serviço; a receber: cliente)."); },
  get natureza_nao_encontrada() { return t("finance.aNaturezaEscolhidaNaoExisteMaisNesta", "A natureza escolhida não existe mais nesta empresa. Escolha outra."); },
  get natureza_inativa() { return t("finance.aNaturezaEscolhidaEstaInativaEscolhaUma", "A natureza escolhida está inativa. Escolha uma natureza ativa."); },
  get natureza_tipo_incompativel() { return t("finance.aNaturezaPrecisaSerDeDespesaA", "A natureza precisa ser de Despesa (a pagar) ou de Receita (a receber)."); },
  get natureza_sintetica() { return t("finance.aNaturezaEscolhidaTemNaturezasFilhasEscolha", "A natureza escolhida tem naturezas filhas: escolha uma natureza do último nível (analítica)."); },
  get centro_custo_nao_encontrado() { return t("finance.oCentroDeCustoEscolhidoNaoExiste", "O centro de custo escolhido não existe mais nesta empresa. Escolha outro."); },
  get centro_custo_inativo() { return t("finance.oCentroDeCustoEscolhidoEstaInativo", "O centro de custo escolhido está inativo. Escolha um ativo."); },
  get centro_resultado_nao_encontrado() { return t("finance.oCentroDeResultadoEscolhidoNaoExiste", "O centro de resultado escolhido não existe mais nesta empresa. Escolha outro."); },
  get centro_resultado_inativo() { return t("finance.oCentroDeResultadoEscolhidoEstaInativo", "O centro de resultado escolhido está inativo. Escolha um ativo."); },
  get produto_nao_encontrado() { return t("finance.oProdutoEscolhidoNaoExisteMaisNesta", "O produto escolhido não existe mais nesta empresa. Escolha outro."); },
  get produto_inativo() { return t("finance.oProdutoEscolhidoEstaInativoEscolhaUm", "O produto escolhido está inativo. Escolha um produto ativo."); },
  get unidade_invalida() { return t("finance.unidadeInvalidaParaOProdutoUseA", "Unidade inválida para o produto: use a unidade de estoque do cadastro do produto ou uma unidade de conversão dele (SACO só quando o produto é controlado em sacos com peso por saco)."); },
  get local_nao_encontrado() { return t("finance.oLocalDeEstoqueEscolhidoNaoExiste", "O local de estoque escolhido não existe mais. Escolha outro."); },
  get local_inativo() { return t("finance.oLocalDeEstoqueEscolhidoEstaInativo", "O local de estoque escolhido está inativo. Escolha um local ativo."); },
  get fornecedor_despesa_nao_encontrado() { return t("finance.oFornecedorDaDespesaNaoExisteMais", "O fornecedor da despesa não existe mais nesta empresa. Escolha outro."); },
  get fornecedor_despesa_inativo() { return t("finance.oFornecedorDaDespesaEstaInativoReative", "O fornecedor da despesa está inativo. Reative-o em Parceiros ou escolha outro."); },
  get metodo_nao_permitido() { return t("finance.formaDePagamentoNaoPermitidaPeloPerfil", "Forma de pagamento não permitida pelo perfil financeiro da empresa (Pix só existe no Brasil com Real)."); },
});

const PARCELAS_INVALIDAS = /** @type {Record<string, string>} */ ({
  get soma_diferente() { return t("finance.aSomaDasParcelasEDiferenteDo", "A soma das parcelas é diferente do total do lançamento."); },
  get quantidade_invalida() { return t("finance.quantidadeDeParcelasInvalidaAVistaE", "Quantidade de parcelas inválida: à vista e a prazo têm 1 parcela; parcelado tem de 2 a 120."); },
  get vencimento_invalido() { return t("finance.vencimentoInvalidoAVistaVenceNaEmissao", "Vencimento inválido: à vista vence na emissão; os demais vencem na emissão ou depois, em ordem."); },
  get valor_invalido() { return t("finance.todaParcelaPrecisaTerValorMaiorQue", "Toda parcela precisa ter valor maior que zero."); },
});

const VALORES_INVALIDOS = /** @type {Record<string, string>} */ ({
  get valor_excede_limite() { return t("finance.valorAcimaDoLimitePermitidoParaLancamentos", "Valor acima do limite permitido para lançamentos (99.999.999.999.999,9999)."); },
  get valor_excede_limite_estoque() { return t("finance.paraMercadoriaQuantidadeEmKgCustoE", "Para mercadoria, quantidade em kg, custo e valor têm o limite do estoque (9.999.999.999,9999). Divida em mais lançamentos."); },
  get total_do_item_nao_confere() { return t("finance.oTotalDeUmItemNaoConfere", "O total de um item não confere com quantidade × valor unitário: digite de novo o total ou o unitário."); },
  get item_valor_zero() { return t("finance.haItemComValorTotalZeroConfira", "Há item com valor total zero: confira quantidade e valor unitário."); },
  get total_nao_positivo() { return t("finance.oTotalDoLancamentoPrecisaSerMaior", "O total do lançamento precisa ser maior que zero (confira desconto e acréscimo)."); },
  // D-PROD-721: despesas de aquisição e trava da edição (D-PROD-670).
  get despesas_so_compra_com_mercadoria() { return t("finance.freteSeguroEOutrasDespesasSoExistem", "Frete, seguro e outras despesas só existem na compra com mercadoria (entram no custo do estoque)."); },
  get despesa_sem_mercadoria() { return t("finance.aDespesaPrecisaDeAoMenosUma", "A despesa precisa de ao menos uma mercadoria para entrar no custo."); },
  get criterio_quantidade_unidades_diferentes() { return t("finance.osProdutosTemUnidadesDeEstoqueDiferentes2", "Os produtos têm unidades de estoque diferentes: use o rateio da despesa pelo valor."); },
  get ajustes_ausentes_na_edicao() { return t("finance.oLancamentoTemDescontoAcrescimoOuDespesa", "O lançamento tem desconto, acréscimo ou despesa que esta tela não carregou. Feche e abra de novo."); },
  get quantidade_estoque_zero() { return t("finance.aQuantidadeEmEstoqueDoItemFicaria", "A quantidade em estoque do item ficaria zero depois da conversão. Aumente a quantidade."); },
  // D-PROD-371 (UE-2): a unidade do item conferida pelo motor de conversão do cadastro do produto.
  get unidade_incompativel() { return t("finance.aUnidadeEscolhidaNaoCombinaComO", "A unidade escolhida não combina com o estoque do produto (nada de conversão entre kg e litros)."); },
  get unidade_nao_cadastrada() { return t("finance.aUnidadeEscolhidaNaoEstaNoCadastro", "A unidade escolhida não está no cadastro do produto: use a unidade de estoque dele ou uma unidade de conversão."); },
  get unidade_inativa() { return t("finance.aUnidadeEscolhidaEstaDesativadaNoCadastro", "A unidade escolhida está desativada no cadastro do produto."); },
  get unidade_sem_uso() { return t("finance.aUnidadeEscolhidaNaoValeParaEsta", "A unidade escolhida não vale para esta direção no cadastro do produto (compra ou venda)."); },
  get unidade_produto_invalida() { return t("finance.oProdutoEstaSemUnidadeDeEstoque", "O produto está sem unidade de estoque no cadastro. Escolha a Unidade de Medida do produto antes de lançar."); },
});

const VALIDACAO = /** @type {Record<string, string>} */ ({
  get casas_decimais_excedidas() { return t("finance.valorComMaisCasasDecimaisDoQue", "Valor com mais casas decimais do que a moeda da empresa permite. Nada foi arredondado nem gravado."); },
  get moeda_nao_suportada() { return t("finance.moedaForaDoCatalogoDoSistema", "Moeda fora do catálogo do sistema."); },
  get pais_nao_suportado() { return t("finance.paisForaDoCatalogoDoSistema", "País fora do catálogo do sistema."); },
  get locale_nao_suportado() { return t("finance.idiomaFormatoForaDoCatalogoDoSistema", "Idioma/formato fora do catálogo do sistema."); },
  get valor_deve_ser_texto() { return t("finance.valorEnviadoEmFormatoInvalidoRecarregueA", "Valor enviado em formato inválido. Recarregue a página e tente de novo."); },
  get tipo_invalido() { return t("finance.dadoEnviadoEmFormatoInvalidoRecarregueA", "Dado enviado em formato inválido. Recarregue a página e tente de novo."); },
  get declaracao_obrigatoria() { return t("finance.confirmeQueAMercadoriaJaFoiRecebida2", "Confirme que a mercadoria já foi recebida/entregue antes de gravar."); },
  get motivo_obrigatorio() { return t("finance.informeOMotivoAte500Caracteres", "Informe o motivo (até 500 caracteres)."); },
  get data_invalida() { return t("finance.dataInvalidaUseUmDiaRealDo", "Data inválida: use um dia real do calendário."); },
  get obrigatorio() { return t("finance.haCampoObrigatorioSemPreencher", "Há campo obrigatório sem preencher."); },
  get itens_obrigatorios() { return t("finance.lancamentoComProdutosPrecisaDePeloMenos", "Lançamento com produtos precisa de pelo menos um item."); },
  get itens_nao_permitidos() { return t("finance.lancamentoSemProdutosNaoAceitaItens", "Lançamento sem produtos não aceita itens."); },
  get valor_bruto_so_sem_produtos() { return t("finance.oValorDigitadoSoExisteNoLancamento", "O valor digitado só existe no lançamento sem produtos (com produtos, o valor é a soma dos itens)."); },
  get nao_permitido_sem_mercadoria() { return t("finance.aDataOperacionalSoExisteQuandoHa", "A data operacional só existe quando há mercadoria."); },
  get nao_permitido_em_servico() { return t("finance.servicoNaoLevaProdutoLocalDeEstoque", "Serviço não leva produto, local de estoque nem lote."); },
  get lote_na_venda() { return t("finance.naVendaOLoteEEscolhidoNa", "Na venda, o lote é escolhido na confirmação, não na linha do produto."); },
  get baixa_no_ato_so_avista() { return t("finance.aBaixaNoAtoSoExistePara", "A baixa no ato só existe para lançamento à vista."); },
  get quantidade_nao_positiva() { return t("finance.aQuantidadePrecisaSerMaiorQueZero", "A quantidade precisa ser maior que zero."); },
  get valor_nao_positivo() { return t("finance.oValorPrecisaSerMaiorQueZero", "O valor precisa ser maior que zero."); },
  get tamanho_excedido() { return t("finance.textoMaiorQueOPermitido", "Texto maior que o permitido."); },
  get percentual_acima_de_100() { return t("common.oPercentualVaiDe0A100", "O percentual vai de 0 a 100."); },
  get valor_e_percentual() { return t("finance.informeODescontoOuOAcrescimoEm", "Informe o desconto (ou o acréscimo) em valor ou em percentual, não nos dois."); },
  get percentual_so_com_produtos() { return t("finance.oDescontoEOAcrescimoEmPercentual", "O desconto e o acréscimo em percentual só existem no lançamento com produtos."); },
});

/** Percentual de `details` (6 casas) sem zeros à direita: "90%". @param {unknown} v @param {ContextoMoeda} c */
const pct = (v, c) => (typeof v === 'string' && v ? `${formatarNumero(v, { locale: c.locale, casasMin: 0, casasMax: 6 })}%` : '');

/**
 * `OPERACAO_RATEIO_INVALIDO` — rateio geral (D-PROD-155) e por item (D-PROD-156,
 * `details.subcolecao = 'rateios'` com `indice` do item e `subindice` da linha).
 * @param {string|null} reason @param {Record<string, any>} details @param {ContextoMoeda} c @param {string} linha
 */
const mensagemDoRateio = (reason, details, c, linha) => {
  const porItem = details.subcolecao === 'rateios' && Number.isInteger(details.indice);
  const item = porItem ? ` ${details.indice + 1}` : '';
  switch (reason) {
    case 'escopo_invalido':
      return t("finance.oEscopoDoRateioEInvalidoUse", "O escopo do rateio é inválido (use Geral ou Por item). Recarregue a página e tente de novo. Nada foi gravado.");
    case 'escopo_por_item_exige_produtos':
      return t("finance.oRateioPorItemSoExisteNo", "O rateio por item só existe no lançamento com produtos. Use o rateio geral. Nada foi gravado.");
    case 'rateio_geral_e_por_item':
      return t("finance.oLancamentoNaoPodeTerRateioGeral", "O lançamento não pode ter rateio geral e rateio por item ao mesmo tempo: escolha um dos dois. Nada foi gravado.");
    case 'rateio_geral_obrigatorio':
      return t("finance.oRateioGeralPrecisaDePeloMenos", "O rateio geral precisa de pelo menos uma linha (natureza e valor). Nada foi gravado.");
    case 'item_sem_rateio':
      return t("finance.oItemEstaSemClassificacaoNoRateio", "O item{{item}} está sem classificação no rateio por item: inclua pelo menos uma linha. Nada foi gravado.", { item });
    case 'rateio_item_excede_limite':
      return t("finance.oItemPassaDoLimiteDeLinhas", "O item{{item}} passa do limite de {{valor}} linhas de rateio. Junte classificações ou divida o item. Nada foi gravado.", { item, valor: details.limite != null ? String(details.limite) : '20' });
    case 'rateio_itens_excede_limite':
      return t("finance.oLancamentoPassaDoLimiteDeLinhas", "O lançamento passa do limite de {{valor}} linhas de rateio somando todos os itens. Junte classificações ou divida o lançamento. Nada foi gravado.", { valor: details.limite != null ? String(details.limite) : '1000' });
    case 'soma_diferente':
      if (details.modo === 'PERCENTUAL' && details.informado != null) {
        return porItem
          ? t("finance.osPercentuaisDoItemPrecisamSomar100", "Os percentuais do item{{item}} precisam somar 100%: informado {{informado}} (diferença {{diferenca}}). Nada foi gravado.", { item, informado: pct(details.informado, c), diferenca: pct(details.diferenca, c) })
          : t("finance.osPercentuaisDoRateioPrecisamSomar100", "Os percentuais do rateio precisam somar 100%: informado {{informado}} (diferença {{diferenca}}). Nada foi gravado.", { informado: pct(details.informado, c), diferenca: pct(details.diferenca, c) });
      }
      if (details.esperado != null) {
        return porItem
          ? t("finance.oRateioDoItemNaoFechaCom", "O rateio do item{{item}} não fecha com o líquido do item: esperado {{esperado}}, informado {{informado}} (diferença {{diferenca}}). Nada foi gravado.", { item, esperado: dinheiro(details.esperado, c), informado: dinheiro(details.informado, c), diferenca: dinheiro(details.diferenca, c) })
          : t("finance.oRateioNaoFechaComOTotal", "O rateio não fecha com o total: esperado {{esperado}}, informado {{informado}} (diferença {{diferenca}}). Nada foi gravado.", { esperado: dinheiro(details.esperado, c), informado: dinheiro(details.informado, c), diferenca: dinheiro(details.diferenca, c) });
      }
      break;
    case 'valor_linha_zero':
      if (details.modo === 'VALOR' || details.field === 'valor') return t("finance.haLinhaDeRateioComValorZero", "Há linha de rateio com valor zero{{linha}}. Informe um valor maior que zero ou remova a linha. Nada foi gravado.", { linha });
      return t("finance.noRateioPorPercentualUmaLinhaFicaria", "No rateio por percentual uma linha ficaria com valor zero{{linha}}. Ajuste os percentuais. Nada foi gravado.", { linha });
    case 'linha_duplicada':
      return porItem
        ? t("finance.haLinhasDeRateioRepetidasNoMesmo", "Há linhas de rateio repetidas no mesmo item (mesma natureza e mesmos centros){{linha}}. Junte-as numa linha só. Nada foi gravado.", { linha })
        : t("finance.haLinhasDeRateioRepetidasMesmaNatureza", "Há linhas de rateio repetidas (mesma natureza e mesmos centros){{linha}}. Junte-as numa linha só. Nada foi gravado.", { linha });
    case 'soma_percentual_diferente':
    case 'percentual_diferente_de_100':
      return t("finance.osPercentuaisDoRateioPrecisamSomarExatamente", "Os percentuais do rateio precisam somar exatamente 100%. Nada foi gravado.");
    default:
      break;
  }
  return porItem
    ? t("finance.oRateioDoItemEInvalidoRevise", "O rateio do item{{item}} é inválido{{linha}}. Revise as linhas (de 1 a 20 por item, valores maiores que zero). Nada foi gravado.", { item, linha })
    : t("finance.oRateioEInvalidoReviseAsLinhas", "O rateio é inválido{{linha}}. Revise as linhas (de 1 a 50, valores maiores que zero). Nada foi gravado.", { linha });
};

// ─── D-PROD-158 — elegibilidade, correção (retificar) e exclusão lógica ──

const ROTULO_PERMISSAO = /** @type {Record<string, string>} */ ({
  get visualizar() { return t("finance.visualizar", "Visualizar"); },
  get ver() { return t("finance.visualizar", "Visualizar"); },
  get novo() { return t("common.novo", "Novo"); },
  get criar() { return t("common.novo", "Novo"); },
  get salvar() { return t("common.salvar", "Salvar"); },
  get editar() { return t("common.editar", "Editar"); },
  get excluir() { return t("common.excluir", "Excluir"); },
  get confirmar() { return t("common.confirmar", "Confirmar"); },
  get cancelar() { return t("common.cancelar", "Cancelar"); },
  get liquidar() { return t("finance.liquidar", "Liquidar"); },
  get estornar_liquidacao() { return t("finance.estornarBaixa", "Estornar baixa"); },
});

/**
 * Motivos de uma recusa de correção/exclusão (`details.motivos`, ou `motivos`
 * no corpo). Cada um é `{ codigo, mensagem, entidade?, id?, numero?, item_ordem? }`.
 * @param {unknown} erro
 * @returns {Array<Record<string, any>>}
 */
export const motivosDoErro = (erro) => {
  const e = /** @type {any} */ (erro);
  const causa = ehObjeto(e?.cause) ? e.cause : {};
  const det = ehObjeto(causa.details) ? causa.details : ehObjeto(e?.details) ? e.details : {};
  const lista = Array.isArray(det.motivos) ? det.motivos : Array.isArray(causa.motivos) ? causa.motivos : [];
  return lista.filter((/** @type {unknown} */ m) => ehObjeto(m) && typeof m.codigo === 'string');
};

/** " (movimento nº 12)" / " (lançamento nº 7)" de um motivo, quando o servidor conhece o elo. @param {Record<string, any>} m */
const eloDoMotivo = (m) => {
  if (m.numero == null || String(m.numero) === '') return '';
  const entidade = typeof m.entidade === 'string' ? m.entidade : '';
  if (/movimenta/i.test(entidade)) return t("inventory.movimentoNumero", " (movimento nº {{numero}})", { numero: String(m.numero) });
  if (/operacao|lancamento|documento|venda|compra/i.test(entidade)) return t("finance.lancamentoNumero", " (lançamento nº {{numero}})", { numero: String(m.numero) });
  return t("finance.soNumero", " (nº {{numero}})", { numero: String(m.numero) });
};

/** Permissões que faltam, sem repetição: `exige` (lista do servidor) ou um campo avulso. @param {Record<string, any>} m */
const permissoesQueFaltam = (m) => {
  const candidatas = [...(Array.isArray(m.exige) ? m.exige : []), m.permissao, m.acao, m.entidade, m.id];
  const rotulos = candidatas.filter((v) => typeof v === 'string' && ROTULO_PERMISSAO[v]).map((v) => ROTULO_PERMISSAO[v]);
  return [...new Set(rotulos)];
};

/**
 * Texto de UM motivo da elegibilidade ou de uma recusa (SPEC §3): o código
 * conhecido vira frase própria (com parcela, item e elo que impede); código
 * novo usa a `mensagem` legível que o contrato manda no próprio motivo.
 * `c.direcao` (D-PROD-158, revisão TELA-02): o servidor emite `lote_alterado`
 * na compra (o lote da ENTRADA mudou) e na venda (um lote de onde a mercadoria
 * SAIU não aceita mais a devolução); sem a direção, o texto é neutro.
 * @param {unknown} motivo @param {ContextoMoeda} [c]
 * @returns {string}
 */
export const mensagemDoMotivo = (motivo, c = {}) => {
  const m = ehObjeto(motivo) ? motivo : {};
  const item = Number.isInteger(m.item_ordem) ? t("finance.doItem", " do item {{item}}", { item: m.item_ordem }) : '';
  switch (m.codigo) {
    case 'sem_permissao': {
      const faltam = permissoesQueFaltam(m);
      if (!faltam.length) return t("finance.voceNaoTemAPermissaoExigidaPara", "Você não tem a permissão exigida para esta ação nesta tela. Peça ao administrador para liberar.");
      const lista = faltam.map((r) => `“${r}”`);
      const texto = lista.length === 1 ? t("finance.aPermissao", "a permissão {{lista}}", { lista: lista[0] }) : t("finance.asPermissoesE", "as permissões {{valor}} e {{valor2}}", { valor: lista.slice(0, -1).join(', '), valor2: lista.at(-1) });
      return t("finance.voceNaoTemExigidasParaEstaAcao", { one: "Você não tem {{texto}} exigida para esta ação nesta tela. Peça ao administrador para liberar.", other: "Você não tem {{texto}} exigidas para esta ação nesta tela. Peça ao administrador para liberar." }, { count: lista.length, texto });
    }
    case 'tem_liquidacao': {
      const parcela = m.numero_parcela ?? m.numero;
      const estornada = m.estornada === true ? t("finance.jaEstornadaABaixaContinua", " (já estornada — a baixa continua na história do lançamento)") : t("finance.mesmoEstornadaABaixaContinua", " (mesmo estornada, a baixa continua na história do lançamento)");
      return (parcela != null && String(parcela) ? t("finance.aParcelaNTemPagamentoRecebimentoRegistrado", "A parcela nº {{parcela}} tem pagamento/recebimento registrado{{estornada}}: com baixa, o lançamento não pode ser corrigido por inteiro nem excluído.", { parcela: String(parcela), estornada }) : t("finance.aParcelaTemPagamentoRecebimentoRegistradoCom", "A parcela tem pagamento/recebimento registrado{{estornada}}: com baixa, o lançamento não pode ser corrigido por inteiro nem excluído.", { estornada }));
    }
    case 'documento_historico':
      return (m.numero != null && String(m.numero) && /operacao/i.test(String(m.entidade ?? '')) ? t("finance.esteLancamentoEHistoricoCanceladoExcluidoOu", "Este lançamento é histórico (cancelado, excluído ou substituído por uma correção) e não muda mais. A versão atual é o lançamento nº {{numero}}. Para lançar de novo, use Duplicar.", { numero: String(m.numero) }) : t("finance.esteLancamentoEHistoricoCanceladoExcluidoOu2", "Este lançamento é histórico (cancelado, excluído ou substituído por uma correção) e não muda mais. Para lançar de novo, use Duplicar."));
    case 'lote_consumido':
      return t("finance.aMercadoriaJaFoiUsadaNoEstoque2", "A mercadoria{{item}} já foi usada no estoque{{m}}: o lote desta compra não está mais intacto, então a entrada não pode ser estornada nem refeita.", { item, m: eloDoMotivo(m) });
    case 'lote_alterado':
      if (c.direcao === 'RECEBER') {
        return t("finance.umLoteDeOndeSaiuAMercadoria", "Um lote de onde saiu a mercadoria da venda{{item}} mudou depois da venda{{m}} e não pode receber a mercadoria de volta: a saída desta venda não pode ser estornada nem refeita.", { item, m: eloDoMotivo(m) });
      }
      if (c.direcao === 'PAGAR') return t("finance.oLoteDaMercadoriaFoiAlteradoDepois2", "O lote da mercadoria{{item}} foi alterado depois da entrada{{m}}: a entrada desta compra não pode ser estornada nem refeita.", { item, m: eloDoMotivo(m) });
      return t("finance.oLoteDaMercadoriaFoiAlteradoDepois", "O lote da mercadoria{{item}} foi alterado depois do lançamento{{m}}: o efeito no estoque não pode ser estornado nem refeito.", { item, m: eloDoMotivo(m) });
    case 'venda_com_movimento_posterior':
      // Variante do servidor: OUTRO lançamento consumiu, depois da venda, um lote de onde ela saiu.
      if (/operacao|lancamento/i.test(String(m.entidade ?? '')) && m.numero != null && String(m.numero)) {
        return t("finance.oLancamentoNUsouDepoisDestaVenda", "O lançamento nº {{numero}} usou, depois desta venda, um lote de onde saiu a mercadoria{{item}}: refazer a saída mudaria o custo e o saldo das operações seguintes.", { numero: String(m.numero), item });
      }
      return (item ? t("finance.haMovimentoDeEstoquePosteriorAEsta", "Há movimento de estoque posterior a esta venda no mesmo produto e local{{m}} (mercadoria{{item}}): refazer a saída mudaria o custo e o saldo das operações seguintes.", { m: eloDoMotivo(m), item }) : t("finance.haMovimentoDeEstoquePosteriorAEsta2", "Há movimento de estoque posterior a esta venda no mesmo produto e local{{m}}: refazer a saída mudaria o custo e o saldo das operações seguintes.", { m: eloDoMotivo(m) }));
    case 'moeda_mudou':
      return t("finance.aMoedaDoPerfilFinanceiroDaEmpresa2", "A moeda do perfil financeiro da empresa é diferente da moeda deste lançamento: a correção não converte valores.");
    default:
      return typeof m.mensagem === 'string' && m.mensagem.trim() ? m.mensagem.trim() : t("finance.haUmVinculoQueImpedeEstaAcao", "Há um vínculo que impede esta ação.");
  }
};

/**
 * Mensagem dos códigos da Central de Lançamentos (null = não é desta tela).
 * @param {string|null} code @param {string|null} field @param {string|null} reason @param {Record<string, any>} details
 * @param {ContextoMoeda} c
 * @returns {string|null}
 */
const mensagemLancamento = (code, field, reason, details, c) => {
  const linha = ondeNaLinha(details);
  // D-PROD-158: o perfil de moeda mudou desde o lançamento — a correção não converte valores.
  if (reason === 'moeda_mudou') return t("finance.aMoedaDoPerfilFinanceiroDaEmpresa", "A moeda do perfil financeiro da empresa é diferente da moeda deste lançamento: a correção não converte valores. Nada foi alterado.");
  // D-PROD-158: `duplicado_de_id` de outro tenant/empresa (ou que não existe mais).
  if (field === 'duplicado_de_id' && (code === 'OPERACAO_REFERENCIA_INVALIDA' || code === 'REQUEST_VALIDATION_FAILED')) {
    // Revisão TELA-04: a origem pode ter sido descartada (DELETE do rascunho); a tela deixa de enviar a proveniência.
    return t("finance.oLancamentoDeOrigemDestaCopiaNao", "O lançamento de origem desta cópia não existe nesta empresa (pode ter sido descartado). Salve de novo: a cópia será gravada como rascunho novo, sem o vínculo de origem. Nada foi gravado.");
  }
  switch (code) {
    case 'OPERACAO_RETIFICACAO_BLOQUEADA':
    case 'OPERACAO_EXCLUSAO_BLOQUEADA': {
      const acao = code === 'OPERACAO_RETIFICACAO_BLOQUEADA' ? t("finance.aCorrecao", "A correção") : t("finance.aExclusao", "A exclusão");
      const motivos = Array.isArray(details.motivos) ? details.motivos : [];
      const textos = motivos.map((/** @type {unknown} */ m) => mensagemDoMotivo(m, c));
      return (textos.length ? t("finance.foiRecusadaPeloServidorNadaFoiAlterado", "{{acao}} foi recusada pelo servidor: {{textos}} Nada foi alterado.", { acao, textos: textos.join(' ') }) : t("finance.foiRecusadaPeloServidorHaVinculoQue", "{{acao}} foi recusada pelo servidor (há vínculo que impede). Nada foi alterado.", { acao }));
    }
    case 'OPERACAO_FINANCEIRA_NOT_FOUND':
      return t("finance.lancamentoNaoEncontradoNestaEmpresaALista", "Lançamento não encontrado nesta empresa. A lista será atualizada.");
    case 'IDEMPOTENCY_EFEITO_EXCLUIDO':
      // Reenvio de um POST cujo rascunho já foi descartado: definitivo, a pendência sai.
      return t("finance.esteEnvioRepetiaUmRascunhoQueJa", "Este envio repetia um rascunho que já foi descartado. Salve de novo para criar um rascunho novo. Nada foi gravado.");
    case 'TITULO_FINANCEIRO_NOT_FOUND':
      return t("finance.parcelaNaoEncontradaNesteLancamentoRecarregueO", "Parcela não encontrada neste lançamento. Recarregue o lançamento.");
    case 'LIQUIDACAO_FINANCEIRA_NOT_FOUND':
      return t("finance.baixaNaoEncontradaNesteLancamentoRecarregueO", "Baixa não encontrada neste lançamento. Recarregue o lançamento.");
    case 'PERFIL_FINANCEIRO_NAO_CONFIGURADO':
      return t("finance.configureOPerfilFinanceiroDaEmpresaPais", "Configure o perfil financeiro da empresa (país, moeda e formato) antes de lançar. Nada foi gravado.");
    case 'PERFIL_FINANCEIRO_MOEDA_EM_USO':
      return reason === 'estoque_legado_brl'
        ? t("finance.aMoedaPrecisaContinuarBrlEstaEmpresa", "A moeda precisa continuar BRL: esta empresa tem estoque com custo registrado em reais. País e formato podem mudar. Nada foi gravado.")
        : t("finance.aMoedaNaoPodeSerTrocadaEsta", "A moeda não pode ser trocada: esta empresa já tem lançamentos. País e formato podem mudar. Nada foi gravado.");
    case 'OPERACAO_STATUS_INVALIDO':
      return t("finance.esteLancamentoMudouDeSituacaoJaFoi", "Este lançamento mudou de situação (já foi confirmado, cancelado, excluído, corrigido ou descartado). Recarregue e confira. Nada foi gravado.");
    case 'OPERACAO_VERSAO_CONFLITO':
      return t("finance.oLancamentoFoiAlteradoEmOutroLugar", "O lançamento foi alterado em outro lugar (outra pessoa ou outra aba). Recarregue o lançamento e refaça a alteração. Nada foi gravado.");
    case 'OPERACAO_DOCUMENTO_DUPLICADO':
      if (reason === 'documento_de_entrada_manual') {
        return (details?.entrada_numero ? t("finance.esteDocumentoJaEstaNaEntradaManual", "Este documento já está na entrada manual de estoque nº {{entrada_numero}}: a mercadoria já entrou por ela. Escolha “Já entrou” para ligar a compra a essa entrada. Nada foi gravado.", { entrada_numero: details.entrada_numero }) : t("finance.esteDocumentoJaEstaNaEntradaManual2", "Este documento já está na entrada manual de estoque: a mercadoria já entrou por ela. Escolha “Já entrou” para ligar a compra a essa entrada. Nada foi gravado."));
      }
      // D-PROD-671: a venda cujo documento já está numa saída manual.
      if (reason === 'documento_de_saida_manual') {
        return (details?.saida_numero ? t("finance.esteDocumentoJaEstaNaSaidaManual", "Este documento já está na saída manual de estoque nº {{saida_numero}}: a mercadoria já saiu por ela. Escolha “Já saiu” para ligar a venda a essa saída. Nada foi gravado.", { saida_numero: details.saida_numero }) : t("finance.esteDocumentoJaEstaNaSaidaManual2", "Este documento já está na saída manual de estoque: a mercadoria já saiu por ela. Escolha “Já saiu” para ligar a venda a essa saída. Nada foi gravado."));
      }
      return t("finance.jaExisteUmLancamentoConfirmadoComEste", "Já existe um lançamento confirmado com este número de documento para este parceiro e direção. Confira antes de confirmar de novo. Nada foi gravado.");
    // D-PROD-724: a ligação com o Estoque (D-PROD-671, 673 e 674).
    case 'OPERACAO_VINCULO_ESTOQUE_INVALIDO':
      return t("finance.nadaFoiGravado5", "{{reason}} Nada foi gravado.", { reason: mensagemDoVinculoInvalido(reason, details, c.direcao ?? null) });
    case 'OPERACAO_RATEIO_INVALIDO':
      return mensagemDoRateio(reason, details, c, linha);
    case 'OPERACAO_PARCELAS_INVALIDAS':
      return t("finance.nadaFoiGravado4", "{{PARCELAS_INVALIDAS}}{{linha}} Nada foi gravado.", { PARCELAS_INVALIDAS: PARCELAS_INVALIDAS[reason ?? ''] ?? t("finance.asParcelasSaoInvalidas", "As parcelas são inválidas."), linha });
    case 'OPERACAO_REFERENCIA_INVALIDA':
      return t("finance.nadaFoiGravado3", "{{REFERENCIA_INVALIDA}}{{linha}} Nada foi gravado.", { REFERENCIA_INVALIDA: REFERENCIA_INVALIDA[reason ?? ''] ?? (field ? t("finance.referenciaInvalidaNoCampo", "Referência inválida no campo \"{{field}}\".", { field }) : t("finance.referenciaInvalida", "Referência inválida.")), linha });
    case 'OPERACAO_VALORES_INVALIDOS': {
      const daLinha = mensagemDaLinhaDoRateio(reason, details, c, linha);
      if (daLinha) return t("finance.nadaFoiGravado2", "{{daLinha}} Nada foi gravado.", { daLinha });
      return t("finance.nadaFoiGravado", "{{VALORES_INVALIDOS}}{{linha}} Nada foi gravado.", { VALORES_INVALIDOS: VALORES_INVALIDOS[reason ?? ''] ?? t("finance.valoresInvalidosNoLancamento", "Valores inválidos no lançamento."), linha });
    }
    case 'OPERACAO_COM_LIQUIDACOES':
      return t("finance.esteLancamentoTemPagamentosRecebimentosRegistradosEstorne", "Este lançamento tem pagamentos/recebimentos registrados. Estorne as baixas antes de cancelar. Nada foi alterado.");
    case 'ESTOQUE_JA_CONSUMIDO': {
      const qtd = details.entrada != null ? t("finance.entradaEDisponivel", " (entrada {{entrada}}, disponível {{disponivel}})", { entrada: kg(details.entrada, c), disponivel: kg(details.disponivel, c) }) : '';
      return t("finance.aMercadoriaJaFoiUsadaNoEstoque", "A mercadoria{{linha}} já foi usada no estoque{{qtd}}. O lançamento não pode ser cancelado enquanto ela estiver consumida. Nada foi alterado.", { linha, qtd });
    }
    case 'ESTOQUE_SALDO_INSUFICIENTE':
      if (reason === 'estoque_atual_insuficiente') {
        return t("finance.estoqueDoProdutoInsuficienteAtualPedidoNada", "Estoque do produto insuficiente{{linha}}: atual {{estoque_atual}}, pedido {{solicitado}}. Nada foi gravado.", { linha, estoque_atual: kg(details.estoque_atual, c), solicitado: kg(details.solicitado, c) });
      }
      return (details.disponivel != null ? t("finance.saldoInsuficienteNoLocalEscolhidoDisponivelPedido", "Saldo insuficiente no local escolhido{{linha}}: disponível {{disponivel}}, pedido {{solicitado}}. Nada foi gravado.", { linha, disponivel: kg(details.disponivel, c), solicitado: kg(details.solicitado, c) }) : t("finance.saldoInsuficienteNoLocalEscolhidoNadaFoi", "Saldo insuficiente no local escolhido{{linha}}. Nada foi gravado.", { linha }));
    case 'TITULO_NAO_LIQUIDAVEL':
      return t("finance.estaParcelaNaoAceitaBaixaAgoraPrevista", "Esta parcela não aceita baixa agora (prevista, quitada ou cancelada). Recarregue o lançamento.");
    case 'LIQUIDACAO_EXCEDE_SALDO':
      return t("finance.oValorInformadoEMaiorQueO", "O valor informado{{valor}} é maior que o saldo da parcela{{valor2}}. Nada foi gravado.", { valor: details.valor != null ? ` (${dinheiro(details.valor, c)})` : '', valor2: details.saldo != null ? ` (${dinheiro(details.saldo, c)})` : '' });
    case 'LIQUIDACAO_JA_ESTORNADA':
      return t("finance.estaBaixaJaFoiEstornadaRecarregueO", "Esta baixa já foi estornada. Recarregue o lançamento.");
    case 'FINANCEIRO_DATA_FUTURA': {
      const hoje = details.hoje ? (details.fuso ? t("finance.hojeNaFazendaComFuso", " (hoje na fazenda: {{hoje}}, fuso {{fuso}})", { hoje: formatarDia(details.hoje, c.locale), fuso: String(details.fuso) }) : t("finance.hojeNaFazenda", " (hoje na fazenda: {{hoje}})", { hoje: formatarDia(details.hoje, c.locale) })) : '';
      return t("finance.aDataEFuturaParaAFazenda", "A data {{valor}}é futura para a fazenda{{hoje}}. Use uma data até hoje. Nada foi gravado.", { valor: details.data ? `${formatarDia(details.data, c.locale)} ` : '', hoje });
    }
    case 'EMPRESA_FUSO_NAO_CONFIGURADO':
      return t("finance.aEmpresaNaoTemFusoHorarioConfigurado3", "A empresa não tem fuso horário configurado: o administrador precisa definir o fuso em Administração › Empresa. Nada foi gravado.");
    case 'IDEMPOTENCY_CONFLICT':
      return t("finance.esteEnvioJaFoiUsadoComOutro", "Este envio já foi usado com outro conteúdo. Recarregue e confira o registro antes de repetir. Nada foi gravado.");
    case 'IDEMPOTENCY_IN_PROGRESS':
      return t("finance.oEnvioAnteriorAindaEstaSendoProcessado", "O envio anterior ainda está sendo processado. Aguarde alguns segundos e tente de novo: o mesmo envio não será duplicado.");
    case 'CONCURRENCY_CONFLICT':
      return c.comandoIdempotente
        ? t("finance.outraOperacaoMexiaNosMesmosDadosAo2", "Outra operação mexia nos mesmos dados ao mesmo tempo. Nada foi gravado. Tente novamente: o mesmo envio não será duplicado.")
        : t("finance.outraOperacaoMexiaNosMesmosDadosAo", "Outra operação mexia nos mesmos dados ao mesmo tempo. Nada foi gravado. Recarregue e tente novamente.");
    case 'REQUEST_VALIDATION_FAILED':
      if (reason && VALIDACAO[reason]) return `${VALIDACAO[reason]}${linha}`;
      return null;
    default:
      return null;
  }
};

const INVIAVEL_RECALCULO = /** @type {Record<string, string>} */ ({
  get movimento_ja_excluido() { return t("finance.esteMovimentoJaFoiExcluido", "Este movimento já foi excluído."); },
  get movimento_e_estorno() { return t("finance.esteRegistroFazParteDeUmaExclusao", "Este registro faz parte de uma exclusão; exclua o movimento original."); },
  get origem_nao_suportada() { return t("finance.aExclusaoComRecalculoDesteTipoDe", "A exclusão com recálculo deste tipo de movimento ainda não está disponível."); },
  get historico_nao_reproduzivel() { return t("finance.oHistoricoDesteProdutoTemMovimentosQue", "O histórico deste produto tem movimentos que o sistema não sabe recalcular (saldo importado ou lançamento antigo)."); },
  get replay_diverge_do_gravado() { return t("finance.osValoresGravadosDesteProdutoNaoBatem", "Os valores gravados deste produto não batem com o recálculo; a exclusão foi bloqueada por segurança."); },
  get cocho_fechamento_nao_reproduzivel() { return t("finance.oCustoDoFechamentoDeUmLancamento", "O custo do fechamento de um lançamento de cocho posterior não pôde ser refeito com segurança."); },
  get cocho_custo_divergente_do_movimento() { return t("finance.oCustoGravadoNumLancamentoDeCocho", "O custo gravado num lançamento de cocho posterior não bate com a saída de estoque dele."); },
  get reatribuicao_de_camada() { return t("finance.umMovimentoPosteriorTeriaDeTrocarDe", "Um movimento posterior teria de trocar de lote de forma que esta versão ainda não faz."); },
  get recalculo_nao_confere() { return t("finance.oRecalculoNaoFechouComOGravado", "O recálculo não fechou com o gravado."); },
});

/** D-PROD-314: nome do registro posterior na mensagem "exclua primeiro…" (pelo tipo, ou pela origem). */
const NOME_DO_POSTERIOR = /** @type {Record<string, string>} */ ({
  get suplementacao() { return t("finance.oLancamentoNoCocho", "o lançamento no cocho"); },
  get saida_manual() { return t("finance.aSaida", "a saída"); },
  get venda_financeiro() { return t("finance.aVenda", "a venda"); },
  get compra_financeiro() { return t("finance.aCompra", "a compra"); },
  get transferencia_enviada() { return t("finance.aTransferencia", "a transferência"); },
  get transferencia_recebida() { return t("finance.aTransferencia", "a transferência"); },
  get ajuste_sobra() { return t("finance.oAjusteDeInventario", "o ajuste de inventário"); },
  get ajuste_falta() { return t("finance.oAjusteDeInventario", "o ajuste de inventário"); },
  get Entrada() { return t("finance.aEntrada", "a entrada"); },
  get 'Saída'() { return t("finance.aSaida", "a saída"); },
});
const NOME_DA_ORIGEM_POSTERIOR = /** @type {Record<string, string>} */ ({
  get suplementacao() { return t("finance.oLancamentoNoCocho", "o lançamento no cocho"); },
  get abastecimento_patrimonio() { return t("finance.oAbastecimento", "o abastecimento"); },
  get apontamento_atividade() { return t("finance.aAtividade", "a atividade"); },
  // ATIVIDADES-E1: o produto gasto num apontamento de processo.
  get processo_area() { return t("finance.oApontamentoDoProcesso", "o apontamento do processo"); },
});

/**
 * D-PROD-273 (fatia 4) — recusas da exclusão com recálculo (iguais em todas as origens de saída): mensagem clara,
 * ou null para outro código.
 * @param {string|null} code @param {string|null} reason @param {Record<string, any>} details
 */
export const mensagemRecalculoDaExclusao = (code, reason, details = {}) => {
  if (code === 'ESTOQUE_EXCLUSAO_SALDO_NEGATIVO') {
    return (details.movimento_numero != null ? t("finance.semEsteMovimentoOSaldoDoDeposito", "Sem este movimento o saldo do depósito ficaria negativo no movimento nº {{movimento_numero}}. A exclusão não é possível. Nada foi alterado.", { movimento_numero: details.movimento_numero }) : t("finance.semEsteMovimentoOSaldoDoDeposito2", "Sem este movimento o saldo do depósito ficaria negativo. A exclusão não é possível. Nada foi alterado."));
  }
  // D-PROD-282 (revisão): o controle de lote do produto mudou depois do movimento — estorno e exclusão recusados.
  if (code === 'ESTOQUE_ESTORNO_MODO_LOTE_DIVERGENTE') {
    return reason === 'movimento_com_lote'
      ? t("finance.esteMovimentoFoiLancadoQuandoOProduto2", "Este movimento foi lançado quando o produto controlava lote, e o produto não controla mais. Ele não pode ser excluído. Para corrigir, lance um ajuste ou um movimento novo. Nada foi alterado.")
      : t("finance.esteMovimentoFoiLancadoQuandoOProduto", "Este movimento foi lançado quando o produto não controlava lote, e agora o produto controla. Ele não pode ser excluído. Para corrigir, lance um ajuste ou um movimento novo. Nada foi alterado.");
  }
  // D-PROD-314 — só o último: há registro lançado depois, no mesmo produto e depósito, que ainda vale.
  if (code === 'ESTOQUE_EXCLUSAO_REGISTRO_POSTERIOR') {
    const d = details ?? {};
    const nome = NOME_DA_ORIGEM_POSTERIOR[String(d.posterior_origem)] ?? NOME_DO_POSTERIOR[String(d.posterior_tipo)] ?? t("finance.oMovimento", "o movimento");
    const dia = typeof d.posterior_data === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d.posterior_data) ? t("finance.deData", " de {{data}}", { data: d.posterior_data.split('-').reverse().join('/') }) : '';
    const numero = d.posterior_numero != null ? t("finance.numeroNoFim", " nº {{numero}}", { numero: d.posterior_numero }) : '';
    const onde = d.local_nome ? t("finance.noDepositoNome", " no depósito {{deposito}}", { deposito: d.local_nome }) : t("finance.noDeposito", " no depósito");
    return t("finance.haRegistroLancadoDepoisDesteExcluaPrimeiro", "Há registro lançado depois deste{{onde}}. Exclua primeiro o mais recente: {{nome}}{{numero}}{{dia}}. Nada foi alterado.", { onde, nome, numero, dia });
  }
  if (code === 'ESTOQUE_RECALCULO_VOLUME_EXCEDIDO') return t("finance.haMovimentosDemaisDesteProdutoDepoisDeste", "Há movimentos demais deste produto depois deste para recalcular de uma vez. Procure o suporte. Nada foi alterado.");
  // Escolha do proprietário (2026-11-23): com contagem de inventário depois, no depósito, a exclusão é recusada.
  if (code === 'ESTOQUE_EXCLUSAO_RECALCULO_INVIAVEL' && reason === 'ajuste_de_inventario_posterior') {
    const qual = details.ajuste_numero != null ? t("finance.ajusteNumero", " (ajuste nº {{numero}})", { numero: details.ajuste_numero }) : details.movimento_numero != null ? t("inventory.movimentoNumero", " (movimento nº {{numero}})", { numero: details.movimento_numero }) : '';
    return t("finance.haUmaContagemDeInventarioDepoisDeste", "Há uma contagem de inventário{{qual}} depois deste movimento no depósito; exclua a contagem primeiro ou faça uma nova contagem. Nada foi alterado.", { qual });
  }
  if (code === 'ESTOQUE_EXCLUSAO_RECALCULO_INVIAVEL') return t("finance.nadaFoiAlterado2", "{{INVIAVEL_RECALCULO}} Nada foi alterado.", { INVIAVEL_RECALCULO: INVIAVEL_RECALCULO[String(reason)] ?? t("finance.aExclusaoComRecalculoNaoESegura", "A exclusão com recálculo não é segura para este movimento.") });
  return null;
};

/**
 * Mensagem clara por código. Nunca devolve vazio; código desconhecido cai na
 * mensagem pública do `ApiError` (catálogo local) ou no fallback.
 * @param {unknown} erro
 * @param {string} fallback
 * @param {ContextoMoeda} [contexto] moeda/locale para formatar valores de `details`
 */
export const mensagemErroGestao = (erro, fallback, contexto = {}) => {
  const { code, field, reason, details } = lerErroGestao(erro);
  // D-PROD-273 (fatia 4): recusas da exclusão com recálculo (venda do financeiro e as outras saídas).
  const recalculo = mensagemRecalculoDaExclusao(code, reason, details);
  if (recalculo) return recalculo;
  const doLancamento = mensagemLancamento(code, field, reason, { ...details, motivos: motivosDoErro(erro) }, contexto);
  if (doLancamento) return doLancamento;
  switch (code) {
    case 'ACAO_NAO_PERMITIDA':
      return t("finance.voceNaoTemPermissaoParaEstaAcao", "Você não tem permissão para esta ação nesta tela. Peça ao administrador para liberar.");
    case 'EMPRESA_NOT_FOUND':
      return t("finance.empresaNaoEncontradaSelecioneAEmpresaNovamente", "Empresa não encontrada. Selecione a empresa novamente.");
    case 'PARCEIRO_NOT_FOUND':
      return t("finance.parceiroNaoEncontradoNestaEmpresaALista", "Parceiro não encontrado nesta empresa. A lista será atualizada.");
    case 'PARCEIRO_DOCUMENTO_INVALIDO':
      return t("finance.invalidoConfiraOsDigitosNadaFoiGravado", "{{ROTULO_DOCUMENTO}} inválido: confira os dígitos. Nada foi gravado.", { ROTULO_DOCUMENTO: ROTULO_DOCUMENTO[field ?? ''] ?? 'CPF/CNPJ' });
    case 'PARCEIRO_DOCUMENTO_DUPLICADO': {
      const doc = ROTULO_DOCUMENTO[field ?? ''] ?? t("finance.documentoMinusculo", "documento");
      const numero = details.numero_cadastro != null ? t("finance.cadastroNumero", " (cadastro nº {{numero}})", { numero: String(details.numero_cadastro) }) : '';
      return t("finance.jaExisteUmParceiroComEsteNesta", "Já existe um parceiro com este {{doc}} nesta empresa{{numero}}. Nada foi gravado.", { doc, numero });
    }
    case 'PARCEIRO_FUNCIONARIO_SEM_PAPEL':
      // D-PROD-208: tipo, cargo e custos do funcionário só com o papel Funcionário.
      return t("finance.osDadosDoFuncionarioTipoCargoE", "Os dados do funcionário (tipo, cargo e custos) só valem com o papel Funcionário marcado. Nada foi gravado.");
    case 'CENTRO_CUSTO_NOT_FOUND':
      return t("finance.centroDeCustoNaoEncontradoNestaEmpresa", "Centro de custo não encontrado nesta empresa. A lista será atualizada.");
    case 'CENTRO_RESULTADO_NOT_FOUND':
      return t("finance.centroDeResultadoNaoEncontradoNestaEmpresa", "Centro de resultado não encontrado nesta empresa. A lista será atualizada.");
    case 'CENTRO_NOME_CONFLITO':
      return t("finance.jaExisteUmCentroComEsteNome", "Já existe um centro com este nome nesta empresa. Nada foi gravado.");
    case 'CENTRO_HIERARQUIA_INVALIDA':
      return HIERARQUIA[reason ?? ''] ?? t("finance.paiInvalidoParaEsteCentroNadaFoi", "Pai inválido para este centro. Nada foi gravado.");
    case 'CENTRO_COM_FILHOS_ATIVOS':
      return t("finance.esteCentroTemCentrosFilhosAtivosInative", "Este centro tem centros filhos ativos. Inative os filhos antes. Nada foi gravado.");
    case 'CENTRO_LIMITE_ATIVOS': {
      const limite = details.limite != null ? String(details.limite) : '1000';
      return t("finance.estaEmpresaJaTemCentrosAtivosDeste", "Esta empresa já tem {{limite}} centros ativos deste tipo. Inative algum antes de criar ou reativar. Nada foi gravado.", { limite });
    }
    case 'CENTRO_INATIVO':
      return t("finance.haCentroInativoNaSelecaoCentroInativo", "Há centro inativo na seleção: centro inativo não recebe vínculo novo. Nada foi gravado.");
    case 'NATUREZA_FINANCEIRA_NOT_FOUND':
      return t("finance.naturezaFinanceiraNaoEncontradaNestaEmpresaA", "Natureza financeira não encontrada nesta empresa. A lista será atualizada.");
    case 'NATUREZA_NOME_CONFLITO':
      return t("finance.jaExisteUmaNaturezaComEsteNome", "Já existe uma natureza com este nome e tipo nesta empresa. Nada foi gravado.");
    case 'NATUREZA_HIERARQUIA_INVALIDA':
      if (reason === 'profundidade_maxima' && details.maximo != null) {
        return t("finance.aHierarquiaUltrapassariaONumeroMaximoDe", "A hierarquia ultrapassaria o número máximo de níveis permitido ({{maximo}}).", { maximo: String(details.maximo) });
      }
      return HIERARQUIA_NATUREZA[reason ?? ''] ?? t("finance.paiInvalidoParaEstaNaturezaNadaFoi", "Pai inválido para esta natureza. Nada foi gravado.");
    case 'NATUREZA_COM_FILHOS_ATIVOS':
      return t("finance.estaNaturezaTemNaturezasFilhasAtivasInative", "Esta natureza tem naturezas filhas ativas. Inative as filhas antes. Nada foi gravado.");
    case 'REQUEST_VALIDATION_FAILED':
      return field ? t("finance.dadosInvalidosNoCampoReviseETente", "Dados inválidos no campo \"{{field}}\". Revise e tente novamente.", { field }) : t("finance.dadosInvalidosReviseOFormularioETente", "Dados inválidos. Revise o formulário e tente novamente.");
    default:
      return getApiErrorMessage(erro, fallback);
  }
};

/** D-PROD-724: a recusa veio do lançamento gerado pelo Estoque (não da entrada ou da saída). @param {unknown} erro */
export const ehErroDaConta = (erro) => /^(OPERACAO_|PERFIL_FINANCEIRO|FINANCEIRO_|PARCEIRO_|CENTRO_|NATUREZA_|ACAO_NAO_PERMITIDA)/.test(String(lerErroGestao(erro).code ?? ''));

/** Códigos que significam "o registro não existe mais": a tela relê a lista. */
export const ehNaoEncontradoGestao = (erro) =>
  [
    'PARCEIRO_NOT_FOUND',
    'CENTRO_CUSTO_NOT_FOUND',
    'CENTRO_RESULTADO_NOT_FOUND',
    'NATUREZA_FINANCEIRA_NOT_FOUND',
    // D-PROD-155
    'OPERACAO_FINANCEIRA_NOT_FOUND',
    'TITULO_FINANCEIRO_NOT_FOUND',
    'LIQUIDACAO_FINANCEIRA_NOT_FOUND',
  ].includes(lerErroGestao(erro).code ?? '');

/**
 * Mensagem de um BLOQUEIO da prévia (`{code, field, reason, details}`), no mesmo
 * vocabulário dos erros.
 * @param {{ code?: string, field?: string, reason?: string, details?: Record<string, any> }} bloqueio
 * @param {ContextoMoeda} [contexto]
 */
export const mensagemDoBloqueio = (bloqueio, contexto = {}) =>
  // A prévia só confere: o rascunho JÁ está salvo e nada é tentado, então o
  // fecho dos erros de comando ("Nada foi gravado.") seria falso aqui.
  semFechoDeComando(mensagemErroGestao({ cause: { code: bloqueio?.code, field: bloqueio?.field, reason: bloqueio?.reason, details: bloqueio?.details ?? {} } }, t("finance.haUmaPendenciaQueImpedeAConfirmacao", "Há uma pendência que impede a confirmação."), contexto));

const RE_NUMERO = /^-?\d+(?:\.\d+)?$/;

/**
 * Texto de um aviso da prévia. Aviso NÃO é bloqueio (o servidor manda os
 * bloqueios à parte): nunca vira "pendência que impede a confirmação". Como nos
 * erros, só o `codigo` (e o valor `residuo_total`) é lido — a `mensagem` do
 * servidor não é exibida.
 * @param {unknown} aviso
 * @param {ContextoMoeda & { direcao?: string, residuoTotal?: string|null, semEstoque?: boolean }} [contexto]
 *   `semEstoque`: nenhum item movimenta estoque (só serviços) — o aviso não fala em lote
 *   `residuoTotal`: soma dos resíduos das linhas da prévia (se o aviso não trouxer o total)
 */
export const mensagemDoAvisoDoPlano = (aviso, contexto = {}) => {
  const codigo = ehObjeto(aviso) && typeof aviso.codigo === 'string' ? aviso.codigo : null;
  if (codigo === 'desconto_acrescimo_rateados') {
    if (contexto.semEstoque) return t("finance.descontoEAcrescimoDoCabecalhoForamRateados3", "Desconto e acréscimo do cabeçalho foram rateados entre os itens proporcionalmente ao subtotal (valor líquido por item). Nenhum item deste lançamento movimenta o estoque.");
    return contexto.direcao === 'RECEBER'
      ? t("finance.descontoEAcrescimoDoCabecalhoForamRateados2", "Desconto e acréscimo do cabeçalho foram rateados entre os itens proporcionalmente ao subtotal (receita líquida por item). A saída do estoque continua valorizada pelo custo médio do estoque.")
      : t("finance.descontoEAcrescimoDoCabecalhoForamRateados", "Desconto e acréscimo do cabeçalho foram rateados entre os itens proporcionalmente ao subtotal: o custo do lote é o valor líquido da mercadoria.");
  }
  if (codigo === 'despesas_no_custo') {
    return t("finance.asDespesasDaCompraForamDivididasEntre", "As despesas da compra foram divididas entre as mercadorias e entram no custo do lote. As cobradas à parte não entram nas parcelas deste lançamento.");
  }
  if (codigo === 'residuo_custo_estoque') {
    const doAviso = ehObjeto(aviso) && typeof aviso.residuo_total === 'string' && RE_NUMERO.test(aviso.residuo_total) ? aviso.residuo_total : null;
    const total = doAviso ?? contexto.residuoTotal ?? null;
    return (total ? t("finance.diferencaDeArredondamentoDoCustoNoTotal", "Diferença de arredondamento do custo: {{total}} no total. O custo por kg do estoque tem 8 casas; essa diferença fica fora do custo do lote e o título não muda.", { total: dinheiroFino(total, contexto, 8) }) : t("finance.diferencaDeArredondamentoDoCustoOCusto", "Diferença de arredondamento do custo. O custo por kg do estoque tem 8 casas; essa diferença fica fora do custo do lote e o título não muda."));
  }
  return t("finance.haUmAvisoDoPlanoParaConferir", "Há um aviso do plano para conferir antes de confirmar.");
};
