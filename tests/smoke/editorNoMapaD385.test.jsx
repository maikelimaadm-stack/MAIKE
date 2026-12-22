/**
 * D-PROD-385 — o editor no próprio Mapa Geral (EditorNoMapa): tudo no mesmo mapa, nada leva à tela de cadastro.
 *  E1. O "+" abre Área · Ponto · Linha; Ponto abre os dois tipos na folha de baixo.
 *  E2. Área pela mira: cada Adicionar pega o centro do mapa; Salvar só com 3 pontos e abre a JANELA por cima do mapa
 *      (✕ Descartar · ✓ Salvar do sistema) com o formulário de sempre e o desenho; "Salvar e adicionar outra".
 *  E3. Ponto: "Fixar ponto" abre a janela do ponto com a mira e o tipo escolhido.
 *  E4. Tocar num pasto: Editar detalhes · Editar forma · Excluir. A forma é editada no mapa: tocar num ponto leva o
 *      mapa até ele, arrastar o mapa move o ponto, Concluir grava a divisa.
 *  E5. Excluir confirma aqui e chama a exclusão do sistema.
 *  E6. Os botões são os do sistema; o editor não navega para o cadastro.
 *  E10. Revisão da lógica: toque fora de hora não fica guardado; Confirmar ponto vale onde a mira está; o ✕ volta um
 *       passo e pede confirmação antes de jogar fora; Desfazer na forma; sem mudança não grava; hectares e pastejada
 *       pelas regras do formulário; desenho que se cruza não passa; permissões; registro mais novo; o mapa só sai do
 *       lugar se o desenho não couber; depois de gravar, o mapa mostra na hora e relê só o que mudou.
 */
import { readFileSync } from "node:fs";
import React from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

const recebidos = vi.hoisted(() => ({ area: null, ponto: null, linha: null }));
const servico = vi.hoisted(() => ({ atualizarArea: vi.fn(async () => ({})), excluirArea: vi.fn(async () => ({})), atualizarLinha: vi.fn(async () => ({})), excluirLinha: vi.fn(async () => ({})), excluirPontoComCascata: vi.fn(async () => ({})) }));
vi.mock("@/components/mapa/FormularioArea", () => ({ FORMULARIO_AREA_ID: "f-area", default: (p) => { recebidos.area = p; return <form id="f-area" data-testid="form-area" onSubmit={(e) => { e.preventDefault(); p.onSave({}); }} />; } }));
vi.mock("@/components/mapa/FormularioPonto", () => ({ FORMULARIO_PONTO_ID: "f-ponto", default: (p) => { recebidos.ponto = p; return <div data-testid="form-ponto" />; } }));
vi.mock("@/components/mapa/FormularioLinha", () => ({ FORMULARIO_LINHA_ID: "f-linha", default: (p) => { recebidos.linha = p; return <div data-testid="form-linha" />; } }));
vi.mock("@/services/mapaService", () => servico);
vi.mock("@/hooks/useEmpresaSelecionadaId", () => ({ useEmpresaSelecionadaId: () => "emp-1" }));
vi.mock("@/components/common/ConfirmDialog", () => ({ default: (p) => (p.open ? <button type="button" data-testid="confirmar-exclusao" onClick={() => { p.onConfirm(); p.onOpenChange(false); }}>{p.title}</button> : null) }));

import EditorNoMapa from "@/components/mapa/EditorNoMapa.jsx";
// as confirmações do editor são as do sistema (`confirmar()`, R16): na web quem mostra é o MaikeAvisosHost
import MaikeAvisosHost from "@/components/common/MaikeAvisosHost";
import { semTraducao } from "./helpers/semTraducao";

const AREA = { id: "a1", nome: "PASTO 01", tamanho_hectares: 18.4, area_pastejada: 18.4, updated_date: "2026-11-29T10:00:00Z", coordenadas: { cor: "#0d67ad", coords: [[-15, -47], [-15, -46.99], [-15.01, -46.99], [-15.01, -47]] } };

function montar(props = {}) {
  let n = 0;
  const centros = [{ lat: -15, lng: -47 }, { lat: -15, lng: -46.99 }, { lat: -15.01, lng: -46.99 }, { lat: -15.01, lng: -47 }];
  const ouvintes = new Set();
  // a câmera do teste: 1 px = 0,0001° e o centro do mapa no meio de uma tela de 400 × 800
  const camera = (final) => {
    const c = mapa.centroFixo || { lat: -15, lng: -47 };
    return { final, largura: 400, altura: 800, projetar: (lat, lng) => ({ x: 200 + (lng - c.lng) / 0.0001, y: 400 - (lat - c.lat) / 0.0001 }) };
  };
  const mapa = {
    centroFixo: null,
    centro: vi.fn(() => mapa.centroFixo || centros[n++ % centros.length]),
    centrar: vi.fn((lat, lng) => { mapa.centroFixo = { lat, lng }; ouvintes.forEach((f) => f(camera(true))); }),
    aoMudarCamera: vi.fn((f) => { ouvintes.add(f); f(camera(true)); return () => ouvintes.delete(f); }),
    parar: (lat, lng) => { mapa.centroFixo = { lat, lng }; ouvintes.forEach((f) => f(camera(true))); },
    mover: (lat, lng) => { mapa.centroFixo = { lat, lng }; ouvintes.forEach((f) => f(camera(false))); },
  };
  const onDesenho = vi.fn();
  const toqueNoPontoRef = { current: null };
  const qc = new QueryClient();
  const util = render(<QueryClientProvider client={qc}><EditorNoMapa mapa={mapa} onFechar={vi.fn()} onDesenho={onDesenho} toqueNoDesenhoRef={toqueNoPontoRef} {...props} /><MaikeAvisosHost /></QueryClientProvider>);
  return { mapa, onDesenho, toqueNoPontoRef, qc, ...util };
}
const item = (texto) => screen.getByRole("menuitem", { name: texto });

