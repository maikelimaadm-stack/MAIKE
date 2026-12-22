/** D-PROD-710 — a trava de permissão pelo verbo do botão continua valendo em tela traduzida. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { detectPermissionAction } from "@/lib/permissions";

describe("verbo do botão por idioma", () => {
  it("português igual a antes", () => {
    const casos = { "Novo lote": "novo", "Lançar": "novo", "Salvar": "salvar", "Editar": "editar", "Apagar": "excluir", "Importar": "importar", "Exportar CSV": "exportar", "Quitar título": null, "Save": null, "Nova atividade": null };
    for (const [texto, acao] of Object.entries(casos)) expect(detectPermissionAction(texto, "pt-BR"), texto).toBe(acao);
  });

  it("inglês e espanhol, com o português ainda valendo no que não foi traduzido", () => {
    const en = { "New lot": "novo", "Add": "novo", "Save": "salvar", "Edit": "editar", "Delete lot": "excluir", "Import": "importar", "Export": "exportar", "Salvar": "salvar", "Address": null, "Saved": null };
    const es = { "Nuevo lote": "novo", "Agregar": "novo", "Guardar": "salvar", "Editar": "editar", "Eliminar": "excluir", "Quitar foto": "excluir", "Excluir": "excluir", "Volver": null };
    for (const [texto, acao] of Object.entries(en)) expect(detectPermissionAction(texto, "en-US"), texto).toBe(acao);
    for (const [texto, acao] of Object.entries(es)) expect(detectPermissionAction(texto, "es-419"), texto).toBe(acao);
  });

  it("idioma desconhecido usa os verbos em português", () => {
    expect(detectPermissionAction("Salvar", "xx")).toBe("salvar");
  });

  it("a casca pergunta pelo idioma da tela, e a regra não importa nada (o servidor a carrega nos testes)", () => {
    const chamadas = readFileSync("src/Layout.jsx", "utf8").match(/acaoDoRotulo\([^;]*;/g) ?? [];
    expect(chamadas.length).toBeGreaterThan(0);
    for (const c of chamadas) expect(c).toContain("idiomaAtual()");
    // Só a função de texto, sem React nem alias: o Node abre este arquivo direto.
    expect(readFileSync("src/lib/permissions.js", "utf8").match(/^import .*$/gm)).toEqual(['import { t, textoEmPortugues } from "./i18n/estado.js";']);
  });
});
