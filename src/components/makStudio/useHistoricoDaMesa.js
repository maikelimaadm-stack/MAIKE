import { useCallback, useRef, useState } from "react";
import { t } from "@/lib/i18n";
import { iguais } from "../../../compartilhado/makStudio/constantes.js";

/** @typedef {Record<string, any>} Documentos cada peça aberta, pela chave @typedef {"desfazer"|"refazer"} Sentido */
/** @typedef {{ antes: Documentos, depois: Documentos, volta?: any, vai?: any, de?: number }} Passo o resto além de `antes` e `depois` é da mesa que anotou */
const QUANTOS = 50;

/**
 * D-PROD-811 — o que foi mudado nesta visita, para desfazer e refazer. Um passo só vale se o que está aberto agora é
 * exatamente o que ele deixou: se outra pessoa (ou outra aba) mudou depois, desfazer apagaria a mudança dela, e a pilha se esvazia.
 */
export function useHistoricoDaMesa() {
  const pilhas = useRef(/** @type {Record<Sentido, Passo[]>} */ ({ desfazer: [], refazer: [] }));
  const [tem, setTem] = useState({ desfazer: false, refazer: false });
  const por = useCallback((/** @type {Record<Sentido, Passo[]>} */ novas) => { pilhas.current = novas; setTem({ desfazer: novas.desfazer.length > 0, refazer: novas.refazer.length > 0 }); }, []);
  const limpar = useCallback(() => { if (pilhas.current.desfazer.length || pilhas.current.refazer.length) por({ desfazer: [], refazer: [] }); }, [por]);
  const anotar = useCallback((/** @type {Passo} */ p) => { if (!iguais(p.antes, p.depois)) por({ desfazer: [...pilhas.current.desfazer, p].slice(-QUANTOS), refazer: [] }); }, [por]);
  /**
   * @param {Sentido} sentido @param {Documentos} agora
   * @param {(para: Documentos, p: Passo) => Promise<Documentos|string>} aplicar devolve como ficou de verdade (o servidor guarda, aposentado, o campo já publicado) ou o que impediu
   * @returns {Promise<string|null>} o que impediu
   */
  const andar = useCallback(async (sentido, agora, aplicar) => {
    const p = pilhas.current[sentido].at(-1);
    if (!p) return null;
    const volta = sentido === "desfazer";
    const [aqui, la] = volta ? /** @type {const} */ (["depois", "antes"]) : /** @type {const} */ (["antes", "depois"]);
    const outro = volta ? "refazer" : "desfazer";
    if (!iguais(agora, p[aqui])) {
      limpar();
      return t("studio.mudouPorFora", "Isto mudou depois, por outra pessoa ou em outra tela. Para não apagar essa mudança, corrija à mão.");
    }
    const feito = await aplicar(p[la], p);
    if (typeof feito === "string") return feito;
    const resto = pilhas.current[sentido].slice(0, -1);
    const vizinho = resto.at(-1);
    por(/** @type {any} */ ({ [sentido]: vizinho ? [...resto.slice(0, -1), { ...vizinho, [aqui]: feito }] : resto, [outro]: [...pilhas.current[outro], { ...p, [la]: feito }] }));
    return null;
  }, [limpar, por]);
  return { tem, anotar, limpar, andar };
}