beforeEach(() => {
  Object.values(servico).forEach((f) => f.mockClear());
});

describe("E1–E3 — adicionar pelo editor no mapa", () => {
  it("o + abre Área · Ponto · Linha; Ponto abre os dois tipos", () => {
    montar();
    fireEvent.click(screen.getByTestId("editor-mais"));
    expect(screen.getAllByRole("menuitem").map((b) => b.textContent)).toEqual(["Área", "Ponto", "Linha"]);
    fireEvent.click(item("Ponto"));
    expect(screen.getByTestId("editor-tipos-de-ponto").textContent).toContain("Ponto de referência");
    expect(screen.getByTestId("editor-tipos-de-ponto").textContent).toContain("Cocho ou depósito");
  });

  it("área pela mira: Salvar só com 3 pontos; a janela abre por cima do mapa com o formulário e o desenho", () => {
    const { onDesenho } = montar();
    fireEvent.click(screen.getByTestId("editor-mais"));
    fireEvent.click(item("Área"));
    expect(screen.getByTestId("editor-mira")).toBeTruthy();
    const salvar = screen.getByTestId("editor-salvar");
    fireEvent.click(screen.getByTestId("editor-adicionar"));
    fireEvent.click(screen.getByTestId("editor-adicionar"));
    expect(salvar.disabled).toBe(true);
    fireEvent.click(screen.getByTestId("editor-adicionar"));
    expect(salvar.disabled).toBe(false);
    // D-PROD-402: os pontos do desenho novo também recebem o toque (`tocavel`), com a seleção (`selecionado`)
    expect(onDesenho).toHaveBeenLastCalledWith({ tipo: "area", pontos: [{ lat: -15, lng: -47 }, { lat: -15, lng: -46.99 }, { lat: -15.01, lng: -46.99 }], selecionado: null, tocavel: true, medidas: true });
    expect(screen.getByTestId("editor-medida").textContent).toMatch(/ha/);
    fireEvent.click(salvar);
    expect(screen.getByTestId("editor-janela")).toBeTruthy();
    expect(recebidos.area).toMatchObject({ layout: "registro", pastejadaIgualTotal: true });
    expect(recebidos.area.coordenadas).toHaveLength(3);
    // o ✓ do cabeçalho salva o formulário (o mesmo padrão dos registros do sistema)
    expect(screen.getByTestId("editor-janela-salvar").getAttribute("form")).toBe("f-area");
  });

  it("Salvar e adicionar outra: grava e volta ao desenho da área, sem sair do editor", () => {
    montar();
    fireEvent.click(screen.getByTestId("editor-mais"));
    fireEvent.click(item("Área"));
    for (let i = 0; i < 3; i++) fireEvent.click(screen.getByTestId("editor-adicionar"));
    fireEvent.click(screen.getByTestId("editor-salvar"));
    fireEvent.click(screen.getByTestId("editor-janela-outra"));
    expect(screen.queryByTestId("editor-janela")).toBeNull();
    expect(screen.getByTestId("editor-mira")).toBeTruthy();
    expect(screen.getByTestId("editor-salvar").disabled).toBe(true);
  });

  it("cocho ou depósito: Fixar ponto abre a janela do ponto com a mira e o tipo", () => {
    montar();
    fireEvent.click(screen.getByTestId("editor-mais"));
    fireEvent.click(item("Ponto"));
    fireEvent.click(screen.getByText("Cocho ou depósito"));
    fireEvent.click(screen.getByTestId("editor-fixar"));
    expect(screen.getByTestId("form-ponto")).toBeTruthy();
    expect(recebidos.ponto).toMatchObject({ layout: "registro", coordenadas: { lat: -15, lng: -47 }, tipoInicial: "Cocho" });
  });
});

