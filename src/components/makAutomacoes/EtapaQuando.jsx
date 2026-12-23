import React from "react";
import B1Field from "@/components/cadastro/base1/B1Field";
import B1MultiSelecao from "@/components/cadastro/base1/B1MultiSelecao";
import { useCelular } from "@/components/common/MobileSheet";
import { CampoTexto } from "@/components/gestao/GestaoFormParts";
import { Escolha, Etapa, Segmento } from "./PecasDaAutomacao";
import { escolherFatos, renomear, trocarGatilho } from "@/domain/makAutomacoes/editor";
import { DIAS_DA_SEMANA, nomeDoFato } from "@/domain/makAutomacoes/palavras";
import { t } from "@/lib/i18n";
import { LIMITES_AUTOMACAO, horasDo } from "../../../compartilhado/plataforma/automacoes/index.js";

const HORAS = Array.from({ length: 24 }, (_, h) => ({ value: String(h), label: `${String(h).padStart(2, "0")}:00` }));

const DIAS_DO_MES = () => Array.from({ length: 31 }, (_, i) => ({ value: String(i + 1), label: i === 30 ? t("automation.dia31", "31, ou o último do mês") : String(i + 1) }));

/** Quando ela roda: num horário, ou logo depois de um fato. @param {{ mesa: import("./useMesaDaAutomacao").MesaDaAutomacao, mudar: (alteracoes: any[], acertar?: boolean) => void }} props */
export default function EtapaQuando({ mesa, mudar }) {
  const celular = useCelular();
  const { doc, existe } = mesa;
  const quando = doc.quando ?? {};
  const tipo = quando.tipo ?? "horario";
  const dias = quando.dias?.length ? quando.dias : DIAS_DA_SEMANA.map((d) => d.id);
  const rotulo = t("automation.quando", "Quando");
  const jeitos = [{ value: "horario", label: t("automation.numHorario", "Num horário") }, { value: "fato", label: t("automation.quandoAlgoAcontecer", "Quando algo acontecer") }];
  const trocar = (/** @type {string} */ v) => mudar(trocarGatilho(doc, existe, /** @type {any} */ (v)), true);
  const horas = horasDo({ hora: 7, ...quando });
  /** O horário inteiro de novo, com o que mudou: a primeira hora do dia é a `hora`. @param {any} parte */
  const noHorario = (parte) => {
    const { todas = horas, dias: semana = quando.dias, dias_do_mes: mes = quando.dias_do_mes } = parte;
    const [hora, ...mais] = [...todas].sort((/** @type {number} */ a, /** @type {number} */ b) => a - b);
    mudar([{ op: "no_horario", hora, ...(mais.length ? { mais_horas: mais } : {}), ...(mes?.length ? { dias_do_mes: mes } : semana?.length ? { dias: semana } : {}) }]);
  };
  const doMes = Boolean(quando.dias_do_mes?.length);
  /** A semana inteira é "todo dia"; nenhum dia não existe. @param {number[]} novos */
  const porDias = (novos) => { if (novos.length) noHorario({ dias: novos.length < 7 ? [...novos].sort((a, b) => a - b) : null, dias_do_mes: null }); };
  return (
    <Etapa numero={1} titulo={rotulo} testId="automacao-quando" lado={<Segmento rotulo={rotulo} opcoes={jeitos} value={tipo} onChange={trocar} testId="automacao-gatilho" />}>
      <CampoTexto label={t("common.nome", "Nome")} value={doc.nome ?? ""} onChange={(nome) => mudar(renomear(doc, nome))} required keepCase maxLength={LIMITES_AUTOMACAO.nome} span={12} testId="automacao-nome" />
      {celular ? <Escolha label={rotulo} value={tipo} onChange={trocar} options={jeitos} span={12} /> : null}
      {tipo === "fato" ? (
        <B1Field label={t("automation.oQueAconteceu", "O que acontecer")} required span={12} hasValue={Boolean(quando.fatos?.length)}>
          <B1MultiSelecao maiusculas={false} rotulo={t("automation.oQueAconteceu", "O que acontecer")} opcoes={Object.entries(existe.fatos).map(([value, f]) => ({ value, label: nomeDoFato(value, /** @type {any} */ (f)) }))} valor={quando.fatos ?? []} onChange={(v) => mudar(escolherFatos(doc, existe, v), true)} maximo={LIMITES_AUTOMACAO.fatos} />
        </B1Field>
      ) : (
        <>
          <B1Field label={t("automation.horas", "Horas")} required span={celular ? 12 : 4} hasValue>
            <B1MultiSelecao maiusculas={false} rotulo={t("automation.horas", "Horas")} opcoes={HORAS} valor={horas.map(String)} maximo={LIMITES_AUTOMACAO.horas} onChange={(v) => { if (v.length) noHorario({ todas: v.map(Number) }); }} />
          </B1Field>
          <Escolha
            label={t("automation.repeteEm", "Em que dias")} value={doMes ? "mes" : "semana"} span={celular ? 12 : 4} onChange={(v) => noHorario(v === "mes" ? { dias_do_mes: [1] } : { dias: null, dias_do_mes: null })}
            options={[{ value: "semana", label: t("automation.emDiasDaSemana", "Dias da semana") }, { value: "mes", label: t("automation.emDiasDoMes", "Dias do mês") }]}
          />
          {doMes ? (
            <B1Field label={t("automation.diasDoMes", "Dias do mês")} required span={celular ? 12 : 4} hasValue>
              <B1MultiSelecao maiusculas={false} rotulo={t("automation.diasDoMes", "Dias do mês")} opcoes={DIAS_DO_MES()} valor={quando.dias_do_mes.map(String)} onChange={(v) => { if (v.length) noHorario({ dias_do_mes: v.map(Number).sort((a, b) => a - b) }); }} />
            </B1Field>
          ) : celular ? (
            <B1Field label={t("automation.diasDaSemana", "Dias")} span={12}>
              <B1MultiSelecao maiusculas={false} textoDeTodas={t("automation.todoDia", "Todo dia")} rotulo={t("automation.diasDaSemana", "Dias")} opcoes={DIAS_DA_SEMANA.map((d) => ({ value: String(d.id), label: d.nome }))} valor={dias.map(String)} onChange={(v) => porDias(v.map(Number))} />
            </B1Field>
          ) : (
            <div className="mk-aut__dias" role="group" aria-label={t("automation.diasDaSemana", "Dias")}>
              {DIAS_DA_SEMANA.map((d) => {
                const marcado = dias.includes(d.id);
                return <button key={d.id} type="button" aria-pressed={marcado} aria-label={d.nome} onClick={() => porDias(marcado ? dias.filter((/** @type {number} */ x) => x !== d.id) : [...dias, d.id])}>{d.curto}</button>;
              })}
            </div>
          )}
        </>
      )}
    </Etapa>
  );
}
