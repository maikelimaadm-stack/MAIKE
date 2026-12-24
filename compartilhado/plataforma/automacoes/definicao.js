/**
 * Automação — a definição (QUANDO, o que OLHAR, SE, ENTÃO). É um documento de dados: rascunho, versões e publicação são os
 * mesmos de qualquer definição do módulo. Código puro: o que existe e o que a pessoa vê chegam em `contexto`.
 *
 *   quando:  { tipo: 'fato', fatos: ['estoque.saida_confirmada'] } · { tipo: 'horario', hora: 7, mais_horas?: [12, 17], dias?: [1, 5] } (1 = segunda)
 *            { tipo: 'horario', hora: 7, dias_do_mes: [1, 15] }   o mês que não tem o dia 31 roda no último
 *   olhar:   { fonte, periodo?, recorte?, so_do_fato?, agrupar?: { campos: [], contas: [{ id, nome, conta, campo? }] } }
 *            { indicador, periodo?, recorte? }        campos: valor, anterior, variacao, de, ate
 *            null                                     só o fato: um aviso com o resumo do que aconteceu; no horário, só a hora: o
 *                                                     lembrete, ou o lançamento de toda segunda
 *   se:      condição do motor comum, sobre os campos do que se olha; null = sempre
 *   entao:   { id, tipo: 'avisar', titulo, texto, categoria, prioridade, juntar, para, relatorio? }   `relatorio`: o publicado que o aviso abre
 *            { id, tipo: 'propor', titulo, operacao, corpo }   deixa pronto; só a confirmação de uma pessoa grava
 *   repetir: 'quando_comecar' (avisa quando a situação começa; se parar e voltar, avisa de novo) · 'todo_dia'
 *
 * Não há ação que grave sozinha nem que mande para fora do sistema.
 */
import { agregacoesDoTipo, mesmoPeriodo, validarCondicao, validarFormula } from '../index.js';
import { camposDoMotor, conferirLeitura, doMapa, limitaData } from '../leitura.js';
import { erroDoValor } from './lancamento.js';

export { camposDoMotor, doMapa };

export const FORMATO_AUTOMACAO = 1;
export const TIPO_AUTOMACAO = 'automacao';
export const PRIORIDADES = Object.freeze(['normal', 'alta', 'critica']);
export const CATEGORIAS = Object.freeze([
  'informacao', 'pendencia', 'aprovacao', 'alerta', 'tarefa', 'estoque', 'financeiro', 'pecuaria', 'maquinas', 'agricultura', 'sistema', 'sincronizacao',
]);
export const REPETICOES = Object.freeze(['quando_comecar', 'todo_dia']);
export const DESTINOS = Object.freeze(['quem_ve', 'eu', 'pessoas']);
export const LIMITES_AUTOMACAO = Object.freeze({ fatos: 20, horas: 6, acoes: 5, grupos: 5, contas: 5, pessoas: 50, nome: 120, titulo: 120, texto: 600, partes: 100, niveis: 5 });
/** Contas que um grupo aceita (média ponderada fica para indicador). */
export const CONTAS_DO_GRUPO = Object.freeze(['soma', 'media', 'minimo', 'maximo', 'contagem', 'contagem_distinta']);
/** O servidor escolhe estes: a definição nunca os traz. */
const DO_SERVIDOR = new Set(['empresa_id', 'cliente_id', 'operation_id', 'usuario_id', '__proto__', 'constructor', 'prototype']);
const ID = /^[a-z][a-z0-9_]{0,39}$/;
const DO_RELATORIO = /^[A-Za-z0-9_-]{1,64}$/;
const MARCA = /\{([a-z][a-z0-9_]*)\}/g;

