import { describe, it, expect, beforeEach } from "vitest";
import { comViewportFitCover, ligarAreaSeguraIos, CLASSE_IOS } from "@/lib/nativo/areaSeguraIos.js";

describe("areaSeguraIos", () => {
  beforeEach(() => {
    document.head.innerHTML =
      '<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1, user-scalable=no">';
    document.documentElement.className = "";
  });

  it("acrescenta viewport-fit=cover sem duplicar", () => {
    expect(comViewportFitCover("width=device-width, initial-scale=1.0")).toBe(
      "width=device-width, initial-scale=1.0, viewport-fit=cover",
    );
    expect(comViewportFitCover("width=device-width, viewport-fit=auto")).toBe(
      "width=device-width, viewport-fit=cover",
    );
  });

  it("liga cover + classe e desfaz", () => {
    const desfazer = ligarAreaSeguraIos(document);
    const meta = document.querySelector('meta[name="viewport"]');
    expect(meta.getAttribute("content")).toContain("viewport-fit=cover");
    expect(meta.getAttribute("content")).toContain("user-scalable=no");
    expect(document.documentElement.classList.contains(CLASSE_IOS)).toBe(true);
    desfazer();
    expect(meta.getAttribute("content")).not.toContain("viewport-fit");
    expect(document.documentElement.classList.contains(CLASSE_IOS)).toBe(false);
  });

  it("index.html segue sem viewport-fit (web/Android inalterados)", async () => {
    const fs = await import("node:fs");
    const html = fs.readFileSync("index.html", "utf8");
    expect(html).not.toMatch(/viewport-fit/);
  });
});
