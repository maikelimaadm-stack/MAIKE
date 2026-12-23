/**
 * Estoque → Novo movimento → Saída (D-PROD-264): regras PURAS do formulário da saída manual e as mensagens. Sem
 * rede e sem ponto flutuante: a quantidade é TEXTO (lida com `lerNumeroLocal`, que nunca arredonda).
 *
 * Escolhas do proprietário: o motivo vem do CADASTRO de motivos de saída (padrões Perda, Consumo interno, Doação,
 * Vencimento; o usuário cria, renomeia e desativa); NÃO se digita valor (o servidor valoriza pelo custo médio do
 * depósito); excluir só se o produto não teve outro movimento naquele depósito depois.
 * D-PROD-271: editar a observação sozinha, ou a edição completa (o mesmo formulário preenchido com a versão vigente,
 * `formularioDaSaida`; o corpo da criação + `versao` e `motivo_edicao`, `montarCorpoEdicaoSaida`), que o servidor só
 * aceita se o produto não teve outro movimento naquele depósito depois.
 * O servidor repete todas as regras e é quem bloqueia de fato.
 */
import { getApiErrorMessage } from '@/apis/_core/ApiError';
import { lerErroGestao } from '@/lib/gestaoErros';
import { lerNumeroLocal } from '@/lib/dinheiroDecimal';
import { formatarQtd } from '@/lib/estoqueConsultaRegras';
import { LIMITES_ENTRADA, LOCALE_ENTRADA, paraCampo, produtoDaLinhaGravada, unidadeEstoqueDe } from '@/lib/estoqueEntradasRegras';
import { mensagemRecusaRecalculo } from '@/lib/estoqueRecalculoExclusao';
import { mensagemDoDocumentoLigado } from '@/lib/vinculoEstoqueRegras';
import { corpoDosLotes, linhaGravadaDe } from './estoqueLotesRegras.js';
import { t } from '@/lib/i18n';

export const MAX_ITENS_SAIDA = 50;
const TAMANHO_DOCUMENTO = 64;
export const ROTULO_STATUS_SAIDA = Object.freeze({ get CONFIRMADA() { return t("inventory.confirmada", "Confirmada"); }, get EXCLUIDA() { return t("inventory.excluida", "Excluída"); } });

let sequenciaDeLinha = 0;
/** Uma linha de produto vazia da saída (a `chave` é só da tela, para o React). */
export const linhaVaziaSaida = () => ({
  chave: `s${++sequenciaDeLinha}`,
  produto: /** @type {null | { id: string, rotulo: string, unidade_estoque: string, peso_por_saco_kg: string|null }} */ (null),
  deposito: /** @type {null | { id: string, rotulo: string }} */ (null),
  unidade: '',
  quantidade: '',
});

/** @param {string} hoje AAAA-MM-DD */
export const formularioVazioSaida = (hoje) => ({
  motivo: /** @type {null | { id: string, nome: string }} */ (null),
  data_saida: hoje,
  centro_custo: /** @type {null | { id: string, rotulo: string }} */ (null),
  centro_resultado: /** @type {null | { id: string, rotulo: string }} */ (null),
  observacao: '',
  // D-PROD-724: o número da nota (D-PROD-671), para ligar a venda e avisar documento parecido.
  documento_numero: '',
  itens: [linhaVaziaSaida()],
});

/** @param {string} texto */
const lerDecimal = (texto) => lerNumeroLocal(texto, LOCALE_ENTRADA, LIMITES_ENTRADA);
const tamanho = (/** @type {string} */ t) => [...String(t ?? '').trim()].length;
const ehZeroCanonico = (/** @type {string} */ v) => /^0(\.0*)?$/.test(v);

/**
 * Confere o formulário. `{ erros, ok }`: `erros` do cabeçalho por campo (`motivo`, `data_saida`, `itens`) e de cada
 * linha como `itens.<i>.<campo>`, em português. @param {any} form @param {string} hoje
 */