describe("E4 — tocar num pasto e editar a forma no mapa", () => {
  it("as três ações; Editar detalhes abre a janela com o pasto", () => {
    montar({ itemTocado: { tipo: "area", item: AREA } });
    const folha = screen.getByTestId("editor-acoes");
    expect(folha.textContent).toContain("PASTO 01");
    expect([...folha.querySelectorAll(".mk-editor-mapa__bloco")].map((b) => b.textContent)).toEqual(["Editar detalhes", "Editar forma", "Vínculos", "Excluir"]);
    fireEvent.click(screen.getByText("Editar detalhes"));
    expect(recebidos.area.item).toBe(AREA);
  });

  it("Editar forma: os pontos vão ao mapa e recebem o toque; tocar leva o mapa ao ponto; arrastar move; Concluir grava", async () => {
    const { mapa, onDesenho, toqueNoPontoRef } = montar({ itemTocado: { tipo: "area", item: AREA } });
    fireEvent.click(screen.getByText("Editar forma"));
    expect(onDesenho).toHaveBeenLastCalledWith(expect.objectContaining({ tipo: "area", tocavel: true, selecionado: null }));
    expect(onDesenho.mock.calls.at(-1)[0].pontos).toHaveLength(4);
    // o pasto inteiro já está à vista: o mapa não sai do lugar
    expect(mapa.centrar).not.toHaveBeenCalled();
    act(() => toqueNoPontoRef.current({ tipo: "ponto", i: 2 }));
    expect(mapa.centrar).toHaveBeenLastCalledWith(-15.01, -46.99);
    expect(onDesenho).toHaveBeenLastCalledWith(expect.objectContaining({ selecionado: 2, tocavel: false }));
    expect(screen.getByTestId("editor-mira")).toBeTruthy();
    // o mapa para noutro lugar: o ponto selecionado vai para a mira
    act(() => mapa.parar(-15.02, -46.98));
    expect(onDesenho.mock.calls.at(-1)[0].pontos[2]).toEqual({ lat: -15.02, lng: -46.98 });
    fireEvent.click(screen.getByTestId("editor-salvar-ponto"));
    fireEvent.click(screen.getByTestId("editor-concluir"));
    await waitFor(() => expect(servico.atualizarArea).toHaveBeenCalledTimes(1));
    const [id, dados] = servico.atualizarArea.mock.calls[0];
    expect(id).toBe("a1");
    expect(dados.versao_esperada).toBe(AREA.updated_date);
    expect(dados.coordenadas.cor).toBe("#0d67ad");
    expect(dados.coordenadas.coords[2]).toEqual([-15.02, -46.98]);
    expect(dados.tamanho_hectares).toBeGreaterThan(0);
    // a pastejada era igual à total: continua igual à total nova
    expect(dados.area_pastejada).toBe(dados.tamanho_hectares);
  });

  it("Estender inclui pontos pela mira e Desfazer só tira os incluídos agora", () => {
    const { mapa, onDesenho } = montar({ itemTocado: { tipo: "area", item: AREA } });
    fireEvent.click(screen.getByText("Editar forma"));
    fireEvent.click(screen.getByTestId("editor-estender"));
    mapa.centroFixo = { lat: -15.005, lng: -47.004 };
    fireEvent.click(screen.getByTestId("editor-adicionar"));
    expect(onDesenho.mock.calls.at(-1)[0].pontos).toHaveLength(5);
    fireEvent.click(screen.getByRole("button", { name: /Desfazer/ }));
    expect(onDesenho.mock.calls.at(-1)[0].pontos).toHaveLength(4);
    expect(screen.getByRole("button", { name: /Desfazer/ }).disabled).toBe(true);
  });
});

describe("E5 — excluir no próprio mapa", () => {
  it("confirma aqui e chama a exclusão do sistema (com a empresa)", async () => {
    montar({ itemTocado: { tipo: "area", item: AREA } });
    fireEvent.click(screen.getByText("Excluir"));
    fireEvent.click(screen.getByTestId("confirmar-exclusao"));
    await waitFor(() => expect(servico.excluirArea).toHaveBeenCalledWith("a1", "emp-1"));
  });
});

describe("E6 — os botões do sistema; nada de tela de cadastro", () => {
  it("✕/✓ redondos do sistema, barra com tb-btn (verde à direita); o editor não navega", () => {
    const fonte = semTraducao(readFileSync("src/components/mapa/EditorNoMapa.jsx", "utf8"));
    expect(fonte).toContain('className="mk-mhdr__round mk-mhdr__round--salvar"');
    expect(fonte).toContain('className="tb-btn tb-btn-green mk-editor-mapa__bt" onClick={concluirForma}');
    expect(fonte).not.toMatch(/useNavigate|MapaCadastro|createPageUrl/);
    const geral = semTraducao(readFileSync("src/pages/MapaGeral.jsx", "utf8"));
    expect(geral).not.toContain("editarArea=");
  });

  it("abrir o editor não muda o tamanho do mapa: a faixa de cima só fica escondida", () => {
    const css = semTraducao(readFileSync("src/styles/editor-no-mapa.css", "utf8"));
    expect(css).toContain(".mk-mapa--editando .mk-mapa-faixa { visibility: hidden; }");
  });
});

const LINHA = { id: "ln1", nome: "Cerca", tipo: "Cerca", updated_date: "2026-11-29T10:00:00Z", coordenadas: { cor: "#f59e0b", coords: [[-15, -47], [-15, -46.99]] } };
const PONTO = { id: "p1", nome: "Bebedouro 1", tipo: "BEBEDOURO", coordenadas: { lat: -15.005, lng: -46.995 } };

