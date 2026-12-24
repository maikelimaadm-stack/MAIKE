import React, { useLayoutEffect, useRef, useState } from "react";
import { Nota } from "@/components/makStudio/PecasDoStudio";
import { altura, encurtar, marcaNaTela, marcasDoEixo, nomeDoPonto, porQueNaoDesenha, seriesNaTela } from "@/domain/makRelatorios/grafico";
import { colunasDoPlano, porcento, valorNaTela } from "@/domain/makRelatorios/valores";
import { numeroNaTela } from "@/lib/regional/formato";
import { t } from "@/lib/i18n";
import { OUTROS } from "../../../compartilhado/plataforma/relatorios/grafico.js";

/** @typedef {import("@/domain/makRelatorios/grafico").GraficoPronto} GraficoPronto @typedef {import("@/domain/makRelatorios/grafico").ColunaPronta} ColunaPronta */
/** @typedef {ReturnType<typeof seriesNaTela>[number]} SerieNaTela */
const ALTURA = 220;
const MARGEM = Object.freeze({ topo: 18, base: 24, direita: 10 });
const LARGURA_DO_NOME = 58;
const LARGURA_DE_LETRA = 6.4;
const BARRA_MAXIMA = 24;
const PONTOS_COM_VALOR = 12;
const cor = (/** @type {string} */ c) => `var(--mk-graf-${c})`;

/** A largura que o desenho tem de verdade, para a letra nunca encolher. @returns {[React.RefObject<HTMLDivElement>, number]} */
const useLargura = () => {
  const ref = useRef(/** @type {HTMLDivElement|null} */ (null));
  const [largura, setLargura] = useState(640);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const medir = () => { if (el.clientWidth) setLargura(el.clientWidth); };
    medir();
    if (typeof ResizeObserver === "undefined") return undefined;
    const o = new ResizeObserver(medir);
    o.observe(el);
    return () => o.disconnect();
  }, []);
  return [/** @type {React.RefObject<HTMLDivElement>} */ (ref), largura];
};

/** Cada cor com o nome. @param {{ itens: Array<{ id: string, cor: string, titulo: string, valor?: string }> }} props */
const Legenda = ({ itens }) => (
  <ul className="mk-graf__legenda" data-testid="grafico-legenda">
    {itens.map((s) => <li key={s.id}><i style={{ background: cor(s.cor) }} aria-hidden /><span>{s.titulo}</span>{s.valor ? <b>{s.valor}</b> : null}</li>)}
  </ul>
);
/** O ponto escolhido, com o valor de cada série. @param {{ titulo: string, series: SerieNaTela[], valores: Record<string, string|null>, unidade: string|undefined, x: number, largura: number }} props */
const Balao = ({ titulo, series, valores, unidade, x, largura }) => (
  <div className={x > largura / 2 ? "mk-graf__balao is-esq" : "mk-graf__balao"} style={{ left: x }} role="status">
    <b>{titulo}</b>
    {series.map((s) => <span key={s.id}><i style={{ background: cor(s.cor) }} aria-hidden />{series.length > 1 ? `${s.titulo}: ` : ""}{(s.medida && valorNaTela(s.medida, valores[s.id], unidade)) || t("reports.semValor", "Sem dados")}</span>)}
  </div>
);

/** Uma coluna com a ponta arredondada e a base reta. */
const caminhoDaColuna = (/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ l, /** @type {number} */ h, /** @type {boolean} */ paraBaixo) => {
  const r = Math.min(4, l / 2, h);
  return paraBaixo ? `M${x},${y}h${l}v${h - r}q0,${r} ${-r},${r}h${2 * r - l}q${-r},0 ${-r},${-r}z` : `M${x},${y + h}v${r - h}q0,${-r} ${r},${-r}h${l - 2 * r}q${r},0 ${r},${r}v${h - r}z`;
};

