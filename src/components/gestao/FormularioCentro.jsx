import React, { useMemo, useState } from "react";
import { DENSIDADE_BASE1 } from "@/components/cadastro/base1/B1Field";
import { B1ChaveRow } from "@/components/cadastro/base1/Base1Ui";
import Base1PanelTabs from "@/components/cadastro/base1/Base1PanelTabs";
import CadastroFormShell from "@/components/cadastro/base1/CadastroFormShell";
import { notifyWarning } from "@/lib/maikeNotify";
import { CampoSelect, CampoTexto } from "@/components/gestao/GestaoFormParts";
import { t } from "@/lib/i18n";

/**
 * Formulário de Centro de Custo / Centro de Resultado (D-PROD-146): nome,
 * descrição, pai (hierarquia opcional) e situação. As opções de pai já chegam
 * sem o próprio nó e sem os descendentes; o servidor também barra ciclo.
 *
 * @param {{
 *   formId: string,
 *   rotulo: string,
 *   onSubmit: (dados: object) => void,
 *   initialData?: any,
 *   readOnly?: boolean,
 *   opcoesPai: Array<{ id: string, caminho?: string, nome: string }>,
 *   carregandoPais?: boolean,
 *   erroPais?: string|null,
 * }} props
 */
export default function FormularioCentro({ formId, rotulo, onSubmit, initialData = null, readOnly = false, opcoesPai, carregandoPais = false, erroPais = null }) {
  const [form, setForm] = useState(() => ({
    nome: initialData?.nome || "",
    descricao: initialData?.descricao || "",
    pai_id: initialData?.pai_id || "",
    ativo: initialData?.ativo !== false,
  }));
  const [erroNome, setErroNome] = useState(false);
  const [abaAtiva, setAbaAtiva] = useState("identificacao");

  const opcoes = useMemo(() => {
    const lista = (opcoesPai ?? []).map((o) => ({ value: o.id, label: o.caminho || o.nome }));
    // Pai atual fora das opções (ex.: inativo): continua exibido; só não é oferecido a outros.
    if (initialData?.pai_id && !lista.some((o) => o.value === initialData.pai_id)) {
      lista.unshift({ value: initialData.pai_id, label: t("inventory.atual", "{{pai_nome}} (atual)", { pai_nome: initialData.pai_nome || t("inventory.paiAtual", "Pai atual") }) });
    }
    return lista;
  }, [opcoesPai, initialData]);

  const set = (campo, valor) => setForm((prev) => ({ ...prev, [campo]: valor }));

  const enviar = (e) => {
    e.preventDefault();
    if (readOnly) return;
    if (!form.nome.trim()) {
      setErroNome(true);
      notifyWarning(t("common.atencao", "Atenção"), t("inventory.preenchaOCampoObrigatorioNome", "Preencha o campo obrigatório: Nome."));
      return;
    }
    onSubmit({
      nome: form.nome.trim().toUpperCase(),
      descricao: form.descricao,
      pai_id: form.pai_id || null,
      ...(initialData?.id ? { ativo: form.ativo } : {}),
    });
  };

  const abas = useMemo(() => [{ id: "identificacao", label: t("inventory.identificacao", "Identificação") }], []);

  return (
    <CadastroFormShell embedded title={initialData?.id ? t("inventory.editar", "Editar {{rotulo}}", { rotulo }) : t("inventory.novo", "Novo {{rotulo}}", { rotulo })}>
      <div className="mg-b1-record-form">
        <form id={formId} onSubmit={enviar} className="b1 w-full min-h-0" noValidate data-testid="b1-form" data-densidade={DENSIDADE_BASE1}>
          <Base1PanelTabs
            tabs={abas}
            value={abaAtiva}
            onChange={setAbaAtiva}
            animate={!readOnly}
            animationKey={initialData?.id ?? "novo"}
            renderPanel={() => (
              <div className="mg-b1-form-grid w-full min-h-0">
                <CampoTexto
                  label={t("common.nome", "Nome")}
                  required
                  span={6}
                  value={form.nome}
                  onChange={(v) => {
                    set("nome", v);
                    setErroNome(false);
                  }}
                  readOnly={readOnly}
                  maxLength={120}
                  error={erroNome ? t("inventory.obrigatorio", "Obrigatório") : undefined}
                  placeholder={t("common.nome", "Nome")}
                />
                <CampoSelect
                  label={carregandoPais ? t("inventory.centroPaiCarregando", "Centro pai (carregando…)") : t("inventory.centroPai", "Centro pai")}
                  span={6}
                  value={form.pai_id}
                  onChange={(v) => set("pai_id", v)}
                  options={opcoes}
                  readOnly={readOnly}
                  placeholder={t("inventory.nenhumRaiz", "— Nenhum (raiz) —")}
                  error={!readOnly && erroPais ? erroPais : undefined}
                />
                <CampoTexto label={t("inventory.descricao", "Descrição")} span={12} value={form.descricao} onChange={(v) => set("descricao", v)} readOnly={readOnly} maxLength={500} />
                <B1ChaveRow label={t("common.ativo", "Ativo")} span={6} checked={form.ativo} onChange={readOnly || !initialData?.id ? undefined : (v) => set("ativo", v)} disabled={readOnly || !initialData?.id} ariaLabel={t("inventory.ativo", "{{rotulo}} ativo", { rotulo })} />
              </div>
            )}
          />
        </form>
      </div>
    </CadastroFormShell>
  );
}
