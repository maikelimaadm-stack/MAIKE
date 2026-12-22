import React, { useState } from "react";
import { Loader2 } from "lucide-react";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { t, tn } from "@/lib/i18n";

/**
 * ATIVIDADES-C — cancelar um processo ABERTO: pede o motivo (obrigatório). Cancelado não volta nem é editado; a área
 * fica livre para outro processo. Usa a janela, o campo e os botões do motor Base1 (como o cancelamento do abastecimento).
 *
 * @param {{ aberto: boolean, processo: any, enviando?: boolean, onFechar: () => void, onConfirmar: (motivo: string) => void }} props
 */
export default function DialogoCancelarProcesso({ aberto, processo, enviando = false, onFechar, onConfirmar }) {
  const [motivo, setMotivo] = useState("");
  const [tentou, setTentou] = useState(false);
  const motivoLimpo = motivo.trim();
  const semMotivo = motivoLimpo.length === 0;

  const confirmar = () => {
    setTentou(true);
    if (semMotivo || enviando) return;
    onConfirmar(motivoLimpo.toUpperCase());
  };

  return (
    <B1Janela
      aberto={aberto}
      onFechar={onFechar}
      podeFechar={!enviando}
      titulo={t("activities.cancelarPlanejamento", "Cancelar planejamento")}
      descricao={
        <>
          {tn("activities.naAreaOPlanejamentoCanceladoNaoVolta", "{{modelo_processo_nome}} na área {{area_nome}}. O planejamento cancelado não volta nem é editado; a área fica livre para outro planejamento. Nada é apagado.", { modelo_processo_nome: processo?.modelo_processo_nome || t("activities.planejamento", "Planejamento"), area_nome: processo?.area_nome || "—" })}
        </>
      }
      testId="dialogo-cancelar-processo"
      rodape={
        <>
          <button type="button" className="tb-btn" onClick={onFechar} disabled={enviando}>
            {t("common.cancelar", "Cancelar")}
          </button>
          <button
            type="button"
            className="tb-btn tb-btn-red"
            disabled={enviando}
            data-testid="cancelar-processo-confirmar"
            onClick={confirmar}
          >
            {enviando ? <Loader2 size={16} className="animate-spin" aria-hidden /> : null}
            {enviando ? t("activities.cancelando", "Cancelando…") : t("activities.cancelarPlanejamento", "Cancelar planejamento")}
          </button>
        </>
      }
    >
      <label className="b1-janela__rotulo">
        {t("activities.motivoObrigatorio", "Motivo (obrigatório)")}
        <textarea
          className="b1-janela__ctl uppercase"
          value={motivo}
          maxLength={2000}
          onChange={(e) => setMotivo(e.target.value)}
          aria-label={t("activities.motivoDoCancelamento", "Motivo do cancelamento")}
          data-testid="cancelar-processo-motivo"
          disabled={enviando}
        />
      </label>
      {tentou && semMotivo ? (
        <p className="text-[12px] text-[var(--ds-erro)]" role="alert" data-testid="cancelar-processo-motivo-erro">
          {t("activities.informeOMotivoDoCancelamento", "Informe o motivo do cancelamento.")}
        </p>
      ) : null}
    </B1Janela>
  );
}
