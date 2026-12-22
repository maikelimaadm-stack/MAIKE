/**
 * D-PROD-561 — atividades sem áreas (parte visual), de ponta a ponta na tela, com a API simulada (sem rede):
 *  - "Onde foi feita": Com áreas com vários pastos (POST em lote, "Usar a área toda", sem lote à mão) e com 1 (o
 *    POST de sempre); Sem áreas com o centro de custo obrigatório e vindo da máquina;
 *  - a hora da máquina opcional: "Sem horas", a inicial já com a última lançada e editável, a frase da inicial menor
 *    (na tela e na recusa do servidor);
 *  - a lista com Todas / Com áreas / Sem áreas e a etiqueta; "+ Nova" com Com áreas | Sem áreas; editar sem áreas
 *    com o centro travado.
 * Dados sintéticos.
 */
import React from "react";
import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, within, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const MAQUINA = { id: "m1", nome: "TRATOR", medidor_tipo: "HORIMETRO", centro_custo_id: "cc2", centro_custo_nome: "LAVOURA" };
const MAQUINA_SEM_CENTRO = { id: "m2", nome: "ROÇADEIRA", medidor_tipo: "HORIMETRO" };

const mocks = vi.hoisted(() => ({
  empresa: "e1",
  processos: /** @type {any[]} */ ([]),
  avulsos: /** @type {any[]} */ ([]),
  maquinas: /** @type {any[]} */ ([]),
  leitura: /** @type {any} */ (null),
  lancarAvulso: vi.fn(async () => ({ id: "novo" })),
  lancarAvulsoLote: vi.fn(async () => ({ apontamentos: [] })),
  editarAvulso: vi.fn(async () => ({ id: "av1" })),
  listarCentros: vi.fn(async () => [
    { id: "cc1", numero: 1, nome: "OFICINA" },
    { id: "cc2", numero: 2, nome: "LAVOURA" },
  ]),
}));

// O "Operador responsável" já vem com quem está lançando (a sessão).
vi.mock("@/lib/AuthContext", async (orig) => ({ ...(await orig()), useAuth: () => ({ user: { id: "u-1", nome: "Ana Lima" } }) }));
vi.mock("@/hooks/useGestaoSessao", async (orig) => ({ ...(await orig()), useEmpresaRealSelecionadaId: () => mocks.empresa }));
vi.mock("@/services/sessionService", async (orig) => ({
  ...(await orig()),
  getCurrentUser: vi.fn(async () => ({ login: "dono@exemplo.test", nome: "DONO", administrador_fazenda: true })),
  carregarPermissaoEfetiva: vi.fn(async () => null),
}));
vi.mock("@/services/estoqueConsultaService", async (orig) => ({
  ...(await orig()),
  listarSaldoEstoque: vi.fn(async () => ({ items: [{ local_estoque_id: "d2", quantidade: "30.0000" }] })),
  listarLotesDisponiveis: vi.fn(async () => ({ lotes: [{ id: "l2", lote_fabricante: "24D-1104", data_validade: "2027-04-11", vencido: false, quantidade_disponivel: "26" }] })),
}));
vi.mock("@/services/tarefaCadastroService", async (orig) => ({
  ...(await orig()),
  listarProcessosArea: vi.fn(async () => mocks.processos),
  listarAvulsos: vi.fn(async () => mocks.avulsos),
  listarAreasDaFazenda: vi.fn(async () => [
    { id: "a1", nome: "PASTO 1", tamanho_hectares: 20, setor_id: "s1", setor_nome: "SEDE" },
    { id: "a2", nome: "PASTO 2", tamanho_hectares: 8, setor_id: "s2", setor_nome: "RETIRO" },
    { id: "a3", nome: "PASTO 3", setor_id: "s2", setor_nome: "RETIRO" },
  ]),
  listarTiposAtividade: vi.fn(async () => [
    { id: "t1", nome: "ROÇADA", ativo: true, medido_em: "HA" },
    { id: "t2", nome: "MANUTENÇÃO", ativo: true, medido_em: "HORA", vale_para: "OUTROS" },
    { id: "t3", nome: "CALAGEM", ativo: false, medido_em: "HA" },
  ]),
  listarDepositosParaProcesso: vi.fn(async () => [{ id: "d2", nome: "RETIRO" }]),
  listarProdutosParaProcesso: vi.fn(async () => [{ id: "p2", nome: "HERBICIDA", unidade_estoque: "L", locais_estoque_ids: ["d2"], unidades_conversao: [], controla_lote: true }]),
  listarMaquinasParaProcesso: vi.fn(async () => mocks.maquinas),
  listarImplementosParaProcesso: vi.fn(async () => []),
  listarCentrosDeCustoParaProcesso: mocks.listarCentros,
  listarFuncionariosParaProcesso: vi.fn(async () => []),
  lerLeituraDaMaquina: vi.fn(async () => mocks.leitura),
  lancarApontamento: vi.fn(),
  editarApontamento: vi.fn(),
  excluirApontamento: vi.fn(),
  lancarAvulso: mocks.lancarAvulso,
  lancarAvulsoLote: mocks.lancarAvulsoLote,
  editarAvulso: mocks.editarAvulso,
  excluirAvulso: vi.fn(),
}));