/** Colunas e linha dividem o eixo de baixo e a escala do lado. @param {{ g: GraficoPronto, nomes: string[], series: SerieNaTela[], rotulo: string }} props */
function EmPe({ g, nomes, series, rotulo }) {
  const [ref, largura] = useLargura();
  const [marcado, setAtivo] = useState(/** @type {number|null} */ (null));
  // O resultado novo pode ter menos pontos do que o que estava na tela.
  const ativo = marcado !== null && marcado < g.pontos.length ? marcado : null;
  const linha = g.tipo === "linha";
  const empilha = g.empilha && !linha;
  const totais = g.pontos.map((p) => series.reduce((n, s) => n + (altura(p.valores[s.id]) ?? 0), 0));
  const marcas = marcasDoEixo(empilha ? totais : g.pontos.flatMap((p) => series.flatMap((s) => altura(p.valores[s.id]) ?? [])));
  const [menor, maior] = [marcas[0], marcas[marcas.length - 1]];
  const escritas = marcas.map(marcaNaTela);
  const esquerda = Math.max(...escritas.map((m) => m.length)) * LARGURA_DE_LETRA + 12;
  const util = Math.max(40, largura - esquerda - MARGEM.direita);
  const passo = util / g.pontos.length;
  const chao = ALTURA - MARGEM.base;
  const y = (/** @type {number} */ v) => MARGEM.topo + ((maior - v) / (maior - menor || 1)) * (chao - MARGEM.topo);
  const x = (/** @type {number} */ i) => esquerda + passo * (i + 0.5);
  const cada = Math.max(1, Math.ceil(LARGURA_DO_NOME / passo));
  const letras = Math.floor((passo * cada) / LARGURA_DE_LETRA) - 1;
  const porPonto = empilha ? 1 : series.length;
  const barra = Math.max(1, Math.min(BARRA_MAXIMA, (passo * 0.72) / porPonto));
  const escolher = (/** @type {React.PointerEvent<SVGSVGElement>} */ e) => { const i = Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left - esquerda) / passo); setAtivo(i >= 0 && i < g.pontos.length ? i : null); };
  const teclar = (/** @type {React.KeyboardEvent<SVGSVGElement>} */ e) => {
    const anda = /** @type {Record<string, number>} */ ({ ArrowLeft: -1, ArrowRight: 1 })[e.key];
    if (anda) { e.preventDefault(); setAtivo((i) => Math.max(0, Math.min(g.pontos.length - 1, i === null ? 0 : i + anda))); } else if (e.key === "Escape") setAtivo(null);
  };
  const comValor = !linha && series.length === 1 && g.pontos.length <= PONTOS_COM_VALOR && passo > 44;

  const doPonto = (/** @type {GraficoPronto["pontos"][number]} */ p, /** @type {number} */ i) => {
    let soma = 0;
    return series.map((s, n) => {
      const v = altura(p.valores[s.id]);
      if (v === null || v === 0) return null;
      const base = empilha ? soma : 0;
      if (empilha) soma += v;
      const [de, ate] = [y(Math.max(base, base + v)), y(Math.min(base, base + v))];
      const px = empilha ? x(i) - barra / 2 : x(i) + (n - series.length / 2) * barra + (series.length > 1 ? 1 : 0);
      const h = Math.max(1, ate - de - (empilha && base ? 2 : 0));
      const l = Math.max(1, barra - (series.length > 1 && !empilha ? 2 : 0));
      const ultima = !empilha || !series.slice(n + 1).some((o) => (altura(p.valores[o.id]) ?? 0) !== 0);
      return ultima ? <path key={s.id} d={caminhoDaColuna(px, de, l, h, v < 0)} fill={cor(s.cor)} /> : <rect key={s.id} x={px} y={de} width={l} height={h} fill={cor(s.cor)} />;
    });
  };
  /** A linha para onde não há valor, em vez de atravessar. @param {SerieNaTela} s */
  const traco = (s) => { let solto = true; return g.pontos.map((p, i) => { const v = altura(p.valores[s.id]); if (v === null) { solto = true; return ""; } const d = `${solto ? "M" : "L"}${x(i)},${y(v)}`; solto = false; return d; }).join(""); };

  return (
    <div ref={ref} className="mk-graf__area">
      <svg width={largura} height={ALTURA} role="img" aria-label={rotulo} tabIndex={0} onPointerMove={escolher} onPointerDown={escolher} onPointerLeave={() => setAtivo(null)} onBlur={() => setAtivo(null)} onKeyDown={teclar}>
        {marcas.map((m, i) => <g key={m}><line x1={esquerda} x2={largura - MARGEM.direita} y1={y(m)} y2={y(m)} className={m === 0 ? "is-zero" : undefined} /><text x={esquerda - 6} y={y(m) + 4} textAnchor="end">{escritas[i]}</text></g>)}
        {ativo !== null ? <rect className="mk-graf__faixa" x={esquerda + passo * ativo} y={MARGEM.topo} width={passo} height={chao - MARGEM.topo} /> : null}
        {linha ? series.map((s) => <path key={s.id} d={traco(s)} className="mk-graf__linha" stroke={cor(s.cor)} />) : g.pontos.map((p, i) => <g key={i}>{doPonto(p, i)}</g>)}
        {linha ? series.map((s) => g.pontos.map((p, i) => { const v = altura(p.valores[s.id]); return v !== null && (i === ativo || g.pontos.length === 1 || (altura(g.pontos[i - 1]?.valores[s.id]) === null && altura(g.pontos[i + 1]?.valores[s.id]) === null)) ? <circle key={`${s.id}${i}`} cx={x(i)} cy={y(v)} r={4} fill={cor(s.cor)} /> : null; })) : null}
        {comValor ? g.pontos.map((p, i) => { const v = altura(p.valores[series[0].id]); return v === null ? null : <text key={i} className="is-valor" x={x(i)} y={v < 0 ? y(v) + 14 : y(v) - 5} textAnchor="middle">{marcaNaTela(v)}</text>; }) : null}
        {nomes.map((n, i) => (i % cada === 0 ? <text key={i} x={x(i)} y={ALTURA - 6} textAnchor="middle">{encurtar(n, letras)}</text> : null))}
      </svg>
      {ativo !== null ? <Balao titulo={nomes[ativo]} series={series} valores={g.pontos[ativo].valores} unidade={g.unidade ?? undefined} x={x(ativo)} largura={largura} /> : null}
    </div>
  );
}

