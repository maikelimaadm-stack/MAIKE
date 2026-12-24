import React, { useCallback, useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import ImpressaoCadastroBase1 from "@/components/cadastro/base1/ImpressaoCadastroBase1";
import { Botao, Nota } from "@/components/makStudio/PecasDoStudio";
import GraficoDoRelatorio from "./GraficoDoRelatorio";
import { CartoesDeIndicadores, NotasDoRelatorio, PilulaDeComparacao, PilulaDePeriodo } from "./PecasDoRelatorio";
import TabelaDoRelatorio, { textosDaLinha } from "./TabelaDoRelatorio";
import { CHAVE_DOS_RELATORIOS, semInternet } from "./useMesaDoRelatorio";
import { daParaComparar, opcoesDeOrdem, periodoDo } from "@/domain/makRelatorios/editor";
import { periodoNaTela } from "@/domain/makRelatorios/palavras";
import { colunasNaTela, notasDoRelatorio } from "@/domain/makRelatorios/valores";
import { LINHAS_PARA_IMPRIMIR, baixarRelatorio, fraseDaRecusa, gerarParaImprimir, gerarRelatorio, listarRelatorios } from "@/services/makRelatoriosService";
import { baixarArquivo } from "@/lib/baixarArquivo";
import { avisar } from "@/lib/maikeConfirmar";
import { diaNaTela, numeroNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";
import { dataDoPeriodo } from "../../../compartilhado/plataforma/leitura.js";
import { conferirRelatorio, paraQuemAbre } from "../../../compartilhado/plataforma/relatorios/index.js";

const faixaDeDias = (/** @type {{ de: string, ate: string }} */ p) => (p.de === p.ate ? diaNaTela(p.de) : t("reports.deAte", "{{de}} a {{ate}}", { de: diaNaTela(p.de), ate: diaNaTela(p.ate) }));
/** Os dias que entraram, e com quais se compara. @param {any} r */
const diasDoRelatorio = (r) => (!r.periodo ? "" : r.comparacao ? t("reports.periodoComOutro", "{{periodo}}, com {{outro}}", { periodo: faixaDeDias(r.periodo), outro: faixaDeDias(r.comparacao) }) : faixaDeDias(r.periodo));
const nomeDoArquivo = (/** @type {string} */ nome) => nome.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "").toLowerCase() || "relatorio";

/** Abre para ela? O que ela não vê sai das colunas e dos indicadores, como o servidor faz; a falta de outra coisa impede. @param {any} doc @param {any} existe */
const abreParaEla = (doc, existe) => { const { ok, guardavel } = conferirRelatorio(doc, { existe }); return ok || (guardavel && conferirRelatorio(paraQuemAbre(doc, existe).doc, { existe }).ok); };

/**
 * O relatório que está na tela, para ver, baixar e imprimir. Trocar o período ou a ordem aqui não muda o que está guardado.
 * @param {{ mesa: import("./useMesaDoRelatorio").MesaDoRelatorio, empresaId: string }} p
 */
export function useVerRelatorio({ mesa, empresaId }) {
  const { existe, problemas } = mesa;
  const { definicao = null, publicacao = null, versoes = [] } = mesa.gravado ?? {};
  const valendo = definicao?.situacao === "publicado" ? definicao.versao_real : null;
  // O rascunho já é outro, ou a versão mais nova ainda está em teste: Ver mostra o que vale para todos, e o rascunho fica em Montar.
  const deTodos = valendo !== null && !mesa.pendente && (!publicacao?.igual || versoes.some((v) => v.numero > valendo));
  const lista = useQuery({ queryKey: [CHAVE_DOS_RELATORIOS, "linhas", empresaId], queryFn: () => listarRelatorios(empresaId), enabled: deTodos });
  const publicado = deTodos ? lista.data?.find((l) => l.id === mesa.chave) ?? null : null;
  const doc = publicado ? { ...mesa.doc, nome: publicado.nome, fonte: publicado.fonte, periodo: publicado.periodo, comparar: publicado.comparar } : mesa.doc;
  const [escolhido, setEscolhido] = useState(/** @type {{ de: string, periodo?: any, comparar?: string|null, ordem?: any }} */ ({ de: "" }));
  const [saindo, setSaindo] = useState(/** @type {null|"csv"|"xlsx"|"imprimir"} */ (null));
  const [folha, setFolha] = useState(/** @type {any} */ (null));
  const base = JSON.stringify([doc.periodo, doc.comparar, doc.ordenar, doc.fonte]);
  // A escolha feita ao ver vale enquanto o relatório é o mesmo: mudou em Montar, volta ao que ele diz.
  const { periodo = doc.periodo, comparar = doc.comparar, ordem = null } = escolhido.de === base ? escolhido : {};
  const mudar = (/** @type {any} */ o) => setEscolhido({ periodo, comparar, ordem, ...o, de: base });
  const documento = ordem ? { ...doc, ordenar: [ordem] } : doc;
  const pedido = { ...(deTodos ? { id: definicao.id } : { documento }), ...(doc.periodo ? { ajustes: { periodo, comparar } } : {}) };
  const pronto = deTodos || !problemas.length || abreParaEla(doc, existe);
  const consulta = useInfiniteQuery({
    queryKey: [CHAVE_DOS_RELATORIOS, "ver", empresaId, JSON.stringify(pedido)], enabled: pronto && (!deTodos || lista.isFetched), initialPageParam: 1, retry: false, staleTime: 60_000, refetchOnWindowFocus: false,
    queryFn: ({ pageParam }) => gerarRelatorio(empresaId, pedido, { pagina: pageParam }), getNextPageParam: (/** @type {any} */ u) => (u.pagina < u.paginas ? u.pagina + 1 : undefined),
  });
  const primeira = consulta.data?.pages[0] ?? null;
  const resultado = primeira ? { ...primeira, linhas: consulta.data?.pages.flatMap((/** @type {any} */ p) => p.linhas) ?? [] } : null;

  const levar = async (/** @type {"csv"|"xlsx"|"imprimir"} */ como) => {
    setSaindo(como);
    try {
      if (como === "imprimir") {
        const r = await gerarParaImprimir(empresaId, pedido);
        if (r.linhas_no_total > LINHAS_PARA_IMPRIMIR) await avisar(t("reports.grandeParaImprimir", "São muitas linhas para imprimir"), t("reports.useAPlanilha", "Baixe a planilha, que leva todas, ou escolha um período menor."));
        else setFolha({ r, em: new Date().toISOString() });
      } else {
        const { tipo, bytes } = await baixarRelatorio(empresaId, pedido, como);
        baixarArquivo(`${nomeDoArquivo(doc.nome)}-${primeira?.hoje ?? ""}.${como}`, tipo, bytes);
      }
    } catch (e) {
      await avisar(t("reports.naoSaiu", "Não deu para gerar"), fraseDaRecusa(e, semInternet()));
    } finally {
      setSaindo(null);
    }
  };
  const fim = useCallback(() => setFolha(null), []);
  const impressao = folha ? <Folha nome={doc.nome} {...folha} onFim={fim} /> : null;
  const semDependentes = !doc.colunas.some((/** @type {any} */ c) => c.anterior !== undefined || c.variacao !== undefined);
  // Com uma data só não há dúvida; com mais de uma, o período diz por qual ele vale.
  const porData = periodo && periodoDo(doc, existe).datas.length > 1 ? String(dataDoPeriodo(existe.fontes[doc.fonte], periodo)?.nome ?? "") : "";
  return {
    porData, pronto, deTodos, comPeriodo: Boolean(doc.periodo), periodo, comparar, ordem: deTodos ? null : ordem ?? doc.ordenar[0] ?? null, mudar, consulta, resultado, saindo, levar, impressao, semDependentes: !deTodos && semDependentes,
    podeComparar: deTodos ? Boolean(doc.comparar) : daParaComparar(doc, existe) && (Boolean(doc.comparar) || doc.indicadores.length > 0),
    ordenaveis: deTodos || doc.subtotais ? [] : opcoesDeOrdem(doc, existe).map((o) => o.value),
  };
}
/** @typedef {ReturnType<typeof useVerRelatorio>} OQueSeVe */

/** @param {{ nome: string, r: any, em: string, onFim: () => void }} props */
function Folha({ nome, r, em, onFim }) {
  const colunas = colunasNaTela(r.colunas);
  const escrever = textosDaLinha(colunas);
  const linhas = [...r.linhas, ...(r.total ? [r.total] : [])].map(escrever);
  return (
    <ImpressaoCadastroBase1
      titulo={nome} modo="lista" geradoEm={em} onFim={onFim} filtrosTexto={[r.dados, diasDoRelatorio(r), ...notasDoRelatorio(r)].filter(Boolean).join(" · ")} registro={null}
      colunas={colunas.map((c) => ({ id: c.id, label: c.nome }))} linhas={linhas} getFieldValue={(/** @type {string[]} */ l, id) => l[colunas.findIndex((c) => c.id === id)]}
    />
  );
}

/** @param {{ mesa: import("./useMesaDoRelatorio").MesaDoRelatorio, ver: OQueSeVe }} props */
export default function AbaVer({ mesa, ver }) {
  const { consulta, resultado } = ver;
  if (!ver.pronto) return <div className="mk-studio__cartao" data-testid="relatorio-falta"><Nota>{mesa.problemas[0].mensagem}</Nota></div>;
  const ordenar = (/** @type {string} */ coluna) => ver.mudar({ ordem: { coluna, sentido: ver.ordem?.coluna === coluna && ver.ordem.sentido === "decresce" ? "cresce" : "decresce" } });
  const faltam = resultado ? resultado.linhas_no_total - resultado.linhas.length : 0;
  const naoVeio = consulta.isFetchNextPageError && !consulta.isFetchingNextPage;
  return (
    <div className="mk-rel__ver">
      {ver.deTodos ? <Nota>{t("reports.vendoODeTodos", "Este é o que todos abrem. O rascunho já mudou e está em Montar; publique para valer para todos.")}</Nota> : null}
      {ver.comPeriodo ? (
        <div className="mk-rel__pilulas">
          <PilulaDePeriodo periodo={ver.periodo} data={ver.porData} onChange={(periodo) => ver.mudar({ periodo })} />
          {ver.podeComparar ? <PilulaDeComparacao comparar={ver.comparar} podeNao={ver.semDependentes} onChange={(comparar) => ver.mudar({ comparar })} /> : null}
          {resultado?.periodo ? <small>{diasDoRelatorio(resultado)}</small> : null}
        </div>
      ) : null}
      {consulta.error && !resultado ? (
        <div className="mk-studio__cartao" role="alert"><Nota>{fraseDaRecusa(consulta.error, semInternet())}</Nota><div className="mk-studio__acoes"><Botao rotulo={t("common.tentarNovamente", "Tentar novamente")} onClick={() => void consulta.refetch()} /></div></div>
      ) : !resultado ? <div className="mk-studio__cartao" role="status"><Nota>{t("reports.fazendoAsContas", "Fazendo as contas…")}</Nota></div> : (
        <>
          <CartoesDeIndicadores indicadores={resultado.indicadores} />
          {resultado.escondidas ? <Nota>{t("reports.colunasEscondidas", { one: "{{count}} coluna não aparece porque você não vê esses dados.", other: "{{count}} colunas não aparecem porque você não vê esses dados." }, { count: resultado.escondidas })}</Nota> : null}
          {resultado.grafico ? <GraficoDoRelatorio grafico={resultado.grafico} colunas={resultado.colunas} /> : null}
          <div className="b1-tabela b1-tabela--solta mk-rel__tabela" data-testid="relatorio-tabela">
            <TabelaDoRelatorio colunas={resultado.colunas} linhas={resultado.linhas} total={resultado.total} ordem={ver.ordem} aoOrdenar={ordenar} ordenaveis={ver.ordenaveis} destaques={resultado.destaques} />
            <div className="mk-rel__pe">
              <span>{t("reports.nLinhas", { one: "{{linhas}} linha", other: "{{linhas}} linhas" }, { count: resultado.linhas_no_total, linhas: numeroNaTela(resultado.linhas_no_total) })}, {t("reports.deNRegistros", { one: "de {{registros}} registro", other: "de {{registros}} registros" }, { count: resultado.registros, registros: numeroNaTela(resultado.registros) })}{resultado.cortadas ? ` · ${t("reports.linhasForaDoLimite", "{{n}} linhas a mais ficaram de fora; o total é de todas", { n: numeroNaTela(resultado.cortadas) })}` : ""}</span>
              {faltam > 0 && naoVeio ? <span role="alert">{t("reports.maisNaoVeio", "As outras linhas não vieram. {{motivo}}", { motivo: fraseDaRecusa(consulta.error, semInternet()) })}</span> : null}
              {faltam > 0 ? <Botao rotulo={consulta.isFetchingNextPage ? t("common.carregando", "Carregando…") : naoVeio ? t("common.tentarNovamente", "Tentar novamente") : t("reports.mostrarMais", "Mostrar mais")} onClick={() => void consulta.fetchNextPage()} disabled={consulta.isFetchingNextPage} testId="relatorio-mais" /> : null}
            </div>
          </div>
          <NotasDoRelatorio resultado={resultado} />
        </>
      )}
      {ver.impressao}
    </div>
  );
}
