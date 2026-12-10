import React, { useState } from "react";
import { CalendarCheck, ClipboardList } from "lucide-react";
import AcoesDoLote from "../AcoesDoLote";
import FluxoLancarAtividade from "@/components/lancar-atividade/FluxoLancarAtividade";
import { useLancarAtividadeDados } from "@/components/lancar-atividade/useLancarAtividadeDados";
import { pendentesDoPasto } from "@/domain/atividades/lancarAtividadeLogica";
import { useEmpresaRealSelecionadaId } from "@/hooks/useGestaoSessao";

/**
 * D-PROD-510 — o corpo da tela "Atividades" dos Detalhes da Área (aberta pela pílula "Lançar atividade", como os
 * Manejos do pasto): a grade de quadros com o grupo "Atividades". "Lançar atividade" abre o lançamento sem
 * planejamento com este pasto já escolhido (pede só o tipo). "Do planejamento" aparece só se o pasto tem etapas
 * pendentes e lista só as dele. Só monta com a permissão (quem chama decide); os quadros abrem o MESMO fluxo da
 * tela Atividades, por cima desta tela.
 *
 * @param {{ area: { id: string|number, nome?: string } }} props
 */
export default function AtividadesDaArea({ area }) {
  const empresaId = useEmpresaRealSelecionadaId();
  const fazenda = empresaId ? String(empresaId) : "";
  const dados = useLancarAtividadeDados(fazenda);
  /** @type {[null | "avulsa" | "planejamento", (v: null | "avulsa" | "planejamento") => void]} */
  const [fluxo, setFluxo] = useState(null);

  const pendentes = pendentesDoPasto(dados.grupos, area.id);
  const temPendentes = pendentes.atrasadas.length + pendentes.hoje.length + pendentes.proximas.length > 0;

  const itens = [
    { nome: "Lançar atividade", frase: "Serviço feito neste pasto", Icone: ClipboardList, onClick: () => setFluxo("avulsa") },
    ...(temPendentes ? [{ nome: "Do planejamento", frase: "Etapa que estava prevista", Icone: CalendarCheck, onClick: () => setFluxo("planejamento") }] : []),
  ];

  return (
    <>
      <AcoesDoLote grupos={[{ titulo: "Atividades", itens }]} />
      {fluxo ? (
        <FluxoLancarAtividade
          areaId={String(area.id)}
          areaNome={area.nome || ""}
          planejamentoDoPasto={fluxo === "planejamento"}
          onFechar={() => setFluxo(null)}
        />
      ) : null}
    </>
  );
}
