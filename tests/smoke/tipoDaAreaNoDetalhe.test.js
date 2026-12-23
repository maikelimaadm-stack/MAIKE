import { describe, expect, it } from "vitest";
import { tipoDaAreaTexto } from "@/components/mapa/detalhes-area/AbaDetalhesDaArea";

describe("Detalhes da Área: o tipo é o uso cadastrado", () => {
  it.each([
    [{ tipo_cultura: "Reserva" }, "Reserva"],
    [{ tipo_cultura: "APP" }, "APP"],
    [{ tipo_cultura: "Pastagem" }, "Pasto"],
    [{ tipo_cultura: null }, "Pasto"],
    [{ tipo_cultura: "Agricultura" }, "Talhão"],
    [{ tipo_cultura: "Infraestrutura", tipo_infraestrutura: "Curral" }, "Curral"],
  ])("%o → %s", (area, esperado) => {
    expect(tipoDaAreaTexto(area)).toBe(esperado);
  });
});
