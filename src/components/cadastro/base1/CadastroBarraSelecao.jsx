import React from "react";
import { createPortal } from "react-dom";

/**
 * Barra de ações da seleção no celular (D-PROD-503): ao marcar linhas, as ações aparecem numa barra embaixo, com
 * quantos itens estão marcados, como a barra de ferramentas do modo de seleção do iPhone. Enquanto ela aparece, o
 * botão flutuante "+" sai de cena. Vale igual no app, no site do celular e no Android (só a largura decide, R14).
 *
 * @param {object} props
 * @param {string} props.texto "2 selecionados"
 * @param {Array<{ key: string, label: string, icon: import('react').ReactNode, tone?: string, onSelect: () => void }>} props.acoes
 */
export default function CadastroBarraSelecao({ texto, acoes }) {
  const aberta = typeof document !== "undefined" && acoes.length > 0;
  // D-PROD-559: marca o body enquanto a barra aparece, para a tabela deixar a folga do Totais (sem body:has(), D-PROD-166).
  React.useEffect(() => {
    if (!aberta) return undefined;
    document.body.classList.add("mk-com-selbar");
    return () => document.body.classList.remove("mk-com-selbar");
  }, [aberta]);
  if (!aberta) return null;
  return createPortal(
    <div className="mk-selbar no-print" role="toolbar" aria-label="Ações dos itens marcados" data-testid="mk-selbar">
      <span className="mk-selbar__conta" aria-live="polite">
        {texto}
      </span>
      <div className="mk-selbar__acoes">
        {acoes.map((a) => (
          <button
            key={a.key}
            type="button"
            className={a.tone === "red" ? "mk-selbar__btn mk-selbar__btn--red" : "mk-selbar__btn"}
            onClick={a.onSelect}
          >
            <span className="mk-selbar__ic" aria-hidden="true">
              {a.icon}
            </span>
            <span className="mk-selbar__rotulo">{a.label}</span>
          </button>
        ))}
      </div>
    </div>,
    document.body,
  );
}
