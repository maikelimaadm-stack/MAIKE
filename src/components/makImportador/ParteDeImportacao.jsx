import React, { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import "@/styles/mak-studio.css";
import "@/styles/mak-automacoes.css";
import "@/styles/mak-relatorios.css";
import "@/styles/mak-importador.css";
import { AutomacaoFechada } from "@/components/makAutomacoes/DetalheDaAutomacao";
import { useParteAberta } from "@/components/makStudio/useParteAberta";
import DetalheDaImportacao from "./DetalheDaImportacao";
import JanelaDaPlanilha from "./JanelaDaPlanilha";
import ListaDeImportacoes from "./ListaDeImportacoes";
import { useMesaDaImportacao } from "./useMesaDaImportacao";
import { fraseDaRecusa } from "@/services/makImportadorService";
import { confirmar } from "@/lib/maikeConfirmar";
import { t } from "@/lib/i18n";

const querSair = () => confirmar({ titulo: t("importer.sairPergunta", "Sair desta importação?"), descricao: t("importer.sairNota", "A planilha continua aqui para você voltar depois. O que mudou nas colunas sem conferir se perde, e uma gravação em andamento para no meio."), textoConfirmar: t("common.sair", "Sair"), perigo: true });

/** @param {{ id: string, empresaId: string, aoVoltar: (o?: { descartar?: boolean }) => void, pendente: React.MutableRefObject<boolean> }} props */
function Aberta({ id, empresaId, aoVoltar, pendente }) {
  const mesa = useMesaDaImportacao({ id, empresaId });
  pendente.current = mesa.ocupada === "gravar" || mesa.ocupada === "desfazer" || (mesa.mexeu && mesa.situacao === "espera");
  const erro = mesa.erro ? { mensagemDaFila: fraseDaRecusa(mesa.erro, t("automation.naoAbriu", "Não foi possível abrir. Confira a internet e tente de novo.")) } : null;
  if (mesa.carregando || !mesa.importacao) return <AutomacaoFechada erro={erro} aoVoltar={aoVoltar} tentar={mesa.tentarDeNovo} />;
  return <DetalheDaImportacao mesa={mesa} empresaId={empresaId} aoVoltar={aoVoltar} />;
}

/**
 * D-PROD-739 — importar planilha dentro do MAK Studio: o que já foi enviado e uma planilha aberta (`&importacao=<id>`); `&para=<cadastro>` já abre a janela de enviar nele.
 * @param {{ barra: React.ReactNode, empresaId: string|null }} props `barra`: a troca de parte do Studio, que fica no alto da lista
 */
export default function ParteDeImportacao({ barra, empresaId }) {
  const navegar = useNavigate();
  const parte = useParteAberta({ chave: "importacao", querSair });
  const { search } = useLocation();
  // Quem vem de um módulo criado já chega com o cadastro escolhido.
  const [para] = useState(() => new URLSearchParams(search).get("para") ?? "");
  const [nova, setNova] = useState(Boolean(para));
  const fechar = () => { setNova(false); if (new URLSearchParams(search).has("para")) navegar("?parte=importar", { replace: true }); };
  if (!empresaId) return <AutomacaoFechada erro={null} aoVoltar={() => navegar(-1)} tentar={() => {}} />;
  if (parte.id) return <Aberta key={`${empresaId}.${parte.id}`} id={parte.id} empresaId={empresaId} pendente={parte.pendente} aoVoltar={(o) => void parte.voltar(o)} />;
  return (
    <>
      <ListaDeImportacoes alto={barra} empresaId={empresaId} abrir={parte.abrir} comecar={() => setNova(true)} />
      {nova ? <JanelaDaPlanilha empresaId={empresaId} para={para} aoFechar={fechar} aoEnviar={(id) => { setNova(false); if (para) navegar(`?parte=importar&importacao=${encodeURIComponent(id)}`, { replace: true }); else parte.abrir(id); }} /> : null}
    </>
  );
}
