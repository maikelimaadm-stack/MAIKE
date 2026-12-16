import React from "react";

/**
 * MODELO BASE1 DO CELULAR — o que o controle sabe da LINHA onde está.
 *
 * A linha (`B1Linha`) avisa ao controle de dentro se o campo é obrigatório. Quem usa: a escolha (`B1Escolha`), para
 * só oferecer "Limpar seleção" no campo opcional. Fora de uma linha vale o padrão (opcional).
 */
export const ContextoDaLinha = React.createContext(/** @type {{ obrigatorio: boolean }} */ ({ obrigatorio: false }));

/** @returns {{ obrigatorio: boolean }} */
export const useLinhaDoModelo = () => React.useContext(ContextoDaLinha);
