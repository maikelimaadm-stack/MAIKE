import React from "react";
import { cn } from "@/lib/utils";
import { textoDaMaquina, textoDaPessoa } from "@/components/processos-area/SecoesRecursos";
import { textoDoTotalPrevisto } from "@/components/processos-area/ProdutosPrevistos";
import {
  BOTAO_TOQUE,
  ETAPA_FEITA,
  ETAPA_PULADA,
  SITUACAO_ABERTO,
  formatarData,
  formatarQuantidade,
  formatarReais,
  rotuloSituacaoEtapa,
  textoDaCarencia,
  textoDoAtraso,
  textoDoFeito,
} from "@/components/processos-area/opcoesProcessoArea";

/** Botão pequeno do motor (`tb-btn`), 44px no toque. */
const BOTAO_LINHA = `tb-btn tb-btn-sm ${BOTAO_TOQUE}`;
/** O realce da próxima etapa: o da linha escolhida da lista do motor (`.b1-lin.is-selected`). */
const REALCE_PROXIMA =
  "bg-[var(--mg-selection-bg,rgba(64,222,99,.1))] shadow-[inset_3px_0_0_var(--mg-accent,#40de63)]";

/** Etapas na ordem. @param {any[]} etapas */
const naOrdem = (etapas) =>
  [...(Array.isArray(etapas) ? etapas : [])].sort((a, b) => Number(a?.ordem ?? 0) - Number(b?.ordem ?? 0));

/**
 * @typedef {{
 *   onLancar: (etapa: any) => void,
 *   onPular: (etapa: any) => void,
 *   onReabrir: (etapa: any) => void,
 *   onDesfazerPulo: (etapa: any) => void,
 *   onEditarApontamento: (etapa: any, apontamento: any) => void,
 *   onExcluirApontamento: (etapa: any, apontamento: any) => void,
 *   onProdutosPrevistos?: (etapa: any) => void,
 * }} AcoesDasEtapas
 */

/**
 * Os produtos previstos da etapa podem mudar: planejamento ABERTO, etapa que pede produto e nem FEITA nem PULADA (a
 * mesma regra do servidor, que confere de novo).
 * @param {any} processo @param {any} etapa
 */
export const podeMudarProdutosPrevistos = (processo, etapa) =>
  processo?.situacao === SITUACAO_ABERTO &&
  etapa?.pede_produto === true &&
  etapa?.situacao !== ETAPA_FEITA &&
  etapa?.situacao !== ETAPA_PULADA;

/** Número pt-BR com até 4 casas. @param {unknown} n */
const numeroBr = (n) => (Number.isFinite(Number(n)) ? Number(n).toLocaleString("pt-BR", { maximumFractionDigits: 4 }) : "—");

/**
 * ATIVIDADES-E1: "UREIA 2 KG/ha · total 120 KG" — o total previsto é dose × área trabalhada (só leitura).
 * @param {any} p @param {unknown} areaTrabalhada
 */
const textoDoPrevisto = (p, areaTrabalhada) =>
  `${String(p?.produto_nome || "").toUpperCase()} ${numeroBr(p?.dose_por_ha)} ${p?.unidade || "KG"}/ha · total ${textoDoTotalPrevisto(p?.dose_por_ha, areaTrabalhada, p?.unidade || "KG")}`;

/** ATIVIDADES-E1: "UREIA 40 KG (GALPÃO)" — o produto gasto, que saiu do estoque. @param {any} l */
const textoDoGasto = (l) =>
  `${String(l?.produto_nome || "").toUpperCase()} ${numeroBr(l?.quantidade)} ${l?.unidade || ""}`.trim() +
  (l?.local_nome ? ` (${String(l.local_nome).toUpperCase()})` : "");

/** ATIVIDADES-F1 — "2 linhas sem custo cadastrado" (máquina sem custo de uso, pessoa sem custo, produto sem valor). @param {unknown} n */
const textoSemCusto = (n) => {
  const q = Number(n ?? 0);
  if (!(q > 0)) return "";
  return q === 1 ? "1 linha sem custo cadastrado" : `${q} linhas sem custo cadastrado`;
};

/**
 * ATIVIDADES-F1 — o resumo do custo do processo: total, R$/ha e o rateio produto · máquina · mão de obra. Só aparece
 * quando o servidor mandou o custo (permissão `ver_custo` em Processos).
 * @param {{ custo: any }} props
 */
