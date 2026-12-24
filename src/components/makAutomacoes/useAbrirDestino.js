import { useNavigate } from "react-router-dom";
import { pedirRegistro } from "@/lib/vinculos/vinculosBus";
import { createPageUrl } from "@/utils";

/** @typedef {Exclude<ReturnType<typeof import("@/domain/makAutomacoes/avisos").destinoDoAviso>, null | { tipo: "propostas" }>} Destino */
/** Abre a tela do registro que um aviso ou um lançamento aponta. @returns {(para: Destino) => void} */
export const useAbrirDestino = () => {
  const navegar = useNavigate();
  return (para) => {
    if (para.tipo === "modulo") { navegar(createPageUrl(para.url)); return; }
    const { tela, aba, ...registro } = para.destino;
    pedirRegistro(registro);
    navegar(`${createPageUrl(tela)}${aba ? `?aba=${aba}` : ""}`);
  };
};
