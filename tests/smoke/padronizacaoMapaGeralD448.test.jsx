/**
 * D-PROD-448 — o proprietário: "ajustar a padronização agora de campos, botões etc. para o meu Mapa Geral".
 *
 *  M1. Nenhum formulário aberto pelo Mapa Geral (lotes, mapa, suplementação, bebedouros, pastagem) usa mais o
 *      campo de data do navegador: todos usam o calendário Base1 (dd/mm/aaaa, mesmo do restante do sistema).
 *  M2. O card de data dos lançamentos de lote (`CardData`) mostra dd/mm/aaaa, aceita a data digitada na hora
 *      e não tem mais o ícone solto por cima (o calendário traz o próprio botão).
 *  M3. As setas ↑ ↓ do calendário respeitam o limite (`max`) — "data não pode ser futura" continua valendo.
 *  M4. No quadro do calendário, os dias fora do limite e o "Hoje" fora do limite ficam apagados (não se tocam).
 */
import React from "react";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { CardData } from "@/components/lotes/LancLotePadrao";
import { B1DatePicker } from "@/components/cadastro/base1/MgDatePicker";
import { B1CalendarioDoSistema } from "@/components/cadastro/base1/B1CalendarioDoSistema";

afterEach(() => cleanup());

const RAIZ = path.resolve(__dirname, "../..");
const PASTAS_DO_MAPA = ["src/components/lotes", "src/components/mapa", "src/components/suplementacao", "src/components/bebedouros", "src/components/pastagem"];

/** @param {string} dir @returns {string[]} */
const arquivos = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return arquivos(p);
    return /\.jsx?$/.test(e.name) ? [p] : [];
  });

describe("M1 — formulários do Mapa Geral sem o campo de data do navegador", () => {
  it('nenhum <Input type="date"> nas pastas do mapa', () => {
    const comDataNativa = PASTAS_DO_MAPA.flatMap((d) => arquivos(path.join(RAIZ, d)))
      .filter((f) => /<(Input|input)\b[^>]*type="date"/.test(fs.readFileSync(f, "utf8")))
      .map((f) => path.relative(RAIZ, f));
    expect(comDataNativa).toEqual([]);
  });
});

describe("M2 — card de data dos lançamentos de lote", () => {
  it("mostra dd/mm/aaaa e a data digitada vale na hora", () => {
    const onChange = vi.fn();
    const { container } = render(<CardData rotulo="Data" value="2027-06-10" onChange={onChange} />);
    const campo = /** @type {HTMLInputElement} */ (screen.getByLabelText(/^Data/));
    expect(campo.value).toBe("10/06/2027");
    expect(campo.required).toBe(true);
    fireEvent.change(campo, { target: { value: "12062027" } });
    expect(onChange).toHaveBeenCalledWith("2027-06-12");
    expect(container.querySelector(".mk-mv__data-ic")).toBeNull();
    expect(screen.getByRole("button", { name: "Abrir calendário" })).toBeTruthy();
  });
});

describe("M3 — setas do calendário respeitam o limite", () => {
  it("↓ (+7 dias) depois do max não muda a data; ↑ muda", () => {
    const onChange = vi.fn();
    render(<B1DatePicker value="2027-06-14" max="2027-06-15" onChange={onChange} data-testid="dia" />);
    const campo = screen.getByTestId("dia");
    fireEvent.click(campo); // a seta só anda com o calendário aberto
    fireEvent.keyDown(campo, { key: "ArrowDown" });
    expect(onChange).not.toHaveBeenCalled();
    fireEvent.keyDown(campo, { key: "ArrowUp" });
    expect(onChange).toHaveBeenCalledWith("2027-06-07");
  });
});

describe("M4 — quadro do calendário com limite", () => {
  it("dia depois do max fica apagado; o do limite se escolhe", () => {
    const escolher = vi.fn();
    render(<B1CalendarioDoSistema valor="2027-06-10" escolher={escolher} max="2027-06-15" />);
    const depois = /** @type {HTMLButtonElement} */ (screen.getByRole("button", { name: "16/06/2027" }));
    expect(depois.disabled).toBe(true);
    fireEvent.click(depois);
    expect(escolher).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "15/06/2027" }));
    expect(escolher).toHaveBeenCalledWith("2027-06-15");
  });

  it("dia antes do min fica apagado", () => {
    render(<B1CalendarioDoSistema valor="2027-06-10" escolher={vi.fn()} min="2027-06-05" />);
    expect(/** @type {HTMLButtonElement} */ (screen.getByRole("button", { name: "04/06/2027" })).disabled).toBe(true);
    expect(/** @type {HTMLButtonElement} */ (screen.getByRole("button", { name: "05/06/2027" })).disabled).toBe(false);
  });
});
