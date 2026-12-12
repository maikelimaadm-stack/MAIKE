// @vitest-environment jsdom
/**
 * D-PROD-568 — padrão nativo do iPhone (relatório 08 e item 11 do 01).
 *   N1: o X das janelas `ui/dialog` tem o nome "Fechar" (em português), sem mudar o desenho.
 *   N2: no app do iPhone, `confirmar()`/`avisar()` abrem a caixa do sistema (vermelho ao excluir), não a janela da
 *       página; na web segue a janela da página, com o mesmo texto. App instalado de antes: a caixa do plugin.
 *   N3: o aviso de exclusão bloqueada e a exclusão do motor também vão para a caixa do sistema no iPhone.
 *   N4: vibração de erro e de atenção ao avisar.
 *   N5: Swift — letra do sistema com o tamanho de texto do aparelho no topo e no pop-up, ✓ à esquerda, sem
 *       `UIScreen.main`; a caixa do sistema com `.destructive`.
 *   N6: o menu da página com o ✓ na coluna da esquerda; alvos de toque de 44px; chave sem vidro; ícones da biblioteca.
 */
import fs from "node:fs";
import path from "node:path";
import React from "react";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const cap = { native: false, platform: "web", plugin: true };
const plugin = {
  recursos: vi.fn(async () => ({ lista: 1, esmaecer: 1, menu: 1, chave: 1, dialogo: 1 })),
  confirmar: vi.fn(async () => ({ confirmou: true })),
};
vi.mock("@capacitor/core", () => ({
  Capacitor: {
    isNativePlatform: () => cap.native,
    getPlatform: () => cap.platform,
    isPluginAvailable: () => cap.plugin,
  },
  registerPlugin: () => plugin,
}));
const Dialog = { confirm: vi.fn(async () => ({ value: true })), alert: vi.fn(async () => {}), prompt: vi.fn() };
vi.mock("@capacitor/dialog", () => ({ Dialog }));
const Haptics = { impact: vi.fn(async () => {}), selectionChanged: vi.fn(async () => {}), notification: vi.fn(async () => {}) };
vi.mock("@capacitor/haptics", () => ({
  Haptics,
  ImpactStyle: { Light: "LIGHT" },
  NotificationType: { Success: "SUCCESS", Error: "ERROR", Warning: "WARNING" },
}));

const { confirmar, confirmarExclusao, avisar, registrarHostDeAvisos } = await import("@/lib/maikeConfirmar");
const { conferirRecursosNativos } = await import("@/lib/nativo/abasNativasIos");
const { hapticaDoAviso } = await import("@/lib/nativo/hapticaIos");
const { Dialog: Janela, DialogContent, DialogTitle, DialogDescription } = await import("@/components/ui/dialog");
const { default: MaikeAvisosHost } = await import("@/components/common/MaikeAvisosHost");
const { emitDeleteDialog } = await import("@/lib/deleteDialogBus");
const { MenuSuspensoNaPagina } = await import("@/components/common/MenuSuspenso");

const ler = (/** @type {string} */ rel) => fs.readFileSync(path.join(process.cwd(), rel), "utf8");

const noIphone = async (/** @type {Record<string, number>} */ recursos = { dialogo: 1 }) => {
  cap.native = true;
  cap.platform = "ios";
  plugin.recursos.mockResolvedValueOnce(recursos);
  await conferirRecursosNativos();
};

beforeEach(() => {
  cap.native = false;
  cap.platform = "web";
  cap.plugin = true;
  vi.clearAllMocks();
});
afterEach(cleanup);

describe("N1 — o X das janelas em português", () => {
  it("o botão de fechar se chama Fechar, nunca Close", () => {
    render(
      <Janela open>
        <DialogContent>
          <DialogTitle>Janela</DialogTitle>
          <DialogDescription>Texto</DialogDescription>
        </DialogContent>
      </Janela>,
    );
    expect(screen.getByRole("button", { name: "Fechar" })).toBeTruthy();
    expect(screen.queryByText("Close")).toBeNull();
  });
});

