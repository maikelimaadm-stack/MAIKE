/**
 * ATIVIDADES-G1 (D-PROD-510) — permissão da tela "Lançar atividade" (`pec-lancar-atividade`, Manejo).
 * O administrador da fazenda enxerga e age em tudo, sem linha de Permissao no banco; quem não é administrador
 * começa sem nada (tela nova não herda permissão de outra). Mesma regra do servidor (autorizacaoTela.js).
 */
import { describe, expect, it } from "vitest";
import { permissaoEfetiva } from "@/services/sessionService";
import { canAccessPage, canPerformAction } from "@/lib/permissions";

const TELA = "pec-lancar-atividade";
const MODULO = "manejo";
const ADMIN = { login: "dono@exemplo.test", nome: "DONO", administrador_fazenda: true };
const COMUM = { login: "vaqueiro@exemplo.test", nome: "VAQUEIRO", administrador_fazenda: false };

describe("permissão da tela Lançar atividade", () => {
  it("o administrador da fazenda vê a tela e pode lançar, editar e excluir, sem linha no banco", () => {
    const efetiva = permissaoEfetiva(ADMIN, null);
    expect(canAccessPage(efetiva, TELA, MODULO)).toBe(true);
    for (const acao of ["novo", "editar", "excluir"]) {
      expect(canPerformAction(efetiva, TELA, MODULO, acao)).toBe(true);
    }
  });

  it("quem não é administrador começa sem a tela (sem concessão automática)", () => {
    const efetiva = permissaoEfetiva(COMUM, null);
    expect(canAccessPage(efetiva, TELA, MODULO)).toBe(false);
  });

  it("a concessão explícita da tela libera só as ações marcadas", () => {
    const registro = {
      user_email: COMUM.login,
      modulos_permitidos: [MODULO],
      permissoes_telas: [{ tela_id: TELA, modulo_id: MODULO, visualizar: true, novo: true, editar: false, excluir: false }],
    };
    const efetiva = permissaoEfetiva(COMUM, registro);
    expect(canAccessPage(efetiva, TELA, MODULO)).toBe(true);
    expect(canPerformAction(efetiva, TELA, MODULO, "novo")).toBe(true);
    expect(canPerformAction(efetiva, TELA, MODULO, "excluir")).toBe(false);
  });
});
