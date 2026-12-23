import React from "react";
import B1ChaveRow from "@/components/cadastro/base1/B1ChaveRow";
import { NumeroDaRegra } from "./CamposDaRegra";
import { useCondicoes } from "./Condicoes";
import { Escolha, Etapa } from "./PecasDaAutomacao";
import { escolherOlhar, mudarLeitura, olharEscolhido, opcoesDoOlhar, periodoDoOlhar, podeSoDoFato } from "@/domain/makAutomacoes/editor";
import { PERIODOS_DA_TELA, nomeDoPeriodo } from "@/domain/makAutomacoes/palavras";
import { comData } from "@/domain/makStudio/documento";
import { t } from "@/lib/i18n";
import { dataDoPeriodo } from "../../../compartilhado/plataforma/leitura.js";

const COM_DIAS = ["ultimos_dias", "proximos_dias"];

/** O que ela procura: os dados, o período e as condições. @param {{ mesa: import("./useMesaDaAutomacao").MesaDaAutomacao, mudar: (alteracoes: any[], acertar?: boolean) => void }} props */
export default function EtapaSe({ mesa, mudar }) {
  const { doc, existe, campos } = mesa;
  const { olhar } = doc;
  const escolhido = olharEscolhido(doc);
  const periodo = periodoDoOlhar(doc, existe);
  const { naGrade, depois, janela } = useCondicoes({ condicao: doc.se, campos, onChange: (condicao) => mudar([{ op: "definir_condicao", condicao }]), testId: "automacao-condicao" });
  const tipoDoPeriodo = olhar?.periodo?.tipo ?? "";
  const comDatas = Boolean(olhar?.indicador) || periodo.datas.length > 0;
  const fonte = olhar?.fonte ? existe.fontes[olhar.fonte] ?? null : null;
  const porData = olhar?.periodo && fonte ? dataDoPeriodo(fonte, olhar.periodo) : null;
  const porPeriodo = (/** @type {any} */ p) => mudar(mudarLeitura(doc, { periodo: p && fonte ? comData(fonte, p) : p }));
  const trocarPeriodo = (/** @type {string} */ tipo) => porPeriodo(tipo ? { tipo, ...(COM_DIAS.includes(tipo) ? { dias: olhar.periodo?.dias ?? 7 } : {}), ...(olhar.periodo?.campo ? { campo: olhar.periodo.campo } : {}) } : null);
  // Sem data para escolher, o período que ficou só dá para tirar.
  const periodos = comDatas ? [...new Set([...PERIODOS_DA_TELA, ...(tipoDoPeriodo ? [tipoDoPeriodo] : [])])] : [tipoDoPeriodo];
  const comDias = periodo.tem && comDatas && COM_DIAS.includes(tipoDoPeriodo);
  const rotuloDoPeriodo = porData && periodo.datas.length > 1 ? t("reports.periodoPor", "Período, por {{data}}", { data: porData.nome }) : t("automation.periodo", "Período");
  const agrupada = olhar?.agrupar ? olhar.agrupar.campos.map((/** @type {string} */ c) => existe.fontes[olhar.fonte]?.campos.find((/** @type {any} */ x) => x.id === c)?.nome ?? c).join(", ") : null;
  const notaDoGrupo = agrupada !== null ? <p className="mk-studio__nota">{t("automation.juntaPor", "Junta por: {{campos}}", { campos: agrupada })}</p> : null;
  return (
    <>
      <Etapa numero={2} titulo={t("automation.se", "Se")} nota={t("automation.oQueElaProcura", "o que ela procura")} testId="automacao-se" depois={<>{depois}{notaDoGrupo}</>}>
        <Escolha label={t("automation.olhar", "Olhar")} value={escolhido} onChange={(v) => mudar(escolherOlhar(doc, existe, v), true)} required={doc.quando?.tipo !== "fato"} span={periodo.tem ? (comDias ? 5 : 7) : 12} options={opcoesDoOlhar(doc, existe)} />
        {periodo.tem ? <Escolha label={rotuloDoPeriodo} value={tipoDoPeriodo} onChange={trocarPeriodo} span={5} options={[...(periodo.livre ? [{ value: "", label: t("automation.semPeriodo", "Sem período") }] : []), ...periodos.map((p) => ({ value: p, label: nomeDoPeriodo(p) }))]} /> : null}
        {comDias ? <NumeroDaRegra label={t("automation.dias", "Dias")} valor={String(olhar.periodo.dias ?? "")} span={2} onChange={(v) => { if (Number(v) > 0) porPeriodo({ ...olhar.periodo, dias: Math.min(Number(v), 3660) }); }} /> : null}
        {periodo.tem && olhar?.periodo && periodo.datas.length > 1 ? <Escolha label={t("reports.porQualData", "Por qual data")} value={porData?.id ?? ""} onChange={(campo) => porPeriodo({ ...olhar.periodo, campo })} span={5} options={periodo.datas.map((c) => ({ value: c.id, label: c.nome }))} /> : null}
        {olhar?.fonte && podeSoDoFato(doc, existe, olhar.fonte) ? (
          <B1ChaveRow label={t("automation.soODoFato", "Só o que acabou de ser lançado")} checked={olhar.so_do_fato === true} span={12} onChange={(/** @type {boolean} */ v) => mudar(mudarLeitura(doc, v ? { so_do_fato: true, periodo: null } : { so_do_fato: false, periodo: comData(fonte, { tipo: "hoje" }) }))} />
        ) : null}
        {naGrade}
      </Etapa>
      {janela}
    </>
  );
}
