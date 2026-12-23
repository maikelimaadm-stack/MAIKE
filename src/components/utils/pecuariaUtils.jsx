/**
 * UTILITÁRIOS CENTRALIZADOS DO SISTEMA PECUÁRIO
 * 
 * Este arquivo centraliza funções comuns usadas em todo o sistema:
 * - Formatação de números, datas e pesos
 * - Normalização de texto
 * - Agrupamento de lotes por categoria
 * - Parsing de marcações em observações
 */
import { dataNaTela, digitadoComVirgula, juntarData, numeroNaTela } from "@/lib/regional/formato";

// ============================================
// FORMATAÇÃO
// ============================================

export function formatDecimal(value, digits = 2, keepIntegers = false) {
  const number = Number(value || 0);
  if (keepIntegers && Number.isInteger(number)) {
    return numeroNaTela(number, { maximumFractionDigits: 0 });
  }
  return numeroNaTela(number, { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

export function formatKg(value, digits = 2) {
  return `${formatDecimal(value, digits)} kg`;
}

export function formatDateBR(value, options = {}) {
  if (!value) return "-";
  const raw = String(value);
  const datePart = raw.includes("T") ? raw.split("T")[0] : raw;
  const [year, month, day] = datePart.split("-");
  if (year && month && day) return juntarData(day, month, year);
  return dataNaTela(new Date(value), options);
}

export function getTodayLocalDate() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function toNoonUtcISOString(dateOnly) {
  if (!dateOnly) return null;
  if (String(dateOnly).includes("T")) return dateOnly;
  return `${dateOnly}T12:00:00.000Z`;
}

// ============================================
// NORMALIZAÇÃO DE TEXTO
// ============================================

/**
 * Normaliza texto: remove acentos, converte para UPPERCASE e trim.
 * Substitui normalizeText, removerAcentos e normalize duplicados.
 */
export function normalizeText(value = "") {
  return String(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toUpperCase()
    .trim();
}

// ============================================
// AGRUPAMENTO DE LOTES
// ============================================

/**
 * Agrupa lotes por categoria (UPPERCASE).
 * Retorna objeto { CATEGORIA: { categoria, lotes, totalCabecas, pesoMedio } }
 */
export function agruparLotesPorCategoria(lotes = []) {
  return lotes.reduce((acc, lote) => {
    const cat = (lote.categoria || "SEM CATEGORIA").toUpperCase();
    if (!acc[cat]) {
      acc[cat] = {
        categoria: cat,
        lotes: [],
        totalCabecas: 0,
        pesoMedio: lote.peso_medio_kg || 0,
      };
    }
    acc[cat].lotes.push(lote);
    acc[cat].totalCabecas += lote.quantidade_cabecas || 0;
    return acc;
  }, {});
}

// ============================================
// PARSING DE MARCAÇÕES EM OBSERVAÇÕES
// ============================================

/**
 * Extrai IDs de pesagens vinculadas: [PESAGEM_VINCULADA:id1,id2]
 */
export function getLinkedMovementIds(observacoes) {
  const match = String(observacoes || "").match(/\[PESAGEM_VINCULADA:([^\]]+)\]/);
  return match ? match[1].split(",").map((item) => item.trim()).filter(Boolean) : [];
}

/**
 * Extrai snapshot de junção de lotes: [JUNCAO_LOTES]{...}
 */
export function getJuncaoLotesSnapshot(observacoes) {
  const firstLine = String(observacoes || "").split("\n")[0] || "";
  if (!firstLine.startsWith("[JUNCAO_LOTES]")) return null;
  try {
    return JSON.parse(firstLine.replace("[JUNCAO_LOTES]", ""));
  } catch {
    return null;
  }
}

export function getMudancaCategoriaSnapshot(observacoes) {
  const firstLine = String(observacoes || "").split("\n")[0] || "";
  if (!firstLine.startsWith("[MUDANCA_CATEGORIA]")) return null;
  try {
    return JSON.parse(firstLine.replace("[MUDANCA_CATEGORIA]", ""));
  } catch {
    return null;
  }
}

/**
 * Extrai peso anterior de observações: "Peso anterior: XXXkg"
 */
export function getPesoAnteriorFromObs(observacoes) {
  const match = String(observacoes || "").match(/Peso anterior:\s*([\d.]+)\s*kg/i);
  if (!match) return null;
  const peso = parseFloat(match[1]);
  return Number.isNaN(peso) ? null : peso;
}

/**
 * Extrai categoria anterior de observações: "De CATEGORIA para NOVA_CATEGORIA"
 */
export function getCategoriaAnteriorFromObs(observacoes) {
  const match = String(observacoes || "").match(/De\s+(.+?)\s+para\s+/i);
  return match ? match[1] : null;
}

/**
 * Extrai sexo anterior de observações de mudança de categoria: "Sexo: Macho" ou "Sexo: Fêmea"
 */
export function getSexoAnteriorFromObs(observacoes) {
  const match = String(observacoes || "").match(/Sexo:\s*(Macho|Fêmea|Femea|F[eê]mea|Misto)/i);
  return match ? match[1] : null;
}

// ============================================
// UTILITÁRIOS NUMÉRICOS
// ============================================

/**
 * Parse de número: formato BR com vírgula (1.234,56 → 1234.56) e formato de máquina
 * (1234.56, o que `input type="number"` e `toFixed` produzem).
 *
 * D-PROD-311: antes TODO ponto era apagado — "12.5" virava 125 e "12.00" virava 1200 (campo
 * numérico da transferência, "aproveitar sobra" e a troca kg↔sacos do cocho). O ponto só é
 * separador de milhar quando há vírgula decimal no texto. Serve para valor calculado ou gravado; o que a pessoa digita
 * num campo ("1.000" = mil) é `lerDigitado`, de `@/domain/numeroPtBR`.
 */
export function parseNumber(value) {
  if (typeof value === "number") return Number.isFinite(value) ? value : 0;
  const texto = digitadoComVirgula(String(value ?? "").trim());
  if (!texto) return 0;
  const normalizado = texto.includes(",") ? texto.replace(/\./g, "").replace(",", ".") : texto;
  const n = Number(normalizado);
  return Number.isFinite(n) ? n : parseFloat(normalizado) || 0;
}

/**
 * Divisão segura que retorna 0 quando o divisor é 0/null/undefined
 */
export function safeDivide(numerator, denominator) {
  const num = Number(numerator || 0);
  const den = Number(denominator || 0);
  if (den === 0) return 0;
  return num / den;
}