import React, { useRef, useState } from "react";
import { toast } from "sonner";
import { Button as ButtonUi } from "@/components/ui/button";
import * as DialogUi from "@/components/ui/dialog";
import { codigoDoServidor, detalhesDoServidor, mensagemDaRecusaTransferencia } from "@/components/mapa/deposito/CancelarTransferenciaDeposito";
import { chaveDeOperacao } from "@/lib/estoqueEntradasRegras";
import { excluirTransferenciaGrupo } from "@/services/estoqueEntradasService";

/** @type {any} */
const Button = ButtonUi;
/** @type {any} */
const { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } = /** @type {any} */ (DialogUi);

/**
 * D-PROD-421 — "Excluir" da transferência de VÁRIOS produtos (o documento inteiro): todos os produtos voltam ao
 * depósito de origem numa operação só (o servidor recusa tudo se um deles não puder). Reenvio depois de uma falha de
 * rede usa a MESMA chave (o servidor responde o resultado guardado).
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
      toast.success("Transferência excluída.");
      onExcluido();
      onFechar();
    } catch (erro) {
      const codigo = codigoDoServidor(erro);
      setRecusa(codigo ? mensagemDaRecusaTransferencia(codigo, detalhesDoServidor(erro)) : "Não foi possível excluir agora. Verifique a conexão e tente de novo.");
    } finally {
      setEnviando(false);
    }
  };
  return (
    <Dialog open onOpenChange={(aberto) => (!aberto && !enviando ? onFechar() : undefined)}>
      <DialogContent className="max-w-md" data-testid="janela-excluir-transferencia-grupo">
        <DialogHeader>
          <DialogTitle>Excluir transferência nº {documento?.numero ?? ""}</DialogTitle>
          <DialogDescription>
            {itens.length} {itens.length === 1 ? "produto" : "produtos"} · {documento?.local_origem ?? "origem"} → {documento?.local_destino ?? "destino"}. Ao excluir, todos
            os produtos voltam ao depósito de origem. Se um deles não puder voltar, nada é excluído.
          </DialogDescription>
        </DialogHeader>
        <ul className="max-h-48 overflow-auto text-[13px]">
          {itens.map((/** @type {any} */ i) => (
            <li key={i.id} className="flex justify-between gap-3 border-b border-[var(--ds-linha)] py-1.5">
              <span className="min-w-0 truncate">{i.produto_nome}</span>
            </li>
          ))}
        </ul>
        {recusa ? <div role="alert" className="rounded-[var(--ds-r-campo)] border border-[var(--ds-erro-borda)] bg-[var(--ds-erro-fundo)] px-3 py-2 text-[12px] text-[var(--ds-erro)]">{recusa}</div> : null}
        <DialogFooter>
          <Button type="button" variant="outline" size="sm" onClick={onFechar} disabled={enviando}>Cancelar</Button>
          <Button type="button" variant="destructive" size="sm" onClick={() => void excluir()} disabled={enviando} data-testid="transferencia-grupo-confirmar">
            {enviando ? "Excluindo..." : "Excluir transferência"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
