import React from "react";
import { useCelular } from "@/components/common/MobileSheet";
import { BotaoDeTexto } from "@/components/lancar-atividade/TelasDosItens";
import { IconeMais } from "./pecas";

/**
 * "Adicionar máquina" / "Adicionar outra máquina" embaixo da lista das máquinas do serviço (artefato: Kve). No celular,
 * a linha de ação do modelo com o "+"; no computador, o botão `mk-atp__adicionar` com o "+".
 *
 * Props (as mesmas do artefato): `onClick()` e `children` (o texto).
 *
 * @param {{ onClick: () => void, children?: React.ReactNode }} props
 */
export default function BotaoAdicionarMaquina({ onClick, children }) {
  const celular = useCelular();
  if (celular) {
    return (
      <BotaoDeTexto comMais classeNoComputador="mk-atp__adicionar" onClick={onClick} testId="andamento-add-maquina">
        {children}
      </BotaoDeTexto>
    );
  }
  return (
    <button type="button" className="mk-atp__adicionar" onClick={onClick} data-testid="andamento-add-maquina">
      <IconeMais />
      {children}
    </button>
  );
}
