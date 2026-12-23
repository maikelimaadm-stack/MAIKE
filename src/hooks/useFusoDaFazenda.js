/** O fuso da fazenda, para a hora que é dela (a da automação, a da versão) não sair no relógio de quem está noutro estado. */
import { useCallback } from 'react';
import { useQuery } from '@tanstack/react-query';
import { listEmpresas } from '@/services/empresaService';
import { dataHoraNaTela } from '@/lib/regional/formato';

/** Dia e hora curtos no fuso da fazenda; sem ele ainda, o do aparelho. @param {string|null|undefined} empresaId @returns {(v: string|Date|null|undefined) => string} */
export function useHoraDaFazenda(empresaId) {
  const { data } = useQuery({ queryKey: ['empresas'], queryFn: () => listEmpresas(), enabled: Boolean(empresaId), staleTime: 5 * 60 * 1000 });
  const fuso = (Array.isArray(data) ? data : []).find((e) => String(e?.id) === String(empresaId))?.fuso_horario || undefined;
  return useCallback((v) => (v ? dataHoraNaTela(new Date(v), { dateStyle: 'short', timeStyle: 'short', timeZone: fuso }) : ''), [fuso]);
}
