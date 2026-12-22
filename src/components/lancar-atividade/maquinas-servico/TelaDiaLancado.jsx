import React from "react";
import CascaDetalhe from "@/components/mapa/detalhes-lote/CascaDetalhe";
import { diaBr, numeroBr } from "@/components/lancar-atividade/regrasDaTela";
import { BotaoDeTexto, Dado } from "@/components/lancar-atividade/TelasDosItens";
import { RodapeBotoes } from "@/components/mapa/detalhes-lote/blocos";
import { ResumoDoServico } from "./pecas";
import {
  TITULO_DO_REGISTRO,
  areaFeita,
  linhasDoRegistroDeInsumo,
  minutosEntre,
  numeroDe,
  resumoDoRegistro,
  tempoBr,
  textosDoMedidorDaMaquina,
  tipoDoRegistro,
  usoDoDia,
} from "./regrasDoServico";
import { t } from "@/lib/i18n";

/**
 * O detalhe de um registro do diário da máquina (artefato: Zve), só leitura: o dia (data, operador, área, medidor,
 * parada, observação), o deslocamento (saída, chegada, tempo), a troca de implemento (o novo e o motivo) ou o
 * registro de insumos, abastecimento e manutenção (as linhas de cada um). O título é o do tipo ("Dia da máquina",
 * "Deslocamento", "Calda"…).
 *
 * Props (as mesmas do artefato): `dia` (o registro), `op` (as opções do serviço), `cadastro` (a máquina do
 * cadastro, para o medidor), `produtos` (para o nome do produto), `sub` e `onVoltar()`.
 *
 * D-PROD-644 — com `onCorrigir` (permissão de editar), o rodapé "Corrigir" abre a correção sem estorno; com `onExcluir`
 * (permissão de excluir), "Excluir o registro" fica embaixo (quem chama confirma).
 *
 * @param {{ dia: any, op: import("./regrasDoServico").OpcoesDoServico, cadastro: any, produtos: any[], sub: string, onVoltar: () => void,
 *   onCorrigir?: (() => void) | null, onExcluir?: (() => void) | null, excluindo?: boolean }} props
 */
export default function TelaDiaLancado({ dia, op, cadastro, produtos, sub, onVoltar, onCorrigir = null, onExcluir = null, excluindo = false }) {
  const tipo = tipoDoRegistro(dia);
  const medidor = textosDoMedidorDaMaquina(cadastro);
  const linhas = resumoDoRegistro(dia, op) ? linhasDoRegistroDeInsumo(dia, op, produtos) : linhasDoDia(dia, tipo, op, medidor);
  const titulo = TITULO_DO_REGISTRO[/** @type {keyof typeof TITULO_DO_REGISTRO} */ (tipo)] || t("machinery.diaDaMaquina", "Dia da máquina");
  return (
    <CascaDetalhe
      titulo={titulo}
      sub={sub}
      onVoltar={onVoltar}
      chaveTela={`dia-${dia.id}`}
      anim="empurrar"
      rodape={onCorrigir ? <RodapeBotoes itens={[{ chave: "corrigir", rotulo: t("machinery.corrigir2", "Corrigir"), tom: "verde", desabilitado: excluindo, onClick: onCorrigir }]} /> : null}
      data-testid="atividade-tela-dia"
    >
      <div className="mk-atp">
        <ResumoDoServico>
          {linhas.map(([rotulo, valor], i) => (
            <Dado key={`${rotulo}-${i}`} rotulo={rotulo}>
              {valor}
            </Dado>
          ))}
        </ResumoDoServico>
        {onExcluir ? (
          <BotaoDeTexto classeNoComputador="mk-atp__link" tom="erro" onClick={onExcluir} disabled={excluindo} testId="dia-excluir">
            {t("machinery.excluirORegistro", "Excluir o registro")}
          </BotaoDeTexto>
        ) : null}
      </div>
    </CascaDetalhe>
  );
}

/**
 * As linhas do dia, do deslocamento e da troca de implemento.
 * @param {any} dia @param {string} tipo @param {import("./regrasDoServico").OpcoesDoServico} op @param {{ cartao: string, unidade: string }} medidor
 * @returns {Array<[string, string]>}
 */
function linhasDoDia(dia, tipo, op, medidor) {
  const data = diaBr(dia.data);
  const operador = String(dia.operador_nome || "—").toUpperCase();
  if (tipo === "deslocamento") {
    return [
      [t("machinery.data", "Data"), data],
      [t("machinery.operador", "Operador"), operador],
      [t("machinery.saida", "Saída"), dia.hora_inicio || "—"],
      [t("machinery.chegada", "Chegada"), dia.hora_fim || (numeroDe(dia.horimetro_final) === null ? t("machinery.aindaEmDeslocamento", "Ainda em deslocamento") : "—")],
      [t("machinery.tempo", "Tempo"), dia.hora_fim && dia.hora_inicio ? tempoBr(minutosEntre(dia.hora_inicio, dia.hora_fim)) : "—"],
      // D-PROD-643: a leitura do medidor do cadastro na saída e na chegada.
      ...(numeroDe(dia.horimetro_inicial) !== null
        ? /** @type {Array<[string, string]>} */ ([
            [
              medidor.cartao,
              `${numeroBr(numeroDe(dia.horimetro_inicial))} → ${numeroDe(dia.horimetro_final) !== null ? numeroBr(numeroDe(dia.horimetro_final)) : "…"}${usoDoDia(dia) !== null ? ` (${numeroBr(usoDoDia(dia))} ${medidor.unidade})` : ""}`,
            ],
          ])
        : []),
    ];
  }
  if (tipo === "troca_implemento") {
    const novo = dia.implemento_bem_id ? op.implementos.find((i) => i.id === String(dia.implemento_bem_id))?.rotulo || "" : t("machinery.nenhum", "Nenhum");
    return [
      [t("machinery.data", "Data"), data],
      [t("machinery.operador", "Operador"), operador],
      [t("machinery.implementoNovo", "Implemento novo"), novo],
      [t("machinery.motivo", "Motivo"), String(dia.motivo_troca_implemento || "—")],
    ];
  }
  const uso = usoDoDia(dia);
  const final = numeroDe(dia.horimetro_final);
  const area = areaFeita(dia);
  return [
    [t("machinery.data", "Data"), data],
    [t("machinery.operador", "Operador"), operador],
    [t("activities.areaFeita", "Área feita"), area ? `${numeroBr(area)} ha` : "—"],
    [medidor.cartao, final !== null ? `${numeroBr(numeroDe(dia.horimetro_inicial))} → ${numeroBr(final)}${uso !== null ? ` (${numeroBr(uso)} ${medidor.unidade})` : ""}` : t("machinery.naoLancado", "Não lançado")],
    [t("common.paradaOuProblema", "Parada ou problema"), dia.parou ? String(dia.motivo_parada || t("common.sim", "Sim")) : t("common.nao", "Não")],
    ...(dia.observacao ? /** @type {Array<[string, string]>} */ ([[t("machinery.observacao", "Observação"), String(dia.observacao)]]) : []),
  ];
}
