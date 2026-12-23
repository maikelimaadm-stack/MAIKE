import React, { useState } from "react";
import { Loader2, Plus, Trash2 } from "lucide-react";
import EntradaDecimal from "@/components/common/EntradaDecimal";
import B1Select from "@/components/cadastro/base1/B1Select";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import B1Field, { B1_FIELD_CTL_CLS, DENSIDADE_BASE1 } from "@/components/cadastro/base1/B1Field";
import { useCelular } from "@/components/common/MobileSheet";
import { BOTAO_TOQUE, formatarHectares } from "@/components/processos-area/opcoesProcessoArea";
import { opcoesDeUnidadeDoProduto, trocarUnidade, unidadeDaDose, unidadeInicialDoProduto } from "@/components/processos-area/unidadesDoProcesso";
import { B1BotaoDeApoio } from "@/components/cadastro/base1/B1Linha";
import { decimalNoCampo, digitadoComVirgula, numeroNaTela } from "@/lib/regional/formato";
import { t, tn } from "@/lib/i18n";

/**
 * Produtos previstos de uma etapa do planejamento (produto + dose por ha). O modelo de processo é só a atividade: os
 * produtos previstos são digitados aqui, no "Novo" (valem para todas as áreas escolhidas) e depois, etapa a etapa, no
 * detalhe (troca a lista inteira). O total previsto (dose × área trabalhada) é só leitura.
 */

/** No máximo 20 produtos previstos por etapa (o servidor confere de novo). */
export const PRODUTOS_PREVISTOS_MAX = 20;

const BOTAO = `tb-btn ${BOTAO_TOQUE}`;
const CTL_NUMERO = `${B1_FIELD_CTL_CLS} text-center tabular-nums`;
/** Dose digitada: maior que zero, até 10 dígitos inteiros e 4 casas (vírgula pt-BR). */
const PADRAO_DOSE = /^\d{1,10}(,\d{1,4})?$/;

/** Uma chave nova por linha (a lista muda de tamanho). */
let contadorLinhas = 0;
const novaChave = () => {
  contadorLinhas += 1;
  return `linha-previsto-${contadorLinhas}`;
};

/** Número pt-BR com até 4 casas; sem número, "". @param {unknown} n */
export const numeroPrevisto = (n) =>
  n === null || n === undefined || n === "" || !Number.isFinite(Number(n))
    ? ""
    : numeroNaTela(Number(n), { maximumFractionDigits: 4 });

/** "2,5" → 2.5; inválido ou ≤ 0, null. @param {unknown} texto */
export const doseDoTexto = (texto) => {
  const limpo = digitadoComVirgula(String(texto ?? "").trim());
  if (!PADRAO_DOSE.test(limpo)) return null;
  const n = Number(limpo.replace(",", "."));
  return n > 0 ? n : null;
};

/**
 * O total previsto: dose × ha. Sem dose ou sem ha, null.
 * @param {unknown} dose @param {unknown} ha
 */
export const totalPrevisto = (dose, ha) => {
  const d = Number(dose);
  const h = Number(ha);
  if (!Number.isFinite(d) || d <= 0 || !Number.isFinite(h) || h <= 0) return null;
  return Math.round(d * h * 10000) / 10000;
};

/** "120 KG"; sem conta, "—". @param {unknown} dose @param {unknown} ha @param {string} unidade */
export const textoDoTotalPrevisto = (dose, ha, unidade) => {
  const t = totalPrevisto(dose, ha);
  return t === null ? "—" : `${numeroPrevisto(t)} ${unidade || "KG"}`;
};

/** As linhas do editor a partir dos produtos previstos gravados na etapa. @param {any[]} previstos */
export const linhasDosPrevistos = (previstos) =>
  (Array.isArray(previstos) ? previstos : []).map((p) => ({
    chave: novaChave(),
    produto_id: String(p?.produto_id ?? ""),
    produto_nome: p?.produto_nome || "",
    unidade: p?.unidade || "KG",
    // O campo leva o decimal da empresa, sem milhar: apagar o ponto do número formatado fazia 2.5 virar 25 (EUA).
    dose: numeroPrevisto(p?.dose_por_ha) === "" ? "" : decimalNoCampo(Number(Number(p?.dose_por_ha).toFixed(4))),
  }));

