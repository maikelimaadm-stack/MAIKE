import React from "react";
import { CampoSelect } from "@/components/gestao/GestaoFormParts";
import { CampoNumero } from "@/components/financeiroGestao/CamposLancamento";
import { INTEIROS_NA_TELA, condicaoEscolhida, operadoresDoCampo, semValor } from "@/domain/makStudio/montagem";
import { lerNumeroLocal } from "@/lib/dinheiroDecimal";
import { t } from "@/lib/i18n";
import { casasDoCampo, tipoDe } from "../../../compartilhado/makStudio/tipos.js";

/** @typedef {{ campo: string, op: string, valor: string }} Escolha `valor` como está na tela */
const limitesDe = (/** @type {Record<string, any>|undefined} */ c) => ({ casas: c ? casasDoCampo(/** @type {any} */ (c)) : 2, inteiros: INTEIROS_NA_TELA });

/** A condição pronta para guardar, ou `null` se falta escolher alguma coisa. @param {Escolha} f @param {ReadonlyArray<Record<string, any>>} campos */
export const condicaoPronta = (f, campos) => {
  const c = campos.find((x) => x.id === f.campo);
  if (!c || !f.op) return null;
  if (semValor(f.op)) return condicaoEscolhida(f, campos);
  if (tipoDe(c.tipo)?.base !== "numero") return f.valor ? condicaoEscolhida(f, campos) : null;
  const n = lerNumeroLocal(f.valor, undefined, limitesDe(c));
  return n.ok ? condicaoEscolhida({ ...f, valor: n.valor }, campos) : null;
};

/**
 * "Só quando Tipo for Diesel": o campo de que depende, a comparação e o valor.
 * @param {{ escolha: Escolha, campos: ReadonlyArray<Record<string, any>>, aoMudar: (e: Escolha) => void }} props
 */
export default function CondicaoDoCampo({ escolha, campos, aoMudar }) {
  const c = campos.find((x) => x.id === escolha.campo);
  const base = tipoDe(c?.tipo)?.base;
  const operadores = operadoresDoCampo(c);
  const opcoes = base === "logico" ? [{ value: "sim", label: t("common.sim", "Sim") }, { value: "nao", label: t("common.nao", "Não") }]
    : (c?.opcoes ?? []).filter((/** @type {any} */ o) => o.inativa !== true || o.id === escolha.valor).map((/** @type {any} */ o) => ({ value: o.id, label: o.rotulo }));
  const comValor = Boolean(c) && !semValor(escolha.op);
  return (
    <>
      <CampoSelect label={t("studio.quandoOCampo", "Quando o campo")} value={escolha.campo} onChange={(/** @type {string} */ v) => aoMudar({ campo: v, op: operadoresDoCampo(campos.find((x) => x.id === v))[0]?.value ?? "", valor: "" })} options={campos.map((x) => ({ value: x.id, label: x.rotulo }))} placeholder={t("studio.escolha", "Escolha")} required span={12} />
      {operadores.length > 1 ? <CampoSelect label={t("studio.comparacao", "Comparação")} value={escolha.op} onChange={(/** @type {string} */ v) => aoMudar({ ...escolha, op: v, valor: semValor(v) ? "" : escolha.valor })} options={operadores} span={12} /> : null}
      {comValor && base === "numero" ? <CampoNumero label={t("studio.valor", "Valor")} value={escolha.valor} onChange={(/** @type {string} */ v) => aoMudar({ ...escolha, valor: v })} locale={/** @type {any} */ (undefined)} limites={limitesDe(c)} required span={12} testId="studio-condicao-valor" />
        : comValor ? <CampoSelect label={t("studio.valor", "Valor")} value={escolha.valor} onChange={(/** @type {string} */ v) => aoMudar({ ...escolha, valor: v })} options={opcoes} placeholder={t("studio.escolha", "Escolha")} required span={12} /> : null}
    </>
  );
}
