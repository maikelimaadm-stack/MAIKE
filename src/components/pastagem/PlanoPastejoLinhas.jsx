import React from "react";
import { formatarDia } from "@/lib/diaCivil";
import { ROTULO_SITUACAO_CAPIM } from "@/domain/pastagem/situacaoDoCapim";
import { DIAS_MEDICAO_PLANO, DIAS_PASTEJO_MAXIMO } from "@/domain/pastagem/planejamentoPastejo";
import { EFICIENCIA_PASTEJO, TEXTO_SEM_CAPACIDADE, textoDaEstimativa } from "@/domain/pastagem/capacidadeDoPasto";
import { Linha } from "@/components/mapa/detalhes-lote/blocos";
import { numeroNaTela } from "@/lib/regional/formato";

const fmtInt = (/** @type {number} */ v) => numeroNaTela(Number(v), { maximumFractionDigits: 0 });
const fmtDec = (/** @type {number} */ v, casas = 1) =>
  numeroNaTela(Number(v), { minimumFractionDigits: casas, maximumFractionDigits: casas });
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
    const amostras = `${n} ${n === 1 ? "amostra" : "amostras"} de corte da fazenda`;
    // D-PROD-470 / D-PROD-490: a calibração é da época (capim seco ou capim verde, pela situação marcada); sem amostra
    // da época, a da outra, com o aviso.
    if (densidade.fora_da_epoca) {
      const outra = densidade.epoca === "SECA" ? "com o capim verde" : "com o capim seco";
      const desta = densidade.epoca === "SECA" ? "com o capim seco" : "com o capim verde";
      return `ajustada com ${amostras} ${outra}: corte 1 amostra ${desta}`;
    }
    if (densidade.epoca) return `ajustada com ${amostras} ${densidade.epoca === "SECA" ? "com o capim seco" : "com o capim verde"}`;
    return `ajustada com ${amostras}`;
  }
  return densidade.origem === "CULTURA" ? "da cultura" : "sugestão pela espécie";
};

/**
 * D-PROD-458 / D-PROD-490: de onde vem o crescimento: medido na fazenda (com o do cadastro da cultura) ou o do cadastro.
 * @param {any} crescimento
 */
export const textoOrigemCrescimento = (crescimento) => {
  if (!crescimento) return "";
  // D-PROD-470: o do pasto: o número do cadastro para a situação × o rendimento medido nele.
  if (crescimento.origem === "PASTO") {
    return `deste pasto: rende ${fmtInt(crescimento.rendimento * 100)}% dos ${fmtInt(crescimento.partida)} do cadastro da cultura`;
  }
  if (crescimento.origem === "MEDIDO") {
    const d = crescimento.dias_medidos;
    const medido = `medido na fazenda: ${fmtInt(crescimento.da_fazenda)} kg em ${d} ${d === 1 ? "dia" : "dias"} de medições`;
    return crescimento.partida === null || crescimento.partida === undefined ? medido : `${medido}, junto com o ${fmtInt(crescimento.partida)} do cadastro da cultura`;
  }
  return "do cadastro da cultura (ainda sem medições seguidas para ajustar)";
};

/** D-PROD-490: "capim verde" / "capim mais ou menos" / "capim seco"; "" sem situação. @param {unknown} situacao */
const textoDoCapim = (situacao) => {
  const rotulo = ROTULO_SITUACAO_CAPIM[/** @type {"AGUAS"|"TRANSICAO"|"SECA"} */ (situacao)];
  return rotulo ? `capim ${rotulo.toLowerCase()}` : "";
};

/**
 * D-PROD-465: a capacidade do pasto, em uma frase: de onde vem (medida nele, cadastrada ou, D-PROD-475, estimada pelo
 * capim), o total e quanto está ocupado.
 * @param {any} plano
 */
