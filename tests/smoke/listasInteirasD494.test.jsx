/**
 * D-PROD-494 — padronização do celular, primeira entrega: toda lista de opções abre INTEIRA, o "Novo" aberto por uma
 * lista é uma tela inteira e a chave do aparelho não é deformada pelo cadastro.
 *   I1: o pedido à lista do sistema leva a pesquisa sempre ligada (é ela que faz a folha do sistema subir inteira).
 *   I2: no app do iPhone, campo com poucas opções abre a lista do sistema; nunca a folha de ações.
 *   I3: sem a lista do sistema, cada campo abre a folha da página já na altura grande.
 *   I4: marcar vários no celular: folha inteira, a caixa de marcar à direita (D-PROD-168), ordem das opções,
 *       "Concluir". O filtro "Mostrar" do histórico do lote: folha inteira; no iPhone, a lista do sistema.
 *   I5: o Select avulso no celular: lista do sistema no iPhone; no resto, a folha dele com o nome do campo e o ✕.
 *   I6: o "Novo" aberto por uma lista: tela inteira no celular, folha no tablet, diálogo no computador.
 *   I7: travas de código — ninguém usa a folha de ações (saiu do produto na D-PROD-495) e só a consulta do mapa
 *       abre a meia altura.
 *   I8: travas de estilo — a chave do aparelho, a caixa de marcar (o ✓ e o verde com o foco), a folha do Select e
 *       a tela do "Novo".
 *   I9: o sim/não dos formulários (`SimNao`): chave no celular, caixa de marcar no computador; caixa de marcar solta
 *       só fica nas listas de marcar e na seleção de linhas.
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const estado = vi.hoisted(() => ({
  plataforma: "ios",
  /** @type {Record<string, any>} */
  plugin: {},
  /** Largura da tela em que as consultas de mídia respondem. */
  largura: 390,
}));

vi.mock("@capacitor/core", () => ({
  Capacitor: { getPlatform: () => estado.plataforma, isPluginAvailable: () => true, isNativePlatform: () => estado.plataforma !== "web" },
  registerPlugin: () => estado.plugin,
}));

import { conferirRecursosNativos } from "@/lib/nativo/abasNativasIos";
import { descreverLista } from "@/lib/nativo/listaDoSistema";
import B1Select from "@/components/cadastro/base1/B1Select";
import B1MultiSelecao from "@/components/cadastro/base1/B1MultiSelecao";
import { MgSelect } from "@/components/cadastro/base1/MgSelect";
import AutocompleteGenerico from "@/components/financeiro/AutocompleteGenerico";
import FiltroHistorico from "@/components/mapa/detalhes-lote/FiltroHistorico";
import SimNao from "@/components/common/SimNao";
import CadastroRapidoSheet from "@/components/common/CadastroRapidoSheet";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => fs.readFileSync(path.join(RAIZ, f), "utf8");

/** Todos os `.jsx`/`.js` de `src`, com o caminho a partir da raiz. */
function arquivosDeSrc(dir = "src") {
  /** @type {string[]} */
  const lista = [];
  for (const e of fs.readdirSync(path.join(RAIZ, dir), { withFileTypes: true })) {
    const caminho = `${dir}/${e.name}`;
    if (e.isDirectory()) lista.push(...arquivosDeSrc(caminho));
    else if (/\.(jsx|js)$/.test(e.name)) lista.push(caminho);
  }
  return lista;
}

/** Como a lista do sistema termina: cada teste resolve quando quer. */
let fim = /** @type {{ resolver: (r: any) => void }} */ ({ resolver() {} });
let midiaOriginal = /** @type {any} */ (null);

/** Responde `(max-width: N)` e `(min-width: N)` pela largura do teste. */
const midia = (/** @type {string} */ q) => {
  const max = /max-width:\s*(\d+)px/.exec(q);
  const min = /min-width:\s*(\d+)px/.exec(q);
  const casa = (!max || estado.largura <= Number(max[1])) && (!min || estado.largura >= Number(min[1])) && Boolean(max || min);
  return { matches: casa, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} };
};

/** Liga (ou tira) a lista do sistema do app instalado. */
async function listaDoSistema(/** @type {boolean} */ ligada) {
  estado.plugin.recursos = ligada
    ? vi.fn(async () => ({ lista: 1 }))
    : vi.fn(async () => {
        throw new Error("não implementado");
      });
  await conferirRecursosNativos();
}

beforeEach(async () => {
  estado.plataforma = "ios";
  estado.largura = 390;
  estado.plugin.abrirLista = vi.fn(
    () =>
      new Promise((resolver) => {
        fim = { resolver };
      }),
  );
  estado.plugin.atualizarLista = vi.fn(async () => ({}));
  estado.plugin.fecharLista = vi.fn(async () => ({}));
  estado.plugin.addListener = vi.fn(async () => ({ remove: vi.fn() }));
  // a barra do sistema do iPhone (o cabeçalho da tela do "Novo" é espelhado nela)
  for (const nome of ["definirTopo", "mostrarTopo", "definirAbas", "marcarAba", "mostrarAbas", "definirTema"]) estado.plugin[nome] = vi.fn(async () => ({}));
  // o jsdom não rola a tela; o Select do Radix rola até a opção marcada ao abrir
  Element.prototype.scrollIntoView ??= () => {};
  midiaOriginal = window.matchMedia;
  window.matchMedia = /** @type {any} */ (midia);
  await listaDoSistema(false);
});

