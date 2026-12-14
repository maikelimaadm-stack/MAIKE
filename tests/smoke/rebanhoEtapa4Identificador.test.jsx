// @vitest-environment jsdom
/**
 * Rebanho etapa 4 — tela dos grupos do modelo novo (pasto + categoria).
 * DetalhesLote, o catálogo, os blocos e os formulários REAIS; mocks só na borda
 * (serviços de rede, toast, diálogo). Ninguém escolhe a origem: ela é só rastreio.
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent, act, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const servico = vi.hoisted(() => ({
  listarProdutosDaEmpresa: vi.fn(async () => []),
  criarEventoSuplementacao: vi.fn(),
  registrarSuplementacaoEmLote: vi.fn(),
  registrarManejoRebanho: vi.fn(),
  registrarBaixaRebanho: vi.fn(),
  registrarTransferenciaLedger: vi.fn(),
  registrarIdentificadorRebanho: vi.fn(),
  listarTodasMovimentacoes: vi.fn(async () => []),
  editarInformacaoPosicaoNoServidor: vi.fn(),
}));
const toast = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn(), warning: vi.fn(), info: vi.fn() }));
const formulario = vi.hoisted(() => (nome) => async () => {
  const { createElement } = await import("react");
  return { default: () => createElement("div", { "data-testid": `form-${nome}` }) };
});
const cache = vi.hoisted(() => {
  const c = { getMapaCachedData: vi.fn(async () => []), refreshMapaCacheEntry: vi.fn(async () => []) };
  c.refreshMapaCacheEntryDetalhado = vi.fn(async (k, e, o) => ({ dados: await c.refreshMapaCacheEntry(k, e, o), origem: "rede", erro: null }));
  return c;
});

vi.mock("@/services/loteManejoService", () => servico);
vi.mock("@/services/mapaCacheService", () => cache);
vi.mock("@/services/mapaService", () => ({ listarIconesPorTipoEntidade: async () => [] }));
vi.mock("@/services/sessionService", () => ({ getCurrentUser: async () => ({ id: "u-1", cliente_id: "c-1" }) }));
vi.mock("@/hooks/useEmpresaSelecionadaId", () => ({ useEmpresaSelecionadaId: () => "emp-1" }));
vi.mock("@/components/lotes/ExcluirMovimentacao", () => ({ escopoDoUsuario: () => "c-1:u-1" }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ open, children }) => (open ? <div role="dialog">{children}</div> : null),
  DialogContent: ({ children }) => <div>{children}</div>,
  DialogHeader: ({ children }) => <div>{children}</div>,
  DialogTitle: ({ children }) => <div>{children}</div>,
  DialogDescription: ({ children }) => <div>{children}</div>,
}));
vi.mock("@/components/lotes/FormularioMovimentacaoLote", formulario("mover"));
vi.mock("@/components/lotes/FormularioMorte", formulario("morte"));
vi.mock("@/components/lotes/FormularioNascimento", formulario("nascimento"));
vi.mock("@/components/lotes/FormularioAbate", formulario("abate"));
vi.mock("@/components/lotes/FormularioMudancaCategoria", formulario("mudanca"));
vi.mock("@/components/lotes/FormularioPesagem", formulario("pesagem"));
vi.mock("@/components/lotes/HistoricoMovimentacoes", formulario("historico"));
vi.mock("@/components/suplementacao/HistoricoSuplementacaoLote", formulario("historico-supl"));

const { default: DetalhesLote } = await import("@/components/mapa/DetalhesLote");
const { BlocosLote } = await import("@/components/mapa/detalhes-lote/BlocosLote");
const { montarModeloDetalhes, grupoDoItem } = await import("@/components/mapa/detalhes-lote/catalogo");
const { cartoesDaMovimentacao } = await import("@/components/mapa/detalhes-lote/historicoDoPasto");
const { corpoInformacaoPosicao } = await import("@/services/informacaoPosicaoService");

const HOJE = new Date(2026, 11, 1);
const isoLocal = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const diasAtras = (n, base = new Date()) => {
  const d = new Date(base.getFullYear(), base.getMonth(), base.getDate());
  d.setDate(d.getDate() - n);
  return isoLocal(d);
};

/** Item do modelo antigo (posição por entrada), como os testes anteriores. */
const posicaoAntiga = (id, extra = {}) => ({
  id, posicao_id: id, __posicao: true, nome: `GRUPO ${id}`, numero_lote: "7", categoria: "BOI", sexo: "Macho", categoria_manejo_nome: "Recria",
  quantidade_cabecas: 12, peso_medio_kg: 410, area_atual_id: "a1", area_atual_nome: "PASTO A", status: "Ativo", lote_entrada_id: `entrada-${id}`,
  identificador_nome: "Brinco", identificador_sigla: "BR", identificador_cor: "#2c303e", sistema_produtivo: "Pasto", data_entrada: "2026-10-25",
  ...extra,
});
/** Grupo do modelo novo: sem entrada, com origens e `identificador_desde`. */
const grupoNovo = (id, extra = {}) => ({
  ...posicaoAntiga(id),
  nome: `PASTO A · BOI ${id}`,
  modelo: "pasto_categoria",
  lote_entrada_id: null,
  numero_lote: null,
  linhagem: [],
  identificador_nome: null,
  identificador_sigla: null,
  identificador_cor: null,
  identificador_desde: null,
  origens: [
    { origem_id: "o1", cabecas: 8, numero_entrada: 3, tipo: "ENTRADA", data_entrada: "2026-09-01", rotulo: "Entrada 3 · 01/09/2026" },
    { origem_id: "o2", cabecas: 4, numero_entrada: null, tipo: "NASCIMENTO", data_entrada: "2026-10-02", rotulo: "Nascimento · 02/10/2026" },
  ],
  ...extra,
});

