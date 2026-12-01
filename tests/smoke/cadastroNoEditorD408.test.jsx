/**
 * D-PROD-408 — o "+ Novo" e o "Editar no mapa" do Cadastro do Mapa abrem o editor do Mapa Geral (o mesmo do app e do
 * site), pelo mesmo mecanismo do lote de pontos (D-PROD-405), agora geral: os pedidos no endereço (`pedidoDoEditor`).
 *  N1. Regra pura: endereço de cada pedido, leitura (tipo/id desconhecidos = inválido, sem quebrar), a ação de
 *      permissão de cada um e a volta à aba de origem.
 *  N2. Cadastro do Mapa: "+ Novo" de cada aba e "Editar no mapa" de um registro levam ao editor do Mapa Geral no tipo
 *      certo; as capturas pelo GPS continuam no desenho do cadastro (`MapaDesenho`).
 *  N3. Editor com o pedido: já desenhando o tipo pedido; já editando a forma (enquadrada) do pasto e da linha; o ponto
 *      na mira; salvar ou fechar fecha o editor (o Mapa Geral volta ao cadastro); um desenho que não dá para editar
 *      avisa e fecha.
 * A parte do Mapa Geral (atender o pedido, avisar e voltar, o voltar do aparelho) está em
 * cadastroNoEditorMapaGeralD408.test.jsx; a do Layout (quem abre cada pedido), em permissoesPontaAPonta (PERM-D408).
 */
import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, useLocation } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const svc = vi.hoisted(() => ({
  toastErro: vi.fn(),
  toastOk: vi.fn(),
  telas: /** @type {Record<string, any>} */ ({}),
  desenho: /** @type {any} */ (null),
}));

vi.mock("@/hooks/useEmpresaSelecionadaId", () => ({ useEmpresaSelecionadaId: () => "emp-1" }));
vi.mock("@/services/mapaService", () => ({
  listarSetoresAtivos: vi.fn(async () => []),
  listarAreasAtivas: vi.fn(async () => []),
  listarPontosAtivos: vi.fn(async () => []),
  listarLinhasAtivas: vi.fn(async () => []),
  listarPontosSuplementacaoDaEmpresa: vi.fn(async () => []),
  listarBebedourosAtivos: vi.fn(async () => []),
  listarTodosPontosSuplementacao: vi.fn(async () => []),
  atualizarArea: vi.fn(async (id, corpo) => ({ id, ...corpo })),
  atualizarLinha: vi.fn(async (id, corpo) => ({ id, ...corpo })),
  excluirArea: vi.fn(),
  excluirLinha: vi.fn(),
  excluirPontoComCascata: vi.fn(),
}));
vi.mock("sonner", () => {
  const toast = Object.assign((...a) => svc.toastOk(...a), { success: (...a) => svc.toastOk(...a), error: (...a) => svc.toastErro(...a) });
  return { toast };
});
vi.mock("@/components/common/ConfirmDialog", () => ({ default: () => null }));
/** Os formulários falsos: "gravar" grava como o de verdade (chama `onSave`). */
const formFalso = vi.hoisted(() => (nome) => ({
  default: (p) => (
    <div data-testid={`form-${nome}`} data-item={p.item?.id ?? ""}>
      <button type="button" onClick={() => p.onSave?.({ id: p.item?.id ?? "novo-1" })}>gravar {nome}</button>
    </div>
  ),
}));
vi.mock("@/components/mapa/FormularioArea", () => ({ FORMULARIO_AREA_ID: "f-area", ...formFalso("area") }));
vi.mock("@/components/mapa/FormularioLinha", () => ({ FORMULARIO_LINHA_ID: "f-linha", ...formFalso("linha") }));
vi.mock("@/components/mapa/FormularioPonto", () => ({ FORMULARIO_PONTO_ID: "f-ponto", ...formFalso("ponto") }));
vi.mock("@/components/mapa/cadastro/TelaCadastroMapa", () => ({
  default: (p) => {
    svc.telas[p.chaveColunas] = p;
    return <p>lista do cadastro</p>;
  },
}));
vi.mock("@/components/mapa/cadastro/AcoesEmLoteAreas", () => ({ default: () => null }));
vi.mock("@/components/mapa/importacaoAreas/ImportarAreasDialog", () => ({ default: () => null }));
vi.mock("@/components/mapa/SelecaoAreasMapa", () => ({ default: () => null }));
vi.mock("@/components/mapa/MapaDesenho", () => ({
  default: (p) => {
    svc.desenho = p;
    return <div data-testid="desenho-gps">{p.tipoDesenho}</div>;
  },
}));

