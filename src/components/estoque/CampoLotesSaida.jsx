import React from "react";
import CampoLotes from "@/components/estoque/CampoLotes";
import { mantemOsLotesGravados, quantidadeDeEstoque } from "@/lib/estoqueLotesRegras";

/**
 * D-PROD-282 — campo "Lote" de uma linha de SAÍDA ou TRANSFERÊNCIA do Estoque: o `CampoLotes` reutilizável lendo o
 * formato da linha (`produto`, `deposito`, `quantidade` em texto, `unidade` SACO → kg). O estado continua na linha:
 * `lotes`, `confirmaVencido`, `loteVencido` e `erroLote`. Produto sem lote: não aparece.
 * Na edição, `devolvidos` são os lotes que voltam quando o documento gravado é desfeito, e a linha da saída sem outra
 * escolha mostra os lotes de onde saiu.
 * @param {{ empresaId: string, linha: any, onMudar: (patch: Record<string, unknown>) => void, testId: string, devolvidos?: import("@/lib/estoqueLotesRegras").FatiaGravada[]|null, mantem?: boolean }} props
 */
export default function CampoLotesSaida({ empresaId, linha, onMudar, testId, devolvidos = null, mantem = false }) {
  return (
    <CampoLotes
      empresaId={empresaId}
      produto={linha?.produto}
      localId={linha?.deposito?.id}
      quantidade={quantidadeDeEstoque(linha)}
      lotes={linha?.lotes}
      confirmaVencido={linha?.confirmaVencido}
      loteVencido={linha?.loteVencido}
      erroLote={linha?.erroLote}
      onMudar={onMudar}
      devolvidos={devolvidos}
      mantidos={mantem && mantemOsLotesGravados(linha) ? linha.gravada.lotes : null}
      testId={testId}
    />
  );
}
