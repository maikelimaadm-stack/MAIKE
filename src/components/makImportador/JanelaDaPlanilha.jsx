import React, { useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { Nota } from "@/components/makStudio/PecasDoStudio";
import { Campos, Escolha } from "@/components/makAutomacoes/PecasDaAutomacao";
import { CHAVE_DO_IMPORTADOR, semInternet } from "./useMesaDaImportacao";
import { planilhaModelo } from "@/domain/makImportador/colunas";
import { enviarPlanilha, fraseDaRecusa, lerDestinos } from "@/services/makImportadorService";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
import { novoIdDoAparelho } from "@/lib/offline/idDoAparelho";
import { baixarArquivo } from "@/lib/baixarArquivo";
import { podeImprimirEExportar } from "@/lib/nativo/imprimirEExportar";
import { numeroNaTela, sinalDecimal } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

const Planilha = ICONE_DA_ACAO.planilha.web;
const Baixar = ICONE_DA_ACAO.exportar.web;
/** O tipo pela extensão não basta: o iPhone e alguns navegadores só acham o arquivo pelo tipo completo, e o CSV chega com o tipo do Excel no Windows e com outro nome no Android. */
const ACEITA = ".xlsx,.xlsm,.csv,.tsv,.txt,text/csv,text/comma-separated-values,text/plain,text/tab-separated-values,application/vnd.ms-excel,application/vnd.ms-excel.sheet.macroEnabled.12,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
const MEGA = 1024 * 1024;

/** Para qual cadastro e qual arquivo. Enviar só lê a planilha. @param {{ empresaId: string, para?: string, aoEnviar: (id: string) => void, aoFechar: () => void }} props */
export default function JanelaDaPlanilha({ empresaId, para = "", aoEnviar, aoFechar }) {
  const cliente = useQueryClient();
  const entrada = useRef(/** @type {HTMLInputElement|null} */ (null));
  const destinos = useQuery({ queryKey: [CHAVE_DO_IMPORTADOR, "destinos", empresaId], queryFn: () => lerDestinos(empresaId), staleTime: 5 * 60 * 1000, ...(para ? { refetchOnMount: /** @type {const} */ ("always") } : {}) });
  const [escolhido, setEscolhido] = useState("");
  const [erro, setErro] = useState("");
  const [enviando, setEnviando] = useState("");
  /** O mesmo código enquanto o arquivo e o cadastro são os mesmos: repetir depois de uma queda não envia duas vezes. */
  const operacao = useRef({ de: "", codigo: "" });
  const lista = destinos.data?.destinos ?? [];
  const limites = destinos.data?.limites;
  const destino = escolhido || (lista.some((d) => d.id === para) ? para : lista[0]?.id) || "";
  const qual = lista.find((d) => d.id === destino) ?? null;
  const impede = qual?.impede ? t("importer.aindaNaoDa", "Ainda não dá para importar: {{motivo}}.", { motivo: qual.impede }) : "";

  const baixar = () => {
    if (!qual) return;
    baixarArquivo(`${qual.nome}.csv`, "text/csv;charset=utf-8", planilhaModelo(qual, sinalDecimal() === "," ? ";" : ","));
  };
  const enviar = async (/** @type {React.ChangeEvent<HTMLInputElement>} */ e) => {
    const arquivo = e.target.files?.[0];
    e.target.value = "";
    if (!arquivo || !destino) return;
    if (limites && arquivo.size > limites.bytes) { setErro(t("importer.arquivoGrande", "O arquivo passa de {{mega}} MB. Divida em partes.", { mega: Math.floor(limites.bytes / MEGA) })); return; }
    const de = [destino, arquivo.name, arquivo.size, arquivo.lastModified].join("|");
    if (operacao.current.de !== de) operacao.current = { de, codigo: novoIdDoAparelho() };
    setErro("");
    setEnviando(arquivo.name);
    try {
      const { importacao } = await enviarPlanilha({ empresaId, operacao: operacao.current.codigo, destino, arquivo });
      cliente.setQueryData([CHAVE_DO_IMPORTADOR, "aberta", empresaId, importacao.id], importacao);
      void cliente.invalidateQueries({ queryKey: [CHAVE_DO_IMPORTADOR, "lista"] });
      aoEnviar(importacao.id);
    } catch (x) {
      setErro(fraseDaRecusa(x, semInternet()));
      setEnviando("");
    }
  };
  const vazia = destinos.isPending ? t("common.carregando", "Carregando…") : destinos.error ? fraseDaRecusa(destinos.error, semInternet()) : lista.length ? "" : t("importer.nenhumCadastro", "Você não pode cadastrar por planilha nesta fazenda.");
  return (
    <B1Janela
      aberto onFechar={aoFechar} podeFechar={!enviando} titulo={t("importer.novaImportacao", "Nova importação")} testId="importacao-janela-nova"
      rodape={(
        <>
          <button type="button" className="tb-btn tb-btn-gray" onClick={aoFechar} disabled={Boolean(enviando)}>{t("common.cancelar", "Cancelar")}</button>
          <button type="button" className="tb-btn tb-btn-green" onClick={() => entrada.current?.click()} disabled={Boolean(enviando) || !destino || Boolean(impede)} data-testid="importacao-escolher"><Planilha className="h-4 w-4" aria-hidden /> {enviando ? t("importer.lendo", "Lendo…") : t("importer.escolherPlanilha", "Escolher planilha")}</button>
        </>
      )}
    >
      {vazia ? <Nota>{vazia}</Nota> : (
        <>
          <Campos><Escolha label={t("importer.cadastro", "Cadastro")} value={destino} onChange={(v) => { setEscolhido(v); setErro(""); }} required span={12} options={lista.map((d) => ({ value: d.id, label: d.nome }))} /></Campos>
          {impede ? <p role="status" className="mg-b1-field-msg" data-testid="importacao-impede">{impede}</p> : null}
          <p className="mk-studio__nota mk-imp__nota">{enviando ? t("importer.lendoNome", "Lendo {{nome}}…", { nome: enviando }) : t("importer.comoFunciona", "Excel (.xlsx) ou CSV, com até {{linhas}} linhas e {{mega}} MB. Você confere tudo antes de gravar.", { linhas: numeroNaTela(limites?.linhas ?? 0), mega: Math.floor((limites?.bytes ?? 0) / MEGA) })}</p>
          {qual && !impede && podeImprimirEExportar() ? <button type="button" className="mk-aut__mais" onClick={baixar} disabled={Boolean(enviando)} data-testid="importacao-baixar-modelo"><Baixar className="h-4 w-4" aria-hidden /> {t("importer.baixarModelo", "Baixar planilha com os títulos")}</button> : null}
        </>
      )}
      {erro ? <p role="alert" className="mg-b1-field-msg">{erro}</p> : null}
      <input ref={entrada} type="file" accept={ACEITA} hidden onChange={(e) => void enviar(e)} aria-label={t("importer.escolherPlanilha", "Escolher planilha")} data-testid="importacao-arquivo" />
    </B1Janela>
  );
}
