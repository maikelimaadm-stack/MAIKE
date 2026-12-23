/**
 * D-PROD-405 — cadastro de pontos em lote: uma lógica só para o editor do Mapa Geral e o Cadastro do Mapa.
 *  L1. Regra pura (`cadastroPontosEmLote`): dados por tipo, campos obrigatórios, pasto e depósito do lugar, herança do
 *      ponto anterior, tipo para todos com nomes e siglas em sequência, conferência do lote (nada fica de fora em
 *      silêncio) e os corpos da gravação (ícone pelo id antes da categoria; depósito com o local no mesmo POST).
 *  L2. Gravação (`pontosEmLoteService`): grava todos com o id do aparelho; numa falha no meio desfaz o ponto que
 *      falhou, devolve os já gravados e para; o ponto que nem foi criado não é "desfeito".
 *  L3. Editor do Mapa Geral no computador: "Pontos em lote" no "+"; cada clique é um ponto; a lista fica num painel à
 *      esquerda (o mapa à vista); tipo e nomes para todos; Salvar grava todos e fecha (aberto pelo cadastro).
 *  L4. Editor no celular: mira + Adicionar; a Lista abre na janela por cima do mapa; ponto incompleto não grava e
 *      diz o que falta; os pontos aparecem no mapa soltos (sem linha).
 *  L5. Cadastro do Mapa: "Cadastrar em lote" abre o MESMO lote no Mapa Geral (`?editor=pontos-lote`); a volta cai na
 *      aba Pontos; o mapa do Google próprio do modal saiu.
 *  L6. Computador × celular: o desenho do cadastro não usa mais a classe do editor do Mapa Geral (o CSS dele desligava
 *      o clique e o toque do desenho do cadastro); painel à esquerda só no computador.
 */
import React from "react";
import { readFileSync, existsSync } from "node:fs";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const svc = vi.hoisted(() => ({
  criarPonto: vi.fn(),
  criarPontoSuplementacao: vi.fn(),
  desfazerCriacaoDePonto: vi.fn(),
  criarBebedouro: vi.fn(),
  listarTodosPontosSuplementacao: vi.fn(async () => []),
  toastErro: vi.fn(),
  toastOk: vi.fn(),
  acoes: /** @type {any[]} */ ([]),
  abaDaTela: "",
}));

vi.mock("@/hooks/useEmpresaSelecionadaId", () => ({ useEmpresaSelecionadaId: () => "emp-1" }));
vi.mock("@/services/mapaService", () => ({
  criarPonto: (...a) => svc.criarPonto(...a),
  criarPontoSuplementacao: (...a) => svc.criarPontoSuplementacao(...a),
  desfazerCriacaoDePonto: (...a) => svc.desfazerCriacaoDePonto(...a),
  listarTodosPontosSuplementacao: (...a) => svc.listarTodosPontosSuplementacao(...a),
  listarIconesPorTipoEntidade: vi.fn(async () => [
    { id: "ic-beb", categoria: "Bebedouro", tipo_entidade: "Ponto", icone_url: "beb.png", cor_padrao: "#00f" },
    { id: "ic-ref", categoria: "Porteira", tipo_entidade: "Ponto", icone_url: "port.png" },
  ]),
  listarSetoresAtivos: vi.fn(async () => [{ id: "s1", nome: "SETOR 1", empresa_id: "emp-1" }]),
  listarAreasAtivas: vi.fn(async () => []),
  listarAreasDaEmpresa: vi.fn(async () => []),
  listarPontosAtivos: vi.fn(async () => []),
  listarLinhasAtivas: vi.fn(async () => []),
  listarPontosSuplementacaoDaEmpresa: vi.fn(async () => []),
  listarBebedourosAtivos: vi.fn(async () => []),
  atualizarArea: vi.fn(),
  atualizarLinha: vi.fn(),
  excluirArea: vi.fn(),
  excluirLinha: vi.fn(),
  excluirPontoComCascata: vi.fn(),
}));
vi.mock("@/services/bebedouroDataService", () => ({ criarBebedouro: (...a) => svc.criarBebedouro(...a) }));
vi.mock("sonner", () => {
  const toast = Object.assign((...a) => svc.toastOk(...a), { success: (...a) => svc.toastOk(...a), error: (...a) => svc.toastErro(...a) });
  return { toast };
});
vi.mock("@/components/common/ConfirmDialog", () => ({ default: () => null }));
vi.mock("@/components/mapa/FormularioArea", () => ({ FORMULARIO_AREA_ID: "f-area", default: () => null }));
vi.mock("@/components/mapa/FormularioLinha", () => ({ FORMULARIO_LINHA_ID: "f-linha", default: () => null }));
/** O formulário do ponto falso: "Confirmar" manda os dados de um bebedouro completo (como o formulário de verdade). */
vi.mock("@/components/mapa/FormularioPonto", () => ({
  FORMULARIO_PONTO_ID: "f-ponto",
  ProdutoSuplementacaoSelect: () => null,
  default: (p) => (
    <form id={p.formId} data-testid="form-ponto-lote" data-item={p.item?.tempId} onSubmit={(e) => {
      e.preventDefault();
      p.onBatchUpdate?.({ nome: "BEBEDOURO DO CANTO", sigla: "BC", tipo: "Bebedouro", configuracao_icone_id: "ic-beb", setor_id: "s1", area_vinculada_ids: ["a1"], area_vinculada_id: "a1", capacidade_agua_litros: "500", tipo_bebedouro: "Concreto", tipo_categoria: null });
    }} />
  ),
}));
// o campo de escolha do motor como <select> (a regra testada é a do lote, não a da lista)
vi.mock("@/components/cadastro/base1/B1Select", () => ({
  default: ({ value, onChange, children, ...resto }) => (
    <select aria-label={resto["aria-label"]} value={value} onChange={onChange}>
      {children}
    </select>
  ),
}));
vi.mock("@/components/mapa/cadastro/TelaCadastroMapa", () => ({
  default: (p) => {
    svc.acoes = p.acoes({ selecionados: [], registro: null });
    svc.abaDaTela = p.chaveColunas;
    return <p>lista do cadastro</p>;
  },
}));
vi.mock("@/components/mapa/cadastro/AcoesEmLoteAreas", () => ({ default: () => null }));
vi.mock("@/components/mapa/importacaoAreas/ImportarAreasDialog", () => ({ default: () => null }));
vi.mock("@/components/mapa/SelecaoAreasMapa", () => ({ default: () => null }));

