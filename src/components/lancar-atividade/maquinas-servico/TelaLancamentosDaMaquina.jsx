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
import { t } from "@/lib/i18n";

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
        titulo: t("machinery.lancamentos", "Lançamentos"),
        manterOrdem: true,
        itens: [
          {
            nome: t("common.lancarODia", "Lançar o dia"),
            Icone: ICONE_DA_ACAO.diaDaMaquina.web,
            frase: t("machinery.operadorEArea", "Operador, {{cartao}} e área", { cartao: medidor.cartao.toLowerCase() }),
            onClick: () => onAcao("dia"),
            testId: "maquina-acao-dia",
          },
          aberto
            ? {
                nome: t("machinery.fecharDeslocamento", "Fechar deslocamento"),
                Icone: ICONE_DA_ACAO.deslocamento.web,
                frase: aberto.hora_inicio ? t("machinery.saiuAs", "Saiu às {{hora_inicio}}", { hora_inicio: aberto.hora_inicio }) : t("machinery.saiuCom2", "Saiu com {{aberto}}", { aberto: saidaDoDeslocamento(aberto, medidor) }),
                fraseAlerta: true,
                onClick: () => onAcao("fechar-deslocamento"),
                testId: "maquina-acao-deslocamento",
              }
            : {
                nome: t("common.deslocamento", "Deslocamento"),
                Icone: ICONE_DA_ACAO.deslocamento.web,
                frase: t("machinery.abrirASaida", "Abrir a saída"),
                onClick: () => onAcao("deslocamento"),
                testId: "maquina-acao-deslocamento",
              },
          {
            nome: t("common.trocarImplemento", "Trocar implemento"),
            Icone: ICONE_DA_ACAO.trocarImplemento.web,
            frase: t("machinery.comOMotivo", "Com o motivo"),
            onClick: () => onAcao("trocar-implemento"),
            testId: "maquina-acao-implemento",
          },
        ],
      }
    : null;
  const daMaquina = [
    ...(podeLancar
      ? [{ nome: t("common.abastecimento", "Abastecimento"), Icone: ICONE_DA_ACAO.abastecimento.web, frase: t("machinery.dieselELitros", "Diesel e litros"), onClick: () => onAcao("abastecimento"), testId: "maquina-acao-abastecimento" }]
      : []),
    // D-PROD-644: as manutenções do bem (peças do estoque, oficina, plano de preventiva).
    ...(podeManutencao
      ? [{ nome: t("common.manutencao", "Manutenção"), Icone: ICONE_DA_ACAO.manutencao.web, frase: t("machinery.consertoPecasEPreventiva", "Conserto, peças e preventiva"), onClick: () => onAcao("manutencao"), testId: "maquina-acao-manutencao" }]
      : []),
    ...(podeLancar
      ? [
          {
            nome: t("common.insumos", "Insumos"),
            Icone: ICONE_DA_ACAO.insumos.web,
            frase: tanque ? t("machinery.lNoTanque", "{{tanque}} L no tanque", { tanque: numeroBr(Math.round(tanque)) }) : t("machinery.caldaSementeAdubo", "Calda, semente, adubo"),
            fraseAlerta: Boolean(tanque),
            onClick: () => onAcao("calda"),
            testId: "maquina-acao-calda",
          },
        ]
      : []),
    // D-PROD-643: tudo o que a máquina fez (inclusive nos serviços de onde saiu), com o custo por unidade do medidor.
    ...(podeHistorico
      ? [{ nome: t("common.historico", "Histórico"), Icone: ICONE_DA_ACAO.historico.web, frase: t("machinery.usoConsumoECusto", "Uso, consumo e custo"), onClick: () => onAcao("historico"), testId: "maquina-acao-historico" }]
      : []),
  ];
  const grupos = [...(lancamentos ? [lancamentos] : []), ...(daMaquina.length ? [{ titulo: t("machinery.maquina", "Máquina"), manterOrdem: true, itens: daMaquina }] : [])];

  return (
    <>
      <div className="mk-atp">
        {aberto ? (
          <div className="mk-atp__situacao">
            <span className="mk-atp__pilula">{t("machinery.emDeslocamento2", "Em deslocamento")}</span>
            <span>{aberto.hora_inicio ? t("machinery.desde", "desde {{hora_inicio}}", { hora_inicio: aberto.hora_inicio }) : t("machinery.saiuCom", "saiu com {{aberto}}", { aberto: saidaDoDeslocamento(aberto, medidor) })}</span>
          </div>
        ) : null}
        <ResumoDoServico>
          <Dado rotulo={t("machinery.implemento", "Implemento")}>{imp ? textoDeLinha(imp) : t("machinery.nenhum", "Nenhum")}</Dado>
          <Dado rotulo={t("machinery.responsavel", "Responsável")}>{textoDeLinha(String(item.operador_nome || "—").toUpperCase())}</Dado>
          <Dado rotulo={t("machinery.areaFeitaPorEla", "Área feita por ela")}>{area ? `${numeroBr(area)} ha` : "—"}</Dado>
          <Dado rotulo={medidor.uso}>
            {uso ? `${numeroBr(uso)} ${medidor.unidade}` : "—"}
            {minutosDeslocando ? t("machinery.desloc", " · {{minutosDeslocando}} desloc.", { minutosDeslocando: tempoBr(minutosDeslocando) }) : ""}
            {paradas ? (paradas > 1 ? t("machinery.paradas", " · {{paradas}} paradas", { paradas }) : t("machinery.parada", " · {{paradas}} parada", { paradas })) : ""}
          </Dado>
        </ResumoDoServico>
      </div>
      {grupos.length ? <AcoesDoLote grupos={grupos} /> : null}
      <div className="mk-atp">
        <div className="mk-atp__titulo">{t("machinery.diario", "Diário")}</div>
        {dias.length ? (
          <div className="mk-atp__lista" data-testid="maquina-diario">
            {dias.slice(0, 10).map((d) => {
              const { texto, valor } = linhaDoDiario(d, op, medidor);
              return (
                <button key={d.id} type="button" className="mk-atp__linha" onClick={() => onAbrirDia(d)} data-testid="maquina-dia">
                  <span className="mk-atp__linha-txt">
                    <strong>{diaBr(d.data)}</strong>
                    <small>{[d._aguardando ? t("machinery.aguardandoEnvio", "Aguardando envio") : "", texto].filter(Boolean).join(" · ") || "—"}</small>
                  </span>
                  <span className="mk-atp__linha-val">{valor}</span>
                  <Seta size={18} aria-hidden />
                </button>
              );
            })}
          </div>
        ) : (
          <TextoVazio>{t("machinery.nadaLancadoParaEstaMaquina", "Nada lançado para esta máquina.")}</TextoVazio>
        )}
        {podeLancar ? (
          <button type="button" className="mk-atp__link" onClick={onTirar} data-testid="maquina-tirar">
            {t("machinery.tirarEstaMaquinaDoServico", "Tirar esta máquina do serviço")}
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
      ? { texto: t("machinery.deslocamento2", "Deslocamento {{hora_inicio}} → {{hora_fim}}", { hora_inicio: registro.hora_inicio, hora_fim: registro.hora_fim }), valor: andouNoDeslocamento(registro, medidor) || "—" }
      : deslocamentoAberto([registro])
        ? { texto: t("machinery.deslocamentoAbertoDesde", "Deslocamento aberto desde {{registro}}", { registro: saidaDoDeslocamento(registro, medidor) }), valor: t("activities.aberto", "Aberto") }
        : { texto: t("machinery.deslocamento", "Deslocamento {{registro}} → {{horimetro_final}} {{unidade}}", { registro: saidaDoDeslocamento(registro, medidor), horimetro_final: numeroBr(numeroDe(registro.horimetro_final)), unidade: medidor.unidade }), valor: andouNoDeslocamento(registro, medidor) || "—" };
  }
  if (tipo === "troca_implemento") {
    const novo = op.implementos.find((i) => i.id === String(registro.implemento_bem_id || ""))?.rotulo || t("machinery.nenhum2", "NENHUM");
    return { texto: t("machinery.trocouPara", "Trocou para {{novo}}: {{motivo_troca_implemento}}", { novo, motivo_troca_implemento: String(registro.motivo_troca_implemento || "").toLowerCase() }), valor: t("machinery.troca", "Troca") };
  }
  const uso = usoDoDia(registro);
  const area = areaFeita(registro);
  return {
    texto: [
      String(registro.operador_nome || "").toUpperCase(),
      uso !== null ? `${numeroBr(uso)} ${medidor.unidade}` : "",
      registro.parou ? t("machinery.parouMotivo", "parou: {{motivo}}", { motivo: String(registro.motivo_parada || t("machinery.semMotivo", "sem motivo")).toLowerCase() }) : "",
    ]
      .filter(Boolean)
      .join(" · "),
    valor: area ? `${numeroBr(area)} ha` : registro.parou ? t("machinery.parou", "Parou") : "—",
  };
}