describe("E7 — ferramentas: régua, imagem, ímã e a linha que acompanha o mapa", () => {
  it("a régua mede sem gravar: distância ao vivo e Concluir sai sem janela", () => {
    const { onDesenho } = montar();
    fireEvent.click(screen.getByTestId("editor-regua"));
    fireEvent.click(screen.getByTestId("editor-adicionar"));
    fireEvent.click(screen.getByTestId("editor-adicionar"));
    expect(screen.getByTestId("editor-medida").textContent).toMatch(/Distância/);
    fireEvent.click(screen.getByTestId("editor-adicionar"));
    expect(screen.getByTestId("editor-medida").textContent, "régua: só metros, sem hectares").not.toMatch(/ha|Área/);
    // a metragem de cada lado vai para o MAPA (marcador preso a ele), não fica desenhada por cima
    expect(onDesenho).toHaveBeenLastCalledWith(expect.objectContaining({ tipo: "linha", medidas: true }));
    expect(onDesenho.mock.calls.at(-1)[0].pontos).toHaveLength(3);
    expect(screen.queryByTestId("editor-trecho")).toBeNull();
    expect(screen.getByTestId("editor-medida").textContent).toMatch(/km/);
    expect(screen.getByTestId("editor-medida-metros").textContent).toMatch(/^[\d.]+ m$/);
    fireEvent.click(screen.getByTestId("editor-concluir-medida"));
    expect(screen.queryByTestId("editor-janela")).toBeNull();
    expect(screen.queryByTestId("editor-mira")).toBeNull();
  });

  it("régua das abas (soRegua): abre direto medindo; Concluir e o ✕ fecham, sem passar pelo editor parado", () => {
    const onFechar = vi.fn();
    montar({ soRegua: true, onFechar });
    expect(screen.getByTestId("editor-mira")).toBeInTheDocument();
    expect(screen.queryByTestId("editor-mais")).toBeNull();
    fireEvent.click(screen.getByTestId("editor-adicionar"));
    fireEvent.click(screen.getByTestId("editor-adicionar"));
    expect(screen.getByTestId("editor-medida").textContent).toMatch(/Distância/);
    fireEvent.click(screen.getByTestId("editor-concluir-medida"));
    expect(onFechar).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Fechar régua" }));
    expect(onFechar).toHaveBeenCalledTimes(2);
  });

  it("no Mapa Geral, a régua de qualquer aba abre a régua do editor (app e site); a localização saiu da coluna do editor", () => {
    const geral = semTraducao(readFileSync("src/pages/MapaGeral.jsx", "utf8"));
    expect(geral).toContain("setEditorSoRegua(true); setEditorAberto(true);");
    expect(geral, "a régua antiga saiu do Mapa Geral").not.toContain("MapaDesenho");
    expect(geral).toContain("soRegua={editorSoRegua}");
    // D-PROD-602: no celular a pilha ganha o olho (Visualização); a localização continua com os mesmos dois toques
    expect(geral).toContain("<MapaBotoesLocalizacao ligada={showUserLocation} onAlternar={alternarLocalizacao} onCentralizar={handleLocate}");
    const editor = semTraducao(readFileSync("src/components/mapa/EditorNoMapa.jsx", "utf8"));
    expect(editor).not.toContain("maike:localizar");
    expect(geral).not.toContain("maike:localizar");
  });

  it("imagem: troca satélite e mapa pelo Mapa Geral", () => {
    const onTrocarTipoMapa = vi.fn();
    montar({ tipoMapa: "satellite", onTrocarTipoMapa });
    fireEvent.click(screen.getByTestId("editor-imagem"));
    expect(onTrocarTipoMapa).toHaveBeenCalledWith("roadmap");
  });

  it("ímã: a mira perto de um canto de pasto gruda nele (anel à vista); desligado, vale o centro do mapa", () => {
    const { mapa, onDesenho } = montar({ areas: [AREA] });
    fireEvent.click(screen.getByTestId("editor-mais"));
    fireEvent.click(item("Linha"));
    // a 5 px do canto (-15, -47)
    act(() => mapa.parar(-15.0003, -47.0004));
    expect(screen.getByTestId("editor-anel-do-ima")).toBeTruthy();
    fireEvent.click(screen.getByTestId("editor-adicionar"));
    expect(onDesenho.mock.calls.at(-1)[0].pontos[0]).toEqual({ lat: -15, lng: -47 });
    fireEvent.click(screen.getByTestId("editor-ima"));
    act(() => mapa.parar(-15.0003, -46.9904));
    expect(screen.queryByTestId("editor-anel-do-ima")).toBeNull();
    fireEvent.click(screen.getByTestId("editor-adicionar"));
    expect(onDesenho.mock.calls.at(-1)[0].pontos[1]).toEqual({ lat: -15.0003, lng: -46.9904 });
  });

  it("a linha tracejada liga o último ponto à mira enquanto o mapa anda (sem refazer nada no mapa)", () => {
    const { mapa, onDesenho } = montar();
    fireEvent.click(screen.getByTestId("editor-mais"));
    fireEvent.click(item("Área"));
    act(() => mapa.parar(-15, -47));
    fireEvent.click(screen.getByTestId("editor-adicionar"));
    const chamadas = onDesenho.mock.calls.length;
    act(() => mapa.mover(-15.002, -47.003));
    const linha = screen.getByTestId("editor-elastico").querySelector("line");
    // o ponto ficou 30 px à direita e 20 px acima da mira; a outra ponta é a mira (o meio da tela)
    expect([linha.getAttribute("x1"), linha.getAttribute("y1")].map(Number).map(Math.round)).toEqual([230, 380]);
    expect([linha.getAttribute("x2"), linha.getAttribute("y2")].map(Number)).toEqual([200, 400]);
    expect(onDesenho.mock.calls.length).toBe(chamadas);
  });
});