import {
  aplicarTipoATodos,
  conferirLote,
  conferirPonto,
  dadosDoPonto,
  depositoPerto,
  montarGravacao,
  novoItemDoLote,
  proximoNumero,
} from "@/domain/mapa/cadastroPontosEmLote";
// D-PROD-408: o pedido do lote mora com os outros pedidos do Cadastro do Mapa ao editor
import { ENDERECO_DO_LOTE_DE_PONTOS } from "@/domain/mapa/pedidoDoEditor";
import { gravarPontosEmLote, gravarPontoNovo } from "@/services/pontosEmLoteService";
import EditorNoMapa from "@/components/mapa/EditorNoMapa.jsx";
import { DesenhoNaTela, mapaDoEditorMapLibre } from "@/components/mapa/editorNoMapaLibre.jsx";

const PASTO = { id: "a1", nome: "PASTO 1", setor_id: "s1", coordenadas: { coords: [[-15.0, -47.0], [-15.0, -46.99], [-15.01, -46.99], [-15.01, -47.0]] } };
const DEPOSITO = { id: "d1", nome_ponto: "DEPÓSITO SEDE", categoria_ponto: "DEPOSITO", empresa_id: "emp-1", status: "Ativo", coordenadas: { lat: -15.005, lng: -46.995 } };
const BEBEDOURO_COMPLETO = { nome: "B", tipo: "Bebedouro", setor_id: "s1", area_vinculada_ids: ["a1"], capacidade_agua_litros: "500" };

