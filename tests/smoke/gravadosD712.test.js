/** D-PROD-712 — o valor gravado em português só muda de idioma ao mostrar (`src/lib/i18n/gravados.js`). */
import { afterEach, describe, expect, it } from "vitest";
import { CATEGORIAS_OFICIAIS } from "@/domain/lotes/categoriaOficialDerivada";
import { categoriaDoGrupo, categoriaDoGrupoNaTela, nomeDoGrupo } from "@/domain/rebanho/nomeDoGrupo";
import { APROVEITAMENTO, TIPOS_INFRAESTRUTURA, TIPOS_USO } from "@/domain/areas/regrasCadastroArea";
import { aplicarIdioma } from "@/lib/i18n";
import { VALORES_GRAVADOS, mostrarGravado, mostrarListaGravada } from "@/lib/i18n/gravados";
import { PRIORIDADES_TAREFA } from "@/lib/tarefas/prioridade";
import { STATUS_TAREFA } from "@/lib/tarefas/regrasDaTarefa";
import { BEBEDOURO_HISTORICO_STATUS, BEBEDOURO_HISTORICO_TIPOS, BEBEDOURO_ORIGENS_AGUA, BEBEDOURO_PERIODICIDADES, BEBEDOURO_STATUS, BEBEDOURO_TIPOS } from "@/services/bebedouroService";
import { MOTIVOS_ENTRADA_CANONICOS } from "@/services/loteCadastroService";

afterEach(async () => {
  await aplicarIdioma("pt-BR");
});

/** @param {string} assunto */
const como = (assunto) => /** @type {any} */ (assunto || undefined);
const GERAL = VALORES_GRAVADOS[""];

describe("valor gravado na tela", () => {
  it("em português, cada valor do mapa sai igual, também em maiúsculas", () => {
    for (const [assunto, valores] of Object.entries(VALORES_GRAVADOS)) {
      expect(valores.length).toBeGreaterThan(0);
      for (const v of valores) {
        expect(mostrarGravado(v, como(assunto))).toBe(v);
        expect(mostrarGravado(v.toLocaleUpperCase("pt-BR"), como(assunto))).toBe(v.toLocaleUpperCase("pt-BR"));
      }
    }
    expect(mostrarListaGravada("Cria, Recria")).toBe("Cria, Recria");
  });

  it("o mapa cobre as listas fixas do sistema", () => {
    expect(Object.values(STATUS_TAREFA)).toEqual(["Pendente", "Em Andamento", "Pausada", "Concluída", "Cancelada"]);
    const listas = [
      Object.values(STATUS_TAREFA), CATEGORIAS_OFICIAIS, MOTIVOS_ENTRADA_CANONICOS, APROVEITAMENTO, TIPOS_INFRAESTRUTURA,
      BEBEDOURO_TIPOS, BEBEDOURO_ORIGENS_AGUA, BEBEDOURO_STATUS, BEBEDOURO_HISTORICO_STATUS, BEBEDOURO_PERIODICIDADES,
      // APP é sigla: igual em todos os idiomas.
      TIPOS_USO.filter((v) => v !== "APP"),
    ];
    for (const v of listas.flat()) expect(GERAL, v).toContain(v);
    expect([...VALORES_GRAVADOS.prioridade].sort()).toEqual([...PRIORIDADES_TAREFA].sort());
    for (const v of BEBEDOURO_HISTORICO_TIPOS) expect([...GERAL, ...VALORES_GRAVADOS.bebedouro], v).toContain(v);
    expect(VALORES_GRAVADOS.agua).toEqual(["Boa", "Média", "Ruim"]);
  });

  it("nome livre, vazio e o que não é texto voltam como vieram, em qualquer idioma", async () => {
    for (const idioma of ["pt-BR", "en-US", "es-419"]) {
      expect(await aplicarIdioma(idioma)).toBe(true);
      for (const v of ["Lote do João", "PASTO DA SEDE VELHA", "", " ", null, undefined, 0, 12]) expect(mostrarGravado(v)).toBe(v);
      // Propriedade herdada de objeto não é valor do mapa.
      expect(mostrarGravado("constructor")).toBe("constructor");
      expect(mostrarGravado("toString", "prioridade")).toBe("toString");
    }
  });

  it("no campo de categoria, só a oficial se traduz: o nome dado pela pessoa fica", async () => {
    await aplicarIdioma("en-US");
    for (const v of ["ENGORDA", "Cria", "BEZERRO MAMANDO"]) expect(mostrarGravado(v, "categoria")).toBe(v);
    const grupo = { modelo: "pasto_categoria", categoria_manejo_nome: "Engorda", categoria: "Boi 25 a 36 meses", identificador_sigla: "B2" };
    expect(categoriaDoGrupoNaTela(grupo)).toBe("Engorda");
    expect(nomeDoGrupo(grupo)).toBe("Engorda · B2");
    // A chave de filtro e de comparação segue a gravada.
    expect(categoriaDoGrupo({ modelo: "pasto_categoria", categoria: "Boi 25 a 36 meses" })).toBe("Boi 25 a 36 meses");
  });
});
