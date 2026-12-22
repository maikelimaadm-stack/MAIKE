/**
 * D-PROD-451 — o proprietário: "a gente resolveu o modelo e o estilo dos campos dos lançamentos dos lotes; vamos ter
 * que fazer em tarefas etc. e nos outros também — todos os registros que dependem de outro".
 *
 *  R1. Os registros abertos a partir de outro (tarefa, abastecimento e leitura do cocho, transferência do depósito,
 *      bebedouro, medição de forragem, identificador e editar informação do grupo) usam o cartão branco dos
 *      lançamentos de lote (`Cartao`), sem a caixa antiga `mk-ll__item` com título em maiúsculas.
 *  R2. O `Cartao` desenha o título no cinza do "Categorias" da Pesagem (`mk-mv__card-tit`) e a ação à direita;
 *      a `Nota` é o texto de apoio (cinza) ou o alerta (amarelo).
 *  R3. A tarefa fica em quatro cartões: Tarefa, Local, Responsáveis e prazo, Fotos.
 *  R4. O − e o + do contador de dias do cocho têm largura própria (antes viravam "−..").
 *  R5. "Área e setor da tarefa iguais aos do lançamento": a tarefa escolhe o setor e o pasto pela mesma folha do
 *      Mover (`EscolhaPasto`: pesquisa, setor em botões, pastos do setor); aberta num pasto, mostra os dois com o
 *      cadeado.
 */
import React from "react";
import fs from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import EscolhaPasto from "@/components/lotes/EscolhaPasto";
import { Cartao, Nota } from "@/components/lotes/LancLotePadrao";
import { ContadorDias } from "@/components/suplementacao/PassoEncontrouCocho";
import { semTraducao } from "./helpers/semTraducao";

afterEach(() => cleanup());

const RAIZ = path.resolve(__dirname, "../..");
const ler = (/** @type {string} */ f) => semTraducao(fs.readFileSync(path.join(RAIZ, f), "utf8"));

const DEPENDENTES = [
  "src/components/mapa/FormularioTarefaMapa.jsx",
  "src/components/suplementacao/FormularioLancamentoSuplementacao.jsx",
  "src/components/suplementacao/PassoEncontrouCocho.jsx",
  "src/components/suplementacao/FormularioLeituraCocho.jsx",
  "src/components/mapa/FormularioTransferenciaDeposito.jsx",
  "src/components/bebedouros/FormularioLancamentoBebedouro.jsx",
  "src/components/pastagem/FormularioMedicaoForragem.jsx",
  "src/components/lotes/IdentificadorGrupoForm.jsx",
  "src/components/lotes/EditarInformacaoPosicaoForm.jsx",
  "src/components/lotes/RenomearLoteForm.jsx",
];

describe("R1 — registros dependentes no cartão dos lançamentos de lote", () => {
  it.each(DEPENDENTES)("%s usa o Cartao e não a caixa antiga", (f) => {
    const src = ler(f);
    expect(src).toMatch(/<Cartao\b/);
    expect(src).toMatch(/from "@\/components\/lotes\/LancLotePadrao"/);
    expect(src).not.toMatch(/mk-ll__item(-titulo|-head)?"/);
    // Cada cartão aberto é fechado.
    expect((src.match(/<Cartao\b/g) || []).length).toBe((src.match(/<\/Cartao>/g) || []).length);
  });
});

describe("R2 — Cartao e Nota", () => {
  it("título no cinza do card, ação à direita, campos empilhados", () => {
    const { container } = render(
      <Cartao titulo="Local" acao={<button type="button">Ação</button>} testId="c">
        <input aria-label="a" />
        <input aria-label="b" />
      </Cartao>,
    );
    const cartao = screen.getByTestId("c");
    expect(cartao.tagName).toBe("SECTION");
    expect(cartao.classList.contains("mk-mv__card")).toBe(true);
    expect(container.querySelector(".mk-lt__cartao-cab .mk-mv__card-tit")?.textContent).toBe("Local");
    expect(container.querySelector(".mk-lt__cartao-cab button")?.textContent).toBe("Ação");
    expect(container.querySelector(".mk-lt__cartao-corpo")?.children).toHaveLength(2);
  });

  it("sem título nem ação, só o corpo", () => {
    const { container } = render(<Cartao><span>x</span></Cartao>);
    expect(container.querySelector(".mk-lt__cartao-cab")).toBeNull();
  });

  it("Nota cinza e Nota de alerta", () => {
    render(<><Nota testId="n1">apoio</Nota><Nota alerta testId="n2">cuidado</Nota></>);
    expect(screen.getByTestId("n1").className).toBe("mk-lt__nota");
    expect(screen.getByTestId("n2").className).toBe("mk-lt__nota mk-lt__nota--alerta");
  });
});

describe("R3 — tarefa em quatro cartões", () => {
  it("Tarefa, Local, Responsáveis e prazo, Fotos — nessa ordem", () => {
    const src = ler("src/components/mapa/FormularioTarefaMapa.jsx");
    // Celular (modelo de linhas, D-PROD-593): o cartão de fotos vai sem título e o nome "Fotos" é o da linha de foto.
    const titulos = [...src.matchAll(/<Cartao titulo=(?:"([^"]+)"|\{celular \? undefined : "([^"]+)"\})/g)].map((m) => m[1] ?? m[2]);
    expect(titulos).toEqual(["Tarefa", "Local", "Responsáveis e prazo", "Fotos"]);
    expect(src).toMatch(/<B1LinhaFoto rotulo="Fotos"/);
  });
});

