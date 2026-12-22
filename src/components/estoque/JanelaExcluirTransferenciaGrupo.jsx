import React, { useRef, useState } from "react";
import { toast } from "sonner";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { codigoDoServidor, detalhesDoServidor, mensagemDaRecusaTransferencia } from "@/components/mapa/deposito/CancelarTransferenciaDeposito";
import { chaveDeOperacao } from "@/lib/estoqueEntradasRegras";
import { excluirTransferenciaGrupo } from "@/services/estoqueEntradasService";
import { quantidadeComDigitada } from "@/lib/estoqueConsultaRegras";
import { t, tn } from "@/lib/i18n";

/**
 * D-PROD-421 — "Excluir" da transferência de VÁRIOS produtos (o documento inteiro): todos os produtos voltam ao
 * depósito de origem numa operação só (o servidor recusa tudo se um deles não puder). Reenvio depois de uma falha de
 * rede usa a MESMA chave (o servidor responde o resultado guardado).
 * D-PROD-568 (R16): a janela do sistema (B1Janela), não o diálogo web: cada produto com a quantidade que volta à
 * origem e os botões com alvo de 44 pt.
 * @param {{ documento: any, empresaId: string, onFechar: () => void, onExcluido: () => void }} props
 */
export default function JanelaExcluirTransferenciaGrupo({ documento, empresaId, onFechar, onExcluido }) {
  const [enviando, setEnviando] = useState(false);
  const [recusa, setRecusa] = useState(/** @type {string|null} */ (null));
  const chave = useRef(chaveDeOperacao("trf-ex"));
  const itens = Array.isArray(documento?.itens) ? documento.itens : [];
  const excluir = async () => {
    if (enviando) return;
    setEnviando(true);
    setRecusa(null);
    try {
      await excluirTransferenciaGrupo({ grupoId: String(documento.transferencia_grupo_id), empresaId, motivo: "Excluída em Estoque → Movimentos", operationId: chave.current });
      toast.success(t("inventory.transferenciaExcluida", "Transferência excluída."));
      onExcluido();
      onFechar();
    } catch (erro) {
      const codigo = codigoDoServidor(erro);
      setRecusa(codigo ? mensagemDaRecusaTransferencia(codigo, detalhesDoServidor(erro)) : t("inventory.naoFoiPossivelExcluirAgoraVerifique", "Não foi possível excluir agora. Verifique a conexão e tente de novo."));
    } finally {
      setEnviando(false);
    }
  };
  return (
    <B1Janela
      aberto
      onFechar={onFechar}
      podeFechar={!enviando}
      titulo={t("inventory.excluirTransferenciaN", "Excluir transferência nº {{numero}}", { numero: documento?.numero ?? "" })}
      testId="janela-excluir-transferencia-grupo"
      descricao={
        <>
          {tn("inventory.produtosAoExcluirTodosOsProdutosVoltam", { one: "{{count}} produto · {{local_origem}} → {{local_destino}}. Ao excluir, todos os produtos voltam ao depósito de origem. Se um deles não puder voltar, nada é excluído.", other: "{{count}} produtos · {{local_origem}} → {{local_destino}}. Ao excluir, todos os produtos voltam ao depósito de origem. Se um deles não puder voltar, nada é excluído." }, { count: itens.length, local_origem: documento?.local_origem ?? t("inventory.origem", "origem"), local_destino: documento?.local_destino ?? t("inventory.destino", "destino") })}
        </>
      }
      rodape={
        <>
          <button type="button" className="tb-btn min-h-11" onClick={onFechar} disabled={enviando}>
            {t("common.cancelar", "Cancelar")}
          </button>
          <button type="button" className="tb-btn tb-btn-red min-h-11" onClick={() => void excluir()} disabled={enviando} data-testid="transferencia-grupo-confirmar">
            {enviando ? t("inventory.excluindo2", "Excluindo...") : t("inventory.excluirTransferencia", "Excluir transferência")}
          </button>
        </>
      }
    >
      <ul className="max-h-60 overflow-auto text-[14px]">
        {itens.map((/** @type {any} */ i) => (
          <li key={i.id} className="flex min-h-11 items-center justify-between gap-3 border-b border-[var(--ds-linha)] py-1.5 last:border-b-0">
            <span className="min-w-0 truncate">{i.produto_nome}</span>
            <span className="shrink-0 whitespace-nowrap tabular-nums text-[var(--ds-texto-2)]">{quantidadeComDigitada(i) || "–"}</span>
          </li>
        ))}
      </ul>
      {recusa ? <div role="alert" className="rounded-[var(--ds-r-campo)] border border-[var(--ds-erro-borda)] bg-[var(--ds-erro-fundo)] px-3 py-2 text-[12px] text-[var(--ds-erro)]">{recusa}</div> : null}
    </B1Janela>
  );
}
