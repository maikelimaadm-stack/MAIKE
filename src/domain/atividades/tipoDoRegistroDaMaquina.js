/**
 * O tipo de um registro do diário da máquina do serviço, nos dois sentidos.
 *
 * O servidor grava só 7 tipos (`dia, deslocamento, troca_implemento, parada, abastecimento, manutencao, insumos`). A
 * calda, a carga, a sobra no tanque, o uso da sobra, a calda passada para outro implemento, o descarte e a perda são
 * todos `insumos`, diferenciados pelos campos que vêm preenchidos. As telas trabalham com esses "subtipos"; aqui fica a
 * única tradução: `tipoDeEnvio` (tela → servidor) e `tipoDoRegistroDaMaquina` (registro gravado → tela).
 *
 * O descarte e a perda têm os mesmos campos (litros, motivo e o serviço de origem). Para não se perder a escolha, o
 * descarte grava o motivo com a marca `DESCARTE: ` na frente; sem a marca, é perda.
 */

/** Os subtipos das telas que o servidor grava como `insumos`. */
export const SUBTIPOS_DOS_INSUMOS = Object.freeze(["calda", "carga", "sobra", "uso_sobra", "transferencia", "descarte", "perda"]);

/** A marca do descarte no motivo gravado. */
export const MARCA_DO_DESCARTE = "DESCARTE: ";

/** O campo veio com valor (nulo, vazio e lista vazia contam como "não veio"). @param {unknown} v */
const informado = (v) => v !== undefined && v !== null && String(v).trim() !== "" && !(Array.isArray(v) && v.length === 0);

/** O subtipo é um registro `insumos` do servidor. @param {unknown} tipo */
export const ehDosInsumos = (tipo) => tipo === "insumos" || SUBTIPOS_DOS_INSUMOS.includes(String(tipo));

/** O motivo gravado é de um descarte (tem a marca). @param {unknown} motivo */
export const ehMotivoDeDescarte = (motivo) => String(motivo || "").toUpperCase().startsWith(MARCA_DO_DESCARTE);

/** O motivo sem a marca do descarte (o que a pessoa escreveu). @param {unknown} motivo */
export const motivoSemMarca = (motivo) => {
  const t = String(motivo ?? "");
  return ehMotivoDeDescarte(t) ? t.slice(MARCA_DO_DESCARTE.length) : t;
};

/**
 * O motivo a gravar: no descarte, com a marca na frente (uma vez só); nos outros, como veio.
 * @param {string} subtipo @param {string|null} motivo
 */
export const motivoDeEnvio = (subtipo, motivo) => {
  if (motivo === null || motivo === undefined || motivo === "") return motivo;
  return subtipo === "descarte" ? `${MARCA_DO_DESCARTE}${motivoSemMarca(motivo)}` : motivo;
};

/**
 * O subtipo de um registro `insumos` pelos campos: o volume do tanque é calda; produtos sem volume, carga; o destino,
 * calda passada; o motivo, descarte (com a marca) ou perda; o serviço de origem sem motivo, uso da sobra; só os litros,
 * sobra no tanque.
 * @param {any} registro @returns {string}
 */
export const subtipoDosInsumos = (registro) => {
  if (informado(registro?.volume_l)) return "calda";
  if (informado(registro?.produtos)) return "carga";
  if (informado(registro?.destino_implemento_id)) return "transferencia";
  if (informado(registro?.motivo)) return ehMotivoDeDescarte(registro.motivo) ? "descarte" : "perda";
  if (informado(registro?.origem_servico_id)) return "uso_sobra";
  return "sobra";
};

/**
 * O tipo do registro para as telas: o do servidor, com `insumos` traduzido no subtipo; sem tipo, "dia".
 * @param {any} registro @returns {string}
 */
export const tipoDoRegistroDaMaquina = (registro) => {
  const tipo = String(registro?.tipo || "dia");
  return tipo === "insumos" ? subtipoDosInsumos(registro) : tipo;
};

/** O tipo que o servidor aceita para o subtipo da tela. @param {unknown} tipo @returns {string} */
export const tipoDeEnvio = (tipo) => (SUBTIPOS_DOS_INSUMOS.includes(String(tipo)) ? "insumos" : String(tipo || "dia"));
