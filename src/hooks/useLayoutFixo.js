import { useRef } from "react";
import { useMediaQuery } from "@/components/common/MobileSheet";
import { CONSULTAS_DE_TELA } from "@/lib/tela/faixas";

/**
 * D-PROD-656 — girar o tablet não pode apagar o que foi digitado.
 *
 * Peças que trocam de apresentação pela largura (folha × diálogo, abas × seções) montam o formulário de novo quando a
 * largura cruza a régua — e girar um tablet cruza 1024 px. Este hook guarda a apresentação escolhida enquanto
 * `ativo` for verdadeiro (o formulário aberto) e só volta a seguir a largura depois que ele fecha.
 *
 * `soNoToque`: só fixa em aparelho de toque (`pointer: coarse`); no computador, redimensionar a janela continua
 * trocando a apresentação na hora.
 *
 * @template T
 * @param {T} valorAgora a apresentação para a largura de agora
 * @param {{ ativo?: boolean, soNoToque?: boolean }} [opcoes]
 * @returns {T}
 */
export function useLayoutFixo(valorAgora, { ativo = true, soNoToque = false } = {}) {
  const toque = useMediaQuery(CONSULTAS_DE_TELA.toque);
  const fixo = useRef(/** @type {{ valor: T } | null} */ (null));
  const fixar = ativo && (!soNoToque || toque);
  if (!fixar) {
    fixo.current = null;
    return valorAgora;
  }
  if (fixo.current === null) fixo.current = { valor: valorAgora };
  return fixo.current.valor;
}
