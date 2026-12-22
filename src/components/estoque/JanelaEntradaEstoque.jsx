import React, { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import B1Field from "@/components/cadastro/base1/B1Field";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { SecaoForm, AvisoGestao } from "@/components/gestao/GestaoFormParts";
import { useCelular } from "@/components/common/MobileSheet";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { formatarCustoUnitario, formatarDia, formatarInstante, formatarQtd, formatarReais } from "@/lib/estoqueConsultaRegras";
import {
  MOTIVO_ACAO_MINIMO,
  MOTIVO_IMPLANTACAO,
  ROTULO_STATUS_ENTRADA,
  chaveDeOperacao,
  formatarValidade,
  mensagemErroEntrada,
  rotuloDoEventoEstoque,
  rotuloDoMotivo,
  valorTotalDaEntrada,
  versoesDaEntrada,
  custoPorUnidadeDeEstoque,
} from "@/lib/estoqueEntradasRegras";
import { detalharEntradaEstoque, editarEntradaEstoque, excluirEntradaEstoque, lancarDespesasDaEntrada } from "@/services/estoqueEntradasService";
import CamposDespesasEntrada from "@/components/estoque/CamposDespesasEntrada";
import { corpoDasDespesas, despesasDaEntrada, rotuloDoCriterio, rotuloDoTipoDespesa, totalDasDespesasGravadas, validarDespesas } from "@/lib/estoqueDespesasRegras";
import { lerErroGestao } from "@/lib/gestaoErros";
import { textoDoLancamentoLigado } from "@/lib/vinculoEstoqueRegras";
import PreviaRecalculoExclusao from "@/components/estoque/PreviaRecalculoExclusao";
import BotaoVoltar from "@/components/common/BotaoVoltar";
import { invalidarEstoque } from "@/lib/invalidarEstoque";

import { B1TextoDeApoio } from "@/components/cadastro/base1/B1Linha";
import { abrirVinculos } from "@/lib/vinculos/vinculosBus";
import { t, tn } from "@/lib/i18n";
/** Chave do detalhe (prefixo `estoque`: o que invalida o estoque invalida o detalhe). */
export const chaveDetalheEntrada = (/** @type {string|null} */ empresaId, /** @type {string|null} */ id) => ["estoque", "entrada", empresaId, id];

/** @param {{ rotulo: string, valor: React.ReactNode, testId?: string }} props */
function Linha({ rotulo, valor, testId = undefined }) {
  if (valor === null || valor === undefined || valor === "") return null;
  return (
    <div className="b1-janela__linha">
      <dt>{rotulo}</dt>
      <dd data-testid={testId}>{valor}</dd>
    </div>
  );
}

/** @param {{ titulo: string, children: React.ReactNode }} props */
function Grupo({ titulo, children }) {
  return (
    <div className="min-w-0" data-testid={`entrada-grupo-${titulo.toLowerCase().replace(/[^a-z]+/g, "-")}`}>
      <div className="mg-b1-form-grid grid grid-cols-12">
        <SecaoForm titulo={titulo} />
      </div>
      <dl className="min-w-0">{children}</dl>
    </div>
  );
}

/** @param {{ label: string, value: string, onChange: (v: string) => void, required?: boolean, testId?: string, maxLength?: number }} props */
function AreaTexto({ label, value, onChange, required = false, testId = undefined, maxLength = 500 }) {
  return (
    <B1Field label={label} required={required} span={12} hasValue={Boolean(String(value ?? "").trim())}>
      <textarea value={value} onChange={(e) => onChange(e.target.value)} maxLength={maxLength} rows={2} data-testid={testId} className="mg-input min-w-0 w-full normal-case" />
    </B1Field>
  );
}

const temValor = (/** @type {unknown} */ v) => /[1-9]/.test(String(v ?? ""));
const tamanho = (/** @type {string} */ t) => [...String(t ?? "").trim()].length;

/**
 * Detalhe de UMA entrada (D-PROD-257, D-PROD-259) numa janela só (680px; tela cheia no celular): cabeçalho (motivo,
 * fornecedor, documento, centros), produtos (com lote e validade), histórico. Abre pelo detalhe do movimento, em
 * Movimentos (a aba Entradas saiu). Com a ação `entrada`, duas ações dentro da MESMA janela (sem popup sobre popup):
 * "Editar observação" (só a observação) e "Excluir entrada" (exclusão lógica com estorno integral; D-PROD-273, fatia 5:
 * com outro movimento do produto no depósito depois, o servidor recalcula o custo deles — a prévia mostra antes de
 * confirmar — e recusa se o saldo ficaria negativo em algum ponto).
 * D-PROD-271: e "Editar" (edição completa), que fecha este detalhe e abre a janela "Novo movimento" em modo edição
 * (`onEditar`, com a versão vigente); sem `onEditar` o botão não aparece. As versões substituídas por edições ficam em
 * "Versões anteriores" (recolhida) e o histórico diz "Editado (lançamentos refeitos)".
 * @param {{ entrada: any|null, empresaId: string|null, podeLancar: boolean, onFechar: () => void, onEditar?: (detalhe: any) => void, onDuplicar?: (detalhe: any) => void }} props `entrada` é a linha da lista
 */
export default function JanelaEntradaEstoque({ entrada, empresaId, podeLancar, onFechar, onEditar = undefined, onDuplicar = undefined }) {
  const celular = useCelular();
  const queryClient = useQueryClient();
  const id = entrada?.id ? String(entrada.id) : null;
  const [modo, setModo] = useState(/** @type {'ver'|'editar'|'excluir'|'despesas'} */ ("ver"));
  // D-PROD-580: a fatura de despesas que chega depois (frete, seguro…): a lista nova e completa.
  const [despesas, setDespesas] = useState(/** @type {any[]} */ ([]));
  const [errosDespesas, setErrosDespesas] = useState(/** @type {Record<string, string>} */ ({}));
  const [motivo, setMotivo] = useState("");
  const [observacao, setObservacao] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState(/** @type {string|null} */ (null));
  const operacao = useRef(/** @type {{ conteudo: string, id: string } | null} */ (null));

  useEffect(() => {
    setModo("ver");
    setMotivo("");
    setErro(null);
    operacao.current = null;
  }, [id]);

  const consulta = useQuery({
    queryKey: chaveDetalheEntrada(empresaId, id),
    queryFn: () => detalharEntradaEstoque(empresaId, /** @type {string} */ (id)),
    enabled: Boolean(empresaId && id),
    staleTime: 15 * 1000,
    refetchOnWindowFocus: false,
  });
  const d = /** @type {any} */ (consulta.data ?? null);
  const e = d ?? entrada;
  const { itens, anteriores } = versoesDaEntrada(e);
  const temAjustes = itens.some((/** @type {any} */ i) => temValor(i.valor_desconto) || temValor(i.valor_acrescimo));
  const confirmada = d?.status === "CONFIRMADA";
  // D-PROD-382: o "Excluir" do ⚡ da linha de Movimentos abre esta janela já pedindo o motivo da exclusão (uma vez
  // por documento; "Voltar" leva ao detalhe).
  const acaoFeita = useRef(/** @type {string|null} */ (null));
  useEffect(() => {
    if (entrada?.acao !== "excluir" || !d || !confirmada || !podeLancar || acaoFeita.current === id) return;
    acaoFeita.current = id;
    setMotivo("");
    setErro(null);
    setModo("excluir");
  }, [entrada?.acao, d, confirmada, podeLancar, id]);

  const atualizar = async () => {
    await invalidarEstoque(queryClient, empresaId);
  };

  const abrirEdicao = () => {
    setObservacao(d?.observacao ?? "");
    setMotivo("");
    setErro(null);
    setModo("editar");
  };

  const salvarEdicao = async () => {
    if (enviando || !d) return;
    if (tamanho(motivo) < MOTIVO_ACAO_MINIMO) return setErro(t("inventory.informeOMotivoDaEdicaoAoMenos", "Informe o motivo da edição (ao menos {{MOTIVO_ACAO_MINIMO}} caracteres).", { MOTIVO_ACAO_MINIMO }));
    setEnviando(true);
    setErro(null);
    try {
      await editarEntradaEstoque(empresaId, { id: d.id, versao: d.versao }, {
        motivoEdicao: motivo.trim(),
        observacao: tamanho(observacao) ? observacao.trim() : null,
      });
      await atualizar();
      setModo("ver");
    } catch (falha) {
      setErro(mensagemErroEntrada(falha, t("inventory.naoFoiPossivelSalvarAEdicao", "Não foi possível salvar a edição.")));
    } finally {
      setEnviando(false);
    }
  };

  const abrirDespesas = () => {
    setDespesas(despesasDaEntrada(d));
    setErrosDespesas({});
    setMotivo("");
    setErro(null);
    setModo("despesas");
  };

  const salvarDespesas = async () => {
    if (enviando || !d) return;
    const achados = validarDespesas(despesas);
    setErrosDespesas(achados);
    if (Object.keys(achados).length) return setErro(t("inventory.confiraAsDespesasMarcadas", "Confira as despesas marcadas."));
    if (tamanho(motivo) < MOTIVO_ACAO_MINIMO) return setErro(t("inventory.informeOMotivoDaMudancaAoMenos", "Informe o motivo da mudança (ao menos {{MOTIVO_ACAO_MINIMO}} caracteres).", { MOTIVO_ACAO_MINIMO }));
    const corpo = corpoDasDespesas(despesas);
    const conteudo = JSON.stringify([d.id, d.versao, motivo.trim(), corpo]);
    if (!operacao.current || operacao.current.conteudo !== conteudo) operacao.current = { conteudo, id: chaveDeOperacao("desp") };
    setEnviando(true);
    setErro(null);
    try {
      await lancarDespesasDaEntrada(empresaId, { id: d.id, versao: d.versao }, { motivo: motivo.trim(), operationId: operacao.current.id, despesas: corpo });
      await atualizar();
      setModo("ver");
    } catch (falha) {
      const { reason } = lerErroGestao(falha);
      setErro(reason === "nada_a_alterar" ? t("inventory.nadaMudouNasDespesas", "Nada mudou nas despesas.") : mensagemErroEntrada(falha, t("inventory.naoFoiPossivelSalvarAsDespesas", "Não foi possível salvar as despesas.")));
    } finally {
      setEnviando(false);
    }
  };

  const confirmarExclusao = async () => {
    if (enviando || !d) return;
    if (tamanho(motivo) < MOTIVO_ACAO_MINIMO) return setErro(t("inventory.informeOMotivoDaExclusaoAoMenos", "Informe o motivo da exclusão (ao menos {{MOTIVO_ACAO_MINIMO}} caracteres).", { MOTIVO_ACAO_MINIMO }));
    const conteudo = `${d.id}|${d.versao}|${motivo.trim()}`;
    if (!operacao.current || operacao.current.conteudo !== conteudo) operacao.current = { conteudo, id: chaveDeOperacao() };
    setEnviando(true);
    setErro(null);
    try {
      await excluirEntradaEstoque(empresaId, { id: d.id, versao: d.versao }, { motivo: motivo.trim(), operationId: operacao.current.id });
      await atualizar();
      setModo("ver");
    } catch (falha) {
      setErro(mensagemErroEntrada(falha, t("inventory.naoFoiPossivelExcluirAEntrada", "Não foi possível excluir a entrada.")));
    } finally {
      setEnviando(false);
    }
  };

  let rodape = null;
  if (modo === "editar") {
    rodape = (
      <>
        <BotaoVoltar onClick={() => setModo("ver")} disabled={enviando} testId="entrada-voltar" />
        <button type="button" className="tb-btn tb-btn-green" onClick={salvarEdicao} disabled={enviando} data-testid="entrada-salvar-edicao">
          {enviando ? <Loader2 size={16} className="animate-spin" aria-hidden /> : null}
          {enviando ? t("common.salvando", "Salvando…") : t("common.salvar", "Salvar")}
        </button>
      </>
    );
  } else if (modo === "despesas") {
    rodape = (
      <>
        <BotaoVoltar onClick={() => setModo("ver")} disabled={enviando} testId="entrada-voltar" />
        <button type="button" className="tb-btn tb-btn-green" onClick={salvarDespesas} disabled={enviando} data-testid="entrada-salvar-despesas">
          {enviando ? <Loader2 size={16} className="animate-spin" aria-hidden /> : null}
          {enviando ? t("common.salvando", "Salvando…") : t("inventory.salvarDespesas", "Salvar despesas")}
        </button>
      </>
    );
  } else if (modo === "excluir") {
    rodape = (
      <>
        <BotaoVoltar onClick={() => setModo("ver")} disabled={enviando} testId="entrada-voltar" />
        <button type="button" className="tb-btn tb-btn-red" onClick={confirmarExclusao} disabled={enviando} data-testid="entrada-confirmar-exclusao">
          {enviando ? <Loader2 size={16} className="animate-spin" aria-hidden /> : null}
          {enviando ? t("inventory.excluindo", "Excluindo…") : t("inventory.excluirEntrada", "Excluir entrada")}
        </button>
      </>
    );
  } else if (podeLancar && confirmada) {
    rodape = (
      <>
        <button type="button" className="tb-btn" onClick={abrirEdicao} data-testid="entrada-editar">{t("inventory.editarObservacao", "Editar observação")}</button>
        {onEditar ? (
          <button type="button" className="tb-btn" onClick={() => onEditar(d)} data-testid="entrada-editar-completo">{t("common.editar", "Editar")}</button>
        ) : null}
        {onDuplicar ? (
          <button type="button" className="tb-btn" onClick={() => onDuplicar(d)} data-testid="entrada-duplicar">{t("common.duplicar", "Duplicar")}</button>
        ) : null}
        {d?.motivo !== MOTIVO_IMPLANTACAO ? (
          <button type="button" className="tb-btn" onClick={abrirDespesas} data-testid="entrada-despesas">{t("inventory.despesas", "Despesas")}</button>
        ) : null}
        <button type="button" className="tb-btn" onClick={() => abrirVinculos({ entidade: "EntradaEstoque", id: String(d.id) })} data-testid="entrada-vinculos">{t("common.vinculos", "Vínculos")}</button>
        <button type="button" className="tb-btn tb-btn-red" onClick={() => { setMotivo(""); setErro(null); setModo("excluir"); }} data-testid="entrada-excluir">{t("inventory.excluirEntrada", "Excluir entrada")}</button>
      </>
    );
  }

  return (
    <B1Janela
      aberto={Boolean(entrada)}
      onFechar={onFechar}
      podeFechar={!enviando}
      titulo={e ? t("inventory.entradaN", "Entrada nº {{numero}}", { numero: e.numero }) : t("inventory.entrada", "Entrada")}
      testId="janela-entrada-estoque"
      className={celular ? "b1-janela--tela-cheia" : ""}
      contentProps={{ className: celular ? "b1-janela__camada--tela-cheia" : "" }}
      rodape={rodape}
    >
      {e ? (
        <div className="min-w-0" data-testid="entrada-detalhe">
          <Grupo titulo={t("inventory.entrada", "Entrada")}>
            <Linha rotulo={t("inventory.data", "Data")} valor={formatarDia(e.data_entrada)} testId="entrada-detalhe-data" />
            <Linha rotulo={t("inventory.motivo", "Motivo")} valor={rotuloDoMotivo(e)} testId="entrada-detalhe-motivo" />
            <Linha rotulo={t("common.situacao", "Situação")} valor={ROTULO_STATUS_ENTRADA[/** @type {'CONFIRMADA'|'EXCLUIDA'} */ (e.status)] ?? e.status} testId="entrada-detalhe-situacao" />
            <Linha rotulo={t("inventory.fornecedor", "Fornecedor")} valor={e.fornecedor_nome} testId="entrada-detalhe-fornecedor" />
            <Linha rotulo={t("inventory.documento", "Documento")} valor={e.documento_numero} />
            <Linha rotulo={t("inventory.financeiro", "Financeiro")} valor={textoDoLancamentoLigado(e.lancamento_financeiro)} testId="entrada-detalhe-financeiro" />
            <Linha rotulo={t("inventory.centroDeResultado", "Centro de resultado")} valor={e.centro_resultado_nome} testId="entrada-detalhe-centro-resultado" />
            <Linha rotulo={t("inventory.centroDeCusto", "Centro de custo")} valor={e.centro_custo_nome} testId="entrada-detalhe-centro-custo" />
            <Linha rotulo={t("inventory.valorTotal", "Valor total")} valor={valorTotalDaEntrada(e)} testId="entrada-detalhe-valor-total" />
            {temAjustes || (Array.isArray(e.despesas) && e.despesas.length) ? (
              <Linha rotulo={t("inventory.custoTotal", "Custo total")} valor={e.resumo_valores?.custo_total_aquisicao ? formatarReais(e.resumo_valores.custo_total_aquisicao) : ""} testId="entrada-detalhe-custo-total" />
            ) : null}
            <Linha rotulo={t("inventory.observacao", "Observação")} valor={e.observacao} testId="entrada-detalhe-observacao" />
          </Grupo>

          <Grupo titulo={itens.length > 1 ? t("inventory.produtos", "Produtos") : t("inventory.produto", "Produto")}>
            {itens.map((/** @type {any} */ i) => (
              <React.Fragment key={i.id}>
                <Linha rotulo={i.produto_nome ?? t("inventory.produto", "Produto")} valor={t("inventory.quantidadeEmLocal", "{{quantidade}} em {{local}}", { quantidade: formatarQtd(i.quantidade_estoque, i.unidade_estoque), local: i.local_estoque_nome ?? "—" })} testId="entrada-detalhe-item" />
                {i.unidade === "SACO" ? <Linha rotulo={t("inventory.informadoEm", "Informado em")} valor={t("inventory.sacosDe", "{{quantidade}} sacos de {{peso}}", { quantidade: formatarQtd(i.quantidade, "KG").replace(/ kg$/, ""), peso: formatarQtd(i.fator_kg, "KG") })} /> : null}
                <Linha rotulo={t("inventory.custo", "Custo")} valor={i.custo_zero ? t("inventory.custoZero", "Custo zero") : t("inventory.custoPorUnidade", "{{custo}} por {{unidade}}", { custo: formatarCustoUnitario(i.custo_kg), unidade: custoPorUnidadeDeEstoque(i.unidade_estoque) })} testId="entrada-detalhe-custo" />
                <Linha rotulo={t("inventory.valor3", "Valor")} valor={i.custo_zero ? "" : formatarReais(i.valor_total)} />
                {/* D-PROD-721: o desconto e o acréscimo (da linha + a parte do geral) e o líquido, só quando há. */}
                <Linha rotulo={t("inventory.desconto", "Desconto")} valor={temValor(i.valor_desconto) ? formatarReais(i.valor_desconto) : ""} testId="entrada-detalhe-desconto" />
                <Linha rotulo={t("inventory.acrescimo", "Acréscimo")} valor={temValor(i.valor_acrescimo) ? formatarReais(i.valor_acrescimo) : ""} testId="entrada-detalhe-acrescimo" />
                <Linha rotulo={t("inventory.valorLiquido", "Valor líquido")} valor={temValor(i.valor_desconto) || temValor(i.valor_acrescimo) ? formatarReais(i.valor_liquido) : ""} testId="entrada-detalhe-liquido" />
                {/* D-PROD-580: a parte das despesas que entrou no custo desta linha. */}
                <Linha rotulo={t("inventory.parteDasDespesas", "Parte das despesas")} valor={i.custo_despesas && /[1-9]/.test(String(i.custo_despesas)) ? formatarReais(i.custo_despesas) : ""} testId="entrada-detalhe-parte-despesas" />
                <Linha rotulo={t("inventory.lote", "Lote")} valor={i.lote_fabricante} testId="entrada-detalhe-lote" />
                <Linha rotulo={t("inventory.validade", "Validade")} valor={formatarValidade(i.data_validade)} testId="entrada-detalhe-validade" />
              </React.Fragment>
            ))}
          </Grupo>

          {Array.isArray(e.despesas) && e.despesas.length ? (
            <Grupo titulo={t("inventory.despesas", "Despesas")}>
              {e.despesas.map((/** @type {any} */ x, /** @type {number} */ k) => (
                <React.Fragment key={`${k}-${x.tipo}`}>
                  <Linha
                    rotulo={x.descricao ? `${rotuloDoTipoDespesa(x.tipo)} · ${x.descricao}` : rotuloDoTipoDespesa(x.tipo)}
                    valor={`${formatarReais(x.valor)} · ${rotuloDoCriterio(x.criterio)}`}
                    testId="entrada-detalhe-despesa"
                  />
                  {x.fornecedor_nome || x.documento_numero ? (
                    <Linha rotulo={t("inventory.fatura", "Fatura")} valor={[x.fornecedor_nome, x.documento_numero ? `doc. ${x.documento_numero}` : null].filter(Boolean).join(" · ")} />
                  ) : null}
                </React.Fragment>
              ))}
              <Linha rotulo={t("inventory.totalDasDespesas", "Total das despesas")} valor={formatarReais(totalDasDespesasGravadas(e))} testId="entrada-detalhe-despesas-total" />
            </Grupo>
          ) : null}

          {anteriores.length ? (
            <details className="mt-2 min-w-0" data-testid="entrada-versoes-anteriores">
              <summary className="cursor-pointer text-[13px] font-semibold text-[var(--ds-texto-2)]">{tn("inventory.versoesAnteriores", "Versões anteriores ({{nAnteriores}})", { nAnteriores: anteriores.length })}</summary>
              {anteriores.map((v) => (
                <div key={v.revisao} className="min-w-0" data-testid={`entrada-versao-${v.revisao}`}>
                  <p className="mt-2 text-[12px] font-semibold text-[var(--ds-texto-2)]">{tn("inventory.versao", "Versão {{revisao}}", { revisao: v.revisao })}</p>
                  <dl className="min-w-0">
                    {v.itens.map((/** @type {any} */ i) => (
                      <Linha
                        key={i.id}
                        rotulo={i.produto_nome ?? t("inventory.produto", "Produto")}
                        valor={`${t("inventory.quantidadeEmLocal", "{{quantidade}} em {{local}}", { quantidade: formatarQtd(i.quantidade_estoque, i.unidade_estoque), local: i.local_estoque_nome ?? "—" })} · ${i.custo_zero ? t("inventory.custoZeroMinusculo", "custo zero") : formatarReais(i.valor_total)}`}
                      />
                    ))}
                  </dl>
                </div>
              ))}
            </details>
          ) : null}

          {consulta.isError ? (
            <p role="alert" className="mt-2 text-[13px] text-[var(--ds-erro)]" data-testid="entrada-detalhe-erro">
              {getApiErrorMessage(consulta.error, t("inventory.naoFoiPossivelAbrirODetalheDa", "Não foi possível abrir o detalhe da entrada."))}{" "}
              <button type="button" className="underline" onClick={() => consulta.refetch()}>{t("common.tentarNovamente", "Tentar novamente")}</button>
            </p>
          ) : null}

          {d && d.eventos?.length ? (
            <Grupo titulo={t("common.historico", "Histórico")}>
              {d.eventos.map((/** @type {any} */ v) => (
                <Linha key={v.id} rotulo={`${rotuloDoEventoEstoque(v)} · ${formatarInstante(v.criado_em)}`} valor={v.motivo} />
              ))}
            </Grupo>
          ) : null}

          {modo === "editar" ? (
            <div className="mg-b1-form-grid grid grid-cols-12 gap-x-3 gap-y-2 mt-3" data-testid="entrada-form-edicao">
              <SecaoForm titulo={t("inventory.editarObservacao", "Editar observação")} />
              <AreaTexto label={t("inventory.observacao", "Observação")} value={observacao} onChange={setObservacao} testId="entrada-edicao-observacao" />
              <AreaTexto label={t("inventory.motivoDaEdicao", "Motivo da edição")} value={motivo} onChange={setMotivo} required testId="entrada-edicao-motivo" />
              <B1TextoDeApoio classeNoComputador="col-span-12 text-[12px] text-[var(--ds-texto-2)]">{t("inventory.aquiSoMudaAObservacaoParaMudar", "Aqui só muda a observação. Para mudar o motivo, a data, o fornecedor, o documento, os centros ou os produtos, use “Editar”.")}</B1TextoDeApoio>
            </div>
          ) : null}

          {modo === "despesas" ? (
            <div className="mg-b1-form-grid grid grid-cols-12 gap-x-3 gap-y-2 mt-3" data-testid="entrada-form-despesas">
              <SecaoForm titulo={t("inventory.despesasDaEntrada", "Despesas da entrada")} />
              <B1TextoDeApoio classeNoComputador="col-span-12 text-[13px]">
                {t("inventory.useQuandoAFaturaDoFreteDo", "Use quando a fatura do frete, do seguro ou do imposto chega depois. A lista abaixo substitui a anterior; o custo dos produtos e de tudo que veio depois é refeito.")}
              </B1TextoDeApoio>
              <CamposDespesasEntrada empresaId={empresaId} linhas={despesas} onMudar={setDespesas} erros={errosDespesas} prefixo="entrada-fatura" />
              <AreaTexto label={t("inventory.motivoDaMudanca", "Motivo da mudança")} value={motivo} onChange={setMotivo} required testId="entrada-despesas-motivo" />
            </div>
          ) : null}

          {modo === "excluir" ? (
            <div className="mg-b1-form-grid grid grid-cols-12 gap-x-3 gap-y-2 mt-3" data-testid="entrada-form-exclusao">
              <SecaoForm titulo={t("inventory.excluirEntrada", "Excluir entrada")} />
              <B1TextoDeApoio classeNoComputador="col-span-12 text-[13px]">
                {t("inventory.aEntradaSomeDasListasFicaGuardada", "A entrada some das listas (fica guardada como excluída) e o estoque dela sai do depósito. Se o produto teve outros movimentos depois dela, o custo médio deles é recalculado; se o saldo ficaria negativo em algum ponto, a exclusão é recusada.")}
              </B1TextoDeApoio>
              <PreviaRecalculoExclusao empresaId={empresaId} movimentoIds={itens.map((/** @type {any} */ i) => i.movimentacao_estoque_id)} />
              <AreaTexto label={t("inventory.motivoDaExclusao", "Motivo da exclusão")} value={motivo} onChange={setMotivo} required testId="entrada-exclusao-motivo" />
            </div>
          ) : null}

          {erro ? (
            <div className="mt-2" role="alert" data-testid="entrada-acao-erro">
              <AvisoGestao>{erro}</AvisoGestao>
            </div>
          ) : null}
        </div>
      ) : null}
    </B1Janela>
  );
}
