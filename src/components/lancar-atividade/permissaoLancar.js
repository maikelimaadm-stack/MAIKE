import { canPerformAction } from "@/lib/permissions";

/**
 * ATIVIDADES-G1 (D-PROD-510) — quem pode lançar atividade. É a mesma permissão da tela "Atividades" (menu Manejo):
 * a ação "novo" da tela `pec-lancar-atividade`. O administrador da fazenda tem tudo (`canPerformAction` já cobre).
 * Quem não tem, não vê o "Lançar atividade" do Mapa Geral.
 */
export const TELA_LANCAR_ATIVIDADE = "pec-lancar-atividade";
export const MODULO_LANCAR_ATIVIDADE = "manejo";

/** @param {any} permissao a permissão efetiva do usuário (`permissaoAtual`) */
export const permiteLancarAtividade = (permissao) => canPerformAction(permissao, TELA_LANCAR_ATIVIDADE, MODULO_LANCAR_ATIVIDADE, "novo");

/**
 * D-PROD-567 — a tela Planejamento (`pec-processos`): a guarda do servidor das rotas `/processos-area/:id/...` (lançar,
 * editar e excluir um lançamento do planejamento).
 */
export const TELA_PLANEJAMENTO = "pec-processos";
export const MODULO_PLANEJAMENTO = "manejo";
