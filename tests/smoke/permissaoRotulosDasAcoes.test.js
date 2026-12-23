/** Toda ação extra de tela tem nome próprio na ficha de Permissões e no aviso de ação bloqueada (E-11). */
import { describe, it, expect } from "vitest";
import { ACTION_LABELS, EXTRA_ACTION_KEYS_BY_PAGE } from "@/lib/permissions";
import { rotuloDaAcaoExtra } from "@/components/usuarios/ConfiguracaoPermissoesTelas";

const acoes = Object.entries(EXTRA_ACTION_KEYS_BY_PAGE).flatMap(([tela, lista]) => lista.map((acao) => [tela, acao]));

describe("nome das ações extras", () => {
  it.each(acoes)("%s · %s", (tela, acao) => {
    expect(rotuloDaAcaoExtra(tela, acao)).not.toBe(acao);
    expect(ACTION_LABELS[acao]).toBeTruthy();
  });
});