/**
 * @typedef {{ id: string, nome: string, tipo: string, casas?: number, grandeza?: any, unidade?: string, opcoes?: readonly string[], unidade_de?: string, pesa?: string, cadastro?: string|null, interno?: boolean, calculado?: boolean, adiante?: boolean, opcoes_da_pessoa?: boolean, ligado?: boolean, leitura?: boolean }} CampoVisto
 * @typedef {{ nome: string, modulo: string, natureza: string, data?: string|null, datas?: readonly string[], periodo_livre?: boolean, registro?: string|null, chave?: readonly string[]|null, campos: readonly CampoVisto[] }} FonteVista
 * @typedef {{ nome: string, modulo: string, registro: string, desfaz?: boolean, passo?: string, campo?: string, de?: string }} FatoVisto
 * @typedef {{ nome: string, modulo: string, tipo: string, casas?: number, grandeza?: any, com_periodo: boolean, recortes: readonly string[], proprio?: boolean, periodo_padrao?: any, meta?: { valor: string, quando: string } }} IndicadorVisto
 * @typedef {{ nome: string, modulo: string, campos?: Record<string, { obrigatorio?: boolean, especie?: string, nome?: string, alvo?: string, opcoes?: Array<{ id: string, nome: string }> }>|null, lanca_em?: string, impede?: string }} OperacaoVista `lanca_em`: o módulo criado em que ela lança; `impede`: o campo obrigatório que só se preenche na tela
 * @typedef {{ fontes: Record<string, FonteVista>, fatos: Record<string, FatoVisto>, indicadores: Record<string, IndicadorVisto>, operacoes: Record<string, OperacaoVista>, pessoas?: readonly string[]|null }} OQueExiste
 * @typedef {{ codigo: string, caminho: string, mensagem: string, impede: 'rascunho'|'publicacao' }} Problema
 */

const ehObjeto = (/** @type {any} */ v) => Boolean(v) && typeof v === 'object' && !Array.isArray(v);
/** @param {string} [nome] */
export const automacaoVazia = (nome = '') => ({ formato: FORMATO_AUTOMACAO, tipo: TIPO_AUTOMACAO, nome, descricao: '', quando: null, olhar: null, se: null, entao: [], repetir: 'quando_comecar' });

/** As horas em que ela roda no dia, em ordem. @param {any} quando @returns {number[]} */
export const horasDo = (quando) => [quando.hora, ...(quando.mais_horas ?? [])].sort((a, b) => a - b);

/** Os campos citados num texto (`{saldo}`). @param {unknown} texto @returns {string[]} */
export const marcasDoTexto = (texto) => [...new Set([...String(texto ?? '').matchAll(MARCA)].map((m) => m[1]))];

/** A conta de um grupo como fórmula sobre a lista `linhas`. @param {any} c */
export const formulaDaConta = (c) => (c.conta === 'contagem' ? { agregar: 'contagem', tabela: 'linhas' } : { agregar: c.conta, tabela: 'linhas', valor: { campo: c.campo } });

const DO_INDICADOR = (/** @type {IndicadorVisto} */ i) => /** @type {CampoVisto[]} */ ([
  { id: 'valor', nome: i.nome, tipo: i.tipo, casas: i.casas ?? 4, grandeza: i.grandeza },
  // De quantos se conta inteiro, mas a meta pode ser 1,5: as casas dela são as que a pessoa escreveu.
  ...(i.meta ? [{ id: 'meta', nome: 'Meta', tipo: 'decimal', casas: Math.max(i.casas ?? 4, i.meta.valor.split('.')[1]?.length ?? 0), grandeza: i.grandeza }] : []),
  ...(i.com_periodo ? [
    { id: 'anterior', nome: 'No período anterior', tipo: i.tipo, casas: i.casas ?? 4, grandeza: i.grandeza },
    { id: 'variacao', nome: 'Variação (%)', tipo: 'decimal', casas: 1 },
    { id: 'de', nome: 'Início do período', tipo: 'data' }, { id: 'ate', nome: 'Fim do período', tipo: 'data' },
  ] : []),
]);
const DO_FATO = Object.freeze(/** @type {CampoVisto[]} */ ([{ id: 'fatos', nome: 'O que aconteceu', tipo: 'texto' }, { id: 'quantos', nome: 'Quantos fatos', tipo: 'inteiro' }]));
const DO_HORARIO = Object.freeze(/** @type {CampoVisto[]} */ ([{ id: 'dia', nome: 'Dia', tipo: 'data' }]));