const { default: DetalhesArea } = await import("@/components/mapa/DetalhesArea");
const { default: LancarAtividade } = await import("@/pages/LancarAtividade");
const { corpoDoAvulso, corpoDoAvulsoLote, maquinasDeEnvio } = await import("@/apis/tarefas/processoAreaNativePort");
const { contaDaMaquina, faltandoNaMaquina } = await import("@/components/processos-area/SecoesRecursos");
const { default: OndeFoiFeita, PASTOS_POR_VEZ_MAX } = await import("@/components/lancar-atividade/OndeFoiFeita");
const { default: JanelasDasAtividades } = await import("@/components/mapa/JanelasDasAtividades");

if (!window.matchMedia) {
  window.matchMedia = (query) => ({ matches: false, media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false });
}

const PASTO = { id: "a1", empresa_id: "e1", nome: "PASTO 1", tamanho_hectares: 20, tipo_cultura: "Pastagem" };

const comCliente = (ui) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
};

/** Na folha dos pastos: primeiro o setor, depois o pasto (D-PROD-761). @param {string} setor @param {RegExp} pasto */
const marcarPasto = async (setor, pasto) => {
  fireEvent.click(await screen.findByRole("radio", { name: setor }));
  fireEvent.click(within(screen.getByTestId("atividade-pastos-lista")).getByRole("option", { name: pasto }));
};

/**
 * Mapa → "+" (Nova atividade) → o tipo → tela do lançamento em Com áreas, com o PASTO 1 escolhido na folha. (Aberto
 * pelo pasto, o lançamento tem o pasto fixo no cartão da atividade, sem "Onde foi feita".)
 */
const abrirPeloPasto = async (tipo = "ROÇADA") => {
  comCliente(<JanelasDasAtividades aberto="nova" onFechar={() => {}} />);
  const quadro = await waitFor(() => {
    const q = screen.getAllByTestId("atividade-nova-tipo").find((b) => b.textContent?.includes(tipo));
    if (!q) throw new Error("sem quadro");
    return q;
  });
  fireEvent.click(quadro);
  await screen.findByTestId("atividade-lancar");
  fireEvent.click(screen.getByTestId("atividade-add-pasto"));
  await marcarPasto("SEDE", /PASTO 1\b/i);
  fireEvent.click(screen.getByTestId("atividade-pastos-pronto"));
  await waitFor(() => expect(screen.getAllByTestId("atividade-pasto-pilula")).toHaveLength(1));
  return screen.getByTestId("atividade-lancar");
};

/** Página Atividades → "+ Nova" → Sem áreas → o tipo → tela do lançamento. */
const abrirSemAreas = async (tipo = "ROÇADA") => {
  comCliente(<LancarAtividade />);
  fireEvent.click(await screen.findByTestId("lancar-atividade-nova"));
  fireEvent.click(await screen.findByTestId("atividade-onde-sem_areas"));
  const quadro = await waitFor(() => {
    const q = screen.getAllByTestId("atividade-nova-tipo").find((b) => b.textContent?.includes(tipo));
    if (!q) throw new Error("sem quadro");
    return q;
  });
  fireEvent.click(quadro);
  return screen.findByTestId("atividade-lancar");
};

