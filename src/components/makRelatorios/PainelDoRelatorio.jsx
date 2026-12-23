import React, { useEffect, useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Resumo } from "@/components/makAutomacoes/PecasDaAutomacao";
import { Cartao, Nota } from "@/components/makStudio/PecasDoStudio";
import GraficoDoRelatorio from "./GraficoDoRelatorio";
import { NotasDoRelatorio } from "./PecasDoRelatorio";
import { TabelaDaPrevia } from "./TabelaDoRelatorio";
import { CHAVE_DOS_RELATORIOS, semInternet } from "./useMesaDoRelatorio";
import { comValoresEscritos } from "@/domain/makAutomacoes/editor";
import { gruposVistos } from "@/domain/makRelatorios/editor";
import { fraseDaRecusa, gerarRelatorio } from "@/services/makRelatoriosService";
import { ICONE_DO_STATUS } from "@/lib/icones/iconesDoSistema";
import { t } from "@/lib/i18n";
import { resumirRelatorio } from "../../../compartilhado/plataforma/relatorios/index.js";

const Atencao = ICONE_DO_STATUS.erro.web;
const LINHAS_DA_PREVIA = 5;
/** Quem está montando ainda vai tocar de novo: a prévia espera a pausa. */
const ESPERA_MS = 700;

/** O relatório em palavras, sem o nome nem a unidade que entrou sozinha. @param {{ mesa: import("./useMesaDoRelatorio").MesaDoRelatorio }} props */
export const EmPalavras = ({ mesa: { doc, existe, campos } }) => <Resumo linhas={resumirRelatorio({ ...doc, grupos: gruposVistos(doc, existe), se: comValoresEscritos(doc.se, campos) }, existe).slice(1)} />;

/** Em palavras, o que falta e as primeiras linhas com os dados de agora. @param {{ mesa: import("./useMesaDoRelatorio").MesaDoRelatorio, empresaId: string }} props */
export default function PainelDoRelatorio({ mesa, empresaId }) {
  const { doc, problemas } = mesa;
  const falta = problemas.length > 0;
  const [parado, setParado] = useState(falta ? null : doc);
  useEffect(() => {
    if (falta) return undefined;
    const espera = setTimeout(() => setParado(doc), ESPERA_MS);
    return () => clearTimeout(espera);
  }, [doc, falta]);
  const previa = useQuery({
    queryKey: [CHAVE_DOS_RELATORIOS, "previa", empresaId, parado ? JSON.stringify({ ...parado, nome: "-", descricao: "" }) : null], enabled: Boolean(parado), placeholderData: keepPreviousData, retry: false, staleTime: 60_000, refetchOnWindowFocus: false,
    queryFn: () => gerarRelatorio(empresaId, { documento: parado }, { por_pagina: LINHAS_DA_PREVIA }),
  });
  return (
    <aside className="mk-aut__painel">
      <Cartao titulo={t("automation.emPalavras", "Em palavras")} testId="relatorio-em-palavras">
        <EmPalavras mesa={mesa} />
        {falta ? <ul className="mk-aut__falta" data-testid="relatorio-problemas">{[...new Set(problemas.map((p) => p.mensagem))].slice(0, 5).map((m) => <li key={m}><Atencao className="h-4 w-4" aria-hidden /> {m}</li>)}</ul> : null}
      </Cartao>
      <Cartao titulo={t("reports.previa", "Prévia")} acao={<small className="mk-studio__nota">{previa.isPlaceholderData || (falta && previa.data) ? t("reports.antesDaMudanca", "De antes da última mudança") : t("reports.comOsDadosDeAgora", "Com os dados de agora")}</small>} testId="relatorio-previa">
        {previa.error ? <Nota>{fraseDaRecusa(previa.error, semInternet())}</Nota>
          : !previa.data ? <Nota>{falta ? t("reports.previaQuandoPronto", "Aparece quando não faltar nada.") : t("reports.fazendoAsContas", "Fazendo as contas…")}</Nota>
            : previa.data.linhas.length ? <>{previa.data.grafico ? <GraficoDoRelatorio grafico={previa.data.grafico} colunas={previa.data.colunas} /> : null}<TabelaDaPrevia resultado={previa.data} /><NotasDoRelatorio resultado={previa.data} /></> : <Nota>{t("reports.nadaNoPeriodo", "Nada encontrado com este período e estas condições")}</Nota>}
      </Cartao>
    </aside>
  );
}
