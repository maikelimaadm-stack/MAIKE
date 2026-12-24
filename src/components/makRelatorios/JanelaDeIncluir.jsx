import React, { useState } from "react";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { B1Switch } from "@/components/cadastro/base1/Base1Ui";
import { CampoTexto } from "@/components/gestao/GestaoFormParts";
import { Campos, Segmento } from "@/components/makAutomacoes/PecasDaAutomacao";
import { Botao, Linha, Linhas, Nota } from "@/components/makStudio/PecasDoStudio";
import { SE_ABREM, jaIncluidos, parteDoRelatorio } from "@/domain/makRelatorios/meuPainel";
import { ROTULO_DA_SITUACAO, nomeDaArea, periodoNaTela } from "@/domain/makRelatorios/palavras";
import { semInternet } from "./useMesaDoRelatorio";
import { fraseDaRecusa } from "@/services/makPaineisService";
import { t } from "@/lib/i18n";
import { semAcento } from "../../../compartilhado/makStudio/constantes.js";
import { LIMITES_PAINEL } from "../../../compartilhado/plataforma/paineis/index.js";

/**
 * O que entra no painel: relatórios e indicadores, ligados e desligados na lista. Só os que ela abre.
 * @param {{ doc: any, relatorios: import("@/domain/makRelatorios/lista").LinhaDoRelatorio[], indicadores: any[], listas: Record<string, { data: any, error: unknown, refetch: () => unknown }>, nomeDosDados: (fonte: string|null) => string, mudar: (alteracoes: any[]) => void, aoFechar: () => void }} props `listas`: as consultas, para não dizer que não há o que só não chegou
 */
export default function JanelaDeIncluir({ doc, relatorios, indicadores, listas, nomeDosDados, mudar, aoFechar }) {
  const [oque, setOque] = useState(relatorios.length || !listas.relatorios.data ? "relatorios" : "indicadores");
  const [busca, setBusca] = useState("");
  const dentro = jaIncluidos(doc);
  const cheio = doc.partes.length >= LIMITES_PAINEL.partes;
  const serve = (/** @type {string} */ nome) => semAcento(nome).includes(semAcento(busca.trim()));
  const linhas = oque === "relatorios"
    ? relatorios.filter((l) => !l.motivo && SE_ABREM.includes(l.situacao)).map((l) => ({ id: l.id, nome: l.nome, detalhe: [nomeDosDados(l.fonte), periodoNaTela(l.periodo).toLowerCase(), ROTULO_DA_SITUACAO[l.situacao].toLowerCase()].filter(Boolean).join(" · "), parte: parteDoRelatorio(l) }))
    : indicadores.map((i) => ({ id: `i:${i.id}`, nome: i.nome, detalhe: [nomeDaArea(i.modulo), i.descricao].filter(Boolean).join(" · "), parte: { tipo: "indicador", indicador: i.id } }));
  const { data, error, refetch } = listas[oque];
  const vistas = linhas.filter((l) => serve(l.nome));
  const trocar = (/** @type {typeof linhas[number]} */ l) => { const id = dentro.get(l.id); mudar([id ? { op: "tirar_parte", id } : { op: "incluir_parte", parte: l.parte }]); };
  return (
    <B1Janela
      aberto onFechar={aoFechar} titulo={t("reports.incluirNoPainel", "Incluir no painel")} testId="painel-janela-incluir"
      rodape={<button type="button" className="tb-btn tb-btn-green" onClick={aoFechar}>{t("common.pronto", "Pronto")}</button>}
    >
      <div className="mk-pnl__oque"><Segmento rotulo={t("reports.oQueIncluir", "O que incluir")} value={oque} onChange={setOque} testId="painel-incluir-oque" opcoes={[{ value: "relatorios", label: t("reports.relatorios", "Relatórios") }, { value: "indicadores", label: t("reports.indicadores", "Indicadores") }]} /></div>
      <Campos><CampoTexto label={t("common.buscar2", "Buscar")} value={busca} onChange={setBusca} keepCase span={12} testId="painel-incluir-busca" /></Campos>
      {cheio ? <Nota>{t("reports.painelCheio", "O painel já tem {{limite}} partes. Tire uma para incluir outra.", { limite: LIMITES_PAINEL.partes })}</Nota> : null}
      {vistas.length ? (
        <Linhas>{vistas.map((l) => <Linha key={l.id} nome={l.nome} detalhe={l.detalhe} testId="painel-incluir-linha" lado={<B1Switch checked={dentro.has(l.id)} onChange={() => trocar(l)} disabled={cheio && !dentro.has(l.id)} ariaLabel={l.nome} />} />)}</Linhas>
      ) : !data ? <><Nota>{error ? fraseDaRecusa(error, semInternet()) : t("common.carregando", "Carregando…")}</Nota>{error ? <Botao rotulo={t("common.tentarNovamente", "Tentar novamente")} onClick={() => void refetch()} /> : null}</>
        : <Nota>{linhas.length ? t("reports.nadaComEsteNome", "Nada com este nome.") : oque === "relatorios" ? t("reports.semRelatorioParaIncluir", "Você ainda não tem relatórios. Comece por um pronto, na lista de relatórios.") : t("reports.semIndicadorParaIncluir", "Nenhum indicador disponível para você.")}</Nota>}
    </B1Janela>
  );
}
