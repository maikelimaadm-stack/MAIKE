/**
 * D-PROD-693 — um lugar só para as larguras de tela (`src/lib/tela/faixas.js`). Número novo escrito à mão numa tela é
 * como os cortes de "celular" se separaram. (Em que aparelho roda: `gate:paridade-app-site`.)
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CONSULTAS_DE_TELA, LARGURA_MAXIMA_DAS_PECAS_DE_CELULAR } from "@/lib/tela/faixas";
import { CONSULTA_DO_CELULAR, LARGURA_DO_CELULAR } from "@/lib/base1/modeloMobile";
import { CONSULTA_CELULAR } from "@/components/common/folhaDetentes";

const arquivos = (/** @type {string} */ pasta) =>
  readdirSync(pasta, { recursive: true, encoding: "utf8" }).filter((f) => /\.jsx?$/.test(f)).map((f) => join(pasta, f).replaceAll("\\", "/"));
/** O código sem comentários: a explicação de uma tela pode citar a largura. */
const codigo = (/** @type {string} */ f) => readFileSync(f, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

describe("D-PROD-693 — larguras num lugar só", () => {
  it("nenhum arquivo escreve à mão uma consulta de largura de tela", () => {
    const fora = arquivos("src").filter((f) => f !== "src/lib/tela/faixas.js" && /["'`(]\((?:max|min)-width:\s*\d/.test(codigo(f)));
    expect(fora, "use CONSULTAS_DE_TELA (src/lib/tela/faixas.js)").toEqual([]);
  });

  it("as peças de celular usam um corte só, o mesmo do CSS delas", () => {
    expect(LARGURA_DO_CELULAR).toBe(LARGURA_MAXIMA_DAS_PECAS_DE_CELULAR);
    expect(CONSULTA_DO_CELULAR).toBe(CONSULTAS_DE_TELA.pecasDeCelular);
    expect(CONSULTA_CELULAR).toBe(CONSULTAS_DE_TELA.pecasDeCelular);
    expect(readFileSync("src/styles/base1-modelo-linhas.css", "utf8")).toContain(`@media ${CONSULTAS_DE_TELA.pecasDeCelular}`);
  });
});