export const validarFormularioSaida = (form, hoje) => {
  /** @type {Record<string, string>} */
  const erros = {};
  if (!form.motivo?.id) erros.motivo = t("inventory.escolhaOMotivoDaSaida", "Escolha o motivo da saída.");
  if (!form.data_saida) erros.data_saida = t("inventory.informeAData", "Informe a data.");
  else if (form.data_saida > hoje) erros.data_saida = t("inventory.aDataNaoPodeSerPosteriorA", "A data não pode ser posterior a hoje.");
  const itens = Array.isArray(form.itens) ? form.itens : [];
  if (!itens.length) erros.itens = t("inventory.incluaAoMenosUmProduto", "Inclua ao menos um produto.");
  if (itens.length > MAX_ITENS_SAIDA) erros.itens = t("inventory.noMaximoProdutosPorSaida", "No máximo {{MAX_ITENS_SAIDA}} produtos por saída.", { MAX_ITENS_SAIDA });
  if (tamanho(form.documento_numero) > TAMANHO_DOCUMENTO) erros.documento_numero = t("inventory.noMaximoCaracteres3", "No máximo {{TAMANHO_DOCUMENTO}} caracteres.", { TAMANHO_DOCUMENTO });
  // D-PROD-574: o mesmo produto no mesmo depósito pode repetir em outra linha (outro lote ou outra quantidade).
  itens.forEach((/** @type {any} */ l, i) => {
    const p = `itens.${i}.`;
    if (!l.produto?.id) erros[`${p}produto`] = t("inventory.escolhaOProduto2", "Escolha o produto.");
    if (!l.deposito?.id) erros[`${p}deposito`] = t("inventory.escolhaODeposito", "Escolha o depósito.");
    if (!l.unidade) erros[`${p}unidade`] = t("inventory.escolhaAUnidade", "Escolha a unidade.");
    const quantidade = lerDecimal(l.quantidade);
    if (!quantidade.ok) erros[`${p}quantidade`] = quantidade.motivo === 'vazio' ? t("inventory.informeAQuantidade", "Informe a quantidade.") : t("inventory.quantidadeInvalidaAte4CasasDecimais", "Quantidade inválida (até 4 casas decimais).");
    else if (ehZeroCanonico(quantidade.valor)) erros[`${p}quantidade`] = t("inventory.aQuantidadeDeveSerMaiorQueZero", "A quantidade deve ser maior que zero.");
    // D-PROD-282: produto com lote — a escolha tem de fechar. D-PROD-550: o lote vencido entra sem confirmação.
    if (l.produto?.controla_lote && l.erroLote) erros[`${p}lotes`] = l.erroLote;
  });
  return { erros, ok: Object.keys(erros).length === 0 };
};

/** Corpo do POST (quantidade como TEXTO canônico; sem valor: o servidor usa o custo médio). @param {string} empresaId @param {any} form @param {string} operationId */
export const montarCorpoSaida = (empresaId, form, operationId) => ({
  empresa_id: empresaId,
  operation_id: operationId,
  motivo_id: form.motivo.id,
  data_saida: form.data_saida,
  centro_custo_id: form.centro_custo?.id ?? null,
  centro_resultado_id: form.centro_resultado?.id ?? null,
  observacao: tamanho(form.observacao) ? String(form.observacao).trim() : null,
  documento_numero: tamanho(form.documento_numero) ? String(form.documento_numero).trim() : null,
  itens: form.itens.map((/** @type {any} */ l) => ({
    produto_id: l.produto.id,
    local_estoque_id: l.deposito.id,
    unidade: l.unidade,
    quantidade: /** @type {any} */ (lerDecimal(l.quantidade)).valor,
    ...corpoDosLotes(l), // D-PROD-282: só com escolha manual (sem ela, FEFO no servidor)
  })),
});

// ─── edição completa (D-PROD-271) ──────────────────────────────────────────

/** @param {any} id @param {any} nome */
const opcaoOuNada = (id, nome) => (id ? { id: String(id), rotulo: String(nome ?? '') } : null);

/**
 * D-PROD-271 — o formulário da Saída preenchido com a versão VIGENTE (o detalhe do servidor), para a edição
 * completa. A quantidade canônica vira texto de campo ("50.0000" → "50"); o produto em saco traz o peso do saco
 * pelo fator da linha. Produto com lote: a linha guarda de onde saiu (`gravada`) e, sem outra escolha, fica nesses lotes.
 * @param {any} s detalhe da saída
 */
