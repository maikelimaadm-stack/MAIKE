import React from "react";
import AcoesDoLote from "@/components/mapa/AcoesDoLote";
import { textoDeLinha } from "@/components/cadastro/base1/B1Linhas";
import { ICONE_DA_ACAO, ICONE_DO_CONTROLE } from "@/lib/icones/iconesDoSistema";
import { diaBr, numeroBr } from "@/components/lancar-atividade/regrasDaTela";
import { Dado } from "@/components/lancar-atividade/TelasDosItens";
import { ResumoDoServico, TextoVazio } from "./pecas";
import {
  andouNoDeslocamento,
  areaFeita,
  deslocamentoAberto,
  minutosEntre,
  nomesDaMaquina,
  numeroDe,
  resumoDoRegistro,
  saidaDoDeslocamento,
  tempoBr,
  textosDoMedidorDaMaquina,
  tipoDoRegistro,
  usoDoDia,
} from "./regrasDoServico";

// R17: os ícones vêm da biblioteca única.
const Seta = ICONE_DO_CONTROLE.seguinte.web;

/**
 * O corpo da tela da máquina do serviço (artefato: Gve): a situação (em deslocamento), o resumo (implemento,
 * responsável, área feita por ela, horas/km com o deslocamento e as paradas), os quadros dos lançamentos (Lançar o
 * dia, Deslocamento ou Fechar deslocamento, Trocar implemento; Abastecimento, Manutenção, Insumos) e o "Diário" (os
 * últimos 10 registros; cada um abre o detalhe). Embaixo, "Tirar esta máquina do serviço".
 *
 * Props (as mesmas do artefato):
 * - `item`: a máquina do serviço. `dias`: o diário DELA (mais novo primeiro).
 * - `op`: as opções do serviço. `cadastro`: a máquina do cadastro (o tipo do medidor), ou `null`.
 * - `podeLancar`: mostra os quadros e o "Tirar". `saldoTanque`: os litros de calda no tanque do implemento.
 * - `podeManutencao` (D-PROD-644): o quadro "Manutenção" (as manutenções do bem, com peças e o plano de preventiva).
 * - `podeHistorico` (D-PROD-643): o quadro "Histórico" (tudo o que a máquina fez, inclusive em outros serviços).
 * - `onAcao(acao)`: "dia", "deslocamento", "fechar-deslocamento", "trocar-implemento", "abastecimento", "manutencao", "calda"
 *   ou "historico".
 * - `onTirar()`; `onAbrirDia(registro)`.
 *
 * @param {{ item: any, dias: any[], op: import("./regrasDoServico").OpcoesDoServico, cadastro: any, podeLancar: boolean, podeManutencao?: boolean, podeHistorico?: boolean, saldoTanque?: number,
 *   onAcao: (acao: string) => void, onTirar: () => void, onAbrirDia: (registro: any) => void }} props
 */