afterEach(async () => {
  cleanup();
  window.matchMedia = midiaOriginal;
  document.body.innerHTML = "";
  await listaDoSistema(false);
  vi.restoreAllMocks();
});

const folhaAberta = () => document.querySelector(".mk-sheet");

describe("D-PROD-494 — a lista do sistema sobe inteira", () => {
  it("I1: o pedido leva a pesquisa ligada com 2 opções, com 200 e mesmo se o seletor pedir sem", () => {
    const curta = [
      { id: "a", rotulo: "Sim" },
      { id: "b", rotulo: "Não" },
    ];
    const longa = Array.from({ length: 200 }, (_, i) => ({ id: `o${i}`, rotulo: `Opção ${i}` }));
    // D-PROD-501: a pesquisa só vem em lista longa ou que vem do servidor; a folha abre pela metade de todo jeito.
    expect(descreverLista({ aberta: true, opcoes: curta, aoFechar() {} }).pesquisa).toBe(false);
    expect(descreverLista({ aberta: true, opcoes: longa, aoFechar() {} }).pesquisa).toBe(true);
    expect(descreverLista({ aberta: true, opcoes: curta, remota: true, aoFechar() {} }).pesquisa).toBe(true);
    expect(descreverLista({ aberta: true, opcoes: curta, multipla: true, aoFechar() {} }).pesquisa).toBe(false);
  });

  it("I1b: D-PROD-501 — a folha do sistema abre pela metade e sobe inteira ao tocar na pesquisa", () => {
    const swift = ler("ios/App/App/ListaNativa.swift");
    expect(swift).toMatch(/folha\.detents = \[\.medium\(\), \.large\(\)\]/);
    expect(swift).toMatch(/folha\.selectedDetentIdentifier = \.medium/);
    expect(swift).not.toMatch(/\[\.large\(\)\]/);
    expect(swift).toMatch(/pesquisaDoSistema\.delegate = self/);
    expect(swift).toMatch(/func willPresentSearchController[\s\S]{0,200}selectedDetentIdentifier = \.large/);
  });

  it("I2: no app do iPhone o campo de 2 opções abre a lista do sistema, não a folha de ações", async () => {
    await listaDoSistema(true);
    const aoMudar = vi.fn();
    render(
      <B1Select value="" onChange={aoMudar} aria-label="Ativo">
        <option value="">Selecione</option>
        <option value="s">Sim</option>
        <option value="n">Não</option>
      </B1Select>,
    );
    await act(async () => {
      fireEvent.click(screen.getByRole("combobox"));
    });
    expect(estado.plugin.abrirLista).toHaveBeenCalledTimes(1);
    expect(estado.plugin.abrirLista.mock.calls[0][0]).toMatchObject({ titulo: "Ativo", pesquisa: false, multipla: false });
    expect(estado.plugin.abrirLista.mock.calls[0][0].opcoes.map((/** @type {any} */ o) => o.rotulo)).toEqual(["Sim", "Não"]);
    expect(folhaAberta()).toBeNull();
    await act(async () => {
      fim.resolver({ ids: ["n"] });
    });
    expect(aoMudar).toHaveBeenCalledWith(expect.objectContaining({ target: { value: "n" } }));
  });

  it("I2b: o MgSelect de 2 opções também vai para a lista do sistema", async () => {
    await listaDoSistema(true);
    const aoMudar = vi.fn();
    render(<MgSelect value="" onChange={aoMudar} ariaLabel="Tipo" options={[{ value: "a", label: "Alfa" }, { value: "b", label: "Beta" }]} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("combobox"));
    });
    expect(estado.plugin.abrirLista.mock.calls[0][0]).toMatchObject({ titulo: "Tipo", pesquisa: false });
    expect(folhaAberta()).toBeNull();
  });
});

