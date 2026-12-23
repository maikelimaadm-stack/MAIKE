/** Palavras que ficavam em português com o sistema em inglês ou espanhol. */
import React from "react";
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { aplicarIdioma } from "@/lib/i18n";
import { partesDoValor, reaisCurto, tarefasDeHoje } from "@/domain/inicio/resumoInicio";
import MobileModulesView from "@/components/navigation/MobileModulesView";

afterEach(async () => {
  cleanup();
  await aplicarIdioma("pt-BR");
});

const MENU = [{ id: "pecuaria", title: "Pecuária", submenu: [{ id: "a", title: "Lançamentos", url: "A" }, { id: "b", title: "Lotes", url: "B" }] }];
const modulos = () => render(
  <MemoryRouter>
    <MobileModulesView menuItems={MENU} moduloId={null} onModulo={() => {}} moduloAtualId={null} paginaAtualUrl={null} onAbrirTela={() => {}} />
  </MemoryRouter>,
);
const tarefas = [{ id: "1", titulo: "X", data_prevista: "2026-12-23" }, { id: "2", data_prevista: "2026-12-20" }];
const doDia = () => tarefasDeHoje(tarefas, null, "2026-12-23", (t) => t.id === "2").lista.map((l) => [l.titulo, l.quando]);

describe("palavras fixas no idioma da pessoa", () => {
  it("português: como sempre", () => {
    modulos();
    expect(screen.getByText("2 telas")).toBeTruthy();
    expect(doDia()).toEqual([["X", "hoje"], ["Tarefa", "atrasada"]]);
    expect([reaisCurto(37100), reaisCurto(1.2e6), reaisCurto(912)]).toEqual(["R$ 37,1 mil", "R$ 1,2 mi", "R$ 912"]);
  });

  it("inglês", async () => {
    await aplicarIdioma("en-US");
    modulos();
    expect(screen.getByText("2 screens")).toBeTruthy();
    expect(doDia()).toEqual([["X", "today"], ["Task", "overdue"]]);
    expect(partesDoValor(86400)).toEqual({ valor: "R$ 86,4", unidade: "K" });
  });
});
