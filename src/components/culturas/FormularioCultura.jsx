import React, { useState } from "react";
import B1Field, { B1_FIELD_CTL_CLS, DENSIDADE_BASE1 } from "@/components/cadastro/base1/B1Field";
import { B1ChaveRow } from "@/components/cadastro/base1/Base1Ui";
import CadastroFormShell from "@/components/cadastro/base1/CadastroFormShell";
import CadastroFormActions from "@/components/cadastro/base1/CadastroFormActions";
import B1Select from "@/components/cadastro/base1/B1Select";
import { notifyWarning } from "@/lib/maikeNotify";
import {
  ALTURA_MAXIMA_CM,
  DIAS_DESCANSO_MAXIMO,
  TIPOS_CULTURA,
  formatarAlturaCm,
  lerAlturaCm,
  lerDiasDescanso,
  rotuloTipoCultura,
} from "@/services/culturaCadastroService";
import { CRESCIMENTO_MAXIMO, KG_MS_POR_CM_MAXIMO, sugestaoDaCultura } from "@/domain/pastagem/massaDeForragem";
import { CAMPOS_DO_CAPIM, CAPINS, capimDaCultura, capimPorId, preencherComCapim } from "@/domain/pastagem/catalogoCapins";
import { COLUNA_DA_SITUACAO, ROTULO_SITUACAO_CAPIM, SITUACOES_CAPIM } from "@/domain/pastagem/situacaoDoCapim";

import { B1TextoDeApoio, B1TituloInterno } from "@/components/cadastro/base1/B1Linha";
import { decimalNoCampo, digitadoComVirgula } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";
export const FORMULARIO_CULTURA_ID = "formulario-cultura-base1";

const SELECT_EMPTY = "__VAZIO__";
/** Mesmos caracteres aceitos pelo servidor no código (D-PROD-215). */
const CODIGO_VALIDO = /^[0-9A-Z][0-9A-Z.-]*$/;
const UPPERCASE_FIELDS = ["codigo", "nome"];

/**
 * @typedef {{
 *   id?: string,
 *   codigo?: string,
 *   nome?: string,
 *   tipo?: string,
 *   especie?: string | null,
 *   cultivar?: string | null,
 *   altura_entrada_cm?: number | null,
 *   altura_saida_cm?: number | null,
 *   dias_descanso?: number | null,
 *   kg_ms_por_cm?: number | null,
 *   crescimento_aguas?: number | null,
 *   crescimento_transicao?: number | null,
 *   crescimento_seca?: number | null,
 *   observacoes?: string | null,
 *   ativo?: boolean,
 * }} CulturaInicial
 * @typedef {{
 *   codigo?: string,
 *   nome: string,
 *   tipo: string,
 *   especie: string | null,
 *   cultivar: string | null,
 *   altura_entrada_cm: string | null,
 *   altura_saida_cm: string | null,
 *   dias_descanso: number | null,
 *   kg_ms_por_cm: number | null,
 *   crescimento_aguas: number | null,
 *   crescimento_transicao: number | null,
 *   crescimento_seca: number | null,
 *   observacoes: string | null,
 *   ativo: boolean,
 * }} CulturaEnvio
 */

/** @param {unknown} v */
const textoOuNulo = (v) => {
  const t = String(v ?? "").trim();
  return t ? t : null;
};

/** 120.5 → "120,5"; vazio → "". @param {unknown} v */
const textoDecimal = (v) => {
  if (v === null || v === undefined || v === "") return "";
  const n = Number(v);
  return Number.isFinite(n) ? decimalNoCampo(n) : "";
};

/**
 * MAIKE-UA-FORRAGEM — número pt-BR com até 1 casa: vazio → null; inválido ou fora da faixa → undefined.
 * @param {unknown} texto @param {{ maximo: number, zero: boolean }} faixa
 */
export const lerDecimalForragem = (texto, { maximo, zero }) => {
  const t = digitadoComVirgula(String(texto ?? "").trim());
  if (t === "") return null;
  if (!/^\d+([.,]\d)?$/.test(t)) return undefined;
  const n = Number(t.replace(",", "."));
  if (!Number.isFinite(n) || n < 0 || (!zero && n === 0) || n > maximo) return undefined;
  return n;
};