import {
  ABA_DO_TIPO,
  ENDERECO_DO_LOTE_DE_PONTOS,
  enderecoDoPedido,
  lerPedido,
  permissaoDoPedido,
  voltaDoPedido,
} from "@/domain/mapa/pedidoDoEditor";
import EditorNoMapa from "@/components/mapa/EditorNoMapa.jsx";
import { mapaDoEditorMapLibre } from "@/components/mapa/editorNoMapaLibre.jsx";

beforeEach(() => {
  svc.toastErro.mockReset();
  svc.toastOk.mockReset();
  svc.telas = {};
  svc.desenho = null;
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
});

describe("N1 — D408 os pedidos do Cadastro do Mapa ao editor (regra pura)", () => {
  it("o endereço de cada pedido e a leitura dele", () => {
    expect(ENDERECO_DO_LOTE_DE_PONTOS).toBe("editor=pontos-lote");
    expect(enderecoDoPedido({ acao: "novo", tipo: "area" })).toBe("editor=novo&tipo=area");
    expect(enderecoDoPedido({ acao: "editar", tipo: "linha", id: "l 1" })).toBe("editor=editar&tipo=linha&id=l+1");
    expect(lerPedido("?editor=pontos-lote")).toMatchObject({ acao: "lote", tipo: "ponto", valido: true });
    expect(lerPedido("editor=novo&tipo=ponto")).toMatchObject({ acao: "novo", tipo: "ponto", id: null, valido: true });
    expect(lerPedido(new URLSearchParams("editor=editar&tipo=linha&id=l+1"))).toMatchObject({ acao: "editar", tipo: "linha", id: "l 1", valido: true });
  });

  it("sem pedido, ou com um valor desconhecido, não há pedido; tipo ou id que não servem = pedido inválido", () => {
    expect(lerPedido("")).toBeNull();
    expect(lerPedido(null)).toBeNull();
    expect(lerPedido("editor=toString&tipo=area")).toBeNull();
    expect(lerPedido("editor=qualquer")).toBeNull();
    expect(lerPedido("editor=novo")).toMatchObject({ acao: "novo", tipo: null, valido: false });
    expect(lerPedido("editor=novo&tipo=curral")).toMatchObject({ tipo: null, valido: false });
    expect(lerPedido("editor=novo&tipo=hasOwnProperty")).toMatchObject({ tipo: null, valido: false });
    expect(lerPedido("editor=editar&tipo=area")).toMatchObject({ acao: "editar", tipo: "area", id: null, valido: false });
    expect(lerPedido("editor=editar&tipo=area&id=%20")).toMatchObject({ valido: false });
    // cada pedido tem a sua marca (o Mapa Geral atende uma vez por pedido)
    expect(lerPedido("editor=editar&tipo=area&id=a1").chave).not.toBe(lerPedido("editor=editar&tipo=area&id=a2").chave);
  });

  it("a ação de permissão de cada pedido e a volta à aba de origem", () => {
    expect(permissaoDoPedido(lerPedido(ENDERECO_DO_LOTE_DE_PONTOS))).toBe("novo");
    expect(permissaoDoPedido(lerPedido("editor=novo&tipo=area"))).toBe("novo");
    expect(permissaoDoPedido(lerPedido("editor=editar&tipo=area&id=a1"))).toBe("editar");
    expect(permissaoDoPedido(lerPedido("editor=editar&tipo=curral"))).toBe("editar");
    expect(ABA_DO_TIPO).toEqual({ area: "areas", ponto: "pontos", linha: "linhas" });
    expect(voltaDoPedido(lerPedido(ENDERECO_DO_LOTE_DE_PONTOS))).toBe("aba=pontos");
    expect(voltaDoPedido(lerPedido("editor=novo&tipo=linha"))).toBe("aba=linhas");
    expect(voltaDoPedido(lerPedido("editor=editar&tipo=area&id=a1"))).toBe("aba=areas");
    expect(voltaDoPedido(lerPedido("editor=novo&tipo=curral"))).toBe("aba=areas");
    expect(voltaDoPedido(null)).toBe("aba=areas");
  });
});

