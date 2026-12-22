// @vitest-environment jsdom
/**
 * D-PROD-568 — Rebanho e manejo (PR de visual).
 *
 *  V6.  Início: os rótulos do gráfico dos 30 dias ficam fora do SVG esticado, numa linha de texto embaixo.
 *  V7.  Escolha do pasto: no iPhone é a lista do sistema, com os setores como seções e a pesquisa em todos; na web, a
 *       folha da página continua.
 *  V9.  Categorias dos manejos: a caixa e o nome são um alvo de toque só (tocar no nome marca).
 *  V10. Entrada de animais: no celular, cada linha é um cartão empilhado (sem a tabela de 720 px).
 *  V12. Bebedouro: a hora no desenho do campo de data; os números com o teclado decimal.
 *  V13. Textos mínimos pelo token e explicação no toque ("i" que abre o aviso do sistema).
 *  V14. "Identificador" com o ícone da etiqueta, separado do "Editar Informação".
 *  V15. Saída sem os textos de abate.
 */
import React from "react";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";

const nativo = vi.hoisted(() => ({ ligado: false, pedidos: /** @type {any[]} */ ([]), resposta: /** @type {any} */ (null) }));
vi.mock("@/lib/nativo/abasNativasIos", async (original) => ({
  .../** @type {any} */ (await original()),
  listaDoSistemaDisponivel: () => nativo.ligado,
  corDaAbaAtiva: () => "",
  abrirListaNativa: (/** @type {any} */ pedido) => {
    nativo.pedidos.push(pedido);
    return Promise.resolve(nativo.resposta);
  },
  atualizarListaNativa: async () => ({}),
  fecharListaNativa: async () => ({}),
  ouvirListaNativa: async () => () => {},
}));

const aviso = vi.hoisted(() => ({ avisar: vi.fn(async () => undefined) }));
vi.mock("@/lib/maikeConfirmar", async (original) => ({ .../** @type {any} */ (await original()), avisar: aviso.avisar }));

const svc = vi.hoisted(() => ({
  lerRebanhoDoInicio: vi.fn(),
  lerSerieDoRebanho: vi.fn(),
  lerAreasDoInicio: vi.fn(),
  lerEstoqueDoInicio: vi.fn(),
  lerTarefasDoInicio: vi.fn(),
}));
vi.mock("@/services/inicioService", () => svc);
vi.mock("@/hooks/useEmpresaSelecionadaId", () => ({ useEmpresaSelecionadaId: () => "emp-1" }));

import Inicio from "@/pages/Inicio";
import { diaIsoAtras } from "@/domain/inicio/resumoInicio";
import EscolhaPasto, { opcoesDaListaDoSistema } from "@/components/lotes/EscolhaPasto";
import { LinhaCategoria } from "@/components/lotes/LancLotePadrao";
import LinhasDaEntrada from "@/components/lotes/LinhasDaEntrada";
import B1HoraPicker from "@/components/cadastro/base1/B1HoraPicker";
import DicaTocavel from "@/components/common/DicaTocavel";
import { GradeCampos } from "@/components/mapa/detalhes-lote/pecas";
import FormularioAbate from "@/components/lotes/FormularioAbate";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { semTraducao } from "./helpers/semTraducao";

const ler = (/** @type {string} */ p) => semTraducao(readFileSync(resolve(process.cwd(), p), "utf8"), p.endsWith("DetalhesLote.jsx") ? "'" : undefined);

const comoTela = (/** @type {boolean} */ celular) =>
  vi.stubGlobal("matchMedia", (/** @type {string} */ consulta) => ({
    matches: celular && /max-width/.test(consulta),
    media: consulta,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
  }));

beforeEach(() => {
  nativo.ligado = false;
  nativo.pedidos = [];
  nativo.resposta = null;
  window.localStorage.setItem("empresa_selecionada_id", "emp-1");
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  window.localStorage.clear();
});

