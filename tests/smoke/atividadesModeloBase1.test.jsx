/**
 * Modelo Base1 do celular (D-PROD-593) — as telas de ATIVIDADES no modelo: no celular, lançar atividade, as telas de
 * produto, máquina e pessoa, "Onde foi feita", a Nova atividade, a lista e o detalhe das lançadas e o erro de leitura
 * desenham com as peças do modelo (cartão `.b1l-grupo`, linha `B1Linha` marcada com `data-b1-linha`), sem os campos,
 * cartões e linhas antigos (`mk-mv__campo`, `mk-mv__card`, `mk-ati__linha`, `mk-ati__chave`…). No computador o
 * desenho de sempre continua. Dados sintéticos, sem rede.
 */
import React from "react";
import { describe, expect, it, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

let celular = true;
vi.mock("@/components/common/MobileSheet", async (importOriginal) => ({
  ...(await importOriginal()),
  useCelular: () => celular,
}));
vi.mock("@/services/tarefaCadastroService", async (orig) => ({
  ...(await orig()),
  lerLeituraDaMaquina: vi.fn(async () => null),
}));
vi.mock("@/services/estoqueConsultaService", async (orig) => ({
  ...(await orig()),
  listarSaldoEstoque: vi.fn(async () => ({ data: [] })),
  listarLotesDisponiveis: vi.fn(async () => []),
}));

const { default: CampoEscolha } = await import("@/components/lancar-atividade/CampoEscolha");
const { CampoNumero, TelaMaquina, TelaPessoa } = await import("@/components/lancar-atividade/TelasDosItens");
const { default: OndeFoiFeita, ONDE_COM_AREAS } = await import("@/components/lancar-atividade/OndeFoiFeita");
const { default: ListaDeLancadas, DetalheDaLancada } = await import("@/components/lancar-atividade/ListaDeLancadas");
const { default: ErroDeLeitura } = await import("@/components/lancar-atividade/ErroDeLeitura");
const { default: TelaLancarAtividade } = await import("@/components/lancar-atividade/TelaLancarAtividade");
const { lancamentoSemPlanejamento } = await import("@/components/lancar-atividade/montarLancamento");
const { FILTROS_LANCADAS } = await import("@/components/lancar-atividade/regrasDaTela");

if (!window.matchMedia) {
  window.matchMedia = (query) => ({ matches: false, media: query, onchange: null, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {}, dispatchEvent: () => false });
}

afterEach(() => {
  cleanup();
  celular = true;
});

/** Os campos, cartões e linhas antigos que não podem aparecer no celular. */
const ANTIGOS = ".mk-mv__campo, .mk-mv__card, .mk-mv__pasto, .mk-ati__linha, .mk-ati__lancada, .mk-ati__chave, .mk-ati__servico, .mk-ati__dados, .mk-ati__tirar, .mk-ati-sa__seg, .mk-ati-sa__pilula, .mk-ll__add";

/** Confere o modelo: há linhas do modelo, toda linha está num cartão do modelo e nada do desenho antigo. @param {ParentNode} raiz */
const conferirModelo = (raiz) => {
  const linhas = Array.from(raiz.querySelectorAll("[data-b1-linha], .b1l--acao"));
  expect(linhas.length).toBeGreaterThan(0);
  for (const l of linhas) expect(l.closest(".b1l-grupo"), l.textContent ?? "").toBeTruthy();
  expect(raiz.querySelector(ANTIGOS)).toBeNull();
};

const PASTOS = [
  { id: "a1", nome: "PASTO 1", tamanho_hectares: 20, setor_id: "s1", setor_nome: "NORTE" },
  { id: "a2", nome: "PASTO 2", tamanho_hectares: 8, setor_id: "s1", setor_nome: "NORTE" },
];

const montarOnde = (/** @type {any} */ extra = {}) =>
  render(
    <OndeFoiFeita onde={ONDE_COM_AREAS} onOnde={() => {}} areas={PASTOS} areaIds={[]} onAreaIds={() => {}} centros={[]} centroId="" onCentro={() => {}} {...extra} />,
  );

describe("atividades no modelo Base1 do celular — os campos", () => {
  it("o campo de escolha é a linha de escolha do modelo; travado, a linha só de leitura", () => {
    const opcoes = [{ id: "d1", rotulo: "SEDE", detalhe: "Saldo 10 kg" }];
    const { container } = render(
      <div className="b1l-grupo">
        <CampoEscolha rotulo="Depósito" obrigatorio valor="" opcoes={opcoes} onEscolher={() => {}} vazio="Escolher o depósito" testId="dep" />
        <CampoEscolha rotulo="Unidade" travado textoTravado="KG" valor="" opcoes={[]} onEscolher={() => {}} testId="un" />
      </div>,
    );
    conferirModelo(container);
    const dep = screen.getByTestId("dep");
    expect(dep.tagName).toBe("BUTTON");
    expect(dep.hasAttribute("data-b1-linha")).toBe(true);
    // o vazio é o do modelo, não o texto próprio do campo
    expect(dep.querySelector(".b1l__val.is-vazio")?.textContent).toBe("Selecionar");
    expect(screen.getByTestId("un").querySelector(".b1l__val")?.textContent).toBe("KG");
  });

  it("o número é a linha de digitar do modelo: só aceita decimal e o vazio é '0,00'", () => {
    const onMudar = vi.fn();
    const { container } = render(
      <div className="b1l-grupo">
        <CampoNumero rotulo="Área feita" valor="" onMudar={onMudar} testId="area" />
      </div>,
    );
    conferirModelo(container);
    const caixa = /** @type {HTMLInputElement} */ (screen.getByTestId("area"));
    expect(caixa.closest("[data-b1-linha]")).toBeTruthy();
    expect(caixa.getAttribute("inputmode")).toBe("decimal");
    expect(container.querySelector(".b1l__espelho")?.textContent).toBe("0,00");
    fireEvent.change(caixa, { target: { value: "12,5x" } });
    expect(onMudar).toHaveBeenCalledWith("12,5");
  });
});

describe("atividades no modelo Base1 do celular — as telas dos itens", () => {
  it("pessoa (editando): cartão do modelo, escolha em linha e 'Tirar do lançamento' como linha de ação vermelha", () => {
    const { container } = render(
      <TelaPessoa rascunho={{ parceiro_id: "", unidade: "HORA", quantidade: "" }} mudar={() => {}} erros={[]} funcionarios={[{ id: "f1", nome: "ANA" }]} adicionando={false} avisoAdicionado={null} onIncluirOutro={() => {}} onTirar={() => {}} />,
    );
    conferirModelo(container);
    expect(screen.getByTestId("atividade-tela-pessoa").className).toBe("");
    expect(screen.getByTestId("atividade-pessoa-tirar").className).toContain("b1l--acao");
    expect(screen.getByTestId("atividade-pessoa-tirar").className).toContain("is-erro");
  });

  it("máquina (adicionando): o medidor em linhas, as horas trabalhadas só de leitura e 'incluir outra' como linha de ação", () => {
    const { container } = render(
      <TelaMaquina
        rascunho={{ bem_id: "m1", bem_nome: "TRATOR", implemento_bem_id: "", leitura_inicial: "", leitura_final: "" }}
        mudar={() => {}}
        erros={[]}
        maquinas={[{ id: "m1", nome: "TRATOR", medidor_tipo: "HORIMETRO" }]}
        implementos={[]}
        leitura={undefined}
        data="2026-12-16"
        adicionando
        avisoAdicionado={null}
        onIncluirOutro={() => {}}
        onTirar={() => {}}
      />,
    );
    conferirModelo(container);
    expect(screen.getByTestId("atividade-maquina").hasAttribute("data-b1-linha")).toBe(true);
    expect(screen.getByTestId("atividade-horas-trabalhadas").hasAttribute("data-b1-linha")).toBe(true);
    expect(screen.getByTestId("atividade-maquina-incluir-outro").className).toContain("b1l--acao");
  });
});

describe("atividades no modelo Base1 do celular — onde foi feita", () => {
  it("'Com áreas | Sem áreas' é a linha de escolha (nunca botões lado a lado) e os pastos são linhas", () => {
    const { container } = montarOnde({ areaIds: ["a1", "a2"] });
    conferirModelo(container);
    expect(screen.getByTestId("atividade-onde").hasAttribute("data-b1-linha")).toBe(true);
    expect(screen.getAllByTestId("atividade-pasto-pilula")).toHaveLength(2);
    expect(screen.getByTestId("atividade-add-pasto").className).toContain("b1l--acao");
  });

  it("sem pasto: a linha 'Pastos' com 'Selecionar' abre a folha do modelo (pesquisa, cartão e caixas de marcar)", () => {
    montarOnde();
    const linha = screen.getByTestId("atividade-add-pasto");
    expect(linha.querySelector(".b1l__val.is-vazio")?.textContent).toBe("Selecionar");
    fireEvent.click(linha);
    const lista = screen.getByTestId("atividade-pastos-lista");
    expect(lista.className).toContain("b1l-grupo");
    expect(lista.querySelectorAll(".b1l--opcao .b1l__caixa")).toHaveLength(2);
    expect(document.querySelector(".b1l-busca")).toBeTruthy();
    expect(document.querySelector(".mk-ati-sa__caixa")).toBeNull();
  });
});

describe("atividades no modelo Base1 do celular — lançadas", () => {
  const ITENS = [
    { chave: "x1", origem: "avulsa", tipo_nome: "ADUBAÇÃO", area_id: "a1", area_nome: "PASTO 1", data: "2026-12-05", quantidade: 4, medido_em: "HA", produtos: [], maquinas: [], mao_de_obra: [] },
    { chave: "x2", origem: "avulsa", tipo_nome: "ROÇADA", centro_custo_nome: "OFICINA", data: "2026-11-20", quantidade: 2, medido_em: "HA", produtos: [], maquinas: [], mao_de_obra: [] },
  ];

  it("o filtro é a linha de escolha, cada mês é um cartão e cada lançada é uma linha que abre o detalhe", () => {
    const onAbrir = vi.fn();
    const { container } = render(<ListaDeLancadas itens={ITENS} filtro="todas" onFiltro={() => {}} onAbrir={onAbrir} comPasto filtros={FILTROS_LANCADAS} onLancar={() => {}} />);
    conferirModelo(container);
    expect(screen.getAllByTestId("atividade-mes")).toHaveLength(2);
    const linhas = screen.getAllByTestId("atividade-lancada");
    expect(linhas[0].textContent).toContain("Pasto 1");
    expect(linhas[1].textContent).toContain("Oficina");
    fireEvent.click(linhas[0]);
    expect(onAbrir).toHaveBeenCalledWith(ITENS[0]);
    expect(screen.getByTestId("atividade-lista-lancar").className).toContain("b1l--acao");
  });

  it("o detalhe da lançada são linhas de leitura no cartão do modelo", () => {
    const { container } = render(<DetalheDaLancada item={ITENS[0]} />);
    conferirModelo(container);
    expect(screen.getByTestId("atividade-lancada-detalhe").querySelectorAll("[data-b1-linha]").length).toBeGreaterThanOrEqual(6);
  });

  it("o erro de leitura é o aviso vermelho do modelo e 'Tentar de novo' é linha de ação", () => {
    const tentar = vi.fn();
    const { container } = render(<ErroDeLeitura texto="Não deu para ler." onTentarDeNovo={tentar} />);
    expect(container.querySelector(".b1l-aviso.is-erro")).toBeTruthy();
    fireEvent.click(screen.getByTestId("atividade-erro-leitura-tentar"));
    expect(tentar).toHaveBeenCalledTimes(1);
    expect(container.querySelector(".mk-ati__link")).toBeNull();
  });
});

describe("atividades no modelo Base1 do celular — lançar atividade", () => {
  const dados = {
    areas: PASTOS,
    produtos: [],
    depositos: [],
    maquinas: [],
    implementos: [],
    funcionarios: [],
    tipos: [],
    avulsos: [],
    hoje: "2026-12-16",
    salvar: { isPending: false, mutate: vi.fn() },
  };
  const abrir = () => {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const lancamento = lancamentoSemPlanejamento({ area: PASTOS[0], tipo: { id: "t1", nome: "ROÇADA", medido_em: "HA" } }, [], "2026-12-16");
    render(
      <QueryClientProvider client={client}>
        <TelaLancarAtividade lancamento={lancamento} dados={dados} fazenda="e1" onFechar={() => {}} />
      </QueryClientProvider>,
    );
    return screen.getByTestId("atividade-lancar");
  };

  it("o formulário desenha só com cartões e linhas do modelo", () => {
    const form = abrir();
    conferirModelo(form);
    // o serviço é uma linha de leitura; a área feita, a linha de digitar com o total travado embaixo
    expect(screen.getByTestId("atividade-servico").querySelector("[data-b1-linha]")?.textContent).toContain("Roçada");
    expect(screen.getByTestId("atividade-area").closest("[data-b1-linha]")).toBeTruthy();
    expect(screen.getByTestId("atividade-usar-falta").className).toContain("b1l--acao");
    for (const id of ["atividade-add-produto", "atividade-add-maquina", "atividade-add-pessoa"]) expect(screen.getByTestId(id).className).toContain("b1l--acao");
  });

  it("no computador o desenho de sempre continua", () => {
    celular = false;
    const form = abrir();
    expect(form.querySelector(".mk-mv__card")).toBeTruthy();
    expect(screen.getByTestId("atividade-area").closest(".mk-mv__campo")).toBeTruthy();
    expect(form.querySelector("[data-b1-linha]")).toBeNull();
  });
});
