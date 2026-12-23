/** Vazamento, manutenção e emergência saem do alerta quando um lançamento concluído do mesmo assunto vem depois. */
import { describe, expect, it } from "vitest";
import { buildBebedouroAlertas, getBebedouroStatusVisual } from "@/services/bebedouroService";

const item = (tipo_lancamento, status, data_lancamento, hora_lancamento) => ({ tipo_lancamento, status, data_lancamento, hora_lancamento });
const ver = (historico) => ({
  nivel: getBebedouroStatusVisual({ bebedouro: { status: "Ativo" }, historico }).nivel,
  alertas: buildBebedouroAlertas({ status: "Ativo" }, historico).map((a) => a.tipo),
});

describe("ocorrência do bebedouro", () => {
  it("em aberto, alerta; com a manutenção concluída depois, volta ao normal", () => {
    const vazamento = item("Vazamento", "Emergencial", "2027-01-10");
    expect(ver([vazamento])).toEqual({ nivel: "alto", alertas: ["Vazamento em aberto", "Ocorrência emergencial"] });
    expect(ver([item("Manutenção", "Concluído", "2027-06-12"), vazamento])).toEqual({ nivel: "baixo", alertas: [] });
  });

  it("no mesmo dia vale a hora, e a conclusão lançada antes não encerra o que veio depois", () => {
    const manha = item("Manutenção", "Concluído", "2027-06-12", "08:00");
    expect(ver([item("Vazamento", "Pendente", "2027-06-12", "14:00"), manha]).alertas).toEqual(["Vazamento em aberto"]);
    expect(ver([item("Vazamento", "Pendente", "2027-06-12", "07:00"), manha]).alertas).toEqual([]);
  });

  it("outro assunto não encerra: inspeção não fecha contaminação nem vazamento; tratamento fecha a contaminação", () => {
    const contaminacao = item("Contaminação", "Emergencial", "2027-05-01");
    expect(ver([item("Inspeção", "Concluído", "2027-05-02"), contaminacao]).nivel).toBe("alto");
    expect(ver([item("Manutenção", "Concluído", "2027-05-02"), contaminacao]).nivel).toBe("alto");
    expect(ver([item("Tratamento da água", "Concluído", "2027-05-02"), contaminacao]).nivel).toBe("baixo");
  });
});