describe("V6 — Início: rótulos do gráfico fora do SVG esticado", () => {
  it("o SVG não tem texto; os três rótulos ficam numa linha de texto, com \"hoje\" no fim", async () => {
    svc.lerRebanhoDoInicio.mockResolvedValue([{ id: "g1", area_id: "a1", quantidade_cabecas: 120, categoria_manejo_nome: "Boi" }]);
    svc.lerSerieDoRebanho.mockResolvedValue([
      { data: diaIsoAtras(30), total: 100 },
      { data: diaIsoAtras(15), total: 110 },
      { data: diaIsoAtras(0), total: 120 },
    ]);
    svc.lerAreasDoInicio.mockResolvedValue([]);
    svc.lerEstoqueDoInicio.mockResolvedValue(null);
    svc.lerTarefasDoInicio.mockResolvedValue([]);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <Inicio />
        </MemoryRouter>
      </QueryClientProvider>,
    );
    const figura = await screen.findByTestId("inicio-serie");
    const svg = figura.querySelector("svg");
    expect(svg).not.toBeNull();
    expect(svg.querySelectorAll("text").length).toBe(0);
    const rotulos = figura.querySelectorAll("figcaption span");
    expect(rotulos.length).toBe(3);
    expect(rotulos[2].textContent).toBe("hoje");
    // a régua do lado, em números redondos; ao tocar, o número do dia mais perto do dedo
    expect([...figura.querySelectorAll(".mk-inicio__regua span")].map((r) => r.textContent)).toEqual(["120", "110", "100"]);
    expect(screen.queryByTestId("inicio-serie-dica")).toBeNull();
    const area = /** @type {HTMLElement} */ (figura.querySelector(".mk-inicio__serie-area"));
    area.getBoundingClientRect = () => /** @type {any} */ ({ left: 0, width: 300, top: 0, height: 100 });
    fireEvent(area, new MouseEvent("pointerdown", { bubbles: true, clientX: 140 }));
    expect(screen.getByTestId("inicio-serie-dica").textContent).toMatch(/^110 cabeças · /);
    fireEvent(area, new MouseEvent("pointercancel", { bubbles: true }));
    expect(screen.queryByTestId("inicio-serie-dica")).toBeNull();
  });

  it("o CSS dos rótulos usa o token de tamanho, sem tamanho fixo de 9 a 11,5 px", () => {
    const css = ler("src/styles/inicio-d504.css");
    expect(css).toMatch(/\.mk-inicio__eixo-txt\s*\{[^}]*font-size:\s*var\(--ds-t-rotulo\)/);
    expect(css).not.toMatch(/11\.5px/);
  });
});

describe("V7 — Escolha do pasto com a lista do sistema", () => {
  const setores = [
    { id: "s1", nome: "Norte" },
    { id: "s2", nome: "Sul" },
  ];
  const areas = [
    { id: "p1", nome: "Pasto 1", setor_id: "s1" },
    { id: "p2", nome: "Pasto 2", setor_id: "s2" },
    { id: "p3", nome: "Pasto Velho", setor_id: "s-inativo" },
  ];

  it("todos os pastos, cada um na seção do seu setor; o de setor fora da lista em \"Outros\"", () => {
    const opcoes = opcoesDaListaDoSistema({ setores, areas });
    expect(opcoes.map((o) => [o.id, o.grupo])).toEqual([
      ["p1", "Norte"],
      ["p2", "Sul"],
      ["p3", "Outros"],
    ]);
    // A pesquisa do sistema procura em todas as opções; o setor entra na busca.
    expect(opcoes[1].busca).toBe("Pasto 2 Sul");
  });

  it("no iPhone abre a lista do sistema (sem a folha da página) e a escolha volta para o campo", async () => {
    nativo.ligado = true;
    nativo.resposta = { ids: ["p2"] };
    const onChange = vi.fn();
    render(<EscolhaPasto setores={setores} areas={areas} value="p1" onChange={onChange} onLimpar={() => {}} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Entrando em" }));
    });
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(areas[1]));
    const pedido = nativo.pedidos[0];
    expect(pedido.titulo).toBe("Entrando em");
    expect(pedido.marcados).toEqual(["p1"]);
    expect(pedido.limpar).toBe("Sem pasto");
    expect(pedido.opcoes.map((/** @type {any} */ o) => o.grupo)).toEqual(["Norte", "Sul", "Outros"]);
    expect(screen.queryByLabelText("Pesquisar pasto")).toBeNull();
  });

  it("na web a folha da página continua, com a pesquisa em todos os setores", () => {
    render(<EscolhaPasto setores={setores} areas={areas} value="" onChange={() => {}} />);
    fireEvent.click(screen.getByRole("button", { name: "Entrando em" }));
    expect(nativo.pedidos.length).toBe(0);
    fireEvent.change(screen.getByLabelText("Pesquisar pasto"), { target: { value: "pasto 2" } });
    expect(screen.getByRole("option", { name: "Pasto 2 · Sul" })).toBeTruthy();
  });
});

