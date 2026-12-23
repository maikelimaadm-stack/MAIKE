import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { comModelo, oQueEntra, oQueFalta, paraConferir, rascunhoDa } from "@/domain/makImportador/colunas";
import { frase, situacaoDa } from "@/domain/makImportador/palavras";
import { abrirImportacao, cancelarImportacao, conferirPlanilha, fraseDaRecusa, gravarPedaco, guardarModelo, sugerirColunas } from "@/services/makImportadorService";
import { t } from "@/lib/i18n";

export const CHAVE_DO_IMPORTADOR = "mak-importador";
export const semInternet = () => t("automation.confiraAInternet", "Confira a internet e tente de novo.");
/**
 * Pedaços seguidos sem nada entrar antes de parar e avisar, e quanto esperar entre eles. São dois porque, na terceira falha da
 * mesma linha, o servidor a deixa de fora: insistir numa queda rápida jogaria linhas boas para o erro.
 */
const TENTATIVAS_SEM_ANDAR = 2;
const ESPERA_DA_FALHA_S = 2;

/**
 * D-PROD-739 — a mesa da planilha aberta: qual coluna é qual campo, a conferência e a gravação em pedaços. O que se mexe nas
 * colunas fica só na tela até Conferir; o cadastro só recebe em Gravar.
 * @param {{ id: string, empresaId: string }} o
 */
