/**
 * Rebanho por pasto × categoria, ETAPA 2 — a tela "Entrada de animais" (antigo Cadastro de Lotes).
 *
 * Prova, no front:
 *  - o formulário manda `linhas` (uma por categoria) no POST e NUNCA um nome digitado (o rótulo é automático);
 *  - na compra, as contas aparecem na hora (quebra de peso, preço, custo por cabeça/@/kg) e vão no POST;
 *  - o atalho QUARENTENA preenche o identificador;
 *  - mais de uma categoria numa fazenda sem o rebanho por lançamentos: a recusa 409 do servidor é mostrada clara;
 *  - a lista mostra o rótulo da entrada no lugar do nome e o número da entrada;
 *  - a lista do pasto soma o mesmo grupo (pasto × categoria) vindo de entradas diferentes.
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, fireEvent, cleanup, act, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const CATEGORIAS = [
  { id: "cm-garrote", empresa_id: "emp-1", nome: "GARROTE", sexo: "Macho", idade_minima_meses: 13, idade_maxima_meses: 24 },
  { id: "cm-novilha", empresa_id: "emp-1", nome: "NOVILHA", sexo: "Fêmea", idade_minima_meses: 13, idade_maxima_meses: 24 },
];

const serviceMock = {
  listarLotes: vi.fn(),
  listarIdsDeLotesComRegistros: vi.fn(),
  criarLote: vi.fn(),
  atualizarLote: vi.fn(),
  excluirLotes: vi.fn(),
  consultarExclusaoDeLotes: vi.fn(),
  consultarCorrecaoEntrada: vi.fn(),
  corrigirEntradaDoLote: vi.fn(),
};
vi.mock("@/services/loteCadastroService", async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    ...Object.fromEntries(Object.keys(serviceMock).map((k) => [k, (...a) => serviceMock[k](...a)])),
    listarCategoriasManejoAtivas: vi.fn(async () => CATEGORIAS),
    listarFornecedores: vi.fn(async () => [{ id: "f1", empresa_id: "emp-1", nome: "FAZ. BOA VISTA", cidade: "Rio Verde", estado: "GO", tipos: ["fornecedor"] }]),
    listarAreasAtivas: vi.fn(async () => []),
  };
});
vi.mock("@/services/loteManejoService", () => new Proxy({}, { get: () => vi.fn() }));
vi.mock("@/hooks/useEmpresaSelecionadaId", () => ({ useEmpresaSelecionadaId: () => "emp-1" }));
vi.mock("@/hooks/useSetorAreas", () => ({
  default: () => ({
    setores: [{ id: "s1", nome: "SETOR 1" }],
    areas: [{ id: "a1", nome: "PASTO 4", setor_id: "s1" }],
    getAreasBySetor: () => [{ id: "a1", nome: "PASTO 4", setor_id: "s1" }],
  }),
}));
vi.mock("@/services/mapaCacheService", () => ({ refreshMapaCacheEntry: vi.fn().mockResolvedValue(undefined), refreshMapaCacheEntryDetalhado: vi.fn().mockResolvedValue({ dados: null, origem: "rede", erro: null }) }));
const notify = vi.hoisted(() => ({ notifySuccess: vi.fn(), notifyWarning: vi.fn(), notifyError: vi.fn(), notifyExclusoesEmpilhadas: vi.fn() }));
vi.mock("@/lib/maikeNotify", () => notify);
vi.mock("@/components/common/RegistroAnexosDialog", () => ({ default: () => null }));

afterEach(() => {
  cleanup();
  vi.resetModules();
});
beforeEach(() => {
  localStorage.removeItem("cadastro_lotes_form_layout_config");
  for (const fn of Object.values(serviceMock)) fn.mockReset();
  for (const fn of Object.values(notify)) fn.mockReset();
  serviceMock.listarIdsDeLotesComRegistros.mockResolvedValue(new Set());
  serviceMock.listarLotes.mockResolvedValue([]);
});

const renderForm = async (props = {}) => {
  const { default: FormularioLote } = await import("@/components/lotes/FormularioLote.jsx");
  const onSubmit = vi.fn();
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <FormularioLote visualVariant="base1" variant="embedded" toolbarActions readOnly={false} onSubmit={onSubmit} onCancel={() => {}} initialData={null} isEditing={false} {...props} />
    </QueryClientProvider>,
  );
  return { onSubmit };
};

/**
 * Toque como no navegador: o campo tocado recebe o foco antes do clique. Só com o clique, o foco ficava solto e a lista
 * anterior, ao fechar, puxava o foco de volta para o campo dela; a lista recém-aberta fechava sozinha.
 */
