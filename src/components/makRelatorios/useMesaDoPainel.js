import { useCallback, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRascunho } from "@/components/makStudio/useRascunho";
import { useIndicadoresQueVe, usePaineis, useRelatoriosDaFazenda } from "./usePaineis";
import { semInternet } from "./useMesaDoRelatorio";
import { existeNoPainel } from "@/domain/makRelatorios/meuPainel";
import { CHAVE_DOS_RELATORIOS } from "@/domain/makStudio/chaves";
import { frase } from "@/domain/makStudio/documento";
import { abrirPainel, fraseDaRecusa, guardarParaMim, publicarPainel } from "@/services/makPaineisService";
import { aplicarNoPainel, conferirPainel } from "../../../compartilhado/plataforma/paineis/index.js";

/** Guardar um painel não muda conta nenhuma: só a lista e o que está aberto são lidos de novo. @param {import('@tanstack/react-query').QueryClient} cliente */
export const avisarQueMudouOPainel = (cliente) => Promise.all(['paineis', 'painel-aberto'].map((oque) => cliente.invalidateQueries({ queryKey: [CHAVE_DOS_RELATORIOS, oque] })));

/**
 * D-PROD-857 — a mesa do painel aberto: o rascunho na tela, conferido a cada toque com as regras do servidor. Nada é gravado sem
 * Guardar ou Publicar.
 * @param {{ chave: string|null, novo: any, empresaId: string, aoGuardar: (chave: string) => void }} o `novo`: de onde começa o que ainda não existe
 */
export function useMesaDoPainel({ chave, novo, empresaId, aoGuardar }) {
  const cliente = useQueryClient();
  const paineis = usePaineis(empresaId);
  const relatorios = useRelatoriosDaFazenda(empresaId);
  const indicadores = useIndicadoresQueVe(empresaId);
  const aberto = useQuery({ queryKey: [CHAVE_DOS_RELATORIOS, "painel-aberto", chave], queryFn: () => abrirPainel(/** @type {string} */ (chave)), enabled: Boolean(chave), refetchOnWindowFocus: false, refetchOnReconnect: false, retry: false });
  const [ocupada, setOcupada] = useState(/** @type {null|"guardar"|"publicar"} */ (null));
  const gravando = Boolean(ocupada);
  const travado = useRef(false);
  travado.current = gravando;
  const rascunho = useRascunho({ inicial: chave ? null : novo, guardado: chave ? aberto.data ?? null : null, documentoDe: (g) => g.documento, gravando });
  const { doc, atual, base, por, assumir, comOperacao } = rascunho;
  const existe = useMemo(() => (relatorios.data && indicadores.data ? existeNoPainel(relatorios.data, indicadores.data) : undefined), [relatorios.data, indicadores.data]);
  // Só para ela, a parte que esta fazenda não mostra não impede: o painel é o mesmo nas outras.
  const naoImpede = (/** @type {any} */ p) => ['indicador_desconhecido', 'relatorio_desconhecido'].includes(p.codigo);
  const problemasDe = (/** @type {boolean} */ paraTodos) => (doc ? conferirPainel(doc, { existe, daTela: true, paraTodos }).problemas.filter((p) => paraTodos || !naoImpede(p)).map((p) => ({ ...p, mensagem: frase(p.mensagem) })) : []);
  const pendente = Boolean(doc) && (chave ? Boolean(base) && !rascunho.semMudanca : doc.partes.length > 0);

  /** Muda o rascunho da tela pela lista fechada de alterações. @param {any[]} alteracoes */
  const mudar = useCallback((alteracoes) => {
    if (travado.current) return;
    const r = /** @type {any} */ (aplicarNoPainel(atual.current, alteracoes));
    if (r.ok) por(r.definicao);
  }, [atual, por]);

  /** @param {"guardar"|"publicar"} oque @param {(criou: (chave: string) => void) => Promise<string>} fazer @returns {Promise<{ ok: boolean, mensagem?: string }>} */
  const gravar = async (oque, fazer) => {
    setOcupada(oque);
    let qual = chave;
    let deu = false;
    try {
      qual = await fazer((c) => { qual = c; });
      deu = true;
      return { ok: true };
    } catch (e) {
      return { ok: false, mensagem: fraseDaRecusa(e, semInternet()) };
    } finally {
      await avisarQueMudouOPainel(cliente);
      const novoDele = deu && qual === chave ? cliente.getQueryData([CHAVE_DOS_RELATORIOS, "painel-aberto", chave]) : null;
      if (novoDele && novoDele !== base) assumir(novoDele);
      setOcupada(null);
      if (qual && qual !== chave) aoGuardar(qual);
    }
  };
  return {
    chave, doc, gravado: base, pendente, ocupada, gravando, mudar, mudouPorFora: rascunho.mudouPorFora, descartar: rascunho.descartar, manter: rascunho.manter,
    relatorios: relatorios.data ?? [], indicadores: indicadores.data ?? [], listas: { relatorios, indicadores }, pode: paineis.data?.pode ?? { ver: false, montar: false, publicar: false }, problemasDe,
    carregando: Boolean(chave) && (aberto.isPending || !doc), erro: aberto.data ? null : aberto.error, tentarDeNovo: () => void aberto.refetch(),
    guardar: () => gravar("guardar", () => comOperacao("meu", (p) => guardarParaMim({ ...p, empresaId, chave }))),
    publicar: () => gravar("publicar", (aoCriar) => comOperacao("todos", (p) => publicarPainel({ ...p, empresaId, aberto: base, pendente, aoCriar }))),
  };
}
/** @typedef {ReturnType<typeof useMesaDoPainel>} MesaDoPainel */
