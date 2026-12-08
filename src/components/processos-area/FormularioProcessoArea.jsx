import React, { useMemo, useState } from "react";
import B1Field, { B1_FIELD_CTL_CLS, B1TituloGrupo, DENSIDADE_BASE1 } from "@/components/cadastro/base1/B1Field";
import B1Select from "@/components/cadastro/base1/B1Select";
import B1MultiSelecao from "@/components/cadastro/base1/B1MultiSelecao";
import CadastroFormShell from "@/components/cadastro/base1/CadastroFormShell";
import CadastroFormActions from "@/components/cadastro/base1/CadastroFormActions";
import { CampoDia, ValorCalculado } from "@/components/financeiroGestao/CamposLancamento";
import { notifyWarning } from "@/lib/maikeNotify";
import { ehDiaValido } from "@/lib/diaCivil";
import { parseDecimalPtBR } from "@/domain/numeroPtBR";
import { datasPrevistasDasEtapas, fimPrevisto } from "@/domain/atividades/datasPrevistasProcessoArea";
import {
  SITUACAO_ABERTO,
  SITUACAO_CANCELADO,
  SITUACAO_CONCLUIDO,
  areasQueServem,
  formatarData,
  formatarHectares,
  rotuloSituacao,
  textoDoAtraso,
} from "@/components/processos-area/opcoesProcessoArea";
import EtapasDoProcesso from "@/components/processos-area/EtapasDoProcesso";

export const FORMULARIO_PROCESSO_AREA_ID = "formulario-processo-area-base1";

const CTL_NUMERO = `${B1_FIELD_CTL_CLS} text-center tabular-nums`;

/** Número → texto pt-BR do campo ("12,5"); sem número, "". @param {unknown} valor */
const textoDoNumero = (valor) => {
  if (valor === null || valor === undefined || valor === "") return "";
  const n = Number(valor);
  return Number.isFinite(n) ? String(n).replace(".", ",") : "";
};

/** Etapas na ordem. @param {any[]} etapas */
const naOrdem = (etapas) =>
  [...(Array.isArray(etapas) ? etapas : [])].sort((a, b) => Number(a?.ordem ?? 0) - Number(b?.ordem ?? 0));

/**
 * ATIVIDADES-C — lista só de leitura das etapas com a data prevista (calculada, nunca gravada).
 * @param {{ etapas: any[], dataInicio: string, comObservacao?: boolean }} props
 */
