import React, { useState } from "react";
import B1Field, { B1_FIELD_CTL_CLS } from "@/components/cadastro/base1/B1Field";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { B1DatePicker } from "@/components/cadastro/base1/MgDatePicker";
import MenuSuspenso from "@/components/common/MenuSuspenso";
import { Selo } from "@/components/financeiroGestao/ConsultaLancamento";
import { Nota } from "@/components/makStudio/PecasDoStudio";
import { Campos } from "@/components/makAutomacoes/PecasDaAutomacao";
import { PERIODOS_DA_TELA, nomeDoPeriodo } from "@/domain/makAutomacoes/palavras";
import { periodoDoTipo } from "@/domain/makRelatorios/editor";
import { sentidoDaMeta, valorDoIndicador } from "@/domain/makRelatorios/indicador";
import { ROTULO_DA_SITUACAO, nomeDaComparacao, periodoNaTela } from "@/domain/makRelatorios/palavras";
import { avisosDoIndicador, indicadorNaTela, notasDoRelatorio, porcento, sentidoDaVariacao } from "@/domain/makRelatorios/valores";
import { ICONE_DA_ACAO, ICONE_DO_CONTROLE } from "@/lib/icones/iconesDoSistema";
import { hojeNoFuso } from "@/lib/diaCivil";
import { t } from "@/lib/i18n";

const Data = ICONE_DA_ACAO.escolherData.web;
const Seta = ICONE_DO_CONTROLE.setaAbaixo.web;
const Tirar = ICONE_DA_ACAO.fechar.web;

/** A cor vem dos selos que o sistema já tem. */
const COR = Object.freeze({ todos: "CONFIRMADO", teste: "ABERTO", so_eu: "RASCUNHO", rascunho: "RASCUNHO", fora: "EXCLUIDO" });
/** @param {{ situacao: import("@/domain/makRelatorios/palavras").SituacaoDoRelatorio }} props */
export const SeloDoRelatorio = ({ situacao }) => <Selo status={COR[situacao]} rotulo={ROTULO_DA_SITUACAO[situacao]} testId="relatorio-situacao" />;

/** A pílula que abre um menu de escolha. @param {{ rotulo: string, valor: string, comData?: boolean, itens: Array<{ id: string, titulo: string, marcado?: boolean }>, aoEscolher: (id: string) => void, testId: string }} props */
export const Pilula = ({ rotulo, valor, comData = false, itens, aoEscolher, testId }) => (
  <span className="b1-fr-chip">
    <MenuSuspenso
      className="b1-fr-chip__btn" rotulo={`${rotulo}: ${valor}`} titulo={rotulo} alinhar="start" testId={testId} menu={{ itens, aoEscolher }}
      icone={<>{comData ? <Data size={14} aria-hidden /> : <span className="b1-fr-chip__rot">{rotulo}</span>}<b>{valor}</b><Seta className="b1-fr-chip__seta" size={14} aria-hidden /></>}
    />
  </span>
);

/** As opções de período: as da tela, a que está em uso e, no fim, escolher as datas. @param {any} atual */
export const opcoesDePeriodo = (atual) => [
  ...[...new Set([...PERIODOS_DA_TELA, ...(atual && atual.tipo !== "intervalo" ? [atual.tipo] : [])])].map((p) => ({ value: p, label: nomeDoPeriodo(p) })),
  { value: "intervalo", label: t("reports.escolherDatas", "Escolher as datas") },
];

/** Quantos dias dá para escolher de uma vez; outro número, pelas datas. */
const DIAS = Object.freeze({ ultimos_dias: [7, 30, 90, 180, 365], proximos_dias: [7, 30, 90] });
/** O valor de um período nestas escolhas. @param {any} p @returns {string} */
export const escolhaDoPeriodo = (p) => (!p ? "" : Object.hasOwn(DIAS, p.tipo) ? `${p.tipo}:${p.dias}` : p.tipo);
/** As opções para quem só vê: "últimos dias" já com quantos. @param {any} atual */
export const escolhasDePeriodo = (atual) => opcoesDePeriodo(atual).flatMap((o) => {
  const dias = DIAS[/** @type {keyof typeof DIAS} */ (o.value)];
  if (!dias) return [o];
  return [...new Set([...dias, ...(atual?.tipo === o.value ? [atual.dias] : [])])].sort((a, b) => a - b).map((n) => ({ value: `${o.value}:${n}`, label: periodoNaTela({ tipo: o.value, dias: n }) }));
});

