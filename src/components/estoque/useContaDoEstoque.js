/**
 * D-PROD-724 — o estado da conta gerada pelo Estoque (`contaDoEstoque.js`): quem pode, o perfil financeiro da empresa e a
 * conta pronta para enviar. O perfil só é lido quando a pessoa liga "Gerar conta".
 */
import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { contaVazia, prepararConta } from '@/components/estoque/contaDoEstoque';
import { useAcoesTelaGestao } from '@/hooks/useGestaoSessao';
import { TELAS_GESTAO } from '@/lib/gestaoPermissions';
import { obterPerfilFinanceiro } from '@/services/operacaoFinanceiraService';

/**
 * @param {{ empresaId: string, hoje: string, tipo: string, movimento: any, permitido: boolean }} p `permitido`: este
 *   movimento aceita conta (entrada ou saída nova, fora do saldo de implantação); `movimento`: o formulário dele
 */
export const useContaDoEstoque = ({ empresaId, hoje, tipo, movimento, permitido }) => {
  const [conta, setConta] = useState(() => contaVazia(hoje));
  // A regra do servidor: só quem confirma lançamentos gera a conta.
  const mostrar = useAcoesTelaGestao(TELAS_GESTAO.LANCAMENTOS_FINANCEIROS).confirmar === true && permitido;
  const ativa = mostrar && conta.ligada;
  const consulta = useQuery({
    queryKey: ['lancamentos-financeiros-gestao', 'perfil', empresaId],
    queryFn: () => obterPerfilFinanceiro(empresaId),
    enabled: ativa,
    staleTime: 60 * 1000,
  });
  const perfil = consulta.data?.perfil ?? null;
  const contexto = perfil ? { locale: perfil.locale, moeda: perfil.moeda, casas: perfil.moeda_casas, hoje } : null;
  return {
    conta,
    mudar: setConta,
    recomecar: () => setConta(contaVazia(hoje)),
    mostrar,
    ativa,
    perfil,
    contexto,
    carregando: ativa && consulta.isLoading,
    preparada: ativa && contexto ? prepararConta(conta, tipo, movimento, contexto) : null,
  };
};