/** Os campos que a condição, os textos e a proposta podem citar. Vazio quando a definição ainda não diz o que olha. @param {any} doc @param {OQueExiste} existe @returns {CampoVisto[]} */
export const camposDaRegra = (doc, existe) => {
  const { olhar } = doc ?? {};
  if (olhar === null || olhar === undefined) return doc?.quando?.tipo === 'fato' ? [...DO_FATO] : doc?.quando?.tipo === 'horario' ? [...DO_HORARIO] : [];
  if (olhar.indicador !== undefined) { const i = doMapa(existe.indicadores, olhar.indicador); return i ? DO_INDICADOR(i) : []; }
  const f = doMapa(existe.fontes, olhar.fonte);
  if (!f) return [];
  if (!olhar.agrupar) return [...f.campos];
  const achar = (/** @type {any} */ id) => f.campos.find((c) => c.id === id);
  const lista = { linhas: { tipo: 'tabela', campos: camposDoMotor(f.campos) } };
  const grupos = (Array.isArray(olhar.agrupar.campos) ? olhar.agrupar.campos : []).map(achar).filter(Boolean);
  const contas = (Array.isArray(olhar.agrupar.contas) ? olhar.agrupar.contas : []).flatMap((/** @type {any} */ c) => {
    const de = achar(c?.campo);
    const r = validarFormula(formulaDaConta(c ?? {}), { campos: lista });
    if (!r.ok) return [];
    return [{
      id: c.id, nome: c.nome || c.id, tipo: /** @type {string} */ (r.tipo), grandeza: r.grandeza,
      ...(r.tipo === 'decimal' ? { casas: de?.casas ?? 4 } : {}), ...(de?.unidade_de && !String(c.conta).startsWith('contagem') ? { unidade_de: de.unidade_de } : {}),
    }];
  });
  return [...grupos, ...contas];
};

/** O que a condição, os textos e a proposta citam. @param {any} doc @param {any} [acao] só esta ação, além da condição */
const citados = (doc, acao) => {
  /** @type {Set<string>} */
  const usados = new Set();
  const andar = (/** @type {any} */ no) => {
    if (!no || typeof no !== 'object') return;
    if (typeof no.campo === 'string') usados.add(no.campo);
    if (typeof no.texto === 'string') marcasDoTexto(no.texto).forEach((m) => usados.add(m));
    Object.values(no).forEach(andar);
  };
  andar(doc.se);
  for (const a of acao ? [acao] : Array.isArray(doc.entao) ? doc.entao : []) { [a?.titulo, a?.texto].forEach((t) => marcasDoTexto(t).forEach((m) => usados.add(m))); andar(a?.corpo); }
  return usados;
};
/** A regra compara com a meta do indicador, ou a escreve no aviso? @param {any} doc */
export const citaAMeta = (doc) => doc?.olhar?.indicador !== undefined && citados(doc).has('meta');

/** Campos da FONTE que a regra usa (condição, textos, grupos, contas): é o que decide quem pode ver o aviso. @param {any} doc @param {OQueExiste} existe @param {any} [acao] @returns {string[]} */
export const camposDaFonteUsados = (doc, existe, acao) => {
  const f = doMapa(existe.fontes, doc?.olhar?.fonte);
  if (!f) return [];
  const usados = citados(doc, acao);
  const { agrupar } = doc.olhar;
  if (agrupar) { agrupar.campos?.forEach((/** @type {string} */ c) => usados.add(c)); agrupar.contas?.forEach((/** @type {any} */ c) => { usados.delete(c.id); if (c.campo) usados.add(c.campo); }); }
  // A data que filtrou também conta o que há por trás dela: quem não a vê não recebe.
  if (doc.olhar.periodo) usados.add(doc.olhar.periodo.campo ?? f.data);
  if (doc.olhar.recorte) Object.keys(doc.olhar.recorte).forEach((c) => usados.add(c));
  return [...usados].filter((c) => f.campos.some((x) => x.id === c)).sort();
};

