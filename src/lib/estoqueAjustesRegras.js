/**
 * Estoque → Novo movimento → Ajuste de inventário (D-PROD-272): regras PURAS do formulário e as mensagens. Sem rede e
 * sem ponto flutuante: quantidades e custos são TEXTO (lidos com `lerNumeroLocal`; contas em BigInt).
 *
 * Escolhas do proprietário: o usuário digita o saldo CONTADO por produto e depósito; a tela mostra o saldo atual e a
 * diferença (contado − saldo): sobra (+), falta (−) ou sem diferença. Sobra e falta saem pelo custo médio do depósito;
 * só a sobra num depósito SEM saldo (custo médio nulo) pede o custo unitário. Sem data: o ajuste é do dia de hoje da
 * fazenda. Excluir só se nada mexeu depois; editar só a observação. O servidor recalcula a diferença ao gravar, com o
 * saldo do momento, e é quem bloqueia de fato.
 */
import { getApiErrorMessage } from '@/apis/_core/ApiError';
import { lerErroGestao } from '@/lib/gestaoErros';
import { comparar, lerNumeroLocal, multiplicarArredondar, subtrair } from '@/lib/dinheiroDecimal';
import { formatarQtd } from '@/lib/estoqueConsultaRegras';
import { LIMITES_ENTRADA, LOCALE_ENTRADA, emUnidadeDeEstoque, unidadeEstoqueDe } from '@/lib/estoqueEntradasRegras';
import { mensagemRecusaRecalculo } from '@/lib/estoqueRecalculoExclusao';
import { t } from '@/lib/i18n';

export const MAX_ITENS_AJUSTE = 100;
export const ROTULO_STATUS_AJUSTE = Object.freeze({ get CONFIRMADA() { return t("inventory.confirmado", "Confirmado"); }, get EXCLUIDA() { return t("inventory.excluido", "Excluído"); } });
export const SOBRA = 'SOBRA';
export const FALTA = 'FALTA';
export const SEM_DIFERENCA = 'SEM_DIFERENCA';
export const ROTULO_TIPO_AJUSTE = Object.freeze(/** @type {Record<string, string>} */ ({ get [SOBRA]() { return t("inventory.sobra", "Sobra"); }, get [FALTA]() { return t("inventory.falta", "Falta"); }, get [SEM_DIFERENCA]() { return t("inventory.semDiferenca", "Sem diferença"); } }));

/** O lote consultado no depósito: `existe` quando já teve entrada (o custo e a validade da sobra vêm dele).
 * @typedef {{ lote_fabricante: string, existe: boolean, custo_unitario: string|null, data_validade: string|null }} LoteDaSobra */
/** @typedef {{ produto_id: string, local_estoque_id: string, unidade_estoque: string, saldo: string, custo_medio: string|null, controla_lote?: boolean, controla_validade?: boolean, lote?: LoteDaSobra|null }} SaldoDoDeposito */

let sequenciaDeLinha = 0;
/** Uma linha vazia do ajuste (a `chave` é só da tela, para o React). */
export const linhaVaziaAjuste = () => ({
  chave: `a${++sequenciaDeLinha}`,
  produto: /** @type {null | { id: string, rotulo: string, unidade_estoque: string, peso_por_saco_kg: string|null }} */ (null),
  deposito: /** @type {null | { id: string, rotulo: string }} */ (null),
  unidade: '',
  contado: '',
  custo: '',
  lote: '',
  validade: '',
});

export const formularioVazioAjuste = () => ({
  centro_custo: /** @type {null | { id: string, rotulo: string }} */ (null),
  centro_resultado: /** @type {null | { id: string, rotulo: string }} */ (null),
  observacao: '',
  itens: [linhaVaziaAjuste()],
});

/** @param {string} texto */
const lerDecimal = (texto) => lerNumeroLocal(texto, LOCALE_ENTRADA, LIMITES_ENTRADA);
const tamanho = (/** @type {string} */ t) => [...String(t ?? '').trim()].length;

/**
 * O contado na unidade de ESTOQUE do produto (kg ou L), como texto canônico com 4 casas; `null` se ainda não dá
 * para saber (sem contado válido, sem unidade, saco sem peso). @param {any} linha
 */
