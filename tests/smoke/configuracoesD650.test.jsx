/**
 * D-PROD-650 — central de configurações (Sistema, etapa 3). D-PROD-729: só o que é da pessoa e do aparelho; a conta
 * fica no menu do nome e o que é da empresa, no módulo Administração.
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, render, screen, fireEvent, cleanup, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { readFileSync } from "node:fs";
import { categoriaPedida, categoriasVisiveis, CATEGORIAS_DE_CONFIGURACAO } from "@/lib/configuracoes/categorias";

const estado = vi.hoisted(() => ({ usuario: { id: "u1", nome: "Ana", administrador_fazenda: false }, trocar: vi.fn() }));
vi.mock("@/services/sessionService", () => ({
  getCurrentUser: async () => estado.usuario,
  ehAdministrador: (u) => u?.administrador_fazenda === true,
}));
vi.mock("@/lib/tema", () => ({ useTema: () => ({ preferencia: "escuro", trocar: estado.trocar }) }));
vi.mock("@/hooks/useFilaDeEnvio", () => ({ useFilaDeEnvio: () => ({ aguardando: 2, atencao: 0 }) }));
vi.mock("@/lib/app/atualizacaoAutomatica", () => ({ EVENTO_APP_ATUALIZADO: "x", versaoDoApp: async () => ({ apk: null, pacote: "abcdef123" }) }));
const abrirDadosOffline = vi.hoisted(() => vi.fn());
vi.mock("@/components/offline/DadosOffline", () => ({ abrirDadosOffline }));
const abrirPaginaPublica = vi.hoisted(() => vi.fn(async () => {}));
vi.mock("@/lib/nativo/abrirPaginaPublica", () => ({ abrirPaginaPublica }));
vi.mock("@/components/cadastro/CadastroWorkspace", () => ({ default: ({ title, children }) => <div><h1>{title}</h1>{children}</div> }));

const ctx = (administrador = false) => ({ administrador, temaPreferencia: "sistema", naoEnviados: 0, versao: "Versão 1.0.10" });

describe("D-PROD-650 registro das categorias", () => {
  it("ids estáveis e únicos", () => {
    const ids = CATEGORIAS_DE_CONFIGURACAO.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(["aparencia", "regiao", "sincronizacao", "ajuda"]);
  });

  it("D-PROD-729: as mesmas categorias para todos, sem repetir Minha conta nem as telas da Administração", () => {
    const destinos = (/** @type {boolean} */ adm) => categoriasVisiveis(ctx(adm)).flatMap((c) => c.linhas.map((l) => l.destino)).filter(Boolean);
    expect(categoriasVisiveis(ctx(true)).map((c) => c.categoria.id)).toEqual(categoriasVisiveis(ctx(false)).map((c) => c.categoria.id));
    for (const tela of ["MinhaConta", "Empresa", "ConfiguracoesGerais", "Usuarios", "Permissoes"]) expect(destinos(true), tela).not.toContain(tela);
  });

  it("categoria pedida só vale se a pessoa a vê", () => {
    const visiveis = categoriasVisiveis(ctx(false));
    expect(categoriaPedida("aparencia", visiveis)).toBe("aparencia");
    expect(categoriaPedida("fazenda", visiveis)).toBeNull();
    expect(categoriaPedida("inventada", visiveis)).toBeNull();
    expect(categoriaPedida(null, visiveis)).toBeNull();
  });

  it("sem versão, sem a linha Sobre o MAIKE", () => {
    const ajuda = categoriasVisiveis({ ...ctx(), versao: null }).find((c) => c.categoria.id === "ajuda");
    expect(ajuda?.linhas.map((l) => l.id)).not.toContain("versao");
  });
});