describe("R4 — contador de dias", () => {
  it("o − e o + com a classe de largura própria", () => {
    render(<ContadorDias rotulo="Volto ao cocho em quantos dias?" valor="7" onChange={vi.fn()} min={1} max={30} />);
    for (const nome of ["Diminuir", "Aumentar"]) {
      expect(screen.getByRole("button", { name: nome }).classList.contains("mk-lt__contador-bt")).toBe(true);
    }
    const css = ler("src/styles/lancamento-lote.css");
    expect(css).toMatch(/\.mk-lt__contador-bt:not\(#mk-padrao\) \{[^}]*width: 36px/);
    expect(css).toMatch(/\.mk-lt__cartao-corpo \{[^}]*gap: 8px/);
  });
});

describe("R5 — setor e pasto da tarefa pela folha do Mover", () => {
  const setores = [{ id: "s1", nome: "SETOR NORTE" }, { id: "s2", nome: "SETOR SUL" }];
  const areas = [
    { id: "a1", nome: "PASTO 01", setor_id: "s1" },
    { id: "a2", nome: "PASTO 02", setor_id: "s1" },
    { id: "a3", nome: "PIQUETE 1", setor_id: "s2" },
  ];

  it("a tarefa usa a EscolhaPasto e não tem mais os dois campos Setor e Local soltos", () => {
    const src = ler("src/components/mapa/FormularioTarefaMapa.jsx");
    expect(src).toMatch(/<EscolhaPasto\b/);
    expect(src).not.toMatch(/<FL label="Setor">/);
    expect(ler("src/components/lotes/FormularioMovimentacaoLote.jsx")).toMatch(/import EscolhaPasto from "@\/components\/lotes\/EscolhaPasto"/);
  });

  it("um campo abre a folha: setor em botões, os pastos do setor, a escolha volta com o setor", () => {
    const onChange = vi.fn();
    render(<EscolhaPasto rotulo="Local / pasto" obrigatorio={false} vazio="Escolha o setor e o pasto" setores={setores} areas={areas} setorInicial="s2" value="" onChange={onChange} />);
    const campo = screen.getByRole("button", { name: "Local / pasto" });
    expect(campo.textContent).toContain("Escolha o setor e o pasto");
    expect(campo.textContent).not.toContain("*");
    fireEvent.click(campo);
    const setor = screen.getByRole("radiogroup", { name: "Setor" });
    expect(within(setor).getByRole("radio", { name: /^SETOR SUL$/i }).getAttribute("aria-checked")).toBe("true");
    fireEvent.click(within(setor).getByRole("radio", { name: /^SETOR NORTE$/i }));
    const pastos = screen.getByRole("listbox", { name: "Pastos" });
    expect(within(pastos).getAllByRole("option").map((o) => o.textContent)).toEqual(["PASTO 01", "PASTO 02"]);
    fireEvent.change(screen.getByLabelText("Pesquisar pasto"), { target: { value: "02" } });
    // D-PROD-567: com texto, a pesquisa procura em todos os setores e mostra o setor ao lado do nome.
    fireEvent.click(within(pastos).getByRole("option", { name: /^PASTO 02 · SETOR NORTE$/i }));
    expect(onChange).toHaveBeenCalledWith(areas[1]);
  });

  it("escolhido, mostra setor · pasto; dá para deixar sem pasto", () => {
    const onLimpar = vi.fn();
    render(<EscolhaPasto rotulo="Local / pasto" obrigatorio={false} setores={setores} areas={areas} value="a2" onChange={vi.fn()} onLimpar={onLimpar} />);
    const campo = screen.getByRole("button", { name: "Local / pasto" });
    expect(campo.textContent).toContain("SETOR NORTE · PASTO 02");
    fireEvent.click(campo);
    fireEvent.click(screen.getByRole("option", { name: "Sem pasto" }));
    expect(onLimpar).toHaveBeenCalled();
  });

  it("aberta num pasto: setor e pasto com o cadeado, sem abrir a folha", () => {
    render(<EscolhaPasto rotulo="Local / pasto" travado textoTravado={{ setor: "SETOR NORTE", pasto: "PASTO 02" }} setores={setores} areas={areas} value="a2" onChange={vi.fn()} />);
    const travada = screen.getByTestId("escolha-pasto-travada");
    expect(travada.getAttribute("aria-readonly")).toBe("true");
    expect(travada.textContent).toContain("SETOR NORTE · PASTO 02");
    expect(screen.queryByRole("button", { name: "Local / pasto" })).toBeNull();
  });
});
