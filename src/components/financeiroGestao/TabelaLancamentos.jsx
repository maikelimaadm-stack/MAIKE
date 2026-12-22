import React, { useCallback, useState } from "react";
import CadastroBase1Grade from "@/components/cadastro/base1/CadastroBase1Grade";
import { BASE1_LISTA_INTEGRADA_VISUAL } from "@/components/cadastro/base1/base1VisualPreset";
import { comparar, ehCanonico, formatarMoeda } from "@/lib/dinheiroDecimal";
import { ehDiaValido, formatarDia } from "@/lib/diaCivil";
import { ROTULO_CONDICAO, ROTULO_CONTEUDO, ROTULO_DIRECAO } from "@/services/operacaoFinanceiraService";
import { useCelular, useMediaQuery } from "@/components/common/MobileSheet";
import { CorpoDoCardLancamento, DirecaoLancamento, VencimentoNaTabela, corDoPonto, valorNaColuna } from "@/components/financeiroGestao/LancamentoNaLista";
import { ROTULO_SITUACAO_REGISTRO, Selo } from "@/components/financeiroGestao/SeloLancamento";
import { situacaoNaLista } from "@/components/financeiroGestao/lancamentoModelo";
import { CONSULTAS_DE_TELA } from "@/lib/tela/faixas";
import { t } from "@/lib/i18n";

export const LANCAMENTOS_STORAGE_KEY = "colunas_lancamentos_financeiros_v2";

/**
 * As colunas da tabela têm chave própria (D-PROD-727): a ordem nova, com o parceiro na frente e o em aberto no fim, só
 * aparece para quem já usava a tela se a preferência antiga não voltar. Os campos dos cartões continuam na chave de cima.
 */
export const LANCAMENTOS_TABELA_KEY = "colunas_lancamentos_financeiros_v3";
export const LANCAMENTOS_TABELA_ESTREITA_KEY = "colunas_lancamentos_financeiros_v3_estreita";

const COLUNA = {
  numero: { id: "numero", label: "Nº", sortable: true },
  parceiro: { id: "parceiro", get label() { return t("finance.parceiro", "Parceiro"); }, sortable: true },
  direcao: { id: "direcao", get label() { return t("finance.direcao", "Direção"); }, sortable: true },
  proximo_vencimento: { id: "proximo_vencimento", get label() { return t("finance.proxVencimento", "Próx. vencimento"); }, sortable: true },
  status: { id: "status", get label() { return t("common.situacao", "Situação"); }, sortable: true },
  valor_total: { id: "valor_total", get label() { return t("finance.total", "Total"); }, sortable: true, align: "right" },
  saldo_aberto: { id: "saldo_aberto", get label() { return t("finance.emAberto", "Em aberto"); }, sortable: true, align: "right" },
  data_emissao: { id: "data_emissao", get label() { return t("finance.emissao", "Emissão"); }, sortable: true },
  condicao: { id: "condicao", get label() { return t("common.condicao", "Condição"); }, sortable: true },
  conteudo: { id: "conteudo", get label() { return t("finance.conteudo", "Conteúdo"); }, sortable: true },
  tem_estoque: { id: "tem_estoque", get label() { return t("common.estoque", "Estoque"); }, sortable: true, align: "center" },
};
/**
 * A definição da coluna com a largura e o padrão desta tabela (o rótulo continua lido na hora, no idioma da tela).
 * @param {keyof typeof COLUNA} id @param {number} width @param {boolean} [padrao]
 * @returns {{ id: string, label: string, default: boolean, sortable: boolean, align?: string, width: number }}
 */
const coluna = (id, width, padrao = true) => /** @type {any} */ (Object.defineProperties({ default: padrao, width }, Object.getOwnPropertyDescriptors(COLUNA[id])));

/** Computador: quem é, para onde vai o dinheiro, quando vence, a situação e, por último, quanto falta. */
export const LANCAMENTOS_COLUNAS = [
  coluna("numero", 80),
  coluna("parceiro", 230),
  coluna("direcao", 104),
  coluna("proximo_vencimento", 196),
  coluna("status", 118),
  coluna("valor_total", 104),
  coluna("saldo_aberto", 112),
  coluna("data_emissao", 100, false),
  coluna("condicao", 100, false),
  coluna("conteudo", 120, false),
  coluna("tem_estoque", 80, false),
];

/**
 * Tablet e celular: nº e direção vão embaixo do parceiro, e em aberto e vencimento vêm logo depois, à vista sem arrastar.
 * No tablet as colunas padrão somam 640 px (a grade tem ~660 px úteis, D-PROD-568); no celular, as três primeiras cabem.
 * @param {boolean} celular
 */
