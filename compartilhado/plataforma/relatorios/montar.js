/**
 * Relatório — a conta: das linhas lidas às linhas da tela, com subtotais, total e comparação. Pura, para a tela, a
 * exportação e os testes darem a mesma resposta.
 *
 * Média, contagem distinta e percentual do subtotal e do total saem das linhas, nunca da soma dos grupos. Uma conta sem
 * resposta fica vazia, com o motivo (`UNIDADES_MISTURADAS`, `DIVISAO_POR_ZERO`…), e nunca vira zero.
 */
import { ErroPlataforma, compilarFormula, ehNumerico } from '../index.js';
import { ZERO, comparar, ehZero, escreverDecimal, lerDecimal, somar } from '../decimal.js';
import { grandezaDoCampo } from '../campos.js';
import { camposDoMotor, doMapa } from '../leitura.js';
import { montarCruzado, planoDoCruzado } from './cruzar.js';
import { CASAS_DA_MEDIA, agrupado, camposDasColunas, citados, colunasDoRelatorio, comMoeda, contaDasLinhas, depoisDaOrdem, especieDa, formulaDaColuna, idDoGrupo } from './definicao.js';

/** @typedef {import('./definicao.js').ColunaPronta} ColunaPronta @typedef {import('./definicao.js').OQueExiste} OQueExiste */
/**
 * `unidades`: a unidade ou a moeda do valor, quando ela muda de linha para linha. `motivos`: por que está vazio. `vazios`: quantos
 * registros ficaram fora da conta por não terem valor. `registro`: na lista, o que a tela abre pela linha, quando quem leu o trouxe.
 * @typedef {{ id: string, tipo?: string, numero?: string|null, titulo?: string|null }} Registro `numero` e `titulo`: por onde a tela dele o acha
 * @typedef {{ tipo: 'linha'|'subtotal'|'total', valores: Record<string, any>, motivos: Record<string, string>, unidades: Record<string, string>, vazios: Record<string, number>, registro?: Registro }} LinhaPronta
 */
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
/** O valor do grupo numa linha: a data por mês vira AAAA-MM; por ano, AAAA. Texto vazio é o mesmo que sem valor, e o número com casas vale
 * como a linha o mostra: 2,501 e 2,502 numa coluna de duas casas são a mesma linha. @param {{ campo: string, por?: string }} g @param {Record<string, any>} l @param {ColunaPronta} [coluna] a do grupo */
export const valorDoGrupo = (g, l, coluna) => {
  const v = l[g.campo] ?? null;
  if (v === '' || v === null) return null;
  if (coluna?.tipo === 'decimal') return escreverDecimal(lerDecimal(v), coluna.casas ?? 4);
  return g.por && LETRAS[g.por] ? String(v).slice(0, LETRAS[g.por]) : v;
};
/** "Sal" e "SAL" são o mesmo grupo, como já são o mesmo na contagem de diferentes e no filtro. @param {any} v */
export const semCaixa = (v) => (typeof v === 'string' ? v.toLocaleLowerCase('pt-BR') : v);
/** @template T @param {T[]} itens @param {(x: T) => string} chave @returns {Map<string, T[]>} */
const separar = (itens, chave) => {
  const r = new Map();
  for (const x of itens) { const k = chave(x); const g = r.get(k); if (g) g.push(x); else r.set(k, [x]); }
  return r;
};
/** @param {LinhaPronta['tipo']} tipo @param {Record<string, any>} [valores] @returns {LinhaPronta} */
const nova = (tipo, valores = {}) => ({ tipo, valores, motivos: {}, unidades: {}, vazios: {} });
/** @typedef {{ valor: any, motivo?: string|null, moeda?: string|null, avisos?: Array<{ codigo: string, quantidade: number }> }} Resultado */
/** @param {LinhaPronta} l @param {string} id @param {Resultado} r */
const guardar = (l, id, { valor, motivo, moeda, avisos }) => {
  l.valores[id] = valor;
  if (motivo) l.motivos[id] = motivo;
  if (moeda && valor !== null) l.unidades[id] = moeda;
  const fora = avisos?.find((a) => a.codigo === 'VALORES_VAZIOS_IGNORADOS');
  if (fora) l.vazios[id] = fora.quantidade;
};
const SEM_DADOS = Object.freeze({ valor: null, motivo: 'SEM_DADOS' });
const contaDeVerdade = (/** @type {any} */ v) => (v ?? null) !== null && !ehZero(lerDecimal(v));

