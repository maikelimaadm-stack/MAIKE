import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { B1Switch } from "@/components/cadastro/base1/Base1Ui";
import { Resumo } from "./PecasDaAutomacao";
import { linhasDoResumo, simulacaoEmFrases } from "./PainelDaAutomacao";
import { listEmpresas } from "@/services/empresaService";
import { t } from "@/lib/i18n";

/** O que vai valer, ligada ou não nesta fazenda. @param {{ mesa: import("./useMesaDaAutomacao").MesaDaAutomacao, empresaId: string, ligada: boolean, jaPublicada: boolean, aoFechar: () => void, aoPublicar: (ligar: boolean) => void }} props */
export default function JanelaDePublicar({ mesa, empresaId, ligada, jaPublicada, aoFechar, aoPublicar }) {
  const [ligar, setLigar] = useState(ligada);
  const empresas = useQuery({ queryKey: ["empresas"], queryFn: () => listEmpresas(), staleTime: 5 * 60 * 1000 });
  const fazenda = empresas.data?.find((/** @type {any} */ e) => e.id === empresaId)?.nome ?? "";
  const { doc, existe, simulacao, ocupada } = mesa;
  const achou = simulacao && !simulacao.antiga ? simulacaoEmFrases(simulacao, doc) : [];
  const nota = fazenda ? t("automation.fazendaAPartirDeAgora", "{{fazenda}}, a partir de agora", { fazenda }) : t("automation.aPartirDeAgora", "A partir de agora");
  return (
    <B1Janela
      aberto onFechar={aoFechar} podeFechar={!ocupada} titulo={t("automation.publicarAutomacao", "Publicar automação")} testId="automacao-janela-publicar"
      rodape={(
        <>
          <button type="button" className="tb-btn tb-btn-gray" onClick={aoFechar} disabled={Boolean(ocupada)}>{t("common.cancelar", "Cancelar")}</button>
          <button type="button" className="tb-btn tb-btn-green" onClick={() => aoPublicar(ligar)} disabled={Boolean(ocupada)} data-testid="automacao-confirmar-publicar">
            {ocupada ? t("automation.publicando", "Publicando…") : ligar ? t("automation.publicarELigar", "Publicar e ligar") : t("automation.publicar", "Publicar")}
          </button>
        </>
      )}
    >
      <b className="mk-aut__nome">{doc.nome}</b>
      <Resumo linhas={linhasDoResumo(doc, existe)} />
      {achou.length ? <div className="mk-aut__faixa">{achou.map((f) => <span key={f}>{f}</span>)}</div> : null}
      <div className="mk-aut__ligar">
        <span><b>{t("automation.ligarNestaFazenda", "Ligar nesta fazenda")}</b><small>{nota}</small></span>
        <B1Switch checked={ligar} onChange={setLigar} disabled={Boolean(ocupada)} ariaLabel={t("automation.ligarNestaFazenda", "Ligar nesta fazenda")} />
      </div>
      {jaPublicada && (empresas.data?.length ?? 0) > 1 ? <p className="mk-studio__nota" data-testid="automacao-outras-fazendas">{t("automation.valeNasOutras", "Nas outras fazendas em que ela está ligada, a mudança também passa a valer.")}</p> : null}
      <p className="mk-studio__nota">{t("automation.nuncaLancaSozinha", "Ela só avisa ou deixa pronto. Nunca lança nada sozinha.")}</p>
    </B1Janela>
  );
}
