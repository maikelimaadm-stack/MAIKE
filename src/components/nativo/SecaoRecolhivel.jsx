import React from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import "@/styles/secao-recolhivel.css";

const PREFIXO = "maike:secao:";

function lerSalvo(chave, padrao) {
  if (!chave || typeof localStorage === "undefined") return padrao;
  try {
    const v = localStorage.getItem(PREFIXO + chave);
    return v === null ? padrao : v === "1";
  } catch {
    return padrao;
  }
}

/**
 * Seção recolhível (cabeçalho com título, contagem e chevron que gira; o corpo anima a altura).
 * Fora do iOS o visual é neutro; sob `html.plataforma-ios` ganha o desenho de lista agrupada
 * (regras em `src/styles/ios-nativo.css`).
 *
 * @param {{
 *   titulo: React.ReactNode,
 *   contagem?: number | string | null,
 *   aberta?: boolean,
 *   chave?: string,
 *   className?: string,
 *   children: React.ReactNode,
 * }} props `aberta`: estado inicial (padrão: aberta). `chave`: se informada, o estado fica lembrado no localStorage.
 */
export default function SecaoRecolhivel({ titulo, contagem = null, aberta = true, chave, className, children }) {
  const id = React.useId();
  const [aberto, setAberto] = React.useState(() => lerSalvo(chave, aberta));

  const alternar = () => {
    setAberto((atual) => {
      const novo = !atual;
      if (chave && typeof localStorage !== "undefined") {
        try {
          localStorage.setItem(PREFIXO + chave, novo ? "1" : "0");
        } catch {
          /* sem armazenamento: o estado vale só nesta sessão */
        }
      }
      return novo;
    });
  };

  return (
    <section className={cn("mk-secao", aberto && "is-aberta", className)}>
      <button type="button" className="mk-secao__cab" aria-expanded={aberto} aria-controls={id} onClick={alternar}>
        <span className="mk-secao__titulo">{titulo}</span>
        {contagem !== null && contagem !== undefined && contagem !== "" ? <span className="mk-secao__contagem">{contagem}</span> : null}
        <ChevronRight className="mk-secao__chevron" size={18} aria-hidden />
      </button>
      <div id={id} className="mk-secao__corpo" role="region" aria-hidden={!aberto}>
        <div className="mk-secao__miolo">{children}</div>
      </div>
    </section>
  );
}