export const contadoEmEstoque = (linha) => {
  const q = lerDecimal(linha?.contado);
  if (!q.ok || !linha?.unidade) return null;
  // D-PROD-288: SACO e as unidades de conversão pela mesma conta do servidor (multiplica ou divide, 4 casas).
  const estoque = unidadeEstoqueDe(linha.produto);
  if (linha.unidade === estoque) return q.valor;
  return emUnidadeDeEstoque(linha.produto, linha.unidade, q.valor);
};

/**
 * Diferença da linha (contado − saldo), na unidade de estoque: `{ contado, diferenca, tipo }`, ou `null` sem saldo
 * carregado ou sem contado válido. @param {any} linha @param {SaldoDoDeposito|null|undefined} saldo
 */
export const diferencaDaLinha = (linha, saldo) => {
  if (!saldo || typeof saldo.saldo !== 'string') return null;
  const contado = contadoEmEstoque(linha);
  if (contado == null) return null;
  try {
    const diferenca = subtrair(contado, saldo.saldo, 4);
    const sinal = comparar(diferenca.replace(/^-/, ''), '0') === 0 ? 0 : diferenca.startsWith('-') ? -1 : 1;
    return { contado, diferenca, tipo: sinal > 0 ? SOBRA : sinal < 0 ? FALTA : SEM_DIFERENCA };
  } catch {
    return null;
  }
};

/** D-PROD-820: a sobra de produto que controla lote diz em qual lote ela entra. @param {any} linha @param {SaldoDoDeposito|null|undefined} saldo */
export const precisaLote = (linha, saldo) => Boolean(saldo?.controla_lote && diferencaDaLinha(linha, saldo)?.tipo === SOBRA);
/** O número do lote digitado, como o servidor o guarda. @param {any} linha */
export const loteDigitado = (linha) => String(linha?.lote ?? '').trim();
/** O que o depósito sabe do lote digitado; `null` enquanto ele não foi consultado. @param {any} linha @param {SaldoDoDeposito|null|undefined} saldo */
export const loteNoDeposito = (linha, saldo) => (loteDigitado(linha) && saldo?.lote?.lote_fabricante === loteDigitado(linha) ? saldo.lote : null);
/** A validade tem de ser digitada? Só quando o produto a controla e o lote não a traz da entrada anterior. @param {any} linha @param {SaldoDoDeposito|null|undefined} saldo */
export const precisaValidade = (linha, saldo) => precisaLote(linha, saldo) && Boolean(saldo?.controla_validade) && !loteNoDeposito(linha, saldo)?.data_validade;

/**
 * A linha precisa do custo unitário? Só a SOBRA sem custo de onde tirar: depósito sem saldo (custo médio nulo) ou, no
 * produto com lote, lote que ainda não entrou no depósito. @param {any} linha @param {SaldoDoDeposito|null|undefined} saldo
 */
export const precisaCusto = (linha, saldo) =>
  precisaLote(linha, saldo) ? loteNoDeposito(linha, saldo)?.existe === false : Boolean(saldo && saldo.custo_medio === null && diferencaDaLinha(linha, saldo)?.tipo === SOBRA);

/** "+ 10 kg" / "− 10 kg" / "0 kg". @param {string} diferenca canônico com sinal @param {string} unidade */
export const formatarDiferenca = (diferenca, unidade) => {
  const negativo = diferenca.startsWith('-');
  const abs = diferenca.replace(/^-/, '');
  const texto = formatarQtd(abs, unidade);
  if (comparar(abs, '0') === 0) return texto;
  return `${negativo ? '−' : '+'} ${texto}`;
};

/**
 * Confere o formulário. `saldos[i]` é o saldo do depósito da linha `i` (ou `undefined` enquanto carrega). Erros de
 * cada linha como `itens.<i>.<campo>`. @param {any} form @param {Array<SaldoDoDeposito|null|undefined>} saldos
 */
