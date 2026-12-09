/**
 * D-PROD-500 — Pronto para a loja do iPhone.
 *   L1: a política de privacidade e o suporte são páginas públicas (pasta `public/`), em português, com os dados que o
 *       app guarda e o caminho para pedir a exclusão; sem contato a preencher.
 *   L2: a tela de entrada leva às duas páginas, abertas fora do app.
 *   L3: o app é só para iPhone (sem iPad).
 *   L4: as frases das permissões e a dispensa do formulário de criptografia continuam no Info.plist.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(RAIZ, f), "utf8");

describe("D-PROD-500 — loja do iPhone", () => {
  it("L1: privacidade e suporte são páginas públicas completas", () => {
    const priv = ler("public/privacidade.html");
    const sup = ler("public/suporte.html");
    for (const pagina of [priv, sup]) {
      expect(pagina).toMatch(/<html lang="pt-BR">/);
      expect(pagina).toMatch(/name="viewport"/);
      expect(pagina).not.toMatch(/__CONTATO__/);
    }
    for (const trecho of ["Localização", "Fotos e áudios", "Não vendemos", "LGPD", "exclusão"]) expect(priv).toContain(trecho);
    expect(sup).toMatch(/mailto:[^"\s]+@[^"\s]+/);
    expect(sup).toContain("Excluir a minha conta");
  });

  it("L2: a tela de entrada leva às duas páginas", () => {
    const login = ler("src/components/auth/NativeLoginForm.jsx");
    expect(login).toMatch(/const SITE_PUBLICO = "https:\/\/www\.makgestao\.com";/);
    expect(login).toContain("${SITE_PUBLICO}/privacidade.html");
    expect(login).toContain("${SITE_PUBLICO}/suporte.html");
    expect(login).toMatch(/target="_blank" rel="noopener noreferrer"/);
  });

  it("L3: só iPhone", () => {
    const proj = ler("ios/App/App.xcodeproj/project.pbxproj");
    const familias = [...proj.matchAll(/TARGETED_DEVICE_FAMILY = ([^;]+);/g)].map((m) => m[1]);
    expect(familias.length).toBeGreaterThan(0);
    expect(new Set(familias)).toEqual(new Set(["1"]));
    expect(ler("ios/App/App/Info.plist")).not.toMatch(/~ipad/);
  });

  it("L4: permissões explicadas e sem formulário de criptografia", () => {
    const plist = ler("ios/App/App/Info.plist");
    for (const chave of ["NSLocationWhenInUseUsageDescription", "NSCameraUsageDescription", "NSPhotoLibraryUsageDescription", "NSMicrophoneUsageDescription"]) {
      expect(plist).toContain(chave);
    }
    expect(plist).toMatch(/<key>ITSAppUsesNonExemptEncryption<\/key>\s*<false\/>/);
  });
});
