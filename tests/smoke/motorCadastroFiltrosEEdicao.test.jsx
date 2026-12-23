/**
 * Motor Base1 dos cadastros, pela tela de Marcas: cancelar a edição, troca de empresa, filtros da grade (voltar do
 * registro, rodapé, exportar, imprimir, excluir em lote), lista maior que uma página e o envio em dobro.
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, cleanup, fireEvent, act, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import CadastroBase1Grade from "@/components/cadastro/base1/CadastroBase1Grade";
import { MemoriaDaGradeContext, naOrdemDaLista } from "@/components/cadastro/base1/ordemDaListaBase1";

const h = vi.hoisted(() => ({ emp: "emp-1", ouvintes: new Set(), csv: vi.fn(), marcas: [], salvar: vi.fn(), criar: vi.fn(), pagina: 100 }));
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ clienteId: "cli-1", user: { id: "u1" } }) }));
vi.mock("@/hooks/useEmpresaSelecionadaId", async () => {
  const R = await import("react");
  return { useEmpresaSelecionadaId: () => { const [, f] = R.useState(0); R.useEffect(() => { const g = () => f((n) => n + 1); h.ouvintes.add(g); return () => h.ouvintes.delete(g); }, []); return h.emp; } };
});
vi.mock("@/services/marcaService", () => ({
  listarMarcasPagina: async (emp, { cursor } = {}) => {
    const todas = h.marcas.filter((m) => m.empresa_id === emp);
    const ini = Number(cursor || 0);
    const mais = ini + h.pagina < todas.length;
    return { items: todas.slice(ini, ini + h.pagina), next_cursor: mais ? String(ini + h.pagina) : null, has_more: mais, total: todas.length, limit: h.pagina };
  },
  criarMarca: (...a) => h.criar(...a), atualizarMarca: (...a) => h.salvar(...a), excluirMarcas: vi.fn(async (ids) => ({ excluidas: ids, falhas: [] })),
}));
vi.mock("@/components/cadastro/base1/cadastroExportCsv", () => ({ exportCadastroCsv: (...a) => h.csv(...a) }));

const abrir = async () => {
  const { default: Marcas } = await import("@/pages/Marcas");
  const { MobileShellProvider } = await import("@/lib/mobileShellContext");
  const { MemoryRouter } = await import("react-router-dom");
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const u = render(<MemoryRouter><QueryClientProvider client={qc}><MobileShellProvider><Marcas /></MobileShellProvider></QueryClientProvider></MemoryRouter>);
  await screen.findAllByText("NELORE");
  return u;
};
beforeEach(() => {
  localStorage.clear(); vi.clearAllMocks(); h.emp = "emp-1"; h.pagina = 100;
  h.marcas = [
    { id: "a", empresa_id: "emp-1", numero_marca: 1, nome: "NELORE", descricao: "X", ativo: true },
    { id: "b", empresa_id: "emp-1", numero_marca: 2, nome: "ANGUS", descricao: "Y", ativo: true },
    { id: "c", empresa_id: "emp-1", numero_marca: 3, nome: "BRAHMAN", descricao: "Y", ativo: true },
    { id: "z", empresa_id: "emp-2", numero_marca: 1, nome: "OUTRA FAZENDA", descricao: "", ativo: true },
  ];
});
afterEach(cleanup);

const abrirRegistro = async (nome) => { const c = screen.getAllByText(nome)[0]; fireEvent.doubleClick(c); await screen.findByTestId("b1-form"); };
const campoNome = () => screen.getByTestId("b1-form").querySelectorAll("input")[0];

const COLUNAS = [{ id: "nome", label: "Nome" }];
const valorDe = (item, col) => String(item[col] ?? "");

describe("motor dos cadastros", () => {
  it("cancelar a edição volta ao que está gravado", async () => {
    await abrir(); await abrirRegistro("NELORE");
    fireEvent.click(screen.getAllByRole("button", { name: "Editar" })[0]);
    fireEvent.change(campoNome(), { target: { value: "DIGITADO E DESCARTADO" } });
    fireEvent.click(screen.getAllByRole("button", { name: "Cancelar" })[0]);
    await waitFor(() => expect(campoNome().readOnly).toBe(true));
    expect(campoNome().value).toBe("NELORE");
  });
  it("trocar de empresa com o registro em edição não deixa o registro da outra fazenda na tela", async () => {
    await abrir(); await abrirRegistro("NELORE");
    fireEvent.click(screen.getAllByRole("button", { name: "Editar" })[0]);
    // O que o Layout faz (handleEmpresaChange): uma chamada de onBack = cancelForm e a troca da empresa.
    fireEvent.click(screen.getAllByRole("button", { name: "Cancelar" })[0]);
    act(() => { h.emp = "emp-2"; h.ouvintes.forEach((g) => g()); });
    await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
    expect(screen.queryByTestId("b1-form")).toBeNull();
  });

  const filtrarSoAtivos = async () => {
    fireEvent.click(await within(await screen.findByTestId("b1-filtros-rapidos")).findByRole("button", { name: /^Situação/ }));
    fireEvent.click(await screen.findByRole("option", { name: /^Ativ/ }));
    fireEvent.click(screen.getByRole("button", { name: "Aplicar" }));
    await waitFor(() => expect(screen.queryByText("NELORE")).toBeNull());
  };
  it("abrir um registro e voltar mantém o filtro da lista", async () => {
    h.marcas[0].ativo = false; await abrir(); await filtrarSoAtivos();
    await abrirRegistro("ANGUS");
    fireEvent.click(screen.getAllByRole("button", { name: /Tabela/ })[0]);
    await screen.findAllByText("ANGUS");
    expect(screen.queryByText("NELORE")).toBeNull();
  });
  it("o total do rodapé conta o que o filtro mostra", async () => {
    h.marcas[0].ativo = false; await abrir(); await filtrarSoAtivos();
    expect(document.querySelector(".b1-sum__total").textContent).toBe("2 de 3 marcas");
  });
  it("exportar com filtro leva só o que está na tela", async () => {
    h.marcas[0].ativo = false; await abrir(); await filtrarSoAtivos();
    fireEvent.click(screen.getAllByRole("button", { name: "Mais opções" })[0]);
    fireEvent.click(await screen.findByRole("menuitem", { name: /Exportar/ }));
    expect(h.csv.mock.calls[0][2].map((m) => m.nome).sort()).toEqual(["ANGUS", "BRAHMAN"]);
  });
  it("imprimir com filtro leva só o que está na tela", async () => {
    window.print = vi.fn();
    h.marcas[0].ativo = false; await abrir(); await filtrarSoAtivos();
    fireEvent.click(screen.getAllByRole("button", { name: "Mais opções" })[0]);
    fireEvent.click(await screen.findByRole("menuitem", { name: /Imprimir/ }));
    const folha = await screen.findByTestId("relatorio-cadastro-folha");
    expect(folha.textContent).toContain("Filtros aplicados na tela");
    expect(folha.textContent).not.toContain("NELORE");
  });
  it("excluir em lote não leva o marcado que o filtro escondeu", async () => {
    const svc = await import("@/services/marcaService");
    h.marcas[0].ativo = false; await abrir();
    const linha = (n) => screen.getAllByText(n)[0].closest("tr,[role=row]");
    fireEvent.click(within(linha("NELORE")).getAllByRole("checkbox")[0]);
    await filtrarSoAtivos();
    fireEvent.click(within(linha("ANGUS")).getAllByRole("checkbox")[0]);
    fireEvent.click(screen.getAllByRole("button", { name: /^Excluir/ })[0]);
    const caixa = await screen.findByRole("alertdialog");
    fireEvent.click(within(caixa).getByRole("button", { name: "Excluir" }));
    await waitFor(() => expect(svc.excluirMarcas).toHaveBeenCalled());
    expect(svc.excluirMarcas.mock.calls[0][0]).toEqual(["b"]);
  });

  it("um filtro que não pega nenhum registro não exporta a lista inteira", () => {
    const linhas = [{ id: "a" }, { id: "b" }, { id: "nova" }];
    const id = (l) => l.id;
    expect(naOrdemDaLista([], linhas, id, { filtrada: true })).toEqual([]);
    expect(naOrdemDaLista([], linhas, id)).toBe(linhas);
    expect(naOrdemDaLista([{ id: "b" }], linhas, id, { filtrada: true, idAberto: "nova" }).map(id)).toEqual(["b", "nova"]);
    expect(naOrdemDaLista([{ id: "b" }], linhas, id).map(id)).toEqual(["b", "a", "nova"]);
  });
  it("limpar os filtros vale uma vez: voltar de um registro depois disso mantém o filtro novo", () => {
    const memoria = { current: {} };
    const vista = vi.fn();
    const linhas = [{ id: "a", nome: "ALFA" }, { id: "b", nome: "BETA" }];
    const filtro = (valor) => ({ nome: { op: "", v1: "", v2: "", valores: new Set([valor]) } });
    const grade = (props) => (
      <MemoriaDaGradeContext.Provider value={memoria}>
        <CadastroBase1Grade rows={linhas} columns={COLUNAS} storageKey="g" droppableId="g" getFieldValue={valorDe} defaultSortKey="nome" referenceHeaders onDisplayChange={vista} {...props} />
      </MemoriaDaGradeContext.Provider>
    );
    const mostra = () => vista.mock.calls.at(-1)[0].rows.map((l) => l.id);
    const u = render(grade({ filtrosExternos: { chave: 1, filtros: filtro("ALFA") } }));
    expect(mostra()).toEqual(["a"]);
    u.rerender(grade({ resetFiltersKey: 1, filtrosExternos: { chave: 1, filtros: filtro("ALFA") } }));
    expect(mostra()).toEqual(["a", "b"]);
    u.rerender(grade({ resetFiltersKey: 1, filtrosExternos: { chave: 2, filtros: filtro("BETA") } }));
    expect(mostra()).toEqual(["b"]);
    u.unmount();
    render(grade({ resetFiltersKey: 1, filtrosExternos: { chave: 2, filtros: filtro("BETA") } }));
    expect(mostra()).toEqual(["b"]);
    cleanup();
    render(grade({ resetFiltersKey: 2 }));
    expect(mostra()).toEqual(["a", "b"]);
  });
  it("a tela que passa a abrir em outra ordem usa a nova, e não a guardada", () => {
    const memoria = { current: {} };
    const vista = vi.fn();
    const grade = (dir) => (
      <MemoriaDaGradeContext.Provider value={memoria}>
        <CadastroBase1Grade key={dir} rows={[{ id: "a", nome: "ALFA" }, { id: "b", nome: "BETA" }]} columns={COLUNAS} storageKey="g" droppableId="g" getFieldValue={valorDe} defaultSortKey="nome" defaultSortDir={dir} referenceHeaders onDisplayChange={vista} />
      </MemoriaDaGradeContext.Provider>
    );
    const mostra = () => vista.mock.calls.at(-1)[0].rows.map((l) => l.id);
    const u = render(grade("asc"));
    expect(mostra()).toEqual(["a", "b"]);
    u.rerender(grade("desc"));
    expect(mostra()).toEqual(["b", "a"]);
  });
  it("lista maior que uma página: filtrar traz o resto e acha o registro que ainda não tinha chegado", async () => {
    h.pagina = 3;
    h.marcas = [
      { id: "a", empresa_id: "emp-1", numero_marca: 1, nome: "NELORE", ativo: true },
      ...[2, 3, 4, 5, 6, 7].map((n) => ({ id: `m${n}`, empresa_id: "emp-1", numero_marca: n, nome: `MARCA ${n}`, ativo: true })),
      { id: "z", empresa_id: "emp-1", numero_marca: 8, nome: "SÓ NO FIM", ativo: false },
    ];
    await abrir();
    fireEvent.click(await within(await screen.findByTestId("b1-filtros-rapidos")).findByRole("button", { name: /^Situação/ }));
    fireEvent.click(await screen.findByRole("option", { name: /^Ativ/ }));
    fireEvent.click(screen.getByRole("button", { name: "Aplicar" }));
    await waitFor(() => expect(document.querySelector(".b1-sum__total").textContent).toBe("7 de 8 marcas"));
  });
  it("enviar o formulário de novo com a gravação a caminho não cria outra marca", async () => {
    h.criar.mockImplementation(() => new Promise(() => {}));
    await abrir();
    fireEvent.click(screen.getAllByRole("button", { name: "Novo" })[0]);
    const form = await screen.findByTestId("b1-form");
    fireEvent.change(campoNome(), { target: { value: "GIR" } });
    const alvo = form.matches("form") ? form : form.querySelector("form");
    await act(async () => { fireEvent.submit(alvo); });
    expect(h.criar).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getAllByRole("button", { name: "Salvando…" })[0].disabled).toBe(true));
    let seguiu = true;
    await act(async () => { seguiu = fireEvent.submit(alvo); });
    expect(h.criar).toHaveBeenCalledTimes(1);
    expect(seguiu).toBe(false);
  });
});
