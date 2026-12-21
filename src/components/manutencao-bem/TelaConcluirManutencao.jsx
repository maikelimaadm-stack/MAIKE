import React, { useState } from "react";
import CascaDetalhe from "@/components/mapa/detalhes-lote/CascaDetalhe";
import { CardData, CardObservacoes, Cartao, Nota } from "@/components/lotes/LancLotePadrao";
import { CampoNumero } from "@/components/lancar-atividade/TelasDosItens";
import { rodapeDeGravar } from "@/components/lancar-atividade/maquinas-servico/pecas";
import { medidorDoBem, textoNoCampo } from "./regrasDaManutencao";

/**
 * D-PROD-644 — CONCLUIR a manutenção aberta: quando terminou (não antes da data da manutenção, nem depois de hoje), a
 * leitura do medidor na unidade do cadastro do bem, as horas paradas e a observação. O ✓ conclui.
 *
 * @param {{ registro: any, bem: { medidor_tipo?: string|null, medidor_unidade?: string|null }, hoje: string, sub?: string, enviando: boolean, erro: string|null,
 *   onGravar: (dados: { data_conclusao: string, leitura: string, horas_parada: string, observacao: string }) => void, onVoltar: () => void }} props
 */
export default function TelaConcluirManutencao({ registro, bem, hoje, sub = "", enviando, erro, onGravar, onVoltar }) {
  const [form, setForm] = useState({
    data_conclusao: hoje || "",
    leitura: textoNoCampo(registro?.leitura),
    horas_parada: textoNoCampo(registro?.horas_parada),
    observacao: String(registro?.observacao || ""),
  });
  const [faltas, setFaltas] = useState(/** @type {string[]} */ ([]));
  const mudar = (/** @type {Partial<typeof form>} */ m) => setForm((f) => ({ ...f, ...m }));
  const medidor = medidorDoBem(bem);

  const gravar = () => {
    const lista = [!form.data_conclusao ? "data" : "", form.data_conclusao && registro?.data && form.data_conclusao < registro.data ? "antes" : ""].filter(Boolean);
    setFaltas(lista);
    if (lista.length) return;
    onGravar(form);
  };

  return (
    <CascaDetalhe
      titulo="Concluir manutenção"
      sub={sub}
      onVoltar={onVoltar}
      chaveTela={`concluir-${registro?.id}`}
      anim="empurrar"
      rodape={rodapeDeGravar({ rotulo: "Concluir", enviando, onClick: gravar })}
      data-testid="tela-concluir-manutencao"
    >
      <div className="mk-atp mk-atp--form">
        <CardData rotulo="Terminou em" value={form.data_conclusao} min={registro?.data || undefined} max={hoje || undefined} onChange={(v) => mudar({ data_conclusao: v })} />
        {faltas.includes("data") ? <Nota alerta>Informe quando terminou.</Nota> : null}
        {faltas.includes("antes") ? <Nota alerta>O fim não pode ser antes da data da manutenção.</Nota> : null}
        <Cartao titulo="Na conclusão">
          {medidor ? (
            <CampoNumero rotulo={`Leitura do ${medidor.cartao.toLowerCase()} (${medidor.unidade})`} placeholder="Opcional" valor={form.leitura} onMudar={(v) => mudar({ leitura: v })} testId="concluir-leitura" />
          ) : null}
          <CampoNumero rotulo="Horas parada" placeholder="Opcional" valor={form.horas_parada} onMudar={(v) => mudar({ horas_parada: v })} testId="concluir-horas" />
        </Cartao>
        <CardObservacoes value={form.observacao} onChange={(v) => mudar({ observacao: v })} />
        {erro ? <Nota alerta>{erro}</Nota> : null}
      </div>
    </CascaDetalhe>
  );
}
