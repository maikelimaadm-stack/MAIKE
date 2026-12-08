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

export const FORMULARIO_MODELO_PROCESSO_ID = "formulario-modelo-processo-base1";

const UPPERCASE_FIELDS = ["nome", "descricao"];

/** Botões redondos de ícone das linhas de item (os mesmos dos itens do lançamento financeiro). */
const BOTAO_REMOVER =
  "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-red-200 text-red-700 hover:bg-red-50";
const BOTAO_ICONE =
  "inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--mg-divider,#cbd5e1)] bg-white text-[var(--mg-text-2,#475569)] hover:bg-slate-50 disabled:opacity-40";

const CTL_NUMERO = `${B1_FIELD_CTL_CLS} text-center tabular-nums`;

/**
 * @typedef {{ chave: string, produto_id: string, produto_nome: string, unidade: string, dose_por_ha: string,
 *   empresa_id?: string|null }} ProdutoPrevistoForm
 * @typedef {{ chave: string, tipo_atividade_id: string, tipo_atividade_nome: string, dias_apos_anterior: string,
 *   observacao: string, produtos: ProdutoPrevistoForm[] }} EtapaForm
 * @typedef {{ id: string, nome?: string, ativo?: boolean, vale_para?: string, pede_produto?: boolean }} TipoAtividadeOpcao
 * @typedef {{ id: string, nome: string, unidade_estoque?: string }} ProdutoOpcao
 */

/** Dose gravada (número) → texto da tela, com vírgula. @param {unknown} dose */
const doseDaTela = (dose) => (dose === null || dose === undefined || dose === "" ? "" : String(dose).replace(".", ","));

/** "2,5" → 2.5; vazio ou inválido → NaN. @param {string} texto */
const doseComoNumero = (texto) => Number(String(texto || "").trim().replace(/\./g, "").replace(",", "."));

/** Até 10 dígitos inteiros e 4 casas, com vírgula. @param {string} texto */
const limparDose = (texto) => {
  const s = String(texto || "").replace(/[^\d,]/g, "");
  const [inteiro = "", ...resto] = s.split(",");
  return resto.length ? `${inteiro.slice(0, 10)},${resto.join("").slice(0, 4)}` : inteiro.slice(0, 10);
};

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
      produtos: (Array.isArray(e?.produtos) ? e.produtos : []).map((p) => ({
        chave: novaChave(),
        produto_id: p?.produto_id || "",
        produto_nome: p?.produto_nome || "",
        unidade: p?.unidade || "KG",
        dose_por_ha: doseDaTela(p?.dose_por_ha),
        empresa_id: p?.empresa_id ?? null,
      })),
    }));

/**
 * ATIVIDADES-B — formulário do Modelo de processo: Nome, Vale para, Descrição, Ativo e a lista de Etapas.
 * Cada etapa: Nº (a posição), o tipo de atividade, os dias depois da anterior (− e +; na etapa 1 é 0) e a observação;
 * ao lado, o "Dia X" previsto. Incluir, remover, subir e descer renumeram as etapas.
 * ATIVIDADES-E1: na etapa cujo tipo pede produto, os "Produtos previstos" (produto da fazenda selecionada e dose por ha,
 * na unidade de estoque). Ao aplicar o modelo, a dose × ha sugere a quantidade do Lançar.
 *
 * @param {{
 *   initialData?: any, tiposAtividade?: TipoAtividadeOpcao[], produtosDaFazenda?: ProdutoOpcao[], isEditing?: boolean,
 *   onSubmit: (dados: object) => void,
 *   onCancel?: () => void, variant?: string, toolbarActions?: boolean, isSubmitting?: boolean, readOnly?: boolean,
 * }} props
 */