beforeEach(() => {
  for (const f of [svc.criarPonto, svc.criarPontoSuplementacao, svc.desfazerCriacaoDePonto, svc.criarBebedouro, svc.toastErro, svc.toastOk]) f.mockReset();
  svc.criarPonto.mockImplementation(async (p) => ({ ...p, id: p.id || "srv-1" }));
  svc.criarPontoSuplementacao.mockImplementation(async (p) => ({ ...p, id: "sup-1" }));
  svc.criarBebedouro.mockImplementation(async (p) => ({ ...p, id: "beb-1" }));
  svc.desfazerCriacaoDePonto.mockImplementation(async () => true);
  svc.listarTodosPontosSuplementacao.mockImplementation(async () => [DEPOSITO]);
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("L1 — D405 regra pura do lote", () => {
  it("dadosDoPonto: maiúsculas e só os campos do tipo; conferirPonto com as frases do formulário", () => {
    const d = dadosDoPonto({ nome: " porteira ", sigla: "pt", tipo: "Porteira", capacidade_agua_litros: "9", deposito_origem_id: "d1", area_vinculada_ids: ["a1"] });
    expect(d).toMatchObject({ nome: "PORTEIRA", sigla: "PT", tipo_categoria: null, deposito_origem_id: null, capacidade_agua_litros: null, area_vinculada_ids: [] });
    expect(dadosDoPonto({ nome: "c", tipo: "Cocho", deposito_origem_id: "d1" })).toMatchObject({ tipo_categoria: "COCHO", deposito_origem_id: "d1" });
    expect(dadosDoPonto({ nome: "d", tipo: "Depósito" }).tipo_categoria).toBe("DEPOSITO");
    expect(conferirPonto({ nome: "", tipo: "Porteira" })).toBe("Preencha o nome e o tipo do ponto.");
    expect(conferirPonto({ nome: "X", tipo: "Porteira" }, { temLugar: false })).toBe("Coordenadas não informadas.");
    expect(conferirPonto({ nome: "X", tipo: "Porteira" })).toBeNull();
    expect(conferirPonto({ nome: "X", tipo: "Bebedouro", setor_id: "s1", area_vinculada_ids: ["a1"] })).toBe("Informe a capacidade de água do bebedouro.");
    expect(conferirPonto({ nome: "X", tipo: "Cocho", setor_id: "s1", area_vinculada_ids: ["a1"] })).toBe("Selecione o depósito vinculado ao cocho.");
    expect(conferirPonto({ nome: "X", tipo: "Depósito", setor_id: "s1", capacidade_cocho_kg: "10" })).toBe("Informe o estoque mínimo do depósito em kg.");
    expect(conferirPonto(BEBEDOURO_COMPLETO)).toBeNull();
  });

  it("pasto e depósito do lugar; o ponto novo herda o tipo do anterior (não o nome)", () => {
    const pastoDo = (lugar, areas) => novoItemDoLote({ lugar, areas, id: "t", idDoPonto: "p" }).area_vinculada_id;
    expect(pastoDo({ lat: -15.005, lng: -46.995 }, [PASTO])).toBe("a1");
    expect(pastoDo({ lat: -15.02, lng: -46.995 }, [PASTO])).toBe("");
    // [lat, lng] com zero não vira "vazio"
    expect(pastoDo({ lat: 0.5, lng: 0.5 }, [{ id: "z", coordenadas: { coords: [[0, 0], [0, 1], [1, 1], [1, 0]] } }])).toBe("z");
    // F-11: o curral dentro do pasto, mesmo com o pasto antes na lista
    const curral = { id: "curral", coordenadas: { coords: [[-15.004, -46.996], [-15.004, -46.994], [-15.006, -46.994], [-15.006, -46.996]] } };
    expect(pastoDo({ lat: -15.005, lng: -46.995 }, [PASTO, curral])).toBe("curral");
    expect(depositoPerto({ lat: -15.00505, lng: -46.995 }, [DEPOSITO])).toBe("d1");
    expect(depositoPerto({ lat: -15.006, lng: -46.995 }, [DEPOSITO])).toBe("");
    const primeiro = novoItemDoLote({ lugar: { lat: -15.005, lng: -46.995 }, areas: [PASTO], depositos: [DEPOSITO], id: "t1", idDoPonto: "p1" });
    expect(primeiro).toMatchObject({ tempId: "t1", id_ponto: "p1", nome: "", setor_id: "s1", area_vinculada_ids: ["a1"], deposito_origem_id: "d1" });
    const segundo = novoItemDoLote({ lugar: { lat: -15.02, lng: -46.9 }, anterior: { ...primeiro, nome: "COCHO 1", tipo: "Cocho", tipo_categoria: "COCHO", metragem_cocho_m: "6" }, areas: [PASTO], depositos: [DEPOSITO], id: "t2", idDoPonto: "p2" });
    expect(segundo).toMatchObject({ nome: "", tipo: "Cocho", tipo_categoria: "COCHO", metragem_cocho_m: "6", setor_id: "", area_vinculada_ids: [], deposito_origem_id: "" });
  });

  it("um tipo para todos: nomes e siglas em sequência a partir do próximo número livre", () => {
    expect(proximoNumero("bebedouro", ["BEBEDOURO 1", "BEBEDOURO 7", "BEBEDOURO DA SEDE", "COCHO 9"])).toBe(8);
    expect(proximoNumero("", [])).toBe(1);
    const itens = [{ tempId: "a", nome: "X" }, { tempId: "b", nome: "" }];
    const r = aplicarTipoATodos(itens, { tipo: "Depósito", configuracao_icone_id: "", nomeBase: "deposito", siglaBase: "dp", nomesExistentes: ["DEPOSITO 2"] });
    expect(r.map((i) => [i.nome, i.sigla, i.tipo, i.tipo_categoria])).toEqual([["DEPOSITO 3", "DP3", "Depósito", "DEPOSITO"], ["DEPOSITO 4", "DP4", "Depósito", "DEPOSITO"]]);
    // sem tipo e sem nome base: só a sigla muda; a sigla nunca passa de 10 letras
    const s = aplicarTipoATodos([{ tempId: "a", nome: "N", tipo: "Porteira" }], { siglaBase: "ABCDEFGHIJ" });
    expect(s[0]).toMatchObject({ nome: "N", tipo: "Porteira", sigla: "ABCDEFGHI1" });
  });

  it("conferirLote: o ponto incompleto aparece com o motivo (não é deixado de fora em silêncio); lote vazio não grava", () => {
    expect(conferirLote([]).ok).toBe(false);
    const c = conferirLote([{ tempId: "a", nome: "P", tipo: "Porteira", coordenadas: { lat: 1, lng: 1 } }, { tempId: "b", nome: "", tipo: "Porteira", coordenadas: { lat: 1, lng: 2 } }]);
    expect(c.ok).toBe(false);
    expect(c.pendencias).toEqual([{ tempId: "b", numero: 2, nome: "Ponto 2", motivo: "Preencha o nome e o tipo do ponto." }]);
  });

  it("montarGravacao: ícone pelo id antes da categoria; depósito com o local no mesmo POST; bebedouro ligado ao ponto", () => {
    const icones = [{ id: "i-cat", categoria: "Bebedouro", icone_url: "cat.png" }, { id: "i-id", categoria: "Outro", icone_url: "id.png" }];
    const g = montarGravacao({ ...BEBEDOURO_COMPLETO, configuracao_icone_id: "i-id" }, { empresaId: "emp-1", areas: [PASTO], iconesConfig: icones, coordenadas: { lat: 1, lng: 2 }, id: "uuid-1" });
    expect(g.ponto).toMatchObject({ id: "uuid-1", icone_url: "id.png", empresa_id: "emp-1", coordenadas: { lat: 1, lng: 2 } });
    expect(g.bebedouro("p-9")).toMatchObject({ ponto_referencia_id: "p-9", capacidade_litros: 500, pasto_id: "a1" });
    expect(g.suplementacao).toBeNull();
    const dep = montarGravacao({ nome: "dep", tipo: "Depósito", setor_id: "s1", capacidade_cocho_kg: "100", estoque_minimo_kg: "10" }, { empresaId: "emp-1", coordenadas: { lat: 1, lng: 2 } });
    expect(dep.suplementacao).toMatchObject({ categoria_ponto: "DEPOSITO", nome_ponto: "DEP", local_estoque: { nome: "DEP", descricao: "DEPÓSITO DE SUPLEMENTAÇÃO - DEP" } });
    expect(dep.ponto.id).toBeUndefined();
  });
});

describe("L2 — D405 gravação do lote", () => {
  const item = (n, extra = {}) => ({ tempId: `t${n}`, id_ponto: `00000000-0000-4000-8000-00000000000${n}`, nome: `P${n}`, tipo: "Porteira", coordenadas: { lat: n, lng: n }, ...extra });

  it("grava todos, na ordem, com o id do aparelho", async () => {
    const avanco = vi.fn();
    const r = await gravarPontosEmLote([item(1), item(2)], { empresaId: "emp-1" }, avanco);
    expect(r).toEqual({ salvos: ["t1", "t2"], falha: null });
    expect(svc.criarPonto.mock.calls.map((c) => c[0].id)).toEqual(["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"]);
    expect(avanco).toHaveBeenLastCalledWith(2, 2);
  });

  it("falha no meio: desfaz o ponto que falhou, devolve os anteriores e não tenta os seguintes", async () => {
    svc.criarBebedouro.mockRejectedValueOnce(new Error("Sem conexão."));
    const r = await gravarPontosEmLote([item(1), item(2, BEBEDOURO_COMPLETO), item(3)], { empresaId: "emp-1", areas: [PASTO] });
    expect(r.salvos).toEqual(["t1"]);
    expect(r.falha).toMatchObject({ tempId: "t2", desfeito: true, trocarId: true });
    expect(r.falha.mensagem).toBe('Sem conexão. O ponto "B" não foi cadastrado. O ponto anterior do lote foi salvo e saiu da lista.');
    expect(svc.desfazerCriacaoDePonto).toHaveBeenCalledWith({ pontoId: "00000000-0000-4000-8000-000000000002" });
    expect(svc.criarPonto).toHaveBeenCalledTimes(2);
  });

  it("o ponto que nem foi criado não é desfeito, e a próxima tentativa repete o MESMO id (não duplica)", async () => {
    svc.criarPonto.mockRejectedValueOnce(new Error("Recusado."));
    const r = await gravarPontosEmLote([item(1)], { empresaId: "emp-1" });
    expect(svc.desfazerCriacaoDePonto).not.toHaveBeenCalled();
    expect(r.falha).toMatchObject({ tempId: "t1", trocarId: false });
  });

  it("um ponto (o formulário) e o lote gravam igual: cocho com o depósito de origem da lista", async () => {
    await gravarPontoNovo({ nome: "c", tipo: "Cocho", setor_id: "s1", area_vinculada_ids: ["a1"], deposito_origem_id: "d1", capacidade_cocho_kg: "50", metragem_cocho_m: "5", cobertura_cocho: "Coberto" }, { empresaId: "emp-1", areas: [PASTO], depositos: [DEPOSITO], coordenadas: { lat: 1, lng: 1 } });
    expect(svc.criarPontoSuplementacao.mock.calls[0][0]).toMatchObject({ categoria_ponto: "COCHO", deposito_origem_id: "d1", deposito_origem_nome: "DEPÓSITO SEDE", area_vinculada_ids: ["a1"] });
    expect(svc.criarPontoSuplementacao.mock.calls[0][0]).not.toHaveProperty("local_estoque");
  });
});

// ── o mapa falso (MapLibre): 1 px = 0,0001°, o centro (-15, -47) no meio de 400 × 800 ──
const ESCALA = 0.0001;
const paraTela = (lat, lng) => ({ x: 200 + (lng + 47) / ESCALA, y: 400 - (lat + 15) / ESCALA });
const daTela = (x, y) => ({ lat: -15 - (y - 400) * ESCALA, lng: -47 + (x - 200) * ESCALA });
function evento(tipo, x, y) {
  const e = new MouseEvent(tipo, { bubbles: true, cancelable: true, clientX: x, clientY: y, button: 0 });
  Object.defineProperty(e, "pointerType", { value: "mouse" });
  return e;
}
function clicar(alvo, x, y) {
  act(() => {
    for (const t of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) alvo.dispatchEvent(evento(t, x, y));
  });
}
function mapLibreFalso() {
  const el = document.createElement("div");
  Object.defineProperty(el, "clientWidth", { value: 400 });
  Object.defineProperty(el, "clientHeight", { value: 800 });
  const tela = document.createElement("canvas");
  el.appendChild(tela);
  document.body.appendChild(el);
  const mapa = {
    getContainer: () => el,
    getZoom: () => 15,
    getCenter: () => ({ lat: -15, lng: -47 }),
    project: ([lng, lat]) => paraTela(lat, lng),
    unproject: ([x, y]) => daTela(x, y),
    on: () => {},
    off: () => {},
    jumpTo: vi.fn(),
    fitBounds: vi.fn(),
  };
  return { mapa, tela };
}
function montarEditor(mapa, props = {}) {
  const onDesenho = vi.fn();
  const onFechar = vi.fn();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <EditorNoMapa mapa={mapa} onFechar={onFechar} onDesenho={onDesenho} toqueNoDesenhoRef={{ current: null }} {...props} />
    </QueryClientProvider>
  );
  return { onDesenho, onFechar, ultimo: () => onDesenho.mock.calls.at(-1)?.[0] };
}
const assentar = () => act(async () => { await new Promise((r) => setTimeout(r, 20)); });

describe("L3 — D405 editor do Mapa Geral no computador", () => {
  it('"Pontos em lote" no "+": cada clique é um ponto; a lista fica à esquerda; tipo e nomes para todos; Salvar grava todos', async () => {
    const { mapa, tela } = mapLibreFalso();
    const { ultimo } = montarEditor(mapaDoEditorMapLibre(() => mapa), { comMouse: true, pontosDoMapa: [{ id: "x", nome: "BEBEDOURO 1" }] });
    await assentar();
    fireEvent.click(screen.getByTestId("editor-mais"));
    fireEvent.click(screen.getByRole("menuitem", { name: "Ponto" }));
    fireEvent.click(screen.getByText("Pontos em lote"));
    await assentar();
    expect(screen.getByText("Pontos em lote", { selector: ".mk-mhdr__title" })).toBeTruthy();
    const painel = screen.getByTestId("editor-lote");
    expect(painel.className).toContain("mk-editor-lote--lado");
    expect(screen.getByTestId("editor-no-mapa").className).toContain("mk-editor-mapa--lote-lado");
    expect(screen.queryByTestId("editor-mira")).toBeNull();
    clicar(tela, 100, 300);
    clicar(tela, 300, 500);
    clicar(tela, 300, 500); // o mesmo lugar duas vezes: um ponto só
    expect(ultimo()).toMatchObject({ tipo: "pontos", tocavel: false, medidas: false });
    expect(ultimo().pontos).toHaveLength(2);
    expect(screen.getAllByRole("listitem")).toHaveLength(2);
    // tipo e nome para todos (o próximo número livre depois de "BEBEDOURO 1")
    await waitFor(() => expect(screen.getByRole("option", { name: "Bebedouro" })).toBeTruthy());
    fireEvent.change(screen.getByLabelText("Tipo para todos"), { target: { value: "ic-beb" } });
    fireEvent.change(screen.getByTestId("lote-nome-base"), { target: { value: "bebedouro" } });
    fireEvent.click(screen.getByTestId("lote-aplicar"));
    expect(screen.getByTestId("lote-item-1").textContent).toContain("BEBEDOURO 2");
    expect(screen.getByTestId("lote-item-2").textContent).toContain("BEBEDOURO 3");
    // bebedouro sem pasto e capacidade: Salvar não grava e diz o que falta
    await act(async () => { fireEvent.click(screen.getByTestId("editor-salvar-lote")); });
    expect(svc.criarPonto).not.toHaveBeenCalled();
    expect(svc.toastErro.mock.calls.at(-1)[0]).toMatch(/^1\. BEBEDOURO 2: .*\(e mais 1 ponto\(s\) para completar\)$/);
    // completa cada ponto no formulário de sempre (o falso manda um bebedouro completo)
    for (const n of [1, 2]) {
      fireEvent.click(screen.getByTestId(`lote-item-${n}`).querySelector(".mk-editor-lote__abrir"));
      expect(ultimo().selecionado).toBe(n - 1);
      fireEvent.click(screen.getByTestId("lote-confirmar-ponto"));
    }
    await act(async () => { fireEvent.click(screen.getByTestId("editor-salvar-lote")); });
    await waitFor(() => expect(svc.criarPonto).toHaveBeenCalledTimes(2));
    expect(svc.criarBebedouro).toHaveBeenCalledTimes(2);
    expect(svc.criarPonto.mock.calls[0][0].coordenadas).toEqual(daTela(100, 300));
    expect(svc.toastOk).toHaveBeenCalledWith("2 pontos cadastrados.");
    // o lote saiu: o editor volta ao "+" (parado)
    await waitFor(() => expect(screen.queryByTestId("editor-lote")).toBeNull());
  });

  it("numa falha no meio, os pontos gravados saem da lista (salvar de novo não grava em dobro)", async () => {
    const { mapa, tela } = mapLibreFalso();
    const { onFechar } = montarEditor(mapaDoEditorMapLibre(() => mapa), { comMouse: true, pedido: { acao: "lote", tipo: "ponto" } });
    await assentar();
    clicar(tela, 100, 300);
    clicar(tela, 200, 300);
    // os dois ficam completos pelo formulário (o falso manda um bebedouro completo)
    for (const n of [1, 2]) {
      fireEvent.click(screen.getByTestId(`lote-item-${n}`).querySelector(".mk-editor-lote__abrir"));
      fireEvent.click(screen.getByTestId("lote-confirmar-ponto"));
    }
    svc.criarBebedouro.mockResolvedValueOnce({ id: "b1" }).mockRejectedValueOnce(new Error("Falhou."));
    await act(async () => { fireEvent.click(screen.getByTestId("lote-salvar")); });
    await waitFor(() => expect(screen.getAllByRole("listitem")).toHaveLength(1));
    expect(svc.toastErro.mock.calls.at(-1)[0]).toContain("O ponto anterior do lote foi salvo e saiu da lista.");
    const idDaFalha = svc.criarPonto.mock.calls[1][0].id;
    await act(async () => { fireEvent.click(screen.getByTestId("lote-salvar")); });
    await waitFor(() => expect(svc.criarPonto).toHaveBeenCalledTimes(3));
    // o ponto desfeito volta com outro id (o servidor não recria um id excluído)
    expect(svc.criarPonto.mock.calls[2][0].id).not.toBe(idDaFalha);
    // aberto pelo Cadastro do Mapa (`pedido` lote): com tudo gravado, fecha
    await waitFor(() => expect(onFechar).toHaveBeenCalled());
  });
});

describe("L3b — D405 lote salvando", () => {
  it("enquanto o lote grava, marcar ponto não faz nada (o ponto não se perderia em silêncio)", () => {
    const fonte = readFileSync("src/components/mapa/useLoteDePontos.js", "utf8");
    expect(fonte).toMatch(/const adicionar = useCallback\([\s\S]{0,200}if \(salvando\) return;/);
  });
});

describe("L4 — D405 editor no celular", () => {
  it("mira + Adicionar; a Lista abre por cima do mapa; os pontos ficam soltos no mapa", async () => {
    const { mapa } = mapLibreFalso();
    const { ultimo } = montarEditor(mapaDoEditorMapLibre(() => mapa), { comMouse: false, pedido: { acao: "lote", tipo: "ponto" } });
    await assentar();
    expect(screen.getByTestId("editor-mira")).toBeTruthy();
    expect(screen.queryByTestId("editor-lote")).toBeNull();
    fireEvent.click(screen.getByTestId("editor-adicionar"));
    expect(ultimo().pontos).toEqual([{ lat: -15, lng: -47 }]);
    fireEvent.click(screen.getByTestId("editor-adicionar")); // a mira no mesmo lugar: avisa e não repete
    expect(svc.toastOk).toHaveBeenCalledWith("Arraste o mapa até o próximo ponto.");
    expect(ultimo().pontos).toHaveLength(1);
    fireEvent.click(screen.getByTestId("editor-lista-lote"));
    const painel = screen.getByTestId("editor-lote");
    expect(painel.className).toContain("mk-editor-janela");
    expect(painel.className).not.toContain("mk-editor-lote--lado");
    expect(painel.parentElement).toBe(document.body);
    // ponto sem nome: Salvar não grava e diz o que falta
    await act(async () => { fireEvent.click(screen.getByTestId("lote-salvar-topo")); });
    expect(svc.criarPonto).not.toHaveBeenCalled();
    expect(svc.toastErro).toHaveBeenCalledWith("1. Ponto 1: Preencha o nome e o tipo do ponto.");
    fireEvent.click(screen.getByTestId("lote-voltar-mapa"));
    expect(screen.queryByTestId("editor-lote")).toBeNull();
  });

  it("o desenho do site sem o Google mostra os pontos do lote sem a linha que os ligaria", () => {
    const camera = { largura: 400, altura: 800, projetar: (lat, lng) => paraTela(lat, lng) };
    const mapa = { aoMudarCamera: (f) => { f(camera); return () => {}; } };
    const pontos = [{ lat: -15, lng: -47 }, { lat: -15.01, lng: -46.99 }];
    const { container, rerender } = render(<DesenhoNaTela mapa={mapa} desenho={{ tipo: "pontos", pontos }} />);
    expect(container.querySelector("polyline")).toBeNull();
    expect(container.querySelectorAll("[data-testid^='ponto-do-desenho-']")).toHaveLength(2);
    rerender(<DesenhoNaTela mapa={mapa} desenho={{ tipo: "linha", pontos }} />);
    expect(container.querySelector("polyline")).not.toBeNull();
  });
});

describe("L5 — D405 Cadastro do Mapa usa o mesmo lote", () => {
  const rota = { atual: "" };
  function Sonda() {
    const l = useLocation();
    rota.atual = `${l.pathname}${l.search}`;
    return null;
  }
  it('"Cadastrar em lote" abre o lote no Mapa Geral; a volta (`?aba=pontos`) cai na aba Pontos', async () => {
    const { default: MapaCadastro } = await import("@/pages/MapaCadastro.jsx");
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={["/mapacadastro?aba=pontos"]}><Sonda /><MapaCadastro /></MemoryRouter></QueryClientProvider>);
    });
    expect(svc.abaDaTela).toBe("colunas_cadastro_pontos_b1");
    expect(rota.atual).toBe("/mapacadastro");
    const lote = svc.acoes.find((a) => a.key === "cadastrar-em-lote");
    expect(lote.label).toBe("Cadastrar em lote");
    await act(async () => { lote.onSelect(); });
    expect(rota.atual).toBe(`/mapageral?${ENDERECO_DO_LOTE_DE_PONTOS}`);
  });

  it("o modal com o mapa do Google próprio saiu; o Mapa Geral abre o editor em lote pelo endereço e volta ao cadastro", () => {
    expect(existsSync("src/components/mapa/ModalCadastroLotePontos.jsx")).toBe(false);
    const cadastro = readFileSync("src/pages/MapaCadastro.jsx", "utf8");
    expect(cadastro).not.toMatch(/ModalCadastroLotePontos|loadGoogleMaps|google\.maps/);
    const geral = readFileSync("src/pages/MapaGeral.jsx", "utf8");
    // D-PROD-408: o lote é um dos pedidos do Cadastro do Mapa (`pedidoDoEditor`), com a permissão e a volta de cada um
    expect(geral).toContain("pedido={editorPedido}");
    expect(geral).toContain("lerPedido(parametrosDoEndereco)");
    expect(geral).toMatch(/if \(!podeNoEditor\[acao\]\) \{/);
    expect(geral).toContain("navegar(`${createPageUrl('MapaCadastro')}?${volta}`, { replace: true })");
    // o formulário de um ponto grava pelo mesmo serviço do lote
    const form = readFileSync("src/components/mapa/FormularioPonto.jsx", "utf8");
    expect(form).toContain("return gravarPontoNovo(");
    expect(form).toContain("const falta = conferirPonto(formData");
  });
});

