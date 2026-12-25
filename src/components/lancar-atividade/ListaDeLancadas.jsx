import React, { useMemo, useRef, useState } from "react";
import "@/styles/lancar-atividade.css";
import "@/styles/atividades-sem-areas.css";
import { ICONE_DO_CONTROLE } from "@/lib/icones/iconesDoSistema";
import { Cartao, Nota } from "@/components/lotes/LancLotePadrao";
import { LancLoteAdicionar, LancLoteAviso } from "@/components/lotes/LancamentoLoteUi";
import B1Escolha from "@/components/cadastro/base1/B1Escolha";
import ErroDeLeitura from "@/components/lancar-atividade/ErroDeLeitura";
import { textoDaMaquina, textoDaPessoa } from "@/components/processos-area/SecoesRecursos";
import {
  FILTROS_LANCADAS,
  diaBr,
  etiquetaDaLancada,
  filtrarLancadas,
  lancadasPorMes,
  mesCurto,
  numeroBr,
  origemDaLancada,
  quantidadeDaLancada,
  rotuloDaQuantidadeFeita,
  temPasto,
} from "@/components/lancar-atividade/regrasDaTela";
import { unidadeCurta } from "@/components/lancar-atividade/servicosDoPasto";
import { t } from "@/lib/i18n";

// R17: os ícones vêm da biblioteca única.
const ChevronRight = ICONE_DO_CONTROLE.seguinte.web;
const ChevronDown = ICONE_DO_CONTROLE.setaAbaixo.web;

/** A opção que não filtra. */
const TODOS = "#todos";

/**
 * D-PROD-540 — "Lançadas" (desenho aprovado): o filtro Todas / Planejado / Sem planejamento e as lançadas por mês,
 * com o total de ha do mês. Cada linha: o dia, o tipo, a origem (Planejado · Etapa N ou Sem planejamento) e a
 * quantidade. Tocar na linha abre o detalhe (Voltar / Excluir / Editar). `comPasto` mostra o pasto na linha (a tela do
 * menu, que lista todos os pastos).
 *
 *
 * D-PROD-561: na lista de todos os pastos o filtro é Todas / Com áreas / Sem áreas (`FILTROS_LANCADAS`) e cada linha
 * tem a etiqueta do pasto ou, sem áreas, do centro de custo. A lista de UM pasto passa `filtros={FILTROS_ORIGEM}`
 * (Planejado / Sem planejamento). `onLancar` põe o "+ Lançar atividade" no fim da lista.
 *
 * D-PROD-567: `falhou` (a leitura deu erro): no lugar de "Nada lançado ainda", a nota de erro com "Tentar de novo".
 *
 * D-PROD-880: os campos criados no MAK Studio aparecem na linha (até três valores) e os de escolha viram filtro.
 *
 * O mesmo desenho no celular, no tablet e no computador: o filtro em chips, um cartão por mês e uma linha por lançada.
 *
 * @param {{ itens: any[], filtro: string, onFiltro: (f: string) => void, onAbrir: (item: any) => void, comPasto?: boolean, carregando?: boolean,
 *   filtros?: ReadonlyArray<{ valor: string, rotulo: string }>, onLancar?: (() => void) | null, falhou?: boolean, onTentarDeNovo?: (() => void) | null,
 *   mais?: import("@/components/makStudio/maisCampos").MaisCamposDoCadastro|null }} props
 */
