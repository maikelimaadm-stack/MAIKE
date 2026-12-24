import { useCallback, useRef, useState } from "react";
import { fraseDaRecusa, comoFrase } from "@/domain/makStudio/frasesDoUso";
import { recusaDoServidor } from "@/services/usoDoStudioService";
import { novoIdDoAparelho } from "@/lib/offline/idDoAparelho";
import { avisar } from "@/lib/maikeConfirmar";
import { t } from "@/lib/i18n";

/**
 * Manda uma gravação por vez. O mesmo conteúdo repetido depois de ficar sem resposta leva o mesmo código, e o servidor não faz de
 * novo; o toque dobrado não vira segundo pedido. A recusa aparece com o motivo.
 * @param {Record<string, any>} definicao @returns {{ enviando: boolean, enviar: (naoFeito: string, conteudo: Record<string, any>, mandar: (pedido: any) => Promise<any>) => Promise<any|null> }} nulo = não foi
 */
export function useEnvioUnico(definicao) {
  const [enviando, setEnviando] = useState(false);
  const ocupado = useRef(false);
  const operacao = useRef({ de: "", id: "" });
  const enviar = useCallback(async (/** @type {string} */ naoFeito, /** @type {Record<string, any>} */ conteudo, /** @type {(pedido: any) => Promise<any>} */ mandar) => {
    if (ocupado.current) return null;
    ocupado.current = true;
    setEnviando(true);
    const de = JSON.stringify([naoFeito, conteudo]);
    if (operacao.current.de !== de) operacao.current = { de, id: novoIdDoAparelho() };
    try {
      const r = await mandar({ operation_id: operacao.current.id, ...conteudo });
      operacao.current = { de: "", id: "" };
      return r;
    } catch (erro) {
      const recusa = recusaDoServidor(erro);
      await avisar(naoFeito, recusa ? comoFrase(fraseDaRecusa(definicao, recusa)) : t("studio.tenteDeNovo", "Confira a internet e tente de novo."));
      return null;
    } finally {
      ocupado.current = false;
      setEnviando(false);
    }
  }, [definicao]);
  return { enviando, enviar };
}
