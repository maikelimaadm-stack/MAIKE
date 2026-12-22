/**
 * Limpeza técnica do Base1 (sem visual novo):
 *  - o breakpoint do celular vem de `CONSULTA_DO_CELULAR` (`src/lib/base1/modeloMobile.js`) em todo lugar do Base1;
 *  - a grade troca as colunas congeladas do celular quando a tela muda de largura (`useCelular` assina a consulta);
 *  - código morto removido (diálogo de colunas legado, `CheckRow`, componente padrão de `CadastroFormField`).
 */
import React from "react";
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import Base1Grid from "@/components/cadastro/base1/Base1Grid";
import { useCelular } from "@/components/common/MobileSheet";
import { CONSULTA_DO_CELULAR, LARGURA_DO_CELULAR } from "@/lib/base1/modeloMobile";
import * as CadastroFormField from "@/components/cadastro/base1/CadastroFormField";

const ler = (/** @type {string} */ p) => readFileSync(join(process.cwd(), p), "utf8");

// ---- matchMedia controlável: a largura da janela decide `matches`; os ouvintes disparam quando ela muda ----
let largura = 1280;
/** @type {Set<(e: object) => void>} */
let ouvintes = new Set();
const matchMediaOriginal = window.matchMedia;

function matchMediaFalso(/** @type {string} */ consulta) {
  const m = /\(max-width:\s*(\d+)px\)/.exec(consulta);
  const mq = {
    media: consulta,
    get matches() {
      return m ? largura <= Number(m[1]) : false;
    },
    onchange: null,
    addEventListener: (/** @type {string} */ tipo, /** @type {(e: object) => void} */ fn) => {
      if (tipo === "change") ouvintes.add(fn);
    },
    removeEventListener: (/** @type {string} */ tipo, /** @type {(e: object) => void} */ fn) => {
      if (tipo === "change") ouvintes.delete(fn);
    },
    addListener: (/** @type {(e: object) => void} */ fn) => ouvintes.add(fn),
    removeListener: (/** @type {(e: object) => void} */ fn) => ouvintes.delete(fn),
    dispatchEvent: () => false,
  };
  return mq;
}

/** Muda a largura e avisa os ouvintes, como o navegador faz ao girar o aparelho ou redimensionar a janela. */
function mudarLargura(/** @type {number} */ n) {
  largura = n;
  act(() => {
    for (const fn of [...ouvintes]) fn({});
  });
}

beforeEach(() => {
  largura = 1280;
  ouvintes = new Set();
  window.matchMedia = /** @type {any} */ (matchMediaFalso);
});

afterEach(() => {
  cleanup();
  window.matchMedia = matchMediaOriginal;
});

const COLUNAS = [
  { key: "nome", label: "Nome" },
  { key: "codigo", label: "Código" },
  { key: "tipo", label: "Tipo" },
  { key: "unidade", label: "Unidade" },
  { key: "saldo", label: "Saldo" },
  { key: "obs", label: "Observação" },
];
const LINHAS = [
  { id: 1, nome: "Sal", codigo: "A1", tipo: "Mineral", unidade: "kg", saldo: "10", obs: "x" },
  { id: 2, nome: "Milho", codigo: "B2", tipo: "Grão", unidade: "kg", saldo: "20", obs: "y" },
];

/** Colunas congeladas (com a seleção de fora) no cabeçalho da grade. */
const congeladasNoCabecalho = () => document.querySelectorAll("thead th.is-frozen").length;

function Medidor() {
  const celular = useCelular();
  return <span data-testid="celular">{String(celular)}</span>;
}

