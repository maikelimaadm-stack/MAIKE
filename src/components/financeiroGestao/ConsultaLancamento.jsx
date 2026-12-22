import React from "react";
import { Ban, Calendar, HandCoins, History, Link2, Trash2, Undo2, Unlink } from "lucide-react";
import CadastroFormShell from "@/components/cadastro/base1/CadastroFormShell";
import { AvisoGestao } from "@/components/gestao/GestaoFormParts";
import { comparar, ehCanonico, ehPositivo, formatarMoeda, formatarNumero, percentualDe, somar } from "@/lib/dinheiroDecimal";
import { formatarDia, formatarInstante, hojeNoFuso } from "@/lib/diaCivil";
import {
  ClassificacaoDoItem,
  NotaResiduoCusto,
  ResumoConsolidado,
  temRateioDoItem,
  unidadeDeEstoque,
} from "@/components/financeiroGestao/RateioItensLancamento";
import { COBRANCAS_DESPESA, rotuloDoTipoDespesa } from "@/lib/estoqueDespesasRegras";
import { EFEITO_GERA, EFEITO_NENHUM, EFEITO_VINCULADO, documentoLigado, efeitoNoEstoque, mexeuNoEstoque, nomeDoDocumento } from "@/lib/vinculoEstoqueRegras";
import { consolidarRateio, escopoDoRateio } from "@/lib/rateioPorItem";
import { DirecaoLancamento, prazoDoVencimento } from "@/components/financeiroGestao/LancamentoNaLista";
import { ROTULO_SITUACAO_REGISTRO, Selo } from "@/components/financeiroGestao/SeloLancamento";
import { situacaoDoLancamento, tituloVencido } from "@/components/financeiroGestao/lancamentoModelo";
import {
  ROTULO_CONDICAO,
  ROTULO_CONTEUDO,
  ROTULO_METODO,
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

/** Tipo/modo de um evento de revisão. @param {any} e @param {boolean} [semEstoque] o lançamento é ligado ao Estoque ou só financeiro */
const rotuloDoEvento = (e, semEstoque = false) => {
  if (e?.tipo === "EXCLUSAO") return t("finance.exclusao", "Exclusão");
  if (e?.modo === "SUBSTITUICAO") return semEstoque ? t("finance.correcaoComSubstituicaoEstoqueMantido", "Correção com substituição (estoque mantido)") : t("finance.correcaoComSubstituicaoEstoqueRefeito", "Correção com substituição (estoque refeito)");
  if (e?.modo === "NO_LUGAR") return t("finance.correcaoNoLugarEstoqueMantido", "Correção no lugar (estoque mantido)");
  return t("finance.correcao", "Correção");
};

/** D-PROD-645: unidade de estoque do item (a do cadastro; sem ela, L para litros e kg nos demais). @param {any} i */
const unidadeDoEstoque = (i) => unidadeDeEstoque(i);

/** Linha de estorno que o servidor devolve junto das baixas (só exibição). @param {any} l */
const ehLinhaDeEstorno = (l) => l?.tipo === "ESTORNO";

/** Rótulo e valor; vazio não ocupa lugar na tela (D-PROD-727). @param {{ rotulo: string, children: React.ReactNode, largo?: boolean }} props */
function Par({ rotulo, children, largo = false }) {
  if (children === null || children === undefined || children === "") return null;
  return (
    <div className={`lf-par${largo ? " lf-par--largo" : ""}`}>
      <dt>{rotulo}</dt>
      <dd>{children}</dd>
    </div>
  );
}

/** Número em destaque do topo. @param {{ rotulo: string, children: React.ReactNode, principal?: boolean, vencido?: boolean, className?: string }} props */
function Numero({ rotulo, children, principal = false, vencido = false, className = "" }) {
  return (
    <div className={`lf-numeros__par${principal ? " is-principal" : ""}${vencido ? " is-vencido" : ""} ${className}`.trim()}>
      <span className="lf-numeros__rotulo">{rotulo}</span>
      <span className="lf-numeros__valor">{children}</span>
    </div>
  );
}

/** Um grupo do registro: o título e o conteúdo. @param {{ titulo: string, children: React.ReactNode, className?: string }} props */
function Secao({ titulo, children, className = "" }) {
  return (
    <section className={`lf-secao ${className}`.trim()}>
      <h3 className="lf-secao__titulo">{titulo}</h3>
      {children}
    </section>
  );
}

/** Soma só do que veio como decimal do servidor. @param {unknown[]} valores @param {number} casas */
const somaCanonica = (valores, casas) => {
  try {
    return somar(valores.filter(ehCanonico).map(String), casas);
  } catch {
    return "0";
  }
};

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
  const emAberto = confirmado ? titulos.filter((x) => x.status === "ABERTO" || x.status === "PARCIAL") : [];
  const vencido = emAberto.some((x) => tituloVencido(x, hoje));
  const proximo = emAberto.map((x) => String(x.vencimento ?? "")).filter(Boolean).sort()[0] ?? "";
  const saldoAberto = somaCanonica(emAberto.map((x) => x.saldo), c.casas);
  const quitado = somaCanonica(titulos.map((x) => x.valor_liquidado), c.casas);
  const prazo = proximo ? prazoDoVencimento(proximo, hoje) : "";
  // Uma parcela só, sem baixa: o topo já diz tudo. Com mais de uma, ou com baixa, elas vão em linhas.
  const parcelaNoTopo = titulos.length === 1 && emAberto.length === 1 && !(titulos[0].liquidacoes ?? []).length;
  const situacaoDoDocumento = situacaoDoLancamento(d);
  const situacao = situacaoDoDocumento === "CONFIRMADO" && vencido ? "VENCIDO" : situacaoDoDocumento;
  const comAcoesDoDocumento = confirmado && ((acoes.excluir && onExcluir) || acoes.cancelar);
  const semSimbolo = (/** @type {unknown} */ v) => (ehCanonico(v) ? formatarNumero(String(v), { locale, casasMin: c.casas, casasMax: c.casas }) : "—");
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

  /** O botão da baixa, no topo ou na linha da parcela. @param {any} tt */
  const botaoBaixa = (tt) => (
    <button
      type="button"
      className={`${BOTAO} ds-botao--principal lf-baixar border-[var(--ds-acento-texto)] bg-[color-mix(in_srgb,var(--ds-acento)_12%,transparent)] text-[var(--ds-acento-texto)] hover:bg-[color-mix(in_srgb,var(--ds-acento)_20%,transparent)]`}
      onClick={() => onLiquidar(tt)}
      disabled={ocupado}
      data-testid={`botao-liquidar-${tt.numero_parcela}`}
    >
      <HandCoins size={16} aria-hidden /> {pagar ? t("finance.registrarPagamento", "Registrar pagamento") : t("finance.registrarRecebimento", "Registrar recebimento")}
    </button>
  );
  /** Situação da parcela em palavras. @param {any} tt */
  const rotuloDaParcela = (tt) => (tituloVencido(tt, hoje) ? t("common.vencido", "Vencido") : ROTULO_STATUS_TITULO[/** @type {keyof typeof ROTULO_STATUS_TITULO} */ (tt.status)] ?? tt.status);
  const avisoDaBaixa = confirmado ? <span data-testid="aviso-sem-conciliacao">{t("finance.baixaRegistroGerencialManualDoPagamentoRecebimento", "Baixa = registro gerencial manual do pagamento/recebimento. Não há conciliação bancária: “quitado” não significa confirmado pelo banco.")}</span> : null;
  /** Desconto, acréscimo e subtotal só ganham coluna quando mudam o líquido de algum item. */
  const comSubtotal = itens.some((/** @type {any} */ i) => temRateioDoItem(i) && ehCanonico(i.valor_total) && ehCanonico(i.valor_liquido) && comparar(i.valor_total, i.valor_liquido) !== 0);
  const itensConferem = itens.length > 0 && itens.every(temRateioDoItem);
  const totalDosItens = itensConferem ? somaCanonica(itens.map((/** @type {any} */ i) => i.valor_liquido), c.casas) : null;
  const confere = totalDosItens !== null && ehCanonico(d.valor_total) && comparar(totalDosItens, d.valor_total) === 0;
  const textoDoEstoque = confirmado && comMercadoria ? (
    efeito === EFEITO_VINCULADO
                    ? (pagar ? t("finance.aMercadoriaEntrouPela", "A mercadoria entrou pela {{ligado}}.", { ligado: ligado || t("finance.doEstoque", "{{direcao}} do Estoque", { direcao: nomeDoDocumento(d.direcao) }) }) : t("finance.aMercadoriaSaiuPela", "A mercadoria saiu pela {{ligado}}.", { ligado: ligado || t("finance.doEstoque", "{{direcao}} do Estoque", { direcao: nomeDoDocumento(d.direcao) }) }))
                    : efeito === EFEITO_NENHUM
                      ? (pagar ? t("finance.soNoFinanceiroEsteLancamentoNaoDeu", "Só no financeiro: este lançamento não deu entrada no estoque.") : t("finance.soNoFinanceiroEsteLancamentoNaoDeu2", "Só no financeiro: este lançamento não deu saída no estoque."))
                      : (pagar ? t("finance.esteLancamentoDeuEntradaNoEstoque", "Este lançamento deu entrada no estoque.") : t("finance.esteLancamentoDeuSaidaNoEstoque", "Este lançamento deu saída no estoque."))
  ) : null;
  return (
    <CadastroFormShell embedded title={t("finance.consultaDoLancamento", "Consulta do lançamento")}>
      <div className="mg-b1-record-form" data-testid="consulta-lancamento">
        <div className="b1 lf-registro">
          <div className="lf-registro__topo">
            <h2 className="lf-registro__parceiro">{d.parceiro_nome || "—"}</h2>
            <div className="lf-registro__sub">
              <Selo status={situacao} rotulo={ROTULO_SITUACAO_REGISTRO[situacao] ?? d.status} testId="status-lancamento" />
              <span className="lf-registro__tipo">
                <DirecaoLancamento direcao={d.direcao} /> · {ROTULO_CONTEUDO[/** @type {keyof typeof ROTULO_CONTEUDO} */ (d.conteudo)] ?? d.conteudo} · {ROTULO_CONDICAO[/** @type {keyof typeof ROTULO_CONDICAO} */ (d.condicao)] ?? d.condicao}
              </span>
            </div>
          </div>
          {/* No celular as duas vão para o fim da tela (CSS): longe do "Registrar recebimento". */}
          {comAcoesDoDocumento ? (
            <div className="lf-registro__acoes">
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
          {situacaoDoDocumento === "EXCLUIDO" ? (
            <div className="lf-registro__aviso">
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
          ) : situacaoDoDocumento === "SUBSTITUIDO" ? (
            <div className="lf-registro__aviso">
              <AvisoGestao testId="aviso-substituido">
                <p className="break-words">
                  {tn("finance.versaoAnteriorSubstituidaPorCorrecaoEm", "Versão anterior, substituída por correção em {{retificado_em}}", { retificado_em: formatarInstante(d.retificado_em, locale, fuso) })}
                  {substituidoPor?.numero != null ? t("finance.oLancamentoAtualEON", ": o lançamento atual é o nº {{numero}}", { numero: substituidoPor.numero }) : ""}. {desfeito}
                </p>
                {linkVersao(substituidoPor?.id, t("finance.verLancamentoAtual", "Ver lançamento atual"), "link-lancamento-atual")}
              </AvisoGestao>
            </div>
          ) : d.status === "CANCELADO" ? (
            <div className="lf-registro__aviso">
              <AvisoGestao testId="aviso-cancelado">
                {tn("finance.canceladoEmPorMotivo", "Cancelado em {{cancelado_em}} por {{cancelado_por}}. Motivo: {{motivo_cancelamento}}. {{desfeito}}", { cancelado_em: formatarInstante(d.cancelado_em, locale, fuso), cancelado_por: quem(d.cancelado_por), motivo_cancelamento: d.motivo_cancelamento || "—", desfeito })}
              </AvisoGestao>
            </div>
          ) : null}
          {substitui ? (
            <div className="lf-registro__aviso">
              <AvisoGestao tone="blue" testId="aviso-substitui">
                <p className="break-words">
                  {substitui.numero != null ? tn("finance.esteLancamentoEAVersaoCorrigidaSubstitui", "Este lançamento é a versão {{versao}}, corrigida: substitui a versão anterior (nº {{numero}})", { versao: d.versao ?? "—", numero: substitui.numero }) : tn("finance.esteLancamentoEAVersaoCorrigidaSubstitui2", "Este lançamento é a versão {{versao}}, corrigida: substitui a versão anterior", { versao: d.versao ?? "—" })}
                  {mexeu || !comMercadoria ? t("finance.cujosEfeitosForamDesfeitos", ", cujos efeitos foram desfeitos.") : "."}
                </p>
                {linkVersao(substitui.id, t("finance.verVersaoAnterior", "Ver versão anterior"), "link-versao-anterior")}
              </AvisoGestao>
            </div>
          ) : null}

          <div className="lf-numeros" data-testid={parcelaNoTopo ? "titulo-1" : undefined}>
            {emAberto.length ? (
              <>
                <Numero rotulo={t("finance.emAberto", "Em aberto")} principal vencido={vencido}>
                  <span data-testid={parcelaNoTopo ? "titulo-1-saldo" : "consulta-em-aberto"}>{dinheiro(saldoAberto)}</span>
                </Numero>
                <Numero rotulo={titulos.length > 1 ? t("finance.proxVencimento", "Próx. vencimento") : t("finance.vencimento", "Vencimento")} vencido={vencido} className="lf-numeros__par--vencimento">
                  <Calendar size={15} aria-hidden />
                  <span className="lf-numeros__dia">{formatarDia(proximo, locale)}</span>
                  {prazo ? <small>{vencido ? t("finance.vencidoPrazo", "vencido {{prazo}}", { prazo }) : prazo}</small> : null}
                </Numero>
              </>
            ) : null}
            <Numero rotulo={t("finance.total", "Total")} principal={!emAberto.length} className="lf-numeros__par--lado">
              <span data-testid="consulta-total">{dinheiro(d.valor_total)}</span>
            </Numero>
            {confirmado && titulos.length ? (
              <Numero rotulo={pagar ? t("finance.pago", "Pago") : t("finance.recebido", "Recebido")} className="lf-numeros__par--lado">
                {dinheiro(quitado)}
              </Numero>
            ) : null}
            {emAberto.length === 1 && acoes.liquidar ? <div className="lf-numeros__acao">{botaoBaixa(emAberto[0])}</div> : null}
          </div>
          {parcelaNoTopo ? (
            <p className="lf-nota">
              {t("finance.parcela", "Parcela")} {titulos[0].numero_parcela}/{titulos[0].total_parcelas} · <span data-testid={`titulo-${titulos[0].numero_parcela}-status`}>{rotuloDaParcela(titulos[0])}</span>. {avisoDaBaixa}
            </p>
          ) : null}

          {!parcelaNoTopo && titulos.length ? (
            <Secao titulo={pagar ? t("finance.titulosAPagar", "Títulos a pagar") : t("finance.titulosAReceber", "Títulos a receber")}>
              <div className="lf-tabela lf-tabela--parcelas">
                <div className="lf-tabela__cab" aria-hidden>
                  <span>{t("finance.parcela", "Parcela")}</span>
                  <span>{t("finance.vencimento", "Vencimento")}</span>
                  <span>{t("common.situacao", "Situação")}</span>
                  <span className="is-num">{t("finance.valor", "Valor")}</span>
                  <span className="is-num">{pagar ? t("finance.pago", "Pago") : t("finance.recebido", "Recebido")}</span>
                  <span className="is-num">{t("finance.saldo", "Saldo")}</span>
                </div>
                {titulos.map((/** @type {any} */ tt) => {
                  const liquidavel = confirmado && (tt.status === "ABERTO" || tt.status === "PARCIAL");
                  const atrasada = tituloVencido(tt, hoje);
                  return (
                    <div key={tt.id} className="lf-tabela__item" data-testid={`titulo-${tt.numero_parcela}`}>
                      <div className="lf-tabela__linha">
                        <span className="lf-parcela__n">
                          <span className="lf-so-estreito">{t("finance.parcela", "Parcela")} </span>
                          {tt.numero_parcela}/{tt.total_parcelas}
                        </span>
                        <span className={`lf-parcela__dia${atrasada ? " is-vencido" : ""}`}>
                          {formatarDia(tt.vencimento, locale)}
                          {liquidavel ? <small> {prazoDoVencimento(tt.vencimento, hoje)}</small> : null}
                        </span>
                        <span className="lf-parcela__selo">
                          <Selo status={atrasada ? "VENCIDO" : tt.status} rotulo={rotuloDaParcela(tt)} testId={`titulo-${tt.numero_parcela}-status`} />
                        </span>
                        <span className="lf-parcela__valor is-num" data-rotulo={t("finance.valor", "Valor")}>{semSimbolo(tt.valor)}</span>
                        <span className="lf-parcela__pago is-num" data-rotulo={pagar ? t("finance.pago", "Pago") : t("finance.recebido", "Recebido")}>{semSimbolo(tt.valor_liquidado)}</span>
                        <span className="lf-parcela__saldo is-num is-forte" data-rotulo={t("finance.saldo", "Saldo")} data-testid={`titulo-${tt.numero_parcela}-saldo`}>{dinheiro(tt.saldo)}</span>
                      </div>
                      {liquidavel && acoes.liquidar && emAberto.length > 1 ? <div className="lf-tabela__acao">{botaoBaixa(tt)}</div> : null}
                      {(tt.liquidacoes ?? []).length ? (
                    <ul className="lf-baixas" aria-label={t("finance.baixasDaParcela", "Baixas da parcela {{numero_parcela}}", { numero_parcela: tt.numero_parcela })}>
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
                  );
                })}
              </div>
              {avisoDaBaixa ? <p className="lf-nota">{avisoDaBaixa}</p> : null}
            </Secao>
          ) : null}

          {itens.length ? (
            <Secao titulo={t("finance.itens", "Itens")}>
              <div className={`lf-tabela lf-tabela--itens${comSubtotal ? " is-com-subtotal" : ""}`}>
                <div className="lf-tabela__cab" aria-hidden>
                  <span>{t("finance.produto", "Produto")}</span>
                  <span>{t("finance.local", "Local")}</span>
                  <span className="is-num">{t("finance.quantidade", "Quantidade")}</span>
                  <span className="is-num">{t("finance.valorUnit", "Valor unit.")}</span>
                  {comSubtotal ? <span className="is-num">{t("finance.subtotal", "Subtotal")}</span> : null}
                  <span className="is-num">{t("finance.desconto", "Desconto")}</span>
                  <span className="is-num">{t("finance.acrescimo", "Acréscimo")}</span>
                  <span className="is-num">{t("finance.liquido", "Líquido")}</span>
                </div>
                {itens.map((/** @type {any} */ i) => {
                  const prefixo = `consulta-item-${i.ordem}`;
                  const comRateio = temRateioDoItem(i);
                  const liquido = comRateio ? i.valor_liquido : i.valor_total;
                  const unidade = unidadeDoEstoque(i);
                  const despesas = temValor(i.valor_despesas_externas);
                  return (
                    <div key={i.id ?? i.ordem} className="lf-tabela__item" data-testid={prefixo}>
                      <div className="lf-tabela__linha">
                        <span className="lf-item__nome">{i.tipo_item === "SERVICO" ? i.descricao || t("finance.servico", "Serviço") : i.produto_nome || "—"}</span>
                        <span className="lf-item__local">{i.local_estoque_nome || "—"}</span>
                        <span className="lf-item__qtd is-num">
                          {formatarNumero(i.quantidade, { locale, casasMax: 4 })} {i.unidade}
                          {/* D-PROD-162: o "(… kg)" é só do SACO (o mesmo de antes para KG/SACO/UN); item em L não o ganha. */}
                          {i.quantidade_estoque && i.unidade === "SACO" ? ` (${formatarNumero(i.quantidade_estoque, { locale, casasMax: 4 })} kg)` : ""}
                        </span>
                        <span className="lf-item__unit is-num">{formatarNumero(i.valor_unitario, { locale, casasMin: c.casas, casasMax: 6 })}</span>
                        {comSubtotal ? <span className="lf-item__sub is-num" data-rotulo={t("finance.subtotal", "Subtotal")} data-testid={`${prefixo}-subtotal`}>{semSimbolo(i.valor_total)}</span> : null}
                        <span className={`lf-item__desc is-num${temValor(i.valor_desconto_rateado) ? "" : " is-zero"}`} data-rotulo={t("finance.desconto", "Desconto")} data-testid={`${prefixo}-desconto`}>{comRateio ? semSimbolo(i.valor_desconto_rateado) : "—"}</span>
                        <span className={`lf-item__acr is-num${temValor(i.valor_acrescimo_rateado) ? "" : " is-zero"}`} data-rotulo={t("finance.acrescimo", "Acréscimo")} data-testid={`${prefixo}-acrescimo`}>{comRateio ? semSimbolo(i.valor_acrescimo_rateado) : "—"}</span>
                        <span className="lf-item__liq is-num is-forte" data-testid={`${prefixo}-liquido`}>{semSimbolo(liquido)}</span>
                      </div>
                      {i.lote_fabricante || i.data_validade || despesas || typeof i.custo_kg === "string" || typeof i.residuo_custo === "string" ? (
                        <p className="lf-item__mais">
                          {i.lote_fabricante ? <span>{t("finance.lote", "Lote")} {i.lote_fabricante}</span> : null}
                          {i.data_validade ? <span>{t("finance.validade", "Validade")} {formatarDia(i.data_validade, locale)}</span> : null}
                          {/* D-PROD-721: as despesas da compra só aparecem quando há (as deste lançamento já estão no acréscimo). */}
                          {despesas ? <span>{t("finance.despesasAParte", "Despesas à parte")} <b data-testid={`${prefixo}-despesas-externas`}>{dinheiro(i.valor_despesas_externas)}</b></span> : null}
                          {typeof i.custo_kg === "string" ? (
                            <span>
                              {despesas ? t("finance.custoComDespesas", "Custo/{{porUnidade}} (com despesas)", { porUnidade: unidade }) : t("finance.custoLiquido", "Custo/{{porUnidade}} (líquido)", { porUnidade: unidade })}{" "}
                              <b data-testid={`${prefixo}-custo-kg`}>{formatarMoeda(i.custo_kg, { ...c, casasMax: 8 })}/{unidade}</b>
                            </span>
                          ) : null}
                          {typeof i.residuo_custo === "string" ? <span>{t("finance.diferencaDeArredondamentoDoCusto", "Diferença de arredondamento do custo")} <b data-testid={`${prefixo}-residuo`}>{formatarMoeda(i.residuo_custo, { ...c, casasMax: 8 })}</b></span> : null}
                        </p>
                      ) : null}
                      {i.tipo_item === "MERCADORIA" && efeito === EFEITO_GERA ? (
                        <p className={`lf-item__efeito${i.movimentacao_estoque_id && !i.movimentacao_estorno_id && !(Array.isArray(i.consumos) && i.consumos.length) ? " is-simples" : ""}`}>
                          {/* D-PROD-645: sem ids internos nem "FIFO": o que aconteceu no estoque e, na venda, os lotes usados. */}
                          {i.movimentacao_estoque_id ? (pagar ? t("finance.entradaRegistradaNoEstoque", "Entrada registrada no estoque") : t("finance.saidaRegistradaNoEstoque", "Saída registrada no estoque")) : t("finance.semMovimentoNoEstoque", "Sem movimento no estoque")}
                          {i.movimentacao_estorno_id ? t("finance.excluidaDoEstoque", " · excluída do estoque") : ""}
                          {Array.isArray(i.consumos) && i.consumos.length
                            ? ` · ${i.consumos.length === 1 ? t("finance.loteUsado", "lote usado") : t("finance.lotesUsados", "lotes usados")}: ${i.consumos
                                .map((/** @type {any} */ k) => `${formatarNumero(k.quantidade, { locale, casasMax: 4 })} ${unidadeDoEstoque(i)} a ${formatarNumero(k.custo_unitario, { locale, casasMin: 2, casasMax: 8 })}/${unidadeDoEstoque(i)}`)
                                .join("; ")}`
                            : ""}
                        </p>
                      ) : null}
                      {porItem ? <ClassificacaoDoItem linhas={i.rateios} c={c} testId={`${prefixo}-classificacao`} /> : null}
                    </div>
                  );
                })}
                <div className="lf-tabela__pe" data-testid={confirmado && comMercadoria ? "consulta-estoque" : undefined}>
                  <p className="lf-tabela__conta">
                    {textoDoEstoque ? <span data-testid="consulta-estoque-texto">{textoDoEstoque}</span> : null}{" "}
                    {totalDosItens !== null ? (
                      <span className={confere ? "" : "is-erro"} role={confere ? undefined : "alert"}>
                        {confere
                          ? t("finance.liquidoConfereComOTotalDoDocumento2", "O líquido confere com o total do documento.")
                          : t("finance.liquidoNaoConfereComOTotalDo", "Σ líquido NÃO confere com o total do documento ({{valor}}). Recarregue antes de confirmar.", { valor: dinheiro(d.valor_total) })}
                      </span>
                    ) : null}
                  </p>
                  {totalDosItens !== null ? (
                    <p className="lf-tabela__soma" data-testid="consulta-rateio-totais">
                      <span>{t("finance.totalDosItens", "Total dos itens")}</span> <b data-testid="consulta-rateio-totais-liquido">{semSimbolo(totalDosItens)}</b>
                    </p>
                  ) : null}
                {confirmado && efeito === EFEITO_NENHUM && acoes.ligarEstoque && onLigarEstoque ? (
                  <button type="button" className={`${BOTAO} ds-botao--principal border-[var(--ds-acento-texto)] bg-[color-mix(in_srgb,var(--ds-acento)_12%,transparent)] text-[var(--ds-acento-texto)] hover:bg-[color-mix(in_srgb,var(--ds-acento)_20%,transparent)]`} onClick={onLigarEstoque} disabled={ocupado} data-testid="botao-ligar-estoque">
                    <Link2 size={16} aria-hidden /> {t("finance.ligarAoEstoque", "Ligar ao estoque")}
                  </button>
                ) : null}
                {confirmado && efeito === EFEITO_VINCULADO && acoes.ligarEstoque && onDesligarEstoque ? (
                  <button type="button" className={`${BOTAO} ds-botao--secundario border-[var(--ds-borda)] bg-[var(--ds-superficie)] text-[var(--ds-texto)] hover:bg-[var(--ds-superficie-2)]`} onClick={onDesligarEstoque} disabled={ocupado} data-testid="botao-desligar-estoque">
                    <Unlink size={16} aria-hidden /> {t("finance.desligarDoEstoque", "Desligar do estoque")}
                  </button>
                ) : null}
                </div>
              </div>
              {itensConferem && itens.some((/** @type {any} */ i) => typeof i.residuo_custo === "string") ? (
                <NotaResiduoCusto testId="consulta-rateio-nota-residuo" comLitros={itens.some((/** @type {any} */ i) => i.unidade === "L")} />
              ) : null}
            </Secao>
          ) : null}

          {/* D-PROD-721: as despesas de aquisição da compra (entram no custo da mercadoria). */}
          {Array.isArray(d.despesas) && d.despesas.length ? (
            <Secao titulo={t("finance.despesasDaCompra", "Despesas da compra")}>
              <ul className="lf-linhas">
                {d.despesas.map((/** @type {any} */ x, /** @type {number} */ k) => (
                  <li key={x.ordem ?? k} data-testid={`consulta-despesa-${k + 1}`}>
                    <span className="lf-linhas__nome">
                      {rotuloDoTipoDespesa(x.tipo)}
                      <small>
                        {[
                          x.descricao,
                          x.criterio === "QUANTIDADE" ? t("finance.pelaQuantidade", "Pela quantidade") : t("finance.peloValor", "Pelo valor"),
                          COBRANCAS_DESPESA.find((o) => o.value === x.cobranca)?.label,
                          x.fornecedor_nome,
                          x.documento_numero ? `doc. ${x.documento_numero}` : null,
                        ].filter(Boolean).join(" · ")}
                      </small>
                    </span>
                    <b>{dinheiro(x.valor)}</b>
                  </li>
                ))}
              </ul>
            </Secao>
          ) : null}

          {/* D-PROD-724: o resultado da venda (D-PROD-675), só leitura: a receita das mercadorias menos o custo delas. */}
          {venda ? (
            <Secao titulo={t("finance.resultadoDaVenda", "Resultado da venda")} className={porItem ? "" : "lf-secao--meia"}>
              <ul className="lf-linhas" data-testid="consulta-resultado-venda">
                <li><span className="lf-linhas__nome is-suave">{t("finance.receitaDasMercadorias", "Receita das mercadorias")}</span><span>{dinheiro(venda.receita_mercadorias)}</span></li>
                <li><span className="lf-linhas__nome is-suave">{t("finance.custoDasMercadorias", "Custo das mercadorias")}</span><span>{dinheiro(venda.custo_mercadorias)}</span></li>
                <li>
                  <b>{t("finance.resultado", "Resultado")}</b>
                  <b data-testid="consulta-resultado-venda-valor" className={String(venda.resultado ?? "").startsWith("-") ? "text-[var(--ds-erro)]" : "text-[var(--ds-acento-texto)]"}>{dinheiro(venda.resultado)}</b>
                </li>
              </ul>
            </Secao>
          ) : null}

          {porItem ? (
            <Secao titulo={t("finance.rateioPorItemResumoConsolidado", "Rateio por item — resumo consolidado")}>
              <ResumoConsolidado linhas={consolidadoDoDetalhe(d, c.casas)} valorTotal={d.valor_total} c={c} testId="consulta-rateio-consolidado" />
            </Secao>
          ) : rateios.length ? (
            <Secao titulo={t("finance.rateio", "Rateio")} className={venda ? "lf-secao--meia" : ""}>
              <ul className="lf-linhas">
                {rateios.map((/** @type {any} */ r) => (
                  <li key={r.ordem} data-testid={`consulta-rateio-${r.ordem}`}>
                    <span className="lf-linhas__nome">
                      <span className="uppercase">{r.natureza_nome || "—"}</span>
                      {r.centro_custo_nome || r.centro_resultado_nome ? (
                        <small>
                          {[
                            r.centro_custo_nome ? `${t("finance.centroDeCusto", "Centro de custo")}: ${r.centro_custo_nome}` : null,
                            r.centro_resultado_nome ? `${t("finance.centroDeResultado", "Centro de resultado")}: ${r.centro_resultado_nome}` : null,
                          ].filter(Boolean).join(" · ")}
                        </small>
                      ) : null}
                    </span>
                    <span className="is-suave">
                      {r.percentual
                        ? `${formatarNumero(r.percentual, { locale, casasMin: 2, casasMax: 6 })}%`
                        : d.valor_total && r.valor
                          ? `${formatarNumero(percentualDe(r.valor, d.valor_total, c.casas, 2) ?? "0", { locale, casasMin: 2, casasMax: 2 })}%`
                          : ""}
                    </span>
                    <span>{dinheiro(r.valor)}</span>
                  </li>
                ))}
              </ul>
            </Secao>
          ) : null}

          <Secao titulo={t("finance.dadosGerais", "Dados gerais")}>
            <dl className="lf-dados">
              <Par rotulo={t("finance.emissao", "Emissão")}>{formatarDia(d.data_emissao, locale)}</Par>
              <Par rotulo={pagar ? t("finance.recebimentoFisico", "Recebimento físico") : t("finance.entregaFisica", "Entrega física")}>{d.data_operacional ? formatarDia(d.data_operacional, locale) : ""}</Par>
              <Par rotulo={t("finance.nDoDocumento", "Nº do documento")}>{d.documento_referencia}</Par>
              <Par rotulo={t("finance.formaPreferida", "Forma preferida")}>{d.metodo_preferido ? ROTULO_METODO[/** @type {keyof typeof ROTULO_METODO} */ (d.metodo_preferido)] ?? d.metodo_preferido : ""}</Par>
              <Par rotulo={t("finance.moeda", "Moeda")}>{c.moeda}</Par>
              <Par rotulo={t("finance.confirmado", "Confirmado")}>{d.confirmado_em ? `${formatarInstante(d.confirmado_em, locale, fuso)} · ${quem(d.confirmado_por)}` : ""}</Par>
              {/* O bruto só aparece quando não é o próprio total. */}
              {temValor(d.valor_desconto) || temValor(d.valor_acrescimo) ? <Par rotulo={t("finance.valorBruto", "Valor bruto")}>{dinheiro(d.valor_bruto)}</Par> : null}
              {temValor(d.valor_desconto) ? <Par rotulo={t("finance.desconto", "Desconto")}>{dinheiro(d.valor_desconto)}</Par> : null}
              {temValor(d.valor_acrescimo) ? <Par rotulo={t("finance.acrescimo", "Acréscimo")}>{dinheiro(d.valor_acrescimo)}</Par> : null}
              {temValor(d.valor_despesas_documento) ? <Par rotulo={t("finance.despesasNesteLancamento", "Despesas neste lançamento")}>{dinheiro(d.valor_despesas_documento)}</Par> : null}
              {temValor(d.valor_despesas_externas) ? <Par rotulo={t("finance.despesasAParte", "Despesas à parte")}>{dinheiro(d.valor_despesas_externas)}</Par> : null}
              <Par rotulo={t("finance.historicoDescricao", "Histórico (descrição)")} largo>{d.descricao}</Par>
            </dl>
          </Secao>

          {eventos.length ? (
            <Secao titulo={t("finance.historicoDeRevisoesEExclusao", "Histórico de revisões e exclusão")}>
              <ul className="min-w-0 space-y-2" data-testid="historico-revisoes">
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
            </Secao>
          ) : null}

          <Secao titulo={t("finance.historicoDeAlteracoes", "Histórico de alterações")}>
          <ul className="lf-historico" data-testid="historico-lancamento">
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
          </Secao>
        </div>
      </div>
    </CadastroFormShell>
  );
}
