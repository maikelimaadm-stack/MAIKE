// @vitest-environment jsdom
/**
 * D-PROD-726 — as sobras do Mapa Geral.
 *
 *  S1. Setor pela posição: ponto dentro da área; linha que entra, atravessa ou corre na divisa; longe, sem setor.
 *  S2. Filtro de setor: pontos comuns e linhas.
 *  S3. Tarefas: "Minhas tarefas" e "Vencem hoje", sozinhas e com os outros filtros.
 *  S4. Painel de filtros: as duas opções; "Minhas tarefas" só com a conta conhecida.
 *  S5. Detalhe do ponto comum: o que o cadastro tem, com a área e o setor da posição, e sem ação de gravar.
 *  S6. As cores e as camadas têm o mesmo nome na Visualização e nos Filtros, no celular e no computador.
 */
import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { areaDaPosicao, linhasNasAreas } from "@/domain/mapa/setorPorPosicao";
import { filtrarLinhasPorSetor, filtrarPontosReferenciaPorArea, filtrarTarefasDoMapa, MINHAS_TAREFAS, prazoDaTarefa } from "@/domain/mapa/mapaGeralDerivados";
import DetalhesPontoComum from "@/components/mapa/DetalhesPontoComum";
import MapaFiltrosAvancados, { MODOS_COLORACAO } from "@/components/mapa/MapaFiltrosAvancados";
import MapaVisualizacao from "@/components/mapa/MapaVisualizacao";

afterEach(cleanup);

/** Quadrado de cerca de 1,1 km de lado. */
const quadro = (/** @type {number} */ lat, /** @type {number} */ lng, lado = 0.01) => ({ coords: [
  { lat, lng }, { lat, lng: lng + lado }, { lat: lat + lado, lng: lng + lado }, { lat: lat + lado, lng },
] });
const A = { id: "a", nome: "PASTO A", setor_id: "s1", coordenadas: quadro(-15, -47) };
// B encosta em A pelo lado leste e é de outro setor
const B = { id: "b", nome: "PASTO B", setor_id: "s2", coordenadas: quadro(-15, -46.99) };
const CURRAL = { id: "c", nome: "CURRAL", setor_id: "s3", coordenadas: quadro(-14.996, -46.996, 0.001) };
const AREAS = [A, B];
const linha = (/** @type {string} */ id, /** @type {number[][]} */ ...pontos) => ({ id, nome: id, coordenadas: { coords: pontos.map(([lat, lng]) => ({ lat, lng })) } });
const DENTRO = linha("dentro", [-14.998, -46.998], [-14.996, -46.996]);
const ATRAVESSA = linha("atravessa", [-14.995, -47.02], [-14.995, -46.97]);
const DIVISA = linha("divisa", [-14.9999, -46.99], [-14.9901, -46.99]);
// a cerca do lado oeste de A, 5 m para fora do contorno
const ENCOSTADA = linha("encostada", [-14.999, -47.00005], [-14.991, -47.00005]);
const LONGE = linha("longe", [-14.9, -47], [-14.9, -46.9]);
const LINHAS = [DENTRO, ATRAVESSA, DIVISA, ENCOSTADA, LONGE];
const ids = (/** @type {any[]} */ lista) => lista.map((x) => x.id);

describe("S1 — setor pela posição", () => {
  it("ponto: a área que o contém; a menor, quando há uma dentro da outra; fora de todas, nenhuma", () => {
    expect(areaDaPosicao({ lat: -14.998, lng: -46.998 }, AREAS)?.id).toBe("a");
    expect(areaDaPosicao({ lat: -14.995, lng: -46.985 }, AREAS)?.id).toBe("b");
    expect(areaDaPosicao({ lat: -14.9955, lng: -46.9955 }, [A, CURRAL])?.id).toBe("c");
    expect(areaDaPosicao({ lat: -14.9, lng: -46.9 }, AREAS)).toBeNull();
    expect(areaDaPosicao(null, AREAS)).toBeNull();
    expect(areaDaPosicao({ lat: -14.998, lng: -46.998 }, [{ id: "sem-desenho" }])).toBeNull();
  });

  it("linha: entra, atravessa sem vértice dentro, corre na divisa ou encostada; a divisa vale para os dois lados", () => {
    expect(ids(linhasNasAreas(LINHAS, [A]))).toEqual(["dentro", "atravessa", "divisa", "encostada"]);
    expect(ids(linhasNasAreas(LINHAS, [B]))).toEqual(["atravessa", "divisa"]);
    expect(linhasNasAreas([{ id: "sem-desenho" }], [A])).toEqual([]);
  });

  it("uma fazenda grande responde na hora", () => {
    const areas = Array.from({ length: 150 }, (_, i) => ({ id: `a${i}`, setor_id: "s1", coordenadas: { coords: Array.from({ length: 60 }, (_x, k) => {
      const g = (k / 60) * 2 * Math.PI;
      return { lat: -15 + Math.floor(i / 15) * 0.01 + 0.004 * Math.sin(g), lng: -47 + (i % 15) * 0.01 + 0.004 * Math.cos(g) };
    }) } }));
    const linhas = Array.from({ length: 80 }, (_, i) => linha(`l${i}`, ...Array.from({ length: 100 }, (_x, k) => [-15 + i * 0.001, -47 + k * 0.0015])));
    const antes = performance.now();
    expect(linhasNasAreas(linhas, areas).length).toBeGreaterThan(0);
    expect(performance.now() - antes).toBeLessThan(1000);
  });
});