/**
 * Todos os problemas de uma vez. `impede: 'rascunho'` = o documento não tem a forma certa; `'publicacao'` = falta algo, ou
 * cita o que não existe ou a pessoa não vê.
 * @param {any} doc @param {{ existe: OQueExiste, publicado?: boolean, daTela?: boolean }} contexto  `publicado`: a que já foi publicada segue rodando, mesmo com o "entre" trocado
 * @returns {{ ok: boolean, guardavel: boolean, problemas: Problema[] }}
 */
export const conferirAutomacao = (doc, { existe, publicado = false, daTela = false }) => {
  const lim = LIMITES_AUTOMACAO;
  /** @type {Problema[]} */
  const problemas = [];
  const barra = (/** @type {string} */ codigo, /** @type {string} */ caminho, /** @type {string} */ mensagem) => { problemas.push({ codigo, caminho, mensagem, impede: 'rascunho' }); };
  const falta = (/** @type {string} */ codigo, /** @type {string} */ caminho, /** @type {string} */ mensagem) => { problemas.push({ codigo, caminho, mensagem, impede: 'publicacao' }); };
  const fim = () => ({ ok: !problemas.length, guardavel: !problemas.some((p) => p.impede === 'rascunho'), problemas });
  const so = (/** @type {any} */ o, /** @type {string[]} */ chaves, /** @type {string} */ caminho) => { if (!daTela) for (const k of Object.keys(o)) if (!chaves.includes(k)) barra('formato', caminho ? `${caminho}.${k}` : k, `"${k}" não é aceito aqui`); };
  const texto = (/** @type {any} */ v, /** @type {number} */ max, /** @type {string} */ caminho, /** @type {string} */ oque) => {
    if (v !== undefined && typeof v !== 'string') barra('formato', caminho, `${oque} deve ser texto`);
    else if (!v?.trim()) falta('falta', caminho, `falta ${oque}`);
    else if (v.length > max) barra('limite', caminho, `${oque} passa de ${max} letras`);
  };

  if (!ehObjeto(doc) || doc.tipo !== TIPO_AUTOMACAO || doc.formato !== FORMATO_AUTOMACAO) { barra('formato', '', 'não é uma automação deste formato'); return fim(); }
  so(doc, ['formato', 'tipo', 'nome', 'descricao', 'icone', 'categoria', 'quando', 'olhar', 'se', 'entao', 'repetir'], '');
  texto(doc.nome, lim.nome, 'nome', 'o nome');
  if (doc.descricao && (typeof doc.descricao !== 'string' || doc.descricao.length > lim.texto)) barra('limite', 'descricao', `a descrição passa de ${lim.texto} letras`);

  // QUANDO
  const { quando } = doc;
  if (quando === null || quando === undefined) falta('falta', 'quando', 'diga quando ela roda: um fato ou um horário');
  else if (!ehObjeto(quando)) barra('formato', 'quando', 'gatilho inválido');
  else if (quando.tipo === 'fato') {
    so(quando, ['tipo', 'fatos'], 'quando');
    if (!Array.isArray(quando.fatos) || quando.fatos.length > lim.fatos) barra('formato', 'quando.fatos', `de 1 a ${lim.fatos} tipos de fato`);
    else if (!quando.fatos.length) falta('falta', 'quando.fatos', 'escolha ao menos um tipo de fato');
    else quando.fatos.forEach((/** @type {any} */ t, /** @type {number} */ i) => { if (!doMapa(existe.fatos, t)) falta('fato_desconhecido', `quando.fatos[${i}]`, `este fato não existe ou você não pode ver: ${t}`); });
  } else if (quando.tipo === 'horario') {
    so(quando, ['tipo', 'hora', 'mais_horas', 'dias', 'dias_do_mes'], 'quando');
    const mais = quando.mais_horas;
    if (mais !== undefined && (!Array.isArray(mais) || !mais.length || mais.length >= lim.horas || new Set(mais).size !== mais.length || mais.some((/** @type {any} */ h) => !Number.isInteger(h) || h > 23 || h <= quando.hora))) barra('formato', 'quando.mais_horas', `até ${lim.horas} horas por dia, sem repetir; a primeira do dia é a \`hora\``);
    if (quando.dias_do_mes !== undefined) {
      if (!Array.isArray(quando.dias_do_mes) || !quando.dias_do_mes.length || quando.dias_do_mes.some((/** @type {any} */ d) => !Number.isInteger(d) || d < 1 || d > 31) || new Set(quando.dias_do_mes).size !== quando.dias_do_mes.length) barra('formato', 'quando.dias_do_mes', 'dias do mês de 1 a 31, sem repetir');
      if (quando.dias !== undefined) barra('formato', 'quando.dias_do_mes', 'escolha dias da semana ou dias do mês');
    }
    if (!Number.isInteger(quando.hora) || quando.hora < 0 || quando.hora > 23) barra('formato', 'quando.hora', 'a hora vai de 0 a 23');
    if (quando.dias !== undefined && (!Array.isArray(quando.dias) || !quando.dias.length || quando.dias.some((/** @type {any} */ d) => !Number.isInteger(d) || d < 1 || d > 7) || new Set(quando.dias).size !== quando.dias.length)) barra('formato', 'quando.dias', 'dias da semana de 1 (segunda) a 7 (domingo), sem repetir');
  } else barra('formato', 'quando.tipo', 'o gatilho é um fato ou um horário');

  // OLHAR
  const { olhar } = doc;
  const fonte = doMapa(existe.fontes, olhar?.fonte);
  // Sem dados, ela só faz: avisa do que aconteceu, ou o de sempre naquele horário.
  if (olhar === null || olhar === undefined) { /* nada a conferir */ } else if (!ehObjeto(olhar) || (olhar.fonte === undefined) === (olhar.indicador === undefined)) barra('formato', 'olhar', 'diga uma lista de dados ou um indicador');
  else {
    const indicador = doMapa(existe.indicadores, olhar.indicador);
    so(olhar, olhar.fonte !== undefined ? ['fonte', 'periodo', 'recorte', 'so_do_fato', 'agrupar'] : ['indicador', 'periodo', 'recorte'], 'olhar');
    if (olhar.fonte !== undefined ? !fonte : !indicador) falta('dados_desconhecidos', 'olhar', `estes dados não existem ou você não pode ver: ${olhar.fonte ?? olhar.indicador}`);
    conferirLeitura(olhar, { fonte, indicador, caminho: 'olhar.' }, { barra, falta });
    // A meta é do número inteiro do relatório, no período dele: contra outro número, o aviso sairia errado.
    if (indicador?.meta && citaAMeta(doc) && (Object.keys(olhar.recorte ?? {}).length || (olhar.periodo && indicador.periodo_padrao && !mesmoPeriodo(olhar.periodo, indicador.periodo_padrao)))) falta('meta', 'olhar.periodo', `a meta de "${indicador.nome}" vale no período do relatório, sem separar "só de um": volte a ele, ou tire a meta da regra`);
    if (olhar.so_do_fato !== undefined && typeof olhar.so_do_fato !== 'boolean') barra('formato', 'olhar.so_do_fato', 'verdadeiro ou falso');
    if (olhar.so_do_fato === true) {
      if (quando?.tipo !== 'fato') falta('so_do_fato', 'olhar.so_do_fato', 'olhar só o registro do fato pede um gatilho de fato');
      else if (fonte) for (const t of Array.isArray(quando.fatos) ? quando.fatos : []) { 
        const f = doMapa(existe.fatos, t);
        if (f && f.registro !== fonte.registro) falta('so_do_fato', 'olhar.so_do_fato', `"${f.nome}" não é um registro de "${fonte.nome}"`);
        else if (f?.desfaz && quando.fatos.every((/** @type {any} */ x) => doMapa(existe.fatos, x)?.desfaz)) falta('so_do_fato', 'olhar.so_do_fato', `o registro sai de "${fonte.nome}" quando isto acontece: avise só o que aconteceu`);
      }
    }
    if (fonte?.natureza === 'fato' && !fonte.periodo_livre && olhar.so_do_fato !== true && olhar.periodo === undefined && !limitaData(doc.se, String(fonte.data))) falta('periodo', 'olhar.periodo', `"${fonte.nome}" precisa de um período, ou de uma condição sobre a data`);
    const g = olhar.agrupar;
    if (g !== undefined && (!ehObjeto(g) || !Array.isArray(g.campos) || g.campos.length > lim.grupos || !Array.isArray(g.contas) || g.contas.length > lim.contas)) barra('formato', 'olhar.agrupar', `até ${lim.grupos} campos e ${lim.contas} contas`);
    else if (g && fonte) {
      so(g, ['campos', 'contas'], 'olhar.agrupar');
      if (!g.contas.length) falta('falta', 'olhar.agrupar.contas', 'diga ao menos uma conta do grupo');
      const vistos = new Set();
      g.campos.forEach((/** @type {any} */ c, /** @type {number} */ i) => {
        if (!fonte.campos.some((x) => x.id === c)) falta('campo_desconhecido', `olhar.agrupar.campos[${i}]`, `campo desconhecido: ${c}`);
        if (vistos.has(c)) barra('repetido', `olhar.agrupar.campos[${i}]`, `campo repetido: ${c}`);
        vistos.add(c);
      });
      g.contas.forEach((/** @type {any} */ c, /** @type {number} */ i) => {
        const onde = `olhar.agrupar.contas[${i}]`;
        if (!ehObjeto(c) || !ID.test(c.id ?? '') || !CONTAS_DO_GRUPO.includes(c.conta)) { barra('formato', onde, `a conta leva id, nome e uma de: ${CONTAS_DO_GRUPO.join(', ')}`); return; }
        so(c, ['id', 'nome', 'conta', 'campo'], onde);
        if (vistos.has(c.id) || fonte.campos.some((x) => x.id === c.id)) barra('repetido', `${onde}.id`, `já existe um campo com este id: ${c.id}`);
        vistos.add(c.id);
        if (c.conta === 'contagem') { if (c.campo !== undefined) barra('formato', `${onde}.campo`, 'a contagem não leva campo'); return; }
        const de = fonte.campos.find((x) => x.id === c.campo);
        if (!de) { falta('campo_desconhecido', `${onde}.campo`, `campo desconhecido: ${c.campo}`); return; }
        if (!agregacoesDoTipo(de.tipo).includes(c.conta)) falta('conta', `${onde}.conta`, `"${c.conta}" não serve para "${de.nome}"`);
        // Quilo com litro (ou real com dólar) não se soma: a coluna da unidade tem de separar os grupos.
        if (de.unidade_de && c.conta !== 'contagem_distinta' && !g.campos.includes(de.unidade_de)) falta('unidade', 'olhar.agrupar.campos', `agrupe também por "${fonte.campos.find((x) => x.id === de.unidade_de)?.nome ?? de.unidade_de}": "${de.nome}" tem a unidade nesse campo`);
      });
    }
    if (fonte && !g && !fonte.registro && !fonte.chave?.length) falta('agrupar', 'olhar.agrupar', `"${fonte.nome}" só se usa agrupada`);
  }

  // SE
  const campos = camposDaRegra(doc, existe);
  const conhecidos = campos.length > 0;
  if (doc.se !== null && doc.se !== undefined) {
    if (!ehObjeto(doc.se)) barra('formato', 'se', 'condição inválida');
    else if (conhecidos) for (const e of validarCondicao(doc.se, { campos: camposDoMotor(campos), acusarTrocados: !publicado }).erros) falta(e.codigo.toLowerCase(), e.caminho ? `se.${e.caminho}` : 'se', e.mensagem);
  } else if (olhar && olhar.so_do_fato !== true && !(fonte && olhar.periodo)) falta('falta', 'se', 'diga a condição: sem ela, avisaria de tudo');

  // ENTÃO
  const marcas = (/** @type {any} */ t, /** @type {string} */ caminho) => { if (conhecidos) for (const m of marcasDoTexto(t)) if (!campos.some((c) => c.id === m)) falta('campo_desconhecido', caminho, `o texto cita um campo que não existe: {${m}}`); };
  if (!Array.isArray(doc.entao) || doc.entao.length > lim.acoes) { barra('formato', 'entao', `de 1 a ${lim.acoes} ações`); return fim(); }
  if (!doc.entao.length) falta('falta', 'entao', 'diga o que ela faz: avisar ou deixar um lançamento pronto');
  const ids = new Set();
  doc.entao.forEach((/** @type {any} */ a, /** @type {number} */ i) => {
    const onde = `entao[${i}]`;
    if (!ehObjeto(a) || !ID.test(a.id ?? '')) { barra('formato', onde, 'ação sem id'); return; }
    if (ids.has(a.id)) barra('repetido', `${onde}.id`, `ação repetida: ${a.id}`);
    ids.add(a.id);
    if (a.tipo === 'avisar') {
      so(a, ['id', 'tipo', 'titulo', 'texto', 'categoria', 'prioridade', 'juntar', 'para', 'relatorio'], onde);
      if (a.relatorio !== undefined && (typeof a.relatorio !== 'string' || !DO_RELATORIO.test(a.relatorio))) barra('formato', `${onde}.relatorio`, 'o relatório que o aviso abre é o código dele');
      texto(a.titulo, lim.titulo, `${onde}.titulo`, 'o título do aviso');
      if (olhar || a.texto) texto(a.texto, lim.texto, `${onde}.texto`, 'o texto do aviso');
      if (!CATEGORIAS.includes(a.categoria)) barra('formato', `${onde}.categoria`, `categoria: ${CATEGORIAS.join(', ')}`);
      if (!PRIORIDADES.includes(a.prioridade)) barra('formato', `${onde}.prioridade`, `prioridade: ${PRIORIDADES.join(', ')}`);
      if (typeof a.juntar !== 'boolean') barra('formato', `${onde}.juntar`, 'juntar é verdadeiro ou falso');
      else if (a.juntar && marcasDoTexto(a.titulo).length) falta('titulo', `${onde}.titulo`, 'aviso que junta vários registros não cita campo no título');
      marcas(a.titulo, `${onde}.titulo`);
      marcas(a.texto, `${onde}.texto`);
      const p = a.para;
      if (!ehObjeto(p) || !DESTINOS.includes(p.quem)) barra('formato', `${onde}.para`, `para quem: ${DESTINOS.join(', ')}`);
      else if (p.quem === 'pessoas') {
        if (!Array.isArray(p.pessoas) || p.pessoas.length > lim.pessoas || p.pessoas.some((/** @type {any} */ x) => typeof x !== 'string')) barra('formato', `${onde}.para.pessoas`, `até ${lim.pessoas} pessoas`);
        else if (!p.pessoas.length) falta('falta', `${onde}.para.pessoas`, 'escolha quem recebe');
        else if (existe.pessoas) for (const x of p.pessoas) if (!existe.pessoas.includes(x)) falta('pessoa', `${onde}.para.pessoas`, 'uma das pessoas não existe mais');
      }
    } else if (a.tipo === 'propor') {
      so(a, ['id', 'tipo', 'titulo', 'operacao', 'corpo'], onde);
      texto(a.titulo, lim.titulo, `${onde}.titulo`, 'o título da proposta');
      marcas(a.titulo, `${onde}.titulo`);
      const op = doMapa(existe.operacoes, a.operacao);
      if (!op) falta('operacao_desconhecida', `${onde}.operacao`, `esta operação não existe ou você não pode fazer: ${a.operacao}`);
      if (!olhar && quando?.tipo !== 'horario') falta('falta', 'olhar', 'uma proposta precisa de dados para preencher');
      if (!ehObjeto(a.corpo)) { barra('formato', `${onde}.corpo`, 'faltam os campos da proposta'); return; }
      let partes = 0;
      const andar = (/** @type {any} */ v, /** @type {string} */ caminho, /** @type {number} */ nivel) => {
        partes += 1;
        if (partes > lim.partes || nivel > lim.niveis) { if (partes === lim.partes + 1 || nivel > lim.niveis) barra('limite', caminho, 'proposta grande demais'); return; }
        if (Array.isArray(v)) { v.forEach((x, n) => andar(x, `${caminho}[${n}]`, nivel + 1)); return; }
        if (!ehObjeto(v)) { if (v !== null && !['string', 'number', 'boolean'].includes(typeof v)) barra('formato', caminho, 'valor inválido'); return; }
        const chaves = Object.keys(v);
        if (chaves.length === 1 && chaves[0] === 'campo') { if (conhecidos && !campos.some((c) => c.id === v.campo)) falta('campo_desconhecido', caminho, `campo desconhecido: ${v.campo}`); return; }
        if (chaves.length === 1 && chaves[0] === 'texto') { marcas(v.texto, caminho); return; }
        if (v.hoje === true) { so(v, ['hoje', 'dias'], caminho); if (v.dias !== undefined && (!Number.isInteger(v.dias) || Math.abs(v.dias) > 3660)) barra('formato', caminho, 'dias deve ser inteiro até 3660'); return; }
        for (const k of chaves) { if (DO_SERVIDOR.has(k)) barra('formato', `${caminho}.${k}`, `"${k}" é preenchido pelo sistema`); andar(v[k], `${caminho}.${k}`, nivel + 1); }
      };
      for (const [k, v] of Object.entries(a.corpo)) { if (DO_SERVIDOR.has(k)) barra('formato', `${onde}.corpo.${k}`, `"${k}" é preenchido pelo sistema`); andar(v, `${onde}.corpo.${k}`, 1); }
      if (op?.impede) falta('operacao_impedida', `${onde}.operacao`, `"${op.impede}" é obrigatório e só se preenche na tela: a automação não consegue lançar ali`);
      if (op?.campos) {
        for (const k of Object.keys(a.corpo)) if (!DO_SERVIDOR.has(k) && !Object.hasOwn(op.campos, k)) falta('campo_da_operacao', `${onde}.corpo.${k}`, `"${op.nome}" não tem o campo ${k}`);
        for (const [k, c] of Object.entries(op.campos)) if (c.obrigatorio && !DO_SERVIDOR.has(k) && !Object.hasOwn(a.corpo, k)) falta('campo_da_operacao', `${onde}.corpo.${k}`, c.nome ? `preencha "${c.nome}"` : `"${op.nome}" pede o campo ${k}`);
        for (const [k, c] of Object.entries(op.campos)) if (c.especie && conhecidos && Object.hasOwn(a.corpo, k)) { const m = erroDoValor(/** @type {any} */ (c), a.corpo[k], campos, olhar?.fonte ?? null); if (m) falta('campo_da_operacao', `${onde}.corpo.${k}`, m); }
      }
    } else barra('formato', `${onde}.tipo`, 'a ação é avisar ou propor');
  });
  if (!REPETICOES.includes(doc.repetir)) barra('formato', 'repetir', `repetir: ${REPETICOES.join(' ou ')}`);
  return fim();
};
