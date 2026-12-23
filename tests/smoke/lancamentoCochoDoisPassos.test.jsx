/**
 * D-PROD-439 — lançar suplementação em 2 passos, no formulário REAL (só a rede é de mentira).
 *
 *  2P-1. passo 1 não grava nada: "Continuar" só leva ao passo 2; o registro só sai no "Salvar novo ciclo";
 *  2P-2. recusas do passo 1 (toast): sem sobra, sobra sem destino, descarte sem motivo (fica no passo 1);
 *  2P-3. E1: grupos 39,6 + 23,2 kg/dia (fator 1), sobra medida 10 mantida, 7 dias, capacidade 600, saco 25 →
 *        18 sacos = 450 kg ("esperado da formulação"); "Usar sugestão" preenche e o payload leva a sugestão;
 *  2P-4. E2: grupo 60 kg/dia com fator 1,0833 (aprendido), sobra medida 0 → 21 sacos = 525 kg, "faltou sal: +10%";
 *  2P-5. E5: ritmo 70, fica 20, capacidade 400, saco 25 → 15 sacos = 375 kg e "o cocho não comporta 7 dias: volte em 5 dias";
 *  2P-6. E6: ritmo 62,8, fica 10, digitou 200 → "Com 200 kg dá para 3 dias";
 *  2P-7. lançamento atrasado: aviso, sem sugestão, sem "Usar sugestão" e sem "volto em"; com a quantidade,
 *        "dá para" pela data e "hoje restam ~X kg"; o payload vai sem `dias_ate_voltar` e sem a sugestão;
 *  2P-8. E4 no payload: medida 40, descarte 30 (Molhado) → `sobra_kg` = 10 (fica) e `fechamento.sobraFinal` = 40 (medida).
 *
 * Hoje da fazenda (Cuiabá): 20/11/2026. O último abastecimento do cocho: 13/11/2026, aberto.
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, act, fireEvent, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const toast = vi.hoisted(() => Object.assign(() => {}, { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }));
vi.mock("sonner", async (importOriginal) => ({ ...(await importOriginal()), toast }));

const estado = vi.hoisted(() => ({
  ponto: /** @type {any} */ (null),
  rebanho: /** @type {any[]} */ ([]),
  ultimoEvento: /** @type {any} */ (null),
}));
/** O registro único do lançamento (baixa + lançamento + fechamento): o que o formulário manda. */
const registrar = vi.hoisted(() => vi.fn());

const PRODUTO = {
  id: "prod-1", empresa_id: "emp-1", nome_produto: "SAL MINERAL", tipo_uso: "Nutrição Animal", unidade_principal_estoque: "KG", unidade_estoque: "KG", peso_por_saco_kg: 25,
  unidades_conversao: [{ id: "c1", sigla: "SACO", operacao: "MULTIPLICA", fator: "25.000000", uso_compra: true, uso_venda: true, ativa: true, equivalencia: "1 SACO = 25 KG" }],
};
const FORMULACAO = { id: "f-1", nome: "SAL MINERAL 80", tipo: "PRONTO", produto_id: "prod-1", produto_nome: "SAL MINERAL", produto_ativo: true, percentual_pv_padrao: 0.1, consumo_objetivo_g_cab_dia: null, regras: [] };
const DEPOSITO = { id: "dep-1", empresa_id: "emp-1", nome_ponto: "DEPÓSITO", categoria_ponto: "DEPOSITO", local_estoque_id: "loc-1", local_estoque_nome: "ARMAZÉM" };
const PONTO = { id: "p1", empresa_id: "emp-1", nome_ponto: "COCHO 1", categoria_ponto: "COCHO", area_vinculada_ids: ["area-a"], deposito_origem_id: "dep-1", produto_padrao: "SAL MINERAL", capacidade_cocho_kg: 600 };
const SALDO = { id: "ln-1", empresa_id: "emp-1", produto_id: "prod-1", local_estoque_id: "loc-1", quantidade_disponivel: 5000, status: "Disponivel", data_documento: "2026-01-05" };
/** O abastecimento anterior do cocho (13/11), ainda aberto: o lançamento novo fecha o ciclo dele. */
const ANTERIOR = {
  id: "ev-1", empresa_id: "emp-1", ponto_suplementacao_id: "p1", data_lancamento: "2026-11-13", quantidade_total_kg: 300, sobra_kg: 0, dias_periodo: null,
  formulacao_id: "f-1", situacao: "ativo", total_cabecas_afetadas: 157,
};