describe("N2 — D408 Cadastro do Mapa: + Novo e Editar no mapa vão ao editor do Mapa Geral", () => {
  const rota = { atual: "" };
  function Sonda() {
    const l = useLocation();
    rota.atual = `${l.pathname}${l.search}`;
    return null;
  }
  const montar = async (endereco) => {
    const { default: MapaCadastro } = await import("@/pages/MapaCadastro.jsx");
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      render(<QueryClientProvider client={qc}><MemoryRouter initialEntries={[endereco]}><Sonda /><MapaCadastro /></MemoryRouter></QueryClientProvider>);
    });
  };
  const CHAVE = { area: "colunas_cadastro_areas_b1", ponto: "colunas_cadastro_pontos_b1", linha: "colunas_cadastro_linhas_b1" };

  it.each(["area", "ponto", "linha"])('"+ Novo" da aba de %s abre o editor do Mapa Geral já desenhando o tipo', async (tipo) => {
    await montar(`/mapacadastro?aba=${ABA_DO_TIPO[tipo]}`);
    const tela = svc.telas[CHAVE[tipo]];
    expect(tela, "a aba certa aberta").toBeTruthy();
    await act(async () => { tela.onNovo(); });
    expect(rota.atual).toBe(`/mapageral?editor=novo&tipo=${tipo}`);
    expect(screen.queryByTestId("desenho-gps"), "o desenho antigo não abre").toBeNull();
  });

  it.each([
    ["area", "a1", "Editar no mapa"],
    ["ponto", "p1", "Editar posição no mapa"],
    ["linha", "l1", "Editar traçado no mapa"],
  ])('"Editar no mapa" de um registro (%s) abre o editor do Mapa Geral na edição dele', async (tipo, id, rotulo) => {
    await montar(`/mapacadastro?aba=${ABA_DO_TIPO[tipo]}`);
    const acao = svc.telas[CHAVE[tipo]].acoes({ selecionados: [], registro: { id, nome: "X" } }).find((a) => a.key === "editar-no-mapa");
    expect(acao.label).toBe(rotulo);
    await act(async () => { acao.onSelect(); });
    expect(rota.atual).toBe(`/mapageral?editor=editar&tipo=${tipo}&id=${id}`);
  });

  it.each(["area", "ponto", "linha"])("a captura pelo GPS (%s) continua no desenho do cadastro", async (tipo) => {
    await montar(`/mapacadastro?aba=${ABA_DO_TIPO[tipo]}`);
    const gps = svc.telas[CHAVE[tipo]].acoes({ selecionados: [], registro: null }).find((a) => a.key === "gps");
    await act(async () => { gps.onSelect(); });
    expect(screen.getByTestId("desenho-gps").textContent).toBe(tipo);
    expect(svc.desenho).toMatchObject({ tipoDesenho: tipo, usarGPS: true });
    expect(rota.atual).toBe("/mapacadastro");
    await act(async () => { svc.desenho.onCancelar(); });
    expect(screen.getByText("lista do cadastro")).toBeTruthy();
  });

  it("a volta do editor (`?aba=…`) cai na aba de origem e limpa o endereço", async () => {
    await montar("/mapacadastro?aba=linhas");
    expect(svc.telas[CHAVE.linha]).toBeTruthy();
    expect(svc.telas[CHAVE.area]).toBeUndefined();
    expect(rota.atual).toBe("/mapacadastro");
  });
});

// ── o mapa falso (MapLibre): 1 px = 0,0001°, o centro (-15, -47) no meio de 400 × 800 ──
const ESCALA = 0.0001;
const paraTela = (lat, lng) => ({ x: 200 + (lng + 47) / ESCALA, y: 400 - (lat + 15) / ESCALA });
const daTela = (x, y) => ({ lat: -15 - (y - 400) * ESCALA, lng: -47 + (x - 200) * ESCALA });
function mapLibreFalso() {
  const el = document.createElement("div");
  Object.defineProperty(el, "clientWidth", { value: 400 });
  Object.defineProperty(el, "clientHeight", { value: 800 });
  el.appendChild(document.createElement("canvas"));
  document.body.appendChild(el);
  return {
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
}
/** Um pasto longe do meio da tela (não cabe nela): editar a forma enquadra o desenho. */
const PASTO = { id: "a1", nome: "PASTO 1", cor: "#0a0", coordenadas: { coords: [[-15.2, -47.2], [-15.2, -47.19], [-15.21, -47.19], [-15.21, -47.2]] } };
const LINHA = { id: "l1", nome: "CERCA", coordenadas: { coords: [[-15.2, -47.2], [-15.21, -47.19]] } };
const PONTO = { id: "p1", nome: "PORTEIRA", coordenadas: { lat: -15.3, lng: -47.3 } };

function montarEditor(pedido, extra = {}) {
  const mapa = mapLibreFalso();
  const onFechar = vi.fn();
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <EditorNoMapa mapa={mapaDoEditorMapLibre(() => mapa)} onFechar={onFechar} onDesenho={vi.fn()} toqueNoDesenhoRef={{ current: null }}
        comMouse={false} pedido={pedido} areas={[PASTO]} linhas={[LINHA]} pontosDoMapa={[PONTO]} {...extra} />
    </QueryClientProvider>
  );
  return { mapa, onFechar };
}
const titulo = () => document.querySelector(".mk-editor-mapa__cab .mk-mhdr__title")?.textContent;

