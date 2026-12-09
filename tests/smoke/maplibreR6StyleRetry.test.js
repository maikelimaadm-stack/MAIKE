import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

describe("R6 relatório MapLibre", () => {
  it("R6 — decisão MapLibre referida como D-PROD-58 no relatório", () => {
    const report = readFileSync("docs/engineering/MAPLIBRE-M1-EDITOR-AREAS-REPORT.md", "utf8");
    expect(report).toMatch(/D-PROD-58/);
  });
});