describe("Base1 — breakpoint do celular e congelamento de colunas", () => {
  it("a grade recalcula as colunas congeladas quando a largura cruza o celular (ida e volta)", () => {
    render(
      <Base1Grid
        columns={COLUNAS}
        rows={LINHAS}
        selected={new Set()}
        onSelectClick={() => {}}
        onToggle={() => {}}
        onToggleAll={() => {}}
        onOpen={() => {}}
        frozen={3}
        referenceHeaders
        colunaSelecao
      />,
    );
    // computador: as 3 colunas pedidas ficam congeladas
    expect(congeladasNoCabecalho()).toBe(3);
    expect(document.querySelectorAll("thead th.is-frozen-anchor").length).toBe(1);

    // gira para o celular: só 1 coluna congelada, sem nova renderização manual
    mudarLargura(500);
    expect(congeladasNoCabecalho()).toBe(1);
    expect(document.querySelector("thead th.is-frozen")?.textContent).toContain("Nome");

    // volta para o computador
    mudarLargura(1280);
    expect(congeladasNoCabecalho()).toBe(3);
  });

  it("useCelular acompanha a consulta: true em 639 px, false em 640 px", () => {
    const { getByTestId } = render(<Medidor />);
    expect(getByTestId("celular").textContent).toBe("false");

    mudarLargura(LARGURA_DO_CELULAR);
    expect(getByTestId("celular").textContent).toBe("true");

    mudarLargura(LARGURA_DO_CELULAR + 1);
    expect(getByTestId("celular").textContent).toBe("false");
  });

  it("a consulta do celular é a mesma nos arquivos do Base1 (sem o literal 639 espalhado)", () => {
    expect(CONSULTA_DO_CELULAR).toBe(`(max-width: ${LARGURA_DO_CELULAR}px)`);
    expect(LARGURA_DO_CELULAR).toBe(639);

    for (const arquivo of [
      "src/hooks/useCadastroListaChromeState.js",
      "src/hooks/useCadastroCardsPrefs.js",
      "src/components/cadastro/base1/FiltrosRapidos.jsx",
      "src/components/cadastro/base1/Base1Grid.jsx",
    ]) {
      const fonte = ler(arquivo);
      expect(fonte, arquivo).not.toMatch(/max-width: 639px/);
      expect(fonte, arquivo).toMatch(/CONSULTA_DO_CELULAR|useCelular/);
    }
    expect(ler("src/hooks/useCadastroListaChromeState.js")).toContain("matchMedia(CONSULTA_DO_CELULAR)");
    expect(ler("src/hooks/useCadastroCardsPrefs.js")).toContain("matchMedia(CONSULTA_DO_CELULAR)");
    expect(ler("src/components/cadastro/base1/FiltrosRapidos.jsx")).toContain("matchMedia?.(CONSULTA_DO_CELULAR)");
    expect(ler("src/components/cadastro/base1/Base1Grid.jsx")).toContain("const celular = useCelular();");

    // só o corpo de useCelular muda; os outros literais de MobileSheet ficam como estavam
    expect(ler("src/components/common/MobileSheet.jsx")).toMatch(
      /export function useCelular\(\) \{\s*return useMediaQuery\(CONSULTA_DO_CELULAR\);\s*\}/,
    );
  });

  it("código morto removido: diálogo legado, CheckRow e componente padrão de CadastroFormField", () => {
    expect(existsSync(join(process.cwd(), "src/components/cadastro/base1/ConfiguracaoColunasLegacyDialog.jsx"))).toBe(false);
    expect(ler("src/components/cadastro/base1/CadastroBase1Grade.jsx")).not.toMatch(/ConfiguracaoColunasLegacyDialog/);

    expect(ler("src/components/cadastro/base1/Base1Ui.jsx")).not.toMatch(/CheckRow/);
    expect(ler("src/components/cadastro/base1/Base1Ui.jsx")).toMatch(/export function MgCheck/);

    expect(ler("src/components/cadastro/base1/CadastroFormField.jsx")).not.toMatch(/export default function/);
    expect(CadastroFormField.default).toBeUndefined();
    for (const nome of ["CADASTRO_INPUT_CLS", "CADASTRO_SELECT_CLS", "CADASTRO_AC_INPUT_CLS", "CADASTRO_TEXTAREA_CLS"]) {
      expect(typeof CadastroFormField[nome], nome).toBe("string");
    }
  });
});