describe("N3 — D408 o editor aberto por um pedido do cadastro", () => {
  it.each([
    ["area", "Adicionar área"],
    ["linha", "Adicionar linha"],
  ])("novo %s: abre já desenhando (mira, Adicionar, Salvar); o ✕ sem pontos fecha o editor", (tipo, texto) => {
    const { onFechar } = montarEditor({ acao: "novo", tipo });
    expect(titulo()).toBe(texto);
    expect(screen.getByTestId("editor-mira")).toBeTruthy();
    expect(screen.getByTestId("editor-adicionar")).toBeTruthy();
    expect(screen.getByTestId("editor-salvar").hasAttribute("disabled")).toBe(true);
    expect(screen.queryByTestId("editor-mais"), "sem o editor parado (o + do Mapa Geral)").toBeNull();
    fireEvent.click(screen.getByTestId("editor-voltar"));
    expect(onFechar).toHaveBeenCalledTimes(1);
  });

  it("novo ponto: Fixar ponto abre os dados; gravar fecha o editor (o Mapa Geral volta ao cadastro)", () => {
    const { onFechar } = montarEditor({ acao: "novo", tipo: "ponto" });
    expect(titulo()).toBe("Adicionar ponto");
    fireEvent.click(screen.getByTestId("editor-fixar"));
    expect(screen.getByTestId("form-ponto").dataset.item).toBe("");
    expect(onFechar).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("gravar ponto"));
    expect(onFechar).toHaveBeenCalledTimes(1);
  });

  it("novo pasto: o Adicionar marca pela mira (o repetido no mesmo lugar avisa); o editor segue aberto", () => {
    const { onFechar } = montarEditor({ acao: "novo", tipo: "area" });
    // três pontos pela mira (o mapa falso não anda: a mira é a mesma; o Adicionar repetido avisa e não repete)
    fireEvent.click(screen.getByTestId("editor-adicionar"));
    expect(svc.toastOk).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("editor-adicionar"));
    expect(svc.toastOk).toHaveBeenCalledWith("Arraste o mapa até o próximo ponto.");
    expect(onFechar).not.toHaveBeenCalled();
  });

  it("editar pasto: abre na forma, com o desenho enquadrado; Salvar sem mudança fecha sem gravar", async () => {
    const { mapa, onFechar } = montarEditor({ acao: "editar", tipo: "area", item: PASTO });
    expect(titulo()).toBe("Editar forma");
    expect(mapa.fitBounds).toHaveBeenCalledTimes(1);
    expect(mapa.fitBounds.mock.calls[0][0]).toEqual([[-47.2, -15.21], [-47.19, -15.2]]);
    const { atualizarArea } = await import("@/services/mapaService");
    await act(async () => { fireEvent.click(screen.getByTestId("editor-concluir")); });
    expect(atualizarArea).not.toHaveBeenCalled();
    expect(onFechar).toHaveBeenCalledTimes(1);
  });

  it("editar linha: abre no traçado, enquadrado; o ✕ sem mudança fecha", () => {
    const { mapa, onFechar } = montarEditor({ acao: "editar", tipo: "linha", item: LINHA });
    expect(titulo()).toBe("Editar traçado");
    expect(mapa.fitBounds).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId("editor-voltar"));
    expect(onFechar).toHaveBeenCalledTimes(1);
  });

  it("editar ponto: a mira em cima dele (de perto); Fixar abre os dados dele; gravar fecha", () => {
    const { mapa, onFechar } = montarEditor({ acao: "editar", tipo: "ponto", item: PONTO });
    expect(titulo()).toBe("Mover ponto");
    expect(mapa.jumpTo).toHaveBeenCalledWith({ center: [-47.3, -15.3], zoom: 18 });
    fireEvent.click(screen.getByTestId("editor-fixar"));
    expect(screen.getByTestId("form-ponto").dataset.item).toBe("p1");
    fireEvent.click(screen.getByText("gravar ponto"));
    expect(onFechar).toHaveBeenCalledTimes(1);
  });

  it("um pasto sem desenho para editar avisa e fecha (não fica um editor parado sem saída)", () => {
    const { onFechar } = montarEditor({ acao: "editar", tipo: "area", item: { id: "a9", nome: "SEM DESENHO", coordenadas: { coords: [] } } });
    expect(svc.toastErro).toHaveBeenCalledWith("Não há um desenho para editar aqui.");
    expect(onFechar).toHaveBeenCalledTimes(1);
  });

  it("sem a permissão da ação, o pedido não começa nada (o Mapa Geral já barra antes)", () => {
    montarEditor({ acao: "novo", tipo: "area" }, { pode: { novo: false, editar: true, excluir: false } });
    expect(titulo()).toBe("Editor do mapa");
    cleanup();
    const { mapa } = montarEditor({ acao: "editar", tipo: "area", item: PASTO }, { pode: { novo: true, editar: false, excluir: false } });
    expect(titulo()).toBe("Editor do mapa");
    expect(mapa.fitBounds).not.toHaveBeenCalled();
  });
});
