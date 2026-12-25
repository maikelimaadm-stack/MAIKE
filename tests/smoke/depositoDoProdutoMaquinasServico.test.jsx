/**
 * D-PROD-531 nas telas da máquina do serviço (Insumos, Receita da calda/carga e Abastecimento): a lista de depósitos é a
 * do produto (só os com registro de estoque dele, mesmo com saldo zero), e o depósito só vem escolhido quando é o único
 * dos produtos — nunca o primeiro cadastrado, que pode não ter registro de nenhum. Sem rede. Dados sintéticos.
 */
import React from "react";
import { describe, expect, it, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

if (!window.matchMedia) {
  window.matchMedia = (query) => ({ matches: false, media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false });
}

const opcoes = vi.hoisted(() => vi.fn());
vi.mock("@/lib/AuthContext", () => ({ useAuth: () => ({ clienteId: "cli-1", user: { id: "u-1", nome: "Dono" } }) }));
vi.mock("@/services/abastecimentoService", async (importOriginal) => ({ .../** @type {any} */ (await importOriginal()), opcoesDoLancamento: opcoes }));

const { TelaReceita, TelaInsumos, TelaAbastecimento } = await import("@/components/lancar-atividade/maquinas-servico");

const OP = {
  maquinas: [{ id: "m1", rotulo: "TRATOR 1", detalhe: "Horímetro" }],
  implementos: [{ id: "", rotulo: "NENHUM", detalhe: "Só a máquina" }, { id: "i1", rotulo: "PULVERIZADOR", detalhe: "Implemento" }],
  pessoas: [{ id: "usuario:u1", rotulo: "ANA LIMA" }],
};
const ITEM = { id: "ms1", servico_id: "s1", bem_id: "m1", implemento_bem_id: "i1", operador_id: "usuario:u1", operador_nome: "ANA LIMA" };
const HOJE = "2026-12-10";
const DEPOSITOS = [{ id: "d1", nome: "Sede" }, { id: "d2", nome: "Retiro" }, { id: "d3", nome: "Galpão" }];

const comCliente = (/** @type {React.ReactElement} */ ui) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
};

const escolher = async (/** @type {string} */ testId, /** @type {string} */ rotulo) => {
  fireEvent.click(screen.getByTestId(testId));
  const lista = await screen.findByTestId(`${testId}-lista`);
  const linha = within(lista).getByText(new RegExp(rotulo, "i")).closest("button");
  if (!linha) throw new Error(`sem a linha ${rotulo}`);
  fireEvent.click(linha);
};

afterEach(() => cleanup());

describe("depósito do produto — máquinas do serviço (D-PROD-531)", () => {
  it("Insumos sem receita anterior: a Nova receita não vem com o primeiro depósito cadastrado", () => {
    comCliente(
      <TelaInsumos
        item={ITEM}
        servicoId="s1"
        nomeDoServico={() => "ROÇADA"}
        registros={[]}
        escala={[ITEM]}
        op={OP}
        implementosCadastro={[{ id: "i1", nome: "Pulverizador", capacidade_tanque_l: "2000" }]}
        produtos={[{ id: "p1", nome: "Herbicida", unidade_estoque: "L", locais_estoque_ids: ["d2", "d3"] }]}
        depositos={DEPOSITOS}
        hoje={HOJE}
        sub=""
        enviando={false}
        erro={null}
        onGravar={vi.fn()}
        onVoltar={() => {}}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Nova receita" }));
    expect(screen.getByTestId("atividade-tela-receita")).toBeTruthy();
    expect(screen.getByTestId("receita-deposito").textContent).not.toMatch(/sede/i);
  });

  it("Receita: com um depósito só para os produtos, ele já vem escolhido e grava", async () => {
    const produtos = [
      { id: "p1", nome: "Herbicida", unidade_estoque: "L", locais_estoque_ids: ["d1", "d2"] },
      { id: "p2", nome: "Adjuvante", unidade_estoque: "L", locais_estoque_ids: ["d2"] },
    ];
    const onGravar = vi.fn();
    comCliente(
      <TelaReceita termo="carga" ultima={null} produtos={produtos} depositos={DEPOSITOS} deposito0="" capacidade={null} hoje={HOJE} sub="" enviando={false} erro={null} onVoltar={() => {}} onGravar={onGravar} />,
    );
    await escolher("receita-produto", "adjuvante");
    expect(screen.getByTestId("receita-deposito").textContent).toMatch(/retiro/i);
    fireEvent.change(screen.getByTestId("receita-quantidade"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Lançar a carga" }));
    expect(onGravar).toHaveBeenCalledTimes(1);
    expect(onGravar.mock.calls[0][0]).toMatchObject({ local_estoque_id: "d2" });
  });

  it("Receita: o depósito escolhido que não tem registro do produto não grava", async () => {
    const produtos = [{ id: "p1", nome: "Herbicida", unidade_estoque: "L", locais_estoque_ids: ["d2", "d3"] }];
    const onGravar = vi.fn();
    comCliente(
      <TelaReceita termo="carga" ultima={null} produtos={produtos} depositos={DEPOSITOS} deposito0="d1" capacidade={null} hoje={HOJE} sub="" enviando={false} erro={null} onVoltar={() => {}} onGravar={onGravar} />,
    );
    await escolher("receita-produto", "herbicida");
    fireEvent.change(screen.getByTestId("receita-quantidade"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Lançar a carga" }));
    expect(onGravar).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("receita-deposito"));
    const lista = await screen.findByTestId("receita-deposito-lista");
    expect(within(lista).queryByText(/sede/i)).toBeNull();
    expect(within(lista).queryByText(/retiro/i)).toBeTruthy();
    expect(within(lista).queryByText(/galpão/i)).toBeTruthy();
  });

  it("Abastecimento: combustível em dois depósitos não vem com um escolhido; em um só, vem", async () => {
    const abrir = async (/** @type {string[]} */ ids) => {
      const depositos = DEPOSITOS.filter((d) => ids.includes(d.id));
      opcoes.mockResolvedValue({
        maquinas: [{ id: "m1", nome: "TRATOR 1", medidor: { tipo: "SEM_MEDIDOR" } }], responsaveis: [{ id: "f1", nome: "ANA LIMA" }], setores: [], areas: [],
        atividades: [{ maquina_servico_id: "ms1", bem_id: "m1", nome: "ROÇADA", area_id: null }],
        combustiveis: [{ id: "c1", nome: "Óleo diesel", unidade: "L", controla_lote: false, depositos }],
      });
      comCliente(<TelaAbastecimento item={ITEM} fazenda="emp-1" sub="" hoje={HOJE} onGravado={vi.fn()} onVoltar={() => {}} />);
      await screen.findByTestId("lancamento-abastecimento");
      return screen.getByRole("combobox", { name: "Saiu de" });
    };
    const dois = await abrir(["d2", "d3"]);
    expect(dois.textContent).not.toMatch(/retiro|galpão/i);
    fireEvent.click(dois);
    const nomes = (await screen.findAllByRole("option")).map((o) => o.textContent);
    expect(nomes).toEqual([expect.stringMatching(/retiro/i), expect.stringMatching(/galpão/i)]);
    cleanup();
    expect((await abrir(["d3"])).textContent).toMatch(/galpão/i);
  });
});