describe("D-PROD-494 — sem a lista do sistema, a folha da página abre na altura grande", () => {
  it("I3: B1Select, MgSelect e o campo de escolha com pesquisa", async () => {
    const { unmount: tirarB1 } = render(
      <B1Select value="s" onChange={() => {}} aria-label="Ativo">
        <option value="s">Sim</option>
        <option value="n">Não</option>
      </B1Select>,
    );
    fireEvent.click(screen.getByRole("combobox"));
    // D-PROD-535: a lista curta do B1Select abre presa ao campo, não na folha.
    expect(folhaAberta()).toBeFalsy();
    expect(screen.getByRole("menuitemradio", { name: "Sim" }).getAttribute("aria-checked")).toBe("true");
    tirarB1();

    // D-PROD-593: o MgSelect e o campo de escolha abrem o menu colado no campo; "Pesquisar" troca o menu pela folha,
    // que abre pela metade (D-PROD-501).
    const { unmount: tirarMg } = render(<MgSelect value="a" onChange={() => {}} ariaLabel="Tipo" options={[{ value: "a", label: "Alfa" }, { value: "b", label: "Beta" }]} />);
    fireEvent.click(screen.getByRole("combobox"));
    expect(folhaAberta()).toBeFalsy();
    expect(screen.getByRole("menuitemradio", { name: "Alfa" }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "Pesquisar" }));
    expect(folhaAberta()?.getAttribute("data-detent")).toBe("medium");
    tirarMg();

    const aoCriar = vi.fn();
    render(
      <AutocompleteGenerico
        items={[{ id: "1", nome: "Retiro" }, { id: "2", nome: "Sede" }]}
        value=""
        onChange={() => {}}
        displayField="nome"
        searchFields={["nome"]}
        placeholder="Setor"
        onCreateNew={aoCriar}
        createNewLabel="Novo setor"
      />,
    );
    fireEvent.click(screen.getByRole("combobox"));
    expect(folhaAberta()).toBeFalsy();
    fireEvent.click(screen.getByRole("button", { name: "Pesquisar" }));
    expect(folhaAberta()?.getAttribute("data-detent")).toBe("medium");
    // uma lupa só na linha de pesquisa: a do modelo (o ícone na cápsula), sem uma segunda desenhada pelo estilo
    expect(folhaAberta()?.querySelectorAll(".b1l-busca svg.lucide-search")).toHaveLength(1);
    expect(ler("src/styles/base1-modelo-linhas.css")).not.toMatch(/\.b1l-busca(?:\s+[^{,]*)?::?before/);
    fireEvent.click(screen.getByRole("button", { name: "Novo setor" }));
    expect(aoCriar).toHaveBeenCalledTimes(1);
  });

  it("I4: marcar vários — folha inteira, a caixa de marcar à direita, grava na ordem das opções e o ✓ de cima conclui", () => {
    const aoMudar = vi.fn();
    const Campo = () => {
      const [valor, setValor] = React.useState(["QUA"]);
      return (
        <B1MultiSelecao
          rotulo="Dias"
          opcoes={["SEG", "TER", "QUA"]}
          valor={valor}
          onChange={(v) => {
            aoMudar(v);
            setValor(v);
          }}
        />
      );
    };
    render(<Campo />);
    fireEvent.click(screen.getByRole("combobox", { name: "Dias" }));
    const folha = /** @type {HTMLElement} */ (folhaAberta());
    expect(folha.getAttribute("data-detent")).toBe("medium");
    expect(folha.getAttribute("aria-label")).toBe("Dias");
    // a janela ancorada do computador não abre no celular; as linhas são as mesmas dela
    expect(document.querySelector(".mk-map-multi-popup")).toBeNull();
    // D-PROD-593: a lista do modelo (lista de marcar várias), com o texto e a caixa quadrada à direita
    const lista = screen.getByRole("listbox", { name: "Dias" });
    expect(lista.getAttribute("aria-multiselectable")).toBe("true");
    const linhas = Array.from(lista.querySelectorAll('[role="option"]'));
    expect(linhas.map((l) => [l.firstElementChild?.className, l.lastElementChild?.className.split(" ")[0], l.textContent])).toEqual([
      ["b1l__txt", "b1l__caixa", "Seg"],
      ["b1l__txt", "b1l__caixa", "Ter"],
      ["b1l__txt", "b1l__caixa", "Qua"],
    ]);
    expect(screen.getByRole("option", { name: /^Qua$/i }).getAttribute("aria-selected")).toBe("true");
    fireEvent.click(screen.getByRole("option", { name: /^Seg$/i }));
    expect(aoMudar).toHaveBeenLastCalledWith(["SEG", "QUA"]);
    // a folha continua aberta depois de marcar: cada toque só marca
    expect(folhaAberta()).not.toBeNull();
    fireEvent.click(screen.getByRole("option", { name: /^Qua$/i }));
    expect(aoMudar).toHaveBeenLastCalledWith(["SEG"]);
    fireEvent.click(screen.getByRole("button", { name: "Concluir" }));
    expect(folhaAberta()).toBeNull();
    expect(screen.getByRole("combobox", { name: "Dias" }).textContent).toBe("Seg");
  });

  it("I4b: fora do celular o campo de marcar vários continua na janela ancorada", () => {
    estado.largura = 1280;
    render(<B1MultiSelecao rotulo="Dias" opcoes={["SEG", "TER"]} valor={[]} onChange={() => {}} />);
    fireEvent.click(screen.getByRole("combobox", { name: "Dias" }));
    expect(folhaAberta()).toBeNull();
    expect(document.querySelector(".mk-map-multi-popup")).not.toBeNull();
  });
});