// A lista do modelo escreve o nome sem tudo em maiúsculas ("Trator"): a busca não liga para maiúscula.
const escolher = async (testId, rotulo) => {
  fireEvent.click(screen.getByTestId(testId));
  const lista = await screen.findByTestId(`${testId}-lista`);
  fireEvent.click(within(lista).getByRole("option", { name: new RegExp(rotulo, "i") }));
};
const confirmar = (rotulo) => fireEvent.click(screen.getByRole("button", { name: rotulo }));

/** Abre "Adicionar máquina" e escolhe a máquina. */
const adicionarMaquina = async (nome = "TRATOR") => {
  fireEvent.click(screen.getByTestId("atividade-add-maquina"));
  await screen.findByTestId("atividade-tela-maquina");
  fireEvent.click(screen.getByTestId("atividade-maquina"));
  const lista = await screen.findByTestId("atividade-maquina-lista");
  // A leitura do horímetro chega depois (assíncrona): o toque e a resposta dentro do act.
  await act(async () => {
    fireEvent.click(within(lista).getByRole("option", { name: new RegExp(nome, "i") }));
    await new Promise((r) => setTimeout(r, 0));
  });
};

beforeEach(() => {
  mocks.empresa = "e1";
  mocks.processos = [];
  mocks.avulsos = [];
  mocks.maquinas = [MAQUINA, MAQUINA_SEM_CENTRO];
  mocks.leitura = null;
  mocks.lancarAvulso.mockReset();
  mocks.lancarAvulso.mockImplementation(async () => ({ id: "novo" }));
  mocks.lancarAvulsoLote.mockClear();
  mocks.editarAvulso.mockClear();
  mocks.listarCentros.mockClear();
  Object.defineProperty(window.navigator, "onLine", { value: true, configurable: true });
});
afterEach(() => cleanup());

