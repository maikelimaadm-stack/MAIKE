import { useQuery } from "@tanstack/react-query";
import { carregarPermissaoEfetiva, getCurrentUser } from "@/services/sessionService";
import { canPerformAction } from "@/lib/permissions";

/**
 * D-PROD-567 — o que a conta pode gravar numa tela de cadastro do Manejo (Planejamento, Estações, Culturas), na mesma
 * regra da guarda do servidor (`cadastro()` em `guardasRotas.js`): criar = novo ou salvar; editar = editar ou salvar;
 * excluir = excluir. O administrador da fazenda tem tudo. Enquanto não sabe, nada liberado (o servidor decide de
 * qualquer forma). Mesmas chaves de consulta da tela Atividades: reaproveita o que já foi lido.
 * @param {string} tela o id da tela (`pec-processos`, `pec-estacoes`, `pec-culturas`)
 * @param {string} [modulo]
 * @returns {{ criar: boolean, editar: boolean, excluir: boolean }}
 */
export function useAcoesDaTela(tela, modulo = "manejo") {
  const { data: usuario = null } = useQuery({ queryKey: ["mapa-geral-user"], queryFn: () => getCurrentUser(), staleTime: 5 * 60 * 1000 });
  const admin = usuario?.administrador_fazenda === true;
  const login = usuario?.login || usuario?.email || null;
  const { data: permissao = null } = useQuery({
    queryKey: ["permissao-efetiva", login, admin],
    queryFn: () => carregarPermissaoEfetiva(usuario),
    enabled: Boolean(login),
    staleTime: 30 * 1000,
  });
  return acoesDaTela(permissao, tela, modulo, admin);
}

/**
 * A regra pura (testável): as ações de gravar da tela pela permissão efetiva.
 * @param {any} permissao @param {string} tela @param {string} modulo @param {boolean} [admin]
 * @returns {{ criar: boolean, editar: boolean, excluir: boolean }}
 */
export const acoesDaTela = (permissao, tela, modulo, admin = false) => {
  const pode = (/** @type {string} */ acao) => admin || canPerformAction(permissao, tela, modulo, acao);
  return { criar: pode("novo") || pode("salvar"), editar: pode("editar") || pode("salvar"), excluir: pode("excluir") };
};
