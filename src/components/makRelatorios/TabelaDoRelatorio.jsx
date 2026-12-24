import React, { useMemo } from "react";
import Base1Grid from "@/components/cadastro/base1/Base1Grid";
import { PortalComprasSkinContext } from "@/components/cadastro/base1/portalComprasSkinContext";
import { useCelular } from "@/components/common/MobileSheet";
import { nomeDaCor } from "@/domain/makRelatorios/palavras";
import { celulaNaTela, colunasNaTela } from "@/domain/makRelatorios/valores";
import { t } from "@/lib/i18n";
import { grandezaDoCampo } from "../../../compartilhado/plataforma/campos.js";
import { ehNumerico } from "../../../compartilhado/plataforma/index.js";
import { corDoNumero } from "../../../compartilhado/plataforma/relatorios/destaques.js";

/** @typedef {import("@/domain/makRelatorios/valores").ColunaPronta} ColunaPronta @typedef {import("@/domain/makRelatorios/valores").LinhaPronta} LinhaPronta */
const NADA_MARCADO = /** @type {Set<string>} */ (new Set());
const nada = () => {};
const LARGURA_DO_NUMERO = 140;
/** Cruzado são muitas colunas do mesmo número: mais justas, para o total caber na tela. */
const LARGURA_CRUZADA = 114;
const LARGURA_DO_TEXTO = 190;
const aDireita = (/** @type {ColunaPronta} */ c) => Boolean(c.porcento) || ehNumerico(c.tipo);

const ehDinheiro = (/** @type {ColunaPronta} */ c) => ehNumerico(c.tipo) && Boolean(grandezaDoCampo(/** @type {any} */ (c)).dinheiro);

/** @typedef {readonly import("../../../compartilhado/plataforma/relatorios/destaques.js").Destaque[]|undefined} Destaques */
/** A cor do número nesta linha; o cruzado olha cada célula. Total e subtotal não ganham cor. @param {Destaques} destaques @param {ColunaPronta} c @param {LinhaPronta} l */
const corDa = (destaques, c, l) => (!destaques || l.tipo !== "linha" || c.cruza?.total ? null : corDoNumero(destaques, c.cruza?.coluna ?? c.id, l.valores[c.id]));
/** O número com a cor dele, uma forma para quem não distingue as cores e o nome para quem ouve a tela. @param {{ cor: string|null, children: React.ReactNode }} props */
const Pintado = ({ cor, children }) => (cor ? <span className={`mk-rel__cor is-${cor}`}>{children}<span className="sr-only"> ({nomeDaCor(cor)})</span></span> : <>{children}</>);

/** O nome da linha de soma; o do subtotal leva o grupo dele, que pode ser a unidade escrita ao lado do número. @param {ColunaPronta[]} todas @param {LinhaPronta} l */
const nomeDaSoma = (todas, l) => {
  if (l.tipo === "total") return t("reports.total", "Total");
  const grupo = todas.find((c) => c.grupo);
  return t("reports.totalDe", "Total de {{nome}}", { nome: (grupo && celulaNaTela(grupo, l)) || t("reports.naoInformado", "Não informado") });
};
/** O texto de cada célula; a linha de soma diz o que ela é na primeira coluna de texto. @param {ColunaPronta[]} colunas @param {ColunaPronta[]} [todas] com a unidade, que não vira coluna */
export const textosDaLinha = (colunas, todas = colunas) => (/** @type {LinhaPronta} */ l) => {
  const textos = colunas.map((c) => celulaNaTela(c, l));
  if (l.tipo !== "linha") { const i = colunas.findIndex((c) => !aDireita(c)); if (i >= 0) { colunas.forEach((c, n) => { if (c.grupo) textos[n] = ""; }); textos[i] = nomeDaSoma(todas, l); } }
  return textos;
};

/** De que linha se fala: o nome, e o valor de cada grupo dela. Na lista, é o próprio registro. Na linha do total, não há o que abrir. A unidade ao
 * lado do número também separa a linha, mesmo sem coluna. @param {ColunaPronta[]} todas @param {LinhaPronta} l @returns {QualLinha|null} */
const queLinha = (todas, l) => {
  if (l.registro) return { nome: todas.map((c) => celulaNaTela(c, l)).find(Boolean) || t("reports.registro", "Registro"), registro: l.registro };
  const grupos = todas.filter((c) => c.grupo).slice(0, l.tipo === "subtotal" ? 1 : undefined);
  const comColuna = colunasNaTela(todas).filter((c) => grupos.includes(c));
  if (l.tipo === "total" || !grupos.length) return null;
  return { nome: (comColuna.length ? comColuna : grupos).map((c) => celulaNaTela(c, l) || t("reports.naoInformado", "Não informado")).join(" · "), dentro: Object.fromEntries(grupos.map((c) => [c.id, l.valores[c.id] ?? null])) };
};
/** `dentro`: o valor de cada grupo da linha agrupada; `registro`: o que se abre, na lista; `separa`: é um ponto do gráfico com mais de uma cor (pagar e receber), que não se somam. @typedef {{ nome: string, separa?: boolean, dentro?: Record<string, any>, registro?: LinhaPronta["registro"] }} QualLinha */
/** @typedef {(linha: QualLinha) => void} AoAbrirLinha */
/** @param {{ linha: QualLinha, aoAbrir: AoAbrirLinha, className: string, children?: React.ReactNode }} props */
const Abrir = ({ linha, aoAbrir, className, children }) => (
  <button type="button" className={className} aria-label={linha.registro ? t("reports.abrirNome", "Abrir {{nome}}", { nome: linha.nome }) : t("reports.verRegistrosDe", "Ver os registros de {{nome}}", { nome: linha.nome })} onClick={(e) => { e.stopPropagation(); aoAbrir(linha); }}>{children}</button>
);

