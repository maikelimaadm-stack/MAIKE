/**
 * Estoque — Saldo e Movimentos (D-PROD-255): rótulos e formatação das consultas.
 *
 * Os decimais vêm do servidor como TEXTO canônico ("150.0000"); nada aqui faz
 * aritmética de ponto flutuante. Quantidade na unidade de estoque do Produto (D-PROD-371: kg, L, SC, UN...).
 * Datas em DD/MM/AAAA, dinheiro em R$.
 */
import { formatarMoeda } from '@/lib/dinheiroDecimal';
import { formatarQuantidadeCurta } from '@/lib/abastecimentoRegras';
import { textoDaUnidadeDigitada } from '@/lib/unidadeLancamentoRegras';
import { dataHoraNaTela, juntarData } from '@/lib/regional/formato';
import { t } from '@/lib/i18n';

/** Origem do movimento (`origem_sistema` do motor) → rótulo da tela. */
export const ROTULO_ORIGEM = Object.freeze(
  /** @type {Record<string, string>} */ ({
    get operacao_financeira() { return t("inventory.compraOuVenda", "Compra ou venda"); },
    get abastecimento_patrimonio() { return t("common.abastecimento", "Abastecimento"); },
    get apontamento_atividade() { return t("inventory.atividade", "Atividade"); },
    get suplementacao() { return t("inventory.suplementacao", "Suplementação"); },
    get deposito() { return t("inventory.transferencia", "Transferência"); },
    get entrada_estoque() { return t("inventory.entradaDeEstoque", "Entrada de estoque"); },
    get saida_estoque() { return t("inventory.saidaDeEstoque", "Saída de estoque"); },
    get ajuste_estoque() { return t("inventory.ajusteDeInventario", "Ajuste de inventário"); },
    // ATIVIDADES-E1: o produto gasto num apontamento de processo (Processos → Lançar).
    get processo_area() { return t("inventory.planejamento", "Planejamento"); },
    get manual() { return t("inventory.manual", "Manual"); },
  }),
);

/** Opções do filtro "Origem" (a ordem é a da tela). */
export const OPCOES_ORIGEM = Object.freeze([
  { value: '', get label() { return t("inventory.todasAsOrigens", "Todas as origens"); } },
  ...Object.keys(ROTULO_ORIGEM).map((value) => ({ value, get label() { return ROTULO_ORIGEM[value]; } })),
]);

export const OPCOES_TIPO = Object.freeze([
  { value: '', get label() { return t("inventory.entradasESaidas", "Entradas e saídas"); } },
  { value: 'Entrada', get label() { return t("inventory.entradas", "Entradas"); } },
  { value: 'Saída', get label() { return t("inventory.saidas", "Saídas"); } },
]);

