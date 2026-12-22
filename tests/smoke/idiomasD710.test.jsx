/**
 * D-PROD-710 — motor de idiomas, preferências por pessoa e a escolha na tela Configurações.
 * Dados fictícios.
 */
import React from "react";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { IDIOMAS, resolverIdioma } from "@/lib/i18n/idiomas";
import { categoriaDePlural, interpolar, traduzir } from "@/lib/i18n/motor";
import { aplicarIdioma, chavesSemTraducao, idiomaAtual, iniciarIdioma, t, trocarIdioma, useIdioma } from "@/lib/i18n";
import RaizDoIdioma from "@/components/app/RaizDoIdioma";
import {
  CHAVE_REGIONAL,
  LIMITE_DE_PESSOAS,
  PREFERENCIAS_PADRAO,
  chaveDaPessoa,
  lerPreferenciasRegionais,
  reiniciarPreferenciasRegionais,
  salvarPreferenciaRegional,
  usarPessoaRegional,
} from "@/lib/regional/preferencias";
import { categoriasVisiveis } from "@/lib/configuracoes/categorias";

beforeEach(async () => {
  window.localStorage.clear();
  reiniciarPreferenciasRegionais();
  await aplicarIdioma("pt-BR");
  chavesSemTraducao.clear();
});
afterEach(async () => {
  cleanup();
  await aplicarIdioma("pt-BR");
});

describe("idiomas atendidos", () => {
  it("o mais próximo do que o aparelho pede; sem próximo, português", () => {
    expect(resolverIdioma("es-PY")).toBe("es-419");
    expect(resolverIdioma("en-AU")).toBe("en-US");
    expect(resolverIdioma("pt-PT")).toBe("pt-BR");
    expect(resolverIdioma(["ja-JP", "es-AR"])).toBe("es-419");
    for (const nada of ["ja-JP", "", null, undefined]) expect(resolverIdioma(nada)).toBe("pt-BR");
  });
});

describe("motor", () => {
  const catalogo = { sync: { itens_one: "{{count}} registro nuevo", itens_other: "{{count}} registros nuevos", ola: "Hola, {{nome}}" } };
  const formas = { one: "{{count}} registro", other: "{{count}} registros" };

  it("variáveis: troca, repete e deixa vazia a que não veio", () => {
    expect(interpolar("{{a}} e {{a}} e {{b}}", { a: 0 })).toBe("0 e 0 e ");
    expect(traduzir("es-419", catalogo, "sync.ola", "Olá, {{nome}}", { nome: "Ana {{x}}" })).toBe("Hola, Ana {{x}}");
  });

  it("singular e plural pelo idioma; em português só o 1 é singular, como sempre foi", () => {
    expect([0, 1, 2].map((count) => traduzir("es-419", catalogo, "sync.itens", formas, { count }))).toEqual(["0 registros nuevos", "1 registro nuevo", "2 registros nuevos"]);
    expect([0, 1, 2].map((count) => traduzir("pt-BR", null, "sync.itens", formas, { count }))).toEqual(["0 registros", "1 registro", "2 registros"]);
    expect(categoriaDePlural("codigo-invalido", 1)).toBe("one");
  });

  it("espanhol com milhões cai em _other quando não há _many", () => {
    expect(traduzir("es-419", catalogo, "sync.itens", formas, { count: 1000000 })).toBe("1000000 registros nuevos");
  });

  it("tradução ausente: mostra o português, nunca a chave, e avisa quem confere", () => {
    const aoFaltar = vi.fn();
    expect(traduzir("en-US", { sync: {} }, "sync.itens", formas, { count: 2 }, aoFaltar)).toBe("2 registros");
    expect(traduzir("en-US", {}, "outro.nada", "Texto", undefined, aoFaltar)).toBe("Texto");
    expect(aoFaltar.mock.calls.map(([c]) => c)).toEqual(["sync.itens", "outro.nada"]);
  });
});

describe("troca de idioma", () => {
  it("sem provedor montado sai português; a troca carrega o catálogo antes e muda o lang do documento", async () => {
    expect(t("settings.conta", "Conta")).toBe("Conta");
    expect(await trocarIdioma("en-US")).toBe(true);
    expect(t("settings.conta", "Conta")).toBe("Account");
    expect(document.documentElement.getAttribute("lang")).toBe("en-US");
    expect(await trocarIdioma("es-419")).toBe(true);
    expect(t("settings.conta", "Conta")).toBe("Cuenta");
    expect(lerPreferenciasRegionais().idioma).toBe("es-419");
    await trocarIdioma("pt-BR");
    expect(t("settings.conta", "Conta")).toBe("Conta");
    expect(document.documentElement.getAttribute("lang")).toBe("pt-BR");
  });

  it("o último pedido vale, mesmo que o anterior chegue depois", async () => {
    await Promise.all([aplicarIdioma("en-US"), aplicarIdioma("es-419"), aplicarIdioma("pt-BR")]);
    expect(idiomaAtual()).toBe("pt-BR");
  });

  it("a árvore é redesenhada, inclusive o texto que vem de função comum", async () => {
    const regra = () => t("settings.sair", "Sair");
    const Tela = () => <p data-testid="tela">{regra()}</p>;
    const Seletor = () => <span data-testid="idioma">{useIdioma().idioma}</span>;
    render(<><Seletor /><RaizDoIdioma><Tela /></RaizDoIdioma></>);
    expect(screen.getByTestId("tela").textContent).toBe("Sair");
    await act(async () => { await trocarIdioma("en-US"); });
    expect(screen.getByTestId("tela").textContent).toBe("Sign out");
    expect(screen.getByTestId("idioma").textContent).toBe("en-US");
  });

  it("na abertura: português não espera nada; outro idioma devolve a espera; outra pessoa troca sozinho", async () => {
    expect(iniciarIdioma()).toBeNull();
    window.localStorage.setItem(CHAVE_REGIONAL, JSON.stringify({ v: 1, ultima: "org:ana", pessoas: { "org:ana": { idioma: "en-US" }, "org:luis": { idioma: "es-419" } } }));
    await iniciarIdioma();
    expect(idiomaAtual()).toBe("en-US");
    usarPessoaRegional("org:luis");
    await waitFor(() => expect(idiomaAtual()).toBe("es-419"));
    usarPessoaRegional("org:nova-pessoa");
    await waitFor(() => expect(idiomaAtual()).toBe("pt-BR"));
  });
});