export const formularioDaSaida = (s) => {
  const itens = (Array.isArray(s?.itens) ? s.itens : []).map((/** @type {any} */ i) => ({
    ...linhaVaziaSaida(),
    gravada: linhaGravadaDe(i, i.local_estoque_id),
    produto: { ...produtoDaLinhaGravada(i), controla_lote: i.controla_lote === true },
    deposito: { id: String(i.local_estoque_id), rotulo: String(i.local_estoque_nome ?? '') },
    unidade: String(i.unidade ?? ''),
    quantidade: i.quantidade != null ? paraCampo(i.quantidade) : '',
  }));
  return {
    motivo: s?.motivo_id ? { id: String(s.motivo_id), nome: String(s.motivo_nome ?? '') } : null,
    data_saida: String(s?.data_saida ?? ''),
    centro_custo: opcaoOuNada(s?.centro_custo_id, s?.centro_custo_nome),
    centro_resultado: opcaoOuNada(s?.centro_resultado_id, s?.centro_resultado_nome),
    observacao: String(s?.observacao ?? ''),
    documento_numero: String(s?.documento_numero ?? ''),
    itens: itens.length ? itens : [linhaVaziaSaida()],
    gravadas: itens.map((/** @type {any} */ i) => i.gravada),
  };
};

/** "Duplicar": uma saída nova com os mesmos dados; os lotes não vão (a original continua valendo). @param {any} s @param {string} hoje */
export const formularioDaCopiaDaSaida = (s, hoje) => {
  const { gravadas: _gravadas, ...form } = formularioDaSaida(s);
  return { ...form, data_saida: hoje, documento_numero: '', itens: form.itens.map(({ gravada: _gravada, ...linha }) => linha) };
};

const corpoComItens = (/** @type {any} */ corpo, /** @type {any} */ form) => ({
  ...corpo,
  itens: corpo.itens.map((/** @type {any} */ item, /** @type {number} */ i) => (form.itens[i].produto?.controla_lote ? { ...item, item_id: form.itens[i].gravada?.item_id ?? null } : item)),
});

/**
 * D-PROD-271 — corpo do PATCH de SUBSTITUIÇÃO da saída: o MESMO corpo da criação (`montarCorpoSaida`) + a versão
 * lida, o motivo da edição e, na linha de produto com lote, a gravada que ela continua (`item_id`; null = linha nova):
 * sem `lotes`, o servidor mantém os lotes dela.
 * @param {string} empresaId @param {any} form @param {{ versao: number, motivoEdicao: string }} edicao @param {string} operationId
 */
export const montarCorpoEdicaoSaida = (empresaId, form, edicao, operationId) => ({
  ...corpoComItens(montarCorpoSaida(empresaId, form, operationId), form),
  versao: edicao.versao,
  motivo_edicao: String(edicao.motivoEdicao ?? '').trim(),
});

// ─── apresentação ───────────────────────────────────────────────────────────

/** Quantidade baixada de uma linha, na unidade de estoque do produto. @param {any} item */
export const quantidadeDaLinhaSaida = (item) => formatarQtd(item?.quantidade_estoque, item?.unidade_estoque);

/** Id da saída de um movimento do Kardex, quando o movimento é dela (pelo documento ou pela origem). @param {any} m */
export const saidaDoMovimento = (m) => {
  if (m?.documento?.tipo === 'SAIDA_ESTOQUE' && m.documento.id) return { id: String(m.documento.id), numero: String(m.documento.numero ?? ''), rotulo: String(m.documento.rotulo ?? '') };
  if (m?.origem_sistema === 'saida_estoque' && typeof m.lancamento_origem_id === 'string' && m.lancamento_origem_id) {
    return { id: m.lancamento_origem_id, numero: '', rotulo: t("inventory.saidaManual", "Saída manual") };
  }
  return null;
};

// ─── mensagens ──────────────────────────────────────────────────────────────

