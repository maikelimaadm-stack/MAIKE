import React from "react";
import B1ChaveRow from "@/components/cadastro/base1/B1ChaveRow";
import { NumeroDaRegra } from "./CamposDaRegra";
import { useCondicoes } from "./Condicoes";
import { Escolha, Etapa } from "./PecasDaAutomacao";
import { escolherOlhar, mudarLeitura, olharEscolhido, opcoesDoOlhar, periodoDoOlhar, podeSoDoFato } from "@/domain/makAutomacoes/editor";
import { PERIODOS_DA_TELA, nomeDoPeriodo } from "@/domain/makAutomacoes/palavras";
import { t } from "@/lib/i18n";

const COM_DIAS = ["ultimos_dias", "proximos_dias"];

/** O que ela procura: os dados, o período e as condições. @param {{ mesa: import("./useMesaDaAutomacao").MesaDaAutomacao, mudar: (alteracoes: any[], acertar?: boolean) => void }} props */
export default function EtapaSe({ mesa, mudar }) {
  const { doc, existe, campos } = mesa;
  const { olhar } = doc;
  const escolhido = olharEscolhido(doc);
  const periodo = periodoDoOlhar(doc, existe);
  const { naGrade, depois, janela } = useCondicoes({ condicao: doc.se, campos, onChange: (condicao) => mudar([{ op: "definir_condicao", condicao }]), testId: "automacao-condicao" });
  const tipoDoPeriodo = olhar?.periodo?.tipo ?? "";
  const porPeriodo = (/** @type {string} */ tipo) => mudar(mudarLeitura(doc, { periodo: tipo ? { tipo, ...(COM_DIAS.includes(tipo) ? { dias: olhar.periodo?.dias ?? 7 } : {}) } : null }));
  const agrupada = olhar?.agrupar ? olhar.agrupar.campos.map((/** @type {string} */ c) => existe.fontes[olhar.fonte]?.campos.find((/** @type {any} */ x) => x.id === c)?.nome ?? c).join(", ") : null;
  const notaDoGrupo = agrupada !== null ? <p className="mk-studio__nota">{t("automation.juntaPor", "Junta por: {{campos}}", { campos: agrupada })}</p> : null;
  return (
    <>
      <Etapa numero={2} titulo={t("automation.se", "Se")} nota={t("automation.oQueElaProcura", "o que ela procura")} testId="automacao-se" depois={<>{depois}{notaDoGrupo}</>}>
        <Escolha label={t("automation.olhar", "Olhar")} value={escolhido} onChange={(v) => mudar(escolherOlhar(doc, existe, v), true)} required={doc.quando?.tipo !== "fato"} span={periodo.tem ? (COM_DIAS.includes(tipoDoPeriodo) ? 6 : 8) : 12} options={opcoesDoOlhar(doc, existe)} />
        {periodo.tem ? <Escolha label={t("automation.periodo", "Período")} value={tipoDoPeriodo} onChange={porPeriodo} span={COM_DIAS.includes(tipoDoPeriodo) ? 3 : 4} options={[...(periodo.livre ? [{ value: "", label: t("automation.semPeriodo", "Sem período") }] : []), ...[...new Set([...PERIODOS_DA_TELA, ...(tipoDoPeriodo ? [tipoDoPeriodo] : [])])].map((p) => ({ value: p, label: nomeDoPeriodo(p) }))]} /> : null}
        {periodo.tem && COM_DIAS.includes(tipoDoPeriodo) ? <NumeroDaRegra label={t("automation.dias", "Dias")} valor={String(olhar.periodo.dias ?? "")} span={3} onChange={(v) => { if (Number(v) > 0) mudar(mudarLeitura(doc, { periodo: { tipo: tipoDoPeriodo, dias: Math.min(Number(v), 3660) } })); }} /> : null}
        {olhar?.fonte && podeSoDoFato(doc, existe, olhar.fonte) ? (
          <B1ChaveRow label={t("automation.soODoFato", "Só o que acabou de ser lançado")} checked={olhar.so_do_fato === true} span={12} onChange={(/** @type {boolean} */ v) => mudar(mudarLeitura(doc, v ? { so_do_fato: true, periodo: null } : { so_do_fato: false, periodo: { tipo: "hoje" } }))} />
        ) : null}
        {naGrade}
      </Etapa>
      {janela}
    </>
  );
}
