import React from "react";
import CascaDetalhe from "@/components/mapa/detalhes-lote/CascaDetalhe";
import { RodapeBotoes } from "@/components/mapa/detalhes-lote/blocos";
import TelaLancamentosDaMaquina from "./TelaLancamentosDaMaquina";
import { nomesDaMaquina } from "./regrasDoServico";
import { t } from "@/lib/i18n";

/**
 * A tela da máquina do serviço (artefato: Hve): o título é a máquina ("TR-01 · TRATOR 01"), o corpo é
 * `TelaLancamentosDaMaquina` e o rodapé é "Lançar o dia" (com permissão de lançar).
 *
 * Props (as mesmas do artefato): `item`, `sub`, `podeLancar`, `onVoltar()`, `onAcao(acao)` e, repassadas ao corpo,
 * `dias`, `op`, `cadastro`, `saldoTanque`, `onTirar()` e `onAbrirDia(registro)` (ver `TelaLancamentosDaMaquina`).
 *
 * @param {{ item: any, sub: string, podeLancar: boolean, onVoltar: () => void, onAcao: (acao: string) => void, dias: any[],
 *   op: import("./regrasDoServico").OpcoesDoServico, cadastro: any, saldoTanque?: number, podeManutencao?: boolean, podeHistorico?: boolean,
 *   onTirar: () => void, onAbrirDia: (registro: any) => void }} props
 */
export default function TelaMaquinaDoServico({ item, sub, podeLancar, onVoltar, onAcao, ...resto }) {
  const { maq } = nomesDaMaquina(item, resto.op);
  return (
    <CascaDetalhe
      titulo={maq}
      sub={sub}
      onVoltar={onVoltar}
      chaveTela={`maquina-${item.id}`}
      anim="empurrar"
      rodape={podeLancar ? <RodapeBotoes itens={[{ chave: "dia", rotulo: t("common.lancarODia", "Lançar o dia"), tom: "verde", onClick: () => onAcao("dia") }]} /> : null}
      data-testid="atividade-tela-maquina"
    >
      <TelaLancamentosDaMaquina item={item} podeLancar={podeLancar} onAcao={onAcao} {...resto} />
    </CascaDetalhe>
  );
}