describe("S2 — filtro de setor", () => {
  it("linhas: sem filtro, a mesma lista; com setor, as que passam por ele", () => {
    expect(filtrarLinhasPorSetor(LINHAS, { filtroSetor: "todos", areas: AREAS })).toBe(LINHAS);
    expect(ids(filtrarLinhasPorSetor(LINHAS, { filtroSetor: ["s2"], areas: AREAS }))).toEqual(["atravessa", "divisa"]);
    expect(filtrarLinhasPorSetor(LINHAS, { filtroSetor: ["outro"], areas: AREAS })).toEqual([]);
  });

  it("ponto comum: sem setor no cadastro, vale o da área onde ele está; o setor gravado manda", () => {
    const pontos = [
      { id: "porteira", coordenadas: { lat: -14.998, lng: -46.998 } },
      { id: "casa", coordenadas: { lat: -14.995, lng: -46.985 } },
      { id: "fora", coordenadas: { lat: -14.9, lng: -46.9 } },
      { id: "gravado", setor_id: "s1", coordenadas: { lat: -14.995, lng: -46.985 } },
    ];
    const contexto = { filtroSetor: ["s1"], filtroAreaAtivo: true, areaIdsFiltrados: new Set(["a"]), areas: AREAS };
    expect(ids(filtrarPontosReferenciaPorArea(pontos, contexto))).toEqual(["porteira", "gravado"]);
  });
});

const HOJE = "2026-12-22";
const TAREFAS = [
  { id: "minha-hoje", responsaveis: [{ usuario_id: "u1", nome: "MAIKE" }], data_prevista: "2026-12-22T00:00:00" },
  { id: "minha-atrasada", responsavel_id: "u1", responsavel: "MAIKE", data_prevista: "2026-12-20" },
  { id: "outra-hoje", responsaveis: [{ usuario_id: "u2", nome: "JOÃO" }], data_prevista: "2026-12-22" },
  { id: "outra-depois", responsaveis: [{ usuario_id: "u2", nome: "JOÃO" }], data_prevista: "2026-12-30" },
  { id: "sem-ninguem", data_prevista: null },
];

describe("S3 — tarefas", () => {
  const filtrar = (/** @type {any} */ f, /** @type {string | null} */ usuarioId = "u1") => ids(filtrarTarefasDoMapa(TAREFAS, { hoje: HOJE, usuarioId, ...f }));

  it("minhas tarefas: as de quem usa; junta com outro responsável; sem conta, nenhuma", () => {
    expect(filtrar({ filtroTarefaResponsavel: [MINHAS_TAREFAS] })).toEqual(["minha-hoje", "minha-atrasada"]);
    expect(filtrar({ filtroTarefaResponsavel: [MINHAS_TAREFAS, "u2"] })).toEqual(["minha-hoje", "minha-atrasada", "outra-hoje", "outra-depois"]);
    expect(filtrar({ filtroTarefaResponsavel: [MINHAS_TAREFAS] }, null)).toEqual([]);
  });

  it("vencem hoje: sozinha, com as atrasadas e com minhas tarefas", () => {
    expect(filtrar({ filtroTarefaPrazo: ["hoje"] })).toEqual(["minha-hoje", "outra-hoje"]);
    expect(filtrar({ filtroTarefaPrazo: ["hoje", "atrasadas"] })).toEqual(["minha-hoje", "minha-atrasada", "outra-hoje"]);
    expect(filtrar({ filtroTarefaPrazo: ["hoje"], filtroTarefaResponsavel: [MINHAS_TAREFAS] })).toEqual(["minha-hoje"]);
  });

  it("o prazo da tarefa", () => {
    expect(TAREFAS.map((x) => prazoDaTarefa(x, HOJE))).toEqual(["hoje", "atrasadas", "hoje", "", ""]);
    expect(prazoDaTarefa(TAREFAS[0], null), "sem saber o dia da fazenda, não afirma nada").toBe("");
  });
});