export function ResumoDoCusto({ custo }) {
  if (!custo || typeof custo !== "object") return null;
  const semCusto = textoSemCusto(custo.linhas_sem_custo);
  return (
    <div
      className="mb-2 flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-1 rounded border border-slate-200 px-2 py-1.5 text-[12px]"
      data-testid="processo-custo"
    >
      <span>
        Custo <strong className="tabular-nums" data-testid="processo-custo-total">{formatarReais(custo.total) || "R$ 0,00"}</strong>
      </span>
      <span className="tabular-nums" data-testid="processo-custo-por-ha">
        {custo.por_ha === null || custo.por_ha === undefined ? "— /ha" : `${formatarReais(custo.por_ha)}/ha`}
      </span>
      <span className="tabular-nums text-[var(--mg-text-2,#475569)]" data-testid="processo-custo-partes">
        Produtos {formatarReais(custo.produtos) || "R$ 0,00"} · Máquinas {formatarReais(custo.maquinas) || "R$ 0,00"} · Mão de obra{" "}
        {formatarReais(custo.mao_de_obra) || "R$ 0,00"}
      </span>
      {semCusto ? (
        <span className="text-[11px] text-amber-700" data-testid="processo-custo-sem-custo">
          {semCusto}
        </span>
      ) : null}
    </div>
  );
}

/**
 * ATIVIDADES-D — as etapas do processo gravado, com o que foi lançado. Tudo vem pronto do servidor: a situação de cada
 * etapa, a data prevista, o "Feito", o atraso e o que cada uma pode (`pode.lancar`, `pode.pular`, `pode.reabrir`,
 * `pode.desfazer_pulo`). A tela só mostra e chama; nunca calcula a situação.
 *
 * - Colunas: Nº · Tipo de atividade · Situação · Data prevista · Feito em · Feito · Atraso, e as ações da etapa.
 * - A próxima etapa leva o realce da linha escolhida do motor; o botão "Lançar" dela fica no topo (um toque abre o
 *   formulário).
 * - Embaixo de cada etapa, os lançamentos: Data · Quantidade · Quem · Observação, com editar (processo aberto) e
 *   excluir (aberto ou concluído).
 * - Sem `acoes` (sem fazenda ou sem permissão), só leitura.
 * - Planejamento: em cada etapa que pede produto, os produtos previstos (produto, dose/ha e o total previsto = dose ×
 *   área trabalhada). Com o planejamento ABERTO e a etapa nem feita nem pulada, "Produtos previstos" abre a janela que
 *   inclui, troca a dose e tira (`acoes.onProdutosPrevistos`); nos outros casos, só leitura.
 *
 * @param {{ processo: any, acoes?: AcoesDasEtapas | null, ocupado?: boolean, datasCalculadas?: Array<string|null> }} props
 *   `datasCalculadas`: a data prevista do app, só quando a etapa não trouxe a do servidor.
 */
