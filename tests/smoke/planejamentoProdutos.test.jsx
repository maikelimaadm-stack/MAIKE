/**
 * Produtos previstos no Planejamento (o modelo é só a atividade).
 * - "Novo": a etapa cujo tipo pede produto mostra "Adicionar produto" (começa vazia); a que não pede, não; o corpo do
 *   criar leva `produtos` com a ordem da etapa e a dose em texto; o total previsto é dose × área trabalhada.
 * - Detalhe: os produtos previstos de cada etapa com o total; "Produtos previstos" (editar) só com o planejamento
 *   ABERTO e a etapa nem feita nem pulada; a janela manda a lista inteira para a porta nova.
 */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";

const avisos = vi.hoisted(() => ({ warning: vi.fn(), success: vi.fn(), error: vi.fn() }));
vi.mock("@/lib/maikeNotify", () => ({
  notifySuccess: (...a) => avisos.success(...a),
  notifyWarning: (...a) => avisos.warning(...a),
  notifyError: (...a) => avisos.error(...a),
  notifyInfo: vi.fn(),
  notifyExclusoesEmpilhadas: vi.fn(),
}));

const rede = vi.hoisted(() => ({ nativeRequest: vi.fn(async () => ({})) }));
vi.mock("@/apis/_core/nativeHttpClient.js", () => ({ nativeRequest: (...a) => rede.nativeRequest(...a) }));

import FormularioProcessoArea from "@/components/processos-area/FormularioProcessoArea";
import EtapasDoProcesso from "@/components/processos-area/EtapasDoProcesso";
import { DialogoProdutosPrevistos } from "@/components/processos-area/ProdutosPrevistos";
import { corpoDeCriacao, processoAreaPort } from "@/apis/tarefas/processoAreaNativePort.js";

/** Modelo como /modelos-processo devolve: a etapa diz se o tipo pede produto. Sem produto nenhum. */
const MODELO = {
  id: "mp1",
  nome: "REFORMA",
  vale_para: "PASTAGEM",
  ativo: true,
  etapas: [
    { id: "me1", ordem: 1, tipo_atividade_id: "t1", tipo_atividade_nome: "ADUBAÇÃO", dias_apos_anterior: 0, pede_produto: true },
    { id: "me2", ordem: 2, tipo_atividade_id: "t2", tipo_atividade_nome: "GRADAGEM", dias_apos_anterior: 5, pede_produto: false },
  ],
};
const AREAS = [
  { id: "a1", empresa_id: "emp-1", nome: "PASTO 1", setor_nome: "RETIRO", tipo_cultura: "Pastagem", tamanho_hectares: 20, ativo: true },
  { id: "a2", empresa_id: "emp-1", nome: "PASTO 2", setor_nome: "RETIRO", tipo_cultura: "Pastagem", tamanho_hectares: 30, ativo: true },
];
const PRODUTOS = [
  { id: "p1", nome: "Ureia", unidade_estoque: "KG" },
  { id: "p2", nome: "Calcario", unidade_estoque: "TON" },
];