/** Barras deitadas: o nome inteiro, a barra e o valor. @param {{ g: GraficoPronto, nomes: string[], series: SerieNaTela[], rotulo: string }} props */
function Deitadas({ g, nomes, series, rotulo }) {
  const soma = (/** @type {GraficoPronto["pontos"][number]} */ p) => series.reduce((n, s) => n + Math.abs(altura(p.valores[s.id]) ?? 0), 0);
  const maior = Math.max(...g.pontos.map((p) => (g.empilha ? soma(p) : Math.max(...series.map((s) => Math.abs(altura(p.valores[s.id]) ?? 0))))), 0) || 1;
  const largura = (/** @type {string|null} */ v) => `${(Math.abs(altura(v) ?? 0) / maior) * 100}%`;
  const escrito = (/** @type {SerieNaTela} */ s, /** @type {string|null} */ v) => (s.medida && valorNaTela(s.medida, v, g.unidade ?? undefined)) || "–";
  return (
    <ul className="mk-graf__barras" aria-label={rotulo}>
      {g.pontos.map((p, i) => (
        <li key={i}>
          <span title={nomes[i]}>{nomes[i]}</span>
          {g.empilha ? (
            <div><p><em>{series.map((s) => (altura(p.valores[s.id]) ? <i key={s.id} style={{ width: largura(p.valores[s.id]), background: cor(s.cor) }} title={`${s.titulo}: ${escrito(s, p.valores[s.id])}`} /> : null))}</em></p></div>
          ) : <div>{series.map((s) => <p key={s.id}><em>{altura(p.valores[s.id]) ? <i style={{ width: largura(p.valores[s.id]), background: Number(p.valores[s.id]) < 0 ? "var(--ds-erro)" : cor(s.cor) }} /> : null}</em><b>{escrito(s, p.valores[s.id])}</b></p>)}</div>}
        </li>
      ))}
    </ul>
  );
}