let client;
let onClose;
const renderizar = async (lotes, permissions = {}) => {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["mapa-lotes", "emp-1"], lotes);
  client.setQueryData(["mapa-cache", "lotes", "emp-1", "default"], lotes);
  onClose = vi.fn();
  const utils = render(
    <QueryClientProvider client={client}>
      <DetalhesLote lotes={lotes} onClose={onClose} permissions={permissions} />
    </QueryClientProvider>
  );
  await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
  return utils;
};
const clicar = (el) => act(async () => { fireEvent.click(el); await new Promise((r) => setTimeout(r, 10)); });
const abrirManejos = async () => {
  const rodapeManejos = screen.queryByRole("button", { name: "Manejos" });
  if (rodapeManejos) await clicar(rodapeManejos);
};
const digitar = (rotulo, valor) => act(async () => { fireEvent.change(screen.getByLabelText(rotulo), { target: { value: valor } }); });
const registrar = () => act(async () => {
  fireEvent.click(screen.getByRole("button", { name: "Registrar" }));
  await new Promise((r) => setTimeout(r, 20));
});

beforeEach(() => {
  Object.defineProperty(window.navigator, "onLine", { value: true, configurable: true });
  window.localStorage.clear();
  vi.clearAllMocks();
  cache.refreshMapaCacheEntry.mockImplementation(async () => []);
});
afterEach(() => cleanup());

describe("aviso do identificador (mais de 30 dias)", () => {
  it("> 30 dias: 'Identificador há N dias'; ≤ 30: nada; modelo antigo: nada", () => {
    expect(grupoDoItem(grupoNovo("p1", { identificador_sigla: "AZ", identificador_desde: diasAtras(31, HOJE) }), HOJE).avisoIdentificador).toBe("Identificador há 31 dias");
    expect(grupoDoItem(grupoNovo("p1", { identificador_sigla: "AZ", identificador_desde: diasAtras(30, HOJE) }), HOJE).avisoIdentificador).toBeNull();
    expect(grupoDoItem(grupoNovo("p1", { identificador_desde: null }), HOJE).avisoIdentificador).toBeNull();
    const antigo = grupoDoItem(posicaoAntiga("p1", { identificador_desde: diasAtras(90, HOJE) }), HOJE);
    expect(antigo).toEqual({ modeloNovo: false, diasIdentificador: null, avisoIdentificador: null, origens: [] });
  });

  it("bloco Identificação mostra o aviso só acima de 30 dias", () => {
    const m = montarModeloDetalhes({ area: null, lotes: [grupoNovo("p1", { identificador_sigla: "AZ", identificador_desde: diasAtras(45, HOJE) }), grupoNovo("p2", { identificador_sigla: "VD", identificador_desde: diasAtras(10, HOJE) })], hoje: HOJE });
    const { unmount } = render(<div className="mk-dp"><BlocosLote lote={m.lotes[0]} /></div>);
    expect(screen.getByTestId("aviso-identificador").textContent).toBe("Identificador há 45 dias");
    unmount();
    render(<div className="mk-dp"><BlocosLote lote={m.lotes[1]} /></div>);
    expect(screen.queryByTestId("aviso-identificador")).toBeNull();
  });

  it("linha do grupo na lista do pasto mostra o aviso (só o grupo com mais de 30 dias)", async () => {
    await renderizar([
      grupoNovo("p1", { identificador_sigla: "AZ", identificador_desde: diasAtras(40) }),
      grupoNovo("p2", { categoria: "VACA", identificador_sigla: "VD", identificador_desde: diasAtras(5) }),
    ]);
    const lista = screen.queryByRole("button", { name: "Lista", exact: true });
    if (lista) await clicar(lista);
    const avisos = screen.getAllByTestId("aviso-identificador");
    expect(avisos.map((a) => a.textContent)).toEqual(["Identificador há 40 dias"]);
  });
});

