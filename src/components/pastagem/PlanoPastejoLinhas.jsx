import React from "react";
import { formatarDia } from "@/lib/diaCivil";
import { ROTULO_SITUACAO_CAPIM } from "@/domain/pastagem/situacaoDoCapim";
import { DIAS_MEDICAO_PLANO, DIAS_PASTEJO_MAXIMO } from "@/domain/pastagem/planejamentoPastejo";
import { EFICIENCIA_PASTEJO, textoDaEstimativa, textoSemCapacidade } from "@/domain/pastagem/capacidadeDoPasto";
import { Linha } from "@/components/mapa/detalhes-lote/blocos";
import { numeroNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

const fmtInt = (/** @type {number} */ v) => numeroNaTela(Number(v), { maximumFractionDigits: 0 });
const fmtDec = (/** @type {number} */ v, casas = 1) =>
  numeroNaTela(Number(v), { minimumFractionDigits: casas, maximumFractionDigits: casas });
const diasTexto = (/** @type {number} */ n) => t("livestock.dias2", { one: "{{count}} dia", other: "{{count}} dias" }, { count: n });
const ORIGEM_PARAMETRO = Object.freeze({ get PASTO() { return t("livestock.doPasto3", "do pasto"); }, get CULTURA() { return t("livestock.daCultura", "da cultura"); } });

/** O que falta para calcular os dias de pastejo, em uma frase. */
export const ROTULO_PENDENCIA_PLANO = Object.freeze({
  get SEM_AREA() { return t("livestock.informeAAreaDoPastoHaPara", "Informe a área do pasto (ha) para calcular os dias de pastejo."); },
  get SEM_MEDICAO() { return t("livestock.mecaOPastoPelaReguaMedicaoDe", "Meça o pasto pela régua (medição de até {{dias}} dias) para calcular os dias de pastejo.", { dias: DIAS_MEDICAO_PLANO }); },
  get SEM_SAIDA() { return t("livestock.informeAAlturaDeSaidaDoPasto", "Informe a altura de saída do pasto ou da cultura para calcular a sobra alvo."); },
  get SEM_GADO() { return t("livestock.pastoSemGadoAgora", "Pasto sem gado agora."); },
  get SEM_UA() { return t("livestock.osLotesDoPastoNaoTemPeso", "Os lotes do pasto não têm peso: sem como calcular a UA (1 UA = 450 kg)."); },
});

/** De onde vem a densidade da régua. @param {any} densidade */
export const textoOrigemDensidade = (densidade) => {
  if (!densidade) return "";
  if (densidade.origem === "CALIBRADA") {
    const n = densidade.amostras;
    const amostras = t("livestock.amostrasDeCorteDaFazenda", { one: "{{count}} amostra de corte da fazenda", other: "{{count}} amostras de corte da fazenda" }, { count: n });
    // D-PROD-470 / D-PROD-490: a calibração é da época (capim seco ou capim verde, pela situação marcada); sem amostra
    // da época, a da outra, com o aviso.
    if (densidade.fora_da_epoca) {
      return densidade.epoca === "SECA"
        ? t("livestock.ajustadaComComOCapimVerdeCorte", "ajustada com {{amostras}} com o capim verde: corte 1 amostra com o capim seco", { amostras })
        : t("livestock.ajustadaComComOCapimSecoCorte", "ajustada com {{amostras}} com o capim seco: corte 1 amostra com o capim verde", { amostras });
    }
    if (densidade.epoca) return densidade.epoca === "SECA" ? t("livestock.ajustadaComComOCapimSeco", "ajustada com {{amostras}} com o capim seco", { amostras }) : t("livestock.ajustadaComComOCapimVerde", "ajustada com {{amostras}} com o capim verde", { amostras });
    return t("livestock.ajustadaCom", "ajustada com {{amostras}}", { amostras });
  }
  return densidade.origem === "CULTURA" ? t("livestock.daCultura", "da cultura") : t("livestock.sugestaoPelaEspecie", "sugestão pela espécie");
};

/**
 * D-PROD-458 / D-PROD-490: de onde vem o crescimento: medido na fazenda (com o do cadastro da cultura) ou o do cadastro.
 * @param {any} crescimento
 */
export const textoOrigemCrescimento = (crescimento) => {
  if (!crescimento) return "";
  // D-PROD-470: o do pasto: o número do cadastro para a situação × o rendimento medido nele.
  if (crescimento.origem === "PASTO") {
    return t("livestock.destePastoRendeDosDoCadastroDa", "deste pasto: rende {{rendimento}}% dos {{partida}} do cadastro da cultura", { rendimento: fmtInt(crescimento.rendimento * 100), partida: fmtInt(crescimento.partida) });
  }
  if (crescimento.origem === "MEDIDO") {
    const d = crescimento.dias_medidos;
    const medido = t("livestock.medidoNaFazendaKgEmDiasDe", { one: "medido na fazenda: {{kg}} kg em {{count}} dia de medições", other: "medido na fazenda: {{kg}} kg em {{count}} dias de medições" }, { count: d, kg: fmtInt(crescimento.da_fazenda) });
    return crescimento.partida === null || crescimento.partida === undefined ? medido : t("livestock.juntoComODoCadastroDaCultura", "{{medido}}, junto com o {{partida}} do cadastro da cultura", { medido, partida: fmtInt(crescimento.partida) });
  }
  return t("livestock.doCadastroDaCulturaAindaSemMedicoes", "do cadastro da cultura (ainda sem medições seguidas para ajustar)");
};

/** D-PROD-490: "capim verde" / "capim mais ou menos" / "capim seco"; "" sem situação. @param {unknown} situacao */
const textoDoCapim = (situacao) => {
  const rotulo = ROTULO_SITUACAO_CAPIM[/** @type {"AGUAS"|"TRANSICAO"|"SECA"} */ (situacao)];
  return rotulo ? t("livestock.capim", "capim {{situacao}}", { situacao: rotulo.toLowerCase() }) : "";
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
  const conta = t("livestock.kgMsHaDiaDeAproveitamento10", "{{crescimentoKgHaDia}} kg MS/ha/dia × {{EFICIENCIA_PASTEJO}}% de aproveitamento ÷ 10 kg por UA", { crescimentoKgHaDia: fmtDec(cap.crescimentoKgHaDia), EFICIENCIA_PASTEJO: Math.round(EFICIENCIA_PASTEJO * 100) });
  const capim = textoDoCapim(cap.situacao);
  if (cap.origem === "MEDIDO") {
    const n = cap.pares;
    const pares = t("livestock.paresDeMedicoesEm", { one: "{{count}} par de medições em {{dias}}", other: "{{count}} pares de medições em {{dias}}" }, { count: n, dias: diasTexto(cap.dias) });
    // D-PROD-470 / D-PROD-490: o rendimento do pasto (medido × esperado nos mesmos dias) e o crescimento de hoje. Sem
    // situação marcada ou sem o número no cadastro, o que o pasto cresceu.
    partes.push(
      cap.rendimento !== null && cap.rendimento !== undefined
        ? t("livestock.medidaRendeDoEsperadoParaOCapim", "medida: rende {{rendimento}}% do esperado para o capim (cresceu {{medido}} kg/dia onde o esperado era {{esperado}}, {{pares}})", { rendimento: fmtInt(cap.rendimento * 100), medido: fmtDec(cap.medidoKgHaDia ?? 0), esperado: fmtDec(cap.esperadoKgHaDia ?? 0), pares })
        : t("livestock.medidaOCapimCresceuKgDiaNeste", "medida: o capim cresceu {{medido}} kg/dia neste pasto ({{pares}})", { medido: fmtDec(cap.medidoKgHaDia ?? 0), pares }),
      capim ? t("livestock.comO", "com o {{capim}}: {{conta}}", { capim, conta }) : conta,
    );
  } else if (cap.origem === "ESTIMADA") {
    // D-PROD-475 / D-PROD-490: sem o crescimento medido no pasto, o número do cadastro da cultura para a situação.
    partes.push(t("livestock.aindaSemOCrescimentoMedidoNestePasto", "{{estimativa}}, ainda sem o crescimento medido neste pasto", { estimativa: textoDaEstimativa(cap.estimativa) }), conta);
  } else {
    partes.push(t("livestock.cadastradaNoPastoAindaSemCrescimentoMedido", "cadastrada no pasto (ainda sem crescimento medido nele)"));
  }
  partes.push(t("livestock.uaNoPasto", "{{ua}} UA no pasto", { ua: fmtDec(cap.ua) }));
  if (plano.pctCapacidade !== null && plano.pctCapacidade !== undefined) partes.push(t("livestock.ocupada", "{{pct}}% ocupada", { pct: fmtInt(plano.pctCapacidade) }));
  if (cap.origem === "MEDIDO" && cap.digitada !== null) partes.push(t("livestock.cadastradaUa", "cadastrada: {{ua}} UA", { ua: fmtDec(cap.digitada) }));
  return partes.join(" · ");
};

/** "1,25 UA/ha" (ou "40,0 UA" sem hectares). @param {any} cap */
const valorCapacidade = (cap) => (cap.uaHa !== null && cap.uaHa !== undefined ? `${fmtDec(cap.uaHa, 2)} UA/ha` : `${fmtDec(cap.ua)} UA`);

/** D-PROD-490: a capacidade em cada situação do capim. */
const ROTULO_CAPACIDADE_SITUACAO = Object.freeze({ get AGUAS() { return t("livestock.comOCapimVerde", "Com o capim verde"); }, get TRANSICAO() { return t("livestock.comOCapimMaisOuMenos", "Com o capim mais ou menos"); }, get SECA() { return t("livestock.comOCapimSeco", "Com o capim seco"); } });

/** "12 dias" / "300+ dias"; null sem cálculo. @param {any} plano */
export const textoDiasPastejo = (plano) => {
  if (!plano?.dias) return null;
  return plano.dias.limitado ? t("livestock.dias", "{{DIAS_PASTEJO_MAXIMO}}+ dias", { DIAS_PASTEJO_MAXIMO }) : diasTexto(plano.dias.dias);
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
          rotulo={t("livestock.massaDeForragemHoje", "Massa de forragem hoje")}
          sub={
            plano.diaMedicao === hoje
              ? (plano.massaMedida.origem === "AMOSTRA" ? t("livestock.medidaHojeAmostraDeCorte", "medida hoje (amostra de corte)") : t("livestock.medidaHojeRegua", "medida hoje (régua)"))
              : t("livestock.medidaEmEProjetadaAteHoje", "medida em {{diaMedicao}} ({{valor}}) e projetada até hoje{{valor2}}", { diaMedicao: formatarDia(plano.diaMedicao), valor: plano.massaMedida.origem === "AMOSTRA" ? t("livestock.amostraDeCorte", "amostra de corte") : t("livestock.regua2", "régua"), valor2: plano.gadoDiaADia ? t("livestock.comOGadoDeCadaDia", " com o gado de cada dia") : "" })
          }
          valor={`${fmtInt(plano.massaHoje)} kg MS/ha`}
        />
      ) : null}
      <Linha
        data-testid="plano-densidade"
        rotulo={t("livestock.reguaMassa", "Régua → massa")}
        sub={textoOrigemDensidade(plano.densidade)}
        valor={t("livestock.kgMsHaPorCm", "{{n}} kg MS/ha por cm", { n: fmtDec(plano.densidade.kg_ms_por_cm) })}
      />
      {plano.sobra ? (
        <Linha
          data-testid="plano-sobra"
          rotulo={t("livestock.sobraAlvo", "Sobra alvo")}
          sub={t("livestock.saidaCm", "saída {{altura_cm}} cm ({{ORIGEM_PARAMETRO}})", { altura_cm: fmtDec(plano.sobra.altura_cm), ORIGEM_PARAMETRO: ORIGEM_PARAMETRO[/** @type {"PASTO"|"CULTURA"} */ (plano.sobra.origem)] ?? "" })}
          valor={`${fmtInt(plano.sobra.kg_ms_ha)} kg MS/ha`}
        />
      ) : null}
      {plano.crescimento ? (
        <Linha
          data-testid="plano-crescimento"
          rotulo={capimHoje ? t("livestock.crescimentoEsperado2", "Crescimento esperado ({{capimHoje}})", { capimHoje }) : t("livestock.crescimentoEsperado", "Crescimento esperado")}
          sub={textoOrigemCrescimento(plano.crescimento)}
          valor={`${fmtInt(plano.crescimento.kg_ms_ha_dia)} kg MS/ha/dia`}
        />
      ) : null}
      {plano.capacidade ? (
        <Linha
          data-testid="plano-capacidade"
          rotulo={plano.capacidade.origem === "ESTIMADA" ? t("livestock.capacidadeEstimada", "Capacidade estimada") : t("livestock.capacidadeDoPasto", "Capacidade do pasto")}
          sub={textoCapacidade(plano)}
          valor={valorCapacidade(plano.capacidade)}
        />
      ) : plano.pasto ? (
        <Linha data-testid="plano-capacidade" rotulo={t("livestock.capacidadeDoPasto", "Capacidade do pasto")} sub={plano.faltaCapacidade?.texto || textoSemCapacidade()} valor="—" />
      ) : null}
      {/* D-PROD-475: com a estimada, o que medir para ajustar ao pasto (a próxima entrada do gado). */}
      {plano.capacidade?.origem === "ESTIMADA" && plano.faltaCapacidade?.texto ? (
        <Linha data-testid="plano-ajustar" rotulo={t("livestock.ajustarAoSeuPasto", "Ajustar ao seu pasto")} sub={plano.faltaCapacidade.texto} />
      ) : null}
      {/* D-PROD-490: quantos UA cabem em cada situação do capim (o número do cadastro × o rendimento do pasto). */}
      {(plano.capacidade?.situacoes ?? []).map((/** @type {any} */ e) => (
        <Linha
          key={e.situacao}
          data-testid={`plano-situacao-${e.situacao}`}
          rotulo={ROTULO_CAPACIDADE_SITUACAO[/** @type {"AGUAS"|"TRANSICAO"|"SECA"} */ (e.situacao)]}
          sub={`${t("livestock.nUaHa", "{{n}} UA/ha", { n: fmtDec(e.uaHa, 2) })}${e.situacao === plano.capacidade?.situacao ? ` · ${t("livestock.aDeHoje", "a de hoje")}` : ""}`}
          valor={`${fmtDec(e.ua)} UA`}
        />
      ))}
      {plano.ua !== null && plano.uaHa !== null ? (
        <Linha
          data-testid="plano-lotacao"
          rotulo={t("livestock.lotacao", "Lotação")}
          sub={t("livestock.uaComemKgMsHaDia", "{{ua}} UA · comem {{consumoKgHaDia}} kg MS/ha/dia", { ua: fmtDec(plano.ua), consumoKgHaDia: fmtInt(plano.consumoKgHaDia ?? 0) })}
          valor={`${fmtDec(plano.uaHa, 2)} UA/ha`}
        />
      ) : null}
      {plano.dias ? (
        <Linha
          data-testid="plano-dias"
          rotulo={t("livestock.diasDePastejoRestam", "Dias de pastejo (restam)")}
          sub={
            plano.dias.limitado
              ? t("livestock.oPastoCresceMaisDoQueO", "o pasto cresce mais do que o gado come")
              : (capimHoje ? t("livestock.saidaPrevistaContaOCrescimentoDo", "saída prevista {{plano}} · conta o crescimento do {{capimHoje}}", { plano: textoSaidaPrevista(plano), capimHoje }) : t("livestock.saidaPrevista2", "saída prevista {{plano}}", { plano: textoSaidaPrevista(plano) }))
          }
          valor={textoDiasPastejo(plano)}
        />
      ) : null}
      {plano.pendencia === "SEM_GADO" && plano.disponivelKg !== null ? (
        <Linha
          data-testid="plano-disponivel"
          rotulo={t("livestock.forragemDisponivel", "Forragem disponível")}
          sub={t("livestock.kgMsHaAcimaDaSobraDiarias", "{{disponivelKgHa}} kg MS/ha acima da sobra · {{diariasUa}} diárias de UA", { disponivelKgHa: fmtInt(plano.disponivelKgHa ?? 0), diariasUa: fmtInt(plano.diariasUa ?? 0) })}
          valor={`${fmtInt(plano.disponivelKg)} kg MS`}
        />
      ) : null}
      {pendenciaTexto ? <Linha data-testid="plano-pendencia" rotulo={t("livestock.diasDePastejoRestam", "Dias de pastejo (restam)")} sub={pendenciaTexto} /> : null}
    </div>
  );
}