const ROTULO_DETALHADO = Object.freeze(
  /** @type {Record<string, string>} */ ({
    get compra_financeiro() { return t("inventory.compra", "Compra"); },
    get venda_financeiro() { return t("inventory.venda", "Venda"); },
    get estorno_compra() { return t("inventory.exclusaoDaCompra", "Exclusão da compra"); },
    get estorno_venda() { return t("inventory.exclusaoDaVenda", "Exclusão da venda"); },
    get abastecimento_patrimonio() { return t("common.abastecimento", "Abastecimento"); },
    get estorno_abastecimento() { return t("inventory.exclusaoDoAbastecimento", "Exclusão do abastecimento"); },
    get apontamento_atividade() { return t("inventory.atividade", "Atividade"); },
    get estorno_apontamento_atividade() { return t("inventory.exclusaoDaAtividade", "Exclusão da atividade"); },
    get suplementacao() { return t("inventory.suplementacao", "Suplementação"); },
    get transferencia_enviada() { return t("inventory.transferenciaSaida", "Transferência (saída)"); },
    get transferencia_recebida() { return t("inventory.transferenciaEntrada", "Transferência (entrada)"); },
    // D-PROD-268
    get estorno_suplementacao() { return t("inventory.exclusaoDoLancamentoDoCocho", "Exclusão do lançamento do cocho"); },
    get estorno_transferencia_enviada() { return t("inventory.exclusaoDaTransferenciaVoltaAOrigem", "Exclusão da transferência (volta à origem)"); },
    get estorno_transferencia_recebida() { return t("inventory.exclusaoDaTransferenciaSaidaDoDestino", "Exclusão da transferência (saída do destino)"); },
    get estorno_entrada_revisao() { return t("inventory.correcaoDaEntrada", "Correção da entrada"); },
    get estorno_entrada_exclusao() { return t("inventory.exclusaoDaEntrada", "Exclusão da entrada"); },
    get saida_manual() { return t("inventory.saidaManual", "Saída manual"); },
    get estorno_saida_manual() { return t("inventory.exclusaoDaSaida", "Exclusão da saída"); },
    get ajuste_sobra() { return t("inventory.ajusteSobra", "Ajuste: sobra"); },
    get ajuste_falta() { return t("inventory.ajusteFalta", "Ajuste: falta"); },
    get estorno_ajuste_sobra() { return t("inventory.exclusaoDoAjusteSobra", "Exclusão do ajuste (sobra)"); },
    get estorno_ajuste_falta() { return t("inventory.exclusaoDoAjusteFalta", "Exclusão do ajuste (falta)"); },
    // ATIVIDADES-E1
    get saida_processo_area() { return t("inventory.planejamento", "Planejamento"); },
    get estorno_saida_processo_area() { return t("inventory.exclusaoDoPlanejamento", "Exclusão do planejamento"); },
  }),
);

/** @param {{ tipo_detalhado?: string|null, origem_sistema?: string, tipo?: string }} m */
export const rotuloDoMovimento = (m) => {
  const d = m?.tipo_detalhado ?? '';
  if (ROTULO_DETALHADO[d]) return ROTULO_DETALHADO[d];
  if (d.startsWith('entrada_')) return t("inventory.entradaDeEstoque", "Entrada de estoque");
  return ROTULO_ORIGEM[m?.origem_sistema ?? ''] ?? (m?.tipo === 'Saída' ? t("inventory.saida", "Saída") : t("inventory.entrada", "Entrada"));
};

/**
 * D-PROD-273 (fatia 2): o movimento excluído (original 'Estornada') e o estorno dele somem da lista; o filtro
 * "Mostrar excluídos" os traz de volta, marcados pelo servidor (`excluido`). Sem par completo, a situação de sempre.
 */
export const OPCOES_EXCLUIDOS = Object.freeze([
  { value: "", get label() { return t("common.nao", "Não"); } },
  { value: "sim", get label() { return t("common.sim", "Sim"); } },
]);

/**
 * Situação do movimento. D-PROD-581: para quem usa, excluir é excluir — o movimento excluído (e o registro interno que
 * desfaz o saldo, que nem chega à lista) lê "Excluído", nunca "Estornada" ou "Estorno". @param {any} m
 */
export const rotuloSituacao = (m) => (m?.excluido === true || m?.status === "Estornada" || m?.estorno ? t("inventory.excluido", "Excluído") : t("inventory.ativa", "Ativa"));

/** @param {string|null|undefined} dia AAAA-MM-DD → DD/MM/AAAA */
export const formatarDia = (dia) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dia ?? ''));
  return m ? juntarData(m[3], m[2], m[1]) : '';
};

