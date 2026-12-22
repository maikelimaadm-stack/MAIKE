import { t } from "@/lib/i18n";
/**
 * Situação de uma movimentação do mapa (R2A, D-PROD-99).
 *
 * O cancelamento é server-side e preserva o original com
 * `situacao: 'cancelado'` + `cancelamento: {em, por_login, motivo, ...}`.
 * Quem calcula efeito atual (cache do mapa, ordem temporal do lote) ignora o
 * cancelado; quem mostra histórico ou checa referência o mantém.
 */

export const SITUACAO_CANCELADO = 'cancelado';

/** Tipos com cancelamento certificado no servidor (espelho de `TIPOS_CANCELAVEIS`): R2A + R2B-P1. */
export const TIPOS_R2A = Object.freeze(['Morte', 'Abate', 'Transferência de Área']);
// Etapa 4 (D-PROD-403) + MAIKE-REBANHO-LOTES-01: Identificador e Reatribuição/Atribuição de Lote vêm do comando `manejo_mapa_rebanho`.
export const TIPOS_R2B = Object.freeze(['Nascimento', 'Pesagem', 'Mudança de Categoria', 'Identificador', 'Alteração de Lote', 'Atribuição de Lote']);
export const TIPO_JUNCAO = 'Junção de Lotes';
const TIPOS_BAIXA = Object.freeze(['Morte', 'Abate']);
export const TIPOS_COM_CANCELAMENTO = Object.freeze([...TIPOS_R2A, ...TIPOS_R2B, TIPO_JUNCAO]);
/** Tipos de movimento agregado: `lote_ids` precisa listar todos os efeitos. */
const TIPOS_AGREGADOS = Object.freeze([...TIPOS_R2B, TIPO_JUNCAO]);

/** Comando que certifica cada grupo de tipos (o servidor confere a operação idempotente). */
const COMANDO_DO_TIPO = (tipo) =>
  tipo === TIPO_JUNCAO ? 'manejo_mapa_juncao_lotes' : TIPOS_R2B.includes(tipo) ? 'manejo_mapa_rebanho' : 'manejo_mapa_lote';

/** @param {any} mov */
export const ehMovimentoCancelado = (mov) => mov?.situacao === SITUACAO_CANCELADO;

/** @param {any} mov */
export const ehMovimentoAtivo = (mov) => !ehMovimentoCancelado(mov);

/** O tipo é dos certificados (Morte, Abate, Transferência) e o registro está ativo? */
export const tipoCertificado = (mov) =>
  !!mov && TIPOS_COM_CANCELAMENTO.includes(mov.tipo) && !mov.motivo && ehMovimentoAtivo(mov);

/**
 * R2A-R1 (D-PROD-99a): só movimento nascido do comando atômico do servidor tem
 * proveniência causal. Registro antigo (POST + PATCH do navegador) não.
 */
/** R2D-P1 (D-PROD-105): Morte/Abate multi-lote, comando agregado de baixa. */
export const COMANDO_BAIXA = 'manejo_mapa_baixa_rebanho';
const ehBaixaAgregada = (mov) => TIPOS_BAIXA.includes(mov?.tipo) && mov?.efeito_servidor?.comando === COMANDO_BAIXA;

/**
 * R2E-P1/PR174-R1 (D-PROD-107): movimento do ledger de posições — qualquer
 * manejo certificado (Transferência, Morte, Abate, Nascimento, Pesagem,
 * Mudança de Categoria, Junção). A prova é o evento do ledger (`evento_id`) +
 * a operação idempotente que o servidor confere no cancelamento; não há
 * `efeitos` por lote (o efeito são as partidas).
 */
export const COMANDO_LEDGER = 'rebanho_ledger';
export const ehMovimentoDoLedger = (mov) =>
  TIPOS_COM_CANCELAMENTO.includes(mov?.tipo) && mov?.efeito_servidor?.comando === COMANDO_LEDGER && typeof mov?.efeito_servidor?.evento_id === 'string' && mov.efeito_servidor.evento_id !== '';

export const temProvenienciaDoServidor = (mov) => {
  if (ehMovimentoDoLedger(mov)) return true;
  const ef = mov?.efeito_servidor;
  // Paridade com o servidor (R2A-R2, D-PROD-99b): cada efeito precisa da âncora de auditoria;
  // R2B (D-PROD-101): comando do rebanho + todos os participantes em `lote_ids`.
  // R2D (D-PROD-105): Morte/Abate do comando de baixa são agregados (mesma regra).
  const baixa = ehBaixaAgregada(mov);
  const ancorado =
    !!mov &&
    (baixa || ef?.comando === COMANDO_DO_TIPO(mov.tipo)) &&
    Array.isArray(ef.efeitos) &&
    ef.efeitos.length > 0 &&
    ef.efeitos.every((x) => typeof x?.auditoria_id === 'string' && x.auditoria_id !== '');
  if (!ancorado || (!baixa && !TIPOS_AGREGADOS.includes(mov.tipo))) return ancorado;
  return Array.isArray(mov.lote_ids) && mov.lote_ids.length === ef.efeitos.length;
};

/**
 * D-PROD-110: só movimento ATIVO do ledger (evento certificado) oferece a
 * exclusão definitiva. Legado e já cancelado ficam como estão (o servidor
 * recusaria com EXCLUSAO_MOVIMENTO_LEGADO / EXCLUSAO_MOVIMENTO_CANCELADO).
 */
export const tipoTemExclusao = (mov) => tipoCertificado(mov) && ehMovimentoDoLedger(mov);

/** Pode oferecer a ação? (a decisão final é sempre do servidor) */
export const tipoTemCancelamento = (mov) => tipoCertificado(mov) && temProvenienciaDoServidor(mov);

export const MENSAGEM_LEGADO_SEM_PROVA =
  'Registro antigo sem comprovação individual de efeito — cancelamento temporariamente indisponível';

export const MENSAGEM_JUNCAO_LEGADA =
  'Junção antiga, feita pelo navegador sem comprovação de efeito — não pode ser cancelada com segurança';

/** Junção do fluxo antigo (tipo 'Entrada' + motivo/ marcador): nunca vira cancelável por heurística. */
export const ehJuncaoLegada = (mov) =>
  !!mov && mov.tipo !== TIPO_JUNCAO && (mov.motivo === TIPO_JUNCAO || (typeof mov.observacoes === 'string' && mov.observacoes.includes('[JUNCAO_LOTES]')));

/** Texto para quando a ação não aparece num movimento ativo. */
export const motivoSemCancelamento = (mov) => {
  if (!mov || !ehMovimentoAtivo(mov)) return null;
  if (ehJuncaoLegada(mov)) return t("livestock.juncaoAntigaFeitaPeloNavegadorSemComprovacao", "Junção antiga, feita pelo navegador sem comprovação de efeito — não pode ser cancelada com segurança");
  if (!tipoCertificado(mov)) return t("livestock.cancelamentoNaoDisponivelParaEsteTipo", "Cancelamento não disponível para este tipo.");
  if (!temProvenienciaDoServidor(mov)) return t("livestock.registroAntigoSemComprovacaoIndividualDeEfeito", "Registro antigo sem comprovação individual de efeito — cancelamento temporariamente indisponível");
  return null;
};