describe("D-PROD-494 — o filtro \"Mostrar\" do histórico do lote", () => {
  const OPCOES = [
    { valor: "todos", rotulo: "Tudo" },
    { valor: "mov", rotulo: "Movimentações" },
    { valor: "sup", rotulo: "Suplementação" },
  ];

  it("I4c: no celular a folha abre inteira e a escolha grava", () => {
    const aoMudar = vi.fn();
    render(<FiltroHistorico opcoes={OPCOES} valor="todos" onMudar={aoMudar} />);
    fireEvent.click(screen.getByRole("button", { name: "Mostrar: Tudo" }));
    const folha = /** @type {HTMLElement} */ (folhaAberta());
    expect(folha.getAttribute("data-detent")).toBe("large");
    expect(screen.getByRole("option", { name: "Tudo" }).getAttribute("aria-selected")).toBe("true");
    fireEvent.click(screen.getByRole("option", { name: "Suplementação" }));
    expect(aoMudar).toHaveBeenCalledWith("sup");
    expect(folhaAberta()).toBeNull();
  });

  it("I4d: no app do iPhone é a lista do sistema, sem folha da página", async () => {
    await listaDoSistema(true);
    const aoMudar = vi.fn();
    render(<FiltroHistorico opcoes={OPCOES} valor="mov" onMudar={aoMudar} />);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Mostrar: Movimentações" }));
    });
    expect(estado.plugin.abrirLista).toHaveBeenCalledTimes(1);
    expect(estado.plugin.abrirLista.mock.calls[0][0]).toMatchObject({ titulo: "Mostrar", pesquisa: false, marcados: ["mov"], multipla: false });
    expect(folhaAberta()).toBeNull();
    await act(async () => {
      fim.resolver({ ids: ["todos"] });
    });
    expect(aoMudar).toHaveBeenCalledWith("todos");
  });
});

describe("D-PROD-494 — o Select avulso no celular", () => {
  /** @param {{ aoMudar?: (v: string) => void, valor?: string }} [p] */
  const Campo = ({ aoMudar = () => {}, valor = "" } = {}) => {
    const [v, setV] = React.useState(valor);
    return (
      <div>
        <label>Tipo de Entidade *</label>
        <Select
          value={v}
          onValueChange={(n) => {
            aoMudar(n);
            setV(n);
          }}
        >
          <SelectTrigger>
            <SelectValue placeholder="Selecione o tipo" />
          </SelectTrigger>
          <SelectContent>
            {[
              ["area", "Área"],
              ["ponto", "Ponto"],
            ].map(([valorDoItem, nome]) => (
              <SelectItem key={valorDoItem} value={valorDoItem}>
                {nome}
              </SelectItem>
            ))}
            <SelectItem value="linha" disabled>
              Linha
            </SelectItem>
          </SelectContent>
        </Select>
      </div>
    );
  };

  it("I5: no app do iPhone abre a lista do sistema com o nome do campo; a escolha grava e a janela dele não abre", async () => {
    await listaDoSistema(true);
    const aoMudar = vi.fn();
    render(<Campo aoMudar={aoMudar} valor="ponto" />);
    await act(async () => {
      fireEvent.click(screen.getByRole("combobox"));
    });
    expect(estado.plugin.abrirLista).toHaveBeenCalledTimes(1);
    const pedido = estado.plugin.abrirLista.mock.calls[0][0];
    expect(pedido).toMatchObject({ titulo: "Tipo de Entidade", pesquisa: false, marcados: ["ponto"] });
    expect(pedido.opcoes).toEqual([
      { id: "area", rotulo: "Área" },
      { id: "ponto", rotulo: "Ponto" },
      { id: "linha", rotulo: "Linha", desativada: true },
    ]);
    expect(document.querySelector(".mk-select")).toBeNull();
    await act(async () => {
      fim.resolver({ ids: ["area"] });
    });
    expect(aoMudar).toHaveBeenCalledWith("area");
    expect(screen.getByRole("combobox").textContent).toContain("Área");
  });

  it("I5b: sem a lista do sistema, a folha do Select traz o nome do campo e o ✕, que fecha", async () => {
    render(<Campo />);
    await act(async () => {
      fireEvent.click(screen.getByRole("combobox"));
    });
    const folha = /** @type {HTMLElement} */ (document.querySelector(".mk-select"));
    expect(folha).not.toBeNull();
    expect(folha.querySelector(".mk-select__cab .mk-sheet__title")?.textContent).toBe("Tipo de Entidade");
    expect(estado.plugin.abrirLista).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(/** @type {HTMLElement} */ (folha.querySelector('.mk-select__cab button[aria-label="Fechar"]')));
    });
    expect(document.querySelector(".mk-select")).toBeNull();
  });

  it("I5c: no computador é o Select de sempre: sem cabeçalho e sem lista do sistema", async () => {
    estado.largura = 1280;
    await listaDoSistema(true);
    render(<Campo />);
    await act(async () => {
      fireEvent.click(screen.getByRole("combobox"));
    });
    expect(document.querySelector(".mk-select")).not.toBeNull();
    expect(document.querySelector(".mk-select__cab")).toBeNull();
    expect(estado.plugin.abrirLista).not.toHaveBeenCalled();
  });

  it("I5d: sem `value`, a raiz guarda a escolha (a lista do sistema não passa pela janela do Select)", async () => {
    await listaDoSistema(true);
    render(
      <Select defaultValue="b">
        <SelectTrigger aria-label="Letra">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="a">Alfa</SelectItem>
          <SelectItem value="b">Beta</SelectItem>
        </SelectContent>
      </Select>,
    );
    expect(screen.getByRole("combobox").textContent).toContain("Beta");
    await act(async () => {
      fireEvent.click(screen.getByRole("combobox"));
    });
    expect(estado.plugin.abrirLista.mock.calls[0][0]).toMatchObject({ titulo: "Letra", marcados: ["b"] });
    await act(async () => {
      fim.resolver({ ids: ["a"] });
    });
    expect(screen.getByRole("combobox").textContent).toContain("Alfa");
  });
});

