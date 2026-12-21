/**
 * D-PROD-647 — a empresa (fazenda) ativa para peças que rodam também fora da sessão React (formulários e
 * históricos do mapa). Mesma leitura de antes (a chave guardada, ou `null`), agora pela porta única que confere a
 * organização da sessão, e acompanhando a troca (mesma aba e outra aba). Não usa `useAuth`: a organização vem da
 * sessão guardada no aparelho (`getOfflineTenant`, gravada no login).
 */

import { useEffect, useState } from 'react';
import { EVENTO_EMPRESA_SELECIONADA, lerEmpresaSelecionadaIdArmazenada } from '@/lib/empresa/empresaSelecionada';
import { getOfflineTenant } from '@/lib/offline/offlineTenant';

const ler = () => lerEmpresaSelecionadaIdArmazenada(getOfflineTenant());

/** @returns {string|null} */
export function useEmpresaAtiva() {
  const [empresaId, setEmpresaId] = useState(ler);
  useEffect(() => {
    const sync = () => setEmpresaId(ler());
    window.addEventListener('storage', sync);
    window.addEventListener(EVENTO_EMPRESA_SELECIONADA, sync);
    return () => {
      window.removeEventListener('storage', sync);
      window.removeEventListener(EVENTO_EMPRESA_SELECIONADA, sync);
    };
  }, []);
  return empresaId;
}
