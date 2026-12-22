import { t, textoEmPortugues } from "./i18n/estado.js";
export const ACTION_KEYS = ["visualizar", "novo", "salvar", "editar", "excluir", "importar", "exportar"];

export const ACTION_LABELS = {
  get visualizar() { return t("settings.permissaoVisualizar", "visualizar"); },
  get novo() { return t("settings.permissaoNovo", "criar novos registros"); },
  get salvar() { return t("settings.salvarAlteracoes", "salvar alterações"); },
  get editar() { return t("settings.permissaoEditar", "editar registros"); },
  get excluir() { return t("settings.permissaoExcluir", "excluir registros"); },
  get importar() { return t("settings.permissaoImportar", "importar dados"); },
  get exportar() { return t("settings.permissaoExportar", "exportar dados"); },
  get confirmar() { return t("settings.confirmarLancamentos", "confirmar lançamentos"); },
  get liquidar() { return t("settings.permissaoLiquidar", "registrar pagamentos e recebimentos"); },
  get estornar_liquidacao() { return t("settings.permissaoEstornarliquidacao", "estornar baixas"); },
  get cancelar() { return t("settings.cancelarLancamentos", "cancelar lançamentos"); },
  get inativar() { return t("settings.permissaoInativar", "inativar ou reativar registros"); },
  // D-PROD-257 — Estoque → Entradas.
  get entrada() { return t("settings.lancarEExcluirEntradasDeEstoque", "lançar e excluir entradas de estoque"); },
  // ATIVIDADES-F1 — Manejo → Processos.
  get ver_custo() { return t("settings.permissaoVerCusto", "ver custos (R$)"); },
};

/**
 * Ações EXTRAS de uma tela (D-PROD-155), gravadas na própria linha da tela em
 * `permissoes_telas` (sem coluna nova: `telaPermite` do servidor testa
 * `linha[acao] === true` para qualquer nome).
 *  - Central de Lançamentos: espelho de `GUARDAS.operacaoFinanceira`;
 *  - Patrimônio e Frota (D-PROD-157/161): `inativar` (inativar e reativar) em
 *    Bens Patrimoniais (vale também para famílias e tipos, que vivem nela) —
 *    espelho de `ACOES_PATRIMONIO_EXTRAS` e da guarda `edicaoPatrimonio`
 *    (backend/src/shared/auth/guardasRotas.js);
 *  - Abastecimentos (D-PROD-159/161): `cancelar` (cancelar/estornar o
 *    abastecimento) — espelho de `ACOES_ABASTECIMENTO_EXTRAS`;
 *  - D-PROD-383: as ações do Lançamento de Atividades (`op-atividades`) saíram com a tela; linhas já gravadas ficam
 *    inertes no JSON.
 * As telas antigas (`pat-familias-patrimoniais`, `pat-tipos-patrimoniais`,
 * `pat-perfis-medicao`, `pat-combustiveis`) e a ação `configurar_conversao`
 * saíram (D-PROD-162): linhas já gravadas ficam inertes no JSON.
 */
const ACOES_EXTRAS_PATRIMONIO = Object.freeze(["inativar"]);

export const EXTRA_ACTION_KEYS_BY_PAGE = Object.freeze({
  "ges-lancamentos-financeiros": Object.freeze(["confirmar", "liquidar", "estornar_liquidacao", "cancelar"]),
  "pat-bens-patrimoniais": ACOES_EXTRAS_PATRIMONIO,
  "pat-abastecimentos": Object.freeze(["cancelar"]),
  // D-PROD-257 — Estoque → Entradas: criar/editar observação/excluir entrada manual e saldo de implantação.
  // Espelho de `ACOES_ESTOQUE_EXTRAS`; `ajuste` (inventário) segue reservada e não existe.
  // D-PROD-264: `saida` — saída manual (custo médio) e motivos de saída.
  // D-PROD-272: `ajuste` — ajuste de inventário.
  "sup-estoque": Object.freeze(["entrada", "saida", "ajuste"]),
  // ATIVIDADES-F1 — Processos: `ver_custo` (custo do processo, da etapa, do lançamento e por pasto; sem ela o servidor
  // tira os valores da resposta). Espelho de `ACOES_PROCESSOS_EXTRAS`.
  "pec-processos": Object.freeze(["ver_custo"]),
});

