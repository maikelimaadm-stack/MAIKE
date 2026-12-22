/** D-PROD-771 — a ação Vínculos: os textos, a janela, o botão das telas Base1 e o registro aberto pelo toque. */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import fs from "node:fs";

const { getVinculos } = vi.hoisted(() => ({ getVinculos: vi.fn() }));
vi.mock("@/apis/vinculos", () => ({ getVinculos }));

import JanelaVinculos from "@/components/vinculos/JanelaVinculos";
import CadastroBase1Screen from "@/components/cadastro/base1/CadastroBase1Screen";
import { useCadastroBase1FullListController } from "@/hooks/useCadastroBase1FullListController";
import { destinoDoVinculo, linhaDoVinculo, nomeDoGrupo, nomeNoTitulo, resumoDosVinculos } from "@/lib/vinculos/textosDosVinculos";
import { abrirVinculos, ouvirVinculos, pedirRegistro, registroPedido } from "@/lib/vinculos/vinculosBus";
import { vinculosDoMovimento, vinculosDoPonto } from "@/lib/vinculos/vinculosDaLinha";

const EMP = "emp-1";
const base = { entidade: "Produto", id: "p1", nome: "GLIFOSATO", pode_excluir: false, so_inativa: false, total: 12, total_que_prende: 12, motivos: [], grupos: [] };
const movimento = (n, mais = {}) => ({ id: `m${n}`, tipo_registro: "MovimentacaoEstoque", empresa_id: EMP, titulo: "GLIFOSATO", numero: String(n), data: "2026-11-18", detalhe: "Aplicação no pasto", quantidade: "40", unidade: "L", local: "Depósito sede", tipo: "Saída", situacao: "Ativa", excluido: false, ...mais });
const compra = { id: "f1", tipo_registro: "OperacaoFinanceira", empresa_id: EMP, titulo: "Agropecuária Boa Vista", numero: "101", data: "2026-11-08", valor: "1250.00", moeda: "BRL", situacao: "CONFIRMADO", tipo: "PAGAR", tipo_detalhado: "COM_PRODUTOS" };
const plano = { id: "a1", tipo_registro: "ProcessoArea", empresa_id: EMP, titulo: "Dessecação", detalhe: "Pasto sede", data: "2027-01-20", situacao: "ABERTO" };
const grupo = (chave, itens, total, mais = {}) => ({ chave, rotulo: chave, tipo_registro: itens[0]?.tipo_registro ?? "", total, prende: true, detalhes: true, itens, proximo_cursor: null, ...mais });
const RESPOSTA = { ...base, grupos: [grupo("movimentacoes_estoque", [1, 2, 3, 4, 5].map((n) => movimento(n)), 8, { proximo_cursor: "c1" }), grupo("lancamentos_financeiros", [compra], 3, { detalhes: true }), grupo("planejamentos", [plano], 1)] };

const comCliente = (filho) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{filho}</QueryClientProvider>);

beforeEach(() => {
  window.localStorage.clear();
  getVinculos.mockReset();
});
afterEach(cleanup);