describe("E8 — pontos e linhas que já existem", () => {
  it("linha: Editar traçado no mapa; o pontinho do meio inclui um ponto; Concluir grava o traçado e o comprimento", async () => {
    const { toqueNoPontoRef, onDesenho } = montar({ itemTocado: { tipo: "linha", item: LINHA } });
    fireEvent.click(screen.getByText("Editar traçado"));
    expect(onDesenho.mock.calls.at(-1)[0]).toMatchObject({ tipo: "linha", tocavel: true });
    act(() => toqueNoPontoRef.current({ tipo: "meio", i: 0 }));
    expect(onDesenho.mock.calls.at(-1)[0].pontos).toHaveLength(3);
    expect(onDesenho.mock.calls.at(-1)[0].selecionado).toBe(1);
    fireEvent.click(screen.getByTestId("editor-salvar-ponto"));
    fireEvent.click(screen.getByTestId("editor-concluir"));
    await waitFor(() => expect(servico.atualizarLinha).toHaveBeenCalledTimes(1));
    const [id, dados] = servico.atualizarLinha.mock.calls[0];
    expect(id).toBe("ln1");
    expect(dados.coordenadas.coords).toHaveLength(3);
    expect(dados.comprimento_metros).toBeGreaterThan(0);
  });

  it("ponto: Mover leva a mira até ele e Fixar abre os dados dele com o lugar novo", () => {
    const { mapa } = montar({ itemTocado: { tipo: "ponto", item: PONTO } });
    expect([...screen.getByTestId("editor-acoes").querySelectorAll(".mk-editor-mapa__bloco")].map((b) => b.textContent)).toEqual(["Editar detalhes", "Mover", "Vínculos", "Excluir"]);
    fireEvent.click(screen.getByText("Mover"));
    expect(mapa.centrar).toHaveBeenLastCalledWith(-15.005, -46.995);
    act(() => mapa.parar(-15.006, -46.996));
    fireEvent.click(screen.getByTestId("editor-fixar"));
    expect(recebidos.ponto).toMatchObject({ item: PONTO, coordenadas: { lat: -15.006, lng: -46.996 } });
  });

  it("excluir ponto e linha confirmam aqui e chamam o sistema", async () => {
    const a = montar({ itemTocado: { tipo: "ponto", item: PONTO } });
    fireEvent.click(screen.getByText("Excluir"));
    fireEvent.click(screen.getByTestId("confirmar-exclusao"));
    await waitFor(() => expect(servico.excluirPontoComCascata).toHaveBeenCalledWith("p1", "emp-1", PONTO));
    a.unmount();
    montar({ itemTocado: { tipo: "linha", item: LINHA } });
    fireEvent.click(screen.getByText("Excluir"));
    fireEvent.click(screen.getByTestId("confirmar-exclusao"));
    await waitFor(() => expect(servico.excluirLinha).toHaveBeenCalledWith("ln1"));
  });
});

describe("E9 — o desenho igual ao do cadastro e os botões do mesmo tamanho", () => {
  it("o rascunho usa as medidas do cadastro (linha, ponto, pontinho do meio) e os pontos do meio de cada lado", async () => {
    const { pontosDoMeio, VISUAL, BOTAO_DO_MAPA_PX } = await import("@/lib/mapaNativo/editorNoMapa.js");
    expect(VISUAL.linha).toBe(2.2);
    expect(VISUAL.vertice).toMatchObject({ raio: 5, borda: 2.4 });
    expect(VISUAL.meio.raio).toBe(2.8);
    const q = [{ lat: 0, lng: 0 }, { lat: 0, lng: 2 }, { lat: 2, lng: 2 }];
    expect(pontosDoMeio(q, true).map((p) => p.depoisDe)).toEqual([0, 1, 2]);
    expect(pontosDoMeio(q, false)).toHaveLength(2);
    const fonte = semTraducao(readFileSync("src/components/mapa/MapaGoogleNativo.jsx", "utf8"));
    expect(fonte).toContain("strokeWeight: EDITOR_VISUAL.linha * escala");
    expect(fonte).toContain("fillOpacity: OPACIDADE_FILL_DESENHO");
    const css = semTraducao(readFileSync("src/styles/mapa-controles-v13.css", "utf8"));
    expect(css).toContain(`--mk-mapa-botao: ${BOTAO_DO_MAPA_PX}px;`);
    expect(css).toContain(".mk-mapa--v13 .mk13-btn:not(#mk13a),\n.mk-mapa--v13 .mk-mapa-regua:not(#mk13a),\n.mk-mapa--v13 .mk-mapa-novo-ponto:not(#mk13a) {\n  width: var(--mk-mapa-botao);");
  });

  it("a câmera a cada quadro só é pedida com o editor aberto; minha localização com o ícone novo, no alto do mapa", () => {
    const fonte = semTraducao(readFileSync("src/components/mapa/MapaGoogleNativo.jsx", "utf8"));
    expect(fonte).toContain("if (!pronto || !cameraAoVivo || !ehMapaGoogleNativo()) return undefined;");
    expect(semTraducao(readFileSync("src/pages/MapaGeral.jsx", "utf8"))).toContain("cameraAoVivo={editorAberto}");
    expect(semTraducao(readFileSync("src/components/mapa/MapaControlesMobile.jsx", "utf8"))).toContain("<Navigation size={22} aria-hidden />");
  });
});