export default function FormularioModeloProcesso({
  initialData,
  tiposAtividade = [],
  produtosDaFazenda = [],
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
  const produtosPorId = useMemo(() => new Map(produtosDaFazenda.map((p) => [String(p.id), p])), [produtosDaFazenda]);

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
      { chave: novaChave(), tipo_atividade_id: "", tipo_atividade_nome: "", dias_apos_anterior: "0", observacao: "", produtos: [] },
    ]);

  /** @param {number} n @param {(produtos: ProdutoPrevistoForm[]) => ProdutoPrevistoForm[]} mudar */
  const mudarProdutos = (n, mudar) => mudarEtapas((etapas) => etapas.map((e, k) => (k === n ? { ...e, produtos: mudar(e.produtos || []) } : e)));
  /** @param {number} n */
  const incluirProduto = (n) =>
    mudarProdutos(n, (produtos) => [...produtos, { chave: novaChave(), produto_id: "", produto_nome: "", unidade: "KG", dose_por_ha: "" }]);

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
      notifyWarning("Atenção", "Preencha o campo obrigatório: Nome.");
      return;
    }
    if (formData.etapas.length === 0) {
      setInvalidFields(["etapas"]);
      notifyWarning("Atenção", "Inclua pelo menos uma etapa.");
      return;
    }
    const semTipo = formData.etapas.findIndex((etapa) => !etapa.tipo_atividade_id);
    if (semTipo >= 0) {
      setInvalidFields([`etapas.${semTipo}.tipo_atividade_id`]);
      notifyWarning("Atenção", `Escolha o tipo de atividade da etapa ${semTipo + 1}.`);
      return;
    }
    for (const [n, etapa] of formData.etapas.entries()) {
      if (!pedeProduto(etapa)) continue;
      const k = (etapa.produtos || []).findIndex((p) => !p.produto_id || !(doseComoNumero(p.dose_por_ha) > 0));
      if (k >= 0) {
        setInvalidFields([`etapas.${n}.produtos.${k}`]);
        notifyWarning("Atenção", `Etapa ${n + 1}: escolha o produto e informe a dose por ha (maior que zero).`);
        return;
      }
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
        produtos: pedeProduto(etapa)
          ? (etapa.produtos || []).map((p) => ({ produto_id: p.produto_id, dose_por_ha: p.dose_por_ha }))
          : [],
      })),
    });
  };

  /** @param {EtapaForm} etapa */
  const tipoDaEtapa = (etapa) => tiposPorId.get(String(etapa.tipo_atividade_id)) || null;

  /** O tipo da etapa pede produto? @param {EtapaForm} etapa */
  function pedeProduto(etapa) {
    return tiposPorId.get(String(etapa.tipo_atividade_id))?.pede_produto === true;
  }

  /** Opções do produto: os da fazenda e, se o gravado é de outra fazenda, ele também, marcado. @param {ProdutoPrevistoForm} produto */
  const opcoesDoProduto = (produto) => {
    const opcoes = produtosDaFazenda.map((p) => ({ value: String(p.id), label: String(p.nome || "").toUpperCase() }));
    if (produto.produto_id && !produtosPorId.has(String(produto.produto_id))) {
      opcoes.unshift({ value: String(produto.produto_id), label: `${String(produto.produto_nome || "PRODUTO").toUpperCase()} (OUTRA FAZENDA)` });
    }
    return opcoes;
  };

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
      const problema = problemaDaEtapa(etapa) || "fora da lista";
      opcoes.unshift({
        value: String(etapa.tipo_atividade_id),
        label: `${nomeDoTipo(etapa) || "TIPO DE ATIVIDADE"} (${problema.toUpperCase()} — TROQUE)`,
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
        label="Nome"
        required
        span={6}
        hasValue={Boolean(formData.nome?.trim())}
        locked={readOnly}
        disabled={travado}
        error={invalidFields.includes("nome") ? "Obrigatório" : undefined}
      >
        <input
          type="text"
          value={formData.nome}
          onChange={(e) => handleChange("nome", e.target.value)}
          placeholder="NOME DO MODELO DE PROCESSO"
          className={`${B1_FIELD_CTL_CLS} uppercase`}
          readOnly={readOnly}
        />
      </B1Field>

      <B1Field label="Vale para" span={6} hasValue locked={readOnly} disabled={travado}>
        {readOnly ? (
          <input type="text" readOnly value={rotuloValePara(formData.vale_para)} className={B1_FIELD_CTL_CLS} />
        ) : (
          <B1Select
            value={formData.vale_para}
            onChange={(e) => handleChange("vale_para", e.target.value)}
            className={B1_FIELD_CTL_CLS}
            aria-label="Vale para"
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
        label="Descrição"
        span={12}
        hasValue={Boolean(formData.descricao?.trim())}
        locked={readOnly}
        disabled={travado}
      >
        <textarea
          value={formData.descricao}
          onChange={(e) => handleChange("descricao", e.target.value)}
          placeholder="DESCRIÇÃO DO MODELO DE PROCESSO"
          className={`${B1_FIELD_CTL_CLS} uppercase min-h-[3rem] resize-y`}
          rows={2}
          readOnly={readOnly}
        />
      </B1Field>

      <B1ChaveRow
        label="Ativo"
        span={6}
        checked={formData.ativo}
        onChange={readOnly ? undefined : (v) => handleChange("ativo", v)}
        disabled={travado}
        ariaLabel="Modelo de processo ativo"
      />

      <B1TituloGrupo titulo="Etapas" secao />

      <section className="col-span-12" aria-label="Etapas do modelo" data-testid="modelo-processo-etapas">
        {invalidFields.includes("etapas") ? (
          <p className="mg-b1-field-msg" role="alert" data-testid="modelo-processo-etapas-erro">
            Inclua pelo menos uma etapa.
          </p>
        ) : null}
        {formData.etapas.length === 0 ? (
          <p className="text-[12px] text-[var(--mg-text-2,#475569)]" data-testid="modelo-processo-sem-etapas">
            Nenhuma etapa. Toque em &quot;Incluir etapa&quot;.
          </p>
        ) : (
          <div className="space-y-2">
            {formData.etapas.map((etapa, n) => {
              const numero = n + 1;
              const primeira = n === 0;
              const dias = primeira ? 0 : limitarDias(etapa.dias_apos_anterior);
              const problema = problemaDaEtapa(etapa);
              const erroTipo = invalidFields.includes(`etapas.${n}.tipo_atividade_id`)
                ? "Escolha o tipo de atividade"
                : problema
                  ? `Tipo ${problema}: troque`
                  : undefined;
              return (
                <div
                  key={etapa.chave}
                  data-testid={`modelo-processo-etapa-${n}`}
                  className="min-w-0 rounded-lg border border-[var(--mg-divider,#cbd5e1)] bg-white p-3"
                >
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-[12px] font-semibold uppercase text-[var(--mg-text-2,#475569)]">
                      <span data-testid={`modelo-processo-etapa-${n}-numero`}>Etapa {numero}</span>
                      <span className="mx-2 font-normal" aria-hidden>
                        ·
                      </span>
                      <span className="tabular-nums" data-testid={`modelo-processo-etapa-${n}-dia`}>
                        Dia {diasPrevistos[n]}
                      </span>
                    </p>
                    {!readOnly ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        {formData.etapas.length > 1 ? (
                          <>
                            <button
                              type="button"
                              className={BOTAO_ICONE}
                              aria-label={`Subir etapa ${numero}`}
                              title="Subir"
                              disabled={travado || primeira}
                              onClick={() => moverEtapa(n, -1)}
                            >
                              <ChevronUp size={16} aria-hidden />
                            </button>
                            <button
                              type="button"
                              className={BOTAO_ICONE}
                              aria-label={`Descer etapa ${numero}`}
                              title="Descer"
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
                          aria-label={`Remover etapa ${numero}`}
                          title={`Remover etapa ${numero}`}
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
                      label="Tipo de atividade"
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
                          aria-label={`Tipo de atividade da etapa ${numero}`}
                        />
                      ) : (
                        <B1Select
                          value={etapa.tipo_atividade_id}
                          onChange={(e) => {
                            const tipo = tiposPorId.get(e.target.value);
                            mudarEtapa(n, { tipo_atividade_id: e.target.value, tipo_atividade_nome: tipo?.nome || "" });
                          }}
                          className={B1_FIELD_CTL_CLS}
                          aria-label={`Tipo de atividade da etapa ${numero}`}
                          pesquisa="sempre"
                          maiusculas
                        >
                          <option value="">SELECIONE</option>
                          {opcoesDaEtapa(etapa).map((o) => (
                            <option key={o.value} value={o.value}>
                              {o.label}
                            </option>
                          ))}
                        </B1Select>
                      )}
                    </B1Field>
                    <B1Field
                      label="Dias depois da anterior"
                      span={4}
                      controlId={`${FORMULARIO_MODELO_PROCESSO_ID}-dias-${etapa.chave}`}
                      hasValue
                      locked={readOnly}
                      disabled={travado || primeira}
                      dica={
                        primeira ? (
                          <p className="mt-1 px-1 text-[12px] text-[var(--mg-text-2,#475569)]">a etapa 1 começa no dia 0</p>
                        ) : null
                      }
                    >
                      <div id={`${FORMULARIO_MODELO_PROCESSO_ID}-dias-${etapa.chave}-contador`} className="flex items-center gap-1.5">
                        {readOnly ? null : (
                          <button
                            type="button"
                            className={BOTAO_ICONE}
                            aria-label={`Diminuir dias da etapa ${numero}`}
                            title="Diminuir"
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
                          aria-label={`Dias depois da anterior, etapa ${numero}`}
                          data-testid={`modelo-processo-etapa-${n}-dias`}
                        />
                        {readOnly ? null : (
                          <button
                            type="button"
                            className={BOTAO_ICONE}
                            aria-label={`Aumentar dias da etapa ${numero}`}
                            title="Aumentar"
                            disabled={travado || primeira || dias >= DIAS_APOS_ANTERIOR_MAX}
                            onClick={() => mudarEtapa(n, { dias_apos_anterior: String(dias + 1) })}
                          >
                            <Plus size={16} aria-hidden />
                          </button>
                        )}
                      </div>
                    </B1Field>
                    <B1Field
                      label="Observação"
                      span={12}
                      hasValue={Boolean(etapa.observacao?.trim())}
                      locked={readOnly}
                      disabled={travado}
                    >
                      <input
                        type="text"
                        value={etapa.observacao}
                        onChange={(e) => mudarEtapa(n, { observacao: e.target.value.toUpperCase() })}
                        placeholder="OBSERVAÇÃO DA ETAPA"
                        maxLength={500}
                        className={`${B1_FIELD_CTL_CLS} uppercase`}
                        readOnly={readOnly}
                        aria-label={`Observação da etapa ${numero}`}
                      />
                    </B1Field>
                  </div>
                  {pedeProduto(etapa) || (etapa.produtos || []).length ? (
                    <div className="mt-3 border-t border-[var(--mg-divider,#cbd5e1)] pt-2" data-testid={`modelo-processo-etapa-${n}-produtos`}>
                      <p className="mb-1 text-[12px] font-semibold uppercase text-[var(--mg-text-2,#475569)]">Produtos previstos</p>
                      {!pedeProduto(etapa) ? (
                        <p className="mg-b1-field-msg" role="alert">O tipo desta etapa não pede produto: tire os produtos.</p>
                      ) : null}
                      {(etapa.produtos || []).length === 0 ? (
                        <p className="text-[12px] text-[var(--mg-text-2,#475569)]">Nenhum produto previsto.</p>
                      ) : (
                        <div className="space-y-2">
                          {(etapa.produtos || []).map((produto, k) => {
                            const opcao = produtosPorId.get(String(produto.produto_id));
                            const unidade = opcao?.unidade_estoque || produto.unidade || "KG";
                            const invalido = invalidFields.includes(`etapas.${n}.produtos.${k}`);
                            return (
                              <div key={produto.chave} className="grid grid-cols-12 items-start gap-2" data-testid={`modelo-processo-etapa-${n}-produto-${k}`}>
                                <B1Field
                                  label="Produto"
                                  required
                                  span={7}
                                  hasValue={Boolean(produto.produto_id)}
                                  locked={readOnly}
                                  disabled={travado}
                                  error={invalido && !produto.produto_id ? "Escolha o produto" : undefined}
                                >
                                  {readOnly ? (
                                    <input type="text" readOnly value={String(produto.produto_nome || "").toUpperCase()} className={B1_FIELD_CTL_CLS} aria-label={`Produto ${k + 1} da etapa ${numero}`} />
                                  ) : (
                                    <B1Select
                                      value={produto.produto_id}
                                      onChange={(e) => {
                                        const p = produtosPorId.get(e.target.value);
                                        mudarProdutos(n, (lista) =>
                                          lista.map((x, j) => (j === k ? { ...x, produto_id: e.target.value, produto_nome: p?.nome || "", unidade: p?.unidade_estoque || "KG" } : x)),
                                        );
                                      }}
                                      className={B1_FIELD_CTL_CLS}
                                      aria-label={`Produto ${k + 1} da etapa ${numero}`}
                                      pesquisa="sempre"
                                      maiusculas
                                    >
                                      <option value="">SELECIONE</option>
                                      {opcoesDoProduto(produto).map((o) => (
                                        <option key={o.value} value={o.value}>
                                          {o.label}
                                        </option>
                                      ))}
                                    </B1Select>
                                  )}
                                </B1Field>
                                <B1Field
                                  label={`Dose por ha (${unidade})`}
                                  required
                                  span={readOnly ? 5 : 4}
                                  hasValue={Boolean(produto.dose_por_ha)}
                                  locked={readOnly}
                                  disabled={travado}
                                  error={invalido && !(doseComoNumero(produto.dose_por_ha) > 0) ? "Maior que zero" : undefined}
                                >
                                  <input
                                    type="text"
                                    inputMode="decimal"
                                    value={produto.dose_por_ha}
                                    onChange={(e) => mudarProdutos(n, (lista) => lista.map((x, j) => (j === k ? { ...x, dose_por_ha: limparDose(e.target.value) } : x)))}
                                    className={CTL_NUMERO}
                                    readOnly={readOnly}
                                    aria-label={`Dose por ha do produto ${k + 1} da etapa ${numero}`}
                                    data-testid={`modelo-processo-etapa-${n}-produto-${k}-dose`}
                                  />
                                </B1Field>
                                {readOnly ? null : (
                                  <div className="col-span-1 flex items-end justify-end pt-5">
                                    <button
                                      type="button"
                                      className={BOTAO_REMOVER}
                                      aria-label={`Remover produto ${k + 1} da etapa ${numero}`}
                                      title="Remover produto"
                                      disabled={travado}
                                      onClick={() => mudarProdutos(n, (lista) => lista.filter((_, j) => j !== k))}
                                    >
                                      <Trash2 size={16} aria-hidden />
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                      {readOnly || !pedeProduto(etapa) ? null : (
                        <button
                          type="button"
                          className="tb-btn tb-btn-gray mt-2 h-7 text-xs"
                          onClick={() => incluirProduto(n)}
                          disabled={travado || (etapa.produtos || []).length >= 20}
                          data-testid={`modelo-processo-etapa-${n}-produto-incluir`}
                        >
                          <Plus aria-hidden className="h-3.5 w-3.5" /> Incluir produto
                        </button>
                      )}
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <p className="text-[13px] text-[#3D3D3A]">
            Duração prevista:{" "}
            <span className="font-medium tabular-nums" data-testid="modelo-processo-duracao">
              {textoDosDias(duracao)}
            </span>
          </p>
          {readOnly ? null : (
            <button
              type="button"
              className="tb-btn tb-btn-gray h-7 text-xs"
              onClick={incluirEtapa}
              disabled={travado}
              data-testid="modelo-processo-etapa-incluir"
            >
              <Plus aria-hidden className="h-3.5 w-3.5" /> Incluir etapa
            </button>
          )}
        </div>
      </section>

      {!toolbarActions ? (
        <div className="col-span-12">
          <CadastroFormActions
            onCancel={onCancel}
            submitLabel={isExistingRecord ? "Atualizar" : "Salvar"}
            isSubmitting={isSubmitting}
          />
        </div>
      ) : null}
    </form>
  );

  return (
    <CadastroFormShell embedded={embedded} title={isEditing ? "Editar Modelo de Processo" : "Novo Modelo de Processo"}>
      {formBody}
    </CadastroFormShell>
  );
}