describe("N2 — confirmar() e avisar() na caixa do sistema do iPhone", () => {
  it("iPhone: a caixa do sistema, com o botão vermelho na exclusão; a janela da página nem abre", async () => {
    await noIphone();
    const host = vi.fn(async () => false);
    const desliga = registrarHostDeAvisos(host);
    await expect(confirmarExclusao("Excluir o lote?")).resolves.toBe(true);
    expect(plugin.confirmar).toHaveBeenCalledWith({
      titulo: "Confirme a exclusão",
      mensagem: "Excluir o lote?",
      textoConfirmar: "Excluir",
      textoCancelar: "Cancelar",
      destrutivo: true,
      soInformar: false,
    });
    plugin.confirmar.mockResolvedValueOnce({ confirmou: false });
    await expect(confirmar({ descricao: "Enviar agora?" })).resolves.toBe(false);
    expect(plugin.confirmar).toHaveBeenLastCalledWith(expect.objectContaining({ titulo: "Confirmação", textoConfirmar: "Confirmar", destrutivo: false }));
    await avisar("Pronto", "Lote salvo.");
    expect(plugin.confirmar).toHaveBeenLastCalledWith(expect.objectContaining({ titulo: "Pronto", textoConfirmar: "Entendi", soInformar: true }));
    expect(host).not.toHaveBeenCalled();
    desliga();
  });

  it("app do iPhone de antes (sem a caixa no plugin): a caixa do plugin de diálogo, com o mesmo texto", async () => {
    await noIphone({ lista: 1 });
    const host = vi.fn(async () => false);
    const desliga = registrarHostDeAvisos(host);
    await expect(confirmarExclusao("Excluir?")).resolves.toBe(true);
    expect(plugin.confirmar).not.toHaveBeenCalled();
    expect(Dialog.confirm).toHaveBeenCalledWith(expect.objectContaining({ title: "Confirme a exclusão", okButtonTitle: "Excluir", cancelButtonTitle: "Cancelar" }));
    await avisar("Aviso", "Sem internet.");
    expect(Dialog.alert).toHaveBeenCalledWith(expect.objectContaining({ title: "Aviso", buttonTitle: "Entendi" }));
    expect(host).not.toHaveBeenCalled();
    desliga();
  });

  it("web e Android: a janela da página de sempre", async () => {
    const host = vi.fn(async () => true);
    const desliga = registrarHostDeAvisos(host);
    await expect(confirmarExclusao("Excluir?")).resolves.toBe(true);
    cap.native = true;
    cap.platform = "android";
    await expect(confirmar({ descricao: "Ok?" })).resolves.toBe(true);
    expect(host).toHaveBeenCalledTimes(2);
    expect(plugin.confirmar).not.toHaveBeenCalled();
    expect(Dialog.confirm).not.toHaveBeenCalled();
    desliga();
  });
});

describe("N3 — exclusão bloqueada e exclusão do motor", () => {
  it("iPhone: o aviso de exclusão bloqueada abre na caixa do sistema, sem a janela da página", async () => {
    await noIphone();
    render(<MaikeAvisosHost />);
    await act(async () => {
      emitDeleteDialog("Há lançamentos.");
    });
    expect(plugin.confirmar).toHaveBeenCalledWith(expect.objectContaining({ titulo: "Não é possível excluir", soInformar: true }));
    expect(screen.queryByText("Há lançamentos.")).toBeNull();
  });

  it("web: o mesmo aviso na janela da página", async () => {
    render(<MaikeAvisosHost />);
    await act(async () => {
      emitDeleteDialog("Há lançamentos.");
    });
    expect(screen.getByText("Há lançamentos.")).toBeTruthy();
    expect(plugin.confirmar).not.toHaveBeenCalled();
  });

  it("o motor dos cadastros confirma a exclusão na caixa do sistema no iPhone e esconde a janela da página", () => {
    const src = ler("src/components/cadastro/base1/CadastroBase1Screen.jsx");
    expect(src).toContain("confirmarNoIphone(pedido)");
    expect(src).toContain("open={c.deleteState.open && !noIphone}");
    expect(src).toMatch(/perigo: true/);
  });
});

describe("N4 — vibração ao avisar", () => {
  it("sucesso, erro e atenção vibram no iPhone; fora dele, nada", async () => {
    cap.platform = "ios";
    await hapticaDoAviso("success");
    await hapticaDoAviso("error");
    await hapticaDoAviso("warning");
    await hapticaDoAviso("info");
    expect(Haptics.notification.mock.calls.map((c) => c[0].type)).toEqual(["SUCCESS", "ERROR", "WARNING"]);
    cap.platform = "web";
    await hapticaDoAviso("error");
    expect(Haptics.notification).toHaveBeenCalledTimes(3);
  });
});

