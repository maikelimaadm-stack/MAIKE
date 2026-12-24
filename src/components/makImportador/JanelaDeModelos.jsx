import React, { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { Botao, MenuDaLinha, Nota } from "@/components/makStudio/PecasDoStudio";
import { CHAVE_DO_IMPORTADOR } from "./useMesaDaImportacao";
import { excluirModelo, fraseDaRecusa, lerDestinos, listarModelos } from "@/services/makImportadorService";
import { confirmarExclusao } from "@/lib/maikeConfirmar";
import { dataNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

const semNet = () => t("automation.confiraAInternet", "Confira a internet e tente de novo.");

/** Os modelos de planilha guardados, de todos os cadastros que a pessoa importa: ver o que cada um liga e excluir o que não serve mais. @param {{ empresaId: string, aoFechar: () => void }} props */
export default function JanelaDeModelos({ empresaId, aoFechar }) {
  const cliente = useQueryClient();
  const [ocupada, setOcupada] = useState(false);
  const [recusa, setRecusa] = useState("");
  const modelos = useQuery({ queryKey: [CHAVE_DO_IMPORTADOR, "modelos", empresaId, "todos"], queryFn: () => listarModelos(empresaId), staleTime: 0 });
  const destinos = useQuery({ queryKey: [CHAVE_DO_IMPORTADOR, "destinos", empresaId], queryFn: () => lerDestinos(empresaId), staleTime: 5 * 60 * 1000 });
  const nomeDo = (/** @type {string} */ id) => destinos.data?.destinos.find((/** @type {any} */ d) => d.id === id)?.nome ?? "";
  const nomeDoCampo = (/** @type {string} */ destino, /** @type {string} */ campo) => destinos.data?.destinos.find((/** @type {any} */ d) => d.id === destino)?.campos?.find((/** @type {any} */ c) => c.id === campo)?.nome ?? t("importer.campoForaDoAlcance", "campo que não está disponível");
  const tirar = async (/** @type {any} */ m) => {
    if (!(await confirmarExclusao(t("importer.excluirModeloNota", "O modelo \"{{nome}}\" sai da lista de todos. As planilhas que já entraram não mudam.", { nome: m.nome })))) return;
    setOcupada(true);
    setRecusa("");
    try { await excluirModelo(empresaId, m.id); } catch (e) { setRecusa(fraseDaRecusa(e, semNet())); }
    await cliente.invalidateQueries({ queryKey: [CHAVE_DO_IMPORTADOR, "modelos"] });
    setOcupada(false);
  };
  return (
    <B1Janela aberto onFechar={aoFechar} podeFechar={!ocupada} titulo={t("importer.modelos", "Modelos de planilha")} testId="importacao-janela-modelos">
      <Nota>{t("importer.modelosNota", "Um modelo guarda qual coluna é qual campo. Ele se cria no fim de uma importação, em Guardar como modelo.")}</Nota>
      {recusa ? <p role="alert" className="mg-b1-field-msg">{recusa}</p> : null}
      {modelos.isPending ? <Nota>{t("common.carregando", "Carregando…")}</Nota> : null}
      {modelos.error && !modelos.data ? <><Nota>{fraseDaRecusa(modelos.error, semNet())}</Nota><Botao rotulo={t("common.tentarNovamente", "Tentar novamente")} onClick={() => void modelos.refetch()} /></> : null}
      {modelos.data && !modelos.data.length ? <Nota>{t("importer.nenhumModelo", "Nenhum modelo guardado ainda.")}</Nota> : null}
      <ul className="mk-aut__avisos">
        {(modelos.data ?? []).map((m) => (
          <li key={m.id} className="mk-aut__proposta" data-testid="importacao-modelo">
            <div className="mk-aut__cab-aviso">
              <b>{m.nome}</b>
              <MenuDaLinha rotulo={t("importer.opcoesDoModelo", "Opções de {{nome}}", { nome: m.nome })} itens={[{ id: "excluir", titulo: t("common.excluir", "Excluir"), fazer: () => void tirar(m) }]} />
            </div>
            <small>{[nomeDo(m.destino), t("importer.nColunas", { one: "{{count}} coluna", other: "{{count}} colunas" }, { count: m.documento.colunas.length }), dataNaTela(new Date(m.atualizado_em))].filter(Boolean).join(" · ")}</small>
            <details className="mk-imp__quais">
              <summary>{t("importer.verColunas", "Ver as colunas")}</summary>
              <ul>
                {m.documento.colunas.map((/** @type {any} */ c) => <li key={c.campo}><span>{c.de ? t("importer.tituloRepetido", "{{titulo}} ({{vez}}ª)", { titulo: c.titulo, vez: c.vez }) : c.titulo}</span> → <b>{nomeDoCampo(m.destino, c.campo)}</b></li>)}
                {Object.entries(m.documento.padroes ?? {}).map(([campo, v]) => <li key={`p-${campo}`}><span>{t("importer.igualEmTodas", "Igual em todas as linhas")}</span> → <b>{t("reports.nomeEValor", "{{nome}}: {{valor}}", { nome: nomeDoCampo(m.destino, campo), valor: String(v) })}</b></li>)}
              </ul>
            </details>
          </li>
        ))}
      </ul>
    </B1Janela>
  );
}