describe("V9 — caixa e nome da categoria num alvo de toque só", () => {
  it("tocar no nome da categoria marca a caixa", () => {
    const onMarcar = vi.fn();
    render(<LinhaCategoria verbo="Morte de" categoria="Vaca" total={10} marcada={false} onMarcar={onMarcar} />);
    fireEvent.click(screen.getByText("Vaca"));
    expect(onMarcar).toHaveBeenCalledWith(true);
    expect(screen.getByText("Vaca").closest("label")?.className).toContain("mk-mv__cat-toque");
  });

  it("o alvo tem 44 px e o ✓ usa a cor do tema (sem #fff)", () => {
    const css = ler("src/styles/lancamento-lote.css");
    expect(css).toMatch(/\.mk-mv__cat-toque\s*\{[^}]*min-height:\s*44px/);
    expect(css).not.toMatch(/\.mk-mv__check[^{]*:checked::after\s*\{[^}]*#fff/);
  });
});

describe("V10 — entrada de animais no celular em cartões", () => {
  const linhas = [{ chave: "a", categoria_manejo_id: "", cabecas: "10" }];
  it("no celular não há tabela: cada linha é um cartão com Raça, Idade e o Tirar à vista", () => {
    comoTela(true);
    render(<LinhasDaEntrada linhas={linhas} compra onChange={() => {}} />);
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByLabelText("Raça da linha 1")).toBeTruthy();
    expect(screen.getByLabelText("Idade média da linha 1")).toBeTruthy();
    expect(screen.getByLabelText("Peso na origem da linha 1")).toBeTruthy();
    // D-PROD-593: o "Tirar" é a ação do título do cartão; com uma linha só não há o que tirar (no computador ele
    // fica desligado), então não aparece.
    expect(screen.queryByRole("button", { name: "Tirar a linha 1" })).toBeNull();
  });

  it("no celular, com mais de uma linha, o Tirar fica à vista no título de cada cartão e tira a linha", () => {
    comoTela(true);
    const onChange = vi.fn();
    const duas = [
      { chave: "a", categoria_manejo_id: "", cabecas: "10" },
      { chave: "b", categoria_manejo_id: "", cabecas: "5" },
    ];
    render(<LinhasDaEntrada linhas={duas} compra onChange={onChange} />);
    expect(screen.getByLabelText("Raça da linha 2")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Tirar a linha 2" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Tirar a linha 1" }));
    expect(onChange).toHaveBeenCalledWith([duas[1]]);
  });

  it("no computador a tabela continua", () => {
    comoTela(false);
    render(<LinhasDaEntrada linhas={linhas} onChange={() => {}} />);
    expect(screen.getByRole("table")).toBeTruthy();
  });
});

