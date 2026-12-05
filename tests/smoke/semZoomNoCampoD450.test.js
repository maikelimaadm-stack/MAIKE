/**
 * D-PROD-450 — o proprietário: "no mobile, quando vou digitar, ele fica dando zoom no campo, e não pode".
 *
 *  Z1. O sistema (app e site) trava o zoom da página: o celular não aumenta a tela sozinho ao tocar num campo
 *      com letra pequena. O mapa continua com o próprio gesto de aproximar (ele não usa o zoom da página).
 *  Z2. O painel do proprietário segue a mesma regra.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const RAIZ = path.resolve(__dirname, "../..");
/** @param {string} f */
const viewport = (f) => {
  const html = fs.readFileSync(path.join(RAIZ, f), "utf8");
  const m = html.match(/<meta\s+name="viewport"\s+content="([^"]+)"/);
  return m ? m[1].split(",").map((s) => s.trim()) : [];
};

describe("D-PROD-450 — sem zoom ao digitar no celular", () => {
  it.each([["Z1", "index.html"], ["Z2", "apps/admin/index.html"]])("%s: %s trava o zoom da página", (_id, f) => {
    const v = viewport(f);
    expect(v).toContain("width=device-width");
    expect(v).toContain("initial-scale=1.0");
    expect(v).toContain("maximum-scale=1");
    expect(v).toContain("user-scalable=no");
  });
});
