// @vitest-environment jsdom
/**
 * D-PROD-222 — o "Lançar" do cocho no MESMO desenho do lançamento de manejo do
 * lote (Registrar Pesagem, Morte, Mover…). Montado pelo rodapé do cocho no pasto
 * (`AcoesCochoPasto`) com o `FormularioLancamentoSuplementacao` REAL; só a rede é
 * de mentira. As regras (D-PROD-137, 201, 203, 206, 210) continuam provadas em
 * suplementacaoLancamentoBase, lancamentoCochoDoisPassos e companhia; aqui:
 *
 *  LM-1. abre num `LancLoteDialogo` largo: título = a ação, subtítulo = o cocho;
 *        popup no desktop com ✕/✓ no cabeçalho; nada do desenho antigo (cartão
 *        com faixa de título, botões no pé, Select com <select> escondido);
 *  LM-2. no celular, tela cheia: ✕ à esquerda, título no meio, ✓ à direita;
 *  LM-3. cada campo é um `LancField` (rótulo dentro da caixa, * no obrigatório,
 *        o rótulo aponta para o controle);
 *  LM-4. o ✓ do cabeçalho envia: a mesma baixa e o mesmo evento de antes; salvo,
 *        fecha e faz o refresh de hoje (consultas do cocho e `atualizar-mapa`);
 *  LM-5. salvando: ✓ girando com "Registrando...", ✕ desabilitado, o Esc da
 *        tela cheia não fecha, campos travados e o passo no topo;
 *  LM-6. produto em sacos (D-PROD-310): a unidade num seletor ao lado da quantidade
 *        (kg e as conversões do cadastro); a conta "= 200 kg" embaixo; sem conversão, nada novo;
 *  LM-7. só os avisos que IMPEDEM, em `LancLoteAviso` no tom de cada um (sem formulação, sem saldo);
 *  LM-8. a linha do cocho (pastos, animais, ritmo) no lugar do resumo e do consumo por lote;
 *  LM-9. sem a confirmação da sobra herdada: o passo 1 pergunta a sobra medida; o passo 2 volta ao 1.
 *
 * D-PROD-439 (fatia 3): o lançamento é em 2 passos — o ✓ do passo 1 é "Continuar" (nada é gravado) e o do
 * passo 2 é "Salvar novo ciclo". `abrirLancar` faz o passo 1 (sobra 0) e chega ao passo 2.
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const toast = vi.hoisted(() => Object.assign(() => {}, { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() }));
vi.mock("sonner", async (importOriginal) => ({ ...(await importOriginal()), toast }));

const PRODUTO = { id: "prod-1", empresa_id: "emp-1", nome_produto: "SAL MINERAL", tipo_uso: "Nutrição Animal", unidade_principal_estoque: "KG" };
const FORMULACAO = { id: "f-1", nome: "SAL MINERAL 80", tipo: "PRONTO", produto_id: "prod-1", produto_nome: "SAL MINERAL", produto_ativo: true, percentual_pv_padrao: 0.1, consumo_objetivo_g_cab_dia: null, regras: [] };
const DEPOSITO = { id: "dep-1", empresa_id: "emp-1", nome_ponto: "DEPÓSITO", categoria_ponto: "DEPOSITO", local_estoque_id: "loc-1", local_estoque_nome: "ARMAZÉM" };
const PONTO = { id: "p1", empresa_id: "emp-1", nome_ponto: "COCHO 1", categoria_ponto: "COCHO", area_vinculada_ids: ["area-a"], deposito_origem_id: "dep-1", produto_padrao: "SAL MINERAL" };
const SALDO = { id: "ln-1", empresa_id: "emp-1", produto_id: "prod-1", local_estoque_id: "loc-1", quantidade_disponivel: 5000, status: "Disponivel", data_documento: "2026-01-05" };

const estado = vi.hoisted(() => ({
  ponto: /** @type {any} */ (null),
  rebanho: /** @type {any[]} */ ([]),
  formulacoes: /** @type {any[]} */ ([]),
  produtos: /** @type {any[]} */ ([]),
  lotesNota: /** @type {any[]} */ ([]),
  ultimoEvento: /** @type {any} */ (null),
}));
const saida = vi.hoisted(() => vi.fn());
const lancar = vi.hoisted(() => vi.fn());
const fechar = vi.hoisted(() => vi.fn());