describe("textos dos vínculos", () => {
  it("escreve a frase aprovada, no gênero e no número do registro", () => {
    expect(resumoDosVinculos(base)).toEqual({ frase: "12 registros usam este produto, por isso ele não pode ser excluído.", apoio: "Se não usa mais, deixe o produto inativo. O histórico continua." });
    expect(resumoDosVinculos({ ...base, entidade: "Marca", total: 1, total_que_prende: 1 })).toEqual({ frase: "1 registro usa esta marca, por isso ela não pode ser excluída.", apoio: "Se não usa mais, deixe a marca inativa. O histórico continua." });
    expect(resumoDosVinculos({ ...base, entidade: "Cultura" }).frase).toBe("12 registros usam esta cultura, por isso ela não pode ser excluída.");
  });

  it("sem inativo na tela, não sugere inativar; só inativa e livre dizem isso", () => {
    expect(resumoDosVinculos({ ...base, entidade: "Empresa" }).apoio).toBe("");
    expect(resumoDosVinculos({ ...base, entidade: "Setor", so_inativa: true })).toEqual({ frase: "12 registros usam este setor.", apoio: "Este cadastro não é excluído, só inativado." });
    expect(resumoDosVinculos({ ...base, pode_excluir: true, total: 0, total_que_prende: 0 })).toEqual({ frase: "Nada impede a exclusão deste produto.", apoio: "" });
  });

  it("no lançamento, a razão é a frase do servidor", () => {
    const r = resumoDosVinculos({ ...base, entidade: "EntradaEstoque", motivos: [{ codigo: "X", mensagem: "o produto já saiu do estoque" }] });
    expect(r).toEqual({ frase: "Este lançamento não pode ser excluído agora.", apoio: "O produto já saiu do estoque." });
    expect(nomeNoTitulo("EntradaEstoque", "15")).toBe("Entrada nº 15");
    expect(nomeNoTitulo("Produto", "GLIFOSATO")).toBe("GLIFOSATO");
  });

  it("monta as quatro partes de cada linha como na imagem", () => {
    expect(linhaDoVinculo(movimento(15), "Produto")).toEqual({ titulo: "Saída nº 15", apoio: "18/11/2026 · Aplicação no pasto", valor: "40,00 L", lado: "Depósito sede" });
    expect(linhaDoVinculo(movimento(15), "LocalEstoque").apoio).toBe("18/11/2026 · GLIFOSATO · Aplicação no pasto");
    expect(linhaDoVinculo(compra)).toEqual({ titulo: "Compra nº 101", apoio: "08/11/2026 · Agropecuária Boa Vista", valor: "1.250,00", lado: "Confirmado" });
    expect(linhaDoVinculo({ ...compra, tipo_detalhado: "SEM_PRODUTOS" }).titulo).toBe("Conta a pagar nº 101");
    expect(linhaDoVinculo(plano)).toEqual({ titulo: "Dessecação · Pasto sede", apoio: "Previsto para 20/01/2027", valor: "", lado: "Aberto" });
    expect(linhaDoVinculo({ ...compra, excluido: true }).lado).toBe("Excluído");
  });

  it("todo grupo que o servidor devolve tem nome traduzido aqui", () => {
    const pasta = "backend/src/modules/vinculos";
    const chaves = new Set(fs.readdirSync(pasta).flatMap((f) => [...fs.readFileSync(`${pasta}/${f}`, "utf8").matchAll(/chave: '([a-z_]+)'/g)].map((m) => m[1])));
    expect(chaves.size).toBeGreaterThan(30);
    for (const chave of chaves) expect(nomeDoGrupo({ chave, rotulo: "SEM NOME" }), chave).not.toBe("SEM NOME");
  });

  it("só leva ao registro da fazenda aberta e com tela própria", () => {
    expect(destinoDoVinculo(compra, EMP)).toMatchObject({ tela: "LancamentosFinanceiros", tipo: "OperacaoFinanceira", id: "f1", busca: "101" });
    expect(destinoDoVinculo(compra, "outra")).toBeNull();
    expect(destinoDoVinculo({ id: "x", tipo_registro: "MedicaoForragem" }, EMP)).toBeNull();
    expect(destinoDoVinculo({ id: "x", tipo_registro: "ApontamentoAtividade", planejamento_id: "a1" }, EMP)).toMatchObject({ tela: "ProcessosArea", id: "a1" });
    expect(destinoDoVinculo({ id: "x", tipo_registro: "Bebedouro", titulo: "Bebedouro 1" }, EMP)).toMatchObject({ tela: "MapaCadastro", aba: "pontos" });
  });

  it("a linha do ponto e a do movimento dizem de quem são os vínculos", () => {
    expect(vinculosDoPonto({ id: "pt", nome: "Cocho 1", detalhe_suplementacao: { id: "s1" } })).toEqual({ entidade: "PontoSuplementacao", id: "s1", nome: "Cocho 1" });
    expect(vinculosDoPonto({ id: "pt", detalhe_bebedouro: { id: "b1", nome: "Água" } })).toEqual({ entidade: "Bebedouro", id: "b1", nome: "Água" });
    expect(vinculosDoPonto({ id: "pt" })).toBeNull();
    expect(vinculosDoMovimento({ id: "x", tipo_documento: "suplementacao" })).toBeNull();
  });
});

