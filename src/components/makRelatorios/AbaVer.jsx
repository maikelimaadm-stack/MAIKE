import React, { useCallback, useState } from "react";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import ImpressaoCadastroBase1 from "@/components/cadastro/base1/ImpressaoCadastroBase1";
import { Botao, Nota } from "@/components/makStudio/PecasDoStudio";
import GraficoDoRelatorio from "./GraficoDoRelatorio";
import JanelaDosRegistros from "./JanelaDosRegistros";
import { useAbrirRegistro } from "./useAbrirRegistro";
import { MUDANDO, useSemMisturar } from "./useSemMisturar";
import PilulaSoDe, { useNomesDoRecorte } from "./PilulaSoDe";
import { separaPor } from "./SoDeUm";
import { CartoesDeIndicadores, NotasDoRelatorio, PilulaDeComparacao, PilulaDePeriodo } from "./PecasDoRelatorio";
import TabelaDoRelatorio, { textosDaLinha } from "./TabelaDoRelatorio";
import { CHAVE_DOS_RELATORIOS, semInternet } from "./useMesaDoRelatorio";
import { daParaComparar, fonteDo, opcoesDeOrdem, periodoDo } from "@/domain/makRelatorios/editor";
import { periodoNaTela } from "@/domain/makRelatorios/palavras";
import { colunasNaTela, notasDoRelatorio } from "@/domain/makRelatorios/valores";
import { LINHAS_PARA_IMPRIMIR, baixarRelatorio, fraseDaRecusa, gerarParaImprimir, gerarRelatorio, listarRelatorios } from "@/services/makRelatoriosService";
import { podeImprimirEExportar } from "@/lib/nativo/imprimirEExportar";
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

