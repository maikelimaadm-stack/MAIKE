/**
 * Relatório — a definição. É um documento de dados, com rascunho, versões e publicação iguais aos de qualquer definição do
 * módulo. Código puro: o que existe e o que a pessoa vê chegam em `contexto`.
 *
 *   fonte, periodo?, comparar?: 'periodo_anterior' | 'mesmo_periodo_ano_anterior', recorte?, se?: condição
 *   grupos:   [] = lista, uma linha por registro · [{ campo, por?: 'dia'|'mes'|'ano' }] = uma linha por grupo
 *   colunas:  na lista    { id, campo, nome?, total?: soma|media|minimo|maximo|contagem }  ·  { id, nome, formula, casas?, total? }
 *             no grupo    { id, nome, conta, campo?, peso? }             a conta das linhas do grupo
 *                         { id, nome, formula, casas? }                  conta entre as colunas de cima, qualquer uma
 *                         { id, nome, percentual: coluna }               parte do total
 *                         { id, nome, acumulado: coluna }                somando de cima para baixo, na ordem da tela
 *                         { id, nome, anterior: coluna } · { id, nome, variacao: coluna }     pedem `comparar`
 *   ordenar:  [{ coluna, sentido: 'cresce'|'decresce' }]   coluna ou campo de grupo
 *   subtotais (do primeiro grupo), totais, limite (só as primeiras linhas; o total continua sendo de tudo)
 *   indicadores: até 6 oficiais, no mesmo período, no alto do relatório
 *   grafico?: { tipo, colunas }   o mesmo resultado desenhado (`grafico.js`)
 *   indicador?: { coluna, meta? }   o total desta coluna entra na lista de indicadores (`indicador.js`)
 *   painel?: true   aparece no painel dessa lista de dados, para quem pode abrir
 *
 * Quem abre vê com a própria permissão: a coluna que ela não vê sai, e o relatório que filtra ou agrupa por ela é recusado.
 */
import { AGREGACOES, TIPOS_COMPARACAO, agregacoesDoTipo, ehNumerico, validarCondicao, validarFormula } from '../index.js';
import { camposDoMotor, conferirLeitura, doMapa, limitaData, nomeDoRecorte } from '../leitura.js';
import { grandezaDoCampo } from '../campos.js';
import { conferirGrafico } from './grafico.js';
import { conferirIndicador } from './indicador.js';

export const FORMATO_RELATORIO = 1;
export const TIPO_RELATORIO = 'relatorio';
export const PARTES_DA_DATA = Object.freeze(['dia', 'mes', 'ano']);
export const SENTIDOS = Object.freeze(['cresce', 'decresce']);
export const LIMITES_RELATORIO = Object.freeze({ colunas: 40, grupos: 5, ordenar: 5, indicadores: 6, nome: 120, titulo: 60, texto: 600, linhas: 10_000, casas: 6 });
/** Totais que uma coluna da lista aceita. */
export const TOTAIS_DA_LISTA = Object.freeze(['soma', 'media', 'minimo', 'maximo', 'contagem']);
/** Colunas que nascem de outra coluna. */
export const DERIVADAS = Object.freeze(['percentual', 'acumulado', 'anterior', 'variacao']);
/** Casas da média de um campo que não tem casas (cabeças, dias). */
export const CASAS_DA_MEDIA = 2;
const ESPECIES = Object.freeze(['campo', 'conta', 'formula', ...DERIVADAS]);
const MOEDA = '__moeda';
const NIVEIS = 40;
const ID = /^[a-z][a-z0-9_]{0,39}$/;

/**
 * @typedef {import('../automacoes/definicao.js').OQueExiste} OQueExiste @typedef {import('../automacoes/definicao.js').CampoVisto} CampoVisto @typedef {import('../automacoes/definicao.js').Problema} Problema
 * @typedef {{ id: string, nome: string, tipo: string, casas?: number, grandeza?: any, unidade?: string, unidade_de?: string, por?: string, grupo?: boolean, campo?: string, total?: string, composta?: boolean, porcento?: 'parte'|'variacao' }} ColunaPronta  `porcento`: o número é uma porcentagem, e de quê
 */
