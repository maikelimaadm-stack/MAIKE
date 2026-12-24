import { lazy } from "react";
import { t } from "@/lib/i18n";

/**
 * D-PROD-746 — as partes do MAK Studio. Cada uma é uma tela própria, em arquivos próprios, baixada só quando aberta
 * (`?parte=<id>`). Para entrar, uma parte acrescenta UMA linha aqui; a página, a faixa de partes e o menu não mudam. Com uma
 * parte só, a faixa não aparece.
 *
 * A tela recebe `{ barra, empresaId }` e põe `barra` no topo: no `listBanner` do Base1 ou acima do conteúdo.
 * @typedef {{ barra: React.ReactNode, empresaId: string|null }} PropsDaParte
 * @typedef {{ id: string, readonly rotulo: string, readonly curto?: string, Tela: React.ComponentType<PropsDaParte>|null, explicita?: boolean }} ParteDoStudio `curto`: o nome que cabe no celular; `Tela` nula = os módulos, que são da própria página; `explicita`: os botões já seguem a regra do servidor, porque guardar só para si e gravar uma planilha não pedem a ação do Studio
 * @type {ReadonlyArray<ParteDoStudio>}
 */
export const PARTES_DO_STUDIO = Object.freeze([
  { id: "modulos", get rotulo() { return t("studio.modulos", "Módulos"); }, Tela: null },
  { id: "automacoes", get rotulo() { return t("automation.automacoes", "Automações"); }, Tela: lazy(() => import("@/components/makAutomacoes/ParteDeAutomacoes")) },
  { id: "relatorios", get rotulo() { return t("reports.relatorios", "Relatórios"); }, Tela: lazy(() => import("@/components/makRelatorios/ParteDeRelatorios")), explicita: true },
  { id: "importar", get rotulo() { return t("importer.importarPlanilha", "Importar planilha"); }, get curto() { return t("common.importar", "Importar"); }, Tela: lazy(() => import("@/components/makImportador/ParteDeImportacao")), explicita: true },
]);