vi.mock("@/services/suplementacaoService", async (importOriginal) => ({
  ...(await importOriginal()),
  carregarPontoAtualizado: vi.fn(async () => estado.ponto),
  listarPontosDaEmpresa: vi.fn(async () => [estado.ponto, DEPOSITO]),
  listarAreasDaEmpresa: vi.fn(async () => [{ id: "area-a", nome: "PASTO A", ativo: true }]),
  listarRebanhoParaSuplementacao: vi.fn(async () => estado.rebanho),
  listarProdutosDaEmpresa: vi.fn(async () => estado.produtos),
  listarFormulacoesParaLancamento: vi.fn(async () => estado.formulacoes),
  listarLotesNotaDaEmpresa: vi.fn(async () => estado.lotesNota),
  listarMovimentacoesPecuariasDaEmpresa: vi.fn(async () => []),
  listarEventosDoPonto: vi.fn(async () => []),
  ultimoEventoDoPonto: vi.fn(async () => estado.ultimoEvento),
  registrarLancamento: lancar,
  // D-PROD-296: o formulário chama o registro único; o adaptador passa pelas simulações de antes.
  registrarLancamentoDoCocho: (await import("./helpers/shimLancamentoCocho.js")).criarShimLancamentoDoCocho({ saida: saida, lancar: lancar, fechar: fechar }),
  fecharPeriodoSuplementacao: fechar,
}));
vi.mock("@/services/suplementacaoEstoqueService", async (importOriginal) => ({ ...(await importOriginal()), registrarSaidaSuplementacao: saida }));
vi.mock("@/services/mapaCacheService", async (importOriginal) => ({
  ...(await importOriginal()),
  getMapaCachedData: vi.fn(async () => []),
  updateMapaCachedData: vi.fn(async () => {}),
  refreshMapaCacheEntry: vi.fn(async () => {}),
}));
vi.mock("@/services/empresaService", async (importOriginal) => ({ ...(await importOriginal()), listEmpresas: vi.fn(async () => [{ id: "emp-1", fuso_horario: "America/Cuiaba" }]) }));
vi.mock("@/services/sessionService", async (importOriginal) => ({ ...(await importOriginal()), getCurrentUser: vi.fn(async () => ({ id: "u-1" })) }));
vi.mock("@/hooks/useEmpresaSelecionadaId", () => ({ useEmpresaSelecionadaId: () => "emp-1" }));

const posicao = (id, nome, cab, extra = {}) => ({ id, posicao_id: id, __posicao: true, nome, quantidade_cabecas: cab, area_atual_id: "area-a", status: "Ativo", categoria: "Boi 25 a 36 meses", ...extra });

/** Largura da tela para os `matchMedia` (desktop 1280, celular 390). */
const largura = (w) => {
  window.matchMedia = /** @type {any} */ ((q) => {
    const min = /min-width:\s*(\d+)px/.exec(q);
    const max = /max-width:\s*(\d+)px/.exec(q);
    const matches = (!min || w >= Number(min[1])) && (!max || w <= Number(max[1]));
    return { matches, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} };
  });
};
const matchMediaOriginal = window.matchMedia;
const assentar = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });

/** O rodapé do cocho no pasto, como a aba Suplementação monta. */
const montar = async () => {
  const { default: AcoesCochoPasto } = await import("@/components/mapa/detalhes-lote/AcoesCochoPasto");
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidar = vi.spyOn(qc, "invalidateQueries");
  render(
    <QueryClientProvider client={qc}>
      <AcoesCochoPasto ponto={estado.ponto} nivel={null} hoje="2026-11-15" podeLancar podeHistorico={false} />
    </QueryClientProvider>,
  );
  return { invalidar, qc };
};
/** D-PROD-439: passo 1 (a sobra medida) e o ✓ "Continuar" → passo 2 com o rebanho carregado. */
const continuarPasso1 = async (dialogo, sobra = "0") => {
  const campo = await within(dialogo).findByLabelText(/Sobra no cocho \(kg\)/);
  await act(async () => { fireEvent.change(campo, { target: { value: sobra } }); });
  await act(async () => { fireEvent.click(within(dialogo).getByRole("button", { name: "Continuar" })); });
  await waitFor(() => expect(within(dialogo).getByText(/animais/)).toBeTruthy());
};
/** Toca em "Lançar" e espera o formulário; com `passo1` (padrão), já no passo 2. */
const abrirLancar = async ({ passo1 = true } = {}) => {
  await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Lançar" })); });
  const dialogo = await screen.findByRole("dialog", { name: "Lançar Suplementação" });
  await assentar();
  await within(dialogo).findByLabelText(/Sobra no cocho \(kg\)/);
  if (passo1) await continuarPasso1(dialogo);
  return dialogo;
};
const campoKg = (dialogo) => /** @type {HTMLInputElement} */ (within(dialogo).getByPlaceholderText("0,00"));
const rotulo = (dialogo, texto) => /** @type {HTMLLabelElement} */ (within(dialogo).getByText(texto, { selector: "label.mg-field__label" }));

