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
  const util = render(<QueryClientProvider client={qc}><EditorNoMapa mapa={mapa} onFechar={vi.fn()} onDesenho={onDesenho} toqueNoDesenhoRef={toqueNoPontoRef} {...props} /></QueryClientProvider>);
  return { mapa, onDesenho, toqueNoPontoRef, ...util };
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
    expect(onDesenho).toHaveBeenLastCalledWith({ tipo: "area", pontos: [{ lat: -15, lng: -47 }, { lat: -15, lng: -46.99 }, { lat: -15.01, lng: -46.99 }] });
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
    expect([...folha.querySelectorAll(".mk-editor-mapa__bloco")].map((b) => b.textContent)).toEqual(["Editar detalhes", "Editar forma", "Excluir"]);
    fireEvent.click(screen.getByText("Editar detalhes"));
    expect(recebidos.area.item).toBe(AREA);
  });

  it("Editar forma: os pontos vão ao mapa e recebem o toque; tocar leva o mapa ao ponto; arrastar move; Concluir grava", async () => {
    const { mapa, onDesenho, toqueNoPontoRef } = montar({ itemTocado: { tipo: "area", item: AREA } });
    fireEvent.click(screen.getByText("Editar forma"));
    expect(onDesenho).toHaveBeenLastCalledWith(expect.objectContaining({ tipo: "area", tocavel: true, selecionado: null }));
    expect(onDesenho.mock.calls.at(-1)[0].pontos).toHaveLength(4);
    // o pasto vai para o meio da tela
    expect(mapa.centrar).toHaveBeenCalled();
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
    const fonte = readFileSync("src/components/mapa/EditorNoMapa.jsx", "utf8");
    expect(fonte).toContain('className="mk-mhdr__round mk-mhdr__round--salvar"');
    expect(fonte).toContain('className="tb-btn tb-btn-green mk-editor-mapa__bt" onClick={concluirForma}');
    expect(fonte).not.toMatch(/useNavigate|MapaCadastro|createPageUrl/);
    const geral = readFileSync("src/pages/MapaGeral.jsx", "utf8");
    expect(geral).not.toContain("editarArea=");
  });

  it("abrir o editor não muda o tamanho do mapa: a faixa de cima só fica escondida", () => {
    const css = readFileSync("src/styles/editor-no-mapa.css", "utf8");
    expect(css).toContain(".mk-mapa--editando .mk-mapa-faixa { visibility: hidden; }");
  });
});

const LINHA = { id: "ln1", nome: "Cerca", tipo: "Cerca", updated_date: "2026-11-29T10:00:00Z", coordenadas: { cor: "#f59e0b", coords: [[-15, -47], [-15, -46.99]] } };
const PONTO = { id: "p1", nome: "Bebedouro 1", tipo: "BEBEDOURO", coordenadas: { lat: -15.005, lng: -46.995 } };

describe("E7 — ferramentas: régua, imagem, ímã e a linha que acompanha o mapa", () => {
  it("a régua mede sem gravar: distância ao vivo e Concluir sai sem janela", () => {
    montar();
    fireEvent.click(screen.getByTestId("editor-regua"));
    fireEvent.click(screen.getByTestId("editor-adicionar"));
    fireEvent.click(screen.getByTestId("editor-adicionar"));
    expect(screen.getByTestId("editor-medida").textContent).toMatch(/Distância/);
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

  it("no Mapa Geral, com o mapa do Google a régua de qualquer aba abre a régua do editor; a localização saiu da coluna do editor", () => {
    const geral = readFileSync("src/pages/MapaGeral.jsx", "utf8");
    expect(geral).toContain("if (mapaGoogle) { setEditorSoRegua(true); setEditorAberto(true); } else setMedindo('linha');");
    expect(geral).toContain("soRegua={editorSoRegua}");
    expect(geral).toContain("<MapaBotoesLocalizacao ligada={showUserLocation} onAlternar={alternarLocalizacao} onCentralizar={handleLocate} />");
    const editor = readFileSync("src/components/mapa/EditorNoMapa.jsx", "utf8");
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
    expect([...screen.getByTestId("editor-acoes").querySelectorAll(".mk-editor-mapa__bloco")].map((b) => b.textContent)).toEqual(["Editar detalhes", "Mover", "Excluir"]);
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
    const fonte = readFileSync("src/components/mapa/MapaGoogleNativo.jsx", "utf8");
    expect(fonte).toContain("strokeWeight: EDITOR_VISUAL.linha * escala");
    expect(fonte).toContain("fillOpacity: OPACIDADE_FILL_DESENHO");
    const css = readFileSync("src/styles/mapa-controles-v13.css", "utf8");
    expect(css).toContain(`--mk-mapa-botao: ${BOTAO_DO_MAPA_PX}px;`);
    expect(css).toContain(".mk-mapa--v13 .mk13-btn:not(#mk13a),\n.mk-mapa--v13 .mk-mapa-regua:not(#mk13a),\n.mk-mapa--v13 .mk-mapa-novo-ponto:not(#mk13a) {\n  width: var(--mk-mapa-botao);");
  });

  it("a câmera a cada quadro só é pedida com o editor aberto; minha localização com o ícone novo, no alto do mapa", () => {
    const fonte = readFileSync("src/components/mapa/MapaGoogleNativo.jsx", "utf8");
    expect(fonte).toContain("if (!pronto || !cameraAoVivo || !ehMapaGoogleNativo()) return undefined;");
    expect(readFileSync("src/pages/MapaGeral.jsx", "utf8")).toContain("cameraAoVivo={editorAberto}");
    expect(readFileSync("src/components/mapa/MapaControlesMobile.jsx", "utf8")).toContain("<Navigation size={22} aria-hidden />");
  });
});
