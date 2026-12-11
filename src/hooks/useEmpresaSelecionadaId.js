/**
 * Identificador da empresa ativa para filtros e gravação.
 *
 * Hoje a lista de empresas ainda vem da Base44 (`Layout`), mas cadastros nativos
 * (Marcas, Setor, …) precisam de um `empresa_id` mesmo quando o provider legado
 * falha ou ainda não carregou. O tenant nativo (`cliente_id` do JWT) é o
 * fallback de produção enquanto Empresa não migra (D-PROD-36, BASE44-EXIT-PLAN).
 */

import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/AuthContext';

const chave = 'empresa_selecionada_id';
const chaveTenant = 'empresa_selecionada_cliente_id';
/** Disparado pelo Layout quando `empresa_selecionada_id` muda (mesma aba). */
export const EVENTO_EMPRESA_SELECIONADA = 'maike:empresa-selecionada';

/**
 * @param {string|null|undefined} clienteIdAtual
 * @returns {string|null}
 */
/** Leitura tenant-aware (exportada para Layout e helpers síncronos). */
export const lerEmpresaSelecionadaIdArmazenada = (clienteIdAtual) => {
  if (typeof window === 'undefined') return null;
  try {
    const id = window.localStorage.getItem(chave);
    if (!id) return null;
    const tenantSalvo = window.localStorage.getItem(chaveTenant);
    if (tenantSalvo && clienteIdAtual && tenantSalvo !== clienteIdAtual) {
      return null;
    }
    return id;
  } catch {
    return null;
  }
};

/** Remove seleção de empresa ao encerrar sessão (evita vazamento entre logins). */
export const limparEmpresaSelecionadaSessao = () => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(chave);
    window.localStorage.removeItem(chaveTenant);
  } catch {
    // ignore
  }
  window.dispatchEvent(new Event(EVENTO_EMPRESA_SELECIONADA));
};

/**
 * @param {string} empresaId
 * @param {string|null|undefined} clienteId
 */
export const persistirEmpresaSelecionada = (empresaId, clienteId) => {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(chave, empresaId);
    if (clienteId) {
      window.localStorage.setItem(chaveTenant, clienteId);
    } else {
      window.localStorage.removeItem(chaveTenant);
    }
  } catch {
    // ignore
  }
  window.dispatchEvent(new Event(EVENTO_EMPRESA_SELECIONADA));
};

/**
 * Qual empresa gravar como a selecionada agora, ou `null` para manter a guardada (D-PROD-539, completada aqui).
 *
 * - Lista ainda carregando: nada muda.
 * - Nenhuma guardada: a primeira da lista (a padrão, na ordem do módulo); sem lista (vazia ou leitura que falhou), o
 *   tenant do login (`clienteId`), que os cadastros nativos usam como empresa.
 * - Guardada que não está na lista: só com a lista LIDA DO SERVIDOR agora (`listaDoServidor`: leitura que deu certo,
 *   com internet e sem a cópia do aparelho). Aí vai para a primeira da lista; se o servidor diz que não há empresa,
 *   para o `clienteId`. Com a lista do aparelho, ou com a leitura que falhou (sem rede), a guardada fica: a cópia pode
 *   estar velha e trocar a empresa sem querer é pior do que esperar a próxima leitura.
 * Vale para a empresa excluída e para o `clienteId` gravado quando a lista veio vazia ou falhou.
 * @param {{ guardada: string|null|undefined, empresas: Array<{ id: string }>|null|undefined, listaDoServidor: boolean,
 *   carregando: boolean, clienteId?: string|null }} p
 * @returns {string|null}
 */
export const empresaParaGravar = ({ guardada, empresas, listaDoServidor, carregando, clienteId = null }) => {
  if (carregando) return null;
  const lista = (Array.isArray(empresas) ? empresas : []).filter((e) => e && e.id);
  if (!guardada) return lista.length ? String(lista[0].id) : clienteId || null;
  if (!listaDoServidor) return null;
  if (lista.some((e) => String(e.id) === String(guardada))) return null;
  const nova = lista.length ? String(lista[0].id) : clienteId || null;
  return nova && nova !== String(guardada) ? nova : null;
};

/**
 * @returns {string|null}
 */
export const useEmpresaSelecionadaId = () => {
  const { clienteId } = useAuth();
  const [armazenado, setArmazenado] = useState(() => lerEmpresaSelecionadaIdArmazenada(clienteId));

  useEffect(() => {
    setArmazenado(lerEmpresaSelecionadaIdArmazenada(clienteId));
  }, [clienteId]);

  useEffect(() => {
    const sync = () => setArmazenado(lerEmpresaSelecionadaIdArmazenada(clienteId));
    window.addEventListener('storage', sync);
    window.addEventListener(EVENTO_EMPRESA_SELECIONADA, sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener(EVENTO_EMPRESA_SELECIONADA, sync);
    };
  }, [clienteId]);

  return armazenado || clienteId || null;
};
