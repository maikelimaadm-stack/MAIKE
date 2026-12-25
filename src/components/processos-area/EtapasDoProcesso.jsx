import React from "react";
import { cn } from "@/lib/utils";
import { useCelular } from "@/components/common/MobileSheet";
import MenuSuspenso from "@/components/common/MenuSuspenso";
import { ICONE_DA_ACAO } from "@/lib/icones/iconesDoSistema";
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
  textoDoAtraso,
  textoDoFeito,
} from "@/components/processos-area/opcoesProcessoArea";
import { numeroNaTela } from "@/lib/regional/formato";
import { abrirVinculos } from "@/lib/vinculos/vinculosBus";
import { t, tn } from "@/lib/i18n";

/** Botão pequeno do motor (`tb-btn`), 44px no toque. */
const BOTAO_LINHA = `tb-btn tb-btn-sm ${BOTAO_TOQUE}`;
/** O realce da próxima etapa: o da linha escolhida da lista do motor (`.b1-lin.is-selected`). */
const REALCE_PROXIMA =
  "bg-[var(--mg-selection-bg,rgba(52, 199, 89,.1))] shadow-[inset_3px_0_0_var(--mg-accent,#34c759)]";

/** Etapas na ordem. @param {any[]} etapas */
const naOrdem = (etapas) =>
  [...(Array.isArray(etapas) ? etapas : [])].sort((a, b) => Number(a?.ordem ?? 0) - Number(b?.ordem ?? 0));

/**
 * D-PROD-567: cada ação é opcional — sem o manipulador, o botão dela não aparece (a permissão da conta).
 * @typedef {{
 *   onLancar?: (etapa: any) => void,
 *   onPular?: (etapa: any) => void,
 *   onReabrir?: (etapa: any) => void,
 *   onDesfazerPulo?: (etapa: any) => void,
 *   onEditarApontamento?: (etapa: any, apontamento: any) => void,
 *   onExcluirApontamento?: (etapa: any, apontamento: any) => void,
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
const numeroBr = (n) => (Number.isFinite(Number(n)) ? numeroNaTela(Number(n), { maximumFractionDigits: 4 }) : "—");

/**
 * ATIVIDADES-E1: "UREIA 2 KG/ha · total 120 KG" — o total previsto é dose × área trabalhada (só leitura).
 * @param {any} p @param {unknown} areaTrabalhada
 */
const textoDoPrevisto = (p, areaTrabalhada) =>
  t("activities.haTotal", "{{produto_nome}} {{dose_por_ha}} {{unidade}}/ha · total {{dose_por_ha2}}", { produto_nome: String(p?.produto_nome || "").toUpperCase(), dose_por_ha: numeroBr(p?.dose_por_ha), unidade: p?.unidade || t("activities.kg", "KG"), dose_por_ha2: textoDoTotalPrevisto(p?.dose_por_ha, areaTrabalhada, p?.unidade || "KG") });

/** ATIVIDADES-E1: "UREIA 40 KG (GALPÃO)" — o produto gasto, que saiu do estoque. @param {any} l */
const textoDoGasto = (l) =>
  `${String(l?.produto_nome || "").toUpperCase()} ${numeroBr(l?.quantidade)} ${l?.unidade || ""}`.trim() +
  (l?.local_nome ? ` (${String(l.local_nome).toUpperCase()})` : "");