const nada = () => {};
const painel = (/** @type {any} */ props = {}) => (
  <MapaFiltrosAvancados {.../** @type {any} */ ({
    setShowAreas: nada, setShowPontos: nada, setShowLinhas: nada, setShowLotes: nada, setShowTarefas: nada, setShowCochos: nada, setShowDepositos: nada,
    setShowAlertas: nada, setShowUserLocation: nada, setShowNomesAreas: nada, setShowHectaresAreas: nada, filtroSetor: "todos", setFiltroSetor: nada,
    filtroCategoria: "todas", filtroIdentificador: "todos", filtroStatus: "todos", filtroSistema: "todos", filtroAlertaTipo: "todos",
    filtroTipoCultura: "todas", filtroTipoPastagem: "todas", modoColoracao: "padrao", foco: "tarefas", mostrarCores: false, ...props,
  })} />
);

describe("S4 — painel de filtros da aba Tarefas", () => {
  it("Vencem hoje e Atrasadas no prazo; Minhas tarefas no responsável só com a conta conhecida", () => {
    const { container, rerender } = render(painel({ minhasTarefas: true }));
    expect(screen.getByRole("combobox", { name: "Responsável" })).toBeTruthy();
    expect(screen.getByRole("combobox", { name: "Prazo" })).toBeTruthy();
    expect(container.textContent).toContain("Filtros de tarefas");
    rerender(painel({ minhasTarefas: true, filtroTarefaResponsavel: [MINHAS_TAREFAS], filtroTarefaPrazo: ["hoje"] }));
    expect(screen.getByRole("combobox", { name: "Responsável" }).textContent).toContain("Minhas tarefas");
    expect(screen.getByRole("combobox", { name: "Prazo" }).textContent).toContain("Vencem hoje");
    rerender(painel({ minhasTarefas: false, filtroTarefaResponsavel: [MINHAS_TAREFAS] }));
    expect(screen.getByRole("combobox", { name: "Responsável" }).textContent).not.toContain("Minhas tarefas");
  });
});

describe("S5 — detalhe do ponto comum", () => {
  const PORTEIRA = { id: "p1", nome: "PORTEIRA GRANDE", tipo: "PORTEIRA", numero_ponto: "12", sigla: "PG", coordenadas: { lat: -14.998, lng: -46.998 }, observacoes: "Cadeado novo" };

  it("mostra o cadastro, a área e o setor da posição; nenhum botão de gravar", () => {
    const { container } = render(<DetalhesPontoComum ponto={PORTEIRA} area={A} setorNome="SEDE" />);
    const texto = container.textContent;
    for (const parte of ["PORTEIRA GRANDE", "Porteira", "Número12", "SiglaPG", "ÁreaPASTO A", "SetorSEDE", "-14.998000, -46.998000", "Cadeado novo"]) expect(texto, parte).toContain(parte);
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("sem nome, sem área e sem observação: o tipo vira o título e o que falta aparece como —", () => {
    const { container } = render(<DetalhesPontoComum ponto={{ id: "p2", tipo: "", coordenadas: null }} />);
    expect(container.textContent).toContain("Outro");
    expect(container.textContent).toContain("Área—");
    expect(container.textContent).not.toMatch(/undefined|null|NaN/);
  });
});

describe("S6 — os mesmos nomes em todo lugar", () => {
  const NOMES = ["Cor da área", "Uso da área", "Aproveitamento", "Ocupação", "Categoria de manejo", "Tipo de pastagem", "UA por hectare", "Situação do pasto", "Forragem"];

  it("as cores da Visualização são as da lista única, em linguagem de frase", () => {
    expect(MODOS_COLORACAO.map((m) => m.label)).toEqual(NOMES);
    render(<MapaVisualizacao mapType="satellite" setMapType={nada} estiloPasto="preenchido" setEstiloPasto={nada} modoColoracao="padrao" setModoColoracao={vi.fn()} />);
    const cores = within(screen.getByRole("region", { name: "Colorir áreas por" }));
    expect(cores.getAllByRole("button").map((b) => b.textContent)).toEqual(NOMES);
  });
});
