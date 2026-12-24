import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import JanelaDosArquivados from "@/components/makStudio/JanelaDosArquivados";
import { Botao, Nota } from "@/components/makStudio/PecasDoStudio";
import PrimeiraTela from "@/components/makStudio/PrimeiraTela";
import { CHAVE_DOS_RELATORIOS, useMontadorDoRelatorio } from "./useMesaDoRelatorio";
import useChatDaTela from "@/hooks/useChatDaTela";
import { ROTULO_DA_SITUACAO, periodoNaTela } from "@/domain/makRelatorios/palavras";
import { documentoPronto, prontosQueServem } from "@/domain/makRelatorios/prontos";
import { iconeDaFonte } from "@/domain/makStudio/iconeDaFonte";
import { fraseDaRecusa, listarArquivados, listarRelatorios, trazerDeVolta } from "@/services/makRelatoriosService";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { t } from "@/lib/i18n";

const [Novo, Conversa] = [ICONE_DA_ACAO.novo.web, ICONE_DA_ACAO.criarPelaConversa.web];

/**
 * A primeira tela dos relatórios: os prontos, que já abrem com os dados da fazenda, e os que a pessoa abre.
 * @param {{ alto: React.ReactNode, empresaId: string, abrir: (chave: string) => void, comecar: (como: "conversa"|"pronto"|"branco") => void, comecarCom: (documento: any) => void, verTabela: () => void }} props
 */
export default function InicioDeRelatorios({ alto, empresaId, abrir, comecar, comecarCom, verTabela }) {
  const chat = useChatDaTela();
  const montador = useMontadorDoRelatorio();
  const [arquivados, setArquivados] = useState(false);
  const linhas = useQuery({ queryKey: [CHAVE_DOS_RELATORIOS, "linhas", empresaId], queryFn: () => listarRelatorios(empresaId) });
  const existe = montador.data?.existe;
  const servem = existe ? prontosQueServem(existe) : [];
  return (
    <>
      <PrimeiraTela
        alto={alto}
        pergunta={t("reports.oQueVer", "O que você quer ver?")}
        nota={t("reports.escolhaEVeja", "Escolha um pronto e ele já abre com os seus números.")}
        prontos={servem.slice(0, 6).map((p) => ({ id: p.id, nome: p.nome, nota: p.descricao, Icone: iconeDaFonte(documentoPronto(p.id).fonte) }))}
        quantos={servem.length}
        aoEscolher={(id) => comecarCom(documentoPronto(id))}
        verTodos={() => comecar("pronto")}
        botoes={[
          { id: "branco", rotulo: t("studio.criarDoZero", "Criar do zero"), Icone: Novo, fazer: () => comecar("branco") },
          ...(chat.existe ? [{ id: "conversa", rotulo: t("studio.pedirAoMakIa", "Pedir ao MAK IA"), Icone: Conversa, fazer: () => comecar("conversa") }] : []),
        ]}
        mais={montador.data?.pode?.publicar ? [{ id: "arquivados", titulo: t("automation.avisosArquivados", "Arquivados"), simbolo: "archivebox", fazer: () => setArquivados(true) }] : []}
        titulo={t("reports.seusRelatorios", "Seus relatórios")}
        meus={linhas.data?.map((l) => ({
          id: l.id, nome: l.nome, nota: [["fora", "rascunho"].includes(l.situacao) ? ROTULO_DA_SITUACAO[l.situacao] : "", existe?.fontes[l.fonte ?? ""]?.nome, periodoNaTela(l.periodo).toLowerCase()].filter(Boolean).join(" · "), Icone: iconeDaFonte(l.fonte),
          lado: <Botao rotulo={t("studio.abrirModulo", "Abrir")} nome={`${t("studio.abrirModulo", "Abrir")}: ${l.nome}`} onClick={() => abrir(l.id)} />,
        })) ?? null}
        erro={linhas.error && !linhas.data ? <Nota>{fraseDaRecusa(linhas.error, t("reports.naoCarregou", "Não foi possível carregar os relatórios. Confira a internet e tente de novo."))}</Nota> : null}
        verTabela={verTabela}
        testId="relatorios"
      />
      {arquivados ? <JanelaDosArquivados chave={CHAVE_DOS_RELATORIOS} empresaId={empresaId} listar={listarArquivados} voltar={trazerDeVolta} frase={fraseDaRecusa} vazio={t("reports.nenhumArquivado", "Nenhum relatório arquivado.")} aoFechar={() => setArquivados(false)} /> : null}
    </>
  );
}
