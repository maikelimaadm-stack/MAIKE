/**
 * Relatório — a tabela para sair do sistema: cabeçalho e células, iguais no CSV e na planilha. Número segue número exato (em
 * texto canônico), data segue data; o que muda por formato fica em `csv.js` e `xlsx.js`.
 */
import { ehNumerico } from '../index.js';
import { grandezaDoCampo } from '../campos.js';
import { unidadeCanonica } from '../grandezas.js';
import { nomeDaOpcao } from '../opcoes.js';

/** @typedef {{ t: 'n', v: string, casas: number } | { t: 'd', v: string } | { t: 's', v: string } | null} Celula */
/** @typedef {{ cabecalho: string[], linhas: Array<{ destaque: boolean, celulas: Celula[] }> }} Tabela */

const MISTURADO = Object.freeze(/** @type {Record<string, string>} */ ({ UNIDADES_MISTURADAS: 'unidades diferentes', MOEDAS_MISTURADAS: 'moedas diferentes' }));
/** Sem os zeros que sobram, mas nunca com menos casas que `minimo`. @param {string} v @param {number} minimo */
const enxuto = (v, minimo) => {
  const [inteira, fracao = ''] = v.split('.');
  const f = fracao.replace(/0+$/, '').padEnd(Math.min(minimo, fracao.length), '0');
  return f ? `${inteira}.${f}` : inteira;
};
const casasDe = (/** @type {string} */ v) => v.split('.')[1]?.length ?? 0;
/** @param {string} v */
const texto = (v) => /** @type {Celula} */ ({ t: 's', v });

/**
 * @param {import('./montar.js').RelatorioPronto} pronto
 * @param {{ casasDaMoeda: (moeda: string|null) => number, moeda: string, instante: (v: string) => string, locale: string }} o  `moeda`: a da fazenda, para valor sem moeda própria; `instante`: escreve data com hora
 * @returns {Tabela}
 */
export const tabelaDoRelatorio = ({ colunas, linhas, total }, { casasDaMoeda, moeda, instante, locale }) => {
  const todas = total ? [...linhas, total] : linhas;
  const mes = new Intl.DateTimeFormat(locale, { numberingSystem: 'latn', calendar: 'gregory', timeZone: 'UTC', month: '2-digit', year: 'numeric' });
  const dia = new Intl.DateTimeFormat(locale, { numberingSystem: 'latn', calendar: 'gregory', timeZone: 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' });
  /** Um valor que não é número, como se lê. @param {any} v @param {any} c */
  const escrever = (v, c) => {
    if (c.tipo === 'data') return String(v).length === 10 ? dia.format(new Date(`${v}T00:00:00Z`)) : String(v).length === 7 ? mes.format(new Date(`${v}-01T00:00:00Z`)) : String(v);
    if (c.tipo === 'booleano') return v ? 'sim' : 'não';
    return c.tipo === 'instante' ? instante(v) : c.tipo === 'opcao' ? nomeDaOpcao(v, c) : String(v);
  };
  const contagem = (/** @type {import('./montar.js').LinhaPronta} */ l, /** @type {import('./definicao.js').ColunaPronta} */ c) => l.tipo === 'total' && c.total === 'contagem';
  /** O título de uma coluna cruzada é o valor do grupo que a fez; com mais de um número, diz qual. @param {import('./definicao.js').ColunaPronta} c */
  const nomeDa = (c) => {
    if (!c.cruza) return c.nome;
    const { de, valor, total, so } = c.cruza;
    const v = total ? 'Total' : valor === null ? `Sem ${de.nome.toLowerCase()}` : escrever(valor, de);
    return so ? v : `${v}: ${c.nome}`;
  };
  // A unidade vai no título quando é uma só; quando muda de linha para linha, ganha uma coluna ao lado.
  const partes = colunas.map((c) => {
    const numero = ehNumerico(c.tipo);
    const g = numero ? grandezaDoCampo(/** @type {any} */ (c)) : {};
    const dinheiro = Boolean(g.dinheiro);
    const fixa = !numero || dinheiro || c.unidade_de ? null : c.unidade ?? (unidadeCanonica(g) || null);
    // Valor sem a unidade preenchida é diferente de valor em litro: a coluna ao lado mostra qual é qual.
    const vistas = new Set(numero ? todas.filter((l) => (l.valores[c.id] ?? null) !== null && !contagem(l, c)).flatMap((l) => l.unidades[c.id] ?? (c.unidade_de && l.tipo === 'linha' && !/^-?0*\.?0*$/.test(l.valores[c.id]) ? [''] : [])) : []);
    const naTela = c.unidade_de && colunas.some((x) => x.campo === c.unidade_de);
    const uma = fixa ?? (vistas.size === 1 ? [...vistas][0] : dinheiro && !vistas.size ? moeda : null);
    // Dinheiro por hectare, por quilo…: a moeda entra no lugar dela na unidade.
    const porExtenso = (/** @type {string} */ u) => (dinheiro ? unidadeCanonica(g).replace('moeda', u) : u);
    const minimo = (/** @type {import('./montar.js').LinhaPronta} */ l) => (dinheiro && Object.keys(g).length === 1 ? casasDaMoeda(l.unidades[c.id] ?? moeda) : 0);
    const valor = (/** @type {import('./montar.js').LinhaPronta} */ l) => enxuto(String(l.valores[c.id]), minimo(l));
    // Uma coluna, um número de casas: o da linha que precisa de mais.
    const casas = numero ? todas.reduce((m, l) => ((l.valores[c.id] ?? null) === null || contagem(l, c) ? m : Math.max(m, casasDe(valor(l)))), 0) : 0;
    return { c, porExtenso, valor, casas, titulo: uma && !naTela ? `${nomeDa(c)} (${porExtenso(uma)})` : nomeDa(c), nome: nomeDa(c), ao_lado: vistas.size > 1 && !naTela };
  });
  const celula = (/** @type {typeof partes[number]} */ { c, valor, casas }, /** @type {import('./montar.js').LinhaPronta} */ l) => {
    const v = l.valores[c.id] ?? null;
    if (v === null) return MISTURADO[l.motivos[c.id]] ? texto(MISTURADO[l.motivos[c.id]]) : null;
    if (contagem(l, c)) return texto(`${v} com valor`);
    if (ehNumerico(c.tipo)) return /** @type {Celula} */ ({ t: 'n', v: valor(l), casas });
    if (c.tipo === 'data' && String(v).length === 10) return /** @type {Celula} */ ({ t: 'd', v });
    return texto(escrever(v, c));
  };
  const NOME = { linha: null, subtotal: 'Subtotal', total: 'Total' };
  return {
    cabecalho: partes.flatMap((p) => (p.ao_lado ? [p.titulo, `${p.nome}: unidade`] : [p.titulo])),
    linhas: todas.map((l) => {
      const celulas = partes.flatMap((p) => (p.ao_lado ? [celula(p, l), l.unidades[p.c.id] ? texto(p.porExtenso(l.unidades[p.c.id])) : null] : [celula(p, l)]));
      const rotulo = NOME[l.tipo];
      if (rotulo) { const vaga = celulas.indexOf(null); if (vaga >= 0) celulas[vaga] = texto(rotulo); }
      return { destaque: l.tipo !== 'linha', celulas };
    }),
  };
};