const eventosMapa = [];
const ouvirMapa = (e) => eventosMapa.push(e);

beforeEach(() => {
  cleanup();
  localStorage.clear();
  localStorage.setItem("empresa_selecionada_id", "emp-1");
  for (const f of Object.values(toast)) if (typeof f === "function" && "mockReset" in f) f.mockReset();
  saida.mockReset();
  lancar.mockReset();
  fechar.mockReset();
  estado.ponto = PONTO;
  estado.rebanho = [posicao("pa", "LOTE A", 30, { peso_medio_kg: 400 }), posicao("pb", "LOTE B", 20, { peso_medio_kg: 380 })];
  estado.formulacoes = [FORMULACAO];
  estado.produtos = [PRODUTO];
  estado.lotesNota = [SALDO];
  estado.ultimoEvento = null;
  saida.mockImplementation(async () => ({ movimentacao: { id: "mov-1" } }));
  lancar.mockImplementation(async ({ evento }) => ({ id: "ev-novo", ...evento }));
  fechar.mockImplementation(async () => ({}));
  eventosMapa.length = 0;
  window.addEventListener("atualizar-mapa", ouvirMapa);
});
afterEach(() => {
  window.removeEventListener("atualizar-mapa", ouvirMapa);
  cleanup();
  window.matchMedia = matchMediaOriginal;
});

