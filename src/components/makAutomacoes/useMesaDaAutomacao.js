import { useCallback, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { abrirAutomacao, fraseDaRecusa, guardarAutomacao, lerMontador, publicarAutomacao, simularAutomacao } from "@/services/makAutomacoesService";
import { useRascunho } from "@/components/makStudio/useRascunho";
import { comDataEscrita } from "@/domain/makAutomacoes/editor";
import { CHAVE_DAS_AUTOMACOES } from "@/domain/makStudio/chaves";
import { t } from "@/lib/i18n";
import { aplicarNaAutomacao, camposDaRegra, conferirAutomacao } from "../../../compartilhado/plataforma/automacoes/index.js";

export { CHAVE_DAS_AUTOMACOES };
const semInternet = () => t("automation.confiraAInternet", "Confira a internet e tente de novo.");
const frase = (/** @type {string} */ m) => `${m.charAt(0).toUpperCase()}${m.slice(1)}`;

/** O que dá para citar: muda pouco, e serve à lista e ao editor. */
export const useMontador = () => useQuery({ queryKey: [CHAVE_DAS_AUTOMACOES, "montador"], queryFn: lerMontador, staleTime: 5 * 60 * 1000 });

/**
 * D-PROD-737 — a mesa de quem monta: o rascunho na tela, conferido a cada toque com as regras do servidor, e o que fala com
 * ele (guardar, simular, publicar). Nada é gravado sem Salvar ou Publicar.
 * @param {{ id: string|null, nova: any, empresaId: string, aoGuardar: (id: string) => void }} o `nova`: o documento de onde começa a que ainda não existe
 */
export function useMesaDaAutomacao({ id, nova, empresaId, aoGuardar }) {
  const cliente = useQueryClient();
  const montador = useMontador();
  const aberta = useQuery({ queryKey: [CHAVE_DAS_AUTOMACOES, "aberta", id], queryFn: () => abrirAutomacao(/** @type {string} */ (id)), enabled: Boolean(id), refetchOnWindowFocus: false, refetchOnReconnect: false, retry: false });
  const gravada = id ? aberta.data ?? null : null;
  const [ocupada, setOcupada] = useState(/** @type {null|"guardar"|"simular"|"publicar"} */ (null));
  const [simulada, setSimulada] = useState(/** @type {{ doc: any, resultado: any }|null} */ (null));
  /** Enquanto grava, o rascunho não muda: o que fosse mexido agora se perderia quando a resposta chegasse. */
  const gravando = ocupada === "guardar" || ocupada === "publicar";
  const travado = useRef(false);
  travado.current = gravando;
  const rascunho = useRascunho({ inicial: id ? null : nova, guardado: gravada, documentoDe: (g) => g.definicao.rascunho, gravando });
  const { doc, atual, base, por, assumir, comOperacao } = rascunho;

  const existe = montador.data?.existe ?? null;
  const oQueExiste = useRef(existe);
  oQueExiste.current = existe;
  const campos = useMemo(() => (doc && existe ? camposDaRegra(doc, existe) : []), [doc, existe]);
  const problemas = useMemo(() => (doc && existe ? conferirAutomacao(doc, { existe, daTela: true }).problemas.map((p) => ({ ...p, mensagem: frase(p.mensagem) })) : []), [doc, existe]);
  const pendente = Boolean(doc) && (id ? Boolean(base) && !rascunho.semMudanca : true);

  /** Muda o rascunho da tela pela lista fechada de alterações. @param {any[]} alteracoes @returns {any} o documento novo */
  const mudar = useCallback((alteracoes) => {
    if (!alteracoes.length || travado.current) return atual.current;
    const r = /** @type {any} */ (aplicarNaAutomacao(atual.current, alteracoes));
    if (r.ok) por(comDataEscrita(r.definicao, oQueExiste.current));
    return atual.current;
  }, [atual, por]);

  /** @returns {Promise<{ ok: boolean, id?: string, mensagem?: string }>} */
  const guardar = useCallback(async () => {
    setOcupada("guardar");
    try {
      const d = await comOperacao("todos", (p) => guardarAutomacao({ ...p, empresaId, id, versao: base?.definicao.versao ?? null }));
      // O que o servidor devolveu é o que está na tela, com o nome já aparado. Vale mesmo se a releitura cair.
      if (id && base) {
        const novo = { ...base, definicao: { ...base.definicao, ...d } };
        cliente.setQueryData([CHAVE_DAS_AUTOMACOES, "aberta", id], novo);
        assumir(novo);
      }
      await cliente.invalidateQueries({ queryKey: [CHAVE_DAS_AUTOMACOES] });
      return { ok: true, id: String(d.id) };
    } catch (e) {
      // Alguém pode ter guardado antes: relido, a tela diz que mudou por fora em vez de só recusar.
      if (id) await cliente.invalidateQueries({ queryKey: [CHAVE_DAS_AUTOMACOES, "aberta", id] });
      return { ok: false, mensagem: fraseDaRecusa(e, semInternet()) };
    } finally {
      setOcupada(null);
    }
  }, [assumir, base, cliente, comOperacao, empresaId, id]);
  const salvar = useCallback(async () => {
    const r = await guardar();
    if (r.ok && r.id !== id) aoGuardar(/** @type {string} */ (r.id));
    return r;
  }, [guardar, id, aoGuardar]);

  /** @returns {Promise<{ ok: boolean, mensagem?: string }>} */
  const simular = useCallback(async () => {
    const pedido = atual.current;
    setOcupada("simular");
    try {
      const r = await simularAutomacao(empresaId, pedido);
      if (!r.ok) return { ok: false, mensagem: frase(r.problemas[0]?.mensagem ?? "") };
      setSimulada({ doc: pedido, resultado: r.simulacao });
      return { ok: true };
    } catch (e) {
      return { ok: false, mensagem: fraseDaRecusa(e, semInternet()) };
    } finally {
      setOcupada(null);
    }
  }, [atual, empresaId]);

  /** Guarda se for preciso, publica e deixa ligada ou não. @param {boolean} ligar @returns {Promise<{ ok: boolean, mensagem?: string }>} */
  const publicar = useCallback(async (ligar) => {
    let qual = id;
    if (pendente) {
      const g = await guardar();
      if (!g.ok) return g;
      qual = /** @type {string} */ (g.id);
    }
    setOcupada("publicar");
    try {
      await publicarAutomacao({ id: /** @type {string} */ (qual), empresaId, ligar, visto: pendente ? null : atual.current });
      return { ok: true };
    } catch (e) {
      return { ok: false, mensagem: fraseDaRecusa(e, semInternet()) };
    } finally {
      await cliente.invalidateQueries({ queryKey: [CHAVE_DAS_AUTOMACOES] });
      setOcupada(null);
      if (qual && qual !== id) aoGuardar(qual);
    }
  }, [aoGuardar, atual, cliente, empresaId, guardar, id, pendente]);

  return {
    id, empresaId, doc, existe, pessoas: montador.data?.pessoas ?? [], campos, problemas, gravada: base, pendente, mudouPorFora: rascunho.mudouPorFora, ocupada, gravando,
    carregando: montador.isPending || (Boolean(id) && (aberta.isPending || !doc)), erro: montador.error ?? (aberta.data ? null : aberta.error),
    tentarDeNovo: () => { void montador.refetch(); if (id) void aberta.refetch(); },
    /** A simulação vale enquanto o rascunho é o mesmo. */
    simulacao: simulada ? { ...simulada.resultado, antiga: JSON.stringify(simulada.doc) !== JSON.stringify(doc) } : null,
    mudar, salvar, simular, publicar, descartar: rascunho.descartar, manter: rascunho.manter,
  };
}
/** @typedef {ReturnType<typeof useMesaDaAutomacao>} MesaDaAutomacao */
