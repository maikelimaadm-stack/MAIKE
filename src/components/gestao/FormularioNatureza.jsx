import React, { useMemo, useState } from "react";
import { DENSIDADE_BASE1 } from "@/components/cadastro/base1/B1Field";
import { B1ChaveRow } from "@/components/cadastro/base1/Base1Ui";
import Base1PanelTabs from "@/components/cadastro/base1/Base1PanelTabs";
import CadastroFormShell from "@/components/cadastro/base1/CadastroFormShell";
import { notifyWarning } from "@/lib/maikeNotify";
import { AvisoGestao, CampoSelect, CampoTexto } from "@/components/gestao/GestaoFormParts";
import SeletorPaginadoGestao from "@/components/financeiroGestao/SeletorPaginadoGestao";
import { ROTULO_TIPO_NATUREZA, caminhoDoPai, ehTipoNatureza, listarOpcoesPaiNatureza } from "@/services/naturezaFinanceiraService";
import { t } from "@/lib/i18n";

export const FORMULARIO_NATUREZA_ID = "formulario-natureza-financeira-base1";

const OPCOES_TIPO = [
  { value: "DESPESA", get label() { return ROTULO_TIPO_NATUREZA.DESPESA; } },
  { value: "RECEITA", get label() { return ROTULO_TIPO_NATUREZA.RECEITA; } },
];

/**
 * Formulário da Natureza Financeira gerencial (D-PROD-153).
 *  - criação: Receita ou Despesa escolhido EXPLICITAMENTE (sem padrão);
 *    trocar o tipo limpa o pai escolhido;
 *  - edição: tipo fixo (só leitura; o servidor não aceita mudar), pai editável;
 *  - pai por seletor paginado no servidor, só do mesmo tipo.
 *
 * @param {{
 *   empresaId: string|null,
 *   onSubmit: (dados: object) => void,
 *   initialData?: any,
 *   readOnly?: boolean,
 * }} props
 */
