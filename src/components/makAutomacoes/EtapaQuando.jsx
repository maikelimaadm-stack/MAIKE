import React from "react";
import B1Field from "@/components/cadastro/base1/B1Field";
import B1MultiSelecao from "@/components/cadastro/base1/B1MultiSelecao";
import { useCelular } from "@/components/common/MobileSheet";
import { CampoTexto } from "@/components/gestao/GestaoFormParts";
import { Escolha, Etapa, Segmento } from "./PecasDaAutomacao";
import { escolherFatos, renomear, trocarGatilho } from "@/domain/makAutomacoes/editor";
import { DIAS_DA_SEMANA, nomeDoFato } from "@/domain/makAutomacoes/palavras";
import { t } from "@/lib/i18n";
import { LIMITES_AUTOMACAO } from "../../../compartilhado/plataforma/automacoes/index.js";

const HORAS = Array.from({ length: 24 }, (_, h) => ({ value: String(h), label: `${String(h).padStart(2, "0")}:00` }));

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
  /** A semana inteira é "todo dia"; nenhum dia não existe. @param {number[]} novos */
  const porDias = (novos) => { if (novos.length) mudar([{ op: "no_horario", hora: quando.hora ?? 7, ...(novos.length < 7 ? { dias: [...novos].sort((a, b) => a - b) } : {}) }]); };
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
          <Escolha label={t("automation.hora", "Hora")} value={String(quando.hora ?? "")} onChange={(h) => mudar([{ op: "no_horario", hora: Number(h), ...(quando.dias?.length ? { dias: quando.dias } : {}) }])} options={HORAS} span={3} />
          {celular ? (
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
