import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { B1Switch } from "@/components/cadastro/base1/Base1Ui";
import JanelaDosArquivados from "@/components/makStudio/JanelaDosArquivados";
import { Botao, Nota } from "@/components/makStudio/PecasDoStudio";
import PrimeiraTela from "@/components/makStudio/PrimeiraTela";
import JanelaDeAvisos, { AvisosEsperando, useAvisosNovos } from "./JanelaDeAvisos";
import JanelaDePropostas, { LancamentosEsperando, usePropostas } from "./JanelaDePropostas";
import { CHAVE_DAS_AUTOMACOES, useMontador } from "./useMesaDaAutomacao";
import useChatDaTela from "@/hooks/useChatDaTela";
import { fazEmPalavras, quandoEmPalavras } from "@/domain/makAutomacoes/palavras";
import { documentoPronto, prontasQueServem } from "@/domain/makAutomacoes/prontas";
import { iconeDaFonte } from "@/domain/makStudio/iconeDaFonte";
import { fraseDaRecusa, ligarAutomacao, listarArquivadas, listarAutomacoes, trazerDeVolta } from "@/services/makAutomacoesService";
import { ICONE_DA_ACAO, ICONE_DO_STATUS, sfDaAcao } from "@/lib/icones/iconesDoSistema";
import { notifySuccess, notifyWarning } from "@/lib/maikeNotify";
import { t } from "@/lib/i18n";

/** @typedef {import("@/domain/makAutomacoes/lista").LinhaDaAutomacao} LinhaDaAutomacao */
const [Novo, Conversa, Relogio] = [ICONE_DA_ACAO.novo.web, ICONE_DA_ACAO.criarPelaConversa.web, ICONE_DO_STATUS.pendente.web];

/** Quando roda e o que faz, ou por que parou. @param {LinhaDaAutomacao} l */
const comoEsta = (l) => {
  if (l.situacao === "parou") return t("automation.parouPor", "Ela parou: {{motivo}}", { motivo: l.erro ?? "" });
  if (l.situacao === "fora") return t("automation.foraDeUso", "Fora de uso");
  if (l.situacao === "rascunho") return t("automation.faltaLigar", "Falta ligar");
  return [quandoEmPalavras(l.quando), fazEmPalavras(l.faz).toLowerCase()].filter(Boolean).join(" · ");
};

/**
 * A primeira tela das automações: o que o MAIKE pode vigiar, já pronto, e as da fazenda com a chave de ligar.
 * @param {{ barra: React.ReactNode, empresaId: string, abrir: (id: string) => void, comecar: (como: "conversa"|"pronta"|"branco") => void, comecarCom: (documento: any) => void, verTabela: () => void }} props
 */
