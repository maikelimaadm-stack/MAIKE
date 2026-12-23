/** A permissão das tarefas pode ser dada na tela Permissões, com as ações que o servidor confere e nada ligado sozinho (E-03). */
import React from "react";
import { it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, within } from "@testing-library/react";
import FormularioUsuario from "@/components/usuarios/FormularioUsuario";
import { DEFAULT_MENU, flattenMenuPages, getPermissionModules } from "@/lib/menuConfig";
import { canAccessPage } from "@/lib/permissions";
import { TELA_DAS_TAREFAS, acessoATarefas } from "@/lib/tarefas/permissoesDaTarefa";

const VAQUEIRO = { user_email: "vaqueiro", user_nome: "VAQUEIRO", modulos_permitidos: ["mapa"], permissoes_telas: [], mobile_menu_ids: [], is_admin: false };
beforeEach(() => vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} }));
afterEach(cleanup);

it("a linha é a da tela que o mapa e o servidor conferem, e não vira item de menu", () => {
  const modulo = getPermissionModules().find((m) => m.id === TELA_DAS_TAREFAS.modulo);
  expect(modulo?.pages.map((p) => p.id)).toEqual([TELA_DAS_TAREFAS.tela]);
  expect(flattenMenuPages(DEFAULT_MENU).map((p) => p.id)).not.toContain(TELA_DAS_TAREFAS.tela);
});

it("liberar ver e criar dá só isso; nada vem ligado ao liberar o módulo", () => {
  const salvar = vi.fn();
  const { container } = render(<FormularioUsuario initialData={VAQUEIRO} usuarios={[{ email: "vaqueiro", nome: "VAQUEIRO" }]} onSubmit={salvar} onCancel={() => {}} />);
  const enviar = () => { fireEvent.submit(container.querySelector("form")); return salvar.mock.calls.at(-1)[0]; };

  fireEvent.click(screen.getByRole("checkbox", { name: /^Tarefas/ }));
  const soModulo = enviar();
  expect(soModulo.modulos_permitidos).toContain("gestao-tarefas");
  expect(canAccessPage(soModulo, "gt-lancamentos", "gestao-tarefas")).toBe(false);

  const secao = within(screen.getByRole("region", { name: "Tarefas" }));
  expect(secao.getAllByRole("checkbox")).toHaveLength(4); // ver, novo, editar e excluir
  fireEvent.click(secao.getByRole("checkbox", { name: /Gestão de tarefas/ }));
  fireEvent.click(secao.getByRole("checkbox", { name: /novo/i }));
  const permissao = enviar();
  expect(canAccessPage(permissao, "gt-lancamentos", "gestao-tarefas")).toBe(true);
  expect(acessoATarefas({ id: "u1" }, permissao)).toMatchObject({ podeCriar: true, gerencia: false, podeExcluir: false });
});
