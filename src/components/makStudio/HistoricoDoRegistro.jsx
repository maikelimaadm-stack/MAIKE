import React, { useState } from "react";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Botao, Cartao, Linha, Linhas, Nota } from "./PecasDoStudio";
import { passoNaTela } from "@/domain/makStudio/historico";
import { CHAVE_DO_USO, historicoDoRegistro } from "@/services/usoDoStudioService";
import { t } from "@/lib/i18n";

/** De cada passo, quantas mudanças aparecem antes do "e mais". */
const LINHAS = 12;

/**
 * Quem criou, mudou, confirmou, aprovou… e quando. Só pergunta ao servidor quando a pessoa pede para ver.
 * @param {{ modulo: import("@/services/usoDoStudioService").Disponivel, quem: import("@/services/usoDoStudioService").Quem, registro: any, online: boolean }} props
 */
export default function HistoricoDoRegistro({ modulo, quem, registro, online }) {
  const [ver, setVer] = useState(false);
  const { data, isError, isFetching, hasNextPage, fetchNextPage, refetch } = useInfiniteQuery({
    queryKey: [CHAVE_DO_USO, "historico", registro.id, registro.versao],
    queryFn: ({ pageParam }) => historicoDoRegistro({ modulo_id: modulo.id, empresa_id: quem.empresa_id, ambiente: quem.ambiente, registro_id: registro.id, cursor: pageParam }),
    initialPageParam: /** @type {string|null} */ (null), getNextPageParam: (/** @type {any} */ p) => p.proximo, enabled: ver && online, staleTime: 0, retry: false,
  });
  const passos = (data?.pages ?? []).flatMap((p) => p.passos).map((p) => passoNaTela(modulo.documento, p));
  return (
    <Cartao titulo={t("studio.historico", "Histórico")} testId="uso-historico" acao={<Botao rotulo={ver ? t("studio.esconder", "Esconder") : t("studio.verHistorico", "Ver o histórico")} onClick={() => setVer(!ver)} testId="uso-ver-historico" />}>
      {!ver ? null : (
        <>
          {passos.length ? (
            <Linhas>
              {passos.map(({ id, titulo, quando, linhas }) => (
                <Linha key={id} testId="uso-passo" nome={titulo} detalhe={(
                  <>
                    {quando}
                    {linhas.slice(0, LINHAS).map((x, i) => <React.Fragment key={i}><br />{x}</React.Fragment>)}
                    {linhas.length > LINHAS ? <><br />{t("studio.eMaisQuantos", "e mais {{quantidade}}", { quantidade: linhas.length - LINHAS })}</> : null}
                  </>
                )} />
              ))}
            </Linhas>
          ) : null}
          {!online ? <Nota>{t("studio.historicoSemInternet", "O histórico só aparece com internet.")}</Nota>
            : isFetching ? <Nota>{t("common.carregando", "Carregando…")}</Nota>
              : isError ? <><Nota>{t("studio.historicoNaoVeio", "Não deu para trazer o histórico. Confira a internet e tente de novo.")}</Nota><Botao rotulo={t("common.tentarNovamente", "Tentar novamente")} onClick={() => void refetch()} /></>
                : hasNextPage ? <Botao rotulo={t("studio.verMais", "Ver mais")} onClick={() => void fetchNextPage()} testId="uso-historico-mais" /> : null}
        </>
      )}
    </Cartao>
  );
}