const RAIO = 78;
const FURO = 48;
const CENTRO = 84;
/** A pizza, com o valor e a parte de cada fatia ao lado. @param {{ g: GraficoPronto, nomes: string[], serie: SerieNaTela, rotulo: string }} props */
function Fatias({ g, nomes, serie, rotulo }) {
  const valores = g.pontos.map((p) => altura(p.valores[serie.id]) ?? 0);
  const total = valores.reduce((a, b) => a + b, 0);
  let antes = 0;
  const ponto = (/** @type {number} */ f, /** @type {number} */ r) => `${CENTRO + r * Math.sin(2 * Math.PI * f)},${CENTRO - r * Math.cos(2 * Math.PI * f)}`;
  const itens = g.pontos.map((p, i) => ({ id: String(i), cor: p.valor === OUTROS ? "outros" : String(i + 1), titulo: nomes[i], valor: `${(serie.medida && valorNaTela(serie.medida, p.valores[serie.id], g.unidade ?? undefined)) ?? ""} · ${porcento(String((valores[i] / total) * 100), false)}` }));
  return (
    <div className="mk-graf__fatias">
      <svg width={CENTRO * 2} height={CENTRO * 2} role="img" aria-label={rotulo}>
        {valores.map((v, i) => {
          const [de, ate] = [antes, antes + v / total];
          antes = ate;
          const grande = ate - de > 0.5 ? 1 : 0;
          // Uma fatia só é o anel inteiro: o arco que volta ao começo não desenha nada.
          if (ate - de > 0.9999) return <circle key={i} className="mk-graf__anel" cx={CENTRO} cy={CENTRO} r={(RAIO + FURO) / 2} fill="none" stroke={cor(itens[i].cor)} strokeWidth={RAIO - FURO} />;
          return <path key={i} className="mk-graf__fatia" d={`M${ponto(de, RAIO)}A${RAIO},${RAIO} 0 ${grande} 1 ${ponto(ate, RAIO)}L${ponto(ate, FURO)}A${FURO},${FURO} 0 ${grande} 0 ${ponto(de, FURO)}z`} fill={cor(itens[i].cor)}><title>{`${itens[i].titulo}: ${itens[i].valor}`}</title></path>;
        })}
      </svg>
      <Legenda itens={itens} />
    </div>
  );
}

/**
 * O gráfico de um relatório, com os números que o servidor já calculou. A tabela embaixo tem os mesmos valores.
 * @param {{ grafico: GraficoPronto, colunas: ColunaPronta[], titulo?: string }} props
 */
export default function GraficoDoRelatorio({ grafico: g, colunas: mostradas, titulo = "" }) {
  const colunas = colunasDoPlano(mostradas);
  if (g.motivo) return <div className="mk-graf" data-testid="relatorio-grafico">{titulo ? <h4>{titulo}</h4> : null}<Nota>{porQueNaoDesenha(g.motivo)}</Nota></div>;
  const eixo = colunas.find((c) => c.id === g.eixo);
  const nomes = g.pontos.map((p) => nomeDoPonto(eixo, p.valor));
  const series = seriesNaTela(g, colunas);
  const oQue = g.separa || series.length === 1 ? String(series[0].medida?.nome ?? "") : series.map((s) => s.titulo).join(", ");
  const rotulo = t("reports.graficoDe", "{{oQue}} por {{eixo}}", { oQue, eixo: String(eixo?.nome ?? "").toLowerCase() });
  const p = { g, nomes, series, rotulo };
  return (
    <figure className="mk-graf" data-testid="relatorio-grafico">
      <figcaption>{titulo || rotulo}</figcaption>
      {g.tipo !== "pizza" && series.length > 1 ? <Legenda itens={series} /> : null}
      {g.tipo === "pizza" ? <Fatias g={g} nomes={nomes} serie={series[0]} rotulo={rotulo} /> : g.tipo === "barras" ? <Deitadas {...p} /> : <EmPe {...p} />}
      {g.fora ? <Nota>{t("reports.graficoFora", { one: "{{n}} grupo não coube no gráfico.", other: "{{n}} grupos não couberam no gráfico." }, { count: g.fora, n: numeroNaTela(g.fora) })}</Nota> : null}
    </figure>
  );
}
