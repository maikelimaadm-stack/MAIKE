// @vitest-environment jsdom
/**
 * D-PROD-567 — Rebanho e manejo (PR de configuração).
 *
 *  R1. Data dos manejos = hoje no fuso da FAZENDA, com o limite em hoje da fazenda (sem dia futuro).
 *  R2. Morte e Saída: quantidade só inteira, > 0 e até o total; inválida avisa e não envia (D-PROD-538 nas linhas).
 *  R3. Saída: rendimento só com linhas que têm vivo E carcaça; destino obrigatório; carcaça maior que o vivo barrada.
 *  R4. Início: GMD médio de todo o rebanho (não só das 4 maiores categorias), pelas cabeças com GMD.
 *  R5. Início: a linha dos 30 dias põe o X pela data e só chama de "hoje" o dia de hoje.
 *  R8. Escolha do pasto: a pesquisa procura em todos os setores; pasto de setor fora da lista fica em "Outros".
 */
import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

import FormularioMorte from "@/components/lotes/FormularioMorte";
import FormularioAbate, { carcacaMaiorQueVivo, rendimentoDaSaida } from "@/components/lotes/FormularioAbate";
import { cabecasDigitadasNaLinha, conferirQuantidadesMarcadas } from "@/components/lotes/LancLotePadrao";
import { conferirDataDoManejo, fusoDaEmpresaNaLista } from "@/components/lotes/hojeDaFazenda";
import { pastosDaEscolha, SETOR_OUTROS } from "@/components/lotes/EscolhaPasto";
import { hojeNoFuso } from "@/lib/diaCivil";
import {
  caminhoDaSerie,
  gmdMedioDoRebanho,
  periodoDaVariacao,
  pesoPorCategoria,
  rotuloDoUltimoPonto,
} from "@/domain/inicio/resumoInicio";

vi.mock("@/services/empresaService", () => ({ listEmpresas: vi.fn(async () => [{ id: "emp-1", fuso_horario: "America/Cuiaba" }]) }));

const LOTES = [
  { id: "l1", categoria: "Boi 25 a 36 meses", sexo: "Macho", quantidade_cabecas: 150 },
  { id: "l2", categoria: "Vaca + 36 meses", sexo: "Fêmea", quantidade_cabecas: 40 },
];
const enviar = () => fireEvent.submit(document.querySelector("form"));

/** 0h30 em Brasília = 23h30 da véspera em Cuiabá. */
const MEIA_NOITE_E_MEIA_BRASILIA = new Date("2026-12-12T03:30:00Z");

const comFazenda = (ui) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  qc.setQueryData(["empresas"], [{ id: "emp-1", fuso_horario: "America/Cuiaba" }]);
  return render(<QueryClientProvider client={qc}>{ui}</QueryClientProvider>);
};

beforeEach(() => {
  window.localStorage.setItem("empresa_selecionada_id", "emp-1");
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.localStorage.clear();
});

describe("R1 — data dos manejos no fuso da fazenda", () => {
  it("o hoje de Cuiabá às 0h30 de Brasília é a véspera", () => {
    expect(hojeNoFuso("America/Sao_Paulo", MEIA_NOITE_E_MEIA_BRASILIA)).toBe("2026-12-12");
    expect(hojeNoFuso("America/Cuiaba", MEIA_NOITE_E_MEIA_BRASILIA)).toBe("2026-12-11");
  });

  it("o fuso vem da empresa selecionada na lista de empresas", () => {
    const lista = [{ id: "emp-1", fuso_horario: "America/Cuiaba" }, { id: "emp-2", fuso_horario: "" }];
    expect(fusoDaEmpresaNaLista(lista, "emp-1")).toBe("America/Cuiaba");
    expect(fusoDaEmpresaNaLista(lista, "emp-2")).toBeNull();
    expect(fusoDaEmpresaNaLista(null, "emp-1")).toBeNull();
  });

  it("dia futuro (depois de hoje da fazenda) e data vazia recusam", () => {
    expect(conferirDataDoManejo("2026-12-12", "2026-12-11")).toMatch(/depois de hoje/);
    expect(conferirDataDoManejo("", "2026-12-11")).toMatch(/Informe a data/);
    expect(conferirDataDoManejo("2026-12-11", "2026-12-11")).toBeNull();
    expect(conferirDataDoManejo("2026-12-01", "2026-12-11")).toBeNull();
  });

  it("Morte abre e envia com o dia de Cuiabá, não o do aparelho", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(MEIA_NOITE_E_MEIA_BRASILIA);
    const onSubmit = vi.fn();
    comFazenda(<FormularioMorte lote={LOTES} onSubmit={onSubmit} onCancel={vi.fn()} />);
    // D-PROD-569: a causa é campo de escolha (menu suspenso).
    await act(async () => { fireEvent.click(screen.getByLabelText(/^Causa/)); });
    // Espera a opção FORA do `act`: dentro dele, a busca desliga o ambiente de teste e qualquer redesenho vira aviso.
    const opcaoDaLista = await screen.findByRole("option", { name: "Doença" });
    await act(async () => { fireEvent.click(opcaoDaLista); });
    fireEvent.click(screen.getByRole("checkbox", { name: "Baixar Boi 25 a 36 meses" }));
    fireEvent.change(screen.getByLabelText("Quantidade de Boi 25 a 36 meses"), { target: { value: "2" } });
    await act(async () => { await Promise.resolve(); });
    enviar();
    await waitFor(() => expect(onSubmit).toHaveBeenCalled());
    expect(onSubmit.mock.calls[0][0].data_ocorrencia).toBe("2026-12-11");
  });

  it("os formulários do rebanho não usam mais o dia do aparelho", async () => {
    const { readFileSync } = await import("node:fs");
    for (const arq of [
      "FormularioMorte", "FormularioAbate", "FormularioNascimento", "FormularioPesagem",
      "FormularioMudancaCategoria", "FormularioMovimentacaoLote", "IdentificadorGrupoForm", "FormularioLote",
    ]) {
      const fonte = readFileSync(`src/components/lotes/${arq}.jsx`, "utf8");
      expect(fonte, arq).not.toMatch(/getTodayLocalDate|toLocaleDateString\("sv-SE"\)/);
      expect(fonte, arq).toMatch(/hojeDaFazenda/);
    }
  });
});