describe('D-PROD-494 — o "Novo" aberto por uma lista', () => {
  /** @param {{ aoFechar?: () => void, aoSalvar?: () => void, salvando?: boolean }} p */
  const Tela = ({ aoFechar = () => {}, aoSalvar = () => {}, salvando = false }) => (
    <CadastroRapidoSheet open onClose={aoFechar} title="Novo setor" formId="form-novo-setor" saving={salvando}>
      <form
        id="form-novo-setor"
        onSubmit={(e) => {
          e.preventDefault();
          aoSalvar();
        }}
      >
        <input aria-label="Nome" />
      </form>
    </CadastroRapidoSheet>
  );

  it("I6: no celular é uma tela inteira — ✕ Cancelar, título e ✓ Salvar no topo; nada de folha", () => {
    const aoFechar = vi.fn();
    const aoSalvar = vi.fn();
    render(<Tela aoFechar={aoFechar} aoSalvar={aoSalvar} />);
    const tela = screen.getByRole("dialog", { name: "Novo setor" });
    expect(tela.classList.contains("mk-cr-pagina")).toBe(true);
    expect(tela.getAttribute("aria-modal")).toBe("true");
    expect(folhaAberta()).toBeNull();
    // o cabeçalho é o das telas de registro (é ele que a barra do sistema do iPhone lê)
    const cab = /** @type {HTMLElement} */ (tela.querySelector(".mk-mhdr.mk-mhdr--edit"));
    expect(cab.querySelector(".mk-mhdr__title")?.textContent).toBe("Novo setor");
    const botoes = Array.from(cab.querySelectorAll("button"));
    expect(botoes.map((b) => b.getAttribute("aria-label"))).toEqual(["Cancelar", "Salvar"]);
    expect(botoes[1].classList.contains("mk-mhdr__round--salvar")).toBe(true);
    expect(botoes[1].getAttribute("form")).toBe("form-novo-setor");
    expect(botoes[1].getAttribute("type")).toBe("submit");
    // o formulário é uma tela Base1
    expect(tela.querySelector(".cadastro-b1.cadastro-b1--full-page form#form-novo-setor")).not.toBeNull();
    fireEvent.click(botoes[0]);
    expect(aoFechar).toHaveBeenCalledTimes(1);
  });

  it("I6b: Esc fecha a tela; com uma lista aberta por cima, o Esc é da lista", () => {
    const aoFechar = vi.fn();
    render(<Tela aoFechar={aoFechar} />);
    const porCima = document.createElement("div");
    porCima.className = "mk-sheet";
    document.body.appendChild(porCima);
    fireEvent.keyDown(window, { key: "Escape" });
    expect(aoFechar).not.toHaveBeenCalled();
    porCima.remove();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(aoFechar).toHaveBeenCalledTimes(1);
  });

  it("I6c: salvando, o ✕ e o ✓ ficam travados", () => {
    render(<Tela salvando />);
    const tela = screen.getByRole("dialog", { name: "Novo setor" });
    expect(/** @type {HTMLButtonElement} */ (tela.querySelector('button[aria-label="Cancelar"]')).disabled).toBe(true);
    expect(/** @type {HTMLButtonElement} */ (tela.querySelector('button[aria-label="Salvando…"]')).disabled).toBe(true);
  });

  it("I6d: no tablet continua a folha grande; no computador, o diálogo", () => {
    estado.largura = 800;
    const { unmount } = render(<Tela />);
    expect(document.querySelector(".mk-cr-pagina")).toBeNull();
    expect(folhaAberta()?.getAttribute("data-detent")).toBe("large");
    unmount();
    estado.largura = 1280;
    render(<Tela />);
    expect(document.querySelector(".mk-cr-pagina")).toBeNull();
    expect(folhaAberta()).toBeNull();
    expect(document.querySelector(".mk-crd")).not.toBeNull();
  });

  it("I6e: fechado, não desenha nada", () => {
    render(
      <CadastroRapidoSheet open={false} onClose={() => {}} title="Novo setor" formId="f">
        <form id="f" />
      </CadastroRapidoSheet>,
    );
    expect(document.querySelector(".mk-cr-pagina")).toBeNull();
    expect(folhaAberta()).toBeNull();
  });
});

