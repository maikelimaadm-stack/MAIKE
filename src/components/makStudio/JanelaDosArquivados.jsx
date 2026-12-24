import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { Botao, Linha, Linhas, Nota } from "./PecasDoStudio";
import { notifySuccess } from "@/lib/maikeNotify";
import { dataNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

/** @typedef {{ id: string, nome: string, versao: number, versao_teste: number|null, alterado_em: string, painel?: boolean }} Arquivado */
/**
 * D-PROD-843 — o que foi arquivado, para voltar à lista. Volta em rascunho, ou fora de uso se já teve versão: nada recomeça sozinho.
 * @param {{ chave: string, empresaId: string, listar: (empresaId: string) => Promise<Arquivado[]>, voltar: (a: Arquivado, empresaId: string) => Promise<unknown>, frase: (e: unknown, semRede: string) => string, vazio: string, aoFechar: () => void }} props `chave`: a das consultas da parte
 */
export default function JanelaDosArquivados({ chave, empresaId, listar, voltar, frase, vazio, aoFechar }) {
  const cliente = useQueryClient();
  const lista = useQuery({ queryKey: [chave, "arquivados", empresaId], queryFn: () => listar(empresaId) });
  const [ocupado, setOcupado] = useState("");
  const [recusa, setRecusa] = useState("");
  const semNet = t("automation.confiraAInternet", "Confira a internet e tente de novo.");
  const trazer = async (/** @type {Arquivado} */ a) => {
    setOcupado(a.id);
    setRecusa("");
    try {
      await voltar(a, empresaId);
      notifySuccess(a.versao_teste === null ? t("automation.voltouRascunho", "{{nome}} voltou, em rascunho", { nome: a.nome }) : t("automation.voltouForaDeUso", "{{nome}} voltou, fora de uso. Publique para usar.", { nome: a.nome }));
    } catch (e) { setRecusa(frase(e, semNet)); }
    await cliente.invalidateQueries({ queryKey: [chave] });
    setOcupado("");
  };
  return (
    <B1Janela aberto onFechar={aoFechar} podeFechar={!ocupado} titulo={t("automation.avisosArquivados", "Arquivados")} testId="studio-janela-arquivados">
      {recusa ? <p role="alert" className="mg-b1-field-msg">{recusa}</p> : null}
      {lista.isPending ? <Nota>{t("common.carregando", "Carregando…")}</Nota> : null}
      {lista.error && !lista.data ? <><Nota>{frase(lista.error, semNet)}</Nota><Botao rotulo={t("common.tentarNovamente", "Tentar novamente")} onClick={() => void lista.refetch()} /></> : null}
      {lista.data && !lista.data.length ? <Nota>{vazio}</Nota> : null}
      {lista.data?.length ? <Linhas>{lista.data.map((a) => (
        <Linha
          key={a.id} nome={a.nome || t("reports.semNome", "sem nome")} testId="studio-arquivado"
          detalhe={[a.painel ? t("reports.ehPainel", "Painel") : "", t("automation.arquivadoEm", "arquivado em {{data}}", { data: dataNaTela(new Date(a.alterado_em)) })].filter(Boolean).join(" · ")}
          lado={<Botao rotulo={t("automation.devolver", "Devolver para a lista")} nome={`${t("automation.devolver", "Devolver para a lista")}: ${a.nome}`} onClick={() => void trazer(a)} disabled={Boolean(ocupado)} />}
        />
      ))}</Linhas> : null}
    </B1Janela>
  );
}
