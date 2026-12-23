import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { comModelo, comOsQueExistem, naoPodeMudar, oQueEntra, oQueFalta, oQueFaltaDosValores, paraConferir, rascunhoDa } from "@/domain/makImportador/colunas";
import { frase, situacaoDa } from "@/domain/makImportador/palavras";
import { abrirImportacao, cancelarImportacao, conferirPlanilha, fraseDaRecusa, gravarPedaco, guardarModelo, motivoDaRecusa, sugerirColunas } from "@/services/makImportadorService";
import { t } from "@/lib/i18n";

export const CHAVE_DO_IMPORTADOR = "mak-importador";
export const semInternet = () => t("automation.confiraAInternet", "Confira a internet e tente de novo.");
/**
 * Pedaços seguidos sem nada entrar antes de parar e avisar, e quanto esperar entre eles. São dois porque, na terceira falha da
 * mesma linha, o servidor a deixa de fora: insistir numa queda rápida jogaria linhas boas para o erro.
 */
const TENTATIVAS_SEM_ANDAR = 2;
const ESPERA_DA_FALHA_S = 2;
/** Depois de uma falha, quanto esperar pela situação do servidor antes de devolver a tela. */
const ESPERA_PARA_RELER_MS = 8000;
/** Recusas da gravação que repetir não resolve: a conferência que a pessoa viu não vale mais. */
const PEDE_CONFERIR = ["FALTA_SIMULAR", "SIMULACAO_ANTIGA", "SIMULACAO_VENCIDA", "CADASTRO_MUDOU"];
/** @typedef {{ aba?: number, cabecalho?: number }} Lugar */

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
  const [lugar, setLugar] = useState(/** @type {Lugar} */ ({}));
  const pedidoDaSugestao = (/** @type {Lugar} */ qual) => ({
    queryKey: [CHAVE_DO_IMPORTADOR, "sugestao", empresaId, id, qual.aba ?? null, qual.cabecalho ?? null], queryFn: () => sugerirColunas(empresaId, id, qual), staleTime: Infinity, retry: false,
  });
  // Ao voltar para a planilha, lê de novo: quem foi cadastrar a unidade que faltava precisa achá-la nas listas.
  const sugerida = useQuery({ ...pedidoDaSugestao(lugar), enabled: Boolean(importacao) && importacao.situacao !== "CANCELADA", refetchOnMount: "always", refetchOnWindowFocus: false });
  const sugestao = sugerida.data ?? null;
  const [lendo, setLendo] = useState(false);
  const [naoLeu, setNaoLeu] = useState(/** @type {{ qual: Lugar, mensagem: string }|null} */ (null));

  const [rascunho, setRascunho] = useState(/** @type {import("@/domain/makImportador/colunas").Rascunho|null} */ (null));
  const [mexeu, setMexeu] = useState(false);
  const [problemas, setProblemas] = useState(/** @type {string[]} */ ([]));
  const [ocupada, setOcupada] = useState(/** @type {null|"conferir"|"gravar"|"cancelar"|"modelo"} */ (null));
  const [esperando, setEsperando] = useState(0);
  const [pausando, setPausando] = useState(false);
  const rodando = useRef(false);
  useEffect(() => () => { rodando.current = false; }, []);

  // O rascunho nasce de cada aba e linha de títulos que chega; depois disso, só a pessoa mexe.
  const de = useRef("");
  useEffect(() => {
    if (!sugestao || !importacao) return;
    const qual = `${sugestao.aba}.${sugestao.cabecalho}`;
    if (de.current === qual) return;
    de.current = qual;
    setRascunho(rascunhoDa(sugestao, importacao));
  }, [sugestao, importacao]);

  const guardar = useCallback((/** @type {any} */ i) => { cliente.setQueryData(chave, i); }, [cliente, chave]);
  const mudar = useCallback((/** @type {(r: import("@/domain/makImportador/colunas").Rascunho) => import("@/domain/makImportador/colunas").Rascunho} */ fazer) => { setRascunho((r) => (r ? fazer(r) : r)); setMexeu(true); setProblemas([]); }, []);
  const situacao = importacao ? situacaoDa(importacao) : "espera";
  const falta = useMemo(() => (rascunho && sugestao ? { ...oQueFalta(rascunho, sugestao), ...oQueFaltaDosValores(rascunho, sugestao) } : { semColuna: [], comoLer: [], emBranco: [], nenhumaColuna: false }), [rascunho, sugestao]);

  const vez = useRef(0);
  /** O que está no servidor pode ter andado sem a resposta chegar. A leitura atrasada não passa por cima do que veio depois. @returns {Promise<any>} */
  const reler = () => {
    vez.current += 1;
    const desta = vez.current;
    const lida = abrirImportacao(empresaId, id).then((i) => { if (vez.current === desta) guardar(i); return i; }, () => null);
    return Promise.race([lida, new Promise((r) => { setTimeout(() => r(null), ESPERA_PARA_RELER_MS); })]);
  };
  /**
   * @param {NonNullable<typeof ocupada>} oque @param {() => Promise<any>} fazer
   * @returns {Promise<{ ok: boolean, mensagem?: string, motivo?: string|null, agora?: any, [k: string]: any }>} `agora`: na falha, a importação como está no servidor
   */
  const fazendo = async (oque, fazer) => {
    vez.current += 1;
    setOcupada(oque);
    /** @type {any} */
    let r;
    try { r = { ok: true, ...(await fazer()) }; } catch (e) { r = { ok: false, mensagem: fraseDaRecusa(e, semInternet()), motivo: motivoDaRecusa(e) }; }
    if (!r.ok && oque !== "modelo") r.agora = await reler();
    setOcupada(null);
    void cliente.invalidateQueries({ queryKey: [CHAVE_DO_IMPORTADOR, "lista"] });
    void cliente.invalidateQueries({ queryKey: [CHAVE_DO_IMPORTADOR, "linhas", empresaId, id] });
    return r;
  };

  const conferir = (/** @type {{ parecidas?: boolean }} */ { parecidas } = {}) => fazendo("conferir", async () => {
    if (!rascunho) return { ok: false };
    const novo = parecidas === undefined ? rascunho : { ...rascunho, parecidas };
    let r;
    try {
      r = await conferirPlanilha(empresaId, id, paraConferir(novo));
    } catch (e) {
      // As colunas podem ter sido guardadas sem a conferência: a que está na tela não vale mais.
      setRascunho(novo);
      setMexeu(true);
      throw e;
    }
    if (r.problemas.length) { setProblemas(r.problemas.map((p) => frase(p.mensagem))); return { ok: false, mensagem: frase(r.problemas[0].mensagem) }; }
    setRascunho(novo);
    setMexeu(false);
    setNaoLeu(null);
    setProblemas([]);
    guardar(r.importacao);
    // Quem abrir de novo parte da aba e da linha de títulos conferidas, não das que o sistema tinha sugerido.
    if (lugar.aba !== undefined) cliente.removeQueries({ queryKey: [CHAVE_DO_IMPORTADOR, "sugestao", empresaId, id, null, null], exact: true });
    return {};
  });
  /** Outra aba ou outra linha de títulos: a sugestão é outra. Se não der para ler, a tela fica onde estava. @param {Lugar} qual */
  const trocarLugar = async (qual) => {
    setLendo(true);
    setNaoLeu(null);
    try {
      const nova = await cliente.fetchQuery(pedidoDaSugestao(qual));
      de.current = `${nova.aba}.${nova.cabecalho}`;
      setLugar(qual);
      // Mudar ou deixar de fora quem já existe é escolha da pessoa, não da aba.
      setRascunho((r) => { const n = rascunhoDa(nova, importacao); return r && r.atualizar !== n.atualizar ? comOsQueExistem(n, r.atualizar, nova.destino) : n; });
      setMexeu(true);
      setProblemas([]);
    } catch (e) {
      setNaoLeu({ qual, mensagem: fraseDaRecusa(e, semInternet()) });
    } finally {
      setLendo(false);
    }
  };

  const esperar = async (/** @type {number} */ segundos) => {
    for (let s = segundos; s > 0 && rodando.current; s -= 1) { setEsperando(s); await new Promise((r) => { setTimeout(r, 1000); }); }
    setEsperando(0);
  };
  /** Grava de pedaço em pedaço, esperando quando o servidor pede, até terminar, pausar ou parar. */
  const gravar = async () => {
    if (rodando.current || !importacao?.simulacao) return { ok: false };
    const conferida = importacao.simulacao.digest;
    rodando.current = true;
    setPausando(false);
    let ultima = importacao;
    let r = await fazendo("gravar", async () => {
      let semAndar = 0;
      while (rodando.current) {
        const p = await gravarPedaco(empresaId, id, conferida);
        if (p.importacao) { ultima = p.importacao; guardar(ultima); }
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
    // Só a última resposta se perdeu: acabou.
    if (r.agora?.situacao === "CONCLUIDA") r = { ok: true, terminou: true };
    else if (!r.ok) r.agora ??= ultima;
    if (r.motivo && PEDE_CONFERIR.includes(r.motivo)) setMexeu(true);
    // O cadastro mudou: as outras telas leem de novo quando abrirem.
    void cliente.invalidateQueries({ predicate: (q) => q.queryKey[0] !== CHAVE_DO_IMPORTADOR });
    return r;
  };

  return {
    id, importacao, sugestao, rascunho, situacao, mexeu, falta, problemas, ocupada, esperando, pausando, lendo, naoLeu,
    semPoderMudar: naoPodeMudar(rascunho, sugestao?.destino ?? {}),
    entra: rascunho && sugestao ? oQueEntra(rascunho, sugestao.destino) : [],
    carregando: aberta.isPending || (Boolean(importacao) && importacao.situacao !== "CANCELADA" && !rascunho), erro: aberta.error ?? (rascunho ? null : sugerida.error),
    tentarDeNovo: () => { void aberta.refetch(); if (sugerida.isError) void sugerida.refetch(); },
    mudar, conferir, gravar, trocarLugar,
    usarModelo: (/** @type {any} */ modelo) => mudar((r) => comModelo(r, modelo, sugestao.destino, sugestao.colunas)),
    /** O pedaço que já foi termina antes de parar. */
    pausar: () => { rodando.current = false; setPausando(true); },
    cancelar: async () => { const r = await fazendo("cancelar", async () => { guardar(await cancelarImportacao(empresaId, id)); return {}; }); return r.agora?.situacao === "CANCELADA" ? { ok: true } : r; },
    guardarModelo: (/** @type {string} */ nome) => fazendo("modelo", async () => { await guardarModelo(empresaId, id, nome); await cliente.invalidateQueries({ queryKey: [CHAVE_DO_IMPORTADOR, "modelos"] }); return {}; }),
  };
}
/** @typedef {ReturnType<typeof useMesaDaImportacao>} MesaDaImportacao */
