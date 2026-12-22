import { useCallback, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { listarTodosPontosSuplementacao } from "@/services/mapaService";
import { gravarPontosEmLote } from "@/services/pontosEmLoteService";
import useSetorAreas from "@/hooks/useSetorAreas";
import { novoIdDoAparelho } from "@/lib/offline/idDoAparelho";
import { aplicarTipoATodos, CHAVES_DOS_PONTOS_GRAVADOS, conferirLote, novoItemDoLote } from "@/domain/mapa/cadastroPontosEmLote";
import { normalizarLigacao } from "@/domain/mapa/ligacaoPontoReferencia";
import { invalidarCachesDoMapa } from "./invalidarCachesMapa";
import { useTiposDePonto } from "./useTiposDePonto";
import { t } from "@/lib/i18n";

/**
 * D-PROD-405 — o lote de pontos do editor do Mapa Geral (aberto também pelo "Cadastrar em lote" do Cadastro do Mapa).
 * Guarda os pontos marcados, o que está aberto para editar, a conferência e a gravação; as regras são as de
 * `cadastroPontosEmLote` e a gravação a de `pontosEmLoteService` (as mesmas do cadastro de um ponto).
 * @param {{ empresaId: string | null, areasDoMapa?: any[], pontosDoMapa?: any[] }} p
 */
export function useLoteDePontos({ empresaId, areasDoMapa = [], pontosDoMapa = [] }) {
  const queryClient = useQueryClient();
  const { setores, areas: areasDaFazenda } = useSetorAreas(empresaId);
  const { iconesConfig } = useTiposDePonto();
  const areas = areasDaFazenda.length ? areasDaFazenda : areasDoMapa;
  // os cochos/depósitos da fazenda (a mesma leitura do formulário do ponto): o depósito a até 20 m do ponto marcado
  const { data: suplementacao = [] } = useQuery({
    queryKey: ["pontos-suplementacao-form", empresaId],
    queryFn: async () => {
      const todos = await listarTodosPontosSuplementacao();
      return todos.filter((p) => p.empresa_id === empresaId && p.status === "Ativo");
    },
    enabled: !!empresaId,
  });

  const [itens, setItens] = useState(/** @type {any[]} */ ([]));
  const [abertoId, setAbertoId] = useState(/** @type {string | null} */ (null));
  const [salvando, setSalvando] = useState(false);
  const [progresso, setProgresso] = useState({ feitos: 0, total: 0 });
  /** depois de uma tentativa de salvar: as pendências aparecem em cada ponto */
  const [conferido, setConferido] = useState(false);

  const conferencia = useMemo(() => conferirLote(itens), [itens]);
  const nomesExistentes = useMemo(() => (pontosDoMapa || []).map((p) => p?.nome).filter(Boolean), [pontosDoMapa]);

  /** Marca um ponto no lugar (o clique no computador, a mira no celular). */
  const adicionar = useCallback((/** @type {{ lat: number, lng: number }} */ lugar) => {
    // salvando: a gravação usa a lista de quando começou; um ponto marcado agora se perderia ao terminar
    if (salvando) return;
    setItens((lista) => {
      const ultimo = lista[lista.length - 1];
      if (ultimo && Math.abs(ultimo.coordenadas.lat - lugar.lat) < 1e-7 && Math.abs(ultimo.coordenadas.lng - lugar.lng) < 1e-7) return lista;
      return [...lista, novoItemDoLote({ lugar, anterior: ultimo || null, areas, depositos: suplementacao, id: novoIdDoAparelho(), idDoPonto: novoIdDoAparelho() })];
    });
  }, [areas, suplementacao, salvando]);

  const tirarUltimo = useCallback(() => setItens((lista) => lista.slice(0, -1)), []);
  const remover = useCallback((/** @type {string} */ tempId) => {
    setItens((lista) => lista.filter((i) => i.tempId !== tempId));
    setAbertoId((id) => (id === tempId ? null : id));
  }, []);
  /** Os dados de um ponto, vindos do formulário (já conferidos por ele). */
  const alterar = useCallback((/** @type {string} */ tempId, /** @type {any} */ dados) => {
    setItens((lista) => lista.map((i) => (i.tempId === tempId ? { ...i, ...dados } : i)));
  }, []);
  const aplicarATodos = useCallback((/** @type {any} */ opcoes) => {
    setItens((lista) => aplicarTipoATodos(lista, { ...opcoes, nomesExistentes }));
  }, [nomesExistentes]);
  const limpar = useCallback(() => {
    setItens([]);
    setAbertoId(null);
    setConferido(false);
  }, []);

  /**
   * Confere e grava. Nada fica de fora em silêncio: com um ponto incompleto, nada é gravado e o que falta aparece.
   * Numa falha no meio, os pontos já gravados saem da lista (salvar de novo não grava em dobro).
   * @returns {Promise<boolean>} `true` quando todos foram gravados
   */
  const salvar = useCallback(async () => {
    if (salvando) return false;
    setConferido(true);
    if (!itens.length) {
      toast.error(t("livestock.marquePeloMenosUmPontoNoMapa", "Marque pelo menos um ponto no mapa."));
      return false;
    }
    if (!conferencia.ok) {
      const p = conferencia.pendencias[0];
      const mais = conferencia.pendencias.length > 1 ? ` ${t("maps.eMaisPontosParaCompletar", "(e mais {{n}} ponto(s) para completar)", { n: conferencia.pendencias.length - 1 })}` : "";
      toast.error(`${p.numero}. ${p.nome}: ${p.motivo}${mais}`);
      return false;
    }
    setSalvando(true);
    try {
      const { salvos, falha } = await gravarPontosEmLote(itens, { empresaId: /** @type {string} */ (empresaId), areas, setores, iconesConfig }, (feitos, total) => setProgresso({ feitos, total }));
      if (salvos.length) {
        invalidarCachesDoMapa(queryClient, CHAVES_DOS_PONTOS_GRAVADOS);
        window.dispatchEvent(new CustomEvent("atualizar-mapa", { detail: { cacheKeys: ["pontos", "pontosSuplementacao"] } }));
      }
      setItens((lista) => lista
        .filter((i) => !salvos.includes(i.tempId))
        .map((i) => (falha?.trocarId && i.tempId === falha.tempId ? { ...i, id_ponto: novoIdDoAparelho() } : i)));
      if (falha) {
        toast.error(falha.mensagem);
        return false;
      }
      toast.success(salvos.length === 1 ? t("livestock.n1PontoCadastrado", "1 ponto cadastrado.") : t("livestock.pontosCadastrados", "{{nSalvos}} pontos cadastrados.", { nSalvos: salvos.length }));
      setAbertoId(null);
      setConferido(false);
      return true;
    } catch (erro) {
      toast.error(/** @type {any} */ (erro)?.message || t("livestock.naoFoiPossivelSalvarOsPontosTente", "Não foi possível salvar os pontos. Tente de novo."));
      return false;
    } finally {
      setSalvando(false);
      setProgresso({ feitos: 0, total: 0 });
    }
  }, [salvando, itens, conferencia, empresaId, areas, setores, iconesConfig, queryClient]);

  const aberto = itens.find((i) => i.tempId === abertoId) || null;
  /** os depósitos da fazenda, para o "Para todos" do cocho */
  const depositos = useMemo(() => suplementacao.filter((p) => normalizarLigacao(p?.categoria_ponto) === "DEPOSITO"), [suplementacao]);
  return { depositos, itens, aberto, abrir: setAbertoId, adicionar, tirarUltimo, remover, alterar, aplicarATodos, limpar, salvar, salvando, progresso, conferencia, conferido };
}
