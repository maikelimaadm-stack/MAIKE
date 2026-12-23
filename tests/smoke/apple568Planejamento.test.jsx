/**
 * D-PROD-568 — Planejamento e atividades, o visual (itens 13 a 22 da revisão para a Apple): a escolha de vários pastos
 * na lista do sistema, o "+" da tela Atividades no topo, o detalhe da lançada sem "Voltar" escrito, as etapas e o custo
 * por pasto em lista no celular, a foto com a área segura e os textos da lista de atividades.
 */
import React from "react";
import fs from "node:fs";
import path from "node:path";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup, act } from "@testing-library/react";

let celular = false;
// O "Operador responsável" já vem com quem está lançando (a sessão).
vi.mock("@/lib/AuthContext", async (orig) => ({ ...(await orig()), useAuth: () => ({ user: { id: "u-1", nome: "Ana Lima" } }) }));
vi.mock("@/components/common/MobileSheet", async (importOriginal) => ({
  ...(await importOriginal()),
  useCelular: () => celular,
}));

/**
 * O último pedido feito à lista do sistema, por título (e se ela "está" no aparelho). Por título porque no celular a
 * tela tem mais de uma lista (modelo Base1, D-PROD-593: "Onde foi feita" também é uma linha de escolha).
 */
const lista = { pedidos: /** @type {Map<string, any>} */ (new Map()), noSistema: false };
vi.mock("@/lib/nativo/listaDoSistema", async (importOriginal) => ({
  ...(await importOriginal()),
  useListaDoSistema: (/** @type {any} */ p) => {
    lista.pedidos.set(p.titulo, p);
    return lista.noSistema && Boolean(p.aberta);
  },
}));
/** O pedido da lista dos pastos. */
const pedidoDosPastos = () => lista.pedidos.get("Pastos");

const { default: OndeFoiFeita, PASTOS_POR_VEZ_MAX, ONDE_COM_AREAS } = await import("@/components/lancar-atividade/OndeFoiFeita");
const { default: EtapasDoProcesso } = await import("@/components/processos-area/EtapasDoProcesso");
const { default: DialogoCustoPorPasto } = await import("@/components/processos-area/DialogoCustoPorPasto");
const { default: VisualizadorDeFotos } = await import("@/components/tarefas/VisualizadorDeFotos");
const { quantidadeDaLancada, rotuloDaQuantidadeFeita } = await import("@/components/lancar-atividade/regrasDaTela");
const { MobileShellProvider, useMobileShellState, usePublishAcaoDoTopo } = await import("@/lib/mobileShellContext");

afterEach(() => {
  cleanup();
  celular = false;
  lista.pedidos.clear();
  lista.noSistema = false;
});

const PASTOS = [
  { id: "a1", nome: "Pasto 1", tamanho_hectares: 12, setor_id: "s1", setor_nome: "Norte" },
  { id: "a2", nome: "Pasto 2", tamanho_hectares: 0, setor_id: null },
  { id: "a3", nome: "Pasto 3", tamanho_hectares: 0, setor_id: "s1", setor_nome: "Norte" },
];

const montarOnde = (/** @type {any} */ extra = {}) => {
  const onAreaIds = vi.fn();
  render(
    <OndeFoiFeita
      onde={ONDE_COM_AREAS}
      onOnde={() => {}}
      areas={PASTOS}
      areaIds={[]}
      onAreaIds={onAreaIds}
      centros={[]}
      centroId=""
      onCentro={() => {}}
      {...extra}
    />,
  );
  return onAreaIds;
};