export const colunasEstreitas = (celular) => [
  coluna("parceiro", celular ? 124 : 196),
  coluna("saldo_aberto", celular ? 90 : 112),
  Object.defineProperty(coluna("proximo_vencimento", celular ? 100 : 110), "label", { get: () => t("finance.vencimento", "Vencimento"), enumerable: true }),
  coluna("status", 118),
  coluna("valor_total", 104),
  coluna("numero", 60, false),
  coluna("direcao", 100, false),
  coluna("data_emissao", 100, false),
  coluna("condicao", 100, false),
  coluna("conteudo", 120, false),
  coluna("tem_estoque", 80, false),
];

/** Cards: parceiro é o título e o nº é o código; no celular, Situação, Total e Próx. vencimento. */
export const LANCAMENTOS_CAMPOS_CARD = ["numero", "status", "valor_total", "proximo_vencimento", "direcao", "saldo_aberto"];

const COLUNAS_DINHEIRO = new Set(["valor_total", "saldo_aberto"]);
const COLUNAS_DIA = new Set(["data_emissao", "proximo_vencimento"]);

/**
 * Ordenação de dinheiro e de dia pelo valor CANÔNICO do servidor ("1000.00",
 * "2027-01-15"), não pelo texto formatado ("R$ 1.000,00", "15/01/2027"), que
 * depende do locale e põe o dia antes do mês. Vazio fica por último na ordem
 * crescente, como na coluna numérica da grade. Outras colunas: regra da grade.
 * @param {any} a @param {any} b @param {string} colId
 * @returns {number|null}
 */
export const compararLancamentosParaOrdenar = (a, b, colId) => {
  const dinheiro = COLUNAS_DINHEIRO.has(colId);
  if (!dinheiro && !COLUNAS_DIA.has(colId)) return null;
  /** @param {any} item */
  const valor = (item) => {
    const v = item?.[colId];
    return dinheiro ? (ehCanonico(v) ? v : null) : ehDiaValido(v) ? v : null;
  };
  const va = valor(a);
  const vb = valor(b);
  if (va === null || vb === null) return va === vb ? 0 : va === null ? 1 : -1;
  if (dinheiro) return comparar(va, vb);
  return va === vb ? 0 : va < vb ? -1 : 1;
};

/** @param {any} item @param {string} locale */
const dinheiroDa = (item, campo, locale) =>
  item?.[campo] == null ? "" : formatarMoeda(String(item[campo]), { locale, moeda: item.moeda || "BRL", casas: Number.isInteger(item.moeda_casas) ? item.moeda_casas : 2 });

/**
 * D-PROD-567: com `hoje` (dia da fazenda), lançamento com parcela vencida e saldo em aberto mostra "Vencido".
 * @param {string} locale @param {string} [hoje]
 */
export const valorDoCampoLancamento = (locale, hoje = undefined) => (/** @type {any} */ item, /** @type {string} */ id) => {
  if (id === "numero") return item.numero != null ? String(item.numero) : "";
  // D-PROD-158: excluído e versão substituída por correção têm rótulo próprio (no servidor ficam CANCELADO).
  if (id === "status") return ROTULO_SITUACAO_REGISTRO[situacaoNaLista(item, hoje)] ?? item.status ?? "";
  if (id === "direcao") return ROTULO_DIRECAO[/** @type {keyof typeof ROTULO_DIRECAO} */ (item.direcao)] ?? "";
  if (id === "parceiro") return item.parceiro_nome || "";
  if (id === "data_emissao") return item.data_emissao ? formatarDia(item.data_emissao, locale) : "";
  if (id === "valor_total") return dinheiroDa(item, "valor_total", locale);
  if (id === "saldo_aberto") return dinheiroDa(item, "saldo_aberto", locale);
  if (id === "proximo_vencimento") return item.proximo_vencimento ? formatarDia(item.proximo_vencimento, locale) : "";
  if (id === "condicao") return ROTULO_CONDICAO[/** @type {keyof typeof ROTULO_CONDICAO} */ (item.condicao)] ?? "";
  if (id === "conteudo") return ROTULO_CONTEUDO[/** @type {keyof typeof ROTULO_CONTEUDO} */ (item.conteudo)] ?? "";
  if (id === "tem_estoque") return item.tem_estoque ? t("common.sim", "Sim") : t("common.nao", "Não");
  return "";
};

/**
 * Lista da Central de Lançamentos (tabela no desktop, cards no celular).
 * @param {any} props
 */
