import React from "react";
import B1ChaveRow from "@/components/cadastro/base1/B1ChaveRow";
import B1Field from "@/components/cadastro/base1/B1Field";
import B1MultiSelecao from "@/components/cadastro/base1/B1MultiSelecao";
import { NumeroDaRegra } from "./CamposDaRegra";
import { useCondicoes } from "./Condicoes";
import { Escolha, Etapa } from "./PecasDaAutomacao";
import SoDeUm, { separaPor } from "@/components/makRelatorios/SoDeUm";
import { camposDaConta, camposParaJuntar, comecarAJuntar, contaNova, contasDaTela, escolherOlhar, juntarPor, mudarLeitura, olharEscolhido, opcoesDoOlhar, periodoDoOlhar, podeSoDoFato, soSeLeSomada, trocarConta } from "@/domain/makAutomacoes/editor";
import { PERIODOS_DA_TELA, nomeDoPeriodo } from "@/domain/makAutomacoes/palavras";
import { comData } from "@/domain/makStudio/documento";
import { nomeDaConta } from "@/domain/makRelatorios/palavras";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { notifyWarning } from "@/lib/maikeNotify";
import { t } from "@/lib/i18n";
import { LIMITES_AUTOMACAO } from "../../../compartilhado/plataforma/automacoes/index.js";
import { dataDoPeriodo } from "../../../compartilhado/plataforma/leitura.js";

const Mais = ICONE_DA_ACAO.novo.web;
const TIRAR = "#tirar";
/** "Nada" é uma escolha como as outras: vazia, a lista a esconderia. */
const NADA = "#nada";
const COM_DIAS = ["ultimos_dias", "proximos_dias"];

