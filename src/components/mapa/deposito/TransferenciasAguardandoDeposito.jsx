import React from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Acao, Cartao, Linha, SecaoDetalhe } from "@/components/mapa/detalhes-lote/blocos";
import { notifyError, notifySuccess } from "@/lib/maikeNotify";
import { confirmar } from "@/lib/maikeConfirmar";
import { eventosDaFilaDeEnvio } from "@/services/sincronizacaoService";
import {
  descartarTransferenciaAguardando,
  transferenciaAguardandoPodeEditar,
  transferenciasAguardandoDoLocal,
} from "@/services/suplementacaoEstoqueService";
import { numeroNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

const kg = (n) => `${numeroNaTela(Number(n || 0), { maximumFractionDigits: 3 })} kg`;

/**
 * D-PROD-298 — as entradas e saídas deste depósito feitas sem internet que ainda não subiram,
 * com "Editar" (abre o formulário preenchido) e "Excluir" (sai só do aparelho). Subindo
 * ("confirmando envio") ou recusada ("precisa de atenção"), só mostra a situação.
 *
 * @param {{ deposito: any, produtos: any[], onEditar: (item: any) => void }} props
 */
export default function TransferenciasAguardandoDeposito({ deposito, produtos, onEditar }) {
  const queryClient = useQueryClient();
  const localId = deposito?.local_estoque_id;
  const chave = React.useMemo(() => ["transferencias-aguardando", localId], [localId]);
  const { data: itens = [] } = useQuery({ queryKey: chave, queryFn: () => transferenciasAguardandoDoLocal(localId), enabled: !!localId });

  React.useEffect(() => {
    const recarregar = () => queryClient.invalidateQueries({ queryKey: chave });
    const eventos = eventosDaFilaDeEnvio();
    eventos.forEach((e) => window.addEventListener(e, recarregar));
    return () => eventos.forEach((e) => window.removeEventListener(e, recarregar));
  }, [queryClient, chave]);

  if (!itens.length) return null;

  const nomeDoProduto = (id) => produtos?.find((p) => p.id === id)?.nome_produto || t("inventory.produto", "Produto");

  const atualizar = () => {
    queryClient.invalidateQueries({
      predicate: (q) => Array.isArray(q.queryKey) && ["transferencias-aguardando", "saldo-deposito", "estoque-lotes-transferencia", "lotes-nota-suplementacao"].includes(q.queryKey[0]),
    });
    window.dispatchEvent(new CustomEvent("atualizar-mapa", { detail: { cacheKeys: ["estoqueLotes"] } }));
  };

  const editar = async (item) => {
    try {
      await transferenciaAguardandoPodeEditar(item.operationId);
      onEditar(item);
    } catch (erro) {
      notifyError(t("inventory.naoDaParaEditar", "Não dá para editar"), /** @type {any} */ (erro)?.message);
    }
  };

  const excluir = async (item) => {
    const ok = await confirmar({
      titulo: t("inventory.excluirEstaTransferencia", "Excluir esta transferência?"),
      descricao: t("inventory.elaAindaNaoChegouAoSistemaE", "Ela ainda não chegou ao sistema e sai só deste celular. Nada vai para o banco."),
      textoConfirmar: t("common.excluir", "Excluir"),
      perigo: true,
    });
    if (!ok) return;
    try {
      await descartarTransferenciaAguardando(item.operationId);
      atualizar();
      notifySuccess(t("inventory.transferenciaExcluida2", "Transferência excluída"));
    } catch (erro) {
      notifyError(t("inventory.naoFoiPossivelExcluir", "Não foi possível excluir"), /** @type {any} */ (erro)?.message);
    }
  };

  return (
    <SecaoDetalhe titulo={t("inventory.aguardandoEnvio", "Aguardando envio")} className="mk-dp-deposito__aguardando">
      <Cartao data-testid="transferencias-aguardando">
        {itens.map((item) => (
          <Linha
            key={item.operationId}
            rotulo={`${item.direcao === "entrada" ? t("inventory.entrada", "Entrada") : t("inventory.saida", "Saída")} · ${nomeDoProduto(item.produto_id)}`}
            sub={`${kg(item.quantidade)} · ${item.direcao === "entrada" ? t("inventory.de3", "de {{local}}", { local: item.local_origem_nome || t("inventory.outroLocal", "outro local") }) : t("inventory.para", "para {{local}}", { local: item.local_destino_nome || t("inventory.outroLocal", "outro local") })}`}
            valor={
              item.confirmando ? (
                <span className="mk-dp-c13-chip">{t("inventory.confirmandoEnvio", "confirmando envio")}</span>
              ) : item.atencao ? (
                <span className="mk-dp-c13-chip">{t("inventory.precisaDeAtencao", "precisa de atenção")}</span>
              ) : (
                <>
                  <Acao onClick={() => editar(item)} aria-label={t("inventory.editarATransferenciaQueAguardaEnvio", "Editar a transferência que aguarda envio")}>{t("common.editar", "Editar")}</Acao>
                  <Acao tom="perigo" onClick={() => excluir(item)} aria-label={t("inventory.excluirATransferenciaQueAguardaEnvio", "Excluir a transferência que aguarda envio")}>{t("common.excluir", "Excluir")}</Acao>
                </>
              )
            }
          />
        ))}
      </Cartao>
    </SecaoDetalhe>
  );
}
