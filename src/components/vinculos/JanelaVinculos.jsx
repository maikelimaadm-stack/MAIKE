import React, { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { getApiErrorMessage } from "@/apis/_core/ApiError";
import B1Janela from "@/components/cadastro/base1/B1Janela";
import { useCelular } from "@/components/common/MobileSheet";
import { ICONE_DO_CONTROLE } from "@/lib/icones/iconesDoSistema";
import { destinoDoVinculo, linhaDoVinculo, nomeDoGrupo, nomeNoTitulo, resumoDosVinculos } from "@/lib/vinculos/textosDosVinculos";
import { lerMaisDoGrupo, lerVinculos } from "@/services/vinculosService";
import { t } from "@/lib/i18n";

const Seguinte = ICONE_DO_CONTROLE.seguinte.web;
/** Quanto a primeira leitura traz de cada grupo e quanto cada "Mostrar mais" busca (D-PROD-770). */
const POR_PAGINA = 50;

/**
 * D-PROD-771 — a janela Vínculos: o que usa um registro e por isso não deixa excluí-lo, em grupos, como na imagem
 * aprovada em 22/12/2026. Tocar numa linha que tem tela própria leva ao registro. Só leitura, sempre lida agora.
 * @param {{
 *   alvo: import('@/lib/vinculos/vinculosBus').AlvoDosVinculos | null,
 *   empresaId: string | null,
 *   nomeDaEmpresa?: (id: string) => string,
 *   onFechar: () => void,
 *   onAbrir: (destino: NonNullable<ReturnType<typeof destinoDoVinculo>>) => void,
 * }} props
 */
export default function JanelaVinculos({ alvo, empresaId, nomeDaEmpresa = () => "", onFechar, onAbrir }) {
  const celular = useCelular();
  const consulta = useQuery({
    queryKey: ["vinculos", alvo?.entidade, alvo?.id],
    queryFn: () => lerVinculos(String(alvo?.entidade), String(alvo?.id)),
    enabled: Boolean(alvo),
    staleTime: 0,
    gcTime: 0,
    retry: 1,
  });
  const v = consulta.data ?? null;
  const nome = alvo ? nomeNoTitulo(alvo.entidade, v?.nome || alvo.nome) : "";
  const resumo = v ? resumoDosVinculos(v) : null;
  const titulo = t("common.vinculos", "Vínculos");

  return (
    <B1Janela
      aberto={Boolean(alvo)}
      onFechar={onFechar}
      titulo={
        celular ? (
          <span className="block min-w-0">
            {titulo}
            {nome ? <span className="block truncate text-[13px] font-normal text-[var(--ds-texto-2)]">{nome}</span> : null}
          </span>
        ) : nome ? `${titulo} — ${nome}` : titulo
      }
      testId="janela-vinculos"
      className={celular ? "b1-janela--tela-cheia" : ""}
      contentProps={{ className: celular ? "b1-janela__camada--tela-cheia" : "" }}
    >
      <div className="min-w-0 text-[13px] text-[var(--ds-texto)]" data-testid="vinculos">
        {!v && consulta.fetchStatus === "paused" ? (
          <p role="status" data-testid="vinculos-sem-internet">{t("common.vincSemInternet", "Os vínculos aparecem com internet. Conecte e abra de novo.")}</p>
        ) : consulta.isError ? (
          <div role="alert" data-testid="vinculos-erro">
            <p>{getApiErrorMessage(consulta.error, t("common.vincErroAoLer", "Não foi possível ler os vínculos agora."))}</p>
            <button type="button" className="tb-btn tb-btn-gray mt-3" onClick={() => void consulta.refetch()} disabled={consulta.isFetching}>
              {t("common.tentarNovamente", "Tentar novamente")}
            </button>
          </div>
        ) : !v ? (
          <p role="status">{t("common.carregando", "Carregando…")}</p>
        ) : null}
        {resumo ? (
          <div data-testid="vinculos-resumo">
            <p>{resumo.frase}</p>
            {resumo.apoio ? <p className="mt-0.5 text-[var(--ds-texto-2)]">{resumo.apoio}</p> : null}
          </div>
        ) : null}
        {v
          ? v.grupos.filter((g) => g.total > 0).map((g) => (
              <Grupo key={g.chave} grupo={g} entidade={v.entidade} id={v.id} empresaId={empresaId} nomeDaEmpresa={nomeDaEmpresa} onAbrir={onAbrir} />
            ))
          : null}
      </div>
    </B1Janela>
  );
}

/**
 * Um grupo: o nome e a quantidade em cima; as linhas na lista agrupada do sistema (D-PROD-568); no fim, "Mostrar mais".
 * Sem permissão para ver aquele módulo o servidor manda só a quantidade.
 * @param {{
 *   grupo: import('@/services/vinculosService').GrupoDeVinculos, entidade: string, id: string, empresaId: string | null,
 *   nomeDaEmpresa: (id: string) => string, onAbrir: (destino: NonNullable<ReturnType<typeof destinoDoVinculo>>) => void,
 * }} props
 */
function Grupo({ grupo, entidade, id, empresaId, nomeDaEmpresa, onAbrir }) {
  const [mais, setMais] = useState(/** @type {{ itens: any[], cursor: string | null }} */ ({ itens: [], cursor: grupo.proximo_cursor }));
  const [lendo, setLendo] = useState(false);
  const [erro, setErro] = useState("");
  const itens = [...grupo.itens, ...mais.itens];
  const faltam = Math.min(POR_PAGINA, Math.max(0, grupo.total - itens.length));

  const mostrarMais = async () => {
    if (lendo || !mais.cursor) return;
    setLendo(true);
    setErro("");
    try {
      const r = await lerMaisDoGrupo(entidade, id, grupo.chave, mais.cursor);
      setMais((m) => ({ itens: [...m.itens, ...r.itens], cursor: r.proximo_cursor }));
    } catch (e) {
      setErro(getApiErrorMessage(e, t("common.vincErroAoLer", "Não foi possível ler os vínculos agora.")));
    } finally {
      setLendo(false);
    }
  };

  return (
    <section className="mt-4" data-testid={`vinculos-grupo-${grupo.chave}`}>
      <h3 className="mb-1.5 flex justify-between gap-3 px-3 text-[13px] font-normal text-[var(--ds-texto-2)]">
        <span className="min-w-0">{nomeDoGrupo(grupo)}</span>
        <span className="tabular-nums">{grupo.total}</span>
      </h3>
      <ul className="divide-y divide-[var(--ds-linha)] rounded-[var(--ds-r-menu)] bg-[var(--ds-bg)] px-3">
        {itens.map((item) => (
          <li key={item.id}>
            <Linha item={item} entidade={entidade} empresaId={empresaId} nomeDaEmpresa={nomeDaEmpresa} onAbrir={onAbrir} />
          </li>
        ))}
        {!grupo.detalhes ? (
          <li className="py-3 text-[var(--ds-texto-2)]">{t("common.vincSemPermissao", "Você não tem acesso a estes registros. Aqui aparece só a quantidade.")}</li>
        ) : null}
        {mais.cursor && faltam > 0 ? (
          <li>
            <button type="button" className="flex min-h-11 w-full items-center justify-center font-medium" onClick={() => void mostrarMais()} disabled={lendo} data-testid={`vinculos-mais-${grupo.chave}`}>
              {lendo ? t("common.carregando", "Carregando…") : t("common.vincMostrarMais", "Mostrar mais {{n}}", { n: faltam })}
            </button>
          </li>
        ) : null}
      </ul>
      {erro ? <p role="alert" className="mt-1 px-3 text-[12px] text-[var(--ds-erro)]">{erro}</p> : null}
    </section>
  );
}

/** @param {{ item: any, entidade: string, empresaId: string | null, nomeDaEmpresa: (id: string) => string, onAbrir: (destino: NonNullable<ReturnType<typeof destinoDoVinculo>>) => void }} props */
function Linha({ item, entidade, empresaId, nomeDaEmpresa, onAbrir }) {
  const l = linhaDoVinculo(item, entidade);
  const destino = destinoDoVinculo(item, empresaId);
  // Registro de outra fazenda: a linha diz qual é, porque daqui não se abre.
  const outra = item.empresa_id && empresaId && String(item.empresa_id) !== String(empresaId) ? nomeDaEmpresa(String(item.empresa_id)) : "";
  const apoio = [l.apoio, outra].filter(Boolean).join(" · ");
  const partes = (
    <>
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{l.titulo}</span>
        {apoio ? <span className="block truncate text-[12px] text-[var(--ds-texto-2)]">{apoio}</span> : null}
      </span>
      {l.valor || l.lado ? (
        <span className="max-w-[45%] shrink-0 text-right">
          {l.valor ? <span className="block font-semibold tabular-nums">{l.valor}</span> : null}
          {l.lado ? <span className="block truncate text-[12px] text-[var(--ds-texto-2)]">{l.lado}</span> : null}
        </span>
      ) : null}
      {destino ? <Seguinte className="h-4 w-4 shrink-0 text-[var(--ds-texto-2)]" aria-hidden /> : null}
    </>
  );
  const classe = "flex min-h-11 w-full items-center gap-3 py-2 text-left";
  return destino ? (
    <button type="button" className={classe} onClick={() => onAbrir(destino)} data-testid={`vinculo-${item.id}`}>{partes}</button>
  ) : (
    <div className={classe} data-testid={`vinculo-${item.id}`}>{partes}</div>
  );
}
