import React, { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import B1Field from "@/components/cadastro/base1/B1Field";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { SecaoForm, AvisoGestao } from "@/components/gestao/GestaoFormParts";
import { useCelular } from "@/components/common/MobileSheet";
import { formatarCustoUnitario, formatarDia, formatarInstante, formatarQtd, formatarReais } from "@/lib/estoqueConsultaRegras";
import { MOTIVO_ACAO_MINIMO, chaveDeOperacao, custoPorUnidadeDeEstoque, rotuloDoEventoEstoque } from "@/lib/estoqueEntradasRegras";
import { ROTULO_STATUS_SAIDA, mensagemErroSaida, quantidadeDaLinhaSaida } from "@/lib/estoqueSaidasRegras";
import { textoDoLancamentoLigado } from "@/lib/vinculoEstoqueRegras";
import { detalharSaidaEstoque, editarSaidaEstoque, excluirSaidaEstoque } from "@/services/estoqueSaidasService";
import PreviaRecalculoExclusao from "@/components/estoque/PreviaRecalculoExclusao";
import BotaoVoltar from "@/components/common/BotaoVoltar";
import { invalidarEstoque } from "@/lib/invalidarEstoque";

import { B1TextoDeApoio } from "@/components/cadastro/base1/B1Linha";
import { abrirVinculos } from "@/lib/vinculos/vinculosBus";
import { t } from "@/lib/i18n";
/** Chave do detalhe (prefixo `estoque`: o que invalida o estoque invalida o detalhe). */
export const chaveDetalheSaida = (/** @type {string|null} */ empresaId, /** @type {string|null} */ id) => ["estoque", "saida", empresaId, id];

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
    <div className="min-w-0" data-testid={`saida-grupo-${titulo.toLowerCase().replace(/[^a-z]+/g, "-")}`}>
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

/**
 * Detalhe de UMA saída manual (D-PROD-264) numa janela só (680px; tela cheia no celular): número, data, motivo,
 * centros, observação, as linhas (quantidade baixada, custo médio e valor) e o histórico. Abre pelo detalhe do
 * movimento, em Movimentos, e logo depois de lançar. Com a ação `saida`, duas ações DENTRO da mesma janela (sem popup
 * sobre popup): "Editar observação" (só ela muda) e "Excluir saída" (pede o motivo; estorno integral pelo mesmo
 * valor; D-PROD-273: com outro movimento do produto naquele depósito depois, o servidor recalcula o custo deles e a
 * janela mostra a prévia antes de confirmar).
 * D-PROD-271: e "Editar" (edição completa), que fecha este detalhe e abre a janela "Novo movimento" em modo edição
 * (`onEditar`, com a versão vigente); sem `onEditar` o botão não aparece. O histórico diz "Editado (lançamentos
 * refeitos)" na edição com substituição.
 * @param {{ saida: { id: string, numero?: string, acao?: string } | null, empresaId: string|null, podeSaida: boolean, onFechar: () => void, onEditar?: (detalhe: any) => void, onDuplicar?: (detalhe: any) => void }} props
 */
export default function JanelaSaidaEstoque({ saida, empresaId, podeSaida, onFechar, onEditar = undefined, onDuplicar = undefined }) {
  const celular = useCelular();
  const queryClient = useQueryClient();
  const id = saida?.id ? String(saida.id) : null;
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
    queryKey: chaveDetalheSaida(empresaId, id),
    queryFn: () => detalharSaidaEstoque(empresaId, /** @type {string} */ (id)),
    enabled: Boolean(empresaId && id),
    staleTime: 15 * 1000,
    refetchOnWindowFocus: false,
  });
  const d = /** @type {any} */ (consulta.data ?? null);
  const s = d ?? saida;
  const itens = Array.isArray(d?.itens) ? d.itens : [];
  const confirmada = d?.status === "CONFIRMADA";
  // D-PROD-382: o "Excluir" do ⚡ da linha de Movimentos abre esta janela já pedindo o motivo da exclusão (uma vez
  // por documento; "Voltar" leva ao detalhe).
  const acaoFeita = useRef(/** @type {string|null} */ (null));
  useEffect(() => {
    if (saida?.acao !== "excluir" || !d || !confirmada || !podeSaida || acaoFeita.current === id) return;
    acaoFeita.current = id;
    setMotivo("");
    setErro(null);
    setModo("excluir");
  }, [saida?.acao, d, confirmada, podeSaida, id]);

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
      await editarSaidaEstoque(empresaId, { id: d.id, versao: d.versao }, {
        motivoEdicao: motivo.trim(),
        observacao: tamanho(observacao) ? observacao.trim() : null,
      });
      await atualizar();
      setModo("ver");
    } catch (falha) {
      setErro(mensagemErroSaida(falha, t("inventory.naoFoiPossivelSalvarAEdicao", "Não foi possível salvar a edição.")));
    } finally {
      setEnviando(false);
    }
  };

  const confirmarExclusao = async () => {
    if (enviando || !d) return;
    if (tamanho(motivo) < MOTIVO_ACAO_MINIMO) return setErro(t("inventory.informeOMotivoDaExclusaoAoMenos", "Informe o motivo da exclusão (ao menos {{MOTIVO_ACAO_MINIMO}} caracteres).", { MOTIVO_ACAO_MINIMO }));
    const conteudo = `${d.id}|${d.versao}|${motivo.trim()}`;
    if (!operacao.current || operacao.current.conteudo !== conteudo) operacao.current = { conteudo, id: chaveDeOperacao("sai-exc") };
    setEnviando(true);
    setErro(null);
    try {
      await excluirSaidaEstoque(empresaId, { id: d.id, versao: d.versao }, { motivo: motivo.trim(), operationId: operacao.current.id });
      await atualizar();
      setModo("ver");
    } catch (falha) {
      setErro(mensagemErroSaida(falha, t("inventory.naoFoiPossivelExcluirASaida", "Não foi possível excluir a saída.")));
    } finally {
      setEnviando(false);
    }
  };

  let rodape = null;
  if (modo === "editar") {
    rodape = (
      <>
        <BotaoVoltar onClick={() => setModo("ver")} disabled={enviando} testId="saida-voltar" />
        <button type="button" className="tb-btn tb-btn-green" onClick={salvarEdicao} disabled={enviando} data-testid="saida-salvar-edicao">
          {enviando ? <Loader2 size={16} className="animate-spin" aria-hidden /> : null}
          {enviando ? t("common.salvando", "Salvando…") : t("common.salvar", "Salvar")}
        </button>
      </>
    );
  } else if (modo === "excluir") {
    rodape = (
      <>
        <BotaoVoltar onClick={() => setModo("ver")} disabled={enviando} testId="saida-voltar" />
        <button type="button" className="tb-btn tb-btn-red" onClick={confirmarExclusao} disabled={enviando} data-testid="saida-confirmar-exclusao">
          {enviando ? <Loader2 size={16} className="animate-spin" aria-hidden /> : null}
          {enviando ? t("inventory.excluindo", "Excluindo…") : t("inventory.excluirSaida", "Excluir saída")}
        </button>
      </>
    );
  } else if (podeSaida && confirmada) {
    rodape = (
      <>
        <button type="button" className="tb-btn" onClick={abrirEdicao} data-testid="saida-editar">{t("inventory.editarObservacao", "Editar observação")}</button>
        {onEditar ? (
          <button type="button" className="tb-btn" onClick={() => onEditar(d)} data-testid="saida-editar-completo">{t("common.editar", "Editar")}</button>
        ) : null}
        {onDuplicar ? (
          <button type="button" className="tb-btn" onClick={() => onDuplicar(d)} data-testid="saida-duplicar">{t("common.duplicar", "Duplicar")}</button>
        ) : null}
        <button type="button" className="tb-btn" onClick={() => abrirVinculos({ entidade: "SaidaEstoque", id: String(d.id) })} data-testid="saida-vinculos">{t("common.vinculos", "Vínculos")}</button>
        <button type="button" className="tb-btn tb-btn-red" onClick={() => { setMotivo(""); setErro(null); setModo("excluir"); }} data-testid="saida-excluir">{t("inventory.excluirSaida", "Excluir saída")}</button>
      </>
    );
  }

  const numero = s?.numero ? String(s.numero) : "";
  return (
    <B1Janela
      aberto={Boolean(saida)}
      onFechar={onFechar}
      podeFechar={!enviando}
      titulo={numero ? t("inventory.saidaN", "Saída nº {{numero}}", { numero }) : t("inventory.saida", "Saída")}
      testId="janela-saida-estoque"
      className={celular ? "b1-janela--tela-cheia" : ""}
      contentProps={{ className: celular ? "b1-janela__camada--tela-cheia" : "" }}
      rodape={rodape}
    >
      {s ? (
        <div className="min-w-0" data-testid="saida-detalhe">
          {d ? (
            <>
              <Grupo titulo={t("inventory.saida", "Saída")}>
                <Linha rotulo={t("inventory.data", "Data")} valor={formatarDia(d.data_saida)} testId="saida-detalhe-data" />
                <Linha rotulo={t("inventory.motivo", "Motivo")} valor={d.motivo_nome} testId="saida-detalhe-motivo" />
                <Linha rotulo={t("common.situacao", "Situação")} valor={ROTULO_STATUS_SAIDA[/** @type {'CONFIRMADA'|'EXCLUIDA'} */ (d.status)] ?? d.status} testId="saida-detalhe-situacao" />
                <Linha rotulo={t("inventory.documento", "Documento")} valor={d.documento_numero} testId="saida-detalhe-documento" />
                <Linha rotulo={t("inventory.financeiro", "Financeiro")} valor={textoDoLancamentoLigado(d.lancamento_financeiro)} testId="saida-detalhe-financeiro" />
                <Linha rotulo={t("inventory.centroDeResultado", "Centro de resultado")} valor={d.centro_resultado_nome} testId="saida-detalhe-centro-resultado" />
                <Linha rotulo={t("inventory.centroDeCusto", "Centro de custo")} valor={d.centro_custo_nome} testId="saida-detalhe-centro-custo" />
                <Linha rotulo={t("inventory.valorTotalCustoMedio", "Valor total (custo médio)")} valor={formatarReais(d.valor_total)} testId="saida-detalhe-valor-total" />
                <Linha rotulo={t("inventory.observacao", "Observação")} valor={d.observacao} testId="saida-detalhe-observacao" />
              </Grupo>

              <Grupo titulo={itens.length > 1 ? t("inventory.produtos", "Produtos") : t("inventory.produto", "Produto")}>
                {itens.map((/** @type {any} */ i, /** @type {number} */ k) => (
                  <React.Fragment key={i.id ?? `${i.ordem}-${k}`}>
                    <Linha rotulo={i.produto_nome ?? t("inventory.produto", "Produto")} valor={t("inventory.quantidadeDeLocal", "{{quantidade}} de {{local}}", { quantidade: quantidadeDaLinhaSaida(i), local: i.local_estoque_nome ?? "—" })} testId="saida-detalhe-item" />
                    {i.unidade === "SACO" ? <Linha rotulo={t("inventory.informadoEm", "Informado em")} valor={t("inventory.sacosDe", "{{quantidade}} sacos de {{peso}}", { quantidade: formatarQtd(i.quantidade, "KG").replace(/ kg$/, ""), peso: formatarQtd(i.fator_kg, "KG") })} /> : null}
                    <Linha rotulo={t("inventory.custoMedio2", "Custo médio")} valor={i.custo_unitario ? t("inventory.custoPorUnidade", "{{custo}} por {{unidade}}", { custo: formatarCustoUnitario(i.custo_unitario), unidade: custoPorUnidadeDeEstoque(i.unidade_estoque) }) : ""} testId="saida-detalhe-custo" />
                    <Linha rotulo={t("inventory.valor3", "Valor")} valor={formatarReais(i.valor_total)} testId="saida-detalhe-valor" />
                  </React.Fragment>
                ))}
              </Grupo>

              {d.eventos?.length ? (
                <Grupo titulo={t("common.historico", "Histórico")}>
                  {d.eventos.map((/** @type {any} */ v) => (
                    <Linha key={v.id} rotulo={`${rotuloDoEventoEstoque(v)} · ${formatarInstante(v.criado_em)}`} valor={v.motivo} />
                  ))}
                </Grupo>
              ) : null}
            </>
          ) : consulta.isLoading ? (
            <p role="status" className="mt-2 text-[13px] text-[var(--ds-texto-2)]" data-testid="saida-carregando">
              {t("inventory.carregandoSaida", "Carregando saída…")}
            </p>
          ) : null}

          {consulta.isError ? (
            <p role="alert" className="mt-2 text-[13px] text-[var(--ds-erro)]" data-testid="saida-detalhe-erro">
              {mensagemErroSaida(consulta.error, t("inventory.naoFoiPossivelAbrirODetalheDa2", "Não foi possível abrir o detalhe da saída."))}{" "}
              <button type="button" className="underline" onClick={() => consulta.refetch()}>{t("common.tentarNovamente", "Tentar novamente")}</button>
            </p>
          ) : null}

          {modo === "editar" ? (
            <div className="mg-b1-form-grid grid grid-cols-12 gap-x-3 gap-y-2 mt-3" data-testid="saida-form-edicao">
              <SecaoForm titulo={t("inventory.editarObservacao", "Editar observação")} />
              <AreaTexto label={t("inventory.observacao", "Observação")} value={observacao} onChange={setObservacao} testId="saida-edicao-observacao" />
              <AreaTexto label={t("inventory.motivoDaEdicao", "Motivo da edição")} value={motivo} onChange={setMotivo} required testId="saida-edicao-motivo" />
              <B1TextoDeApoio classeNoComputador="col-span-12 text-[12px] text-[var(--ds-texto-2)]">{t("inventory.aquiSoMudaAObservacaoParaMudar2", "Aqui só muda a observação. Para mudar o motivo, a data, os centros ou os produtos, use “Editar”.")}</B1TextoDeApoio>
            </div>
          ) : null}

          {modo === "excluir" ? (
            <div className="mg-b1-form-grid grid grid-cols-12 gap-x-3 gap-y-2 mt-3" data-testid="saida-form-exclusao">
              <SecaoForm titulo={t("inventory.excluirSaida", "Excluir saída")} />
              <B1TextoDeApoio classeNoComputador="col-span-12 text-[13px]">
                {t("inventory.aSaidaSomeDasListasFicaGuardada", "A saída some das listas (fica guardada como excluída) e o produto volta ao depósito. Se houve outros movimentos do produto depois dela, o custo médio deles é recalculado.")}
              </B1TextoDeApoio>
              <PreviaRecalculoExclusao empresaId={empresaId} movimentoIds={itens.map((/** @type {any} */ i) => i.movimentacao_estoque_id)} />
              <AreaTexto label={t("inventory.motivoDaExclusao", "Motivo da exclusão")} value={motivo} onChange={setMotivo} required testId="saida-exclusao-motivo" />
            </div>
          ) : null}

          {erro ? (
            <div className="mt-2" role="alert" data-testid="saida-acao-erro">
              <AvisoGestao>{erro}</AvisoGestao>
            </div>
          ) : null}
        </div>
      ) : null}
    </B1Janela>
  );
}
