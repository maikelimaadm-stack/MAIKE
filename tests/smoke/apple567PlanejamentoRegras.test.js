/**
 * D-PROD-567 (planejamento e atividades) — as regras puras das correções: permissão de cada lançamento (do
 * planejamento pela tela Planejamento), ações de gravar da tela, "hoje" da fazenda, tarefa atrasada no fuso da
 * fazenda, a conta da dose na unidade dela, os textos do medidor da máquina e a guarda do menu da barra do iPhone.
 * Dados sintéticos.
 */
import { describe, expect, it, vi, afterEach } from "vitest";
import { permissaoEfetiva } from "@/services/sessionService";
import { permissoesDoLancamento } from "@/components/lancar-atividade/useEstoqueDaAtividade";
import { acoesDaTela } from "@/components/processos-area/useAcoesDaTela";
import { fusoDaFazenda } from "@/components/lancar-atividade/useHojeDaFazenda";
import { comHoje, lancamentoSemPlanejamento } from "@/components/lancar-atividade/montarLancamento";
import { contaDaDose, textosDoMedidor } from "@/components/lancar-atividade/regrasDaTela";
import { meioDiaNoFuso } from "@/components/tarefas/ResumoTarefasMapa";
import { estaAtrasada } from "@/lib/tarefas/regrasDaTarefa";
import { definirGuardaDoMenuDoTopo, escolher, registrarMenuDoTopo } from "@/lib/nativo/topoNativoIos";

const COMUM = { login: "vaqueiro@exemplo.test", nome: "VAQUEIRO", administrador_fazenda: false };
const permissao = (telas) => permissaoEfetiva(COMUM, { user_email: COMUM.login, modulos_permitidos: ["manejo"], permissoes_telas: telas });
const UREIA = { id: "p1", nome: "UREIA", unidade_estoque: "KG", unidades_conversao: [{ sigla: "SC", operacao: "MULTIPLICA", fator: "50", ativa: true, uso_venda: true }] };

describe("item 2 — o lançamento do planejamento usa a permissão da tela Planejamento", () => {
  const PERMISSOES = { lancar: true, editar: true, excluir: true, planejamento: { lancar: false, editar: false, excluir: false } };
  it("origem planejamento: a do Planejamento; sem planejamento: a das Atividades", () => {
    expect(permissoesDoLancamento(PERMISSOES, { origem: "planejamento" })).toEqual({ lancar: false, editar: false, excluir: false });
    expect(permissoesDoLancamento(PERMISSOES, { origem: "avulso" })).toEqual({ lancar: true, editar: true, excluir: true });
    expect(permissoesDoLancamento(PERMISSOES, null)).toEqual({ lancar: true, editar: true, excluir: true });
  });
});

describe("item 10 — as ações de gravar seguem a permissão da tela (a mesma regra da guarda do servidor)", () => {
  it("só visualizar: nada de gravar", () => {
    const p = permissao([{ tela_id: "pec-processos", modulo_id: "manejo", visualizar: true, novo: false, editar: false, excluir: false }]);
    expect(acoesDaTela(p, "pec-processos", "manejo")).toEqual({ criar: false, editar: false, excluir: false });
  });
  it("novo cria, editar edita, excluir exclui; o administrador pode tudo", () => {
    const p = permissao([{ tela_id: "pec-estacoes", modulo_id: "manejo", visualizar: true, novo: true, editar: false, excluir: true }]);
    expect(acoesDaTela(p, "pec-estacoes", "manejo")).toEqual({ criar: true, editar: false, excluir: true });
    expect(acoesDaTela(null, "pec-culturas", "manejo", true)).toEqual({ criar: true, editar: true, excluir: true });
  });
  it("sem permissão lida (fail-closed): nada de gravar", () => {
    expect(acoesDaTela(null, "pec-processos", "manejo")).toEqual({ criar: false, editar: false, excluir: false });
  });
});

describe("item 4 — o hoje da fazenda", () => {
  it("o fuso vem da fazenda na lista de empresas; sem ele, null", () => {
    const empresas = [{ id: "e1", fuso_horario: "America/Cuiaba" }, { id: "e2", fuso_horario: "" }];
    expect(fusoDaFazenda(empresas, "e1")).toBe("America/Cuiaba");
    expect(fusoDaFazenda(empresas, "e2")).toBeNull();
    expect(fusoDaFazenda(null, "e1")).toBeNull();
  });
  it("o lançamento começa no hoje dado (o da fazenda), não no do aparelho", () => {
    expect(comHoje({ id: "pr1" }, "2026-12-10").hoje).toBe("2026-12-10");
    const l = lancamentoSemPlanejamento({ area: { id: "a1", nome: "PASTO 1" }, tipo: { id: "t1", nome: "ROÇADA", medido_em: "HA" } }, [], "2026-12-10");
    expect(l.processo.hoje).toBe("2026-12-10");
  });
});

