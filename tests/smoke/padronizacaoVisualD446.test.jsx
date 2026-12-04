/**
 * D-PROD-446 — padronização visual Base1 (PR 539), o que a organização acrescentou:
 *
 *  V1. O campo de data do Base1 mostra dd/mm/aaaa. Data completa digitada vale na hora (sem sair do campo);
 *      AAAA-MM-DD colado vira a data; data incompleta só vale ao sair, e inválida volta ao valor anterior.
 *  V2. `min`/`max` (AAAA-MM-DD) continuam valendo: dia fora do intervalo não é aceito (o `CampoDia` dos lançamentos
 *      e do estoque passa os limites como antes do campo novo).
 *  V3. Leitura da digitação (`lerDigitacaoDaData`) e intervalo (`dentroDoIntervalo`) como funções puras.
 */
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { B1DatePicker, dentroDoIntervalo, lerDigitacaoDaData } from "@/components/cadastro/base1/MgDatePicker";
import { CampoDia } from "@/components/financeiroGestao/CamposLancamento";

afterEach(() => cleanup());

const campo = () => /** @type {HTMLInputElement} */ (screen.getByTestId("dia"));

describe("V1 — digitar e colar a data", () => {
  it("data completa digitada vale na hora e aparece como dd/mm/aaaa", () => {
    const onChange = vi.fn();
    render(<B1DatePicker value="" onChange={onChange} data-testid="dia" />);
    fireEvent.change(campo(), { target: { value: "14062027" } });
    expect(onChange).toHaveBeenCalledWith("2027-06-14");
    expect(campo().value).toBe("14/06/2027");
  });

  it("AAAA-MM-DD colado vira a data", () => {
    const onChange = vi.fn();
    render(<B1DatePicker value="" onChange={onChange} data-testid="dia" />);
    fireEvent.change(campo(), { target: { value: "2026-11-10" } });
    expect(onChange).toHaveBeenCalledWith("2026-11-10");
    expect(campo().value).toBe("10/11/2026");
  });

  it("incompleta não vale enquanto digita; inválida volta ao valor anterior ao sair", () => {
    const onChange = vi.fn();
    render(<B1DatePicker value="2026-01-05" onChange={onChange} data-testid="dia" />);
    expect(campo().value).toBe("05/01/2026");
    fireEvent.change(campo(), { target: { value: "3102" } });
    expect(onChange).not.toHaveBeenCalled();
    expect(campo().value).toBe("31/02");
    fireEvent.blur(campo());
    expect(onChange).not.toHaveBeenCalled();
    expect(campo().value).toBe("05/01/2026");
  });

  it("apagar tudo e sair limpa a data", () => {
    const onChange = vi.fn();
    render(<B1DatePicker value="2026-01-05" onChange={onChange} data-testid="dia" />);
    fireEvent.change(campo(), { target: { value: "" } });
    fireEvent.blur(campo());
    expect(onChange).toHaveBeenCalledWith("");
  });
});

describe("V2 — limites de data", () => {
  it("o CampoDia passa o max: dia depois do limite não é aceito", () => {
    const onChange = vi.fn();
    render(<CampoDia label="Data de entrada" value="2027-06-10" onChange={onChange} max="2027-06-15" testId="dia" />);
    expect(campo().getAttribute("data-max")).toBe("2027-06-15");
    fireEvent.change(campo(), { target: { value: "16062027" } });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.blur(campo());
    expect(campo().value).toBe("10/06/2027");
    fireEvent.change(campo(), { target: { value: "15062027" } });
    expect(onChange).toHaveBeenCalledWith("2027-06-15");
  });

  it("o CampoDia passa o min: dia antes do limite não é aceito", () => {
    const onChange = vi.fn();
    render(<CampoDia label="1º vencimento" value="" onChange={onChange} min="2027-06-15" testId="dia" />);
    fireEvent.change(campo(), { target: { value: "14062027" } });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.change(campo(), { target: { value: "15062027" } });
    expect(onChange).toHaveBeenCalledWith("2027-06-15");
  });
});

describe("V3 — funções puras", () => {
  it("lerDigitacaoDaData", () => {
    expect(lerDigitacaoDaData("1406")).toEqual({ texto: "14/06", iso: "" });
    expect(lerDigitacaoDaData("14/06/2027")).toEqual({ texto: "14/06/2027", iso: "2027-06-14" });
    expect(lerDigitacaoDaData("31022027")).toEqual({ texto: "31/02/2027", iso: "" });
    expect(lerDigitacaoDaData("2027-06-14")).toEqual({ texto: "14/06/2027", iso: "2027-06-14" });
    expect(lerDigitacaoDaData("2027-06-14T10:00:00Z")).toEqual({ texto: "14/06/2027", iso: "2027-06-14" });
  });

  it("dentroDoIntervalo", () => {
    expect(dentroDoIntervalo("2027-06-14", undefined, undefined)).toBe(true);
    expect(dentroDoIntervalo("2027-06-14", "2027-06-14", "2027-06-14")).toBe(true);
    expect(dentroDoIntervalo("2027-06-13", "2027-06-14", undefined)).toBe(false);
    expect(dentroDoIntervalo("2027-06-15", undefined, "2027-06-14")).toBe(false);
    expect(dentroDoIntervalo("", undefined, undefined)).toBe(false);
  });
});