describe("E9b — a metragem de cada lado presa ao mapa", () => {
  it("os lados do desenho (o que fecha a área também), cada um com o meio e os metros", async () => {
    const { ladosDoDesenho, metrosDoLado, MEDIDA_VISUAL } = await import("@/lib/mapaNativo/editorNoMapa.js");
    const q = [{ lat: 0, lng: 0 }, { lat: 0, lng: 2 }, { lat: 2, lng: 2 }];
    expect(ladosDoDesenho(q, false)).toHaveLength(2);
    expect(ladosDoDesenho(q, true)).toHaveLength(3);
    expect(ladosDoDesenho(q, true)[2]).toMatchObject({ a: q[2], b: q[0], lat: 1, lng: 1 });
    expect(ladosDoDesenho([q[0]], true)).toEqual([]);
    expect(metrosDoLado(1234.4)).toBe("1.234 m");
    expect(metrosDoLado(-1)).toBe("0 m");
    expect(MEDIDA_VISUAL.letra).toBeLessThan(12);
  });

  it("vira marcador do mapa: no meio do lado, sem toque, embaixo dos pontos; com os pontinhos do meio, um pouco acima", async () => {
    const { marcadoresDasMedidas } = await import("@/components/mapa/MapaGoogleNativo.jsx");
    const { MEDIDA_ACIMA_DO_MEIO_PX } = await import("@/lib/mapaNativo/editorNoMapa.js");
    const ctx = { font: "", measureText: (t) => ({ width: t.length * 6 }), scale() {}, beginPath() {}, moveTo() {}, lineTo() {}, arc() {}, closePath() {}, fill() {}, fillText() {} };
    const original = HTMLCanvasElement.prototype.getContext;
    const originalUrl = HTMLCanvasElement.prototype.toDataURL;
    HTMLCanvasElement.prototype.getContext = () => /** @type {any} */ (ctx);
    HTMLCanvasElement.prototype.toDataURL = () => "data:image/png;base64,AA==";
    try {
      const q = [{ lat: -15, lng: -47 }, { lat: -15, lng: -46.99 }, { lat: -15.01, lng: -46.99 }];
      const linha = marcadoresDasMedidas(q, false);
      expect(linha.map((m) => m.id)).toEqual(["desenho-t0", "desenho-t1"]);
      expect(linha[0]).toMatchObject({ lat: -15, semToque: true, dy: 0, z: 3980 });
      expect(linha[0].lng).toBeCloseTo(-46.995, 9);
      expect(linha[0].url).toMatch(/^data:image\/png/);
      expect(linha[0].w).toBeGreaterThan(linha[0].h);
      const area = marcadoresDasMedidas(q, true, true);
      expect(area).toHaveLength(3);
      expect(area[0].dy).toBe(-MEDIDA_ACIMA_DO_MEIO_PX);
      expect(marcadoresDasMedidas([q[0]], false)).toEqual([]);
    } finally {
      HTMLCanvasElement.prototype.getContext = original;
      HTMLCanvasElement.prototype.toDataURL = originalUrl;
    }
    const fonte = semTraducao(readFileSync("src/components/mapa/MapaGoogleNativo.jsx", "utf8"));
    expect(fonte).toContain("...(d?.medidas ? marcadoresDasMedidas(pontos, fechado, Boolean(d?.tocavel)) : [])");
  });
});