describe("janela Vínculos", () => {
  it("mostra a frase, os grupos e leva ao registro tocado", async () => {
    getVinculos.mockResolvedValue(RESPOSTA);
    const onAbrir = vi.fn();
    comCliente(<JanelaVinculos alvo={{ entidade: "Produto", id: "p1" }} empresaId={EMP} onFechar={() => {}} onAbrir={onAbrir} />);
    expect(await screen.findByText("12 registros usam este produto, por isso ele não pode ser excluído.")).toBeTruthy();
    expect(screen.getByText("Vínculos — GLIFOSATO")).toBeTruthy();
    expect(within(screen.getByTestId("vinculos-grupo-movimentacoes_estoque")).getByText("8")).toBeTruthy();
    fireEvent.click(screen.getByTestId("vinculo-f1"));
    expect(onAbrir).toHaveBeenCalledWith(expect.objectContaining({ tela: "LancamentosFinanceiros", id: "f1" }));
  });

  it("'Mostrar mais' traz o resto do grupo", async () => {
    getVinculos.mockResolvedValueOnce(RESPOSTA).mockResolvedValueOnce({ ...base, grupos: [grupo("movimentacoes_estoque", [6, 7, 8].map((n) => movimento(n)), 8)] });
    comCliente(<JanelaVinculos alvo={{ entidade: "Produto", id: "p1" }} empresaId={EMP} onFechar={() => {}} onAbrir={() => {}} />);
    fireEvent.click(await screen.findByText("Mostrar mais 3"));
    expect(await screen.findByText("Saída nº 8")).toBeTruthy();
    expect(getVinculos).toHaveBeenLastCalledWith("Produto", "p1", { grupo: "movimentacoes_estoque", cursor: "c1" });
    expect(screen.queryByTestId("vinculos-mais-movimentacoes_estoque")).toBeNull();
  });

  it("sem acesso ao módulo mostra só a quantidade; outra fazenda não abre e diz o nome", async () => {
    getVinculos.mockResolvedValue({ ...base, grupos: [grupo("lancamentos_financeiros", [], 3, { detalhes: false }), grupo("planejamentos", [{ ...plano, empresa_id: "emp-2" }], 1)] });
    comCliente(<JanelaVinculos alvo={{ entidade: "Produto", id: "p1" }} empresaId={EMP} nomeDaEmpresa={() => "Fazenda Norte"} onFechar={() => {}} onAbrir={() => {}} />);
    expect(await screen.findByText(/Você não tem acesso a estes registros/)).toBeTruthy();
    expect(screen.getByTestId("vinculo-a1").tagName).toBe("DIV");
    expect(screen.getByText("Previsto para 20/01/2027 · Fazenda Norte")).toBeTruthy();
  });

  it("falha na leitura diz e deixa tentar de novo", async () => {
    getVinculos.mockRejectedValueOnce(new Error("x")).mockRejectedValueOnce(new Error("x")).mockResolvedValue(RESPOSTA);
    comCliente(<JanelaVinculos alvo={{ entidade: "Produto", id: "p1" }} empresaId={EMP} onFechar={() => {}} onAbrir={() => {}} />);
    fireEvent.click(await screen.findByText("Tentar novamente", {}, { timeout: 5000 }));
    expect(await screen.findByText(/12 registros usam/)).toBeTruthy();
  });
});

const LINHAS = [{ id: "a", nome: "Alfa" }, { id: "b", nome: "Beta" }];
function Tela({ linhas = LINHAS, vinculos = "Marca" }) {
  const c = useCadastroBase1FullListController({
    storageKey: "teste_vinculos",
    columnIds: ["nome"],
    listEnabled: true,
    queryKey: ["teste-vinculos"],
    fetchAll: async () => linhas,
    duplicateLabelField: "nome",
    exportFileName: "x.csv",
    exportColumns: [],
    getExportFieldValue: () => "",
    getRecordTitle: (i) => i?.nome ?? "Novo",
    getRecordCode: () => undefined,
    getSearchHaystack: (i) => i.nome,
    mapSearchSuggestion: (i) => ({ id: i.id, label: i.nome }),
    matchRowId: (i, id) => i.id === id,
    getRowId: (i) => i.id,
    findRowById: (rows, id) => rows.find((r) => r.id === id),
    onSubmitRecord: () => {},
    onRequestDeleteMutation: () => {},
  });
  return (
    <CadastroBase1Screen
      vinculos={vinculos}
      workspaceTitle="Marcas"
      searchPlaceholder="Buscar"
      columnsForCardsToolbar={[]}
      controller={{ ...c, saving: false }}
      recordForm={<div data-testid="registro">{c.editingItem?.nome}</div>}
      deleteDialog={{ title: "", descriptionOne: "", descriptionMany: () => "" }}
      listSlot={c.visibleRows.map((l) => <button key={l.id} type="button" onClick={() => c.chrome.onSelectionChange(c.chrome.selectedIds.includes(l.id) ? [] : [...c.chrome.selectedIds, l.id])}>{l.nome}</button>)}
    />
  );
}