export const textoCapacidade = (plano) => {
  const cap = plano?.capacidade;
  if (!cap) return "";
  const partes = [];
  const conta = `${fmtDec(cap.crescimentoKgHaDia)} kg MS/ha/dia × ${Math.round(EFICIENCIA_PASTEJO * 100)}% de aproveitamento ÷ 10 kg por UA`;
  const capim = textoDoCapim(cap.situacao);
  if (cap.origem === "MEDIDO") {
    const n = cap.pares;
    const pares = `${n} ${n === 1 ? "par" : "pares"} de medições em ${diasTexto(cap.dias)}`;
    // D-PROD-470 / D-PROD-490: o rendimento do pasto (medido × esperado nos mesmos dias) e o crescimento de hoje. Sem
    // situação marcada ou sem o número no cadastro, o que o pasto cresceu.
    partes.push(
      cap.rendimento !== null && cap.rendimento !== undefined
        ? `medida: rende ${fmtInt(cap.rendimento * 100)}% do esperado para o capim (cresceu ${fmtDec(cap.medidoKgHaDia ?? 0)} kg/dia onde o esperado era ${fmtDec(cap.esperadoKgHaDia ?? 0)}, ${pares})`
        : `medida: o capim cresceu ${fmtDec(cap.medidoKgHaDia ?? 0)} kg/dia neste pasto (${pares})`,
      capim ? `com o ${capim}: ${conta}` : conta,
    );
  } else if (cap.origem === "ESTIMADA") {
    // D-PROD-475 / D-PROD-490: sem o crescimento medido no pasto, o número do cadastro da cultura para a situação.
    partes.push(`${textoDaEstimativa(cap.estimativa)}, ainda sem o crescimento medido neste pasto`, conta);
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

/** D-PROD-490: a capacidade em cada situação do capim. */
const ROTULO_CAPACIDADE_SITUACAO = Object.freeze({ AGUAS: "Com o capim verde", TRANSICAO: "Com o capim mais ou menos", SECA: "Com o capim seco" });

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
 * sobra alvo, crescimento do capim, lotação, dias de pastejo e saída prevista (ou a forragem disponível do pasto vazio).
 * D-PROD-490: o crescimento é o da situação do capim marcada (verde, mais ou menos, seco), não o do mês.
 * @param {{ plano: ReturnType<typeof import('@/domain/pastagem/planejamentoPastejo').planoDoPasto> | null, hoje: string }} props
 */
export default function PlanoPastejoLinhas({ plano, hoje }) {
  if (!plano) return null;
  const capimHoje = textoDoCapim(plano.situacao);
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
          rotulo={capimHoje ? `Crescimento esperado (${capimHoje})` : "Crescimento esperado"}
          sub={textoOrigemCrescimento(plano.crescimento)}
          valor={`${fmtInt(plano.crescimento.kg_ms_ha_dia)} kg MS/ha/dia`}
        />
      ) : null}
      {plano.capacidade ? (
        <Linha
          data-testid="plano-capacidade"
          rotulo={plano.capacidade.origem === "ESTIMADA" ? "Capacidade estimada" : "Capacidade do pasto"}
          sub={textoCapacidade(plano)}
          valor={valorCapacidade(plano.capacidade)}
        />
      ) : plano.pasto ? (
        <Linha data-testid="plano-capacidade" rotulo="Capacidade do pasto" sub={plano.faltaCapacidade?.texto || TEXTO_SEM_CAPACIDADE} valor="—" />
      ) : null}
      {/* D-PROD-475: com a estimada, o que medir para ajustar ao pasto (a próxima entrada do gado). */}
      {plano.capacidade?.origem === "ESTIMADA" && plano.faltaCapacidade?.texto ? (
        <Linha data-testid="plano-ajustar" rotulo="Ajustar ao seu pasto" sub={plano.faltaCapacidade.texto} />
      ) : null}
      {/* D-PROD-490: quantos UA cabem em cada situação do capim (o número do cadastro × o rendimento do pasto). */}
      {(plano.capacidade?.situacoes ?? []).map((/** @type {any} */ e) => (
        <Linha
          key={e.situacao}
          data-testid={`plano-situacao-${e.situacao}`}
          rotulo={ROTULO_CAPACIDADE_SITUACAO[/** @type {"AGUAS"|"TRANSICAO"|"SECA"} */ (e.situacao)]}
          sub={`${fmtDec(e.uaHa, 2)} UA/ha${e.situacao === plano.capacidade?.situacao ? " · a de hoje" : ""}`}
          valor={`${fmtDec(e.ua)} UA`}
        />
      ))}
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
              : `saída prevista ${textoSaidaPrevista(plano)}${capimHoje ? ` · conta o crescimento do ${capimHoje}` : ""}`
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