export default function TelaLancamentosDaMaquina({ item, dias, op, cadastro, podeLancar, podeManutencao = podeLancar, podeHistorico = false, saldoTanque = 0, onAcao, onTirar, onAbrirDia }) {
  const { imp } = nomesDaMaquina(item, op);
  const medidor = textosDoMedidorDaMaquina(cadastro);
  const doDia = dias.filter((d) => tipoDoRegistro(d) === "dia");
  const uso = doDia.reduce((s, d) => s + (usoDoDia(d) || 0), 0);
  const minutosDeslocando = dias.filter((d) => tipoDoRegistro(d) === "deslocamento").reduce((s, d) => s + (minutosEntre(d.hora_inicio, d.hora_fim) || 0), 0);
  const paradas = doDia.filter((d) => d.parou).length;
  const area = doDia.reduce((s, d) => s + areaFeita(d), 0);
  const aberto = deslocamentoAberto(dias);
  const tanque = saldoTanque || 0;

  const lancamentos = podeLancar
    ? {
        titulo: "Lançamentos",
        manterOrdem: true,
        itens: [
          {
            nome: "Lançar o dia",
            Icone: ICONE_DA_ACAO.diaDaMaquina.web,
            frase: `Operador, ${medidor.cartao.toLowerCase()} e área`,
            onClick: () => onAcao("dia"),
            testId: "maquina-acao-dia",
          },
          aberto
            ? {
                nome: "Fechar deslocamento",
                Icone: ICONE_DA_ACAO.deslocamento.web,
                frase: aberto.hora_inicio ? `Saiu às ${aberto.hora_inicio}` : `Saiu com ${saidaDoDeslocamento(aberto, medidor)}`,
                fraseAlerta: true,
                onClick: () => onAcao("fechar-deslocamento"),
                testId: "maquina-acao-deslocamento",
              }
            : {
                nome: "Deslocamento",
                Icone: ICONE_DA_ACAO.deslocamento.web,
                frase: "Abrir a saída",
                onClick: () => onAcao("deslocamento"),
                testId: "maquina-acao-deslocamento",
              },
          {
            nome: "Trocar implemento",
            Icone: ICONE_DA_ACAO.trocarImplemento.web,
            frase: "Com o motivo",
            onClick: () => onAcao("trocar-implemento"),
            testId: "maquina-acao-implemento",
          },
        ],
      }
    : null;
  const daMaquina = [
    ...(podeLancar
      ? [{ nome: "Abastecimento", Icone: ICONE_DA_ACAO.abastecimento.web, frase: "Diesel e litros", onClick: () => onAcao("abastecimento"), testId: "maquina-acao-abastecimento" }]
      : []),
    // D-PROD-644: as manutenções do bem (peças do estoque, oficina, plano de preventiva).
    ...(podeManutencao
      ? [{ nome: "Manutenção", Icone: ICONE_DA_ACAO.manutencao.web, frase: "Conserto, peças e preventiva", onClick: () => onAcao("manutencao"), testId: "maquina-acao-manutencao" }]
      : []),
    ...(podeLancar
      ? [
          {
            nome: "Insumos",
            Icone: ICONE_DA_ACAO.insumos.web,
            frase: tanque ? `${numeroBr(Math.round(tanque))} L no tanque` : "Calda, semente, adubo",
            fraseAlerta: Boolean(tanque),
            onClick: () => onAcao("calda"),
            testId: "maquina-acao-calda",
          },
        ]
      : []),
    // D-PROD-643: tudo o que a máquina fez (inclusive nos serviços de onde saiu), com o custo por unidade do medidor.
    ...(podeHistorico
      ? [{ nome: "Histórico", Icone: ICONE_DA_ACAO.historico.web, frase: "Uso, consumo e custo", onClick: () => onAcao("historico"), testId: "maquina-acao-historico" }]
      : []),
  ];
  const grupos = [...(lancamentos ? [lancamentos] : []), ...(daMaquina.length ? [{ titulo: "Máquina", manterOrdem: true, itens: daMaquina }] : [])];

  return (
    <>
      <div className="mk-atp">
        {aberto ? (
          <div className="mk-atp__situacao">
            <span className="mk-atp__pilula">Em deslocamento</span>
            <span>{aberto.hora_inicio ? `desde ${aberto.hora_inicio}` : `saiu com ${saidaDoDeslocamento(aberto, medidor)}`}</span>
          </div>
        ) : null}
        <ResumoDoServico>
          <Dado rotulo="Implemento">{imp ? textoDeLinha(imp) : "Nenhum"}</Dado>
          <Dado rotulo="Responsável">{textoDeLinha(String(item.operador_nome || "—").toUpperCase())}</Dado>
          <Dado rotulo="Área feita por ela">{area ? `${numeroBr(area)} ha` : "—"}</Dado>
          <Dado rotulo={medidor.uso}>
            {uso ? `${numeroBr(uso)} ${medidor.unidade}` : "—"}
            {minutosDeslocando ? ` · ${tempoBr(minutosDeslocando)} desloc.` : ""}
            {paradas ? ` · ${paradas} parada${paradas > 1 ? "s" : ""}` : ""}
          </Dado>
        </ResumoDoServico>
      </div>
      {grupos.length ? <AcoesDoLote grupos={grupos} /> : null}
      <div className="mk-atp">
        <div className="mk-atp__titulo">Diário</div>
        {dias.length ? (
          <div className="mk-atp__lista" data-testid="maquina-diario">
            {dias.slice(0, 10).map((d) => {
              const { texto, valor } = linhaDoDiario(d, op, medidor);
              return (
                <button key={d.id} type="button" className="mk-atp__linha" onClick={() => onAbrirDia(d)} data-testid="maquina-dia">
                  <span className="mk-atp__linha-txt">
                    <strong>{diaBr(d.data)}</strong>
                    <small>{[d._aguardando ? "Aguardando envio" : "", texto].filter(Boolean).join(" · ") || "—"}</small>
                  </span>
                  <span className="mk-atp__linha-val">{valor}</span>
                  <Seta size={18} aria-hidden />
                </button>
              );
            })}
          </div>
        ) : (
          <TextoVazio>Nada lançado para esta máquina.</TextoVazio>
        )}
        {podeLancar ? (
          <button type="button" className="mk-atp__link" onClick={onTirar} data-testid="maquina-tirar">
            Tirar esta máquina do serviço
          </button>
        ) : null}
      </div>
    </>
  );
}

/**
 * A frase e o valor de um registro na lista do diário.
 * @param {any} registro @param {import("./regrasDoServico").OpcoesDoServico} op @param {{ unidade: string }} medidor
 * @returns {{ texto: string, valor: string }}
 */
export function linhaDoDiario(registro, op, medidor) {
  const tipo = tipoDoRegistro(registro);
  const resumo = resumoDoRegistro(registro, op);
  if (resumo) return { texto: resumo.extra, valor: resumo.valor };
  if (tipo === "deslocamento") {
    return registro.hora_fim
      ? { texto: `Deslocamento ${registro.hora_inicio} → ${registro.hora_fim}`, valor: andouNoDeslocamento(registro, medidor) || "—" }
      : deslocamentoAberto([registro])
        ? { texto: `Deslocamento aberto desde ${saidaDoDeslocamento(registro, medidor)}`, valor: "Aberto" }
        : { texto: `Deslocamento ${saidaDoDeslocamento(registro, medidor)} → ${numeroBr(numeroDe(registro.horimetro_final))} ${medidor.unidade}`, valor: andouNoDeslocamento(registro, medidor) || "—" };
  }
  if (tipo === "troca_implemento") {
    const novo = op.implementos.find((i) => i.id === String(registro.implemento_bem_id || ""))?.rotulo || "NENHUM";
    return { texto: `Trocou para ${novo}: ${String(registro.motivo_troca_implemento || "").toLowerCase()}`, valor: "Troca" };
  }
  const uso = usoDoDia(registro);
  const area = areaFeita(registro);
  return {
    texto: [
      String(registro.operador_nome || "").toUpperCase(),
      uso !== null ? `${numeroBr(uso)} ${medidor.unidade}` : "",
      registro.parou ? `parou: ${String(registro.motivo_parada || "sem motivo").toLowerCase()}` : "",
    ]
      .filter(Boolean)
      .join(" · "),
    valor: area ? `${numeroBr(area)} ha` : registro.parou ? "Parou" : "—",
  };
}