describe("D-PROD-494 — travas de código", () => {
  const fontes = arquivosDeSrc();

  it("I7: a folha de ações (a folhinha no meio da tela) saiu do produto — nenhum arquivo a usa (D-PROD-495)", () => {
    const quemUsa = fontes.filter((f) => /useEscolhaNativaIos|abrirEscolhaNativaIos|escolherOpcaoNativaIos|@capacitor\/action-sheet/.test(ler(f))).sort();
    expect(quemUsa).toEqual([]);
  });

  it("I7b: nenhum seletor escolhe a altura da lista do sistema (ninguém manda `pesquisa`)", () => {
    const quemLiga = fontes.filter((f) => f !== "src/lib/nativo/listaDoSistema.js").filter((f) => /useListaDoSistema\(/.test(ler(f)));
    expect(quemLiga.length).toBeGreaterThanOrEqual(6);
    for (const f of quemLiga) {
      const fonte = ler(f);
      for (const pedido of fonte.split("useListaDoSistema(").slice(1)) {
        // o pedido vai até o `aoFechar`, que todo seletor passa por último ou perto do fim
        const corpo = pedido.slice(0, pedido.indexOf("aoFechar") + 1 || 600);
        expect(/^\s*pesquisa\s*:/m.test(corpo), `${f} manda pesquisa`).toBe(false);
      }
    }
  });

  it("I7c: D-PROD-501 — fora do mapa toda folha de lista abre pela metade; a altura grande fica numa lista fechada que só diminui", () => {
    // D-PROD-501 troca a D-PROD-494/495: listas, filtros, anexos e a troca de empresa abrem pela metade e sobem
    // inteiras quando a pessoa puxa para cima. Ficam grandes só as folhas do mapa (fora desta missão) e o cadastro
    // rápido (é um formulário: o teclado sobe). As folhas de menu escolhem a altura pelo tamanho (`initialLarge={...}`).
    const AINDA_GRANDES = [
      "src/components/common/CadastroRapidoSheet.jsx",
      // D-PROD-564: os filtros do mapa no celular abrem num menu suspenso, sem folha.
      "src/components/mapa/MapaFiltrosPainel.jsx",
      "src/components/mapa/detalhes-lote/AbaHistorico.jsx",
      "src/components/mapa/detalhes-lote/FiltroHistorico.jsx",
    ];
    /**
     * As propriedades de cada `<MobileSheet ...>` do arquivo: do nome até o `>` que fecha a etiqueta de abertura,
     * pulando o que está entre chaves (funções e JSX passados como propriedade).
     * @param {string} fonte
     */
    const aberturas = (fonte) => {
      /** @type {string[]} */
      const lista = [];
      let de = 0;
      for (;;) {
        const i = fonte.indexOf("<MobileSheet", de);
        if (i < 0) break;
        let k = i + "<MobileSheet".length;
        de = k;
        // `<MobileSheetPortalCtx.Provider>` é outra peça
        if (/[A-Za-z]/.test(fonte[k])) continue;
        let chaves = 0;
        for (; k < fonte.length; k += 1) {
          const c = fonte[k];
          if (c === "{") chaves += 1;
          else if (c === "}") chaves -= 1;
          else if (c === ">" && chaves === 0) break;
        }
        lista.push(fonte.slice(i, k + 1));
      }
      return lista;
    };
    // o leitor pega a etiqueta inteira, com função e JSX dentro das propriedades
    expect(aberturas('<a><MobileSheet open onClose={() => x > 1} headerAction={<b>ok</b>}>\n<MobileSheetPortalCtx.Provider value={1}>')).toEqual([
      "<MobileSheet open onClose={() => x > 1} headerAction={<b>ok</b>}>",
    ]);

    /** @type {string[]} */
    const grandes = [];
    let total = 0;
    for (const f of fontes) {
      if (f === "src/components/common/MobileSheet.jsx") continue;
      for (const abertura of aberturas(ler(f))) {
        total += 1;
        // `initialLarge` sozinho (sempre grande); `initialLarge={...}` é a folha de menu que mede a lista
        if (/\binitialLarge(?!=)\b/.test(abertura)) grandes.push(f);
      }
    }
    expect(total).toBeGreaterThanOrEqual(18);
    expect([...new Set(grandes)].sort()).toEqual(AINDA_GRANDES);
    // Toda folha que guarda uma lista de opções de escolher (`mgs__lista`, ou o cartão da lista do modelo `b1l-grupo`
    // da D-PROD-593, com `role="listbox"`, ou as peças da lista do modelo `B1OpcoesDaLista`) fora do mapa abre pela metade. A lista do modelo mora na peça única de
    // escolha (`B1Escolha`), que abre a lista de todos os seletores do celular.
    const comListaDeOpcoes = fontes.filter(
      (f) =>
        !f.includes("/mapa/") &&
        /<MobileSheet[\s\n]/.test(ler(f)) &&
        (/className="(?:mgs__lista|b1l-grupo)[^"]*"\s+role="listbox"/.test(ler(f)) || /<B1OpcoesDaLista\b/.test(ler(f))),
    );
    expect(comListaDeOpcoes).toEqual(expect.arrayContaining(["src/components/cadastro/base1/B1Escolha.jsx", "src/components/cadastro/base1/B1MultiSelecao.jsx"]));
    expect(comListaDeOpcoes.length).toBeGreaterThanOrEqual(3);
    for (const f of comListaDeOpcoes) expect(grandes, f).not.toContain(f);
  });
});

describe("D-PROD-494 — o sim/não dos formulários", () => {
  /** @param {{ aoMudar?: (v: boolean) => void, inicial?: boolean, desativado?: boolean }} p */
  const Linha = ({ aoMudar = () => {}, inicial = false, desativado = false }) => {
    const [v, setV] = React.useState(inicial);
    return (
      <label className="mk-simnao">
        <SimNao
          className="shrink-0"
          style={{ width: 20, height: 20 }}
          checked={v}
          disabled={desativado}
          onChange={(n) => {
            aoMudar(n);
            setV(n);
          }}
          testId="terminou"
        />
        <span>Terminou a etapa?</span>
      </label>
    );
  };

  it("I9: no celular é a chave — o toque na chave ou no texto troca, e a troca devolve sim/não", () => {
    const aoMudar = vi.fn();
    render(<Linha aoMudar={aoMudar} />);
    const chave = screen.getByRole("switch", { name: "Terminou a etapa?" });
    expect(chave.getAttribute("data-testid")).toBe("terminou");
    expect(chave.getAttribute("aria-checked")).toBe("false");
    expect(screen.queryByRole("checkbox")).toBeNull();
    fireEvent.click(chave);
    expect(aoMudar).toHaveBeenLastCalledWith(true);
    expect(chave.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByText("Terminou a etapa?"));
    expect(aoMudar).toHaveBeenLastCalledWith(false);
    expect(aoMudar).toHaveBeenCalledTimes(2);
  });

  it("I9b: desativada não troca", () => {
    const aoMudar = vi.fn();
    render(<Linha aoMudar={aoMudar} desativado inicial />);
    const chave = screen.getByRole("switch", { name: "Terminou a etapa?" });
    expect(chave.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(chave);
    expect(aoMudar).not.toHaveBeenCalled();
  });

  it("I9c: no computador é a caixa de marcar de sempre, com a classe e a medida que a tela deu", () => {
    estado.largura = 1280;
    const aoMudar = vi.fn();
    render(<Linha aoMudar={aoMudar} />);
    const caixa = /** @type {HTMLInputElement} */ (screen.getByRole("checkbox", { name: "Terminou a etapa?" }));
    expect(screen.queryByRole("switch")).toBeNull();
    expect(caixa.getAttribute("data-testid")).toBe("terminou");
    expect(caixa.className).toBe("shrink-0");
    expect(caixa.style.width).toBe("20px");
    fireEvent.click(caixa);
    expect(aoMudar).toHaveBeenLastCalledWith(true);
    expect(caixa.checked).toBe(true);
  });

  it("I9d: `caixa` troca só a peça do computador; no celular continua a chave", () => {
    const peca = <button type="button">outra caixa</button>;
    const { unmount } = render(<SimNao checked onChange={() => {}} ariaLabel="Administrador" caixa={peca} />);
    expect(screen.getByRole("switch", { name: "Administrador" })).toBeTruthy();
    expect(screen.queryByText("outra caixa")).toBeNull();
    unmount();
    estado.largura = 1280;
    render(<SimNao checked onChange={() => {}} ariaLabel="Administrador" caixa={peca} />);
    expect(screen.getByText("outra caixa")).toBeTruthy();
    expect(screen.queryByRole("switch")).toBeNull();
  });

  it("I9e: caixa de marcar solta só fica nas listas de marcar e na seleção de linhas — a lista só diminui", () => {
    const COM_CAIXA = [
      "src/components/cadastro/base1/B1MultiSelecao.jsx", // marcar vários
      "src/components/cadastro/base1/Base1Ui.jsx", // linhas de marcar das configurações e a caixa da grade
      "src/components/cadastro/base1/ConfiguracaoColunasLegacyDialog.jsx", // colunas visíveis
      "src/components/common/SimNao.jsx", // a caixa do computador
      "src/components/lotes/FormularioMovimentacaoLote.jsx", // quais categorias mover
      "src/components/lotes/LancLotePadrao.jsx", // quais categorias lançar
      "src/components/mapa/MapaFiltroSelecao.jsx", // filtro de marcar vários do mapa
      "src/components/mapa/importacaoAreas/LinhaImportacao.jsx", // quais linhas importar
    ];
    const fontes = arquivosDeSrc();
    expect(fontes.filter((f) => f.endsWith(".jsx") && /type="checkbox"/.test(ler(f))).sort()).toEqual(COM_CAIXA);
    // e quem usa o `SimNao` marca o rótulo, para o texto ir à esquerda e a chave à direita no celular
    const usam = fontes.filter((f) => /<SimNao[\s\n]/.test(ler(f)));
    // D-PROD-550: o campo de lotes não pergunta mais pelo vencido (saiu o `SimNao` dele).
    expect(usam.length).toBeGreaterThanOrEqual(8);
    for (const f of usam) expect(ler(f), f).toContain('className="mk-simnao ');
  });

  it("I9f: estilo — no celular o texto vai para a esquerda e a chave para a direita, na altura de toque", () => {
    const css = ler("src/styles/mk-toggles.css");
    const i = css.indexOf("label.mk-simnao:not(#mk-padrao) {");
    expect(i).toBeGreaterThan(0);
    expect(css.lastIndexOf("@media (max-width: 639px)", i)).toBeGreaterThan(css.lastIndexOf("}\n}", i));
    const corpo = css.slice(css.indexOf("{", i) + 1, css.indexOf("}", i));
    expect(corpo).toMatch(/flex-direction:\s*row-reverse/);
    expect(corpo).toMatch(/justify-content:\s*space-between/);
    expect(corpo).toMatch(/min-height:\s*44px/);
    // a chave fica no meio da linha (como caixa de texto ela sentava na linha de base)
    const j = css.indexOf("label.mk-simnao:not(#mk-padrao) > .b1-switch-wrap {");
    expect(j).toBeGreaterThan(i);
    expect(css.slice(j, css.indexOf("}", j))).toMatch(/display:\s*inline-flex;[\s\S]*align-items:\s*center/);
  });
});

describe("D-PROD-494 — travas de estilo", () => {
  /** O corpo da primeira regra cujo seletor contém o texto dado. */
  const regra = (/** @type {string} */ css, /** @type {string} */ seletor) => {
    const i = css.indexOf(seletor);
    if (i < 0) return "";
    const abre = css.indexOf("{", i);
    return css.slice(abre + 1, css.indexOf("}", abre));
  };

  it("I8: a chave não recebe medida de campo — as dela são `!important`, com peso acima das do cadastro (D-PROD-536)", () => {
    const css = ler("src/styles/mk-toggles.css");
    const corpo = regra(css, "button.mk-chave:not(#mk-padrao):not(#mk-b) {");
    expect(corpo).not.toBe("");
    for (const medida of ["width: var(--mk-toggle-w)", "height: var(--mk-toggle-h)", "min-height: var(--mk-toggle-h)", "padding: 0", "border: 0"]) {
      expect(corpo, medida).toContain(`${medida} !important`);
    }
    // o motivo: as regras de campo do cadastro alcançam qualquer `input` dentro do campo, com `!important`
    const cadastro = ler("src/styles/cadastro-base1.css");
    const doCampo = regra(cadastro, ".cadastro-b1 .mg-field__control :is(input, select, textarea");
    expect(doCampo).toMatch(/height:\s*100%\s*!important/);
    expect(doCampo).toMatch(/padding:\s*0 10px\s*!important/);
  });

  it("I8a: a caixa de marcar — o ✓ é desenhado (cor escrita na imagem, a de --ds-acento-sobre) e o foco não apaga o verde", () => {
    const unificado = ler("src/styles/mk-unificado.css");
    const sobre = /--ds-acento-sobre:\s*#([0-9A-Fa-f]{6})/.exec(ler("src/styles/ds-tokens.css"))?.[1];
    expect(sobre).toBeTruthy();
    const marcada = regra(unificado, 'input[type="checkbox"]:not(.mg-check__input):not(.sr-only):checked');
    expect(marcada).toContain("var(--ds-acento) url(");
    expect(marcada.toLowerCase()).toContain(`stroke='%23${String(sobre).toLowerCase()}'`);
    // uma imagem não lê as variáveis da página: `var(...)` dentro dela apaga o desenho
    for (const arquivo of fs.readdirSync(path.join(RAIZ, "src/styles")).filter((a) => a.endsWith(".css"))) {
      const css = ler(`src/styles/${arquivo}`);
      for (const imagem of css.match(/url\("data:image\/svg\+xml[^"]*"\)/g) || []) expect(imagem, arquivo).not.toContain("var(");
    }
    // o realce de foco dos campos de digitar (fundo branco) não vale para a caixa de marcar nem para o rádio
    const superficie = ler("src/styles/mk-superficie.css");
    expect(superficie).toContain(':is(.fpc--pop, .fpop, .mk-sheet) :is(select, input:not([type="checkbox"]):not([type="radio"])):focus:not(#mk-padrao)');
    expect(superficie).not.toContain(":is(select, input):focus");
    // na folha, as linhas de marcar vários têm a medida das outras listas e a lista não tem teto próprio
    const celular = ler("src/styles/maike-mobile-shell.css");
    expect(regra(celular, ".mk-sheet .mk-map-multi-options:not(#mk-padrao):not(#mk-b)")).toMatch(/max-height:\s*none/);
    const linha = regra(celular, ".mk-sheet .mk-map-multi-options label:not(#mk-a):not(#mk-b):not(#mk-c)");
    expect(linha).toMatch(/min-height:\s*40px/);
    expect(linha).toMatch(/font-size:\s*14px\s*!important/);
  });

  it("I8b: a folha do Select no celular sobe inteira e mostra o cabeçalho", () => {
    const css = ler("src/styles/maike-mobile-shell.css");
    const bloco = css.slice(css.indexOf("D-PROD-494 — Select genérico (Radix) no celular"));
    const raiz = regra(bloco, ".mk-select:not(#mk-padrao) {");
    expect(raiz).toMatch(/height:\s*calc\(calc\(100 \* var\(--mk-dvh, 1dvh\)\) - 10px - var\(--mk-safe-top/);
    expect(raiz).toMatch(/max-height:\s*none\s*!important/);
    expect(raiz).toContain("background: var(--ds-superficie) !important");
    expect(regra(bloco, ".mk-select > .mk-select__cab:not(#mk-padrao)")).toMatch(/display:\s*grid/);
  });

  it('I8c: a tela do "Novo" cobre a tela toda, em cor cheia do Design System, sem vidro', () => {
    const css = ler("src/styles/maike-mobile-shell.css");
    const corpo = regra(css, "\n.mk-cr-pagina {");
    expect(corpo).toMatch(/position:\s*fixed/);
    expect(corpo).toMatch(/inset:\s*0/);
    expect(corpo).toContain("background: var(--ds-superficie)");
    expect(corpo).not.toMatch(/backdrop-filter|rgba\(/);
    // fica abaixo das folhas (90): as listas dos campos dela abrem por cima
    expect(Number(/z-index:\s*(\d+)/.exec(corpo)?.[1])).toBeLessThan(90);
  });
});
