/**
 * Modelo Base1 do celular (D-PROD-593) — as telas de ATIVIDADES no modelo: no celular, os campos (escolha, número),
 * as peças pequenas (serviço, área feita, chave, botões de texto) e o erro de leitura desenham com as peças do modelo
 * (cartão `.b1l-grupo`, linha `B1Linha` marcada com `data-b1-linha`, linha de ação `.b1l--acao`).
 *
 * Modelo das atividades (artefato aprovado): o segmento "Com áreas | Sem áreas", as pílulas dos pastos, a lista e o
 * detalhe das lançadas e as linhas curtas de produto, máquina e pessoa são os mesmos no celular e no computador.
 * Dados sintéticos, sem rede.
 */
import React from "react";
import { describe, expect, it, vi, afterEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

let celular = true;
// O "Operador responsável" já vem com quem está lançando (a sessão).
vi.mock("@/lib/AuthContext", async (orig) => ({ ...(await orig()), useAuth: () => ({ user: { id: "u-1", nome: "Ana Lima" } }) }));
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
  it("pessoa (editando): a escolha é a linha do modelo no cartão e 'Tirar do lançamento' é a linha de ação vermelha", () => {
    const { container } = render(
      <TelaPessoa rascunho={{ parceiro_id: "", unidade: "HORA", quantidade: "" }} mudar={() => {}} erros={[]} funcionarios={[{ id: "f1", nome: "ANA" }]} adicionando={false} avisoAdicionado={null} onIncluirOutro={() => {}} onTirar={() => {}} />,
    );
    expect(screen.getByTestId("atividade-tela-pessoa").className).toBe("mk-ati__corpo");
    const pessoa = screen.getByTestId("atividade-pessoa");
    expect(pessoa.hasAttribute("data-b1-linha")).toBe(true);
    expect(pessoa.closest(".b1l-grupo")).toBeTruthy();
    expect(screen.getByTestId("atividade-pessoa-tirar").className).toContain("b1l--acao");
    expect(screen.getByTestId("atividade-pessoa-tirar").className).toContain("is-erro");
    expect(container.querySelector(".mk-ati__tirar, .mk-mv__campo")).toBeNull();
  });

  it("máquina (adicionando): o medidor e 'O que esta máquina fez' em linhas, as horas só de leitura e 'incluir outra' como linha de ação", () => {
    render(
      <TelaMaquina
        rascunho={{ bem_id: "m1", bem_nome: "TRATOR", implemento_bem_id: "", leitura_inicial: "", leitura_final: "", operador_id: "", area_feita: "" }}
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
        operadores={[{ id: "f1", rotulo: "JOÃO", detalhe: "Tratorista" }]}
      />,
    );
    expect(screen.getByTestId("atividade-maquina").hasAttribute("data-b1-linha")).toBe(true);
    expect(screen.getByTestId("atividade-horas-trabalhadas").hasAttribute("data-b1-linha")).toBe(true);
    const particular = screen.getByTestId("atividade-maquina-particular");
    expect(particular.querySelector('[data-testid="atividade-maquina-operador"]')?.hasAttribute("data-b1-linha")).toBe(true);
    expect(screen.getByTestId("atividade-maquina-feito").closest("[data-b1-linha]")).toBeTruthy();
    expect(screen.getByTestId("atividade-maquina-incluir-outro").className).toContain("b1l--acao");
  });
});

describe("atividades no modelo Base1 do celular — onde foi feita", () => {
  it("o segmento 'Com áreas | Sem áreas' e as pílulas dos pastos são os mesmos do computador", () => {
    montarOnde({ areaIds: ["a1", "a2"] });
    const seg = screen.getByTestId("atividade-onde");
    expect(seg.getAttribute("role")).toBe("radiogroup");
    expect(seg.className).toBe("mk-ati-sa__seg");
    expect(screen.getAllByTestId("atividade-pasto-pilula").map((p) => p.className)).toEqual(["mk-ati-sa__pilula", "mk-ati-sa__pilula"]);
    expect(screen.getByTestId("atividade-add-pasto").textContent).toContain("Pasto");
  });

  it("sem pasto: 'Escolha um ou mais pastos.' e '+ Pasto' abre a folha do modelo (pesquisa, cartão e caixas de marcar)", () => {
    montarOnde();
    expect(screen.getByTestId("atividade-pastos-vazio").textContent).toBe("Escolha um ou mais pastos.");
    fireEvent.click(screen.getByTestId("atividade-add-pasto"));
    const lista = screen.getByTestId("atividade-pastos-lista");
    expect(lista.className).toContain("b1l-grupo");
    expect(lista.querySelectorAll(".b1l--opcao .b1l__caixa")).toHaveLength(2);
    expect(document.querySelector(".b1l-busca")).toBeTruthy();
    expect(document.querySelector(".mk-ati-sa__caixa")).toBeNull();
    expect(screen.getByTestId("atividade-pastos-pronto").className).toContain("ds-botao--principal");
  });
});

