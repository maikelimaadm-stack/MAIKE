/** Quem está usando o que foi criado no MAK Studio, em que fazenda e em que dia e fuso (os da fazenda, não os do aparelho). */
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useDiaCivil } from '@/hooks/useDiaCivil';
import { useEmpresaSelecionadaId } from '@/hooks/useEmpresaSelecionadaId';
import { listEmpresas } from '@/services/empresaService';
import { useAuth } from '@/lib/AuthContext';
import { usarFusoDoStudio } from '@/domain/makStudio/horaDaFazenda';
import { t } from '@/lib/i18n';

/** @param {'teste'|'real'} [ambiente] @returns {import('@/services/usoDoStudioService').Quem} */
export function useQuemUsa(ambiente = 'real') {
  const empresaId = useEmpresaSelecionadaId();
  const { user } = useAuth();
  const { data: empresas } = useQuery({ queryKey: ['empresas'], queryFn: () => listEmpresas(), enabled: Boolean(empresaId), staleTime: 5 * 60 * 1000 });
  const fuso = (Array.isArray(empresas) ? empresas : []).find((e) => String(e?.id) === String(empresaId))?.fuso_horario || null;
  const hoje = useDiaCivil(fuso);
  usarFusoDoStudio(fuso);
  const id = String(user?.id ?? '');
  const rotulo = String(user?.nome || t('studio.voce', 'Você'));
  return useMemo(() => ({ empresa_id: String(empresaId ?? ''), ambiente, hoje, fuso, usuario: { id, rotulo } }), [empresaId, ambiente, hoje, fuso, id, rotulo]);
}
