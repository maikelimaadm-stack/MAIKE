import React, { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { Campos, Resumo } from "@/components/makAutomacoes/PecasDaAutomacao";
import { Botao, Nota } from "@/components/makStudio/PecasDoStudio";
import SoDeUm, { separaPor } from "./SoDeUm";
import { CHAVE_DOS_RELATORIOS, semInternet } from "./useMesaDoRelatorio";
import { periodoDoIndicador, relatorioDoIndicador, valorDoIndicador } from "@/domain/makRelatorios/indicador";
import { avisosDoIndicador } from "@/domain/makRelatorios/valores";
import { fraseDaRecusa, valorDoIndicadorDe } from "@/services/makRelatoriosService";
import { t } from "@/lib/i18n";

/**
 * Um indicador por extenso: o valor, de quando é e como se calcula; e, onde dá, só de uma máquina, de um produto ou de um depósito.
 * @param {{ indicador: any, empresaId: string, comparar: string|null, abrirRelatorio: (chave: string) => void, aoFechar: () => void }} props `indicador`: o da lista, com o período escolhido nela
 */
export default function JanelaDoIndicador({ indicador, empresaId, comparar, abrirRelatorio, aoFechar }) {
  const [recorte, setRecorte] = useState(/** @type {Record<string, string>} */ ({}));
  const separado = Object.keys(recorte).length > 0;
  const so = useQuery({
    queryKey: [CHAVE_DOS_RELATORIOS, "indicador", empresaId, indicador.id, JSON.stringify([indicador.escolhido, comparar, recorte])], enabled: separado, retry: false, staleTime: 60_000, placeholderData: keepPreviousData,
    queryFn: () => valorDoIndicadorDe(empresaId, indicador.id, indicador.escolhido, comparar, recorte),
  });
  const i = separado ? { ...indicador, ...so.data } : indicador;
  const espera = separado && (so.isPending || so.isPlaceholderData);
  const falhou = separado && so.error;
  const antes = valorDoIndicador(i, "antes");
  const relatorio = relatorioDoIndicador(indicador);
  const recortes = separaPor((indicador.recortes ?? []).map((/** @type {any} */ r) => r.campo));
  return (
    <B1Janela aberto onFechar={aoFechar} titulo={indicador.nome} testId="indicador-janela" rodape={relatorio ? <Botao rotulo={t("reports.abrirRelatorio", "Abrir o relatório")} onClick={() => abrirRelatorio(relatorio)} testId="indicador-relatorio" /> : undefined}>
      {recortes.length ? <Campos><SoDeUm sempre aceitos={recortes} recorte={recorte} empresaId={empresaId} onChange={setRecorte} testId="indicador" /></Campos> : null}
      {falhou ? <><Nota>{fraseDaRecusa(so.error, semInternet())}</Nota><Botao rotulo={t("common.tentarNovamente", "Tentar novamente")} onClick={() => void so.refetch()} /></> : (
        <Resumo linhas={[
          { rotulo: t("reports.valor", "Valor"), valor: espera ? t("reports.fazendoAsContas", "Fazendo as contas…") : valorDoIndicador(i, "valor") || t("reports.semValor", "Sem dados") },
          { rotulo: t("automation.periodo", "Período"), valor: periodoDoIndicador(i) },
          ...(i.meta && !espera ? [{ rotulo: t("reports.meta", "Meta"), valor: valorDoIndicador(i, "meta") }] : []),
          ...(antes && !espera ? [{ rotulo: t("reports.contaAntes", "Antes"), valor: [antes, valorDoIndicador(i, "variacao")].filter(Boolean).join(" · ") }] : []),
          ...(avisosDoIndicador(i).length && !espera ? [{ rotulo: t("reports.atencao", "Atenção"), valor: avisosDoIndicador(i).join(" ") }] : []),
          { rotulo: t("reports.comoSeCalcula", "Como se calcula"), valor: String(indicador.descricao ?? "") },
        ]} />
      )}
    </B1Janela>
  );
}