/** ATIVIDADES-F1 — "2 linhas sem custo cadastrado" (máquina sem custo de uso, pessoa sem custo, produto sem valor). @param {unknown} n */
const textoSemCusto = (n) => {
  const q = Number(n ?? 0);
  if (!(q > 0)) return "";
  return q === 1 ? t("activities.n1LinhaSemCusto", "1 linha sem custo cadastrado") : t("activities.linhasSemCustoCadastrado", "{{q}} linhas sem custo cadastrado", { q });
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
      className="mb-2 flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-1 rounded border border-[var(--ds-linha)] px-2 py-1.5 text-[12px]"
      data-testid="processo-custo"
    >
      <span>
        {t("activities.custo", "Custo")} <strong className="tabular-nums" data-testid="processo-custo-total">{formatarReais(custo.total) || formatarReais(0)}</strong>
      </span>
      <span className="tabular-nums" data-testid="processo-custo-por-ha">
        {custo.por_ha === null || custo.por_ha === undefined ? "— /ha" : `${formatarReais(custo.por_ha)}/ha`}
      </span>
      <span className="tabular-nums text-[var(--mg-text-2,#475569)]" data-testid="processo-custo-partes">
        {tn("activities.produtosMaquinasMaoDeObra2", "Produtos {{produtos}} · Máquinas {{maquinas}} · Mão de obra{{valor}}", { produtos: formatarReais(custo.produtos) || formatarReais(0), maquinas: formatarReais(custo.maquinas) || formatarReais(0), valor: " " })}
        {formatarReais(custo.mao_de_obra) || formatarReais(0)}
      </span>
      {semCusto ? (
        <span className="text-[11px] text-[var(--ds-aviso-texto)]" data-testid="processo-custo-sem-custo">
          {semCusto}
        </span>
      ) : null}
    </div>
  );
}

/** As ações padrão dos menus "⋯" do celular: o símbolo do sistema e o ícone da web (R17). */
const ACAO_DO_MENU = Object.freeze({
  lancar: ICONE_DA_ACAO.novo,
  editar: ICONE_DA_ACAO.editar,
  vinculos: ICONE_DA_ACAO.vinculos,
  excluir: ICONE_DA_ACAO.excluir,
});
/** D-PROD-771: o que prende a atividade lançada na etapa. @param {any} etapa @param {any} a */
const vinculosDoApontamento = (etapa, a) => abrirVinculos({ entidade: "ApontamentoAtividade", id: String(a.id), nome: etapa?.tipo_atividade_nome ?? null });

/** @param {string} id */
const iconeDoMenu = (id) => {
  const Icone = ACAO_DO_MENU[/** @type {keyof typeof ACAO_DO_MENU} */ (id)]?.web;
  return Icone ? <Icone size={18} aria-hidden /> : null;
};
const IconeMais = ICONE_DA_ACAO.maisOpcoes.web;

/**
 * D-PROD-568 — o "⋯" de uma linha do celular: o menu suspenso padrão (no iPhone, o pop-up do sistema).
 * @param {{ itens: { id: string, titulo: string, destrutivo?: boolean, rodar: () => void }[], rotulo: string, desativado?: boolean, testId: string }} props
 */
function MenuDaLinha({ itens, rotulo, desativado = false, testId }) {
  if (!itens.length) return null;
  return (
    <span className="ds-linha__acoes">
      <MenuSuspenso
        menu={{
          itens: itens.map((i) => ({
            id: i.id,
            titulo: i.titulo,
            ...(ACAO_DO_MENU[/** @type {keyof typeof ACAO_DO_MENU} */ (i.id)]?.sf ? { simbolo: ACAO_DO_MENU[/** @type {keyof typeof ACAO_DO_MENU} */ (i.id)].sf } : {}),
            ...(i.destrutivo ? { destrutivo: true } : {}),
          })),
          aoEscolher: (id) => itens.find((i) => i.id === id)?.rodar(),
          iconeDe: iconeDoMenu,
        }}
        rotulo={rotulo}
        titulo={rotulo}
        className="ds-linha__abrir"
        desativado={desativado}
        icone={<IconeMais size={20} aria-hidden />}
        testId={testId}
      />
    </span>
  );
}

/** Os campos criados no MAK Studio que o lançamento tem preenchidos (D-PROD-880), um atrás do outro. @param {import("@/components/makStudio/maisCampos").MaisCamposDoCadastro|null} mais @param {any} apontamento */
const textoDosCriados = (mais, apontamento) => (mais?.preenchidos(apontamento) ?? []).map((c) => `${c.rotulo}: ${c.texto}`).join(" · ");

