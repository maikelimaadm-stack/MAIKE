import React from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { Botao, Nota } from "@/components/makStudio/PecasDoStudio";
import TabelaDoRelatorio from "./TabelaDoRelatorio";
import { useAbrirRegistro } from "./useAbrirRegistro";
import { MUDANDO, useSemMisturar } from "./useSemMisturar";
import { CHAVE_DOS_RELATORIOS, semInternet } from "./useMesaDoRelatorio";
import { fraseDaRecusa, gerarRelatorio } from "@/services/makRelatoriosService";
import { numeroNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";

/**
 * Os registros que formam uma linha do relatório (D-PROD-852), com a mesma permissão e o mesmo período dele.
 * @param {{ empresaId: string, pedido: any, marca?: string, linha: import("./TabelaDoRelatorio").QualLinha, pendente: boolean, baixar: null|(() => void), saindo: boolean, aoFechar: () => void }} props `baixar`: a planilha só destes registros; `marca`: a das contas do relatório, para a linha não mostrar registros de antes dele
 */
export default function JanelaDosRegistros({ empresaId, pedido, marca, linha, pendente, baixar, saindo, aoFechar }) {
  const consulta = useInfiniteQuery({
    queryKey: [CHAVE_DOS_RELATORIOS, "registros", empresaId, JSON.stringify([pedido, linha.dentro]), marca ?? ""], initialPageParam: 1, retry: false, staleTime: 60_000,
    queryFn: ({ pageParam }) => gerarRelatorio(empresaId, { ...pedido, dentro: linha.dentro }, { pagina: pageParam }), getNextPageParam: (/** @type {any} */ u) => (u.pagina < u.paginas ? u.pagina + 1 : undefined),
  });
  const { misturado } = useSemMisturar(consulta);
  const r = consulta.data?.pages[0] ?? null;
  const abrirRegistro = useAbrirRegistro({ empresaId, pendente, tipo: r?.registro_tipo });
  const linhas = consulta.data?.pages.flatMap((/** @type {any} */ p) => p.linhas) ?? [];
  return (
    <B1Janela aberto onFechar={aoFechar} titulo={linha.nome || t("reports.naoInformado", "Não informado")} testId="relatorio-janela-registros" rodape={<>{baixar && !linha.separa ? <button type="button" className="tb-btn tb-btn-gray" onClick={baixar} disabled={!r || saindo}>{saindo ? t("reports.baixando", "Baixando…") : t("reports.baixar", "Baixar")}</button> : null}<button type="button" className="tb-btn tb-btn-green" onClick={aoFechar}>{t("common.fechar", "Fechar")}</button></>}>
      {consulta.error && !r ? (
        <div role="alert"><Nota>{fraseDaRecusa(consulta.error, semInternet())}</Nota><Botao rotulo={t("common.tentarNovamente", "Tentar novamente")} onClick={() => void consulta.refetch()} /></div>
      ) : !r ? <Nota>{t("common.carregando", "Carregando…")}</Nota> : (
        <>
          <Nota>{linha.separa ? t("reports.registrosDoPonto", { one: "{{dados}}: {{registros}} registro.", other: "{{dados}}: {{registros}} registros." }, { count: r.registros, dados: r.dados, registros: numeroNaTela(r.registros) }) : t("reports.registrosDaLinha", { one: "{{dados}}: {{registros}} registro forma esta linha.", other: "{{dados}}: {{registros}} registros formam esta linha." }, { count: r.registros, dados: r.dados, registros: numeroNaTela(r.registros) })}</Nota>
          <div className="b1-tabela b1-tabela--solta mk-rel__tabela"><TabelaDoRelatorio colunas={r.colunas} linhas={linhas} total={linha.separa ? null : r.total} aoAbrirLinha={abrirRegistro && ((l) => { if (l.registro) void abrirRegistro(l.registro); })} /></div>
          {consulta.isFetchNextPageError ? <p role="alert" className="mg-b1-field-msg">{fraseDaRecusa(consulta.error, semInternet())}</p> : null}
          {misturado ? <p role="alert" className="mg-b1-field-msg">{MUDANDO()}</p> : null}
          {consulta.hasNextPage ? <Botao rotulo={consulta.isFetchingNextPage ? t("common.carregando", "Carregando…") : t("reports.mostrarMais", "Mostrar mais")} onClick={() => void consulta.fetchNextPage()} disabled={consulta.isFetchingNextPage} /> : null}
        </>
      )}
    </B1Janela>
  );
}
