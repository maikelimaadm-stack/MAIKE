import React, { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import "@/styles/mak-studio.css";
import "@/styles/mak-automacoes.css";
import "@/styles/mak-relatorios.css";
import { AutomacaoFechada } from "@/components/makAutomacoes/DetalheDaAutomacao";
import { Segmento } from "@/components/makAutomacoes/PecasDaAutomacao";
import { useParteAberta } from "@/components/makStudio/useParteAberta";
import DetalheDoRelatorio from "./DetalheDoRelatorio";
import JanelaDeProntos from "./JanelaDeProntos";
import ListaDeIndicadores from "./ListaDeIndicadores";
import InicioDeRelatorios from "./InicioDeRelatorios";
import ListaDeRelatorios from "./ListaDeRelatorios";
import ParteDosPaineis from "./ParteDosPaineis";
import { useMesaDoRelatorio } from "./useMesaDoRelatorio";
import { querSair } from "./useAbrirRegistro";
import useChatDaTela from "@/hooks/useChatDaTela";
import { copiaDoDocumento } from "@/domain/makStudio/documento";
import { notifyWarning } from "@/lib/maikeNotify";
import { abrirRelatorio, fraseDaRecusa } from "@/services/makRelatoriosService";
import { t } from "@/lib/i18n";
import { relatorioVazio } from "../../../compartilhado/plataforma/relatorios/index.js";


/** O relatório do endereço, com a mesa dele. @param {{ chave: string|null, novo: any, empresaId: string, aoGuardar: (chave: string) => void, aoVoltar: (o?: { descartar?: boolean }) => void, aoSair: () => void, pendente: React.MutableRefObject<boolean> }} props */
function Aberto({ chave, novo, empresaId, aoGuardar, aoVoltar, aoSair, pendente }) {
  const mesa = useMesaDoRelatorio({ chave, novo, empresaId, aoGuardar });
  pendente.current = mesa.pendente && Boolean(mesa.gravado || mesa.doc?.fonte);
  if (mesa.carregando || !mesa.doc || !mesa.existe) return <AutomacaoFechada erro={mesa.erro} aoVoltar={aoVoltar} tentar={mesa.tentarDeNovo} />;
  return <DetalheDoRelatorio mesa={mesa} empresaId={empresaId} aoVoltar={aoVoltar} aoSair={aoSair} />;
}

/**
 * D-PROD-738 — relatórios e indicadores dentro do MAK Studio: a lista, um relatório (`&relatorio=<chave>` ou `&nova=1`) ou os
 * indicadores (`&ver=indicadores`) e o painel de cada lista de dados (`&ver=paineis&de=<lista>`).
 * @param {{ barra: React.ReactNode, empresaId: string|null }} props `barra`: a troca de parte do Studio, que fica no alto da lista
 */
export default function ParteDeRelatorios({ barra, empresaId }) {
  const navegar = useNavigate();
  const { search } = useLocation();
  const parte = useParteAberta({ chave: "relatorio", querSair });
  const chat = useChatDaTela();
  const [prontos, setProntos] = useState(false);
  const comecarCom = (/** @type {any} */ documento) => { setProntos(false); parte.comecarCom(documento); };
  const comecar = (/** @type {"conversa"|"pronto"|"branco"} */ como) => {
    if (como === "conversa") chat.abrir();
    else if (como === "pronto") setProntos(true);
    else comecarCom(relatorioVazio(t("reports.novoRelatorio", "Novo relatório")));
  };

  const duplicar = async (/** @type {string} */ chave) => {
    try { comecarCom(copiaDoDocumento((await abrirRelatorio(chave)).documento)); } catch (e) { notifyWarning(t("common.naoDuplicou", "Não deu para duplicar"), fraseDaRecusa(e, t("automation.confiraAInternet", "Confira a internet e tente de novo."))); }
  };

  if (!empresaId) return <AutomacaoFechada erro={null} aoVoltar={() => navegar(-1)} tentar={() => {}} />;
  if (!parte.naLista) return <Aberto key={`${empresaId}.${parte.id ?? "novo"}`} chave={parte.id} novo={parte.nova} empresaId={empresaId} pendente={parte.pendente} aoGuardar={parte.guardou} aoVoltar={(o) => void parte.voltar(o)} aoSair={parte.paraALista} />;
  const ver = new URLSearchParams(search).get("ver") ?? "";
  const vendo = ["indicadores", "paineis"].includes(ver) ? ver : "relatorios";
  const trocar = (/** @type {string} */ v) => navegar(v === "relatorios" ? "?parte=relatorios" : `?parte=relatorios&ver=${v}`);
  const alto = (/** @type {string} */ nota) => (
    <>
      {barra}
      <div className="mk-rel__troca"><Segmento rotulo={t("reports.relatoriosOuIndicadores", "Relatórios ou indicadores")} value={vendo} onChange={trocar} testId="relatorios-troca" opcoes={[{ value: "relatorios", label: t("reports.relatorios", "Relatórios") }, { value: "indicadores", label: t("reports.indicadores", "Indicadores") }, { value: "paineis", label: t("reports.paineis", "Painéis") }]} />{nota ? <small data-testid="indicadores-periodo">{nota}</small> : null}</div>
    </>
  );
  if (vendo === "paineis") return <ParteDosPaineis alto={alto("")} empresaId={empresaId} abrir={parte.abrir} comecarCom={comecarCom} />;
  if (vendo === "indicadores") return <ListaDeIndicadores alto={alto} empresaId={empresaId} abrirRelatorio={parte.abrir} criar={() => comecarCom({ ...relatorioVazio(t("reports.novoIndicador", "Novo indicador")), indicador: { coluna: "" } })} />;
  const emTabela = new URLSearchParams(search).has("tabela");
  return (
    <>
      {emTabela ? null : <InicioDeRelatorios alto={alto("")} empresaId={empresaId} abrir={parte.abrir} comecar={comecar} comecarCom={comecarCom} verTabela={() => navegar("?parte=relatorios&tabela=1")} />}
      {emTabela ? <ListaDeRelatorios alto={alto("")} empresaId={empresaId} abrir={parte.abrir} comecar={comecar} duplicar={(chave) => void duplicar(chave)} /> : null}
      {prontos ? <JanelaDeProntos comecar={comecarCom} aoFechar={() => setProntos(false)} /> : null}
    </>
  );
}
