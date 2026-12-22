/**
 * D-PROD-570 — padrão do iPhone nas peças do cadastro Base1 (auditoria visual, itens 8, 11, 14 e 15).
 *  I8:  campos de data e hora pelas peças do sistema (`B1DatePicker`, `B1HoraPicker`), não o campo solto do navegador.
 *  I11: superfícies flutuantes com fundo opaco, sem o desfoque de vidro.
 *  I14: as peças de `src/components/cadastro/base1` pegam os ícones da biblioteca única (R17), com o mesmo desenho.
 *  I15: o "não" das janelas de confirmação não se chama "Voltar".
 */
import React from "react";
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { render, cleanup, fireEvent } from "@testing-library/react";
import * as Lucide from "lucide-react";
import {
  ICONE_DA_ACAO,
  ICONE_DO_CONTROLE,
  ICONE_DO_STATUS,
  SF_DA_CLASSE,
  SF_DO_ICONE_WEB,
} from "@/lib/icones/iconesDoSistema";
import B1HoraPicker from "@/components/cadastro/base1/B1HoraPicker";
import { CampoTexto } from "@/components/gestao/GestaoFormParts";
import { semTraducao } from "./helpers/semTraducao";

const ler = (/** @type {string} */ p) => semTraducao(readFileSync(join(process.cwd(), p), "utf8"));
const PASTA_BASE1 = "src/components/cadastro/base1";

afterEach(() => cleanup());

