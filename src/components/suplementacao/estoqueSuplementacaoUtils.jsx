/**
 * Regras puras de estoque da suplementação.
 *
 * Até a P1.3 este arquivo fazia I/O: importava `base44` e escrevia em
 * `MovimentacaoEstoque`, `EstoqueLoteNota` e `Produto`. Um arquivo chamado
 * `…Utils` que grava no banco é uma armadilha — quem importa um utilitário não
 * espera efeito colateral persistente.
 *
 * A partir da P1.4 aqui só há função pura: saldo, divergência, rateio FIFO e a
 * validação da baixa. A persistência vive em
 * `src/services/suplementacaoEstoqueService.js`.
 *
 * Sem React, sem provider, sem `window`.
 */

import { normalizeText, parseNumber } from "../utils/pecuariaUtils";
import { t } from "@/lib/i18n";

// Re-exportar para manter compatibilidade com imports existentes
export { normalizeText, parseNumber };

/**
 * Quantidade disponível do lote como NÚMERO. O servidor manda os decimais como
 * texto ("15760", "35"): somar o texto colava os números ("0" + "15760" + "35"
 * = "01576035") e o saldo do formulário crescia a cada lote novo no local.
 * @param {any} lote
 * @returns {number}
 */
export const disponivelDoLote = (lote) => {
  const n = Number(lote?.quantidade_disponivel);
  return Number.isFinite(n) ? n : 0;
};

export const obterSaldoProdutoLocal = (lotesNota, produtoId, localEstoqueId) => {
  return lotesNota
    .filter((lote) => lote.produto_id === produtoId && lote.local_estoque_id === localEstoqueId && disponivelDoLote(lote) > 0)
    .reduce((total, lote) => total + disponivelDoLote(lote), 0);
};

/**
 * Saldo transferível do produto num local: Σ disponível dos LOTES daquele local.
 *
 * D-PROD-161 (Estoque P0): sem lote no local o saldo é 0. O fallback antigo para
 * o cache do cadastro (`estoque_atual` + `local_estoque` com o mesmo nome) saiu:
 * ele oferecia saldo que o servidor recusa (a transferência consome lotes FIFO).
 * `localEstoqueNome` continua aceito na assinatura, sem efeito, pelos chamadores.
 *
 * @param {{ produto: any, lotesNota: any[], localEstoqueId: string, localEstoqueNome?: string }} p
 * @returns {number}
 */
export const obterSaldoTransferivelProduto = ({ produto, lotesNota, localEstoqueId }) =>
  obterSaldoProdutoLocal(lotesNota, produto.id, localEstoqueId);

/**
 * Próximo número de movimentação a partir de uma lista **já carregada**.
 *
 * A versão anterior chamava `MovimentacaoEstoque.list("-created_date", 200)`
 * aqui dentro. A leitura passou para o service; a regra — maior número + 1 —
 * continua sendo esta.
 */
export const proximoNumeroDeMovimentacao = (movimentacoes) => {
  const maior = (Array.isArray(movimentacoes) ? movimentacoes : []).reduce((max, movimentacao) => {
    const n = parseInt(movimentacao.numero_movimentacao, 10);
    return !isNaN(n) && n > max ? n : max;
  }, 0);
  return maior + 1;
};