const escolher = (rotulo, opcao) => {
  fireEvent.click(screen.getByRole("combobox", { name: rotulo }));
  fireEvent.click(screen.getByRole("option", { name: opcao }));
};
const marcarArea = (rotulo) => {
  fireEvent.click(screen.getByRole("combobox", { name: /^Áreas/ }));
  fireEvent.click(screen.getByRole("checkbox", { name: rotulo }));
  fireEvent.keyDown(document.activeElement || document.body, { key: "Escape" });
};
const enviar = () => fireEvent.submit(screen.getByTestId("b1-form-processo-area"));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe("Planejamento — produtos previstos no Novo", () => {
  it("a etapa que pede produto mostra Adicionar produto (começa vazia); a que não pede, não; o criar leva produtos", () => {
    const onSubmit = vi.fn();
    render(<FormularioProcessoArea modelos={[MODELO]} areas={AREAS} processos={[]} isEditing onSubmit={onSubmit} produtosDaFazenda={PRODUTOS} />);
    escolher(/^Modelo/, "REFORMA");
    expect(screen.getByTestId("processo-area-etapa-0-previstos-adicionar")).toBeTruthy();
    expect(screen.getByTestId("processo-area-etapa-0-previstos-vazio")).toBeTruthy();
    expect(screen.queryByTestId("processo-area-etapa-1-previstos-adicionar")).toBeNull();
    expect(screen.queryByTestId("processo-area-etapa-1-previstos-novo")).toBeNull();

    marcarArea("PASTO 1 · RETIRO");
    fireEvent.change(screen.getByTestId("processo-area-data-inicio"), { target: { value: "2027-01-05" } });
    fireEvent.click(screen.getByTestId("processo-area-etapa-0-previstos-adicionar"));
    escolher("Produto previsto 1", "UREIA");
    fireEvent.change(screen.getByTestId("processo-area-etapa-0-previstos-0-dose"), { target: { value: "2,5" } });
    // Total previsto = 2,5 kg/ha × 20 ha (a área trabalhada, que começa no tamanho do pasto).
    expect(screen.getByTestId("processo-area-etapa-0-previstos-0-total").textContent).toBe("50 KG");
    fireEvent.change(screen.getByTestId("processo-area-area-trabalhada"), { target: { value: "10" } });
    expect(screen.getByTestId("processo-area-etapa-0-previstos-0-total").textContent).toBe("25 KG");
    enviar();
    expect(corpoDeCriacao(onSubmit.mock.calls[0][0])).toEqual({
      modelo_processo_id: "mp1",
      area_ids: ["a1"],
      data_inicio: "2027-01-05",
      area_trabalhada_ha: 10,
      produtos: [{ etapa: 1, produto_id: "p1", dose_por_ha: "2.5", unidade: "KG" }],
    });
  });

  it("com várias áreas o total soma os ha de cada área; sem produto ou dose zero não salva; sem linha, sem produtos", () => {
    const onSubmit = vi.fn();
    render(<FormularioProcessoArea modelos={[MODELO]} areas={AREAS} processos={[]} isEditing onSubmit={onSubmit} produtosDaFazenda={PRODUTOS} />);
    escolher(/^Modelo/, "REFORMA");
    marcarArea("PASTO 1 · RETIRO");
    marcarArea("PASTO 2 · RETIRO");
    fireEvent.change(screen.getByTestId("processo-area-data-inicio"), { target: { value: "2027-01-05" } });
    expect(screen.getByTestId("processo-area-previstos-aviso").textContent).toMatch(/cada área escolhida/);
    fireEvent.click(screen.getByTestId("processo-area-etapa-0-previstos-adicionar"));
    enviar();
    expect(onSubmit).not.toHaveBeenCalled();
    escolher("Produto previsto 1", "CALCARIO");
    fireEvent.change(screen.getByTestId("processo-area-etapa-0-previstos-0-dose"), { target: { value: "0" } });
    enviar();
    expect(onSubmit).not.toHaveBeenCalled();
    fireEvent.change(screen.getByTestId("processo-area-etapa-0-previstos-0-dose"), { target: { value: "2" } });
    expect(screen.getByTestId("processo-area-etapa-0-previstos-0-total").textContent).toBe("100 TON");
    enviar();
    expect(onSubmit.mock.calls[0][0].produtos).toEqual([{ etapa: 1, produto_id: "p2", dose_por_ha: "2", unidade: "TON" }]);

    fireEvent.click(screen.getByTestId("processo-area-etapa-0-previstos-0-tirar"));
    enviar();
    expect(corpoDeCriacao(onSubmit.mock.calls[1][0])).not.toHaveProperty("produtos");
  });
});

/** Um planejamento como o servidor devolve: etapa 1 pede produto e tem um previsto. */
const planejamento = (situacao = "ABERTO", situacaoEtapa = "PENDENTE") => ({
  id: "pa1",
  area_nome: "PASTO 1",
  area_trabalhada_ha: 20,
  situacao,
  proxima_etapa: null,
  etapas: [
    {
      id: "pe1",
      ordem: 1,
      tipo_atividade_nome: "ADUBAÇÃO",
      medido_em: "HA",
      pede_produto: true,
      situacao: situacaoEtapa,
      produtos_previstos: [{ id: "x1", ordem: 1, produto_id: "p1", produto_nome: "Ureia", unidade: "KG", dose_por_ha: 2.5 }],
      pode: {},
      apontamentos: [],
    },
    { id: "pe2", ordem: 2, tipo_atividade_nome: "GRADAGEM", medido_em: "HA", pede_produto: false, situacao: "PENDENTE", produtos_previstos: [], pode: {}, apontamentos: [] },
  ],
});
const acoesMock = () => ({
  onLancar: vi.fn(),
  onPular: vi.fn(),
  onReabrir: vi.fn(),
  onDesfazerPulo: vi.fn(),
  onEditarApontamento: vi.fn(),
  onExcluirApontamento: vi.fn(),
  onProdutosPrevistos: vi.fn(),
});

