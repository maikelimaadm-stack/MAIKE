// @vitest-environment jsdom
/**
 * D-PROD-469 — o seletor de data do iPhone dentro de uma janela de verdade do app (a janela modal dos lançamentos,
 * que prende o foco): o foco fica no campo de data do sistema, e a data escolhida volta para o `MgDatePicker`.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import { useState } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";

vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => true, getPlatform: () => "ios" },
}));

const { ligarDataNativaIos } = await import("@/lib/nativo/dataNativaIos");
const { MgDatePicker } = await import("@/components/cadastro/base1/MgDatePicker");

function toque(el, tipo) {
  const e = new Event(tipo, { bubbles: true, cancelable: true });
  const pontos = [{ clientX: 50, clientY: 20 }];
  Object.defineProperty(e, "changedTouches", { value: pontos });
  Object.defineProperty(e, "touches", { value: tipo === "touchend" ? [] : pontos });
  el.dispatchEvent(e);
}

function Janela({ aoMudar }) {
  const [data, setData] = useState("2026-03-05");
  return (
    <DialogPrimitive.Root open>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content aria-describedby={undefined}>
          <DialogPrimitive.Title>Pesagem</DialogPrimitive.Title>
          <input aria-label="Peso" />
          <MgDatePicker
            value={data}
            onChange={(iso) => {
              setData(iso);
              aoMudar(iso);
            }}
          />
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

let desligar = () => {};
afterEach(() => {
  desligar();
  desligar = () => {};
  cleanup();
});

describe("Data do iPhone dentro da janela modal (D-PROD-469)", () => {
  it("o foco fica no campo de data do sistema e a data escolhida volta ao campo", async () => {
    const aoMudar = vi.fn();
    render(<Janela aoMudar={aoMudar} />);
    desligar = ligarDataNativaIos(document);
    const janela = document.querySelector('[role="dialog"]');
    const campo = janela.querySelector(".mg-dp-field");
    janela.querySelector('input[aria-label="Peso"]').focus();
    await act(async () => {
      toque(campo, "touchstart");
      toque(campo, "touchend");
      await new Promise((r) => setTimeout(r, 30));
    });
    const data = document.querySelector('input[type="date"]');
    expect(janela.contains(data)).toBe(true);
    expect(document.activeElement).toBe(data);
    await act(async () => {
      data.value = "2026-07-09";
      data.dispatchEvent(new Event("change"));
    });
    expect(aoMudar).toHaveBeenCalledWith("2026-07-09");
    expect(campo.value).toBe("09/07/2026");
  });
});
