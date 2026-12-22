import React from "react";
import { Ban, HandCoins, History, Link2, Trash2, Undo2, Unlink } from "lucide-react";
import CadastroFormShell from "@/components/cadastro/base1/CadastroFormShell";
import { AvisoGestao, SecaoForm } from "@/components/gestao/GestaoFormParts";
import { formatarMoeda, formatarNumero, percentualDe } from "@/lib/dinheiroDecimal";
import { formatarDia, formatarInstante, hojeNoFuso } from "@/lib/diaCivil";
import {
  ClassificacaoDoItem,
  NotaResiduoCusto,
  ResumoConsolidado,
  TotaisRateioItens,
  ValoresRateadosDoItem,
  temRateioDoItem,
  unidadeDeEstoque,
} from "@/components/financeiroGestao/RateioItensLancamento";
import { COBRANCAS_DESPESA, rotuloDoTipoDespesa } from "@/lib/estoqueDespesasRegras";
import { EFEITO_GERA, EFEITO_NENHUM, EFEITO_VINCULADO, documentoLigado, efeitoNoEstoque, mexeuNoEstoque, nomeDoDocumento } from "@/lib/vinculoEstoqueRegras";
import { consolidarRateio, escopoDoRateio } from "@/lib/rateioPorItem";
import { situacaoDoLancamento, tituloVencido } from "@/components/financeiroGestao/lancamentoModelo";
import {
  ROTULO_CONDICAO,
  ROTULO_CONTEUDO,
  ROTULO_DIRECAO,
  ROTULO_METODO,
  ROTULO_STATUS,
  ROTULO_STATUS_TITULO,
} from "@/services/operacaoFinanceiraService";
import { t, tn } from "@/lib/i18n";

const temValor = (/** @type {unknown} */ v) => /[1-9]/.test(String(v ?? ""));

const ACOES_HISTORICO = /** @type {Record<string, string>} */ ({
  get "operacao_financeira.criar"() { return t("finance.rascunhoCriado", "Rascunho criado"); },
  get "operacao_financeira.editar"() { return t("finance.rascunhoAlterado", "Rascunho alterado"); },
  get "operacao_financeira.substituir"() { return t("finance.rascunhoAlterado", "Rascunho alterado"); },
  get "operacao_financeira.confirmar"() { return t("finance.lancamentoConfirmado", "Lançamento confirmado"); },
  get "operacao_financeira.cancelar"() { return t("finance.lancamentoCancelado", "Lançamento cancelado"); },
  get "operacao_financeira.descartar"() { return t("finance.rascunhoDescartado", "Rascunho descartado"); },
  get "titulo_financeiro.liquidar"() { return t("finance.baixaRegistrada", "Baixa registrada"); },
  get "liquidacao_financeira.registrar"() { return t("finance.baixaRegistrada", "Baixa registrada"); },
  get "liquidacao_financeira.estornar"() { return t("finance.baixaEstornada", "Baixa estornada"); },
  // D-PROD-158
  get "operacao_financeira.retificar"() { return t("finance.lancamentoCorrigido", "Lançamento corrigido"); },
  get "operacao_financeira.excluir"() { return t("livestock.lancamentoExcluido", "Lançamento excluído"); },
  // D-PROD-724 (D-PROD-673 e 674)
  get "operacao_financeira.vincular_estoque"() { return t("finance.ligadoAoEstoque", "Ligado ao Estoque"); },
  get "operacao_financeira.desvincular_estoque"() { return t("finance.desligadoDoEstoque", "Desligado do Estoque"); },
});

/**
 * Rótulo do selo de situação do registro (D-PROD-158: excluído e substituído têm selo próprio).
 * @type {Record<string, string>}
 */
export const ROTULO_SITUACAO_REGISTRO = /** @type {any} */ ({
  // O protótipo mantém os rótulos lidos na hora, no idioma da tela.
  __proto__: ROTULO_STATUS,
  get EXCLUIDO() { return t("finance.excluido", "Excluído"); },
  get SUBSTITUIDO() { return t("finance.substituido", "Substituído"); },
  get VENCIDO() { return t("common.vencido", "Vencido"); },
});

/** Tipo/modo de um evento de revisão. @param {any} e @param {boolean} [semEstoque] o lançamento é ligado ao Estoque ou só financeiro */
const rotuloDoEvento = (e, semEstoque = false) => {
  if (e?.tipo === "EXCLUSAO") return t("finance.exclusao", "Exclusão");
  if (e?.modo === "SUBSTITUICAO") return semEstoque ? t("finance.correcaoComSubstituicaoEstoqueMantido", "Correção com substituição (estoque mantido)") : t("finance.correcaoComSubstituicaoEstoqueRefeito", "Correção com substituição (estoque refeito)");
  if (e?.modo === "NO_LUGAR") return t("finance.correcaoNoLugarEstoqueMantido", "Correção no lugar (estoque mantido)");
  return t("finance.correcao", "Correção");
};

