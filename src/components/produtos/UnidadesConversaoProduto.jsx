import React from "react";
import { Plus, Trash2 } from "lucide-react";
import B1Field, { B1_FIELD_CTL_CLS } from "@/components/cadastro/base1/B1Field";
import { B1ChaveRow } from "@/components/cadastro/base1/Base1Ui";
import B1Select from "@/components/cadastro/base1/B1Select";
import { parseDecimalPtBR } from "@/domain/numeroPtBR";
import { B1BotaoDeApoio } from "@/components/cadastro/base1/B1Linha";
import { decimalNoCampo, numeroNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

/**
 * D-PROD-288 — seção "Conversão de unidades" do cadastro do produto: a lista de unidades de conversão da unidade de estoque.
 * Cada linha: unidade (sigla), Multiplica/Divide, fator, uso em compra e em saída, e a prévia em linguagem simples
 * ("1 SACO = 25 KG"). O servidor confere de novo (sigla, fator > 0, divide ≤ 10000, nunca a unidade de estoque);
 * unidade já usada em lançamento, tirada da lista, fica desativada em vez de apagada.
 * D-PROD-371: a unidade de estoque é a do cadastro (KG, L, SC, UN...). KG, L e UN podem ser conversão; só KG ↔ L não.
 */

/** KG ↔ L nunca (o mesmo motivo `conversao_kg_l` do servidor). @param {string} sigla @param {string} unidadeEstoque */
const cruzaKgL = (sigla, unidadeEstoque) => (sigla === "KG" && unidadeEstoque === "L") || (sigla === "L" && unidadeEstoque === "KG");
const FATOR_DIVIDE_MAXIMO = 10000;

/** @param {any} produto */
export const linhasIniciaisConversao = (produto) =>
  (Array.isArray(produto?.unidades_conversao) ? produto.unidades_conversao : []).map((c) => ({
    id: c.id ?? null,
    sigla: String(c.sigla ?? ""),
    operacao: c.operacao === "DIVIDE" ? "DIVIDE" : "MULTIPLICA",
    fator: c.fator == null ? "" : decimalNoCampo(Number(c.fator)),
    uso_compra: c.uso_compra !== false,
    uso_venda: c.uso_venda !== false,
    codigo_barras: c.codigo_barras ?? "",
    ativa: c.ativa !== false,
  }));

const novaLinha = () => ({ id: null, sigla: "", operacao: "MULTIPLICA", fator: "", uso_compra: true, uso_venda: true, codigo_barras: "", ativa: true });

/** Fator digitado (pt-BR) → número, ou null. @param {unknown} v */
const lerFator = (v) => {
  const n = typeof v === "number" ? v : parseDecimalPtBR(String(v ?? ""));
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** "1 SACO = 25 KG" / "1 G = 0,001 KG"; vazio sem sigla ou fator. @param {any} l @param {string} unidadeEstoque */
export const previaDaConversao = (l, unidadeEstoque) => {
  const sigla = String(l?.sigla ?? "").trim().toUpperCase();
  const fator = lerFator(l?.fator);
  if (!sigla || !fator) return "";
  const um = l.operacao === "DIVIDE" ? 1 / fator : fator;
  return `1 ${sigla} = ${numeroNaTela(um, { maximumFractionDigits: 6 })} ${unidadeEstoque}`;
};

/** Erros por linha: `{ "0.sigla": "...", ... }`. @param {any[]} linhas @param {string} unidadeEstoque */
export const errosDasConversoes = (linhas, unidadeEstoque) => {
  /** @type {Record<string, string>} */
  const erros = {};
  const vistas = new Set();
  (linhas ?? []).forEach((l, i) => {
    const sigla = String(l?.sigla ?? "").trim().toUpperCase();
    if (!sigla && !String(l?.fator ?? "").trim()) return; // linha vazia: ignorada no envio
    if (!sigla) erros[`${i}.sigla`] = t("inventory.informeAUnidade", "Informe a unidade");
    else if (sigla.length > 8) erros[`${i}.sigla`] = t("inventory.noMaximo8Caracteres", "No máximo 8 caracteres");
    else if (sigla === unidadeEstoque) erros[`${i}.sigla`] = t("inventory.naoPodeSerAUnidadeDeEstoque", "Não pode ser a unidade de estoque ({{unidadeEstoque}})", { unidadeEstoque });
    else if (cruzaKgL(sigla, unidadeEstoque)) erros[`${i}.sigla`] = t("inventory.conversaoEntreKgELNaoE", "Conversão entre KG e L não é permitida");
    else if (vistas.has(sigla)) erros[`${i}.sigla`] = t("inventory.unidadeRepetida", "Unidade repetida");
    vistas.add(sigla);
    const fator = lerFator(l?.fator);
    if (!fator) erros[`${i}.fator`] = t("inventory.fatorMaiorQueZero", "Fator maior que zero");
    else if (l.operacao === "DIVIDE" && fator > FATOR_DIVIDE_MAXIMO) erros[`${i}.fator`] = t("inventory.noDivideAte", "No \"divide\", até {{maximo}}", { maximo: numeroNaTela(FATOR_DIVIDE_MAXIMO) });
    if (l?.uso_compra === false && l?.uso_venda === false) erros[`${i}.uso`] = t("inventory.marqueCompraOuSaida", "Marque compra ou saída");
  });
  return erros;
};

/**
 * @param {{ linhas: any[], onChange: (l: any[]) => void, unidadeEstoque: string, readOnly?: boolean, disabled?: boolean,
 *   mostrarErros?: boolean }} props
 */
export default function UnidadesConversaoProduto({ linhas, onChange, unidadeEstoque, readOnly = false, disabled = false, mostrarErros = false }) {
  const erros = mostrarErros ? errosDasConversoes(linhas, unidadeEstoque) : {};
  const mudar = (i, patch) => onChange(linhas.map((l, k) => (k === i ? { ...l, ...patch } : l)));
  const bloqueado = readOnly || disabled;
  return (
    <section className="col-span-12 min-w-0" data-testid="produto-unidades-conversao" aria-label={t("inventory.conversaoDeUnidades", "Conversão de unidades")}>
      <p className="mb-2 text-[12px] text-[var(--ds-texto-2)]">
        {t("inventory.saldoECustoFicamSempreEm", "Saldo e custo ficam sempre em")} <strong>{unidadeEstoque}</strong>{t("inventory.aquiVoceCadastraAsOutrasUnidadesUsadas", ". Aqui você cadastra as outras unidades usadas nos lançamentos, por exemplo SACO que multiplica 25 (1 SACO = 25 KG) num produto em KG, ou KG que divide 25 (1 KG = 0,04 SC) num produto em SC.")}
      </p>
      {linhas.length === 0 ? (
        <p className="mb-2 text-[12px] text-[var(--ds-texto-2)]" data-testid="produto-unidades-vazio">{t("inventory.nenhumaUnidadeDeConversao", "Nenhuma unidade de conversão.")}</p>
      ) : null}
      <ul className="flex flex-col gap-3">
        {linhas.map((l, i) => {
          const previa = previaDaConversao(l, unidadeEstoque);
          const e = (/** @type {string} */ c) => erros[`${i}.${c}`];
          return (
            <li key={l.id ?? `nova-${i}`} className="rounded-[10px] border border-[var(--mg-border,#e2e8f0)] p-3" data-testid={`produto-unidade-${i}`}>
              <div className="mg-b1-form-grid w-full min-w-0">
                <B1Field label={t("common.unidade", "Unidade")} span={3} required hasValue={Boolean(l.sigla)} locked={readOnly} disabled={disabled} error={e("sigla")}>
                  <input
                    type="text"
                    value={l.sigla}
                    maxLength={8}
                    onChange={(ev) => mudar(i, { sigla: ev.target.value.toUpperCase() })}
                    placeholder={t("inventory.saco", "Saco")}
                    className={`${B1_FIELD_CTL_CLS} uppercase`}
                    readOnly={bloqueado}
                    aria-invalid={Boolean(e("sigla"))}
                    aria-label={t("inventory.unidade", "Unidade {{i}}", { i: i + 1 })}
                    data-testid={`produto-unidade-${i}-sigla`}
                  />
                </B1Field>
                <B1Field label={t("inventory.conta", "Conta")} span={3} hasValue locked={readOnly} disabled={disabled}>
                  <B1Select
                    value={l.operacao}
                    onChange={(ev) => mudar(i, { operacao: ev.target.value })}
                    className={B1_FIELD_CTL_CLS}
                    disabled={bloqueado}
                    aria-label={t("inventory.multiplicaOuDivideUnidade", "Multiplica ou divide (unidade {{i}})", { i: i + 1 })}
                    data-testid={`produto-unidade-${i}-operacao`}
                  >
                    <option value="MULTIPLICA">{t("inventory.multiplica", "Multiplica")}</option>
                    <option value="DIVIDE">{t("inventory.divide", "Divide")}</option>
                  </B1Select>
                </B1Field>
                <B1Field label={t("inventory.fator2", "Fator")} span={2} required hasValue={Boolean(String(l.fator ?? "").trim())} locked={readOnly} disabled={disabled} error={e("fator")} fieldClassName="b1-campo--num">
                  <input
                    type="text"
                    inputMode="decimal"
                    value={l.fator}
                    onChange={(ev) => mudar(i, { fator: ev.target.value.replace(/[^0-9.,]/g, "") })}
                    placeholder="25"
                    className={`${B1_FIELD_CTL_CLS} text-right tabular-nums`}
                    readOnly={bloqueado}
                    aria-invalid={Boolean(e("fator"))}
                    aria-label={t("inventory.fator", "Fator {{i}}", { i: i + 1 })}
                    data-testid={`produto-unidade-${i}-fator`}
                  />
                </B1Field>
                <B1ChaveRow
                  label={t("inventory.compra", "Compra")}
                  span={2}
                  checked={l.uso_compra !== false}
                  onChange={bloqueado ? undefined : (v) => mudar(i, { uso_compra: v })}
                  disabled={bloqueado}
                  ariaLabel={t("inventory.usarAUnidadeNaCompra", "Usar a unidade {{i}} na compra", { i: i + 1 })}
                  dataField={`produto-unidade-${i}-compra`}
                />
                <B1ChaveRow
                  label={t("inventory.saida", "Saída")}
                  span={2}
                  checked={l.uso_venda !== false}
                  onChange={bloqueado ? undefined : (v) => mudar(i, { uso_venda: v })}
                  disabled={bloqueado}
                  ariaLabel={t("inventory.usarAUnidadeNaSaida", "Usar a unidade {{i}} na saída", { i: i + 1 })}
                  dataField={`produto-unidade-${i}-saida`}
                />
              </div>
              {e("uso") ? <p className="mt-1 text-[12px] text-red-700" role="alert">{e("uso")}</p> : null}
              <div className="mt-2 flex items-center justify-between gap-2">
                <p className="min-w-0 text-[13px] font-semibold text-[var(--mg-text,#0f172a)]" role="status" data-testid={`produto-unidade-${i}-previa`}>
                  {previa || "—"}
                  {l.ativa === false ? <span className="ml-2 font-normal text-[var(--ds-aviso-texto)]">{t("inventory.desativadaJaUsadaEmLancamento", "(desativada: já usada em lançamento)")}</span> : null}
                </p>
                {!bloqueado ? (
                  <button type="button" className="tb-btn" onClick={() => onChange(linhas.filter((_, k) => k !== i))} aria-label={t("inventory.removerAUnidade", "Remover a unidade {{i}}", { i: i + 1 })} data-testid={`produto-unidade-${i}-remover`}>
                    <Trash2 size={14} aria-hidden /> {t("common.remover", "Remover")}
                  </button>
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      {!bloqueado ? (
        <B1BotaoDeApoio
          rotulo={t("inventory.adicionarUnidade", "Adicionar unidade")} onClick={() => onChange([...linhas, novaLinha()])} comMais testId="produto-unidade-adicionar"
          noComputador={
            <button type="button" className="tb-btn mt-2" onClick={() => onChange([...linhas, novaLinha()])} data-testid="produto-unidade-adicionar">
              <Plus size={14} aria-hidden /> {t("inventory.adicionarUnidade", "Adicionar unidade")}
            </button>
          }
        />
      ) : null}
    </section>
  );
}