/** @param {string} pageId @returns {readonly string[]} */
export const extraActionKeysOf = (pageId) => EXTRA_ACTION_KEYS_BY_PAGE[pageId] ?? [];

export const normalizePermissionRecord = (permission) => {
  if (!permission) return null;

  return {
    ...permission,
    modulos_permitidos: Array.isArray(permission.modulos_permitidos) ? permission.modulos_permitidos : [],
    permissoes_telas: Array.isArray(permission.permissoes_telas) ? permission.permissoes_telas : [],
    mobile_menu_ids: Array.isArray(permission.mobile_menu_ids) ? permission.mobile_menu_ids : [],
  };
};

/** IDs de menu que compartilham a mesma linha em `permissoes_telas` (retrocompat). */
export const PERMISSION_PAGE_ALIASES = {
  "adm-permissoes": "adm-usuarios",
};

export const resolvePermissionPageId = (pageId) => PERMISSION_PAGE_ALIASES[pageId] ?? pageId;

export const getPagePermission = (permission, pageId) => {
  const normalized = normalizePermissionRecord(permission);
  if (!normalized) return null;
  const direct = normalized.permissoes_telas.find((item) => item.tela_id === pageId);
  if (direct) return direct;
  const alias = resolvePermissionPageId(pageId);
  if (alias !== pageId) {
    return normalized.permissoes_telas.find((item) => item.tela_id === alias) || null;
  }
  return null;
};

/*
 * Avaliação FAIL-CLOSED (mesma regra do servidor, `backend/src/shared/auth/autorizacaoTela.js`):
 *  - sem registro → nada (antes: tudo liberado);
 *  - `is_admin` da linha → todas as telas/ações (concessão explícita de menu; não é
 *    o papel de administrador da fazenda — para ele o chamador monta o registro
 *    efetivo com `permissaoEfetiva`);
 *  - senão: módulo concedido E linha da tela com `visualizar === true` E a ação
 *    `=== true`. Tela sem linha → negada (antes: liberada).
 * Isto só decide o que a interface mostra; quem bloqueia de fato é o servidor (403).
 */
export const canAccessModule = (permission, moduleId) => {
  const normalized = normalizePermissionRecord(permission);
  if (!normalized) return false;
  if (normalized.is_admin === true) return true;
  return normalized.modulos_permitidos.includes(moduleId);
};

/**
 * D-PROD-735 — a lixeira não tem permissão própria: vê quem pode excluir alguma coisa, e o servidor só devolve os tipos
 * que a pessoa pode excluir (espelho de `entidadesPermitidas`, em `lixeiraTipos.js`).
 */
export const TELA_DA_LIXEIRA = "adm-lixeira";
const ACOES_DE_EXCLUIR = Object.freeze({
  // No estoque a exclusão segue a ação de lançar; nos bens e no rascunho financeiro, a de editar ou salvar.
  "sup-estoque": Object.freeze(["entrada", "saida", "ajuste"]),
  "pat-bens-patrimoniais": Object.freeze(["excluir", "editar", "salvar"]),
  "ges-lancamentos-financeiros": Object.freeze(["excluir", "salvar"]),
});

/** @param {any} permission */
export const podeVerLixeira = (permission) => {
  const normalized = normalizePermissionRecord(permission);
  if (!normalized) return false;
  if (normalized.is_admin === true) return true;
  return normalized.permissoes_telas.some(
    (linha) =>
      linha?.visualizar === true &&
      normalized.modulos_permitidos.includes(linha.modulo_id) &&
      (ACOES_DE_EXCLUIR[/** @type {keyof typeof ACOES_DE_EXCLUIR} */ (linha.tela_id)] ?? ["excluir"]).some((acao) => linha[acao] === true),
  );
};

export const canAccessPage = (permission, pageId, moduleId) => {
  const normalized = normalizePermissionRecord(permission);
  if (!normalized) return false;
  if (normalized.is_admin === true) return true;
  if (pageId === TELA_DA_LIXEIRA) return podeVerLixeira(normalized);
  if (!canAccessModule(normalized, moduleId)) return false;
  const pagePermission = getPagePermission(normalized, pageId);
  return pagePermission?.visualizar === true;
};

