/**
 * D-PROD-744 — os módulos criados no MAK Studio que esta pessoa usa nesta fazenda. Só pergunta quando o servidor ligou o
 * Studio para a organização (`mak_studio` na sessão); sem internet, vale a lista guardada no aparelho.
 */
import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useEmpresaSelecionadaId } from '@/hooks/useEmpresaSelecionadaId';
import { getCachedUser } from '@/services/sessionService';
import { chaveDosModulos } from '@/domain/makStudio/chaves';

/**
 * O `user` do AuthContext não traz `mak_studio` depois de recarregar a página: quem traz é o usuário da sessão, que o Layout lê
 * do servidor e guarda no aparelho antes de abrir qualquer tela.
 * @param {{ ambiente?: 'real'|'teste', usuario?: any }} [opcoes]
 */
export function useModulosCriados({ ambiente = 'real', usuario = getCachedUser() } = {}) {
  const empresaId = useEmpresaSelecionadaId();
  const consulta = useQuery({
    queryKey: chaveDosModulos(empresaId, ambiente),
    // O motor do Studio só é baixado por quem o tem ligado: o Layout usa este hook e entra no pacote inicial.
    queryFn: async () => (await import('@/services/usoDoStudioService')).listarModulosCriados({ empresa_id: /** @type {string} */ (empresaId), ambiente }),
    enabled: usuario?.mak_studio === true && Boolean(empresaId),
    staleTime: 60 * 1000,
  });
  // Aberto sem internet nem cópia, a falha ficaria até recarregar a página: quando o sinal volta, pergunta de novo.
  const { isError, refetch } = consulta;
  useEffect(() => {
    if (!isError) return undefined;
    const tentar = () => void refetch();
    window.addEventListener('online', tentar);
    return () => window.removeEventListener('online', tentar);
  }, [isError, refetch]);
  return consulta;
}