function EtapasComDatas({ etapas, dataInicio, comObservacao = false }) {
  const datas = datasPrevistasDasEtapas(dataInicio, etapas);
  return (
    <section className="col-span-12 min-w-0 overflow-x-auto" aria-label="Etapas do processo" data-testid="processo-area-etapas">
      {etapas.length === 0 ? (
        <p className="text-[12px] text-[var(--mg-text-2,#475569)]" data-testid="processo-area-sem-etapas">
          Escolha o modelo para ver as etapas.
        </p>
      ) : (
        <table className="w-full text-[12px]">
          <thead>
            <tr className="text-left text-[var(--mg-text-2,#475569)]">
              <th className="py-1 pr-2">Nº</th>
              <th className="py-1 pr-2">Tipo</th>
              <th className="py-1 pr-2">Data prevista</th>
              {comObservacao ? <th className="py-1">Observação</th> : null}
            </tr>
          </thead>
          <tbody>
            {etapas.map((etapa, n) => (
              <tr key={etapa?.id ?? `${etapa?.ordem}-${n}`} className="border-t border-slate-100" data-testid={`processo-area-etapa-${n}`}>
                <td className="py-1 pr-2 tabular-nums">{n + 1}</td>
                <td className="py-1 pr-2 uppercase">{etapa?.tipo_atividade_nome || "—"}</td>
                <td className="py-1 pr-2 tabular-nums" data-testid={`processo-area-etapa-${n}-data`}>
                  {formatarData(datas[n]) || "—"}
                </td>
                {comObservacao ? <td className="py-1 uppercase">{etapa?.observacao || ""}</td> : null}
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

/**
 * ATIVIDADES-C — formulário do Processo na área.
 *
 * - Novo: Modelo (só ativos), Áreas (marcar várias: ativas, da fazenda, que servem para o "Vale para" do modelo e sem
 *   processo aberto), Data de início, Observação; com UMA área, a Área trabalhada (começa no tamanho do pasto). Antes de
 *   salvar, a lista das etapas com a data prevista de cada uma.
 * - Consulta (registro gravado, só leitura): cabeçalho e as etapas com a data prevista e a observação.
 * - Editar (só aberto): só a data de início, a área trabalhada e a observação; as datas mudam na hora.
 * - ATIVIDADES-D: na consulta, as etapas com o que foi lançado (`EtapasDoProcesso`): situação, feito, atraso e as ações
 *   que o servidor libera em cada etapa (`acoesEtapas`); o fim e o atraso vêm do servidor.
 *
 * @param {{
 *   initialData?: any, modelos?: any[], areas?: any[], processos?: any[], isEditing?: boolean,
 *   onSubmit: (dados: object) => void, onCancel?: () => void, variant?: string, toolbarActions?: boolean,
 *   isSubmitting?: boolean, readOnly?: boolean,
 *   acoesEtapas?: import("@/components/processos-area/EtapasDoProcesso").AcoesDasEtapas | null, ocupadoEtapas?: boolean,
 * }} props
 */
export default function FormularioProcessoArea({
  initialData,
  modelos = [],
  areas = [],
  processos = [],
  isEditing,
  onSubmit,
  onCancel,
  variant = "card",
  toolbarActions = false,
  isSubmitting = false,
  readOnly = false,
  acoesEtapas = null,
  ocupadoEtapas = false,
}) {
  const embedded = variant === "embedded";
  const gravado = Boolean(initialData?.id);
  const travado = readOnly || isSubmitting;
  const [invalidFields, setInvalidFields] = useState(/** @type {string[]} */ ([]));
  const [formData, setFormData] = useState(() => ({
    modelo_processo_id: gravado ? String(initialData?.modelo_processo_id ?? "") : "",
    area_ids: /** @type {string[]} */ ([]),
    data_inicio: initialData?.data_inicio || "",
    area_trabalhada_ha: textoDoNumero(initialData?.area_trabalhada_ha),
    observacao: initialData?.observacao || "",
  }));

  /** Só os modelos ativos entram no "Novo". */
  const modelosAtivos = useMemo(
    () =>
      modelos
        .filter((m) => m?.ativo !== false)
        .sort((a, b) => String(a.nome || "").localeCompare(String(b.nome || ""), "pt-BR")),
    [modelos],
  );
  const modelo = useMemo(
    () => modelos.find((m) => String(m.id) === String(formData.modelo_processo_id)) ?? null,
    [modelos, formData.modelo_processo_id],
  );
  const areasOferecidas = useMemo(() => areasQueServem(areas, modelo, processos), [areas, modelo, processos]);
  const areasPorId = useMemo(() => new Map(areas.map((a) => [String(a.id), a])), [areas]);
  const umaArea = !gravado && formData.area_ids.length === 1 ? areasPorId.get(formData.area_ids[0]) ?? null : null;
  const tamanhoDoPasto = gravado ? initialData?.area_tamanho_ha : umaArea?.tamanho_hectares;

  const etapas = naOrdem(gravado ? initialData?.etapas : modelo?.etapas);
  // Na consulta, o fim vem do servidor (no processo concluído é o fim real); editando, a conta muda na hora.
  const consulta = gravado && readOnly;
  const fim = consulta && initialData?.fim_previsto ? initialData.fim_previsto : fimPrevisto(formData.data_inicio, etapas);

  const handleChange = (field, value) => {
    setInvalidFields((prev) => prev.filter((f) => f !== field));
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  /** Trocar o modelo desmarca as áreas que não servem para ele. @param {string} id */
  const escolherModelo = (id) => {
    const novo = modelos.find((m) => String(m.id) === String(id)) ?? null;
    const servem = new Set(areasQueServem(areas, novo, processos).map((a) => String(a.id)));
    setInvalidFields((prev) => prev.filter((f) => f !== "modelo_processo_id"));
    setFormData((prev) => {
      const areaIds = prev.area_ids.filter((a) => servem.has(a));
      const unica = areaIds.length === 1 ? areasPorId.get(areaIds[0]) : null;
      return {
        ...prev,
        modelo_processo_id: id,
        area_ids: areaIds,
        area_trabalhada_ha: unica ? textoDoNumero(unica.tamanho_hectares) : "",
      };
    });
  };

  /** Com UMA área, a área trabalhada começa no tamanho do pasto. @param {string[]} ids */
  const escolherAreas = (ids) => {
    setInvalidFields((prev) => prev.filter((f) => f !== "area_ids" && f !== "area_trabalhada_ha"));
    const unica = ids.length === 1 ? areasPorId.get(ids[0]) : null;
    setFormData((prev) => ({ ...prev, area_ids: ids, area_trabalhada_ha: unica ? textoDoNumero(unica.tamanho_hectares) : "" }));
  };

  const mostraAreaTrabalhada = gravado || formData.area_ids.length === 1;

  const handleSubmit = (e) => {
    e.preventDefault();
    if (readOnly) return;
    const faltando = [];
    if (!gravado && !formData.modelo_processo_id) faltando.push("modelo_processo_id");
    if (!gravado && formData.area_ids.length === 0) faltando.push("area_ids");
    if (!ehDiaValido(formData.data_inicio)) faltando.push("data_inicio");
    if (faltando.length) {
      setInvalidFields(faltando);
      const nomes = { modelo_processo_id: "Modelo", area_ids: "Áreas", data_inicio: "Data de início" };
      notifyWarning(
        "Atenção",
        `Preencha ${faltando.length === 1 ? "o campo obrigatório" : "os campos obrigatórios"}: ${faltando.map((f) => nomes[/** @type {keyof typeof nomes} */ (f)]).join(", ")}.`,
      );
      return;
    }
    /** @type {number|null} */
    let areaTrabalhada = null;
    if (mostraAreaTrabalhada) {
      areaTrabalhada = parseDecimalPtBR(formData.area_trabalhada_ha);
      const teto = Number(tamanhoDoPasto);
      if (areaTrabalhada === null || areaTrabalhada <= 0 || (Number.isFinite(teto) && teto > 0 && areaTrabalhada > teto + 1e-9)) {
        setInvalidFields(["area_trabalhada_ha"]);
        notifyWarning(
          "Atenção",
          Number.isFinite(teto) && teto > 0
            ? `A área trabalhada tem de ser maior que zero e no máximo ${formatarHectares(teto)}.`
            : "A área trabalhada tem de ser maior que zero.",
        );
        return;
      }
    }
    const observacao = String(formData.observacao || "").trim().toUpperCase();
    if (gravado) {
      onSubmit({
        data_inicio: formData.data_inicio,
        ...(areaTrabalhada !== null ? { area_trabalhada_ha: areaTrabalhada } : {}),
        observacao,
      });
      return;
    }
    onSubmit({
      modelo_processo_id: formData.modelo_processo_id,
      area_ids: formData.area_ids,
      data_inicio: formData.data_inicio,
      ...(areaTrabalhada !== null ? { area_trabalhada_ha: areaTrabalhada } : {}),
      observacao,
    });
  };

  const erroDe = (campo, texto = "Obrigatório") => (invalidFields.includes(campo) ? texto : undefined);
  const cancelado = initialData?.situacao === SITUACAO_CANCELADO;
  const concluido = initialData?.situacao === SITUACAO_CONCLUIDO;
  const atraso = consulta ? textoDoAtraso(initialData?.atraso_dias) : "";

  const formBody = (
    <form
      id={FORMULARIO_PROCESSO_AREA_ID}
      onSubmit={handleSubmit}
      className="b1 mg-b1-form-grid w-full min-h-0"
      noValidate
      data-testid="b1-form-processo-area"
      data-densidade={DENSIDADE_BASE1}
    >
      {gravado ? (
        <>
          <ValorCalculado label="Área" valor={initialData?.area_nome || "—"} span={6} testId="processo-area-consulta-area" />
          <ValorCalculado label="Modelo" valor={initialData?.modelo_processo_nome || "—"} span={6} testId="processo-area-consulta-modelo" />
        </>
      ) : (
        <>
          <B1Field
            label="Modelo"
            required
            span={6}
            hasValue={Boolean(formData.modelo_processo_id)}
            disabled={travado}
            error={erroDe("modelo_processo_id")}
          >
            <B1Select
              value={formData.modelo_processo_id}
              onChange={(e) => escolherModelo(e.target.value)}
              className={B1_FIELD_CTL_CLS}
              aria-label="Modelo"
              pesquisa="sempre"
              maiusculas
            >
              <option value="">SELECIONE</option>
              {modelosAtivos.map((m) => (
                <option key={m.id} value={String(m.id)}>
                  {String(m.nome || "").toUpperCase()}
                </option>
              ))}
            </B1Select>
          </B1Field>
          <B1Field
            label="Áreas"
            required
            span={6}
            hasValue={formData.area_ids.length > 0}
            disabled={travado || !modelo}
            error={erroDe("area_ids", "Escolha pelo menos uma área")}
            dica={
              modelo && areasOferecidas.length === 0 ? (
                <p className="mt-1 px-1 text-[12px] text-[var(--mg-text-2,#475569)]" data-testid="processo-area-sem-areas">
                  Nenhuma área ativa desta fazenda serve para este modelo sem processo aberto.
                </p>
              ) : null
            }
          >
            <B1MultiSelecao
              rotulo="Áreas"
              placeholder={modelo ? "SELECIONE..." : "ESCOLHA O MODELO"}
              opcoes={areasOferecidas.map((a) => ({
                value: String(a.id),
                label: [a.nome, a.setor_nome].filter(Boolean).join(" · ").toUpperCase(),
              }))}
              valor={formData.area_ids}
              onChange={escolherAreas}
              disabled={travado || !modelo}
            />
          </B1Field>
        </>
      )}

      <CampoDia
        label="Data de início"
        required
        span={4}
        value={formData.data_inicio}
        onChange={(v) => handleChange("data_inicio", v)}
        readOnly={travado}
        error={erroDe("data_inicio")}
        testId="processo-area-data-inicio"
      />

      {mostraAreaTrabalhada ? (
        <B1Field
          label="Área trabalhada (ha)"
          required
          span={4}
          hasValue={Boolean(formData.area_trabalhada_ha)}
          locked={readOnly}
          disabled={travado}
          error={erroDe("area_trabalhada_ha", "Maior que zero e até o tamanho do pasto")}
          dica={
            Number(tamanhoDoPasto) > 0 && !readOnly ? (
              <p className="mt-1 px-1 text-[12px] text-[var(--mg-text-2,#475569)]">pasto de {formatarHectares(tamanhoDoPasto)}</p>
            ) : null
          }
        >
          <input
            type="text"
            inputMode="decimal"
            value={formData.area_trabalhada_ha}
            onChange={(e) => handleChange("area_trabalhada_ha", e.target.value.replace(/[^\d.,]/g, ""))}
            className={CTL_NUMERO}
            readOnly={readOnly}
            disabled={travado}
            aria-label="Área trabalhada (ha)"
            data-testid="processo-area-area-trabalhada"
          />
        </B1Field>
      ) : null}

      <ValorCalculado label={concluido && consulta ? "Fim" : "Fim previsto"} valor={formatarData(fim) || "—"} span={4} testId="processo-area-fim-previsto" />

      {gravado ? (
        <ValorCalculado
          label="Situação"
          valor={rotuloSituacao(initialData?.situacao ?? SITUACAO_ABERTO)}
          span={4}
          testId="processo-area-situacao"
        />
      ) : null}

      {atraso ? <ValorCalculado label="Atraso" valor={atraso} span={4} testId="processo-area-atraso" /> : null}

      {cancelado ? (
        <ValorCalculado
          label="Motivo do cancelamento"
          valor={initialData?.motivo_cancelamento || "—"}
          span={12}
          testId="processo-area-motivo"
        />
      ) : null}

      <B1Field
        label="Observação"
        span={12}
        hasValue={Boolean(formData.observacao?.trim())}
        locked={readOnly}
        disabled={travado}
      >
        <textarea
          value={formData.observacao}
          onChange={(e) => handleChange("observacao", e.target.value.toUpperCase())}
          placeholder="OBSERVAÇÃO DO PROCESSO"
          maxLength={2000}
          className={`${B1_FIELD_CTL_CLS} uppercase min-h-[3rem] resize-y`}
          rows={2}
          readOnly={readOnly}
          aria-label="Observação"
        />
      </B1Field>

      <B1TituloGrupo titulo="Etapas" secao />
      {consulta ? (
        <EtapasDoProcesso
          processo={initialData}
          acoes={acoesEtapas}
          ocupado={ocupadoEtapas}
          datasCalculadas={datasPrevistasDasEtapas(formData.data_inicio, etapas)}
        />
      ) : (
        <EtapasComDatas etapas={etapas} dataInicio={formData.data_inicio} comObservacao={gravado} />
      )}

      {!toolbarActions ? (
        <div className="col-span-12">
          <CadastroFormActions onCancel={onCancel} submitLabel={gravado ? "Atualizar" : "Salvar"} isSubmitting={isSubmitting} />
        </div>
      ) : null}
    </form>
  );

  return (
    <CadastroFormShell
      embedded={embedded}
      title={gravado ? (isEditing ? "Editar Processo" : "Processo") : "Novo Processo"}
    >
      {formBody}
    </CadastroFormShell>
  );
}