const tocar = (campo) => act(async () => {
  campo.focus();
  fireEvent.click(campo);
});
/**
 * Escolhe uma opção de um AutocompleteGenerico pelo campo (input) e o texto da opção. Se a opção já está na lista
 * aberta, escolhe na hora (como sempre). Se ainda não apareceu — a lista de áreas depende do setor escolhido logo antes
 * e, com a máquina carregada (CI), chegava depois do clique —, espera ela aparecer.
 */
const escolher = async (input, opcao) => {
  await tocar(input);
  const item = screen.queryByRole("option", { name: opcao }) ?? (await screen.findByRole("option", { name: opcao }));
  await act(async () => fireEvent.click(item));
};
/** D-PROD-555: escolha curta (Tipo de entrada, Forma do preço) é o seletor do sistema, sem pesquisa: abre pelo campo. */
const escolherNaLista = async (rotulo, opcao) => {
  await tocar(screen.getByRole("combobox", { name: rotulo }));
  const item = screen.queryByRole("option", { name: opcao }) ?? (await screen.findByRole("option", { name: opcao }));
  await act(async () => fireEvent.click(item));
};
const salvar = () => fireEvent.submit(/** @type {HTMLFormElement} */ (document.getElementById("formulario-lote-base1")));

/** Preenche o cabeçalho (pasto de destino e tipo) e as linhas dadas. */
const preencher = async ({ tipo = "INVENTÁRIO", linhas = [] } = {}) => {
  await escolher(screen.getByPlaceholderText(/^BUSCAR SETOR\.\.\.$/i), "SETOR 1");
  await escolher(screen.getByPlaceholderText(/^BUSCAR ÁREA\.\.\.$/i), "PASTO 4");
  // espera a lista de categorias carregar
  await waitFor(() => expect(screen.getAllByPlaceholderText(/^BUSCAR CATEGORIA\.\.\.$/i).length).toBeGreaterThan(0));
  for (let i = 0; i < linhas.length; i += 1) {
    if (i > 0) fireEvent.click(screen.getByRole("button", { name: "+ Incluir categoria" }));
    const l = linhas[i];
    await escolher(screen.getAllByPlaceholderText(/^BUSCAR CATEGORIA\.\.\.$/i)[i], l.categoria);
    fireEvent.change(screen.getByLabelText(`Cabeças da linha ${i + 1}`), { target: { value: l.cabecas } });
    if (l.peso) fireEvent.change(screen.getByLabelText(`Peso de chegada da linha ${i + 1}`), { target: { value: l.peso } });
  }
  fireEvent.click(screen.getByRole("tab", { name: "Motivo" }));
  await escolherNaLista("Tipo de entrada", tipo);
};