/**
 * Confere as linhas (produto escolhido, uma vez só, dose maior que zero com até 4 casas). Devolve as marcas dos campos
 * com problema (`<prefixo>.<k>.produto` / `.dose`).
 * @param {any[]} linhas @param {string} prefixo
 */
export const faltandoNasLinhas = (linhas, prefixo) => {
  const faltando = [];
  const vistos = new Set();
  linhas.forEach((l, k) => {
    if (!l.produto_id || vistos.has(String(l.produto_id))) faltando.push(`${prefixo}.${k}.produto`);
    if (l.produto_id) vistos.add(String(l.produto_id));
    if (doseDoTexto(l.dose) === null) faltando.push(`${prefixo}.${k}.dose`);
  });
  return faltando;
};

/**
 * O corpo de uma linha: produto, dose em texto ("2,5" → o envio troca a vírgula) e a unidade da dose (a de estoque ou
 * uma conversão do produto; o servidor confere). @param {any} l
 */
export const linhaDeEnvio = (l) => ({ produto_id: String(l.produto_id), dose_por_ha: String(l.dose).trim(), ...(l.unidade ? { unidade: String(l.unidade) } : {}) });

/**
 * O editor das linhas de produtos previstos de uma etapa: Produto (da fazenda), Dose/ha e o Total previsto (só leitura,
 * dose × ha). "Adicionar produto" põe uma linha vazia.
 *
 * @param {{
 *   linhas: any[], onChange: (linhas: any[]) => void, produtosDaFazenda?: any[], hectares?: number|null,
 *   rotuloTotal?: string, enviando?: boolean, invalidos?: string[], prefixo: string, testId: string,
 * }} props `hectares`: a área trabalhada da conta (com várias áreas, a soma); `rotuloTotal`: o rótulo da coluna.
 */
