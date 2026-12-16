/**
 * D-PROD-485 — no iPhone, a lista de opções é a do sistema: a página descreve, o aparelho desenha e a escolha volta
 * para o mesmo código do seletor.
 *   L1: a página pergunta ao app instalado se ele traz a lista; um app de antes dela (ou o site) fica na folha da página.
 *   L2: o seletor aberto manda o pedido inteiro; a escolha chama `aoEscolher` e fecha.
 *   L3: cancelar só fecha; limpar chama `aoLimpar`; a ação extra chama `aoAcao` com o texto pesquisado.
 *   L4: o sistema recusou → a folha da página abre no lugar; fechada, a próxima abertura tenta de novo.
 *   L5: marcar vários avisa a cada toque; lista do servidor: pesquisa, página seguinte e só o que mudou.
 *   L6: o seletor saiu da tela com a folha aberta → a folha do sistema fecha.
 *   L7: `B1Select` no celular abre a lista do sistema e não desenha a folha da página; sem a lista, a folha da página.
 *   L8: `B1MultiSelecao` no celular marca pelo sistema, na ordem das opções.
 *   L9: o código nativo, o projeto, a regra de paridade e os menus de ações.
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({
  plataforma: "ios",
  /** @type {Record<string, any>} */
  plugin: {},
  /** @type {Record<string, (e: any) => void>} */
  ouvintes: {},
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: { getPlatform: () => estado.plataforma, isPluginAvailable: () => true },
  registerPlugin: () => estado.plugin,
}));

import { conferirRecursosNativos, listaDoSistemaDisponivel } from "@/lib/nativo/abasNativasIos";
import { descreverLista, textoDoNo, useListaDoSistema } from "@/lib/nativo/listaDoSistema";
import B1Select from "@/components/cadastro/base1/B1Select";
import B1MultiSelecao from "@/components/cadastro/base1/B1MultiSelecao";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(RAIZ, f), "utf8");

/** Como a folha do sistema termina: cada teste resolve (ou recusa) quando quer. */
let fim = /** @type {{ resolver: (r: any) => void, recusar: (e: any) => void }} */ ({ resolver() {}, recusar() {} });
let midiaOriginal = /** @type {any} */ (null);

const OPCOES = [
  { id: "a", rotulo: "Angus" },
  { id: "b", rotulo: "Brangus", detalhe: "Cruzado" },
  { id: "c", rotulo: "Canchim", desativada: true },
];

/** Liga o gancho com um pedido que os testes trocam. */
function ligar(/** @type {Record<string, any>} */ inicio) {
  const chamadas = {
    aoEscolher: vi.fn(),
    aoMarcar: vi.fn(),
    aoLimpar: vi.fn(),
    aoAcao: vi.fn(),
    aoPesquisar: vi.fn(),
    aoPedirMais: vi.fn(),
    aoFechar: vi.fn(),
  };
  const gancho = renderHook((/** @type {Record<string, any>} */ p) => useListaDoSistema(/** @type {any} */ ({ ...chamadas, ...p })), {
    initialProps: { aberta: true, titulo: "Raça", opcoes: OPCOES, ...inicio },
  });
  return { ...gancho, chamadas };
}

async function comLista() {
  estado.plugin.recursos = vi.fn(async () => ({ lista: 1 }));
  await conferirRecursosNativos();
}