describe("Entrada de animais — cabeçalho + linhas (uma por categoria)", () => {
  it("D-PROD-555: Tipo de entrada é escolha curta, sem pesquisa e com a seta do seletor", async () => {
    await renderForm();
    fireEvent.click(screen.getByRole("tab", { name: "Motivo" }));
    expect(screen.queryByPlaceholderText(/^BUSCAR MOTIVO\.\.\.$/i)).toBeNull();
    const campo = screen.getByRole("combobox", { name: "Tipo de entrada" });
    expect(campo.classList.contains("b1-select-btn")).toBe(true);
  });

  it("sem campo de nome: o rótulo é automático e só de leitura; o número aparece como Nº da entrada", async () => {
    await renderForm();
    expect(screen.queryByPlaceholderText(/^NOME DO LOTE$/i)).toBeNull();
    expect(screen.queryByText("Descrição")).toBeNull();
    const rotulo = screen.getByTestId("rotulo-da-entrada");
    expect(rotulo.readOnly).toBe(true);
    // nova, sem tipo ainda: "Entrada · {data de hoje}"
    expect(rotulo.value).toMatch(/^Entrada · \d{2}\/\d{2}\/\d{4}$/);
    cleanup();
    await renderForm({ initialData: { id: "e1", numero_entrada: "17", tipo: "Compra", fornecedor_nome: "FAZ. BOA VISTA", data_entrada: "2026-08-10", rotulo: "Compra · FAZ. BOA VISTA · 10/08/2026", quantidade_entrada: 10, quantidade_cabecas: 10 }, isEditing: true, readOnly: true });
    expect(screen.getByTestId("rotulo-da-entrada").value).toBe("Compra · FAZ. BOA VISTA · 10/08/2026");
    expect(screen.getByText("Nº da entrada")).toBeTruthy();
  });

  it("manda `linhas` no POST (duas categorias), com o total e sem nome", async () => {
    const { onSubmit } = await renderForm();
    await preencher({ linhas: [{ categoria: "GARROTE", cabecas: "30", peso: "280,5" }, { categoria: "NOVILHA", cabecas: "12" }] });
    salvar();
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    const payload = onSubmit.mock.calls[0][0];
    expect(payload).not.toHaveProperty("nome");
    expect(payload.area_destino_id).toBe("a1");
    expect(payload.tipo).toBe("Inventário");
    expect(payload.quantidade_cabecas).toBe(42);
    expect(payload.linhas).toEqual([
      expect.objectContaining({ categoria_manejo_id: "cm-garrote", categoria_manejo_nome: "GARROTE", sexo: "Macho", cabecas: 30, peso_medio_kg: 280.5, peso_origem_medio_kg: null }),
      expect.objectContaining({ categoria_manejo_id: "cm-novilha", categoria_manejo_nome: "NOVILHA", sexo: "Fêmea", cabecas: 12, peso_medio_kg: null }),
    ]);
    expect(payload.linhas[0].categoria).toBeTruthy();
    // fora da compra, nada da compra vai junto
    for (const c of ["preco_forma", "preco_valor", "valor_comissao", "valor_outras_despesas", "divisor_arroba"]) expect(payload).not.toHaveProperty(c);
  });

  it("linha sem categoria ou com cabeças inválidas: erro na linha, nada é enviado", async () => {
    const { onSubmit } = await renderForm();
    await preencher({ linhas: [] });
    fireEvent.click(screen.getByRole("tab", { name: "Geral" }));
    fireEvent.change(screen.getByLabelText("Cabeças da linha 1"), { target: { value: "10.5" } });
    salvar();
    await waitFor(() => expect(screen.getByText(/Nada foi salvo/)).toBeTruthy());
    expect(screen.getByLabelText("Cabeças da linha 1").getAttribute("aria-invalid")).toBe("true");
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("incluir e tirar linhas: no mínimo uma", async () => {
    await renderForm();
    expect(screen.getByRole("button", { name: "Tirar a linha 1" }).disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "+ Incluir categoria" }));
    expect(screen.getAllByTestId("linha-da-entrada")).toHaveLength(2);
    fireEvent.click(screen.getByRole("button", { name: "Tirar a linha 2" }));
    expect(screen.getAllByTestId("linha-da-entrada")).toHaveLength(1);
  });

  it("entrada gravada: as linhas aparecem só para leitura (o servidor não edita linhas)", async () => {
    const gravada = {
      id: "e9", numero_entrada: "9", tipo: "Compra", data_entrada: "2026-10-01", quantidade_entrada: 50, quantidade_cabecas: 50,
      setor_id: "s1", area_destino_id: "a1", area_atual_id: "a1",
      linhas: [
        { ordem: 0, categoria: "GARROTE", sexo: "Macho", categoria_manejo_id: "cm-garrote", categoria_manejo_nome: "GARROTE", cabecas: 40, peso_medio_kg: 290, peso_origem_medio_kg: 300, raca: "NELORE", idade_media_meses: 18 },
        { ordem: 1, categoria: "NOVILHA", sexo: "Fêmea", categoria_manejo_id: "cm-novilha", categoria_manejo_nome: "NOVILHA", cabecas: 10, peso_medio_kg: 245, peso_origem_medio_kg: 250, raca: null, idade_media_meses: null },
      ],
    };
    const { onSubmit } = await renderForm({ initialData: gravada, isEditing: true });
    const linhas = within(screen.getByTestId("linhas-da-entrada"));
    expect(linhas.getAllByTestId("linha-da-entrada")).toHaveLength(2);
    expect(linhas.queryByRole("textbox")).toBeNull();
    expect(linhas.queryByRole("button", { name: "+ Incluir categoria" })).toBeNull();
    expect(linhas.getByText(/^NELORE$/i)).toBeTruthy();
    salvar();
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty("linhas");
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty("nome");
  });
});

