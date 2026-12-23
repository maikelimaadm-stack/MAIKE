import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import CartaoHistorico, { AcaoHistorico, EstadoHistorico, LinhaHistorico, MolduraHistorico, SeloHistorico, useTituloDoHistorico } from "@/components/lotes/CartaoHistorico";
import { toast } from "sonner";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import { excluirTransferenciaDeposito } from "@/services/suplementacaoHistoricoService";
import { formatKg } from "./formatters";
import { formatDateBR } from "@/components/utils/pecuariaUtils";
import { getMapaCachedData, refreshMapaCacheEntry } from "@/services/mapaCacheService";
import { CANCELAMENTO_TRANSFERENCIA_DEPOSITO_HABILITADO, MENSAGEM_ESTORNO_SUSPENSO } from "@/domain/estornos/politicaEstorno";
import { confirmarExclusao } from "@/lib/maikeConfirmar";
import { comSaldoSemExcluidos } from "@/lib/estoqueSaldoSemExcluidos";
import { textoDaUnidadeDigitada } from "@/lib/unidadeLancamentoRegras";
import { rotuloDoMovimento } from "@/lib/estoqueConsultaRegras";
import { useEmpresaAtiva } from "@/hooks/useEmpresaAtiva";
import { dinheiroNaTela, numeroNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

function formatObsKgPtBR(obs) {
  if (!obs) return "";
  return obs.replace(/([\d]+)\.([\d]+)\s*kg/g, (match, intPart, decPart) => {
    const num = parseFloat(`${intPart}.${decPart}`);
    return numeroNaTela(num, { minimumFractionDigits: decPart.length, maximumFractionDigits: decPart.length }) + " kg";
  });
}

/** Os tipos do cocho e da transferência na frase deste histórico; os outros (compra, saída, ajuste…), como na tela do Estoque. */
function getLabelTipoDetalhado(mov) {
  const map = {
    transferencia_recebida: t("livestock.entradaTransferencia", "Entrada (transferência)"),
    transferencia_enviada: t("livestock.saidaTransferencia", "Saída (transferência)"),
    suplementacao: t("livestock.saidaSuplementacao", "Saída (suplementação)"),
    devolucao_suplementacao: t("livestock.entradaDevolucaoDoCocho", "Entrada (devolução do cocho)"),
  };
  return map[mov.tipo_detalhado] || rotuloDoMovimento({ tipo_detalhado: mov.tipo_detalhado, origem_sistema: mov.origem_sistema, tipo: mov.tipo_movimentacao });
}

/**
 * Movimentações do histórico do depósito, da mais nova para a mais antiga.
 *
 * Entram as da empresa que tocam o local de estoque do depósito, menos as
 * reversões e os registros EXCLUÍDOS: no mapa o usuário só tem exclusão
 * ("eu não tenho cancelamentos, eu tenho exclusão"), então o movimento
 * 'Estornada' (a transferência excluída — as duas pernas —, a baixa de um
 * lançamento do cocho excluído) e os movimentos de estorno que o servidor gera
 * por baixo (`estorno_*`: `estorno_transferencia_enviada/recebida`,
 * `estorno_suplementacao`...) não aparecem. Cada par some inteiro (o original e
 * o seu estorno). D-PROD-273 (fatia 2): o saldo antes/depois dos outros cartões
 * é o gravado menos o efeito dos pares excluídos (original + estorno ligados por
 * `movimento_pai_id`) do mesmo produto e depósito lançados antes dele
 * (`comSaldoSemExcluidos`, a regra do kardex no servidor): o saldo não "pula"
 * no cartão lançado entre o original e o estorno; um par inteiro antes soma
 * zero e o cartão fica com o gravado. Nada é gravado. O kardex da tela de
 * Estoque esconde só o par completo (com o filtro "Mostrar excluídos"); aqui,
 * no mapa, só há exclusão e a regra continua a de sempre.
 * Cada lado de uma transferência (e a baixa da suplementação) só
 * aparece no depósito certo — a saída na origem, a entrada no destino —,
 * porque o par da transferência grava origem e destino nas DUAS linhas.
 * Ordem: o registro criado por último primeiro (`created_date`); empate, a
 * data da movimentação.
 *
 * Pura, para a linha do tempo do detalhe do depósito (D-PROD-220) mostrar o
 * começo deste mesmo histórico, com a mesma regra.
 *
 * @param {any[] | null | undefined} movimentacoes
 * @param {{ empresaId: string | null | undefined, localEstoqueId: string | null | undefined }} filtro
 * @returns {any[]}
 */
export function movimentacoesDoHistoricoDeposito(movimentacoes, { empresaId, localEstoqueId }) {
  const todas = Array.isArray(movimentacoes) ? movimentacoes : [];
  const visiveis = todas
    .filter((item) => {
      if (item.empresa_id !== empresaId) return false;
      if (item.origem_sistema === "reversao") return false;
      if (item.tipo_detalhado === "ajuste_positivo" && String(item.observacoes || "").includes("Reversão do lançamento do cocho")) return false;
      // Registro excluído (D-PROD-268 por baixo): some do histórico do mapa, com o estorno que o servidor gerou.
      if (item.status === "Estornada") return false;
      if (String(item.tipo_detalhado || "").startsWith("estorno_")) return false;

      const isOrigin = item.local_estoque_origem === localEstoqueId;
      const isDestination = item.local_estoque_destino === localEstoqueId;

      if (!isOrigin && !isDestination) return false;

      if (item.tipo_detalhado === "transferencia_enviada" && !isOrigin) return false;
      if (item.tipo_detalhado === "transferencia_recebida" && !isDestination) return false;
      if (item.tipo_detalhado === "suplementacao" && !isOrigin) return false;

      return true;
    })
    .sort((a, b) => {
      const createdDiff = new Date(b.created_date || 0).getTime() - new Date(a.created_date || 0).getTime();
      if (createdDiff !== 0) return createdDiff;
      return new Date(b.data_movimentacao || 0).getTime() - new Date(a.data_movimentacao || 0).getTime();
    });
  return comSaldoSemExcluidos(visiveis, todas);
}

/** @param {any} valor */
const moeda = (valor) => (valor != null ? dinheiroNaTela(Number(valor)) : "-");

/**
 * Histórico do depósito (movimentações do local de estoque, pela regra de
 * `movimentacoesDoHistoricoDeposito`).
 *
 * D-PROD-222: no desenho do histórico do manejo (o do Histórico de
 * Movimentação): dentro do `LancLoteDialogo` o título com a contagem vai para o
 * cabeçalho do diálogo, sem cartão em volta; cada movimentação é um
 * `CartaoHistorico` (selos de data e tipo, o produto em negrito e as linhas
 * "Rótulo: valor"). Regras, consultas e a política de estorno (D-PROD-94a) não
 * mudam.
 *
 * @param {{ deposito: any }} props
 */
export default function HistoricoDepositoSuplementacao({ deposito }) {
  const empresaSelecionadaId = useEmpresaAtiva();
  const queryClient = useQueryClient();
  const [deletingId, setDeletingId] = useState(null);

  const { data: movimentacoes = [], isLoading, isError, error, refetch } = useQuery({
    queryKey: ["historico-deposito", deposito.id],
    queryFn: async () => {
      const depositoLocalId = deposito.local_estoque_id;

      const applyFilter = (all) => movimentacoesDoHistoricoDeposito(all, { empresaId: empresaSelecionadaId, localEstoqueId: depositoLocalId });

      const cached = await getMapaCachedData('movimentacaoEstoque', empresaSelecionadaId);
      
      if (navigator.onLine) {
        if (cached?.length) {
          refreshMapaCacheEntry('movimentacaoEstoque', empresaSelecionadaId).then(fresh => {
            if (fresh?.length) queryClient.setQueryData(["historico-deposito", deposito.id], applyFilter(fresh));
          });
          return applyFilter(cached);
        } else {
          const fresh = await refreshMapaCacheEntry('movimentacaoEstoque', empresaSelecionadaId);
          return applyFilter(fresh);
        }
      }
      return applyFilter(cached || []);
    },
    enabled: !!empresaSelecionadaId && !!deposito.local_estoque_id,
  });

  const handleDelete = async (movimentacao, index) => {
    // Fail-closed (D-PROD-94a): reversão de transferência em várias chamadas do
    // navegador, sem transação. Nenhuma chamada sai daqui enquanto suspensa.
    if (!CANCELAMENTO_TRANSFERENCIA_DEPOSITO_HABILITADO) return toast.info(t("livestock.exclusaoTemporariamenteIndisponivel", "Exclusão temporariamente indisponível."));
    if (index !== 0) return toast.error(t("livestock.excluaPrimeiroOUltimoLancamento", "Exclua primeiro o último lançamento."));
    if (!["transferencia_recebida", "transferencia_enviada"].includes(movimentacao.tipo_detalhado)) {
      return toast.error(t("livestock.lancamentoDeNutricaoNaoEExcluidoPelo", "Lançamento de nutrição não é excluído pelo histórico do depósito."));
    }
    if (!(await confirmarExclusao(t("livestock.excluirEsteLancamentoEReverterATransferencia", "Excluir este lançamento e reverter a transferência?")))) return;

    setDeletingId(movimentacao.id);
    try {
      await excluirTransferenciaDeposito({ movimentacao });
      queryClient.invalidateQueries({ predicate: (query) => Array.isArray(query.queryKey) && ["historico-deposito", "saldo-deposito", "movimentacoes-deposito-detalhe", "estoque-lotes-transferencia", "mapa-estoque-lotes", "movimentacoes"].includes(query.queryKey[0]) });
      window.dispatchEvent(new CustomEvent("atualizar-mapa"));
      toast.success(t("livestock.transferenciaExcluida", "Transferência excluída."));
    } catch (error) {
      toast.error(getApiErrorMessage(error, t("common.naoFoiPossivelExcluir", "Não foi possível excluir.")));
    } finally {
      setDeletingId(null);
    }
  };

  // Erro sem nada guardado: o estado de erro do Histórico de Movimentação (não "nenhum registro").
  const falhou = isError && movimentacoes.length === 0;
  const contagem = isLoading || falhou ? null : movimentacoes.length;
  const noDialogo = useTituloDoHistorico(t("livestock.historicoDoDeposito3", "Histórico do Depósito"), contagem);
  // Fora do diálogo (sem cabeçalho para o título), o título fica na barra.
  const barra = noDialogo ? null : <h3 className="text-sm font-semibold text-[color:var(--ds-texto)]">{t("livestock.historicoDoDeposito2", "Histórico do Depósito{{valor}}", { valor: contagem != null ? ` (${contagem})` : "" })}</h3>;

  if (isLoading) return <MolduraHistorico barra={barra} estado={<EstadoHistorico tipo="carregando" />} />;

  if (falhou) return <MolduraHistorico barra={barra} estado={<EstadoHistorico tipo="erro" erro={error} onTentarDeNovo={() => refetch()} />} />;

  if (movimentacoes.length === 0) return <MolduraHistorico barra={barra} estado={<EstadoHistorico>{t("common.nenhumRegistroEncontrado", "Nenhum registro encontrado")}</EstadoHistorico>} />;

  const aviso = !CANCELAMENTO_TRANSFERENCIA_DEPOSITO_HABILITADO ? (
    <div role="note" className="rounded-[var(--ds-r-campo)] border border-[color:var(--ds-aviso-borda)] bg-[var(--ds-aviso-fundo)] px-2 py-1.5 text-[11px] text-[color:var(--ds-aviso-texto)]">{t("livestock.exclusaoTemporariamenteIndisponivel", "Exclusão temporariamente indisponível.")}</div>
  ) : null;

  return (
    <MolduraHistorico barra={barra} antes={aviso}>
      {movimentacoes.map((movimentacao, index) => {
        const ehNutricao = movimentacao.tipo_detalhado === "suplementacao" || movimentacao.exclusao_somente_em === "cocho";
        // D-PROD-301: o que espera envio não está no servidor: corrige-se em "Aguardando envio" no depósito.
        const ehMovimentoDeposito = !movimentacao._aguardandoEnvio && (movimentacao.origem_sistema === "deposito" || movimentacao.exclusao_somente_em === "deposito" || ["transferencia_recebida", "transferencia_enviada"].includes(movimentacao.tipo_detalhado));

        // D-PROD-538: o dia pelos números do texto (sem fuso); `new Date("AAAA-MM-DD")` mostrava o dia anterior no Brasil.
        const dataDisplay = formatDateBR(movimentacao.data_movimentacao);

        const destinoLabel = movimentacao.tipo_detalhado === "suplementacao"
          ? t("livestock.suplementacao", "Suplementação")
          : (movimentacao.local_destino || "-");

        return (
          <CartaoHistorico
            key={movimentacao.id}
            selos={
              <>
                <SeloHistorico tom="data">{dataDisplay}</SeloHistorico>
                <SeloHistorico>{getLabelTipoDetalhado(movimentacao)}</SeloHistorico>
                {movimentacao._aguardandoEnvio ? <SeloHistorico>{t("livestock.aguardandoEnvio", "Aguardando envio")}</SeloHistorico> : null}
              </>
            }
            titulo={movimentacao.produto_nome || t("livestock.produto", "Produto")}
            rodape={
              CANCELAMENTO_TRANSFERENCIA_DEPOSITO_HABILITADO ? (
                <AcaoHistorico destrutiva disabled={index !== 0 || deletingId === movimentacao.id || !ehMovimentoDeposito} onClick={() => handleDelete(movimentacao, index)}>
                  {t("common.excluir", "Excluir")}
                </AcaoHistorico>
              ) : null
            }
          >
            <LinhaHistorico rotulo={t("livestock.quantidadeKg2", "Quantidade kg")}>{formatKg(movimentacao.quantidade || 0)}</LinhaHistorico>
            <LinhaHistorico rotulo={t("common.unidade", "Unidade")}>{movimentacao.unidade_medida || t("livestock.kg", "KG")}</LinhaHistorico>
            {textoDaUnidadeDigitada(movimentacao) ? <LinhaHistorico rotulo={t("livestock.digitadoComo", "Digitado como")}>{textoDaUnidadeDigitada(movimentacao)}</LinhaHistorico> : null}
            <LinhaHistorico rotulo={t("livestock.origem2", "Origem")}>{movimentacao.local_origem || movimentacao.local_estoque_origem || "-"}</LinhaHistorico>
            <LinhaHistorico rotulo={t("livestock.destino", "Destino")}>{destinoLabel}</LinhaHistorico>
            <LinhaHistorico rotulo={t("livestock.saldoAntes", "Saldo antes")}>{movimentacao.saldo_antes != null ? formatKg(movimentacao.saldo_antes) : "-"}</LinhaHistorico>
            <LinhaHistorico rotulo={t("livestock.saldoDepois", "Saldo depois")}>{movimentacao.saldo_depois != null ? formatKg(movimentacao.saldo_depois) : "-"}</LinhaHistorico>
            <LinhaHistorico rotulo={t("livestock.valorTotal3", "Valor total")}>{moeda(movimentacao.valor_total)}</LinhaHistorico>
            <LinhaHistorico rotulo={t("livestock.custoMedio", "Custo médio")}>{moeda(movimentacao.custo_medio_depois)}</LinhaHistorico>
            {movimentacao.observacoes ? <LinhaHistorico rotulo={t("common.observacoes", "Observações")}>{formatObsKgPtBR(movimentacao.observacoes)}</LinhaHistorico> : null}
            {CANCELAMENTO_TRANSFERENCIA_DEPOSITO_HABILITADO && index !== 0 && <div className="text-[length:var(--ds-t-mini)] text-[color:var(--ds-texto-3)]">{t("livestock.somenteOUltimoLancamentoPodeSerExcluido", "Somente o último lançamento pode ser excluído.")}</div>}
            {ehNutricao && <div className="text-[length:var(--ds-t-mini)] text-[color:var(--ds-texto-3)]">{t("livestock.lancamentoDeNutricaoConsultaApenasAExclusao", "Lançamento de nutrição: consulta apenas; a exclusão é feita no cocho.")}</div>}
          </CartaoHistorico>
        );
      })}
    </MolduraHistorico>
  );
}
