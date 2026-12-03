/**
 * D-PROD-429 — o Histórico de Movimentação mostra os manejos do rebanho que ainda estão só no aparelho.
 *  NA1. Regra pura: o registro toca o pasto ou os lotes em foco.
 *  NA2. A situação em palavras.
 *  NA3. O histórico usa o bloco em todos os estados, com "Enviar agora" e "Excluir".
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { registroDoFoco, situacaoDoRegistro } from "@/components/lotes/MovimentacoesNoAparelho";

const transf = { comando: "transferencia", corpo: { area_id: "a1", area_destino_id: "a2", lotes: [{ lote_id: "l1" }] } };

describe("NA1 — o registro é deste pasto ou destes lotes", () => {
  it("pela origem ou pelo destino", () => {
    expect(registroDoFoco(transf, { areaId: "a1" })).toBe(true);
    expect(registroDoFoco(transf, { areaId: "a2" })).toBe(true);
    expect(registroDoFoco(transf, { areaId: "a9" })).toBe(false);
  });
  it("pelo id do lote", () => {
    expect(registroDoFoco(transf, { lotesIds: ["l1"] })).toBe(true);
    expect(registroDoFoco(transf, { lotesIds: ["l9"] })).toBe(false);
  });
});

describe("NA2 — a situação", () => {
  it("três situações", () => {
    expect(situacaoDoRegistro({ estado: "aguardando" })).toBe("Aguardando envio");
    expect(situacaoDoRegistro({ estado: "confirmando" })).toBe("Enviado, esperando resposta");
    expect(situacaoDoRegistro({ estado: "atencao" })).toBe("Precisa de atenção");
  });
});

describe("NA3 — o histórico mostra o bloco", () => {
  const hist = readFileSync("src/components/lotes/HistoricoMovimentacoes.jsx", "utf8");
  const bloco = readFileSync("src/components/lotes/MovimentacoesNoAparelho.jsx", "utf8");
  it("em todos os estados do histórico", () => {
    expect(hist.match(/\{noAparelho\}/g)).toHaveLength(4);
  });
  it("com enviar e excluir pela fila única", () => {
    expect(bloco).toContain("tentarEnviarDeNovo(item.id)");
    expect(bloco).toContain("descartarRegistroNaoEnviado(item.id)");
    expect(bloco).toContain("dependentesDoRegistro(item.id)");
  });
});