describe("Entrada de animais — compra", () => {
  it("contas na hora (quebra de peso, preço por @, custo com despesas) e o POST leva a forma, o valor e o divisor", async () => {
    const { onSubmit } = await renderForm();
    await preencher({ tipo: "COMPRA", linhas: [{ categoria: "GARROTE", cabecas: "40", peso: "290" }, { categoria: "NOVILHA", cabecas: "10", peso: "245" }] });
    // peso na origem: só na compra
    fireEvent.click(screen.getByRole("tab", { name: "Geral" }));
    fireEvent.change(screen.getByLabelText("Peso na origem da linha 1"), { target: { value: "300" } });
    fireEvent.change(screen.getByLabelText("Peso na origem da linha 2"), { target: { value: "250" } });
    fireEvent.click(screen.getByRole("tab", { name: "Motivo" }));
    // GTA vazio: aviso
    expect(screen.getByTestId("aviso-sem-gta")).toBeTruthy();
    await escolherNaLista("Forma do preço", "POR @");
    fireEvent.change(screen.getByLabelText("Valor do preço (R$)"), { target: { value: "310" } });
    fireEvent.change(screen.getByLabelText("Frete (R$)"), { target: { value: "1000" } });
    expect(screen.getByLabelText("Divisor da @ (kg)").value).toBe("30");

    const contas = within(screen.getByTestId("contas-da-compra"));
    const conta = (chave) => /** @type {HTMLElement} */ (screen.getByTestId("contas-da-compra").querySelector(`[data-conta="${chave}"]`)).textContent;
    expect(contas.getByText("Quebra de peso")).toBeTruthy();
    // origem 40×300 + 10×250 = 14.500 kg; chegada 40×290 + 10×245 = 14.050 kg → 450 kg (3,10%)
    expect(conta("quebra")).toMatch(/450,0 kg \(3,10%\)/);
    expect(conta("preco_total")).toMatch(/R\$ 149\.833,33/);
    expect(conta("custo_total")).toMatch(/R\$ 150\.833,33/);
    expect(conta("por_cabeca")).toMatch(/R\$ 2\.996,67 \/ R\$ 3\.016,67/);
    // muda o divisor: as contas mudam na hora
    fireEvent.change(screen.getByLabelText("Divisor da @ (kg)"), { target: { value: "15" } });
    expect(conta("arrobas")).toMatch(/966,67/);

    fireEvent.click(screen.getByRole("tab", { name: "Identificação" }));
    salvar();
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    const payload = onSubmit.mock.calls[0][0];
    expect(payload).toMatchObject({ tipo: "Compra", preco_forma: "por_arroba", preco_valor: 310, valor_frete: 1000, divisor_arroba: 15 });
    expect(payload.linhas.map((l) => l.peso_origem_medio_kg)).toEqual([300, 250]);
    expect(payload).not.toHaveProperty("nome");
  });

  it('preço digitado "3.200" por cabeça vale três mil e duzentos, na conta da tela e no que é gravado', async () => {
    const { onSubmit } = await renderForm();
    await preencher({ tipo: "COMPRA", linhas: [{ categoria: "GARROTE", cabecas: "100", peso: "290" }] });
    await escolherNaLista("Forma do preço", "POR CABEÇA");
    fireEvent.change(screen.getByLabelText("Valor do preço (R$)"), { target: { value: "3.200" } });
    fireEvent.change(screen.getByLabelText("Frete (R$)"), { target: { value: "1.250,50" } });
    expect(/** @type {HTMLElement} */ (screen.getByTestId("contas-da-compra").querySelector('[data-conta="preco_total"]')).textContent).toMatch(/R\$ 320\.000,00/);
    fireEvent.click(screen.getByRole("tab", { name: "Identificação" }));
    salvar();
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ preco_valor: 3200, valor_frete: 1250.5 });
  });

  it("duplicar uma compra gravada com 3 casas não multiplica por mil: o campo abre com vírgula e volta igual", async () => {
    const origem = {
      _isDuplicate: true, tipo: "Compra", fornecedor_id: "f1", fornecedor_nome: "FAZ. X", cidade_origem: "X", estado_origem: "MT", setor_id: "s1", area_destino_id: "a1",
      sistema_produtivo: "Cria", data_entrada: "2026-08-10", preco_forma: "por_kg", preco_valor: "12.500", valor_frete: 1.125, valor_comissao: "0.300", divisor_arroba: 30,
      linhas: [{ categoria: "Garrote", categoria_manejo_id: "cm-garrote", categoria_manejo_nome: "GARROTE", sexo: "Macho", cabecas: 10, peso_medio_kg: 320.125, peso_origem_medio_kg: "325.500" }],
    };
    const { onSubmit } = await renderForm({ initialData: origem });
    expect(screen.getByLabelText("Peso de chegada da linha 1").value).toBe("320,125");
    fireEvent.click(screen.getByRole("tab", { name: "Motivo" }));
    expect(["Valor do preço (R$)", "Frete (R$)", "Comissão (R$)"].map((r) => screen.getByLabelText(r).value)).toEqual(["12,5", "1,125", "0,3"]);
    fireEvent.click(screen.getByRole("tab", { name: "Identificação" }));
    salvar();
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    const payload = onSubmit.mock.calls[0][0];
    expect(payload).toMatchObject({ preco_valor: 12.5, valor_frete: 1.125, valor_comissao: 0.3, divisor_arroba: 30 });
    expect(payload.linhas[0]).toMatchObject({ peso_medio_kg: 320.125, peso_origem_medio_kg: 325.5 });
  });

  it("QUARENTENA na chegada: o atalho preenche o identificador (nome QUARENTENA, sigla Q)", async () => {
    const { onSubmit } = await renderForm();
    await preencher({ linhas: [{ categoria: "GARROTE", cabecas: "5" }] });
    fireEvent.click(screen.getByRole("tab", { name: "Identificação" }));
    fireEvent.click(screen.getByRole("button", { name: "Quarentena na chegada" }));
    expect(screen.getByPlaceholderText("Ex.: Confinamento").value).toBe("QUARENTENA");
    expect(screen.getByPlaceholderText("Ex.: CF").value).toBe("Q");
    salvar();
    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0]).toMatchObject({ identificador_nome: "QUARENTENA", identificador_sigla: "Q" });
  });
});