export const canPerformAction = (permission, pageId, moduleId, action) => {
  const normalized = normalizePermissionRecord(permission);
  if (!normalized) return false;
  if (normalized.is_admin === true) return true;
  if (!canAccessPage(normalized, pageId, moduleId)) return false;
  if (action === "visualizar") return true;
  return getPagePermission(normalized, pageId)?.[action] === true;
};

const createBasePagePermission = (moduleId, moduleTitle, page, defaultValue) => ({
  modulo_id: moduleId,
  // Nome gravado: sempre em português, seja qual for o idioma de quem libera.
  modulo_nome: textoEmPortugues(moduleTitle),
  tela_id: page.id,
  tela_nome: textoEmPortugues(page.title),
  visualizar: defaultValue,
  novo: defaultValue,
  salvar: defaultValue,
  editar: defaultValue,
  excluir: defaultValue,
  importar: defaultValue,
  exportar: defaultValue,
  // Linha nova já nasce com as ações extras da tela (restrita = todas desligadas).
  ...Object.fromEntries(extraActionKeysOf(page.id).map((acao) => [acao, defaultValue])),
});

export const createPagePermission = (moduleId, moduleTitle, page) =>
  createBasePagePermission(moduleId, moduleTitle, page, true);

export const createRestrictedPagePermission = (moduleId, moduleTitle, page) =>
  createBasePagePermission(moduleId, moduleTitle, page, false);

/**
 * D-PROD-710: a trava da tela lê o verbo do botão, e em outro idioma o verbo é outro. Os verbos em português valem
 * sempre (o que o servidor escreve chega em português) e os do idioma da tela se somam a eles; em português nada muda
 * ("Quitar" é pagar em português e remover em espanhol). O servidor decide de qualquer forma (403).
 * O idioma vem de quem chama. Daqui só sai import relativo e sem React: os testes do servidor carregam este arquivo no Node.
 * @type {Record<string, readonly [RegExp, string][]>}
 */
const VERBOS_POR_IDIOMA = {
  "pt-BR": [
    [/^(novo|criar|lancar|lançar|adicionar)\b/, "novo"],
    [/^(salvar|gravar|confirmar)\b/, "salvar"],
    [/^(editar)\b/, "editar"],
    [/^(excluir|remover|apagar)\b/, "excluir"],
    [/^(importar)\b/, "importar"],
    [/^(exportar)\b/, "exportar"],
  ],
  "en-US": [
    [/^(new|create|add)\b/, "novo"],
    [/^(save|confirm)\b/, "salvar"],
    [/^(edit)\b/, "editar"],
    [/^(delete|remove)\b/, "excluir"],
    [/^(import)\b/, "importar"],
    [/^(export)\b/, "exportar"],
  ],
  "es-419": [
    [/^(nuevo|nueva|crear|agregar)\b/, "novo"],
    [/^(guardar|confirmar)\b/, "salvar"],
    [/^(editar)\b/, "editar"],
    [/^(eliminar|quitar|borrar)\b/, "excluir"],
    [/^(importar)\b/, "importar"],
    [/^(exportar)\b/, "exportar"],
  ],
};

export const detectPermissionAction = (text = "", idioma = "pt-BR") => {
  const normalized = text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim()
    .toLowerCase();
  const verbos = idioma === "pt-BR" ? VERBOS_POR_IDIOMA["pt-BR"] : [...(VERBOS_POR_IDIOMA[idioma] ?? []), ...VERBOS_POR_IDIOMA["pt-BR"]];
  return verbos.find(([padrao]) => padrao.test(normalized))?.[1] ?? null;
};

/**
 * A ação que um botão da tela pede, pelo rótulo dele. O rótulo traduzido volta ao português antes: "Pagar título" em
 * espanhol é "Quitar título", que não apaga nada, e só o português dele diz isso.
 * @param {string} rotulo @param {string} idioma
 */
export const acaoDoRotulo = (rotulo, idioma) => {
  const original = textoEmPortugues(rotulo);
  return detectPermissionAction(original, original === String(rotulo).trim() ? idioma : "pt-BR");
};