export default function InicioDeAutomacoes({ barra, empresaId, abrir, comecar, comecarCom, verTabela }) {
  const cliente = useQueryClient();
  const chat = useChatDaTela();
  const montador = useMontador();
  const [janela, setJanela] = useState(/** @type {null|"avisos"|"propostas"|"arquivadas"} */ (null));
  const linhas = useQuery({ queryKey: [CHAVE_DAS_AUTOMACOES, "linhas", empresaId], queryFn: () => listarAutomacoes(empresaId) });
  const esperando = usePropostas(empresaId);
  const novos = useAvisosNovos(empresaId).data;
  const servem = montador.data ? prontasQueServem(montador.data.existe) : [];
  const trocar = async (/** @type {LinhaDaAutomacao} */ l, /** @type {boolean} */ ativo) => {
    try {
      await ligarAutomacao({ id: l.id, empresaId, ativo });
      notifySuccess(ativo ? t("automation.ligouNome", "{{nome}} está ligada", { nome: l.nome }) : t("automation.desligouNome", "{{nome}} está desligada", { nome: l.nome }));
    } catch (e) {
      notifyWarning(t("automation.naoDeu", "Não deu para mudar"), fraseDaRecusa(e, t("automation.confiraAInternet", "Confira a internet e tente de novo.")));
    } finally {
      await cliente.invalidateQueries({ queryKey: [CHAVE_DAS_AUTOMACOES] });
    }
  };
  const fechar = () => setJanela(null);
  const lado = (/** @type {LinhaDaAutomacao} */ l) => (l.publicada ? (
    <>
      <Botao rotulo={t("studio.mudar", "Mudar")} nome={`${t("studio.mudar", "Mudar")}: ${l.nome}`} onClick={() => abrir(l.id)} />
      <B1Switch checked={l.situacao === "ligada"} onChange={(/** @type {boolean} */ v) => void trocar(l, v)} ariaLabel={`${t("automation.ligada", "Ligada")}: ${l.nome}`} />
    </>
  ) : l.situacao === "fora" ? <Botao rotulo={t("studio.mudar", "Mudar")} nome={`${t("studio.mudar", "Mudar")}: ${l.nome}`} onClick={() => abrir(l.id)} />
    : <Botao rotulo={t("studio.continuar", "Continuar")} nome={`${t("studio.continuar", "Continuar")}: ${l.nome}`} onClick={() => abrir(l.id)} />);
  return (
    <>
      <PrimeiraTela
        alto={(
          <>
            {barra}
            {novos?.novos ? <AvisosEsperando quantos={novos.novos} criticos={novos.criticos} aoVer={() => setJanela("avisos")} /> : null}
            {esperando.data?.length ? <LancamentosEsperando quantos={esperando.data.length} mais={esperando.hasNextPage} aoVer={() => setJanela("propostas")} /> : null}
          </>
        )}
        pergunta={t("automation.oQueVigiar", "Do que você quer ser avisado?")}
        nota={t("automation.escolhaELigue", "Escolha uma pronta e ligue. O MAIKE olha sozinho e avisa você.")}
        prontos={servem.slice(0, 6).map((p) => ({ id: p.id, nome: p.nome, nota: p.descricao, Icone: iconeDaFonte(documentoPronto(p.id).olhar?.fonte) }))}
        quantos={servem.length}
        aoEscolher={(id) => comecarCom(documentoPronto(id))}
        verTodos={() => comecar("pronta")}
        botoes={[
          { id: "branco", rotulo: t("studio.criarDoZero", "Criar do zero"), Icone: Novo, fazer: () => comecar("branco") },
          ...(chat.existe ? [{ id: "conversa", rotulo: t("studio.pedirAoMakIa", "Pedir ao MAK IA"), Icone: Conversa, fazer: () => comecar("conversa") }] : []),
        ]}
        mais={[
          { id: "avisos", titulo: t("automation.avisos", "Avisos"), simbolo: sfDaAcao("camposDaLista"), fazer: () => setJanela("avisos") },
          { id: "propostas", titulo: t("automation.lancamentosProntos", "Lançamentos prontos"), simbolo: sfDaAcao("historico"), fazer: () => setJanela("propostas") },
          { id: "arquivadas", titulo: t("automation.avisosArquivados", "Arquivados"), simbolo: "archivebox", fazer: () => setJanela("arquivadas") },
        ]}
        titulo={t("automation.suasAutomacoes", "Suas automações")}
        meus={linhas.data?.map((l) => ({ id: l.id, nome: l.nome, nota: comoEsta(l), Icone: Relogio, lado: lado(l) })) ?? null}
        erro={linhas.error && !linhas.data ? <Nota>{fraseDaRecusa(linhas.error, t("automation.naoCarregou", "Não foi possível carregar as automações. Confira a internet e tente de novo."))}</Nota> : null}
        verTabela={verTabela}
        testId="automacoes"
      />
      {janela === "avisos" ? <JanelaDeAvisos empresaId={empresaId} aoVerPropostas={() => setJanela("propostas")} aoFechar={fechar} /> : null}
      {janela === "propostas" ? <JanelaDePropostas empresaId={empresaId} aoFechar={fechar} /> : null}
      {janela === "arquivadas" ? <JanelaDosArquivados chave={CHAVE_DAS_AUTOMACOES} empresaId={empresaId} listar={listarArquivadas} voltar={trazerDeVolta} frase={fraseDaRecusa} vazio={t("automation.nenhumaArquivada", "Nenhuma automação arquivada.")} aoFechar={fechar} /> : null}
    </>
  );
}