describe("Entrada de animais — lista e menu", () => {
  it("a coluna de nome mostra o RÓTULO da entrada; registro sem rótulo da cópia local ganha o mesmo rótulo calculado", async () => {
    const { COLUNAS_DISPONIVEIS } = await import("@/components/lotes/TabelaLotes");
    const { default: campoEngine } = await import("@/services/campoEngine");
    expect(COLUNAS_DISPONIVEIS.find((c) => c.id === "nome").label).toBe("Entrada");
    expect(COLUNAS_DISPONIVEIS.find((c) => c.id === "codigo").label).toBe("Nº da entrada");
    const coluna = COLUNAS_DISPONIVEIS.find((c) => c.id === "nome");
    expect(campoEngine.getValorCampo({ nome: "LOTE VELHO", rotulo: "Compra · FAZ. BOA VISTA · 10/08/2026" }, coluna, {})).toBe("Compra · FAZ. BOA VISTA · 10/08/2026");
    expect(campoEngine.getValorCampo({ nome: "LOTE VELHO", tipo: "Ajuste", numero_entrada: "3", data_entrada: "2026-08-10" }, coluna, {})).toBe("Ajuste · Nº 3 · 10/08/2026");
    expect(campoEngine.getValorCampo({ numero_entrada: "3" }, COLUNAS_DISPONIVEIS.find((c) => c.id === "codigo"), {})).toBe("3");
  });

  it("a tela e o menu chamam 'Entrada de animais'; a rota continua CadastroLotes", async () => {
    const { DEFAULT_MENU } = await import("@/lib/menuConfig");
    const menu = JSON.stringify(DEFAULT_MENU);
    expect(menu).toContain('"title":"Entrada de animais","url":"CadastroLotes"');
    expect(menu).not.toContain('"title":"Lotes","url":"CadastroLotes"');
  });
});