describe("D-PROD-568 — item 13: vários pastos na lista do sistema", () => {
  it("no celular com a lista do sistema: primeiro os setores, depois os pastos do setor, que marca vários (D-PROD-761)", () => {
    celular = true;
    lista.noSistema = true;
    const onAreaIds = montarOnde({ areaIds: ["a2"] });
    fireEvent.click(screen.getByTestId("atividade-add-pasto"));
    expect(screen.queryByTestId("atividade-pastos-lista")).toBeNull();
    const setores = lista.pedidos.get("Setor");
    expect(setores).toMatchObject({ aberta: true });
    expect(setores.opcoes).toEqual([
      { id: "s1", rotulo: "NORTE", detalhe: "2 pastos" },
      { id: "__sem_setor__", rotulo: "Sem setor", detalhe: "1 pasto" },
    ]);
    // O aparelho avisa a escolha e, na mesma hora, que a lista fechou: a folha segue para os pastos.
    act(() => {
      setores.aoEscolher("s1");
      setores.aoFechar();
    });
    const pastos = lista.pedidos.get("NORTE");
    expect(pastos).toMatchObject({ aberta: true, multipla: true, marcados: [] });
    expect(pastos.opcoes.map((/** @type {any} */ o) => [o.id, o.detalhe])).toEqual([["a1", "12 ha"], ["a3", null]]);
    // O que já estava marcado em outro setor continua.
    pastos.aoMarcar(["a1", "a3"]);
    expect(onAreaIds).toHaveBeenCalledWith(["a2", "a1", "a3"]);
  });

  it("fechar a lista dos setores sem escolher fecha tudo", () => {
    celular = true;
    lista.noSistema = true;
    montarOnde();
    fireEvent.click(screen.getByTestId("atividade-add-pasto"));
    act(() => lista.pedidos.get("Setor").aoFechar());
    lista.pedidos.clear();
    fireEvent.click(screen.getByTestId("atividade-add-pasto"));
    expect(lista.pedidos.get("Setor")).toMatchObject({ aberta: true });
  });

  it("no limite, as linhas não marcadas ficam travadas e o excesso não entra", () => {
    celular = true;
    lista.noSistema = true;
    const muitos = Array.from({ length: PASTOS_POR_VEZ_MAX + 1 }, (_, i) => ({ id: `p${i}`, nome: `P${i}` }));
    const onAreaIds = montarOnde({ areas: muitos, areaIds: muitos.slice(0, PASTOS_POR_VEZ_MAX).map((a) => a.id) });
    fireEvent.click(screen.getByTestId("atividade-add-pasto"));
    const livre = pedidoDosPastos().opcoes.find((/** @type {any} */ o) => o.id === `p${PASTOS_POR_VEZ_MAX}`);
    expect(livre.desativada).toBe(true);
    expect(pedidoDosPastos().rodape).toContain(String(PASTOS_POR_VEZ_MAX));
    pedidoDosPastos().aoMarcar(muitos.map((a) => a.id));
    expect(onAreaIds.mock.calls.at(-1)[0]).toHaveLength(PASTOS_POR_VEZ_MAX);
  });

  it("sem a lista do sistema (site, Android), a folha da página de sempre", () => {
    montarOnde();
    fireEvent.click(screen.getByTestId("atividade-add-pasto"));
    expect(screen.queryByTestId("atividade-pastos-lista")).toBeNull();
    expect(screen.getByTestId("atividade-pastos-escolha-setor").textContent).toBe("Escolha o setor para ver os pastos.");
    fireEvent.click(screen.getByRole("radio", { name: "NORTE" }));
    expect(screen.getByTestId("atividade-pastos-lista")).toBeTruthy();
  });
});

describe("D-PROD-568 — item 15: o botão de ação da tela no topo do celular", () => {
  it("a tela publica o botão e o tira ao sair", () => {
    const aoTocar = vi.fn();
    /** @type {any} */
    let lido = null;
    function Leitor() {
      lido = useMobileShellState().acaoDoTopo ?? null;
      return null;
    }
    function Tela() {
      usePublishAcaoDoTopo({ rotulo: "Nova atividade", acao: "novo", aoTocar });
      return null;
    }
    const { rerender } = render(
      <MobileShellProvider>
        <Tela />
        <Leitor />
      </MobileShellProvider>,
    );
    expect(lido).toMatchObject({ rotulo: "Nova atividade", acao: "novo" });
    act(() => lido.aoTocar());
    expect(aoTocar).toHaveBeenCalledTimes(1);
    rerender(
      <MobileShellProvider>
        <Leitor />
      </MobileShellProvider>,
    );
    expect(lido).toBeNull();
  });

  it("a tela Atividades esconde o título repetido no celular e o topo desenha o + com o símbolo do sistema", () => {
    const pagina = fs.readFileSync(path.resolve("src/pages/LancarAtividade.jsx"), "utf8");
    expect(pagina).toContain("usePublishAcaoDoTopo");
    expect(pagina).toContain("max-md:hidden");
    expect(pagina).not.toContain('from "lucide-react"');
    const layout = fs.readFileSync(path.resolve("src/Layout.jsx"), "utf8");
    expect(layout).toContain("data-topo-simbolo={sfDaAcao(acaoPublicada.acao)}");
  });
});

const ETAPAS = {
  id: "pa1",
  situacao: "ABERTO",
  area_trabalhada_ha: 60,
  pode_editar_apontamentos: true,
  pode_excluir_apontamentos: true,
  proxima_etapa: { id: "e1", ordem: 1 },
  etapas: [
    {
      id: "e1",
      ordem: 1,
      tipo_atividade_nome: "Calagem",
      situacao: "PENDENTE",
      data_prevista: "2027-01-05",
      medido_em: "HA",
      feito_total: 20,
      atraso_dias: 3,
      pode: { lancar: true, pular: true },
      apontamentos: [{ id: "ap1", data: "2027-01-06", quantidade: 20, medido_em: "HA", usuario_nome: "Ana" }],
    },
  ],
};

