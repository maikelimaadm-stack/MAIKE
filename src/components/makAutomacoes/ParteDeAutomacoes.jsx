import React, { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import "@/styles/mak-studio.css";
import "@/styles/mak-automacoes.css";
import DetalheDaAutomacao, { AutomacaoFechada } from "./DetalheDaAutomacao";
import JanelaDeProntas from "./JanelaDeProntas";
import InicioDeAutomacoes from "./InicioDeAutomacoes";
import ListaDeAutomacoes from "./ListaDeAutomacoes";
import { useMesaDaAutomacao } from "./useMesaDaAutomacao";
import { useParteAberta } from "@/components/makStudio/useParteAberta";
import useChatDaTela from "@/hooks/useChatDaTela";
import { confirmar } from "@/lib/maikeConfirmar";
import { copiaDoDocumento } from "@/domain/makStudio/documento";
import { notifyWarning } from "@/lib/maikeNotify";
import { abrirAutomacao, fraseDaRecusa } from "@/services/makAutomacoesService";
import { t } from "@/lib/i18n";
import { automacaoEmBranco } from "@/domain/makAutomacoes/editor";

const querSair = () => confirmar({ titulo: t("automation.sairSemSalvar", "Sair sem salvar?"), descricao: t("automation.sairSemSalvarNota", "As mudanças que ainda não foram salvas se perdem."), textoConfirmar: t("common.sair", "Sair"), perigo: true });

/** A automação do endereço, com a mesa dela. @param {{ id: string|null, nova: any, empresaId: string, aoGuardar: (id: string) => void, aoVoltar: (o?: { descartar?: boolean }) => void, aoArquivar: () => void, pendente: React.MutableRefObject<boolean> }} props */
function Aberta({ id, nova, empresaId, aoGuardar, aoVoltar, aoArquivar, pendente }) {
  const mesa = useMesaDaAutomacao({ id, nova, empresaId, aoGuardar });
  pendente.current = mesa.pendente && Boolean(mesa.gravada || mesa.doc?.quando);
  if (mesa.carregando || !mesa.doc || !mesa.existe) return <AutomacaoFechada erro={mesa.erro} aoVoltar={aoVoltar} tentar={mesa.tentarDeNovo} />;
  return <DetalheDaAutomacao mesa={mesa} empresaId={empresaId} aoVoltar={aoVoltar} aoArquivar={aoArquivar} />;
}

/**
 * D-PROD-737 — as automações dentro do MAK Studio, uma por vez ou a lista (`&automacao=<id>` ou `&nova=1`).
 * @param {{ barra: React.ReactNode, empresaId: string|null }} props `barra`: a troca de parte do Studio, que fica no alto da lista
 */
export default function ParteDeAutomacoes({ barra, empresaId }) {
  const navegar = useNavigate();
  const emTabela = new URLSearchParams(useLocation().search).has("tabela");
  const parte = useParteAberta({ chave: "automacao", querSair });
  const chat = useChatDaTela();
  const [prontas, setProntas] = useState(false);
  const comecarCom = (/** @type {any} */ documento) => { setProntas(false); parte.comecarCom(documento); };
  const comecar = (/** @type {"conversa"|"pronta"|"branco"} */ como) => {
    if (como === "conversa") chat.abrir();
    else if (como === "pronta") setProntas(true);
    else comecarCom(automacaoEmBranco());
  };

  const duplicar = async (/** @type {string} */ id) => {
    try { comecarCom(copiaDoDocumento((await abrirAutomacao(id)).definicao.rascunho)); } catch (e) { notifyWarning(t("common.naoDuplicou", "Não deu para duplicar"), fraseDaRecusa(e, t("automation.confiraAInternet", "Confira a internet e tente de novo."))); }
  };

  if (!empresaId) return <AutomacaoFechada erro={null} aoVoltar={() => navegar(-1)} tentar={() => {}} />;
  if (!parte.naLista) return <Aberta key={`${empresaId}.${parte.id ?? "nova"}`} id={parte.id} nova={parte.nova} empresaId={empresaId} pendente={parte.pendente} aoGuardar={parte.guardou} aoVoltar={(o) => void parte.voltar(o)} aoArquivar={parte.paraALista} />;
  return (
    <>
      {emTabela ? null : <InicioDeAutomacoes barra={barra} empresaId={empresaId} abrir={parte.abrir} comecar={comecar} comecarCom={comecarCom} verTabela={() => navegar("?parte=automacoes&tabela=1")} />}
      {emTabela ? <ListaDeAutomacoes barra={barra} empresaId={empresaId} abrir={parte.abrir} comecar={comecar} duplicar={(id) => void duplicar(id)} /> : null}
      {prontas ? <JanelaDeProntas comecar={comecarCom} aoFechar={() => setProntas(false)} /> : null}
    </>
  );
}