const SEM_RECORTE = Object.freeze(/** @type {Record<string, string>} */ ({}));
/** Abre para ela? O que ela não vê sai das colunas e dos indicadores, como o servidor faz; a falta de outra coisa impede. @param {any} doc @param {any} existe */
const abreParaEla = (doc, existe) => { const { ok, guardavel } = conferirRelatorio(doc, { existe, daTela: true }); return ok || (guardavel && conferirRelatorio(paraQuemAbre(doc, existe).doc, { existe, daTela: true }).ok); };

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
  const [escolhido, setEscolhido] = useState(/** @type {{ de: string, periodo?: any, comparar?: string|null, ordem?: any, recorte?: Record<string, string> }} */ ({ de: "" }));
  const [saindo, setSaindo] = useState(/** @type {null|"csv"|"xlsx"|"imprimir"} */ (null));
  const [folha, setFolha] = useState(/** @type {any} */ (null));
  const base = JSON.stringify([doc.periodo, doc.comparar, doc.ordenar, doc.fonte, doc.recorte]);
  // A escolha feita ao ver vale enquanto o relatório é o mesmo: mudou em Montar, volta ao que ele diz.
  const { periodo = doc.periodo, comparar = doc.comparar, ordem = null, recorte: pedida = SEM_RECORTE } = escolhido.de === base ? escolhido : {};
  const mudar = (/** @type {any} */ o) => setEscolhido({ periodo, comparar, ordem, recorte: pedida, ...o, de: base });
  // Só soma ao que o relatório já separa, e só pelo que todos os números dele aceitam. O publicado à parte do rascunho não diz por quê se separa.
  const soDe = deTodos ? [] : separaPor((fonteDo(doc, existe)?.campos ?? []).filter((/** @type {any} */ c) => c.cadastro).map((/** @type {any} */ c) => c.id))
    .filter((c) => !(c in (doc.recorte ?? {})) && doc.indicadores.every((/** @type {string} */ i) => existe.indicadores[i]?.recortes.includes(c) ?? true));
  const recorte = Object.fromEntries(Object.entries(pedida).filter(([c]) => soDe.includes(c)));
  const nomes = useNomesDoRecorte(empresaId, recorte);
  const ajustes = { ...(doc.periodo ? { periodo, comparar } : {}), ...(Object.keys(recorte).length ? { recorte: { ...doc.recorte, ...recorte } } : {}) };
  const documento = ordem ? { ...doc, ordenar: [ordem] } : doc;
  const pedido = { ...(deTodos ? { id: definicao.id } : { documento }), ...(Object.keys(ajustes).length ? { ajustes } : {}) };
  const pronto = deTodos || !problemas.length || abreParaEla(doc, existe);
  const consulta = useInfiniteQuery({
    queryKey: [CHAVE_DOS_RELATORIOS, "ver", empresaId, JSON.stringify(pedido)], enabled: pronto && (!deTodos || lista.isSuccess), initialPageParam: 1, retry: false, staleTime: 60_000, refetchOnWindowFocus: true,
    queryFn: ({ pageParam }) => gerarRelatorio(empresaId, pedido, { pagina: pageParam }), getNextPageParam: (/** @type {any} */ u) => (u.pagina < u.paginas ? u.pagina + 1 : undefined),
  });
  const { misturado, reler } = useSemMisturar(consulta);
  const primeira = consulta.data?.pages[0] ?? null;
  const resultado = primeira ? { ...primeira, linhas: consulta.data?.pages.flatMap((/** @type {any} */ p) => p.linhas) ?? [] } : null;

  /** `linha`: só os registros dela. */
  const levar = async (/** @type {"csv"|"xlsx"|"imprimir"} */ como, /** @type {null|import("./TabelaDoRelatorio").QualLinha} */ linha = null) => {
    setSaindo(como);
    try {
      if (como === "imprimir") {
        const r = await gerarParaImprimir(empresaId, pedido);
        if (r.linhas_no_total > LINHAS_PARA_IMPRIMIR) await avisar(t("reports.grandeParaImprimir", "São muitas linhas para imprimir"), t("reports.useAPlanilha", "Baixe a planilha, que leva todas, ou escolha um período menor."));
        else setFolha({ r, em: new Date().toISOString() });
      } else {
        const { tipo, bytes } = await baixarRelatorio(empresaId, linha ? { ...pedido, dentro: linha.dentro } : pedido, como);
        baixarArquivo(`${nomeDoArquivo([doc.nome, nomes, linha?.nome].filter(Boolean).join(" "))}-${primeira?.hoje ?? ""}.${como}`, tipo, bytes);
      }
    } catch (e) {
      await avisar(t("reports.naoSaiu", "Não deu para gerar"), fraseDaRecusa(e, semInternet()));
    } finally {
      setSaindo(null);
    }
  };
  const fim = useCallback(() => setFolha(null), []);
  const impressao = folha ? <Folha nome={doc.nome} soDe={nomes} {...folha} onFim={fim} /> : null;
  const semDependentes = !doc.colunas.some((/** @type {any} */ c) => c.anterior !== undefined || c.variacao !== undefined);
  // Com uma data só não há dúvida; com mais de uma, o período diz por qual ele vale.
  const porData = periodo && periodoDo(doc, existe).datas.length > 1 ? String(dataDoPeriodo(existe.fontes[doc.fonte], periodo)?.nome ?? "") : "";
  return {
    pedido, porData, pronto, deTodos, soDe, recorte, nomes, empresaId, comPeriodo: Boolean(doc.periodo), periodo, comparar, ordem: deTodos ? null : ordem ?? doc.ordenar[0] ?? null, mudar, consulta, resultado, erro: consulta.error ?? (deTodos ? lista.error : null), reler: () => { if (deTodos && lista.isError) void lista.refetch(); else reler(); }, misturado, saindo, levar, impressao, semDependentes: !deTodos && semDependentes,
    podeComparar: deTodos ? Boolean(doc.comparar) : daParaComparar(doc, existe) && (Boolean(doc.comparar) || doc.indicadores.length > 0),
    ordenaveis: deTodos || doc.subtotais ? [] : opcoesDeOrdem(doc, existe).map((o) => o.value),
  };
}
/** @typedef {ReturnType<typeof useVerRelatorio>} OQueSeVe */

