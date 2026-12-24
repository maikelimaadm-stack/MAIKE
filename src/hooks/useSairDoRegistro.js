import { useCallback, useEffect, useRef } from "react";
import { ligarCamposMexidos, vezesMexido } from "@/lib/app/camposMexidos";
import { confirmar } from "@/lib/maikeConfirmar";
import { t } from "@/lib/i18n";

/**
 * Sair de um registro em edição sem o ✕ Descartar (menu, ‹, gesto, voltar do Android): com algo mexido, pergunta antes
 * de jogar fora. Sem nada mexido, ou com a gravação a caminho, sai direto. As telas do Studio não têm modo de edição: dizem
 * elas mesmas quando há algo por guardar (`pendente`, D-PROD-851).
 *
 * @param {{ editing?: boolean, saving?: boolean, pendente?: boolean } | null | undefined} registro o registro publicado pela tela
 * @returns {{ temAlteracao: () => boolean, sair: (seguir: () => void) => void }}
 */
export function useSairDoRegistro(registro) {
  const editando = Boolean(registro?.editing);
  const salvando = Boolean(registro?.saving);
  const pendente = Boolean(registro?.pendente);
  const aoAbrir = useRef(0);
  const perguntando = useRef(false);

  useEffect(() => ligarCamposMexidos(), []);
  useEffect(() => {
    aoAbrir.current = vezesMexido();
  }, [editando]);

  const temAlteracao = useCallback(() => pendente || (editando && !salvando && vezesMexido() !== aoAbrir.current), [editando, pendente, salvando]);

  const sair = useCallback(
    async (/** @type {() => void} */ seguir) => {
      if (!temAlteracao()) return seguir();
      if (perguntando.current) return undefined;
      perguntando.current = true;
      try {
        const descartar = await confirmar({
          titulo: t("inventory.descartarEdicao", "Descartar edição?"),
          descricao: t("inventory.asAlteracoesFeitasAquiSeraoPerdidas", "As alterações feitas aqui serão perdidas."),
          textoConfirmar: t("inventory.descartar", "Descartar"),
          textoCancelar: t("inventory.continuarEditando", "Continuar editando"),
          perigo: true,
        });
        if (descartar) seguir();
      } finally {
        perguntando.current = false;
      }
      return undefined;
    },
    [temAlteracao],
  );

  return { temAlteracao, sair };
}
