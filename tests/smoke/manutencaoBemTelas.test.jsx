/**
 * D-PROD-644 — as telas da MANUTENÇÃO DO BEM (com peças) e do PLANO DE PREVENTIVA: abre, lista (planos com a
 * situação, manutenções), lança (com peças: o depósito só dos que têm o produto, a unidade em lista), corrige (só o
 * que mudou), conclui, exclui (com confirmação) e as permissões (sem criar não há "Lançar manutenção" nem "Novo
 * plano"; sem editar não há "Corrigir"/"Concluir"; sem excluir não há "Excluir"). Sem rede. Dados sintéticos.
 */
import React from "react";
import { describe, expect, it, vi, afterEach, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup, within, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mocks = vi.hoisted(() => ({
  manutencoes: /** @type {any[]} */ ([]),
  planos: /** @type {any[]} */ ([]),
  lancar: vi.fn(async () => ({ id: "nova" })),
  corrigir: vi.fn(async () => ({ id: "m1" })),
  concluir: vi.fn(async () => ({ id: "m1" })),
  excluir: vi.fn(async () => ({ id: "m1" })),
  criarPlano: vi.fn(async () => ({ id: "p9" })),
  alterarPlano: vi.fn(async () => ({ id: "p1" })),
  excluirPlano: vi.fn(async () => ({ id: "p1" })),
  confirmar: vi.fn(async () => true),
  opcoes: vi.fn(async (/** @type {string} */ recurso) => { if (recurso !== "responsaveis") throw new Error(recurso); return { itens: [{ id: "u1", nome: "Carlos" }, { id: "u2", nome: "Bia" }] }; }),
}));

vi.mock("@/lib/maikeNotify", async (orig) => ({ ...(await orig()), notifySuccess: vi.fn(), notifyInfo: vi.fn(), notifyError: vi.fn() }));
vi.mock("@/lib/maikeConfirmar", async (orig) => ({ ...(await orig()), confirmarExclusao: mocks.confirmar }));
vi.mock("@/services/parceiroService", async (orig) => ({
  ...(await orig()),
  listarParceirosPagina: vi.fn(async () => ({ items: [{ id: "o1", nome: "Oficina Central" }] })),
}));
vi.mock("@/services/bemPatrimonialService", async (orig) => ({ ...(await orig()), listarOpcoesBem: mocks.opcoes }));
vi.mock("@/apis/tarefas/manutencaoBemNativePort", async (orig) => ({
  ...(await orig()),
  listarManutencoesDoBem: vi.fn(async () => mocks.manutencoes),
  listarPlanosDoBem: vi.fn(async () => mocks.planos),
  lancarManutencaoDoBem: mocks.lancar,
  corrigirManutencaoDoBem: mocks.corrigir,
  concluirManutencaoDoBem: mocks.concluir,
  excluirManutencaoDoBem: mocks.excluir,
  criarPlanoDoBem: mocks.criarPlano,
  alterarPlanoDoBem: mocks.alterarPlano,
  excluirPlanoDoBem: mocks.excluirPlano,
}));

if (!window.matchMedia) {
  window.matchMedia = (query) => ({ matches: false, media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false });
}

const { ManutencaoDoBem } = await import("@/components/manutencao-bem");
const { default: TelaLancarManutencaoBem } = await import("@/components/manutencao-bem/TelaLancarManutencaoBem");
const { default: TelaPlanoManutencao } = await import("@/components/manutencao-bem/TelaPlanoManutencao");
const { corpoDaManutencao } = await import("@/apis/tarefas/manutencaoBemNativePort");

const HOJE = "2027-06-12";
const BEM = { id: "b1", nome: "TRATOR 01", medidor_tipo: "HORIMETRO", medidor_unidade: "h" };
const PRODUTOS = [
  { id: "p1", nome: "Filtro de óleo", unidade_estoque: "UN", locais_estoque_ids: ["d2"] },
  { id: "p2", nome: "Óleo do motor", unidade_estoque: "L", locais_estoque_ids: ["d1", "d3"] },
];
const DEPOSITOS = [{ id: "d1", nome: "Sede" }, { id: "d2", nome: "Oficina" }, { id: "d3", nome: "Retiro" }];
const TUDO = { ver: true, criar: true, editar: true, excluir: true };
const MANUT_ABERTA = {
  id: "m1", bem_id: "b1", tipo: "CORRETIVA", descricao: "TROCA DA MANGUEIRA", data: "2027-06-10", situacao: "ABERTA", data_conclusao: null,
  leitura: "1100.0000", medidor_unidade: "h", oficina_id: null, horas_parada: "6.0000", valor_mao_de_obra: "150.50", valor_terceiro: null,
  custo_pecas: "80.00", custo_total: "230.50", plano_id: null, observacao: null, usuario_nome: "ANA",
  itens: [{ produto_id: "p1", produto_nome: "FILTRO DE ÓLEO", local_estoque_id: "d2", local_estoque_nome: "OFICINA", unidade: "UN", quantidade: "2.0000", custo: "80.00" }],
};
const PLANOS = [
  { id: "pl1", nome: "Troca de óleo", intervalo_medidor: "250.0000", intervalo_dias: 180, medidor_unidade: "h", faltam_medidor: "10.0000", faltam_dias: null, situacao: "PROXIMO", ativo: true },
  { id: "pl2", nome: "Graxa", intervalo_medidor: null, intervalo_dias: 30, faltam_medidor: null, faltam_dias: "-3", situacao: "VENCIDO", ativo: true },
];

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

const abrir = (/** @type {Partial<React.ComponentProps<typeof ManutencaoDoBem>>} */ props = {}) =>
  comCliente(
    <ManutencaoDoBem bem={BEM} fazenda="e1" hoje={HOJE} produtos={PRODUTOS} depositos={DEPOSITOS} permissoes={TUDO} maquinaServicoId="ms1" onVoltar={() => {}} {...props} />,
  );

beforeEach(() => {
  mocks.manutencoes = [MANUT_ABERTA];
  mocks.planos = PLANOS;
  Object.values(mocks).forEach((m) => (typeof m === "function" && "mockClear" in m ? m.mockClear() : null));
});
afterEach(() => cleanup());

describe("manutenção do bem — lista e permissões", () => {
  it("abre com os planos (vencido primeiro, com a situação) e as manutenções; aviso de manutenção aberta", async () => {
    abrir();
    expect(await screen.findByTestId("tela-manutencoes-bem")).toBeTruthy();
    const planos = await screen.findAllByTestId("plano-linha");
    expect(planos[0].textContent).toMatch(/GRAXA.*Vencido/);
    expect(planos[0].textContent).toMatch(/passou 3 dias/);
    expect(planos[1].textContent).toMatch(/TROCA DE ÓLEO.*Próximo/);
    expect(planos[1].textContent).toMatch(/A cada 250 h ou 180 dias · faltam 10 h/);
    const linha = screen.getByTestId("manutencao-linha");
    expect(linha.textContent).toMatch(/10\/06\/2027 · Corretiva.*Aberta/);
    expect(linha.textContent).toMatch(/1 peça/);
    expect(screen.getByTestId("manutencao-aberta-aviso").textContent).toMatch(/1 manutenção aberta/);
    expect(screen.getByRole("button", { name: "Lançar manutenção" })).toBeTruthy();
    expect(screen.getByTestId("plano-novo")).toBeTruthy();
  });

  it("sem criar: sem 'Lançar manutenção' nem 'Novo plano'; sem editar e excluir: o plano não abre", async () => {
    abrir({ permissoes: { ver: true, criar: false, editar: false, excluir: false } });
    await screen.findAllByTestId("plano-linha");
    expect(screen.queryByRole("button", { name: "Lançar manutenção" })).toBeNull();
    expect(screen.queryByTestId("plano-novo")).toBeNull();
    expect(screen.getAllByTestId("plano-linha")[0].tagName).toBe("DIV");
  });

  it("o detalhe: Concluir e Corrigir com editar, Excluir com excluir (confirma e exclui)", async () => {
    abrir();
    fireEvent.click(await screen.findByTestId("manutencao-linha"));
    const detalhe = await screen.findByTestId("tela-manutencao-detalhe");
    expect(detalhe.textContent).toMatch(/1\.100 h/);
    expect(detalhe.textContent).toMatch(/R\$\s*230,50/);
    expect(within(detalhe).getByTestId("manutencao-detalhe-peca").textContent).toMatch(/FILTRO DE ÓLEO.*OFICINA.*2 UN/);
    expect(screen.getByRole("button", { name: "Concluir" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Corrigir" })).toBeTruthy();
    fireEvent.click(screen.getByTestId("manutencao-excluir"));
    await waitFor(() => expect(mocks.excluir).toHaveBeenCalledWith("m1"));
    expect(mocks.confirmar).toHaveBeenCalled();
  });

  it("o detalhe sem editar e sem excluir: só leitura", async () => {
    abrir({ permissoes: { ver: true, criar: false, editar: false, excluir: false } });
    fireEvent.click(await screen.findByTestId("manutencao-linha"));
    await screen.findByTestId("tela-manutencao-detalhe");
    expect(screen.queryByRole("button", { name: "Concluir" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Corrigir" })).toBeNull();
    expect(screen.queryByTestId("manutencao-excluir")).toBeNull();
  });

  it("concluir manda a data de conclusão e a leitura", async () => {
    abrir();
    fireEvent.click(await screen.findByTestId("manutencao-linha"));
    fireEvent.click(await screen.findByRole("button", { name: "Concluir" }));
    await screen.findByTestId("tela-concluir-manutencao");
    fireEvent.change(screen.getByTestId("concluir-leitura"), { target: { value: "1110" } });
    fireEvent.click(screen.getByRole("button", { name: "Concluir" }));
    await waitFor(() => expect(mocks.concluir).toHaveBeenCalledTimes(1));
    expect(mocks.concluir.mock.calls[0]).toEqual(["m1", expect.objectContaining({ data_conclusao: HOJE, leitura: "1110" })]);
  });

  it("corrigir manda SÓ o que mudou (as peças inteiras com operation_id)", async () => {
    abrir();
    fireEvent.click(await screen.findByTestId("manutencao-linha"));
    fireEvent.click(await screen.findByRole("button", { name: "Corrigir" }));
    await screen.findByTestId("tela-lancar-manutencao-bem");
    // A manutenção aberta não termina na correção (só por "Concluir"): sem a chave "Já terminou".
    expect(screen.queryByTestId("manutencao-terminou")).toBeNull();
    fireEvent.change(screen.getByTestId("manutencao-peca-0-quantidade"), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "Gravar" }));
    await waitFor(() => expect(mocks.corrigir).toHaveBeenCalledTimes(1));
    const [id, campos, operationId] = mocks.corrigir.mock.calls[0];
    expect(id).toBe("m1");
    expect(campos).toEqual({ itens: [{ produto_id: "p1", local_estoque_id: "d2", quantidade: "3", unidade: "UN" }] });
    expect(String(operationId)).toMatch(/^manut-/);
  });

  it("D-PROD-702: corrigir manda a versão de quando a tela abriu (outra pessoa pode ter corrigido no meio)", async () => {
    mocks.manutencoes = [{ ...MANUT_ABERTA, updatedAt: "2027-06-10T12:00:00.000Z" }];
    abrir();
    fireEvent.click(await screen.findByTestId("manutencao-linha"));
    fireEvent.click(await screen.findByRole("button", { name: "Corrigir" }));
    await screen.findByTestId("tela-lancar-manutencao-bem");
    fireEvent.change(screen.getByTestId("manutencao-peca-0-quantidade"), { target: { value: "3" } });
    fireEvent.click(screen.getByRole("button", { name: "Gravar" }));
    await waitFor(() => expect(mocks.corrigir).toHaveBeenCalledTimes(1));
    expect(mocks.corrigir.mock.calls[0][1]).toEqual({
      itens: [{ produto_id: "p1", local_estoque_id: "d2", quantidade: "3", unidade: "UN" }],
      versao_esperada: "2027-06-10T12:00:00.000Z",
    });
  });
});

describe("manutenção do bem — lançar com peças", () => {
  it("cobra tipo e o que foi feito; o depósito da peça só lista os que têm o produto; grava com a máquina do serviço", async () => {
    abrir();
    fireEvent.click(await screen.findByRole("button", { name: "Lançar manutenção" }));
    await screen.findByTestId("tela-lancar-manutencao-bem");
    fireEvent.click(screen.getByRole("button", { name: "Lançar" }));
    expect(mocks.lancar).not.toHaveBeenCalled();

    await escolher("manutencao-tipo", "CORRETIVA");
    fireEvent.change(screen.getByTestId("manutencao-descricao"), { target: { value: "troca do filtro" } });
    expect(screen.getByText(/Leitura do horímetro \(h\)/)).toBeTruthy();
    // O plano só aparece na preventiva.
    expect(screen.queryByTestId("manutencao-plano")).toBeNull();

    fireEvent.click(screen.getByTestId("manutencao-adicionar-peca"));
    await escolher("manutencao-peca-0-produto", "ÓLEO DO MOTOR");
    fireEvent.click(screen.getByTestId("manutencao-peca-0-deposito"));
    const lista = await screen.findByTestId("manutencao-peca-0-deposito-lista");
    expect(within(lista).queryByText(/sede/i)).toBeTruthy();
    expect(within(lista).queryByText(/retiro/i)).toBeTruthy();
    expect(within(lista).queryByText(/oficina/i)).toBeNull();
    fireEvent.click(/** @type {HTMLElement} */ (within(lista).getByText(/retiro/i).closest("button")));
    fireEvent.change(screen.getByTestId("manutencao-peca-0-quantidade"), { target: { value: "4,5" } });
    fireEvent.change(screen.getByTestId("manutencao-mao-de-obra"), { target: { value: "150,50" } });

    fireEvent.click(screen.getByRole("button", { name: "Lançar" }));
    await waitFor(() => expect(mocks.lancar).toHaveBeenCalledTimes(1));
    const corpo = corpoDaManutencao(mocks.lancar.mock.calls[0][0]);
    expect(corpo).toMatchObject({
      empresa_id: "e1",
      bem_id: "b1",
      maquina_servico_id: "ms1",
      tipo: "CORRETIVA",
      descricao: "troca do filtro",
      data: HOJE,
      data_conclusao: HOJE,
      valor_mao_de_obra: "150.50",
      plano_id: null,
      itens: [{ produto_id: "p2", local_estoque_id: "d3", quantidade: "4.5", unidade: "L" }],
    });
    expect(corpo.operation_id).toMatch(/^manut-/);
  });

  it("peça começada sem depósito não grava; preventiva oferece o plano", async () => {
    const onGravar = vi.fn();
    comCliente(
      <TelaLancarManutencaoBem bem={BEM} planos={PLANOS} produtos={PRODUTOS} depositos={DEPOSITOS} oficinas={null} hoje={HOJE} enviando={false} erro={null} onGravar={onGravar} onVoltar={() => {}} />,
    );
    await escolher("manutencao-tipo", "PREVENTIVA");
    expect(screen.getByTestId("manutencao-plano")).toBeTruthy();
    // Sem a lista de oficinas (sem permissão de Parceiros), o campo não aparece.
    expect(screen.queryByTestId("manutencao-oficina")).toBeNull();
    fireEvent.change(screen.getByTestId("manutencao-descricao"), { target: { value: "revisão" } });
    fireEvent.click(screen.getByTestId("manutencao-adicionar-peca"));
    await escolher("manutencao-peca-0-produto", "ÓLEO DO MOTOR"); // dois depósitos: nenhum vem escolhido
    fireEvent.change(screen.getByTestId("manutencao-peca-0-quantidade"), { target: { value: "2" } });
    fireEvent.click(screen.getByRole("button", { name: "Lançar" }));
    expect(onGravar).not.toHaveBeenCalled();
    // O filtro tem um depósito só: já vem escolhido.
    await escolher("manutencao-peca-0-produto", "FILTRO DE ÓLEO");
    fireEvent.click(screen.getByRole("button", { name: "Lançar" }));
    expect(onGravar).toHaveBeenCalledTimes(1);
    expect(onGravar.mock.calls[0][0].itens).toEqual([{ produto_id: "p1", local_estoque_id: "d2", unidade: "UN", quantidade: "2" }]);
  });

  it("bem sem medidor: sem leitura", () => {
    comCliente(
      <TelaLancarManutencaoBem bem={{ id: "b2", nome: "GRADE", medidor_tipo: null }} planos={[]} produtos={PRODUTOS} depositos={DEPOSITOS} oficinas={[]} hoje={HOJE} enviando={false} erro={null} onGravar={() => {}} onVoltar={() => {}} />,
    );
    expect(screen.queryByTestId("manutencao-leitura")).toBeNull();
  });
});

describe("plano de preventiva", () => {
  it("cobra o nome e um intervalo; grava pelo medidor e por dias", () => {
    const onGravar = vi.fn();
    comCliente(<TelaPlanoManutencao bem={BEM} hoje={HOJE} enviando={false} erro={null} onGravar={onGravar} onVoltar={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Gravar" }));
    expect(onGravar).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId("plano-nome"), { target: { value: "Troca de óleo" } });
    fireEvent.click(screen.getByRole("button", { name: "Gravar" }));
    expect(onGravar).not.toHaveBeenCalled();
    expect(screen.getByText(/Informe o intervalo em h, em dias, ou os dois/)).toBeTruthy();
    fireEvent.change(screen.getByTestId("plano-intervalo-medidor"), { target: { value: "250" } });
    fireEvent.change(screen.getByTestId("plano-intervalo-dias"), { target: { value: "180" } });
    fireEvent.click(screen.getByRole("button", { name: "Gravar" }));
    expect(onGravar).toHaveBeenCalledWith(expect.objectContaining({ nome: "Troca de óleo", intervalo_medidor: "250", intervalo_dias: "180", ultima_data: HOJE }));
  });

  it("bem sem medidor: só por dias", () => {
    comCliente(<TelaPlanoManutencao bem={{ medidor_tipo: "SEM_MEDIDOR" }} hoje={HOJE} enviando={false} erro={null} onGravar={() => {}} onVoltar={() => {}} />);
    expect(screen.queryByTestId("plano-intervalo-medidor")).toBeNull();
    expect(screen.getByTestId("plano-intervalo-dias")).toBeTruthy();
  });

  it("pela lista: novo plano cria; abrir o plano altera e exclui (com confirmação)", async () => {
    abrir();
    fireEvent.click(await screen.findByTestId("plano-novo"));
    await screen.findByTestId("tela-plano-manutencao");
    fireEvent.change(screen.getByTestId("plano-nome"), { target: { value: "Filtro de ar" } });
    fireEvent.change(screen.getByTestId("plano-intervalo-dias"), { target: { value: "90" } });
    fireEvent.click(screen.getByRole("button", { name: "Gravar" }));
    await waitFor(() => expect(mocks.criarPlano).toHaveBeenCalledTimes(1));
    expect(mocks.criarPlano.mock.calls[0][0]).toMatchObject({ empresa_id: "e1", bem_id: "b1", nome: "Filtro de ar", intervalo_dias: "90" });

    const linhas = await screen.findAllByTestId("plano-linha");
    fireEvent.click(linhas[1]);
    await screen.findByTestId("tela-plano-manutencao");
    expect(/** @type {HTMLInputElement} */ (screen.getByTestId("plano-intervalo-medidor")).value).toBe("250");
    fireEvent.click(screen.getByTestId("plano-excluir"));
    await waitFor(() => expect(mocks.excluirPlano).toHaveBeenCalledWith("pl1"));
  });
});

describe("D-PROD-870 — o responsável pela manutenção", () => {
  it("é escolhido entre os usuários e vai só o que mudou; aparece no detalhe", async () => {
    mocks.manutencoes = [{ ...MANUT_ABERTA, responsavel_usuario_id: "u1", responsavel_nome: "Carlos" }];
    abrir();
    fireEvent.click(await screen.findByTestId("manutencao-linha"));
    expect((await screen.findByTestId("manutencao-detalhe-dados")).textContent).toMatch(/Responsável.*CARLOS/);
    fireEvent.click(screen.getByRole("button", { name: "Corrigir" }));
    expect((await screen.findByTestId("manutencao-responsavel")).textContent).toMatch(/CARLOS/);
    await escolher("manutencao-responsavel", "BIA");
    fireEvent.click(screen.getByRole("button", { name: "Gravar" }));
    await waitFor(() => expect(mocks.corrigir).toHaveBeenCalled());
    expect(/** @type {any[]} */ (mocks.corrigir.mock.calls[0])[1]).toEqual({ responsavel_usuario_id: "u2" });
  });

  it("quem saiu da empresa continua à vista no que já estava gravado", async () => {
    mocks.manutencoes = [{ ...MANUT_ABERTA, responsavel_usuario_id: "u9", responsavel_nome: "Zeca" }];
    abrir();
    fireEvent.click(await screen.findByTestId("manutencao-linha"));
    fireEvent.click(await screen.findByRole("button", { name: "Corrigir" }));
    expect((await screen.findByTestId("manutencao-responsavel")).textContent).toMatch(/ZECA/);
  });

  it("sem a lista de usuários (sem permissão ou sem rede), o campo não aparece e o lançamento segue", async () => {
    mocks.opcoes.mockRejectedValueOnce(new Error("403"));
    abrir();
    await screen.findByTestId("manutencao-linha");
    fireEvent.click(screen.getByRole("button", { name: "Lançar manutenção" }));
    await screen.findByTestId("manutencao-tipo");
    expect(screen.queryByTestId("manutencao-responsavel")).toBeNull();
    expect(corpoDaManutencao({ empresa_id: "e1", bem_id: "b1", tipo: "CORRETIVA", descricao: "x", data: HOJE }).responsavel_usuario_id).toBeNull();
  });
});