/** @param {{ nome: string, soDe: string, r: any, em: string, onFim: () => void }} props */
function Folha({ nome, soDe, r, em, onFim }) {
  const colunas = colunasNaTela(r.colunas);
  const escrever = textosDaLinha(colunas, r.colunas);
  const linhas = [...r.linhas, ...(r.total ? [r.total] : [])].map(escrever);
  return (
    <ImpressaoCadastroBase1
      titulo={nome} modo="lista" geradoEm={em} onFim={onFim} filtrosTexto={[r.dados, soDe, diasDoRelatorio(r), ...notasDoRelatorio(r)].filter(Boolean).join(" · ")} registro={null}
      colunas={colunas.map((c) => ({ id: c.id, label: c.nome }))} linhas={linhas} getFieldValue={(/** @type {string[]} */ l, id) => l[colunas.findIndex((c) => c.id === id)]}
      antes={r.indicadores.length || r.grafico ? <div className="mk-pnl"><CartoesDeIndicadores indicadores={r.indicadores} />{r.grafico ? <GraficoDoRelatorio grafico={r.grafico} colunas={r.colunas} /> : null}</div> : null}
    />
  );
}

/** @param {{ mesa: import("./useMesaDoRelatorio").MesaDoRelatorio, ver: OQueSeVe }} props */
export default function AbaVer({ mesa, ver }) {
  const { consulta, resultado } = ver;
  const [linha, setLinha] = useState(/** @type {null|import("./TabelaDoRelatorio").QualLinha} */ (null));
  const abrirRegistro = useAbrirRegistro({ empresaId: ver.empresaId, pendente: mesa.pendente, tipo: resultado?.registro_tipo });
  // A linha agrupada mostra os registros dela; a da lista já é um registro, e abre a tela dele.
  const abrirLinha = resultado && "registro_tipo" in resultado ? abrirRegistro && ((/** @type {any} */ l) => void abrirRegistro(l.registro)) : setLinha;
  if (!ver.pronto) return <div className="mk-studio__cartao" data-testid="relatorio-falta"><Nota>{mesa.problemas[0].mensagem}</Nota></div>;
  const ordenar = (/** @type {string} */ coluna) => ver.mudar({ ordem: { coluna, sentido: ver.ordem?.coluna === coluna && ver.ordem.sentido === "decresce" ? "cresce" : "decresce" } });
  const faltam = resultado ? resultado.linhas_no_total - resultado.linhas.length : 0;
  const naoVeio = consulta.isFetchNextPageError && !consulta.isFetchingNextPage;
  // Atualizar que falha não pode deixar os números de antes passarem por novos.
  const deAntes = consulta.isRefetchError && !consulta.isFetching;
  return (
    <div className="mk-rel__ver">
      {ver.deTodos ? <Nota>{t("reports.vendoODeTodos", "Este é o que todos abrem. O rascunho já mudou e está em Montar; publique para valer para todos.")}</Nota> : null}
      {ver.comPeriodo || ver.soDe.length ? (
        <div className="mk-rel__pilulas">
          {ver.comPeriodo ? <PilulaDePeriodo periodo={ver.periodo} data={ver.porData} onChange={(periodo) => ver.mudar({ periodo })} /> : null}
          {ver.comPeriodo && ver.podeComparar ? <PilulaDeComparacao comparar={ver.comparar} podeNao={ver.semDependentes} onChange={(comparar) => ver.mudar({ comparar })} /> : null}
          {ver.soDe.length ? <PilulaSoDe aceitos={ver.soDe} recorte={ver.recorte} nomes={ver.nomes} empresaId={ver.empresaId} onChange={(recorte) => ver.mudar({ recorte })} /> : null}
          {resultado?.periodo ? <small>{diasDoRelatorio(resultado)}</small> : null}
        </div>
      ) : null}
      {ver.erro && !resultado ? (
        <div className="mk-studio__cartao" role="alert"><Nota>{fraseDaRecusa(ver.erro, semInternet())}</Nota><div className="mk-studio__acoes"><Botao rotulo={t("common.tentarNovamente", "Tentar novamente")} onClick={ver.reler} /></div></div>
      ) : !resultado ? <div className="mk-studio__cartao" role="status"><Nota>{t("reports.fazendoAsContas", "Fazendo as contas…")}</Nota></div> : (
        <>
          <CartoesDeIndicadores indicadores={resultado.indicadores} />
          {resultado.escondidas ? <Nota>{t("reports.colunasEscondidas", { one: "{{count}} coluna não aparece: o campo saiu, ou você não vê esses dados.", other: "{{count}} colunas não aparecem: os campos saíram, ou você não vê esses dados." }, { count: resultado.escondidas })}</Nota> : null}
          {resultado.grafico ? <GraficoDoRelatorio grafico={resultado.grafico} colunas={resultado.colunas} aoAbrirLinha={setLinha} /> : null}
          <div className="b1-tabela b1-tabela--solta mk-rel__tabela" data-testid="relatorio-tabela">
            <TabelaDoRelatorio colunas={resultado.colunas} linhas={resultado.linhas} total={resultado.total} ordem={ver.ordem} aoOrdenar={ordenar} ordenaveis={ver.ordenaveis} destaques={resultado.destaques} aoAbrirLinha={abrirLinha} />
            <div className="mk-rel__pe">
              <span>{t("reports.nLinhas", { one: "{{linhas}} linha", other: "{{linhas}} linhas" }, { count: resultado.so_linhas ?? resultado.linhas_no_total, linhas: numeroNaTela(resultado.so_linhas ?? resultado.linhas_no_total) })}, {t("reports.deNRegistros", { one: "de {{registros}} registro", other: "de {{registros}} registros" }, { count: resultado.registros, registros: numeroNaTela(resultado.registros) })}{resultado.cortadas ? ` · ${t("reports.linhasForaDoLimite", "{{n}} linhas a mais ficaram de fora; o total é de todas", { n: numeroNaTela(resultado.cortadas) })}` : ""}</span>
              {faltam > 0 && naoVeio ? <span role="alert">{t("reports.maisNaoVeio", "As outras linhas não vieram. {{motivo}}", { motivo: fraseDaRecusa(consulta.error, semInternet()) })}</span> : null}
              {deAntes ? <span role="alert">{t("reports.numerosDeAntes", "Não deu para atualizar: estes números são os de antes. {{motivo}}", { motivo: fraseDaRecusa(consulta.error, semInternet()) })}</span> : ver.misturado ? <span role="alert">{MUDANDO()}</span> : null}
              <span className="mk-rel__pe-acoes">
                {faltam > 0 ? <Botao rotulo={consulta.isFetchingNextPage ? t("common.carregando", "Carregando…") : naoVeio ? t("common.tentarNovamente", "Tentar novamente") : t("reports.mostrarMais", "Mostrar mais")} onClick={() => void consulta.fetchNextPage()} disabled={consulta.isFetchingNextPage} testId="relatorio-mais" /> : null}
                <Botao rotulo={consulta.isRefetching && !consulta.isFetchingNextPage ? t("reports.atualizando", "Atualizando…") : t("common.atualizar", "Atualizar")} onClick={ver.reler} disabled={consulta.isFetching} />
              </span>
            </div>
          </div>
          <NotasDoRelatorio resultado={resultado} />
        </>
      )}
      {ver.impressao}
      {linha ? <JanelaDosRegistros empresaId={ver.empresaId} pedido={ver.pedido} marca={resultado?.marca} linha={linha} pendente={mesa.pendente} baixar={podeImprimirEExportar() ? () => void ver.levar("xlsx", linha) : null} saindo={Boolean(ver.saindo)} aoFechar={() => setLinha(null)} /> : null}
    </div>
  );
}
