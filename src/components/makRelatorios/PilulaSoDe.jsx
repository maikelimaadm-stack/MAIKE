import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { Campos } from "@/components/makAutomacoes/PecasDaAutomacao";
import { nomeNoCadastro } from "@/services/makRelatoriosService";
import { ICONE_DO_CONTROLE } from "@/lib/icones/iconesDoSistema";
import { t } from "@/lib/i18n";
import SoDeUm from "./SoDeUm";

const Seta = ICONE_DO_CONTROLE.setaAbaixo.web;

/** Os nomes do que se escolheu ver, para a pílula e para a folha impressa. @param {string} empresaId @param {Record<string, string>} recorte @returns {string} */
export const useNomesDoRecorte = (empresaId, recorte) => {
  const partes = Object.entries(recorte);
  const { data } = useQuery({
    queryKey: ["mak-relatorios", "nomes-do-recorte", empresaId, JSON.stringify(partes)], enabled: partes.length > 0, staleTime: 5 * 60_000, retry: false,
    queryFn: async () => (await Promise.all(partes.map(([campo, id]) => nomeNoCadastro(empresaId, campo, id)))).filter(Boolean).join(", "),
  });
  return partes.length ? data || t("reports.umSo", "Um só") : "";
};

/**
 * Ao ver, só de uma máquina, de um produto ou de um depósito (D-PROD-849). Soma ao que o relatório já separa, e não muda o que
 * está guardado. @param {{ aceitos: readonly string[], recorte: Record<string, string>, nomes: string, empresaId: string, onChange: (recorte: Record<string, string>) => void }} props
 */
export default function PilulaSoDe({ aceitos, recorte, nomes, empresaId, onChange }) {
  const [aberta, setAberta] = useState(false);
  const rotulo = t("reports.soDe", "Só de um");
  return (
    <>
      <span className="b1-fr-chip">
        <button type="button" className="b1-fr-chip__btn" aria-haspopup="dialog" aria-label={nomes ? `${rotulo}: ${nomes}` : rotulo} onClick={() => setAberta(true)} data-testid="relatorio-ver-so-de">
          <b>{nomes || rotulo}</b><Seta className="b1-fr-chip__seta" size={14} aria-hidden />
        </button>
      </span>
      {aberta ? (
        <B1Janela aberto onFechar={() => setAberta(false)} titulo={rotulo} testId="relatorio-janela-so-de" rodape={<button type="button" className="tb-btn tb-btn-green" onClick={() => setAberta(false)}>{t("automation.pronto", "Pronto")}</button>}>
          <Campos><SoDeUm sempre aceitos={aceitos} recorte={recorte} empresaId={empresaId} onChange={onChange} testId="ver" /></Campos>
        </B1Janela>
      ) : null}
    </>
  );
}
