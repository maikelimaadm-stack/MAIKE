import { t } from "@/lib/i18n";
/**
 * Mensagens de validação em português de produto — só field/reason allowlisted.
 */

const ROTULO_CAMPO = Object.freeze({
  get empresa_id() { return t("errors.empresa", "empresa"); },
  get titulo() { return t("errors.titulo", "título"); },
  get tipo() { return t("errors.tipo", "tipo"); },
  get tipo_tarefa_id() { return t("errors.tipoDeTarefa", "tipo de tarefa"); },
  get prioridade() { return t("errors.prioridade", "prioridade"); },
  get status() { return t("errors.status", "status"); },
  get limit() { return t("errors.limiteDeRegistros", "limite de registros"); },
  get query() { return t("errors.filtrosDaConsulta", "filtros da consulta"); },
  get data_pedido() { return t("errors.data", "data"); },
  get data_evento() { return t("errors.dataDoEvento", "data do evento"); },
  get lote_id() { return t("errors.lote", "lote"); },
  get area_id() { return t("maps.area3", "área"); },
});

const MENSAGEM_POR_RAZAO = Object.freeze({
  get required() { return t("errors.eObrigatorio", "é obrigatório"); },
  get type() { return t("errors.temFormatoInvalido", "tem formato inválido"); },
  get enum() { return t("errors.naoEUmValorPermitido", "não é um valor permitido"); },
  get format() { return t("errors.temFormatoInvalido", "tem formato inválido"); },
  get range() { return t("errors.estaForaDoIntervaloPermitido", "está fora do intervalo permitido"); },
  get unknown_field() { return t("errors.contemParametroNaoReconhecido", "contém parâmetro não reconhecido"); },
  get invalid_query() { return t("errors.contemFiltrosInvalidos", "contém filtros inválidos"); },
  get min_length() { return t("errors.eMuitoCurto", "é muito curto"); },
  get max_length() { return t("errors.eMuitoLongo", "é muito longo"); },
  get pattern() { return t("errors.temFormatoInvalido", "tem formato inválido"); },
  get other() { return t("errors.naoPassouNaValidacao", "não passou na validação"); },
});

/**
 * @param {{ field?: string, reason?: string } | null | undefined} detalhes
 * @returns {string | null}
 */
export const mensagemValidacaoSegura = (detalhes) => {
  if (!detalhes || typeof detalhes !== 'object') return null;
  const field = typeof detalhes.field === 'string' ? detalhes.field : null;
  const reason = typeof detalhes.reason === 'string' ? detalhes.reason : null;
  if (!field || !reason) return null;
  if (!Object.prototype.hasOwnProperty.call(MENSAGEM_POR_RAZAO, reason)) return null;
  const rotulo = ROTULO_CAMPO[field] ?? field.replace(/_/g, ' ');
  return t("errors.verifiqueOCampo", "Verifique o campo «{{rotulo}}»: {{MENSAGEM_POR_RAZAO}}.", { rotulo, MENSAGEM_POR_RAZAO: MENSAGEM_POR_RAZAO[reason] });
};