/** Tipos de cultura em que se escolhe o capim da lista (D-PROD-470). */
const TIPOS_COM_CAPIM = ["", "PASTAGEM", "CAPINEIRA"];

/** D-PROD-490: o capim em cada situação, com a mesma palavra da marcação no mapa. */
const ROTULO_CAMPO_SITUACAO = Object.freeze({
  get AGUAS() { return t("activities.capimNaSituacao", "Capim {{situacao}}", { situacao: ROTULO_SITUACAO_CAPIM.AGUAS.toLowerCase() }); },
  get TRANSICAO() { return t("activities.capimNaSituacao", "Capim {{situacao}}", { situacao: ROTULO_SITUACAO_CAPIM.TRANSICAO.toLowerCase() }); },
  get SECA() { return t("activities.capimNaSituacao", "Capim {{situacao}}", { situacao: ROTULO_SITUACAO_CAPIM.SECA.toLowerCase() }); },
});

/** 145 → "145"; 54.5 → "54,5". @param {number} n */
const numeroPt = (n) => decimalNoCampo(n);

/**
 * Formulário do Cadastro de Culturas (D-PROD-215).
 *
 * Campos: Código (vazio = o servidor numera "001", "002"…), Nome, Tipo
 * (PASTAGEM / CAPINEIRA / LAVOURA / SILAGEM), Espécie, Cultivar, alturas de
 * referência de entrada e de saída em cm (pt-BR, 1 casa; a de saída é menor),
 * Ativo e Observações. A fazenda não é campo: é a selecionada no topo.
 *
 * D-PROD-470 — simples: o campo Capim escolhe da lista da Embrapa e preenche nome, espécie, cultivar, alturas da
 * régua e descanso (só o que está vazio ou ainda tem o valor do capim anterior).
 *
 * D-PROD-490 — sem calendário: o crescimento do capim (kg MS/ha por dia) é um número por situação (capim verde, mais ou
 * menos e seco, a que a fazenda marca no mapa), à vista com a densidade da régua. O capim da lista (e o "Incluir lista
 * de referência") pré-preenche; a fazenda edita para calibrar. Sem o número da situação, a capacidade estimada não sai.
 *
 * @param {{
 *   initialData?: CulturaInicial | null,
 *   isEditing?: boolean,
 *   onSubmit: (dados: CulturaEnvio) => void,
 *   onCancel?: () => void,
 *   variant?: "card" | "embedded",
 *   toolbarActions?: boolean,
 *   isSubmitting?: boolean,
 *   readOnly?: boolean,
 * }} props
 */
