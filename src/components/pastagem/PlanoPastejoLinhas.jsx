import React from "react";
import { formatarDia } from "@/lib/diaCivil";
import { ROTULO_MES } from "@/domain/pastagem/massaDeForragem";
import { DIAS_MEDICAO_PLANO, DIAS_PASTEJO_MAXIMO } from "@/domain/pastagem/planejamentoPastejo";
import { EFICIENCIA_PASTEJO, TEXTO_SEM_CAPACIDADE } from "@/domain/pastagem/capacidadeDoPasto";
import { Linha } from "@/components/mapa/detalhes-lote/blocos";

const fmtInt = (/** @type {number} */ v) => Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 0 });
const fmtDec = (/** @type {number} */ v, casas = 1) =>
  Number(v).toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas });
const diasTexto = (/** @type {number} */ n) => `${n} ${n === 1 ? "dia" : "dias"}`;
const ORIGEM_PARAMETRO = Object.freeze({ PASTO: "do pasto", CULTURA: "da cultura" });

/** O que falta para calcular os dias de pastejo, em uma frase. */
export const ROTULO_PENDENCIA_PLANO = Object.freeze({
  SEM_AREA: "Informe a área do pasto (ha) para calcular os dias de pastejo.",
  SEM_MEDICAO: `Meça o pasto pela régua (medição de até ${DIAS_MEDICAO_PLANO} dias) para calcular os dias de pastejo.`,
  SEM_SAIDA: "Informe a altura de saída do pasto ou da cultura para calcular a sobra alvo.",
  SEM_GADO: "Pasto sem gado agora.",
  SEM_UA: "Os lotes do pasto não têm peso: sem como calcular a UA (1 UA = 450 kg).",
});

/** De onde vem a densidade da régua. @param {any} densidade */
export const textoOrigemDensidade = (densidade) => {
  if (!densidade) return "";
  if (densidade.origem === "CALIBRADA") {
    const n = densidade.amostras;
    return `ajustada com ${n} ${n === 1 ? "amostra" : "amostras"} de corte da fazenda`;
  }
  return densidade.origem === "CULTURA" ? "da cultura" : "sugestão pela espécie";
};

/**
 * D-PROD-458: de onde vem o crescimento do mês: medido na fazenda (com o de partida), da cultura ou a sugestão.
 * @param {any} crescimento
 */
export const textoOrigemCrescimento = (crescimento) => {
  if (!crescimento) return "";
  if (crescimento.origem === "MEDIDO") {
    const d = crescimento.dias_medidos;
    const partida = crescimento.origem_partida === "CULTURA" ? "da cultura" : "da sugestão";
    return `medido na fazenda: ${fmtInt(crescimento.da_fazenda)} kg em ${d} ${d === 1 ? "dia" : "dias"} de medições, junto com o ${fmtInt(crescimento.partida)} ${partida}`;
  }
  return crescimento.origem === "CULTURA" ? "da cultura (ainda sem medições seguidas para ajustar)" : "sugestão pela espécie (ainda sem medições seguidas para ajustar)";
};

/**
 * D-PROD-462: a capacidade do pasto, em uma frase: de onde vem (medida nele ou cadastrada), o total e quanto está
 * ocupado.
 * @param {any} plano
 */
export const textoCapacidade = (plano) => {
  const cap = plano?.capacidade;
  if (!cap) return "";
  const partes = [];
  if (cap.origem === "MEDIDO") {
    const n = cap.pares;
    partes.push(
      `medida: o capim cresceu ${fmtDec(cap.crescimentoKgHaDia)} kg MS/ha/dia neste pasto (${n} ${n === 1 ? "par" : "pares"} de medições) × ${Math.round(EFICIENCIA_PASTEJO * 100)}% de aproveitamento ÷ 10 kg por UA`,
    );
  } else {
    partes.push("cadastrada no pasto (ainda sem crescimento medido nele)");
  }
  partes.push(`${fmtDec(cap.ua)} UA no pasto`);
  if (plano.pctCapacidade !== null && plano.pctCapacidade !== undefined) partes.push(`${fmtInt(plano.pctCapacidade)}% ocupada`);
  if (cap.origem === "MEDIDO" && cap.digitada !== null) partes.push(`cadastrada: ${fmtDec(cap.digitada)} UA`);
  return partes.join(" · ");
};

/** "1,25 UA/ha" (ou "40,0 UA" sem hectares). @param {any} cap */
const valorCapacidade = (cap) => (cap.uaHa !== null && cap.uaHa !== undefined ? `${fmtDec(cap.uaHa, 2)} UA/ha` : `${fmtDec(cap.ua)} UA`);

/** "12 dias" / "300+ dias"; null sem cálculo. @param {any} plano */
export const textoDiasPastejo = (plano) => {
  if (!plano?.dias) return null;
  return plano.dias.limitado ? `${DIAS_PASTEJO_MAXIMO}+ dias` : diasTexto(plano.dias.dias);
};

