/**
 * Paginação Base1 — o celular não sobrescreve a preferência de itens por página do computador.
 *
 * Antes, o chrome chamava `onPageSizeChange(200)` ao abrir no celular e gravava 200 no localStorage.
 * Agora:
 *   1. No celular a preferência guardada não muda (fica 100 ou 300).
 *   2. No celular o tamanho efetivo é 200 quando a preferência é menor; 300/400/500 continuam.
 *   3. Voltar para a largura de computador vale de novo a preferência guardada.
 *   4. No computador, `setPageSize` grava e a próxima montagem lê o valor gravado.
 *   5. Os consumidores (rodapé e controlador do servidor) recebem o tamanho efetivo.
 */
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, cleanup, render, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import CadastroListaChrome from "@/components/cadastro/base1/CadastroListaChrome";
import { BASE1_LISTA_INTEGRADA_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import { useCadastroListaPagination } from "@/hooks/useCadastroListaPagination";
import { useCadastroListaFooter } from "@/hooks/useCadastroListaFooter";
import { useCadastroBase1Controller } from "@/hooks/useCadastroBase1Controller";

const STORAGE = "teste_paginacao_celular";
const CHAVE = `${STORAGE}_pageSize`;

// Largura da janela simulada; o matchMedia lê daqui e avisa quem estiver ouvindo (como o navegador faz).
let largura = 1280;
const ouvintes = new Set();

function simularMatchMedia() {
  vi.stubGlobal("matchMedia", (consulta) => {
    const max = /max-width:\s*(\d+)px/.exec(consulta);
    const min = /min-width:\s*(\d+)px/.exec(consulta);
    const casa = () => (max ? largura <= Number(max[1]) : min ? largura >= Number(min[1]) : false);
    return {
      media: consulta,
      get matches() {
        return casa();
      },
      addEventListener: (_evento, f) => ouvintes.add(f),
      removeEventListener: (_evento, f) => ouvintes.delete(f),
      addListener: () => {},
      removeListener: () => {},
    };
  });
}

/** Troca a largura da janela e dispara o aviso de mudança, como ao girar o celular ou redimensionar. */
function mudarLargura(w) {
  act(() => {
    largura = w;
    ouvintes.forEach((f) => f());
  });
}

/** Tela mínima com o hook e o chrome reais; `captura` guarda o último retorno do hook para os testes. */
function Tela({ captura }) {
  const pag = useCadastroListaPagination(STORAGE, "token");
  captura.current = pag;
  return (
    <CadastroListaChrome
      {...BASE1_LISTA_INTEGRADA_VISUAL.chrome}
      selectedCount={0}
      viewMode="table"
      onViewModeChange={vi.fn()}
      searchValue=""
      onSearchChange={vi.fn()}
      onSearchApply={vi.fn()}
      searchActive={false}
      searchPlaceholder="Buscar…"
      pageSize={pag.pageSize}
      onPageSizeChange={pag.setPageSize}
      hasMore
      onLoadMore={pag.loadMore}
      listados={pag.displayLimit}
      filtrados={1000}
      totais={1000}
    >
      <div>lista</div>
    </CadastroListaChrome>
  );
}

function montarTela() {
  const captura = { current: null };
  const r = render(<Tela captura={captura} />);
  return { ...r, captura };
}

beforeEach(() => {
  localStorage.clear();
  largura = 1280;
  ouvintes.clear();
  simularMatchMedia();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("celular não grava a preferência do computador", () => {
  it.each([100, 300])("com preferência %i guardada, abrir no celular não altera o localStorage", (pref) => {
    localStorage.setItem(CHAVE, String(pref));
    largura = 390;
    montarTela();
    expect(localStorage.getItem(CHAVE)).toBe(String(pref));
  });

  it("o chrome no celular não grava nada ao montar (sem preferência guardada, também não grava)", () => {
    largura = 390;
    montarTela();
    expect(localStorage.getItem(CHAVE)).toBeNull();
  });
});

describe("tamanho efetivo no celular", () => {
  it("preferência 100 → tamanho efetivo 200 e o 'carregar mais' soma 200", () => {
    localStorage.setItem(CHAVE, "100");
    largura = 390;
    const { captura } = montarTela();
    expect(captura.current.pageSize).toBe(200);
    expect(captura.current.displayLimit).toBe(200);
    act(() => captura.current.loadMore());
    expect(captura.current.displayLimit).toBe(400);
  });

  it("preferência 300 continua 300 no celular", () => {
    localStorage.setItem(CHAVE, "300");
    largura = 390;
    const { captura } = montarTela();
    expect(captura.current.pageSize).toBe(300);
    expect(captura.current.displayLimit).toBe(300);
  });
});

describe("voltar para o computador", () => {
  it("girar do celular para o computador vale de novo a preferência guardada", () => {
    localStorage.setItem(CHAVE, "100");
    largura = 390;
    const { captura } = montarTela();
    act(() => captura.current.loadMore());
    expect(captura.current.displayLimit).toBe(400);

    mudarLargura(1280);
    expect(captura.current.pageSize).toBe(100);
    expect(captura.current.displayLimit).toBe(100);
    expect(localStorage.getItem(CHAVE)).toBe("100");
  });

  it("ida e volta celular → computador com preferência 100 não muda o valor guardado", () => {
    localStorage.setItem(CHAVE, "100");
    largura = 1280;
    const { captura } = montarTela();
    mudarLargura(390);
    expect(captura.current.pageSize).toBe(200);
    mudarLargura(1280);
    expect(captura.current.pageSize).toBe(100);
    expect(captura.current.displayLimit).toBe(100);
    expect(localStorage.getItem(CHAVE)).toBe("100");
  });
});

describe("computador grava a preferência", () => {
  it("setPageSize no computador grava e a próxima montagem lê o valor", () => {
    largura = 1280;
    const primeira = montarTela();
    act(() => primeira.captura.current.setPageSize(300));
    expect(localStorage.getItem(CHAVE)).toBe("300");
    expect(primeira.captura.current.pageSize).toBe(300);
    primeira.unmount();

    const segunda = montarTela();
    expect(segunda.captura.current.pageSize).toBe(300);
    expect(segunda.captura.current.displayLimit).toBe(300);
  });

  it("valor fora da lista cai no padrão e é gravado como padrão", () => {
    largura = 1280;
    const { captura } = montarTela();
    act(() => captura.current.setPageSize(999));
    expect(localStorage.getItem(CHAVE)).toBe("100");
    expect(captura.current.pageSize).toBe(100);
  });
});

describe("consumidores recebem o tamanho efetivo", () => {
  it("rodapé incremental (useCadastroListaFooter) usa 200 no celular sem gravar", () => {
    localStorage.setItem(CHAVE, "100");
    largura = 390;
    const { result } = renderHook(() => useCadastroListaFooter(STORAGE, "token"));
    expect(result.current.chromeFooter.pageSize).toBe(200);
    expect(result.current.gradePaging.displayLimit).toBe(200);
    expect(localStorage.getItem(CHAVE)).toBe("100");
  });

  it("controlador Base1 pede ao servidor o limite efetivo (200) no celular e não grava", async () => {
    localStorage.setItem(CHAVE, "100");
    largura = 390;
    const fetchPage = vi.fn(async () => ({
      items: [],
      next_cursor: null,
      has_more: false,
      total: 0,
      limit: 200,
    }));
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrapper = ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(
      () =>
        useCadastroBase1Controller({
          storageKey: STORAGE,
          columnIds: ["a"],
          queryKey: ["teste", "paginacao"],
          fetchPage,
          duplicateLabelField: "nome",
          searchPlaceholder: "Buscar…",
          exportFileName: "t.csv",
          exportColumns: [],
          getExportFieldValue: () => "",
          getRecordTitle: () => "Novo",
          getRecordCode: () => undefined,
          getSearchHaystack: () => "",
          mapSearchSuggestion: () => ({ id: "x", label: "x" }),
          matchRowId: () => false,
          getRowId: (r) => r.id,
          findRowById: () => undefined,
          onSubmitRecord: vi.fn(),
          onRequestDeleteMutation: vi.fn(),
        }),
      { wrapper },
    );
    expect(result.current.chromeFooter.pageSize).toBe(200);
    await waitFor(() => expect(fetchPage).toHaveBeenCalled());
    expect(fetchPage.mock.calls[0][0].limit).toBe(200);
    expect(localStorage.getItem(CHAVE)).toBe("100");
  });
});
