import React, { useMemo } from "react";
import { useLancarAtividadeDados } from "@/components/lancar-atividade/useLancarAtividadeDados";
import { lancamentoDeEdicao, lancamentoDoPlanejamento } from "@/components/lancar-atividade/montarLancamento";
import TelaLancarAtividade from "@/components/lancar-atividade/TelaLancarAtividade";

/**
 * D-PROD-565 — "Lançar etapa" na tela Planejamento: o mesmo "Lançar atividade" do mapa e da tela Atividades
 * (D-PROD-540), em tela cheia no celular e diálogo no computador, com a etapa do planejamento travada no cartão do
 * serviço. Lançar e editar um lançamento da etapa vão pelos mesmos serviços de antes (`lancarApontamento`,
 * `editarApontamento`); o processo que o servidor devolve troca o aberto na tela (`onGravado`).
 *
 * @param {{ fazenda: string, processo: any, etapa: any, apontamento?: any, onFechar: () => void, onGravado?: (processo: any) => void }} props
 *   `apontamento` presente = editar o lançamento.
 */
export default function LancarEtapaNaTela({ fazenda, processo, etapa, apontamento = null, onFechar, onGravado }) {
  const dados = useLancarAtividadeDados(fazenda);
  const lancamento = useMemo(() => {
    if (!processo || !etapa) return null;
    const chave = `planejamento-${processo.id}-${etapa.id}${apontamento?.id ? `-${apontamento.id}` : ""}`;
    if (apontamento?.id) {
      return lancamentoDeEdicao({ origem: "planejamento", chave, processo, etapa, apontamento, id: apontamento.id }, dados.tipos ?? [], dados.hoje);
    }
    return lancamentoDoPlanejamento({ chave, processo, etapa }, dados.hoje);
  }, [processo, etapa, apontamento, dados.tipos, dados.hoje]);
  return <TelaLancarAtividade lancamento={lancamento} dados={dados} fazenda={fazenda} onFechar={onFechar} onGravado={onGravado} />;
}
