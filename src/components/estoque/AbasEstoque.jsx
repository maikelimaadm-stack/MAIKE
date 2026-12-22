import React from "react";
import { t } from "@/lib/i18n";

/**
 * Abas da tela Estoque: Saldo e Movimentos (D-PROD-259: o lançamento fica em Movimentos, "Novo movimento").
 * D-PROD-580: e Reposição (ponto de reposição por depósito) e Reservas (o que o planejamento ainda vai gastar).
 */
export const ABAS_ESTOQUE = Object.freeze([
  { id: "saldo", get rotulo() { return t("inventory.saldo", "Saldo"); } },
  { id: "movimentos", get rotulo() { return t("inventory.movimentos", "Movimentos"); } },
  { id: "reposicao", get rotulo() { return t("inventory.reposicao", "Reposição"); } },
  { id: "reservas", get rotulo() { return t("inventory.reservas", "Reservas"); } },
]);

/**
 * Abas no desenho Base1 (as mesmas da atividade aberta: `b1-panel-tabs-strip`/`b1-panel-tab`), no controle
 * segmentado padrão (`ds-segmentado`, D-PROD-568): trilho cinza e a aba escolhida em branco.
 * @param {{ aba: string, onChange: (aba: any) => void }} props
 */
export default function AbasEstoque({ aba, onChange }) {
  return (
    <div className="cadastro-b1 b1-panel-tabs-rail b1-aberta-abas" data-testid="estoque-abas">
      <div role="tablist" aria-label={t("common.estoque", "Estoque")} className="b1-panel-tabs-strip b1-aberta-abas__lista ds-segmentado">
        {ABAS_ESTOQUE.map((a, i) => (
          <button
            key={a.id}
            type="button"
            role="tab"
            id={`estoque-aba-${a.id}`}
            aria-selected={aba === a.id}
            tabIndex={aba === a.id ? 0 : -1}
            className={`b1-panel-tab${aba === a.id ? " is-active" : ""}`}
            data-testid={`estoque-aba-${a.id}`}
            onClick={() => onChange(a.id)}
            onKeyDown={(e) => {
              if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
              e.preventDefault();
              const outra = ABAS_ESTOQUE[(i + (e.key === "ArrowRight" ? 1 : ABAS_ESTOQUE.length - 1)) % ABAS_ESTOQUE.length].id;
              onChange(outra);
              document.getElementById(`estoque-aba-${outra}`)?.focus();
            }}
          >
            {a.rotulo}
          </button>
        ))}
      </div>
    </div>
  );
}
