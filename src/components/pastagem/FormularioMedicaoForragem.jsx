import React, { useMemo, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import LancField from "@/components/cadastro/base1/LancField";
import { B1DatePicker } from "@/components/cadastro/base1/MgDatePicker";
import { LancLoteForm, LancLoteGrade, LancLoteSegmento, LancLoteAviso, LancLoteRodape, LL_CTL } from "@/components/lotes/LancamentoLoteUi";
import { Cartao, Nota } from "@/components/lotes/LancLotePadrao";
import { notifyError, notifySuccess, notifyWarning } from "@/lib/maikeNotify";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { registrarMedicaoForragem } from "@/services/medicaoForragemService";
import { refreshMapaCacheEntry, updateMapaCachedData } from "@/services/mapaCacheService";
import {
  ROTULO_SITUACAO, SITUACOES, calcularAmostra, lerLeituras, mediaDasLeituras, parametrosDoPasto, situacaoPelaAltura, toneladasNoPasto,
} from "@/domain/pastagem/medicaoForragem";
import { lerDigitado } from "@/domain/numeroPtBR";
import { numeroNaTela } from "@/lib/regional/formato";
import { t, tn } from "@/lib/i18n";

/** Tom do aviso e bolinha por situação (o farol no mapa é a próxima etapa). */
export const TOM_SITUACAO = Object.freeze({ RAPADO: "vermelho", DESCANSO: "ambar", PRONTO: "verde", PASSOU: "ambar" });
export const BOLINHA_SITUACAO = Object.freeze({ RAPADO: "🔴", DESCANSO: "🟡", PRONTO: "🟢", PASSOU: "🟣" });

const fmt = (v, casas = 1) => (v === null || v === undefined ? "—" : numeroNaTela(Number(v), { minimumFractionDigits: casas, maximumFractionDigits: casas }));
const fmtInt = (v) => (v === null || v === undefined ? "—" : numeroNaTela(Number(v), { maximumFractionDigits: 0 }));

const preenchido = (/** @type {unknown} */ v) => String(v ?? "").trim() !== "";
/** O número digitado ("1.250" g = mil duzentos e cinquenta); vazio → null, ilegível → NaN. @param {string} v */
const numeroDoCampo = (v) => (preenchido(v) ? lerDigitado(v) ?? Number.NaN : null);
/** O número para o corpo, em texto com vírgula e sem milhar (o servidor lê pt-BR); vazio → ausente; ilegível vai como está e ele recusa. @param {string} v */
const campoNumero = (v) => {
  if (!preenchido(v)) return undefined;
  const n = lerDigitado(v);
  return n === null ? String(v).trim() : String(n).replace(".", ",");
};

/**
 * D-PROD-219 — Medição de Forragem do pasto: pela régua (leituras em cm → média e
 * situação pelas alturas que valem para o pasto — as próprias da área (D-PROD-223) ou as
 * da cultura; amostra de corte opcional → matéria
 * verde, % de matéria seca e massa seca) ou no olho (só a situação). As contas aqui
 * são só a PRÉVIA: o servidor recalcula e grava. Funciona sem rede (fila offline).
 *
 * @param {{
 *   area: { id: string, empresa_id: string, nome?: string, tamanho_hectares?: number|string|null, altura_entrada_cm?: number|null, altura_saida_cm?: number|null },
 *   cultura?: { codigo?: string, nome?: string, altura_entrada_cm?: number|null, altura_saida_cm?: number|null } | null,
 *   hoje: string,
 *   kgMsPorCm?: number | null,
 *   onCancel: () => void,
 *   onSaved?: (medicao: any) => void,
 * }} props
 * `kgMsPorCm` (MAIKE-UA-FORRAGEM): densidade da régua da cultura, para a prévia da massa em kg MS/ha.
 */
export default function FormularioMedicaoForragem({ area, cultura = null, hoje, kgMsPorCm = null, onCancel, onSaved }) {
  const [form, setForm] = useState({
    data_medicao: hoje, metodo: "REGUA", leituras: [], novaLeitura: "", situacao: "",
    quadro_m2: "", qtd_amostras: "", peso_verde_g: "", peso_seco_g: "", materia_seca_pct: "", observacoes: "",
  });
  const [salvando, setSalvando] = useState(false);
  const muda = (campo) => (valor) => setForm((f) => ({ ...f, [campo]: valor }));
  const regua = form.metodo === "REGUA";

  // D-PROD-223: as alturas que valem para o pasto — as próprias da área ou, vazias, as da cultura.
  const parametros = parametrosDoPasto(area, cultura);
  const entrada = parametros.altura_entrada_cm;
  const saida = parametros.altura_saida_cm;
  const alturasDoPasto = parametros.origem.altura_entrada_cm === "PASTO" || parametros.origem.altura_saida_cm === "PASTO";
  // Leituras já adicionadas (lista) + a que está sendo digitada (ainda não confirmada):
  // as duas contam na média, para nada se perder se o usuário salvar sem tocar em "+".
  const leituras = useMemo(() => {
    const pendente = lerLeituras(form.novaLeitura);
    return { valores: [...form.leituras, ...pendente.valores], invalidas: pendente.invalidas };
  }, [form.leituras, form.novaLeitura]);
  const campoLeitura = useRef(/** @type {HTMLInputElement | null} */ (null));
  /** Passa a leitura digitada para a lista (o teclado numérico do celular não tem espaço). */
  const adicionarLeitura = ({ manterFoco = false } = {}) => {
    const pendente = lerLeituras(form.novaLeitura);
    if (pendente.invalidas.length) {
      notifyWarning(t("common.atencao", "Atenção"), t("livestock.leituraInvalidaDe0A500Cm", "Leitura inválida: {{invalidas}} (de 0 a 500 cm).", { invalidas: pendente.invalidas.slice(0, 3).join(", ") }));
      return;
    }
    if (pendente.valores.length) setForm((f) => ({ ...f, leituras: [...f.leituras, ...pendente.valores], novaLeitura: "" }));
    if (manterFoco) campoLeitura.current?.focus();
  };
  const removerLeitura = (indice) => setForm((f) => ({ ...f, leituras: f.leituras.filter((_, i) => i !== indice) }));
  const media = mediaDasLeituras(leituras.valores);
  const situacaoRegua = situacaoPelaAltura(media, entrada, saida);
  const temAmostra = ["quadro_m2", "peso_verde_g", "peso_seco_g", "materia_seca_pct"].some((c) => String(form[c]).trim());
  const contas = useMemo(
    () => calcularAmostra({
      quadro_m2: numeroDoCampo(form.quadro_m2),
      peso_verde_g: numeroDoCampo(form.peso_verde_g),
      peso_seco_g: numeroDoCampo(form.peso_seco_g),
      materia_seca_pct: numeroDoCampo(form.materia_seca_pct),
    }),
    [form.quadro_m2, form.peso_verde_g, form.peso_seco_g, form.materia_seca_pct],
  );
  const toneladas = toneladasNoPasto(contas.massa_seca_kg_ha, Number(area?.tamanho_hectares));

  const enviar = async (e) => {
    e?.preventDefault?.();
    if (salvando) return;
    if (!form.data_medicao || (hoje && form.data_medicao > hoje)) {
      notifyWarning(t("common.atencao", "Atenção"), t("livestock.aDataDaMedicaoNaoPodeSer", "A data da medição não pode ser depois de hoje."));
      return;
    }
    if (regua) {
      if (leituras.invalidas.length) {
        notifyWarning(t("common.atencao", "Atenção"), t("livestock.leituraInvalidaDe0A500Cm", "Leitura inválida: {{invalidas}} (de 0 a 500 cm).", { invalidas: leituras.invalidas.slice(0, 3).join(", ") }));
        return;
      }
      if (!leituras.valores.length) {
        notifyWarning(t("common.atencao", "Atenção"), t("livestock.informeAsLeiturasDaReguaCmDigite", "Informe as leituras da régua (cm): digite cada uma e toque em +."));
        return;
      }
      if (temAmostra && (!(numeroDoCampo(form.quadro_m2) > 0) || !(numeroDoCampo(form.peso_verde_g) > 0))) {
        notifyWarning(t("common.atencao", "Atenção"), t("livestock.naAmostraDeCorteInformeOTamanho", "Na amostra de corte, informe o tamanho do quadrado e o peso verde."));
        return;
      }
    } else if (!form.situacao) {
      notifyWarning(t("common.atencao", "Atenção"), t("livestock.escolhaASituacaoDoPasto", "Escolha a situação do pasto."));
      return;
    }
    setSalvando(true);
    try {
      const corpo = {
        empresa_id: area.empresa_id,
        area_id: area.id,
        data_medicao: form.data_medicao,
        metodo: form.metodo,
        ...(regua
          ? {
              leituras_cm: leituras.valores,
              ...(temAmostra
                ? {
                    quadro_m2: campoNumero(form.quadro_m2),
                    qtd_amostras: form.qtd_amostras ? Number(form.qtd_amostras) : undefined,
                    peso_verde_g: campoNumero(form.peso_verde_g),
                    peso_seco_g: campoNumero(form.peso_seco_g),
                    materia_seca_pct: campoNumero(form.peso_seco_g) ? undefined : campoNumero(form.materia_seca_pct),
                  }
                : {}),
            }
          : { situacao: form.situacao }),
        observacoes: form.observacoes.trim() || null,
      };
      const medicao = await registrarMedicaoForragem(corpo);
      // Offline, o cache recebe a prévia (o servidor recalcula no replay).
      const previa = regua
        ? { altura_media_cm: media, qtd_leituras: leituras.valores.length, situacao: situacaoRegua, ...(temAmostra ? contas : {}) }
        : {};
      const registro = { ...corpo, ...previa, ...(medicao || {}) };
      await updateMapaCachedData("medicoesForragem", area.empresa_id, (itens) => [registro, ...(itens || []).filter((i) => i.id !== registro.id)]);
      if (typeof navigator === "undefined" || navigator.onLine !== false) {
        refreshMapaCacheEntry("medicoesForragem", area.empresa_id, { force: true }).catch(() => {});
      }
      notifySuccess(t("livestock.medicaoRegistrada", "Medição registrada"), registro._isOffline ? t("livestock.semConexaoAMedicaoVaiAoServidor", "Sem conexão: a medição vai ao servidor quando a rede voltar.") : undefined);
      onSaved?.(registro);
    } catch (erro) {
      notifyError(t("livestock.erroAoRegistrarAMedicao", "Erro ao registrar a medição"), getApiErrorMessage(erro));
    } finally {
      setSalvando(false);
    }
  };

  return (
    <LancLoteForm onSubmit={enviar} data-testid="form-medicao-forragem">
      {/* D-PROD-451: o mesmo desenho dos lançamentos de lote — campos em cartões brancos com título. */}
      <Cartao>
      <Nota testId="medicao-cabecalho">
        <b>{area?.nome || t("livestock.pasto3", "Pasto")}</b>
        {area?.tamanho_hectares ? <> · {fmt(area.tamanho_hectares, 1)} ha</> : null}
        {cultura ? <>{t("livestock.cultura", " · Cultura ")}<b>{[cultura.codigo, cultura.nome].filter(Boolean).join(" · ")}</b></> : <> {t("livestock.semCulturaNoCadastroDaArea", "· sem cultura no cadastro da área")}</>}
        {entrada !== null && saida !== null ? (
          <span data-testid="medicao-alturas">
            {t("livestock.entrada3", " — entrada ")}{fmt(entrada)}{t("livestock.cmSaida", " cm · saída ")}{fmt(saida)}{" cm"}
            {alturasDoPasto ? <> <b>{t("livestock.doPasto2", "(do pasto)")}</b></> : null}
          </span>
        ) : cultura || alturasDoPasto ? <> {t("livestock.semAlturasNoCadastro", "— sem alturas no cadastro")}</> : null}
      </Nota>
      <LancField label={t("livestock.dataDaMedicao", "Data da Medição")} required>
        <B1DatePicker value={form.data_medicao} max={hoje || undefined} onChange={muda("data_medicao")} className={LL_CTL} required />
      </LancField>
      <LancLoteSegmento
        rotulo={t("livestock.comoFoiAvaliado", "Como foi avaliado")} required name="metodo"
        opcoes={[{ value: "REGUA", label: t("livestock.regua", "Régua") }, { value: "OLHO", label: t("livestock.noOlho", "No olho") }]}
        valor={form.metodo} onChange={muda("metodo")}
      />
      </Cartao>

      {regua ? (
        <>
          <Cartao titulo={t("livestock.alturaDoCapimCm", "Altura do capim (cm)")}>
          <Nota>{t("livestock.leiturasDaReguaUmaDeCadaVez", "Leituras da régua, uma de cada vez.")}</Nota>
          <div className="flex items-stretch gap-2">
            <LancField label={t("livestock.leituraCm", "Leitura (cm){{valor}}", { valor: form.leituras.length ? ` · ${form.leituras.length + 1}ª` : "" })} required className="flex-1">
              <Input
                ref={campoLeitura}
                value={form.novaLeitura} inputMode="decimal" enterKeyHint="next" placeholder={t("livestock.ex245", "Ex.: 24,5")}
                onChange={(e) => muda("novaLeitura")(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); adicionarLeitura({ manterFoco: true }); } }}
                onBlur={() => adicionarLeitura()}
                className={LL_CTL} data-testid="medicao-leituras"
              />
            </LancField>
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => adicionarLeitura({ manterFoco: true })}
              className="ds-botao ds-botao--icone ds-botao--principal shrink-0 self-center w-14 rounded-xl bg-[var(--ds-acento)] text-[var(--ds-acento-sobre)] text-2xl font-semibold leading-none active:opacity-80"
              aria-label={t("livestock.adicionarLeitura", "Adicionar leitura")} data-testid="medicao-adicionar-leitura"
            >+</button>
          </div>
          {form.leituras.length ? (
            <div className="flex flex-wrap gap-1.5" data-testid="medicao-lista-leituras">
              {form.leituras.map((v, i) => (
                <span key={`${i}-${v}`} className="inline-flex items-center gap-1 rounded-full border border-[var(--ds-borda)] bg-[var(--ds-superficie-2)] pl-2.5 pr-1 py-1 text-xs font-medium text-[var(--ds-texto)]">
                  {fmt(v)}
                  <button type="button" onClick={() => removerLeitura(i)} className="relative w-5 h-5 rounded-full text-[var(--ds-texto-2)] before:absolute before:-inset-3 before:content-['']" aria-label={t("livestock.removerALeituraCm", "Remover a leitura {{v}} cm", { v: fmt(v) })}>×</button>
                </span>
              ))}
            </div>
          ) : null}
          {media !== null ? (
            <LancLoteAviso tom={situacaoRegua ? TOM_SITUACAO[situacaoRegua] : "neutro"} data-testid="medicao-media">
              {situacaoRegua ? `${BOLINHA_SITUACAO[situacaoRegua]} ` : null}
              <b>{tn("livestock.mediaCm", "Média {{media}} cm", { media: fmt(media) })}</b> ({leituras.valores.length} {leituras.valores.length === 1 ? t("livestock.leitura2", "leitura") : t("livestock.leituras2", "leituras")})
              {situacaoRegua ? <> — <b>{ROTULO_SITUACAO[situacaoRegua]}</b>{situacaoRegua === "DESCANSO" && entrada !== null ? t("livestock.ficaProntoAPartirDeCm", ". Fica pronto a partir de {{entrada}} cm.", { entrada: fmt(entrada) }) : "."}</> : t("livestock.semAsAlturasDoPastoOuDa", ". Sem as alturas do pasto ou da cultura, só a média.")}
              {leituras.invalidas.length ? <> {tn("livestock.ignoradaS", "Ignorada(s): {{invalidas}}.", { invalidas: leituras.invalidas.join(", ") })}</> : null}
              {kgMsPorCm ? (
                <span className="block" data-testid="medicao-massa-regua">
                  ≈ <b>{tn("livestock.kgMsHa", "{{media}} kg MS/ha", { media: fmtInt(media * kgMsPorCm) })}</b> {tn("livestock.pelaReguaKgMsHaPorCm", "pela régua ({{kgMsPorCm}} kg MS/ha por cm).", { kgMsPorCm: fmt(kgMsPorCm) })}
                </span>
              ) : null}
            </LancLoteAviso>
          ) : null}
          </Cartao>

          <Cartao titulo={t("livestock.amostraDeCorteOpcional", "Amostra de corte (opcional)")}>
          <Nota>{t("livestock.paraAMateriaVerdeEAMateria", "Para a matéria verde e a matéria seca.")}</Nota>
          <LancLoteGrade>
            <LancField label={t("livestock.tamanhoDoQuadradoM", "Tamanho do quadrado (m²)")}><Input value={form.quadro_m2} inputMode="decimal" onChange={(e) => muda("quadro_m2")(e.target.value)} className={LL_CTL} data-testid="medicao-quadro" /></LancField>
            <LancField label={t("livestock.quantasAmostras", "Quantas amostras")}><Input value={form.qtd_amostras} inputMode="numeric" onChange={(e) => muda("qtd_amostras")(e.target.value.replace(/\D/g, ""))} className={LL_CTL} /></LancField>
            <LancField label={t("livestock.pesoVerdeMedioDaAmostraG", "Peso verde médio da amostra (g)")}><Input value={form.peso_verde_g} inputMode="decimal" onChange={(e) => muda("peso_verde_g")(e.target.value)} className={LL_CTL} data-testid="medicao-peso-verde" /></LancField>
            <LancField label={t("livestock.pesoSecoMedioDaAmostraG", "Peso seco médio da amostra (g)")}><Input value={form.peso_seco_g} inputMode="decimal" onChange={(e) => muda("peso_seco_g")(e.target.value)} className={LL_CTL} data-testid="medicao-peso-seco" /></LancField>
            {!String(form.peso_seco_g).trim() ? (
              <LancField label={t("livestock.materiaSecaSeVeioDoLaboratorio", "Matéria seca (%) · se veio do laboratório")}><Input value={form.materia_seca_pct} inputMode="decimal" onChange={(e) => muda("materia_seca_pct")(e.target.value)} className={LL_CTL} data-testid="medicao-ms-pct" /></LancField>
            ) : null}
          </LancLoteGrade>
          {contas.massa_verde_kg_ha !== null ? (
            <div className="mk-ll__aviso mk-ll__aviso--verde" style={{ display: "grid", gap: 6 }} data-testid="medicao-amostra">
              <div style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0,1fr))", gap: 8 }}>
                {[
                  [t("livestock.materiaVerdeBruta", "Matéria verde (bruta)"), fmtInt(contas.massa_verde_kg_ha), "kg/ha"],
                  [t("livestock.materiaSeca", "Matéria seca"), fmt(contas.materia_seca_pct), "%"],
                  [t("livestock.massaSeca", "Massa seca"), fmtInt(contas.massa_seca_kg_ha), "kg MS/ha"],
                ].map(([r, v, u]) => (
                  <div key={r}>
                    <div style={{ fontSize: 11, color: "var(--ds-texto-2)" }}>{r}</div>
                    <div style={{ fontSize: 18, fontWeight: 700, color: "var(--ds-texto)" }}>{v} <span style={{ fontSize: 11, fontWeight: 500 }}>{u}</span></div>
                  </div>
                ))}
              </div>
              {toneladas !== null ? <div style={{ fontSize: 12 }}>{tn("livestock.noPastoInteiroHa", "No pasto inteiro ({{tamanho_hectares}} ha):", { tamanho_hectares: fmt(area.tamanho_hectares, 1) })} <b>{tn("livestock.tDeMateriaSeca", "{{toneladas}} t de matéria seca", { toneladas: fmt(toneladas) })}</b>.</div> : null}
              {contas.materia_seca_pct === null ? <div style={{ fontSize: 12 }}>{t("livestock.semOPesoSecoOuADo", "Sem o peso seco (ou a % do laboratório), só a matéria verde.")}</div> : null}
            </div>
          ) : null}
          </Cartao>
        </>
      ) : (
        <Cartao>
          <LancLoteSegmento
            rotulo={t("livestock.situacaoDoPasto", "Situação do pasto")} required name="situacao"
            opcoes={SITUACOES.map((s) => ({ value: s, label: s === "DESCANSO" ? t("livestock.descanso", "Descanso") : ROTULO_SITUACAO[s] }))}
            valor={form.situacao} onChange={muda("situacao")}
          />
          {form.situacao ? (
            <LancLoteAviso tom={TOM_SITUACAO[form.situacao]} data-testid="medicao-olho">
              {BOLINHA_SITUACAO[form.situacao]} <b>{ROTULO_SITUACAO[form.situacao]}</b> {t("livestock.avaliadoNoOlhoSemNumero", "— avaliado no olho, sem número.")}
            </LancLoteAviso>
          ) : null}
        </Cartao>
      )}

      <Cartao>
      <LancField label={t("livestock.observacao", "Observação")}>
        <textarea
          value={form.observacoes} maxLength={2000} rows={2}
          onChange={(e) => muda("observacoes")(e.target.value)}
          className="w-full resize-y bg-transparent px-2 py-1 text-xs outline-none"
        />
      </LancField>
      </Cartao>
      <LancLoteRodape onCancelar={onCancel} cancelarDesabilitado={salvando} textoAcao={t("livestock.salvarMedicao", "Salvar Medição")} textoEnviando={t("livestock.salvando", "Salvando...")} enviando={salvando} />
    </LancLoteForm>
  );
}