/** Recusas de campo da saída (`details.reason`). */
const INVALIDA = /** @type {Record<string, string>} */ ({
  get motivo_inexistente() { return t("inventory.oMotivoNaoExisteMaisEscolhaOutro", "O motivo não existe mais. Escolha outro."); },
  get motivo_inativo() { return t("inventory.oMotivoEstaInativoEscolhaOutroOu", "O motivo está inativo. Escolha outro ou reative-o em \"Motivos\"."); },
  get produto_inexistente() { return t("inventory.oProdutoNaoExisteNestaFazenda", "O produto não existe nesta fazenda."); },
  get produto_inativo() { return t("inventory.oProdutoEstaInativo", "O produto está inativo."); },
  get unidade_incompativel() { return t("inventory.aUnidadeEscolhidaNaoCombinaComO", "A unidade escolhida não combina com o estoque do produto."); },
  get peso_por_saco_ausente() { return t("inventory.oProdutoNaoTemOPesoDo", "O produto não tem o peso do saco cadastrado: informe em quilos."); },
  get par_duplicado() { return t("inventory.oMesmoProdutoApareceDuasVezesNo2", "O mesmo produto aparece duas vezes no mesmo depósito: some as quantidades."); },
  get quantidade_zero() { return t("inventory.aQuantidadeDeveSerMaiorQueZero", "A quantidade deve ser maior que zero."); },
  get data_futura() { return t("inventory.aDataDaSaidaEPosteriorA", "A data da saída é posterior a hoje na fazenda."); },
  get centro_custo_inexistente() { return t("inventory.oCentroDeCustoNaoExisteNesta", "O centro de custo não existe nesta fazenda."); },
  get centro_custo_inativo() { return t("inventory.oCentroDeCustoEstaInativo", "O centro de custo está inativo."); },
  get centro_resultado_inexistente() { return t("inventory.oCentroDeResultadoNaoExisteNesta", "O centro de resultado não existe nesta fazenda."); },
  get centro_resultado_inativo() { return t("inventory.oCentroDeResultadoEstaInativo", "O centro de resultado está inativo."); },
});

/**
 * "linha 2 (Ureia em Galpão insumos)" a partir de `details.indice` (0-based) ou `details.item_ordem` (1-based)
 * e das linhas do formulário. @param {Record<string, any>} details @param {any[]} itens
 */
const naLinha = (details, itens) => {
  const indice = Number.isInteger(details.indice) ? details.indice : Number.isInteger(details.item_ordem) ? details.item_ordem - 1 : null;
  if (indice == null) return { linha: '', unidade: undefined };
  const l = itens[indice];
  const nomes = [l?.produto?.rotulo, l?.deposito?.rotulo].filter(Boolean);
  const unidade = l?.produto ? unidadeEstoqueDe(l.produto) : undefined;
  const n = indice + 1;
  const linha = nomes.length === 2
    ? t("inventory.linhaComProdutoEDeposito", "linha {{n}} ({{produto}} em {{deposito}})", { n, produto: nomes[0], deposito: nomes[1] })
    : nomes.length ? t("inventory.linhaComNome", "linha {{n}} ({{nome}})", { n, nome: nomes[0] }) : t("inventory.linhaN", "linha {{n}}", { n });
  return { linha, unidade };
};

/**
 * Mensagem em português de um erro das Saídas, pelo CÓDIGO do servidor (a `message` do servidor nunca é exibida).
 * `itens` são as linhas do formulário, para dizer qual linha foi recusada.
 * @param {unknown} erro @param {string} padrao @param {any[]} [itens]
 */