function getValidFifoDate(lote) {
  const rawDate = lote.data_documento || lote.created_date;
  const parsed = new Date(rawDate);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function buildRateioObservacao(rateio) {
  return rateio
    .map((item) => `${item.numero_documento || "S/N"}: ${item.quantidade_consumida.toFixed(3)} kg`)
    .join(" | ");
}

export function conferirDivergenciaEstoque({ lotesNota, produtoId, localEstoqueId, saldoProduto }) {
  const saldoLotes = obterSaldoProdutoLocal(lotesNota, produtoId, localEstoqueId);
  const saldoCadastro = Number(saldoProduto || 0);
  const divergencia = Math.abs(saldoLotes - saldoCadastro);
  return {
    saldoLotes,
    saldoCadastro,
    divergencia,
    inconsistente: divergencia > 0.001,
  };
}

export function calcularRateioFIFO({ lotesNota, produtoId, localEstoqueId, quantidade }) {
  const quantidadeSolicitada = parseNumber(quantidade);
  const lotesElegiveis = lotesNota.filter((lote) => lote.produto_id === produtoId && lote.local_estoque_id === localEstoqueId && disponivelDoLote(lote) > 0);
  const lotesSemDataValida = lotesElegiveis.filter((lote) => !getValidFifoDate(lote));

  if (lotesSemDataValida.length > 0) {
    return {
      sucesso: false,
      erro: t("livestock.existemLotesDeEstoqueSemDataValida", "Existem lotes de estoque sem data válida para aplicar o FIFO com segurança."),
      rateio: [],
      custoMedioPonderado: 0,
    };
  }

  const lotesOrdenados = lotesElegiveis.sort((a, b) => {
    const dateA = getValidFifoDate(a);
    const dateB = getValidFifoDate(b);
    if (dateA.getTime() !== dateB.getTime()) return dateA - dateB;
    return String(a.id).localeCompare(String(b.id));
  });

  const saldoTotal = lotesOrdenados.reduce((total, lote) => total + disponivelDoLote(lote), 0);

  if (quantidadeSolicitada <= 0) {
    return { sucesso: false, erro: t("livestock.informeUmaQuantidadeValida", "Informe uma quantidade válida."), rateio: [], custoMedioPonderado: 0 };
  }

  if (quantidadeSolicitada > saldoTotal) {
    return {
      sucesso: false,
      erro: t("livestock.saldoInsuficienteNesteLocalDisponivel", "Saldo insuficiente neste local. Disponível: {{saldoTotal}}.", { saldoTotal: saldoTotal.toFixed(2) }),
      rateio: [],
      custoMedioPonderado: 0,
    };
  }

  const rateio = [];
  let restante = quantidadeSolicitada;
  let valorTotal = 0;

  for (const lote of lotesOrdenados) {
    if (restante <= 0) break;

    const quantidadeConsumida = Math.min(restante, disponivelDoLote(lote));
    const custoUnitario = lote.custo_unitario || 0;

    rateio.push({
      lote_id: lote.id,
      numero_documento: lote.numero_documento || "S/N",
      serie_documento: lote.serie_documento || "",
      data_documento: lote.data_documento || null,
      fornecedor_id: lote.fornecedor_id || null,
      fornecedor_nome: lote.fornecedor_nome || null,
      quantidade_consumida: quantidadeConsumida,
      custo_unitario: custoUnitario,
      valor_total: quantidadeConsumida * custoUnitario,
    });

    valorTotal += quantidadeConsumida * custoUnitario;
    restante -= quantidadeConsumida;
  }

  return {
    sucesso: true,
    erro: null,
    rateio,
    custoMedioPonderado: quantidadeSolicitada > 0 ? valorTotal / quantidadeSolicitada : 0,
    valorTotal,
  };
}

/**
 * Valida a baixa antes de qualquer escrita.
 *
 * Reúne as três recusas que estavam espalhadas dentro de
 * `registrarSaidaSuplementacao`: rateio inviável, divergência entre lotes e
 * cadastro, e saldo que ficaria negativo. Retorna motivo **e** mensagem: o
 * motivo é para o código decidir, a mensagem é texto de domínio — calculado
 * aqui, nunca vindo do provider.
 *
 * @returns {{ok: boolean, motivo?: string, mensagem?: string, rateio?: Array<object>,
 *            custoMedioPonderado?: number, valorTotal?: number, saldoAntes?: number}}
 */
export function validarBaixaFIFO({ lotesNota, produto, localEstoqueId, quantidade }) {
  const resultado = calcularRateioFIFO({
    lotesNota,
    produtoId: produto.id,
    localEstoqueId,
    quantidade,
  });

  if (!resultado.sucesso) {
    return { ok: false, motivo: "rateio_inviavel", mensagem: resultado.erro };
  }

  const quantidadeFinal = parseNumber(quantidade);
  const saldoAntes = obterSaldoProdutoLocal(lotesNota, produto.id, localEstoqueId);
  const conferencia = conferirDivergenciaEstoque({
    lotesNota,
    produtoId: produto.id,
    localEstoqueId,
    saldoProduto: produto.estoque_atual || 0,
  });

  if (conferencia.inconsistente && conferencia.saldoLotes <= 0) {
    return {
      ok: false,
      motivo: "divergencia_de_estoque",
      mensagem: t("livestock.divergenciaDeEstoqueDetectadaLotesProduto", "Divergência de estoque detectada. Lotes: {{saldoLotes}} / Produto: {{saldoCadastro}}.", { saldoLotes: conferencia.saldoLotes.toFixed(3), saldoCadastro: conferencia.saldoCadastro.toFixed(3) }),
    };
  }

  if (conferencia.saldoLotes - quantidadeFinal < 0) {
    return {
      ok: false,
      motivo: "saldo_negativo",
      mensagem: t("livestock.naoEPermitidoSaldoNegativoNoLocal", "Não é permitido saldo negativo no local de origem."),
    };
  }

  return {
    ok: true,
    rateio: resultado.rateio,
    custoMedioPonderado: resultado.custoMedioPonderado,
    valorTotal: resultado.valorTotal,
    saldoAntes,
  };
}

/** As situações da camada que contam como registro do produto no depósito (as mesmas do servidor, D-PROD-531). */
const SITUACOES_COM_REGISTRO = new Set(["Disponivel", "Esgotado"]);

/**
 * O produto tem registro de estoque no local (camada `Disponivel` ou `Esgotado`), mesmo com saldo zero?
 * @param {any[]} lotesNota todas as camadas da fazenda (não só as disponíveis) @param {unknown} produtoId @param {unknown} localEstoqueId
 */
export const temRegistroNoLocal = (lotesNota, produtoId, localEstoqueId) =>
  (Array.isArray(lotesNota) ? lotesNota : []).some(
    (lote) => String(lote?.produto_id) === String(produtoId) && String(lote?.local_estoque_id) === String(localEstoqueId) && SITUACOES_COM_REGISTRO.has(lote?.status),
  );

/**
 * As formulações do lançamento no cocho (D-PROD-531: a lista do depósito mostra o que tem registro nele, mesmo com
 * saldo zero). Sem depósito vinculado, todas. Com ele: as cujo produto tem registro no depósito, mais a do produto
 * padrão do cocho; as com saldo primeiro, depois por nome. A formulação já escolhida (a do lançamento em edição)
 * continua na lista mesmo fora da regra, para a tela não perder o que foi lançado.
 * @param {{ formulacoes: any[], localEstoqueId?: string|null, lotesNota: any[], lotesComRegistro: any[],
 *   produtoPadraoNome?: string|null, nomeDoProduto: (f: any) => string, atualId?: string|null }} p
 * `lotesNota`: as camadas disponíveis (o saldo); `lotesComRegistro`: todas (o registro).
 * @returns {any[]}
 */
export const formulacoesDoCocho = ({ formulacoes, localEstoqueId = null, lotesNota, lotesComRegistro, produtoPadraoNome = null, nomeDoProduto, atualId = null }) => {
  const lista = Array.isArray(formulacoes) ? formulacoes : [];
  if (!localEstoqueId) return lista;
  const saldo = (/** @type {any} */ f) => obterSaldoProdutoLocal(lotesNota, f.produto_id, localEstoqueId);
  const padrao = normalizeText(produtoPadraoNome || "");
  const atual = atualId ? String(atualId) : null;
  return lista
    .filter(
      (f) =>
        saldo(f) > 0 ||
        temRegistroNoLocal(lotesComRegistro, f.produto_id, localEstoqueId) ||
        (padrao && normalizeText(nomeDoProduto(f)) === padrao) ||
        (atual !== null && String(f.id) === atual),
    )
    .sort((a, b) => {
      const saldoA = saldo(a);
      const saldoB = saldo(b);
      if (saldoA > 0 && saldoB <= 0) return -1;
      if (saldoB > 0 && saldoA <= 0) return 1;
      return String(a.nome || "").localeCompare(String(b.nome || ""));
    });
};
