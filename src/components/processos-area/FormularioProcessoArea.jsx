import React, { useMemo, useState } from "react";
import B1Field, { B1_FIELD_CTL_CLS, B1TituloGrupo, DENSIDADE_BASE1 } from "@/components/cadastro/base1/B1Field";
import EntradaDecimal from "@/components/common/EntradaDecimal";
import B1Select from "@/components/cadastro/base1/B1Select";
import B1MultiSelecao from "@/components/cadastro/base1/B1MultiSelecao";
import CadastroFormShell from "@/components/cadastro/base1/CadastroFormShell";
import CadastroFormActions from "@/components/cadastro/base1/CadastroFormActions";
import { CampoDia, ValorCalculado } from "@/components/financeiroGestao/CamposLancamento";
import { notifyWarning } from "@/lib/maikeNotify";
import { ehDiaValido } from "@/lib/diaCivil";
import { parseDecimalPtBR } from "@/domain/numeroPtBR";
import { setorDaArea, setorEmUso, setoresDasAreas } from "@/domain/pastagem/setoresDasAreas";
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
import {
  EditorProdutosPrevistos,
  faltandoNasLinhas,
  linhaDeEnvio,
} from "@/components/processos-area/ProdutosPrevistos";
import { decimalNoCampo } from "@/lib/regional/formato";
import { t, tn } from "@/lib/i18n";

export const FORMULARIO_PROCESSO_AREA_ID = "formulario-processo-area-base1";

const CTL_NUMERO = `${B1_FIELD_CTL_CLS} text-center tabular-nums`;

/** Número → texto pt-BR do campo ("12,5"); sem número, "". @param {unknown} valor */
const textoDoNumero = (valor) => {
  if (valor === null || valor === undefined || valor === "") return "";
  const n = Number(valor);
  return Number.isFinite(n) ? decimalNoCampo(n) : "";
};

/** Etapas na ordem. @param {any[]} etapas */
const naOrdem = (etapas) =>
  [...(Array.isArray(etapas) ? etapas : [])].sort((a, b) => Number(a?.ordem ?? 0) - Number(b?.ordem ?? 0));

/**
 * @typedef {{
 *   porEtapa: Record<string, any[]>, onChange: (ordem: number, linhas: any[]) => void, produtosDaFazenda: any[],
 *   hectares: number|null, rotuloTotal: string, aviso: string, enviando: boolean, invalidos: string[],
 * }} PrevistosDoNovo
 */

/**
 * ATIVIDADES-C — lista só de leitura das etapas com a data prevista (calculada, nunca gravada).
 * No "Novo", com `previstos`: embaixo de cada etapa cujo tipo pede produto, os produtos previstos do planejamento
 * (começam vazios; nada vem do modelo) e o total previsto (dose × área trabalhada, só leitura).
 * @param {{ etapas: any[], dataInicio: string, comObservacao?: boolean, previstos?: PrevistosDoNovo | null }} props
 */
