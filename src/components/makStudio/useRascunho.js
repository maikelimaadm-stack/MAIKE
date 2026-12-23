import { useCallback, useEffect, useRef, useState } from "react";
import { mesmoDocumento } from "@/domain/makStudio/documento";
import { novoIdDoAparelho } from "@/lib/offline/idDoAparelho";
import { tentadaDepoisDe } from "@/services/publicarDefinicao";

/**
 * O rascunho na tela e o que está guardado, na automação e no relatório (D-PROD-778). O guardado mudou por fora (outra pessoa, a
 * conversa): sem mudança de quem está montando, a tela acompanha; com mudança, o montado fica e a tela diz.
 * @param {{ inicial: any, guardado: any, documentoDe: (guardado: any) => any, gravando: boolean }} o `guardado`: o que o servidor devolveu; nulo no que ainda não existe
 */
export function useRascunho({ inicial, guardado, documentoDe, gravando }) {
  const [doc, setDoc] = useState(inicial);
  const atual = useRef(doc);
  /** De onde o rascunho da tela saiu. Só anda quando nada do que a pessoa montou se perde. */
  const [base, setBase] = useState(/** @type {any} */ (null));
  /** O mesmo código enquanto o rascunho é o mesmo: repetir depois de uma queda não cria de novo. */
  const operacao = useRef(/** @type {string|null} */ (null));
  /** Uma por destino: guardar só para si e publicar criam coisas diferentes. */
  const tentadas = useRef(/** @type {Record<string, { operacao: string, documento: any }|null>} */ ({}));
  const ler = useRef(documentoDe);
  ler.current = documentoDe;
  const por = useCallback((/** @type {any} */ d) => { atual.current = d; operacao.current = null; setDoc(d); }, []);
  const assumir = useCallback((/** @type {any} */ g) => { setBase(g); por(ler.current(g)); }, [por]);

  const semMudanca = Boolean(base) && mesmoDocumento(doc, documentoDe(base));
  const igualAoNovo = Boolean(guardado) && mesmoDocumento(doc, documentoDe(guardado));
  const soAVersao = Boolean(guardado && base) && mesmoDocumento(documentoDe(guardado), documentoDe(base));
  const mudouPorFora = Boolean(guardado && base) && guardado !== base && !gravando && !semMudanca && !igualAoNovo && !soAVersao;
  useEffect(() => {
    if (!guardado || guardado === base || gravando) return;
    if (igualAoNovo || (base && soAVersao)) setBase(guardado);
    else if (!base || semMudanca) assumir(guardado);
  }, [guardado, base, gravando, igualAoNovo, soAVersao, semMudanca, assumir]);

  return {
    doc, atual, base, por, assumir, semMudanca, mudouPorFora,
    /** Volta ao que está guardado agora, mesmo que tenha mudado por fora. */
    descartar: () => { if (guardado) assumir(guardado); },
    /** Fica com o que está na tela: salvar passa por cima do que mudou por fora. */
    manter: () => { if (guardado) setBase(guardado); },
    /**
     * Grava com o código deste rascunho; a criação que ficou sem resposta vai junto, para não nascer duas vezes.
     * @template T @param {string} destino @param {(p: { operacao: string, tentada: { operacao: string, documento: any }|null, documento: any }) => Promise<T>} fazer @returns {Promise<T>}
     */
    comOperacao: async (destino, fazer) => {
      operacao.current ??= novoIdDoAparelho();
      const p = { operacao: operacao.current, documento: atual.current };
      try {
        const r = await fazer({ ...p, tentada: tentadas.current[destino] ?? null });
        tentadas.current[destino] = null;
        return r;
      } catch (e) {
        tentadas.current[destino] = tentadaDepoisDe(e, tentadas.current[destino] ?? null, p);
        throw e;
      }
    },
  };
}
