import React from "react";
import { useQuery } from "@tanstack/react-query";
import { useEmpresaRealSelecionadaId } from "@/hooks/useGestaoSessao";
import { hojeNoFuso } from "@/lib/diaCivil";
import { agruparEtapasPendentes, pendentesDoPasto } from "@/domain/atividades/lancarAtividadeLogica";
import { emAndamentoDoPasto } from "@/domain/atividades/atividadesEmAndamento";
import { listarAvulsos, listarProcessosArea } from "@/services/tarefaCadastroService";
import AtividadesNoPasto from "@/components/lancar-atividade/AtividadesNoPasto";
import { RAIZ_ATIVIDADES, useLancarAtividadeDados } from "@/components/lancar-atividade/useLancarAtividadeDados";

/**
 * D-PROD-540 — a tela "Atividades" empilhada nos Detalhes da Área (pílula "Atividades"): os quadros do pasto, as
 * lançadas e o lançamento por cima. Os dados do lançamento só são lidos quando a tela abre.
 * @param {{ area: { id: string|number, nome?: string }, onSair: () => void }} props
 */
export default function AtividadesDaArea({ area, onSair }) {
  const empresaId = useEmpresaRealSelecionadaId();
  const fazenda = empresaId ? String(empresaId) : "";
  const dados = useLancarAtividadeDados(fazenda);
  return <AtividadesNoPasto area={area} dados={dados} fazenda={fazenda} onSair={onSair} />;
}

/**
 * O número da pílula: as etapas pendentes do pasto (a mesma consulta, em cache, da tela) e se alguma está atrasada.
 * Só lê com `ligado` (quem pode ver as atividades).
 * @param {string|number} areaId @param {boolean} ligado
 * @returns {{ pendentes: number, atrasada: boolean }}
 */
export function usePendentesDoPasto(areaId, ligado) {
  const empresaId = useEmpresaRealSelecionadaId();
  const fazenda = empresaId ? String(empresaId) : "";
  const { data: processos = [] } = useQuery({
    queryKey: [RAIZ_ATIVIDADES, "processos", fazenda],
    queryFn: () => listarProcessosArea(fazenda),
    enabled: Boolean(ligado && fazenda),
    retry: false,
  });
  const grupos = pendentesDoPasto(agruparEtapasPendentes(Array.isArray(processos) ? processos : [], hojeNoFuso(null) || ""), areaId);
  return { pendentes: grupos.atrasadas.length + grupos.hoje.length + grupos.proximas.length, atrasada: grupos.atrasadas.length > 0 };
}

/**
 * O que está EM ANDAMENTO no pasto (D-PROD-573), pelas mesmas consultas em cache da tela Atividades: as etapas
 * começadas do planejamento dele e os avulsos abertos nele. Só lê com `ligado` (quem pode ver as atividades).
 * @param {string|number} areaId @param {boolean} ligado
 * @returns {{ planejamento: any[], avulsos: any[], total: number }}
 */
export function useEmAndamentoDoPasto(areaId, ligado) {
  const empresaId = useEmpresaRealSelecionadaId();
  const fazenda = empresaId ? String(empresaId) : "";
  const pode = Boolean(ligado && fazenda && areaId);
  const { data: processos = [] } = useQuery({
    queryKey: [RAIZ_ATIVIDADES, "processos", fazenda],
    queryFn: () => listarProcessosArea(fazenda),
    enabled: pode,
    retry: false,
  });
  const { data: avulsos = [] } = useQuery({
    queryKey: [RAIZ_ATIVIDADES, "avulsos", fazenda],
    queryFn: () => listarAvulsos({ empresaId: fazenda }),
    enabled: pode,
    retry: false,
  });
  return React.useMemo(
    () => emAndamentoDoPasto(Array.isArray(processos) ? processos : [], Array.isArray(avulsos) ? avulsos : [], areaId),
    [processos, avulsos, areaId],
  );
}
