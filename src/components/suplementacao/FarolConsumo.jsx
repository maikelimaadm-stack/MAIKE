import React from "react";
import { FAROL_CONSUMO } from "@/domain/suplementacao/fechamentoConsumo";
import { LinhaHistorico } from "@/components/lotes/CartaoHistorico";
import { dinheiroNaTela, numeroNaTela, simboloDaEmpresa } from "@/lib/regional/formato";
import { t, tn } from "@/lib/i18n";

/**
 * D-PROD-206 — exibição do fechamento do consumo: o farol (sempre com o texto,
 * não só a cor), consumo g/cab/dia, %PV real × esperado, custo e a marca
 * "Aproximado" quando a sobra final não foi medida.
 * D-PROD-210: na base g/cab/dia a meta é em gramas ("g/cab/dia real × meta") e o
 * %PV real aparece só como informação, sem %PV esperado.
 * D-PROD-212: o peso médio do período (base do esperado na base %PV; marcado
 * aproximado quando não houve curva ou peso) e a sobra herdada que saiu primeiro
 * no custo do período.
 */

/** Por que o peso médio do período é aproximado; exportado para o detalhe do cocho v12 (D-PROD-220). */
export const MOTIVO_PESO = Object.freeze({
  get sem_data() { return t("livestock.semDataDoLancamento", "sem data do lançamento"); },
  get sem_lotes() { return t("livestock.semOsLotesDoPeriodo", "sem os lotes do período"); },
  get sem_curva() { return t("livestock.loteSemCurvaDeGanhoGravada", "lote sem curva de ganho gravada"); },
  get sem_peso() { return t("livestock.loteSemPesoProprio", "lote sem peso próprio"); },
});

const COR_SELO = Object.freeze({
  vermelho: "border-[color:var(--ds-erro-borda)] bg-[var(--ds-erro-fundo)] text-[color:var(--ds-erro)]",
  verde: "border-[color:var(--ds-acento-anel)] bg-[var(--ds-acento-anel)] text-[color:var(--ds-acento-texto)]",
  azul: "border-[color:var(--ds-info-borda)] bg-[var(--ds-info-fundo)] text-[color:var(--ds-info)]",
  neutro: "border-[color:var(--ds-linha)] bg-[var(--ds-superficie-suave)] text-[color:var(--ds-texto-2)]",
});

/** Por que o farol ficou sem referência; exportado para o detalhe do cocho v12 (D-PROD-220). */
export const MOTIVO_SEM_REFERENCIA = Object.freeze({
  get sem_esperado() { return t("livestock.semConsumoEsperadoFormulacaoOuPeso", "sem consumo esperado (formulação ou peso)"); },
  get cocho_compartilhado() { return t("livestock.cochoCompartilhado", "cocho compartilhado"); },
});

/** @param {number|null|undefined} v @param {number} casas */
const fmt = (v, casas) =>
  typeof v === "number" && Number.isFinite(v) ? numeroNaTela(v, { minimumFractionDigits: casas, maximumFractionDigits: casas }) : null;

/** @param {number|null|undefined} v */
const reais = (v) => (typeof v === "number" && Number.isFinite(v) ? dinheiroNaTela(v) : null);

/**
 * Selo do farol: símbolo + texto ("🟢 Dentro (±15%)"); sem referência traz o motivo.
 * @param {{ farol: keyof typeof FAROL_CONSUMO, motivo?: string|null, faixa?: number|null }} props
 */
