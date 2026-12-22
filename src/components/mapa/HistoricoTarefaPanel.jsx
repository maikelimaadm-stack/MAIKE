import React, { useEffect, useState } from "react";
import CartaoHistorico, { AcaoHistorico, EstadoHistorico, LinhaHistorico, MolduraHistorico, SeloHistorico, useTituloDoHistorico } from "@/components/lotes/CartaoHistorico";
import { useQueryClient } from "@tanstack/react-query";
import { excluirHistorico } from "@/services/tarefasMapaService";
import { refreshMapaCacheEntry, updateMapaCachedData } from "@/services/mapaCacheService";
import { invalidarCachesDoMapa } from "@/components/mapa/invalidarCachesMapa";
import { toast } from "sonner";
import { confirmarExclusao } from "@/lib/maikeConfirmar";
import { horaNaTela, dataNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";
import { mostrarGravado } from "@/lib/i18n/gravados";

const aguardandoEnvio = () => t("activities.aguardandoEnvio", "Aguardando envio");

/** O selo da ação ainda no celular. A que o servidor recusou ao subir fica na janela Sincronização esperando a pessoa decidir. @param {any} item */
export const situacaoNaFila = (item) => (item?._atencao ? t("activities.precisaDeAtencao", "Precisa de atenção") : aguardandoEnvio());

/**
 * D-PROD-398 (Fatia 3): o nome do evento que cada ação grava no histórico (os nomes do servidor), para mostrar as
 * ações que ainda estão no celular esperando internet.
 */
export const EVENTO_DA_ACAO = Object.freeze({
  iniciar: "Início",
  pausar: "Pausa",
  retomar: "Retomada",
  concluir: "Conclusão",
  reabrir: "Reabertura",
  cancelar: "Cancelamento",
});

/** O evento gravado (os nomes do servidor) no idioma da tela. */
const ROTULO_DO_EVENTO = Object.freeze(/** @type {Record<string, string>} */ ({
  get "Criação"() { return t("activities.criacao", "Criação"); },
  get "Edição"() { return t("inventory.edicao", "Edição"); },
  get "Mudança de Local"() { return t("activities.mudancaDeLocal", "Mudança de Local"); },
  get "Mudança de Status"() { return t("activities.mudancaDeStatus", "Mudança de Status"); },
  get "Registro"() { return t("common.registro", "Registro"); },
  get "Conclusão"() { return t("activities.conclusao", "Conclusão"); },
  get "Cancelamento"() { return t("activities.cancelamento", "Cancelamento"); },
  get "Comentário"() { return t("activities.comentario", "Comentário"); },
  get "Início"() { return t("activities.inicioDaTarefa", "Início"); },
  get "Pausa"() { return t("activities.pausa", "Pausa"); },
  get "Retomada"() { return t("activities.retomada", "Retomada"); },
  get "Reabertura"() { return t("activities.reabertura", "Reabertura"); },
  get "Responsável incluído"() { return t("activities.responsavelIncluido", "Responsável incluído"); },
  get "Responsável removido"() { return t("activities.responsavelRemovido", "Responsável removido"); },
  get "Prazo alterado"() { return t("activities.prazoAlterado", "Prazo alterado"); },
  get "Anexo"() { return t("activities.anexo", "Anexo"); },
  get "Anexo removido"() { return t("activities.anexoRemovido", "Anexo removido"); },
  get "Ação"() { return t("activities.acao2", "Ação"); },
}));
/** Evento fora da lista aparece como veio. @param {string} evento */
export const rotuloDoEvento = (evento) => ROTULO_DO_EVENTO[evento] ?? evento;

/**
 * As ações da fila (`acoesAguardandoDaTarefa`) no formato de um evento do histórico, marcadas `_aguardando` (e
 * `_isOffline`, que já tira o "Excluir"; `_atencao` quando o servidor recusou ao subir). A mais nova primeiro.
 * @param {Array<{ operationId?: string, acao?: string, evento?: string, motivo?: string|null, observacao?: string|null, data_evento?: string|null, criado_em?: string|null, estado?: string }> | null | undefined} acoes
 * @param {any} tarefaId
 * @param {string | null} [autorNome]
 */
export function eventosAguardando(acoes, tarefaId, autorNome = null) {
  return (Array.isArray(acoes) ? acoes : [])
    .map((a, i) => ({
      id: `fila-${a?.operationId ?? i}`,
      tarefa_id: tarefaId,
      evento: EVENTO_DA_ACAO[/** @type {keyof typeof EVENTO_DA_ACAO} */ (a?.acao)] || a?.evento || "Ação",
      descricao: String(a?.motivo || a?.observacao || "").trim() || aguardandoEnvio(),
      data_evento: a?.data_evento || a?.criado_em || null,
      autor_nome: autorNome || null,
      _isOffline: true,
      _aguardando: true,
      _atencao: a?.estado === "atencao",
    }))
    .sort((x, y) => (new Date(y.data_evento || 0).getTime() || 0) - (new Date(x.data_evento || 0).getTime() || 0));
}

/** Quem fez (D-PROD-392: o servidor grava `autor_nome`). @param {any} item */
const autorDo = (item) => (typeof item?.autor_nome === "string" ? item.autor_nome.trim() : "");

const formatDateBR = (value) => {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return dataNaTela(date);
};

const formatHoraBR = (value) => {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return horaNaTela(date);
};

/**
 * Histórico completo da tarefa ("Ver histórico" do detalhe da tarefa).
 * D-PROD-222: no desenho do histórico do manejo (o do Histórico de
 * Movimentação): dentro do `LancLoteDialogo` o título com a contagem vai para o
 * cabeçalho (D-PROD-118); cada evento é um `CartaoHistorico` (selos de data e
 * status, a tarefa em negrito, as linhas "Rótulo: valor") com o "Excluir" no
 * rodapé. Só o mais recente (índice 0) é excluível, como antes.
 * `carregando` e `erro` (a consulta é do detalhe da tarefa): os estados do
 * Histórico de Movimentação, em vez de "Nenhum histórico encontrado." — o erro
 * com o motivo (`causaDoErro`) e o "Tentar novamente" (`onTentarDeNovo`).
 *
 * D-PROD-266 (etapa 1): o "Excluir" só aparece com `podeExcluir` — a guarda do
 * servidor (`GUARDAS.tarefa = porAcessoTotal`: administrador real ou `is_admin`),
 * calculada por quem monta; padrão `false`. Sem conexão o botão fica desligado
 * (exclusão é definitiva: nunca vai para a fila offline). Depois de excluir, o
 * evento sai na hora da lista e o cache do mapa (`historicoTarefa`, de onde o
 * detalhe relê) é corrigido e relido do servidor com `force`, como o resto do
 * mapa — antes ele podia voltar da cópia do aparelho por até 60 s.
 *
 * D-PROD-398 (Fatia 3): cada evento mostra quem fez ("Por: Fulano", do `autor_nome` do servidor) e `aguardando` —
 * as ações ainda no celular (`acoesAguardandoDaTarefa`) — aparecem no topo com "Aguardando envio", sem "Excluir" e
 * fora da contagem e da regra do "só o último" (que vale para os eventos do servidor).
 * @param {{ tarefaId: any, empresaId?: string | null, tarefaTitulo?: string, historico?: any[], aguardando?: any[], carregando?: boolean, erro?: boolean, causaDoErro?: unknown, onTentarDeNovo?: () => void, podeExcluir?: boolean, onEventoExcluido?: ((item: any) => void) | null }} props
 */
export default function HistoricoTarefaPanel({ tarefaId, empresaId = null, tarefaTitulo, historico = [], aguardando = [], carregando = false, erro = false, causaDoErro, onTentarDeNovo, podeExcluir = false, onEventoExcluido = null }) {
  const queryClient = useQueryClient();
  const [deletingId, setDeletingId] = useState(null);
  const [online, setOnline] = useState(() => typeof navigator === "undefined" || navigator.onLine !== false);
  useEffect(() => {
    const atualizar = () => setOnline(navigator.onLine !== false);
    window.addEventListener("online", atualizar);
    window.addEventListener("offline", atualizar);
    return () => {
      window.removeEventListener("online", atualizar);
      window.removeEventListener("offline", atualizar);
    };
  }, []);
  const semLista = carregando || (erro && historico.length === 0);
  const contagem = semLista ? null : historico.length;
  // D-PROD-118: no diálogo padrão o título (com a contagem) vai para o cabeçalho.
  const noDialogo = useTituloDoHistorico(t("activities.historicoDaTarefa2", "Histórico da Tarefa{{valor}}", { valor: "" }), contagem);
  // Fora do diálogo (sem cabeçalho para o título), o título fica na barra.
  const barra = noDialogo ? null : <h3 className="text-sm font-semibold text-[var(--ds-texto)]">{t("activities.historicoDaTarefa2", "Histórico da Tarefa{{valor}}", { valor: contagem != null ? ` (${contagem})` : "" })}</h3>;

  /**
   * Tira o evento excluído da lista do detalhe e do cache do mapa e relê o
   * cache do servidor (`force`). Falha de cache/rede aqui não desfaz nada: a
   * exclusão já foi confirmada pelo servidor.
   * @param {any} id
   */
  const aposExcluir = async (id) => {
    /** @param {any} lista */
    const semOExcluido = (lista) => (Array.isArray(lista) ? lista : []).filter((h) => h?.id !== id);
    queryClient.setQueryData(["historico-tarefa-detalhe", tarefaId], semOExcluido);
    if (empresaId) {
      try {
        await updateMapaCachedData("historicoTarefa", empresaId, semOExcluido);
      } catch {
        /* cópia do aparelho: conveniência */
      }
      try {
        await refreshMapaCacheEntry("historicoTarefa", empresaId, { force: true });
      } catch {
        /* sem rede: fica a cópia já corrigida acima */
      }
    }
    await invalidarCachesDoMapa(queryClient, ["historico-tarefa-detalhe"]);
  };

  const semRede = () => typeof navigator !== "undefined" && navigator.onLine === false;

  const handleDelete = async (item, index) => {
    if (!podeExcluir) return;
    if (index !== 0) return toast.error(t("activities.excluaPrimeiroOUltimoHistorico", "Exclua primeiro o último histórico."));
    if (semRede()) return toast.error(t("activities.semConexaoAExclusaoSoEFeita", "Sem conexão: a exclusão só é feita com internet."));
    if (!(await confirmarExclusao(t("activities.excluirEsteHistoricoDaTarefa", "Excluir este histórico da tarefa?")))) return;
    // A rede pode cair com a confirmação aberta: sem conferir de novo, a porta
    // enfileiraria o DELETE (exclusão definitiva é só online).
    if (semRede()) return toast.error(t("activities.semConexaoAExclusaoSoEFeita", "Sem conexão: a exclusão só é feita com internet."));

    setDeletingId(item.id);
    try {
      await excluirHistorico(item.id);
      toast.success(t("activities.historicoExcluido", "Histórico excluído."));
      // D-PROD-419 (complemento): avisa o detalhe da tarefa (ele revê a recusa "tem execução" que tinha guardado).
      onEventoExcluido?.(item);
      // A exclusão já valeu: falha ao reler não vira "não foi possível excluir".
      await aposExcluir(item.id).catch(() => {});
    } catch (error) {
      toast.error(error?.message || t("activities.naoFoiPossivelExcluirOHistorico", "Não foi possível excluir o histórico."));
    } finally {
      setDeletingId(null);
    }
  };

  if (carregando) return <MolduraHistorico barra={barra} estado={<EstadoHistorico tipo="carregando" />} />;
  if (erro && historico.length === 0) {
    return <MolduraHistorico barra={barra} estado={<EstadoHistorico tipo="erro" erro={causaDoErro} onTentarDeNovo={onTentarDeNovo} />} />;
  }
  const naFila = Array.isArray(aguardando) ? aguardando : [];
  if (historico.length === 0 && naFila.length === 0) return <MolduraHistorico barra={barra} estado={<EstadoHistorico>{t("activities.nenhumHistoricoEncontrado", "Nenhum histórico encontrado.")}</EstadoHistorico>} />;

  return (
    <MolduraHistorico barra={barra}>
      {naFila.map((item, i) => {
        const quando = item.data_evento || item.created_date;
        return (
          <CartaoHistorico
            key={item.id ?? `fila-${i}`}
            data-mk-aguardando=""
            selos={
              <>
                <SeloHistorico tom="data">{formatDateBR(quando)}</SeloHistorico>
                <SeloHistorico>{situacaoNaFila(item)}</SeloHistorico>
              </>
            }
            titulo={tarefaTitulo}
          >
            <LinhaHistorico rotulo={t("activities.evento", "Evento")}>{rotuloDoEvento(item.evento) || "-"}</LinhaHistorico>
            {autorDo(item) ? <LinhaHistorico rotulo={t("activities.por", "Por")}>{autorDo(item)}</LinhaHistorico> : null}
            <LinhaHistorico rotulo={t("activities.descricao", "Descrição")}>{item.descricao || "-"}</LinhaHistorico>
            <LinhaHistorico rotulo={t("activities.hora", "Hora")}>{formatHoraBR(quando) || "-"}</LinhaHistorico>
          </CartaoHistorico>
        );
      })}
      {historico.map((item, index) => {
        const quando = item.data_evento || item.created_date;
        return (
          <CartaoHistorico
            key={item.id}
            selos={
              <>
                <SeloHistorico tom="data">{formatDateBR(quando)}</SeloHistorico>
                {item.status ? <SeloHistorico>{mostrarGravado(item.status)}</SeloHistorico> : null}
                {/* D-PROD-387: feito sem internet, ainda no celular */}
                {item._isOffline ? <SeloHistorico>{aguardandoEnvio()}</SeloHistorico> : null}
              </>
            }
            titulo={tarefaTitulo}
            rodape={
              podeExcluir ? (
                <AcaoHistorico
                  destrutiva
                  // Fora da heurística de texto do Layout: a regra é a do servidor (D-PROD-266).
                  data-permissao-explicita=""
                  disabled={index !== 0 || !online || deletingId != null || Boolean(item._isOffline)}
                  title={item._isOffline ? t("activities.esteEventoAindaEstaNoCelularEsperando", "Este evento ainda está no celular, esperando internet.") : !online ? t("activities.semConexaoAExclusaoSoEFeita", "Sem conexão: a exclusão só é feita com internet.") : index !== 0 ? t("activities.somenteOUltimoHistoricoPodeSerExcluido", "Somente o último histórico pode ser excluído.") : undefined}
                  onClick={() => handleDelete(item, index)}
                >
                  {t("common.excluir", "Excluir")}
                </AcaoHistorico>
              ) : null
            }
          >
            <LinhaHistorico rotulo={t("activities.evento", "Evento")}>{rotuloDoEvento(item.evento) || "-"}</LinhaHistorico>
            {autorDo(item) ? <LinhaHistorico rotulo={t("activities.por", "Por")}>{autorDo(item)}</LinhaHistorico> : null}
            <LinhaHistorico rotulo={t("activities.responsavel", "Responsável")}>{item.responsavel || "-"}</LinhaHistorico>
            <LinhaHistorico rotulo={t("activities.descricao", "Descrição")}>{item.descricao || "-"}</LinhaHistorico>
            <LinhaHistorico rotulo={t("activities.hora", "Hora")}>{formatHoraBR(quando) || "-"}</LinhaHistorico>
            {podeExcluir && index !== 0 && <div className="text-xs text-[var(--ds-texto-3)]">{t("activities.somenteOUltimoHistoricoPodeSerExcluido", "Somente o último histórico pode ser excluído.")}</div>}
            {podeExcluir && index === 0 && !online && <div className="text-xs text-[var(--ds-texto-3)]">{t("activities.semConexaoAExclusaoSoEFeita", "Sem conexão: a exclusão só é feita com internet.")}</div>}
          </CartaoHistorico>
        );
      })}
    </MolduraHistorico>
  );
}
