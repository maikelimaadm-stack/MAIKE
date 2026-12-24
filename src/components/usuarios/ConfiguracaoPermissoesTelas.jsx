import React from "react";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { toast } from "sonner";
import { ACTION_KEYS, createRestrictedPagePermission, extraActionKeysOf, getPagePermission } from "@/lib/permissions";
import { MAPA_GERAL_PERMISSION_GROUPS, normalizeMapaGeralPermissions } from "@/lib/mapaGeralPermissions";
import { t, tn } from "@/lib/i18n";

const ACTION_LABELS = {
  get visualizar() { return t("settings.ver", "VER"); },
  get novo() { return t("settings.novo", "NOVO"); },
  get salvar() { return t("settings.salvar", "SALVAR"); },
  get editar() { return t("settings.editar", "EDITAR"); },
  get excluir() { return t("settings.excluir", "EXCLUIR"); },
  get importar() { return t("settings.importar", "IMPORTAR"); },
  get exportar() { return t("settings.exportar", "EXPORTAR"); },
};

/**
 * D-PROD-567: "Botões do menu mobile (até 4)" fica escondido. A barra de baixo do celular é fixa (Início, Mapa,
 * Módulos, Entradas, Bebedouros) e nada lê `mobile_menu_ids` para montá-la: um ajuste sem efeito parecia função
 * quebrada. O campo continua guardado como está (nada é apagado); ligar de verdade é outra missão.
 */
const BOTOES_DO_MENU_MOBILE_LIGADOS = false;

/** Checkbox das ações extras (o componente de `ui/checkbox` não tem tipos). */
const CheckboxAcaoExtra = /** @type {any} */ (Checkbox);

/** Ações extras (D-PROD-155; D-PROD-157 `inativar`; D-PROD-200 atividades) — só aparecem na tela que as declara. */
const EXTRA_ACTION_LABELS = {
  get confirmar() { return t("settings.confirmarLancamento", "CONFIRMAR LANÇAMENTO"); },
  get liquidar() { return t("settings.registrarPagamentoRecebimento", "REGISTRAR PAGAMENTO/RECEBIMENTO"); },
  get estornar_liquidacao() { return t("settings.estornarBaixa", "ESTORNAR BAIXA"); },
  get cancelar() { return t("settings.cancelarLancamento", "CANCELAR LANÇAMENTO"); },
  get inativar() { return t("settings.inativarReativar", "INATIVAR/REATIVAR"); },
  get reabrir() { return t("settings.reabrirAtividade", "REABRIR ATIVIDADE"); },
  get lancar_apontamento() { return t("settings.lancarApontamento", "LANÇAR APONTAMENTO"); },
  get editar_apontamento() { return t("settings.editarApontamento", "EDITAR APONTAMENTO"); },
  get cancelar_apontamento() { return t("settings.cancelarApontamento", "CANCELAR APONTAMENTO"); },
  get entrada() { return t("settings.lancarEntradaDeEstoque", "LANÇAR ENTRADA"); },
  get saida() { return t("settings.lancarSaidaDeEstoque", "LANÇAR SAÍDA"); },
  get ajuste() { return t("settings.ajustarInventario", "AJUSTAR INVENTÁRIO"); },
  get ver_custo() { return t("settings.verCustos", "VER CUSTOS"); },
};

/**
 * Rótulos POR TELA (D-PROD-159), consultados antes dos globais: em Abastecimentos
 * `cancelar` estorna o abastecimento (a Central segue "CANCELAR LANÇAMENTO").
 * D-PROD-162: o fator kg/L (`configurar_conversao`) saiu; uma linha antiga que
 * ainda o tenha fica no JSON, sem caixa nem efeito.
 */
const EXTRA_ACTION_LABELS_POR_TELA = {
  "pat-abastecimentos": {
    get cancelar() { return t("settings.cancelarEstornarAbastecimento", "CANCELAR/ESTORNAR ABASTECIMENTO"); },
  },
};

/** @param {string} pageId @param {string} action */
export const rotuloDaAcaoExtra = (pageId, action) => EXTRA_ACTION_LABELS_POR_TELA[pageId]?.[action] ?? EXTRA_ACTION_LABELS[action] ?? action;

/**
 * Título do bloco de ações extras: a Central de Lançamentos age sobre o
 * lançamento; Abastecimentos sobre o abastecimento; Bens Patrimoniais sobre o cadastro.
 */
const TITULO_DAS_ACOES_EXTRAS = {
  get "ges-lancamentos-financeiros"() { return t("settings.acoesDoLancamento", "Ações do lançamento"); },
  get "pat-abastecimentos"() { return t("settings.acoesDoAbastecimento", "Ações do abastecimento"); },
};
const tituloDasAcoesExtras = (pageId) => TITULO_DAS_ACOES_EXTRAS[pageId] ?? t("settings.acoesDoCadastro", "Ações do cadastro");

/** Bloco de dentro do cartão da tela: a mesma linha fina das listas agrupadas (D-PROD-555). */
const BLOCO = "border-t border-[color:var(--ds-linha)] px-4 py-3";
/** Cada ação é uma pílula com a caixa de seleção, nas cores do tema. */
const PILULA =
  "inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border border-[color:var(--ds-borda)] bg-[color:var(--ds-superficie)] px-3 py-1.5 text-[13px] text-[color:var(--ds-texto)]";
