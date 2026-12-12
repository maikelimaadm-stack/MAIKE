/**
 * Imprimir e baixar arquivo (Exportar CSV, Baixar modelo CSV, CSV de erros) só existem no site (D-PROD-567).
 *
 * O WebView do aparelho (iPhone e Android) não abre a impressão (`window.print()`) nem entrega o arquivo baixado
 * (`<a download>`): o botão apareceria e não faria nada. No app esses itens ficam escondidos; no site (computador e
 * celular) continuam iguais. A regra fica só aqui, para todas as telas perguntarem a mesma coisa.
 */
import { isAppNativo } from "@/config/runtimeConfig";

/** @returns {boolean} `true` no site; `false` no app do aparelho (iOS e Android). */
export function podeImprimirEExportar() {
  return !isAppNativo();
}
