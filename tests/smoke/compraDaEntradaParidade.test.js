/**
 * Rebanho por pasto × categoria, etapa 2 — paridade das contas da compra e do rótulo automático.
 *
 * A tela (src/domain/rebanho/compraDaEntrada.js) mostra as contas na hora; o servidor
 * (backend/src/modules/lotes/compraDaEntrada.js) refaz e grava. Os dois têm de dar o MESMO resultado.
 */
import { describe, it, expect } from "vitest";
import * as app from "@/domain/rebanho/compraDaEntrada";

const servidor = await import("../../backend/src/modules/lotes/compraDaEntrada.js");

const CASOS_DA_COMPRA = [
  { nome: "vazio", e: {} },
  { nome: "sem nada (undefined)", e: undefined },
  { nome: "por cabeça, uma linha", e: { linhas: [{ cabecas: 50, peso_medio_kg: 300 }], preco_forma: "por_cabeca", preco_valor: 2500 } },
  {
    nome: "por @ com peso na origem e chegada pelas linhas, despesas",
    e: {
      linhas: [
        { cabecas: 40, peso_medio_kg: 290, peso_origem_medio_kg: 300 },
        { cabecas: 10, peso_medio_kg: 245, peso_origem_medio_kg: 250 },
      ],
      preco_forma: "por_arroba",
      preco_valor: "310,00".replace(",", "."),
      valor_frete: 1200,
      valor_comissao: "500",
      valor_outras_despesas: 80.5,
    },
  },
  { nome: "por kg com pesos totais no cabeçalho", e: { cabecas: 20, peso_origem_total_kg: 6000, peso_chegada_total_kg: 5820, preco_forma: "por_kg", preco_valor: 11.2 } },
  { nome: "por kg sem peso (preço nulo)", e: { linhas: [{ cabecas: 20 }], preco_forma: "por_kg", preco_valor: 11.2 } },
  { nome: "total com divisor 15 (kg de carcaça)", e: { linhas: [{ cabecas: 3, peso_medio_kg: 450 }], preco_forma: "total", preco_valor: 15000, divisor_arroba: 15 } },
  { nome: "forma inválida", e: { linhas: [{ cabecas: 3, peso_medio_kg: 450 }], preco_forma: "por_tonelada", preco_valor: 15000 } },
  { nome: "linha sem peso na origem: usa a chegada", e: { linhas: [{ cabecas: 10, peso_medio_kg: 200, peso_origem_medio_kg: 210 }, { cabecas: 5, peso_medio_kg: 180 }], preco_forma: "por_arroba", preco_valor: 300 } },
  { nome: "texto vazio e números em texto", e: { linhas: [{ cabecas: "12", peso_medio_kg: "" }], preco_forma: "por_cabeca", preco_valor: "", valor_frete: "" } },
];

const CASOS_DO_ROTULO = [
  { motivo_entrada: "Compra", fornecedor_nome: "Faz. Boa Vista", data_entrada: "2026-08-10" },
  { motivo_entrada: "Compra", cidade_origem: "Rio Verde", estado_origem: "GO", data_entrada: "2026-08-10T12:00:00" },
  { motivo_entrada: "Saldo inicial", numero_lote: "17", data_entrada: new Date("2026-01-02T00:00:00Z") },
  { motivo_entrada: "", numero_lote: null, data_entrada: null },
  { motivo_entrada: "Ajuste", fornecedor_nome: "   ", estado_origem: "MT", data_entrada: "10/08/2026" },
  {},
];

describe("compraDaEntrada — o app e o servidor dão o mesmo resultado", () => {
  it("exporta as mesmas constantes", () => {
    expect(app.FORMAS_DE_PRECO).toEqual(servidor.FORMAS_DE_PRECO);
    expect(app.DIVISOR_ARROBA_PADRAO).toBe(servidor.DIVISOR_ARROBA_PADRAO);
    expect(app.TIPOS_DE_ENTRADA).toEqual(servidor.TIPOS_DE_ENTRADA);
  });

  for (const { nome, e } of CASOS_DA_COMPRA) {
    it(`contasDaCompra: ${nome}`, () => {
      expect(app.contasDaCompra(/** @type {any} */ (e))).toEqual(servidor.contasDaCompra(/** @type {any} */ (e)));
    });
  }

  it("rotuloDaEntrada: mesmos rótulos", () => {
    for (const e of CASOS_DO_ROTULO) expect(app.rotuloDaEntrada(/** @type {any} */ (e)), JSON.stringify(e)).toBe(servidor.rotuloDaEntrada(/** @type {any} */ (e)));
  });

  it("os números da conta (exemplo do plano): 50 cab, @ a R$ 310, quebra de peso", () => {
    const c = app.contasDaCompra({
      linhas: [
        { cabecas: 40, peso_medio_kg: 290, peso_origem_medio_kg: 300 },
        { cabecas: 10, peso_medio_kg: 245, peso_origem_medio_kg: 250 },
      ],
      preco_forma: "por_arroba",
      preco_valor: 310,
      valor_frete: 1000,
    });
    // origem 40×300 + 10×250 = 14.500 kg; chegada 40×290 + 10×245 = 14.050 kg
    expect(c.peso_origem_total_kg).toBe(14500);
    expect(c.peso_chegada_total_kg).toBe(14050);
    expect(c.quebra_kg).toBe(450);
    expect(c.quebra_percentual).toBe(3.1);
    expect(c.arrobas).toBeCloseTo(483.3333, 4);
    expect(c.preco_total).toBe(149833.33);
    expect(c.custo_total).toBe(150833.33);
    expect(c.custo_por_cabeca).toBeCloseTo(3016.6667, 4);
  });

  it("rótulo do plano: 'Compra · Faz. Boa Vista · 10/08/2026' e, sem fornecedor nem cidade, o número", () => {
    expect(app.rotuloDaEntrada({ motivo_entrada: "Compra", fornecedor_nome: "Faz. Boa Vista", data_entrada: "2026-08-10" })).toBe("Compra · Faz. Boa Vista · 10/08/2026");
    expect(app.rotuloDaEntrada({ motivo_entrada: "Ajuste", numero_lote: 7, data_entrada: "2026-08-10" })).toBe("Ajuste · Nº 7 · 10/08/2026");
  });
});
