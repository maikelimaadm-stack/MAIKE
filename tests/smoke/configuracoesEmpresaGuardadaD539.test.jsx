/**
 * D-PROD-539 — Configurações Gerais carregando e empresa guardada que sumiu da lista.
 *
 *  - Configurações Gerais: enquanto o usuário não chega, mostra "Carregando…" (antes o
 *    administrador via "Acesso restrito" piscando); sem consulta morta de permissões; o
 *    texto do MISTO não manda mais cadastrar ícone do tipo Lote (D-PROD-191).
 *  - Layout: empresa guardada que não está na lista lida do servidor vira a primeira da
 *    lista; sem internet a seleção guardada fica.
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, waitFor, act, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { readFileSync } from "node:fs";

let resolverUsuario = null;
const ADMIN = { id: "u-adm", login: "adm", email: "adm", nome: "Adm", administrador_fazenda: true };
const listEmpresasMock = vi.fn();

vi.mock("@/apis/_core/nativeHttpClient.js", () => ({
  nativeRequest: vi.fn(async () => []),
}));
vi.mock("@/services/sessionService", async (importOriginal) => {
  const real = await importOriginal();
  return {
    ...real,
    getCurrentUser: () =>
      resolverUsuario
        ? new Promise((resolve) => {
            resolverUsuario.atual = resolve;
          })
        : Promise.resolve(ADMIN),
    getCachedUser: () => ADMIN,
  };
});
vi.mock("@/services/empresaService", async (importOriginal) => ({
  ...(await importOriginal()),
  listEmpresas: (...a) => listEmpresasMock(...a),
}));
vi.mock("@/services/mapaCacheService", () => ({
  getMapaCachedData: () => Promise.resolve([]),
  refreshMapaCacheEntry: () => Promise.resolve([]),
  updateMapaCachedData: () => Promise.resolve([]),
  warmMapaCache: () => Promise.resolve(),
  CACHE_KEYS: [],
}));
vi.mock("@/components/configuracoes/GerenciadorIcones", () => ({
  default: () => <div data-testid="gerenciador-icones" />,
}));

const EMPRESAS = [
  { id: "e1", nome: "Fazenda Um" },
  { id: "e2", nome: "Fazenda Dois" },
];

const novoClient = () => new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });

const definirOnline = (valor) => {
  Object.defineProperty(window.navigator, "onLine", { value: valor, configurable: true });
};

beforeEach(() => {
  cleanup();
  localStorage.clear();
  resolverUsuario = null;
  listEmpresasMock.mockReset();
  listEmpresasMock.mockResolvedValue(EMPRESAS);
  definirOnline(true);
});
afterEach(() => definirOnline(true));

describe("D-PROD-539 — Configurações Gerais", () => {
  it("mostra Carregando… até o usuário chegar, sem Acesso restrito piscando", async () => {
    resolverUsuario = { atual: null };
    const { default: ConfiguracoesGerais } = await import("@/pages/ConfiguracoesGerais");
    // D-PROD-575: a tela lê a fazenda selecionada (useEmpresaSelecionadaId → useAuth), como no app, dentro do AuthProvider.
    const { AuthProvider } = await import("@/lib/AuthContext");
    await act(async () => {
      render(
        <QueryClientProvider client={novoClient()}>
          <AuthProvider>
            <ConfiguracoesGerais />
          </AuthProvider>
        </QueryClientProvider>,
      );
    });
    expect(screen.getAllByText(/carregando/i).length).toBeGreaterThan(0);
    expect(screen.queryByText(/acesso restrito/i)).toBeNull();

    await act(async () => {
      resolverUsuario.atual(ADMIN);
    });
    expect(await screen.findByTestId("gerenciador-icones")).toBeTruthy();
    expect(screen.queryByText(/acesso restrito/i)).toBeNull();
  });

  it("não lê permissões à toa e não manda cadastrar ícone do tipo Lote", () => {
    const src = readFileSync("src/pages/ConfiguracoesGerais.jsx", "utf8");
    expect(src).not.toMatch(/listarPermissoes|permissaoDoUsuario|permissaoAtual/);
    expect(src).not.toMatch(/tipo Lote/);
  });
});

const renderLayout = async () => {
  const { default: Layout } = await import("@/Layout");
  const { AuthProvider } = await import("@/lib/AuthContext");
  const { BootSplashProvider } = await import("@/lib/bootSplashContext");
  await act(async () => {
    render(
      <MemoryRouter initialEntries={["/mapageral"]}>
        <QueryClientProvider client={novoClient()}>
          <AuthProvider>
            <BootSplashProvider>
              <Routes>
                <Route
                  path="*"
                  element={
                    <Layout currentPageName="MapaGeral">
                      <div data-testid="pagina" />
                    </Layout>
                  }
                />
              </Routes>
            </BootSplashProvider>
          </AuthProvider>
        </QueryClientProvider>
      </MemoryRouter>,
    );
  });
};

describe("D-PROD-539 — Layout: empresa guardada que sumiu", () => {
  it("lista do servidor sem a empresa guardada: troca para a primeira", async () => {
    localStorage.setItem("empresa_selecionada_id", "empresa-excluida");
    await renderLayout();
    await waitFor(() => expect(listEmpresasMock).toHaveBeenCalled());
    await waitFor(() => expect(localStorage.getItem("empresa_selecionada_id")).toBe("e1"));
  });

  it("empresa guardada que está na lista: fica", async () => {
    localStorage.setItem("empresa_selecionada_id", "e2");
    await renderLayout();
    await waitFor(() => expect(listEmpresasMock).toHaveBeenCalled());
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(localStorage.getItem("empresa_selecionada_id")).toBe("e2");
  });

  it("sem internet: a seleção guardada não é trocada pela cópia do aparelho", async () => {
    definirOnline(false);
    localStorage.setItem("empresa_selecionada_id", "offline-criada");
    await renderLayout();
    await waitFor(() => expect(listEmpresasMock).toHaveBeenCalled());
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(localStorage.getItem("empresa_selecionada_id")).toBe("offline-criada");
  });

  it("com internet, mas a lista veio da cópia do aparelho (a rede não respondeu): a guardada fica", async () => {
    const { registrarCopiaServida } = await import("@/lib/offline/copiasDoAparelho");
    listEmpresasMock.mockImplementation(async () => {
      registrarCopiaServida();
      return EMPRESAS;
    });
    localStorage.setItem("empresa_selecionada_id", "talvez-nova");
    await renderLayout();
    await waitFor(() => expect(listEmpresasMock).toHaveBeenCalled());
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(localStorage.getItem("empresa_selecionada_id")).toBe("talvez-nova");
  });

  it("a leitura da lista falhou: a guardada fica", async () => {
    listEmpresasMock.mockRejectedValue(new Error("falhou"));
    localStorage.setItem("empresa_selecionada_id", "e9");
    await renderLayout();
    await waitFor(() => expect(listEmpresasMock).toHaveBeenCalled());
    await act(async () => {
      await new Promise((r) => setTimeout(r, 50));
    });
    expect(localStorage.getItem("empresa_selecionada_id")).toBe("e9");
  });
});

describe("empresaParaGravar — qual empresa gravar (regra pura)", () => {
  it("carregando: nada muda; sem guardada: a primeira, ou o clienteId sem lista", async () => {
    const { empresaParaGravar } = await import("@/hooks/useEmpresaSelecionadaId");
    expect(empresaParaGravar({ guardada: null, empresas: EMPRESAS, listaDoServidor: true, carregando: true, clienteId: "c1" })).toBeNull();
    expect(empresaParaGravar({ guardada: null, empresas: EMPRESAS, listaDoServidor: false, carregando: false, clienteId: "c1" })).toBe("e1");
    expect(empresaParaGravar({ guardada: null, empresas: [], listaDoServidor: false, carregando: false, clienteId: "c1" })).toBe("c1");
    expect(empresaParaGravar({ guardada: null, empresas: [], listaDoServidor: false, carregando: false, clienteId: null })).toBeNull();
  });

  it("guardada fora da lista: troca só com a lista do servidor (excluída ou o clienteId gravado quando a lista veio vazia)", async () => {
    const { empresaParaGravar } = await import("@/hooks/useEmpresaSelecionadaId");
    expect(empresaParaGravar({ guardada: "c1", empresas: EMPRESAS, listaDoServidor: true, carregando: false, clienteId: "c1" })).toBe("e1");
    expect(empresaParaGravar({ guardada: "excluida", empresas: EMPRESAS, listaDoServidor: true, carregando: false, clienteId: "c1" })).toBe("e1");
    expect(empresaParaGravar({ guardada: "excluida", empresas: EMPRESAS, listaDoServidor: false, carregando: false, clienteId: "c1" })).toBeNull();
    expect(empresaParaGravar({ guardada: "e2", empresas: EMPRESAS, listaDoServidor: true, carregando: false, clienteId: "c1" })).toBeNull();
    // O servidor diz que não há empresa: a guardada que sumiu vira o clienteId; o clienteId guardado fica.
    expect(empresaParaGravar({ guardada: "excluida", empresas: [], listaDoServidor: true, carregando: false, clienteId: "c1" })).toBe("c1");
    expect(empresaParaGravar({ guardada: "c1", empresas: [], listaDoServidor: true, carregando: false, clienteId: "c1" })).toBeNull();
  });
});