export const validarFormularioAjuste = (form, saldos = []) => {
  /** @type {Record<string, string>} */
  const erros = {};
  const itens = Array.isArray(form.itens) ? form.itens : [];
  if (!itens.length) erros.itens = t("inventory.incluaAoMenosUmProduto", "Inclua ao menos um produto.");
  if (itens.length > MAX_ITENS_AJUSTE) erros.itens = t("inventory.noMaximoProdutosPorAjuste", "No máximo {{MAX_ITENS_AJUSTE}} produtos por ajuste.", { MAX_ITENS_AJUSTE });
  const pares = new Map();
  itens.forEach((/** @type {any} */ l, i) => {
    const p = `itens.${i}.`;
    if (!l.produto?.id) erros[`${p}produto`] = t("inventory.escolhaOProduto2", "Escolha o produto.");
    if (!l.deposito?.id) erros[`${p}deposito`] = t("inventory.escolhaODeposito", "Escolha o depósito.");
    if (!l.unidade) erros[`${p}unidade`] = t("inventory.escolhaAUnidade", "Escolha a unidade.");
    const contado = lerDecimal(l.contado);
    if (!contado.ok) erros[`${p}contado`] = contado.motivo === 'vazio' ? t("inventory.informeOSaldoContadoPodeSer0", "Informe o saldo contado (pode ser 0).") : t("inventory.quantidadeInvalidaAte4CasasDecimais", "Quantidade inválida (até 4 casas decimais).");
    // D-PROD-550: sem o saldo do depósito lido, a pessoa não viu a diferença (nem se pede o custo da sobra).
    if (l.produto?.id && l.deposito?.id && !saldos[i]) erros[`${p}deposito`] = t("inventory.oSaldoDesteDepositoAindaNaoFoi", "O saldo deste depósito ainda não foi lido. Espere ou tente de novo.");
    if (precisaCusto(l, saldos[i])) {
      const custo = lerDecimal(l.custo);
      if (!custo.ok) erros[`${p}custo`] = custo.motivo === 'vazio' ? precisaLote(l, saldos[i]) ? t("inventory.oLoteENovoInformeOCustoDaSobra", "Este lote ainda não entrou neste depósito: informe o custo da sobra.") : t("inventory.esteDepositoNaoTemSaldoInformeO2", "Este depósito não tem saldo: informe o custo da sobra.") : t("inventory.valorInvalidoAte4CasasDecimais", "Valor inválido (até 4 casas decimais).");
      else if (/^0(\.0*)?$/.test(custo.valor)) erros[`${p}custo`] = t("inventory.oCustoDaSobraDeveSerMaior", "O custo da sobra deve ser maior que zero.");
    }
    if (precisaLote(l, saldos[i])) {
      if (!loteDigitado(l)) erros[`${p}lote`] = t("inventory.esteProdutoControlaLoteInformeOLote", "Este produto controla lote: informe o lote.");
      // Sem a resposta do depósito não se sabe se o custo vem do lote ou se tem de ser digitado.
      else if (!loteNoDeposito(l, saldos[i])) erros[`${p}lote`] = t("inventory.oLoteAindaNaoFoiLido", "O lote ainda não foi conferido neste depósito. Espere ou tente de novo.");
      else if (precisaValidade(l, saldos[i]) && !l.validade) erros[`${p}validade`] = t("inventory.esteProdutoControlaValidadeInformeAValidade", "Este produto controla validade: informe a validade.");
    }
    if (l.produto?.id && l.deposito?.id) {
      const chave = `${l.produto.id}|${l.deposito.id}`;
      if (pares.has(chave)) erros[`${p}produto`] = t("inventory.esteProdutoJaEstaNesteDepositoEm", "Este produto já está neste depósito em outra linha.");
      pares.set(chave, i);
    }
  });
  return { erros, ok: Object.keys(erros).length === 0 };
};

/**
 * Corpo do POST: sem data (é hoje na fazenda), contado como TEXTO canônico, o custo SÓ na sobra de um depósito sem
 * saldo (ou de um lote novo) e o lote SÓ na sobra de produto com lote. @param {string} empresaId @param {any} form @param {string} operationId @param {Array<SaldoDoDeposito|null|undefined>} saldos
 */
export const montarCorpoAjuste = (empresaId, form, operationId, saldos = []) => ({
  empresa_id: empresaId,
  operation_id: operationId,
  centro_custo_id: form.centro_custo?.id ?? null,
  centro_resultado_id: form.centro_resultado?.id ?? null,
  observacao: tamanho(form.observacao) ? String(form.observacao).trim() : null,
  itens: form.itens.map((/** @type {any} */ l, /** @type {number} */ i) => ({
    produto_id: l.produto.id,
    local_estoque_id: l.deposito.id,
    unidade: l.unidade,
    quantidade_contada: /** @type {any} */ (lerDecimal(l.contado)).valor,
    custo_unitario: precisaCusto(l, saldos[i]) ? /** @type {any} */ (lerDecimal(l.custo)).valor : null,
    ...(precisaLote(l, saldos[i]) ? { lote_fabricante: loteDigitado(l), ...(precisaValidade(l, saldos[i]) ? { data_validade: l.validade } : {}) } : {}),
  })),
});