export const mensagemErroSaida = (erro, padrao, itens = []) => {
  const recalculo = mensagemRecusaRecalculo(erro);
  if (recalculo) return recalculo;
  const { code, field, reason, details } = lerErroGestao(erro);
  const onde = naLinha(details, itens);
  switch (code) {
    case 'SAIDA_ESTOQUE_NOT_FOUND':
      return t("inventory.saidaNaoEncontradaNestaFazendaALista", "Saída não encontrada nesta fazenda. A lista será atualizada.");
    case 'SAIDA_ESTOQUE_INVALIDA':
      if (reason === 'nada_a_alterar') return t("inventory.nadaMudouNaObservacao", "Nada mudou na observação.");
      return (onde.linha ? t("inventory.naNadaFoiGravado", "{{INVALIDA}} Na {{linha}}. Nada foi gravado.", { INVALIDA: INVALIDA[String(reason)] ?? t("inventory.aSaidaFoiRecusada", "A saída foi recusada ({{field}}).", { field: field ?? t("inventory.dadosInvalidos", "dados inválidos") }), linha: onde.linha }) : t("inventory.nadaFoiGravado2", "{{INVALIDA}} Nada foi gravado.", { INVALIDA: INVALIDA[String(reason)] ?? t("inventory.aSaidaFoiRecusada", "A saída foi recusada ({{field}}).", { field: field ?? t("inventory.dadosInvalidos", "dados inválidos") }) }));
    case 'ESTOQUE_SALDO_INSUFICIENTE': {
      const disponivel = details.disponivel ?? details.estoque_atual;
      const valores = disponivel != null
        ? details.solicitado != null
          ? t("inventory.disponivelEPedido", ": disponível {{disponivel}}, pedido {{pedido}}", { disponivel: formatarQtd(String(disponivel), onde.unidade ?? 'KG'), pedido: formatarQtd(String(details.solicitado), onde.unidade ?? 'KG') })
          : t("inventory.soDisponivel", ": disponível {{disponivel}}", { disponivel: formatarQtd(String(disponivel), onde.unidade ?? 'KG') })
        : '';
      return (onde.linha ? t("inventory.naoHaSaldoSuficienteNaNadaFoi", "Não há saldo suficiente na {{linha}}{{valores}}. Nada foi gravado.", { linha: onde.linha, valores }) : t("inventory.naoHaSaldoSuficienteNoDepositoNada", "Não há saldo suficiente no depósito{{valores}}. Nada foi gravado.", { valores }));
    }
    // D-PROD-724: a saída ligada a uma venda e o documento repetido (D-PROD-671).
    case 'SAIDA_ESTOQUE_VINCULADA':
      return t("inventory.nadaFoiAlterado", "{{reason}} Nada foi alterado.", { reason: mensagemDoDocumentoLigado(reason, details, t("inventory.saidaMinusculo", "saída")) });
    case 'SAIDA_ESTOQUE_DOCUMENTO_CONFLITANTE':
      return t("inventory.esteDocumentoJaEstaNadaFoiGravado", "Este documento já está {{valor}}. Nada foi gravado.", { valor: details.lancamento_numero ? t("inventory.emUmLancamentoDeVendaComProdutos", "em um lançamento de venda com produtos (nº {{lancamento_numero}}): a mercadoria sai por ele, não por saída manual", { lancamento_numero: details.lancamento_numero }) : details.saida_numero ? t("inventory.naSaidaN", "na saída nº {{saida_numero}}", { saida_numero: details.saida_numero }) : t("inventory.emOutraSaidaConfirmada", "em outra saída confirmada") });
    case 'SAIDA_ESTOQUE_MOVIMENTO_POSTERIOR':
      return t("inventory.oProdutoJaTeveOutroMovimentoNeste", "O produto já teve outro movimento neste depósito depois desta saída: ela não pode ser excluída. Para corrigir, lance uma entrada. Nada foi alterado.");
    case 'SAIDA_ESTOQUE_STATUS_INVALIDO':
      return t("inventory.estaSaidaJaFoiExcluidaNadaFoi", "Esta saída já foi excluída. Nada foi alterado.");
    case 'SAIDA_ESTOQUE_VERSAO_CONFLITO':
      return t("inventory.aSaidaMudouDesdeQueFoiAberta2", "A saída mudou desde que foi aberta. Feche e abra de novo. Nada foi alterado.");
    case 'SAIDA_ESTOQUE_EDICAO_FISICA_NAO_SUPORTADA':
      return t("inventory.soAObservacaoSeEditaParaMudar3", "Só a observação se edita. Para mudar o resto, exclua a saída e lance outra.");
    case 'MOTIVO_SAIDA_DUPLICADO':
      return t("inventory.jaExisteUmMotivoDeSaidaCom", "Já existe um motivo de saída com este nome. Nada foi gravado.");
    case 'MOTIVO_SAIDA_NOT_FOUND':
      return t("inventory.motivoNaoEncontradoAListaSeraAtualizada", "Motivo não encontrado. A lista será atualizada.");
    case 'REQUEST_VALIDATION_FAILED':
      if (reason === 'nada_a_alterar') return t("inventory.nadaMudouNoMotivo", "Nada mudou no motivo.");
      return getApiErrorMessage(erro, padrao);
    case 'OPERACAO_VALORES_INVALIDOS':
      if (reason === 'valor_excede_limite_estoque') return t("inventory.aQuantidadePassaDoLimiteDoEstoque", "A quantidade passa do limite do estoque. Nada foi gravado.");
      return t("inventory.quantidadeInvalidaNadaFoiGravado", "Quantidade inválida. Nada foi gravado.");
    case 'ESTOQUE_LOCAL_INVALIDO':
      return t("inventory.oDepositoNaoExisteMaisOuEsta", "O depósito não existe mais ou está inativo. Nada foi gravado.");
    case 'EMPRESA_FUSO_NAO_CONFIGURADO':
      return t("inventory.oFusoHorarioDaFazendaNaoEsta", "O fuso horário da fazenda não está configurado (Empresa). Nada foi gravado.");
    case 'IDEMPOTENCY_CONFLICT':
      return t("inventory.estaOperacaoJaFoiEnviadaComOutro", "Esta operação já foi enviada com outro conteúdo. Feche a janela e abra de novo. Nada foi gravado.");
    default:
      return getApiErrorMessage(erro, padrao);
  }
};