describe("a ação nas telas Base1", () => {
  it("com um marcado, o botão abre a janela daquele registro; com dois, não age", async () => {
    const pedidos = vi.fn();
    const parar = ouvirVinculos(pedidos);
    comCliente(<Tela />);
    fireEvent.click(await screen.findByText("Beta"));
    fireEvent.click(screen.getByTestId("b1-vinculos"));
    expect(pedidos).toHaveBeenCalledWith({ entidade: "Marca", id: "b", nome: null });
    fireEvent.click(screen.getByText("Alfa"));
    expect(screen.getByTestId("b1-vinculos").disabled).toBe(true);
    parar();
  });

  it("sem o tipo do registro, a tela não tem a ação; a linha sem alvo também não", async () => {
    comCliente(<Tela vinculos={null} />);
    fireEvent.click(await screen.findByText("Beta"));
    expect(screen.queryByTestId("b1-vinculos")).toBeNull();
    cleanup();
    comCliente(<Tela vinculos={() => null} />);
    fireEvent.click(await screen.findByText("Beta"));
    expect(screen.queryByTestId("b1-vinculos")).toBeNull();
  });

  it("o registro tocado na janela abre na tela dele, uma vez só", async () => {
    act(() => pedirRegistro({ tipo: "Marca", id: "b", busca: "Beta" }));
    comCliente(<Tela />);
    await waitFor(() => expect(screen.getByTestId("registro").textContent).toBe("Beta"));
    expect(registroPedido(["Marca"])).toBeNull();
  });

  it("registro que não está na lista: a tela fica na lista e o pedido acaba", async () => {
    act(() => pedirRegistro({ tipo: "Marca", id: "zzz", busca: "Sumiu" }));
    comCliente(<Tela />);
    await waitFor(() => expect(registroPedido(["Marca"])).toBeNull());
    expect(screen.queryByTestId("registro")).toBeNull();
  });

  it("pedido sem entidade ou sem id não abre nada", () => {
    const pedidos = vi.fn();
    const parar = ouvirVinculos(pedidos);
    abrirVinculos({ entidade: "Marca", id: "" });
    expect(pedidos).not.toHaveBeenCalled();
    parar();
  });
});

describe("todas as telas com exclusão têm a ação", () => {
  const TELAS = {
    "src/pages/Produtos.jsx": "Produto", "src/pages/Categorias.jsx": "Categoria", "src/pages/Marcas.jsx": "Marca", "src/pages/UnidadesMedida.jsx": "UnidadeMedida", "src/pages/LocaisEstoque.jsx": "LocalEstoque",
    "src/pages/GruposAtividades.jsx": "GrupoAtividade", "src/pages/TiposTarefa.jsx": "TipoTarefa", "src/pages/TiposAtividade.jsx": "TipoAtividade", "src/pages/ModelosProcesso.jsx": "ModeloProcesso", "src/pages/ProcessosArea.jsx": "ProcessoArea",
    "src/pages/CategoriasManejo.jsx": "CategoriaManejo", "src/pages/Culturas.jsx": "Cultura", "src/pages/CurvasGanho.jsx": "CadCurvaGanho", "src/pages/Formulacoes.jsx": "Formulacao", "src/pages/Parceiros.jsx": "Fornecedor",
    "src/pages/CadastroSetores.jsx": "Setor", "src/pages/Empresa.jsx": "Empresa", "src/pages/CadastroLotes.jsx": "Lote", "src/pages/MapaCadastro.jsx": "AreaPastagem",
    "src/components/patrimonio/BensPatrimoniaisTela.jsx": "BemPatrimonial", "src/components/gestao/NaturezasFinanceirasTela.jsx": "NaturezaFinanceira", "src/components/financeiroGestao/LancamentosFinanceirosTela.jsx": "OperacaoFinanceira",
  };
  it.each(Object.entries(TELAS))("%s", (arquivo, entidade) => {
    expect(fs.readFileSync(arquivo, "utf8")).toContain(`vinculos="${entidade}"`);
  });
});
