import React, { useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronUp, Minus, Plus, Trash2 } from "lucide-react";
import B1Field, { B1_FIELD_CTL_CLS, B1TituloGrupo, DENSIDADE_BASE1 } from "@/components/cadastro/base1/B1Field";
import { B1ChaveRow } from "@/components/cadastro/base1/Base1Ui";
import B1Select from "@/components/cadastro/base1/B1Select";
import CadastroFormShell from "@/components/cadastro/base1/CadastroFormShell";
import CadastroFormActions from "@/components/cadastro/base1/CadastroFormActions";
import { notifyWarning } from "@/lib/maikeNotify";
import { diasPrevistosDasEtapas, duracaoPrevista } from "@/domain/atividades/diasPrevistosModeloProcesso";
import {
  DIAS_APOS_ANTERIOR_MAX,
  DIAS_APOS_ANTERIOR_MIN,
  VALE_PARA_OPCOES,
  VALE_PARA_PADRAO,
  limitarDias,
  problemaDoTipoNaEtapa,
  rotuloValePara,
  textoDosDias,
  tipoServeParaModelo,
} from "@/components/modelos-processo/opcoesModeloProcesso";
import { B1BotaoDeApoio } from "@/components/cadastro/base1/B1Linha";
import { t, tn } from "@/lib/i18n";

export const FORMULARIO_MODELO_PROCESSO_ID = "formulario-modelo-processo-base1";

const UPPERCASE_FIELDS = ["nome", "descricao"];

/** Botões redondos de ícone das linhas de item (os mesmos dos itens do lançamento financeiro). */
const BOTAO_REMOVER =
  "ds-botao ds-botao--icone ds-botao--perigo inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--ds-erro-borda)] text-[var(--ds-erro)] hover:bg-[var(--ds-erro-fundo)] max-lg:h-11 max-lg:w-11";
const BOTAO_ICONE =
  "ds-botao ds-botao--icone ds-botao--secundario inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--ds-borda)] bg-[var(--ds-superficie)] text-[var(--ds-texto-2)] hover:bg-[var(--ds-superficie-2)] disabled:opacity-40 max-lg:h-11 max-lg:w-11";

const CTL_NUMERO = `${B1_FIELD_CTL_CLS} text-center tabular-nums`;

/**
 * @typedef {{ chave: string, tipo_atividade_id: string, tipo_atividade_nome: string, dias_apos_anterior: string,
 *   observacao: string }} EtapaForm
 * @typedef {{ id: string, nome?: string, ativo?: boolean, vale_para?: string }} TipoAtividadeOpcao
 */

/**
 * Etapas gravadas (ou nada) → linhas do formulário, na ordem.
 * @param {any[]} etapas @param {() => string} novaChave @returns {EtapaForm[]}
 */
const etapasDoRegistro = (etapas, novaChave) =>
  [...(Array.isArray(etapas) ? etapas : [])]
    .sort((a, b) => Number(a?.ordem ?? 0) - Number(b?.ordem ?? 0))
    .map((e, n) => ({
      chave: novaChave(),
      tipo_atividade_id: e?.tipo_atividade_id || "",
      tipo_atividade_nome: e?.tipo_atividade_nome || "",
      dias_apos_anterior: n === 0 ? "0" : String(limitarDias(e?.dias_apos_anterior)),
      observacao: e?.observacao || "",
    }));

/**
 * ATIVIDADES-B — formulário do Modelo de processo: Nome, Vale para, Descrição, Ativo e a lista de Etapas.
 * Cada etapa: Nº (a posição), o tipo de atividade, os dias depois da anterior (− e +; na etapa 1 é 0) e a observação;
 * ao lado, o "Dia X" previsto. Incluir, remover, subir e descer renumeram as etapas.
 * O modelo é só a atividade: sem produto e sem dose (os produtos previstos são digitados no planejamento).
 *
 * @param {{
 *   initialData?: any, tiposAtividade?: TipoAtividadeOpcao[], isEditing?: boolean,
 *   onSubmit: (dados: object) => void,
 *   onCancel?: () => void, variant?: string, toolbarActions?: boolean, isSubmitting?: boolean, readOnly?: boolean,
 * }} props
 */