/** Mostra o rótulo guardado em maiúsculas com só a primeira letra grande (o texto do rótulo não muda). */
const CAIXA_NORMAL = "inline-block lowercase first-letter:uppercase";

export default function ConfiguracaoPermissoesTelas({ formData, onChange, modules }) {
  const modulosPermitidos = formData.modulos_permitidos || [];
  const permissoesTelas = formData.permissoes_telas || [];
  const mobileMenuIds = formData.mobile_menu_ids || [];
  // Telas que existem no menu. Um id antigo gravado (ex.: telas removidas pela
  // D-PROD-162) fica no JSON, mas não aparece nem conta no limite de 4 botões.
  const idsDeTelasDoMenu = new Set(modules.flatMap((module) => (module.pages || []).map((page) => page.id)));
  const mapaGeralPermissions = normalizeMapaGeralPermissions(formData.mapa_geral_permissoes);

  const handleToggleModulo = (moduleId) => {
    const nextModules = modulosPermitidos.includes(moduleId)
      ? modulosPermitidos.filter((id) => id !== moduleId)
      : [...modulosPermitidos, moduleId];

    const modulo = modules.find((module) => module.id === moduleId);
    const paginasDoModulo = modulo?.pages || [];
    const pageIds = paginasDoModulo.map((page) => page.id);

    onChange("modulos_permitidos", nextModules);

    const missingPermissions = paginasDoModulo
      .filter((page) => !permissoesTelas.some((item) => item.tela_id === page.id))
      .map((page) => createRestrictedPagePermission(moduleId, modulo.title, page));

    if (missingPermissions.length > 0) {
      onChange("permissoes_telas", [...permissoesTelas, ...missingPermissions]);
    }

    if (!nextModules.includes(moduleId)) {
      onChange(
        "mobile_menu_ids",
        mobileMenuIds.filter((id) => !pageIds.includes(id))
      );
    }
  };

  const handlePagePermission = (module, page, field, checked) => {
    const current = getPagePermission({ permissoes_telas: permissoesTelas }, page.id) || createRestrictedPagePermission(module.id, module.title, page);
    const nextPermission = { ...current, [field]: !!checked };
    const nextPermissions = permissoesTelas.some((item) => item.tela_id === page.id)
      ? permissoesTelas.map((item) => (item.tela_id === page.id ? nextPermission : item))
      : [...permissoesTelas, nextPermission];

    onChange("permissoes_telas", nextPermissions);

    if (field === "visualizar" && !checked) {
      onChange(
        "mobile_menu_ids",
        mobileMenuIds.filter((id) => id !== page.id)
      );
    }
  };

  const handleMobileToggle = (pageId) => {
    if (mobileMenuIds.includes(pageId)) {
      onChange("mobile_menu_ids", mobileMenuIds.filter((id) => id !== pageId));
      return;
    }

    if (mobileMenuIds.filter((id) => idsDeTelasDoMenu.has(id)).length >= 4) {
      toast.error(t("settings.selecioneNoMaximo4TelasParaO", "Selecione no máximo 4 telas para o menu mobile."));
      return;
    }

    onChange("mobile_menu_ids", [...mobileMenuIds, pageId]);
  };

  const handleMapaGeralPermission = (field, checked) => {
    onChange("mapa_geral_permissoes", {
      ...mapaGeralPermissions,
      [field]: !!checked,
    });
  };

  const modulesAtivos = modules.filter((module) => modulosPermitidos.includes(module.id));
  const paginasMobile = modulesAtivos.flatMap((module) =>
    module.pages.filter((page) => {
      if (page.soVisualizar || page.acoes) return false; // D-PROD-595: permissão sem tela não vira botão do menu
      const permission = getPagePermission({ permissoes_telas: permissoesTelas }, page.id);
      return permission?.visualizar === true;
    })
  );

  // D-PROD-555: cada bloco é um grupo da lista de ajustes (cartão arredondado com linhas finas), nas cores do tema,
  // e o texto aparece em caixa normal (os rótulos guardados continuam os mesmos; só o desenho muda).
  return (
    <div className="mk-fm">
      <section className="mk-fm__secao" aria-label={t("settings.modulosPermitidos2", "Módulos Permitidos")}>
        <div className="mk-fm__titulo">{t("settings.modulosPermitidos", "Módulos Permitidos *")}</div>
        <div className="mk-fm__grupo">
          {modules.map((module) => (
            <label key={module.id} className="mk-fm__linha">
              <span className="mk-fm__textos">
                <span className="mk-fm__nome">{module.title}</span>
              </span>
              {modulosPermitidos.includes(module.id) && (
                <Badge variant="outline" tom="ok">
                  {t("settings.liberado", "Liberado")}
                </Badge>
              )}
              <Checkbox
                checked={modulosPermitidos.includes(module.id)}
                onCheckedChange={() => handleToggleModulo(module.id)}
              />
            </label>
          ))}
        </div>
      </section>

      {BOTOES_DO_MENU_MOBILE_LIGADOS && modulesAtivos.length > 0 && (
        <section className="mk-fm__secao" aria-label={t("settings.botoesDoMenuMobile", "Botões do menu mobile")}>
          <div className="mk-fm__titulo">{t("settings.botoesDoMenuMobileAte4", "Botões do menu mobile (até 4)")}</div>
          <div className="mk-fm__grupo">
            {paginasMobile.map((page) => (
              <label key={page.id} className="mk-fm__linha">
                <span className="mk-fm__textos">
                  <span className="mk-fm__nome">{page.title}</span>
                </span>
                <Checkbox
                  checked={mobileMenuIds.includes(page.id)}
                  onCheckedChange={() => handleMobileToggle(page.id)}
                />
              </label>
            ))}
          </div>
        </section>
      )}

      {modulesAtivos.map((module) => (
        <section key={module.id} className="mk-fm__secao" aria-label={module.title}>
          <div className="mk-fm__titulo flex items-center justify-between gap-2">
            <div>{module.title}</div>
            <Badge variant="outline">{tn("settings.telasDoModulo", { one: "{{nPages}} TELA", other: "{{nPages}} TELAS" }, { count: module.pages.length, nPages: module.pages.length })}</Badge>
          </div>

          {module.pages.map((page) => {
            const permission = getPagePermission({ permissoes_telas: permissoesTelas }, page.id) || createRestrictedPagePermission(module.id, module.title, page);
            const bloqueada = !permission.visualizar;

            return (
              <div key={page.id} className="mk-fm__grupo">
                <label className="mk-fm__linha">
                  <span className="mk-fm__textos">
                    <span className="mk-fm__nome font-semibold">{page.title}</span>
                  </span>
                  <span className="text-[15px] text-[color:var(--ds-texto-2)]">{page.soVisualizar ? t("settings.usar", "Usar") : t("settings.visualizar", "Visualizar")}</span>
                  <Checkbox
                    checked={permission.visualizar}
                    onCheckedChange={(checked) => handlePagePermission(module, page, "visualizar", checked)}
                  />
                </label>

                {!page.soVisualizar && (
                <div className={`${BLOCO} ${bloqueada ? "opacity-50" : ""}`}>
                  <div className="flex flex-wrap gap-2">
                    {ACTION_KEYS.filter((action) => action !== "visualizar" && (page.acoes?.includes(action) ?? true)).map((action) => (
                      <label key={action} className={PILULA}>
                        <Checkbox
                          checked={permission[action]}
                          disabled={bloqueada}
                          onCheckedChange={(checked) => handlePagePermission(module, page, action, checked)}
                        />
                        <span className={CAIXA_NORMAL}>{ACTION_LABELS[action]}</span>
                      </label>
                    ))}
                  </div>
                </div>
                )}

                {extraActionKeysOf(page.id).length > 0 && (
                  <div data-testid={`acoes-extras-${page.id}`} className={`${BLOCO} space-y-2 ${bloqueada ? "opacity-50" : ""}`}>
                    <div>
                      <p className="text-[15px] font-semibold text-[color:var(--ds-texto)]">{tituloDasAcoesExtras(page.id)}</p>
                      <p className="mk-fm__sub">{t("settings.cadaAcaoELiberadaAParteNenhuma", "Cada ação é liberada à parte; nenhuma vem ligada.")}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {extraActionKeysOf(page.id).map((action) => (
                        <label key={action} className={PILULA}>
                          <CheckboxAcaoExtra
                            checked={permission[action] === true}
                            disabled={bloqueada}
                            onCheckedChange={(checked) => handlePagePermission(module, page, action, checked)}
                          />
                          <span className={CAIXA_NORMAL}>{rotuloDaAcaoExtra(page.id, action)}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                )}

                {page.id === "pec-mapa-geral" && (
                  <div className={`${BLOCO} space-y-3 ${bloqueada ? "opacity-50" : ""}`}>
                    <div>
                      <p className="text-[15px] font-semibold text-[color:var(--ds-texto)]">{t("settings.permissoesInternasDoMapaGeral", "Permissões internas do Mapa Geral")}</p>
                      <p className="mk-fm__sub">{t("settings.aoLiberarATelaTudoContinuaBloqueado", "Ao liberar a tela, tudo continua bloqueado; abaixo você escolhe o que o usuário vê e faz dentro dela.")}</p>
                    </div>

                    {MAPA_GERAL_PERMISSION_GROUPS.map((group) => (
                      <div key={group.title} className="space-y-2">
                        <p className="text-[13px] font-semibold text-[color:var(--ds-texto-2)]">{group.title}</p>
                        <div className="flex flex-wrap gap-2">
                          {group.items.map((item) => (
                            <label key={item.key} className={PILULA}>
                              <Checkbox
                                checked={mapaGeralPermissions[item.key]}
                                disabled={bloqueada}
                                onCheckedChange={(checked) => handleMapaGeralPermission(item.key, checked)}
                              />
                              <span className={CAIXA_NORMAL}>{item.label}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })}
        </section>
      ))}
    </div>
  );
}