describe("N5 — o código nativo", () => {
  it("pop-up: altura e largura acompanham a letra, ✓ à esquerda, sem UIScreen.main", () => {
    const menu = ler("ios/App/App/MenuNativo.swift");
    expect(menu).toContain("rowHeight = UITableView.automaticDimension");
    expect(menu).toContain("adjustsFontForContentSizeCategory = true");
    expect(menu).toMatch(/UIFontMetrics\(forTextStyle: \.body\)\.scaledValue/);
    expect(menu).toContain('UIImage(systemName: "checkmark"');
    expect(menu).not.toContain("accessoryType = opcao.marcado ? .checkmark");
    expect(menu).not.toMatch(/UIScreen\.main/);
    expect(menu).not.toMatch(/rowHeight = alturaDaLinha|largura: CGFloat = 250/);
  });

  it("topo: título e subtítulo com a letra do sistema, sem tamanho fixo", () => {
    const topo = ler("ios/App/App/TopoNativo.swift");
    expect(topo).not.toMatch(/systemFont\(ofSize:/);
    expect(topo).not.toMatch(/SymbolConfiguration\(pointSize: 9/);
    expect(topo).toMatch(/UIFontMetrics\(forTextStyle: estilo\)\.scaledFont/);
    expect(topo).toContain("TopoDoSistema.letra(.headline");
    expect(topo).toContain("TopoDoSistema.letra(.caption1");
  });

  it("a caixa do sistema: método confirmar no plugin, anunciado em recursos, com .destructive", () => {
    const plug = ler("ios/App/App/NavegacaoNativa.swift");
    expect(plug).toContain('CAPPluginMethod(name: "confirmar", returnType: CAPPluginReturnPromise)');
    expect(plug).toMatch(/"dialogo": 1/);
    expect(plug).toContain("UIAlertController(");
    expect(plug).toContain("destrutivo ? .destructive : .default");
    const lista = ler("ios/App/App/ListaNativa.swift");
    expect(lista.match(/adjustsFontForContentSizeCategory = true/g)?.length).toBeGreaterThanOrEqual(4);
  });
});

describe("N6 — a web espelha", () => {
  const ITENS = [
    { id: "ver", titulo: "Ver", filhos: [
      { id: "tabela", titulo: "Tabela", simbolo: "tablecells", marcado: true },
      { id: "cards", titulo: "Cartões", simbolo: "list.bullet", marcado: false },
    ] },
    { id: "acoes", titulo: "", filhos: [{ id: "excluir", titulo: "Excluir", simbolo: "trash", destrutivo: true }] },
  ];

  it("menu com opção marcada: o ✓ na coluna da esquerda e o ícone à direita; sem marca, o ícone à esquerda", () => {
    const ancora = document.createElement("button");
    document.body.appendChild(ancora);
    const { unmount } = render(
      <MenuSuspensoNaPagina aberto aoFechar={() => {}} ancora={() => ancora} rotulo="Mais" itens={ITENS} aoEscolher={() => {}} testId="m" />,
    );
    const menu = screen.getByTestId("m");
    const tabela = within(menu).getByRole("menuitemradio", { name: "Tabela" });
    expect(tabela.firstElementChild?.querySelector(".mk-ms__marca")).not.toBeNull();
    expect(tabela.lastElementChild?.classList.contains("mk-ms__icone")).toBe(true);
    const cartoes = within(menu).getByRole("menuitemradio", { name: "Cartões" });
    expect(cartoes.firstElementChild?.childElementCount).toBe(0);
    unmount();
    render(
      <MenuSuspensoNaPagina aberto aoFechar={() => {}} ancora={() => ancora} rotulo="Mais" itens={[ITENS[1]]} aoEscolher={() => {}} testId="m2" />,
    );
    const excluir = within(screen.getByTestId("m2")).getByRole("menuitem", { name: "Excluir" });
    expect(excluir.firstElementChild?.querySelector("svg")).not.toBeNull();
    fireEvent.keyDown(screen.getByTestId("m2"), { key: "Escape" });
    ancora.remove();
  });

  it("alvos de toque de 44px no celular; a chave sem vidro no toque", () => {
    expect(ler("src/styles/mk-listas.css")).toMatch(/@media \(max-width: 767px\) \{ :root \{ --mk-list-row-height: 44px; \} \}/);
    const padrao = ler("src/styles/mk-listas-padrao.css");
    expect(padrao).toMatch(/\.mk-pesquisa-teclado__limpar:not\([^)]*\)::after \{\s*position: absolute;\s*inset: calc\(\(100% - 44px\) \/ 2\);/);
    expect(padrao).not.toMatch(/\.mk-menu-preso \.mg-b1-menuitem > span:first-child:not\([^)]*\) \{\s*order: 3/);
    expect(ler("src/styles/mk-toggles.css")).not.toMatch(/backdrop-filter|\.mk-chave__bola::after/);
  });

  it("ícones das ações padrão vêm da biblioteca única (R17)", () => {
    for (const rel of ["src/components/common/BotaoVoltar.jsx", "src/components/design-lab/DesignLab.jsx", "src/components/configuracoes/GerenciadorIcones.jsx"]) {
      const src = ler(rel);
      expect(src, rel).toContain("ICONE_DA_ACAO");
      expect(src, rel).not.toMatch(/\b(ChevronLeft|MoreHorizontal|Search|Edit2|Trash2|Upload|Plus)\b[^\n]*from ["']lucide-react["']/);
    }
  });
});