/** No celular, a linha tem o nome e o número principal em cima e o resto embaixo. @param {{ colunas: ColunaPronta[], todas: ColunaPronta[], textos: string[], l: LinhaPronta, destaques: Destaques, aoAbrir?: AoAbrirLinha|null }} props */
function LinhaCelular({ colunas, todas, textos, l, destaques, aoAbrir = null }) {
  const linha = aoAbrir ? queLinha(todas, l) : null;
  // Cruzado, o número da linha é o total dela; os meses vão embaixo, com o nome.
  const cruzado = colunas.some((c) => c.cruza);
  const serve = (/** @type {ColunaPronta} */ c) => !c.porcento && (!cruzado || c.cruza?.total === true);
  const dinheiro = colunas.findIndex((c) => !c.grupo && serve(c) && ehDinheiro(c));
  const principal = dinheiro >= 0 ? dinheiro : colunas.findIndex((c) => aDireita(c) && serve(c));
  const variacao = colunas.findIndex((c) => c.porcento === "variacao" && (!cruzado || c.cruza?.total === true));
  const nome = Math.max(0, colunas.findIndex((c, i) => i !== principal && (textos[i] || c.grupo) && !aDireita(c)));
  // "120 L" se entende sozinho; dois valores em reais, ou duas quantidades em litros, não.
  const sozinho = (/** @type {ColunaPronta} */ c) => !ehDinheiro(c) && Boolean(l.unidades[c.id]) && !colunas.some((x) => x.id !== c.id && l.unidades[x.id] === l.unidades[c.id]);
  const resto = colunas.flatMap((c, i) => {
    if (i === nome || i === principal || i === variacao || !textos[i]) return [];
    const texto = c.porcento === "parte" && !c.cruza ? t("reports.parteDoTotal", "{{valor}} do total", { valor: textos[i] }) : c.cruza || (aDireita(c) && !sozinho(c)) ? t("reports.nomeEValor", "{{nome}}: {{valor}}", { nome: c.nome, valor: textos[i] }) : textos[i];
    return [<Pintado key={c.id} cor={corDa(destaques, c, l)}>{texto}</Pintado>];
  });
  return (
    <li className={l.tipo === "linha" ? undefined : "is-soma"} data-testid="relatorio-linha">
      {linha && aoAbrir ? <Abrir linha={linha} aoAbrir={aoAbrir} className="mk-rel__toque" /> : null}
      <b>{textos[nome] || (colunas[nome]?.grupo ? t("reports.naoInformado", "Não informado") : "–")}</b>
      {principal >= 0 ? <b className="mk-rel__num"><Pintado cor={corDa(destaques, colunas[principal], l)}>{textos[principal] || "–"}</Pintado></b> : null}
      {/* Cruzado, cada mês com o valor dele, sem se separarem na quebra de linha. */}
      {cruzado ? <span className="mk-rel__meses">{resto.map((x, i) => <span key={i}>{x}</span>)}</span> : <span>{resto.map((x, i) => <React.Fragment key={x.key}>{i ? " · " : ""}{x}</React.Fragment>)}</span>}
      {variacao >= 0 ? <span className="mk-rel__num"><Pintado cor={corDa(destaques, colunas[variacao], l)}>{textos[variacao]}</Pintado></span> : null}
    </li>
  );
}

/**
 * O relatório pronto: a tabela do sistema, na ordem em que o servidor mandou, com os subtotais e o total de tudo.
 * @param {{ colunas: ColunaPronta[], linhas: LinhaPronta[], total: LinhaPronta|null, carregando?: boolean, ordem?: { coluna: string, sentido: string }|null, aoOrdenar?: ((coluna: string) => void)|null, ordenaveis?: string[], destaques?: Destaques, aoAbrirLinha?: AoAbrirLinha|null }} props `aoAbrirLinha`: mostra os registros que a formam
 */