describe("Onde foi feita · Com áreas", () => {
  it("aberto pelo pasto: Com áreas com o pasto em pílula e a nota; 1 pasto vai pelo POST de sempre", async () => {
    await abrirPeloPasto();
    const cartao = screen.getByTestId("atividade-onde-cartao");
    expect(within(cartao).getByRole("radio", { name: "Com áreas" }).getAttribute("aria-checked")).toBe("true");
    expect(within(cartao).getByTestId("atividade-pasto-pilula").textContent).toMatch(/PASTO 1\s*20 ha/);
    expect(screen.getByTestId("atividade-pastos-nota").textContent).toBe("1 pasto, 20 ha no total.");
    // O cartão "Onde foi feita" vem logo depois do cartão da atividade.
    const cartoes = [...screen.getByTestId("atividade-lancar").querySelectorAll("section")];
    expect(cartoes.indexOf(cartao)).toBe(cartoes.indexOf(screen.getByTestId("atividade-servico")) + 1);
    confirmar("Lançar");
    await waitFor(() => expect(mocks.lancarAvulso).toHaveBeenCalledTimes(1));
    expect(mocks.lancarAvulsoLote).not.toHaveBeenCalled();
    expect(mocks.lancarAvulso.mock.calls[0][0]).toMatchObject({ empresa_id: "e1", area_id: "a1", tipo_atividade_id: "t1" });
  });

  it("vários pastos: a folha por setor com pesquisa, 'Usar a área toda' e o POST em lote", async () => {
    await abrirPeloPasto();
    fireEvent.click(screen.getByTestId("atividade-add-pasto"));
    // Primeiro o setor (D-PROD-761); sem ele, nenhum pasto na folha.
    expect(await screen.findByTestId("atividade-pastos-escolha-setor")).toBeTruthy();
    expect(screen.queryByRole("radio", { name: "Todos" })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "RETIRO" }));
    const lista = screen.getByTestId("atividade-pastos-lista");
    // As opções são as linhas da lista (sem testId, como no artefato); o nome vem em "Título" (textoDeLinha).
    expect(within(lista).getAllByRole("option").map((b) => b.textContent.toUpperCase())).toEqual(["PASTO 28 HA", "PASTO 3"]);
    fireEvent.change(screen.getByLabelText("Pesquisar pasto"), { target: { value: "2" } });
    fireEvent.click(within(lista).getByRole("option", { name: /PASTO 2/i }));
    fireEvent.click(screen.getByTestId("atividade-pastos-pronto"));
    await waitFor(() => expect(screen.getAllByTestId("atividade-pasto-pilula")).toHaveLength(2));
    expect(screen.getByTestId("atividade-pastos-nota").textContent).toBe("2 pastos, 28 ha no total.");
    const usar = screen.getByTestId("atividade-usar-falta");
    expect(usar.textContent).toBe("Usar a área toda: 28 ha");
    fireEvent.click(usar);
    confirmar("Lançar");
    await waitFor(() => expect(mocks.lancarAvulsoLote).toHaveBeenCalledTimes(1));
    expect(mocks.lancarAvulso).not.toHaveBeenCalled();
    const vars = mocks.lancarAvulsoLote.mock.calls[0][0];
    expect(vars).toMatchObject({ empresa_id: "e1", area_ids: ["a1", "a2"], tipo_atividade_id: "t1", quantidade: 28 });
    expect(vars.operation_id).toBeTruthy();
    const corpo = corpoDoAvulsoLote(vars);
    expect(corpo).toMatchObject({ empresa_id: "e1", area_ids: ["a1", "a2"], tipo_atividade_id: "t1", operation_id: vars.operation_id });
    expect(corpo).not.toHaveProperty("area_id");
  });

  it("com vários pastos a escolha de lote à mão some (só automático) e o lote não vai", async () => {
    await abrirPeloPasto();
    fireEvent.click(screen.getByTestId("atividade-add-pasto"));
    await marcarPasto("RETIRO", /PASTO 2/i);
    fireEvent.click(screen.getByTestId("atividade-pastos-pronto"));
    fireEvent.click(screen.getByTestId("atividade-add-produto"));
    await escolher("atividade-produto", "HERBICIDA");
    fireEvent.change(screen.getByTestId("atividade-quantidade"), { target: { value: "10" } });
    await screen.findByTestId("atividade-lote-auto");
    expect(screen.queryByTestId("atividade-lote-alternar")).toBeNull();
    confirmar("Adicionar");
    await screen.findByTestId("atividade-lancar");
    confirmar("Lançar");
    await waitFor(() => expect(mocks.lancarAvulsoLote).toHaveBeenCalledTimes(1));
    const [linha] = mocks.lancarAvulsoLote.mock.calls[0][0].produtos;
    expect(linha.lotes).toBeUndefined();
    expect(corpoDoAvulsoLote(mocks.lancarAvulsoLote.mock.calls[0][0]).produtos[0].lotes ?? null).toBeNull();
  });

  it("vários pastos com um sem tamanho: a nota avisa e não lança; sem pasto nenhum também não", async () => {
    await abrirPeloPasto();
    fireEvent.click(screen.getByTestId("atividade-add-pasto"));
    await marcarPasto("RETIRO", /PASTO 3/i);
    fireEvent.click(screen.getByTestId("atividade-pastos-pronto"));
    expect(screen.getByTestId("atividade-pastos-aviso").textContent).toMatch(/PASTO 3 sem o tamanho/);
    confirmar("Lançar");
    expect(await screen.findByTestId("atividade-faltando")).toBeTruthy();
    expect(mocks.lancarAvulsoLote).not.toHaveBeenCalled();
    // Tira os dois: "Escolha um ou mais pastos." marcado.
    for (const b of screen.getAllByRole("button", { name: /^Tirar PASTO/ })) fireEvent.click(b);
    expect(screen.getByTestId("atividade-pastos-vazio").textContent).toBe("Escolha um ou mais pastos.");
    confirmar("Lançar");
    await waitFor(() => expect(screen.getByTestId("atividade-pastos-vazio").className).toContain("is-erro"));
    expect(mocks.lancarAvulso).not.toHaveBeenCalled();
  });
});