describe("D-PROD-568 — item 19: etapas e custo por pasto em lista no celular", () => {
  it("cada etapa vira uma linha com resumo, atraso em vermelho e o ⋯ com as ações", () => {
    celular = true;
    const acoes = { onLancar: vi.fn(), onPular: vi.fn(), onEditarApontamento: vi.fn(), onExcluirApontamento: vi.fn() };
    render(<EtapasDoProcesso processo={ETAPAS} acoes={acoes} />);
    expect(screen.getByTestId("processo-etapas-celular")).toBeTruthy();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByTestId("processo-etapa-celular-0-resumo").textContent).toContain("05/01/2027");
    expect(screen.getByTestId("processo-etapa-celular-0-atraso").textContent).toBe("Atrasada 3 dias");
    fireEvent.click(screen.getByTestId("processo-etapa-celular-0-menu"));
    fireEvent.click(screen.getByRole("menuitem", { name: /Pular etapa/ }));
    expect(acoes.onPular).toHaveBeenCalledWith(ETAPAS.etapas[0]);
    fireEvent.click(screen.getByTestId("processo-etapa-celular-0-apontamento-0-menu"));
    fireEvent.click(screen.getByRole("menuitem", { name: /Excluir/ }));
    expect(acoes.onExcluirApontamento).toHaveBeenCalledWith(ETAPAS.etapas[0], ETAPAS.etapas[0].apontamentos[0]);
  });

  it("no computador a tabela fica", () => {
    render(<EtapasDoProcesso processo={ETAPAS} acoes={{ onLancar: vi.fn() }} />);
    expect(screen.queryByTestId("processo-etapas-celular")).toBeNull();
    expect(screen.getByTestId("processo-etapa-0-lancar")).toBeTruthy();
  });

  it("o custo por pasto no celular: uma linha por área com o total e o R$/ha", () => {
    celular = true;
    const processos = [
      { id: "p1", area_id: "a1", area_nome: "Pasto 1", area_tamanho_ha: 10, custo: { total: 1000, produtos: 600, maquinas: 300, mao_de_obra: 100, linhas_sem_custo: 0 } },
    ];
    render(<DialogoCustoPorPasto aberto processos={processos} avulsos={[]} onFechar={() => {}} />);
    const linha = screen.getByTestId("custo-por-pasto-celular-0");
    expect(linha.textContent).toContain("Pasto 1");
    expect(linha.textContent).toMatch(/\/ha/);
  });
});

describe("D-PROD-568 — item 20: a foto em tela cheia respeita a área segura", () => {
  it("o ✕ e o contador descem da ilha; as miniaturas sobem da barra de gesto", () => {
    render(<VisualizadorDeFotos fotos={["a.jpg", "b.jpg"]} indice={0} onMudar={() => {}} onFechar={() => {}} />);
    const fechar = screen.getByRole("button", { name: "Fechar foto" });
    expect(fechar.getAttribute("style")).toContain("safe-area-inset-top");
    expect(fechar.className).toContain("p-3");
    const miniatura = screen.getAllByRole("button").find((b) => b.querySelector("img"));
    expect(miniatura?.parentElement?.getAttribute("style")).toContain("safe-area-inset-bottom");
  });
});

describe("D-PROD-568 — item 22: os textos da lançada", () => {
  it("'ha' só na medida em ha; 'Área feita' só com pasto em ha", () => {
    expect(quantidadeDaLancada({ quantidade: 12.5, medido_em: "HA" })).toBe("12,5 ha");
    expect(quantidadeDaLancada({ quantidade: 3 })).toBe("3");
    expect(quantidadeDaLancada({ quantidade: 3, medido_em: "HORA" })).toBe("3");
    expect(rotuloDaQuantidadeFeita({ medido_em: "HA" }, true)).toBe("Área feita");
    expect(rotuloDaQuantidadeFeita({ medido_em: "HA" }, false)).toBe("Quantidade feita");
    expect(rotuloDaQuantidadeFeita({}, true)).toBe("Quantidade feita");
  });
});

describe("D-PROD-568 — item 18: sem cor fixa nas telas do planejamento", () => {
  it("as linhas das tabelas e os avisos usam os tokens do tema", () => {
    for (const arquivo of [
      "src/components/processos-area/EtapasDoProcesso.jsx",
      "src/components/processos-area/DialogoCustoPorPasto.jsx",
      "src/components/processos-area/ProdutosPrevistos.jsx",
      "src/components/processos-area/DialogoCancelarProcesso.jsx",
      "src/components/tarefas/ResumoTarefasMapa.jsx",
    ]) {
      const fonte = fs.readFileSync(path.resolve(arquivo), "utf8");
      expect(fonte, arquivo).not.toMatch(/border-slate-100|text-red-\d|text-amber-\d|#dc2626|#fee2e2/);
    }
  });
});
