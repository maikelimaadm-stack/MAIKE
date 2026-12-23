import React from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { useDoStudio } from "@/hooks/useModulosCriados";
import { getPagePermission } from "@/lib/permissions";
import { t } from "@/lib/i18n";

/** O componente de `ui/checkbox` não tem tipos. */
const Caixa = /** @type {any} */ (Checkbox);
const BLOCO = "border-t border-[color:var(--ds-linha)] px-4 py-3";
const PILULA = "inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border border-[color:var(--ds-borda)] bg-[color:var(--ds-superficie)] px-3 py-1.5 text-[13px] text-[color:var(--ds-texto)]";
const MODULO = "mak-studio";
/** Confirmar, aprovar e cancelar só existem no módulo que pede confirmação. */
const DA_CONFIRMACAO = ["confirmar", "aprovar", "cancelar"];
/** @type {Record<string, string>} */
const ACOES = {
  get novo() { return t("settings.acaoCriar", "Criar"); }, get editar() { return t("common.editar", "Editar"); }, get excluir() { return t("common.excluir", "Excluir"); }, get confirmar() { return t("common.confirmar", "Confirmar"); },
  get aprovar() { return t("studio.aprovar", "Aprovar"); }, get cancelar() { return t("settings.acaoCancelar", "Cancelar um confirmado"); }, get exportar() { return t("common.exportar", "Exportar"); },
};
const comGrupo = (/** @type {any} */ d) => d.tipo === "modulo" || (d.tipo === "extensao" && d.documento.grupos_acesso?.length > 0);
const queSePermite = (/** @type {any[]} */ todos) => todos.filter(comGrupo);

/**
 * D-PROD-782 — o que a pessoa faz em cada módulo criado no MAK Studio, e que campos restritos ela vê ou altera. Vale também para os campos
 * novos de um cadastro: ali o acesso é o do cadastro, e aqui só os grupos. Só aparece para o administrador com o Studio ligado.
 * @param {{ formData: any, onChange: (campo: string, valor: any) => void }} props
 */
export default function PermissoesDoStudio({ formData, onChange }) {
  const { consulta: { data: definicoes = [] } } = useDoStudio({ escolher: queSePermite });
  if (!definicoes.length) return null;
  const linhas = /** @type {any[]} */ (formData.permissoes_telas ?? []);
  const liberados = /** @type {string[]} */ (formData.modulos_permitidos ?? []);
  const linhaDe = (/** @type {any} */ d) => getPagePermission({ permissoes_telas: linhas }, `studio:${d.id}`);
  /** @param {any} d @param {Record<string, any>} dados */
  const por = (d, dados) => {
    const antes = linhaDe(d);
    const nova = { ...(antes ?? { modulo_id: MODULO, modulo_nome: "MAK Studio", tela_id: `studio:${d.id}`, tela_nome: d.documento.nome, visualizar: false }), ...dados };
    onChange("permissoes_telas", antes ? linhas.map((l) => (l === antes ? nova : l)) : [...linhas, nova]);
    if (nova.visualizar && !liberados.includes(MODULO)) onChange("modulos_permitidos", [...liberados, MODULO]);
  };
  /** Alterar inclui ver. @param {any} d @param {string} grupo @param {"ver"|"editar"|null} valor */
  const porGrupo = (d, grupo, valor) => {
    const { [grupo]: _, ...outros } = linhaDe(d)?.grupos ?? {};
    const grupos = valor ? { ...outros, [grupo]: valor } : outros;
    // Nos campos novos de um cadastro não há "Usar": quem tem um grupo já usa.
    por(d, { grupos, ...(d.tipo === "extensao" ? { visualizar: Object.keys(grupos).length > 0 } : {}) });
  };
  return (
    <div className="mk-fm" data-testid="permissoes-do-studio">
      <section className="mk-fm__secao" aria-label={t("settings.criadosNoStudio", "Criados no MAK Studio")}>
        <div className="mk-fm__titulo">{t("settings.criadosNoStudio", "Criados no MAK Studio")}</div>
        <p className="mk-fm__sub px-4 pb-2">{t("settings.studioSoLigado", "Por enquanto, só vale para quem tem o MAK Studio ligado.")}</p>
        {definicoes.map((/** @type {any} */ d) => {
          const doc = d.documento;
          const linha = linhaDe(d);
          const cadastro = d.tipo === "extensao";
          const usa = cadastro || linha?.visualizar === true;
          return (
            <div key={d.id} className="mk-fm__grupo" data-testid={`permissao-studio-${d.id}`}>
              <label className="mk-fm__linha">
                <span className="mk-fm__textos"><span className="mk-fm__nome font-semibold">{cadastro ? t("settings.camposNovosDe", "Campos novos: {{nome}}", { nome: doc.nome }) : doc.nome}</span></span>
                {cadastro ? null : <><span className="text-[15px] text-[color:var(--ds-texto-2)]">{t("settings.usar", "Usar")}</span><Caixa checked={usa} onCheckedChange={(/** @type {any} */ v) => por(d, { visualizar: v === true })} aria-label={t("settings.usarNome", "Usar {{nome}}", { nome: doc.nome })} /></>}
              </label>
              {cadastro ? null : (
                <div className={`${BLOCO} ${usa ? "" : "opacity-50"}`}>
                  <div className="flex flex-wrap gap-2">
                    {Object.keys(ACOES).filter((a) => doc.fluxo?.confirmacao === true || !DA_CONFIRMACAO.includes(a)).map((a) => (
                      <label key={a} className={PILULA}><Caixa checked={linha?.[a] === true} disabled={!usa} onCheckedChange={(/** @type {any} */ v) => por(d, { [a]: v === true })} /><span>{ACOES[a]}</span></label>
                    ))}
                  </div>
                </div>
              )}
              {(doc.grupos_acesso ?? []).map((/** @type {{ id: string, nome: string }} */ g) => {
                const tem = usa ? linha?.grupos?.[g.id] : undefined;
                const campos = doc.campos.filter((/** @type {any} */ c) => c.grupo_acesso === g.id && c.aposentado !== true).map((/** @type {any} */ c) => c.rotulo).join(", ");
                return (
                  <div key={g.id} role="group" aria-label={g.nome} className={`${BLOCO} space-y-2 ${usa ? "" : "opacity-50"}`}>
                    <div>
                      <p className="text-[15px] font-semibold text-[color:var(--ds-texto)]">{t("settings.camposRestritos", "Campos restritos: {{grupo}}", { grupo: g.nome })}</p>
                      <p className="mk-fm__sub">{campos}</p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <label className={PILULA}><Caixa checked={tem === "ver" || tem === "editar"} disabled={!usa} onCheckedChange={(/** @type {any} */ v) => porGrupo(d, g.id, v === true ? "ver" : null)} /><span>{t("settings.verCampos", "Ver")}</span></label>
                      <label className={PILULA}><Caixa checked={tem === "editar"} disabled={!usa} onCheckedChange={(/** @type {any} */ v) => porGrupo(d, g.id, v === true ? "editar" : "ver")} /><span>{t("settings.alterarCampos", "Ver e alterar")}</span></label>
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })}
      </section>
    </div>
  );
}