/** Id do ajuste de um movimento do Kardex (pelo documento ou pela origem). @param {any} m */
export const ajusteDoMovimento = (m) => {
  if (m?.documento?.tipo === 'AJUSTE_ESTOQUE' && m.documento.id) return { id: String(m.documento.id), numero: String(m.documento.numero ?? ''), rotulo: String(m.documento.rotulo ?? '') };
  if (m?.origem_sistema === 'ajuste_estoque' && typeof m.lancamento_origem_id === 'string' && m.lancamento_origem_id) {
    return { id: m.lancamento_origem_id, numero: '', rotulo: t("inventory.ajusteDeInventario", "Ajuste de inventário") };
  }
  return null;
};

// ─── mensagens ──────────────────────────────────────────────────────────────

const INVALIDO = /** @type {Record<string, string>} */ ({
  get unidade_incompativel() { return t("inventory.aUnidadeEscolhidaNaoCombinaComO", "A unidade escolhida não combina com o estoque do produto."); },
  get peso_por_saco_ausente() { return t("inventory.oProdutoNaoTemOPesoDo", "O produto não tem o peso do saco cadastrado: informe em quilos."); },
  get par_duplicado() { return t("inventory.oMesmoProdutoApareceDuasVezesNo", "O mesmo produto aparece duas vezes no mesmo depósito."); },
  get produto_inexistente() { return t("inventory.oProdutoNaoExisteNestaFazenda", "O produto não existe nesta fazenda."); },
  get produto_inativo() { return t("inventory.oProdutoEstaInativo", "O produto está inativo."); },
  get local_inexistente() { return t("inventory.oDepositoNaoExiste", "O depósito não existe."); },
  get lote_obrigatorio() { return t("inventory.esteProdutoControlaLoteInformeOLote", "Este produto controla lote: informe o lote."); },
  get validade_obrigatoria() { return t("inventory.esteProdutoControlaValidadeInformeAValidade", "Este produto controla validade: informe a validade."); },
  get centro_custo_inexistente() { return t("inventory.oCentroDeCustoNaoExisteNesta", "O centro de custo não existe nesta fazenda."); },
  get centro_custo_inativo() { return t("inventory.oCentroDeCustoEstaInativo", "O centro de custo está inativo."); },
  get centro_resultado_inexistente() { return t("inventory.oCentroDeResultadoNaoExisteNesta", "O centro de resultado não existe nesta fazenda."); },
  get centro_resultado_inativo() { return t("inventory.oCentroDeResultadoEstaInativo", "O centro de resultado está inativo."); },
});

/** Linha (1-based) e nomes a partir de `details.indice`/`details.item_ordem`. @param {Record<string, any>} details @param {any[]} itens */
const linhaDoErro = (details, itens) => {
  const indice = Number.isInteger(details.indice) ? details.indice : Number.isInteger(details.item_ordem) ? details.item_ordem - 1 : null;
  if (indice == null) return null;
  const l = itens[indice];
  return { numero: indice + 1, produto: l?.produto?.rotulo ?? null, deposito: l?.deposito?.rotulo ?? null };
};

/**
 * Mensagem em português de um erro dos Ajustes, pelo CÓDIGO do servidor (a `message` do servidor nunca é exibida).
 * `itens` são as linhas do formulário, para dizer qual linha foi recusada.
 * @param {unknown} erro @param {string} padrao @param {any[]} [itens]
 */