describe("L6 — D405 computador × celular", () => {
  it("a classe do editor do Mapa Geral deixa o clique passar ao mapa", () => {
    const css = readFileSync("src/styles/editor-no-mapa.css", "utf8");
    expect(css).toMatch(/\.mk-editor-mapa \{[^}]*pointer-events: none;/);
  });

  it("no computador o editor fala em clique, o ✕ diz o que faz e as folhas viram menu; no celular segue o toque", async () => {
    const { mapa } = mapLibreFalso();
    montarEditor(mapaDoEditorMapLibre(() => mapa), { comMouse: true });
    await assentar();
    expect(screen.getByTestId("editor-no-mapa").className).toContain("mk-editor-mapa--computador");
    expect(screen.getByText("Clique num pasto, ponto ou linha para editar")).toBeTruthy();
    expect(screen.getByTestId("editor-voltar").textContent).toBe("Fechar editor");
    cleanup();
    montarEditor(mapaDoEditorMapLibre(() => mapa), { comMouse: false });
    await assentar();
    expect(screen.getByTestId("editor-no-mapa").className).not.toContain("mk-editor-mapa--computador");
    expect(screen.getByText("Toque num pasto, ponto ou linha para editar")).toBeTruthy();
    const css = readFileSync("src/styles/editor-no-mapa.css", "utf8");
    expect(css).toMatch(/\.mk-editor-mapa__voltar-rotulo \{ display: none; \}/);
    expect(css).toMatch(/\.mk-editor-mapa--computador \.mk-editor-mapa__folha \{[^}]*width: 280px;/);
    expect(css).toMatch(/\.mk-editor-mapa--computador \.mk-editor-mapa__blocos \{ grid-auto-flow: row;/);
    const { mensagemDoErroGps } = await import("@/components/mapa/useLocalizacaoNoMapa");
    expect(mensagemDoErroGps({ code: 1 }, "computador")).toBe("Permita a localização do MAK Gestão no navegador.");
    expect(mensagemDoErroGps({ code: 1 }, "celular")).toMatch(/configurações do celular/);
  });

  it("painel à esquerda só no computador; no celular a janela de tela inteira; a barra e a dica dão lugar ao painel", () => {
    const css = readFileSync("src/styles/editor-no-mapa.css", "utf8");
    expect(css).toMatch(/\.mk-editor-lote--lado \{[^}]*left: 16px;[^}]*width: 380px;/);
    expect(css).toMatch(/\.mk-editor-mapa--lote-lado \.mk-editor-mapa__dica \{ padding-left:/);
    expect(css).toMatch(/@media \(min-width: 900px\) \{\s*\.mk-editor-mapa--lote-lado \.mk-editor-mapa__rodape/);
  });
});