describe("item 5 — tarefa atrasada no fuso da fazenda", () => {
  it("o meio-dia do dia é contado no fuso da fazenda (não -03:00 fixo)", () => {
    expect(new Date(meioDiaNoFuso("2026-12-10", "America/Sao_Paulo")).toISOString()).toBe("2026-12-10T15:00:00.000Z");
    expect(new Date(meioDiaNoFuso("2026-12-10", "America/Cuiaba")).toISOString()).toBe("2026-12-10T16:00:00.000Z");
    expect(new Date(meioDiaNoFuso("2026-12-10", "America/Rio_Branco")).toISOString()).toBe("2026-12-10T17:00:00.000Z");
  });
  it("prazo no fim do dia: em Rio Branco ainda não passou quando em Brasília já passou", () => {
    const tarefa = { status: "PENDENTE", data_prevista: "2026-12-10", hora_prevista: "23:00" };
    const agora = Date.parse("2026-12-11T03:30:00Z"); // 00:30 do dia 11 em Brasília; 22:30 do dia 10 em Rio Branco
    expect(estaAtrasada(tarefa, agora, "America/Sao_Paulo")).toBe(true);
    expect(estaAtrasada(tarefa, agora, "America/Rio_Branco")).toBe(false);
  });
});

describe("item 6 — a nota da dose mostra a unidade da dose e a conta certa", () => {
  it("dose em SC (conversão): 2 SC/ha × 10 ha = 1.000 KG na linha em KG, 20 SC na linha em SC", () => {
    const emKg = contaDaDose({ dose: 2, dose_unidade: "SC", unidade: "KG" }, UREIA, 10);
    expect(emKg).toMatchObject({ dose: "2", unidadeDose: "SC", ha: "10" });
    expect(emKg?.resultado?.replace(/\./g, "")).toBe("1000");
    expect(emKg?.unidadeResultado).not.toBe("SC");
    const emSc = contaDaDose({ dose: 2, dose_unidade: "SC", unidade: "SC" }, UREIA, 10);
    expect(emSc).toMatchObject({ resultado: "20", unidadeResultado: "SC" });
  });
  it("dose na unidade de estoque: a unidade é a do estoque; sem área, sem resultado; sem dose, nada", () => {
    const c = contaDaDose({ dose: 60, unidade: "KG" }, UREIA, null);
    expect(c?.unidadeDose).not.toBe("SC");
    expect(c?.resultado).toBeNull();
    expect(contaDaDose({ dose: 0 }, UREIA, 10)).toBeNull();
  });
});

describe("item 9 — o medidor da máquina", () => {
  it("odômetro: Odômetro / km; ciclos: Contador / Ciclos; horímetro como sempre", () => {
    expect(textosDoMedidor("ODOMETRO")).toMatchObject({ cartao: "Odômetro", inicial: "Leitura inicial (km)", uso: "Km rodados", unidade: "km" });
    expect(textosDoMedidor("CICLOS")).toMatchObject({ cartao: "Contador", uso: "Ciclos", unidade: "ciclos" });
    expect(textosDoMedidor("HORIMETRO")).toMatchObject({ cartao: "Horímetro", inicial: "Hora inicial (h)", final: "Hora final (h)", uso: "Horas trabalhadas", sem: "Sem horas" });
    expect(textosDoMedidor(null, "km").cartao).toBe("Odômetro");
    expect(textosDoMedidor(null).cartao).toBe("Horímetro");
  });
});

describe("item 10 — o menu ⋯ da barra do iPhone passa pela guarda de permissão", () => {
  let desfazer = () => {};
  afterEach(() => desfazer());

  const montar = () => {
    const aoEscolher = vi.fn();
    const tirar = registrarMenuDoTopo("apple567-menu", {
      itens: [{ id: "mais", titulo: "Mais", filhos: [{ id: "duplicar", titulo: "Duplicar" }] }, { id: "ver", titulo: "Ver" }],
      aoEscolher,
    });
    const botao = document.createElement("button");
    botao.setAttribute("data-topo-menu", "apple567-menu");
    return { aoEscolher, alvos: new Map([["b1", botao]]), tirar };
  };

  it("a guarda que recusa impede a escolha (também num submenu); a que aceita deixa", () => {
    const { aoEscolher, alvos, tirar } = montar();
    const guarda = vi.fn((rotulo) => rotulo !== "Duplicar");
    desfazer = definirGuardaDoMenuDoTopo(guarda);
    expect(escolher(alvos, "b1", "duplicar")).toBe(true);
    expect(guarda).toHaveBeenCalledWith("Duplicar", alvos.get("b1"));
    expect(aoEscolher).not.toHaveBeenCalled();
    escolher(alvos, "b1", "ver");
    expect(aoEscolher).toHaveBeenCalledWith("ver");
    tirar();
  });

  it("sem guarda, escolhe como antes", () => {
    const { aoEscolher, alvos, tirar } = montar();
    escolher(alvos, "b1", "duplicar");
    expect(aoEscolher).toHaveBeenCalledWith("duplicar");
    tirar();
  });
});
