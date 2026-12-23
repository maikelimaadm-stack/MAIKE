/**
 * Máquinas do serviço no "Lançar atividade" (modelo das atividades aprovado):
 *   - o cartão "Operador responsável" já vem com quem está lançando ("Você") e a lista traz os funcionários;
 *   - cada máquina tem "O que esta máquina fez": quem operou (a primeira já vem com o operador do lançamento), o
 *     serviço (só com mais de um no grupo da atividade) e quanto ela fez; a linha mostra "OPERADOR · SERVIÇO · área";
 *   - "Adicionar outra máquina" depois da primeira;
 *   - o corpo leva operador_id/operador_nome e, por máquina, operador_id, operador_nome, servico_tipo_id,
 *     servico_nome e area_feita (só o que foi preenchido; quem lança não é funcionário do cadastro e não vai);
 *   - o pasto fixo fica no cartão da atividade; "Iniciar atividade" não pede quantidade nem recursos;
 *   - o detalhe da lançada mostra o operador responsável e o que cada máquina fez.
 * Dados sintéticos, sem rede.
 */
import React from "react";
import { describe, expect, it, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, within, waitFor, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

let usuario = { id: "u-1", nome: "Ana Lima" };
vi.mock("@/lib/AuthContext", async (orig) => ({ ...(await orig()), useAuth: () => ({ user: usuario }) }));
vi.mock("@/components/common/MobileSheet", async (orig) => ({ ...(await orig()), useCelular: () => false }));
vi.mock("@/services/tarefaCadastroService", async (orig) => ({ ...(await orig()), lerLeituraDaMaquina: vi.fn(async () => null) }));
vi.mock("@/services/estoqueConsultaService", async (orig) => ({
  ...(await orig()),
  listarSaldoEstoque: vi.fn(async () => ({ data: [] })),
  listarLotesDisponiveis: vi.fn(async () => []),
}));

const { default: TelaLancarAtividade } = await import("@/components/lancar-atividade/TelaLancarAtividade");
const { DetalheDaLancada, textoDaMaquinaDaLancada } = await import("@/components/lancar-atividade/ListaDeLancadas");
const { corpoDaEdicaoDoApontamento, corpoDaEdicaoDoAvulso } = await import("@/apis/tarefas/processoAreaNativePort.js");
const { etapaAvulsa, lancamentoSemPlanejamento, operadorDoLancamento, particularDaMaquina } = await import("@/components/lancar-atividade/montarLancamento");

if (!window.matchMedia) {
  window.matchMedia = (query) => ({ matches: false, media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false });
}

afterEach(() => {
  cleanup();
  usuario = { id: "u-1", nome: "Ana Lima" };
});

const PASTO = { id: "a1", nome: "PASTO 1", tamanho_hectares: 20 };
const TIPOS = [
  { id: "t1", nome: "ROÇADA", medido_em: "HA", grupo_atividade_id: "g1", pede_produto: false },
  { id: "t2", nome: "GRADAGEM", medido_em: "HA", grupo_atividade_id: "g1" },
  { id: "t3", nome: "ADUBAÇÃO", medido_em: "HA", grupo_atividade_id: "g2" },
  { id: "t4", nome: "PLANTIO", medido_em: "HA", grupo_atividade_id: "g1", pede_maquina: false },
];

const novosDados = () => ({
  areas: [PASTO],
  produtos: [],
  depositos: [],
  maquinas: [{ id: "m1", nome: "TRATOR 1", medidor_tipo: "HORIMETRO" }],
  implementos: [],
  funcionarios: [{ id: "f1", nome: "João", funcao: "Tratorista" }],
  tipos: TIPOS,
  avulsos: [],
  hoje: "2026-12-16",
  salvar: { isPending: false, mutate: vi.fn() },
});

const abrir = (lancamento, dados = novosDados()) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <TelaLancarAtividade lancamento={lancamento} dados={dados} fazenda="e1" onFechar={() => {}} />
    </QueryClientProvider>,
  );
  return dados;
};

const doPasto = (extra = {}) => lancamentoSemPlanejamento({ area: PASTO, tipo: TIPOS[0], ...extra }, [], "2026-12-16");

