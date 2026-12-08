/**
 * Liga a folha de ações nativa do iPhone a um seletor de escolha ÚNICA com lista curta.
 * Devolve um handler para o gatilho: retorna `true` se tratou o toque (iOS, lista de 1 a `max` opções,
 * não desabilitado) — quem chamou NÃO abre o painel próprio; `false` segue o comportamento de sempre.
 * Fora do iOS devolve sempre `false` e não abre nada.
 */
import { useCallback, useRef } from "react";
import { ehIos, escolherOpcaoNativaIos } from "./escolhaNativaIos";

export const MAX_OPCOES_FOLHA_NATIVA = 12;

/**
 * @param {{ titulo?: string | (() => string | undefined), opcoes: { valor: any, rotulo: string, destrutivo?: boolean }[],
 *   onEscolher: (valor: any) => void, disabled?: boolean, max?: number }} p
 * @returns {() => boolean}
 */
export function useEscolhaNativaIos(p) {
  const ref = useRef(p);
  ref.current = p;
  return useCallback(() => {
    const { titulo, opcoes, onEscolher, disabled, max = MAX_OPCOES_FOLHA_NATIVA } = ref.current;
    if (disabled || !ehIos() || !Array.isArray(opcoes) || opcoes.length === 0 || opcoes.length > max) return false;
    const t = typeof titulo === "function" ? titulo() : titulo;
    escolherOpcaoNativaIos({ titulo: t || undefined, opcoes }).then((r) => {
      if (r.escolheu) onEscolher(r.valor);
    });
    return true;
  }, []);
}
