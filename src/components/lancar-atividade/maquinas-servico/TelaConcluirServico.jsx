import React, { useState } from "react";
import CascaDetalhe from "@/components/mapa/detalhes-lote/CascaDetalhe";
import { CardData, CardObservacoes, Cartao, Nota } from "@/components/lotes/LancLotePadrao";
import CampoEscolha from "@/components/lancar-atividade/CampoEscolha";
import { numeroBr } from "@/components/lancar-atividade/regrasDaTela";
import { Dado } from "@/components/lancar-atividade/TelasDosItens";
import { ResumoDoServico, rodapeDeGravar } from "./pecas";
import { t, tn } from "@/lib/i18n";

/**
 * "Concluir serviço" (artefato: Uve): o feito e o andamento, o aviso quando ainda falta área (pode concluir assim
 * mesmo), a data, quem concluiu (começa em você) e as observações. Ao concluir, as máquinas saem do serviço e o
 * descanso do pasto (se o tipo tiver) começa a contar nesta data.
 *
 * Props (as mesmas do artefato):
 * - `servico`: `{ total, alvo, pct }` (feito, tamanho do pasto e % feito).
 * - `op`: as opções do serviço (pessoas). `usuario`: quem está usando (`{ id, nome }`), escolhido de início.
 * - `sub`, `hoje`, `enviando`, `erro`, `onVoltar()` e `onGravar({ data, por_id, por_nome, observacao })`.
 *
 * @param {{ servico: { total: number, alvo: number, pct: number }, op: import("./regrasDoServico").OpcoesDoServico, usuario: any, sub: string,
 *   hoje: string, enviando: boolean, erro: string|null, onGravar: (dados: { data: string, por_id: string, por_nome: string, observacao: string }) => void,
 *   onVoltar: () => void }} props
 */
export default function TelaConcluirServico({ servico, op, usuario, sub, hoje, enviando, erro, onGravar, onVoltar }) {
  // Quem conclui é sempre o usuário logado (o servidor grava `por_id` = a sessão e recusa outro): a lista só tem ele.
  const voce = usuario?.id ? `usuario:${usuario.id}` : "";
  const quem = voce ? [{ id: voce, rotulo: String(usuario?.nome || "").toUpperCase(), detalhe: t("machinery.voce", "Você") }] : [];
  const [form, setForm] = useState({ data: hoje || "", por_id: voce, por_nome: String(usuario?.nome || "").toUpperCase(), observacao: "" });
  const [semResponsavel, setSemResponsavel] = useState(false);
  const mudar = (/** @type {Partial<typeof form>} */ m) => setForm((f) => ({ ...f, ...m }));
  const falta = Math.max(0, Math.round((servico.alvo - servico.total) * 100) / 100);

  const gravar = () => {
    setSemResponsavel(!form.por_id);
    if (form.por_id) onGravar(form);
  };

  return (
    <CascaDetalhe titulo={t("machinery.concluirServico", "Concluir serviço")} sub={sub} onVoltar={onVoltar} chaveTela="concluir" anim="empurrar" rodape={rodapeDeGravar({ rotulo: t("common.concluir", "Concluir"), enviando, onClick: gravar })} data-testid="atividade-tela-concluir">
      <div className="mk-atp mk-atp--form">
        <ResumoDoServico>
          <Dado rotulo={t("machinery.feito", "Feito")}>
            {tn("machinery.deHa", "{{total}} de {{alvo}} ha", { total: numeroBr(servico.total), alvo: numeroBr(servico.alvo) })}
          </Dado>
          <Dado rotulo={t("machinery.andamento", "Andamento")}>{servico.pct}%</Dado>
        </ResumoDoServico>
        {falta > 0 && servico.pct < 98 ? <Nota alerta>{tn("machinery.aindaFaltamHaPodeConcluirAssimMesmo", "Ainda faltam {{falta}} ha. Pode concluir assim mesmo (ex.: não vai fazer o pasto todo).", { falta: numeroBr(falta) })}</Nota> : null}
        <CardData rotulo={t("machinery.data", "Data")} value={form.data} max={hoje || undefined} onChange={(v) => mudar({ data: v })} />
        <Cartao titulo={t("machinery.quemConcluiu", "Quem concluiu")}>
          <CampoEscolha
            rotulo={t("machinery.responsavel", "Responsável")}
            obrigatorio
            valor={form.por_id}
            opcoes={quem}
            onEscolher={(v) => mudar({ por_id: v, por_nome: quem.find((p) => p.id === v)?.rotulo || "" })}
            vazio={t("common.escolher", "Escolher")}
            erro={semResponsavel}
            testId="concluir-por"
          />
        </Cartao>
        <CardObservacoes value={form.observacao} onChange={(v) => mudar({ observacao: v })} />
        <Nota>{t("machinery.aoConcluirAsMaquinasSaemDoServico", "Ao concluir, as máquinas saem do serviço e o descanso do pasto (se o tipo tiver) começa a contar nesta data.")}</Nota>
        {erro ? <Nota alerta>{erro}</Nota> : null}
      </div>
    </CascaDetalhe>
  );
}
