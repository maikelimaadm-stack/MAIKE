/**
 * D-PROD-602 — quatro ajustes do Mapa Geral no celular (só tela e CSS; computador e tablet não mudam).
 *  A1. Botão do olho: no celular a Visualização sai da barra e entra na pilha de cima à direita, com data-topo-simbolo;
 *      abre a mesma folha de Visualização (controlada por fora).
 *  A2. Régua dentro do "+": o "+" do mapa e o do editor levam "Medir distância e área"; com o pasto tocado o "+" continua;
 *      com a folha de Visualização ou de Filtro aberta o "+" fica escondido.
 *  A3. Centralizar em 2 toques: 1º toque no nível de rua (17, no máximo o do mapa); 2º toque, ainda no mesmo lugar,
 *      mostra a fazenda inteira sem passar do zoom que o mapa tem.
 *  A4. Mover lote arrastando sempre no celular, sem depender da preferência.
 */
import { readFileSync } from "node:fs";
import React from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/components/mapa/MapaFiltrosPainel", () => ({ default: ({ open, children }) => (open ? <div role="dialog" data-testid="folha-visualizacao">{children}</div> : null) }));
vi.mock("@/components/mapa/FormularioArea", () => ({ FORMULARIO_AREA_ID: "f-area", default: () => <form id="f-area" /> }));
vi.mock("@/components/mapa/FormularioPonto", () => ({ FORMULARIO_PONTO_ID: "f-ponto", default: () => <div /> }));
vi.mock("@/components/mapa/FormularioLinha", () => ({ FORMULARIO_LINHA_ID: "f-linha", default: () => <div /> }));
vi.mock("@/services/mapaService", () => ({ atualizarArea: vi.fn(), excluirArea: vi.fn(), atualizarLinha: vi.fn(), excluirLinha: vi.fn(), excluirPontoComCascata: vi.fn() }));
vi.mock("@/hooks/useEmpresaSelecionadaId", () => ({ useEmpresaSelecionadaId: () => "emp-1" }));
vi.mock("@/components/common/ConfirmDialog", () => ({ default: () => null }));

import MapaControlesMobile, { MapaBotoesLocalizacao } from "@/components/mapa/MapaControlesMobile";
import MaisDoMapa from "@/components/mapa/MaisDoMapa.jsx";
import EditorNoMapa from "@/components/mapa/EditorNoMapa.jsx";
import { acaoDoToqueNoCentralizar, distanciaEmMetros, zoomDaRua, zoomMaximoDaVisaoGeral, ZOOM_DA_RUA } from "@/domain/mapa/centralizarEmDoisToques";
import { comoMoverLotes } from "@/domain/mapa/moverLotePorToque";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";

const ler = (p) => readFileSync(`${process.cwd()}/${p}`, "utf8");
const matchMediaOriginal = window.matchMedia;
const comoCelular = (celular) => {
  window.matchMedia = (q) => ({ matches: celular && q.includes("max-width: 767px"), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} });
};

afterEach(() => { cleanup(); window.matchMedia = matchMediaOriginal; });