describe("atividades no modelo Base1 do celular — lançadas", () => {
  const ITENS = [
    { chave: "x1", origem: "avulsa", tipo_nome: "ADUBAÇÃO", area_id: "a1", area_nome: "PASTO 1", data: "2026-12-05", quantidade: 4, medido_em: "HA", produtos: [], maquinas: [], mao_de_obra: [] },
    { chave: "x2", origem: "avulsa", tipo_nome: "ROÇADA", centro_custo_nome: "OFICINA", data: "2026-11-20", quantidade: 2, medido_em: "HA", produtos: [], maquinas: [], mao_de_obra: [] },
  ];

  it("a lista é a mesma do computador: o filtro em chips, um cartão por mês e uma linha por lançada", () => {
    const onAbrir = vi.fn();
    render(<ListaDeLancadas itens={ITENS} filtro="todas" onFiltro={() => {}} onAbrir={onAbrir} comPasto filtros={FILTROS_LANCADAS} onLancar={() => {}} />);
    expect(screen.getByRole("radiogroup", { name: "Filtro das lançadas" })).toBeTruthy();
    const meses = screen.getAllByTestId("atividade-mes");
    expect(meses).toHaveLength(2);
    expect(meses[0].className).toBe("mk-mv__card");
    const linhas = screen.getAllByTestId("atividade-lancada");
    expect(linhas[0].textContent).toContain("PASTO 1");
    expect(linhas[1].textContent).toContain("OFICINA");
    fireEvent.click(linhas[0]);
    expect(onAbrir).toHaveBeenCalledWith(ITENS[0]);
    expect(screen.getByTestId("atividade-lista-lancar").textContent).toContain("Lançar atividade");
  });

  it("o detalhe da lançada traz o operador responsável (ou quem lançou)", () => {
    render(<DetalheDaLancada item={{ ...ITENS[0], usuario_nome: "Ana Lima" }} />);
    const detalhe = screen.getByTestId("atividade-lancada-detalhe");
    const rotulos = Array.from(detalhe.querySelectorAll("dt")).map((d) => d.textContent);
    expect(rotulos.slice(0, 4)).toEqual(["Origem", "Pasto", "Data", "Operador responsável"]);
    expect(Array.from(detalhe.querySelectorAll("dd"))[3].textContent).toBe("ANA LIMA");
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

  it("no celular as peças pequenas são linhas do modelo; o operador é a linha de escolha", () => {
    abrir();
    // o serviço é uma linha de item; a área feita, a linha de digitar; "Usar o pasto todo", a linha de ação
    expect(screen.getByTestId("atividade-servico").querySelector("[data-b1-linha]")?.textContent).toContain("Roçada");
    expect(screen.getByTestId("atividade-area").closest("[data-b1-linha]")).toBeTruthy();
    expect(screen.getByTestId("atividade-usar-falta").className).toContain("b1l--acao");
    expect(screen.getByTestId("atividade-operador-campo").hasAttribute("data-b1-linha")).toBe(true);
    expect(screen.getByTestId("atividade-operador-campo").textContent).toContain("Ana Lima");
    for (const id of ["atividade-add-produto", "atividade-add-maquina", "atividade-add-pessoa"]) expect(screen.getByTestId(id)).toBeTruthy();
  });

  it("no computador o desenho de sempre continua", () => {
    celular = false;
    const form = abrir();
    expect(form.querySelector(".mk-mv__card")).toBeTruthy();
    expect(screen.getByTestId("atividade-area").closest(".mk-mv__campo")).toBeTruthy();
    expect(form.querySelector("[data-b1-linha]")).toBeNull();
  });
});
