import React from "react";
import { Item, Kpis, ListaItens } from "@/components/mapa/detalhes-lote/blocos";
import { IconeCategoria } from "@/components/mapa/detalhes-lote/pecas";
import { BarrasParticipacao, ChipSituacao } from "@/components/mapa/detalhes-lote/BlocosLote";
import { VAZIO, fmtInt, fmtNum, fmtPct, ordenarLotes } from "@/components/mapa/detalhes-lote/catalogo";
import { somarPorCategoria } from "@/domain/rebanho/somaPorCategoria";
import {
  rotuloSemIdentificador,
  agruparPosicoesDoRebanho,
  identificadorDaPosicao,
  loteDaPosicao,
  normalizarVisualizacaoRebanho,
} from "@/domain/rebanho/loteOperacional";
import "@/styles/mk-dp-lotes.css";
import { usePasto } from "@/components/mapa/detalhes-lote/pastoContexto";
import { t } from "@/lib/i18n";

/** @typedef {import('@/components/mapa/detalhes-lote/catalogo').ModeloDetalhes} ModeloDetalhes */

/**
 * Vista Resumo da aba Lotes (v12 + MAIKE-REBANHO-LOTES-01):
 *  - 5 indicadores do pasto;
 *  - agrupamento visual respeitando a preferência da fazenda:
 *      * `por_lote` (padrão): exibe cada lote operacional com subtotal (ex.: LOTE 13 — 160 cab, LOTE 14 — 140 cab,
 *        Sem lote) detalhando categoria e identificador (inclusive Sem identificador);
 *      * `por_categoria`: agrupa por categoria, exibindo lote e identificador de cada posição;
 *      * `por_identificador`: agrupa por identificador (ex.: EM ENGORDA, QUARENTENA, Sem identificador), somando
 *        sem duplicação entre lotes.
 *
 * A preferência muda APENAS a apresentação — o ledger e os saldos permanecem únicos, e tocar em qualquer linha
 * continua abrindo exatamente aquela posição.
 */