describe("D-PROD-222 — Lançar do cocho no desenho do lançamento de manejo", () => {
  it("LM-1 — LancLoteDialogo largo: título = a ação, subtítulo = o cocho; popup com ✕/✓ no cabeçalho e nada do desenho antigo", async () => {
    largura(1280);
    await montar();
    const dialogo = await abrirLancar({ passo1: false });
    // Passo 1 (D-PROD-439): o ✓ do cabeçalho é "Continuar".
    const acoesPasso1 = /** @type {HTMLElement} */ (dialogo.querySelector(".mk-ll-dlg__head .mk-ll-dlg__acoes"));
    expect(within(acoesPasso1).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["Cancelar", "Continuar"]);
    await continuarPasso1(dialogo);
    // D-PROD-593: o subtítulo mostra o nome do cocho sem tudo em maiúsculas.
    expect(screen.getByRole("dialog", { name: "Lançar Suplementação", description: "Cocho 1" })).toBe(dialogo);
    expect(dialogo.querySelector(".mk-ll-dlg__titulo")?.textContent).toBe("Lançar Suplementação");
    expect(dialogo.querySelector(".mk-ll-dlg__lotes")?.textContent).toBe("Cocho 1");
    for (const classe of ["mk-ll-dlg", "mk-ll-dlg--largo", "is-desktop"]) expect(dialogo.classList.contains(classe)).toBe(true);

    // A ação mora no cabeçalho: ✕ e ✓, como no "Registrar Pesagem".
    const acoes = /** @type {HTMLElement} */ (dialogo.querySelector(".mk-ll-dlg__head .mk-ll-dlg__acoes"));
    expect(within(acoes).getAllByRole("button").map((b) => b.getAttribute("aria-label"))).toEqual(["Cancelar", "Salvar novo ciclo"]);
    const form = within(dialogo).getByTestId("form-lancamento-suplementacao");
    expect(form.tagName).toBe("FORM");
    expect(form.classList.contains("mk-ll")).toBe(true);
    const ok = within(acoes).getByRole("button", { name: "Salvar novo ciclo" });
    // O ✓ é um botão comum (não o submit do <form>): Enter num campo não grava, como antes (ver LM-10).
    expect(ok.getAttribute("type")).toBe("button");
    expect(ok.hasAttribute("form")).toBe(false);

    // Nada do desenho antigo: cartão com a faixa "Lançar Suplementação - …", botões no pé, Select com <select> escondido.
    expect(within(dialogo).queryByText(/Lançar Suplementação - /)).toBeNull();
    expect(dialogo.querySelector(".mk-ll__rodape, [data-mk-map-action], .mk-launch-action, .rounded-lg.border-emerald-200")).toBeNull();
    expect(within(form).queryByText(/^(Cancelar|Salvar novo ciclo)$/)).toBeNull();
    expect(within(form).queryAllByRole("button", { name: /Cancelar|Salvar/ })).toHaveLength(0);
    expect(dialogo.querySelector("select")).toBeNull();
    expect(dialogo.querySelectorAll("label:not(.mg-field__label)")).toHaveLength(0);
  });

  it("LM-2 — celular: tela cheia com ✕ à esquerda, título e o cocho no meio, ✓ à direita", async () => {
    largura(390);
    await montar();
    const dialogo = await abrirLancar();
    expect(dialogo.classList.contains("is-tela")).toBe(true);
    const [esquerda, meio, direita] = [.../** @type {HTMLElement} */ (dialogo.querySelector(".mk-ll-dlg__head")).children];
    expect(esquerda.getAttribute("aria-label")).toBe("Cancelar");
    expect(meio.querySelector(".mk-ll-dlg__titulo")?.textContent).toBe("Lançar Suplementação");
    expect(meio.querySelector(".mk-ll-dlg__lotes")?.textContent).toBe("Cocho 1");
    expect(direita.classList.contains("mk-ll-dlg__redondo--salvar")).toBe(true);
    expect(direita.getAttribute("aria-label")).toBe("Salvar novo ciclo");
  });

  it("LM-3 — cada campo é um LancField: rótulo dentro da caixa, * no obrigatório, rótulo ligado ao controle", async () => {
    largura(1280);
    await montar();
    const dialogo = await abrirLancar({ passo1: false });
    const conferir = (campos) => {
      for (const [texto, obrigatorio, seletor] of campos) {
        const r = rotulo(dialogo, texto);
        const caixa = r.closest(".mk-lanc .mg-field");
        expect(caixa, texto).toBeTruthy();
        expect(Boolean(r.querySelector(".req")), texto).toBe(obrigatorio);
        const controle = document.getElementById(r.htmlFor);
        expect(controle?.matches(seletor), texto).toBe(true);
        expect(caixa?.contains(controle), texto).toBe(true);
      }
    };
    // Passo 1 (D-PROD-439): a sobra (obrigatória); com 0, há quantos dias acabou.
    conferir([["Sobra no cocho (kg)", true, 'input[inputmode="decimal"]']]);
    await act(async () => { fireEvent.change(within(dialogo).getByLabelText(/Sobra no cocho \(kg\)/), { target: { value: "0" } }); });
    conferir([["Acabou há quantos dias?", false, 'input[inputmode="numeric"]']]);
    await continuarPasso1(dialogo);
    conferir([
      ["Data do abastecimento", true, "input.mg-dp-field"],
      ["Formulação", true, 'button[role="combobox"]'],
      ["Volto ao cocho em quantos dias?", false, 'input[inputmode="numeric"]'],
      ["Quantidade colocada", true, 'input[inputmode="decimal"]'],
      ["Observações", false, "textarea"],
    ]);
    // A formulação única já vem escolhida (D-PROD-203) e aparece dentro do campo.
    expect(document.getElementById(rotulo(dialogo, "Formulação").htmlFor)?.textContent).toMatch(/SAL MINERAL 80 • Produto pronto \(0,100% PV\)/);
  });

  it("LM-4 — o ✓ do cabeçalho envia: a mesma baixa e o mesmo evento; salvo, fecha e faz o refresh de hoje", async () => {
    largura(1280);
    const { invalidar } = await montar();
    const dialogo = await abrirLancar();
    const ok = within(dialogo).getByRole("button", { name: "Salvar novo ciclo" });
    expect(/** @type {HTMLButtonElement} */ (ok).disabled).toBe(true); // sem quantidade
    await act(async () => { fireEvent.change(campoKg(dialogo), { target: { value: "200" } }); });
    expect(/** @type {HTMLButtonElement} */ (ok).disabled).toBe(false);

    await act(async () => { fireEvent.click(ok); });
    await assentar();
    expect(saida).toHaveBeenCalledTimes(1);
    expect(saida.mock.calls[0][0]).toMatchObject({ quantidade: 200, localOrigemId: "loc-1", depositoId: "dep-1", pontoSuplementacaoId: "p1" });
    expect(lancar).toHaveBeenCalledTimes(1);
    const { evento, lotes, operationId } = lancar.mock.calls[0][0];
    // Uma operação por lançamento (D-PROD-201): a baixa e o evento com o mesmo id e a mesma data.
    expect(operationId).toBe(saida.mock.calls[0][0].operationId);
    expect(saida.mock.calls[0][0].dataMovimentacao).toBe(evento.data_lancamento);
    expect(evento).toMatchObject({
      ponto_suplementacao_id: "p1",
      quantidade_total_kg: 200,
      unidade_lancamento: "KG",
      formulacao_id: "f-1",
      movimentacao_estoque_id: "mov-1",
      total_cabecas_afetadas: 50,
    });
    expect(lotes.map((l) => l.lote_id)).toEqual(["pa", "pb"]);
    expect(toast.success).toHaveBeenCalledWith("Suplementação registrada com sucesso.");

    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Lançar Suplementação" })).toBeNull(), { timeout: 3000 });
    // O formulário avisa o mapa e, ao sair, o rodapé faz o refresh do detalhe do cocho (D-PROD-218).
    expect(eventosMapa).toHaveLength(2);
    expect(invalidar.mock.calls.some(([o]) => o?.predicate?.({ queryKey: ["pontos-suplementacao", "emp-1"] }))).toBe(true);
  });

  it("LM-5 — salvando: ✓ girando, ✕ desabilitado, o Esc da tela cheia não fecha, campos travados e o passo no topo", async () => {
    largura(390);
    /** @type {() => void} */
    let liberar = () => {};
    lancar.mockImplementation(({ evento }) => new Promise((r) => { liberar = () => r({ id: "ev-novo", ...evento }); }));
    await montar();
    const dialogo = await abrirLancar();
    await act(async () => { fireEvent.change(campoKg(dialogo), { target: { value: "200" } }); });
    await act(async () => { fireEvent.click(within(dialogo).getByRole("button", { name: "Salvar novo ciclo" })); });
    await waitFor(() => expect(lancar).toHaveBeenCalledTimes(1));

    const ok = within(dialogo).getByRole("button", { name: "Registrando..." });
    expect(/** @type {HTMLButtonElement} */ (ok).disabled).toBe(true);
    expect(ok.getAttribute("aria-busy")).toBe("true");
    expect(/** @type {HTMLButtonElement} */ (within(dialogo).getByRole("button", { name: "Cancelar" })).disabled).toBe(true);
    expect(within(dialogo).getByRole("status").textContent).toMatch(/Salvando\.\.\. Criando evento de suplementação\.\.\./);
    expect(within(dialogo).getByRole("progressbar", { name: "Progresso do salvamento" })).toBeTruthy();
    // O passo fica no topo do formulário (antes dos campos).
    const form = within(dialogo).getByTestId("form-lancamento-suplementacao");
    expect(form.firstElementChild?.contains(within(dialogo).getByTestId("suplementacao-progresso"))).toBe(true);
    // Campos travados, como o diálogo de progresso que cobria a tela.
    expect(campoKg(dialogo).matches(":disabled")).toBe(true);
    // D-PROD-593: no celular o campo é a linha do modelo (`B1Linha`), que fica em leitura (`is-leitura`).
    expect(campoKg(dialogo).closest("[data-b1-linha]")?.classList.contains("is-leitura")).toBe(true);

    // Esc na tela cheia fecharia (é o ✕): salvando, não fecha.
    await act(async () => { fireEvent.keyDown(document.activeElement || document.body, { key: "Escape", code: "Escape" }); });
    expect(screen.getByRole("dialog", { name: "Lançar Suplementação" })).toBe(dialogo);

    await act(async () => { liberar(); });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Lançar Suplementação" })).toBeNull(), { timeout: 3000 });
    expect(toast.success).toHaveBeenCalledWith("Suplementação registrada com sucesso.");
  });

  it("LM-5b — sem salvar, o Esc da tela cheia fecha pelo mesmo caminho do ✕ (onCancel + refresh)", async () => {
    largura(390);
    const { invalidar } = await montar();
    const dialogo = await abrirLancar();
    expect(dialogo).toBeTruthy();
    await act(async () => { fireEvent.keyDown(document.activeElement || document.body, { key: "Escape", code: "Escape" }); });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Lançar Suplementação" })).toBeNull());
    expect(lancar).not.toHaveBeenCalled();
    expect(eventosMapa).toHaveLength(1);
    expect(invalidar.mock.calls.some(([o]) => o?.predicate?.({ queryKey: ["mapa-eventos-supl"] }))).toBe(true);
  });

  it("LM-6 — produto em sacos (D-PROD-310): a unidade num seletor ao lado da quantidade (kg e a conversão SACO); 8 SACO = 200 kg, a conta embaixo; a baixa leva a unidade e a quantidade digitada", async () => {
    largura(1280);
    estado.produtos = [{ ...PRODUTO, unidade_principal_estoque: "SACO", peso_por_saco_kg: 25, unidade_estoque: "KG", unidades_conversao: [{ id: "c1", sigla: "SACO", operacao: "MULTIPLICA", fator: "25.000000", uso_compra: true, uso_venda: true, ativa: true, equivalencia: "1 SACO = 25 KG" }] }];
    await montar();
    const dialogo = await abrirLancar();
    const unidade = document.getElementById(rotulo(dialogo, "Unidade").htmlFor);
    expect(unidade?.matches('button[role="combobox"]')).toBe(true);
    expect(unidade?.textContent).toBe("Quilos (kg)");
    await act(async () => { unidade?.focus(); fireEvent.click(/** @type {HTMLElement} */ (unidade)); });
    const opcao = await screen.findByRole("option", { name: /^SACO \(1 SACO = 25 KG\)$/i });
    await act(async () => { fireEvent.click(opcao); });
    expect(unidade?.textContent).toBe("SACO (1 SACO = 25 KG)");

    const campoSacos = document.getElementById(rotulo(dialogo, "Quantidade colocada").htmlFor);
    await act(async () => { fireEvent.change(/** @type {HTMLInputElement} */ (campoSacos), { target: { value: "8" } }); });
    expect(within(dialogo).getByTestId("suplementacao-conversao").textContent).toBe("= 200 kg");
    // D-PROD-439: o saldo do depósito saiu do lançamento (fica na aba Suplementação).
    expect(within(dialogo).queryByTestId("suplementacao-saldo-deposito")).toBeNull();

    await act(async () => { fireEvent.click(within(dialogo).getByRole("button", { name: "Salvar novo ciclo" })); });
    await assentar();
    expect(saida.mock.calls[0][0]).toMatchObject({ quantidade: 200, unidadeLancamento: "SACO", quantidadeLancamento: "8" });
    expect(lancar.mock.calls[0][0].evento).toMatchObject({ quantidade_total_kg: 200, quantidade_sacos: 8, unidade_lancamento: "SACO", peso_por_saco_kg: 25, quantidade_lancamento: 8 });
  });

  it("LM-6b — produto sem unidade de conversão: nada de novo (sem seletor de unidade, a quantidade em kg de sempre, o corpo de sempre)", async () => {
    largura(1280);
    estado.produtos = [{ ...PRODUTO, unidade_estoque: "KG", unidades_conversao: [] }];
    await montar();
    const dialogo = await abrirLancar();
    expect(within(dialogo).queryByText("Unidade", { selector: "label.mg-field__label" })).toBeNull();
    const campoKg = document.getElementById(rotulo(dialogo, "Quantidade colocada").htmlFor);
    await act(async () => { fireEvent.change(/** @type {HTMLInputElement} */ (campoKg), { target: { value: "120" } }); });
    expect(within(dialogo).queryByTestId("suplementacao-conversao")).toBeNull();
    await act(async () => { fireEvent.click(within(dialogo).getByRole("button", { name: "Salvar novo ciclo" })); });
    await assentar();
    expect(saida.mock.calls[0][0].quantidade).toBe(120);
    expect(saida.mock.calls[0][0]).not.toHaveProperty("unidadeLancamento");
    expect(lancar.mock.calls[0][0].evento).toMatchObject({ quantidade_total_kg: 120, unidade_lancamento: "KG", quantidade_sacos: null, quantidade_lancamento: null });
  });

  it("LM-7 — D-PROD-439: só os avisos que IMPEDEM, em LancLoteAviso no tom de cada um", async () => {
    largura(1280);
    estado.rebanho = [posicao("pa", "LOTE A", 30, { peso_medio_kg: 400 }), posicao("pb", "LOTE B", 20, { peso_medio_kg: null })];
    estado.lotesNota = [];
    await montar();
    let dialogo = await abrirLancar();
    const tom = (id) => /** @type {HTMLElement} */ (within(dialogo).getByTestId(id)).className;
    // Saíram: o resumo do cocho, o aviso de "sem peso" e o de "sem depósito" (informam, não impedem).
    for (const id of ["suplementacao-resumo-cocho", "suplementacao-sem-peso", "suplementacao-sem-deposito", "suplementacao-saldo-deposito"]) {
      expect(within(dialogo).queryByTestId(id), id).toBeNull();
    }
    // Formulação padrão do cocho sem saldo no depósito: o aviso vermelho de sempre.
    expect(tom("suplementacao-sem-saldo")).toBe("mk-ll__aviso mk-ll__aviso--vermelho");
    expect(within(dialogo).getByTestId("suplementacao-sem-saldo").textContent).toBe("Produto sem saldo disponível neste depósito/local de estoque.");
    cleanup();

    // Sem depósito e sem formulação ativa.
    estado.ponto = { ...PONTO, deposito_origem_id: null };
    estado.formulacoes = [];
    await montar();
    dialogo = await abrirLancar();
    expect(within(dialogo).queryByTestId("suplementacao-sem-deposito")).toBeNull();
    const semFormulacao = within(dialogo).getByRole("alert");
    expect(semFormulacao).toBe(within(dialogo).getByTestId("suplementacao-sem-formulacao"));
    expect(semFormulacao.className).toBe("mk-ll__aviso mk-ll__aviso--ambar");
    expect(semFormulacao.querySelector("a")?.getAttribute("href")).toMatch(/Formulacoes/i);
    // Sem formulação: o campo fica travado e o ✓ também.
    expect(/** @type {HTMLButtonElement} */ (document.getElementById(rotulo(dialogo, "Formulação").htmlFor)).disabled).toBe(true);
    await act(async () => { fireEvent.change(campoKg(dialogo), { target: { value: "200" } }); });
    expect(/** @type {HTMLButtonElement} */ (within(dialogo).getByRole("button", { name: "Salvar novo ciclo" })).disabled).toBe(true);
  });

  it("LM-8 — D-PROD-439: a linha do cocho (pastos, animais, ritmo) no lugar do consumo por lote", async () => {
    largura(1280);
    await montar();
    const dialogo = await abrirLancar();
    // 30 × 400 × 0,1% + 20 × 380 × 0,1% = 12 + 7,6 = 19,6 kg/dia (fator 1).
    expect(within(dialogo).getByTestId("suplementacao-linha-cocho").textContent).toBe("PASTO A · 50 animais · consomem ~19,6 kg/dia");
    await act(async () => { fireEvent.change(campoKg(dialogo), { target: { value: "200" } }); });
    expect(within(dialogo).queryByRole("button", { name: /Consumo por Lote/ })).toBeNull();
    expect(dialogo.querySelectorAll(".mk-ll__item")).toHaveLength(0);
  });

  it("LM-9 — D-PROD-439: sem a confirmação da sobra herdada; o passo 1 pergunta a sobra medida e o passo 2 volta a ele", async () => {
    largura(1280);
    // O último fechamento deixou sobra: antes abria "Sobra do ciclo anterior"; agora a sobra é medida no passo 1.
    estado.ultimoEvento = { id: "ev-0", data_lancamento: "2026-10-20", quantidade_total_kg: 100, sobra_kg: 30, dias_periodo: 5 };
    await montar();
    const dialogo = await abrirLancar({ passo1: false });
    await assentar();
    expect(screen.queryByRole("dialog", { name: "Sobra do ciclo anterior" })).toBeNull();
    expect(/** @type {HTMLInputElement} */ (within(dialogo).getByLabelText(/Sobra no cocho \(kg\)/)).value).toBe("");
    expect(within(dialogo).queryByText(/Herdada do ciclo anterior/)).toBeNull();

    await act(async () => { fireEvent.change(within(dialogo).getByLabelText(/Sobra no cocho \(kg\)/), { target: { value: "12" } }); });
    await act(async () => { fireEvent.click(within(dialogo).getByRole("button", { name: "Continuar" })); });
    // Com sobra, o destino é obrigatório: "Continuar" recusa e fica no passo 1.
    expect(toast.error).toHaveBeenLastCalledWith("Escolha o destino da sobra.");
    await act(async () => { fireEvent.click(within(dialogo).getByRole("radio", { name: "Manter no cocho" })); });
    await act(async () => { fireEvent.click(within(dialogo).getByRole("button", { name: "Continuar" })); });
    await waitFor(() => expect(within(dialogo).getByText(/Data do abastecimento/)).toBeTruthy());

    // Voltar ao passo 1: o que foi informado continua lá.
    const voltar = within(dialogo).getByRole("button", { name: /Voltar ao passo 1/ });
    expect(voltar.textContent).toMatch(/Sobra no cocho: 12 kg · Manter no cocho/);
    await act(async () => { fireEvent.click(voltar); });
    expect(/** @type {HTMLInputElement} */ (within(dialogo).getByLabelText(/Sobra no cocho \(kg\)/)).value).toBe("12");
    expect(within(dialogo).getByRole("radio", { name: "Manter no cocho" }).getAttribute("aria-checked")).toBe("true");
    expect(saida).not.toHaveBeenCalled();
    expect(lancar).not.toHaveBeenCalled();
  });

  it("LM-11 — painéis de estimativa/fechamento anterior e ajuda da data ficam ocultos na tela de lançamento", async () => {
    largura(1280);
    const dez = new Date(Date.now() - 10 * 86_400_000).toISOString().slice(0, 10);
    estado.ultimoEvento = { id: "ev-0", ponto_suplementacao_id: "p1", data_lancamento: dez, quantidade_total_kg: 100, total_cabecas_afetadas: 50, formulacao_id: "f-1", peso_medio_lotes_kg: 392 };
    await montar();
    const dialogo = await abrirLancar();
    expect(within(dialogo).queryByTestId("suplementacao-fechamento-anterior")).toBeNull();
    expect(within(dialogo).queryByTestId("fechamento-consumo-previa")).toBeNull();
    expect(within(dialogo).queryByText(/Informe o dia em que o sal foi colocado/)).toBeNull();
    // D-PROD-439: o fim do consumo anterior é a data do abastecimento ("Data fim consumo anterior" saiu).
    expect(within(dialogo).queryByText("Data fim consumo anterior", { selector: "label.mg-field__label" })).toBeNull();
  });

  it("LM-10 — Enter num campo não grava (como antes): só o ✓ grava; o lançamento do cocho não tem estorno pela tela", async () => {
    largura(1280);
    await montar();
    const dialogo = await abrirLancar();
    const form = /** @type {HTMLFormElement} */ (within(dialogo).getByTestId("form-lancamento-suplementacao"));
    await act(async () => { fireEvent.change(campoKg(dialogo), { target: { value: "200" } }); });
    // O ✓ já está ligado; o Enter do navegador numa caixa vira um "submit" do <form> (envio implícito).
    expect(/** @type {HTMLButtonElement} */ (within(dialogo).getByRole("button", { name: "Salvar novo ciclo" })).disabled).toBe(false);
    // Nenhum botão de envio do <form> (dentro ou fora dele, pelo atributo `form`): o navegador não tem o que acionar.
    expect(form.querySelector('button[type="submit"], input[type="submit"]')).toBeNull();
    expect(document.querySelector(`button[form="${form.id}"]`)).toBeNull();
    // E, se o <form> for enviado mesmo assim, nada é gravado.
    await act(async () => { fireEvent.submit(form); });
    await assentar();
    expect(saida).not.toHaveBeenCalled();
    expect(lancar).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "Lançar Suplementação" })).toBe(dialogo);
    // O ✓ grava.
    await act(async () => { fireEvent.click(within(dialogo).getByRole("button", { name: "Salvar novo ciclo" })); });
    await assentar();
    expect(lancar).toHaveBeenCalledTimes(1);
  });
});
