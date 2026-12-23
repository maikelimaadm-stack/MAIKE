import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { abrirRelatorio, fraseDaRecusa, guardarParaMim, lerMontador, publicarRelatorio } from "@/services/makRelatoriosService";
import { fonteDo } from "@/domain/makRelatorios/editor";
import { CHAVE_DOS_RELATORIOS } from "@/domain/makStudio/chaves";
import { novoIdDoAparelho } from "@/lib/offline/idDoAparelho";
import { t } from "@/lib/i18n";
import { aplicarNoRelatorio, conferirRelatorio } from "../../../compartilhado/plataforma/relatorios/index.js";

export { CHAVE_DOS_RELATORIOS };
export const semInternet = () => t("automation.confiraAInternet", "Confira a internet e tente de novo.");
const frase = (/** @type {string} */ m) => `${m.charAt(0).toUpperCase()}${m.slice(1)}`;

/** O que dá para citar e o que ela pode: muda pouco, e serve à lista e ao editor. */
export const useMontadorDoRelatorio = () => useQuery({ queryKey: [CHAVE_DOS_RELATORIOS, "montador"], queryFn: lerMontador, staleTime: 5 * 60 * 1000 });

/**
 * D-PROD-738 — a mesa do relatório aberto: o rascunho na tela, conferido a cada toque com as regras do servidor. Nada é gravado
 * sem Guardar ou Publicar.
 * @param {{ chave: string|null, novo: any, empresaId: string, aoGuardar: (chave: string) => void }} o `novo`: o documento de onde começa o que ainda não existe
 */
export function useMesaDoRelatorio({ chave, novo, empresaId, aoGuardar }) {
  const cliente = useQueryClient();
  const montador = useMontadorDoRelatorio();
  const aberto = useQuery({ queryKey: [CHAVE_DOS_RELATORIOS, "aberto", chave], queryFn: () => abrirRelatorio(/** @type {string} */ (chave)), enabled: Boolean(chave), refetchOnWindowFocus: false, refetchOnReconnect: false, retry: false });
  const gravado = chave ? aberto.data ?? null : null;
  const [doc, setDoc] = useState(/** @type {any} */ (chave ? null : novo));
  const atual = useRef(doc);
  /** O mesmo código enquanto o rascunho é o mesmo: repetir depois de uma queda não cria de novo. */
  const operacao = useRef(/** @type {string|null} */ (null));
  const [ocupada, setOcupada] = useState(/** @type {null|"guardar"|"publicar"} */ (null));
  /** Enquanto grava, o rascunho não muda: o que fosse mexido agora se perderia quando a resposta chegasse. */
  const gravando = ocupada !== null;
  const travado = useRef(false);
  travado.current = gravando;
  const por = useCallback((/** @type {any} */ d) => { atual.current = d; operacao.current = null; setDoc(d); }, []);
  useEffect(() => { if (gravado) por(gravado.documento); }, [gravado, por]);

  const existe = montador.data?.existe ?? null;
  const problemas = useMemo(() => (doc && existe ? conferirRelatorio(doc, { existe }).problemas.map((p) => ({ ...p, mensagem: frase(p.mensagem) })) : []), [doc, existe]);
  const pendente = Boolean(doc) && (chave ? Boolean(gravado) && JSON.stringify(doc) !== JSON.stringify(gravado?.documento) : true);

  /** Muda o rascunho da tela pela lista fechada de alterações. @param {any[]} alteracoes */
  const mudar = useCallback((alteracoes) => {
    if (!alteracoes.length || travado.current) return;
    const r = /** @type {any} */ (aplicarNoRelatorio(atual.current, alteracoes));
    if (r.ok) por(r.definicao);
  }, [por]);

  /** @param {"guardar"|"publicar"} oque @param {(criou: (chave: string) => void) => Promise<string>} fazer @returns {Promise<{ ok: boolean, mensagem?: string }>} */
  const gravar = async (oque, fazer) => {
    setOcupada(oque);
    let qual = chave;
    try {
      qual = await fazer((c) => { qual = c; });
      return { ok: true };
    } catch (e) {
      return { ok: false, mensagem: fraseDaRecusa(e, semInternet()) };
    } finally {
      await cliente.invalidateQueries({ queryKey: [CHAVE_DOS_RELATORIOS] });
      setOcupada(null);
      if (qual && qual !== chave) aoGuardar(qual);
    }
  };

  return {
    chave, doc, existe, problemas, gravado, pendente, ocupada, gravando, pode: montador.data?.pode ?? { ver: false, montar: false, publicar: false },
    campos: doc && existe ? fonteDo(doc, existe)?.campos ?? [] : [],
    carregando: montador.isPending || (Boolean(chave) && (aberto.isPending || !doc)), erro: montador.error ?? (aberto.data ? null : aberto.error),
    tentarDeNovo: () => { void montador.refetch(); if (chave) void aberto.refetch(); },
    mudar,
    guardar: () => gravar("guardar", () => guardarParaMim(atual.current, chave)),
    publicar: () => gravar("publicar", (aoCriar) => {
      operacao.current ??= novoIdDoAparelho();
      return publicarRelatorio({ operacao: operacao.current, empresaId, aberto: gravado, documento: atual.current, pendente, aoCriar });
    }),
    descartar: () => { if (gravado) por(gravado.documento); },
  };
}
/** @typedef {ReturnType<typeof useMesaDoRelatorio>} MesaDoRelatorio */