vi.mock("@/services/suplementacaoService", async (importOriginal) => ({
  ...(await importOriginal()),
  carregarPontoAtualizado: vi.fn(async () => estado.ponto),
  listarPontosDaEmpresa: vi.fn(async () => [estado.ponto, DEPOSITO]),
  listarAreasDaEmpresa: vi.fn(async () => [{ id: "area-a", nome: "PASTO A", ativo: true }]),
  listarRebanhoParaSuplementacao: vi.fn(async () => estado.rebanho),
  listarProdutosDaEmpresa: vi.fn(async () => [PRODUTO]),
  listarFormulacoesParaLancamento: vi.fn(async () => [FORMULACAO]),
  listarLotesNotaDaEmpresa: vi.fn(async () => [SALDO]),
  listarMovimentacoesPecuariasDaEmpresa: vi.fn(async () => []),
  listarEventosDoPonto: vi.fn(async () => (estado.ultimoEvento ? [estado.ultimoEvento] : [])),
  ultimoEventoDoPonto: vi.fn(async () => estado.ultimoEvento),
  registrarLancamentoDoCocho: registrar,
}));
vi.mock("@/services/mapaCacheService", async (importOriginal) => ({
  ...(await importOriginal()),
  getMapaCachedData: vi.fn(async () => []),
  updateMapaCachedData: vi.fn(async () => {}),
  refreshMapaCacheEntry: vi.fn(async () => {}),
}));
vi.mock("@/services/empresaService", async (importOriginal) => ({ ...(await importOriginal()), listEmpresas: vi.fn(async () => [{ id: "emp-1", fuso_horario: "America/Cuiaba" }]) }));
vi.mock("@/services/sessionService", async (importOriginal) => ({ ...(await importOriginal()), getCurrentUser: vi.fn(async () => ({ id: "u-1" })) }));
vi.mock("@/hooks/useEmpresaSelecionadaId", () => ({ useEmpresaSelecionadaId: () => "emp-1" }));

/** Grupo do pasto (posição): cabeças × 400 kg × 0,1 %PV = esperado/dia. */
const grupo = (id, nome, cab, extra = {}) => ({
  id, posicao_id: id, __posicao: true, nome, quantidade_cabecas: cab, area_atual_id: "area-a", status: "Ativo", categoria: "Boi 25 a 36 meses",
  peso_medio_kg: 400, fator_consumo: null, fator_consumo_aprendido: false, ...extra,
});
/** E1: 99 cab → 39,6 kg/dia; 58 cab → 23,2 kg/dia; ritmo 62,8. */
const GRUPOS_E1 = () => [grupo("pa", "LOTE A", 99), grupo("pb", "LOTE B", 58)];

const assentar = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });
const clicar = async (el) => { await act(async () => { fireEvent.click(el); }); await assentar(); };
const digitar = async (el, valor) => { await act(async () => { fireEvent.change(el, { target: { value: valor } }); }); await assentar(); };
const campo = (rotulo) => /** @type {HTMLInputElement} */ (screen.getByLabelText(rotulo));
const botao = (nome) => screen.getByRole("button", { name: nome });

/** Escolhe uma opção: botão/rádio com o nome dela, ou a lista (`B1Select`) do campo com o rótulo. */
const escolher = async (rotulo, opcao) => {
  const direto = screen.queryByRole("radio", { name: opcao }) ?? screen.queryByRole("button", { name: opcao });
  if (direto) return clicar(direto);
  await clicar(screen.getByLabelText(rotulo));
  return clicar(await screen.findByRole("option", { name: opcao }));
};