/** Saída prevista (dd/mm/aaaa), ou null. @param {any} plano */
export const textoSaidaPrevista = (plano) => {
  if (!plano?.dias || plano.dias.limitado || !plano.saidaPrevista) return null;
  return formatarDia(plano.saidaPrevista);
};

/**
 * MAIKE-UA-FORRAGEM — linhas do plano de pastejo no painel de Forragem do pasto: massa de hoje, régua → massa,
 * sobra alvo, crescimento do mês, lotação, dias de pastejo e saída prevista (ou a forragem disponível do pasto vazio).
 * @param {{ plano: ReturnType<typeof import('@/domain/pastagem/planejamentoPastejo').planoDoPasto> | null, hoje: string }} props
 */
export default function PlanoPastejoLinhas({ plano, hoje }) {
  if (!plano) return null;
  const mesAtual = Number(String(hoje ?? "").slice(5, 7));
  const rotuloMes = mesAtual >= 1 && mesAtual <= 12 ? ROTULO_MES[mesAtual - 1] : "";
  const pendenciaTexto = plano.pendencia && plano.pendencia !== "SEM_GADO" ? ROTULO_PENDENCIA_PLANO[plano.pendencia] : null;

  return (
    <div className="mk-dp-forragem__plano" data-testid="plano-pastejo">
      {plano.massaHoje !== null && plano.massaMedida ? (
        <Linha
          data-testid="plano-massa-hoje"
          rotulo="Massa de forragem hoje"
          sub={
            plano.diaMedicao === hoje
              ? `medida hoje (${plano.massaMedida.origem === "AMOSTRA" ? "amostra de corte" : "régua"})`
              : `medida em ${formatarDia(plano.diaMedicao)} (${plano.massaMedida.origem === "AMOSTRA" ? "amostra de corte" : "régua"}) e projetada até hoje${plano.gadoDiaADia ? " com o gado de cada dia" : ""}`
          }
          valor={`${fmtInt(plano.massaHoje)} kg MS/ha`}
        />
      ) : null}
      <Linha
        data-testid="plano-densidade"
        rotulo="Régua → massa"
        sub={textoOrigemDensidade(plano.densidade)}
        valor={`${fmtDec(plano.densidade.kg_ms_por_cm)} kg MS/ha por cm`}
      />
      {plano.sobra ? (
        <Linha
          data-testid="plano-sobra"
          rotulo="Sobra alvo"
          sub={`saída ${fmtDec(plano.sobra.altura_cm)} cm (${ORIGEM_PARAMETRO[/** @type {"PASTO"|"CULTURA"} */ (plano.sobra.origem)] ?? ""})`}
          valor={`${fmtInt(plano.sobra.kg_ms_ha)} kg MS/ha`}
        />
      ) : null}
      {plano.crescimento ? (
        <Linha
          data-testid="plano-crescimento"
          rotulo={`Crescimento esperado em ${rotuloMes}`}
          sub={textoOrigemCrescimento(plano.crescimento)}
          valor={`${fmtInt(plano.crescimento.kg_ms_ha_dia)} kg MS/ha/dia`}
        />
      ) : null}
      {plano.capacidade ? (
        <Linha data-testid="plano-capacidade" rotulo="Capacidade do pasto" sub={textoCapacidade(plano)} valor={valorCapacidade(plano.capacidade)} />
      ) : plano.pasto ? (
        <Linha data-testid="plano-capacidade" rotulo="Capacidade do pasto" sub={TEXTO_SEM_CAPACIDADE} valor="—" />
      ) : null}
      {plano.ua !== null && plano.uaHa !== null ? (
        <Linha
          data-testid="plano-lotacao"
          rotulo="Lotação"
          sub={`${fmtDec(plano.ua)} UA · comem ${fmtInt(plano.consumoKgHaDia ?? 0)} kg MS/ha/dia`}
          valor={`${fmtDec(plano.uaHa, 2)} UA/ha`}
        />
      ) : null}
      {plano.dias ? (
        <Linha
          data-testid="plano-dias"
          rotulo="Dias de pastejo (restam)"
          sub={
            plano.dias.limitado
              ? "o pasto cresce mais do que o gado come"
              : `saída prevista ${textoSaidaPrevista(plano)}`
          }
          valor={textoDiasPastejo(plano)}
        />
      ) : null}
      {plano.pendencia === "SEM_GADO" && plano.disponivelKg !== null ? (
        <Linha
          data-testid="plano-disponivel"
          rotulo="Forragem disponível"
          sub={`${fmtInt(plano.disponivelKgHa ?? 0)} kg MS/ha acima da sobra · ${fmtInt(plano.diariasUa ?? 0)} diárias de UA`}
          valor={`${fmtInt(plano.disponivelKg)} kg MS`}
        />
      ) : null}
      {pendenciaTexto ? <Linha data-testid="plano-pendencia" rotulo="Dias de pastejo (restam)" sub={pendenciaTexto} /> : null}
    </div>
  );
}
