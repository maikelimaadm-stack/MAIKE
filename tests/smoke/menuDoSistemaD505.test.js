import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { abrirMenuDoSistema, menuDoSistemaLigado } from "@/lib/nativo/menuDoSistema";

const ler = (p) => readFileSync(join(process.cwd(), p), "utf8");

describe("D-PROD-505 — pop-up do sistema preso ao botão", () => {
  it("M1: fora do iPhone não liga e devolve null (a página abre o pop-up dela)", async () => {
    expect(menuDoSistemaLigado()).toBe(false);
    const botao = document.createElement("button");
    expect(await abrirMenuDoSistema(botao, { opcoes: [{ id: "ig", titulo: "É igual a" }] })).toBeNull();
    expect(await abrirMenuDoSistema(null, { opcoes: [{ id: "ig", titulo: "É igual a" }] })).toBeNull();
  });

  it("M2: o botão de condição do filtro pergunta pelo pop-up do sistema e cai no da página", () => {
    // D-PROD-564: a condição usa o menu suspenso padrão preso ao campo (que pergunta primeiro pelo do sistema)
    const src = ler("src/components/cadastro/base1/FiltrosRapidos.jsx");
    expect(src).toContain("useMenuPresoAoCampo({");
    expect(src).toMatch(/aoEscolher: \(id\) => escolherCondicao\(/);
    const menu = ler("src/components/common/MenuPresoAoCampo.jsx");
    expect(menu).toContain("abrirMenuDoSistema(");
    expect(menu).toMatch(/if \(r === null\)/);
  });

  it("M3: o app anuncia o recurso, o plugin tem abrirMenu e o arquivo entra no projeto", () => {
    const plugin = ler("ios/App/App/NavegacaoNativa.swift");
    expect(plugin).toContain('"menu": 1');
    expect(plugin).toContain('CAPPluginMethod(name: "abrirMenu"');
    expect(ler("ios/App/App/MenuNativo.swift")).toContain("modalPresentationStyle = .popover");
    expect(ler("ios/App/App.xcodeproj/project.pbxproj").match(/MenuNativo\.swift/g)?.length).toBe(6);
  });

  it("M4: a página lê o recurso menu do app instalado", () => {
    const src = ler("src/lib/nativo/abasNativasIos.js");
    expect(src).toContain("temMenu = Number(r?.menu) >= 1");
  });
});