/** @param {string|null|undefined} iso instante ISO → DD/MM/AAAA HH:MM (fuso do navegador) */
export const formatarInstante = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return dataHoraNaTela(d, { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};

/**
 * "150" + "L" → "150 L"; "KG" → "kg". D-PROD-371: outra unidade de estoque sai com a sigla ("40 SC", "12 UN").
 * @param {unknown} v @param {unknown} unidade
 */
export const formatarQtd = (v, unidade) => {
  if (typeof v !== 'string') return '';
  const sigla = typeof unidade === 'string' ? unidade.trim().toUpperCase() : '';
  if (!sigla || sigla === 'KG' || sigla === 'L' || sigla === 'SACO') return formatarQuantidadeCurta(v, sigla || unidade);
  return `${formatarQuantidadeCurta(v, null)} ${sigla}`;
};

/** Sem o centavo quebrado: R$ 1.234,56; custo com até 4 casas. @param {unknown} v */
export const formatarReais = (v) => (typeof v === 'string' ? formatarMoeda(v) : '');
/** @param {unknown} v */
export const formatarCustoUnitario = (v) => (typeof v === 'string' ? formatarMoeda(v, { casasMax: 4 }) : '');

/** Quantidade do movimento com sinal: entrada "+", saída "−". @param {any} m */
export const quantidadeComSinal = (m) => {
  const q = formatarQtd(m?.quantidade, m?.unidade);
  if (!q) return '';
  return m?.tipo === 'Saída' ? `− ${q}` : `+ ${q}`;
};

/**
 * D-PROD-313 — a quantidade com sinal e, quando foi digitada numa unidade de conversão (D-PROD-310), a digitada entre
 * parênteses: "− 75 kg (3 SC)". Sem conversão, igual a `quantidadeComSinal`.
 * @param {any} m
 */
export const quantidadeComDigitada = (m) => {
  const q = quantidadeComSinal(m);
  const digitada = textoDaUnidadeDigitada(m);
  return q && digitada ? `${q} (${digitada})` : q;
};

/** Depósito do movimento: "origem → destino", ou o único que existe. @param {any} m */
export const depositoDoMovimento = (m) => {
  const o = m?.local_origem ?? '';
  const d = m?.local_destino ?? '';
  if (o && d && o !== d) return `${o} → ${d}`;
  return o || d || '';
};

/** @param {string|null|undefined} dia AAAA-MM-DD ou vazio */
export const ehDia = (dia) => typeof dia === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(dia);

/**
 * D-PROD-382 — o documento do ESTOQUE por trás de uma linha de Movimentos (a entrada, a saída manual ou o ajuste), para
 * as ações do ⚡ da linha (Editar, Duplicar, Excluir). O motor grava o id do documento em `lancamento_origem_id`.
 * Movimento de outra origem (atividade, cocho, financeiro, transferência, abastecimento), estorno ou já excluído: `null`
 * — esse se corrige no lançamento de origem.
 * @param {any} m a linha da lista
 * D-PROD-417: a TRANSFERÊNCIA entre depósitos (qualquer das duas pernas, ainda ativa) também é um documento do
 * estoque: o id é o do próprio movimento (o servidor acha o par por qualquer perna).
 * @returns {{ tipo: 'entrada'|'saida'|'ajuste'|'transferencia', id: string } | null}
 */
export const documentoDaLinha = (m) => {
  if (!m || m.excluido === true || m.estorno === true) return null;
  if (m.tipo_detalhado === 'transferencia_enviada' || m.tipo_detalhado === 'transferencia_recebida') {
    return m.status === 'Ativa' && m.id ? { tipo: 'transferencia', id: String(m.id) } : null;
  }
  const id = typeof m.lancamento_origem_id === 'string' ? m.lancamento_origem_id : '';
  if (!id) return null;
  if (m.origem_sistema === 'entrada_estoque') return { tipo: 'entrada', id };
  if (m.origem_sistema === 'saida_estoque') return { tipo: 'saida', id };
  if (m.origem_sistema === 'ajuste_estoque') return { tipo: 'ajuste', id };
  return null;
};

/** D-PROD-580: texto de busca sem acento e sem caixa (as listas de Reposição e Reservas filtram no aparelho). @param {unknown} t */
export const semAcento = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