/** A leitura do horímetro chega depois (assíncrona): deixa a resposta entrar dentro do act. */
const esperarLeitura = () => act(async () => {
  await new Promise((r) => setTimeout(r, 0));
});

const escolher = async (testId, rotulo) => {
  fireEvent.click(screen.getByTestId(testId));
  const lista = await screen.findByTestId(`${testId}-lista`);
  // Escolher a máquina pede a leitura dela (assíncrona): a resposta entra dentro do act.
  await act(async () => {
    fireEvent.click(within(lista).getByRole("option", { name: new RegExp(rotulo, "i") }));
  });
};

describe("operador responsável", () => {
  it("já vem com quem está lançando; a lista traz 'Você' e os funcionários; o funcionário escolhido vai no corpo", async () => {
    const dados = abrir(doPasto());
    const campo = within(screen.getByTestId("atividade-operador")).getByTestId("atividade-operador-campo");
    expect(campo.textContent).toContain("ANA LIMA");
    fireEvent.click(campo);
    const lista = await screen.findByTestId("atividade-operador-campo-lista");
    const opcoes = within(lista).getAllByRole("option").map((o) => o.textContent);
    expect(opcoes[0]).toMatch(/Ana Lima.*Você/);
    expect(opcoes[1]).toMatch(/João.*Tratorista/);
    // Quem lança não é funcionário do cadastro: o servidor recusa esse id, então não vai operador.
    fireEvent.click(within(lista).getByRole("option", { name: /Ana Lima/ }));
    fireEvent.click(screen.getByRole("button", { name: "Lançar" }));
    expect(dados.salvar.mutate).toHaveBeenCalledTimes(1);
    expect(dados.salvar.mutate.mock.calls[0][0].dados).not.toHaveProperty("operador_id");
    // Com o funcionário, vai o id e o nome em maiúsculas.
    await escolher("atividade-operador-campo", "João");
    fireEvent.click(screen.getByRole("button", { name: "Lançar" }));
    expect(dados.salvar.mutate.mock.calls[1][0].dados).toMatchObject({ operador_id: "f1", operador_nome: "JOÃO" });
  });

  it("é opcional (D-PROD-616): sem ninguém na sessão e sem escolher, lança sem operador", () => {
    usuario = null;
    const dados = abrir(doPasto());
    expect(screen.getByTestId("atividade-operador-campo").textContent).toContain("Escolher o operador");
    fireEvent.click(screen.getByRole("button", { name: "Lançar" }));
    expect(screen.getByTestId("atividade-operador-campo").getAttribute("aria-invalid")).not.toBe("true");
    expect(dados.salvar.mutate).toHaveBeenCalledTimes(1);
    expect(dados.salvar.mutate.mock.calls[0][0].dados).not.toHaveProperty("operador_id");
  });

  it("trocar o funcionário gravado por 'Você' tira o operador no servidor; sem trocar, vai o mesmo", async () => {
    const apontamento = { id: "av1", data: "2026-12-05", quantidade: 4, usuario_id: "u-1", usuario_nome: "ANA LIMA", operador_id: "f1", operador_nome: "JOÃO", maquinas: [] };
    const lancamento = { tipo: "editar", origem: "avulsa", chave: "e2", processo: { area_nome: "PASTO 1" }, etapa: etapaAvulsa(TIPOS[0]), apontamento, apontamentoId: "av1", areaId: "a1", onde: "com_areas" };
    const dados = abrir(lancamento);
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(dados.salvar.mutate.mock.calls[0][0].dados).toMatchObject({ operador_id: "f1" });
    await escolher("atividade-operador-campo", "Ana Lima");
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    const enviado = dados.salvar.mutate.mock.calls[1][0].dados;
    expect(enviado.operador_id).toBeNull();
    // Chega ao servidor: o campo ausente é "não mexer". Ao lançar, nada muda.
    for (const corpo of [corpoDaEdicaoDoAvulso(enviado), corpoDaEdicaoDoApontamento(enviado)]) {
      expect(corpo.operador_id).toBeNull();
      expect(corpo).not.toHaveProperty("operador_nome");
    }
    expect(corpoDaEdicaoDoAvulso({ quantidade: 4 })).not.toHaveProperty("operador_id");
    expect(operadorDoLancamento({ id: "usuario:u-1", nome: "Ana Lima" })).toEqual({});
  });
});

