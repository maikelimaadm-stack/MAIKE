/**
 * D-PROD-643 / D-PROD-644 — o HISTÓRICO DA MÁQUINA (resumo, listas, filtro de período, custos só quando o servidor
 * manda), a CORREÇÃO e a EXCLUSÃO do diário sem estorno (só o que mudou; com permissão) e os pontos de entrada na
 * máquina do serviço (Manutenção e Histórico conforme a permissão). Sem rede. Dados sintéticos.
 */
import React from "react";
import { describe, expect, it, vi, afterEach, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup, within, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mocks = vi.hoisted(() => ({ historico: vi.fn() }));

vi.mock("@/apis/tarefas/maquinasServicoNativePort", async (orig) => ({ ...(await orig()), historicoDaMaquina: mocks.historico }));

if (!window.matchMedia) {
  window.matchMedia = (query) => ({ matches: false, media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false });
}

const { TelaHistoricoDaMaquina, permissoesDaManutencao } = await import("@/components/manutencao-bem");
const { datasDoPeriodo, fraseDoPlano } = await import("@/components/manutencao-bem/regrasDaManutencao");
const { TelaCorrigirRegistro, TelaDiaLancado, TelaLancamentosDaMaquina } = await import("@/components/lancar-atividade/maquinas-servico");
const { corpoDaCorrecaoDaManutencao, camposDoPlano } = await import("@/apis/tarefas/manutencaoBemNativePort");

const HOJE = "2027-06-30";
const OP = {
  maquinas: [{ id: "m1", rotulo: "TRATOR 1" }],
  implementos: [{ id: "", rotulo: "NENHUM" }, { id: "i1", rotulo: "PULVERIZADOR" }],
  pessoas: [{ id: "f1", rotulo: "ANA LIMA" }, { id: "f2", rotulo: "JOAO SOUZA" }],
};
const HISTORICO = {
  bem: { id: "m1", nome: "Trator 1", medidor_tipo: "HORIMETRO", medidor_unidade: "h", leitura_atual: { leitura: "1240.0000", data: "2027-06-28", origem: "DIARIO" } },
  periodo: { de: "2027-04-02", ate: HOJE },
  resumo: {
    uso: "120.0000",
    unidade: "h",
    combustivel: { litros: "960.0000", litros_por_unidade: "8.0000", custo: "5760.00" },
    manutencao: { registros: 2, horas_parada: "16.0000", custo: "640.00" },
    paradas: { registros: 1 },
    depreciacao: { meses: 3, custo: "1500.00" },
    custo: "7900.00",
    custo_unitario: "65.83",
  },
  servicos: [
    { id: "ms1", servico_id: "s1", area_nome: "PASTO 1", tipo_atividade_nome: "GRADAGEM", operador_nome: "ANA LIMA", ativo: false, entrou_em: "2027-05-01T10:00:00.000Z", saiu_em: "2027-05-03T10:00:00.000Z", servico_concluido_em: null },
    { id: "ms2", servico_id: "s2", area_nome: "PASTO 2", tipo_atividade_nome: "ROÇADA", operador_nome: "JOAO SOUZA", ativo: true, entrou_em: "2027-06-20T10:00:00.000Z", saiu_em: null, servico_concluido_em: null },
  ],
  diario: [{ id: "r1", tipo: "dia", data: "2027-06-28", operador_nome: "ANA LIMA", horimetro_inicial: "1200.0000", horimetro_final: "1240.0000", area_feita: "12.0000" }],
  lancamentos: [],
  abastecimentos: [{ id: "a1", data: "2027-06-15", produto_nome: "DIESEL S10", quantidade: "480.0000", unidade: "L", leitura: "1150.0000", custo: "2880.00" }],
  manutencoes: [{ id: "mb1", tipo: "PREVENTIVA", descricao: "TROCA DE ÓLEO", data: "2027-06-01", situacao: "CONCLUIDA", horas_parada: "4.0000", itens: [{ produto_nome: "ÓLEO" }], custo: "320.00" }],
};

const comCliente = (/** @type {React.ReactElement} */ ui) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}>{ui}</QueryClientProvider>);
};