export function EditorProdutosPrevistos({
  linhas,
  onChange,
  produtosDaFazenda = [],
  hectares = null,
  rotuloTotal = t("inventory.totalPrevisto", "Total previsto"),
  enviando = false,
  invalidos = [],
  prefixo,
  testId,
}) {
  const porId = new Map(produtosDaFazenda.map((p) => [String(p.id), p]));
  /** @param {number} k @param {Record<string, any>} patch */
  const mudar = (k, patch) => onChange(linhas.map((l, j) => (j === k ? { ...l, ...patch } : l)));
  return (
    <div className="min-w-0" data-testid={testId}>
      {linhas.length === 0 ? (
        <p className="text-[12px] text-[var(--mg-text-2,#475569)]" data-testid={`${testId}-vazio`}>
          {t("inventory.nenhumProdutoPrevisto", "Nenhum produto previsto.")}
        </p>
      ) : (
        <div className="space-y-2">
          {linhas.map((l, k) => {
            const opcao = porId.get(String(l.produto_id));
            // A unidade da dose escolhida em lista: a de estoque e as conversões do produto (unidadesDoProcesso.js).
            const unidade = unidadeDaDose(l.unidade || opcao?.unidade_estoque, opcao);
            const unidades = opcoesDeUnidadeDoProduto(opcao, unidade);
            const opcoes = produtosDaFazenda.map((p) => ({ value: String(p.id), label: String(p.nome || "").toUpperCase() }));
            // O produto já previsto que não está nas opções (inativo hoje) continua na lista com o nome gravado.
            if (l.produto_id && !opcao) opcoes.unshift({ value: String(l.produto_id), label: String(l.produto_nome || "PRODUTO").toUpperCase() });
            const dose = doseDoTexto(l.dose);
            return (
              <div
                key={l.chave}
                className="grid grid-cols-12 items-start gap-2 rounded-lg border border-[var(--mg-divider,#cbd5e1)] p-2"
                data-testid={`${testId}-${k}`}
              >
                <B1Field
                  label={t("inventory.produto", "Produto")}
                  required
                  span={12}
                  hasValue={Boolean(l.produto_id)}
                  disabled={enviando}
                  error={invalidos.includes(`${prefixo}.${k}.produto`) ? t("activities.escolhaOProdutoUmaVezSo", "Escolha o produto (uma vez só)") : undefined}
                >
                  <B1Select
                    value={l.produto_id}
                    onChange={(e) => {
                      const p = porId.get(e.target.value);
                      mudar(k, { produto_id: e.target.value, produto_nome: p?.nome || "", unidade: unidadeInicialDoProduto(p) });
                    }}
                    className={B1_FIELD_CTL_CLS}
                    aria-label={t("inventory.produtoPrevisto", "Produto previsto {{k}}", { k: k + 1 })}
                    pesquisa="sempre"
                    maiusculas
                    disabled={enviando}
                  >
                    <option value="">{t("common.selecione", "Selecione")}</option>
                    {opcoes.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </B1Select>
                </B1Field>
                <B1Field label={t("common.unidade", "Unidade")} required span={12} hasValue={Boolean(unidade)} disabled={enviando || !opcao || unidades.length <= 1}>
                  <B1Select
                    value={unidade}
                    onChange={(e) => mudar(k, { unidade: e.target.value, dose: trocarUnidade(l.dose, opcao, unidade, e.target.value) })}
                    className={B1_FIELD_CTL_CLS}
                    aria-label={t("inventory.unidadeDoProdutoPrevisto", "Unidade do produto previsto {{k}}", { k: k + 1 })}
                    disabled={enviando || !opcao || unidades.length <= 1}
                    data-testid={`${testId}-${k}-unidade`}
                  >
                    {unidades.map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                  </B1Select>
                </B1Field>
                <B1Field
                  label={t("inventory.doseHa", "Dose ({{unidade}}/ha)", { unidade })}
                  required
                  span={5}
                  hasValue={Boolean(l.dose)}
                  disabled={enviando}
                  error={invalidos.includes(`${prefixo}.${k}.dose`) ? t("activities.maiorQueZeroAte4Casas", "Maior que zero, até 4 casas") : undefined}
                >
                  <EntradaDecimal
                    valor={l.dose}
                    onMudar={(v) => mudar(k, { dose: v })}
                    className={CTL_NUMERO}
                    disabled={enviando}
                    autoComplete="off"
                    aria-label={t("inventory.doseDoProdutoPrevistoHa", "Dose do produto previsto {{k}} ({{unidade}}/ha)", { k: k + 1, unidade })}
                    data-testid={`${testId}-${k}-dose`}
                  />
                </B1Field>
                <div className="col-span-6 min-w-0 pt-1">
                  <p className="text-[11px] text-[var(--mg-text-2,#475569)]">{rotuloTotal}</p>
                  <p className="text-[13px] tabular-nums" data-testid={`${testId}-${k}-total`}>
                    {textoDoTotalPrevisto(dose, hectares, unidade)}
                  </p>
                </div>
                <div className="col-span-1 flex items-start justify-end pt-1">
                  <button
                    type="button"
                    className="ds-botao ds-botao--icone ds-botao--perigo inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[var(--ds-erro-borda)] text-[var(--ds-erro)] hover:bg-[var(--ds-erro-fundo)] max-lg:h-11 max-lg:w-11"
                    aria-label={t("inventory.tirarOProdutoPrevisto", "Tirar o produto previsto {{k}}", { k: k + 1 })}
                    title={t("inventory.tirarProduto", "Tirar produto")}
                    disabled={enviando}
                    onClick={() => onChange(linhas.filter((_, j) => j !== k))}
                    data-testid={`${testId}-${k}-tirar`}
                  >
                    <Trash2 size={16} aria-hidden />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
      <B1BotaoDeApoio
        rotulo={t("inventory.adicionarProduto", "Adicionar produto")}
        onClick={() => onChange([...linhas, { chave: novaChave(), produto_id: "", produto_nome: "", unidade: "KG", dose: "" }])}
        comMais
        disabled={enviando || linhas.length >= PRODUTOS_PREVISTOS_MAX}
        testId={`${testId}-adicionar`}
        noComputador={
          <button
            type="button"
            className={`${BOTAO} mt-2`}
            disabled={enviando || linhas.length >= PRODUTOS_PREVISTOS_MAX}
            onClick={() => onChange([...linhas, { chave: novaChave(), produto_id: "", produto_nome: "", unidade: "KG", dose: "" }])}
            data-testid={`${testId}-adicionar`}
          >
            <Plus size={16} aria-hidden /> {t("inventory.adicionarProduto", "Adicionar produto")}
          </button>
        }
      />
    </div>
  );
}

/** "Etapa 2 · ADUBAÇÃO". @param {any} etapa */
const nomeDaEtapa = (etapa) => [`Etapa ${etapa?.ordem ?? ""}`.trim(), etapa?.tipo_atividade_nome].filter(Boolean).join(" · ");

/**
 * A janela que troca os produtos previstos de uma etapa do planejamento (incluir, trocar a dose, tirar). Gravar manda a
 * lista inteira; o servidor devolve o planejamento atualizado. Os lançamentos já feitos não mudam.
 *
 * @param {{
 *   aberto: boolean, processo: any, etapa: any, produtosDaFazenda?: any[], enviando?: boolean, erro?: string|null,
 *   onFechar: () => void, onConfirmar: (produtos: Array<{produto_id: string, dose_por_ha: string}>) => void,
 * }} props
 */
export function DialogoProdutosPrevistos({ aberto, processo, etapa, produtosDaFazenda = [], enviando = false, erro = null, onFechar, onConfirmar }) {
  const celular = useCelular();
  const [linhas, setLinhas] = useState(() => linhasDosPrevistos(etapa?.produtos_previstos));
  const [invalidos, setInvalidos] = useState(/** @type {string[]} */ ([]));
  const hectares = Number(processo?.area_trabalhada_ha);

  const confirmar = () => {
    if (enviando) return;
    const faltando = faltandoNasLinhas(linhas, "previstos");
    setInvalidos(faltando);
    if (faltando.length) return;
    onConfirmar(linhas.map(linhaDeEnvio));
  };

  return (
    <B1Janela
      aberto={aberto}
      onFechar={onFechar}
      podeFechar={!enviando}
      titulo={t("inventory.produtosPrevistos", "Produtos previstos")}
      descricao={
        <>
          {nomeDaEtapa(etapa)} · {processo?.area_nome || "—"}
          {tn("inventory.oTotalPrevistoEADoseA", "{{valor}}. O total previsto é a dose × a área trabalhada. Os lançamentos já feitos não mudam.", { valor: Number.isFinite(hectares) && hectares > 0 ? <> {tn("inventory.trabalhados", "· {{hectares}} trabalhados", { hectares: formatarHectares(hectares) })}</> : null })}
        </>
      }
      testId="dialogo-produtos-previstos"
      {...(celular ? { className: "b1-janela--tela-cheia", contentProps: { className: "b1-janela__camada--tela-cheia" } } : {})}
      rodape={
        <>
          <button type="button" className={BOTAO} onClick={onFechar} disabled={enviando}>
            {t("common.cancelar", "Cancelar")}
          </button>
          <button
            type="button"
            className={`${BOTAO} tb-btn-green`}
            disabled={enviando}
            onClick={confirmar}
            data-testid="produtos-previstos-gravar"
          >
            {enviando ? <Loader2 size={16} className="animate-spin" aria-hidden /> : null}
            {enviando ? t("inventory.gravando", "Gravando…") : t("inventory.gravar", "Gravar")}
          </button>
        </>
      }
    >
      <form
        className="b1 mg-b1-form-grid w-full min-w-0"
        data-densidade={DENSIDADE_BASE1}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          confirmar();
        }}
      >
        <section className="col-span-12 min-w-0" aria-label={t("inventory.produtosPrevistos", "Produtos previstos")}>
          <EditorProdutosPrevistos
            linhas={linhas}
            onChange={(novas) => {
              setInvalidos([]);
              setLinhas(novas);
            }}
            produtosDaFazenda={produtosDaFazenda}
            hectares={Number.isFinite(hectares) ? hectares : null}
            enviando={enviando}
            invalidos={invalidos}
            prefixo="previstos"
            testId="produtos-previstos"
          />
        </section>
      </form>
      {erro ? (
        <p role="alert" className="mt-2 text-[13px] text-[var(--ds-erro)]" data-testid="produtos-previstos-erro">
          {erro}
        </p>
      ) : null}
    </B1Janela>
  );
}