const montar = async () => {
  const { default: FormularioLancamentoSuplementacao } = await import("@/components/suplementacao/FormularioLancamentoSuplementacao");
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    render(<QueryClientProvider client={client}><FormularioLancamentoSuplementacao ponto={estado.ponto} onCancel={vi.fn()} /></QueryClientProvider>);
  });
  await assentar();
  await screen.findByLabelText(/Sobra no cocho \(kg\)/);
};

/** Passo 1 → "Continuar" → passo 2 com o rebanho carregado. */
const passo1 = async ({ sobra, destino = null, quantidade = null, motivo = null }) => {
  await digitar(campo(/Sobra no cocho \(kg\)/), sobra);
  if (destino) await escolher(/Destino da sobra/, destino);
  if (quantidade !== null) await digitar(campo(/Quantidade (descartada|devolvida) \(kg\)/), quantidade);
  if (motivo) await escolher(/Motivo do descarte/, motivo);
  await clicar(botao("Continuar"));
};
const noPasso2 = async () => {
  await screen.findByText(/Volto ao cocho em quantos dias\?|Lançamento atrasado/);
  await waitFor(() => expect(screen.getByText(/consomem ~/)).toBeTruthy());
};
const quantidade = () => campo(/Quantidade colocada/);
/** A última recusa mostrada (o formulário avisa por toast, como as demais recusas do lançamento). */
const recusa = () => toast.error.mock.calls.at(-1)?.[0] ?? null;
const salvar = () => clicar(botao("Salvar novo ciclo"));
/** O que o formulário mandou ao registro (o único). */
const enviado = () => {
  expect(registrar).toHaveBeenCalledTimes(1);
  return registrar.mock.calls[0][0];
};