const ehObjeto = (/** @type {any} */ v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
const lista = (/** @type {any} */ v) => (Array.isArray(v) ? v : []);

/** @param {string} [nome] */
export const relatorioVazio = (nome = '') => ({ formato: FORMATO_RELATORIO, tipo: TIPO_RELATORIO, nome, descricao: '', fonte: null, periodo: null, comparar: null, recorte: {}, se: null, grupos: [], colunas: [], ordenar: [], subtotais: false, totais: true, limite: null, indicadores: [] });

/** O que uma coluna é: `campo`, `conta`, `formula`, `percentual`… @param {any} c */
export const especieDa = (c) => {
  const achadas = ESPECIES.filter((k) => c?.[k] !== undefined && !(k === 'campo' && c.conta !== undefined));
  return achadas.length === 1 ? achadas[0] : null;
};
const TEXTOS = Object.freeze(['nome', 'campo', 'peso', 'conta', 'total', ...DERIVADAS]);
/** Tem a forma de uma coluna: id e uma coisa só, com texto onde é texto. O id não pode ser nome que o JavaScript já usa. @param {any} c */
const bemFormada = (c) => ehObjeto(c) && especieDa(c) !== null && typeof c.id === 'string' && ID.test(c.id) && !(c.id in Object.prototype) && !c.id.endsWith(MOEDA)
  && TEXTOS.every((k) => c[k] === undefined || typeof c[k] === 'string') && (c.formula === undefined || ehObjeto(c.formula));
/** Os campos que uma fórmula ou condição cita. @param {any} no @param {Set<string>} [achados] @returns {Set<string>} */
export const citados = (no, achados = new Set()) => {
  if (no && typeof no === 'object') { if (typeof no.campo === 'string') achados.add(no.campo); Object.values(no).forEach((x) => citados(x, achados)); }
  return achados;
};
/** As colunas que só se conhecem depois da ordem das linhas: o acumulado e o que sai dele. @param {any[]} colunas @returns {Set<string>} */
export const depoisDaOrdem = (colunas) => {
  /** @type {Set<string>} */
  const r = new Set();
  for (const c of colunas) if (c?.acumulado !== undefined || DERIVADAS.some((k) => r.has(c?.[k])) || (c?.formula !== undefined && [...citados(c.formula)].some((x) => r.has(x)))) r.add(c.id);
  return r;
};
/** Só o que se soma tem parte do total e acumulado: média de médias não é nada. @param {any[]} colunas @param {string} id @returns {boolean} */
export const seSoma = (colunas, id) => {
  const c = colunas.find((x) => x?.id === id);
  if (c?.conta !== undefined) return c.conta === 'soma' || c.conta === 'contagem';
  const de = c?.percentual ?? c?.acumulado ?? c?.anterior;
  return de !== undefined ? seSoma(colunas.slice(0, colunas.indexOf(c)), de) : c?.formula !== undefined;
};
/** Fundo demais: nenhuma definição de gente chega perto, e quem desce sem limite derruba o servidor. @param {any} no @param {number} [resta] @returns {boolean} */
const fundoDemais = (no, resta = NIVEIS) => Boolean(no) && typeof no === 'object' && (resta === 0 || Object.values(no).some((x) => fundoDemais(x, resta - 1)));

/** Uma conta sobre a lista `linhas`. @param {string} conta @param {any} valor  fórmula da linha @param {any} [peso] */
export const contaDasLinhas = (conta, valor, peso) => (conta === 'contagem' ? { agregar: 'contagem', tabela: 'linhas' } : { agregar: conta, tabela: 'linhas', valor, ...(conta === 'media_ponderada' ? { peso } : {}) });
/** A conta de uma coluna de grupo. @param {any} c */
export const formulaDaColuna = (c) => contaDasLinhas(c.conta, { campo: c.campo }, { campo: c.peso });
/** O campo da linha que leva o grupo: a data por mês é outro valor que a data. @param {{ campo: string, por?: string }} g */
export const idDoGrupo = (g) => (g.por && g.por !== 'dia' ? `${g.campo}_${g.por}` : g.campo);

/** Para uma conta entre colunas: a moeda de cada coluna de dinheiro vai em `<coluna>__moeda`, para real nunca se juntar com dólar. */
export const comMoeda = (/** @type {string} */ id) => `${id}${MOEDA}`;
/** @param {ColunaPronta[]} colunas */
export const camposDasColunas = (colunas) => camposDoMotor(colunas.filter((c) => !c.grupo).map((c) => (grandezaDoCampo(/** @type {any} */ (c)).dinheiro ? { ...c, unidade_de: comMoeda(c.id) } : c)));

const DA_CONTA = Object.freeze(/** @type {Record<string, string>} */ ({ soma: 'soma', media: 'média', media_ponderada: 'média ponderada', minimo: 'menor', maximo: 'maior', contagem_distinta: 'quantos diferentes' }));
/** O título de quem não escreveu um. @param {any} c @param {string|null} especie @param {string|undefined} de  o nome do campo ou da coluna de origem */
const tituloPadrao = (c, especie, de) => {
  if (especie === 'conta') return c.conta === 'contagem' ? 'Quantos' : `${de ?? c.campo} (${DA_CONTA[c.conta] ?? c.conta})`;
  if (especie === 'percentual') return `${de} (% do total)`;
  if (especie === 'variacao') return `${de} (variação %)`;
  return especie === 'acumulado' ? `${de} (acumulado)` : especie === 'anterior' ? `${de} (antes)` : de ?? c.id;
};

const doCampo = (/** @type {CampoVisto} */ c) => Object.fromEntries(['tipo', 'casas', 'grandeza', 'unidade', 'unidade_de', 'opcoes_da_pessoa'].flatMap((k) => (/** @type {any} */ (c)[k] === undefined || /** @type {any} */ (c)[k] === null ? [] : [[k, /** @type {any} */ (c)[k]]])));

/**
 * As colunas prontas para calcular e mostrar, na ordem da tela: primeiro os grupos, depois as colunas. O que não se
 * entende fica de fora (a conferência diz por quê).
 * @param {any} doc @param {OQueExiste} existe @returns {ColunaPronta[]}
 */
export const colunasDoRelatorio = (doc, existe) => {
  const fonte = doMapa(existe.fontes, doc?.fonte);
  if (!fonte) return [];
  const daFonte = camposDoMotor(fonte.campos);
  const achar = (/** @type {any} */ id) => fonte.campos.find((c) => c.id === id);
  /** @type {ColunaPronta[]} */
  const prontas = lista(doc.grupos).flatMap((g) => {
    const c = achar(g?.campo);
    return c ? [{ id: idDoGrupo(g), nome: c.nome, grupo: true, campo: c.id, .../** @type {any} */ (doCampo(c)), ...(g.por ? { por: g.por } : {}) }] : [];
  });
  const emGrupo = lista(doc.grupos).length > 0 || lista(doc.colunas).some((c) => c?.conta !== undefined);
  for (const c of lista(doc.colunas)) {
    if (!bemFormada(c)) continue;
    const especie = /** @type {string} */ (especieDa(c));
    const base = { id: c.id, nome: c.nome || tituloPadrao(c, especie, achar(c.campo)?.nome ?? prontas.find((x) => x.id === c[especie])?.nome) };
    if (especie === 'campo') { const de = achar(c.campo); if (de) prontas.push({ ...base, campo: de.id, .../** @type {any} */ (doCampo(de)), ...(c.total ? { total: c.total } : {}) }); continue; }
    if (especie === 'conta') {
      const de = achar(c.campo);
      const r = validarFormula(formulaDaColuna(c), { campos: { linhas: { tipo: 'tabela', campos: daFonte } } });
      if (!r.ok) continue;
      prontas.push({ ...base, tipo: /** @type {string} */ (r.tipo), grandeza: r.grandeza, ...(r.tipo === 'decimal' ? { casas: de?.casas ?? CASAS_DA_MEDIA } : {}), ...(de?.unidade_de && !c.conta.startsWith('contagem') ? { unidade_de: de.unidade_de } : {}) });
      continue;
    }
    if (especie === 'formula') {
      const r = validarFormula(c.formula, { campos: emGrupo ? camposDasColunas(prontas) : daFonte });
      if (!r.ok) continue;
      // O dobro de um saldo continua em quilo ou litro, o da linha. Litro por hora misturado não tem nome: não se acumula.
      const marcas = Object.entries(r.marcas);
      const daLinha = marcas.length === 1 && marcas[0][1] === 1 && !Object.keys(r.grandeza ?? {}).length ? marcas[0][0] : null;
      const casas = c.casas ?? (r.grandeza?.dinheiro ? 4 : 2);
      prontas.push({ ...base, tipo: /** @type {string} */ (r.tipo), grandeza: r.grandeza, ...(r.tipo === 'decimal' ? { casas } : {}), ...(daLinha ? { unidade_de: daLinha } : {}), ...(marcas.length && !daLinha ? { composta: true } : {}), ...(c.total ? { total: c.total } : {}) });
      continue;
    }
    const de = prontas.find((x) => x.id === c[especie] && !x.grupo);
    if (!de) continue;
    if (especie === 'percentual' || especie === 'variacao') prontas.push({ ...base, tipo: 'decimal', casas: c.casas ?? 1, porcento: especie === 'variacao' ? 'variacao' : 'parte' });
    else prontas.push({ ...de, ...base });
  }
  return prontas;
};

/** Campos da fonte que o relatório lê. @param {any} doc @param {(id: string) => CampoVisto|undefined} achar @returns {string[]} */
export const camposUsados = (doc, achar) => {
  /** @type {Set<string>} */
  const usados = new Set();
  const emGrupo = agrupado(doc);
  citados(doc.se, usados);
  lista(doc.grupos).forEach((g) => usados.add(g.campo));
  for (const c of lista(doc.colunas)) { if (c.campo) usados.add(c.campo); if (c.peso) usados.add(c.peso); if (c.formula && !emGrupo) citados(c.formula, usados); }
  Object.keys(doc.recorte ?? {}).forEach((k) => usados.add(k));
  if (doc.periodo?.campo) usados.add(doc.periodo.campo);
  for (const id of [...usados]) { const u = achar(id)?.unidade_de; if (u) usados.add(u); }
  return [...usados].filter((id) => achar(id)).sort();
};
/** Uma linha por grupo (ou uma só, com o total de tudo)? @param {any} doc */
export const agrupado = (doc) => lista(doc?.grupos).length > 0 || lista(doc?.colunas).some((c) => c?.conta !== undefined);

/**
 * Todos os problemas de uma vez. `impede: 'rascunho'` = o documento não tem a forma certa; `'publicacao'` = falta algo, ou
 * cita o que não existe ou a pessoa não vê.
 * @param {any} doc @param {{ existe: OQueExiste, publicado?: boolean }} contexto  `publicado`: o que já foi publicado segue abrindo, mesmo com o "entre" trocado, que hoje se acusa em quem monta @returns {{ ok: boolean, guardavel: boolean, problemas: Problema[] }}
 */
export const conferirRelatorio = (doc, { existe, publicado = false }) => {
  const lim = LIMITES_RELATORIO;
  /** @type {Problema[]} */
  const problemas = [];
  const barra = (/** @type {string} */ codigo, /** @type {string} */ caminho, /** @type {string} */ mensagem) => { problemas.push({ codigo, caminho, mensagem, impede: 'rascunho' }); };
  const falta = (/** @type {string} */ codigo, /** @type {string} */ caminho, /** @type {string} */ mensagem) => { problemas.push({ codigo, caminho, mensagem, impede: 'publicacao' }); };
  const fim = () => ({ ok: !problemas.length, guardavel: !problemas.some((p) => p.impede === 'rascunho'), problemas });
  const so = (/** @type {any} */ o, /** @type {string[]} */ chaves, /** @type {string} */ caminho) => { for (const k of Object.keys(o)) if (!chaves.includes(k)) barra('formato', caminho ? `${caminho}.${k}` : k, `"${k}" não é aceito aqui`); };

  if (!ehObjeto(doc) || doc.tipo !== TIPO_RELATORIO || doc.formato !== FORMATO_RELATORIO) { barra('formato', '', 'não é um relatório deste formato'); return fim(); }
  if (fundoDemais(doc)) { barra('limite', '', 'o relatório tem partes dentro de partes demais'); return fim(); }
  so(doc, [...Object.keys(relatorioVazio()), 'icone', 'categoria', 'grafico', 'painel', 'indicador'], '');
  for (const k of ['icone', 'categoria']) if (doc[k] !== undefined && (typeof doc[k] !== 'string' || doc[k].length > lim.titulo)) barra('formato', k, `${k}: um texto de até ${lim.titulo} letras`);
  if (typeof doc.nome !== 'string') barra('formato', 'nome', 'o nome deve ser texto');
  else if (!doc.nome.trim()) falta('falta', 'nome', 'falta o nome');
  else if (doc.nome.length > lim.nome) barra('limite', 'nome', `o nome passa de ${lim.nome} letras`);
  if (doc.descricao && (typeof doc.descricao !== 'string' || doc.descricao.length > lim.texto)) barra('limite', 'descricao', `a descrição passa de ${lim.texto} letras`);
  for (const [k, max] of /** @type {const} */ ([['grupos', lim.grupos], ['colunas', lim.colunas], ['ordenar', lim.ordenar], ['indicadores', lim.indicadores]])) {
    if (!Array.isArray(doc[k]) || doc[k].length > max) { barra('formato', k, `${k}: uma lista de até ${max}`); return fim(); }
  }
  for (const k of ['subtotais', 'totais']) if (typeof doc[k] !== 'boolean') barra('formato', k, 'verdadeiro ou falso');
  if (doc.painel !== undefined && typeof doc.painel !== 'boolean') barra('formato', 'painel', 'verdadeiro ou falso');
  if (doc.limite !== null && doc.limite !== undefined && (!Number.isInteger(doc.limite) || doc.limite < 1 || doc.limite > lim.linhas)) barra('formato', 'limite', `de 1 a ${lim.linhas} linhas`);

  const fonte = doMapa(existe.fontes, doc.fonte);
  if (doc.fonte === null || doc.fonte === undefined) falta('falta', 'fonte', 'escolha a lista de dados');
  else if (typeof doc.fonte !== 'string') barra('formato', 'fonte', 'a lista de dados é um código');
  else if (!fonte) falta('dados_desconhecidos', 'fonte', `estes dados não existem ou você não pode ver: ${doc.fonte}`);
  conferirLeitura({ periodo: doc.periodo ?? undefined, recorte: doc.recorte ?? undefined }, { fonte }, { barra, falta });
  if (fonte?.natureza === 'fato' && !fonte.periodo_livre && !doc.periodo && !limitaData(doc.se, String(fonte.data))) falta('periodo', 'periodo', `"${fonte.nome}" precisa de um período`);
  if (doc.comparar !== null && doc.comparar !== undefined) {
    if (!TIPOS_COMPARACAO.includes(doc.comparar)) barra('formato', 'comparar', `comparar com: ${TIPOS_COMPARACAO.join(' ou ')}`);
    else if (!doc.periodo) falta('periodo', 'comparar', 'comparar pede um período');
  }
  const achar = (/** @type {any} */ id) => fonte?.campos.find((c) => c.id === id);
  if (doc.se !== null && doc.se !== undefined) {
    if (!ehObjeto(doc.se)) barra('formato', 'se', 'condição inválida');
    else if (fonte) for (const e of validarCondicao(doc.se, { campos: camposDoMotor(fonte.campos), acusarTrocados: !publicado }).erros) falta(e.codigo.toLowerCase(), e.caminho ? `se.${e.caminho}` : 'se', e.mensagem);
  }

  const ids = new Set();
  doc.grupos.forEach((/** @type {any} */ g, /** @type {number} */ i) => {
    const onde = `grupos[${i}]`;
    if (!ehObjeto(g) || typeof g.campo !== 'string') { barra('formato', onde, 'o grupo é { campo, por? }'); return; }
    so(g, ['campo', 'por'], onde);
    if (g.por !== undefined && !PARTES_DA_DATA.includes(g.por)) barra('formato', `${onde}.por`, `por: ${PARTES_DA_DATA.join(', ')}`);
    if (!fonte) return;
    const c = achar(g.campo);
    if (!c) { falta('campo_desconhecido', onde, `este campo não existe ou você não pode ver: ${g.campo}`); return; }
    if (c.tipo === 'instante') falta('grupo', onde, `"${c.nome}" tem hora e minuto: agrupe por uma data`);
    if (g.por && c.tipo !== 'data') falta('grupo', `${onde}.por`, `"${c.nome}" não é uma data`);
    if (doc.comparar && c.tipo === 'data') falta('comparar', onde, 'agrupado por data não dá para comparar: os dias não são os mesmos');
    if (c.unidade_de && !doc.grupos.some((/** @type {any} */ x) => x?.campo === c.unidade_de)) falta('unidade', onde, `agrupe também por "${achar(c.unidade_de)?.nome ?? c.unidade_de}": "${c.nome}" tem a unidade nesse campo`);
    const id = idDoGrupo(g);
    if (ids.has(id)) barra('repetido', onde, `grupo repetido: ${id}`);
    ids.add(id);
  });

  const emGrupo = agrupado(doc);
  if (!doc.colunas.length) falta('falta', 'colunas', 'escolha ao menos uma coluna');
  const daFonte = fonte ? camposDoMotor(fonte.campos) : {};
  doc.colunas.forEach((/** @type {any} */ c, /** @type {number} */ i) => {
    const onde = `colunas[${i}]`;
    const especie = bemFormada(c) ? especieDa(c) : null;
    if (!especie) { barra('formato', onde, 'a coluna leva id e uma coisa só: campo, conta, formula, percentual, acumulado, anterior ou variacao'); return; }
    if (c.nome !== undefined && c.nome.length > lim.titulo) barra('limite', `${onde}.nome`, `o título da coluna passa de ${lim.titulo} letras`);
    if (c.casas !== undefined && (!Number.isInteger(c.casas) || c.casas < 0 || c.casas > lim.casas)) barra('formato', `${onde}.casas`, `de 0 a ${lim.casas} casas`);
    if (ids.has(c.id)) barra('repetido', `${onde}.id`, `coluna repetida: ${c.id}`);
    ids.add(c.id);
    if (especie === 'campo') {
      so(c, ['id', 'nome', 'campo', 'total'], onde);
      if (c.total !== undefined && !TOTAIS_DA_LISTA.includes(c.total)) barra('formato', `${onde}.total`, `total: ${TOTAIS_DA_LISTA.join(', ')}`);
      if (!fonte) return;
      const de = achar(c.campo);
      if (!de) falta('campo_desconhecido', `${onde}.campo`, `este campo não existe ou você não pode ver: ${c.campo}`);
      else if (emGrupo) falta('grupo', onde, `"${de.nome}" não cabe num relatório agrupado: agrupe por ele, ou diga a conta (soma, média…)`);
      else if (c.total && c.total !== 'contagem' && !agregacoesDoTipo(de.tipo).includes(c.total)) falta('conta', `${onde}.total`, `"${c.total}" não serve para "${de.nome}"`);
      return;
    }
    if (especie === 'conta') {
      so(c, ['id', 'nome', 'conta', 'campo', 'peso'], onde);
      if (!AGREGACOES.includes(c.conta)) { barra('formato', `${onde}.conta`, `conta: ${AGREGACOES.join(', ')}`); return; }
      if (c.conta === 'contagem') { if (c.campo !== undefined) barra('formato', `${onde}.campo`, 'a contagem não leva campo'); return; }
      if (!fonte) return;
      const de = achar(c.campo);
      if (!de) { falta('campo_desconhecido', `${onde}.campo`, `este campo não existe ou você não pode ver: ${c.campo}`); return; }
      if (!agregacoesDoTipo(de.tipo).includes(c.conta)) { falta('conta', `${onde}.conta`, `"${c.conta}" não serve para "${de.nome}"`); return; }
      if (c.conta === 'media_ponderada') { const p = achar(c.peso); if (!p || !ehNumerico(p.tipo)) { falta('campo_desconhecido', `${onde}.peso`, 'a média ponderada pede o campo do peso, que é um número'); return; } }
      // Quilo com litro não se soma: a coluna da unidade tem de separar os grupos. Dinheiro, não: a moeda é conferida na conta.
      if (de.unidade_de && de.grandeza !== 'dinheiro' && c.conta !== 'contagem_distinta' && !doc.grupos.some((/** @type {any} */ g) => g?.campo === de.unidade_de)) falta('unidade', 'grupos', `agrupe também por "${achar(de.unidade_de)?.nome ?? de.unidade_de}": "${de.nome}" tem a unidade nesse campo`);
      return;
    }
    if (especie === 'formula') {
      so(c, ['id', 'nome', 'formula', 'casas', 'total'], onde);
      if (!c.nome) falta('falta', `${onde}.nome`, 'a conta precisa de um título');
      if (!fonte) return;
      const campos = emGrupo ? camposDasColunas(colunasDoRelatorio({ ...doc, colunas: doc.colunas.slice(0, i) }, existe)) : daFonte;
      const r = validarFormula(c.formula, { campos });
      if (c.total !== undefined && !TOTAIS_DA_LISTA.includes(c.total)) barra('formato', `${onde}.total`, `total: ${TOTAIS_DA_LISTA.join(', ')}`);
      else if (c.total && emGrupo) falta('grupo', `${onde}.total`, 'no relatório agrupado o total já sai da própria conta');
      else if (c.total && r.ok && c.total !== 'contagem' && !agregacoesDoTipo(/** @type {string} */ (r.tipo)).includes(c.total)) falta('conta', `${onde}.total`, `"${c.total}" não serve para "${c.nome}"`);
      for (const e of r.erros) falta(e.codigo.toLowerCase(), e.caminho ? `${onde}.formula.${e.caminho}` : `${onde}.formula`, e.mensagem);
      return;
    }
    so(c, ['id', 'nome', 'casas', especie], onde);
    if (!emGrupo) { falta('grupo', onde, `"${especie}" só existe em relatório agrupado`); return; }
    const de = colunasDoRelatorio({ ...doc, colunas: doc.colunas.slice(0, i) }, existe).find((x) => x.id === c[especie] && !x.grupo);
    if (fonte && !de) falta('campo_desconhecido', `${onde}.${especie}`, `a coluna precisa vir antes desta: ${c[especie]}`);
    else if (de && !ehNumerico(de.tipo)) falta('conta', `${onde}.${especie}`, `"${de.nome}" não é um número`);
    if (de && (especie === 'percentual' || especie === 'acumulado')) {
      if (!seSoma(doc.colunas.slice(0, i), c[especie])) falta('conta', `${onde}.${especie}`, `"${de.nome}" não se soma: ${especie === 'percentual' ? 'não tem parte do total' : 'não se acumula'}`);
      if (de.composta) falta('unidade', `${onde}.${especie}`, `"${de.nome}" muda de unidade em cada linha`);
    }
    if ((especie === 'anterior' || especie === 'variacao') && !doc.comparar) falta('comparar', onde, 'diga com que período comparar');
  });
  const soDepois = depoisDaOrdem(doc.colunas.filter(bemFormada));
  doc.ordenar.forEach((/** @type {any} */ o, /** @type {number} */ i) => {
    if (!ehObjeto(o) || typeof o.coluna !== 'string' || !SENTIDOS.includes(o.sentido)) barra('formato', `ordenar[${i}]`, `a ordem é { coluna, sentido: ${SENTIDOS.join(' ou ')} }`);
    else if (fonte && !ids.has(o.coluna)) falta('campo_desconhecido', `ordenar[${i}]`, `não há a coluna ${o.coluna}`);
    else if (soDepois.has(o.coluna)) falta('ordenar', `ordenar[${i}]`, 'o acumulado depende da ordem: ordene por outra coluna');
  });
  if (doc.grafico !== undefined && doc.grafico !== null) conferirGrafico(doc.grafico, doc, colunasDoRelatorio(doc, existe), { barra, falta });
  if (doc.indicador !== undefined && doc.indicador !== null) conferirIndicador(doc, existe, { barra, falta });
  if (doc.subtotais === true && doc.grupos.length < 2) falta('grupo', 'subtotais', 'subtotal pede dois grupos ou mais');
  doc.indicadores.forEach((/** @type {any} */ id, /** @type {number} */ i) => {
    if (typeof id !== 'string') barra('formato', `indicadores[${i}]`, 'o indicador é um código');
    else {
      const achado = doMapa(existe.indicadores, id);
      if (!achado) falta('dados_desconhecidos', `indicadores[${i}]`, `este indicador não existe ou você não pode ver: ${id}`);
      else if (achado.com_periodo && fonte?.data && !doc.periodo) falta('periodo', `indicadores[${i}]`, `diga o período do relatório: sem ele, "${achado.nome}" seria de outro período`);
      else for (const k of Object.keys(ehObjeto(doc.recorte) ? doc.recorte : {})) if (!achado.recortes.includes(k)) falta('recorte', `indicadores[${i}]`, `"${achado.nome}" não se separa por ${nomeDoRecorte(k).toLowerCase()}: tire este indicador do alto, ou olhe todos`);
    }
  });
  if (new Set(doc.indicadores).size !== doc.indicadores.length) barra('repetido', 'indicadores', 'indicador repetido');
  return fim();
};

/**
 * O relatório como esta pessoa pode abrir: sem as colunas que ela não vê (e as que dependem delas) e sem os indicadores que
 * não vê. O que filtra, agrupa ou escolhe as primeiras linhas por campo que ela não vê fica como está, e a conferência
 * recusa: tirar em silêncio mudaria o resultado.
 * @param {any} doc  com a forma certa (`guardavel`) @param {OQueExiste} existe  o que a pessoa vê @returns {{ doc: any, escondidas: number }}
 */
export const paraQuemAbre = (doc, existe) => {
  const fonte = doMapa(existe.fontes, doc?.fonte);
  if (!fonte) return { doc, escondidas: 0 };
  const ve = (/** @type {any} */ id) => fonte.campos.some((c) => c.id === id);
  const emGrupo = agrupado(doc);
  const fora = new Set();
  const cita = (/** @type {any} */ no, /** @type {(id: string) => boolean} */ ruim) => [...citados(no)].some(ruim);
  const colunas = lista(doc.colunas).filter((c) => {
    const especie = especieDa(c);
    const some = (especie === 'campo' && !ve(c.campo)) || (especie === 'conta' && ((c.campo !== undefined && !ve(c.campo)) || (c.peso !== undefined && !ve(c.peso))))
      || (especie === 'formula' && cita(c.formula, (id) => (emGrupo ? fora.has(id) : !ve(id)))) || (especie !== null && DERIVADAS.includes(especie) && fora.has(c[especie]));
    if (some) fora.add(c.id);
    return !some;
  });
  // Não sobrou coluna: fica tudo, e a conferência diz qual campo falta.
  if (!colunas.length) return { doc, escondidas: 0 };
  const indicadores = lista(doc.indicadores).filter((id) => doMapa(existe.indicadores, id));
  const escondidas = fora.size + lista(doc.indicadores).length - indicadores.length;
  // O gráfico segue as colunas que ficaram; sem nenhuma, sobra a tabela.
  const desenha = lista(doc.grafico?.colunas).filter((id) => !fora.has(id));
  const grafico = doc.grafico ? { grafico: desenha.length ? { ...doc.grafico, colunas: desenha } : null } : {};
  const proprio = doc.indicador && fora.has(doc.indicador.coluna) ? { indicador: null } : {};
  return { doc: escondidas ? { ...doc, colunas, indicadores, ...grafico, ...proprio, ordenar: lista(doc.ordenar).filter((o) => doc.limite || !fora.has(o?.coluna)) } : doc, escondidas };
};