/** Um caso para cada grupo de registros, com as contas dele: o gasto do mês de cada máquina. @param {{ doc: any, existe: any, agrupar: any, mudar: (alteracoes: any[]) => void }} props */
function JuntarESomar({ doc, existe, agrupar, mudar }) {
  const contas = agrupar?.contas ?? [];
  const juntar = (/** @type {any} */ como) => {
    const alteracoes = juntarPor(doc, existe, como);
    if (alteracoes.some((a) => a.op === "definir_condicao")) notifyWarning(t("automation.condicaoSaiu", "Uma condição saiu"), t("automation.condicaoSaiuNota", "Ela usava o que não existe mais nesta escolha. Confira as condições antes de publicar."));
    mudar(alteracoes);
  };
  const por = (/** @type {any} */ parte) => juntar({ ...agrupar, ...parte });
  const trocar = (/** @type {number} */ i, /** @type {string} */ conta, /** @type {string} */ campo = "") => por({ contas: trocarConta(doc, existe, contas, i, conta, campo || contas[i].campo) });
  const incluir = () => por({ contas: [...contas, contaNova(doc, existe, contasDaTela(doc, existe).find((c) => c !== "contagem" && !contas.some((/** @type {any} */ x) => x.conta === c)) ?? "contagem", undefined, contas)] });
  const cada = t("automation.umCasoParaCada", "Um caso para cada");
  return (
    <>
      {soSeLeSomada(doc, existe) ? null : <B1ChaveRow label={t("automation.juntarESomar", "Juntar e somar")} checked={Boolean(agrupar)} span={12} onChange={(/** @type {boolean} */ v) => (v ? mudar(comecarAJuntar(doc, existe)) : juntar(null))} />}
      {agrupar ? (
        <>
          <B1Field label={cada} span={12} hasValue={agrupar.campos.length > 0}>
            <B1MultiSelecao maiusculas={false} rotulo={cada} placeholder={t("automation.tudoJunto", "Tudo junto")} maximo={LIMITES_AUTOMACAO.grupos} opcoes={camposParaJuntar(doc, existe).map((c) => ({ value: c.id, label: c.nome }))} valor={agrupar.campos} onChange={(campos) => por({ campos })} />
          </B1Field>
          {contas.map((/** @type {any} */ c, /** @type {number} */ i) => {
            const campos = camposDaConta(doc, existe, c.conta);
            return (
              <React.Fragment key={c.id}>
                <Escolha label={t("automation.conta", "Conta")} value={c.conta} span={campos.length ? 5 : 12} onChange={(v) => (v === TIRAR ? por({ contas: contas.filter((/** @type {any} */ _, /** @type {number} */ n) => n !== i) }) : trocar(i, v))} options={[...contasDaTela(doc, existe).map((x) => ({ value: x, label: nomeDaConta(x) })), ...(contas.length > 1 ? [{ value: TIRAR, label: t("automation.tirarConta", "Tirar esta conta") }] : [])]} />
                {campos.length ? <Escolha label={t("automation.deQual", "De qual campo")} value={c.campo} span={7} onChange={(campo) => trocar(i, c.conta, campo)} options={campos.map((x) => ({ value: x.id, label: x.nome }))} /> : null}
              </React.Fragment>
            );
          })}
          {contas.length < LIMITES_AUTOMACAO.contas ? <button type="button" className="mk-aut__mais col-span-12" onClick={incluir} data-testid="automacao-mais-conta"><Mais className="h-4 w-4" aria-hidden /> {t("automation.conta", "Conta")}</button> : null}
        </>
      ) : null}
    </>
  );
}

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
  const daParaJuntar = Boolean(fonte);
  // A condição que sobrou de antes continua à vista, para dar como tirar.
  const olhaNada = !olhar && doc.quando?.tipo === "horario" && !doc.se;
  const { agrupar = null } = olhar ?? {};
  const porQuais = separaPor(fonte ? fonte.campos.filter((/** @type {any} */ c) => c.cadastro).map((/** @type {any} */ c) => c.id) : existe.indicadores[olhar?.indicador ?? ""]?.recortes);
  return (
    <>
      <Etapa numero={2} titulo={t("automation.se", "Se")} nota={t("automation.oQueElaProcura", "o que ela procura")} testId="automacao-se" depois={olhaNada ? null : depois}>
        <Escolha label={t("automation.olhar", "Olhar")} value={escolhido || NADA} onChange={(v) => mudar(escolherOlhar(doc, existe, v === NADA ? "" : v), true)} required span={periodo.tem ? (comDias ? 5 : 7) : 12} options={opcoesDoOlhar(doc, existe).map((o) => (o.value ? o : { ...o, value: NADA }))} />
        {periodo.tem ? <Escolha label={rotuloDoPeriodo} value={tipoDoPeriodo} onChange={trocarPeriodo} span={5} options={[...(periodo.livre ? [{ value: "", label: t("automation.semPeriodo", "Sem período") }] : []), ...periodos.map((p) => ({ value: p, label: nomeDoPeriodo(p) }))]} /> : null}
        {comDias ? <NumeroDaRegra label={t("automation.dias", "Dias")} valor={String(olhar.periodo.dias ?? "")} span={2} onChange={(v) => { if (Number(v) > 0) porPeriodo({ ...olhar.periodo, dias: Math.min(Number(v), 3660) }); }} /> : null}
        {periodo.tem && olhar?.periodo && periodo.datas.length > 1 ? <Escolha label={t("reports.porQualData", "Por qual data")} value={porData?.id ?? ""} onChange={(campo) => porPeriodo({ ...olhar.periodo, campo })} span={5} options={periodo.datas.map((c) => ({ value: c.id, label: c.nome }))} /> : null}
        {olhar?.fonte && podeSoDoFato(doc, existe, olhar.fonte) ? (
          <B1ChaveRow label={t("automation.soODoFato", "Só o que acabou de ser lançado")} checked={olhar.so_do_fato === true} span={12} onChange={(/** @type {boolean} */ v) => mudar(mudarLeitura(doc, v ? { so_do_fato: true, periodo: null } : { so_do_fato: false, periodo: comData(fonte, { tipo: "hoje" }) }))} />
        ) : null}
        {olhar ? <SoDeUm key={escolhido} aceitos={porQuais} recorte={olhar.recorte ?? {}} empresaId={mesa.empresaId} onChange={(r) => mudar(mudarLeitura(doc, { recorte: Object.keys(r).length ? r : null }))} testId="automacao-so-de" /> : null}
        {daParaJuntar ? <JuntarESomar doc={doc} existe={existe} agrupar={agrupar} mudar={(alteracoes) => mudar(alteracoes, true)} /> : null}
        {olhaNada ? null : naGrade}
      </Etapa>
      {janela}
    </>
  );
}
