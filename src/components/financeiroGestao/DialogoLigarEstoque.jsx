import React, { useState } from "react";
import { DialogoAcao } from "@/components/financeiroGestao/DialogosLancamento";
import EscolhaDocumentoEstoque from "@/components/financeiroGestao/EscolhaDocumentoEstoque";
import { conferirDocumento, nomeDoDocumento } from "@/lib/vinculoEstoqueRegras";
import { t } from "@/lib/i18n";

/**
 * D-PROD-724 — "Ligar ao estoque": o lançamento confirmado só no financeiro recebe a entrada (compra) ou a saída
 * (venda) que já está no Estoque. É o diálogo de ação de sempre, sem motivo: nada é desfeito nem refeito.
 * @param {{ empresaId: string|null, registro: any, contexto: { locale: string, moeda: string, casas: number, direcao?: string|null },
 *   onFechar: () => void, onConsultar: () => void, onLigar: (documentoId: string, opcoes: { retentativa: boolean }) => Promise<unknown> }} props
 */
export default function DialogoLigarEstoque({ empresaId, registro, contexto, onFechar, onConsultar, onLigar }) {
  const [documento, setDocumento] = useState(/** @type {any} */ (null));
  const nome = nomeDoDocumento(registro?.direcao);
  const { erro } = conferirDocumento(registro, documento, contexto);
  return (
    <DialogoAcao
      aberto
      testId="dialogo-ligar-estoque"
      titulo={t("inventory.ligarAoEstoque", "Ligar ao estoque")}
      descricao={(registro?.direcao === "RECEBER" ? t("inventory.escolhaAPorOndeAMercadoriaSaiu", "Escolha a {{nome}} por onde a mercadoria saiu. Os títulos e o estoque não mudam.", { nome }) : t("inventory.escolhaAPorOndeAMercadoriaChegou", "Escolha a {{nome}} por onde a mercadoria chegou. Os títulos e o estoque não mudam.", { nome }))}
      rotuloBotao={t("inventory.ligarAoEstoque", "Ligar ao estoque")}
      comMotivo={false}
      perigo={false}
      contexto={contexto}
      bloqueio={!documento ? `Escolha a ${nome}.` : erro}
      conteudo={<EscolhaDocumentoEstoque empresaId={empresaId} registro={registro} value={documento} onChange={setDocumento} locale={contexto.locale} testId="ligar-documento-estoque" />}
      onFechar={onFechar}
      onConsultar={onConsultar}
      onEnviar={(_motivo, opcoes) => onLigar(String(documento.id), opcoes)}
    />
  );
}
