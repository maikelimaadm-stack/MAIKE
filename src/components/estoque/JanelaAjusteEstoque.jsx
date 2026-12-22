import React, { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import B1Field from "@/components/cadastro/base1/B1Field";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { SecaoForm, AvisoGestao } from "@/components/gestao/GestaoFormParts";
import { useCelular } from "@/components/common/MobileSheet";
import { formatarCustoUnitario, formatarDia, formatarInstante, formatarQtd, formatarReais } from "@/lib/estoqueConsultaRegras";
import { MOTIVO_ACAO_MINIMO, chaveDeOperacao } from "@/lib/estoqueEntradasRegras";
import { ROTULO_STATUS_AJUSTE, ROTULO_TIPO_AJUSTE, SEM_DIFERENCA, formatarDiferenca, mensagemErroAjuste } from "@/lib/estoqueAjustesRegras";
import { detalharAjusteEstoque, editarAjusteEstoque, excluirAjusteEstoque } from "@/services/estoqueAjustesService";
import PreviaRecalculoExclusao from "@/components/estoque/PreviaRecalculoExclusao";
import BotaoVoltar from "@/components/common/BotaoVoltar";
import { invalidarEstoque } from "@/lib/invalidarEstoque";

import { B1TextoDeApoio } from "@/components/cadastro/base1/B1Linha";
import { abrirVinculos } from "@/lib/vinculos/vinculosBus";
import { t } from "@/lib/i18n";
/** Chave do detalhe (prefixo `estoque`: o que invalida o estoque invalida o detalhe). */
export const chaveDetalheAjuste = (/** @type {string|null} */ empresaId, /** @type {string|null} */ id) => ["estoque", "ajuste", empresaId, id];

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

/** @param {{ titulo: string, testId: string, children: React.ReactNode }} props */
function Grupo({ titulo, testId, children }) {
  return (
    <div className="min-w-0" data-testid={testId}>
      <div className="mg-b1-form-grid grid grid-cols-12">
        <SecaoForm titulo={titulo} />
      </div>
      <dl className="min-w-0">{children}</dl>
    </div>
  );
}

/** @param {{ label: string, value: string, onChange: (v: string) => void, required?: boolean, testId?: string }} props */
function AreaTexto({ label, value, onChange, required = false, testId = undefined }) {
  return (
    <B1Field label={label} required={required} span={12} hasValue={Boolean(String(value ?? "").trim())}>
      <textarea value={value} onChange={(e) => onChange(e.target.value)} maxLength={500} rows={2} data-testid={testId} className="mg-input min-w-0 w-full normal-case" />
    </B1Field>
  );
}

const tamanho = (/** @type {string} */ t) => [...String(t ?? "").trim()].length;
const ROTULO_EVENTO = /** @type {Record<string, string>} */ ({ get CONFIRMACAO() { return t("inventory.lancado", "Lançado"); }, get EDICAO() { return t("inventory.editado", "Editado"); }, get EXCLUSAO() { return t("inventory.excluido", "Excluído"); } });
const porUnidade = (/** @type {string} */ u) => (u === "L" ? "litro" : "kg");

/**
 * Detalhe de UM ajuste de inventário (D-PROD-272) numa janela só (680px; tela cheia no celular): número, data,
 * centros, observação, as linhas (saldo antes, contado, diferença, sobra/falta, custo, valor), os totais de sobras e
 * de faltas e o histórico. Abre pelo detalhe do movimento, em Movimentos, e logo depois de lançar. Com a ação
 * `ajuste`, duas ações DENTRO da mesma janela: "Editar observação" (só ela muda) e "Excluir ajuste" (pede o motivo;
 * D-PROD-273, fatia 5: com outro movimento do produto no depósito depois, o servidor recalcula o custo deles — a prévia
 * mostra antes de confirmar —; recusa se o saldo ficaria negativo ou se houver outra contagem depois).
 * @param {{ ajuste: { id: string, numero?: string, acao?: string } | null, empresaId: string|null, podeAjuste: boolean, onFechar: () => void }} props
 */
export default function JanelaAjusteEstoque({ ajuste, empresaId, podeAjuste, onFechar }) {
  const celular = useCelular();
  const queryClient = useQueryClient();
  const id = ajuste?.id ? String(ajuste.id) : null;
  const [modo, setModo] = useState(/** @type {'ver'|'editar'|'excluir'} */ ("ver"));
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
    queryKey: chaveDetalheAjuste(empresaId, id),
    queryFn: () => detalharAjusteEstoque(empresaId, /** @type {string} */ (id)),
    enabled: Boolean(empresaId && id),
    staleTime: 15 * 1000,
    refetchOnWindowFocus: false,
  });
  const d = /** @type {any} */ (consulta.data ?? null);
  const a = d ?? ajuste;
  const itens = Array.isArray(d?.itens) ? d.itens : [];
  const confirmado = d?.status === "CONFIRMADA";
  // D-PROD-382: o "Excluir" do ⚡ da linha de Movimentos abre esta janela já pedindo o motivo da exclusão (uma vez
  // por documento; "Voltar" leva ao detalhe).
  const acaoFeita = useRef(/** @type {string|null} */ (null));
  useEffect(() => {
    if (ajuste?.acao !== "excluir" || !d || !confirmado || !podeAjuste || acaoFeita.current === id) return;
    acaoFeita.current = id;
    setMotivo("");
    setErro(null);
    setModo("excluir");
  }, [ajuste?.acao, d, confirmado, podeAjuste, id]);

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
      await editarAjusteEstoque(empresaId, { id: d.id, versao: d.versao }, {
        motivoEdicao: motivo.trim(),
        observacao: tamanho(observacao) ? observacao.trim() : null,
      });
      await atualizar();
      setModo("ver");
    } catch (falha) {
      setErro(mensagemErroAjuste(falha, t("inventory.naoFoiPossivelSalvarAEdicao", "Não foi possível salvar a edição.")));
    } finally {
      setEnviando(false);
    }
  };

  const confirmarExclusao = async () => {
    if (enviando || !d) return;
    if (tamanho(motivo) < MOTIVO_ACAO_MINIMO) return setErro(t("inventory.informeOMotivoDaExclusaoAoMenos", "Informe o motivo da exclusão (ao menos {{MOTIVO_ACAO_MINIMO}} caracteres).", { MOTIVO_ACAO_MINIMO }));
    const conteudo = `${d.id}|${d.versao}|${motivo.trim()}`;
    if (!operacao.current || operacao.current.conteudo !== conteudo) operacao.current = { conteudo, id: chaveDeOperacao("aju-exc") };
    setEnviando(true);
    setErro(null);
    try {
      await excluirAjusteEstoque(empresaId, { id: d.id, versao: d.versao }, { motivo: motivo.trim(), operationId: operacao.current.id });
      await atualizar();
      setModo("ver");
    } catch (falha) {
      setErro(mensagemErroAjuste(falha, t("inventory.naoFoiPossivelExcluirOAjuste", "Não foi possível excluir o ajuste.")));
    } finally {
      setEnviando(false);
    }
  };

  let rodape = null;
  if (modo === "editar") {
    rodape = (
      <>
        <BotaoVoltar onClick={() => setModo("ver")} disabled={enviando} testId="ajuste-voltar" />
        <button type="button" className="tb-btn tb-btn-green" onClick={salvarEdicao} disabled={enviando} data-testid="ajuste-salvar-edicao">
          {enviando ? <Loader2 size={16} className="animate-spin" aria-hidden /> : null}
          {enviando ? t("common.salvando", "Salvando…") : t("common.salvar", "Salvar")}
        </button>
      </>
    );
  } else if (modo === "excluir") {
    rodape = (
      <>
        <BotaoVoltar onClick={() => setModo("ver")} disabled={enviando} testId="ajuste-voltar" />
        <button type="button" className="tb-btn tb-btn-red" onClick={confirmarExclusao} disabled={enviando} data-testid="ajuste-confirmar-exclusao">
          {enviando ? <Loader2 size={16} className="animate-spin" aria-hidden /> : null}
          {enviando ? t("inventory.excluindo", "Excluindo…") : t("inventory.excluirAjuste", "Excluir ajuste")}
        </button>
      </>
    );
  } else if (podeAjuste && confirmado) {
    rodape = (
      <>
        <button type="button" className="tb-btn" onClick={abrirEdicao} data-testid="ajuste-editar">{t("inventory.editarObservacao", "Editar observação")}</button>
        <button type="button" className="tb-btn" onClick={() => abrirVinculos({ entidade: "AjusteEstoque", id: String(d.id) })} data-testid="ajuste-vinculos">{t("common.vinculos", "Vínculos")}</button>
        <button type="button" className="tb-btn tb-btn-red" onClick={() => { setMotivo(""); setErro(null); setModo("excluir"); }} data-testid="ajuste-excluir">{t("inventory.excluirAjuste", "Excluir ajuste")}</button>
      </>
    );
  }

  const numero = a?.numero ? String(a.numero) : "";
  return (
    <B1Janela
      aberto={Boolean(ajuste)}
      onFechar={onFechar}
      podeFechar={!enviando}
      titulo={numero ? t("inventory.ajusteDeInventarioN", "Ajuste de inventário nº {{numero}}", { numero }) : t("inventory.ajusteDeInventario", "Ajuste de inventário")}
      testId="janela-ajuste-estoque"
      className={celular ? "b1-janela--tela-cheia" : ""}
      contentProps={{ className: celular ? "b1-janela__camada--tela-cheia" : "" }}
      rodape={rodape}
    >
      {a ? (
        <div className="min-w-0" data-testid="ajuste-detalhe">
          {d ? (
            <>
              <Grupo titulo={t("inventory.ajuste", "Ajuste")} testId="ajuste-grupo-cabecalho">
                <Linha rotulo={t("inventory.data", "Data")} valor={formatarDia(d.data_ajuste)} testId="ajuste-detalhe-data" />
                <Linha rotulo={t("common.situacao", "Situação")} valor={ROTULO_STATUS_AJUSTE[/** @type {'CONFIRMADA'|'EXCLUIDA'} */ (d.status)] ?? d.status} testId="ajuste-detalhe-situacao" />
                <Linha rotulo={t("inventory.centroDeResultado", "Centro de resultado")} valor={d.centro_resultado_nome} testId="ajuste-detalhe-centro-resultado" />
                <Linha rotulo={t("inventory.centroDeCusto", "Centro de custo")} valor={d.centro_custo_nome} testId="ajuste-detalhe-centro-custo" />
                <Linha rotulo={t("inventory.totalDasSobras", "Total das sobras")} valor={formatarReais(d.valor_sobras)} testId="ajuste-detalhe-valor-sobras" />
                <Linha rotulo={t("inventory.totalDasFaltas", "Total das faltas")} valor={formatarReais(d.valor_faltas)} testId="ajuste-detalhe-valor-faltas" />
                <Linha rotulo={t("inventory.observacao", "Observação")} valor={d.observacao} testId="ajuste-detalhe-observacao" />
              </Grupo>

              <Grupo titulo={itens.length > 1 ? t("inventory.produtos", "Produtos") : t("inventory.produto", "Produto")} testId="ajuste-grupo-produtos">
                {itens.map((/** @type {any} */ i, /** @type {number} */ k) => (
                  <div key={i.id ?? `${i.ordem}-${k}`} className="min-w-0" data-testid={`ajuste-detalhe-item-${k}`}>
                    <Linha rotulo={i.produto_nome ?? t("inventory.produto", "Produto")} valor={i.local_estoque_nome ?? "—"} />
                    <Linha rotulo={t("inventory.saldoAntes", "Saldo antes")} valor={formatarQtd(i.saldo_anterior, i.unidade_estoque)} testId={`ajuste-detalhe-item-${k}-saldo`} />
                    <Linha
                      rotulo={t("inventory.contado", "Contado")}
                      valor={`${formatarQtd(i.contado_estoque, i.unidade_estoque)}${i.unidade === "SACO" ? ` (${formatarQtd(i.quantidade_contada, "KG").replace(/ kg$/, "")} sacos)` : ""}`}
                      testId={`ajuste-detalhe-item-${k}-contado`}
                    />
                    <Linha
                      rotulo={t("inventory.diferenca", "Diferença")}
                      valor={`${formatarDiferenca(String(i.diferenca ?? "0"), i.unidade_estoque)} · ${ROTULO_TIPO_AJUSTE[i.tipo] ?? i.tipo}`}
                      testId={`ajuste-detalhe-item-${k}-diferenca`}
                    />
                    {i.tipo !== SEM_DIFERENCA ? (
                      <>
                        <Linha
                          rotulo={i.custo_informado ? t("inventory.custoInformado", "Custo informado") : t("inventory.custoMedio2", "Custo médio")}
                          valor={i.custo_unitario ? t("inventory.custoPorUnidade", "{{custo}} por {{unidade}}", { custo: formatarCustoUnitario(i.custo_unitario), unidade: porUnidade(i.unidade_estoque) }) : ""}
                          testId={`ajuste-detalhe-item-${k}-custo`}
                        />
                        <Linha rotulo={t("inventory.valor3", "Valor")} valor={formatarReais(i.valor_total)} testId={`ajuste-detalhe-item-${k}-valor`} />
                      </>
                    ) : null}
                  </div>
                ))}
              </Grupo>

              {d.eventos?.length ? (
                <Grupo titulo={t("common.historico", "Histórico")} testId="ajuste-grupo-historico">
                  {d.eventos.map((/** @type {any} */ v) => (
                    <Linha key={v.id} rotulo={`${ROTULO_EVENTO[v.tipo] ?? v.tipo} · ${formatarInstante(v.criado_em)}`} valor={v.motivo} />
                  ))}
                </Grupo>
              ) : null}
            </>
          ) : consulta.isLoading ? (
            <p role="status" className="mt-2 text-[13px] text-[var(--ds-texto-2)]" data-testid="ajuste-carregando">
              {t("inventory.carregandoAjuste", "Carregando ajuste…")}
            </p>
          ) : null}

          {consulta.isError ? (
            <p role="alert" className="mt-2 text-[13px] text-[var(--ds-erro)]" data-testid="ajuste-detalhe-erro">
              {mensagemErroAjuste(consulta.error, t("inventory.naoFoiPossivelAbrirODetalheDo", "Não foi possível abrir o detalhe do ajuste."))}{" "}
              <button type="button" className="underline" onClick={() => consulta.refetch()}>{t("common.tentarNovamente", "Tentar novamente")}</button>
            </p>
          ) : null}

          {modo === "editar" ? (
            <div className="mg-b1-form-grid grid grid-cols-12 gap-x-3 gap-y-2 mt-3" data-testid="ajuste-form-edicao">
              <SecaoForm titulo={t("inventory.editarObservacao", "Editar observação")} />
              <AreaTexto label={t("inventory.observacao", "Observação")} value={observacao} onChange={setObservacao} testId="ajuste-edicao-observacao" />
              <AreaTexto label={t("inventory.motivoDaEdicao", "Motivo da edição")} value={motivo} onChange={setMotivo} required testId="ajuste-edicao-motivo" />
              <B1TextoDeApoio classeNoComputador="col-span-12 text-[12px] text-[var(--ds-texto-2)]">{t("inventory.aContagemEOsCentrosNaoMudam", "A contagem e os centros não mudam: para corrigir, exclua o ajuste e faça outra contagem.")}</B1TextoDeApoio>
            </div>
          ) : null}

          {modo === "excluir" ? (
            <div className="mg-b1-form-grid grid grid-cols-12 gap-x-3 gap-y-2 mt-3" data-testid="ajuste-form-exclusao">
              <SecaoForm titulo={t("inventory.excluirAjuste", "Excluir ajuste")} />
              <B1TextoDeApoio classeNoComputador="col-span-12 text-[13px]">
                {t("inventory.oAjusteFicaNoHistoricoComoExcluido", "O ajuste fica no histórico como excluído e as sobras e faltas dele saem do estoque. Se o produto teve outros movimentos no depósito depois dele, o custo médio deles é recalculado. Com outra contagem depois, exclua a mais nova primeiro.")}
              </B1TextoDeApoio>
              <PreviaRecalculoExclusao empresaId={empresaId} movimentoIds={itens.map((/** @type {any} */ i) => i.movimentacao_estoque_id)} />
              <AreaTexto label={t("inventory.motivoDaExclusao", "Motivo da exclusão")} value={motivo} onChange={setMotivo} required testId="ajuste-exclusao-motivo" />
            </div>
          ) : null}

          {erro ? (
            <div className="mt-2" role="alert" data-testid="ajuste-acao-erro">
              <AvisoGestao>{erro}</AvisoGestao>
            </div>
          ) : null}
        </div>
      ) : null}
    </B1Janela>
  );
}