beforeEach(() => {
  cleanup();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2026-11-20T15:00:00.000Z")); // 11:00 em Cuiabá
  localStorage.clear();
  localStorage.setItem("empresa_selecionada_id", "emp-1");
  for (const f of Object.values(toast)) if (typeof f === "function" && "mockReset" in f) f.mockReset();
  registrar.mockReset();
  registrar.mockImplementation(async (dados) => ({ aguardandoEnvio: false, evento: { id: "ev-novo", ...dados.evento }, fechamento: "feito", avisos: [] }));
  estado.ponto = { ...PONTO };
  estado.rebanho = GRUPOS_E1();
  estado.ultimoEvento = { ...ANTERIOR };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("D-PROD-439 — passo 1 (o que encontrou no cocho)", () => {
  it("2P-1 — passo 1 não grava nada: Continuar só leva ao passo 2; o registro sai no Salvar", async () => {
    await montar();
    expect(screen.queryByRole("button", { name: "Salvar novo ciclo" })).toBeNull();
    await passo1({ sobra: "10", destino: "Manter no cocho" });
    await noPasso2();
    expect(registrar).not.toHaveBeenCalled();
    await digitar(quantidade(), "450");
    expect(registrar).not.toHaveBeenCalled();
    await salvar();
    expect(registrar).toHaveBeenCalledTimes(1);
  });

  it("2P-2 — recusas: sem sobra, sobra sem destino e descarte sem motivo ficam no passo 1", async () => {
    await montar();
    await clicar(botao("Continuar"));
    expect(recusa()).toBe("Informe a sobra no cocho (kg).");
    expect(screen.queryByText(/Volto ao cocho em quantos dias\?/)).toBeNull();

    await digitar(campo(/Sobra no cocho \(kg\)/), "10");
    await clicar(botao("Continuar"));
    expect(recusa()).toBe("Escolha o destino da sobra.");

    await escolher(/Destino da sobra/, "Descarte");
    // A quantidade descartada vem com a sobra inteira.
    expect(campo(/Quantidade descartada \(kg\)/).value).toBe("10");
    await clicar(botao("Continuar"));
    expect(recusa()).toBe("Escolha o motivo do descarte.");
    expect(screen.queryByText(/Volto ao cocho em quantos dias\?/)).toBeNull();
    expect(registrar).not.toHaveBeenCalled();
  });
});

describe("D-PROD-439 — passo 2 (abastecer): sugestão e avisos", () => {
  it("2P-3 — E1: 18 sacos = 450 kg pelo esperado da formulação; Usar sugestão preenche; o payload leva a sugestão", async () => {
    await montar();
    await passo1({ sobra: "10", destino: "Manter no cocho" });
    await noPasso2();
    expect(screen.getByText("PASTO A · 157 animais · consomem ~62,8 kg/dia")).toBeTruthy();
    expect(campo(/Volto ao cocho em quantos dias\?/).value).toBe("7");
    expect(screen.getByText(/esperado da formulação/)).toBeTruthy();
    expect(screen.queryByText(/faltou sal/)).toBeNull();
    expect(screen.getByText(/18 sacos/)).toBeTruthy();
    expect(screen.getAllByText(/450 kg/).length).toBeGreaterThan(0);
    await clicar(botao("Usar sugestão"));
    expect(quantidade().value).toBe("450");
    await salvar();
    const { evento, fechamento } = enviado();
    expect(evento).toMatchObject({ quantidade_total_kg: 450, quantidade_sugerida_kg: 450, dias_ate_voltar: 7 });
    expect(evento).toMatchObject({ sobra_medida_kg: 10, sobra_kg: 10, sobra_descartada_kg: 0, sobra_devolvida_estoque_kg: 0, vazio_dias: null, cocho_precisa: "NADA" });
    expect(fechamento).toMatchObject({ sobraFinal: 10, sobraInformada: true });
  });

  it("2P-4 — E2: sobra medida 0 e fator 1,0833 → 21 sacos = 525 kg, pelo histórico dos grupos, faltou sal: +10%", async () => {
    estado.rebanho = [grupo("pa", "LOTE A", 150, { fator_consumo: 1.0833, fator_consumo_aprendido: true })];
    await montar();
    await passo1({ sobra: "0" });
    await noPasso2();
    expect(screen.getByText("PASTO A · 150 animais · consomem ~65,0 kg/dia")).toBeTruthy();
    expect(screen.getByText(/pelo histórico dos grupos · faltou sal: \+10%/)).toBeTruthy();
    expect(screen.getByText(/21 sacos/)).toBeTruthy();
    await clicar(botao("Usar sugestão"));
    expect(quantidade().value).toBe("525");
    await salvar();
    const { evento, fechamento } = enviado();
    expect(evento).toMatchObject({ quantidade_total_kg: 525, quantidade_sugerida_kg: 525, sobra_medida_kg: 0, sobra_kg: 0, vazio_dias: 0 });
    expect(fechamento).toMatchObject({ sobraFinal: 0, sobraInformada: true });
  });

  it("2P-5 — E5: o cocho não comporta 7 dias: volte em 5 dias (15 sacos = 375 kg)", async () => {
    estado.ponto = { ...PONTO, capacidade_cocho_kg: 400 };
    estado.rebanho = [grupo("pa", "LOTE A", 175)];
    await montar();
    await passo1({ sobra: "20", destino: "Manter no cocho" });
    await noPasso2();
    expect(screen.getByText(/consomem ~70,0 kg\/dia/)).toBeTruthy();
    expect(screen.getByText(/o cocho não comporta 7 dias: volte em 5 dias/)).toBeTruthy();
    expect(screen.getByText(/15 sacos/)).toBeTruthy();
    await clicar(botao("Usar sugestão"));
    expect(quantidade().value).toBe("375");
  });

  it("2P-6 — E6: digitou 200 (≠ sugerida) → Com 200 kg dá para 3 dias · volte até 23/11", async () => {
    await montar();
    await passo1({ sobra: "10", destino: "Manter no cocho" });
    await noPasso2();
    await digitar(quantidade(), "200");
    expect(screen.getByText(/Com 200 kg dá para 3 dias · volte até 23\/11/)).toBeTruthy();
    await salvar();
    expect(enviado().evento).toMatchObject({ quantidade_total_kg: 200, quantidade_sugerida_kg: 450, dias_ate_voltar: 7 });
  });

  it.each([["1.000", 1000], ["1.250,5", 1250.5], ["12.5", 12.5]])('2P-6b — quantidade colocada em kg "%s" grava %s', async (digitado, kg) => {
    await montar();
    await passo1({ sobra: "10", destino: "Manter no cocho" });
    await noPasso2();
    await digitar(quantidade(), digitado);
    expect(quantidade().value).toBe(digitado);
    await salvar();
    expect(enviado().evento).toMatchObject({ quantidade_total_kg: kg });
  });

  it("2P-7 — lançamento atrasado: aviso, sem sugestão e sem volto em; dá para pela data e hoje restam; payload sem os dois", async () => {
    await montar();
    await passo1({ sobra: "10", destino: "Manter no cocho" });
    await noPasso2();
    await digitar(campo(/Data do abastecimento/), "2026-11-18");
    expect(screen.getByText("Lançamento atrasado (18/11/2026): sem sugestão.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Usar sugestão" })).toBeNull();
    expect(screen.queryByText(/Volto ao cocho em quantos dias\?/)).toBeNull();
    expect(screen.getByText(/consomem ~62,8 kg\/dia/)).toBeTruthy();
    // 10 + 200 = 210 ÷ 62,8 → 3 dias desde 18/11 → 21/11; hoje (20/11) restam 210 − 62,8 × 2 = 84,4 kg.
    await digitar(quantidade(), "200");
    expect(screen.getByText(/Com 200 kg dá para 3 dias · volte até 21\/11/)).toBeTruthy();
    expect(screen.getByText(/hoje restam ~84,4 kg/)).toBeTruthy();
    await salvar();
    const { evento, fechamento } = enviado();
    expect(evento.data_lancamento).toBe("2026-11-18");
    expect(evento.dias_ate_voltar ?? null).toBeNull();
    expect(evento.quantidade_sugerida_kg ?? null).toBeNull();
    expect(fechamento).toMatchObject({ sobraFinal: 10 });
  });
});

describe("D-PROD-439 — o payload do lançamento", () => {
  it("2P-8 — E4: medida 40, descarte 30 (Molhado) → sobra_kg 10 (fica) e o fechamento com a sobra MEDIDA (40)", async () => {
    await montar();
    await passo1({ sobra: "40", destino: "Descarte", quantidade: "30", motivo: "Molhado" });
    await noPasso2();
    await digitar(quantidade(), "275");
    await salvar();
    const { evento, fechamento, eventoAnterior } = enviado();
    expect(evento).toMatchObject({
      sobra_medida_kg: 40, sobra_descartada_kg: 30, sobra_motivo_descarte: "MOLHADO", sobra_devolvida_estoque_kg: 0,
      sobra_kg: 10, vazio_dias: null, quantidade_total_kg: 275, dias_ate_voltar: 7,
    });
    expect(eventoAnterior?.id).toBe("ev-1");
    // O ciclo que fecha consome 300 − 40 = 260 (e não 290): o fechamento recebe a sobra MEDIDA.
    expect(fechamento).toMatchObject({ sobraFinal: 40, sobraInformada: true, diasPeriodo: 7 });
  });

  it("devolver ao estoque sem depósito de onde a sobra saiu: avisa que nada voltou (servidor e sem internet); com a baixa, não avisa", async () => {
    const lancar = async () => {
      cleanup();
      toast.warning.mockClear();
      await montar();
      await passo1({ sobra: "40", destino: "Devolver ao estoque" });
      await noPasso2();
      await digitar(quantidade(), "275");
      await salvar();
      return toast.warning.mock.calls.map(([m]) => m).filter((m) => /nada voltou ao estoque/.test(m)).length;
    };
    registrar.mockImplementationOnce(async (dados) => ({ aguardandoEnvio: false, evento: { id: "ev-novo", ...dados.evento, devolucao_situacao: "sem_deposito" }, fechamento: "feito", avisos: [] }));
    expect(await lancar()).toBe(1);
    const semInternet = async (dados) => ({ aguardandoEnvio: true, evento: { id: "ev-novo", ...dados.evento }, fechamento: "aguardando", avisos: [] });
    registrar.mockImplementationOnce(semInternet);
    expect(await lancar()).toBe(1);
    estado.ultimoEvento = { ...ANTERIOR, movimentacao_estoque_id: "mov-1" };
    registrar.mockImplementationOnce(semInternet);
    expect(await lancar()).toBe(0);
  });
});