export default function TabelaLancamentos(props) {
  const locale = props.locale || "pt-BR";
  const hoje = props.hoje;
  const valorDoCampo = useCallback((/** @type {any} */ item, /** @type {string} */ id) => valorDoCampoLancamento(locale, hoje)(item, id), [locale, hoje]);
  const celular = useCelular();
  const telaEstreita = useMediaQuery(CONSULTAS_DE_TELA.ateOTablet);
  // A forma da tabela fica a de quando a lista abriu: girar o tablet não troca as colunas nem perde os filtros da pessoa.
  const [forma] = useState(() => ({ estreita: telaEstreita, colunas: telaEstreita ? colunasEstreitas(celular) : LANCAMENTOS_COLUNAS }));
  const moeda = props.moeda;
  const renderCell = useCallback(
    (/** @type {any} */ item, /** @type {string} */ colId) => {
      const situacao = situacaoNaLista(item, hoje);
      if (colId === "numero") return <span className="lf-numero" data-testid={`lancamento-numero-${item.id}`}>{item.numero ?? "–"}</span>;
      if (colId === "status") return <Selo status={situacao} rotulo={valorDoCampo(item, "status")} testId={`lancamento-situacao-${item.id}`} />;
      if (colId === "parceiro")
        return (
          <span className={`lf-parceiro${forma.estreita ? " lf-duas-linhas" : ""}`}>
            <span className="lf-parceiro__nome">{item.parceiro_nome || "–"}</span>
            {forma.estreita ? (
              <DirecaoLancamento direcao={item.direcao} tamanho={12}>
                <span>{[item.numero, valorDoCampo(item, "direcao")].filter((v) => v != null && v !== "").join(" · ")}</span>
              </DirecaoLancamento>
            ) : null}
          </span>
        );
      if (colId === "direcao") return <DirecaoLancamento direcao={item.direcao} />;
      if (colId === "proximo_vencimento") return <VencimentoNaTabela item={item} locale={locale} hoje={hoje} duasLinhas={forma.estreita} />;
      if (colId === "valor_total") return <span className="lf-total">{valorNaColuna(item, colId, { locale, moeda })}</span>;
      if (colId === "saldo_aberto") {
        // Na tabela estreita o rascunho mostra o total em cinza, com a situação embaixo: a linha nunca fica sem valor.
        if (item.saldo_aberto == null && forma.estreita)
          return (
            <span className="lf-duas-linhas lf-aberto is-suave">
              <span>{valorNaColuna(item, "valor_total", { locale, moeda })}</span>
              <small>{valorDoCampo(item, "status")}</small>
            </span>
          );
        return <span className={`lf-aberto${situacao === "VENCIDO" ? " is-vencido" : ""}`}>{valorNaColuna(item, colId, { locale, moeda })}</span>;
      }
      const v = valorDoCampo(item, colId);
      return v || "–";
    },
    [valorDoCampo, hoje, locale, moeda, forma],
  );
  const campos = props.cardFields?.length ? props.cardFields : LANCAMENTOS_CAMPOS_CARD;
  const corpoDoCard = useCallback(
    (/** @type {any} */ item) => <CorpoDoCardLancamento item={item} locale={locale} hoje={hoje} campos={campos} colunas={LANCAMENTOS_COLUNAS} valorDoCampo={valorDoCampo} celular={celular} />,
    [locale, hoje, campos, valorDoCampo, celular],
  );
  const pontoDoCard = useCallback((/** @type {any} */ item) => ({ texto: "", cor: corDoPonto(item, hoje) }), [hoje]);
  return (
    <CadastroBase1Grade
      rows={props.rows}
      columns={forma.colunas}
      storageKey={forma.estreita ? LANCAMENTOS_TABELA_ESTREITA_KEY : LANCAMENTOS_TABELA_KEY}
      droppableId="colunas-lancamentos-financeiros"
      getFieldValue={valorDoCampo}
      compararParaOrdenar={compararLancamentosParaOrdenar}
      renderCell={renderCell}
      defaultSortKey="numero"
      defaultSortDir="desc"
      emptyText={props.emptyText}
      isLoading={props.isLoading}
      onOpen={props.onEdit}
      showConfigColunas={props.showConfigColunas}
      setShowConfigColunas={props.setShowConfigColunas}
      searchQuery=""
      matchesSearch={props.matchesSearch}
      resetFiltersKey={props.resetFiltersKey}
      onSelectionChange={props.onSelectionChange}
      onFiltersActiveChange={props.onFiltersActiveChange}
      viewMode={props.viewMode}
      cardFields={props.cardFields}
      cardsPerRow={props.cardsPerRow}
      cardsTitleColId="parceiro"
      cardsCodeColId="numero"
      cardsBody={corpoDoCard}
      cardsAvatar={pontoDoCard}
      onDisplayChange={props.onDisplayChange}
      {...BASE1_LISTA_INTEGRADA_VISUAL.grade}
      configureColumnsAnchorRef={props.configureColumnsAnchorRef}
    />
  );
}