describe("D-PROD-650 tela Configurações", () => {
  beforeEach(() => {
    estado.usuario = { id: "u1", nome: "Ana", administrador_fazenda: false };
    estado.trocar.mockReset();
  });
  afterEach(cleanup);

  const montar = async (endereco = "/configuracoes") => {
    const { default: Configuracoes } = await import("@/pages/Configuracoes");
    render(
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <MemoryRouter initialEntries={[endereco]}>
          <Routes>
            <Route path="/configuracoes" element={<Configuracoes />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    );
    // espera a leitura da versão e do usuário terminarem antes de tocar
    await screen.findByTestId("configuracao-versao");
    await waitFor(() => expect(screen.getByTestId("configuracoes-aparencia")).toBeTruthy());
  };

  it("mostra as categorias do usuário comum, com o tema marcado e a fila", async () => {
    await montar();
    expect(await screen.findByTestId("configuracoes-aparencia")).toBeTruthy();
    expect(screen.queryByTestId("configuracoes-fazenda")).toBeNull();
    expect(screen.getByTestId("configuracao-tema:escuro").getAttribute("aria-checked")).toBe("true");
    expect(screen.getByTestId("configuracao-sincronizacao").textContent).toContain("Aguardando envio (2)");
    await waitFor(() => expect(screen.getByTestId("configuracao-versao").textContent).toContain("Versão abcdef1"));
  });

  it("cada linha faz o que diz", async () => {
    await montar();
    fireEvent.click(await screen.findByTestId("configuracao-tema:claro"));
    expect(estado.trocar).toHaveBeenCalledWith("claro");
    fireEvent.click(screen.getByTestId("configuracao-sincronizacao"));
    expect(abrirDadosOffline).toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("configuracao-legal:termos"));
    expect(abrirPaginaPublica).toHaveBeenCalledWith("termos");
  });

  it("D-PROD-653: Relatar um problema abre a folha e só libera o e-mail com título e descrição", async () => {
    await montar();
    fireEvent.click(screen.getByTestId("configuracao-relatar-problema"));
    const enviar = await screen.findByTestId("relato-enviar");
    expect(enviar.hasAttribute("disabled")).toBe(true);
    fireEvent.change(screen.getByTestId("relato-titulo"), { target: { value: "Lista não abre" } });
    fireEvent.change(screen.getByTestId("relato-descricao"), { target: { value: "Toquei e nada aconteceu" } });
    expect(screen.getByTestId("relato-enviar").hasAttribute("disabled")).toBe(false);
    expect(screen.getByTestId("relato-diagnostico").textContent).toContain("Registros aguardando envio: 2");
  });

  it("D-PROD-710: a troca de idioma é uma escolha única e redesenha a tela no idioma novo", async () => {
    await montar();
    const { idiomaAtual, trocarIdioma } = await import("@/lib/i18n");
    const portugues = await screen.findByTestId("configuracao-idioma:pt-BR");
    expect(portugues.getAttribute("role")).toBe("radio");
    expect(portugues.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(screen.getByTestId("configuracao-idioma:en-US"));
    await waitFor(() => expect(idiomaAtual()).toBe("en-US"));
    await waitFor(() => expect(screen.getByTestId("configuracao-idioma:en-US").getAttribute("aria-checked")).toBe("true"));
    expect(screen.getByTestId("configuracoes-regiao").textContent).toContain("Language and region");
    await act(async () => { await trocarIdioma("pt-BR"); });
    window.localStorage.removeItem("mk-regional");
  });

  it("D-PROD-729: o administrador não vê Fazenda nem Administração aqui, e o endereço antigo abre a tela no começo", async () => {
    estado.usuario = { id: "u2", nome: "Adm", administrador_fazenda: true };
    await montar("/configuracoes?categoria=fazenda");
    expect(screen.queryByTestId("configuracoes-fazenda")).toBeNull();
    expect(screen.queryByTestId("configuracoes-administracao")).toBeNull();
  });

  it("registrada no escopo, nas páginas e no menu da conta", () => {
    expect(JSON.parse(readFileSync("config/mapa-manejo-scope.json", "utf8")).allowedPages).toContain("Configuracoes");
    expect(readFileSync("src/pages.config.js", "utf8")).toContain('"Configuracoes": Configuracoes');
    expect(readFileSync("src/Layout.jsx", "utf8")).toContain(`navigate(createPageUrl("Configuracoes")`);
  });
});

describe("D-PROD-652 fuso só para o administrador", () => {
  it("Empresa: só o administrador recebe o botão de salvar o fuso", () => {
    const empresa = readFileSync("src/pages/Empresa.jsx", "utf8");
    expect(empresa).toContain("onSalvarFuso={podeTrocarFuso ? salvarFuso : undefined}");
    expect(empresa).toContain("const podeTrocarFuso = ehAdministrador(usuarioAtual);");
  });
});
