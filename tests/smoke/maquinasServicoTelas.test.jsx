/**
 * Máquinas do serviço — as telas principais no desenho aprovado: render, testIds, textos e o que cada uma envia
 * (lançar o dia, receita da calda com os depósitos só dos produtos, "+1 calda igual", adicionar máquina, deslocamento,
 * a lista das máquinas no serviço) e o saldo do tanque. Sem rede. Dados sintéticos.
 */
import React from "react";
import { describe, expect, it, vi, afterEach, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

if (!window.matchMedia) {
  window.matchMedia = (query) => ({ matches: false, media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false });
}

const { lerLeituraDaMaquina } = vi.hoisted(() => ({ lerLeituraDaMaquina: vi.fn() }));
/** Sem resposta (como sem internet): vale o que o serviço já sabe. */
const semResposta = () => new Promise(() => {});
beforeEach(() => void lerLeituraDaMaquina.mockImplementation(semResposta));
vi.mock("@/services/tarefaCadastroService", async (orig) => ({ ...(await orig()), lerLeituraDaMaquina }));

const {
  TelaLancarDia,
  TelaReceita,
  TelaInsumos,
  TelaAdicionarMaquina,
  TelaDeslocamento,
  MaquinasEmAndamento,
  saldoDoTanque,
  deslocamentoAberto,
  tipoDoRegistro,
} = await import("@/components/lancar-atividade/maquinas-servico");

const OP = {
  maquinas: [{ id: "m1", rotulo: "TRATOR 1", detalhe: "Horímetro" }, { id: "m2", rotulo: "TRATOR 2", detalhe: "Horímetro" }],
  implementos: [{ id: "", rotulo: "NENHUM", detalhe: "Só a máquina" }, { id: "i1", rotulo: "PULVERIZADOR", detalhe: "Implemento" }],
  pessoas: [{ id: "usuario:u1", rotulo: "ANA LIMA" }, { id: "f1", rotulo: "JOAO SOUZA" }],
};
const ITEM = { id: "ms1", servico_id: "s1", bem_id: "m1", implemento_bem_id: "i1", operador_id: "usuario:u1", operador_nome: "ANA LIMA" };
const HOJE = "2026-12-10";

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

afterEach(() => cleanup());

describe("máquinas do serviço — telas", () => {
  it("Lançar o dia: traz a última leitura, cobra a área (ou a parada) e grava o dia", () => {
    const onGravar = vi.fn();
    comCliente(
      <TelaLancarDia item={ITEM} ultimoFinal={1200} falta={14} op={OP} cadastro={{ medidor_tipo: "HORIMETRO" }} sub="PASTO 1" hoje={HOJE} enviando={false} erro={null} onGravar={onGravar} onVoltar={() => {}} />,
    );
    expect(screen.getByTestId("atividade-tela-lancar-dia")).toBeTruthy();
    expect(screen.getByText("Faltam 14 ha do pasto neste serviço.")).toBeTruthy();
    expect(/** @type {HTMLInputElement} */ (screen.getByTestId("dia-inicial")).value).toBe("1200");

    fireEvent.click(screen.getByRole("button", { name: "Gravar o dia" }));
    expect(onGravar).not.toHaveBeenCalled();
    expect(screen.getByText("Informe a área feita, ou marque que parou.")).toBeTruthy();

    fireEvent.change(screen.getByTestId("dia-final"), { target: { value: "1100" } });
    fireEvent.change(screen.getByTestId("dia-area"), { target: { value: "5,5" } });
    fireEvent.click(screen.getByRole("button", { name: "Gravar o dia" }));
    expect(onGravar).not.toHaveBeenCalled();
    expect(screen.getByText("A leitura final tem que ser maior que a inicial.")).toBeTruthy();

    fireEvent.change(screen.getByTestId("dia-final"), { target: { value: "1208" } });
    fireEvent.click(screen.getByRole("button", { name: "Gravar o dia" }));
    expect(onGravar).toHaveBeenCalledTimes(1);
    expect(onGravar.mock.calls[0][0]).toMatchObject({
      tipo: "dia", data: HOJE, operador_id: "usuario:u1", operador_nome: "ANA LIMA", horimetro_final: "1208", area_feita: "5,5", parou: false, implemento_bem_id: "i1",
    });
  });

  it("Lançar o dia: a leitura inicial é a vigente da máquina na data, também a de fora deste serviço; a digitada fica", async () => {
    lerLeituraDaMaquina.mockImplementation(async (_bem, data) => ({ leitura_inicial: { leitura: data === HOJE ? "1230.0000" : "1190.0000", data } }));
    const onGravar = vi.fn();
    comCliente(
      <TelaLancarDia item={ITEM} ultimoFinal={1200} falta={null} op={OP} cadastro={{ medidor_tipo: "HORIMETRO" }} sub="" hoje={HOJE} enviando={false} erro={null} onGravar={onGravar} onVoltar={() => {}} />,
    );
    const inicial = () => /** @type {HTMLInputElement} */ (screen.getByTestId("dia-inicial")).value;
    await waitFor(() => expect(inicial()).toBe("1230"));
    expect(lerLeituraDaMaquina).toHaveBeenCalledWith("m1", HOJE, null);
    fireEvent.change(screen.getByTestId("dia-area"), { target: { value: "5" } });
    fireEvent.change(screen.getByTestId("dia-final"), { target: { value: "1225" } });
    fireEvent.click(screen.getByRole("button", { name: "Gravar o dia" }));
    expect(onGravar).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId("dia-final"), { target: { value: "1238" } });
    fireEvent.click(screen.getByRole("button", { name: "Gravar o dia" }));
    expect(onGravar.mock.calls[0][0]).toMatchObject({ horimetro_inicial: "1230", horimetro_final: "1238" });
    fireEvent.change(screen.getByTestId("dia-inicial"), { target: { value: "1231" } });
    expect(inicial()).toBe("1231");
  });

  it("Lançar o dia: parou sem área pede o que aconteceu", () => {
    const onGravar = vi.fn();
    comCliente(<TelaLancarDia item={ITEM} ultimoFinal={null} falta={null} op={OP} cadastro={null} sub="" hoje={HOJE} enviando={false} erro={null} onGravar={onGravar} onVoltar={() => {}} />);
    fireEvent.click(screen.getByRole("switch", { name: "Parou ou deu problema" }));
    fireEvent.click(screen.getByRole("button", { name: "Gravar o dia" }));
    expect(onGravar).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId("dia-motivo-parada"), { target: { value: "chuva" } });
    fireEvent.click(screen.getByRole("button", { name: "Gravar o dia" }));
    expect(onGravar.mock.calls[0][0]).toMatchObject({ parou: true, motivo_parada: "chuva", area_feita: "" });
  });

  it("Receita da calda: a lista de depósitos só tem os que têm todos os produtos", async () => {
    const produtos = [
      { id: "p1", nome: "Herbicida", unidade_estoque: "L", locais_estoque_ids: ["d1", "d2"] },
      { id: "p2", nome: "Adjuvante", unidade_estoque: "L", locais_estoque_ids: ["d2"] },
    ];
    const depositos = [{ id: "d1", nome: "Sede" }, { id: "d2", nome: "Retiro" }, { id: "d3", nome: "Galpão" }];
    const ultima = { volume_l: "2000", local_estoque_id: "d2", produtos: [{ produto_id: "p1", quantidade: "1.5", unidade: "L" }, { produto_id: "p2", quantidade: "0.2", unidade: "L" }] };
    const onGravar = vi.fn();
    comCliente(
      <TelaReceita termo="calda" ultima={ultima} produtos={produtos} depositos={depositos} deposito0="d2" capacidade={2000} hoje={HOJE} sub="" enviando={false} erro={null} onVoltar={() => {}} onGravar={onGravar} />,
    );
    expect(screen.getByTestId("atividade-tela-receita")).toBeTruthy();
    fireEvent.click(screen.getByTestId("receita-deposito"));
    const lista = await screen.findByTestId("receita-deposito-lista");
    expect(within(lista).queryByText(/retiro/i)).toBeTruthy();
    expect(within(lista).queryByText(/sede/i)).toBeNull();
    expect(within(lista).queryByText(/galpão/i)).toBeNull();
  });

  it("Insumos: com calda anterior, \"+1 calda igual\" repete a receita do mesmo depósito", () => {
    const registros = [
      { id: "r1", tipo: "calda", maquina_servico_id: "ms1", implemento_bem_id: "i1", data: "2026-12-09", volume_l: "2000", local_estoque_id: "d2", produtos: [{ produto_id: "p1", produto_nome: "HERBICIDA", quantidade: "1.5", unidade: "L" }] },
    ];
    const onGravar = vi.fn();
    comCliente(
      <TelaInsumos
        item={ITEM}
        servicoId="s1"
        nomeDoServico={() => "ROÇADA"}
        registros={registros}
        escala={[ITEM]}
        op={OP}
        implementosCadastro={[{ id: "i1", nome: "Pulverizador", capacidade_tanque_l: "2000" }]}
        produtos={[]}
        depositos={[{ id: "d2", nome: "Retiro" }]}
        hoje={HOJE}
        sub=""
        enviando={false}
        erro={null}
        onGravar={onGravar}
        onVoltar={() => {}}
      />,
    );
    expect(screen.getByTestId("atividade-tela-calda")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "+1 calda igual" }));
    expect(onGravar).toHaveBeenCalledTimes(1);
    expect(onGravar.mock.calls[0][0]).toMatchObject({
      tipo: "calda", volume_l: "2000", local_estoque_id: "d2", implemento_bem_id: "i1", data: HOJE,
      produtos: [{ produto_id: "p1", produto_nome: "HERBICIDA", quantidade: "1.5", unidade: "L" }],
    });
    expect(onGravar.mock.calls[0][1]).toBeNull();
  });

  it("Adicionar máquina: cobra máquina e responsável e entrega a escolha", async () => {
    const onConfirmar = vi.fn();
    comCliente(<TelaAdicionarMaquina sub="PASTO 1" op={OP} onConfirmar={onConfirmar} onVoltar={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Adicionar" }));
    expect(onConfirmar).not.toHaveBeenCalled();
    await escolher("andamento-maquina", "TRATOR 2");
    await escolher("andamento-responsavel", "JOAO SOUZA");
    fireEvent.click(screen.getByRole("button", { name: "Adicionar" }));
    expect(onConfirmar).toHaveBeenCalledWith(expect.objectContaining({ bem_id: "m2", operador_id: "f1", operador_nome: "JOAO SOUZA" }));
  });

  it("Deslocamento aberto: \"Fechar\" manda o id e a hora do fim", () => {
    const onGravar = vi.fn();
    const aberto = { id: "dl1", tipo: "deslocamento", data: HOJE, hora_inicio: "07:00", hora_fim: null };
    comCliente(<TelaDeslocamento item={ITEM} aberto={aberto} op={OP} sub="" hoje={HOJE} enviando={false} erro={null} onGravar={onGravar} onVoltar={() => {}} />);
    expect(screen.getByText("Fechar deslocamento")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
    expect(onGravar).toHaveBeenCalledWith(expect.objectContaining({ fechar: true, id: "dl1" }));
    expect(onGravar.mock.calls[0][0].horaFim).toMatch(/^\d{2}:\d{2}$/);
  });

  it("Deslocamento da máquina com odômetro: pede a leitura em km na saída e fecha pela leitura da chegada (D-PROD-643)", () => {
    const cadastro = { id: "m1", medidor_tipo: "ODOMETRO" };
    const abrir = vi.fn();
    comCliente(<TelaDeslocamento item={ITEM} aberto={null} op={OP} cadastro={cadastro} sub="" hoje={HOJE} enviando={false} erro={null} onGravar={abrir} onVoltar={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Abrir" }));
    expect(abrir).not.toHaveBeenCalled();
    expect(screen.getByText("Informe a leitura do odômetro.")).toBeTruthy();
    cleanup();

    const fechar = vi.fn();
    const aberto = { id: "dl2", tipo: "deslocamento", data: HOJE, hora_inicio: null, hora_fim: null, horimetro_inicial: "1000", horimetro_final: null };
    comCliente(<TelaDeslocamento item={ITEM} aberto={aberto} op={OP} cadastro={cadastro} sub="" hoje={HOJE} enviando={false} erro={null} onGravar={fechar} onVoltar={() => {}} />);
    const campo = screen.getByLabelText(/Odômetro na chegada \(km\)/);
    fireEvent.change(campo, { target: { value: "990" } });
    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
    expect(fechar).not.toHaveBeenCalled();
    expect(screen.getByText("A leitura da chegada não pode ser menor que a da saída.")).toBeTruthy();
    fireEvent.change(campo, { target: { value: "1050" } });
    fireEvent.click(screen.getByRole("button", { name: "Fechar" }));
    expect(fechar).toHaveBeenCalledWith(expect.objectContaining({ fechar: true, id: "dl2", leituraFim: "1050" }));
  });

  it("Saíram do serviço: a máquina que saiu continua na lista, com a data da saída (D-PROD-643)", () => {
    comCliente(<MaquinasEmAndamento titulo="Saíram do serviço" itens={[{ ...ITEM, ativo: false, saiu_em: `${HOJE}T10:00:00.000Z` }]} diario={[]} op={OP} podeLancar={false} onAbrir={() => {}} onAdicionar={() => {}} />);
    expect(screen.getByText("Saíram do serviço")).toBeTruthy();
    expect(screen.getByTestId("atividade-maquina-do-servico").textContent).toContain("Saiu em");
    expect(screen.queryByText("Adicionar outra máquina")).toBeNull();
  });

  it("Máquinas no serviço: a linha de cada máquina, o deslocamento aberto e o botão de adicionar", () => {
    const onAbrir = vi.fn();
    const onAdicionar = vi.fn();
    const diario = [
      { id: "x1", tipo: "dia", maquina_servico_id: "ms1", data: "2026-12-08", horimetro_inicial: "100", horimetro_final: "104", area_feita: "3" },
      { id: "x2", maquina_servico_id: "ms1", data: "2026-12-09", horimetro_inicial: "104", horimetro_final: "110", area_feita: "4.5" },
      { id: "x3", tipo: "deslocamento", maquina_servico_id: "ms1", data: HOJE, hora_inicio: "07:00", hora_fim: null },
    ];
    comCliente(<MaquinasEmAndamento itens={[ITEM]} diario={diario} op={OP} podeLancar onAbrir={onAbrir} onAdicionar={onAdicionar} />);
    const linha = screen.getByTestId("atividade-maquina-do-servico");
    expect(linha.textContent).toMatch(/TRATOR 1 \+ PULVERIZADOR/i);
    expect(linha.textContent).toContain("Em deslocamento desde 07:00");
    expect(linha.textContent).toContain("2 dias");
    expect(linha.textContent).toMatch(/7,5 ha/);
    fireEvent.click(linha);
    expect(onAbrir).toHaveBeenCalledWith(ITEM);
    fireEvent.click(screen.getByTestId("andamento-add-maquina"));
    expect(onAdicionar).toHaveBeenCalled();
  });

  it("saldo do tanque: a sobra vira saldo, o uso tira e a transferência passa de um implemento ao outro", () => {
    const escala = [{ id: "ms1", servico_id: "s1" }, { id: "ms2", servico_id: "s2" }];
    const registros = [
      { id: "1", tipo: "sobra", maquina_servico_id: "ms1", implemento_bem_id: "i1", litros: "300", data: "2026-12-01" },
      { id: "2", tipo: "uso_sobra", maquina_servico_id: "ms1", implemento_bem_id: "i1", litros: "100", data: "2026-12-02" },
      { id: "3", tipo: "transferencia", maquina_servico_id: "ms1", implemento_bem_id: "i1", destino_implemento_id: "i2", origem_servico_id: "s1", litros: "50", data: "2026-12-03" },
    ];
    expect(saldoDoTanque("i1", registros, escala)).toEqual({ saldo: 150, origemServicoId: "s1" });
    expect(saldoDoTanque("i2", registros, escala)).toEqual({ saldo: 50, origemServicoId: "s1" });
    expect(saldoDoTanque("", registros, escala)).toEqual({ saldo: 0, origemServicoId: null });
    expect(deslocamentoAberto([{ tipo: "deslocamento", hora_inicio: "07:00", hora_fim: "08:00" }])).toBeNull();
  });

  it("o diário como o servidor devolve (tipo insumos): o subtipo sai dos campos e o saldo do tanque é o mesmo", () => {
    const escala = [{ id: "ms1", servico_id: "s1" }];
    const nulos = { volume_l: null, destino_implemento_id: null, motivo: null, origem_servico_id: null, produtos: [] };
    const registros = [
      { ...nulos, id: "1", tipo: "insumos", maquina_servico_id: "ms1", implemento_bem_id: "i1", litros: "300.0000", data: "2026-12-01" },
      { ...nulos, id: "2", tipo: "insumos", maquina_servico_id: "ms1", implemento_bem_id: "i1", litros: "100.0000", origem_servico_id: "s1", data: "2026-12-02" },
      { ...nulos, id: "3", tipo: "insumos", maquina_servico_id: "ms1", implemento_bem_id: "i1", litros: "50.0000", origem_servico_id: "s1", destino_implemento_id: "i2", data: "2026-12-03" },
      { ...nulos, id: "4", tipo: "insumos", maquina_servico_id: "ms1", implemento_bem_id: "i1", litros: "20.0000", origem_servico_id: "s1", motivo: "DESCARTE: VENCEU", data: "2026-12-04" },
      { ...nulos, id: "5", tipo: "insumos", maquina_servico_id: "ms1", implemento_bem_id: "i1", litros: "30.0000", origem_servico_id: "s1", motivo: "VAZOU", data: "2026-12-05" },
      { ...nulos, id: "6", tipo: "insumos", maquina_servico_id: "ms1", implemento_bem_id: "i1", volume_l: "2000.0000", produtos: [{ produto_id: "p1", quantidade: "1.5000", unidade: "L" }], data: "2026-12-06" },
      { ...nulos, id: "7", tipo: "insumos", maquina_servico_id: "ms1", implemento_bem_id: "i1", produtos: [{ produto_id: "p2", quantidade: "40.0000", unidade: "KG" }], data: "2026-12-07" },
    ];
    expect(registros.map(tipoDoRegistro)).toEqual(["sobra", "uso_sobra", "transferencia", "descarte", "perda", "calda", "carga"]);
    expect(saldoDoTanque("i1", registros, escala)).toEqual({ saldo: 100, origemServicoId: "s1" });
    expect(saldoDoTanque("i2", registros, escala)).toEqual({ saldo: 50, origemServicoId: "s1" });
    expect(tipoDoRegistro({ tipo: "abastecimento", produtos: [{ produto_id: "p9" }] })).toBe("abastecimento");
  });
});