/** Escolhe uma opção num campo de escolha (abre a lista e toca na linha). */
const escolher = async (/** @type {string} */ testId, /** @type {string} */ rotulo) => {
  fireEvent.click(screen.getByTestId(testId));
  const lista = await screen.findByTestId(`${testId}-lista`);
  const linha = within(lista).getByText(new RegExp(rotulo, "i")).closest("button");
  if (!linha) throw new Error(`sem a linha ${rotulo}`);
  fireEvent.click(linha);
};

beforeEach(() => mocks.historico.mockReset());
afterEach(() => cleanup());

describe("histórico da máquina", () => {
  it("abre com o resumo na unidade do medidor, os custos, os serviços (com os que saiu) e as listas", async () => {
    mocks.historico.mockResolvedValue(HISTORICO);
    comCliente(<TelaHistoricoDaMaquina bemId="m1" fazenda="e1" hoje={HOJE} op={OP} onVoltar={() => {}} />);
    const resumo = await screen.findByTestId("historico-resumo");
    expect(resumo.textContent).toMatch(/Horímetro atual.*1\.240 h em 28\/06\/2027/);
    expect(resumo.textContent).toMatch(/Horas trabalhadas.*120 h/);
    expect(resumo.textContent).toMatch(/960 L · 8 L\/h/);
    expect(resumo.textContent).toMatch(/2 · 16 h parada/);
    const custos = screen.getByTestId("historico-custos");
    expect(custos.textContent).toMatch(/Custo total.*R\$\s*7\.900,00/);
    expect(custos.textContent).toMatch(/Custo por h.*R\$\s*65,83 por h/);
    expect(custos.textContent).toMatch(/Depreciação \(3 meses\)/);
    const servicos = screen.getAllByTestId("historico-servico");
    expect(servicos[0].textContent).toMatch(/GRADAGEM.*Saiu/);
    expect(servicos[0].textContent).toMatch(/saiu 03\/05\/2027/);
    expect(servicos[1].textContent).toMatch(/ROÇADA.*No serviço/);
    expect(screen.getByTestId("historico-dia").textContent).toMatch(/28\/06\/2027.*ANA LIMA · 40 h/);
    expect(screen.getByTestId("historico-abastecimento").textContent).toMatch(/DIESEL S10.*480 L/);
    expect(screen.getByTestId("historico-manutencao").textContent).toMatch(/Preventiva.*Concluída.*TROCA DE ÓLEO · 1 peça · 4 h parada/);
    // O filtro padrão: os últimos 90 dias.
    expect(mocks.historico).toHaveBeenCalledWith("m1", "e1", { de: "2027-04-02", ate: HOJE });
  });

  it("sem 'ver custos' (o servidor tira os valores): nenhum R$ na tela", async () => {
    const semCusto = JSON.parse(JSON.stringify(HISTORICO));
    for (const k of ["custo", "custo_unitario"]) delete semCusto.resumo[k];
    delete semCusto.resumo.combustivel.custo;
    delete semCusto.resumo.manutencao.custo;
    delete semCusto.resumo.depreciacao.custo;
    semCusto.abastecimentos.forEach((/** @type {any} */ a) => delete a.custo);
    semCusto.manutencoes.forEach((/** @type {any} */ m) => delete m.custo);
    mocks.historico.mockResolvedValue(semCusto);
    comCliente(<TelaHistoricoDaMaquina bemId="m1" fazenda="e1" hoje={HOJE} onVoltar={() => {}} />);
    await screen.findByTestId("historico-resumo");
    expect(screen.queryByTestId("historico-custos")).toBeNull();
    expect(screen.getByTestId("tela-historico-maquina").textContent).not.toMatch(/R\$/);
  });

  it("o filtro de período relê com as datas", async () => {
    mocks.historico.mockResolvedValue(HISTORICO);
    comCliente(<TelaHistoricoDaMaquina bemId="m1" fazenda="e1" hoje={HOJE} onVoltar={() => {}} />);
    await screen.findByTestId("historico-resumo");
    await escolher("historico-periodo", "ESTE ANO");
    await waitFor(() => expect(mocks.historico).toHaveBeenLastCalledWith("m1", "e1", { de: "2027-01-01", ate: HOJE }));
    await escolher("historico-periodo", "TUDO");
    await waitFor(() => expect(mocks.historico).toHaveBeenLastCalledWith("m1", "e1", {}));
  });

  it("erro do servidor aparece na tela", async () => {
    mocks.historico.mockRejectedValueOnce(new Error("Servidor fora do ar"));
    comCliente(<TelaHistoricoDaMaquina bemId="m1" fazenda="e1" hoje={HOJE} onVoltar={() => {}} />);
    expect(await screen.findByText(/Não foi possível ler o histórico/)).toBeTruthy();
  });
});