describe("Lista do pasto: o mesmo grupo (pasto × categoria) de entradas diferentes numa linha só", () => {
  const pos = (id, cab, peso, extra = {}) => ({
    id, nome: `LOTE ${id}`, categoria: "GARROTE", sexo: "Macho", cab, peso, partCab: cab, partUA: null, gravidade: 0,
    situacao: { rotulo: "Em dia", tom: "ok" }, subicone: null, valores: {}, textos: { meta: `${cab} cb · GARROTE`, pesoKg: `${peso} kg` },
    ident: { sigla: "", identificador: "", identificadorCor: null, catManejo: "GARROTE" }, raw: { categoria_manejo_id: "cm-garrote" }, ...extra,
  });

  it("somarPorCategoria: soma as cabeças, peso médio ponderado; identificador diferente é outro grupo", async () => {
    const { somarPorCategoria } = await import("@/domain/rebanho/somaPorCategoria");
    const grupos = somarPorCategoria([
      pos("1", 30, 300),
      pos("2", 10, 260),
      pos("3", 5, 200, { ident: { sigla: "Q", identificador: "QUARENTENA", identificadorCor: null, catManejo: "GARROTE" } }),
      pos("4", 8, 180, { categoria: "NOVILHA", sexo: "Fêmea", raw: { categoria_manejo_id: "cm-novilha" } }),
    ]);
    expect(grupos.map((g) => [g.posicoes.map((p) => p.id), g.cab])).toEqual([[["1", "2"], 40], [["3"], 5], [["4"], 8]]);
    expect(grupos[0].peso).toBeCloseTo((30 * 300 + 10 * 260) / 40, 6);
    expect(grupos[0].principal.id).toBe("1");
  });

  it("Vista Resumo da aba Lotes: duas posições 'Pasto 4 · Garrote' aparecem numa linha com 40 cab; tocar abre a maior", async () => {
    const { PastoCtx } = await import("@/components/mapa/detalhes-lote/pastoContexto");
    const { VistaResumo } = await import("@/components/mapa/detalhes-lote/VistaResumo");
    const empurrar = vi.fn();
    const modelo = {
      area: { nome: "PASTO 4" },
      lotes: [pos("1", 30, 300), pos("2", 10, 260), pos("4", 8, 180, { nome: "LOTE 4", categoria: "NOVILHA", sexo: "Fêmea", raw: { categoria_manejo_id: "cm-novilha" } })],
      resumo: { cab: "48", pesoMedio: "—", pesoMedioProjetado: "—", uaHa: "—", kgPvHa: "—" },
      totais: {},
    };
    render(
      <PastoCtx.Provider value={/** @type {any} */ ({ modelo, dados: { areaId: "a1", areaNome: "PASTO 4" }, empurrar, modo: "desktop" })}>
        <VistaResumo />
      </PastoCtx.Provider>,
    );
    const lista = screen.getByRole("list", { name: "Lotes do pasto" });
    const itens = within(lista).getAllByRole("listitem");
    expect(itens).toHaveLength(2);
    expect(lista.textContent).toContain("40 cab · 2 entradas");
    // D-PROD-593: o nome do lote aparece sem tudo em maiúsculas ("Lote 4").
    expect(lista.textContent).not.toMatch(/lote 1/i);
    expect(lista.textContent).toContain("Lote 4");
    fireEvent.click(within(itens.find((i) => i.textContent.includes("2 entradas"))).getByRole("button"));
    expect(empurrar).toHaveBeenCalledWith({ tipo: "lote", loteId: "1" });
  });
});