export function FarolConsumoSelo({ farol, motivo, faixa }) {
  const info = FAROL_CONSUMO[farol] ?? FAROL_CONSUMO.sem_referencia;
  const detalhe = farol === "sem_referencia"
    ? (motivo && MOTIVO_SEM_REFERENCIA[motivo] ? ` — ${MOTIVO_SEM_REFERENCIA[motivo]}` : "")
    : typeof faixa === "number" ? ` (±${fmt(faixa, 0) ?? faixa}%)` : "";
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-[var(--ds-r-pill)] border px-1.5 py-0.5 text-[length:var(--ds-t-mini)] font-semibold ${COR_SELO[info.cor]}`}
      data-testid="farol-consumo"
      data-farol={farol}
    >
      <span aria-hidden="true">{info.simbolo}</span>
      <span>{info.rotulo}{detalhe}</span>
    </span>
  );
}

/** @typedef {"caixas" | "linhas" | "kpis"} DesenhoDoResumo */

/** Desenho de cada célula: o da grade de caixinhas (padrão) e os dois sem caixa dentro de caixa (D-PROD-222). */
const DesenhoCtx = React.createContext(/** @type {DesenhoDoResumo} */ ("caixas"));

/** @param {{ label: string, value: React.ReactNode }} props */
function Celula({ label, value }) {
  const desenho = React.useContext(DesenhoCtx);
  // No cartão do histórico: uma linha "Rótulo: valor" do Histórico de Movimentação.
  if (desenho === "linhas") return <LinhaHistorico rotulo={label}>{value}</LinhaHistorico>;
  // No aviso do lançamento: a célula sem borda dos números ao lado (Fornecido, Consumido…).
  if (desenho === "kpis") {
    return (
      <div className="min-w-0">
        <dt className="text-[11px] text-[color:var(--ds-texto-2)]">{label}</dt>
        <dd className="font-semibold text-[color:var(--ds-texto)]">{value}</dd>
      </div>
    );
  }
  return (
    <div className="rounded-[var(--ds-r-campo)] border border-[color:var(--ds-linha)] bg-[var(--ds-superficie)] px-1 py-1">
      <div className="text-[color:var(--ds-texto-2)]">{label}</div>
      <div className="font-semibold text-[color:var(--ds-texto)]">{value}</div>
    </div>
  );
}

/** Onde as células ficam, por desenho. @type {Record<DesenhoDoResumo, string>} */
const GRADE_DO_DESENHO = {
  caixas: "grid grid-cols-2 md:grid-cols-4 gap-1 text-[length:var(--ds-t-mini)]",
  linhas: "space-y-0.5",
  kpis: "grid grid-cols-2 gap-x-3 gap-y-1.5 sm:grid-cols-4",
};

/**
 * Resumo do fechamento do consumo (`resumoDoFechamento` / `calcularFechamentoConsumo`).
 * `desenho` (D-PROD-222): "caixas" (padrão) é a grade de caixinhas; "linhas" põe cada número numa linha
 * "Rótulo: valor", como os cartões do Histórico de Movimentação (cartão do histórico do cocho); "kpis" usa
 * as células sem borda dos números do aviso do lançamento. Os números e os textos são os mesmos.
 * @param {{ resumo: ReturnType<typeof import("@/domain/suplementacao/fechamentoConsumo").calcularFechamentoConsumo> | null, previa?: boolean, desenho?: DesenhoDoResumo }} props
 */
export function ResumoFechamentoConsumo({ resumo, previa = false, desenho = "caixas" }) {
  if (!resumo) return null;
  const relacaoPct = typeof resumo.consumo_relacao_esperado === "number" ? resumo.consumo_relacao_esperado * 100 : null;
  const pvReal = fmt(resumo.consumo_real_pv_percentual, 3);
  const pvEsperado = fmt(resumo.consumo_esperado_pv_percentual, 3);
  const emGramas = resumo.base_consumo_aplicada === "G_CAB_DIA";
  const gReal = fmt(resumo.consumo_g_cab_dia, 0);
  const gMeta = fmt(resumo.consumo_esperado_g_cab_dia, 0);
  // "kpis" fica numa lista de definições (<dl>), como os números do aviso; os outros, num <div>.
  const Grade = desenho === "kpis" ? "dl" : "div";
  return (
    <div className="space-y-1" data-testid={previa ? "fechamento-consumo-previa" : "fechamento-consumo"}>
      <div className="flex flex-wrap items-center gap-1">
        <FarolConsumoSelo farol={resumo.farol_consumo} motivo={resumo.farol_consumo_motivo} faixa={resumo.faixa_tolerancia_aplicada} />
        {relacaoPct !== null && <span className="text-[length:var(--ds-t-mini)] text-[color:var(--ds-texto-2)]">{tn("livestock.doEsperado", "{{relacaoPct}}% do esperado", { relacaoPct: fmt(relacaoPct, 0) })}</span>}
        {resumo.sobra_informada === false && (
          <span className="text-[length:var(--ds-t-mini)] font-semibold text-[color:var(--ds-aviso-texto)]" data-testid="fechamento-aproximado">{t("livestock.aproximadoSobraNaoInformada", "Aproximado — sobra não informada")}</span>
        )}
      </div>
      <DesenhoCtx.Provider value={desenho}>
        <Grade className={GRADE_DO_DESENHO[desenho] || GRADE_DO_DESENHO.caixas} data-desenho={desenho}>
          {emGramas ? (
            <>
              <Celula label={t("livestock.gCabDiaRealMeta", "g/cab/dia real × meta")} value={gReal ? `${gReal} g × ${gMeta ? `${gMeta} g` : "-"}` : "-"} />
              <Celula label={t("livestock.pvRealInformacao", "%PV real (informação)")} value={pvReal ? `${pvReal}%` : "-"} />
            </>
          ) : (
            <>
              <Celula label={t("livestock.consumoGCabDia", "Consumo g/cab/dia")} value={gReal ? `${gReal} g` : "-"} />
              <Celula label={t("livestock.pvRealEsperado", "%PV real × esperado")} value={pvReal ? `${pvReal}% × ${pvEsperado ?? "-"}${pvEsperado ? "%" : ""}` : "-"} />
            </>
          )}
          {typeof resumo.peso_medio_periodo_kg === "number" && (
            <Celula
              label={t("livestock.pesoMedioDoPeriodo", "Peso médio do período")}
              value={
                <span data-testid="peso-medio-periodo">
                  {fmt(resumo.peso_medio_periodo_kg, 0)} kg
                  {resumo.peso_medio_periodo_aproximado ? (
                    <span className="ml-1 font-normal text-[color:var(--ds-aviso-texto)]" title={MOTIVO_PESO[resumo.peso_medio_periodo_motivo] ?? ""}>
                      {tn("livestock.aproximado2", "(aproximado{{valor}})", { valor: MOTIVO_PESO[resumo.peso_medio_periodo_motivo] ? `: ${MOTIVO_PESO[resumo.peso_medio_periodo_motivo]}` : "" })}
                    </span>
                  ) : null}
                </span>
              }
            />
          )}
          <Celula label={t("livestock.custoCabDia", "Custo {{valor}}/cab/dia", { valor: simboloDaEmpresa() })} value={reais(resumo.custo_cab_dia) ?? t("inventory.semCusto", "Sem custo")} />
          <Celula
            label={t("livestock.custoDoPeriodo", "Custo do período")}
            value={reais(resumo.custo_total_periodo) ? `${reais(resumo.custo_total_periodo)} · ${reais(resumo.custo_unitario_kg)}/kg` : t("inventory.semCusto", "Sem custo")}
          />
        </Grade>
      </DesenhoCtx.Provider>
      {typeof resumo.sobra_herdada_kg === "number" && resumo.sobra_herdada_kg > 0 && typeof resumo.custo_sobra_herdada_kg === "number" && (
        <div className="text-[length:var(--ds-t-mini)] text-[color:var(--ds-texto-2)]" data-testid="custo-sobra-herdada">
          {tn("livestock.sobraAntigaPrimeiroKgAKg", "Sobra antiga primeiro: {{sobra_herdada_kg}} kg a {{custo_sobra_herdada_kg}}/kg", { sobra_herdada_kg: fmt(resumo.sobra_herdada_kg, 2), custo_sobra_herdada_kg: reais(resumo.custo_sobra_herdada_kg) })}
          {resumo.custo_sobra_aproximado ? <span className="ml-1 font-semibold text-[color:var(--ds-aviso-texto)]">{t("livestock.custoDaSobraAproximado2", "(custo da sobra aproximado)")}</span> : null}
        </div>
      )}
    </div>
  );
}