describe("Planejamento — produtos previstos no detalhe", () => {
  it("mostra produto, dose/ha e o total previsto (dose × área trabalhada)", () => {
    render(<EtapasDoProcesso processo={planejamento()} acoes={null} />);
    expect(screen.getByTestId("processo-area-etapa-0-previsto-0").textContent).toBe("UREIA 2,5 KG/ha · total 50 KG");
    expect(screen.queryByTestId("processo-area-etapa-1-previstos")).toBeNull();
  });

  it("editar só com ABERTO e etapa pendente ou em andamento; feita, pulada, concluído e cancelado são só leitura", () => {
    const casos = [
      ["ABERTO", "PENDENTE", true],
      ["ABERTO", "EM_ANDAMENTO", true],
      ["ABERTO", "FEITA", false],
      ["ABERTO", "PULADA", false],
      ["CONCLUIDO", "FEITA", false],
      ["CANCELADO", "PENDENTE", false],
    ];
    for (const [situacao, etapa, pode] of casos) {
      const acoes = acoesMock();
      render(<EtapasDoProcesso processo={planejamento(situacao, etapa)} acoes={acoes} />);
      const botao = screen.queryByTestId("processo-etapa-0-produtos-previstos");
      expect(Boolean(botao), `${situacao}/${etapa}`).toBe(pode);
      if (botao) {
        fireEvent.click(botao);
        expect(acoes.onProdutosPrevistos).toHaveBeenCalledWith(expect.objectContaining({ id: "pe1" }));
      }
      // A etapa que não pede produto nunca tem o botão.
      expect(screen.queryByTestId("processo-etapa-1-produtos-previstos")).toBeNull();
      cleanup();
    }
  });

  it("a janela troca a dose, inclui e tira; grava a lista inteira pela porta nova (PUT da etapa)", async () => {
    const onConfirmar = vi.fn();
    const p = planejamento();
    render(<DialogoProdutosPrevistos aberto processo={p} etapa={p.etapas[0]} produtosDaFazenda={PRODUTOS} onFechar={vi.fn()} onConfirmar={onConfirmar} />);
    expect(screen.getByTestId("produtos-previstos-0-dose")).toHaveProperty("value", "2,5");
    expect(screen.getByTestId("produtos-previstos-0-total").textContent).toBe("50 KG");
    fireEvent.change(screen.getByTestId("produtos-previstos-0-dose"), { target: { value: "3" } });
    fireEvent.click(screen.getByTestId("produtos-previstos-adicionar"));
    escolher("Produto previsto 2", "CALCARIO");
    fireEvent.change(screen.getByTestId("produtos-previstos-1-dose"), { target: { value: "1,25" } });
    fireEvent.click(screen.getByTestId("produtos-previstos-gravar"));
    expect(onConfirmar).toHaveBeenLastCalledWith([
      { produto_id: "p1", dose_por_ha: "3", unidade: "KG" },
      { produto_id: "p2", dose_por_ha: "1,25", unidade: "TON" },
    ]);

    // Produto repetido não grava.
    escolher("Produto previsto 2", "UREIA");
    fireEvent.click(screen.getByTestId("produtos-previstos-gravar"));
    expect(onConfirmar).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("produtos-previstos-1-tirar"));
    fireEvent.click(screen.getByTestId("produtos-previstos-0-tirar"));
    fireEvent.click(screen.getByTestId("produtos-previstos-gravar"));
    expect(onConfirmar).toHaveBeenLastCalledWith([]);

    await processoAreaPort.trocarProdutosPrevistos("pa1", "pe1", [{ produto_id: "p2", dose_por_ha: "1,25" }]);
    expect(rede.nativeRequest).toHaveBeenCalledWith(
      "/processos-area/pa1/etapas/pe1/produtos",
      { method: "PUT", body: { produtos: [{ produto_id: "p2", dose_por_ha: "1.25" }] }, autenticado: true },
      { operation: "trocarProdutosPrevistosProcessoArea", resource: "ProcessoArea" },
    );
  });
});