describe("V12 — bebedouro: hora e números", () => {
  it("o campo de hora troca o valor e tem o relógio no lugar do controle do navegador", () => {
    const onChange = vi.fn();
    const { container } = render(<B1HoraPicker value="08:00" onChange={onChange} aria-label="Hora" />);
    fireEvent.change(screen.getByLabelText("Hora"), { target: { value: "09:30" } });
    expect(onChange).toHaveBeenCalledWith("09:30");
    expect(screen.getByRole("button", { name: "Escolher a hora" })).toBeTruthy();
    expect(container.querySelector(".mg-hora__campo")).not.toBeNull();
  });

  it("o formulário usa o campo de hora e o teclado decimal nos números", () => {
    const src = ler("src/components/bebedouros/FormularioLancamentoBebedouro.jsx");
    expect(src).toMatch(/<B1HoraPicker\b/);
    expect(src).not.toMatch(/type="time"/);
    expect((src.match(/inputMode="decimal"/g) || []).length).toBe(3);
  });
});

describe("V13 — textos legíveis e explicação no toque", () => {
  it("o \"i\" abre o aviso do sistema com a explicação", () => {
    render(<DicaTocavel titulo="UA total" dica="Unidade animal: 450 kg de peso vivo." />);
    fireEvent.click(screen.getByRole("button", { name: "Sobre UA total" }));
    expect(aviso.avisar).toHaveBeenCalledWith("UA total", "Unidade animal: 450 kg de peso vivo.");
  });

  it("a grade do detalhe mostra o \"i\" no campo com explicação (sem depender do mouse)", () => {
    render(<GradeCampos colunas={2} campos={[{ rotulo: "UA total", texto: "10", dica: "Explicação da UA" }, { rotulo: "Cab/ha", texto: "2" }]} />);
    fireEvent.click(screen.getByRole("button", { name: "Sobre UA total" }));
    expect(aviso.avisar).toHaveBeenCalledWith("UA total", "Explicação da UA");
    expect(screen.queryByRole("button", { name: "Sobre Cab/ha" })).toBeNull();
  });

  it("sem tamanho fixo de 9 a 10,5 px nas telas da área", () => {
    const arquivos = [
      "src/components/lotes/HistoricoMovimentacoes.jsx",
      "src/components/suplementacao/CardMetricaEvento.jsx",
      "src/components/suplementacao/HistoricoSuplementacaoLote.jsx",
      "src/components/mapa/resumo-rebanho/PainelResumoRebanho.jsx",
      "src/components/mapa/detalhes-lote/pecas.jsx",
    ];
    for (const arq of arquivos) {
      const src = ler(arq);
      expect(src, arq).not.toMatch(/text-\[(9|9\.5|10|10\.5)px\]/);
      expect(src, arq).not.toMatch(/fontSize:\s*(9|10|10\.5)\b/);
    }
  });

  it("no Início o nome longo das barras quebra em duas linhas (sem depender do title)", () => {
    expect(ler("src/pages/Inicio.jsx")).not.toMatch(/mk-inicio__rot" title=/);
    expect(ler("src/styles/inicio-d504.css")).toMatch(/\.mk-inicio__rot\s*\{[^}]*-webkit-line-clamp:\s*2/);
  });
});

describe("V14 — ícone próprio do Identificador", () => {
  it("a etiqueta vem da biblioteca de ícones e o quadro não usa o ícone do Editar Informação", () => {
    expect(ICONE_DA_ACAO.identificador.sf).toBe("tag");
    expect(ICONE_DA_ACAO.identificador.web).toBeTruthy();
    const src = ler("src/components/mapa/DetalhesLote.jsx");
    expect(src).toMatch(/nome: 'Identificador', Icone: IconeIdentificador/);
    expect(src).not.toMatch(/nome: 'Identificador', Icone: IconeEditarInformacao/);
  });
});

describe("V15 — Saída sem textos de abate", () => {
  it("data, resumo e ação falam de saída", () => {
    render(<FormularioAbate lote={[{ id: "l1", categoria: "Boi", sexo: "Macho", quantidade_cabecas: 5 }]} onSubmit={vi.fn()} onCancel={vi.fn()} />);
    expect(screen.getByText("Data da Saída")).toBeTruthy();
    expect(screen.getByRole("checkbox", { name: "Saída de Boi" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Registrar Saída" })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/Abat/);
  });
});