describe("I14 — ícones das peças Base1 vêm da biblioteca única", () => {
  it("nenhum arquivo da pasta base1 importa do lucide-react", () => {
    const arquivos = readdirSync(join(process.cwd(), PASTA_BASE1)).filter((f) => /\.(jsx?|tsx?)$/.test(f));
    expect(arquivos.length).toBeGreaterThan(20);
    for (const f of arquivos) expect(ler(`${PASTA_BASE1}/${f}`), f).not.toMatch(/from\s+["']lucide-react["']/);
  });

  it("as peças dos controles têm desenho da web e símbolo do iPhone, e o desenho é o de antes", () => {
    for (const [id, c] of Object.entries(ICONE_DO_CONTROLE)) {
      expect(c.web, id).toBeTruthy();
      expect(typeof c.sf, id).toBe("string");
    }
    expect(ICONE_DO_CONTROLE.marcado.web).toBe(Lucide.Check);
    expect(ICONE_DO_CONTROLE.setaAbaixo.web).toBe(Lucide.ChevronDown);
    expect(ICONE_DO_CONTROLE.anterior.web).toBe(Lucide.ChevronLeft);
    expect(ICONE_DO_CONTROLE.seguinte.web).toBe(Lucide.ChevronRight);
    expect(ICONE_DO_CONTROLE.arrastar.web).toBe(Lucide.GripVertical);
    expect(ICONE_DA_ACAO.maisOpcoes.web).toBe(Lucide.MoreHorizontal);
    expect(ICONE_DA_ACAO.escolherData.web).toBe(Lucide.Calendar);
    expect(ICONE_DA_ACAO.limparBusca.web).toBe(Lucide.SearchX);
    expect(ICONE_DA_ACAO.acoesRapidas.web).toBe(Lucide.Zap);
    expect(ICONE_DO_STATUS.campoInvalido.web).toBe(Lucide.CircleAlert);
    for (const id of ["escolherData", "limparBusca", "mostrarFiltros", "recolherFiltros", "carregarMais", "verCartoes", "layoutDosCartoes", "autoAjustarColuna", "congelarColunas", "restaurarPadrao", "acoesRapidas", "recolherPainel", "abrirPainel", "ordenar", "ordenarCrescente", "ordenarDecrescente", "ordenarAZ", "ordenarZA"]) {
      const c = ICONE_DA_ACAO[/** @type {keyof typeof ICONE_DA_ACAO} */ (id)];
      expect(c?.web, id).toBeTruthy();
      expect(typeof c?.sf, id).toBe("string");
    }
  });

  it("os símbolos que o iPhone já recebia não mudam; as setas novas ganham o seu", () => {
    expect(SF_DA_CLASSE["lucide-chevron-left"]).toBe("chevron.left");
    expect(SF_DA_CLASSE["lucide-arrow-left"]).toBe("chevron.left");
    expect(SF_DA_CLASSE["lucide-check"]).toBe("checkmark");
    expect(SF_DA_CLASSE["lucide-x"]).toBe("xmark");
    expect(SF_DA_CLASSE["lucide-layout-grid"]).toBe("square.grid.2x2");
    expect(SF_DO_ICONE_WEB.FilterX).toBe("xmark.circle");
    expect(SF_DA_CLASSE["lucide-chevron-right"]).toBe("chevron.right");
    expect(SF_DA_CLASSE["lucide-chevrons-left"]).toBe("chevron.left.2");
  });
});

describe("I8 — data e hora pelas peças do sistema", () => {
  it("a hora do prazo da tarefa usa o B1HoraPicker, não um campo de hora solto", () => {
    const src = ler("src/components/mapa/FormularioTarefaMapa.jsx");
    expect(src).not.toMatch(/type="time"/);
    expect(src).toMatch(/<B1HoraPicker[^\n]*aria-label="Hora do prazo"/);
  });

  it("o B1HoraPicker leva o rótulo ao campo e devolve a hora escolhida", () => {
    /** @type {string[]} */
    const valores = [];
    const { getByLabelText } = render(<B1HoraPicker value="08:30" onChange={(v) => valores.push(v)} aria-label="Hora do prazo" />);
    const campo = /** @type {HTMLInputElement} */ (getByLabelText("Hora do prazo"));
    expect(campo.value).toBe("08:30");
    fireEvent.change(campo, { target: { value: "14:00" } });
    expect(valores).toEqual(["14:00"]);
  });

  it("a data de nascimento do parceiro passa pelo B1DatePicker (nenhum campo de data do navegador)", () => {
    expect(ler("src/components/gestao/FormularioParceiro.jsx")).toMatch(/CampoTexto\s+label="Data de nascimento"[\s\S]{0,40}type="date"/);
    const { container } = render(<CampoTexto label="Data de nascimento" type="date" value="1990-05-04" onChange={() => {}} max="2026-12-12" />);
    expect(container.querySelector('input[type="date"]')).toBeNull();
    expect(container.querySelector('input[type="hidden"]')?.getAttribute("value")).toBe("1990-05-04");
  });
});

describe("I15 — o não da confirmação não é Voltar", () => {
  it("importação de áreas e exclusão do cocho", () => {
    const importar = ler("src/components/mapa/importacaoAreas/ImportarAreasDialog.jsx");
    const cocho = ler("src/components/suplementacao/CancelarLancamentoCocho.jsx");
    for (const src of [importar, cocho]) expect(src).not.toMatch(/textoCancelar:\s*"Voltar"/);
    expect(importar.match(/textoCancelar:\s*"Cancelar"/g)?.length).toBe(2);
    // D-PROD-268: a exclusão do cocho não fala em "cancelar" na tela.
    expect(cocho).toMatch(/textoCancelar:\s*"Continuar aqui"/);
  });
});

describe("I11 — superfícies flutuantes sem vidro", () => {
  it("o fundo é o token opaco e o desfoque fica desligado", () => {
    const unificado = ler("src/styles/mk-unificado.css");
    const regra = unificado.match(/\.mk-map-filter-sheet\):not\(#mk-padrao\) \{([^}]*)\}/);
    expect(regra).toBeTruthy();
    const corpo = /** @type {RegExpMatchArray} */ (regra)[1];
    expect(corpo).toMatch(/background: var\(--mk-glass-bg\)/);
    expect(corpo).toMatch(/(?<!-webkit-)backdrop-filter: none;/);
    expect(corpo).not.toMatch(/blur\(/);
    const lista = ler("src/styles/base1-design.css").match(/body\.b1-tela \.mk-sel-pop\.b1-lista-pop:not\(#mk-padrao\)\{([^}]*)\}/);
    expect(lista?.[1]).toMatch(/backdrop-filter:none/);
    expect(lista?.[1]).not.toMatch(/blur\(/);
  });
});
