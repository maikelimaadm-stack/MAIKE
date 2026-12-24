import React from "react";
import B1Field, { B1_FIELD_CTL_CLS } from "@/components/cadastro/base1/B1Field";
import B1MultiSelecao from "@/components/cadastro/base1/B1MultiSelecao";
import { B1DatePicker } from "@/components/cadastro/base1/MgDatePicker";
import { CampoTexto } from "@/components/gestao/GestaoFormParts";
import { CampoNumero } from "@/components/financeiroGestao/CamposLancamento";
import { DE_LISTA, SEM_VALOR, camposComparaveis, camposParaEscolher, comparacaoDa, comparacoesDaTela, lerComparacao, regraNova, trocarOperador } from "@/domain/makAutomacoes/editor";
import { Escolha } from "./PecasDaAutomacao";
import { nomeDaOpcao, nomeDoOperador, nomeDoOperadorDeCampo } from "@/domain/makAutomacoes/palavras";
import { hojeNoFuso } from "@/lib/diaCivil";
import { lerNumeroLocal, paraTextoDeEdicao } from "@/lib/dinheiroDecimal";
import { t } from "@/lib/i18n";

/** Descem abaixo de zero no dia a dia: no celular, o teclado destes precisa ter o menos. */
const PODE_SER_NEGATIVO = /saldo|variacao|resultado|diferenca|ganho|anterior|^valor$|^faltam_/;
const SINAL = /^\s*[-−]/;
/**
 * Um número: guarda o que se digita e entrega o valor como a automação o guarda.
 * @param {{ label: string, valor: string, casas?: number, span?: number, testId?: string, comSinal?: boolean, teclado?: 'decimal'|'text', onChange: (v: string) => void }} props `comSinal`: aceita número negativo
 */
export function NumeroDaRegra({ label, valor, casas = 0, span = 4, testId = undefined, comSinal = false, teclado = "decimal", onChange }) {
  const deFora = /^-?\d+(\.\d+)?$/.test(valor) ? paraTextoDeEdicao(valor, undefined, { casasMin: 0, casasMax: casas }) : valor;
  const [digitado, setDigitado] = React.useState(/** @type {string|null} */ (null));
  const [aoEntrar, setAoEntrar] = React.useState("");
  const limites = { casas, inteiros: 12 };
  /** O leitor é o dos lançamentos, que não têm sinal. */
  const lido = (/** @type {string} */ v) => {
    const negativo = comSinal && SINAL.test(v);
    const r = lerNumeroLocal(negativo ? v.replace(SINAL, "") : v, undefined, limites);
    return !r.ok ? "" : negativo && r.valor !== "0" ? `-${r.valor}` : r.valor;
  };
  return (
    <CampoNumero
      label={label} span={span} testId={testId} locale={/** @type {any} */ (undefined)} limites={limites} value={digitado ?? deFora}
      teclado={teclado} onChange={(v) => { if (digitado === null) setAoEntrar(valor); setDigitado(v); onChange(lido(v)); }}
      // Onde o vazio não serve, ficou o último algarismo apagado: volta o número de antes.
      onSair={() => { if (digitado !== null && lido(digitado) === "" && valor !== "" && aoEntrar !== valor) onChange(aoEntrar); setDigitado(null); }}
    />
  );
}

const QUANDO = Object.freeze({
  hoje: () => t("automation.hoje", "Hoje"), daqui: () => t("automation.daquiAAlgunsDias", "Daqui a alguns dias"), ha: () => t("automation.haAlgunsDias", "Alguns dias atrás"), dia: () => t("automation.umaData", "Uma data"),
});
/** Data que anda com o calendário, ou um dia fixo. @param {{ valor: any, onChange: (v: any) => void }} props */
function DataDaRegra({ valor, onChange }) {
  const modo = typeof valor === "string" ? "dia" : !valor?.dias ? "hoje" : valor.dias > 0 ? "daqui" : "ha";
  const sinal = modo === "ha" ? -1 : 1;
  const escolher = (/** @type {string} */ m) => onChange(m === "dia" ? hojeNoFuso(undefined) : m === "hoje" ? { hoje: true } : { hoje: true, dias: m === "ha" ? -7 : 7 });
  return (
    <>
      <Escolha label={t("automation.valor", "Valor")} value={modo} onChange={escolher} span={modo === "hoje" ? 5 : 3} options={Object.entries(QUANDO).map(([value, nome]) => ({ value, label: nome() }))} />
      {modo === "dia" ? <B1Field label={t("common.data", "Data")} span={2}><B1DatePicker value={valor} onChange={(/** @type {string} */ v) => { if (v) onChange(v); }} className={B1_FIELD_CTL_CLS} /></B1Field> : null}
      {modo === "daqui" || modo === "ha" ? <NumeroDaRegra label={t("automation.dias", "Dias")} valor={String(Math.abs(valor.dias))} span={2} onChange={(v) => onChange(Number(v) > 0 && Number(v) <= 3660 ? { hoje: true, dias: Number(v) * sinal } : { hoje: true, dias: sinal })} /> : null}
    </>
  );
}

