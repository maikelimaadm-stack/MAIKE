/**
 * D-PROD-414 — o botão "Mover" dos lotes no mapa do Google (site e app). O Google não arrasta os ícones dos lotes (no
 * app são marcadores nativos), então o mover é por dois toques: pega o lote, toca no pasto de destino, e abre a mesma
 * movimentação do arrastar do outro mapa.
 *  ML1. Regra pura do toque no lote (pegar, soltar, mover para o pasto do outro lote).
 *  ML2. Regra pura do toque no pasto (sem lote pego nada; o próprio pasto solta; outro pasto move).
 *  ML3. Frase da faixa.
 *  ML4. O Mapa Geral usa a regra: só no mapa do Google, com a permissão e o "Mover" ligado; a faixa diz o passo; o
 *       arrastar do outro mapa abre a mesma movimentação.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { fraseDoLotePego, toqueNoLoteAoMover, toqueNoPastoAoMover } from "@/domain/mapa/moverLotePorToque";

const L1 = { id: "l1", nome: "NOVILHAS", area_atual_id: "a1" };
const L2 = { id: "l2", nome: "BOIS", area_atual_id: "a1" };
const L3 = { id: "l3", nome: "VACAS", area_atual_id: "a2" };

describe("ML1 — toque no lote com o mover ligado", () => {
  it("sem lote pego: pega o lote (ou os lotes do ícone) com o pasto dele", () => {
    expect(toqueNoLoteAoMover({ pego: null, lotesTocados: [L1, L2] })).toEqual({ tipo: "pegar", pego: { lotes: [L1, L2], areaId: "a1" } });
    expect(toqueNoLoteAoMover({ pego: null, lotesTocados: L3 })).toEqual({ tipo: "pegar", pego: { lotes: [L3], areaId: "a2" } });
  });
  it("tocar de novo no lote pego solta; o lote de outro pasto é o destino", () => {
    const pego = { lotes: [L1], areaId: "a1" };
    expect(toqueNoLoteAoMover({ pego, lotesTocados: [L1, L2] })).toEqual({ tipo: "soltar" });
    expect(toqueNoLoteAoMover({ pego, lotesTocados: [L3] })).toEqual({ tipo: "mover", lotes: [L1], destinoId: "a2" });
  });
  it("lote sem pasto: nada", () => {
    expect(toqueNoLoteAoMover({ pego: null, lotesTocados: [{ id: "x" }] })).toEqual({ tipo: "nada" });
    expect(toqueNoLoteAoMover({ pego: null, lotesTocados: [] })).toEqual({ tipo: "nada" });
  });
});

describe("ML2 — toque no pasto com o mover ligado", () => {
  it("sem lote pego, nada (o pasto abre como sempre)", () => {
    expect(toqueNoPastoAoMover({ pego: null, areaTocadaId: "a2" })).toEqual({ tipo: "nada" });
  });
  it("o pasto do próprio lote solta; outro pasto move (id numérico vira texto)", () => {
    const pego = { lotes: [L1], areaId: "a1" };
    expect(toqueNoPastoAoMover({ pego, areaTocadaId: "a1" })).toEqual({ tipo: "soltar" });
    expect(toqueNoPastoAoMover({ pego, areaTocadaId: "a2" })).toEqual({ tipo: "mover", lotes: [L1], destinoId: "a2" });
    expect(toqueNoPastoAoMover({ pego: { lotes: [L1], areaId: "7" }, areaTocadaId: 8 })).toEqual({ tipo: "mover", lotes: [L1], destinoId: "8" });
    expect(toqueNoPastoAoMover({ pego, areaTocadaId: null })).toEqual({ tipo: "soltar" });
  });
});

describe("ML3 — a faixa", () => {
  it("um lote pelo nome, vários pela quantidade, com o pasto", () => {
    expect(fraseDoLotePego({ lotes: [L1], areaId: "a1" }, "PASTO 1")).toBe("Lote NOVILHAS (PASTO 1): toque no pasto de destino");
    expect(fraseDoLotePego({ lotes: [L1, L2], areaId: "a1" })).toBe("2 lotes: toque no pasto de destino");
  });
});

describe("ML4 — o Mapa Geral usa a regra", () => {
  const src = readFileSync("src/pages/MapaGeral.jsx", "utf8");
  it("só no mapa do Google, com a permissão de mover e o botão ligado; desligar solta o lote pego", () => {
    // D-PROD-455: a regra mora em `comoMoverLotes` (mapa do Google, permissão, "Mover" ligado, o mapa que não arrasta)
    // D-PROD-602: o celular entra na regra (lá o lote arrasta sempre)
    expect(src).toContain("podeMover: Boolean(mapaGeralPermissions.mover_lotes), moverLigado: dragLotesEnabled, celular });");
    // D-PROD-642: pegar o lote por toque só na aba Lotes; trocar de aba solta o lote pego
    expect(src).toContain("const moverPorToque = comoMover.porToque && acoesFoco.moverLotes;");
    expect(src).toMatch(/if \(!moverPorToque\) setLotePego\(null\);/);
    expect(src).toMatch(/useEffect\(\(\) => \{\s*setLotePego\(null\);\s*\}, \[focoAtivo\]\);/);
  });
  it("o toque no lote e no pasto passam pela regra; a faixa diz o próximo passo", () => {
    expect(src).toContain("aplicarToqueAoMover(toqueNoLoteAoMover({ pego: lotePegoRef.current, lotesTocados: l }));");
    expect(src).toContain("aplicarToqueAoMover(toqueNoPastoAoMover({ pego: lotePegoRef.current, areaTocadaId: area?.id }));");
    expect(src).toContain('data-testid="faixa-mover-lote"');
    // D-PROD-430: a frase sem lote pego veio para a regra (`fraseDoMoverLotes`; no app ensina o arrastar)
    expect(src).toContain("fraseDoMoverLotes(Boolean(mapaGoogleWeb?.arrastaLotes))");
  });
  it("mover pelo toque e pelo arrastar abrem a mesma movimentação com o pasto de destino", () => {
    expect(src).toContain("abrirMovimentacaoPara(acao.lotes, acao.destinoId);");
    expect(src).toContain("if (dest) abrirMovimentacaoPara(lotesNaArea, dest.id);");
    // D-PROD-430: a movimentação abre sozinha, sem os detalhes do pasto ao fundo
    expect(src).toMatch(/setMovimentacaoSozinha\(\{ lotes: [^}]*destinoId: destinoId \?\? null/);
    expect(src).toContain("apenasMovimentacao={{ areaDestinoId: movimentacaoSozinha.destinoId }}");
  });
});
