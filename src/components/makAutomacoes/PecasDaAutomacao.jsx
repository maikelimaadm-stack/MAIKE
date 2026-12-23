import React from "react";
import B1Field, { B1_FIELD_CTL_CLS } from "@/components/cadastro/base1/B1Field";
import B1Select from "@/components/cadastro/base1/B1Select";
import { useCelular } from "@/components/common/MobileSheet";
import { Selo } from "@/components/financeiroGestao/ConsultaLancamento";
import { ROTULO_DA_SITUACAO } from "@/domain/makAutomacoes/palavras";

/** A cor vem dos selos que o sistema já tem. */
const COR = Object.freeze({ ligada: "CONFIRMADO", desligada: "RASCUNHO", parou: "VENCIDO", rascunho: "RASCUNHO", fora: "EXCLUIDO" });
/** @param {{ situacao: import("@/domain/makAutomacoes/palavras").SituacaoDaAutomacao }} props */
export const SeloDaAutomacao = ({ situacao }) => <Selo status={COR[situacao]} rotulo={ROTULO_DA_SITUACAO[situacao]} testId="automacao-situacao" />;

/**
 * Um passo de montar: cartão com o número no computador; no celular, o título e o cartão do modelo de linhas.
 * @param {{ numero: number, titulo: string, nota?: string, lado?: React.ReactNode, depois?: React.ReactNode, testId: string, children: React.ReactNode }} props
 *   `lado`: a escolha do computador, à direita do título; `depois`: o que fica fora da grade de campos
 */
export function Etapa({ numero, titulo, nota = "", lado = null, depois = null, testId, children }) {
  const celular = useCelular();
  const cabeca = <><span className="mk-aut__numero" aria-hidden>{numero}</span><span>{titulo}</span></>;
  if (celular) {
    return (
      <section className="mk-aut__etapa" data-testid={testId}>
        <h3 className="b1l-secao"><span className="mk-aut__titulo">{cabeca}</span></h3>
        <div className="b1l-grupo">{children}</div>
        {depois}
      </section>
    );
  }
  return (
    <section className="mk-studio__cartao" data-testid={testId}>
      <div className="mk-studio__cab">
        <h3 className="mk-aut__titulo">{cabeca}{nota ? <small>{nota}</small> : null}</h3>
        {lado}
      </div>
      <Campos>{children}</Campos>
      {depois}
    </section>
  );
}

/**
 * Uma escolha do sistema, com as palavras como elas são: aqui os valores formam uma frase.
 * @param {{ label: string, value: string, onChange: (v: string) => void, options: ReadonlyArray<{ value: string, label: string }>, required?: boolean, span?: number }} props
 */
export function Escolha({ label, value, onChange, options, required = false, span = 6 }) {
  return (
    <B1Field label={label} required={required} span={span} hasValue={Boolean(value)}>
      <B1Select aria-label={label} value={value ?? ""} onChange={(/** @type {any} */ e) => onChange(e.target.value)} className={B1_FIELD_CTL_CLS.replace(" uppercase", " normal-case")} semOpcaoVazia>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </B1Select>
    </B1Field>
  );
}

/** Os campos em doze colunas, com a largura que cada um pede. O Base1 dá uma coluna por filho: aqui o filho é um só. @param {{ children: React.ReactNode }} props */
export const Campos = ({ children }) => <div className="b1 mg-b1-form-grid mk-aut__campos"><div className="mk-aut__grade">{children}</div></div>;

/** A escolha entre dois jeitos, no alto do cartão. @param {{ rotulo: string, opcoes: Array<{ value: string, label: string, desligada?: string }>, value: string, onChange: (v: string) => void, testId: string }} props `desligada`: por que não dá */
export function Segmento({ rotulo, opcoes, value, onChange, testId }) {
  return (
    <div role="radiogroup" aria-label={rotulo} className="ds-segmentado" data-testid={testId}>
      {opcoes.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={o.value === value} disabled={Boolean(o.desligada)} title={o.desligada || undefined} onClick={() => { if (o.value !== value) onChange(o.value); }} className="min-h-9 min-w-0 flex-auto truncate px-3 text-[13px] font-medium disabled:opacity-50">
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Rótulo e valor, um por linha. @param {{ linhas: ReadonlyArray<{ rotulo: string, valor: string }>, testId?: string }} props */
export const Resumo = ({ linhas, testId = undefined }) => (
  <dl className="mk-aut__resumo" data-testid={testId}>
    {linhas.map((l, i) => <div key={i}><dt>{l.rotulo}</dt><dd>{l.valor}</dd></div>)}
  </dl>
);
