import { useQuery } from "@tanstack/react-query";
import { listarLotesDisponiveis, listarSaldoEstoque } from "@/services/estoqueConsultaService";
import { todasAsPaginas } from "@/lib/todasAsPaginas";
import { carregarPermissaoEfetiva, getCurrentUser } from "@/services/sessionService";
import { canPerformAction } from "@/lib/permissions";
import { MODULO_LANCAR_ATIVIDADE, MODULO_PLANEJAMENTO, TELA_LANCAR_ATIVIDADE, TELA_PLANEJAMENTO } from "@/components/lancar-atividade/permissaoLancar";
import { RAIZ_ATIVIDADES } from "@/components/lancar-atividade/useLancarAtividadeDados";
import { permissoesDaManutencao } from "@/components/manutencao-bem/regrasDaManutencao";

/**
 * D-PROD-540 — o saldo do produto em cada depósito (só leitura, pela consulta do Estoque). Traz também os depósitos
 * com saldo zero: a tela mostra só os depósitos que têm registro do produto. Sem permissão do Estoque ou sem rede,
 * `null`: a tela oferece todos os depósitos, sem saldo, e o servidor confere ao gravar.
 * @param {string} fazenda @param {string} produtoId
 * @returns {{ saldos: any[]|null, carregando: boolean }}
 */
export function useSaldosDoProduto(fazenda, produtoId) {
  const q = useQuery({
    queryKey: [RAIZ_ATIVIDADES, "saldo", fazenda, produtoId],
    queryFn: () => todasAsPaginas((cursor) => listarSaldoEstoque(fazenda, { produtoId, somenteComSaldo: false, limit: 100, cursor })),
    enabled: Boolean(fazenda && produtoId),
    retry: false,
    staleTime: 30 * 1000,
  });
  return { saldos: q.isError ? null : q.data ?? null, carregando: q.isLoading && Boolean(fazenda && produtoId) };
}

/**
 * D-PROD-540 — os lotes disponíveis do produto no depósito, já na ordem do vencimento (o mais velho primeiro; o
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
 * D-PROD-540 — o que a conta pode fazer nas atividades: lançar, editar e excluir (a tela `pec-lancar-atividade`, a
 * mesma guarda do servidor). Chaves de consulta iguais às do Mapa Geral: reaproveita o que o mapa já leu.
 * Enquanto não sabe, nada liberado.
 *
 * D-PROD-567 — `planejamento`: lançar, editar e excluir um lançamento DO PLANEJAMENTO vão às rotas
 * `/processos-area/:id/...`, que o servidor guarda pela tela Planejamento (`pec-processos`, `GUARDAS.processoArea`:
 * criar = novo|salvar, editar = editar|salvar, excluir = excluir). A tela usa estas para o "Do planejamento" e para o
 * lançamento de origem planejamento.
 * D-PROD-644 — `manutencao`: ver, criar, editar e excluir a manutenção do bem e o plano de preventiva (espelho de
 * `GUARDAS.manutencaoBem`: a tela de Bens do Patrimônio OU a de Lançar atividade). D-PROD-643 — `ver`: o histórico da
 * máquina (a guarda `lancarAtividade.ver`).
 * @returns {{ ver: boolean, lancar: boolean, editar: boolean, excluir: boolean, manutencao: { ver: boolean, criar: boolean, editar: boolean, excluir: boolean },
 *   planejamento: { lancar: boolean, editar: boolean, excluir: boolean } }}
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
  const noPlano = (/** @type {string} */ acao) => admin || canPerformAction(permissao, TELA_PLANEJAMENTO, MODULO_PLANEJAMENTO, acao);
  return {
    // D-PROD-643: ver o histórico da máquina (a guarda `lancarAtividade.ver` do servidor).
    ver: pode("visualizar"),
    lancar: pode("novo"),
    editar: pode("editar"),
    excluir: pode("excluir"),
    // D-PROD-644: a manutenção do bem e o plano de preventiva (Bens do Patrimônio OU Lançar atividade).
    manutencao: permissoesDaManutencao(permissao, admin),
    planejamento: { lancar: noPlano("novo") || noPlano("salvar"), editar: noPlano("editar") || noPlano("salvar"), excluir: noPlano("excluir") },
  };
}

/**
 * D-PROD-567 — o que vale para UM lançamento da lista: do planejamento, a permissão da tela Planejamento; sem
 * planejamento, a da tela Atividades (as guardas das rotas de cada um).
 * @param {ReturnType<typeof usePermissoesDeAtividade>} permissoes @param {{ origem?: string }|null|undefined} item
 * @returns {{ lancar: boolean, editar: boolean, excluir: boolean }}
 */
export const permissoesDoLancamento = (permissoes, item) =>
  item?.origem === "planejamento" ? permissoes.planejamento : { lancar: permissoes.lancar, editar: permissoes.editar, excluir: permissoes.excluir };
