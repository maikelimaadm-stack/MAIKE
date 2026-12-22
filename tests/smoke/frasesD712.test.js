/**
 * D-PROD-712 — as telas tiram pedaços de frases prontas ("Nada foi gravado.", "Buscar …"). Em inglês e espanhol isso só
 * vale se `src/lib/i18n/frases.js` conhecer a frase usada na tradução.
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { nomesDaContagem, textoDoTotal } from "@/components/cadastro/base1/contagemBase1";
import { aplicarIdioma } from "@/lib/i18n";
import { oQueSeBusca, semFechoDeComando } from "@/lib/i18n/frases";

const PASTA = join(process.cwd(), "src/lib/i18n/catalogos");
/** @param {string} idioma @returns {Record<string, string>} */
const catalogo = (idioma) =>
  Object.fromEntries(
    readdirSync(join(PASTA, idioma)).flatMap((arq) =>
      Object.entries(JSON.parse(readFileSync(join(PASTA, idioma, arq), "utf8")))
        .filter(([, v]) => typeof v === "string")
        .map(([k, v]) => [`${arq.replace(".json", "")}.${k}`, v]),
    ),
  );
const PT = catalogo("pt-BR");

afterEach(() => aplicarIdioma("pt-BR"));

describe.each(["pt-BR", "en-US", "es-419"])("frases do catálogo em %s", (idioma) => {
  const textos = catalogo(idioma);

  it('toda frase que termina em "Nada foi gravado." perde esse fim', () => {
    const chaves = Object.keys(PT).filter((k) => /\S\s+Nada foi (?:gravado|alterado)\.$/.test(PT[k]));
    expect(chaves.length).toBeGreaterThan(20);
    expect(chaves.filter((k) => semFechoDeComando(textos[k]) === textos[k]).map((k) => textos[k])).toEqual([]);
  });

  it('todo "Buscar X" diz o que se busca', () => {
    const chaves = Object.keys(PT).filter((k) => /^(?:Buscar|Pesquisar) [a-zà-ú]/.test(PT[k]));
    expect(chaves.length).toBeGreaterThan(40);
    expect(chaves.filter((k) => !oQueSeBusca(textos[k])).map((k) => textos[k])).toEqual([]);
  });
});

describe("contagem da lista", () => {
  /** @param {string} busca */
  const contagem = (busca) => [1, 12].map((n) => textoDoTotal({ mostrados: n, totais: n, nomes: nomesDaContagem(busca, undefined) }));

  it.each([
    ["Search crops…", ["1 crop", "12 crops"]],
    ["Search categories…", ["1 category", "12 categories"]],
    ["Search process templates…", ["1 process template", "12 process templates"]],
    ["Search repair shop…", ["1 repair shop", "12 repair shops"]],
    ["Search by name…", ["1 record", "12 records"]],
  ])("em inglês: %s", async (busca, esperado) => {
    await aplicarIdioma("en-US");
    expect(contagem(busca)).toEqual(esperado);
  });

  it.each([
    ["Buscar lotes…", ["1 lote", "12 lotes"]],
    ["Buscar sectores…", ["1 sector", "12 sectores"]],
    ["Buscar ubicaciones…", ["1 ubicación", "12 ubicaciones"]],
    ["Buscar tipos de actividad…", ["1 tipo de actividad", "12 tipos de actividad"]],
    ["Buscar socios comerciales…", ["1 socio comercial", "12 socios comerciales"]],
    ["Buscar por nombre…", ["1 registro", "12 registros"]],
  ])("em espanhol: %s", async (busca, esperado) => {
    await aplicarIdioma("es-419");
    expect(contagem(busca)).toEqual(esperado);
  });
});

describe("o idioma muda só o texto", () => {
  it("o desenho do lote é o mesmo nos três idiomas", async () => {
    const { resolverFiguraDoPasto } = await import("@/assets/icones/lotes/index.js");
    const { FAIXAS_IDADE_CATEGORIA_MANEJO } = await import("@/domain/lotes/categoriaOficialDerivada");
    const categorias = FAIXAS_IDADE_CATEGORIA_MANEJO.map((f, i) => ({
      id: String(i),
      nome: `Categoria ${i}`,
      sexo: i % 2 ? "MACHO" : "FEMEA",
      idade_minima_meses: f.idade_minima_meses,
      idade_maxima_meses: f.idade_maxima_meses,
    }));
    const desenhos = () =>
      categorias.map((c) => resolverFiguraDoPasto([{ categoria_manejo_id: c.id, categoria_manejo_nome: c.nome, quantidade_cabecas: 10 }], categorias)?.chave);
    const emPortugues = desenhos();
    expect(new Set(emPortugues).size).toBe(categorias.length);
    for (const idioma of ["en-US", "es-419"]) {
      await aplicarIdioma(idioma);
      expect(desenhos()).toEqual(emPortugues);
    }
  });
});