/** O período escolhido ao ver; "escolher as datas" abre a janela. @param {{ periodo: any, data?: string, onChange: (periodo: any) => void }} props `data`: por qual ele vale, quando há mais de uma */
export function PilulaDePeriodo({ periodo, data = "", onChange }) {
  const [datas, setDatas] = useState(/** @type {any} */ (null));
  const rotulo = t("automation.periodo", "Período");
  const escolher = (/** @type {string} */ tipo) => { const novo = periodoDoTipo(tipo, periodo, hojeNoFuso(undefined)); if (tipo === "intervalo") setDatas(novo); else onChange(novo); };
  const invertido = datas && datas.de > datas.ate;
  return (
    <>
      <Pilula rotulo={rotulo} valor={data ? t("reports.periodoEData", "{{periodo}}, por {{data}}", { periodo: periodoNaTela(periodo), data }) : periodoNaTela(periodo)} comData testId="relatorio-periodo" aoEscolher={escolher} itens={escolhasDePeriodo(periodo).map((o) => ({ id: o.value, titulo: o.value === periodo.tipo ? periodoNaTela(periodo) : o.label, marcado: o.value === escolhaDoPeriodo(periodo) }))} />
      {datas ? (
        <B1Janela
          aberto onFechar={() => setDatas(null)} titulo={rotulo} testId="relatorio-janela-datas"
          rodape={(
            <>
              <button type="button" className="tb-btn tb-btn-gray" onClick={() => setDatas(null)}>{t("common.cancelar", "Cancelar")}</button>
              <button type="button" className="tb-btn tb-btn-green" disabled={Boolean(invertido)} onClick={() => { onChange(datas); setDatas(null); }}>{t("common.aplicar", "Aplicar")}</button>
            </>
          )}
        >
          <Campos><DatasDoPeriodo periodo={datas} onChange={setDatas} span={6} /></Campos>
          {invertido ? <p role="alert" className="mg-b1-field-msg">{t("reports.periodoInvertido", "O fim vem antes do começo.")}</p> : null}
        </B1Janela>
      ) : null}
    </>
  );
}
/** @param {{ periodo: any, onChange: (periodo: any) => void, span: number }} props */
export const DatasDoPeriodo = ({ periodo, onChange, span }) => (
  <>
    {(/** @type {const} */ ([["de", t("reports.de", "De")], ["ate", t("reports.ate", "Até")]])).map(([k, rotulo]) => (
      <B1Field key={k} label={rotulo} required span={span} hasValue={Boolean(periodo[k])}><B1DatePicker value={periodo[k]} onChange={(/** @type {string} */ v) => { if (v) onChange({ ...periodo, [k]: v }); }} className={B1_FIELD_CTL_CLS} /></B1Field>
    ))}
  </>
);

export const COMPARACOES = Object.freeze(["periodo_anterior", "mesmo_periodo_ano_anterior"]);
/** @param {{ comparar: string|null, podeNao: boolean, onChange: (c: string|null) => void }} props `podeNao`: nenhuma coluna depende da comparação */
export const PilulaDeComparacao = ({ comparar, podeNao, onChange }) => (
  <Pilula rotulo={t("reports.compararCom", "Comparar com")} valor={nomeDaComparacao(comparar)} testId="relatorio-comparar" aoEscolher={(id) => onChange(id === "nao" ? null : id)} itens={[...(podeNao ? [{ id: "nao", titulo: nomeDaComparacao(null), marcado: !comparar }] : []), ...COMPARACOES.map((c) => ({ id: c, titulo: nomeDaComparacao(c), marcado: comparar === c }))]} />
);

/** A variação de um indicador, com cor só onde subir ou cair quer dizer alguma coisa. @param {{ id: string, variacao: string|null|undefined }} props */
export function Variacao({ id, variacao }) {
  if ((variacao ?? null) === null) return null;
  const sentido = sentidoDaVariacao(id, variacao);
  return <span className={sentido ? `mk-rel__var is-${sentido}` : "mk-rel__var"}>{porcento(String(variacao), true)}</span>;
}
/** Os indicadores do alto do relatório, e os de um painel. @param {{ indicadores: any[] }} props `acao` de cada um: o menu dele, para quem monta o painel; `quando`: de que período ele é, se não é o do painel */
export const CartoesDeIndicadores = ({ indicadores }) => (indicadores.length ? (
  <ul className="mk-rel__indicadores" data-testid="relatorio-indicadores">
    {indicadores.map((i) => (
      <li key={i.id} className={i.acao ? "mk-pnl__comacao" : undefined}>
        {i.acao ? <div className="mk-pnl__ajustar">{i.acao}</div> : null}
        <span>{i.nome}</span>
        <div><b>{indicadorNaTela(i) || t("reports.semValor", "Sem dados")}</b><Variacao id={i.id} variacao={i.comparacao?.variacao_percentual} /></div>
        {i.quando ? <small>{i.quando}</small> : null}
        {(i.comparacao?.valor ?? null) !== null ? <small>{t("reports.antesValor", "Antes: {{valor}}", { valor: indicadorNaTela(i, i.comparacao.valor) })}</small> : null}
        {i.meta ? <small className={sentidoDaMeta(i) ? `mk-rel__var is-${sentidoDaMeta(i)}` : undefined}>{t("reports.metaValor", "Meta: {{valor}}", { valor: valorDoIndicador(i, "meta") })}</small> : null}
        {avisosDoIndicador(i).map((a) => <small key={a} className="mk-studio__nota">{a}</small>)}
      </li>
    ))}
  </ul>
) : null);

/** Embaixo da tabela: o que ficou fora da conta e o que não se soma. @param {{ resultado: any }} props */
export const NotasDoRelatorio = ({ resultado }) => {
  const notas = notasDoRelatorio(resultado);
  return notas.length ? <div data-testid="relatorio-notas">{notas.map((n) => <Nota key={n}>{n}</Nota>)}</div> : null;
};

/** O que foi escolhido, com o ✕. @param {{ nome: string, tirar: () => void, children?: React.ReactNode }} props */
export const Marca = ({ nome, tirar, children = null }) => (
  <span className="mk-rel__marca">{nome}{children}<button type="button" aria-label={t("reports.tirarNome", "Tirar {{nome}}", { nome })} onClick={tirar}><Tirar size={13} aria-hidden /></button></span>
);