export function VistaResumo() {
  const { modelo, dados, empurrar } = usePasto();
  const m = /** @type {ModeloDetalhes} */ (modelo);
  const visualizacao = normalizarVisualizacaoRebanho(dados?.visualizacaoRebanho);
  const lotes = React.useMemo(() => ordenarLotes(m.lotes, { chave: "nome", dir: 1 }), [m.lotes]);
  const grupos = React.useMemo(() => somarPorCategoria(lotes), [lotes]);
  const secoes = React.useMemo(
    () =>
      agruparPosicoesDoRebanho(
        grupos.map((g) => ({
          ...g,
          categoria: g.principal.categoria,
          ident: g.principal.ident,
          loteOperacionalId: g.principal.loteOperacionalId,
          loteOperacionalNome: g.principal.loteOperacionalNome,
          raw: g.principal.raw,
        })),
        visualizacao,
      ),
    [grupos, visualizacao],
  );
  const pasto = m.area?.nome || dados.areaNome;
  const tituloPasto = `${pasto} (${m.resumo.cab})`;
  const temAlgumLoteNomeado = React.useMemo(() => lotes.some((l) => Boolean(l.loteOperacionalId)), [lotes]);

  const renderItem = (/** @type {any} */ g) => {
    const l = g.principal;
    const loteInfo = loteDaPosicao(l);
    const identInfo = identificadorDaPosicao(l);
    const rotuloIdent = identInfo.semIdentificador ? rotuloSemIdentificador() : identInfo.rotulo;

    if (g.posicoes.length > 1) {
      const nome = [l.categoria, identInfo.semIdentificador ? null : identInfo.rotulo].filter(Boolean).join(" · ") || l.nome;
      const peso = g.peso !== null ? `${fmtNum(g.peso, 1)} kg` : VAZIO;
      const pior = g.posicoes.reduce((a, b) => (b.gravidade > a.gravidade ? b : a));
      const contextoExtra =
        visualizacao === "por_lote"
          ? (temAlgumLoteNomeado ? rotuloIdent : null)
          : visualizacao === "por_categoria"
            ? `${loteInfo.nome} · ${rotuloIdent}`
            : loteInfo.nome;
      return (
        <Item
          textoAutomatico
          key={g.chave}
          imagem={<IconeCategoria figura={l.subicone} tamanho={30} />}
          cor={l.ident.identificadorCor}
          titulo={nome}
          title={t("livestock.cabSomadasDeEntradas", "{{nome}} · {{nome2}}: {{cab}} cab somadas de {{nPosicoes}} entradas · {{peso}}", { nome: loteInfo.nome, nome2: nome, cab: fmtInt(g.cab), nPosicoes: g.posicoes.length, peso })}
          meta={[t("livestock.cabecasCurto", "{{n}} cab", { n: fmtInt(g.cab) }), contextoExtra, t("livestock.nEntradas", "{{n}} entradas", { n: g.posicoes.length }), peso].filter(Boolean).join(" · ")}
          sub={
            <BarrasParticipacao
              curto
              cab={g.partCab !== null ? { texto: fmtPct(g.partCab), barra: g.partCab } : null}
              ua={g.partUA !== null ? { texto: fmtPct(g.partUA), barra: g.partUA } : null}
            />
          }
          chip={<ChipSituacao situacao={pior.situacao} />}
          chevron
          onClick={() => empurrar({ tipo: "lote", loteId: l.id })}
        />
      );
    }

    const tituloLinha =
      visualizacao === "por_lote" && temAlgumLoteNomeado
        ? l.categoria !== VAZIO
          ? l.categoria
          : l.nome
        : visualizacao === "por_categoria"
          ? `${loteInfo.nome}${identInfo.semIdentificador ? "" : ` · ${identInfo.rotulo}`}`
          : visualizacao === "por_identificador"
            ? `${loteInfo.nome} · ${l.categoria !== VAZIO ? l.categoria : l.nome}`
            : l.nome;

    const metaBase = String(tituloLinha).startsWith(l.categoria)
      ? l.textos.meta.replace(" cb ·", " cab ·").replace(` · ${l.categoria}`, "")
      : l.textos.meta.replace(" cb ·", " cab ·");
    const complemento =
      visualizacao === "por_lote" && temAlgumLoteNomeado
        ? rotuloIdent
        : visualizacao === "por_categoria"
          ? (identInfo.semIdentificador ? rotuloSemIdentificador() : null)
          : null;
    const metaTexto = [metaBase, complemento, l.textos.pesoKg].filter(Boolean).join(" · ");

    return (
      <Item
        textoAutomatico
        key={l.id}
        imagem={<IconeCategoria figura={l.subicone} tamanho={30} />}
        cor={l.ident.identificadorCor}
        titulo={tituloLinha}
        title={`${loteInfo.nome} · ${l.nome}: ${metaTexto}`}
        meta={metaTexto}
        sub={<BarrasParticipacao curto cab={l.valores?.partCab} ua={l.valores?.partUA} />}
        chip={<ChipSituacao situacao={l.situacao} />}
        chevron
        onClick={() => empurrar({ tipo: "lote", loteId: l.id })}
      />
    );
  };

  // Fallback legível para fazendas sem nenhum lote configurado no modo padrão `por_lote`:
  // mantém uma única lista limpa do pasto (com "Sem lote" implícito/explícito sem poluir a tela).
  const mostrarSecoes = secoes.length > 1 || visualizacao !== "por_lote" || temAlgumLoteNomeado;

  return (
    <>
      <Kpis
        colunas={5}
        className="mk-dp-resumo-indicadores"
        distribuicao="var(--mk-dp-resumo-colunas)"
        itens={[
          { chave: "cab", rotulo: t("livestock.cabecas", "Cabeças"), valor: m.resumo.cab },
          { chave: "peso", rotulo: t("livestock.pesoMedioKg", "Peso médio (kg)"), valor: m.resumo.pesoMedio },
          { chave: "projetado", rotulo: <span title={t("livestock.pesoMedioProjetadoKg", "Peso médio projetado (kg)")}>{t("livestock.projetadoKg", "Projetado (kg)")}</span>, valor: m.resumo.pesoMedioProjetado },
          { chave: "uaha", rotulo: "UA/ha", valor: m.resumo.uaHa },
          { chave: "kgpvha", rotulo: "kg PV/ha", valor: m.resumo.kgPvHa },
        ]}
      />
      {mostrarSecoes ? (
        <div className="mk-dp-resumo-grupos" data-testid="resumo-grupos-rebanho" data-visualizacao={visualizacao}>
          <p className="mk-dp-resumo-pasto-total" data-testid="resumo-pasto-total">
            {tituloPasto}
          </p>
          {secoes.map((sec) => (
            <ListaItens
              key={sec.chave}
              titulo={`${sec.titulo} · ${t("livestock.cabecasCurto", "{{n}} cab", { n: fmtInt(sec.cab) })}`}
              className="mk-dp-resumo-lotes"
              rotulo={`${sec.titulo} (${t("livestock.cabecasCurto", "{{n}} cab", { n: fmtInt(sec.cab) })})`}
            >
              {sec.itens.map(renderItem)}
            </ListaItens>
          ))}
        </div>
      ) : (
        <ListaItens
          titulo={tituloPasto}
          className="mk-dp-resumo-lotes"
          rotulo={t("livestock.lotesDoPasto", "Lotes do pasto")}
        >
          {grupos.map(renderItem)}
        </ListaItens>
      )}
    </>
  );
}

export default VistaResumo;