export default function ListaDeLancadas({ itens, filtro, onFiltro, onAbrir, comPasto = false, carregando = false, filtros = FILTROS_LANCADAS, onLancar = null, falhou = false, onTentarDeNovo = null, mais = null }) {
  const [dosCriados, setDosCriados] = useState(/** @type {Record<string, string>} */ ({}));
  const filtrosCriados = useMemo(() => (mais?.colunas ?? []).filter((c) => c.filtroRapido).map((c) => ({
    id: c.id, rotulo: c.label, valores: [...new Set(itens.map((i) => String(mais?.valor(i.apontamento, c.id) || "")).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
  })).filter((f) => f.valores.length > 0), [mais, itens]);
  const escolhidos = filtrosCriados.filter((f) => dosCriados[f.id]);
  const meses = lancadasPorMes(filtrarLancadas(itens, filtro).filter((i) => escolhidos.every((f) => mais?.valor(i.apontamento, f.id) === dosCriados[f.id])));
  /** "12 lançamentos · 60 ha" do mês. @param {{ ha: number, itens: any[] }} m */
  const totalDoMes = (m) => [m.ha > 0 ? `${numeroBr(m.ha)} ha` : null, t("activities.nLancamentos", { one: "{{count}} lançamento", other: "{{count}} lançamentos" }, { count: m.itens.length })].filter(Boolean).join(" · ");
  return (
    <div className="mk-ati__lista" data-testid="atividade-lancadas">
      <div className="mk-mv__setores mk-lt__chips mk-ati__filtro" role="radiogroup" aria-label={t("activities.filtroDasLancadas", "Filtro das lançadas")}>
        {filtros.map((f) => (
          <button key={f.valor} type="button" role="radio" aria-checked={filtro === f.valor} className={`mk-mv__setor${filtro === f.valor ? " is-on" : ""}`} onClick={() => onFiltro(f.valor)}>
            {f.rotulo}
          </button>
        ))}
        {filtrosCriados.map((f) => <FiltroDoCampo key={f.id} filtro={f} valor={dosCriados[f.id] ?? ""} onEscolher={(v) => setDosCriados((d) => ({ ...d, [f.id]: v }))} />)}
      </div>
      {carregando ? <Nota>{t("activities.lendoOsLancamentos", "Lendo os lançamentos…")}</Nota> : null}
      {falhou ? <ErroDeLeitura texto={t("activities.naoDeuParaLerAsAtividadesConfira", "Não deu para ler as atividades. Confira a internet.")} onTentarDeNovo={onTentarDeNovo} /> : null}
      {!carregando && !falhou && !meses.length ? <p className="mk-ati__vazio">{t("activities.nadaLancadoAinda", "Nada lançado ainda.")}</p> : null}
      {meses.map((m) => (
        <section key={m.chave} className="mk-mv__card" aria-label={m.titulo} data-testid="atividade-mes">
          <div className="mk-ati__mes">
            <h3 className="mk-mv__card-tit">{m.titulo}</h3>
            <span className="mk-ati__mes-total">{totalDoMes(m)}</span>
          </div>
          {m.itens.map((i) => (
            <button key={i.chave} type="button" className="mk-ati__lancada" onClick={() => onAbrir(i)} data-testid="atividade-lancada">
              <span className="mk-ati__dia" aria-hidden="true">
                <b>{String(i.data || "").slice(8, 10)}</b>
                <span>{mesCurto(i.data)}</span>
              </span>
              <span className="mk-ati__linha-txt">
                <span className="mk-ati__linha-nome">{String(i.tipo_nome || "Atividade").toUpperCase()}</span>
                <span className="mk-ati__linha-sub">
                  {comPasto || !temPasto(i) ? (
                    <span className={`mk-ati-sa__etiqueta${temPasto(i) ? "" : " is-centro"}`} data-testid="atividade-lancada-etiqueta">{etiquetaDaLancada(i)}</span>
                  ) : null}
                  {origemDaLancada(i)}
                  <EtiquetasCriadas valores={mais?.naLinha(i.apontamento) ?? []} />
                </span>
              </span>
              <span className="mk-ati__linha-qtd">{quantidadeDaLancada(i)}</span>
              <ChevronRight size={16} className="mk-ati__linha-chev" aria-hidden />
            </button>
          ))}
        </section>
      ))}
      {onLancar ? <LancLoteAdicionar onClick={onLancar} testId="atividade-lista-lancar">{t("activities.lancarAtividade", "Lançar atividade")}</LancLoteAdicionar> : null}
    </div>
  );
}

/** "UREIA · 15 SC = 750 kg" (com a unidade convertida) ou "UREIA · 750 kg". @param {any} p */
const textoDoProduto = (p) => {
  const nome = String(p?.produto_nome || t("activities.produto", "Produto")).toUpperCase();
  const est = Number(p?.quantidade_estoque);
  const q = Number(p?.quantidade);
  const unEst = String(p?.unidade_estoque || "").toUpperCase() === "KG" ? "kg" : String(p?.unidade_estoque || "");
  const convertida = p?.unidade && p?.unidade_estoque && String(p.unidade).toUpperCase() !== String(p.unidade_estoque).toUpperCase() && Number.isFinite(est);
  const quanto = convertida ? `${numeroBr(q)} ${p.unidade} = ${numeroBr(est)} ${unEst}` : `${numeroBr(q)} ${unEst || p?.unidade || ""}`.trim();
  return [nome, quanto, p?.local_nome ? String(p.local_nome).toUpperCase() : null].filter(Boolean).join(" · ");
};

/**
 * A máquina no detalhe da lançada: "TRATOR 1 + GRADE — JOÃO · GRADAGEM · 12 ha — 1.200 → 1.208 h (8 h)". O que ela fez
 * (operador, serviço e área) só aparece quando foi lançado, na unidade em que a atividade é medida; as horas só com a
 * leitura final.
 * @param {any} m @param {unknown} [medidoEm] a medida da atividade (`HA`, `METRO`…)
 */
export const textoDaMaquinaDaLancada = (m, medidoEm = "HA") => {
  const nome = `${String(m?.bem_nome || "—").toUpperCase()}${m?.implemento_nome ? ` + ${String(m.implemento_nome).toUpperCase()}` : ""}`;
  const area = m?.area_feita !== null && m?.area_feita !== undefined && m?.area_feita !== "" ? `${numeroBr(Number(String(m.area_feita).replace(",", ".")))} ${unidadeCurta(medidoEm || "HA")}`.trim() : "";
  const feito = [m?.operador_nome, m?.servico_nome, area].filter(Boolean).map(String).join(" · ");
  const horas = m?.leitura_final !== null && m?.leitura_final !== undefined && m?.leitura_final !== "" ? textoDaMaquina(m).split(": ").slice(1).join(": ") : "";
  return [nome, feito, horas].filter(Boolean).join(" — ");
};

/** Os campos criados preenchidos, numa linha deles no celular e ao lado da origem no computador. @param {{ valores: string[] }} props */
const EtiquetasCriadas = ({ valores }) => (valores.length ? (
  <span className="mk-ati-sa__criadas">
    {valores.map((v, k) => <span key={k} className="mk-ati-sa__etiqueta" data-testid="atividade-lancada-criado">{v}</span>)}
  </span>
) : null);

/**
 * O filtro de um campo criado: a pílula com o nome dele, que abre a escolha do sistema. Escolhido, a pílula diz o valor.
 * @param {{ filtro: { id: string, rotulo: string, valores: string[] }, valor: string, onEscolher: (v: string) => void }} props
 */
function FiltroDoCampo({ filtro, valor, onEscolher }) {
  const [aberto, setAberto] = useState(false);
  const botao = useRef(/** @type {HTMLButtonElement|null} */ (null));
  return (
    <>
      <button ref={botao} type="button" aria-haspopup="dialog" aria-label={filtro.rotulo} className={`mk-mv__setor mk-ati__filtro-criado${valor ? " is-on" : ""}`} onClick={() => setAberto(true)} data-testid={`atividade-filtro-${filtro.id}`}>
        {valor || filtro.rotulo}
        <ChevronDown size={14} aria-hidden />
      </button>
      <B1Escolha
        aberto={aberto}
        onFechar={() => setAberto(false)}
        ancora={() => botao.current}
        titulo={filtro.rotulo}
        valor={valor || TODOS}
        opcoes={[{ id: TODOS, rotulo: t("common.todos", "Todos") }, ...filtro.valores.map((v) => ({ id: v, rotulo: v }))]}
        onEscolher={(v) => onEscolher(v === TODOS ? "" : v)}
        semPesquisa={filtro.valores.length <= 8}
      />
    </>
  );
}

/**
 * O detalhe da lançada: origem, pasto ou centro de custo, data, operador responsável, área, produtos, máquinas e mão
 * de obra, os campos criados no MAK Studio que estão preenchidos; a nota do Excluir.
 * @param {{ item: any, erro?: string|null, mais?: import("@/components/makStudio/maisCampos").MaisCamposDoCadastro|null }} props
 */
export function DetalheDaLancada({ item, erro = null, mais = null }) {
  const linhas = [
    { rotulo: t("activities.origem", "Origem"), valor: origemDaLancada(item) },
    temPasto(item) ? { rotulo: t("activities.pasto", "Pasto"), valor: String(item.area_nome || "—").toUpperCase() } : { rotulo: t("activities.centroDeCusto", "Centro de custo"), valor: String(item.centro_custo_nome || "—").toUpperCase() },
    { rotulo: t("activities.data", "Data"), valor: diaBr(item.data) || "—" },
    { rotulo: t("activities.operadorResponsavel", "Operador responsável"), valor: String(item.operador_nome || item.usuario_nome || "—").toUpperCase() },
    { rotulo: rotuloDaQuantidadeFeita(item, temPasto(item)), valor: Number(item.quantidade) > 0 ? quantidadeDaLancada(item) : t("activities.naoInformada", "Não informada") },
    { rotulo: t("activities.produtos", "Produtos"), valor: (item.produtos ?? []).map(textoDoProduto).join("\n") || t("activities.nenhum2", "Nenhum") },
    { rotulo: t("activities.maquinas", "Máquinas"), valor: (item.maquinas ?? []).map((/** @type {any} */ m) => textoDaMaquinaDaLancada(m, item.medido_em)).join("\n") || t("machinery.nenhuma", "Nenhuma") },
    { rotulo: t("activities.maoDeObra", "Mão de obra"), valor: (item.mao_de_obra ?? []).map(textoDaPessoa).join("\n") || t("activities.ninguem2", "Ninguém") },
    ...(item.observacao ? [{ rotulo: t("activities.observacao", "Observação"), valor: String(item.observacao) }] : []),
    ...(mais ? mais.preenchidos(item.apontamento).map((c) => ({ rotulo: c.rotulo, valor: c.texto })) : []),
  ];
  return (
    <>
      <Cartao titulo={String(item.tipo_nome || "Atividade").toUpperCase()} testId="atividade-lancada-detalhe">
        <dl className="mk-ati__dados">
          {linhas.map((l, n) => (
            <div key={`${n}-${l.rotulo}`}>
              <dt>{l.rotulo}</dt>
              <dd>{l.valor}</dd>
            </div>
          ))}
        </dl>
      </Cartao>
      <Nota>{t("activities.excluirTiraOLancamentoDasTelasE", "Excluir tira o lançamento das telas e das contas, e o estoque volta ao que era.")}</Nota>
      {erro ? <LancLoteAviso tom="vermelho" role="alert">{erro}</LancLoteAviso> : null}
    </>
  );
}