export const mensagemErroAjuste = (erro, padrao, itens = []) => {
  // D-PROD-273 (fatia 5): recusas da exclusão com recálculo (saldo negativo, outra contagem depois, inviável).
  const recalculo = mensagemRecusaRecalculo(erro);
  if (recalculo) return recalculo;
  const { code, field, reason, details } = lerErroGestao(erro);
  const linha = linhaDoErro(details, itens);
  const naLinha = linha ? (linha.produto && linha.deposito ? ` ${t("inventory.linhaProdutoEmDeposito", "(linha {{numero}}: {{produto}} em {{deposito}})", { numero: linha.numero, produto: linha.produto, deposito: linha.deposito })}` : ` ${t("inventory.linhaEntreParenteses", "(linha {{numero}})", { numero: linha.numero })}`) : '';
  // D-PROD-820: outra entrada criou o lote entre a conferência e o envio: o custo passa a vir dele.
  if (reason === 'custo_do_lote_existente') return t("inventory.oLoteEntrouNoDepositoEnquantoVoceContava", "Este lote entrou no depósito enquanto você contava{{naLinha}}: a sobra usa o custo dele. Confira e envie de novo. Nada foi gravado.", { naLinha });
  switch (code) {
    case 'AJUSTE_ESTOQUE_NOT_FOUND':
      return t("inventory.ajusteNaoEncontradoNestaFazendaALista", "Ajuste não encontrado nesta fazenda. A lista será atualizada.");
    case 'AJUSTE_ESTOQUE_INVALIDO':
      if (reason === 'nada_a_alterar') return t("inventory.nadaMudouNaObservacao", "Nada mudou na observação.");
      if (reason === 'custo_obrigatorio_sem_saldo') {
        return t("inventory.esteDepositoNaoTemSaldoInformeO", "Este depósito não tem saldo{{valor}}; informe o custo da sobra{{valor2}}. Nada foi gravado.", { valor: linha?.produto ? t("inventory.de", " de {{produto}}", { produto: linha.produto }) : t("inventory.desteProduto", " deste produto"), valor2: linha ? t("inventory.linha", " (linha {{numero}})", { numero: linha.numero }) : '' });
      }
      return (naLinha ? t("inventory.confiraANadaFoiGravado", "{{INVALIDO}} Confira a{{valor}}. Nada foi gravado.", { INVALIDO: INVALIDO[String(reason)] ?? t("inventory.oAjusteFoiRecusado", "O ajuste foi recusado ({{field}}).", { field: field ?? t("inventory.dadosInvalidos", "dados inválidos") }), valor: naLinha.slice(2, -1) }) : t("inventory.nadaFoiGravado", "{{INVALIDO}} Nada foi gravado.", { INVALIDO: INVALIDO[String(reason)] ?? t("inventory.oAjusteFoiRecusado", "O ajuste foi recusado ({{field}}).", { field: field ?? t("inventory.dadosInvalidos", "dados inválidos") }) }));
    case 'AJUSTE_ESTOQUE_MOVIMENTO_POSTERIOR':
      return t("inventory.umProdutoDesteAjusteJaTeveOutro", "Um produto deste ajuste já teve outro movimento no depósito depois dele: o ajuste não pode ser excluído. Para corrigir, faça uma nova contagem. Nada foi alterado.");
    case 'AJUSTE_ESTOQUE_STATUS_INVALIDO':
      return t("inventory.esteAjusteJaFoiExcluidoNadaFoi", "Este ajuste já foi excluído. Nada foi alterado.");
    case 'AJUSTE_ESTOQUE_VERSAO_CONFLITO':
      return t("inventory.oAjusteMudouDesdeQueFoiAberto", "O ajuste mudou desde que foi aberto (ou outra operação mexeu no mesmo estoque). Feche e abra de novo. Nada foi alterado.");
    case 'AJUSTE_ESTOQUE_EDICAO_FISICA_NAO_SUPORTADA':
      return t("inventory.soAObservacaoSeEditaParaMudar", "Só a observação se edita. Para mudar a contagem ou os centros, exclua o ajuste e faça outro.");
    case 'ESTOQUE_SALDO_INSUFICIENTE':
      return t("inventory.oSaldoMudouEnquantoVoceContavaConfira", "O saldo mudou enquanto você contava{{naLinha}}. Confira o saldo atual e envie de novo. Nada foi gravado.", { naLinha });
    case 'OPERACAO_VALORES_INVALIDOS':
      if (reason === 'valor_excede_limite_estoque') return t("inventory.aQuantidadeOuOValorPassaDo", "A quantidade ou o valor passa do limite do estoque{{naLinha}}. Nada foi gravado.", { naLinha });
      return t("inventory.quantidadeOuCustoInvalidosNadaFoiGravado", "Quantidade ou custo inválidos{{naLinha}}. Nada foi gravado.", { naLinha });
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