const COR_STATUS = /** @type {Record<string, string>} */ ({
  RASCUNHO: "bg-[var(--ds-superficie-2)] text-[var(--ds-texto-2)] border-[var(--ds-borda)]",
  CONFIRMADO: "bg-[color-mix(in_srgb,var(--ds-acento)_12%,transparent)] text-[var(--ds-acento-texto)] border-[color-mix(in_srgb,var(--ds-acento)_35%,transparent)]",
  CANCELADO: "bg-[var(--ds-erro-fundo)] text-[var(--ds-erro)] border-[var(--ds-erro-borda)]",
  PREVISTO: "bg-[var(--ds-superficie-2)] text-[var(--ds-texto-2)] border-[var(--ds-borda)]",
  ABERTO: "bg-[var(--ds-aviso-fundo)] text-[var(--ds-aviso-texto)] border-[var(--ds-aviso-borda)]",
  PARCIAL: "bg-[var(--ds-info-fundo)] text-[var(--ds-info)] border-[var(--ds-info-borda)]",
  QUITADO: "bg-[color-mix(in_srgb,var(--ds-acento)_12%,transparent)] text-[var(--ds-acento-texto)] border-[color-mix(in_srgb,var(--ds-acento)_35%,transparent)]",
  EXCLUIDO: "bg-[var(--ds-superficie-3)] text-[var(--ds-texto-forte)] border-[var(--ds-borda-forte)]",
  SUBSTITUIDO: "bg-[var(--ds-superficie-2)] text-[var(--ds-texto-2)] border-[var(--ds-borda)]",
});
// D-PROD-567: parcela vencida usa o selo de erro que já existe (o mesmo do Cancelado).
COR_STATUS.VENCIDO = COR_STATUS.CANCELADO;

/** @param {{ status: string, rotulo: string, testId?: string }} props */
export function Selo({ status, rotulo, testId = undefined }) {
  return (
    <span data-testid={testId} className={`inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-[11px] font-semibold uppercase ${COR_STATUS[status] ?? "bg-[var(--ds-superficie-2)] border-[var(--ds-borda)]"}`}>
      {rotulo}
    </span>
  );
}

/** D-PROD-645: unidade de estoque do item (a do cadastro; sem ela, L para litros e kg nos demais). @param {any} i */
const unidadeDoEstoque = (i) => unidadeDeEstoque(i);

/** @param {{ rotulo: string, children: React.ReactNode, span?: string }} props */
/** Linha de estorno que o servidor devolve junto das baixas (só exibição). @param {any} l */
const ehLinhaDeEstorno = (l) => l?.tipo === "ESTORNO";

function Dado({ rotulo, children, span = "col-span-6 md:col-span-3" }) {
  return (
    <div className={`${span} min-w-0`}>
      <p className="text-[10px] font-semibold uppercase tracking-wide text-[var(--ds-texto-3)]">{rotulo}</p>
      <div className="break-words text-[13px] font-medium text-[var(--ds-texto)]">{children}</div>
    </div>
  );
}

const BOTAO = "ds-botao inline-flex min-h-10 items-center gap-1.5 rounded-full border px-4 text-[13px] font-medium disabled:opacity-60";

/** @param {unknown} u @returns {string} */
const quem = (u) => {
  const x = /** @type {any} */ (u);
  if (!x) return "—";
  if (typeof x === "string") return x;
  return x.login || x.nome || x.id || "—";
};

/**
 * Resumo consolidado do detalhe; servidor sem o campo → soma das linhas dos
 * itens aqui mesmo (mesma regra, src/lib/rateioPorItem.js).
 * @param {any} d @param {number} casas @returns {any[]}
 */
const consolidadoDoDetalhe = (d, casas) => {
  if (Array.isArray(d.rateio_consolidado)) return d.rateio_consolidado;
  try {
    const linhas = (Array.isArray(d.itens) ? d.itens : []).flatMap((/** @type {any} */ i) => (Array.isArray(i?.rateios) ? i.rateios : []));
    return consolidarRateio(linhas, String(d.valor_total), casas);
  } catch {
    return [];
  }
};

/**
 * Consulta do lançamento confirmado ou cancelado (D-PROD-155): cabeçalho,
 * itens com os efeitos de estoque (lote/movimento), rateio, títulos com saldo e
 * liquidações (estornadas marcadas) e histórico (quem/quando/ação). No rateio
 * POR ITEM (D-PROD-156) cada item mostra a sua classificação e o rateio vira o
 * resumo consolidado por natureza e centros (sem duplicar montantes).
 *
 * D-PROD-158: "Excluir lançamento" (exclusão LÓGICA de confirmado lançado por
 * engano) ao lado de "Cancelar lançamento" (operação real desfeita), selo e aviso
 * próprios de excluído e de versão substituída por correção, e o bloco
 * "Histórico de revisões e exclusão" com os links entre as versões.
 *
 * @param {{
 *   detalhe: any,
 *   perfil: { locale: string, moeda: string, moeda_casas: number },
 *   fuso: string|null,
 *   hoje?: string,
 *   acoes: { liquidar?: boolean, estornar?: boolean, cancelar?: boolean, excluir?: boolean, ligarEstoque?: boolean },
 *   onLiquidar: (titulo: any) => void,
 *   onEstornar: (liquidacao: any, titulo: any) => void,
 *   onCancelar: () => void,
 *   onExcluir?: (() => void) | null,
 *   onAbrirLancamento?: ((id: string) => void) | null,
 *   onLigarEstoque?: (() => void) | null, onDesligarEstoque?: (() => void) | null,
 *   ocupado?: boolean,
 * }} props
 */
