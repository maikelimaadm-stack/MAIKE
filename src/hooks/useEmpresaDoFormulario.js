/**
 * D-PROD-646 — a empresa (fazenda) de um formulário de lançamento.
 *
 * O formulário grava na fazenda que estava ativa quando ele abriu. Se a fazenda for trocada com ele aberto (outro
 * menu, outra aba), o lançamento não muda de fazenda no meio do caminho: continua na de quando abriu. A troca pelo
 * menu também fecha o registro aberto (`Layout`), então na prática o formulário fecha antes.
 *
 * Enquanto não há empresa nenhuma (sessão ainda chegando), segue a ativa; a primeira que aparecer fica presa.
 */

import { useRef } from 'react';
import { useEmpresaAtiva } from '@/hooks/useEmpresaAtiva';

/** @returns {string|null} */
export function useEmpresaDoFormulario() {
  const ativa = useEmpresaAtiva();
  const presa = useRef(/** @type {string|null} */ (null));
  if (!presa.current && ativa) presa.current = ativa;
  return presa.current || ativa || null;
}