describe("R2 — Morte e Saída não cortam quantidade em silêncio", () => {
  it("o campo da linha só aceita inteiro de 0 até o total", () => {
    expect(cabecasDigitadasNaLinha("", 10)).toBe("");
    expect(cabecasDigitadasNaLinha("7", 10)).toBe("7");
    expect(cabecasDigitadasNaLinha("2.5", 10)).toBeNull();
    expect(cabecasDigitadasNaLinha("1e1", 10)).toBeNull();
    expect(cabecasDigitadasNaLinha("-1", 10)).toBeNull();
    expect(cabecasDigitadasNaLinha("11", 10)).toBeNull();
  });

  it("linha marcada sem quantidade, zero ou acima do total recusa com aviso", () => {
    const g = { chave: "a", nome: "BOI", total: 10 };
    expect(conferirQuantidadesMarcadas([], () => "").erro).toMatch(/Marque/);
    expect(conferirQuantidadesMarcadas([g], () => "").erro).toMatch(/Informe a quantidade de BOI/);
    expect(conferirQuantidadesMarcadas([g], () => "0").erro).toMatch(/maior que zero/);
    expect(conferirQuantidadesMarcadas([g], () => "2.5").erro).toMatch(/inteiro/);
    expect(conferirQuantidadesMarcadas([g], () => "11").erro).toMatch(/passa do total/);
    expect(conferirQuantidadesMarcadas([g], () => "3").validos).toEqual([{ grupo: g, quantidade: 3 }]);
  });

  it("Morte: digitar 2.5 não troca o campo; linha marcada vazia não envia", async () => {
    const onSubmit = vi.fn();
    render(<FormularioMorte lote={LOTES} onSubmit={onSubmit} onCancel={vi.fn()} />);
    // D-PROD-569: a causa é campo de escolha (menu suspenso).
    await act(async () => { fireEvent.click(screen.getByLabelText(/^Causa/)); });
    const opcaoDaLista = await screen.findByRole("option", { name: "Doença" });
    await act(async () => { fireEvent.click(opcaoDaLista); });
    fireEvent.click(screen.getByRole("checkbox", { name: "Baixar Boi 25 a 36 meses" }));
    const campo = screen.getByLabelText("Quantidade de Boi 25 a 36 meses");
    fireEvent.change(campo, { target: { value: "2.5" } });
    expect(/** @type {HTMLInputElement} */ (campo).value).toBe("1");
    fireEvent.change(campo, { target: { value: "" } });
    enviar();
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe("R3 — Saída: rendimento, destino e carcaça", () => {
  it("rendimento só com as linhas que têm vivo e carcaça (e carcaça até o vivo)", () => {
    expect(rendimentoDaSaida([{ vivo: "1000", carcaca: "550" }, { vivo: "1000", carcaca: "" }])).toBeCloseTo(55, 5);
    expect(rendimentoDaSaida([{ vivo: "1000", carcaca: "" }])).toBeNull();
    expect(rendimentoDaSaida([{ vivo: "500", carcaca: "600" }, { vivo: "1000", carcaca: "520" }])).toBeCloseTo(52, 5);
    expect(carcacaMaiorQueVivo({ vivo: "500", carcaca: "600" })).toBe(true);
    expect(carcacaMaiorQueVivo({ vivo: "500", carcaca: "" })).toBe(false);
  });

  it("sem destino não envia; carcaça maior que o vivo aparece na linha e não envia", () => {
    const onSubmit = vi.fn();
    render(<FormularioAbate lote={LOTES} onSubmit={onSubmit} onCancel={vi.fn()} />);
    fireEvent.click(screen.getByRole("checkbox", { name: "Saída de Boi 25 a 36 meses" }));
    fireEvent.change(screen.getByLabelText("Quantidade de Boi 25 a 36 meses"), { target: { value: "2" } });
    enviar();
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(/Vivo total/), { target: { value: "900" } });
    fireEvent.change(screen.getByLabelText(/Carcaça/), { target: { value: "950" } });
    expect(screen.getByTestId("abate-carcaca-maior").textContent).toMatch(/Carcaça maior que o peso vivo/);
    expect(screen.queryByTestId("abate-rendimento")).toBeNull();
    enviar();
    expect(onSubmit).not.toHaveBeenCalled();
  });
});

describe("R4 — GMD médio do Início com todas as categorias", () => {
  const grupo = (nome, cab, gmd) => ({
    categoria_manejo_nome: nome,
    quantidade_cabecas: cab,
    projecao_peso: { disponivel: true, peso_kg: 400, gmd_hoje_kg: gmd },
  });
  it("6 categorias: entram todas, pesadas pelas cabeças com GMD", () => {
    const itens = [
      grupo("A", 100, 1), grupo("B", 90, 1), grupo("C", 80, 1), grupo("D", 70, 1),
      grupo("E", 10, 0.2), grupo("F", 10, 0.2),
      // Na mesma categoria, só parte das cabeças tem GMD: as sem GMD não pesam na média.
      { categoria_manejo_nome: "A", quantidade_cabecas: 50, projecao_peso: { disponivel: true, peso_kg: 400, gmd_hoje_kg: null } },
    ];
    expect(pesoPorCategoria(itens)).toHaveLength(4);
    const esperado = (340 * 1 + 20 * 0.2) / 360;
    expect(gmdMedioDoRebanho(itens)).toBeCloseTo(esperado, 10);
    expect(gmdMedioDoRebanho([])).toBeNull();
  });
});

describe("R5 — linha dos 30 dias", () => {
  it("o X é pela data: a leitura que falhou deixa o espaço dela", () => {
    const pontos = [
      { data: "2026-11-12", total: 100 },
      { data: "2026-11-27", total: 110 },
      { data: "2026-12-12", total: 120 },
    ];
    const d = caminhoDaSerie(pontos, { largura: 300, altura: 60 });
    expect(d?.coords.map((c) => c.x)).toEqual([0, 150, 300]);
    const comFalha = caminhoDaSerie([pontos[0], { data: "2026-11-17", total: 105 }, pontos[2]], { largura: 300, altura: 60 });
    expect(comFalha?.coords.map((c) => c.x)).toEqual([0, 50, 300]);
  });

  it('"hoje" só quando o último ponto é hoje; senão o dia real', () => {
    expect(rotuloDoUltimoPonto({ data: "2026-12-12" }, "2026-12-12")).toBe("hoje");
    expect(rotuloDoUltimoPonto({ data: "2026-12-07" }, "2026-12-12")).toBe("7 de dez");
  });

  it("a variação diz o intervalo real", () => {
    expect(periodoDaVariacao([{ data: "2026-11-12" }, { data: "2026-12-12" }])).toBe(" no mês");
    expect(periodoDaVariacao([{ data: "2026-11-12" }, { data: "2026-12-07" }])).toBe(" em 25 dias");
    expect(periodoDaVariacao([{ data: "2026-12-12" }])).toBeNull();
  });
});

describe("R8 — pesquisa do pasto em todos os setores", () => {
  const setores = [{ id: "s1", nome: "Norte" }, { id: "s2", nome: "Sul" }];
  const areas = [
    { id: "a1", nome: "Pasto 1", setor_id: "s1" },
    { id: "a2", nome: "Pasto 2", setor_id: "s2" },
    { id: "a3", nome: "Pasto 3", setor_id: "s-inativo", setor_nome: "Velho" },
  ];
  it("sem texto: só o setor marcado; o setor fora da lista vira 'Outros'", () => {
    const r = pastosDaEscolha({ setores, areas, setorId: "s1", busca: "" });
    expect(r.lista.map((p) => p.area.id)).toEqual(["a1"]);
    expect(r.setoresDaFolha.map((s) => s.nome)).toEqual(["Norte", "Sul", "Outros"]);
    expect(pastosDaEscolha({ setores, areas, setorId: SETOR_OUTROS, busca: "" }).lista.map((p) => p.area.id)).toEqual(["a3"]);
  });

  it("com texto: procura em todos e mostra o setor ao lado", () => {
    const r = pastosDaEscolha({ setores, areas, setorId: "s1", busca: "pasto" });
    expect(r.lista.map((p) => p.rotulo)).toEqual(["Pasto 1 · Norte", "Pasto 2 · Sul", "Pasto 3 · Velho"]);
    expect(pastosDaEscolha({ setores, areas, setorId: "s1", busca: "2" }).lista.map((p) => p.area.id)).toEqual(["a2"]);
  });
});
