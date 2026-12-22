import { t } from "@/lib/i18n";
/**
 * ATIVIDADES-A — rótulos do Tipo de atividade (formulário e lista).
 */

export const VALE_PARA_OPCOES = Object.freeze([
  Object.freeze({ value: "PASTAGEM", get label() { return t("activities.pastagem", "Pastagem"); } }),
  Object.freeze({ value: "LAVOURA", get label() { return t("activities.lavoura", "Lavoura"); } }),
  Object.freeze({ value: "AMBOS", get label() { return t("activities.ambos", "Ambos"); } }),
]);

export const MEDIDO_EM_OPCOES = Object.freeze([
  Object.freeze({ value: "HA", get label() { return t("activities.hectareHa", "Hectare (ha)"); } }),
  Object.freeze({ value: "HORA", get label() { return t("activities.hora", "Hora"); } }),
  Object.freeze({ value: "METRO", get label() { return t("activities.metro", "Metro"); } }),
  Object.freeze({ value: "UNIDADE", get label() { return t("common.unidade", "Unidade"); } }),
]);

export const VALE_PARA_PADRAO = "PASTAGEM";
export const MEDIDO_EM_PADRAO = "HA";

/** Os dias de carência vão de 1 a 365. */
export const DIAS_CARENCIA_MIN = 1;
export const DIAS_CARENCIA_MAX = 365;

/** @param {readonly { value: string, label: string }[]} opcoes @param {unknown} valor */
const rotuloDe = (opcoes, valor) => opcoes.find((o) => o.value === valor)?.label ?? "";

/** @param {unknown} valor */
export const rotuloValePara = (valor) => rotuloDe(VALE_PARA_OPCOES, valor);

/** @param {unknown} valor */
export const rotuloMedidoEm = (valor) => rotuloDe(MEDIDO_EM_OPCOES, valor);

/**
 * O que o lançamento pede, em texto ("produto, máquina, mão de obra"); vazio quando não pede nada.
 * @param {{ pede_produto?: boolean, pede_maquina?: boolean, pede_mao_de_obra?: boolean }} item
 */
export const textoDoQuePede = (item) =>
  [
    item?.pede_produto === true ? t("machinery.produto2", "produto") : null,
    item?.pede_maquina === true ? t("activities.maquina3", "máquina") : null,
    item?.pede_mao_de_obra === true ? t("activities.maoDeObra3", "mão de obra") : null,
  ]
    .filter(Boolean)
    .join(", ");

/**
 * Carência em texto ("30 dias", "1 dia"); vazio sem carência.
 * @param {{ tem_carencia?: boolean, dias_carencia?: number | null }} item
 */
export const textoDaCarencia = (item) => {
  if (item?.tem_carencia !== true || !item?.dias_carencia) return "";
  return item.dias_carencia === 1 ? t("activities.n1Dia", "1 dia") : t("activities.dias2", "{{dias_carencia}} dias", { dias_carencia: item.dias_carencia });
};

/**
 * Erro dos dias de carência (texto vazio quando está certo). Só vale com carência ligada.
 * @param {string} texto
 */
export const erroDosDiasDeCarencia = (texto) => {
  const tt = String(texto ?? "").trim();
  if (!tt) return t("activities.informeOsDias", "Informe os dias.");
  if (!/^\d+$/.test(tt)) return t("activities.informeOsDiasEmNumeroInteiro", "Informe os dias em número inteiro.");
  const dias = Number(tt);
  if (dias < DIAS_CARENCIA_MIN || dias > DIAS_CARENCIA_MAX) return t("activities.deADias", "De {{DIAS_CARENCIA_MIN}} a {{DIAS_CARENCIA_MAX}} dias.", { DIAS_CARENCIA_MIN, DIAS_CARENCIA_MAX });
  return "";
};