describe("E10 — revisão da lógica do editor", () => {
  const escutarMapa = () => {
    const avisos = [];
    const ouvir = (e) => avisos.push(e.detail || null);
    window.addEventListener("atualizar-mapa", ouvir);
    return { avisos, parar: () => window.removeEventListener("atualizar-mapa", ouvir) };
  };

  it("toque num pasto fora de hora (medindo) não fica guardado nem abre as ações", () => {
    const onLimparItemTocado = vi.fn();
    montar({ soRegua: true, itemTocado: { tipo: "area", item: AREA }, onLimparItemTocado });
    expect(onLimparItemTocado).toHaveBeenCalled();
    expect(screen.queryByTestId("editor-acoes")).toBeNull();
  });

  it("Confirmar ponto vale onde a mira está, mesmo sem o mapa ter avisado que parou", async () => {
    const { mapa, onDesenho, toqueNoPontoRef } = montar({ itemTocado: { tipo: "area", item: AREA } });
    fireEvent.click(screen.getByText("Editar forma"));
    act(() => toqueNoPontoRef.current({ tipo: "ponto", i: 2 }));
    // o mapa andou, mas o aviso de "parou" ainda não chegou
    act(() => mapa.mover(-15.03, -46.97));
    expect(onDesenho.mock.calls.at(-1)[0].pontos[2]).toEqual({ lat: -15.01, lng: -46.99 });
    fireEvent.click(screen.getByTestId("editor-salvar-ponto"));
    expect(onDesenho.mock.calls.at(-1)[0].pontos[2]).toEqual({ lat: -15.03, lng: -46.97 });
    expect(onDesenho.mock.calls.at(-1)[0].selecionado).toBeNull();
  });

  it("o ✕ com um ponto em mãos só cancela o ponto; com mudanças pede confirmação; sem mudanças sai direto", async () => {
    const { mapa, onDesenho, toqueNoPontoRef } = montar({ itemTocado: { tipo: "area", item: AREA } });
    fireEvent.click(screen.getByText("Editar forma"));
    act(() => toqueNoPontoRef.current({ tipo: "ponto", i: 2 }));
    act(() => mapa.parar(-15.02, -46.98));
    expect(screen.getByTestId("editor-voltar").getAttribute("aria-label")).toBe("Cancelar");
    fireEvent.click(screen.getByTestId("editor-voltar"));
    // o ponto volta para onde estava e a edição da forma continua
    expect(onDesenho.mock.calls.at(-1)[0].pontos[2]).toEqual({ lat: -15.01, lng: -46.99 });
    expect(screen.getByTestId("editor-concluir")).toBeTruthy();
    expect(screen.getByTestId("editor-desfazer-forma").disabled).toBe(true);

    // agora com uma mudança confirmada: o ✕ pergunta antes de jogar fora
    act(() => toqueNoPontoRef.current({ tipo: "ponto", i: 2 }));
    act(() => mapa.parar(-15.02, -46.98));
    fireEvent.click(screen.getByTestId("editor-salvar-ponto"));
    fireEvent.click(screen.getByTestId("editor-voltar"));
    expect(screen.getByTestId("confirmar-exclusao").textContent).toBe("Descartar as mudanças?");
    expect(screen.getByTestId("editor-concluir")).toBeTruthy();
    fireEvent.click(screen.getByTestId("confirmar-exclusao"));
    await waitFor(() => expect(screen.queryByTestId("editor-concluir")).toBeNull());
  });

  it("desenho novo: o ✕ com pontos no mapa pede confirmação; sem pontos sai direto", () => {
    montar();
    fireEvent.click(screen.getByTestId("editor-mais"));
    fireEvent.click(item("Área"));
    fireEvent.click(screen.getByTestId("editor-voltar"));
    expect(screen.queryByTestId("confirmar-exclusao")).toBeNull();
    expect(screen.getByTestId("editor-mais")).toBeTruthy();
    fireEvent.click(screen.getByTestId("editor-mais"));
    fireEvent.click(item("Área"));
    fireEvent.click(screen.getByTestId("editor-adicionar"));
    fireEvent.click(screen.getByTestId("editor-voltar"));
    expect(screen.getByTestId("confirmar-exclusao").textContent).toBe("Descartar o desenho?");
  });

  it("Desfazer na forma volta a última mudança; sem mudança, Salvar não grava nada", async () => {
    const { mapa, onDesenho, toqueNoPontoRef } = montar({ itemTocado: { tipo: "area", item: AREA } });
    fireEvent.click(screen.getByText("Editar forma"));
    act(() => toqueNoPontoRef.current({ tipo: "ponto", i: 2 }));
    act(() => mapa.parar(-15.02, -46.98));
    fireEvent.click(screen.getByTestId("editor-salvar-ponto"));
    expect(onDesenho.mock.calls.at(-1)[0].pontos[2]).toEqual({ lat: -15.02, lng: -46.98 });
    fireEvent.click(screen.getByTestId("editor-desfazer-forma"));
    expect(onDesenho.mock.calls.at(-1)[0].pontos[2]).toEqual({ lat: -15.01, lng: -46.99 });
    fireEvent.click(screen.getByTestId("editor-concluir"));
    await act(async () => {});
    expect(servico.atualizarArea).not.toHaveBeenCalled();
    expect(screen.queryByTestId("editor-concluir")).toBeNull();
  });

  it("hectares depois de mudar a forma: infraestrutura fica 0; pastejada igual à total acompanha; menor só não passa da total", async () => {
    const { hectaresDepoisDaForma, mesmosPontos, cabeNaTela } = await import("@/lib/mapaNativo/editorNoMapa.js");
    expect(hectaresDepoisDaForma({ tipo_cultura: "Infraestrutura", tamanho_hectares: 0, area_pastejada: 0 }, 1.234)).toEqual({ tamanho_hectares: 0 });
    expect(hectaresDepoisDaForma({ tipo_cultura: "Pastagem", tamanho_hectares: 18.4, area_pastejada: 18.4 }, 25.304)).toEqual({ tamanho_hectares: 25.3, area_pastejada: 25.3 });
    expect(hectaresDepoisDaForma({ tipo_cultura: "Pastagem", tamanho_hectares: 18.4, area_pastejada: "10" }, 25.304)).toEqual({ tamanho_hectares: 25.3 });
    expect(hectaresDepoisDaForma({ tipo_cultura: "Pastagem", tamanho_hectares: 18.4, area_pastejada: 10 }, 8)).toEqual({ tamanho_hectares: 8, area_pastejada: 8 });
    expect(hectaresDepoisDaForma({ tipo_cultura: "Reserva", tamanho_hectares: 18.4, area_pastejada: null }, 8)).toEqual({ tamanho_hectares: 8 });
    expect(mesmosPontos([{ lat: 1, lng: 2 }], [{ lat: 1, lng: 2 }])).toBe(true);
    expect(mesmosPontos([{ lat: 1, lng: 2 }], [{ lat: 1, lng: 2.1 }])).toBe(false);
    const camera = { largura: 400, altura: 800, projetar: (lat, lng) => ({ x: lng, y: lat }) };
    expect(cabeNaTela([{ lat: 100, lng: 100 }, { lat: 700, lng: 300 }], camera)).toBe(true);
    expect(cabeNaTela([{ lat: 100, lng: 100 }, { lat: 790, lng: 300 }], camera)).toBe(false);
    expect(cabeNaTela([{ lat: 100, lng: 100 }], null)).toBe(false);
  });

  it("curral (infraestrutura): mudar a forma grava 0 ha", async () => {
    const CURRAL = { ...AREA, id: "c1", nome: "CURRAL", tipo_cultura: "Infraestrutura", tamanho_hectares: 0, area_pastejada: 0 };
    const { mapa, toqueNoPontoRef } = montar({ itemTocado: { tipo: "area", item: CURRAL } });
    fireEvent.click(screen.getByText("Editar forma"));
    act(() => toqueNoPontoRef.current({ tipo: "ponto", i: 2 }));
    act(() => mapa.parar(-15.02, -46.98));
    fireEvent.click(screen.getByTestId("editor-salvar-ponto"));
    fireEvent.click(screen.getByTestId("editor-concluir"));
    await waitFor(() => expect(servico.atualizarArea).toHaveBeenCalledTimes(1));
    expect(servico.atualizarArea.mock.calls[0][1].tamanho_hectares).toBe(0);
    expect(servico.atualizarArea.mock.calls[0][1]).not.toHaveProperty("area_pastejada");
  });

  it("área nova com as divisas se cruzando: Salvar avisa e não abre os dados", () => {
    const { mapa } = montar();
    fireEvent.click(screen.getByTestId("editor-mais"));
    fireEvent.click(item("Área"));
    for (const [lat, lng] of [[-15, -47], [-15, -46.99], [-15.01, -47], [-15.01, -46.99]]) {
      mapa.centroFixo = { lat, lng };
      fireEvent.click(screen.getByTestId("editor-adicionar"));
    }
    fireEvent.click(screen.getByTestId("editor-salvar"));
    expect(screen.queryByTestId("editor-janela")).toBeNull();
    expect(screen.getByTestId("editor-adicionar")).toBeTruthy();
  });

  it("permissões do Cadastro do Mapa: sem 'novo' não há +; as ações do item seguem editar e excluir", () => {
    const a = montar({ pode: { novo: false, editar: true, excluir: false }, itemTocado: { tipo: "area", item: AREA } });
    expect([...screen.getByTestId("editor-acoes").querySelectorAll(".mk-editor-mapa__bloco")].map((b) => b.textContent)).toEqual(["Editar detalhes", "Editar forma"]);
    a.unmount();
    const b = montar({ pode: { novo: false, editar: false, excluir: true }, itemTocado: { tipo: "ponto", item: PONTO } });
    expect([...screen.getByTestId("editor-acoes").querySelectorAll(".mk-editor-mapa__bloco")].map((x) => x.textContent)).toEqual(["Vínculos", "Excluir"]);
    b.unmount();
    const onLimparItemTocado = vi.fn();
    montar({ pode: { novo: true, editar: false, excluir: false }, itemTocado: { tipo: "area", item: AREA }, onLimparItemTocado });
    expect(screen.queryByTestId("editor-acoes")).toBeNull();
    expect(onLimparItemTocado).toHaveBeenCalled();
    expect(screen.getByTestId("editor-mais")).toBeTruthy();
  });

  it("abre sempre o registro mais novo da lista do mapa (a versão que o servidor confere)", () => {
    const NOVA = { ...AREA, nome: "PASTO 01 B", updated_date: "2026-11-29T12:00:00Z" };
    montar({ itemTocado: { tipo: "area", item: AREA }, areas: [NOVA] });
    fireEvent.click(screen.getByText("Editar detalhes"));
    expect(recebidos.area.item).toBe(NOVA);
  });

  it("Editar forma de um pasto que não cabe na tela: o mapa enquadra o desenho", () => {
    const LONGE = { ...AREA, id: "a9", coordenadas: { cor: "#0d67ad", coords: [[-15.2, -47.2], [-15.2, -47.1], [-15.3, -47.1], [-15.3, -47.2]] } };
    const { mapa } = montar({ itemTocado: { tipo: "area", item: LONGE } });
    mapa.enquadrar = vi.fn();
    fireEvent.click(screen.getByText("Editar forma"));
    expect(mapa.enquadrar).toHaveBeenCalledTimes(1);
    expect(mapa.enquadrar.mock.calls[0][0]).toHaveLength(4);
    expect(mapa.centrar).not.toHaveBeenCalled();
  });

  it("depois de gravar a área: o mapa mostra na hora e relê só as áreas; o ponto não avisa de novo (o formulário dele já avisa)", () => {
    const mapaOuvido = escutarMapa();
    const { qc } = montar();
    qc.setQueryData(["mapa-cache", "areas", "emp-1", "default"], [AREA]);
    fireEvent.click(screen.getByTestId("editor-mais"));
    fireEvent.click(item("Área"));
    for (let i = 0; i < 3; i++) fireEvent.click(screen.getByTestId("editor-adicionar"));
    fireEvent.click(screen.getByTestId("editor-salvar"));
    act(() => recebidos.area.onSave({ id: "nova", nome: "PASTO NOVO" }));
    expect(qc.getQueryData(["mapa-cache", "areas", "emp-1", "default"]).map((a) => a.id)).toEqual(["a1", "nova"]);
    expect(mapaOuvido.avisos).toEqual([{ cacheKeys: ["areas"] }]);
    // ponto: só fecha a janela
    fireEvent.click(screen.getByTestId("editor-mais"));
    fireEvent.click(item("Ponto"));
    fireEvent.click(screen.getByText("Ponto de referência"));
    fireEvent.click(screen.getByTestId("editor-fixar"));
    act(() => recebidos.ponto.onSave());
    expect(mapaOuvido.avisos).toHaveLength(1);
    expect(screen.queryByTestId("editor-janela")).toBeNull();
    mapaOuvido.parar();
  });

  it("excluir: o mapa tira na hora e relê só o que mudou", async () => {
    const mapaOuvido = escutarMapa();
    const { qc } = montar({ itemTocado: { tipo: "area", item: AREA } });
    qc.setQueryData(["mapa-cache", "areas", "emp-1", "default"], [AREA, { id: "a2" }]);
    fireEvent.click(screen.getByText("Excluir"));
    fireEvent.click(screen.getByTestId("confirmar-exclusao"));
    await waitFor(() => expect(mapaOuvido.avisos).toEqual([{ cacheKeys: ["areas"] }]));
    expect(qc.getQueryData(["mapa-cache", "areas", "emp-1", "default"]).map((a) => a.id)).toEqual(["a2"]);
    mapaOuvido.parar();
  });

  it("formulário da área: os hectares gravados entram no formato da tela (o número cru seria lido como milhar)", async () => {
    const { lerHectaresDigitados } = await import("@/domain/areas/regrasCadastroArea");
    expect(lerHectaresDigitados("18.437"), "o defeito: número cru com 3 casas").toBe(18437);
    expect(lerHectaresDigitados("18,437")).toBe(18.437);
    const fonte = semTraducao(readFileSync("src/components/mapa/FormularioArea.jsx", "utf8"));
    expect(fonte).toContain("formatHa(item.tamanho_hectares, 4)");
    expect(fonte).not.toContain("item?.tamanho_hectares?.toString()");
    expect(fonte).toContain("getApiErrorMessage(erro, item ? \"Erro ao atualizar área\" : \"Erro ao cadastrar área\")");
    expect(semTraducao(readFileSync("src/components/mapa/FormularioLinha.jsx", "utf8"), "'")).toContain("getApiErrorMessage(erro, item ? 'Erro ao atualizar linha' : 'Erro ao cadastrar linha')");
  });
});
