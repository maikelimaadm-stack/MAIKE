import React from "react";
import { CampoSelect } from "@/components/gestao/GestaoFormParts";
import { CampoNumero } from "@/components/financeiroGestao/CamposLancamento";
import { Botao, Nota } from "./PecasDoStudio";
import { CASAS_DA_CONTA, INTEIROS_NA_TELA, LIMITE_DE_PARCELAS, arvoreDaConta, contaEmPalavras } from "@/domain/makStudio/montagem";
import { lerNumeroLocal } from "@/lib/dinheiroDecimal";
import { t } from "@/lib/i18n";

const UM_NUMERO = "#numero";
const LIMITES_DO_NUMERO = { casas: CASAS_DA_CONTA, inteiros: INTEIROS_NA_TELA };
/** O número escrito, com ponto, ou "" enquanto não serve. @param {string} texto */
const lido = (texto) => { const r = lerNumeroLocal(texto, undefined, LIMITES_DO_NUMERO); return r.ok ? r.valor : ""; };
/** @typedef {{ sinal: string, campo: string, numero: string }} ParcelaNaTela `numero` como foi digitado; `campo` = "#numero" quando é um número escrito */

/** As parcelas prontas para o motor, ou `null` se falta escolher alguma. @param {readonly ParcelaNaTela[]} parcelas */
export const contaPronta = (parcelas) => {
  const prontas = parcelas.map((p) => (p.campo === UM_NUMERO ? { ...p, campo: "", numero: lido(p.numero) } : { ...p, numero: "" }));
  return prontas.every((p) => p.campo || p.numero) ? prontas : null;
};
/** @param {readonly import("@/domain/makStudio/montagem").Parcela[]} parcelas @param {(n: string) => string} escrever @returns {ParcelaNaTela[]} */
export const contaNaTela = (parcelas, escrever) => parcelas.map((p) => (p.campo || !p.numero ? p : { ...p, campo: UM_NUMERO, numero: escrever(p.numero) }));

/**
 * A conta de um campo, uma parcela embaixo da outra, e como ela se lê.
 * @param {{ parcelas: ParcelaNaTela[], campos: ReadonlyArray<Record<string, any>>, aoMudar: (p: ParcelaNaTela[]) => void }} props
 */
export default function ContaDoCampo({ parcelas, campos, aoMudar }) {
  const opcoes = [...campos.map((c) => ({ value: c.id, label: c.rotulo })), { value: UM_NUMERO, label: t("studio.umNumero", "Um número fixo") }];
  const sinais = [
    { value: "multiplicar", label: t("studio.vezes", "× vezes") }, { value: "dividir", label: t("studio.divididoPor", "÷ dividido por") },
    { value: "somar", label: t("studio.mais", "+ mais") }, { value: "subtrair", label: t("studio.menos", "− menos") },
  ];
  const por = (/** @type {number} */ i, /** @type {Partial<ParcelaNaTela>} */ dados) => aoMudar(parcelas.map((p, n) => (n === i ? { ...p, ...dados } : p)));
  const pronta = contaPronta(parcelas);
  return (
    <>
      {parcelas.map((p, i) => (
        <React.Fragment key={i}>
          {i ? <CampoSelect label={t("studio.sinal", "Conta")} value={p.sinal} onChange={(/** @type {string} */ v) => por(i, { sinal: v })} options={sinais} span={12} /> : null}
          <CampoSelect label={i ? t("studio.valorDaConta", "Valor {{n}}", { n: i + 1 }) : t("studio.primeiroValor", "Primeiro valor")} value={p.campo} onChange={(/** @type {string} */ v) => por(i, { campo: v, numero: "" })} options={opcoes} placeholder={t("studio.escolha", "Escolha")} required span={12} />
          {p.campo === UM_NUMERO ? <CampoNumero label={t("studio.numero", "Número")} value={p.numero} onChange={(/** @type {string} */ v) => por(i, { numero: v })} locale={/** @type {any} */ (undefined)} limites={LIMITES_DO_NUMERO} required span={12} /> : null}
        </React.Fragment>
      ))}
      <div className="mk-studio__conta" style={{ gridColumn: "1 / -1" }}>
        <Nota>{pronta ? `= ${contaEmPalavras(arvoreDaConta(pronta), campos)}` : t("studio.escolhaOsValores", "Escolha os valores para ver a conta.")}</Nota>
        <div className="mk-studio__conta-acoes">
          {parcelas.length > 2 ? <Botao rotulo={t("studio.tirarOUltimo", "Tirar o último")} onClick={() => aoMudar(parcelas.slice(0, -1))} /> : null}
          {parcelas.length < LIMITE_DE_PARCELAS ? <Botao comMais rotulo={t("studio.maisUmValor", "Mais um valor")} onClick={() => aoMudar([...parcelas, { sinal: "multiplicar", campo: "", numero: "" }])} testId="studio-conta-mais" /> : null}
        </div>
      </div>
    </>
  );
}