export default function FormularioCultura({
  initialData,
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
  const [invalidFields, setInvalidFields] = useState(/** @type {string[]} */ ([]));
  const [capimId, setCapimId] = useState(() => capimDaCultura(initialData)?.id ?? "");
  const [formData, setFormData] = useState(() => ({
    codigo: initialData?.codigo || "",
    nome: initialData?.nome || "",
    tipo: initialData?.tipo || "",
    especie: initialData?.especie || "",
    cultivar: initialData?.cultivar || "",
    altura_entrada_cm: formatarAlturaCm(initialData?.altura_entrada_cm),
    altura_saida_cm: formatarAlturaCm(initialData?.altura_saida_cm),
    dias_descanso: initialData?.dias_descanso == null ? "" : String(initialData.dias_descanso),
    kg_ms_por_cm: textoDecimal(initialData?.kg_ms_por_cm),
    crescimento_aguas: textoDecimal(initialData?.crescimento_aguas),
    crescimento_transicao: textoDecimal(initialData?.crescimento_transicao),
    crescimento_seca: textoDecimal(initialData?.crescimento_seca),
    observacoes: initialData?.observacoes || "",
    ativo: initialData?.ativo ?? true,
  }));

  /** @param {keyof typeof formData} field @param {string | boolean} value */
  const handleChange = (field, value) => {
    const normalizedValue =
      UPPERCASE_FIELDS.includes(field) && typeof value === "string" ? value.toUpperCase() : value;
    setInvalidFields((prev) => prev.filter((f) => f !== field));
    setFormData((prev) => ({ ...prev, [field]: normalizedValue }));
  };

  /** D-PROD-470: escolheu o capim → preenche o que está vazio ou ainda é do capim anterior. @param {string} id */
  const escolherCapim = (id) => {
    const novo = capimPorId(id);
    const anterior = capimPorId(capimId);
    setCapimId(novo ? novo.id : "");
    if (!novo) return;
    setInvalidFields((prev) => prev.filter((f) => !CAMPOS_DO_CAPIM.includes(f) && f !== "tipo"));
    setFormData((prev) => preencherComCapim(prev, novo, anterior));
  };

  /** @param {string} campo @param {string} [texto] */
  const erroDe = (campo, texto = t("inventory.obrigatorio", "Obrigatório")) => (invalidFields.includes(campo) ? texto : undefined);

  /** @param {React.FormEvent<HTMLFormElement>} e */
  const handleSubmit = (e) => {
    e.preventDefault();
    if (readOnly) return;
    const missing = [];
    if (!formData.nome?.trim()) missing.push("nome");
    if (!formData.tipo) missing.push("tipo");
    if (isExistingRecord && !formData.codigo?.trim()) missing.push("codigo");
    if (missing.length) {
      setInvalidFields(missing);
      notifyWarning(
        t("common.atencao", "Atenção"),
        isExistingRecord
          ? t("inventory.preenchaOsCamposObrigatoriosCodigoNomeE", "Preencha os campos obrigatórios: Código, Nome e Tipo.")
          : t("inventory.preenchaOsCamposObrigatoriosNomeETipo", "Preencha os campos obrigatórios: Nome e Tipo."),
      );
      return;
    }
    const codigo = String(formData.codigo || "").trim().toUpperCase();
    if (codigo && !CODIGO_VALIDO.test(codigo)) {
      setInvalidFields(["codigo"]);
      notifyWarning(t("common.atencao", "Atenção"), t("inventory.oCodigoAceitaSoLetrasNumerosPonto", "O código aceita só letras, números, ponto e hífen."));
      return;
    }
    const entrada = lerAlturaCm(formData.altura_entrada_cm);
    const saida = lerAlturaCm(formData.altura_saida_cm);
    const alturasInvalidas = [
      ...(entrada === undefined ? ["altura_entrada_cm"] : []),
      ...(saida === undefined ? ["altura_saida_cm"] : []),
    ];
    if (alturasInvalidas.length) {
      setInvalidFields(alturasInvalidas);
      notifyWarning(t("common.atencao", "Atenção"), t("inventory.aAlturaEEmCmMaiorQue", "A altura é em cm, maior que 0 e até {{ALTURA_MAXIMA_CM}}, com no máximo 1 casa decimal.", { ALTURA_MAXIMA_CM }));
      return;
    }
    const diasDescanso = lerDiasDescanso(formData.dias_descanso);
    if (diasDescanso === undefined) {
      setInvalidFields(["dias_descanso"]);
      notifyWarning(t("common.atencao", "Atenção"), t("inventory.osDiasDeDescansoSaoUmNumero", "Os dias de descanso são um número inteiro de 1 a {{DIAS_DESCANSO_MAXIMO}}.", { DIAS_DESCANSO_MAXIMO }));
      return;
    }
    if (entrada != null && saida != null && saida >= entrada) {
      setInvalidFields(["altura_saida_cm"]);
      notifyWarning(t("common.atencao", "Atenção"), t("inventory.aAlturaDeSaidaPrecisaSerMenor", "A altura de saída precisa ser menor que a altura de entrada."));
      return;
    }
    const kgMsPorCm = lerDecimalForragem(formData.kg_ms_por_cm, { maximo: KG_MS_POR_CM_MAXIMO, zero: false });
    if (kgMsPorCm === undefined) {
      setInvalidFields(["kg_ms_por_cm"]);
      notifyWarning(t("common.atencao", "Atenção"), t("inventory.aDensidadeEEmKgMsHa", "A densidade é em kg MS/ha por cm, maior que 0 e até {{KG_MS_POR_CM_MAXIMO}}, com no máximo 1 casa decimal.", { KG_MS_POR_CM_MAXIMO }));
      return;
    }
    const crescimento = {
      crescimento_aguas: lerDecimalForragem(formData.crescimento_aguas, { maximo: CRESCIMENTO_MAXIMO, zero: true }),
      crescimento_transicao: lerDecimalForragem(formData.crescimento_transicao, { maximo: CRESCIMENTO_MAXIMO, zero: true }),
      crescimento_seca: lerDecimalForragem(formData.crescimento_seca, { maximo: CRESCIMENTO_MAXIMO, zero: true }),
    };
    const crescimentoInvalido = Object.entries(crescimento).flatMap(([campo, v]) => (v === undefined ? [campo] : []));
    if (crescimentoInvalido.length) {
      setInvalidFields(crescimentoInvalido);
      notifyWarning(t("common.atencao", "Atenção"), t("inventory.oCrescimentoEEmKgMsHa", "O crescimento é em kg MS/ha por dia, de 0 a {{CRESCIMENTO_MAXIMO}}, com no máximo 1 casa decimal.", { CRESCIMENTO_MAXIMO }));
      return;
    }
    onSubmit({
      ...(codigo ? { codigo } : {}),
      nome: String(formData.nome || "").trim().toUpperCase(),
      tipo: formData.tipo,
      especie: textoOuNulo(formData.especie),
      cultivar: textoOuNulo(formData.cultivar),
      altura_entrada_cm: entrada == null ? null : String(entrada),
      altura_saida_cm: saida == null ? null : String(saida),
      dias_descanso: diasDescanso,
      kg_ms_por_cm: kgMsPorCm,
      crescimento_aguas: /** @type {number|null} */ (crescimento.crescimento_aguas),
      crescimento_transicao: /** @type {number|null} */ (crescimento.crescimento_transicao),
      crescimento_seca: /** @type {number|null} */ (crescimento.crescimento_seca),
      observacoes: textoOuNulo(formData.observacoes),
      ativo: formData.ativo !== false,
    });
  };

  const travado = readOnly || isSubmitting;
  // MAIKE-UA-FORRAGEM / D-PROD-470: a sugestão da densidade pelo capim (o que vale quando o campo fica vazio).
  const sugestao = sugestaoDaCultura(formData);
  const mostraCapim = TIPOS_COM_CAPIM.includes(formData.tipo);
  const capimEscolhido = capimPorId(capimId);
  // D-PROD-490: o capim da lista mostra os números do pré-cadastro como exemplo nos campos vazios.
  const capimDosNumeros = capimEscolhido ?? capimDaCultura(formData);
  /** @type {Record<string, number>} */
  const exemploDaSituacao = capimDosNumeros
    ? { AGUAS: capimDosNumeros.verde, TRANSICAO: capimDosNumeros.medio, SECA: capimDosNumeros.seco }
    : {};
  const textoNumeros = capimDosNumeros
    ? t("inventory.preCadastroDeComOCapimVerde", "Pré-cadastro de {{rotulo}}: {{verde}} com o capim verde, {{medio}} mais ou menos e {{seco}} seco. Edite para calibrar com a sua fazenda; as medições do pasto também ajustam.", { rotulo: capimDosNumeros.rotulo, verde: numeroPt(capimDosNumeros.verde), medio: numeroPt(capimDosNumeros.medio), seco: numeroPt(capimDosNumeros.seco) })
    : t("inventory.quantoOCapimCresceEmCadaSituacao", "Quanto o capim cresce em cada situação que a fazenda marca no mapa (verde, mais ou menos ou seco). Sem o número, a capacidade estimada não sai nessa situação.");

  const formBody = (
    <form
      id={FORMULARIO_CULTURA_ID}
      onSubmit={handleSubmit}
      className="b1 mg-b1-form-grid w-full min-h-0"
      noValidate
      data-testid="b1-form-cultura"
      data-densidade={DENSIDADE_BASE1}
    >
      {mostraCapim ? (
        <B1Field
          label={t("inventory.capim", "Capim")}
          span={12}
          hasValue={Boolean(capimEscolhido)}
          locked={readOnly}
          disabled={travado}
          dica={t("inventory.escolhaOCapimNomeAlturasDaRegua", "Escolha o capim: nome, alturas da régua e descanso vêm da Embrapa. Não está na lista? Deixe em branco e digite.")}
        >
          {readOnly ? (
            <input type="text" readOnly value={capimEscolhido?.rotulo ?? ""} className={B1_FIELD_CTL_CLS} aria-label={t("inventory.capim", "Capim")} />
          ) : (
            <B1Select
              value={capimId || SELECT_EMPTY}
              onChange={(/** @type {React.ChangeEvent<HTMLSelectElement>} */ e) =>
                escolherCapim(e.target.value === SELECT_EMPTY ? "" : e.target.value)
              }
              className={B1_FIELD_CTL_CLS}
              aria-label={t("inventory.capim", "Capim")}
              data-testid="cultura-capim"
            >
              <option value={SELECT_EMPTY}>{t("inventory.naoEstaNaLista", "Não está na lista")}</option>
              {CAPINS.map((c) => (
                <option key={c.id} value={c.id}>
                  {`${c.rotulo} — ${c.familia}`}
                </option>
              ))}
            </B1Select>
          )}
        </B1Field>
      ) : null}

      <B1Field
        label={t("inventory.codigo", "Código")}
        required={isExistingRecord}
        span={2}
        hasValue={Boolean(formData.codigo?.trim())}
        locked={readOnly}
        disabled={travado}
        error={erroDe("codigo", t("inventory.informeOCodigo", "Informe o código"))}
        dica={isExistingRecord ? undefined : t("inventory.vazioOSistemaUsaOProximoNumero", "Vazio: o sistema usa o próximo número.")}
      >
        <input
          type="text"
          aria-label={t("inventory.codigoDaCultura", "Código da cultura")}
          value={formData.codigo}
          onChange={(e) => handleChange("codigo", e.target.value)}
          placeholder={isExistingRecord ? "" : t("inventory.automatico", "Automático")}
          maxLength={16}
          className={`${B1_FIELD_CTL_CLS} uppercase tabular-nums`}
          readOnly={readOnly}
        />
      </B1Field>

      <B1Field
        label={t("common.nome", "Nome")}
        required
        span={6}
        hasValue={Boolean(formData.nome?.trim())}
        locked={readOnly}
        disabled={travado}
        error={erroDe("nome")}
      >
        <input
          type="text"
          aria-label={t("inventory.nomeDaCultura", "Nome da cultura")}
          value={formData.nome}
          onChange={(e) => handleChange("nome", e.target.value)}
          placeholder={t("inventory.exBrachiariaBrizanthaCvMarandu", "Ex.: Brachiaria brizantha cv. Marandu")}
          maxLength={120}
          className={`${B1_FIELD_CTL_CLS} uppercase`}
          readOnly={readOnly}
        />
      </B1Field>

      <B1Field
        label={t("inventory.tipo", "Tipo")}
        required
        span={4}
        hasValue={Boolean(formData.tipo)}
        locked={readOnly}
        disabled={travado}
        error={erroDe("tipo")}
      >
        {readOnly ? (
          <input type="text" readOnly value={rotuloTipoCultura(formData.tipo)} className={B1_FIELD_CTL_CLS} />
        ) : (
          <B1Select
            value={formData.tipo || ""}
            onChange={(/** @type {React.ChangeEvent<HTMLSelectElement>} */ e) =>
              handleChange("tipo", e.target.value === SELECT_EMPTY ? "" : e.target.value)
            }
            className={B1_FIELD_CTL_CLS}
            aria-label={t("inventory.tipoDaCultura", "Tipo da cultura")}
          >
            <option value="">{t("common.selecione", "Selecione")}</option>
            {TIPOS_CULTURA.map((t) => (
              <option key={t.value} value={t.value}>
                {t.label}
              </option>
            ))}
          </B1Select>
        )}
      </B1Field>

      <B1Field label={t("inventory.especie", "Espécie")} span={6} hasValue={Boolean(formData.especie?.trim())} locked={readOnly} disabled={travado}>
        <input
          type="text"
          aria-label={t("inventory.especie", "Espécie")}
          value={formData.especie}
          onChange={(e) => handleChange("especie", e.target.value)}
          placeholder={t("inventory.exUrochloaBrizantha", "Ex.: Urochloa brizantha")}
          maxLength={120}
          className={B1_FIELD_CTL_CLS}
          readOnly={readOnly}
        />
      </B1Field>

      <B1Field label={t("inventory.cultivar", "Cultivar")} span={6} hasValue={Boolean(formData.cultivar?.trim())} locked={readOnly} disabled={travado}>
        <input
          type="text"
          aria-label={t("inventory.cultivar", "Cultivar")}
          value={formData.cultivar}
          onChange={(e) => handleChange("cultivar", e.target.value)}
          placeholder={t("inventory.exMarandu", "Ex.: Marandu")}
          maxLength={120}
          className={B1_FIELD_CTL_CLS}
          readOnly={readOnly}
        />
      </B1Field>

      <B1Field
        label={t("inventory.alturaDeEntradaCm", "Altura de entrada (cm)")}
        span={3}
        hasValue={String(formData.altura_entrada_cm ?? "").trim() !== ""}
        locked={readOnly}
        disabled={travado}
        error={erroDe("altura_entrada_cm", t("inventory.alturaInvalida", "Altura inválida"))}
        dica={t("inventory.alturaDoPastoParaOsAnimaisEntrarem", "Altura do pasto para os animais entrarem.")}
      >
        <input
          type="text"
          inputMode="decimal"
          aria-label={t("inventory.alturaDeEntradaCm", "Altura de entrada (cm)")}
          value={formData.altura_entrada_cm}
          onChange={(e) => handleChange("altura_entrada_cm", e.target.value)}
          placeholder={t("inventory.ex25", "Ex.: 25")}
          maxLength={8}
          className={`${B1_FIELD_CTL_CLS} tabular-nums`}
          readOnly={readOnly}
        />
      </B1Field>

      <B1Field
        label={t("inventory.alturaDeSaidaCm", "Altura de saída (cm)")}
        span={3}
        hasValue={String(formData.altura_saida_cm ?? "").trim() !== ""}
        locked={readOnly}
        disabled={travado}
        error={erroDe("altura_saida_cm", t("inventory.menorQueAEntrada", "Menor que a entrada"))}
        dica={t("inventory.alturaDoResiduoParaOsAnimaisSairem", "Altura do resíduo para os animais saírem.")}
      >
        <input
          type="text"
          inputMode="decimal"
          aria-label={t("inventory.alturaDeSaidaCm", "Altura de saída (cm)")}
          value={formData.altura_saida_cm}
          onChange={(e) => handleChange("altura_saida_cm", e.target.value)}
          placeholder={t("inventory.ex15", "Ex.: 15")}
          maxLength={8}
          className={`${B1_FIELD_CTL_CLS} tabular-nums`}
          readOnly={readOnly}
        />
      </B1Field>

      <B1Field
        label={t("inventory.diasDeDescanso", "Dias de descanso")}
        span={3}
        hasValue={String(formData.dias_descanso ?? "").trim() !== ""}
        locked={readOnly}
        disabled={travado}
        error={erroDe("dias_descanso", t("inventory.de1A", "De 1 a {{DIAS_DESCANSO_MAXIMO}}", { DIAS_DESCANSO_MAXIMO }))}
        dica={t("inventory.descansoNormalDoPastoDepoisDaSaida", "Descanso normal do pasto depois da saída dos animais. Sem medição recente, o mapa estima a forragem por ele.")}
      >
        <input
          type="text"
          inputMode="numeric"
          aria-label={t("inventory.diasDeDescanso", "Dias de descanso")}
          value={formData.dias_descanso}
          onChange={(e) => handleChange("dias_descanso", e.target.value)}
          placeholder={t("inventory.ex30", "Ex.: 30")}
          maxLength={3}
          className={`${B1_FIELD_CTL_CLS} tabular-nums`}
          readOnly={readOnly}
        />
      </B1Field>

      <B1ChaveRow
        label={t("common.ativo", "Ativo")}
        span={3}
        checked={formData.ativo}
        onChange={readOnly ? undefined : (/** @type {boolean} */ v) => handleChange("ativo", v)}
        disabled={travado}
        ariaLabel={t("inventory.culturaAtiva", "Cultura ativa")}
      />

      {/* D-PROD-490: o crescimento em cada situação do capim e a densidade da régua, sempre à vista. */}
      <div className="col-span-12 min-w-0" data-testid="cultura-numeros">
        <B1TituloInterno
          titulo={t("inventory.crescimentoDoCapimKgMsHaPor", "Crescimento do capim (kg MS/ha por dia)")}
          noComputador={<p className="text-[11px] font-semibold text-[var(--ds-texto-2)]">{t("inventory.crescimentoDoCapimKgMsHaPor", "Crescimento do capim (kg MS/ha por dia)")}</p>}
        />
        <B1TextoDeApoio classeNoComputador="text-[10px] text-[var(--ds-texto-2)] mt-0.5" data-testid="cultura-numeros-texto">
          {textoNumeros}
        </B1TextoDeApoio>
      </div>

      {SITUACOES_CAPIM.map((situacao) => {
        const campo = /** @type {"crescimento_aguas"|"crescimento_transicao"|"crescimento_seca"} */ (
          COLUNA_DA_SITUACAO[/** @type {"AGUAS"|"TRANSICAO"|"SECA"} */ (situacao)]
        );
        const rotulo = ROTULO_CAMPO_SITUACAO[/** @type {"AGUAS"|"TRANSICAO"|"SECA"} */ (situacao)];
        const exemplo = exemploDaSituacao[situacao];
        return (
          <B1Field
            key={situacao}
            label={rotulo}
            span={3}
            hasValue={String(formData[campo] ?? "").trim() !== ""}
            locked={readOnly}
            disabled={travado}
            error={erroDe(campo, t("inventory.de0A500", "De 0 a 500"))}
            dica={t("inventory.quantoOCapimCrescePorDiaKg", "Quanto o capim cresce por dia (kg MS/ha) quando a fazenda marca o capim como {{ROTULO_SITUACAO_CAPIM}}.", { ROTULO_SITUACAO_CAPIM: ROTULO_SITUACAO_CAPIM[/** @type {"AGUAS"|"TRANSICAO"|"SECA"} */ (situacao)].toLowerCase() })}
          >
            <input
              type="text"
              inputMode="decimal"
              aria-label={t("inventory.kgMsHaPorDia", "{{rotulo}} (kg MS/ha por dia)", { rotulo })}
              data-testid={`cultura-crescimento-${situacao}`}
              value={formData[campo]}
              onChange={(e) => handleChange(campo, e.target.value)}
              placeholder={exemplo === undefined ? "" : t("inventory.ex", "EX.: {{exemplo}}", { exemplo: numeroPt(exemplo) })}
              maxLength={6}
              className={`${B1_FIELD_CTL_CLS} tabular-nums`}
              readOnly={readOnly}
            />
          </B1Field>
        );
      })}

      <B1Field
        label={t("inventory.densidadeKgMsHaPorCm", "Densidade (kg MS/ha por cm)")}
        span={3}
        hasValue={String(formData.kg_ms_por_cm ?? "").trim() !== ""}
        locked={readOnly}
        disabled={travado}
        error={erroDe("kg_ms_por_cm", t("inventory.densidadeInvalida", "Densidade inválida"))}
        dica={t("inventory.quantoCadaCmDaReguaValeEm", "Quanto cada cm da régua vale em matéria seca. Vazio: {{densidade}} ({{rotulo}}). As amostras de corte ajustam esse número.", { densidade: numeroPt(sugestao.densidade), rotulo: sugestao.rotulo })}
      >
        <input
          type="text"
          inputMode="decimal"
          aria-label={t("inventory.densidadeKgMsHaPorCm", "Densidade (kg MS/ha por cm)")}
          data-testid="cultura-kg-ms-por-cm"
          value={formData.kg_ms_por_cm}
          onChange={(e) => handleChange("kg_ms_por_cm", e.target.value)}
          placeholder={t("inventory.sugestao", "SUGESTÃO: {{densidade}}", { densidade: numeroPt(sugestao.densidade) })}
          maxLength={8}
          className={`${B1_FIELD_CTL_CLS} tabular-nums`}
          readOnly={readOnly}
        />
      </B1Field>

      <B1Field
        label={t("common.observacoes", "Observações")}
        span={12}
        hasValue={Boolean(formData.observacoes?.trim())}
        locked={readOnly}
        disabled={travado}
      >
        <textarea
          aria-label={t("common.observacoes", "Observações")}
          value={formData.observacoes}
          onChange={(e) => handleChange("observacoes", e.target.value)}
          placeholder={t("inventory.observacoesDaCultura", "Observações da cultura")}
          maxLength={2000}
          className={`${B1_FIELD_CTL_CLS} min-h-[3rem] resize-y`}
          rows={2}
          readOnly={readOnly}
        />
      </B1Field>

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
    <CadastroFormShell embedded={embedded} title={isEditing ? t("inventory.editarCultura", "Editar Cultura") : t("inventory.novaCultura", "Nova Cultura")}>
      {formBody}
    </CadastroFormShell>
  );
}
