import { useQuery } from "@tanstack/react-query";
import { listarLotesDisponiveis, listarSaldoEstoque } from "@/services/estoqueConsultaService";
import { carregarPermissaoEfetiva, getCurrentUser } from "@/services/sessionService";
import { canPerformAction } from "@/lib/permissions";
import { MODULO_LANCAR_ATIVIDADE, TELA_LANCAR_ATIVIDADE } from "@/components/lancar-atividade/permissaoLancar";
import { RAIZ_ATIVIDADES } from "@/components/lancar-atividade/useLancarAtividadeDados";

/**
 * D-PROD-533 — o saldo do produto em cada depósito (só leitura, pela consulta do Estoque). Traz também os depósitos
 * com saldo zero: a tela mostra só os depósitos que têm registro do produto. Sem permissão do Estoque ou sem rede,
 * `null`: a tela oferece todos os depósitos, sem saldo, e o servidor confere ao gravar.
 * @param {string} fazenda @param {string} produtoId
 * @returns {{ saldos: any[]|null, carregando: boolean }}
 */
export function useSaldosDoProduto(fazenda, produtoId) {
  const q = useQuery({
    queryKey: [RAIZ_ATIVIDADES, "saldo", fazenda, produtoId],
    queryFn: async () => (await listarSaldoEstoque(fazenda, { produtoId, somenteComSaldo: false, limit: 100 }))?.items ?? [],
    enabled: Boolean(fazenda && produtoId),
    retry: false,
    staleTime: 30 * 1000,
  });
  return { saldos: q.isError ? null : q.data ?? null, carregando: q.isLoading && Boolean(fazenda && produtoId) };
}

/**
 * D-PROD-533 — os lotes disponíveis do produto no depósito, já na ordem do vencimento (o mais velho primeiro; o
 * vencido entra). Sem leitura, `null`.
 * @param {string} fazenda @param {string} produtoId @param {string} localId @param {boolean} ligado
 * @returns {{ lotes: any[]|null, carregando: boolean }}
 */
export function useLotesDoProduto(fazenda, produtoId, localId, ligado) {
  const habilitado = Boolean(ligado && fazenda && produtoId && localId);
  const q = useQuery({
    queryKey: [RAIZ_ATIVIDADES, "lotes", fazenda, produtoId, localId],
    queryFn: async () => (await listarLotesDisponiveis(fazenda, produtoId, localId))?.lotes ?? [],
    enabled: habilitado,
    retry: false,
    staleTime: 30 * 1000,
  });
  return { lotes: q.isError ? null : q.data ?? null, carregando: q.isLoading && habilitado };
}

/**
 * D-PROD-533 — o que a conta pode fazer nas atividades: lançar, editar e excluir (a tela `pec-lancar-atividade`, a
 * mesma guarda do servidor). Chaves de consulta iguais às do Mapa Geral: reaproveita o que o mapa já leu.
 * Enquanto não sabe, nada liberado.
 * @returns {{ lancar: boolean, editar: boolean, excluir: boolean }}
 */
export function usePermissoesDeAtividade() {
  const { data: usuario = null } = useQuery({ queryKey: ["mapa-geral-user"], queryFn: () => getCurrentUser(), staleTime: 5 * 60 * 1000 });
  const admin = usuario?.administrador_fazenda === true;
  const login = usuario?.login || usuario?.email || null;
  const { data: permissao = null } = useQuery({
    queryKey: ["permissao-efetiva", login, admin],
    queryFn: () => carregarPermissaoEfetiva(usuario),
    enabled: Boolean(login),
    staleTime: 30 * 1000,
  });
  const pode = (/** @type {string} */ acao) => admin || canPerformAction(permissao, TELA_LANCAR_ATIVIDADE, MODULO_LANCAR_ATIVIDADE, acao);
  return { lancar: pode("novo"), editar: pode("editar"), excluir: pode("excluir") };
}
