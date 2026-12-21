/**
 * D-PROD-455 — o "Mover" dos lotes não aparece enquanto o mapa do Google abre (site e app).
 *
 * O proprietário viu no site a faixa antiga "Mover lotes: toque no lote que quer mover". Ela vinha da escolha antiga
 * "Mover ligado", gravada no aparelho, e aparecia até o mapa do Google terminar de abrir (até lá o Mapa Geral não sabia
 * que o lote arrasta). A regra agora mora numa função pura, a mesma no app e no site.
 *
 *  MV1. Sem a permissão: nada.
 *  MV2. O outro mapa (o Google não abriu nesta sessão): o botão "Mover", como sempre.
 *  MV3. O mapa do Google ainda abrindo: nem botão nem faixa, mesmo com o "Mover" ligado.
 *  MV4. O mapa do Google que arrasta (site e APK novo): arrasta sempre, sem botão e sem faixa, mesmo com o "Mover" ligado.
 *  MV5. O mapa do Google que não arrasta (APK antigo): o botão e, ligado, os dois toques.
 *  MV6. O Mapa Geral usa a função para o botão, a faixa e o arrastar.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { comoMoverLotes } from "@/domain/mapa/moverLotePorToque";

const NADA = { arrastaSempre: false, porToque: false, botao: false };

describe("comoMoverLotes", () => {
  it("MV1 — sem a permissão de mover: nada, em qualquer mapa", () => {
    for (const mapaGoogle of [true, false]) {
      for (const mapa of [null, { arrastaLotes: true }, { arrastaLotes: false }]) {
        expect(comoMoverLotes({ mapaGoogle, mapa, podeMover: false, moverLigado: true })).toEqual(NADA);
      }
    }
  });

  it("MV2 — o outro mapa: só o botão (ele liga o arrastar)", () => {
    expect(comoMoverLotes({ mapaGoogle: false, mapa: null, podeMover: true, moverLigado: false })).toEqual({ ...NADA, botao: true });
    expect(comoMoverLotes({ mapaGoogle: false, mapa: null, podeMover: true, moverLigado: true })).toEqual({ ...NADA, botao: true });
  });

  it("MV3 — o mapa do Google ainda abrindo: nem botão nem faixa, mesmo com o Mover ligado", () => {
    expect(comoMoverLotes({ mapaGoogle: true, mapa: null, podeMover: true, moverLigado: true })).toEqual(NADA);
    expect(comoMoverLotes({ mapaGoogle: true, mapa: undefined, podeMover: true, moverLigado: false })).toEqual(NADA);
  });

  it("MV4 — o mapa do Google que arrasta: arrasta sempre, sem botão e sem faixa", () => {
    expect(comoMoverLotes({ mapaGoogle: true, mapa: { arrastaLotes: true }, podeMover: true, moverLigado: true })).toEqual({ ...NADA, arrastaSempre: true });
    expect(comoMoverLotes({ mapaGoogle: true, mapa: { arrastaLotes: true }, podeMover: true, moverLigado: false })).toEqual({ ...NADA, arrastaSempre: true });
  });

  it("MV5 — o mapa do Google que não arrasta (APK antigo): botão e, ligado, os dois toques", () => {
    expect(comoMoverLotes({ mapaGoogle: true, mapa: { arrastaLotes: false }, podeMover: true, moverLigado: false })).toEqual({ ...NADA, botao: true });
    expect(comoMoverLotes({ mapaGoogle: true, mapa: {}, podeMover: true, moverLigado: true })).toEqual({ arrastaSempre: false, porToque: true, botao: true });
  });
});

describe("MV6 — o Mapa Geral usa a função", () => {
  const src = readFileSync("src/pages/MapaGeral.jsx", "utf8");
  it("o botão, a faixa e o arrastar saem de comoMoverLotes, com o mapa do Google aberto (ou vazio enquanto abre)", () => {
    // D-PROD-602: o celular entra na regra (lá o lote arrasta sempre)
    expect(src).toContain("const comoMover = comoMoverLotes({ mapaGoogle, mapa: mapaGoogleWeb, podeMover: Boolean(mapaGeralPermissions.mover_lotes), moverLigado: dragLotesEnabled, celular });");
    // D-PROD-642: o botão, o arrastar e os dois toques valem só na aba Lotes (`acoesDoFoco(aba).moverLotes`)
    expect(src).toContain("showMoverButton={comoMover.botao && acoesFoco.moverLotes}");
    expect(src).toContain("const arrastaSempre = comoMover.arrastaSempre && acoesFoco.moverLotes;");
    expect(src).toContain("const moverPorToque = comoMover.porToque && acoesFoco.moverLotes;");
    expect(src).toContain("{moverPorToque && !editorAberto &&");
    expect(src).toContain("mapaGeralPermissions.mover_lotes && (dragLotesEnabled || arrastaSempre)");
    // a regra antiga, que mostrava a faixa enquanto o mapa abria, não volta
    expect(src).not.toContain("dragLotesEnabled && !mapaGoogleWeb?.arrastaLotes");
  });
});
