/**
 * Lógica do filtro de coluna estilo Excel (referência CONTROLE-DE-ESTOQUE / FiltroDeColuna).
 * @typedef {'texto' | 'num' | 'data'} CadastroColunaFiltroTipo
 * @typedef {{ op: string; v1: string; v2: string; valores: Set<string> | null }} CadastroColunaFiltroAtivo
 */
import { lerDataDigitada } from "@/lib/regional/calendario";
import { lerDigitado } from "@/lib/numeroDigitado";
import { digitadoComVirgula } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

const OPS = {
  num: () => [
    ["", t("common.semCondicao", "Sem condição")],
    ["ig", t("common.eIgualA", "É igual a")],
    ["dif", t("common.eDiferenteDe", "É diferente de")],
    ["mai", t("common.eMaiorDoQue", "É maior do que")],
    ["maie", t("common.eMaiorOuIgualA", "É maior ou igual a")],
    ["men", t("common.eMenorDoQue", "É menor do que")],
    ["mene", t("common.eMenorOuIgualA", "É menor ou igual a")],
    ["entre", t("common.estaEntre", "Está entre")],
  ],
  data: () => [
    ["", t("common.semCondicao", "Sem condição")],
    ["ig", t("common.e", "É")],
    ["dif", t("common.eDiferenteDe", "É diferente de")],
    ["men", t("common.antesDe", "Antes de")],
    ["mai", t("common.depoisDe", "Depois de")],
    ["entre", t("common.estaEntre", "Está entre")],
  ],
  texto: () => [
    ["", t("common.semCondicao", "Sem condição")],
    ["ig", t("common.eIgualA", "É igual a")],
    ["dif", t("common.eDiferenteDe", "É diferente de")],
    ["com", t("common.comecaCom2", "Começa com")],
    ["ter", t("common.terminaCom2", "Termina com")],
    ["cont", t("common.contem2", "Contém")],
    ["ncont", t("common.naoContem2", "Não contém")],
  ],
};

/** Símbolo curto do operador, usado nos resumos ("> 100", "entre 1 e 3"). */
export const ROTULO_OPERADOR = Object.freeze({
  ig: "=",
  dif: "≠",
  mai: ">",
  maie: "≥",
  men: "<",
  mene: "≤",
  get entre() { return t("common.entre", "entre"); },
  get com() { return t("common.comecaCom", "começa com"); },
  get ter() { return t("common.terminaCom", "termina com"); },
  get cont() { return t("common.contem", "contém"); },
  get ncont() { return t("common.naoContem", "não contém"); },
});

export function operadoresParaTipo(tipo) {
  return (OPS[tipo] ?? OPS.texto)();
}

const numDe = (v) => {
  if (!/[0-9]/.test(v)) return null;
  const limpo = v.replace(/[^0-9,.-]/g, "");
  const n = lerDigitado(limpo) ?? Number(digitadoComVirgula(limpo).replace(/\./g, "").replace(",", "."));
  return v.trim() === "" || Number.isNaN(n) ? null : n;
};

/** O dia do valor; com a hora junto ("16/11/2026 09:12"), vale o dia. @param {string} v */
const dataDe = (v) => {
  const iso = lerDataDigitada(v.trim().split(" ")[0]);
  return iso ? Number(iso.replaceAll("-", "")) : null;
};

/** @param {CadastroColunaFiltroAtivo} f @param {CadastroColunaFiltroTipo} tipo @param {string} valor */
export function casaNoFiltroColuna(f, tipo, valor) {
  if (f.valores && !f.valores.has(valor)) return false;
  if (!f.op || f.v1.trim() === "" || (f.op === "entre" && f.v2.trim() === "")) return true;
  if (tipo === "texto") {
    const a = valor.toLowerCase();
    const b = f.v1.toLowerCase();
    if (f.op === "ig") return a === b;
    if (f.op === "dif") return a !== b;
    if (f.op === "com") return a.startsWith(b);
    if (f.op === "ter") return a.endsWith(b);
    if (f.op === "cont") return a.includes(b);
    return !a.includes(b);
  }
  const conv = tipo === "num" ? numDe : dataDe;
  const x = conv(valor);
  const a = conv(f.v1);
  const b = conv(f.v2);
  if (x === null || a === null) return false;
  switch (f.op) {
    case "ig":
      return x === a;
    case "dif":
      return x !== a;
    case "mai":
      return x > a;
    case "maie":
      return x >= a;
    case "men":
      return x < a;
    case "mene":
      return x <= a;
    case "entre":
      return b === null ? x >= a : x >= Math.min(a, b) && x <= Math.max(a, b);
    default:
      return true;
  }
}

/** @param {string} colId @param {{ filterKind?: CadastroColunaFiltroTipo }} [col] */
export function tipoFiltroDaColuna(colId, col) {
  if (col?.filterKind) return col.filterKind;
  if (colId === "numero" || colId.endsWith("_num") || colId === "numero_marca") return "num";
  return "texto";
}