beforeEach(async () => {
  estado.plataforma = "ios";
  estado.ouvintes = {};
  estado.plugin.abrirLista = vi.fn(
    () =>
      new Promise((resolver, recusar) => {
        fim = { resolver, recusar };
      }),
  );
  estado.plugin.atualizarLista = vi.fn(async () => ({}));
  estado.plugin.fecharLista = vi.fn(async () => ({}));
  estado.plugin.addListener = vi.fn(async (nome, fn) => {
    estado.ouvintes[nome] = fn;
    return { remove: vi.fn() };
  });
  midiaOriginal = window.matchMedia;
  // Celular: toda consulta de largura máxima casa.
  window.matchMedia = /** @type {any} */ (
    (/** @type {string} */ q) => ({ matches: /max-width/.test(q), media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
  );
  await comLista();
});

afterEach(async () => {
  cleanup();
  window.matchMedia = midiaOriginal;
  document.body.innerHTML = "";
  // Volta ao app sem a lista: cada teste liga o que precisa.
  estado.plugin.recursos = vi.fn(async () => {
    throw new Error("não implementado");
  });
  await conferirRecursosNativos();
  vi.restoreAllMocks();
});

describe("D-PROD-485 — o app instalado traz a lista do sistema?", () => {
  it("L1: com a resposta do app a lista vale; app de antes dela, site e Android ficam na folha da página", async () => {
    expect(listaDoSistemaDisponivel()).toBe(true);

    estado.plugin.recursos = vi.fn(async () => {
      throw new Error('"NavegacaoNativa.recursos()" is not implemented on ios');
    });
    expect(await conferirRecursosNativos()).toBe(false);
    expect(listaDoSistemaDisponivel()).toBe(false);

    estado.plugin.recursos = vi.fn(async () => ({ lista: 1 }));
    estado.plataforma = "android";
    expect(await conferirRecursosNativos()).toBe(false);
    expect(estado.plugin.recursos).not.toHaveBeenCalled();
    expect(listaDoSistemaDisponivel()).toBe(false);

    estado.plataforma = "web";
    expect(await conferirRecursosNativos()).toBe(false);
    expect(estado.plugin.recursos).not.toHaveBeenCalled();
  });

  it("L1b: sem a lista, o gancho não chama o sistema e devolve falso (a folha da página abre)", async () => {
    estado.plugin.recursos = vi.fn(async () => ({}));
    await conferirRecursosNativos();
    const { result } = ligar({});
    expect(result.current).toBe(false);
    expect(estado.plugin.abrirLista).not.toHaveBeenCalled();
  });
});

describe("D-PROD-485 — o seletor e a folha do sistema", () => {
  it("L2: aberto, manda o pedido inteiro; a escolha volta para o seletor e fecha", async () => {
    const { result, chamadas } = ligar({ marcados: ["b"], maiusculas: true });
    expect(result.current).toBe(true);
    expect(estado.plugin.abrirLista).toHaveBeenCalledTimes(1);
    expect(estado.plugin.abrirLista.mock.calls[0][0]).toMatchObject({
      titulo: "Raça",
      opcoes: [
        { id: "a", rotulo: "Angus" },
        { id: "b", rotulo: "Brangus", detalhe: "Cruzado" },
        { id: "c", rotulo: "Canchim", desativada: true },
      ],
      marcados: ["b"],
      multipla: false,
      pesquisa: false,
      remota: false,
      maiusculas: true,
    });

    await act(async () => {
      fim.resolver({ ids: ["a"] });
    });
    expect(chamadas.aoEscolher).toHaveBeenCalledWith("a");
    expect(chamadas.aoFechar).toHaveBeenCalledTimes(1);
    expect(chamadas.aoLimpar).not.toHaveBeenCalled();
  });

  it("L2b: fechado não chama nada", () => {
    const { result } = ligar({ aberta: false });
    expect(result.current).toBe(false);
    expect(estado.plugin.abrirLista).not.toHaveBeenCalled();
  });

  it("L3: cancelar só fecha; limpar e a ação extra chamam o que o seletor deu", async () => {
    const um = ligar({});
    await act(async () => {
      fim.resolver({ cancelou: true });
    });
    expect(um.chamadas.aoEscolher).not.toHaveBeenCalled();
    expect(um.chamadas.aoFechar).toHaveBeenCalledTimes(1);
    um.unmount();

    const dois = ligar({ limpar: "Limpar" });
    expect(estado.plugin.abrirLista.mock.calls.at(-1)[0].limpar).toBe("Limpar");
    await act(async () => {
      fim.resolver({ limpou: true });
    });
    expect(dois.chamadas.aoLimpar).toHaveBeenCalledTimes(1);
    expect(dois.chamadas.aoEscolher).not.toHaveBeenCalled();
    expect(dois.chamadas.aoFechar).toHaveBeenCalledTimes(1);
    dois.unmount();

    const tres = ligar({ acao: "Novo" });
    await act(async () => {
      fim.resolver({ acao: true, termo: "nelore" });
    });
    expect(tres.chamadas.aoAcao).toHaveBeenCalledWith("nelore");
    expect(tres.chamadas.aoFechar).toHaveBeenCalledTimes(1);
  });

  it("L4: o sistema recusou → a folha da página abre no lugar; fechada, a próxima abertura tenta de novo", async () => {
    const { result, rerender, chamadas } = ligar({});
    expect(result.current).toBe(true);
    await act(async () => {
      fim.recusar(new Error("Já há uma janela do sistema aberta."));
    });
    expect(result.current).toBe(false);
    expect(chamadas.aoFechar).not.toHaveBeenCalled();

    rerender({ aberta: false, titulo: "Raça", opcoes: OPCOES });
    await waitFor(() => expect(result.current).toBe(false));
    rerender({ aberta: true, titulo: "Raça", opcoes: OPCOES });
    await waitFor(() => expect(result.current).toBe(true));
    expect(estado.plugin.abrirLista).toHaveBeenCalledTimes(2);
  });

  it("L5: marcar vários avisa a cada toque e não devolve ao sistema o que ele mesmo marcou", async () => {
    const { rerender, chamadas } = ligar({ multipla: true, marcados: ["a"] });
    await waitFor(() => expect(estado.ouvintes.listaMarcou).toBeTypeOf("function"));
    expect(estado.plugin.abrirLista.mock.calls[0][0]).toMatchObject({ multipla: true, marcados: ["a"] });

    await act(async () => {
      estado.ouvintes.listaMarcou({ ids: ["a", "b"] });
    });
    expect(chamadas.aoMarcar).toHaveBeenCalledWith(["a", "b"]);
    // O seletor gravou o que o sistema marcou: nada volta para o sistema.
    rerender({ aberta: true, titulo: "Raça", opcoes: OPCOES, multipla: true, marcados: ["a", "b"] });
    expect(estado.plugin.atualizarLista).not.toHaveBeenCalled();
    // O seletor mudou por conta própria (outra regra da tela): aí o sistema recebe.
    rerender({ aberta: true, titulo: "Raça", opcoes: OPCOES, multipla: true, marcados: ["b"] });
    await waitFor(() => expect(estado.plugin.atualizarLista).toHaveBeenCalledWith({ marcados: ["b"], sessao: estado.plugin.abrirLista.mock.calls.at(-1)[0].sessao }));

    // O OK fecha, sem escolher de novo.
    await act(async () => {
      fim.resolver({ ids: ["b"], fechou: true });
    });
    expect(chamadas.aoEscolher).not.toHaveBeenCalled();
    expect(chamadas.aoFechar).toHaveBeenCalledTimes(1);
  });

  it("L5b: lista do servidor — a pesquisa e a página seguinte vão para o seletor; só o que mudou volta", async () => {
    const base = { aberta: true, titulo: "Fornecedor", remota: true };
    const { rerender, chamadas } = ligar({ ...base, opcoes: [], carregando: true });
    await waitFor(() => expect(estado.ouvintes.listaPesquisou).toBeTypeOf("function"));
    expect(estado.plugin.abrirLista.mock.calls[0][0]).toMatchObject({ remota: true, carregando: true, temMais: false, opcoes: [] });

    rerender({ ...base, opcoes: OPCOES.slice(0, 2), carregando: false, temMais: true });
    await waitFor(() => expect(estado.plugin.atualizarLista).toHaveBeenCalledTimes(1));
    expect(estado.plugin.atualizarLista.mock.calls[0][0]).toMatchObject({
      opcoes: [
        { id: "a", rotulo: "Angus" },
        { id: "b", rotulo: "Brangus", detalhe: "Cruzado" },
      ],
      carregando: false,
      temMais: true,
    });
    expect(estado.plugin.atualizarLista.mock.calls[0][0]).not.toHaveProperty("marcados");

    await act(async () => {
      estado.ouvintes.listaPesquisou({ texto: "bra" });
      estado.ouvintes.listaPediuMais({});
    });
    expect(chamadas.aoPesquisar).toHaveBeenCalledWith("bra");
    expect(chamadas.aoPedirMais).toHaveBeenCalledTimes(1);

    // Nada mudou: nada é mandado de novo.
    rerender({ ...base, opcoes: OPCOES.slice(0, 2), carregando: false, temMais: true });
    expect(estado.plugin.atualizarLista).toHaveBeenCalledTimes(1);
    // Só o estado mudou (buscando a página seguinte): as opções não vão de novo.
    rerender({ ...base, opcoes: OPCOES.slice(0, 2), carregando: true, temMais: true });
    await waitFor(() => expect(estado.plugin.atualizarLista).toHaveBeenCalledTimes(2));
    expect(estado.plugin.atualizarLista.mock.calls[1][0]).toMatchObject({ carregando: true, temMais: true });
    expect(estado.plugin.atualizarLista.mock.calls[1][0]).not.toHaveProperty("opcoes");
  });

  it("L6: o seletor saiu da tela com a folha aberta → a folha do sistema fecha e a resposta atrasada é ignorada", async () => {
    const { unmount, chamadas } = ligar({});
    unmount();
    expect(estado.plugin.fecharLista).toHaveBeenCalledTimes(1);
    await act(async () => {
      fim.resolver({ ids: ["a"] });
    });
    expect(chamadas.aoEscolher).not.toHaveBeenCalled();
    expect(chamadas.aoFechar).not.toHaveBeenCalled();
  });

  it("o pedido leva só texto: ids e rótulos viram texto, campos vazios não vão", () => {
    const pedido = descreverLista(
      /** @type {any} */ ({
        aberta: true,
        titulo: "Setor",
        opcoes: [{ id: 7, rotulo: "Curral", detalhe: "", grupo: "Sede", busca: "c-07" }],
        marcados: [7],
        aoFechar() {},
      }),
    );
    expect(pedido.opcoes).toEqual([{ id: "7", rotulo: "Curral", grupo: "Sede", busca: "c-07" }]);
    expect(pedido.marcados).toEqual(["7"]);
    expect(pedido).not.toHaveProperty("limpar");
    expect(pedido).not.toHaveProperty("acao");
    expect(textoDoNo(["Lote ", React.createElement("b", null, "12"), null, 3])).toBe("Lote 123");
  });
});

describe("D-PROD-485 — os seletores do celular", () => {
  const dezOpcoes = Array.from({ length: 10 }, (_, i) => (
    <option key={i} value={`v${i}`}>
      {`Opção ${i}`}
    </option>
  ));

  it("L7: B1Select com lista longa abre a lista do sistema, sem a folha da página, e grava a escolha", async () => {
    const aoMudar = vi.fn();
    render(
      <div className="mg-field">
        <label>Categoria *</label>
        <B1Select value="v3" onChange={aoMudar} aria-label="Categoria" semOpcaoVazia>
          <option value="">— Escolha —</option>
          {dezOpcoes}
        </B1Select>
      </div>,
    );
    fireEvent.click(screen.getByRole("combobox"));
    await waitFor(() => expect(estado.plugin.abrirLista).toHaveBeenCalledTimes(1));
    const pedido = estado.plugin.abrirLista.mock.calls[0][0];
    expect(pedido).toMatchObject({ titulo: "Categoria", marcados: ["v3"], pesquisa: true, multipla: false });
    expect(pedido.opcoes).toHaveLength(10);
    expect(pedido.opcoes[0]).toEqual({ id: "v0", rotulo: "Opção 0" });
    // A folha da página não é desenhada: quem desenha é o aparelho.
    expect(document.querySelector('[role="listbox"]')).toBeNull();

    await act(async () => {
      fim.resolver({ ids: ["v7"] });
    });
    expect(aoMudar).toHaveBeenCalledTimes(1);
    expect(aoMudar.mock.calls[0][0].target.value).toBe("v7");
    expect(screen.getByRole("combobox").getAttribute("aria-expanded")).toBe("false");
  });

  it("L7b: sem a lista do sistema (site, Android, app antigo), a folha da página abre como sempre", async () => {
    estado.plugin.recursos = vi.fn(async () => {
      throw new Error("não implementado");
    });
    await conferirRecursosNativos();
    render(
      <B1Select value="" onChange={() => {}} aria-label="Categoria">
        {dezOpcoes}
      </B1Select>,
    );
    fireEvent.click(screen.getByRole("combobox"));
    // D-PROD-593: primeiro o menu da página colado no campo; "Pesquisar" troca o menu pela folha da página.
    expect(await screen.findByRole("menu", { name: "Categoria" })).toBeTruthy();
    expect(screen.getAllByRole("menuitemradio")).toHaveLength(10);
    fireEvent.click(screen.getByRole("button", { name: "Pesquisar" }));
    expect(estado.plugin.abrirLista).not.toHaveBeenCalled();
    expect(await screen.findByRole("listbox")).toBeTruthy();
    expect(document.querySelector(".mk-sheet")).toBeTruthy();
    expect(screen.getAllByRole("option")).toHaveLength(10);
  });

  it("L8: B1MultiSelecao marca pelo sistema e grava na ordem das opções", async () => {
    const aoMudar = vi.fn();
    render(<B1MultiSelecao rotulo="Dias" opcoes={["SEG", "TER", "QUA"]} valor={["QUA"]} onChange={aoMudar} />);
    fireEvent.click(screen.getByRole("combobox"));
    await waitFor(() => expect(estado.plugin.abrirLista).toHaveBeenCalledTimes(1));
    expect(estado.plugin.abrirLista.mock.calls[0][0]).toMatchObject({
      titulo: "Dias",
      multipla: true,
      marcados: ["QUA"],
      opcoes: [
        { id: "SEG", rotulo: "SEG" },
        { id: "TER", rotulo: "TER" },
        { id: "QUA", rotulo: "QUA" },
      ],
    });
    expect(document.querySelector(".mk-map-multi-popup")).toBeNull();

    await waitFor(() => expect(estado.ouvintes.listaMarcou).toBeTypeOf("function"));
    await act(async () => {
      estado.ouvintes.listaMarcou({ ids: ["QUA", "SEG"] });
    });
    expect(aoMudar).toHaveBeenCalledWith(["SEG", "QUA"]);
  });
});

describe("D-PROD-485 — o código nativo e a paridade", () => {
  it("L9: o plugin traz os métodos, o arquivo está no projeto e só um arquivo pergunta pela plataforma", () => {
    const plugin = ler("ios/App/App/NavegacaoNativa.swift");
    for (const metodo of ["recursos", "abrirLista", "atualizarLista", "fecharLista"]) {
      expect(plugin).toContain(`CAPPluginMethod(name: "${metodo}", returnType: CAPPluginReturnPromise)`);
      expect(plugin).toContain(`@objc func ${metodo}(_ call: CAPPluginCall)`);
    }
    const lista = ler("ios/App/App/ListaNativa.swift");
    for (const evento of ["listaMarcou", "listaPesquisou", "listaPediuMais"]) expect(lista).toContain(`"${evento}"`);
    expect(lista).toContain("UISearchController");
    expect(lista).toContain("sheetPresentationController");
    const projeto = ler("ios/App/App.xcodeproj/project.pbxproj");
    expect(projeto.split("\n").filter((linha) => linha.includes("ListaNativa.swift"))).toHaveLength(4);

    // Quem pergunta pela plataforma é só o arquivo já liberado (R14).
    const gancho = ler("src/lib/nativo/listaDoSistema.js");
    expect(gancho).not.toMatch(/@capacitor\/core|getPlatform|isNativePlatform|ehIos\(/);
    const liberados = JSON.parse(ler("config/paridade-app-site.json")).permitidos.map((/** @type {any} */ p) => p.arquivo);
    expect(liberados).toContain("src/lib/nativo/abasNativasIos.js");
    expect(liberados).not.toContain("src/lib/nativo/listaDoSistema.js");

    // Os seletores do celular ligados. D-PROD-593: os de escolha única abrem pela peça única de escolha
    // (`B1Escolha`), que é quem liga a lista do sistema; os de regra própria ligam direto.
    expect(ler("src/components/cadastro/base1/B1Escolha.jsx")).toContain("useListaDoSistema(");
    for (const arquivo of [
      "src/components/cadastro/base1/B1Select.jsx",
      "src/components/cadastro/base1/MgSelect.jsx",
      "src/components/financeiro/AutocompleteGenerico.jsx",
    ]) {
      expect(ler(arquivo), arquivo).toMatch(/<B1Escolha\b/);
    }
    for (const arquivo of ["src/components/cadastro/base1/B1MultiSelecao.jsx", "src/components/financeiroGestao/SeletorPaginadoGestao.jsx"]) {
      expect(ler(arquivo), arquivo).toContain("useListaDoSistema(");
    }
    // D-PROD-495: os menus de ações abrem na folha de menu da página (igual no app e no site), com a mesma lista de
    // ações do menu do computador — a folha de ações do sistema saiu.
    const emLote = ler("src/components/mapa/SelecaoAreasMapa.jsx");
    expect(emLote).toContain("<FolhaDeMenu");
    expect(emLote).not.toContain("abrirEscolhaNativaIos");
    // a mesma lista desenha o menu do computador e a folha do celular
    expect(emLote.match(/ACOES_EM_LOTE\.map\(/g)).toHaveLength(2);
    const registro = ler("src/components/lotes/LegacyRecordToolbar.jsx");
    expect(registro).toContain("<FolhaDeMenu");
    expect(registro).not.toContain("abrirEscolhaNativaIos");
  });
});