describe("o que cada máquina fez", () => {
  it("a primeira máquina vem com o operador; serviço do grupo e área feita; a linha resume e o corpo leva tudo", async () => {
    const dados = abrir(doPasto());
    await escolher("atividade-operador-campo", "João");
    expect(screen.getByTestId("atividade-add-maquina").textContent).toBe("Adicionar máquina");
    fireEvent.click(screen.getByTestId("atividade-add-maquina"));
    await screen.findByTestId("atividade-tela-maquina");
    const particular = screen.getByTestId("atividade-maquina-particular");
    expect(within(particular).getByTestId("atividade-maquina-operador").textContent).toContain("JOÃO");
    await escolher("atividade-maquina", "Trator 1");
    // Serviço: só os do mesmo grupo que pedem máquina (Roçada e Gradagem; Plantio não pede máquina).
    fireEvent.click(screen.getByTestId("atividade-maquina-servico"));
    const servicos = within(await screen.findByTestId("atividade-maquina-servico-lista")).getAllByRole("option").map((o) => o.textContent);
    expect(servicos).toHaveLength(2);
    expect(servicos[0]).toMatch(/Roçada.*O desta atividade/);
    fireEvent.click(within(screen.getByTestId("atividade-maquina-servico-lista")).getByRole("option", { name: /Gradagem/ }));
    expect(screen.getByText("Feito por ela (ha)")).toBeTruthy();
    fireEvent.change(screen.getByTestId("atividade-maquina-feito"), { target: { value: "12,5" } });
    fireEvent.click(screen.getByRole("button", { name: "Adicionar" }));
    const linha = await screen.findByTestId("atividade-linha-maquina");
    expect(linha.textContent).toContain("JOÃO · GRADAGEM · 12,5 ha");
    expect(screen.getByTestId("atividade-add-maquina").textContent).toBe("Adicionar outra máquina");
    fireEvent.click(screen.getByRole("button", { name: "Lançar" }));
    await waitFor(() => expect(dados.salvar.mutate).toHaveBeenCalledTimes(1));
    expect(dados.salvar.mutate.mock.calls[0][0].dados.maquinas).toEqual([
      { bem_id: "m1", implemento_bem_id: null, operador_id: "f1", operador_nome: "JOÃO", servico_tipo_id: "t2", servico_nome: "GRADAGEM", area_feita: "12,5" },
    ]);
  });

  it("sem nada do que ela fez (sem operador, serviço nem área), a linha volta à hora: 'Sem horas'", async () => {
    usuario = null;
    abrir(doPasto());
    fireEvent.click(screen.getByTestId("atividade-add-maquina"));
    await screen.findByTestId("atividade-tela-maquina");
    await escolher("atividade-maquina", "Trator 1");
    fireEvent.click(screen.getByRole("button", { name: "Adicionar" }));
    const linha = await screen.findByTestId("atividade-linha-maquina");
    expect(linha.textContent).toContain("Sem horas");
  });

  it("com um serviço só no grupo, o campo Serviço não aparece", async () => {
    abrir(lancamentoSemPlanejamento({ area: PASTO, tipo: TIPOS[2] }, [], "2026-12-16"));
    fireEvent.click(screen.getByTestId("atividade-add-maquina"));
    await screen.findByTestId("atividade-maquina-particular");
    expect(screen.queryByTestId("atividade-maquina-servico")).toBeNull();
    expect(screen.getByTestId("atividade-maquina-feito")).toBeTruthy();
  });
});