describe("De onde vieram (só leitura, só no modelo novo)", () => {
  it("modelo novo: 'rótulo · N cab' de cada origem; modelo antigo: não aparece", () => {
    const m = montarModeloDetalhes({ area: null, lotes: [grupoNovo("p1"), posicaoAntiga("p2")], hoje: HOJE });
    const { unmount } = render(<div className="mk-dp"><BlocosLote lote={m.lotes[0]} /></div>);
    const linha = screen.getByTestId("de-onde-vieram");
    expect(linha.textContent).toContain("De onde vieram");
    expect(linha.textContent).toContain("Entrada 3 · 01/09/2026 · 8 cab");
    expect(linha.textContent).toContain("Nascimento · 02/10/2026 · 4 cab");
    // nenhum controle para escolher a origem
    expect(within(linha).queryByRole("textbox")).toBeNull();
    expect(within(linha).queryByRole("combobox")).toBeNull();
    unmount();
    render(<div className="mk-dp"><BlocosLote lote={m.lotes[1]} /></div>);
    expect(screen.queryByTestId("de-onde-vieram")).toBeNull();
    expect(screen.queryByText("De onde vieram")).toBeNull();
  });
});

describe("Junção e Identificador nos manejos", () => {
  it("modelo novo: sem Juntar Lotes; com Identificador", async () => {
    await renderizar([grupoNovo("p1"), grupoNovo("p2")]);
    await abrirManejos();
    expect(screen.getByRole("button", { name: "Mover" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Juntar Lotes" })).toBeNull();
    expect(screen.getByRole("button", { name: "Identificador" })).toBeTruthy();
  });

  it("posição antiga (anterior à migração): sem Juntar Lotes (saiu na etapa 3B-1) e sem Identificador", async () => {
    await renderizar([posicaoAntiga("p1"), posicaoAntiga("p2")]);
    await abrirManejos();
    expect(screen.queryByRole("button", { name: "Juntar Lotes" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Identificador" })).toBeNull();
  });
});

describe("formulário do Identificador", () => {
  it("envia o corpo do contrato (sem campo de origem) e fecha", async () => {
    servico.registrarIdentificadorRebanho.mockResolvedValue({ evento: {}, movimentacao: {}, posicoes: [] });
    await renderizar([grupoNovo("p1")]);
    await abrirManejos();
    await clicar(screen.getByRole("button", { name: "Identificador" }));
    // D-PROD-435: o grupo aparece pela categoria de manejo cadastrada, sem o nome montado pelo servidor.
    expect(screen.getByTestId("identificador-alvo").textContent).toContain("Recria");
    expect(screen.getByTestId("identificador-alvo").textContent).not.toContain("PASTO A · BOI");
    // data padrão: hoje
    expect(screen.getByLabelText("Data").value).toBe(isoLocal(new Date()).split("-").reverse().join("/")); // calendário Base1 (D-PROD-448)
    await digitar("Quantidade de animais", "5");
    await digitar("Sigla", " az ");
    await digitar("Data", "2026-11-20");
    await registrar();

    expect(servico.registrarIdentificadorRebanho).toHaveBeenCalledTimes(1);
    const corpo = servico.registrarIdentificadorRebanho.mock.calls[0][0];
    expect(corpo).toEqual({
      operation_id: expect.any(String),
      empresa_id: "emp-1",
      posicao_id: "p1",
      quantidade: 5,
      data_movimentacao: "2026-11-20",
      identificador: { sigla: "AZ" },
    });
    expect(JSON.stringify(corpo)).not.toMatch(/origem|lote_entrada|numero_lote/);
    expect(toast.success).toHaveBeenCalledWith("Identificador registrado");
    expect(onClose).toHaveBeenCalled();
    for (const fn of ["registrarManejoRebanho", "registrarBaixaRebanho", "registrarTransferenciaLedger", "editarInformacaoPosicaoNoServidor"]) {
      expect(servico[fn], fn).not.toHaveBeenCalled();
    }
  });

  it("remover identificador envia identificador: null", async () => {
    servico.registrarIdentificadorRebanho.mockResolvedValue({ evento: {}, movimentacao: {}, posicoes: [] });
    await renderizar([grupoNovo("p1", { identificador_sigla: "AZ", identificador_desde: "2026-10-01" })]);
    await abrirManejos();
    await clicar(screen.getByRole("button", { name: "Identificador" }));
    await clicar(screen.getByRole("radio", { name: "Remover identificador" }));
    expect(screen.queryByLabelText("Sigla")).toBeNull();
    await registrar();
    const corpo = servico.registrarIdentificadorRebanho.mock.calls[0][0];
    expect(corpo.identificador).toBeNull();
    expect(corpo.quantidade).toBe(12);
  });

  it("sem sigla nem nome: não envia e explica", async () => {
    await renderizar([grupoNovo("p1")]);
    await abrirManejos();
    await clicar(screen.getByRole("button", { name: "Identificador" }));
    await registrar();
    expect(servico.registrarIdentificadorRebanho).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe("Informe a sigla ou o nome do identificador.");
  });

  it("recusa do servidor vira mensagem em português; o diálogo continua aberto", async () => {
    servico.registrarIdentificadorRebanho.mockRejectedValue(Object.assign(new Error("x"), { code: "API_OPERATION_FAILED", cause: { code: "REBANHO_IDENTIFICADOR_IGUAL" } }));
    await renderizar([grupoNovo("p1")]);
    await abrirManejos();
    await clicar(screen.getByRole("button", { name: "Identificador" }));
    await digitar("Sigla", "AZ");
    await registrar();
    expect(toast.error).toHaveBeenCalledWith("Estes animais já estão com este identificador. Nada foi gravado.");
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByLabelText("Sigla")).toBeTruthy();
  });
});

describe("Renomear / Atribuir lote no grupo do modelo novo (MAIKE-REBANHO-LOTES-01)", () => {
  it("substitui Editar Informação por Atribuir lote / Renomear lote sem misturar identificador; contrato legado continua sem identificador", async () => {
    await renderizar([grupoNovo("p1")]);
    await abrirManejos();
    expect(screen.queryByRole("button", { name: "Editar Informação" })).toBeNull();
    await clicar(screen.getByRole("button", { name: "Atribuir lote" }));
    expect(screen.getByLabelText("Novo nome do lote")).toBeTruthy();
    expect(screen.queryByLabelText("Identificador (sigla)")).toBeNull();
    expect(screen.queryByLabelText("Identificador (nome)")).toBeNull();
    // o corpo legado nunca leva identificador para o grupo novo
    const { corpo } = corpoInformacaoPosicao({ posicao: grupoNovo("p1"), valores: { nome: "NOVO", identificador_sigla: "XX" }, empresaId: "emp-1" });
    expect(corpo).toEqual({ empresa_id: "emp-1", nome: "NOVO" });
  });
});

describe("histórico", () => {
  it("movimento 'Identificador' tem título próprio", () => {
    const cartoes = cartoesDaMovimentacao({ id: "m1", tipo: "Identificador", lote: "PASTO A · BOI", quantidade_animais: 5, data_movimentacao: "2026-11-20T12:00:00.000Z" }, { areaId: "a1", areaNome: "PASTO A", areas: [] });
    expect(cartoes).toHaveLength(1);
    expect(cartoes[0].titulo).toBe("Identificador");
    expect(cartoes[0].linhas.find((l) => l.rotulo === "Quantidade").valor).toBe("5");
  });
});

describe('Etapa 4 — o movimento Identificador pode ser excluído (achado da revisão)', () => {
  it('entra na classificação dos movimentos cancelados pelo servidor', async () => {
    const { TIPOS_COM_CANCELAMENTO, tipoTemExclusao } = await import('@/domain/lotes/situacaoMovimento');
    expect(TIPOS_COM_CANCELAMENTO).toContain('Identificador');
    if (typeof tipoTemExclusao === 'function') {
      expect(tipoTemExclusao({ tipo: 'Identificador', situacao: 'ativo', efeito_servidor: { comando: 'rebanho_ledger', evento_id: 'ev-1' } })).toBe(true);
    }
  });
});