/**
 * D-PROD-568 — as etapas no celular: em vez da tabela de 8 colunas com rolagem para o lado, uma lista agrupada (um
 * bloco por etapa, no fundo cinza): "Nº · TIPO", embaixo "situação · data prevista · feito", o atraso em vermelho e o
 * "⋯" com as ações da etapa. Os lançamentos da etapa vêm logo abaixo, no mesmo bloco, cada um com o "⋯" (Editar,
 * Excluir). As mesmas ações e permissões da tabela do computador.
 * @param {{ processo: any, etapas: any[], acoes: AcoesDasEtapas | null, ocupado: boolean, datasCalculadas: Array<string|null>,
 *   ehProxima: (etapa: any) => boolean, podeEditar: boolean, podeExcluir: boolean, comCusto: boolean, mais: import("@/components/makStudio/maisCampos").MaisCamposDoCadastro|null }} props
 */
function EtapasNoCelular({ processo, etapas, acoes, ocupado, datasCalculadas, ehProxima, podeEditar, podeExcluir, comCusto, mais }) {
  const areaTrabalhada = processo?.area_trabalhada_ha;
  return (
    <div className="ds-lista" data-testid="processo-etapas-celular">
      {etapas.map((etapa, n) => {
        const pode = etapa?.pode ?? {};
        const apontamentos = Array.isArray(etapa?.apontamentos) ? etapa.apontamentos : [];
        const destaque = ehProxima(etapa);
        const atraso = textoDoAtraso(etapa?.atraso_dias);
        const resumo = [
          rotuloSituacaoEtapa(etapa?.situacao),
          formatarData(etapa?.data_prevista ?? datasCalculadas[n]) || null,
          textoDoFeito(etapa, areaTrabalhada) || null,
        ]
          .filter(Boolean)
          .join(" · ");
        /** @type {{ id: string, titulo: string, destrutivo?: boolean, rodar: () => void }[]} */
        const doMenu = [];
        if (acoes) {
          if (pode.lancar && acoes.onLancar) doMenu.push({ id: "lancar", titulo: t("activities.lancar", "Lançar"), rodar: () => acoes.onLancar?.(etapa) });
          if (pode.pular && acoes.onPular) doMenu.push({ id: "pular", titulo: t("activities.pularEtapa", "Pular etapa"), rodar: () => acoes.onPular?.(etapa) });
          if (pode.reabrir && acoes.onReabrir) doMenu.push({ id: "reabrir", titulo: t("activities.reabrirEtapa", "Reabrir etapa"), rodar: () => acoes.onReabrir?.(etapa) });
          if (acoes.onProdutosPrevistos && podeMudarProdutosPrevistos(processo, etapa)) {
            doMenu.push({ id: "produtos", titulo: t("activities.produtosPrevistos", "Produtos previstos"), rodar: () => acoes.onProdutosPrevistos?.(etapa) });
          }
          if (pode.desfazer_pulo && acoes.onDesfazerPulo) doMenu.push({ id: "desfazer", titulo: t("activities.desfazerPulo", "Desfazer pulo"), rodar: () => acoes.onDesfazerPulo?.(etapa) });
        }
        const previstos = Array.isArray(etapa?.produtos_previstos) ? etapa.produtos_previstos : [];
        return (
          <div key={etapa?.id ?? `${etapa?.ordem}-${n}`} className="ds-lista__bloco" data-testid={`processo-etapa-celular-${n}`}>
            <div className={cn("ds-linha", destaque && "is-selected")} aria-current={destaque ? "step" : undefined}>
              <span className="ds-linha__texto">
                <span className="ds-linha__titulo">
                  <span className="ds-linha__nome uppercase">
                    {etapa?.ordem ?? n + 1} · {etapa?.tipo_atividade_nome || "—"}
                  </span>
                </span>
                <span className="ds-linha__detalhe" data-testid={`processo-etapa-celular-${n}-resumo`}>{resumo}</span>
                {atraso ? (
                  <span className="ds-linha__detalhe !text-[var(--ds-erro)]" data-testid={`processo-etapa-celular-${n}-atraso`}>
                    {tn("activities.atrasada2", "Atrasada {{atraso}}", { atraso })}
                  </span>
                ) : null}
                {etapa?.situacao === ETAPA_PULADA && etapa?.motivo_pulo ? (
                  <span className="ds-linha__detalhe uppercase">{etapa.motivo_pulo}</span>
                ) : null}
                {previstos.length ? (
                  <span className="ds-linha__detalhe">{tn("activities.previsto2", "Previsto: {{previstos}}", { previstos: previstos.map((/** @type {any} */ p) => textoDoPrevisto(p, areaTrabalhada)).join(" · ") })}</span>
                ) : etapa?.pede_produto === true ? (
                  <span className="ds-linha__detalhe">{t("activities.nenhumProdutoPrevisto", "Nenhum produto previsto")}</span>
                ) : null}
                {comCusto && apontamentos.length && etapa?.custo ? (
                  <span className="ds-linha__detalhe tabular-nums">{tn("activities.custoDaEtapa", "Custo da etapa: {{total}}", { total: formatarReais(etapa.custo.total) || formatarReais(0) })}</span>
                ) : null}
              </span>
              <MenuDaLinha
                itens={doMenu}
                rotulo={t("activities.acoesDaEtapa2", "Ações da etapa {{ordem}}", { ordem: etapa?.ordem ?? n + 1 })}
                desativado={ocupado}
                testId={`processo-etapa-celular-${n}-menu`}
              />
            </div>
            {apontamentos.map((/** @type {any} */ a, /** @type {number} */ k) => {
              const recursos = [
                ...(Array.isArray(a?.produtos) ? a.produtos.map(textoDoGasto) : []),
                ...(Array.isArray(a?.maquinas) ? a.maquinas.map(textoDaMaquina) : []),
                ...(Array.isArray(a?.mao_de_obra) ? a.mao_de_obra.map(textoDaPessoa) : []),
              ];
              /** @type {{ id: string, titulo: string, destrutivo?: boolean, rodar: () => void }[]} */
              const doLancamento = [];
              if (podeEditar) doLancamento.push({ id: "editar", titulo: t("common.editar", "Editar"), rodar: () => acoes?.onEditarApontamento?.(etapa, a) });
              if (podeExcluir && a?.id) doLancamento.push({ id: "vinculos", titulo: t("common.vinculos", "Vínculos"), rodar: () => vinculosDoApontamento(etapa, a) });
              if (podeExcluir) doLancamento.push({ id: "excluir", titulo: t("common.excluir", "Excluir"), destrutivo: true, rodar: () => acoes?.onExcluirApontamento?.(etapa, a) });
              return (
                <div key={a?.id ?? k} className="ds-linha !pl-8" data-testid={`processo-etapa-celular-${n}-apontamento-${k}`}>
                  <span className="ds-linha__texto">
                    <span className="ds-linha__titulo">
                      <span className="ds-linha__nome tabular-nums">
                        {formatarData(a?.data) || "—"} · {formatarQuantidade(a?.quantidade, a?.medido_em ?? etapa?.medido_em) || "—"}
                        {a?.concluiu_etapa ? t("activities.terminou2", " (terminou)") : ""}
                      </span>
                    </span>
                    <span className="ds-linha__detalhe">
                      {[a?.usuario_nome, a?.observacao ? String(a.observacao).toUpperCase() : null].filter(Boolean).join(" · ") || "—"}
                    </span>
                    {recursos.length ? <span className="ds-linha__detalhe">{recursos.join(" · ")}</span> : null}
                    {textoDosCriados(mais, a) ? <span className="ds-linha__detalhe" data-testid={`processo-etapa-celular-${n}-apontamento-${k}-criados`}>{textoDosCriados(mais, a)}</span> : null}
                    {comCusto ? (
                      <span className="ds-linha__detalhe tabular-nums">
                        {tn("activities.custo2", "Custo {{total}}", { total: formatarReais(a?.custo?.total) || "—" })}
                        {Number(a?.custo?.linhas_sem_custo ?? 0) > 0 ? ` · ${textoSemCusto(a.custo.linhas_sem_custo)}` : ""}
                      </span>
                    ) : null}
                  </span>
                  <MenuDaLinha
                    itens={doLancamento}
                    rotulo={t("activities.acoesDoLancamentoDe", "Ações do lançamento de {{data}}", { data: formatarData(a?.data) || "—" })}
                    desativado={ocupado}
                    testId={`processo-etapa-celular-${n}-apontamento-${k}-menu`}
                  />
                </div>
              );
            })}
          </div>
        );
      })}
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
 * @param {{ processo: any, acoes?: AcoesDasEtapas | null, ocupado?: boolean, datasCalculadas?: Array<string|null>, mais?: import("@/components/makStudio/maisCampos").MaisCamposDoCadastro|null }} props
 *   `datasCalculadas`: a data prevista do app, só quando a etapa não trouxe a do servidor.
 */
export default function EtapasDoProcesso({ processo, acoes = null, ocupado = false, datasCalculadas = [], mais = null }) {
  const celular = useCelular();
  const etapas = naOrdem(processo?.etapas);
  const proximaId = processo?.proxima_etapa?.id ?? null;
  const proximaOrdem = processo?.proxima_etapa?.ordem ?? null;
  const ehProxima = (/** @type {any} */ etapa) =>
    proximaId !== null ? String(etapa?.id) === String(proximaId) : proximaOrdem !== null && Number(etapa?.ordem) === Number(proximaOrdem);
  const proxima = etapas.find(ehProxima) ?? null;
  // D-PROD-567: cada ação só aparece com o seu manipulador (a tela tira o que a permissão da conta não deixa).
  const podeEditar = Boolean(acoes?.onEditarApontamento) && processo?.pode_editar_apontamentos === true;
  const podeExcluir = Boolean(acoes?.onExcluirApontamento) && processo?.pode_excluir_apontamentos === true;
  const areaTrabalhada = processo?.area_trabalhada_ha;
  // ATIVIDADES-F1 — o servidor só manda os valores a quem pode ver custo.
  const comCusto = Boolean(processo?.custo && typeof processo.custo === "object");

  if (etapas.length === 0) {
    return (
      <section className="col-span-12 min-w-0" aria-label={t("activities.etapasDoPlanejamento", "Etapas do planejamento")} data-testid="processo-area-etapas">
        <p className="text-[12px] text-[var(--mg-text-2,#475569)]" data-testid="processo-area-sem-etapas">
          {t("activities.estePlanejamentoNaoTemEtapas", "Este planejamento não tem etapas.")}
        </p>
      </section>
    );
  }

  return (
    <section className="col-span-12 min-w-0" aria-label={t("activities.etapasDoPlanejamento", "Etapas do planejamento")} data-testid="processo-area-etapas">
      {comCusto ? <ResumoDoCusto custo={processo.custo} /> : null}
      {acoes?.onLancar && proxima?.pode?.lancar ? (
        <div className="mb-2 flex min-w-0 flex-wrap items-center gap-2">
          <button
            type="button"
            className={`tb-btn tb-btn-green ${BOTAO_TOQUE} max-lg:w-full`}
            disabled={ocupado}
            onClick={() => acoes.onLancar?.(proxima)}
            data-testid="processo-lancar-proxima"
          >
            {tn("activities.lancar2", "Lançar {{tipo_atividade_nome}}", { tipo_atividade_nome: proxima.tipo_atividade_nome || t("activities.proximaEtapa", "próxima etapa") })}
          </button>
        </div>
      ) : null}
      {celular ? (
        <EtapasNoCelular
          processo={processo}
          etapas={etapas}
          acoes={acoes}
          ocupado={ocupado}
          datasCalculadas={datasCalculadas}
          ehProxima={ehProxima}
          podeEditar={podeEditar}
          podeExcluir={podeExcluir}
          comCusto={comCusto}
          mais={mais}
        />
      ) : (
      <div className="min-w-0 overflow-x-auto">
        <table className="w-full text-[12px]">
          <thead>
            <tr className="text-left text-[var(--mg-text-2,#475569)]">
              <th className="py-1 pr-2">Nº</th>
              <th className="py-1 pr-2">{t("activities.tipoDeAtividade", "Tipo de atividade")}</th>
              <th className="py-1 pr-2">{t("common.situacao", "Situação")}</th>
              <th className="py-1 pr-2">{t("activities.dataPrevista", "Data prevista")}</th>
              <th className="py-1 pr-2">{t("activities.feitoEm", "Feito em")}</th>
              <th className="py-1 pr-2">{t("activities.feito", "Feito")}</th>
              <th className="py-1 pr-2">{t("activities.atraso", "Atraso")}</th>
              {acoes ? <th className="py-1"><span className="sr-only">{t("activities.acoesDaEtapa", "Ações da etapa")}</span></th> : null}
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
                    className={cn("border-t border-[var(--ds-linha)] align-top", destaque && REALCE_PROXIMA)}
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
                          {tn("activities.previsto", "Previsto:{{valor}}", { valor: " " })}
                          {etapa.produtos_previstos.map((/** @type {any} */ p, /** @type {number} */ k) => (
                            <span key={p?.id ?? k} className="block" data-testid={`processo-area-etapa-${n}-previsto-${k}`}>
                              {textoDoPrevisto(p, areaTrabalhada)}
                            </span>
                          ))}
                        </span>
                      ) : etapa?.pede_produto === true ? (
                        <span className="block text-[11px] normal-case text-[var(--mg-text-2,#475569)]" data-testid={`processo-area-etapa-${n}-previstos`}>
                          {t("activities.nenhumProdutoPrevisto", "Nenhum produto previsto")}
                        </span>
                      ) : null}
                      {comCusto && apontamentos.length && etapa?.custo ? (
                        <span className="block text-[11px] normal-case tabular-nums text-[var(--mg-text-2,#475569)]" data-testid={`processo-area-etapa-${n}-custo`}>
                          {tn("activities.custoDaEtapa", "Custo da etapa: {{total}}", { total: formatarReais(etapa.custo.total) || formatarReais(0) })}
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
                          {pode.lancar && acoes.onLancar ? (
                            <button
                              type="button"
                              className={`${BOTAO_LINHA} tb-btn-green`}
                              disabled={ocupado}
                              onClick={() => acoes.onLancar?.(etapa)}
                              data-testid={`processo-etapa-${n}-lancar`}
                            >
                              {t("activities.lancar", "Lançar")}
                            </button>
                          ) : null}
                          {pode.pular && acoes.onPular ? (
                            <button
                              type="button"
                              className={BOTAO_LINHA}
                              disabled={ocupado}
                              onClick={() => acoes.onPular?.(etapa)}
                              data-testid={`processo-etapa-${n}-pular`}
                            >
                              {t("activities.pular", "Pular")}
                            </button>
                          ) : null}
                          {pode.reabrir && acoes.onReabrir ? (
                            <button
                              type="button"
                              className={BOTAO_LINHA}
                              disabled={ocupado}
                              onClick={() => acoes.onReabrir?.(etapa)}
                              data-testid={`processo-etapa-${n}-reabrir`}
                            >
                              {t("activities.reabrir", "Reabrir")}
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
                              {t("activities.produtosPrevistos", "Produtos previstos")}
                            </button>
                          ) : null}
                          {pode.desfazer_pulo && acoes.onDesfazerPulo ? (
                            <button
                              type="button"
                              className={BOTAO_LINHA}
                              disabled={ocupado}
                              onClick={() => acoes.onDesfazerPulo?.(etapa)}
                              data-testid={`processo-etapa-${n}-desfazer-pulo`}
                            >
                              {t("activities.desfazerPulo", "Desfazer pulo")}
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
                        <table className="w-full text-[12px]" aria-label={t("activities.lancamentosDaEtapa", "Lançamentos da etapa {{ordem}}", { ordem: etapa?.ordem ?? n + 1 })}>
                          <thead>
                            <tr className="text-left text-[11px] text-[var(--mg-text-2,#475569)]">
                              <th className="py-0.5 pr-2 font-medium">{t("activities.data", "Data")}</th>
                              <th className="py-0.5 pr-2 font-medium">{t("activities.quantidade", "Quantidade")}</th>
                              <th className="py-0.5 pr-2 font-medium">{t("activities.quem", "Quem")}</th>
                              <th className="py-0.5 pr-2 font-medium">{t("activities.observacao", "Observação")}</th>
                              {comCusto ? <th className="py-0.5 pr-2 text-right font-medium">{t("activities.custo", "Custo")}</th> : null}
                              {podeEditar || podeExcluir ? (
                                <th className="py-0.5"><span className="sr-only">{t("activities.acoesDoLancamento", "Ações do lançamento")}</span></th>
                              ) : null}
                            </tr>
                          </thead>
                          <tbody>
                            {apontamentos.map((/** @type {any} */ a, /** @type {number} */ k) => (
                              <tr key={a?.id ?? k} className="border-t border-[var(--ds-linha)] align-top" data-testid={`processo-etapa-${n}-apontamento-${k}`}>
                                <td className="py-0.5 pr-2 tabular-nums">{formatarData(a?.data) || "—"}</td>
                                <td className="py-0.5 pr-2 tabular-nums whitespace-nowrap">
                                  {formatarQuantidade(a?.quantidade, a?.medido_em ?? etapa?.medido_em) || "—"}
                                  {a?.concluiu_etapa ? <span className="ml-1 text-[11px] text-[var(--mg-text-2,#475569)]">{t("activities.terminou", "(terminou)")}</span> : null}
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
                                  {Array.isArray(a?.mao_de_obra) && a.mao_de_obra.length ? (
                                    <span className="block normal-case text-[11px] text-[var(--mg-text-2,#475569)]" data-testid={`processo-etapa-${n}-apontamento-${k}-mao-de-obra`}>
                                      {a.mao_de_obra.map(textoDaPessoa).join(" · ")}
                                    </span>
                                  ) : null}
                                  {textoDosCriados(mais, a) ? (
                                    <span className="block normal-case text-[11px] text-[var(--mg-text-2,#475569)]" data-testid={`processo-etapa-${n}-apontamento-${k}-criados`}>
                                      {textoDosCriados(mais, a)}
                                    </span>
                                  ) : null}
                                </td>
                                {comCusto ? (
                                  <td className="py-0.5 pr-2 text-right tabular-nums whitespace-nowrap" data-testid={`processo-etapa-${n}-apontamento-${k}-custo`}>
                                    {formatarReais(a?.custo?.total) || "—"}
                                    {Number(a?.custo?.linhas_sem_custo ?? 0) > 0 ? (
                                      <span className="block text-[11px] text-[var(--ds-aviso-texto)]">{textoSemCusto(a.custo.linhas_sem_custo)}</span>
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
                                          onClick={() => acoes?.onEditarApontamento?.(etapa, a)}
                                          data-testid={`processo-etapa-${n}-apontamento-${k}-editar`}
                                        >
                                          {t("common.editar", "Editar")}
                                        </button>
                                      ) : null}
                                      {podeExcluir && a?.id ? (
                                        <button type="button" className={BOTAO_LINHA} disabled={ocupado} onClick={() => vinculosDoApontamento(etapa, a)} data-testid={`processo-etapa-${n}-apontamento-${k}-vinculos`}>
                                          {t("common.vinculos", "Vínculos")}
                                        </button>
                                      ) : null}
                                      {podeExcluir ? (
                                        <button
                                          type="button"
                                          className={`${BOTAO_LINHA} tb-btn-red`}
                                          disabled={ocupado}
                                          onClick={() => acoes?.onExcluirApontamento?.(etapa, a)}
                                          data-testid={`processo-etapa-${n}-apontamento-${k}-excluir`}
                                        >
                                          {t("common.excluir", "Excluir")}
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
      )}
    </section>
  );
}
