/**
 * Relatório — a conta: das linhas lidas às linhas da tela, com subtotais, total e comparação. Pura, para a tela, a
 * exportação e os testes darem a mesma resposta.
 *
 * Média, contagem distinta e percentual do subtotal e do total saem das linhas, nunca da soma dos grupos. Uma conta sem
 * resposta fica vazia, com o motivo (`UNIDADES_MISTURADAS`, `DIVISAO_POR_ZERO`…), e nunca vira zero.
 */
import { compilarFormula, ehNumerico } from '../index.js';
import { ZERO, comparar, ehZero, escreverDecimal, lerDecimal, somar } from '../decimal.js';
import { grandezaDoCampo } from '../campos.js';
import { camposDoMotor, doMapa } from '../leitura.js';
import { agrupado, camposDasColunas, colunasDoRelatorio, comMoeda, contaDasLinhas, especieDa, formulaDaColuna, idDoGrupo } from './definicao.js';

/** @typedef {import('./definicao.js').ColunaPronta} ColunaPronta @typedef {import('./definicao.js').OQueExiste} OQueExiste */
/** `unidades`: a unidade ou a moeda de cada valor, quando ela muda de linha para linha. @typedef {{ tipo: 'linha'|'subtotal'|'total', valores: Record<string, any>, motivos: Record<string, string>, unidades: Record<string, string> }} LinhaPronta */
/** `cortadas`: as que ficaram fora do limite (o total é de todas). @typedef {{ colunas: ColunaPronta[], linhas: LinhaPronta[], total: LinhaPronta|null, cortadas: number }} RelatorioPronto */
/** @typedef {Array<Record<string, any>>} Linhas */

const ORDEM = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });
/** Vazio vai sempre para o fim. @param {any} a @param {any} b @param {ColunaPronta} coluna @param {number} sinal */
const emOrdem = (a, b, coluna, sinal) => {
  const vazios = Number((a ?? null) === null) - Number((b ?? null) === null);
  if (vazios || (a ?? null) === null) return vazios;
  if (ehNumerico(coluna.tipo)) return sinal * comparar(lerDecimal(a), lerDecimal(b));
  const texto = coluna.tipo === 'texto' || coluna.tipo === 'opcao' ? ORDEM.compare(a, b) : 0;
  return sinal * (texto || (a < b ? -1 : Number(a > b)));
};
const LETRAS = Object.freeze(/** @type {Record<string, number>} */ ({ mes: 7, ano: 4 }));
/** O valor do grupo numa linha: a data por mês vira AAAA-MM; por ano, AAAA. @param {{ campo: string, por?: string }} g @param {Record<string, any>} l */
const valorDoGrupo = (g, l) => { const v = l[g.campo] ?? null; return v !== null && g.por && LETRAS[g.por] ? String(v).slice(0, LETRAS[g.por]) : v; };
/** @template T @param {T[]} itens @param {(x: T) => string} chave @returns {Map<string, T[]>} */
const separar = (itens, chave) => {
  const r = new Map();
  for (const x of itens) { const k = chave(x); const g = r.get(k); if (g) g.push(x); else r.set(k, [x]); }
  return r;
};
/** @param {LinhaPronta['tipo']} tipo @param {Record<string, any>} [valores] @returns {LinhaPronta} */
const nova = (tipo, valores = {}) => ({ tipo, valores, motivos: {}, unidades: {} });
/** @param {LinhaPronta} l @param {string} id @param {{ valor: any, motivo?: string|null, moeda?: string|null }} r */
const guardar = (l, id, r) => { l.valores[id] = r.valor; if (r.motivo) l.motivos[id] = r.motivo; if (r.moeda) l.unidades[id] = r.moeda; };

const DOIS = Object.freeze({ campos: { a: { tipo: 'decimal' }, b: { tipo: 'decimal' } } });
const entreDois = (/** @type {string} */ op) => compilarFormula({ op, args: [{ campo: 'a' }, { campo: 'b' }] }, DOIS, { casas: null });
const variacao = entreDois('variacao_percentual');
const percentual = entreDois('percentual');