export default function TabelaDoRelatorio({ colunas: todas, linhas, total, carregando = false, ordem = null, aoOrdenar = null, ordenaveis = [], destaques = undefined, aoAbrirLinha = null }) {
  const celular = useCelular();
  const colunas = useMemo(() => colunasNaTela(todas), [todas]);
  const prontas = useMemo(() => { const escrever = textosDaLinha(colunas, todas); return linhas.map((l, i) => ({ id: String(i), l, textos: escrever(l) })); }, [colunas, todas, linhas]);
  const doTotal = useMemo(() => (total ? textosDaLinha(colunas, todas)(total) : null), [colunas, todas, total]);
  const vazio = t("reports.nadaNoPeriodo", "Nada encontrado com este período e estas condições");
  if (celular) {
    return prontas.length ? (
      <ul className="mk-rel__linhas">
        {prontas.map((p) => <LinhaCelular key={p.id} colunas={colunas} todas={todas} {...p} destaques={destaques} aoAbrir={aoAbrirLinha} />)}
        {total && doTotal ? <LinhaCelular colunas={colunas} todas={todas} textos={doTotal} l={total} destaques={destaques} /> : null}
      </ul>
    ) : <p className="mk-studio__cartao mk-studio__nota">{vazio}</p>;
  }
  // Agrupado só por número, o botão vai na primeira coluna: o teclado também abre.
  const noNome = Math.max(0, colunas.findIndex((c) => !aDireita(c)));
  const abrir = (/** @type {any} */ p) => { const linha = queLinha(todas, p.l); if (linha) aoAbrirLinha?.(linha); };
  const comAbrir = (/** @type {any} */ p, /** @type {number} */ i, /** @type {React.ReactNode} */ dentro) => { const linha = aoAbrirLinha && i === noNome ? queLinha(todas, p.l) : null; return linha && aoAbrirLinha ? <Abrir linha={linha} aoAbrir={aoAbrirLinha} className="mk-rel__abre">{dentro}</Abrir> : dentro; };
  const desenhar = (/** @type {any} */ p, /** @type {number} */ i) => comAbrir(p, i, p.l.tipo === "linha" ? (p.textos[i] ? <Pintado cor={corDa(destaques, colunas[i], p.l)}>{p.textos[i]}</Pintado> : <span className="mk-rel__vazio">–</span>) : <b>{p.textos[i]}</b>);
  return (
    <PortalComprasSkinContext.Provider value>
      <Base1Grid
        columns={colunas.map((c, i) => ({ key: c.id, label: c.nome, sortable: Boolean(aoOrdenar) && ordenaveis.includes(c.id), align: aDireita(c) ? "right" : undefined, width: c.cruza ? LARGURA_CRUZADA : aDireita(c) ? LARGURA_DO_NUMERO : LARGURA_DO_TEXTO, text: (/** @type {any} */ p) => p.textos[i], render: (/** @type {any} */ p) => desenhar(p, i) }))}
        rows={prontas} loading={carregando} referenceHeaders colunaSelecao={false} selecaoSticky={false} emptyText={vazio}
        sort={ordem ? { key: ordem.coluna, dir: ordem.sentido === "decresce" ? "desc" : "asc" } : undefined} onSort={aoOrdenar ?? undefined}
        selected={NADA_MARCADO} onOpen={aoAbrirLinha ? abrir : undefined} onSelectClick={nada} onToggle={nada} onToggleAll={nada}
        footer={doTotal ? <tr data-testid="relatorio-total">{doTotal.map((x, i) => <td key={colunas[i].id} className={aDireita(colunas[i]) ? "mk-rel__num" : undefined}><b>{x}</b></td>)}</tr> : null}
      />
    </PortalComprasSkinContext.Provider>
  );
}

/** As primeiras linhas, na prévia de quem monta. @param {{ resultado: any }} props */
export function TabelaDaPrevia({ resultado }) {
  const colunas = colunasNaTela(resultado.colunas);
  const escrever = textosDaLinha(colunas, resultado.colunas);
  const mais = (resultado.linhas_no_total ?? 0) - resultado.linhas.length;
  const linha = (/** @type {LinhaPronta} */ l, /** @type {number|string} */ k) => <tr key={k} className={l.tipo === "linha" ? undefined : "is-soma"}>{escrever(l).map((x, i) => <td key={colunas[i].id} className={aDireita(colunas[i]) ? "mk-rel__num" : undefined}><Pintado cor={corDa(resultado.destaques, colunas[i], l)}>{x || "–"}</Pintado></td>)}</tr>;
  return (
    <div className="mk-rel__previa">
      <table>
        <thead><tr>{colunas.map((c) => <th key={c.id} scope="col" className={aDireita(c) ? "mk-rel__num" : undefined}>{c.nome}</th>)}</tr></thead>
        <tbody>{resultado.linhas.map(linha)}{resultado.total ? linha(resultado.total, "total") : null}</tbody>
      </table>
      {mais > 0 ? <small className="mk-studio__nota" data-testid="relatorio-previa-mais">{resultado.total ? t("reports.maisLinhasETotal", { one: "Mais {{count}} linha. O total é de todas.", other: "Mais {{count}} linhas. O total é de todas." }, { count: mais }) : t("reports.maisLinhas", { one: "Mais {{count}} linha.", other: "Mais {{count}} linhas." }, { count: mais })}</small> : null}
    </div>
  );
}