/** De um valor até outro, os dois valendo. @param {{ campo: any, valor: any, onChange: (v: string[]) => void }} props */
function Entre({ campo, valor, onChange }) {
  const [de, ate] = Array.isArray(valor) ? valor : ["", ""];
  const partes = /** @type {const} */ ([["de", t("reports.de", "De"), String(de ?? ""), (/** @type {string} */ v) => onChange([v, ate]), 2], ["ate", t("reports.ate", "Até"), String(ate ?? ""), (/** @type {string} */ v) => onChange([de, v]), 3]]);
  return partes.map(([id, rotulo, v, por, span]) => (campo.tipo === "data"
    ? <B1Field key={id} label={rotulo} span={span} hasValue={Boolean(v)}><B1DatePicker value={v} onChange={(/** @type {string} */ x) => { if (x) por(x); }} className={B1_FIELD_CTL_CLS} /></B1Field>
    : <NumeroDaRegra key={id} label={rotulo} valor={v} casas={campo.tipo === "inteiro" ? 0 : Math.min(campo.casas ?? 2, 4)} comSinal teclado={PODE_SER_NEGATIVO.test(campo.id) ? "text" : "decimal"} span={span} onChange={por} testId={`automacao-valor-${id}`} />));
}

/**
 * Uma condição: o campo, a comparação e o valor, com o controle que serve ao tipo do campo.
 * @param {{ regra: any, campos: readonly any[], onChange: (regra: any) => void }} props
 */
export default function CamposDaRegra({ regra, campos, onChange }) {
  const escolhas = camposParaEscolher(campos);
  const campo = escolhas.find((c) => c.id === regra.campo);
  const rotulo = t("automation.valor", "Valor");
  const por = (/** @type {any} */ valor) => onChange({ ...regra, valor });
  const opcoes = (campo?.opcoes ?? []).map((/** @type {string} */ o) => ({ value: o, label: nomeDaOpcao(o, campo) }));
  const { comCampo } = lerComparacao(comparacaoDa(regra));
  const comparar = (/** @type {string} */ qual) => {
    const nova = lerComparacao(qual);
    onChange(nova.comCampo ? { campo: regra.campo, op: nova.op, valor: comCampo ? regra.valor : { campo: camposComparaveis(regra.campo, campos)[0].id } } : trocarOperador(regra, nova.op, campo?.tipo));
  };
  const valor = () => {
    if (!campo || SEM_VALOR.includes(regra.op)) return null;
    if (comCampo) return <Escolha label={t("automation.outroCampo", "Outro campo")} value={regra.valor.campo} onChange={(id) => por({ campo: id })} span={5} options={camposComparaveis(regra.campo, campos).map((c) => ({ value: c.id, label: c.nome }))} />;
    if (regra.op === "entre") return <Entre campo={campo} valor={regra.valor} onChange={por} />;
    if (campo.tipo === "booleano") return <Escolha label={rotulo} value={regra.valor === false ? "nao" : "sim"} onChange={(v) => por(v === "sim")} span={5} options={[{ value: "sim", label: t("common.sim", "Sim") }, { value: "nao", label: t("common.nao", "Não") }]} />;
    if (campo.tipo === "data") return <DataDaRegra valor={regra.valor} onChange={por} />;
    if (DE_LISTA.includes(regra.op)) return <B1Field label={rotulo} span={5} hasValue={Boolean(regra.valor?.length)}><B1MultiSelecao maiusculas={false} rotulo={rotulo} opcoes={opcoes} valor={regra.valor ?? []} onChange={por} /></B1Field>;
    if (campo.tipo === "opcao") return <Escolha label={rotulo} value={regra.valor ?? ""} onChange={por} span={5} options={opcoes} />;
    if (campo.tipo === "inteiro" || campo.tipo === "decimal") return <NumeroDaRegra label={rotulo} valor={String(regra.valor ?? "")} casas={campo.tipo === "inteiro" ? 0 : Math.min(campo.casas ?? 2, 4)} comSinal teclado={PODE_SER_NEGATIVO.test(campo.id) ? "text" : "decimal"} span={5} onChange={por} testId="automacao-valor" />;
    return <CampoTexto label={rotulo} value={String(regra.valor ?? "")} onChange={por} span={5} keepCase maxLength={120} testId="automacao-valor" />;
  };
  return (
    <>
      <Escolha label={t("automation.campo", "Campo")} value={regra.campo ?? ""} onChange={(id) => onChange(regraNova(/** @type {any} */ (escolhas.find((c) => c.id === id))))} span={4} options={escolhas.map((c) => ({ value: c.id, label: c.nome }))} />
      <Escolha label={t("automation.comparacao", "Comparação")} value={comparacaoDa(regra)} onChange={comparar} span={3} options={(campo ? comparacoesDaTela(campo.id, campos) : [regra.op]).map((x) => { const c = lerComparacao(x); return { value: x, label: (c.comCampo ? nomeDoOperadorDeCampo : nomeDoOperador)(c.op, campo?.tipo ?? "texto") }; })} />
      {valor()}
    </>
  );
}