describe("correção e exclusão do diário (sem estorno)", () => {
  const DIA = { id: "r1", tipo: "dia", data: "2027-06-28", operador_id: "f1", operador_nome: "ANA LIMA", horimetro_inicial: "1200.0000", horimetro_final: "1240.0000", area_feita: "12.0000", parou: false, observacao: null };

  it("o dia: grava só o que mudou (leitura em texto com ponto; operador com o nome)", async () => {
    const onGravar = vi.fn();
    comCliente(<TelaCorrigirRegistro registro={DIA} op={OP} cadastro={{ medidor_tipo: "HORIMETRO" }} sub="" hoje={HOJE} enviando={false} erro={null} onGravar={onGravar} onVoltar={() => {}} />);
    expect(/** @type {HTMLInputElement} */ (screen.getByTestId("corrigir-horimetro_final")).value).toBe("1240");
    fireEvent.click(screen.getByRole("button", { name: "Gravar" }));
    expect(onGravar).not.toHaveBeenCalled();
    expect(screen.getByText("Nada mudou.")).toBeTruthy();
    fireEvent.change(screen.getByTestId("corrigir-horimetro_final"), { target: { value: "1238,5" } });
    await escolher("corrigir-operador_id", "JOAO SOUZA");
    fireEvent.click(screen.getByRole("button", { name: "Gravar" }));
    expect(onGravar).toHaveBeenCalledWith({ horimetro_final: "1238.5", operador_id: "f2", operador_nome: "JOAO SOUZA" });
  });

  /** Um registro `insumos` como o servidor devolve (comoDiarioPublico): todos os campos, nulos onde não há. */
  const INSUMOS = { tipo: "insumos", data: "2027-06-28", operador_id: "f1", operador_nome: "ANA LIMA", implemento_bem_id: "i1", parou: false, observacao: null, volume_l: null, litros: null, destino_implemento_id: null, motivo: null, origem_servico_id: null, produtos: [] };
  const corrigir = (/** @type {any} */ registro, /** @type {any} */ onGravar) =>
    comCliente(<TelaCorrigirRegistro registro={registro} op={OP} cadastro={null} sub="" hoje={HOJE} enviando={false} erro={null} onGravar={onGravar} onVoltar={() => {}} />);

  it("a calda (tipo insumos com volume): volume e a quantidade de cada produto (vai a lista inteira)", () => {
    const onGravar = vi.fn();
    const calda = { ...INSUMOS, id: "r2", volume_l: "2000.0000", produtos: [{ produto_id: "p1", produto_nome: "HERBICIDA", local_estoque_id: "d1", quantidade: "1.5000", unidade: "L" }, { produto_id: "p2", produto_nome: "ADJUVANTE", local_estoque_id: "d1", quantidade: "0.2000", unidade: "L" }] };
    corrigir(calda, onGravar);
    expect(screen.getByTestId("atividade-tela-corrigir-registro").textContent).toMatch(/Corrigir: calda/);
    expect(/** @type {HTMLInputElement} */ (screen.getByTestId("corrigir-volume_l")).value).toBe("2000");
    fireEvent.change(screen.getAllByTestId("corrigir-produto-quantidade")[1], { target: { value: "0,3" } });
    fireEvent.click(screen.getByRole("button", { name: "Gravar" }));
    expect(onGravar).toHaveBeenCalledWith({ produtos: [{ produto_id: "p1", quantidade: "1.5", unidade: "L" }, { produto_id: "p2", quantidade: "0.3", unidade: "L" }] });
  });

  it("a carga (insumos com produtos, sem volume): só os produtos", () => {
    corrigir({ ...INSUMOS, id: "r3", produtos: [{ produto_id: "p1", produto_nome: "SEMENTE", local_estoque_id: "d1", quantidade: "40.0000", unidade: "KG" }] }, vi.fn());
    expect(screen.getByTestId("atividade-tela-corrigir-registro").textContent).toMatch(/Corrigir: carga do implemento/);
    expect(screen.queryByTestId("corrigir-volume_l")).toBeNull();
    expect(screen.getAllByTestId("corrigir-produto-quantidade")).toHaveLength(1);
  });

  it("sobra, uso da sobra e calda passada (insumos com litros): corrigem os litros", () => {
    const casos = [
      [{ ...INSUMOS, id: "r4", litros: "35.0000" }, /Corrigir: sobra no tanque/],
      [{ ...INSUMOS, id: "r5", litros: "35.0000", origem_servico_id: "s0" }, /Corrigir: uso da sobra/],
      [{ ...INSUMOS, id: "r6", litros: "35.0000", origem_servico_id: "s0", destino_implemento_id: "i2" }, /Corrigir: calda passada/],
    ];
    for (const [registro, titulo] of casos) {
      const onGravar = vi.fn();
      corrigir(registro, onGravar);
      expect(screen.getByTestId("atividade-tela-corrigir-registro").textContent).toMatch(/** @type {RegExp} */ (titulo));
      expect(screen.queryByTestId("corrigir-produto-quantidade")).toBeNull();
      fireEvent.change(screen.getByTestId("corrigir-litros"), { target: { value: "30" } });
      fireEvent.click(screen.getByRole("button", { name: "Gravar" }));
      expect(onGravar).toHaveBeenCalledWith({ litros: "30" });
      cleanup();
    }
  });

  it("descarte e perda (insumos com litros e motivo): litros e motivo; o descarte mantém a marca no motivo", () => {
    const onDescarte = vi.fn();
    corrigir({ ...INSUMOS, id: "r7", litros: "10.0000", origem_servico_id: "s0", motivo: "DESCARTE: SOBROU NO FIM" }, onDescarte);
    expect(screen.getByTestId("atividade-tela-corrigir-registro").textContent).toMatch(/Corrigir: descarte de calda/);
    expect(/** @type {HTMLInputElement} */ (screen.getByTestId("corrigir-motivo")).value).toBe("SOBROU NO FIM");
    fireEvent.change(screen.getByTestId("corrigir-motivo"), { target: { value: "venceu" } });
    fireEvent.click(screen.getByRole("button", { name: "Gravar" }));
    expect(onDescarte).toHaveBeenCalledWith({ motivo: "DESCARTE: VENCEU" });
    cleanup();
    const onPerda = vi.fn();
    corrigir({ ...INSUMOS, id: "r8", litros: "10.0000", origem_servico_id: "s0", motivo: "VAZOU" }, onPerda);
    expect(screen.getByTestId("atividade-tela-corrigir-registro").textContent).toMatch(/Corrigir: perda de calda/);
    fireEvent.change(screen.getByTestId("corrigir-litros"), { target: { value: "12" } });
    fireEvent.change(screen.getByTestId("corrigir-motivo"), { target: { value: "furou" } });
    fireEvent.click(screen.getByRole("button", { name: "Gravar" }));
    expect(onPerda).toHaveBeenCalledWith({ litros: "12", motivo: "FUROU" });
  });

  it("o abastecimento: o combustível vem em produtos, mas a correção é pelos litros (sem o editor de produtos)", () => {
    const onGravar = vi.fn();
    const abastecimento = { ...INSUMOS, id: "r9", tipo: "abastecimento", implemento_bem_id: null, litros: "200.0000", leitura: "1250.0000", produtos: [{ produto_id: "p9", produto_nome: "DIESEL S10", local_estoque_id: "d1", quantidade: "200.0000", unidade: "L" }] };
    corrigir(abastecimento, onGravar);
    expect(screen.queryByTestId("corrigir-produto-quantidade")).toBeNull();
    fireEvent.change(screen.getByTestId("corrigir-litros"), { target: { value: "180" } });
    fireEvent.click(screen.getByRole("button", { name: "Gravar" }));
    expect(onGravar).toHaveBeenCalledWith({ litros: "180" });
    expect(onGravar.mock.calls[0][0]).not.toHaveProperty("produtos");
  });

  it("o registro lançado: 'Corrigir' e 'Excluir o registro' só com as permissões (quem chama passa as ações)", () => {
    const { rerender } = comCliente(<TelaDiaLancado dia={DIA} op={OP} cadastro={null} produtos={[]} sub="" onVoltar={() => {}} />);
    expect(screen.queryByRole("button", { name: "Corrigir" })).toBeNull();
    expect(screen.queryByTestId("dia-excluir")).toBeNull();
    const onCorrigir = vi.fn();
    const onExcluir = vi.fn();
    rerender(
      <QueryClientProvider client={new QueryClient()}>
        <TelaDiaLancado dia={DIA} op={OP} cadastro={null} produtos={[]} sub="" onVoltar={() => {}} onCorrigir={onCorrigir} onExcluir={onExcluir} />
      </QueryClientProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Corrigir" }));
    fireEvent.click(screen.getByTestId("dia-excluir"));
    expect(onCorrigir).toHaveBeenCalledTimes(1);
    expect(onExcluir).toHaveBeenCalledTimes(1);
  });
});

describe("pontos de entrada na máquina do serviço", () => {
  const ITEM = { id: "ms1", servico_id: "s1", bem_id: "m1", implemento_bem_id: "", operador_id: "f1", operador_nome: "ANA LIMA" };
  const tela = (/** @type {Record<string, any>} */ props) =>
    comCliente(<TelaLancamentosDaMaquina item={ITEM} dias={[]} op={OP} cadastro={null} onAcao={props.onAcao || (() => {})} onTirar={() => {}} onAbrirDia={() => {}} podeLancar={false} {...props} />);

  it("com permissão: Manutenção e Histórico abrem as telas novas", () => {
    const onAcao = vi.fn();
    tela({ podeLancar: true, podeManutencao: true, podeHistorico: true, onAcao });
    fireEvent.click(screen.getByTestId("maquina-acao-manutencao"));
    fireEvent.click(screen.getByTestId("maquina-acao-historico"));
    expect(onAcao.mock.calls.map((c) => c[0])).toEqual(["manutencao", "historico"]);
  });

  it("só ver: o histórico aparece sem os lançamentos; sem permissão nenhuma, nenhum quadro", () => {
    tela({ podeHistorico: true, podeManutencao: false });
    expect(screen.getByTestId("maquina-acao-historico")).toBeTruthy();
    expect(screen.queryByTestId("maquina-acao-dia")).toBeNull();
    expect(screen.queryByTestId("maquina-acao-manutencao")).toBeNull();
    cleanup();
    tela({ podeHistorico: false, podeManutencao: false });
    expect(screen.queryByTestId("maquina-acao-historico")).toBeNull();
  });
});

describe("regras puras", () => {
  it("a permissão da manutenção espelha a guarda do servidor (Bens OU Lançar atividade)", () => {
    const deBens = { is_admin: false, permissoes_telas: [] };
    expect(permissoesDaManutencao(deBens, true)).toEqual({ ver: true, criar: true, editar: true, excluir: true });
    expect(permissoesDaManutencao(null, false)).toEqual({ ver: false, criar: false, editar: false, excluir: false });
  });

  it("o período em datas e a frase do plano", () => {
    expect(datasDoPeriodo("30", "2027-03-01")).toEqual({ de: "2027-01-31", ate: "2027-03-01" });
    expect(datasDoPeriodo("tudo", "2027-03-01")).toEqual({});
    expect(fraseDoPlano({ intervalo_medidor: "250.0000", intervalo_dias: null, medidor_unidade: "km", faltam_medidor: "-12.0000" }, "h")).toBe("A cada 250 km · passou 12 km");
  });

  it("a correção da manutenção manda só o que mudou; o plano manda dias inteiros", () => {
    const antes = { tipo: "CORRETIVA", descricao: "A", data: "2027-06-01", leitura: "10", valor_mao_de_obra: "", itens: [] };
    expect(corpoDaCorrecaoDaManutencao(antes, { ...antes })).toEqual({});
    expect(corpoDaCorrecaoDaManutencao(antes, { ...antes, leitura: "12,5", descricao: "B" })).toEqual({ descricao: "B", leitura: "12.5" });
    expect(camposDoPlano({ nome: " Óleo ", intervalo_dias: "90", intervalo_medidor: "" })).toMatchObject({ nome: "Óleo", intervalo_dias: 90, intervalo_medidor: null });
  });
});
