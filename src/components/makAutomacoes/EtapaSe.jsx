import React, { useState } from "react";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import B1Linha from "@/components/cadastro/base1/B1Linha";
import { B1LinhaAcao } from "@/components/cadastro/base1/B1Linhas";
import B1ChaveRow from "@/components/cadastro/base1/B1ChaveRow";
import { useCelular } from "@/components/common/MobileSheet";
import CamposDaRegra, { NumeroDaRegra } from "./CamposDaRegra";
import { Campos, Escolha, Etapa } from "./PecasDaAutomacao";
import { camposParaEscolher, escolherOlhar, escreverCondicoes, lerCondicoes, mudarLeitura, olharEscolhido, opcoesDoOlhar, periodoDoOlhar, podeSoDoFato, regraEmPalavras, regraNova } from "@/domain/makAutomacoes/editor";
import { PERIODOS_DA_TELA, nomeDoPeriodo } from "@/domain/makAutomacoes/palavras";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { t } from "@/lib/i18n";

const Tirar = ICONE_DA_ACAO.fechar.web;
const Mais = ICONE_DA_ACAO.novo.web;
const COM_DIAS = ["ultimos_dias", "proximos_dias"];

/** O que ela procura: os dados, o período e as condições. @param {{ mesa: import("./useMesaDaAutomacao").MesaDaAutomacao, mudar: (alteracoes: any[], acertar?: boolean) => void }} props */
export default function EtapaSe({ mesa, mudar }) {
  const celular = useCelular();
  const { doc, existe, campos } = mesa;
  const [aberta, setAberta] = useState(/** @type {number|null} */ (null));
  const { olhar } = doc;
  const escolhido = olharEscolhido(doc);
  const periodo = periodoDoOlhar(doc, existe);
  const { modo, linhas } = lerCondicoes(doc.se, campos);
  const escolhas = camposParaEscolher(campos);
  const guardar = (/** @type {'e'|'ou'} */ m, /** @type {any[]} */ l) => mudar([{ op: "definir_condicao", condicao: escreverCondicoes({ modo: m, linhas: l }) }]);
  const por = (/** @type {number} */ i, /** @type {any} */ regra) => guardar(modo, linhas.map((l, n) => (n === i ? { ...l, regra } : l)));
  const tirar = (/** @type {number} */ i) => guardar(modo, linhas.filter((_, n) => n !== i));
  const incluir = () => { guardar(modo, [...linhas, { regra: regraNova(escolhas[0]), propria: false }]); if (celular) setAberta(linhas.length); };
  const tipoDoPeriodo = olhar?.periodo?.tipo ?? "";
  const porPeriodo = (/** @type {string} */ tipo) => mudar(mudarLeitura(doc, { periodo: tipo ? { tipo, ...(COM_DIAS.includes(tipo) ? { dias: olhar.periodo?.dias ?? 7 } : {}) } : null }));
  const nomeDaRegra = (/** @type {any} */ l) => regraEmPalavras(l.regra, campos);
  const botaoTirar = (/** @type {number} */ i) => <button type="button" className="tb-btn tb-btn-icon mk-aut__tirar" aria-label={t("automation.tirarCondicao", "Tirar a condição {{n}}", { n: i + 1 })} onClick={() => tirar(i)}><Tirar className="h-4 w-4" aria-hidden /></button>;
  const daJanela = aberta === null ? null : linhas[aberta];

  const agrupada = olhar?.agrupar ? olhar.agrupar.campos.map((/** @type {string} */ c) => existe.fontes[olhar.fonte]?.campos.find((/** @type {any} */ x) => x.id === c)?.nome ?? c).join(", ") : null;
  const trocarModo = linhas.length > 1 ? (
    <button type="button" className="mk-aut__modo" onClick={() => guardar(modo === "e" ? "ou" : "e", linhas)} title={t("automation.trocar", "Trocar")}>
      {modo === "e" ? t("automation.valeComTodas", "Vale quando todas forem verdade") : t("automation.valeComUma", "Vale quando uma delas for verdade")}
    </button>
  ) : null;
  const notaDoGrupo = agrupada !== null ? <p className="mk-studio__nota">{t("automation.juntaPor", "Junta por: {{campos}}", { campos: agrupada })}</p> : null;
  const noCelular = !celular || !escolhas.length ? null : (
    <>
      {linhas.map((l, i) => <B1Linha key={i} rotulo={nomeDaRegra(l)} valor=" " seta="abrir" aoTocar={() => setAberta(i)} testId="automacao-condicao" />)}
      <B1LinhaAcao rotulo={t("automation.condicao", "Condição")} aoTocar={incluir} testId="automacao-mais-condicao" />
    </>
  );
  const noComputador = !escolhas.length ? notaDoGrupo : (
    <>
      {linhas.map((l, i) => (l.propria
        ? <div key={i} className="mk-aut__regra is-propria" data-testid="automacao-condicao"><p>{nomeDaRegra(l)}</p>{botaoTirar(i)}</div>
        : <div key={i} className="mk-aut__regra" data-testid="automacao-condicao"><Campos><CamposDaRegra key={`${l.regra.campo}.${l.regra.op}`} regra={l.regra} campos={campos} onChange={(r) => por(i, r)} /></Campos>{botaoTirar(i)}</div>))}
      <div className="mk-aut__depois">
        <button type="button" className="mk-aut__mais" onClick={incluir} data-testid="automacao-mais-condicao"><Mais className="h-4 w-4" aria-hidden /> {t("automation.condicao", "Condição")}</button>
        {trocarModo}
      </div>
      {notaDoGrupo}
    </>
  );
  return (
    <>
      <Etapa numero={2} titulo={t("automation.se", "Se")} nota={t("automation.oQueElaProcura", "o que ela procura")} testId="automacao-se" depois={celular ? <>{trocarModo}{notaDoGrupo}</> : noComputador}>
        <Escolha label={t("automation.olhar", "Olhar")} value={escolhido} onChange={(v) => mudar(escolherOlhar(doc, existe, v), true)} required={doc.quando?.tipo !== "fato"} span={periodo.tem ? (COM_DIAS.includes(tipoDoPeriodo) ? 6 : 8) : 12} options={opcoesDoOlhar(doc, existe)} />
        {periodo.tem ? <Escolha label={t("automation.periodo", "Período")} value={tipoDoPeriodo} onChange={porPeriodo} span={COM_DIAS.includes(tipoDoPeriodo) ? 3 : 4} options={[...(periodo.livre ? [{ value: "", label: t("automation.semPeriodo", "Sem período") }] : []), ...[...new Set([...PERIODOS_DA_TELA, ...(tipoDoPeriodo ? [tipoDoPeriodo] : [])])].map((p) => ({ value: p, label: nomeDoPeriodo(p) }))]} /> : null}
        {periodo.tem && COM_DIAS.includes(tipoDoPeriodo) ? <NumeroDaRegra label={t("automation.dias", "Dias")} valor={String(olhar.periodo.dias ?? "")} span={3} onChange={(v) => { if (Number(v) > 0) mudar(mudarLeitura(doc, { periodo: { tipo: tipoDoPeriodo, dias: Math.min(Number(v), 3660) } })); }} /> : null}
        {olhar?.fonte && podeSoDoFato(doc, existe, olhar.fonte) ? (
          <B1ChaveRow label={t("automation.soODoFato", "Só o que acabou de ser lançado")} checked={olhar.so_do_fato === true} span={12} onChange={(/** @type {boolean} */ v) => mudar(mudarLeitura(doc, v ? { so_do_fato: true, periodo: null } : { so_do_fato: false, periodo: { tipo: "hoje" } }))} />
        ) : null}
        {noCelular}
      </Etapa>
      {daJanela && aberta !== null ? (
        <B1Janela
          aberto onFechar={() => setAberta(null)} titulo={t("automation.condicao", "Condição")} testId="automacao-janela-condicao"
          rodape={(
            <>
              <button type="button" className="tb-btn tb-btn-gray" onClick={() => { tirar(aberta); setAberta(null); }}>{t("automation.tirar", "Tirar")}</button>
              <button type="button" className="tb-btn tb-btn-green" onClick={() => setAberta(null)}>{t("automation.pronto", "Pronto")}</button>
            </>
          )}
        >
          {daJanela.propria
            ? <p className="mk-studio__nota">{t("automation.montadaNaConversa", "Montada na conversa: {{condicao}}. Aqui dá para tirar e fazer outra.", { condicao: nomeDaRegra(daJanela) })}</p>
            : <div className="b1 mg-b1-form-grid"><CamposDaRegra key={`${daJanela.regra.campo}.${daJanela.regra.op}`} regra={daJanela.regra} campos={campos} onChange={(r) => por(aberta, r)} /></div>}
        </B1Janela>
      ) : null}
    </>
  );
}