describe("pasto fixo, iniciar e sem máquinas", () => {
  it("o pasto fixo fica no cartão da atividade, sem 'Onde foi feita'", () => {
    abrir(doPasto({ pastoFixo: true }));
    expect(within(screen.getByTestId("atividade-servico")).getByTestId("atividade-pasto-fixo").textContent).toBe("PastoPASTO 1 · 20 ha");
    expect(screen.queryByTestId("atividade-onde-cartao")).toBeNull();
  });

  it("sem pastoFixo o lançamento do pasto mostra 'Onde foi feita'", () => {
    abrir(doPasto());
    expect(screen.queryByTestId("atividade-pasto-fixo")).toBeNull();
    expect(screen.getByTestId("atividade-onde-cartao")).toBeTruthy();
  });

  it("'Iniciar atividade' pede a atividade, a data e o operador, sem quantidade nem recursos", () => {
    abrir({ ...doPasto(), iniciar: true, ultimo: { produtos: [], maquinas: [], mao_de_obra: [] } });
    expect(screen.getAllByText("Iniciar atividade").length).toBeGreaterThan(0);
    expect(screen.getByTestId("atividade-operador")).toBeTruthy();
    expect(screen.queryByTestId("atividade-area")).toBeNull();
    expect(screen.queryByTestId("atividade-maquinas")).toBeNull();
    expect(screen.queryByTestId("atividade-pessoas")).toBeNull();
    expect(screen.queryByTestId("atividade-repetir")).toBeNull();
  });

  it("semMaquinas tira o cartão das máquinas", () => {
    abrir({ ...doPasto(), semMaquinas: true });
    expect(screen.queryByTestId("atividade-maquinas")).toBeNull();
    expect(screen.getByTestId("atividade-pessoas")).toBeTruthy();
  });
});

describe("editar", () => {
  it("abre com o operador e o que cada máquina fez; sem operador gravado, quem lançou (que não vai no corpo)", async () => {
    const apontamento = {
      id: "av1",
      data: "2026-12-05",
      quantidade: 4,
      usuario_id: "u-9",
      usuario_nome: "BETO",
      maquinas: [{ bem_id: "m1", bem_nome: "TRATOR 1", operador_id: "f1", operador_nome: "JOÃO", servico_tipo_id: "t2", servico_nome: "GRADAGEM", area_feita: "3.5" }],
    };
    const lancamento = { tipo: "editar", origem: "avulsa", chave: "e1", processo: { area_nome: "PASTO 1" }, etapa: etapaAvulsa(TIPOS[0]), apontamento, apontamentoId: "av1", areaId: "a1", onde: "com_areas" };
    const dados = abrir(lancamento);
    await esperarLeitura();
    expect(screen.getByTestId("atividade-operador-campo").textContent).toContain("BETO");
    expect(screen.getByTestId("atividade-linha-maquina").textContent).toContain("JOÃO · GRADAGEM · 3,5 ha");
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    expect(dados.salvar.mutate).toHaveBeenCalledTimes(1);
    expect(dados.salvar.mutate.mock.calls[0][0].dados).not.toHaveProperty("operador_id");
  });
});

describe("o detalhe da lançada", () => {
  it("mostra o operador responsável e o que cada máquina fez", () => {
    const item = {
      origem: "avulsa",
      tipo_nome: "ROÇADA",
      area_id: "a1",
      area_nome: "PASTO 1",
      data: "2026-12-05",
      quantidade: 4,
      medido_em: "HA",
      operador_nome: "joão",
      produtos: [],
      maquinas: [{ bem_nome: "Trator 1", implemento_nome: "Grade", operador_nome: "JOÃO", servico_nome: "GRADAGEM", area_feita: "12.5" }],
      mao_de_obra: [],
    };
    render(<DetalheDaLancada item={item} />);
    const detalhe = screen.getByTestId("atividade-lancada-detalhe");
    const dados = Object.fromEntries(Array.from(detalhe.querySelectorAll("dt")).map((dt) => [dt.textContent, dt.nextElementSibling?.textContent]));
    expect(dados["Operador responsável"]).toBe("JOÃO");
    expect(dados["Máquinas"]).toBe("TRATOR 1 + GRADE — JOÃO · GRADAGEM · 12,5 ha");
  });

  it("o que a máquina fez vem na unidade da atividade, não sempre em ha", () => {
    const maquinas = [{ bem_nome: "TRATOR 1", area_feita: "300" }, { bem_nome: "TRATOR 2", area_feita: "50" }];
    render(<DetalheDaLancada item={{ origem: "avulsa", tipo_nome: "CERCA", area_id: "a1", area_nome: "P", data: "2026-12-05", quantidade: 350, medido_em: "METRO", produtos: [], maquinas, mao_de_obra: [] }} />);
    const dt = Array.from(screen.getByTestId("atividade-lancada-detalhe").querySelectorAll("dt")).find((e) => e.textContent === "Máquinas");
    expect(dt?.nextElementSibling?.textContent).toBe("TRATOR 1 — 300 m\nTRATOR 2 — 50 m");
  });

  it("a máquina com a leitura final mostra as horas depois do que fez", () => {
    expect(textoDaMaquinaDaLancada({ bem_nome: "TRATOR 1", leitura_inicial: 100, leitura_final: 108, medidor_unidade: "h" })).toBe("TRATOR 1 — 100 → 108 h");
    expect(textoDaMaquinaDaLancada({ bem_nome: "TRATOR 1" })).toBe("TRATOR 1");
  });
});

