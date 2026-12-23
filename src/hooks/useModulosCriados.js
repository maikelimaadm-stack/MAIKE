/**
 * D-PROD-744 — o que foi criado no MAK Studio e esta pessoa usa nesta fazenda. Só pergunta quando o servidor ligou o Studio
 * para a organização (`mak_studio` na sessão); sem internet, vale a lista guardada no aparelho.
 */
import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useEmpresaSelecionadaId } from '@/hooks/useEmpresaSelecionadaId';
import { getCachedUser } from '@/services/sessionService';
import { ondeRoda } from '@/lib/nativo/ondeRoda';
import { noMenu } from '@/domain/makStudio/aplicativoNoMenu';
import { chaveDosModulos } from '@/domain/makStudio/chaves';

/** O aplicativo junta módulos que já estão na lista. @param {any[]} todos */
const soModulos = (todos) => todos.filter((d) => d.tipo === 'modulo');

/**
 * O `user` do AuthContext não traz `mak_studio` depois de recarregar a página: quem traz é o usuário da sessão, que o Layout lê
 * do servidor e guarda no aparelho antes de abrir qualquer tela.
 * @template T @param {{ ambiente?: 'real'|'teste', usuario?: any, escolher: (todos: any[]) => T }} opcoes `escolher`: sempre a mesma função
 */
export function useDoStudio({ ambiente = 'real', usuario = getCachedUser(), escolher }) {
  const empresaId = useEmpresaSelecionadaId();
  const ligado = usuario?.mak_studio === true && Boolean(empresaId);
  const consulta = useQuery({
    queryKey: chaveDosModulos(empresaId, ambiente),
    // O motor do Studio só é baixado por quem o tem ligado: o Layout usa este hook e entra no pacote inicial.
    queryFn: async () => (await import('@/services/usoDoStudioService')).listarDisponiveis({ empresa_id: /** @type {string} */ (empresaId), ambiente }),
    select: escolher,
    enabled: ligado,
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
  return { consulta, ligado };
}

/** O que o menu mostra: os módulos e os aplicativos com tela de início (D-PROD-812). @param {any[]} todos */
const doMenu = (todos) => noMenu(todos, ondeRoda());
/** @param {{ usuario?: any }} [opcoes] */
export const useCriadosNoMenu = (opcoes = {}) => useDoStudio({ ...opcoes, escolher: doMenu }).consulta;

/** Os módulos que a pessoa usa. @param {{ ambiente?: 'real'|'teste', usuario?: any }} [opcoes] */
export const useModulosCriados = (opcoes = {}) => useDoStudio({ ...opcoes, escolher: soModulos }).consulta;