describe("Onde foi feita · limite de pastos", () => {
  it(`na folha, depois de ${20} pastos os outros não entram e a nota diz o limite`, async () => {
    const areas = Array.from({ length: 22 }, (_, i) => ({ id: `p${i + 1}`, nome: `PASTO ${i + 1}`, tamanho_hectares: 1 }));
    const marcados = areas.slice(0, PASTOS_POR_VEZ_MAX).map((a) => a.id);
    const onAreaIds = vi.fn();
    comCliente(<OndeFoiFeita onde="com_areas" onOnde={() => {}} areas={areas} areaIds={marcados} onAreaIds={onAreaIds} centros={[]} centroId="" onCentro={() => {}} />);
    fireEvent.click(screen.getByTestId("atividade-add-pasto"));
    const lista = await screen.findByTestId("atividade-pastos-lista");
    expect(screen.getByTestId("atividade-pastos-limite").textContent).toBe("Dá para escolher até 20 pastos de uma vez.");
    fireEvent.click(within(lista).getByRole("option", { name: /PASTO 21/i }));
    expect(onAreaIds).not.toHaveBeenCalled();
    fireEvent.click(within(lista).getByRole("option", { name: /PASTO 1\b/i }));
    expect(onAreaIds).toHaveBeenCalledWith(marcados.slice(1));
  });
});