export default function FormularioModeloProcesso({
  initialData,
  tiposAtividade = [],
  isEditing,
  onSubmit,
  onCancel,
  variant = "card",
  toolbarActions = false,
  isSubmitting = false,
  readOnly = false,
}) {
  const embedded = variant === "embedded";
  const isExistingRecord = Boolean(initialData?.id);
  const travado = readOnly || isSubmitting;
  const contador = useRef(0);
  const novaChave = () => {
    contador.current += 1;
    return `etapa-${contador.current}`;
  };
  const [invalidFields, setInvalidFields] = useState(/** @type {string[]} */ ([]));
  const [formData, setFormData] = useState(() => ({
    nome: initialData?.nome || "",
    vale_para: initialData?.vale_para || VALE_PARA_PADRAO,
    descricao: initialData?.descricao || "",
    ativo: initialData?.ativo ?? true,
    etapas: etapasDoRegistro(initialData?.etapas, novaChave),
  }));

  const tiposPorId = useMemo(() => new Map(tiposAtividade.map((t) => [String(t.id), t])), [tiposAtividade]);

  /** Os tipos que a etapa pode escolher: ativos e que servem para o "Vale para" do modelo, por nome. */
  const tiposQueServem = useMemo(
    () =>
      tiposAtividade
        .filter((t) => t.ativo !== false && tipoServeParaModelo(formData.vale_para, t.vale_para))
        .sort((a, b) => String(a.nome || "").localeCompare(String(b.nome || ""), "pt-BR")),
    [tiposAtividade, formData.vale_para],
  );

  const diasPrevistos = diasPrevistosDasEtapas(formData.etapas);
  const duracao = duracaoPrevista(formData.etapas);

  const handleChange = (field, value) => {
    const normalizedValue =
      UPPERCASE_FIELDS.includes(field) && typeof value === "string" ? value.toUpperCase() : value;
    setInvalidFields((prev) => prev.filter((f) => f !== field));
    setFormData((prev) => ({ ...prev, [field]: normalizedValue }));
  };

  /** @param {(etapas: EtapaForm[]) => EtapaForm[]} mudar */
  const mudarEtapas = (mudar) => {
    setInvalidFields((prev) => prev.filter((f) => !f.startsWith("etapas")));
    setFormData((prev) => {
      const etapas = mudar(prev.etapas);
      // A etapa 1 começa no dia 0: quem passa a ser a primeira perde os dias.
      return { ...prev, etapas: etapas.map((e, n) => (n === 0 && e.dias_apos_anterior !== "0" ? { ...e, dias_apos_anterior: "0" } : e)) };
    });
  };

  /** @param {number} n @param {Partial<EtapaForm>} patch */
  const mudarEtapa = (n, patch) => mudarEtapas((etapas) => etapas.map((e, k) => (k === n ? { ...e, ...patch } : e)));

  const incluirEtapa = () =>
    mudarEtapas((etapas) => [
      ...etapas,
      { chave: novaChave(), tipo_atividade_id: "", tipo_atividade_nome: "", dias_apos_anterior: "0", observacao: "" },
    ]);

  /** @param {number} n */
  const removerEtapa = (n) => mudarEtapas((etapas) => etapas.filter((_, k) => k !== n));

  /** @param {number} n @param {number} delta */
  const moverEtapa = (n, delta) =>
    mudarEtapas((etapas) => {
      const destino = n + delta;
      if (destino < 0 || destino >= etapas.length) return etapas;
      const copia = [...etapas];
      [copia[n], copia[destino]] = [copia[destino], copia[n]];
      return copia;
    });

  const handleSubmit = (e) => {
    e.preventDefault();
    if (readOnly) return;
    if (!formData.nome?.trim()) {
      setInvalidFields(["nome"]);
      notifyWarning(t("common.atencao", "Atenção"), t("inventory.preenchaOCampoObrigatorioNome", "Preencha o campo obrigatório: Nome."));
      return;
    }
    if (formData.etapas.length === 0) {
      setInvalidFields(["etapas"]);
      notifyWarning(t("common.atencao", "Atenção"), t("inventory.incluaPeloMenosUmaEtapa", "Inclua pelo menos uma etapa."));
      return;
    }
    const semTipo = formData.etapas.findIndex((etapa) => !etapa.tipo_atividade_id);
    if (semTipo >= 0) {
      setInvalidFields([`etapas.${semTipo}.tipo_atividade_id`]);
      notifyWarning(t("common.atencao", "Atenção"), t("inventory.escolhaOTipoDeAtividadeDaEtapa", "Escolha o tipo de atividade da etapa {{semTipo}}.", { semTipo: semTipo + 1 }));
      return;
    }
    onSubmit({
      nome: String(formData.nome || "").toUpperCase(),
      vale_para: formData.vale_para,
      descricao: String(formData.descricao || "").toUpperCase(),
      ativo: formData.ativo,
      etapas: formData.etapas.map((etapa, n) => ({
        tipo_atividade_id: etapa.tipo_atividade_id,
        dias_apos_anterior: n === 0 ? 0 : limitarDias(etapa.dias_apos_anterior),
        observacao: String(etapa.observacao || "").trim().toUpperCase(),
      })),
    });
  };

  /** @param {EtapaForm} etapa */
  const tipoDaEtapa = (etapa) => tiposPorId.get(String(etapa.tipo_atividade_id)) || null;

  /** Nome do tipo da etapa (do cadastro ou o gravado na etapa). @param {EtapaForm} etapa */
  const nomeDoTipo = (etapa) => String(tipoDaEtapa(etapa)?.nome || etapa.tipo_atividade_nome || "").toUpperCase();

  /** @param {EtapaForm} etapa */
  const problemaDaEtapa = (etapa) => {
    if (!etapa.tipo_atividade_id) return "";
    const tipo = tipoDaEtapa(etapa);
    // Gravado num tipo que não veio na lista: o servidor diz se está inativo; aqui não há como saber.
    return tipo ? problemaDoTipoNaEtapa(tipo, formData.vale_para) : "";
  };

  /** Opções do select da etapa: os que servem e, se o gravado não serve, ele também, marcado "troque". @param {EtapaForm} etapa */
  const opcoesDaEtapa = (etapa) => {
    const opcoes = tiposQueServem.map((t) => ({ value: String(t.id), label: String(t.nome || "").toUpperCase() }));
    if (etapa.tipo_atividade_id && !opcoes.some((o) => o.value === String(etapa.tipo_atividade_id))) {
      const problema = problemaDaEtapa(etapa) || t("activities.foraDaLista", "fora da lista");
      opcoes.unshift({
        value: String(etapa.tipo_atividade_id),
        label: t("inventory.troque", "{{etapa}} ({{problema}} — TROQUE)", { etapa: nomeDoTipo(etapa) || t("inventory.tipoDeAtividade2", "TIPO DE ATIVIDADE"), problema: problema.toUpperCase() }),
      });
    }
    return opcoes;
  };

  const formBody = (
    <form
      id={FORMULARIO_MODELO_PROCESSO_ID}
      onSubmit={handleSubmit}
      className="b1 mg-b1-form-grid w-full min-h-0"
      noValidate
      data-testid="b1-form-modelo-processo"
      data-densidade={DENSIDADE_BASE1}
    >
      <B1Field
        label={t("common.nome", "Nome")}
        required
        span={6}
        hasValue={Boolean(formData.nome?.trim())}
        locked={readOnly}
        disabled={travado}
        error={invalidFields.includes("nome") ? t("finance.obrigatorio2", "Obrigatório") : undefined}
      >
        <input
          type="text"
          value={formData.nome}
          onChange={(e) => handleChange("nome", e.target.value)}
          placeholder={t("inventory.nomeDoModeloDeProcesso", "Nome do modelo de processo")}
          className={`${B1_FIELD_CTL_CLS} uppercase`}
          readOnly={readOnly}
        />
      </B1Field>

      <B1Field label={t("inventory.valePara", "Vale para")} span={6} hasValue locked={readOnly} disabled={travado}>
        {readOnly ? (
          <input type="text" readOnly value={rotuloValePara(formData.vale_para)} className={B1_FIELD_CTL_CLS} />
        ) : (
          <B1Select
            value={formData.vale_para}
            onChange={(e) => handleChange("vale_para", e.target.value)}
            className={B1_FIELD_CTL_CLS}
            aria-label={t("inventory.valePara", "Vale para")}
          >
            {VALE_PARA_OPCOES.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </B1Select>
        )}
      </B1Field>

      <B1Field
        label={t("inventory.descricao", "Descrição")}
        span={12}
        hasValue={Boolean(formData.descricao?.trim())}
        locked={readOnly}
        disabled={travado}
      >
        <textarea
          value={formData.descricao}
          onChange={(e) => handleChange("descricao", e.target.value)}
          placeholder={t("inventory.descricaoDoModeloDeProcesso", "Descrição do modelo de processo")}
          className={`${B1_FIELD_CTL_CLS} uppercase min-h-[3rem] resize-y`}
          rows={2}
          readOnly={readOnly}
        />
      </B1Field>

      <B1ChaveRow
        label={t("common.ativo", "Ativo")}
        span={6}
        checked={formData.ativo}
        onChange={readOnly ? undefined : (v) => handleChange("ativo", v)}
        disabled={travado}
        ariaLabel={t("inventory.modeloDeProcessoAtivo", "Modelo de processo ativo")}
      />

      <B1TituloGrupo titulo={t("inventory.etapas", "Etapas")} secao />

      <section className="col-span-12" aria-label={t("inventory.etapasDoModelo", "Etapas do modelo")} data-testid="modelo-processo-etapas">
        {invalidFields.includes("etapas") ? (
          <p className="mg-b1-field-msg" role="alert" data-testid="modelo-processo-etapas-erro">
            {t("inventory.incluaPeloMenosUmaEtapa", "Inclua pelo menos uma etapa.")}
          </p>
        ) : null}
        {formData.etapas.length === 0 ? (
          <p className="text-[12px] text-[var(--mg-text-2,#475569)]" data-testid="modelo-processo-sem-etapas">
            {t("inventory.nenhumaEtapaToqueEmIncluirEtapa", "Nenhuma etapa. Toque em \"Incluir etapa\".")}
          </p>
        ) : (
          <div className="space-y-2">
            {formData.etapas.map((etapa, n) => {
              const numero = n + 1;
              const primeira = n === 0;
              const dias = primeira ? 0 : limitarDias(etapa.dias_apos_anterior);
              const problema = problemaDaEtapa(etapa);
              const erroTipo = invalidFields.includes(`etapas.${n}.tipo_atividade_id`)
                ? t("inventory.escolhaOTipoDeAtividade", "Escolha o tipo de atividade")
                : problema
                  ? `Tipo ${problema}: troque`
                  : undefined;
              return (
                <div
                  key={etapa.chave}
                  data-testid={`modelo-processo-etapa-${n}`}
                  className="min-w-0 rounded-lg border border-[var(--ds-linha)] bg-[var(--ds-superficie)] p-3"
                >
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[12px] font-semibold uppercase text-[var(--mg-text-2,#475569)]">
                      <span data-testid={`modelo-processo-etapa-${n}-numero`}>{tn("inventory.etapa", "Etapa {{numero}}", { numero })}</span>
                      <span className="mx-2 font-normal" aria-hidden>
                        ·
                      </span>
                      <span className="tabular-nums" data-testid={`modelo-processo-etapa-${n}-dia`}>
                        {tn("inventory.dia", "Dia {{diasPrevistos}}", { diasPrevistos: diasPrevistos[n] })}
                      </span>
                    </p>
                    {!readOnly ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {formData.etapas.length > 1 ? (
                          <>
                            <button
                              type="button"
                              className={BOTAO_ICONE}
                              aria-label={t("inventory.subirEtapa", "Subir etapa {{numero}}", { numero })}
                              title={t("common.subir", "Subir")}
                              disabled={travado || primeira}
                              onClick={() => moverEtapa(n, -1)}
                            >
                              <ChevronUp size={16} aria-hidden />
                            </button>
                            <button
                              type="button"
                              className={BOTAO_ICONE}
                              aria-label={t("inventory.descerEtapa", "Descer etapa {{numero}}", { numero })}
                              title={t("inventory.descer", "Descer")}
                              disabled={travado || n === formData.etapas.length - 1}
                              onClick={() => moverEtapa(n, 1)}
                            >
                              <ChevronDown size={16} aria-hidden />
                            </button>
                          </>
                        ) : null}
                        <button
                          type="button"
                          className={BOTAO_REMOVER}
                          aria-label={t("inventory.removerEtapa", "Remover etapa {{numero}}", { numero })}
                          title={t("inventory.removerEtapa", "Remover etapa {{numero}}", { numero })}
                          disabled={travado}
                          onClick={() => removerEtapa(n)}
                        >
                          <Trash2 size={16} aria-hidden />
                        </button>
                      </div>
                    ) : null}
                  </div>
                  <div className="grid grid-cols-12 gap-3 items-start">
                    <B1Field
                      label={t("inventory.tipoDeAtividade", "Tipo de atividade")}
                      required
                      span={8}
                      hasValue={Boolean(etapa.tipo_atividade_id)}
                      locked={readOnly}
                      disabled={travado}
                      error={erroTipo}
                    >
                      {readOnly ? (
                        <input
                          type="text"
                          readOnly
                          value={problema ? `${nomeDoTipo(etapa)} (${problema.toUpperCase()} — TROQUE)` : nomeDoTipo(etapa)}
                          className={B1_FIELD_CTL_CLS}
                          aria-label={t("inventory.tipoDeAtividadeDaEtapa", "Tipo de atividade da etapa {{numero}}", { numero })}
                        />
                      ) : (
                        <B1Select
                          value={etapa.tipo_atividade_id}
                          onChange={(e) => {
                            const tipo = tiposPorId.get(e.target.value);
                            mudarEtapa(n, { tipo_atividade_id: e.target.value, tipo_atividade_nome: tipo?.nome || "" });
                          }}
                          className={B1_FIELD_CTL_CLS}
                          aria-label={t("inventory.tipoDeAtividadeDaEtapa", "Tipo de atividade da etapa {{numero}}", { numero })}
                          pesquisa="sempre"
                          maiusculas
                        >
                          <option value="">{t("common.selecione", "Selecione")}</option>
                          {opcoesDaEtapa(etapa).map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </B1Select>
                      )}
                    </B1Field>
                    <B1Field
                      label={t("inventory.diasDepoisDaAnterior", "Dias depois da anterior")}
                      span={4}
                      controlId={`${FORMULARIO_MODELO_PROCESSO_ID}-dias-${etapa.chave}`}
                      hasValue
                      locked={readOnly}
                      disabled={travado || primeira}
                      dica={
                        primeira ? (
                          <p className="mt-1 px-1 text-[12px] text-[var(--mg-text-2,#475569)]">{t("inventory.aEtapa1ComecaNoDia0", "a etapa 1 começa no dia 0")}</p>
                        ) : null
                      }
                    >
                      <div id={`${FORMULARIO_MODELO_PROCESSO_ID}-dias-${etapa.chave}-contador`} className="flex items-center gap-1.5">
                        {readOnly ? null : (
                          <button
                            type="button"
                            className={BOTAO_ICONE}
                            aria-label={t("inventory.diminuirDiasDaEtapa", "Diminuir dias da etapa {{numero}}", { numero })}
                            title={t("inventory.diminuir", "Diminuir")}
                            disabled={travado || primeira || dias <= DIAS_APOS_ANTERIOR_MIN}
                            onClick={() => mudarEtapa(n, { dias_apos_anterior: String(dias - 1) })}
                          >
                            <Minus size={16} aria-hidden />
                          </button>
                        )}
                        <input
                          id={`${FORMULARIO_MODELO_PROCESSO_ID}-dias-${etapa.chave}`}
                          type="text"
                          inputMode="numeric"
                          value={primeira ? "0" : etapa.dias_apos_anterior}
                          onChange={(e) =>
                            mudarEtapa(n, { dias_apos_anterior: e.target.value.replace(/\D/g, "").slice(0, 3) })
                          }
                          onBlur={() => {
                            if (!primeira) mudarEtapa(n, { dias_apos_anterior: String(limitarDias(etapa.dias_apos_anterior)) });
                          }}
                          className={CTL_NUMERO}
                          readOnly={readOnly}
                          disabled={travado || primeira}
                          aria-label={t("inventory.diasDepoisDaAnteriorEtapa", "Dias depois da anterior, etapa {{numero}}", { numero })}
                          data-testid={`modelo-processo-etapa-${n}-dias`}
                        />
                        {readOnly ? null : (
                          <button
                            type="button"
                            className={BOTAO_ICONE}
                            aria-label={t("inventory.aumentarDiasDaEtapa", "Aumentar dias da etapa {{numero}}", { numero })}
                            title={t("inventory.aumentar", "Aumentar")}
                            disabled={travado || primeira || dias >= DIAS_APOS_ANTERIOR_MAX}
                            onClick={() => mudarEtapa(n, { dias_apos_anterior: String(dias + 1) })}
                          >
                            <Plus size={16} aria-hidden />
                          </button>
                        )}
                      </div>
                    </B1Field>
                    <B1Field
                      label={t("inventory.observacao", "Observação")}
                      span={12}
                      hasValue={Boolean(etapa.observacao?.trim())}
                      locked={readOnly}
                      disabled={travado}
                    >
                      <input
                        type="text"
                        value={etapa.observacao}
                        onChange={(e) => mudarEtapa(n, { observacao: e.target.value.toUpperCase() })}
                        placeholder={t("inventory.observacaoDaEtapa2", "Observação da etapa")}
                        maxLength={500}
                        className={`${B1_FIELD_CTL_CLS} uppercase`}
                        readOnly={readOnly}
                        aria-label={t("inventory.observacaoDaEtapa", "Observação da etapa {{numero}}", { numero })}
                      />
                    </B1Field>
                  </div>
                </div>
              );
            })}
          </div>
        )}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[13px] text-[#3D3D3A]">
            {tn("inventory.duracaoPrevista", "Duração prevista:{{valor}}", { valor: " " })}
            <span className="font-medium tabular-nums" data-testid="modelo-processo-duracao">
              {textoDosDias(duracao)}
            </span>
          </p>
          {readOnly ? null : (
            <B1BotaoDeApoio
              rotulo={t("inventory.incluirEtapa", "Incluir etapa")} onClick={incluirEtapa} comMais disabled={travado} testId="modelo-processo-etapa-incluir"
              noComputador={
                <button
                  type="button"
                  className="tb-btn tb-btn-gray h-7 text-xs"
                  onClick={incluirEtapa}
                  disabled={travado}
                  data-testid="modelo-processo-etapa-incluir"
                >
                  <Plus aria-hidden className="h-3.5 w-3.5" /> {t("inventory.incluirEtapa", "Incluir etapa")}
                </button>
              }
            />
          )}
        </div>
      </section>

      {!toolbarActions ? (
        <div className="col-span-12">
          <CadastroFormActions
            onCancel={onCancel}
            submitLabel={isExistingRecord ? t("common.atualizar", "Atualizar") : t("common.salvar", "Salvar")}
            isSubmitting={isSubmitting}
          />
        </div>
      ) : null}
    </form>
  );

  return (
    <CadastroFormShell embedded={embedded} title={isEditing ? t("inventory.editarModeloDeProcesso", "Editar Modelo de Processo") : t("inventory.novoModeloDeProcesso", "Novo Modelo de Processo")}>
      {formBody}
    </CadastroFormShell>
  );
}