const DOIS = Object.freeze({ campos: { a: { tipo: 'decimal' }, b: { tipo: 'decimal' } } });
const entreDois = (/** @type {string} */ op) => compilarFormula({ op, args: [{ campo: 'a' }, { campo: 'b' }] }, DOIS, { casas: null });
const VARIACAO = entreDois('variacao_percentual');
const PERCENTUAL = entreDois('percentual');

/**
 * @param {any} doc  definição conferida para quem abre
 * @param {{ linhas: Linhas, anteriores?: Linhas|null }} dados  já filtradas; `anteriores`: as do período de comparação
 * @param {{ existe: OQueExiste, hoje: string }} o
 * @returns {RelatorioPronto}
 */
export const montarRelatorio = (doc, dados, o) => (doc.cruzar ? montarCruzado(doc, dados, o, montarPlano) : montarPlano(doc, dados, o));
/** O que o gráfico desenha deste relatório pronto. @param {any} doc @param {{ linhas: Linhas, anteriores?: Linhas|null }} dados @param {{ existe: OQueExiste, hoje: string }} o @param {RelatorioPronto} pronto */
export const planoDoGrafico = (doc, dados, o, pronto) => (doc.cruzar ? planoDoCruzado(doc, dados, o, pronto, montarPlano) : pronto);
/** @type {typeof montarRelatorio} */
const montarPlano = (doc, { linhas, anteriores = null }, { existe, hoje }) => {
  const colunas = colunasDoRelatorio(doc, existe);
  const daColuna = new Map(colunas.map((c) => [c.id, c]));
  const daFonte = camposDoMotor(/** @type {any} */ (doMapa(existe.fontes, doc.fonte)).campos);
  const dasLinhas = { campos: { linhas: { tipo: 'tabela', campos: daFonte } } };
  const limite = doc.limite ?? Infinity;
  const dinheiro = new Set(colunas.filter((c) => !c.grupo && grandezaDoCampo(/** @type {any} */ (c)).dinheiro).map((c) => c.id));
  const misturadas = (/** @type {string} */ id) => ({ valor: null, motivo: dinheiro.has(id) ? 'MOEDAS_MISTURADAS' : 'UNIDADES_MISTURADAS' });
  /** As unidades que uma coluna tem de verdade: zero não tem unidade. @param {LinhaPronta[]} de @param {string} id */
  const unidadesDa = (de, id) => new Set(de.filter((l) => contaDeVerdade(l.valores[id])).map((l) => l.unidades[id] ?? ''));

  /** @param {Array<{ coluna: string, sentido: string }>} quais @returns {(a: LinhaPronta, b: LinhaPronta) => number} */
  const ordem = (quais) => (a, b) => {
    for (const { coluna, sentido } of quais) {
      const c = daColuna.get(coluna);
      const r = c ? emOrdem(a.valores[coluna], b.valores[coluna], c, sentido === 'decresce' ? -1 : 1) : 0;
      if (r) return r;
    }
    return 0;
  };
  /** "As 10 maiores" entre real e dólar não quer dizer nada. @param {LinhaPronta[]} prontas */
  const exigirOrdemComparavel = (prontas) => {
    if (prontas.length <= limite) return;
    for (const { coluna } of doc.ordenar) {
      const c = daColuna.get(coluna);
      if (c && !c.grupo && ehNumerico(c.tipo) && unidadesDa(prontas, coluna).size > 1) throw new ErroPlataforma('ORDEM_MISTURADA', `"${c.nome}" junta ${dinheiro.has(coluna) ? 'moedas' : 'unidades'} diferentes: para mostrar só as primeiras, filtre por uma`, 'limite');
    }
  };
  /** Conta exata até aqui: arredonda só na escrita. @param {LinhaPronta} l */
  const arredondar = (l) => {
    for (const { id, tipo, casas } of colunas) if (tipo === 'decimal' && (l.valores[id] ?? null) !== null) l.valores[id] = escreverDecimal(lerDecimal(l.valores[id]), casas ?? 4);
    return l;
  };

  // ── Lista: uma linha por registro ──
  if (!agrupado(doc)) {
    const contas = doc.colunas.map((/** @type {any} */ c) => ({ id: c.id, campo: c.campo, unidade_de: daColuna.get(c.id)?.unidade_de, calcular: c.formula ? compilarFormula(c.formula, { campos: daFonte }, { hoje, casas: null }) : null }));
    const prontas = linhas.map((l) => {
      const p = /** @type {LinhaPronta} */ ({ ...nova('linha'), ...(l._abre ? { registro: l._abre } : {}) });
      for (const c of contas) {
        const r = c.calcular ? c.calcular(l) : { valor: l[c.campo] ?? null };
        guardar(p, c.id, { ...r, moeda: /** @type {any} */ (r).moeda ?? (c.unidade_de ? l[c.unidade_de] : null) });
      }
      return p;
    });
    exigirOrdemComparavel(prontas);
    if (doc.ordenar.length) prontas.sort(ordem(doc.ordenar));
    const comTotal = doc.totais ? doc.colunas.filter((/** @type {any} */ c) => c.total) : [];
    const total = comTotal.length ? nova('total') : null;
    for (const c of total ? comTotal : []) {
      // Contar uma coluna é contar as linhas em que ela está preenchida.
      if (c.total === 'contagem') { total.valores[c.id] = String(prontas.filter((l) => (l.valores[c.id] ?? '') !== '').length); continue; }
      const pronta = /** @type {ColunaPronta} */ (daColuna.get(c.id));
      const casas = pronta.tipo === 'decimal' ? pronta.casas ?? 4 : pronta.tipo === 'inteiro' && c.total === 'media' ? CASAS_DA_MEDIA : 0;
      const r = compilarFormula(contaDasLinhas(c.total, c.formula ?? { campo: c.campo }), dasLinhas, { hoje, casas })({ linhas });
      const vistas = [...unidadesDa(prontas, c.id)];
      guardar(total, c.id, { ...r, moeda: r.moeda ?? (vistas.length === 1 ? vistas[0] : null) });
    }
    return { colunas, linhas: prontas.slice(0, limite).map(arredondar), cortadas: Math.max(0, prontas.length - limite), total };
  }

  // ── Grupos ── cada linha da tela anda com a mesma do período de comparação (`antes`), porque há conta sobre as duas.
  /** @typedef {{ l: LinhaPronta, de: Linhas, antes: { l: LinhaPronta, de: Linhas }|null }} Par */
  /** @param {LinhaPronta['tipo']} tipo @param {Record<string, any>} chaves @param {Linhas} de @param {Linhas|null|undefined} doAntes @returns {Par} */
  const par = (tipo, chaves, de, doAntes) => ({ l: nova(tipo, { ...chaves }), de, antes: anteriores ? { l: nova(tipo, { ...chaves }), de: doAntes ?? [] } : null });
  const grupos = /** @type {string[]} */ (doc.grupos.map(idDoGrupo));
  const chaveCom = (/** @type {any[]} */ quais) => (/** @type {Record<string, any>} */ l) => JSON.stringify(quais.map((g) => semCaixa(valorDoGrupo(g, l, daColuna.get(idDoGrupo(g))))));
  /** Os pares de um agrupamento, com o nome do grupo como apareceu primeiro. @param {any[]} quais @param {LinhaPronta['tipo']} tipo @returns {Map<string, Par>} */
  const emPares = (quais, tipo) => {
    const chave = chaveCom(quais);
    const [agora, antes] = [separar(linhas, chave), separar(anteriores ?? [], chave)];
    // Sem grupo, uma linha só, mesmo sem nenhum registro. Grupo que só existia antes também aparece: sumir é notícia.
    if (!quais.length && !agora.size) agora.set('[]', []);
    return new Map([...new Set([...agora.keys(), ...antes.keys()])].map((k) => {
      const de = agora.get(k) ?? [];
      const modelo = de[0] ?? antes.get(k)?.[0] ?? {};
      return [k, par(tipo, Object.fromEntries(quais.map((g) => [idDoGrupo(g), valorDoGrupo(g, modelo, daColuna.get(idDoGrupo(g)))])), de, antes.get(k))];
    }));
  };
  const pares = [...emPares(doc.grupos, 'linha').values()];
  const comSubtotal = doc.subtotais && grupos.length > 1;
  const subtotais = comSubtotal ? emPares(doc.grupos.slice(0, 1), 'subtotal') : new Map();
  const geral = par('total', {}, linhas, anteriores);

  /** Como cada coluna se calcula. @type {Map<string, (p: Par) => void>} */
  const contas = new Map();
  doc.colunas.forEach((/** @type {any} */ c, /** @type {number} */ i) => {
    const especie = /** @type {string} */ (especieDa(c));
    const de = c[especie];
    const pronta = /** @type {ColunaPronta} */ (daColuna.get(c.id));
    /** Vale para agora e para o período de comparação. @param {(x: { l: LinhaPronta, de: Linhas }, qual: 'agora'|'antes') => void} fazer */
    const nosDois = (fazer) => (/** @type {Par} */ p) => { fazer(p, 'agora'); if (p.antes) fazer(p.antes, 'antes'); };
    if (especie === 'conta') {
      const calcular = compilarFormula(formulaDaColuna(c), dasLinhas, { hoje, casas: null });
      const u = pronta.unidade_de;
      contas.set(c.id, nosDois(({ l, de: dele }) => {
        const r = calcular({ linhas: dele });
        const vistas = u && !r.moeda ? new Set(dele.filter((x) => contaDeVerdade(x[c.campo])).map((x) => x[u] ?? '')) : null;
        guardar(l, c.id, { ...r, moeda: r.moeda ?? (vistas?.size === 1 ? [...vistas][0] : null) });
      }));
    } else if (especie === 'formula') {
      const antesDela = colunasDoRelatorio({ ...doc, colunas: doc.colunas.slice(0, i) }, existe);
      const calcular = compilarFormula(c.formula, { campos: camposDasColunas(antesDela) }, { hoje, casas: null });
      const usa = [...citados(c.formula)];
      contas.set(c.id, nosDois(({ l }) => {
        const r = calcular({ ...l.valores, ...Object.fromEntries(usa.filter((id) => dinheiro.has(id)).map((id) => [comMoeda(id), l.unidades[id] ?? null])) });
        // "Falta um valor" não explica nada quando o que falta é uma coluna que já tem o seu motivo.
        const outro = r.motivo === 'VALOR_AUSENTE' ? usa.map((id) => l.motivos[id]).find((m) => m && m !== 'VALOR_AUSENTE') : null;
        // Nem "se estiver vazio, use zero" vale aqui: a coluna não está vazia, ela junta real com dólar, ou litro com quilo.
        const mistura = usa.map((id) => l.motivos[id]).find((m) => m === 'MOEDAS_MISTURADAS' || m === 'UNIDADES_MISTURADAS');
        if (mistura) { guardar(l, c.id, { valor: null, motivo: mistura }); return; }
        const daLinha = pronta.unidade_de ? usa.filter((id) => daColuna.get(id)?.unidade_de === pronta.unidade_de).map((id) => l.unidades[id]).find(Boolean) : null;
        guardar(l, c.id, { ...r, ...(outro ? { motivo: outro } : {}), moeda: r.moeda ?? daLinha });
      }));
    } else if (especie === 'percentual') {
      contas.set(c.id, nosDois(({ l }, qual) => {
        const tudo = qual === 'agora' ? geral.l : /** @type {any} */ (geral.antes).l;
        const motivo = l.motivos[de] ?? tudo.motivos[de];
        guardar(l, c.id, motivo ? { valor: null, motivo } : PERCENTUAL({ a: l.valores[de] ?? null, b: tudo.valores[de] ?? null }));
      }));
    } else if (especie === 'anterior') {
      contas.set(c.id, (p) => { const a = p.antes?.l; guardar(p.l, c.id, a ? { valor: a.valores[de] ?? null, motivo: a.motivos[de], moeda: a.unidades[de] } : SEM_DADOS); if (a) guardar(a, c.id, SEM_DADOS); });
    } else if (especie === 'variacao') {
      contas.set(c.id, (p) => {
        const a = p.antes?.l;
        if (!a) { guardar(p.l, c.id, SEM_DADOS); return; }
        const [u1, u2] = [p.l.unidades[de], a.unidades[de]];
        const motivo = p.l.motivos[de] ?? a.motivos[de];
        const trocou = u1 && u2 && u1 !== u2 && contaDeVerdade(p.l.valores[de]) && contaDeVerdade(a.valores[de]);
        guardar(p.l, c.id, motivo ? { valor: null, motivo } : trocou ? misturadas(de) : VARIACAO({ a: p.l.valores[de] ?? null, b: a.valores[de] ?? null }));
        guardar(a, c.id, SEM_DADOS);
      });
    }
  });

  // Coluna a coluna, na ordem em que foram escritas: cada uma pode usar qualquer uma de antes. O total vem primeiro (é a base do
  // percentual). O que sai do acumulado espera a ordem das linhas.
  const depois = depoisDaOrdem(doc.colunas);
  const todos = [geral, ...subtotais.values(), ...pares];
  for (const c of doc.colunas) if (!depois.has(c.id)) todos.forEach((p) => contas.get(c.id)?.(p));

  const prontas = pares.map((p) => p.l);
  exigirOrdemComparavel(prontas);
  const pedida = [...doc.ordenar, ...grupos.filter((g) => !doc.ordenar.some((/** @type {any} */ o) => o.coluna === g)).map((coluna) => ({ coluna, sentido: 'cresce' }))];
  const comparador = ordem(pedida);
  pares.sort((a, b) => comparador(a.l, b.l));
  /** @type {Array<{ pares: Par[], subtotal: Par|null }>} */
  let blocos = [{ pares, subtotal: null }];
  if (comSubtotal) {
    blocos = [...separar(pares, (p) => JSON.stringify([semCaixa(p.l.valores[grupos[0]])]))].map(([k, dele]) => ({ pares: dele, subtotal: /** @type {Par} */ (subtotais.get(k)) }));
    // Os blocos seguem a mesma ordem pedida, pelo subtotal de cada um.
    const dosBlocos = ordem(pedida.filter((o) => o.coluna === grupos[0] || !grupos.includes(o.coluna)));
    blocos.sort((a, b) => dosBlocos(/** @type {Par} */ (a.subtotal).l, /** @type {Par} */ (b.subtotal).l));
  }

  const naTela = blocos.flatMap((b) => b.pares);
  /** De cima para baixo, na ordem da tela. Linha sem valor não soma; unidades diferentes não se acumulam. @param {string} id @param {string} de @param {LinhaPronta[]} emOrdemDaTela */
  const acumular = (id, de, emOrdemDaTela) => {
    const misturou = unidadesDa(emOrdemDaTela, de).size > 1;
    let soma = ZERO;
    for (const l of emOrdemDaTela) {
      const v = l.valores[de] ?? null;
      if (misturou) guardar(l, id, misturadas(de));
      else if (v === null) guardar(l, id, { valor: null, motivo: l.motivos[de] });
      else { soma = somar(soma, lerDecimal(v)); guardar(l, id, { valor: escreverDecimal(soma), moeda: l.unidades[de] }); }
    }
  };
  for (const c of doc.colunas) {
    if (!depois.has(c.id)) continue;
    if (c.acumulado === undefined) { todos.forEach((p) => contas.get(c.id)?.(p)); continue; }
    acumular(c.id, c.acumulado, naTela.map((p) => p.l));
    if (anteriores) acumular(c.id, c.acumulado, naTela.map((p) => /** @type {any} */ (p.antes).l));
    // O subtotal mostra até onde se chegou no fim do bloco dele.
    for (const { pares: dele, subtotal } of blocos) {
      for (const qual of /** @type {const} */ (['l', 'antes'])) {
        const no = (/** @type {Par} */ p) => (qual === 'l' ? p.l : p.antes?.l);
        const alvo = subtotal && no(subtotal);
        if (!alvo) continue;
        const doBloco = /** @type {LinhaPronta[]} */ (dele.map(no));
        const ate = doBloco.filter((l) => l.valores[c.id] !== null).pop() ?? doBloco[doBloco.length - 1];
        guardar(alvo, c.id, { valor: ate.valores[c.id], motivo: ate.motivos[c.id], moeda: ate.unidades[c.id] });
      }
    }
    // Somando tudo chega-se ao total: é sobre ele que sai "quanto por cento até aqui".
    for (const l of [geral.l, geral.antes?.l]) if (l) guardar(l, c.id, { valor: l.valores[c.acumulado] ?? null, motivo: l.motivos[c.acumulado], moeda: l.unidades[c.acumulado] });
  }

  let vagas = limite;
  const saida = blocos.flatMap(({ pares: dele, subtotal }) => {
    const ficam = dele.slice(0, vagas).map((p) => p.l);
    vagas -= ficam.length;
    return subtotal && ficam.length ? [...ficam, subtotal.l] : ficam;
  });
  return { colunas, linhas: saida.map(arredondar), cortadas: Math.max(0, naTela.length - limite), total: doc.totais && grupos.length ? arredondar(geral.l) : null };
};