describe("montarLancamento — regras puras", () => {
  it("a etapa avulsa pede o que o tipo pede", () => {
    expect(etapaAvulsa({ nome: "ROÇADA" })).toMatchObject({ pede_produto: true, pede_maquina: true, pede_mao_de_obra: true });
    expect(etapaAvulsa({ nome: "ROÇADA", pede_produto: false, pede_mao_de_obra: false })).toMatchObject({ pede_produto: false, pede_maquina: true, pede_mao_de_obra: false });
  });

  it("o pasto fixo só vale com o pasto", () => {
    expect(lancamentoSemPlanejamento({ area: PASTO, tipo: TIPOS[0], pastoFixo: true }, []).pastoFixo).toBe(true);
    expect(lancamentoSemPlanejamento({ tipo: TIPOS[0], pastoFixo: true }, []).pastoFixo).toBe(false);
    expect(lancamentoSemPlanejamento({ area: PASTO, tipo: TIPOS[0] }, []).pastoFixo).toBe(false);
  });

  it("o operador e o particular da máquina vão só quando preenchidos (e nunca o id da sessão)", () => {
    expect(operadorDoLancamento({ id: "f1", nome: "João" })).toEqual({ operador_id: "f1", operador_nome: "JOÃO" });
    expect(operadorDoLancamento({ id: "usuario:u-1", nome: "Ana" })).toEqual({});
    expect(operadorDoLancamento({ id: "", nome: "Ana" })).toEqual({});
    expect(particularDaMaquina({ operador_id: "", servico_tipo_id: "", area_feita: " " })).toEqual({});
    expect(particularDaMaquina({ operador_id: "usuario:u-1", operador_nome: "Ana", area_feita: "2" })).toEqual({ area_feita: "2" });
    expect(particularDaMaquina({ operador_id: "f1", operador_nome: "joão", servico_tipo_id: "t2", servico_nome: "gradagem", area_feita: " 3,5 " })).toEqual({
      operador_id: "f1",
      operador_nome: "JOÃO",
      servico_tipo_id: "t2",
      servico_nome: "GRADAGEM",
      area_feita: "3,5",
    });
  });
});

describe('D-PROD-614 — porta nativa do lançamento leva o operador e o que cada máquina fez', () => {
  it('corpoDoApontamento manda operador e os campos de cada máquina, área feita com ponto', async () => {
    const { corpoDoApontamento } = await import('../../src/apis/tarefas/processoAreaNativePort.js');
    const corpo = corpoDoApontamento({
      data: '2026-12-17',
      operador_id: 'f1',
      operador_nome: 'JOÃO',
      maquinas: [{ bem_id: 'b1', operador_id: 'f2', operador_nome: 'ANA', servico_tipo_id: 't9', servico_nome: 'GRADAGEM', area_feita: '12,5' }],
      operation_id: 'op-1',
    });
    expect(corpo.operador_id).toBe('f1');
    expect(corpo.operador_nome).toBe('JOÃO');
    expect(corpo.maquinas[0]).toEqual({ bem_id: 'b1', operador_id: 'f2', operador_nome: 'ANA', servico_tipo_id: 't9', servico_nome: 'GRADAGEM', area_feita: '12.5' });
  });
  it('sem operador e sem campos da máquina, nada a mais vai', async () => {
    const { corpoDoApontamento } = await import('../../src/apis/tarefas/processoAreaNativePort.js');
    const corpo = corpoDoApontamento({ data: '2026-12-17', maquinas: [{ bem_id: 'b1' }] });
    expect(corpo.operador_id).toBeUndefined();
    expect(corpo.maquinas[0]).toEqual({ bem_id: 'b1' });
  });
});