function EtapasComDatas({ etapas, dataInicio, comObservacao = false, previstos = null }) {
  const datas = datasPrevistasDasEtapas(dataInicio, etapas);
  const colunas = comObservacao ? 4 : 3;
  const algumaPede = Boolean(previstos) && etapas.some((e) => e?.pede_produto === true);
  return (
    <section className="col-span-12 min-w-0 overflow-x-auto" aria-label={t("inventory.etapasDoPlanejamento", "Etapas do planejamento")} data-testid="processo-area-etapas">
      {algumaPede && previstos?.aviso ? (
        <p className="mb-1 text-[12px] text-[var(--mg-text-2,#475569)]" data-testid="processo-area-previstos-aviso">
          {previstos.aviso}
        </p>
      ) : null}
      {etapas.length === 0 ? (
        <p className="text-[12px] text-[var(--mg-text-2,#475569)]" data-testid="processo-area-sem-etapas">
          {t("inventory.escolhaOModeloParaVerAsEtapas", "Escolha o modelo para ver as etapas.")}
        </p>
      ) : (
        <table className="w-full text-[12px]">
          <thead>
            <tr className="text-left text-[var(--mg-text-2,#475569)]">
              <th className="py-1 pr-2">Nº</th>
              <th className="py-1 pr-2">{t("inventory.tipo", "Tipo")}</th>
              <th className="py-1 pr-2">{t("inventory.dataPrevista", "Data prevista")}</th>
              {comObservacao ? <th className="py-1">{t("inventory.observacao", "Observação")}</th> : null}
            </tr>
          </thead>
          <tbody>
            {etapas.map((etapa, n) => {
              const ordem = Number(etapa?.ordem ?? n + 1);
              const comPrevistos = Boolean(previstos) && etapa?.pede_produto === true;
              return (
                <React.Fragment key={etapa?.id ?? `${etapa?.ordem}-${n}`}>
                  <tr className="border-t border-[var(--ds-linha)]" data-testid={`processo-area-etapa-${n}`}>
                    <td className="py-1 pr-2 tabular-nums">{n + 1}</td>
                    <td className="py-1 pr-2 uppercase">{etapa?.tipo_atividade_nome || "—"}</td>
                    <td className="py-1 pr-2 tabular-nums" data-testid={`processo-area-etapa-${n}-data`}>
                      {formatarData(datas[n]) || "—"}
                    </td>
                    {comObservacao ? <td className="py-1 uppercase">{etapa?.observacao || ""}</td> : null}
                  </tr>
                  {comPrevistos && previstos ? (
                    <tr data-testid={`processo-area-etapa-${n}-previstos-novo`}>
                      <td />
                      <td colSpan={colunas - 1} className="pb-2 pr-2">
                        <p className="mb-1 text-[11px] font-semibold uppercase text-[var(--mg-text-2,#475569)]">{t("inventory.produtosPrevistos", "Produtos previstos")}</p>
                        <EditorProdutosPrevistos
                          linhas={previstos.porEtapa[String(ordem)] ?? []}
                          onChange={(linhas) => previstos.onChange(ordem, linhas)}
                          produtosDaFazenda={previstos.produtosDaFazenda}
                          hectares={previstos.hectares}
                          rotuloTotal={previstos.rotuloTotal}
                          enviando={previstos.enviando}
                          invalidos={previstos.invalidos}
                          prefixo={`previstos.${ordem}`}
                          testId={`processo-area-etapa-${n}-previstos`}
                        />
                      </td>
                    </tr>
                  ) : null}
                </React.Fragment>
              );
            })}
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
 * - Planejamento: no "Novo", cada etapa cujo tipo pede produto ganha "Adicionar produto" (produto da fazenda e
 *   dose/ha). Começa vazio (o modelo é só a atividade). O total previsto (só leitura) é dose × área trabalhada: com UMA
 *   área, a área trabalhada; com várias, a soma dos ha das áreas escolhidas (cada área recebe a mesma dose/ha).
 *
 * @param {{
 *   initialData?: any, modelos?: any[], areas?: any[], processos?: any[], isEditing?: boolean,
 *   onSubmit: (dados: object) => void, onCancel?: () => void, variant?: string, toolbarActions?: boolean,
 *   isSubmitting?: boolean, readOnly?: boolean,
 *   acoesEtapas?: import("@/components/processos-area/EtapasDoProcesso").AcoesDasEtapas | null, ocupadoEtapas?: boolean, maisDaAtividade?: import("@/components/makStudio/maisCampos").MaisCamposDoCadastro|null,
 *   produtosDaFazenda?: any[],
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
  maisDaAtividade = null,
  produtosDaFazenda = [],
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
  // Os produtos previstos do "Novo", por ordem da etapa do modelo. Começam vazios; trocar o modelo zera.
  const [previstos, setPrevistos] = useState(/** @type {Record<string, any[]>} */ ({}));
  const [previstosInvalidos, setPrevistosInvalidos] = useState(/** @type {string[]} */ ([]));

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
  // D-PROD-761: primeiro o setor. A lista de áreas mostra as dele e as já marcadas em outros setores.
  const [setorEscolhido, setSetorEscolhido] = useState("");
  const setores = useMemo(() => setoresDasAreas(areasOferecidas, t("activities.semSetor", "Sem setor")), [areasOferecidas]);
  const setor = setorEmUso(setores, setorEscolhido);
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
    setPrevistos({});
    setPrevistosInvalidos([]);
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

  // O total previsto do "Novo": dose × a área trabalhada (UMA área) ou × a soma dos ha das áreas escolhidas.
  const quantasAreas = formData.area_ids.length;
  const hectaresDoTotal = (() => {
    if (quantasAreas === 1) return parseDecimalPtBR(formData.area_trabalhada_ha);
    if (quantasAreas === 0) return null;
    return formData.area_ids.reduce((soma, id) => soma + (Number(areasPorId.get(id)?.tamanho_hectares) || 0), 0) || null;
  })();
  const etapasQuePedem = !gravado ? etapas.filter((e) => e?.pede_produto === true) : [];
  /** @type {PrevistosDoNovo | null} */
  const previstosDoNovo = !gravado
    ? {
        porEtapa: previstos,
        onChange: (ordem, linhas) => {
          setPrevistosInvalidos([]);
          setPrevistos((prev) => ({ ...prev, [String(ordem)]: linhas }));
        },
        produtosDaFazenda,
        hectares: hectaresDoTotal,
        rotuloTotal: quantasAreas > 1 ? t("inventory.totalPrevistoAreas", "Total previsto ({{quantasAreas}} áreas)", { quantasAreas }) : t("inventory.totalPrevisto", "Total previsto"),
        aviso:
          quantasAreas > 1
            ? t("inventory.osProdutosPrevistosValemParaCadaArea", "Os produtos previstos valem para cada área escolhida. O total previsto soma as {{quantasAreas}} áreas (dose × ha de cada área).", { quantasAreas })
            : "",
        enviando: travado,
        invalidos: previstosInvalidos,
      }
    : null;

  const handleSubmit = (e) => {
    e.preventDefault();
    if (readOnly) return;
    const faltando = [];
    if (!gravado && !formData.modelo_processo_id) faltando.push("modelo_processo_id");
    if (!gravado && formData.area_ids.length === 0) faltando.push("area_ids");
    if (!ehDiaValido(formData.data_inicio)) faltando.push("data_inicio");
    if (faltando.length) {
      setInvalidFields(faltando);
      const nomes = { modelo_processo_id: t("inventory.modelo", "Modelo"), area_ids: t("inventory.areas", "Áreas"), data_inicio: t("inventory.dataDeInicio", "Data de início") };
      notifyWarning(
        t("common.atencao", "Atenção"),
        t("inventory.preenchaOsCamposObrigatorios3", { one: "Preencha o campo obrigatório: {{faltando}}.", other: "Preencha os campos obrigatórios: {{faltando}}." }, { count: faltando.length, faltando: faltando.map((f) => nomes[/** @type {keyof typeof nomes} */ (f)]).join(", ") }),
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
          t("common.atencao", "Atenção"),
          Number.isFinite(teto) && teto > 0
            ? t("inventory.aAreaTrabalhadaTemDeSerMaior2", "A área trabalhada tem de ser maior que zero e no máximo {{teto}}.", { teto: formatarHectares(teto) })
            : t("inventory.aAreaTrabalhadaTemDeSerMaior", "A área trabalhada tem de ser maior que zero."),
        );
        return;
      }
    }
    // Os produtos previstos de cada etapa que pede produto (os de etapa que não pede não existem: o editor não aparece).
    const faltandoPrevistos = etapasQuePedem.flatMap((e) => faltandoNasLinhas(previstos[String(e.ordem)] ?? [], `previstos.${e.ordem}`));
    if (faltandoPrevistos.length) {
      setPrevistosInvalidos(faltandoPrevistos);
      notifyWarning(t("common.atencao", "Atenção"), t("inventory.confiraOsProdutosPrevistosEscolhaOProduto", "Confira os produtos previstos: escolha o produto (uma vez só por etapa) e a dose maior que zero."));
      return;
    }
    const produtos = etapasQuePedem.flatMap((e) =>
      (previstos[String(e.ordem)] ?? []).map((l) => ({ etapa: Number(e.ordem), ...linhaDeEnvio(l) })),
    );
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
      ...(produtos.length ? { produtos } : {}),
    });
  };

  const erroDe = (campo, texto = t("inventory.obrigatorio", "Obrigatório")) => (invalidFields.includes(campo) ? texto : undefined);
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
          <ValorCalculado label={t("inventory.area", "Área")} valor={initialData?.area_nome || "—"} span={6} testId="processo-area-consulta-area" />
          <ValorCalculado label={t("inventory.modelo", "Modelo")} valor={initialData?.modelo_processo_nome || "—"} span={6} testId="processo-area-consulta-modelo" />
        </>
      ) : (
        <>
          <B1Field
            label={t("inventory.modelo", "Modelo")}
            required
            span={4}
            hasValue={Boolean(formData.modelo_processo_id)}
            disabled={travado}
            error={erroDe("modelo_processo_id")}
          >
            <B1Select
              value={formData.modelo_processo_id}
              onChange={(e) => escolherModelo(e.target.value)}
              className={B1_FIELD_CTL_CLS}
              aria-label={t("inventory.modelo", "Modelo")}
              pesquisa="sempre"
              maiusculas
            >
              <option value="">{t("common.selecione", "Selecione")}</option>
              {modelosAtivos.map((m) => (
                <option key={m.id} value={String(m.id)}>
                  {String(m.nome || "").toUpperCase()}
                </option>
              ))}
            </B1Select>
          </B1Field>
          <B1Field label={t("inventory.setor", "Setor")} span={4} hasValue={Boolean(setor)} disabled={travado || !modelo || setores.length < 2}>
            <B1Select
              value={setor}
              onChange={(e) => setSetorEscolhido(e.target.value)}
              disabled={travado || !modelo || setores.length < 2}
              className={B1_FIELD_CTL_CLS}
              aria-label={t("inventory.setor", "Setor")}
              maiusculas
            >
              <option value="">{modelo ? t("common.selecione", "Selecione") : t("inventory.escolhaOModelo", "Escolha o modelo")}</option>
              {setores.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nome}
                </option>
              ))}
            </B1Select>
          </B1Field>
          <B1Field
            label={t("inventory.areas", "Áreas")}
            required
            span={4}
            hasValue={formData.area_ids.length > 0}
            disabled={travado || !modelo || (!setor && !formData.area_ids.length)}
            error={erroDe("area_ids", t("inventory.escolhaPeloMenosUmaArea", "Escolha pelo menos uma área"))}
            dica={
              modelo && areasOferecidas.length === 0 ? (
                <p className="mt-1 px-1 text-[12px] text-[var(--mg-text-2,#475569)]" data-testid="processo-area-sem-areas">
                  {t("inventory.nenhumaAreaAtivaDestaFazendaServePara", "Nenhuma área ativa desta fazenda serve para este modelo sem planejamento aberto.")}
                </p>
              ) : null
            }
          >
            <B1MultiSelecao
              rotulo={t("inventory.areas", "Áreas")}
              placeholder={!modelo ? t("inventory.escolhaOModelo", "Escolha o modelo") : setor || !areasOferecidas.length ? t("inventory.selecione", "Selecione...") : t("inventory.escolhaOSetor", "Escolha o setor")}
              opcoes={areasOferecidas
                .filter((a) => setorDaArea(a) === setor || formData.area_ids.includes(String(a.id)))
                .map((a) => ({
                  value: String(a.id),
                  label: [a.nome, setorDaArea(a) === setor ? null : a.setor_nome].filter(Boolean).join(" · ").toUpperCase(),
                }))}
              valor={formData.area_ids}
              onChange={escolherAreas}
              disabled={travado || !modelo || (!setor && !formData.area_ids.length)}
            />
          </B1Field>
        </>
      )}

      <CampoDia
        label={t("inventory.dataDeInicio", "Data de início")}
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
          label={t("inventory.areaTrabalhadaHa", "Área trabalhada (ha)")}
          required
          span={4}
          hasValue={Boolean(formData.area_trabalhada_ha)}
          locked={readOnly}
          disabled={travado}
          error={erroDe("area_trabalhada_ha", t("inventory.maiorQueZeroEAteOTamanho", "Maior que zero e até o tamanho do pasto"))}
          dica={
            Number(tamanhoDoPasto) > 0 && !readOnly ? (
              <p className="mt-1 px-1 text-[12px] text-[var(--mg-text-2,#475569)]">{tn("inventory.pastoDe", "pasto de {{tamanhoDoPasto}}", { tamanhoDoPasto: formatarHectares(tamanhoDoPasto) })}</p>
            ) : null
          }
        >
          <EntradaDecimal
            valor={formData.area_trabalhada_ha}
            onMudar={(v) => handleChange("area_trabalhada_ha", v)}
            className={CTL_NUMERO}
            readOnly={readOnly}
            disabled={travado}
            aria-label={t("inventory.areaTrabalhadaHa", "Área trabalhada (ha)")}
            data-testid="processo-area-area-trabalhada"
          />
        </B1Field>
      ) : null}

      <ValorCalculado label={concluido && consulta ? t("common.fim", "Fim") : t("inventory.fimPrevisto", "Fim previsto")} valor={formatarData(fim) || "—"} span={4} testId="processo-area-fim-previsto" />

      {gravado ? (
        <ValorCalculado
          label={t("common.situacao", "Situação")}
          valor={rotuloSituacao(initialData?.situacao ?? SITUACAO_ABERTO)}
          span={4}
          testId="processo-area-situacao"
        />
      ) : null}

      {atraso ? <ValorCalculado label={t("inventory.atraso", "Atraso")} valor={atraso} span={4} testId="processo-area-atraso" /> : null}

      {cancelado ? (
        <ValorCalculado
          label={t("inventory.motivoDoCancelamento", "Motivo do cancelamento")}
          valor={initialData?.motivo_cancelamento || "—"}
          span={12}
          testId="processo-area-motivo"
        />
      ) : null}

      <B1Field
        label={t("inventory.observacao", "Observação")}
        span={12}
        hasValue={Boolean(formData.observacao?.trim())}
        locked={readOnly}
        disabled={travado}
      >
        <textarea
          value={formData.observacao}
          onChange={(e) => handleChange("observacao", e.target.value.toUpperCase())}
          placeholder={t("inventory.observacaoDoProcesso", "Observação do processo")}
          maxLength={2000}
          className={`${B1_FIELD_CTL_CLS} uppercase min-h-[3rem] resize-y`}
          rows={2}
          readOnly={readOnly}
          aria-label={t("inventory.observacao", "Observação")}
        />
      </B1Field>

      <B1TituloGrupo titulo={t("inventory.etapas", "Etapas")} secao />
      {consulta ? (
        <EtapasDoProcesso
          processo={initialData}
          acoes={acoesEtapas}
          ocupado={ocupadoEtapas}
          mais={maisDaAtividade}
          datasCalculadas={datasPrevistasDasEtapas(formData.data_inicio, etapas)}
        />
      ) : (
        <EtapasComDatas etapas={etapas} dataInicio={formData.data_inicio} comObservacao={gravado} previstos={previstosDoNovo} />
      )}

      {!toolbarActions ? (
        <div className="col-span-12">
          <CadastroFormActions onCancel={onCancel} submitLabel={gravado ? t("common.atualizar", "Atualizar") : t("common.salvar", "Salvar")} isSubmitting={isSubmitting} />
        </div>
      ) : null}
    </form>
  );

  return (
    <CadastroFormShell
      embedded={embedded}
      title={gravado ? (isEditing ? t("inventory.editarPlanejamento", "Editar Planejamento") : t("inventory.planejamento", "Planejamento")) : t("inventory.novoPlanejamento", "Novo Planejamento")}
    >
      {formBody}
    </CadastroFormShell>
  );
}