export default function ConsultaLancamento({ detalhe: d, perfil, fuso, hoje: hojeDaTela = undefined, acoes, onLiquidar, onEstornar, onCancelar, onExcluir = null, onAbrirLancamento = null, onLigarEstoque = null, onDesligarEstoque = null, ocupado = false }) {
  const locale = perfil.locale;
  // D-PROD-567: hoje da fazenda, para marcar a parcela vencida.
  const hoje = hojeDaTela || hojeNoFuso(fuso);
  // O documento guarda a SUA moeda e escala (copiadas do perfil na criação).
  const c = { locale, moeda: d.moeda || perfil.moeda, casas: Number.isInteger(d.moeda_casas) ? d.moeda_casas : perfil.moeda_casas };
  const dinheiro = (/** @type {unknown} */ v) => formatarMoeda(v, c);
  const confirmado = d.status === "CONFIRMADO";
  const pagar = d.direcao === "PAGAR";
  const titulos = Array.isArray(d.titulos) ? [...d.titulos].sort((a, b) => (a.numero_parcela ?? 0) - (b.numero_parcela ?? 0)) : [];
  const itens = Array.isArray(d.itens) ? d.itens : [];
  const rateios = Array.isArray(d.rateios) ? d.rateios : [];
  const porItem = escopoDoRateio(d.rateio_escopo) === "POR_ITEM";
  const historico = Array.isArray(d.historico) ? d.historico : [];
  // O detalhe real traz o estorno como linha própria (`tipo: 'ESTORNO'`, só exibição):
  // ela não é baixa, não se estorna e não conta como baixa ativa.
  const algumaBaixaAtiva = titulos.some((t) => (t.liquidacoes ?? []).some((/** @type {any} */ l) => !ehLinhaDeEstorno(l) && !l.estornada));
  const situacao = situacaoDoLancamento(d);
  // D-PROD-724: o que o lançamento fez no estoque (deu entrada/saída, está ligado a um documento ou é só financeiro).
  const efeito = efeitoNoEstoque(d);
  const comMercadoria = efeito !== null;
  const mexeu = mexeuNoEstoque(d);
  const ligado = documentoLigado(d);
  const desfeito = mexeu ? t("finance.osTitulosForamCanceladosEOsEfeitos", "Os títulos foram cancelados e os efeitos no estoque, desfeitos.") : t("finance.osTitulosForamCanceladosOEstoqueNao", "Os títulos foram cancelados. O estoque não mudou.");
  const venda = d.resultado_venda && typeof d.resultado_venda === "object" ? d.resultado_venda : null;
  const eventos = Array.isArray(d.eventos) ? d.eventos.slice(0, 50) : [];
  const exclusao = d.exclusao && typeof d.exclusao === "object" ? d.exclusao : null;
  const substituidoPor = d.substituido_por && typeof d.substituido_por === "object" && d.substituido_por.id ? d.substituido_por : null;
  const substitui = d.substitui && typeof d.substitui === "object" && d.substitui.id ? d.substitui : null;
  /** Link para outra versão do mesmo lançamento lógico. @param {string|null|undefined} id @param {string} rotulo @param {string} testId */
  const linkVersao = (id, rotulo, testId) =>
    id && onAbrirLancamento && String(id) !== String(d.id) ? (
      <button type="button" className={`${BOTAO} mt-2 border-[var(--ds-borda)] bg-[var(--ds-superficie)] text-[var(--ds-texto)] hover:bg-[var(--ds-superficie-2)]`} onClick={() => onAbrirLancamento(String(id))} disabled={ocupado} data-testid={testId}>
        <History size={16} aria-hidden /> {rotulo}
      </button>
    ) : null;

  return (
    <CadastroFormShell embedded title={t("finance.consultaDoLancamento", "Consulta do lançamento")}>
      <div className="mg-b1-record-form" data-testid="consulta-lancamento">
        <div className="b1 mg-b1-form-grid w-full min-h-0">
          <div className="col-span-12 flex flex-wrap items-center gap-2">
            <Selo status={situacao} rotulo={ROTULO_SITUACAO_REGISTRO[situacao] ?? d.status} testId="status-lancamento" />
            <span className="text-[12px] font-medium uppercase text-[var(--ds-texto-2)]">
              {ROTULO_DIRECAO[/** @type {keyof typeof ROTULO_DIRECAO} */ (d.direcao)] ?? d.direcao} · {ROTULO_CONTEUDO[/** @type {keyof typeof ROTULO_CONTEUDO} */ (d.conteudo)] ?? d.conteudo} ·{" "}
              {ROTULO_CONDICAO[/** @type {keyof typeof ROTULO_CONDICAO} */ (d.condicao)] ?? d.condicao}
            </span>
            {confirmado && ((acoes.excluir && onExcluir) || acoes.cancelar) ? (
              <div className="ml-auto flex min-w-0 flex-wrap justify-end gap-2">
                {acoes.excluir && onExcluir ? (
                  <button
                    type="button"
                    className={`${BOTAO} ds-botao--perigo border-[var(--ds-erro-borda)] bg-[var(--ds-superficie)] text-[var(--ds-erro)] hover:bg-[var(--ds-erro-fundo)]`}
                    onClick={onExcluir}
                    disabled={ocupado}
                    data-testid="botao-excluir-lancamento"
                    title={t("finance.lancadoPorEnganoCancelaOsTitulosDesfaz", "Lançado por engano: cancela os títulos, desfaz o que ele fez no estoque e tira o lançamento da lista operacional (fica no filtro Excluídos)")}
                  >
                    <Trash2 size={16} aria-hidden /> {t("finance.excluirLancamento", "Excluir lançamento")}
                  </button>
                ) : null}
                {acoes.cancelar ? (
                  <button
                    type="button"
                    className={`${BOTAO} ds-botao--perigo border-[var(--ds-erro-borda)] bg-[var(--ds-superficie)] text-[var(--ds-erro)] hover:bg-[var(--ds-erro-fundo)]`}
                    onClick={onCancelar}
                    disabled={ocupado}
                    data-testid="botao-cancelar-lancamento"
                    title={algumaBaixaAtiva ? t("finance.haBaixasRegistradasEstorneAsAntesDe", "Há baixas registradas: estorne-as antes de cancelar") : undefined}
                  >
                    <Ban size={16} aria-hidden /> {t("finance.cancelarLancamento", "Cancelar lançamento")}
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
          {situacao === "EXCLUIDO" ? (
            <div className="col-span-12 min-w-0">
              <AvisoGestao testId="aviso-excluido">
                <p className="break-words">
                  {tn("finance.excluidoEmPorMotivo", "Excluído em {{em}} por {{por}}. Motivo:{{valor}}", { em: formatarInstante(exclusao?.em ?? d.excluido_em, locale, fuso), por: quem(exclusao?.por ?? d.cancelado_por), valor: " " })}
                  {exclusao?.motivo || d.motivo_cancelamento || "—"}.
                </p>
                <p className="mt-1 break-words">
                  {tn("finance.lancamentoLancadoPorEnganoEleNaoAparece", "Lançamento lançado por engano. {{desfeito}} Ele não aparece na lista operacional — só no filtro “Excluídos”.", { desfeito })}
                </p>
              </AvisoGestao>
            </div>
          ) : situacao === "SUBSTITUIDO" ? (
            <div className="col-span-12 min-w-0">
              <AvisoGestao testId="aviso-substituido">
                <p className="break-words">
                  {tn("finance.versaoAnteriorSubstituidaPorCorrecaoEm", "Versão anterior, substituída por correção em {{retificado_em}}", { retificado_em: formatarInstante(d.retificado_em, locale, fuso) })}
                  {substituidoPor?.numero != null ? t("finance.oLancamentoAtualEON", ": o lançamento atual é o nº {{numero}}", { numero: substituidoPor.numero }) : ""}. {desfeito}
                </p>
                {linkVersao(substituidoPor?.id, t("finance.verLancamentoAtual", "Ver lançamento atual"), "link-lancamento-atual")}
              </AvisoGestao>
            </div>
          ) : d.status === "CANCELADO" ? (
            <div className="col-span-12">
              <AvisoGestao testId="aviso-cancelado">
                {tn("finance.canceladoEmPorMotivo", "Cancelado em {{cancelado_em}} por {{cancelado_por}}. Motivo: {{motivo_cancelamento}}. {{desfeito}}", { cancelado_em: formatarInstante(d.cancelado_em, locale, fuso), cancelado_por: quem(d.cancelado_por), motivo_cancelamento: d.motivo_cancelamento || "—", desfeito })}
              </AvisoGestao>
            </div>
          ) : null}
          {substitui ? (
            <div className="col-span-12 min-w-0">
              <AvisoGestao tone="blue" testId="aviso-substitui">
                <p className="break-words">
                  {substitui.numero != null ? tn("finance.esteLancamentoEAVersaoCorrigidaSubstitui", "Este lançamento é a versão {{versao}}, corrigida: substitui a versão anterior (nº {{numero}})", { versao: d.versao ?? "—", numero: substitui.numero }) : tn("finance.esteLancamentoEAVersaoCorrigidaSubstitui2", "Este lançamento é a versão {{versao}}, corrigida: substitui a versão anterior", { versao: d.versao ?? "—" })}
                  {mexeu || !comMercadoria ? t("finance.cujosEfeitosForamDesfeitos", ", cujos efeitos foram desfeitos.") : "."}
                </p>
                {linkVersao(substitui.id, t("finance.verVersaoAnterior", "Ver versão anterior"), "link-versao-anterior")}
              </AvisoGestao>
            </div>
          ) : null}

          <SecaoForm titulo={t("finance.dadosGerais", "Dados gerais")} />
          <div className="col-span-12 grid grid-cols-12 gap-3">
            <Dado rotulo={t("finance.parceiro", "Parceiro")} span="col-span-12 md:col-span-6">
              <span className="uppercase">{d.parceiro_nome || "—"}</span>
            </Dado>
            <Dado rotulo={t("finance.emissao", "Emissão")}>{formatarDia(d.data_emissao, locale)}</Dado>
            <Dado rotulo={pagar ? t("finance.recebimentoFisico", "Recebimento físico") : t("finance.entregaFisica", "Entrega física")}>{d.data_operacional ? formatarDia(d.data_operacional, locale) : "—"}</Dado>
            <Dado rotulo={t("finance.nDoDocumento", "Nº do documento")}>{d.documento_referencia || "—"}</Dado>
            <Dado rotulo={t("finance.formaPreferida", "Forma preferida")}>{d.metodo_preferido ? ROTULO_METODO[/** @type {keyof typeof ROTULO_METODO} */ (d.metodo_preferido)] ?? d.metodo_preferido : "—"}</Dado>
            <Dado rotulo={t("finance.confirmado", "Confirmado")}>{d.confirmado_em ? `${formatarInstante(d.confirmado_em, locale, fuso)} · ${quem(d.confirmado_por)}` : "—"}</Dado>
            <Dado rotulo={t("finance.moeda", "Moeda")}>{c.moeda}</Dado>
            <Dado rotulo={t("finance.historicoDescricao", "Histórico (descrição)")} span="col-span-12">
              {d.descricao || "—"}
            </Dado>
            <Dado rotulo={t("finance.valorBruto", "Valor bruto")}>{dinheiro(d.valor_bruto)}</Dado>
            <Dado rotulo={t("finance.desconto", "Desconto")}>{dinheiro(d.valor_desconto)}</Dado>
            <Dado rotulo={t("finance.acrescimo", "Acréscimo")}>{dinheiro(d.valor_acrescimo)}</Dado>
            {temValor(d.valor_despesas_documento) ? <Dado rotulo={t("finance.despesasNesteLancamento", "Despesas neste lançamento")}>{dinheiro(d.valor_despesas_documento)}</Dado> : null}
            {temValor(d.valor_despesas_externas) ? <Dado rotulo={t("finance.despesasAParte", "Despesas à parte")}>{dinheiro(d.valor_despesas_externas)}</Dado> : null}
            <Dado rotulo={t("finance.total", "Total")}>
              <span data-testid="consulta-total" className="font-semibold">
                {dinheiro(d.valor_total)}
              </span>
            </Dado>
          </div>

          {/* D-PROD-724: a ligação com o Estoque (só no confirmado; ligar e desligar não mudam títulos nem estoque). */}
          {confirmado && comMercadoria ? (
            <>
              <SecaoForm titulo={t("common.estoque", "Estoque")} />
              <div className="col-span-12 flex min-w-0 flex-wrap items-center gap-3" data-testid="consulta-estoque">
                <p className="min-w-0 flex-1 basis-60 break-words text-[13px]" data-testid="consulta-estoque-texto">
                  {efeito === EFEITO_VINCULADO
                    ? (pagar ? t("finance.aMercadoriaEntrouPela", "A mercadoria entrou pela {{ligado}}.", { ligado: ligado || t("finance.doEstoque", "{{direcao}} do Estoque", { direcao: nomeDoDocumento(d.direcao) }) }) : t("finance.aMercadoriaSaiuPela", "A mercadoria saiu pela {{ligado}}.", { ligado: ligado || t("finance.doEstoque", "{{direcao}} do Estoque", { direcao: nomeDoDocumento(d.direcao) }) }))
                    : efeito === EFEITO_NENHUM
                      ? (pagar ? t("finance.soNoFinanceiroEsteLancamentoNaoDeu", "Só no financeiro: este lançamento não deu entrada no estoque.") : t("finance.soNoFinanceiroEsteLancamentoNaoDeu2", "Só no financeiro: este lançamento não deu saída no estoque."))
                      : (pagar ? t("finance.esteLancamentoDeuEntradaNoEstoque", "Este lançamento deu entrada no estoque.") : t("finance.esteLancamentoDeuSaidaNoEstoque", "Este lançamento deu saída no estoque."))}
                </p>
                {efeito === EFEITO_NENHUM && acoes.ligarEstoque && onLigarEstoque ? (
                  <button type="button" className={`${BOTAO} ds-botao--principal border-[var(--ds-acento-texto)] bg-[color-mix(in_srgb,var(--ds-acento)_12%,transparent)] text-[var(--ds-acento-texto)] hover:bg-[color-mix(in_srgb,var(--ds-acento)_20%,transparent)]`} onClick={onLigarEstoque} disabled={ocupado} data-testid="botao-ligar-estoque">
                    <Link2 size={16} aria-hidden /> {t("finance.ligarAoEstoque", "Ligar ao estoque")}
                  </button>
                ) : null}
                {efeito === EFEITO_VINCULADO && acoes.ligarEstoque && onDesligarEstoque ? (
                  <button type="button" className={`${BOTAO} ds-botao--secundario border-[var(--ds-borda)] bg-[var(--ds-superficie)] text-[var(--ds-texto)] hover:bg-[var(--ds-superficie-2)]`} onClick={onDesligarEstoque} disabled={ocupado} data-testid="botao-desligar-estoque">
                    <Unlink size={16} aria-hidden /> {t("finance.desligarDoEstoque", "Desligar do estoque")}
                  </button>
                ) : null}
              </div>
            </>
          ) : null}

          {/* D-PROD-724: o resultado da venda (D-PROD-675), só leitura: a receita das mercadorias menos o custo delas. */}
          {venda ? (
            <>
              <SecaoForm titulo={t("finance.resultadoDaVenda", "Resultado da venda")} />
              <div className="col-span-12 grid grid-cols-12 gap-3" data-testid="consulta-resultado-venda">
                <Dado rotulo={t("finance.receitaDasMercadorias", "Receita das mercadorias")} span="col-span-6 md:col-span-4">{dinheiro(venda.receita_mercadorias)}</Dado>
                <Dado rotulo={t("finance.custoDasMercadorias", "Custo das mercadorias")} span="col-span-6 md:col-span-4">{dinheiro(venda.custo_mercadorias)}</Dado>
                <Dado rotulo={t("finance.resultado", "Resultado")} span="col-span-12 md:col-span-4">
                  <span data-testid="consulta-resultado-venda-valor" className={`font-semibold ${String(venda.resultado ?? "").startsWith("-") ? "text-[var(--ds-erro)]" : ""}`}>{dinheiro(venda.resultado)}</span>
                </Dado>
              </div>
            </>
          ) : null}

          {itens.length ? (
            <>
              <SecaoForm titulo={mexeu ? t("finance.itensEEfeitosNoEstoque", "Itens e efeitos no estoque") : t("finance.itens", "Itens")} />
              {itens.map((/** @type {any} */ i) => (
                <div key={i.id ?? i.ordem} className="col-span-12 min-w-0 rounded-lg !rounded-[var(--ds-r-card)] border border-[var(--ds-borda)] bg-[var(--ds-superficie)] p-3" data-testid={`consulta-item-${i.ordem}`}>
                  <div className="grid grid-cols-12 gap-3">
                    <Dado rotulo={t("finance.item", "Item {{ordem}}", { ordem: i.ordem })} span="col-span-12 md:col-span-4">
                      <span className="uppercase">{i.tipo_item === "SERVICO" ? i.descricao || t("finance.servico", "Serviço") : i.produto_nome || "—"}</span>
                    </Dado>
                    <Dado rotulo={t("finance.local", "Local")}>{i.local_estoque_nome || "—"}</Dado>
                    <Dado rotulo={t("finance.quantidade", "Quantidade")}>
                      {formatarNumero(i.quantidade, { locale, casasMax: 4 })} {i.unidade}
                      {/* D-PROD-162: o "(… kg)" é só do SACO (o mesmo de antes para KG/SACO/UN); item em L não o ganha. */}
                      {i.quantidade_estoque && i.unidade === "SACO" ? ` (${formatarNumero(i.quantidade_estoque, { locale, casasMax: 4 })} kg)` : ""}
                    </Dado>
                    <Dado rotulo={t("finance.valorUnitario", "Valor unitário")}>{formatarNumero(i.valor_unitario, { locale, casasMin: c.casas, casasMax: 6 })}</Dado>
                    {i.lote_fabricante ? <Dado rotulo={t("finance.lote", "Lote")}>{i.lote_fabricante}</Dado> : null}
                    {i.data_validade ? <Dado rotulo={t("finance.validade", "Validade")}>{formatarDia(i.data_validade, locale)}</Dado> : null}
                    {/* Custo de aquisição líquido: subtotal, desconto/acréscimo rateados, líquido e, na compra, o custo do lote. */}
                    <div className="col-span-12 min-w-0">
                      <ValoresRateadosDoItem item={i} c={c} prefixo={`consulta-item-${i.ordem}`} />
                    </div>
                    {porItem ? (
                      <div className="col-span-12 min-w-0">
                        <ClassificacaoDoItem linhas={i.rateios} c={c} testId={`consulta-item-${i.ordem}-classificacao`} />
                      </div>
                    ) : null}
                    {i.tipo_item === "MERCADORIA" && efeito === EFEITO_GERA ? (
                      <Dado rotulo={t("finance.efeitoNoEstoque", "Efeito no estoque")} span="col-span-12">
                        <span className="text-[12px] font-normal">
                          {/* D-PROD-645: sem ids internos nem "FIFO": o que aconteceu no estoque e, na venda, os lotes usados. */}
                          {i.movimentacao_estoque_id ? (pagar ? t("finance.entradaRegistradaNoEstoque", "Entrada registrada no estoque") : t("finance.saidaRegistradaNoEstoque", "Saída registrada no estoque")) : t("finance.semMovimentoNoEstoque", "Sem movimento no estoque")}
                          {i.movimentacao_estorno_id ? t("finance.excluidaDoEstoque", " · excluída do estoque") : ""}
                          {Array.isArray(i.consumos) && i.consumos.length
                            ? ` · ${i.consumos.length === 1 ? t("finance.loteUsado", "lote usado") : t("finance.lotesUsados", "lotes usados")}: ${i.consumos
                                .map((/** @type {any} */ k) => `${formatarNumero(k.quantidade, { locale, casasMax: 4 })} ${unidadeDoEstoque(i)} a ${formatarNumero(k.custo_unitario, { locale, casasMin: 2, casasMax: 8 })}/${unidadeDoEstoque(i)}`)
                                .join("; ")}`
                            : ""}
                        </span>
                      </Dado>
                    ) : null}
                  </div>
                </div>
              ))}
              {itens.every(temRateioDoItem) ? (
                <div className="col-span-12 min-w-0 space-y-1">
                  <TotaisRateioItens itens={itens} valorTotal={d.valor_total} c={c} testId="consulta-rateio-totais" />
                  {itens.some((/** @type {any} */ i) => typeof i.residuo_custo === "string") ? (
                    <NotaResiduoCusto testId="consulta-rateio-nota-residuo" comLitros={itens.some((/** @type {any} */ i) => i.unidade === "L")} />
                  ) : null}
                </div>
              ) : null}
            </>
          ) : null}

          {/* D-PROD-721: as despesas de aquisição da compra (entram no custo da mercadoria). */}
          {Array.isArray(d.despesas) && d.despesas.length ? (
            <>
              <SecaoForm titulo={t("finance.despesasDaCompra", "Despesas da compra")} />
              {d.despesas.map((/** @type {any} */ x, /** @type {number} */ k) => (
                <div key={x.ordem ?? k} className="col-span-12 min-w-0 rounded-lg !rounded-[var(--ds-r-card)] border border-[var(--ds-borda)] bg-[var(--ds-superficie)] p-3" data-testid={`consulta-despesa-${k + 1}`}>
                  <div className="grid grid-cols-12 gap-3">
                    <Dado rotulo={rotuloDoTipoDespesa(x.tipo)} span="col-span-12 md:col-span-4">{x.descricao || "—"}</Dado>
                    <Dado rotulo={t("finance.valor", "Valor")}>{dinheiro(x.valor)}</Dado>
                    <Dado rotulo={t("finance.rateio", "Rateio")}>{x.criterio === "QUANTIDADE" ? t("finance.pelaQuantidade", "Pela quantidade") : t("finance.peloValor", "Pelo valor")}</Dado>
                    <Dado rotulo={t("finance.cobrada", "Cobrada")}>{COBRANCAS_DESPESA.find((o) => o.value === x.cobranca)?.label ?? "—"}</Dado>
                    {x.fornecedor_nome || x.documento_numero ? (
                      <Dado rotulo={t("finance.fatura", "Fatura")} span="col-span-12">{[x.fornecedor_nome, x.documento_numero ? `doc. ${x.documento_numero}` : null].filter(Boolean).join(" · ")}</Dado>
                    ) : null}
                  </div>
                </div>
              ))}
            </>
          ) : null}

          <SecaoForm titulo={porItem ? t("finance.rateioPorItemResumoConsolidado", "Rateio por item — resumo consolidado") : t("finance.rateio", "Rateio")} />
          {porItem ? (
            <div className="col-span-12 min-w-0">
              <ResumoConsolidado linhas={consolidadoDoDetalhe(d, c.casas)} valorTotal={d.valor_total} c={c} testId="consulta-rateio-consolidado" />
            </div>
          ) : null}
          {(porItem ? [] : rateios).map((/** @type {any} */ r) => (
            <div key={r.ordem} className="col-span-12 min-w-0 rounded-lg !rounded-[var(--ds-r-card)] border border-[var(--ds-borda)] bg-[var(--ds-superficie)] p-3" data-testid={`consulta-rateio-${r.ordem}`}>
              <div className="grid grid-cols-12 gap-3">
                <Dado rotulo={t("finance.natureza", "Natureza {{ordem}}", { ordem: r.ordem })} span="col-span-12 md:col-span-6 xl:col-span-4">
                  <span className="uppercase">{r.natureza_nome || "—"}</span>
                </Dado>
                <Dado rotulo={t("finance.centroDeCusto", "Centro de custo")} span="col-span-6 md:col-span-3 xl:col-span-2">{r.centro_custo_nome || "—"}</Dado>
                <Dado rotulo={t("finance.centroDeResultado", "Centro de resultado")} span="col-span-6 md:col-span-3 xl:col-span-2">{r.centro_resultado_nome || "—"}</Dado>
                <Dado rotulo={t("finance.valor", "Valor")} span="col-span-6 md:col-span-3 xl:col-span-2">
                  {dinheiro(r.valor)}
                </Dado>
                <Dado rotulo="%" span="col-span-6 md:col-span-3 xl:col-span-2">
                  {r.percentual
                    ? `${formatarNumero(r.percentual, { locale, casasMin: 2, casasMax: 6 })}%`
                    : d.valor_total && r.valor
                      ? `${formatarNumero(percentualDe(r.valor, d.valor_total, c.casas, 2) ?? "0", { locale, casasMin: 2, casasMax: 2 })}%`
                      : "—"}
                </Dado>
              </div>
            </div>
          ))}

          <SecaoForm titulo={pagar ? t("finance.titulosAPagar", "Títulos a pagar") : t("finance.titulosAReceber", "Títulos a receber")} />
          {confirmado ? (
            <div className="col-span-12">
              <AvisoGestao tone="blue" testId="aviso-sem-conciliacao">
                {t("finance.baixaRegistroGerencialManualDoPagamentoRecebimento", "Baixa = registro gerencial manual do pagamento/recebimento. Não há conciliação bancária: “quitado” não significa confirmado pelo banco.")}
              </AvisoGestao>
            </div>
          ) : null}
          {titulos.map((/** @type {any} */ tt) => {
            const liquidavel = confirmado && (tt.status === "ABERTO" || tt.status === "PARCIAL");
            return (
              <div key={tt.id} className="col-span-12 min-w-0 rounded-lg !rounded-[var(--ds-r-card)] border border-[var(--ds-borda)] bg-[var(--ds-superficie)] p-3" data-testid={`titulo-${tt.numero_parcela}`}>
                <div className="grid grid-cols-12 items-start gap-3">
                  <Dado rotulo={t("finance.parcela", "Parcela")} span="col-span-6 md:col-span-2">
                    {tt.numero_parcela}/{tt.total_parcelas}
                  </Dado>
                  <Dado rotulo={t("finance.vencimento", "Vencimento")} span="col-span-6 md:col-span-2">
                    {formatarDia(tt.vencimento, locale)}
                  </Dado>
                  <Dado rotulo={t("finance.valor", "Valor")} span="col-span-6 md:col-span-2">
                    {dinheiro(tt.valor)}
                  </Dado>
                  <Dado rotulo={pagar ? t("finance.pago", "Pago") : t("finance.recebido", "Recebido")} span="col-span-6 md:col-span-2">
                    {dinheiro(tt.valor_liquidado)}
                  </Dado>
                  <Dado rotulo={t("finance.saldo", "Saldo")} span="col-span-6 md:col-span-2">
                    <span data-testid={`titulo-${tt.numero_parcela}-saldo`}>{dinheiro(tt.saldo)}</span>
                  </Dado>
                  <Dado rotulo={t("common.situacao", "Situação")} span="col-span-6 md:col-span-2">
                    {tituloVencido(tt, hoje) ? (
                      <Selo status="VENCIDO" rotulo={t("common.vencido", "Vencido")} testId={`titulo-${tt.numero_parcela}-status`} />
                    ) : (
                      <Selo status={tt.status} rotulo={ROTULO_STATUS_TITULO[/** @type {keyof typeof ROTULO_STATUS_TITULO} */ (tt.status)] ?? tt.status} testId={`titulo-${tt.numero_parcela}-status`} />
                    )}
                  </Dado>
                  {liquidavel && acoes.liquidar ? (
                    <div className="col-span-12">
                      <button
                        type="button"
                        className={`${BOTAO} ds-botao--principal border-[var(--ds-acento-texto)] bg-[color-mix(in_srgb,var(--ds-acento)_12%,transparent)] text-[var(--ds-acento-texto)] hover:bg-[color-mix(in_srgb,var(--ds-acento)_20%,transparent)]`}
                        onClick={() => onLiquidar(tt)}
                        disabled={ocupado}
                        data-testid={`botao-liquidar-${tt.numero_parcela}`}
                      >
                        <HandCoins size={16} aria-hidden /> {pagar ? t("finance.registrarPagamento", "Registrar pagamento") : t("finance.registrarRecebimento", "Registrar recebimento")}
                      </button>
                    </div>
                  ) : null}
                  {(tt.liquidacoes ?? []).length ? (
                    <ul className="col-span-12 space-y-1.5" aria-label={t("finance.baixasDaParcela", "Baixas da parcela {{numero_parcela}}", { numero_parcela: tt.numero_parcela })}>
                      {(tt.liquidacoes ?? []).map((/** @type {any} */ l) =>
                        ehLinhaDeEstorno(l) ? (
                          <li
                            key={l.id}
                            data-testid={`liquidacao-${l.id}`}
                            className="flex flex-wrap items-center gap-2 rounded-[var(--ds-r-card)] border border-[var(--ds-aviso-borda)] bg-[var(--ds-aviso-fundo)] px-2 py-1.5 text-[12px] text-[var(--ds-aviso-texto)]"
                          >
                            <Undo2 size={14} aria-hidden />
                            <span className="font-medium">{tn("finance.estornoDe", "Estorno de {{valor}}", { valor: dinheiro(l.valor) })}</span>
                            <span>{tn("finance.em", "em {{data}}", { data: formatarDia(l.data, locale) })}</span>
                            {l.motivo ? <span className="break-words">{tn("finance.motivo2", "· motivo: {{motivo}}", { motivo: l.motivo })}</span> : null}
                            <span>· {quem(l.registrado_por)}</span>
                          </li>
                        ) : (
                          <li
                            key={l.id}
                            data-testid={`liquidacao-${l.id}`}
                            className={`flex flex-wrap items-center gap-2 rounded-[var(--ds-r-card)] border px-2 py-1.5 text-[12px] ${l.estornada ? "border-[var(--ds-borda)] bg-[var(--ds-superficie-2)] text-[var(--ds-texto-3)]" : "border-[color-mix(in_srgb,var(--ds-acento)_35%,transparent)] bg-[color-mix(in_srgb,var(--ds-acento)_12%,transparent)]"}`}
                          >
                            <span className={l.estornada ? "line-through" : "font-medium"}>{dinheiro(l.valor)}</span>
                            <span>{tn("finance.em", "em {{data}}", { data: formatarDia(l.data, locale) })}</span>
                            <span>· {ROTULO_METODO[/** @type {keyof typeof ROTULO_METODO} */ (l.metodo)] ?? l.metodo ?? "—"}</span>
                            {l.referencia ? <span>{tn("finance.ref", "· ref. {{referencia}}", { referencia: l.referencia })}</span> : null}
                            {l.observacao ? <span className="break-words">· {l.observacao}</span> : null}
                            <span>· {quem(l.registrado_por)}</span>
                            {l.estornada ? <Selo status="CANCELADO" rotulo={t("finance.estornada", "Estornada")} testId={`liquidacao-${l.id}-estornada`} /> : null}
                            {!l.estornada && confirmado && acoes.estornar ? (
                              <button
                                type="button"
                                className={`${BOTAO} ds-botao--secundario ml-auto border-[var(--ds-aviso-borda)] bg-[var(--ds-superficie)] text-[var(--ds-aviso-texto)] hover:bg-[var(--ds-aviso-fundo)]`}
                                onClick={() => onEstornar(l, tt)}
                                disabled={ocupado}
                                data-testid={`botao-estornar-${l.id}`}
                              >
                                <Undo2 size={14} aria-hidden /> {t("finance.estornarBaixa", "Estornar baixa")}
                              </button>
                            ) : null}
                          </li>
                        ),
                      )}
                    </ul>
                  ) : null}
                </div>
              </div>
            );
          })}

          {eventos.length ? (
            <>
              <SecaoForm titulo={t("finance.historicoDeRevisoesEExclusao", "Histórico de revisões e exclusão")} />
              <ul className="col-span-12 min-w-0 space-y-2" data-testid="historico-revisoes">
                {eventos.map((/** @type {any} */ e, /** @type {number} */ k) => (
                  <li
                    key={`${e.tipo}-${e.em}-${k}`}
                    className="min-w-0 rounded-[var(--ds-r-card)] border border-[var(--ds-borda)] bg-[var(--ds-superficie)] p-3 text-[12px]"
                    data-testid={`evento-revisao-${k}`}
                  >
                    <p className="break-words font-semibold">
                      {tn("finance.versao", "{{e}} · versão {{versao_anterior}} → {{versao_nova}}", { e: rotuloDoEvento(e, comMercadoria && !mexeu), versao_anterior: e.versao_anterior ?? "—", versao_nova: e.versao_nova ?? "—" })}
                    </p>
                    <p className="break-words">
                      {tn("finance.lancamentoN", "{{em}} · {{por}} · lançamento nº {{numero_original}}", { em: formatarInstante(e.em, locale, fuso), por: quem(e.por), numero_original: e.numero_original ?? d.numero ?? "—" })}
                    </p>
                    <p className="break-words">{tn("finance.motivo", "Motivo: {{motivo}}", { motivo: e.motivo || "—" })}</p>
                    {e.modo === "SUBSTITUICAO" ? (
                      <div className="flex min-w-0 flex-wrap gap-2">
                        {linkVersao(e.operacao_id, t("finance.verVersaoAnterior", "Ver versão anterior"), `evento-revisao-${k}-anterior`)}
                        {linkVersao(e.operacao_nova_id, t("finance.verVersaoCorrigida", "Ver versão corrigida"), `evento-revisao-${k}-corrigida`)}
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            </>
          ) : null}

          <SecaoForm titulo={t("finance.historicoDeAlteracoes", "Histórico de alterações")} />
          <ul className="col-span-12 space-y-1 text-[12px]" data-testid="historico-lancamento">
            {historico.length ? (
              historico.map((/** @type {any} */ h, /** @type {number} */ k) => (
                <li key={`${h.acao}-${h.em}-${k}`} className="flex flex-wrap gap-2">
                  <span className="font-medium">{ACOES_HISTORICO[h.acao] ?? h.acao}</span>
                  <span>{formatarInstante(h.em, locale, fuso)}</span>
                  <span className="text-[var(--ds-texto-2)]">{h.usuario_login || t("finance.sistema", "sistema")}</span>
                </li>
              ))
            ) : (
              <li className="text-[var(--ds-texto-2)]">{t("finance.semRegistros", "Sem registros.")}</li>
            )}
          </ul>
        </div>
      </div>
    </CadastroFormShell>
  );
}