describe("Onde foi feita · Sem áreas", () => {
  it("o centro de custo é obrigatório; sem 'Usar o pasto todo'; vai centro_custo_id e não area_id", async () => {
    await abrirSemAreas();
    const cartao = screen.getByTestId("atividade-onde-cartao");
    expect(within(cartao).getByRole("radio", { name: "Sem áreas" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.queryByTestId("atividade-usar-falta")).toBeNull();
    confirmar("Lançar");
    await waitFor(() => expect(screen.getByTestId("atividade-centro-custo").getAttribute("aria-invalid")).toBe("true"));
    expect(screen.getByTestId("atividade-faltando")).toBeTruthy();
    expect(mocks.lancarAvulso).not.toHaveBeenCalled();
    await waitFor(() => expect(mocks.listarCentros).toHaveBeenCalled());
    expect(mocks.listarCentros.mock.calls[0][0]).toBe("e1");
    await escolher("atividade-centro-custo", "OFICINA");
    expect(screen.getByTestId("atividade-centro-custo").getAttribute("aria-invalid")).toBeNull();
    fireEvent.change(screen.getByTestId("atividade-area"), { target: { value: "3" } });
    confirmar("Lançar");
    await waitFor(() => expect(mocks.lancarAvulso).toHaveBeenCalledTimes(1));
    const vars = mocks.lancarAvulso.mock.calls[0][0];
    expect(vars).toMatchObject({ empresa_id: "e1", centro_custo_id: "cc1", tipo_atividade_id: "t1", quantidade: 3 });
    expect(vars.area_id).toBeUndefined();
    const corpo = corpoDoAvulso(vars);
    expect(corpo.centro_custo_id).toBe("cc1");
    expect(corpo).not.toHaveProperty("area_id");
  });

  it("todos os tipos ativos aparecem (também os que não são de pastagem)", async () => {
    comCliente(<LancarAtividade />);
    fireEvent.click(await screen.findByTestId("lancar-atividade-nova"));
    expect(screen.getByRole("radio", { name: "Com áreas" }).getAttribute("aria-checked")).toBe("true");
    // Com áreas: o setor primeiro, depois os pastos dele (D-PROD-761).
    await screen.findByTestId("lancar-atividade-setor");
    expect(screen.queryAllByTestId("lancar-atividade-escolher-pasto")).toHaveLength(0);
    fireEvent.click(screen.getByTestId("lancar-atividade-setor"));
    fireEvent.click(await screen.findByRole("option", { name: /RETIRO/i }));
    expect(await screen.findAllByTestId("lancar-atividade-escolher-pasto")).toHaveLength(2);
    fireEvent.click(screen.getByTestId("atividade-onde-sem_areas"));
    const tipos = (await screen.findAllByTestId("atividade-nova-tipo")).map((b) => b.textContent || "");
    expect(tipos.some((t) => t.includes("MANUTENÇÃO"))).toBe(true);
    expect(tipos.some((t) => t.includes("ROÇADA"))).toBe(true);
    expect(tipos.some((t) => t.includes("CALAGEM"))).toBe(false);
  });

  it("a primeira máquina com centro de custo preenche o campo vazio, com a nota; dá para trocar", async () => {
    await abrirSemAreas();
    await adicionarMaquina("ROÇADEIRA"); // sem centro: nada muda
    confirmar("Adicionar");
    await screen.findByTestId("atividade-lancar");
    expect(screen.queryByTestId("atividade-centro-da-maquina")).toBeNull();
    await adicionarMaquina("TRATOR");
    confirmar("Adicionar");
    await screen.findByTestId("atividade-lancar");
    await waitFor(() => expect(screen.getByTestId("atividade-centro-custo").textContent).toMatch(/LAVOURA/));
    expect(screen.getByTestId("atividade-centro-da-maquina").textContent).toBe("Veio da máquina TRATOR. Dá para trocar na lista.");
    await escolher("atividade-centro-custo", "OFICINA");
    expect(screen.queryByTestId("atividade-centro-da-maquina")).toBeNull();
    confirmar("Lançar");
    await waitFor(() => expect(mocks.lancarAvulso).toHaveBeenCalledTimes(1));
    expect(mocks.lancarAvulso.mock.calls[0][0].centro_custo_id).toBe("cc1");
  });

  it("trocando para Sem áreas com uma máquina já lançada, o centro vem dela", async () => {
    await abrirPeloPasto();
    await adicionarMaquina("TRATOR");
    confirmar("Adicionar");
    await screen.findByTestId("atividade-lancar");
    fireEvent.click(within(screen.getByTestId("atividade-lancar")).getByTestId("atividade-onde-sem_areas")); // a do lançamento (a Nova atividade do mapa, atrás, tem a sua)
    await waitFor(() => expect(screen.getByTestId("atividade-centro-custo").textContent).toMatch(/LAVOURA/));
    expect(screen.getByTestId("atividade-centro-da-maquina")).toBeTruthy();
  });
});

describe("hora da máquina", () => {
  it("sem hora nenhuma não bloqueia: a linha resume o que a máquina fez (o operador) e a máquina vai sem leituras", async () => {
    await abrirPeloPasto();
    await adicionarMaquina("TRATOR");
    const horimetro = screen.getByTestId("atividade-horimetro");
    expect(horimetro.textContent).toMatch(/Horímetro\s*opcional/);
    expect(/** @type {HTMLInputElement} */ (screen.getByTestId("atividade-final")).placeholder).toBe("Opcional");
    confirmar("Adicionar");
    await screen.findByTestId("atividade-lancar");
    const linha = screen.getByTestId("atividade-linha-maquina");
    // Como no artefato: com o operador (a 1ª máquina já vem com ele), a linha resume o que ela fez em vez de "Sem horas".
    expect(linha.textContent).toMatch(/ANA LIMA/);
    expect(linha.textContent).not.toMatch(/Falta o horímetro|Confira a hora/);
    confirmar("Lançar");
    await waitFor(() => expect(mocks.lancarAvulso).toHaveBeenCalledTimes(1));
    const { maquinas } = mocks.lancarAvulso.mock.calls[0][0];
    expect(maquinas).toEqual([{ bem_id: "m1", implemento_bem_id: null }]);
    expect(maquinasDeEnvio(maquinas)).toEqual([{ bem_id: "m1" }]);
  });

  it("a hora inicial já vem com a última lançada e dá para trocar; com a final, vai junto; horas trabalhadas na conta", async () => {
    mocks.leitura = { bem_id: "m1", medidor_tipo: "HORIMETRO", medidor_unidade: "h", leitura_inicial: { leitura: "1000", data: "2026-12-01", origem: "APONTAMENTO" }, leitura_posterior: null, salto_maximo: null };
    await abrirPeloPasto();
    await adicionarMaquina("TRATOR");
    const inicial = /** @type {HTMLInputElement} */ (await screen.findByTestId("atividade-inicial"));
    await waitFor(() => expect(inicial.value).toBe("1000"));
    expect(screen.getByTestId("atividade-inicial-nota").textContent).toBe("Última hora lançada desta máquina, em 01/12/2026.");
    // Menor que a última: a frase no campo e não deixa adicionar com a final.
    fireEvent.change(inicial, { target: { value: "990" } });
    expect(screen.getByTestId("atividade-inicial-menor").textContent).toMatch(/A hora inicial não pode ser menor que a última lançada \(1\.?000\)\./);
    expect(inicial.getAttribute("aria-invalid")).toBe("true");
    fireEvent.change(screen.getByTestId("atividade-final"), { target: { value: "1010" } });
    confirmar("Adicionar");
    expect(await screen.findByText("Falta preencher o que está marcado.")).toBeTruthy();
    // Maior: pode, e as horas trabalhadas saem da conta.
    fireEvent.change(inicial, { target: { value: "1002" } });
    expect(screen.getByTestId("atividade-horas-trabalhadas").textContent).toMatch(/8 h/);
    confirmar("Adicionar");
    await screen.findByTestId("atividade-lancar");
    expect(screen.getByTestId("atividade-linha-maquina").textContent).toMatch(/8 h/);
    confirmar("Lançar");
    await waitFor(() => expect(mocks.lancarAvulso).toHaveBeenCalledTimes(1));
    expect(mocks.lancarAvulso.mock.calls[0][0].maquinas).toEqual([{ bem_id: "m1", implemento_bem_id: null, leitura_final: "1010", leitura_inicial: "1002" }]);
  });

  it("a recusa do servidor (inicial menor que a anterior) mostra a frase e marca a máquina", async () => {
    mocks.leitura = { bem_id: "m1", medidor_tipo: "HORIMETRO", medidor_unidade: "h", leitura_inicial: { leitura: "1000", data: "2026-12-01" }, leitura_posterior: null, salto_maximo: null };
    mocks.lancarAvulso.mockImplementation(async () => {
      throw Object.assign(new Error("recusado"), { code: "PROCESSO_AREA_INVALIDO", details: { field: "maquinas", reason: "leitura_inicial_menor_que_anterior", leitura_anterior: 1200 } });
    });
    await abrirPeloPasto();
    await adicionarMaquina("TRATOR");
    await waitFor(() => expect(/** @type {HTMLInputElement} */ (screen.getByTestId("atividade-inicial")).value).toBe("1000"));
    fireEvent.change(screen.getByTestId("atividade-final"), { target: { value: "1010" } });
    confirmar("Adicionar");
    await screen.findByTestId("atividade-lancar");
    confirmar("Lançar");
    const erro = await screen.findByTestId("atividade-erro");
    expect(erro.textContent).toMatch(/A hora inicial não pode ser menor que a última lançada \(1\.?200\)\./);
    expect(screen.getByTestId("atividade-linha-maquina").querySelector(".is-erro")).toBeTruthy();
  });

  it("as contas puras: horas opcionais, inicial editável e menor que a anterior", () => {
    const leitura = { carregando: false, info: { leitura_inicial: { leitura: "100", data: "2026-12-01" }, salto_maximo: null } };
    const semFinal = contaDaMaquina({ bem_id: "m1", leitura_inicial: "100", leitura_final: "" }, leitura, { inicialEditavel: true });
    expect(semFinal.semHoras).toBe(true);
    expect(faltandoNaMaquina({ bem_id: "m1" }, 0, semFinal, { horasOpcionais: true })).toEqual([]);
    const menor = contaDaMaquina({ bem_id: "m1", leitura_inicial: "90", inicial_mexida: true, leitura_final: "120" }, leitura, { inicialEditavel: true });
    expect(menor.menorQueAnterior).toBe(true);
    expect(faltandoNaMaquina({ bem_id: "m1" }, 0, menor, { horasOpcionais: true })).toEqual(["maquinas.0.inicial"]);
    const certa = contaDaMaquina({ bem_id: "m1", leitura_inicial: "105", inicial_mexida: true, leitura_final: "120" }, leitura, { inicialEditavel: true });
    expect(certa.uso).toBe(15);
    // A inicial que veio sozinha de outra data (a pessoa não mexeu) segue a última hora da data escolhida.
    const veioSozinha = contaDaMaquina({ bem_id: "m1", leitura_inicial: "80", leitura_final: "120" }, leitura, { inicialEditavel: true });
    expect(veioSozinha.inicial).toBe(100);
    expect(veioSozinha.menorQueAnterior).toBe(false);
    expect(veioSozinha.uso).toBe(20);
    // O formulário antigo (sem as opções) continua pedindo o horímetro.
    expect(faltandoNaMaquina({ bem_id: "m1", leitura_final: "" }, 0, contaDaMaquina({ bem_id: "m1", leitura_final: "" }, leitura))).toContain("maquinas.0.final");
  });
});

describe("lista de atividades", () => {
  const AVULSAS = [
    { id: "av1", area_id: "a1", area_nome: "PASTO 1", tipo_atividade_id: "t1", tipo_atividade_nome: "ROÇADA", data: "2026-12-05", quantidade: 4, medido_em: "HA", produtos: [], maquinas: [], mao_de_obra: [] },
    { id: "av2", area_id: null, area_nome: "", centro_custo_id: "cc1", centro_custo_nome: "OFICINA", tipo_atividade_id: "t2", tipo_atividade_nome: "MANUTENÇÃO", data: "2026-12-06", quantidade: 2, medido_em: "HORA", produtos: [], maquinas: [], mao_de_obra: [] },
  ];

  it("filtro Todas / Com áreas / Sem áreas, a etiqueta do pasto ou do centro e '+ Lançar atividade' no fim", async () => {
    mocks.avulsos = AVULSAS;
    comCliente(<LancarAtividade />);
    await waitFor(() => expect(screen.getAllByTestId("atividade-lancada")).toHaveLength(2));
    const filtro = screen.getByRole("radiogroup", { name: "Filtro das lançadas" });
    expect(within(filtro).getAllByRole("radio").map((r) => r.textContent)).toEqual(["Todas", "Com áreas", "Sem áreas"]);
    expect(screen.getAllByTestId("atividade-lancada-etiqueta").map((e) => e.textContent).sort()).toEqual(["OFICINA", "PASTO 1"]);
    expect(screen.getAllByTestId("atividade-lancada-etiqueta").find((e) => e.textContent === "OFICINA")?.className).toContain("is-centro");
    fireEvent.click(within(filtro).getByRole("radio", { name: "Sem áreas" }));
    expect(screen.getAllByTestId("atividade-lancada").map((b) => b.textContent)).toEqual([expect.stringMatching(/MANUTENÇÃO.*OFICINA/)]);
    fireEvent.click(within(filtro).getByRole("radio", { name: "Com áreas" }));
    expect(screen.getAllByTestId("atividade-lancada").map((b) => b.textContent)).toEqual([expect.stringMatching(/ROÇADA.*PASTO 1/)]);
    fireEvent.click(screen.getByTestId("atividade-lista-lancar"));
    expect(await screen.findByTestId("atividade-onde")).toBeTruthy();
  });

  it("editar um lançamento sem áreas: o centro de custo fica travado e não há o segmento", async () => {
    mocks.avulsos = AVULSAS;
    comCliente(<LancarAtividade />);
    await waitFor(() => expect(screen.getAllByTestId("atividade-lancada")).toHaveLength(2));
    fireEvent.click(screen.getAllByTestId("atividade-lancada").find((b) => b.textContent?.includes("OFICINA")));
    fireEvent.click(await screen.findByRole("button", { name: "Editar" }));
    await screen.findByTestId("atividade-lancar");
    expect(screen.getByTestId("atividade-centro-custo-travado").textContent).toMatch(/OFICINA/);
    expect(screen.queryByTestId("atividade-onde")).toBeNull();
    expect(screen.queryByTestId("atividade-usar-falta")).toBeNull();
  });
});