/**
 * @param {any} doc  definição conferida para quem abre
 * @param {{ linhas: Linhas, anteriores?: Linhas|null }} dados  já filtradas; `anteriores`: as do período de comparação
 * @param {{ existe: OQueExiste, hoje: string }} o
 * @returns {RelatorioPronto}
 */
export const montarRelatorio = (doc, { linhas, anteriores = null }, { existe, hoje }) => {
  const colunas = colunasDoRelatorio(doc, existe);
  const daColuna = new Map(colunas.map((c) => [c.id, c]));
  const daFonte = camposDoMotor(/** @type {any} */ (doMapa(existe.fontes, doc.fonte)).campos);
  const dasLinhas = { campos: { linhas: { tipo: 'tabela', campos: daFonte } } };
  const ordem = (/** @type {Array<{ coluna: string, sentido: string }>} */ quais) => (/** @type {LinhaPronta} */ a, /** @type {LinhaPronta} */ b) => {
    for (const { coluna, sentido } of quais) {
      const c = daColuna.get(coluna);
      const r = c ? emOrdem(a.valores[coluna], b.valores[coluna], c, sentido === 'decresce' ? -1 : 1) : 0;
      if (r) return r;
    }
    return 0;
  };
  /** Conta exata até aqui: arredonda só na escrita. @param {LinhaPronta} l */
  const arredondar = (l) => {
    for (const { id, tipo, casas } of colunas) if (tipo === 'decimal' && (l.valores[id] ?? null) !== null) l.valores[id] = escreverDecimal(lerDecimal(l.valores[id]), casas ?? 4);
    return l;
  };
  /** A unidade que um conjunto de linhas tem em comum (a de zero não conta). @param {string|undefined} campo @param {Linhas} de */
  const unidadeComum = (campo, de) => {
    const u = campo && daFonte[campo]?.unidade_de;
    if (!u) return null;
    const vistas = new Set(de.filter((l) => (l[campo] ?? null) !== null && !ehZero(lerDecimal(l[campo]))).map((l) => l[u] ?? ''));
    return vistas.size === 1 ? [...vistas][0] || null : null;
  };
  const limite = doc.limite ?? Infinity;

  // ── Lista: uma linha por registro ──
  if (!agrupado(doc)) {
    const deCampo = doc.colunas.filter((/** @type {any} */ c) => c.campo !== undefined);
    const contas = doc.colunas.filter((/** @type {any} */ c) => c.formula !== undefined).map((/** @type {any} */ c) => ({ id: c.id, calcular: compilarFormula(c.formula, { campos: daFonte }, { hoje, casas: null }) }));
    const prontas = linhas.map((l) => {
      const p = nova('linha', Object.fromEntries(deCampo.map((/** @type {any} */ c) => [c.id, l[c.campo] ?? null])));
      for (const c of deCampo) { const u = daFonte[c.campo]?.unidade_de; if (u && l[u] && p.valores[c.id] !== null) p.unidades[c.id] = l[u]; }
      for (const c of contas) guardar(p, c.id, c.calcular(l));
      return p;
    });
    if (doc.ordenar.length) prontas.sort(ordem(doc.ordenar));
    const comTotal = doc.totais ? doc.colunas.filter((/** @type {any} */ c) => c.total) : [];
    const total = comTotal.length ? nova('total') : null;
    for (const c of comTotal) {
      const r = compilarFormula(contaDasLinhas(c.total, c.formula ?? { campo: c.campo }), dasLinhas, { hoje, casas: null })({ linhas });
      const contar = c.total === 'contagem';
      guardar(/** @type {LinhaPronta} */ (total), c.id, contar ? { valor: r.valor } : { ...r, moeda: r.moeda ?? unidadeComum(c.campo, linhas) });
    }
    return { colunas, linhas: prontas.slice(0, limite).map(arredondar), cortadas: Math.max(0, prontas.length - limite), total: total && arredondarTotal(total, doc, arredondar) };
  }

  // ── Grupos ──
  const contas = doc.colunas.map((/** @type {any} */ c, /** @type {number} */ i) => {
    const especie = /** @type {string} */ (especieDa(c));
    if (especie === 'conta') return { id: c.id, especie, campo: c.conta.startsWith('contagem') ? undefined : c.campo, calcular: compilarFormula(formulaDaColuna(c), dasLinhas, { hoje, casas: null }) };
    if (especie !== 'formula') return { id: c.id, especie, de: c[especie] };
    const antes = colunasDoRelatorio({ ...doc, colunas: doc.colunas.slice(0, i) }, existe);
    return { id: c.id, especie, calcular: compilarFormula(c.formula, { campos: camposDasColunas(antes) }, { hoje, casas: null }) };
  });
  const deEspecie = (/** @type {string} */ e) => contas.filter((/** @type {any} */ c) => c.especie === e);
  const dinheiro = colunas.filter((c) => !c.grupo && grandezaDoCampo(/** @type {any} */ (c)).dinheiro).map((c) => c.id);

  /** As contas próprias (conta e fórmula) de um conjunto de linhas. @param {Linhas} de @param {LinhaPronta} l */
  const calcularProprias = (de, l) => {
    for (const c of contas) {
      if (c.especie === 'conta') { const r = c.calcular({ linhas: de }); guardar(l, c.id, { ...r, moeda: r.valor === null ? null : r.moeda ?? unidadeComum(c.campo, de) }); }
      if (c.especie === 'formula') {
        const r = c.calcular({ ...l.valores, ...Object.fromEntries(dinheiro.map((id) => [comMoeda(id), l.unidades[id] ?? null])) });
        // "Falta um valor" não explica nada quando o que falta é uma coluna que já tem o seu motivo.
        const outro = r.motivo === 'VALOR_AUSENTE' ? contas.map((/** @type {any} */ x) => l.motivos[x.id]).find((/** @type {any} */ m) => m && m !== 'VALOR_AUSENTE') : null;
        guardar(l, c.id, outro ? { ...r, motivo: outro } : r);
      }
    }
    return l;
  };
  /** @param {Linhas} de @param {Linhas|null} antes @param {Record<string, any>} chaves @param {LinhaPronta['tipo']} tipo */
  const calcular = (de, antes, chaves, tipo) => {
    const l = calcularProprias(de, nova(tipo, { ...chaves }));
    const a = antes ? calcularProprias(antes, nova(tipo)) : null;
    for (const c of a ? deEspecie('anterior') : []) guardar(l, c.id, { valor: a.valores[c.de] ?? null, motivo: a.motivos[c.de], moeda: a.unidades[c.de] });
    for (const c of a ? deEspecie('variacao') : []) {
      const [u1, u2] = [l.unidades[c.de], a.unidades[c.de]];
      const motivo = l.motivos[c.de] ?? a.motivos[c.de] ?? (u1 && u2 && u1 !== u2 ? (dinheiro.includes(c.de) ? 'MOEDAS_MISTURADAS' : 'UNIDADES_MISTURADAS') : null);
      guardar(l, c.id, motivo ? { valor: null, motivo } : variacao({ a: l.valores[c.de], b: a.valores[c.de] }));
    }
    return l;
  };

  const valoresDosGrupos = (/** @type {Record<string, any>} */ l) => doc.grupos.map((/** @type {any} */ g) => valorDoGrupo(g, l));
  const chaveDaLinha = (/** @type {Record<string, any>} */ l) => JSON.stringify(valoresDosGrupos(l));
  const agora = separar(linhas, chaveDaLinha);
  const antes = anteriores && separar(anteriores, chaveDaLinha);
  // Sem grupo, uma linha só, mesmo sem nenhum registro. Grupo que só existia antes também aparece: sumir é notícia.
  if (!doc.grupos.length && !agora.size) agora.set('[]', []);
  for (const chave of antes?.keys() ?? []) if (!agora.has(chave)) agora.set(chave, []);
  const grupos = /** @type {string[]} */ (doc.grupos.map(idDoGrupo));
  const prontas = [...agora].map(([chave, de]) => {
    const v = JSON.parse(chave);
    return calcular(de, antes && (antes.get(chave) ?? []), Object.fromEntries(grupos.map((g, i) => [g, v[i]])), 'linha');
  });

  const geral = calcular(linhas, anteriores, {}, 'total');
  const comParte = (/** @type {LinhaPronta} */ l) => {
    for (const c of deEspecie('percentual')) {
      const motivo = l.motivos[c.de] ?? geral.motivos[c.de];
      guardar(l, c.id, motivo ? { valor: null, motivo } : percentual({ a: l.valores[c.de], b: geral.valores[c.de] }));
    }
    return l;
  };
  [...prontas, geral].forEach(comParte);

  const pedida = [...doc.ordenar, ...grupos.filter((g) => !doc.ordenar.some((/** @type {any} */ o) => o.coluna === g)).map((coluna) => ({ coluna, sentido: 'cresce' }))];
  prontas.sort(ordem(pedida));
  /** @type {Array<{ linhas: LinhaPronta[], subtotal: LinhaPronta|null }>} */
  let blocos = [{ linhas: prontas, subtotal: null }];
  if (doc.subtotais && grupos.length > 1) {
    const doPrimeiro = (/** @type {Record<string, any>} */ l) => JSON.stringify(valorDoGrupo(doc.grupos[0], l));
    const [cruas, cruasAntes] = [separar(linhas, doPrimeiro), anteriores && separar(anteriores, doPrimeiro)];
    blocos = [...separar(prontas, (l) => JSON.stringify(l.valores[grupos[0]]))].map(([k, dele]) => ({
      linhas: dele, subtotal: comParte(calcular(cruas.get(k) ?? [], cruasAntes && (cruasAntes.get(k) ?? []), { [grupos[0]]: dele[0].valores[grupos[0]] }, 'subtotal')),
    }));
    // Os blocos seguem a mesma ordem pedida, pelo subtotal de cada um.
    const dosBlocos = ordem(pedida.filter((o) => o.coluna === grupos[0] || !grupos.includes(o.coluna)));
    blocos.sort((a, b) => dosBlocos(/** @type {LinhaPronta} */ (a.subtotal), /** @type {LinhaPronta} */ (b.subtotal)));
  }

  // O acumulado segue a ordem da tela. Linha sem valor não soma; unidades diferentes não se acumulam.
  const naTela = blocos.flatMap((b) => b.linhas);
  for (const c of deEspecie('acumulado')) {
    const comValor = naTela.filter((l) => (l.valores[c.de] ?? null) !== null && !ehZero(lerDecimal(l.valores[c.de])));
    const misturou = new Set(comValor.map((l) => l.unidades[c.de] ?? '')).size > 1;
    let soma = ZERO;
    for (const l of naTela) {
      const v = l.valores[c.de] ?? null;
      if (misturou) guardar(l, c.id, { valor: null, motivo: dinheiro.includes(c.de) ? 'MOEDAS_MISTURADAS' : 'UNIDADES_MISTURADAS' });
      else if (v === null) guardar(l, c.id, { valor: null, motivo: l.motivos[c.de] });
      else { soma = somar(soma, lerDecimal(v)); guardar(l, c.id, { valor: escreverDecimal(soma), moeda: l.unidades[c.de] }); }
    }
  }

  let vagas = limite;
  const saida = blocos.flatMap(({ linhas: dele, subtotal }) => {
    const ficam = dele.slice(0, vagas);
    vagas -= ficam.length;
    return subtotal && ficam.length ? [...ficam, subtotal] : ficam;
  });
  return { colunas, linhas: saida.map(arredondar), cortadas: Math.max(0, naTela.length - limite), total: doc.totais && grupos.length ? arredondar(geral) : null };
};

/** O total "contagem" de uma coluna decimal é um inteiro: não leva as casas dela. @param {LinhaPronta} total @param {any} doc @param {(l: LinhaPronta) => LinhaPronta} arredondar */
const arredondarTotal = (total, doc, arredondar) => {
  const contagens = doc.colunas.filter((/** @type {any} */ c) => c.total === 'contagem').map((/** @type {any} */ c) => [c.id, total.valores[c.id]]);
  const r = arredondar(total);
  Object.assign(r.valores, Object.fromEntries(contagens));
  return r;
};