/**
 * D-PROD-271 — mensagem em português de uma recusa da EDIÇÃO COMPLETA da saída (pelo código; a `message` do servidor
 * nunca aparece). `itens` são as linhas do formulário (a versão nova: saldo insuficiente, linha recusada) e
 * `vigentes` as da versão que estava sendo editada (para dizer onde houve movimento depois).
 * @param {unknown} erro @param {string} padrao @param {any[]} [itens] @param {any[]} [vigentes]
 */
export const mensagemErroEdicaoSaida = (erro, padrao, itens = [], vigentes = []) => {
  const { code, reason, details } = lerErroGestao(erro);
  switch (code) {
    case 'SAIDA_ESTOQUE_MOVIMENTO_POSTERIOR': {
      if (reason === 'fatias_ausentes') return t("inventory.naoDaParaEditarNaoFoiPossivel", "Não dá para editar: não foi possível saber de quais lotes esta saída baixou. Os lançamentos não foram refeitos. Nada foi alterado.");
      const ordem = Number.isInteger(details.item_ordem) ? details.item_ordem : null;
      const linha = vigentes.find((i) => (details.produto_id && i?.produto_id === details.produto_id && (!details.local_estoque_id || i?.local_estoque_id === details.local_estoque_id)))
        ?? (ordem != null ? (vigentes.find((i) => i?.ordem === ordem) ?? vigentes[ordem - 1]) : null);
      const produto = linha?.produto_nome ? t("inventory.oProdutoNome", "o produto {{produto}}", { produto: linha.produto_nome }) : t("inventory.oProduto", "o produto");
      const deposito = linha?.local_estoque_nome ? t("inventory.noDepositoNome", "no depósito {{deposito}}", { deposito: linha.local_estoque_nome }) : t("inventory.noDeposito", "no depósito");
      const numero = details.movimento_numero != null && details.movimento_numero !== '' ? t("inventory.movimentoNumero", " (movimento nº {{numero}})", { numero: details.movimento_numero }) : '';
      return t("inventory.naoDaParaEditarTeveOutroMovimento", "Não dá para editar: {{produto}} teve outro movimento {{deposito}} depois desta saída{{numero}}. Para corrigir, lance uma entrada. Nada foi alterado.", { produto, deposito, numero });
    }
    case 'SAIDA_ESTOQUE_INVALIDA':
      if (reason === 'nada_a_alterar') return t("inventory.nadaMudouNaSaidaAltereAlgumCampo", "Nada mudou na saída: altere algum campo antes de salvar.");
      return mensagemErroSaida(erro, padrao, itens);
    case 'SAIDA_ESTOQUE_STATUS_INVALIDO':
      return t("inventory.estaSaidaNaoPodeMaisSerEditada", "Esta saída não pode mais ser editada (já foi excluída). Nada foi alterado.");
    case 'SAIDA_ESTOQUE_VERSAO_CONFLITO':
      return t("inventory.aSaidaMudouDesdeQueFoiAberta", "A saída mudou desde que foi aberta (outra edição ou exclusão). Feche e abra de novo. Nada foi alterado.");
    case 'IDEMPOTENCY_CONFLICT':
      return t("inventory.estaEdicaoJaFoiEnviadaComOutro", "Esta edição já foi enviada com outro conteúdo. Feche a janela e abra de novo. Nada foi alterado.");
    default:
      return mensagemErroSaida(erro, padrao, itens);
  }
};