export default function EtapasDoProcesso({ processo, acoes = null, ocupado = false, datasCalculadas = [] }) {
  const etapas = naOrdem(processo?.etapas);
  const proximaId = processo?.proxima_etapa?.id ?? null;
  const proximaOrdem = processo?.proxima_etapa?.ordem ?? null;
  const ehProxima = (/** @type {any} */ etapa) =>
    proximaId !== null ? String(etapa?.id) === String(proximaId) : proximaOrdem !== null && Number(etapa?.ordem) === Number(proximaOrdem);
  const proxima = etapas.find(ehProxima) ?? null;
  const podeEditar = Boolean(acoes) && processo?.pode_editar_apontamentos === true;
  const podeExcluir = Boolean(acoes) && processo?.pode_excluir_apontamentos === true;
  const areaTrabalhada = processo?.area_trabalhada_ha;
  // ATIVIDADES-F1 — o servidor só manda os valores a quem pode ver custo.
  const comCusto = Boolean(processo?.custo && typeof processo.custo === "object");

  if (etapas.length === 0) {
    return (
      <section className="col-span-12 min-w-0" aria-label="Etapas do planejamento" data-testid="processo-area-etapas">
        <p className="text-[12px] text-[var(--mg-text-2,#475569)]" data-testid="processo-area-sem-etapas">
          Este planejamento não tem etapas.
        </p>
      </section>
    );
  }

  return (
    <section className="col-span-12 min-w-0" aria-label="Etapas do planejamento" data-testid="processo-area-etapas">
      {processo?.carencia?.ate ? (
        <p
          className={cn(
            "mb-2 rounded border px-2 py-1 text-[12px]",
            processo.carencia.ativa ? "border-amber-300 bg-amber-50 text-amber-800" : "border-slate-200 text-[var(--mg-text-2,#475569)]",
          )}
          data-testid="processo-carencia"
        >
          {textoDaCarencia(processo.carencia)}
        </p>
      ) : null}
      {comCusto ? <ResumoDoCusto custo={processo.custo} /> : null}
      {acoes && proxima?.pode?.lancar ? (
        <div className="mb-2 flex min-w-0 flex-wrap items-center gap-2">
          <button
            type="button"
            className={`tb-btn tb-btn-green ${BOTAO_TOQUE} max-lg:w-full`}
            disabled={ocupado}
            onClick={() => acoes.onLancar(proxima)}
            data-testid="processo-lancar-proxima"
          >
            Lançar {proxima.tipo_atividade_nome || "próxima etapa"}
          </button>
        </div>
      ) : null}
      <div className="min-w-0 overflow-x-auto">
        <table className="w-full text-[12px]">
          <thead>
            <tr className="text-left text-[var(--mg-text-2,#475569)]">
              <th className="py-1 pr-2">Nº</th>
              <th className="py-1 pr-2">Tipo de atividade</th>
              <th className="py-1 pr-2">Situação</th>
              <th className="py-1 pr-2">Data prevista</th>
              <th className="py-1 pr-2">Feito em</th>
              <th className="py-1 pr-2">Feito</th>
              <th className="py-1 pr-2">Atraso</th>
              {acoes ? <th className="py-1"><span className="sr-only">Ações da etapa</span></th> : null}
            </tr>
          </thead>
          <tbody>
            {etapas.map((etapa, n) => {
              const pode = etapa?.pode ?? {};
              const apontamentos = Array.isArray(etapa?.apontamentos) ? etapa.apontamentos : [];
              const destaque = ehProxima(etapa);
              const colunas = acoes ? 8 : 7;
              return (
                <React.Fragment key={etapa?.id ?? `${etapa?.ordem}-${n}`}>
                  <tr
                    className={cn("border-t border-slate-100 align-top", destaque && REALCE_PROXIMA)}
                    data-testid={`processo-area-etapa-${n}`}
                    data-proxima={destaque ? "true" : undefined}
                    aria-current={destaque ? "step" : undefined}
                  >
                    <td className="py-1 pl-1 pr-2 tabular-nums">{etapa?.ordem ?? n + 1}</td>
                    <td className="py-1 pr-2 uppercase">
                      {etapa?.tipo_atividade_nome || "—"}
                      {etapa?.observacao ? (
                        <span className="block text-[11px] text-[var(--mg-text-2,#475569)]" data-testid={`processo-area-etapa-${n}-observacao`}>
                          {etapa.observacao}
                        </span>
                      ) : null}
                      {Array.isArray(etapa?.produtos_previstos) && etapa.produtos_previstos.length ? (
                        <span className="block text-[11px] normal-case text-[var(--mg-text-2,#475569)]" data-testid={`processo-area-etapa-${n}-previstos`}>
                          Previsto:{" "}
                          {etapa.produtos_previstos.map((/** @type {any} */ p, /** @type {number} */ k) => (
                            <span key={p?.id ?? k} className="block" data-testid={`processo-area-etapa-${n}-previsto-${k}`}>
                              {textoDoPrevisto(p, areaTrabalhada)}
                            </span>
                          ))}
                        </span>
                      ) : etapa?.pede_produto === true ? (
                        <span className="block text-[11px] normal-case text-[var(--mg-text-2,#475569)]" data-testid={`processo-area-etapa-${n}-previstos`}>
                          Nenhum produto previsto
                        </span>
                      ) : null}
                      {comCusto && apontamentos.length && etapa?.custo ? (
                        <span className="block text-[11px] normal-case tabular-nums text-[var(--mg-text-2,#475569)]" data-testid={`processo-area-etapa-${n}-custo`}>
                          Custo da etapa: {formatarReais(etapa.custo.total) || "R$ 0,00"}
                        </span>
                      ) : null}
                    </td>
                    <td className="py-1 pr-2" data-testid={`processo-area-etapa-${n}-situacao`}>
                      {rotuloSituacaoEtapa(etapa?.situacao)}
                      {etapa?.situacao === ETAPA_PULADA && etapa?.motivo_pulo ? (
                        <span className="block text-[11px] uppercase text-[var(--mg-text-2,#475569)]" data-testid={`processo-area-etapa-${n}-motivo-pulo`}>
                          {etapa.motivo_pulo}
                        </span>
                      ) : null}
                    </td>
                    <td className="py-1 pr-2 tabular-nums" data-testid={`processo-area-etapa-${n}-data`}>
                      {formatarData(etapa?.data_prevista ?? datasCalculadas[n]) || "—"}
                    </td>
                    <td className="py-1 pr-2 tabular-nums" data-testid={`processo-area-etapa-${n}-feito-em`}>
                      {etapa?.situacao === ETAPA_FEITA ? formatarData(etapa?.data_conclusao) || "—" : "—"}
                    </td>
                    <td className="py-1 pr-2 tabular-nums whitespace-nowrap" data-testid={`processo-area-etapa-${n}-feito`}>
                      {textoDoFeito(etapa, areaTrabalhada) || "—"}
                    </td>
                    <td className="py-1 pr-2 tabular-nums whitespace-nowrap" data-testid={`processo-area-etapa-${n}-atraso`}>
                      {textoDoAtraso(etapa?.atraso_dias) || "—"}
                    </td>
                    {acoes ? (
                      <td className="py-1">
                        <div className="flex flex-wrap justify-end gap-1">
                          {pode.lancar ? (
                            <button
                              type="button"
                              className={`${BOTAO_LINHA} tb-btn-green`}
                              disabled={ocupado}
                              onClick={() => acoes.onLancar(etapa)}
                              data-testid={`processo-etapa-${n}-lancar`}
                            >
                              Lançar
                            </button>
                          ) : null}
                          {pode.pular ? (
                            <button
                              type="button"
                              className={BOTAO_LINHA}
                              disabled={ocupado}
                              onClick={() => acoes.onPular(etapa)}
                              data-testid={`processo-etapa-${n}-pular`}
                            >
                              Pular
                            </button>
                          ) : null}
                          {pode.reabrir ? (
                            <button
                              type="button"
                              className={BOTAO_LINHA}
                              disabled={ocupado}
                              onClick={() => acoes.onReabrir(etapa)}
                              data-testid={`processo-etapa-${n}-reabrir`}
                            >
                              Reabrir
                            </button>
                          ) : null}
                          {acoes.onProdutosPrevistos && podeMudarProdutosPrevistos(processo, etapa) ? (
                            <button
                              type="button"
                              className={BOTAO_LINHA}
                              disabled={ocupado}
                              onClick={() => acoes.onProdutosPrevistos?.(etapa)}
                              data-testid={`processo-etapa-${n}-produtos-previstos`}
                            >
                              Produtos previstos
                            </button>
                          ) : null}
                          {pode.desfazer_pulo ? (
                            <button
                              type="button"
                              className={BOTAO_LINHA}
                              disabled={ocupado}
                              onClick={() => acoes.onDesfazerPulo(etapa)}
                              data-testid={`processo-etapa-${n}-desfazer-pulo`}
                            >
                              Desfazer pulo
                            </button>
                          ) : null}
                        </div>
                      </td>
                    ) : null}
                  </tr>
                  {apontamentos.length ? (
                    <tr className={cn(destaque && REALCE_PROXIMA)} data-testid={`processo-etapa-${n}-apontamentos`}>
                      <td />
                      <td colSpan={colunas - 1} className="pb-2 pr-2">
                        <table className="w-full text-[12px]" aria-label={`Lançamentos da etapa ${etapa?.ordem ?? n + 1}`}>
                          <thead>
                            <tr className="text-left text-[11px] text-[var(--mg-text-2,#475569)]">
                              <th className="py-0.5 pr-2 font-medium">Data</th>
                              <th className="py-0.5 pr-2 font-medium">Quantidade</th>
                              <th className="py-0.5 pr-2 font-medium">Quem</th>
                              <th className="py-0.5 pr-2 font-medium">Observação</th>
                              {comCusto ? <th className="py-0.5 pr-2 text-right font-medium">Custo</th> : null}
                              {podeEditar || podeExcluir ? (
                                <th className="py-0.5"><span className="sr-only">Ações do lançamento</span></th>
                              ) : null}
                            </tr>
                          </thead>
                          <tbody>
                            {apontamentos.map((/** @type {any} */ a, /** @type {number} */ k) => (
                              <tr key={a?.id ?? k} className="border-t border-slate-100 align-top" data-testid={`processo-etapa-${n}-apontamento-${k}`}>
                                <td className="py-0.5 pr-2 tabular-nums">{formatarData(a?.data) || "—"}</td>
                                <td className="py-0.5 pr-2 tabular-nums whitespace-nowrap">
                                  {formatarQuantidade(a?.quantidade, a?.medido_em ?? etapa?.medido_em) || "—"}
                                  {a?.concluiu_etapa ? <span className="ml-1 text-[11px] text-[var(--mg-text-2,#475569)]">(terminou)</span> : null}
                                </td>
                                <td className="py-0.5 pr-2">{a?.usuario_nome || "—"}</td>
                                <td className="py-0.5 pr-2 uppercase">
                                  {a?.observacao || ""}
                                  {Array.isArray(a?.produtos) && a.produtos.length ? (
                                    <span className="block normal-case text-[11px] text-[var(--mg-text-2,#475569)]" data-testid={`processo-etapa-${n}-apontamento-${k}-produtos`}>
                                      {a.produtos.map(textoDoGasto).join(" · ")}
                                    </span>
                                  ) : null}
                                  {Array.isArray(a?.maquinas) && a.maquinas.length ? (
                                    <span className="block normal-case text-[11px] text-[var(--mg-text-2,#475569)]" data-testid={`processo-etapa-${n}-apontamento-${k}-maquinas`}>
                                      {a.maquinas.map(textoDaMaquina).join(" · ")}
                                    </span>
                                  ) : null}
                                  {a?.carencia?.ate ? (
                                    <span className="block normal-case text-[11px] text-amber-700" data-testid={`processo-etapa-${n}-apontamento-${k}-carencia`}>
                                      Carência de {a.carencia.dias} {a.carencia.dias === 1 ? "dia" : "dias"}, até {formatarData(a.carencia.ate)}
                                    </span>
                                  ) : null}
                                  {Array.isArray(a?.mao_de_obra) && a.mao_de_obra.length ? (
                                    <span className="block normal-case text-[11px] text-[var(--mg-text-2,#475569)]" data-testid={`processo-etapa-${n}-apontamento-${k}-mao-de-obra`}>
                                      {a.mao_de_obra.map(textoDaPessoa).join(" · ")}
                                    </span>
                                  ) : null}
                                </td>
                                {comCusto ? (
                                  <td className="py-0.5 pr-2 text-right tabular-nums whitespace-nowrap" data-testid={`processo-etapa-${n}-apontamento-${k}-custo`}>
                                    {formatarReais(a?.custo?.total) || "—"}
                                    {Number(a?.custo?.linhas_sem_custo ?? 0) > 0 ? (
                                      <span className="block text-[11px] text-amber-700">{textoSemCusto(a.custo.linhas_sem_custo)}</span>
                                    ) : null}
                                  </td>
                                ) : null}
                                {podeEditar || podeExcluir ? (
                                  <td className="py-0.5">
                                    <div className="flex flex-wrap justify-end gap-1">
                                      {podeEditar ? (
                                        <button
                                          type="button"
                                          className={BOTAO_LINHA}
                                          disabled={ocupado}
                                          onClick={() => acoes?.onEditarApontamento(etapa, a)}
                                          data-testid={`processo-etapa-${n}-apontamento-${k}-editar`}
                                        >
                                          Editar
                                        </button>
                                      ) : null}
                                      {podeExcluir ? (
                                        <button
                                          type="button"
                                          className={`${BOTAO_LINHA} tb-btn-red`}
                                          disabled={ocupado}
                                          onClick={() => acoes?.onExcluirApontamento(etapa, a)}
                                          data-testid={`processo-etapa-${n}-apontamento-${k}-excluir`}
                                        >
                                          Excluir
                                        </button>
                                      ) : null}
                                    </div>
                                  </td>
                                ) : null}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </td>
                    </tr>
                  ) : null}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