export default function FormularioNatureza({ empresaId, onSubmit, initialData = null, readOnly = false }) {
  const editando = Boolean(initialData?.id);
  const [form, setForm] = useState(() => ({
    tipo: ehTipoNatureza(initialData?.tipo) ? initialData.tipo : "",
    nome: initialData?.nome || "",
    descricao: initialData?.descricao || "",
    pai: initialData?.pai_id ? { id: String(initialData.pai_id), rotulo: caminhoDoPai(initialData) || t("inventory.paiAtual", "Pai atual") } : null,
    ativo: initialData?.ativo !== false,
  }));
  const [erros, setErros] = useState(/** @type {{ tipo?: boolean, nome?: boolean }} */ ({}));
  const [abaAtiva, setAbaAtiva] = useState("identificacao");

  const abas = useMemo(() => [{ id: "identificacao", label: t("inventory.identificacao", "Identificação") }], []);

  const set = (campo, valor) => setForm((prev) => ({ ...prev, [campo]: valor }));
  const tipoPai = ehTipoNatureza(form.tipo) ? form.tipo : null;
  const excluirIdPai = editando ? String(initialData.id) : null;

  const trocarTipo = (tipo) => {
    // Pai precisa ser do mesmo tipo: trocar o tipo apaga a escolha anterior.
    setForm((prev) => (prev.tipo === tipo ? prev : { ...prev, tipo, pai: null }));
    setErros((e) => ({ ...e, tipo: false }));
  };

  const enviar = (e) => {
    e.preventDefault();
    if (readOnly) return;
    const faltando = { tipo: !editando && !ehTipoNatureza(form.tipo), nome: !form.nome.trim() };
    if (faltando.tipo || faltando.nome) {
      setErros(faltando);
      const nomes = [faltando.tipo ? t("inventory.tipoReceitaOuDespesa", "Tipo (Receita ou Despesa)") : null, faltando.nome ? t("common.nome", "Nome") : null].filter(Boolean).join(", ");
      notifyWarning(t("common.atencao", "Atenção"), t("inventory.preenchaOCampoObrigatorio", "Preencha o campo obrigatório: {{nomes}}.", { nomes }));
      return;
    }
    const comum = { nome: form.nome.trim().toUpperCase(), descricao: form.descricao, pai_id: form.pai?.id ?? null };
    onSubmit(editando ? { ...comum, ativo: form.ativo } : { tipo: form.tipo, ...comum });
  };

  return (
    <CadastroFormShell embedded title={editando ? t("inventory.editarNaturezaFinanceira", "Editar natureza financeira") : t("inventory.novaNaturezaFinanceira", "Nova natureza financeira")}>
      <div className="mg-b1-record-form">
        <form id={FORMULARIO_NATUREZA_ID} onSubmit={enviar} className="b1 w-full min-h-0" noValidate data-testid="b1-form" data-densidade={DENSIDADE_BASE1}>
          <Base1PanelTabs
            tabs={abas}
            value={abaAtiva}
            onChange={setAbaAtiva}
            animate={!readOnly}
            animationKey={initialData?.id ?? "nova"}
            renderPanel={() => (
              <div className="mg-b1-form-grid w-full min-h-0">
                {editando ? (
                  <CampoTexto label={t("inventory.tipo", "Tipo")} span={6} value={ROTULO_TIPO_NATUREZA[form.tipo] || ""} onChange={() => {}} readOnly />
                ) : (
                  <CampoSelect
                    label={t("inventory.tipo", "Tipo")}
                    required
                    span={6}
                    value={form.tipo}
                    onChange={trocarTipo}
                    options={OPCOES_TIPO}
                    readOnly={readOnly}
                    placeholder={t("inventory.escolhaReceitaOuDespesa", "— Escolha Receita ou Despesa —")}
                    error={erros.tipo ? t("inventory.obrigatorioEscolhaReceitaOuDespesa", "Obrigatório: escolha Receita ou Despesa") : undefined}
                  />
                )}
                <CampoTexto
                  label={t("common.nome", "Nome")}
                  required
                  span={6}
                  value={form.nome}
                  onChange={(v) => {
                    set("nome", v);
                    setErros((x) => ({ ...x, nome: false }));
                  }}
                  readOnly={readOnly}
                  maxLength={120}
                  error={erros.nome ? t("inventory.obrigatorio", "Obrigatório") : undefined}
                  placeholder={t("common.nome", "Nome")}
                />
                {/* Natureza pai (D-PROD-153): paginada e pesquisada no servidor, na lista do sistema no iPhone; sem pai = raiz
                    (o ✕ do campo limpa). Só ativas do tipo do formulário; na edição o servidor tira o nó e a subárvore. */}
                <SeletorPaginadoGestao
                  rotulo={t("inventory.naturezaPai", "Natureza pai")}
                  testId="seletor-pai-natureza"
                  chave={["naturezas-pais", empresaId, tipoPai, excluirIdPai]}
                  buscar={(a) => listarOpcoesPaiNatureza(empresaId, { tipo: tipoPai, excluirId: excluirIdPai, ...a })}
                  value={form.pai}
                  onChange={(o) => set("pai", o ? { id: String(o.id), rotulo: o.caminho || o.nome } : null)}
                  rotuloDaOpcao={(o) => String(o?.caminho || o?.nome || "")}
                  readOnly={readOnly}
                  bloqueadoMotivo={!readOnly && (!tipoPai || !empresaId) ? t("inventory.escolhaOTipoAntes", "Escolha o tipo antes") : null}
                  permitirLimpar
                  textoSemOpcoes={t("inventory.nenhumaNaturezaAtivaDesteTipoParaSer", "Nenhuma natureza ativa deste tipo para ser pai.")}
                  span={12}
                />
                <CampoTexto label={t("inventory.descricao", "Descrição")} span={12} value={form.descricao} onChange={(v) => set("descricao", v)} readOnly={readOnly} maxLength={500} />
                <B1ChaveRow
                  label={t("common.ativo", "Ativo")}
                  span={6}
                  checked={form.ativo}
                  onChange={readOnly || !editando ? undefined : (v) => set("ativo", v)}
                  disabled={readOnly || !editando}
                  ariaLabel={t("inventory.naturezaFinanceiraAtiva", "Natureza financeira ativa")}
                />
                <div className="col-span-12">
                  <AvisoGestao tone="blue" testId="natureza-nota-etapas">
                    {t("inventory.naturezaFinanceiraEUmCatalogoGerencialNao", "Natureza financeira é um catálogo gerencial (não é plano de contas e não gera lançamento). A associação com Parceiros, Centros e operações será feita nas próximas etapas.")}
                  </AvisoGestao>
                </div>
              </div>
            )}
          />
        </form>
      </div>
    </CadastroFormShell>
  );
}