describe("A1 — botão do olho na pilha de cima, no celular", () => {
  it("sem a Visualização na barra; a folha abre controlada por fora", () => {
    const aoAbrir = vi.fn();
    const { rerender } = render(<MapaControlesMobile mapType="roadmap" setMapType={() => {}} onToggleDrag={() => {}} focosPermitidos={["lotes", "pastos"]} visualizacaoNaBarra={false} visualizacaoAberta={false} onVisualizacaoAberta={aoAbrir} />);
    const barra = screen.getByRole("toolbar", { name: "Mapa" });
    expect(within(barra).queryByRole("button", { name: /Visualização/ })).toBeNull();
    expect(screen.queryByTestId("folha-visualizacao")).toBeNull();
    rerender(<MapaControlesMobile mapType="roadmap" setMapType={() => {}} onToggleDrag={() => {}} focosPermitidos={["lotes", "pastos"]} visualizacaoNaBarra={false} visualizacaoAberta onVisualizacaoAberta={aoAbrir} />);
    expect(screen.getByTestId("folha-visualizacao")).toBeTruthy();
  });

  it("o olho vem primeiro na pilha, com o símbolo do topo e o ícone do sistema", () => {
    const onVisualizacao = vi.fn();
    render(<MapaBotoesLocalizacao ligada onAlternar={() => {}} onCentralizar={() => {}} onVisualizacao={onVisualizacao} visualizacaoAberta />);
    const botoes = document.querySelectorAll(".mk-mapa-local button");
    expect(botoes[0].getAttribute("aria-label")).toBe("Visualização");
    expect(botoes[0].getAttribute("data-topo-simbolo")).toBe(ICONE_DA_ACAO.visualizacao.sf);
    expect(botoes[0].getAttribute("aria-expanded")).toBe("true");
    expect(botoes[0].className).toContain("is-aberta");
    fireEvent.click(botoes[0]);
    expect(onVisualizacao).toHaveBeenCalledTimes(1);
    expect(botoes).toHaveLength(3);
  });

  it("D-PROD-646 (visual): com onMedir a régua entra na pilha, abaixo do olho, com o símbolo do sistema", () => {
    const medir = vi.fn();
    const { container } = render(<MapaBotoesLocalizacao mostrarLocalizacao={false} onVisualizacao={() => {}} onMedir={medir} />);
    const botoes = [...container.querySelectorAll("button")];
    expect(botoes.map((b) => b.getAttribute("aria-label"))).toEqual(["Visualização", ICONE_DA_ACAO.medirDistancia.rotulo]);
    expect(botoes[1].getAttribute("data-topo-simbolo")).toBe(ICONE_DA_ACAO.medirDistancia.sf);
    fireEvent.click(botoes[1]);
    expect(medir).toHaveBeenCalledTimes(1);
  });

  it("D-PROD-646 (visual): na aba Atividades do celular o \"+\" é só Lançar atividade e a régua vai para a pilha", () => {
    const fonte = ler("src/pages/MapaGeral.jsx");
    expect(fonte).toMatch(/acimaDaPilha=\{celular && naAbaAtividades \?[\s\S]{0,400}<BotaoNovaAtividade/);
    expect(fonte).toContain("onMedir={celular && naAbaAtividades ?");
    expect(fonte, "o \"+\" das outras abas não traz mais Lançar atividade").not.toContain("id: 'atividade', texto: 'Lançar atividade'");
    const css = ler("src/styles/mapa-controles-v13.css");
    expect(css).toMatch(/\.mk-mapa--folha-do-topo \.mk-mapa-dir \[data-mk-novo-ponto\]/);
  });

  it("sem a permissão de localização, só o olho; sem nada, a pilha some", () => {
    const { rerender, container } = render(<MapaBotoesLocalizacao mostrarLocalizacao={false} onVisualizacao={() => {}} />);
    expect([...container.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"))).toEqual(["Visualização"]);
    rerender(<MapaBotoesLocalizacao mostrarLocalizacao={false} />);
    expect(container.querySelector(".mk-mapa-local")).toBeNull();
  });

  it("MapaGeral: no celular a Visualização sai da barra e o olho recebe a folha", () => {
    const fonte = ler("src/pages/MapaGeral.jsx");
    // D-PROD-641: a Visualização saiu da barra em todos os tamanhos; no computador vira o olho no canto do mapa
    expect(fonte).toContain("visualizacaoNaBarra={false}");
    expect(fonte).toMatch(/className=\{`mk-mapa-olho-esq[\s\S]{0,400}data-testid="mapa-visualizacao"/);
    expect(fonte).toContain("onVisualizacao={celular ?");
  });
});

describe("A2 — a régua dentro do \"+\"", () => {
  it("o \"+\" do mapa abre as ações, escolhe e fecha pelo véu; sem ações, não aparece", () => {
    const medir = vi.fn();
    const { rerender, container } = render(<MaisDoMapa opcoes={[{ id: "medir", texto: "Medir distância e área", icone: ICONE_DA_ACAO.medirDistancia.web, onEscolher: medir }]} />);
    expect(screen.queryByTestId("mapa-mais-medir")).toBeNull();
    fireEvent.click(screen.getByTestId("mapa-mais-botao"));
    expect(screen.getByTestId("mapa-mais").className).toContain("is-open");
    fireEvent.click(screen.getByTestId("mapa-mais-veu"));
    expect(screen.getByTestId("mapa-mais").className).not.toContain("is-open");
    fireEvent.click(screen.getByTestId("mapa-mais-botao"));
    fireEvent.click(screen.getByTestId("mapa-mais-medir"));
    expect(medir).toHaveBeenCalledTimes(1);
    rerender(<MaisDoMapa opcoes={[]} />);
    expect(container.querySelector(".mk-mapa-mais")).toBeNull();
  });

  describe("editor no celular", () => {
    beforeEach(() => comoCelular(true));
    const montar = (props = {}) => {
      const mapa = { centro: vi.fn(() => ({ lat: -15, lng: -47 })), centrar: vi.fn(), aoMudarCamera: vi.fn(() => () => {}) };
      return render(<QueryClientProvider client={new QueryClient()}><EditorNoMapa mapa={mapa} onFechar={vi.fn()} onDesenho={vi.fn()} {...props} /></QueryClientProvider>);
    };

    it("a régua sai da coluna e vira \"Medir distância\" no \"+\"", () => {
      montar();
      expect(screen.queryByTestId("editor-regua")).toBeNull();
      fireEvent.click(screen.getByTestId("editor-mais"));
      expect(screen.getAllByRole("menuitem").map((b) => b.textContent)).toEqual(["Área", "Ponto", "Linha", "Medir distância e área"]);
      expect(screen.getByTestId("editor-medir")).toBeTruthy();
    });

    it("sem permissão de adicionar, o \"+\" continua só com a régua", () => {
      montar({ pode: { novo: false, editar: true, excluir: true } });
      fireEvent.click(screen.getByTestId("editor-mais"));
      expect(screen.getAllByRole("menuitem").map((b) => b.textContent)).toEqual(["Medir distância e área"]);
    });

    it("com o pasto tocado, o \"+\" continua aparecendo e leva à régua", () => {
      const limpar = vi.fn();
      montar({ itemTocado: { tipo: "area", item: { id: "a1", nome: "PASTO 01", coordenadas: { coords: [[-15, -47], [-15, -46.99], [-15.01, -46.99]] } } }, onLimparItemTocado: limpar });
      expect(screen.getByTestId("editor-acoes")).toBeTruthy();
      fireEvent.click(screen.getByTestId("editor-mais"));
      expect(limpar).toHaveBeenCalled();
    });
  });

  it("no computador o editor fica como estava (régua na coluna)", () => {
    comoCelular(false);
    const mapa = { centro: vi.fn(() => ({ lat: -15, lng: -47 })), centrar: vi.fn(), aoMudarCamera: vi.fn(() => () => {}) };
    render(<QueryClientProvider client={new QueryClient()}><EditorNoMapa mapa={mapa} onFechar={vi.fn()} onDesenho={vi.fn()} /></QueryClientProvider>);
    expect(screen.getByTestId("editor-regua")).toBeTruthy();
    fireEvent.click(screen.getByTestId("editor-mais"));
    expect(screen.getAllByRole("menuitem").map((b) => b.textContent)).toEqual(["Área", "Ponto", "Linha"]);
  });

  it("MapaGeral e CSS: o \"+\" some com a folha de Visualização ou de Filtro aberta", () => {
    const fonte = ler("src/pages/MapaGeral.jsx");
    expect(fonte).toContain("<MaisDoMapa");
    expect(fonte).toContain("mk-mapa--folha-do-topo");
    const css = ler("src/styles/mapa-controles-v13.css");
    expect(css).toMatch(/\.mk-mapa--folha-do-topo \.mk-mapa-mais[\s\S]*display:\s*none !important/);
  });
});

describe("A3 — centralizar em 2 toques", () => {
  it("1º toque no nível de rua, sem passar do zoom do mapa", () => {
    expect(ZOOM_DA_RUA).toBe(17);
    expect(zoomDaRua()).toBe(17);
    expect(zoomDaRua(16)).toBe(16);
    expect(zoomMaximoDaVisaoGeral(15)).toBe(15);
    expect(zoomMaximoDaVisaoGeral()).toBe(18);
  });

  it("2º toque, com o mapa ainda onde o 1º deixou, mostra a fazenda; se a pessoa arrastou, centraliza de novo", () => {
    const aqui = { lat: -15.6, lng: -56.1 };
    expect(acaoDoToqueNoCentralizar({ centradoEm: null, centroAtual: aqui })).toBe("centralizar");
    expect(acaoDoToqueNoCentralizar({ centradoEm: aqui, centroAtual: { lat: -15.6001, lng: -56.1 } })).toBe("visao-geral");
    expect(acaoDoToqueNoCentralizar({ centradoEm: aqui, centroAtual: { lat: -15.61, lng: -56.1 } })).toBe("centralizar");
    expect(Math.round(distanciaEmMetros(aqui, { lat: -15.61, lng: -56.1 }))).toBeGreaterThan(1000);
  });
});

describe("A4 — mover lote arrastando sempre no celular", () => {
  it("no celular o arraste vale sem a preferência; no computador segue o botão Mover", () => {
    expect(comoMoverLotes({ mapaGoogle: false, mapa: {}, podeMover: true, moverLigado: false, celular: true }).arrastaSempre).toBe(true);
    expect(comoMoverLotes({ mapaGoogle: false, mapa: {}, podeMover: true, moverLigado: false, celular: false }).botao).toBe(true);
  });
});

describe("regras do repositório", () => {
  it("ds-legado.css continua o último import do index.css", () => {
    const imports = ler("src/index.css").split("\n").filter((l) => l.trim().startsWith("@import"));
    expect(imports.at(-1)).toContain("ds-legado.css");
  });
});