describe("preferências por pessoa no aparelho", () => {
  it("padrão, valor desconhecido e conteúdo estragado", () => {
    expect(lerPreferenciasRegionais()).toEqual(PREFERENCIAS_PADRAO);
    expect(salvarPreferenciaRegional("idioma", "fr-FR").idioma).toBe("pt-BR");
    for (const ruim of ["{", "[]", '{"pessoas":[]}', '{"ultima":"a","pessoas":{"a":{"idioma":7,"relogio":"24","extra":1}}}']) {
      window.localStorage.setItem(CHAVE_REGIONAL, ruim);
      expect(lerPreferenciasRegionais().idioma).toBe("pt-BR");
    }
    expect(lerPreferenciasRegionais().relogio).toBe("24");
  });

  it("cada pessoa tem a sua; quem entra não herda a de quem saiu", () => {
    usarPessoaRegional(chaveDaPessoa("org1", "ana"));
    salvarPreferenciaRegional("idioma", "en-US");
    usarPessoaRegional(chaveDaPessoa("org1", "bia"));
    expect(lerPreferenciasRegionais().idioma).toBe("pt-BR");
    salvarPreferenciaRegional("relogio", "12");
    usarPessoaRegional(chaveDaPessoa("org2", "ana"));
    expect(lerPreferenciasRegionais()).toEqual(PREFERENCIAS_PADRAO);
    usarPessoaRegional(chaveDaPessoa("org1", "ana"));
    expect(lerPreferenciasRegionais()).toMatchObject({ idioma: "en-US", relogio: "auto" });
  });

  it("sair não muda nada: a próxima abertura começa com a última pessoa", () => {
    usarPessoaRegional("org1:ana");
    salvarPreferenciaRegional("idioma", "es-419");
    usarPessoaRegional(chaveDaPessoa(null, undefined));
    expect(lerPreferenciasRegionais().idioma).toBe("es-419");
    reiniciarPreferenciasRegionais();
    expect(lerPreferenciasRegionais().idioma).toBe("es-419");
  });

  it("trocar de empresa não mexe: a chave é da organização e da pessoa", () => {
    expect(chaveDaPessoa("org1", "ana")).toBe("org1:ana");
    const fonte = readFileSync("src/lib/regional/preferencias.js", "utf8");
    expect(fonte).not.toMatch(/empresa_selecionada|empresaSelecionada/);
    expect(readFileSync("src/lib/empresa/trocarEmpresa.js", "utf8")).not.toMatch(/mk-regional|preferencias"/);
  });

  it("aparelho compartilhado: guarda no máximo as últimas pessoas", () => {
    for (let i = 0; i < LIMITE_DE_PESSOAS + 5; i += 1) {
      usarPessoaRegional(`org:p${i}`);
      salvarPreferenciaRegional("idioma", "en-US");
    }
    const g = JSON.parse(window.localStorage.getItem(CHAVE_REGIONAL) ?? "{}");
    expect(Object.keys(g.pessoas)).toHaveLength(LIMITE_DE_PESSOAS);
    expect(g.pessoas["org:p0"]).toBeUndefined();
    expect(g.pessoas[`org:p${LIMITE_DE_PESSOAS + 4}`]).toBeTruthy();
  });

  it("sem armazenamento a escolha vale nesta abertura", () => {
    const cheio = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("cheio"); });
    salvarPreferenciaRegional("idioma", "en-US");
    expect(lerPreferenciasRegionais().idioma).toBe("en-US");
    cheio.mockRestore();
  });

  it("os idiomas da preferência são os do seletor", () => {
    const linhas = categoriasVisiveis({ administrador: false, temaPreferencia: "sistema", idioma: "es-419", naoEnviados: 0, versao: null }).find((c) => c.categoria.id === "regiao")?.linhas ?? [];
    expect(linhas.map((l) => l.id)).toEqual(IDIOMAS.map((i) => `idioma:${i.id}`));
    expect(linhas.filter((l) => l.marcado).map((l) => l.titulo)).toEqual(["Español (Latinoamérica)"]);
  });
});

describe("offline", () => {
  it("cada catálogo é um pedaço do próprio pacote, sem endereço externo", () => {
    const fonte = readFileSync("src/lib/i18n/index.js", "utf8");
    expect(fonte).toContain('import("./catalogos/en-US.js")');
    expect(fonte).toContain('import("./catalogos/es-419.js")');
    expect(fonte).not.toMatch(/fetch\(|https?:/);
    expect(readdirSync("src/lib/i18n/catalogos/en-US")).toEqual(readdirSync("src/lib/i18n/catalogos/pt-BR"));
  });

  it("a fila de envio não lê o idioma nem a preferência", () => {
    for (const nome of readdirSync("src/lib/offline/sincronizacao").filter((n) => n.endsWith(".js"))) {
      expect(readFileSync(`src/lib/offline/sincronizacao/${nome}`, "utf8"), nome).not.toMatch(/lerPreferenciasRegionais|idiomaAtual/);
    }
  });
});