export function useMesaDaImportacao({ id, empresaId }) {
  const cliente = useQueryClient();
  const chave = useMemo(() => [CHAVE_DO_IMPORTADOR, "aberta", empresaId, id], [empresaId, id]);
  const aberta = useQuery({ queryKey: chave, queryFn: () => abrirImportacao(empresaId, id), refetchOnWindowFocus: false, refetchOnReconnect: false, retry: false });
  const importacao = aberta.data ?? null;
  const [lugar, setLugar] = useState(/** @type {{ aba?: number, cabecalho?: number }} */ ({}));
  const sugerida = useQuery({
    queryKey: [CHAVE_DO_IMPORTADOR, "sugestao", empresaId, id, lugar.aba ?? null, lugar.cabecalho ?? null], queryFn: () => sugerirColunas(empresaId, id, lugar),
    enabled: Boolean(importacao) && importacao.situacao !== "CANCELADA", staleTime: Infinity, refetchOnWindowFocus: false, retry: false, placeholderData: (antes) => antes,
  });
  const sugestao = sugerida.data ?? null;
  const lendo = sugerida.isPlaceholderData;

  const [rascunho, setRascunho] = useState(/** @type {import("@/domain/makImportador/colunas").Rascunho|null} */ (null));
  const [mexeu, setMexeu] = useState(false);
  const [problemas, setProblemas] = useState(/** @type {string[]} */ ([]));
  const [ocupada, setOcupada] = useState(/** @type {null|"conferir"|"gravar"|"cancelar"|"modelo"} */ (null));
  const [esperando, setEsperando] = useState(0);
  const rodando = useRef(false);
  useEffect(() => () => { rodando.current = false; }, []);

  // O rascunho nasce de cada aba e linha de títulos que chega; depois disso, só a pessoa mexe.
  const de = useRef("");
  useEffect(() => {
    if (!sugestao || !importacao || lendo) return;
    const qual = `${sugestao.aba}.${sugestao.cabecalho}`;
    if (de.current === qual) return;
    de.current = qual;
    setRascunho(rascunhoDa(sugestao, importacao));
  }, [sugestao, importacao, lendo]);

  const guardar = useCallback((/** @type {any} */ i) => { cliente.setQueryData(chave, i); }, [cliente, chave]);
  const mudar = useCallback((/** @type {(r: import("@/domain/makImportador/colunas").Rascunho) => import("@/domain/makImportador/colunas").Rascunho} */ fazer) => { setRascunho((r) => (r ? fazer(r) : r)); setMexeu(true); setProblemas([]); }, []);
  const situacao = importacao ? situacaoDa(importacao) : "espera";
  const falta = useMemo(() => (rascunho && sugestao ? oQueFalta(rascunho, sugestao) : { semColuna: [], comoLer: [] }), [rascunho, sugestao]);

  /** @param {NonNullable<typeof ocupada>} oque @param {() => Promise<any>} fazer @returns {Promise<{ ok: boolean, mensagem?: string, [k: string]: any }>} */
  const fazendo = async (oque, fazer) => {
    setOcupada(oque);
    try {
      return { ok: true, ...(await fazer()) };
    } catch (e) {
      return { ok: false, mensagem: fraseDaRecusa(e, semInternet()) };
    } finally {
      setOcupada(null);
      void cliente.invalidateQueries({ queryKey: [CHAVE_DO_IMPORTADOR, "lista"] });
      void cliente.invalidateQueries({ queryKey: [CHAVE_DO_IMPORTADOR, "linhas", empresaId, id] });
    }
  };
  /** O que está no servidor pode ter andado sem a resposta chegar. */
  const reler = async () => { try { guardar(await abrirImportacao(empresaId, id)); } catch { /* a frase da falha já diz para tentar de novo */ } };

  const conferir = (/** @type {{ parecidas?: boolean }} */ { parecidas } = {}) => fazendo("conferir", async () => {
    if (!rascunho) return { ok: false };
    const novo = parecidas === undefined ? rascunho : { ...rascunho, parecidas };
    const r = await conferirPlanilha(empresaId, id, paraConferir(novo));
    if (r.problemas.length) { setProblemas(r.problemas.map((p) => frase(p.mensagem))); return { ok: false, mensagem: frase(r.problemas[0].mensagem) }; }
    setRascunho(novo);
    setMexeu(false);
    setProblemas([]);
    guardar(r.importacao);
    // Quem abrir de novo parte da aba e da linha de títulos conferidas, não das que o sistema tinha sugerido.
    if (lugar.aba !== undefined) cliente.removeQueries({ queryKey: [CHAVE_DO_IMPORTADOR, "sugestao", empresaId, id, null, null], exact: true });
    return {};
  });

  const esperar = async (/** @type {number} */ segundos) => {
    for (let s = segundos; s > 0 && rodando.current; s -= 1) { setEsperando(s); await new Promise((r) => { setTimeout(r, 1000); }); }
    setEsperando(0);
  };
  /** Grava de pedaço em pedaço, esperando quando o servidor pede, até terminar, pausar ou parar. */
  const gravar = async () => {
    if (rodando.current || !importacao?.simulacao) return { ok: false };
    const conferida = importacao.simulacao.digest;
    rodando.current = true;
    const r = await fazendo("gravar", async () => {
      let semAndar = 0;
      while (rodando.current) {
        const p = await gravarPedaco(empresaId, id, conferida);
        guardar(p.importacao);
        if (p.terminou) return { terminou: true };
        if (p.parou === "sem_permissao") return { ok: false, mensagem: t("importer.semPermissaoAgora", "Você não pode mais cadastrar aqui. O que já entrou continua no cadastro.") };
        if (p.parou === "limite") { await esperar(p.esperar_s ?? 30); continue; }
        const andou = p.gravadas + p.repetidas > 0 || (p.recusadas > 0 && p.parou !== "sistema");
        semAndar = andou ? 0 : semAndar + 1;
        if (!semAndar) continue;
        if (semAndar < TENTATIVAS_SEM_ANDAR) await esperar(ESPERA_DA_FALHA_S);
        else return { ok: false, mensagem: t("importer.paradaDoSistema", "O sistema parou de responder no meio. Nada se perdeu: espere um pouco e continue.") };
      }
      return { pausou: true };
    });
    rodando.current = false;
    if (!r.ok) await reler();
    // O cadastro mudou: as outras telas leem de novo quando abrirem.
    void cliente.invalidateQueries({ predicate: (q) => q.queryKey[0] !== CHAVE_DO_IMPORTADOR });
    return r;
  };

  return {
    id, importacao, sugestao, rascunho, situacao, mexeu, falta, problemas, ocupada, esperando, lendo,
    entra: rascunho && sugestao ? oQueEntra(rascunho, sugestao.destino) : [],
    carregando: aberta.isPending || (Boolean(importacao) && importacao.situacao !== "CANCELADA" && !rascunho), erro: aberta.error ?? (rascunho ? null : sugerida.error),
    tentarDeNovo: () => { void aberta.refetch(); if (sugerida.isError) void sugerida.refetch(); },
    mudar, conferir, gravar,
    /** Outra aba ou outra linha de títulos: a sugestão é outra. @param {{ aba: number, cabecalho?: number }} qual */
    trocarLugar: (qual) => { de.current = ""; setLugar(qual); setMexeu(true); setProblemas([]); },
    usarModelo: (/** @type {any} */ modelo) => mudar((r) => comModelo(r, modelo, sugestao.destino)),
    pausar: () => { rodando.current = false; },
    cancelar: () => fazendo("cancelar", async () => { guardar(await cancelarImportacao(empresaId, id)); return {}; }),
    guardarModelo: (/** @type {string} */ nome) => fazendo("modelo", async () => { await guardarModelo(empresaId, id, nome); await cliente.invalidateQueries({ queryKey: [CHAVE_DO_IMPORTADOR, "modelos"] }); return {}; }),
  };
}
/** @typedef {ReturnType<typeof useMesaDaImportacao>} MesaDaImportacao */
