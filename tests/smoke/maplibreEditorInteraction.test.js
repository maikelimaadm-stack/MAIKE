import { describe, expect, it } from "vitest";
import { validatePolygonForSave, validateLineForSave, inspectVertices } from "@/lib/geografia";

describe("R5-08 validação persistência", () => {
  it("rejeita polígono degenerado / colinear", () => {
    const colinear = [
      { lat: 0, lng: 0 },
      { lat: 0, lng: 0.01 },
      { lat: 0, lng: 0.02 },
    ];
    const r = validatePolygonForSave(colinear);
    expect(r.ok).toBe(false);
  });

  it("aceita polígono com área > 0", () => {
    const square = [
      { lat: -15.0, lng: -59.0 },
      { lat: -15.0, lng: -58.99 },
      { lat: -15.01, lng: -58.99 },
      { lat: -15.01, lng: -59.0 },
    ];
    expect(validatePolygonForSave(square).ok).toBe(true);
  });

  it("linha rejeita pontos consecutivos duplicados / comprimento 0", () => {
    expect(validateLineForSave([{ lat: 0, lng: 0 }, { lat: 0, lng: 0 }]).ok).toBe(false);
    expect(validateLineForSave([{ lat: 0, lng: 0 }, { lat: 0, lng: 0.01 }]).ok).toBe(true);
  });

  it("inspectVertices não esconde inválidos", () => {
    const r = inspectVertices([[1, 2], ["x", 3], [0, 0]]);
    expect(r.ok).toBe(false);
    expect(r.invalidCount).toBe(1);
    expect(r.vertices).toHaveLength(2);
  });
});
