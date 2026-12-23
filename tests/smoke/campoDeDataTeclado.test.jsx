/** Campo de data: a seta com o calendário fechado não muda a data; a data fora do limite volta dizendo por quê. */
import React from "react";
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";

const h = vi.hoisted(() => ({ avisar: vi.fn() }));
vi.mock("@/lib/maikeNotify", async (orig) => ({ .../** @type {any} */ (await orig()), notifyWarning: h.avisar }));

import { MgDatePicker } from "@/components/cadastro/base1/MgDatePicker";

const montar = (props = {}) => {
  const onChange = vi.fn();
  render(<MgDatePicker value="2026-12-10" onChange={onChange} aria-label="Data" {...props} />);
  return { onChange, campo: screen.getByLabelText("Data") };
};
beforeEach(() => h.avisar.mockClear());
afterEach(cleanup);

describe("campo de data", () => {
  it("seta com o calendário fechado não mexe na data; aberto, anda uma semana", () => {
    const { onChange, campo } = montar();
    fireEvent.keyDown(campo, { key: "ArrowDown" });
    fireEvent.keyDown(campo, { key: "ArrowUp" });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.click(campo);
    fireEvent.keyDown(campo, { key: "ArrowDown" });
    expect(onChange).toHaveBeenCalledWith("2026-12-17");
  });

  it.each([
    [{ max: "2026-12-23" }, "Use uma data até 23/12/2026."],
    [{ min: "2027-01-01" }, "Use uma data a partir de 01/01/2027."],
    [{ min: "2026-12-01", max: "2026-12-23" }, "Use uma data de 01/12/2026 a 23/12/2026."],
  ])("data digitada fora do limite %o volta e diz o que vale", (limites, texto) => {
    const { onChange, campo } = montar(limites);
    fireEvent.change(campo, { target: { value: "24122026" } });
    fireEvent.blur(campo);
    expect(onChange).not.toHaveBeenCalled();
    expect(/** @type {HTMLInputElement} */ (campo).value).toBe("10/12/2026");
    expect(h.avisar).toHaveBeenCalledTimes(1);
    expect(h.avisar.mock.calls[0][1]).toBe(texto);
  });
});
