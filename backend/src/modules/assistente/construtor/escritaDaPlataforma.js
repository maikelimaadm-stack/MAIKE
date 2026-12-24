/**
 * MAK IA — como a IA escreve um relatório ou uma automação (D-PROD-780 e D-PROD-832): o que se acerta sem adivinhar. O
 * que não se acerta fica como veio, e volta para ela com o motivo (`oQueCadaUmaLeva.js`).
 */
import { ehObjeto, novoIdDe, semAcento } from '../../../../../compartilhado/makStudio/index.js';
import { metaEscrita } from '../../../../../compartilhado/plataforma/relatorios/index.js';
import { acertarCondicao, numerosComoTexto, peloMapa } from './escritaDoStudio.js';
import { limiteDito } from './valorDito.js';

/** A caixa que cada alteração leva; a IA às vezes escreve o conteúdo solto ao lado do `op`. @param {any} a @param {Readonly<Record<string, string>>} caixas @param {readonly string[]} fora */
const naCaixa = (a, caixas, fora = []) => {
  const caixa = Object.hasOwn(caixas, String(a.op)) ? caixas[a.op] : null;
  if (!caixa || a[caixa] !== undefined) return a;
  const dentro = Object.entries(a).filter(([k]) => k !== 'op' && !fora.includes(k));
  return dentro.length ? { op: a.op, ...Object.fromEntries(Object.entries(a).filter(([k]) => fora.includes(k))), [caixa]: Object.fromEntries(dentro) } : a;
};
const comNome = (/** @type {any} */ a) => (a.op === 'definir_nome' ? { op: 'definir_dados', dados: { nome: a.nome } } : a);
const emLista = (/** @type {any} */ v) => (v === undefined || v === null || Array.isArray(v) ? v : [v]);

// ─── o filtro, igual nos dois ────────────────────────────────────────────────

/** A condição pode vir solta (com `operador`, porque `op` já é o da alteração) ou como lista, que é "todas". @param {any} a */
const comCondicao = (a) => {
  if (a.op !== 'definir_condicao') return a;
  const { op, condicao, campo, operador, valor, e, ou, ...resto } = a;
  const solta = condicao !== undefined ? condicao : e !== undefined ? { e } : ou !== undefined ? { ou } : campo !== undefined && operador !== undefined ? { campo, operador, ...(valor === undefined ? {} : { valor }) } : undefined;
  // Escrita de um jeito que não se entende: fica como veio, e quem confere as chaves devolve.
  if (solta === undefined) return a;
  return { op, condicao: acertarCondicao(Array.isArray(solta) && !solta.length ? null : solta), ...resto, ...(condicao === undefined ? {} : Object.fromEntries(Object.entries({ campo, operador, valor, e, ou }).filter(([, v]) => v !== undefined))) };
};
const PERIODO = Object.freeze({ mes_passado: 'mes_anterior', este_mes: 'mes_atual', mes: 'mes_atual', ano_passado: 'ano_anterior', este_ano: 'ano_atual', ano: 'ano_atual' });
/** "31/01/2026" como a definição guarda. @param {any} v */
export const diaDito = (v) => { const m = typeof v === 'string' ? /^\s*(\d{1,2})\/(\d{1,2})\/(\d{4})\s*$/.exec(v) : null; return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : v; };
/** "mês passado" e "últimos 7 dias", como se fala. @param {any} p */
export const comoPeriodo = (p) => {
  const dito = typeof p === 'string' ? { tipo: p } : p;
  if (!ehObjeto(dito)) return dito;
  // "de 01/01/2026 a 30/06/2026", com ou sem dizer que é um intervalo.
  const o = { ...(dito.tipo === undefined && dito.de !== undefined && dito.ate !== undefined ? { tipo: 'intervalo' } : {}), ...dito, ...Object.fromEntries(['de', 'ate'].filter((k) => dito[k] !== undefined).map((k) => [k, diaDito(dito[k])])) };
  if (typeof o.tipo !== 'string') return o;
  const tipo = semAcento(o.tipo).replace(/\s+/g, '_');
  const dias = /^(ultimos|proximos)_(\d{1,4})_dias$/.exec(tipo);
  return dias ? { ...o, tipo: `${dias[1]}_dias`, dias: Number(dias[2]) } : { ...o, tipo: peloMapa(PERIODO, tipo) };
};
const acertarPeriodo = (/** @type {any} */ a) => (a.periodo === undefined ? a : { ...a, periodo: comoPeriodo(a.periodo) });

// ─── o relatório ─────────────────────────────────────────────────────────────

/** "Total desc", "Total do maior para o menor": a coluna e o sentido. @param {string} dito */
const comSentido = (dito) => { const m = /^(.+?)[\s,]+(asc|desc|crescente|decrescente|do menor para o maior|do maior para o menor)$/i.exec(dito.trim()); return m ? { coluna: m[1], sentido: m[2] } : { coluna: dito }; };
const SENTIDO = Object.freeze({ asc: 'cresce', crescente: 'cresce', desc: 'decresce', decrescente: 'decresce', 'do menor para o maior': 'cresce', 'do maior para o menor': 'decresce' });
const DESENHO = Object.freeze({ coluna: 'colunas', barra: 'barras', linhas: 'linha', pizzas: 'pizza' });
const CONTA = Object.freeze({
  somar: 'soma', soma: 'soma', total: 'soma', somatorio: 'soma', sum: 'soma', media: 'media', avg: 'media', 'media ponderada': 'media_ponderada', contar: 'contagem', contagem: 'contagem', quantidade: 'contagem', quantos: 'contagem', quantas: 'contagem', count: 'contagem',
  'contagem distinta': 'contagem_distinta', minimo: 'minimo', menor: 'minimo', min: 'minimo', maximo: 'maximo', maior: 'maximo', max: 'maximo',
});
const COMPARACAO = Object.freeze({ 'periodo anterior': 'periodo_anterior', anterior: 'periodo_anterior', 'mesmo periodo do ano passado': 'mesmo_periodo_ano_anterior', 'mesmo periodo do ano anterior': 'mesmo_periodo_ano_anterior', 'mesmo mes do ano passado': 'mesmo_periodo_ano_anterior' });
/** O mês passado só é "o período anterior" de um mês; o ano passado, de um ano. */
const ANTERIOR_DE = Object.freeze(/** @type {Record<string, string>} */ ({ 'mes passado': 'mes', 'mes anterior': 'mes', 'ano passado': 'ano', 'ano anterior': 'ano' }));
/** @param {any} v @param {any} periodo */
const comparacaoDita = (v, periodo) => {
  const de = typeof v === 'string' ? ANTERIOR_DE[semAcento(v)] : undefined;
  return de && String(periodo?.tipo).startsWith(`${de}_`) ? 'periodo_anterior' : peloMapa(COMPARACAO, v);
};
/** "Vencimento por mês" é o campo junto por mês. @param {any} g */
const acertarGrupo = (g) => {
  const m = typeof g === 'string' ? /^(.+?) por (dia|m[eê]s|ano)$/i.exec(g.trim()) : null;
  const o = m ? { campo: m[1], por: m[2] } : typeof g === 'string' ? { campo: g } : g;
  return ehObjeto(o) && typeof o.por === 'string' ? { ...o, por: semAcento(o.por) } : o;
};
/** Coluna escrita só com o campo, ou sem id. @param {any} c @param {string[]} usados */
const acertarColuna = (c, usados) => {
  const o = typeof c === 'string' ? { campo: c } : c;
  if (!ehObjeto(o)) return o;
  const id = o.id ?? novoIdDe(String(o.nome ?? o.campo ?? o.conta ?? 'coluna'), usados, 'c');
  usados.push(id);
  return { ...o, id, ...(o.conta === undefined ? {} : { conta: peloMapa(CONTA, o.conta) }), ...(typeof o.total === 'string' ? { total: peloMapa(CONTA, o.total) } : {}), ...(o.formula === undefined ? {} : { formula: numerosComoTexto(o.formula) }) };
};
const META = Object.freeze({
  'no maximo': 'ate', maximo: 'ate', maxima: 'ate', limite: 'ate', teto: 'ate', menor: 'ate', menor_igual: 'ate', '<=': 'ate', '<': 'ate', 'nao passar': 'ate', 'nao passar de': 'ate',
  'a partir': 'a_partir', 'a partir de': 'a_partir', 'no minimo': 'a_partir', minimo: 'a_partir', minima: 'a_partir', 'pelo menos': 'a_partir', maior: 'a_partir', maior_igual: 'a_partir', '>=': 'a_partir', '>': 'a_partir', chegar: 'a_partir', 'chegar em': 'a_partir',
});
/** A meta como se fala: "R$ 5.000,00", "no máximo". Sem dizer se é teto ou alvo, volta. @param {any} dita */
const acertarMeta = (dita) => {
  const m = ehObjeto(dita) ? dita : { valor: dita };
  return { ...m, ...(m.valor === undefined ? {} : { valor: limiteDito(m.valor) }), ...(typeof m.quando === 'string' ? { quando: peloMapa(META, semAcento(m.quando)) } : {}) };
};
/** O indicador dito só pela coluna, e a meta dele. @param {any} v */
const acertarIndicador = (v) => {
  const o = typeof v === 'string' ? { coluna: v } : v;
  if (!ehObjeto(o)) return o;
  const dita = /** @type {any} */ (metaEscrita(o));
  const resto = Object.fromEntries(Object.entries(o).filter(([k]) => k !== 'meta'));
  if (dita === null) return resto;
  return { ...resto, meta: acertarMeta(dita) };
};
const DESTACA = Object.freeze({ ...Object.fromEntries(Object.entries(META).filter(([, v]) => v === 'a_partir')), acima: 'a_partir', 'acima de': 'a_partir', 'maior que': 'a_partir', 'mais de': 'a_partir', 'abaixo de': 'abaixo', menor: 'abaixo', 'menor que': 'abaixo', 'menos de': 'abaixo', '<': 'abaixo' });
/** O destaque como se fala: "acima de R$ 5.000,00", "Vermelho". @param {any} d */
const acertarDestaque = (d) => (ehObjeto(d) ? { ...d, ...(d.valor === undefined ? {} : { valor: limiteDito(d.valor) }), ...(typeof d.quando === 'string' ? { quando: peloMapa(DESTACA, semAcento(d.quando)) } : {}), ...(typeof d.cor === 'string' ? { cor: semAcento(d.cor) } : {}) } : d);
/** @param {any[]} alteracoes */
export const normalizarRelatorio = (alteracoes) => {
  /** @type {any[]} */ const colunas = [];
  /** A coluna dita pelo campo ou pelo nome dela, quando só uma serve. @param {any} v */
  const daColuna = (v) => {
    if (typeof v !== 'string' || colunas.some((c) => c?.id === v)) return v;
    const servem = colunas.filter((c) => c?.campo === v || (typeof c?.nome === 'string' && semAcento(c.nome) === semAcento(v)));
    return servem.length === 1 ? servem[0].id : v;
  };
  // O período dito junto com a lista de dados, como na automação, é outra alteração; se ela também veio, vale a dela.
  const comPeriodo = alteracoes.some((x) => x?.op === 'definir_periodo');
  const abertas = alteracoes.flatMap((x) => { if (!ehObjeto(x) || x.op !== 'escolher_dados' || x.periodo === undefined) return [x]; const { periodo, ...resto } = x; return [resto, ...(comPeriodo ? [] : [{ op: 'definir_periodo', periodo }])]; });
  return abertas.map((/** @type {any} */ bruta) => {
    if (!ehObjeto(bruta)) return bruta;
    let a = comCondicao(naCaixa(comNome({ ...bruta }), { definir_dados: 'dados', coluna: 'coluna', definir_periodo: 'periodo', definir_grafico: 'grafico', definir_indicador: 'indicador' }, ['antes_de', 'comparar']));
    if (a.op === 'definir_periodo') { a = acertarPeriodo(a); if (a.comparar !== undefined) a.comparar = comparacaoDita(a.comparar, a.periodo); }
    if (a.op === 'mostrar' && typeof a.limite === 'string' && /^\s*\d+\s*$/.test(a.limite)) a.limite = Number(a.limite);
    if (a.op === 'agrupar' && a.grupos !== undefined) a.grupos = emLista(a.grupos)?.map(acertarGrupo);
    if (a.op === 'definir_colunas' && Array.isArray(a.colunas)) {
      const usados = a.colunas.map((/** @type {any} */ c) => c?.id).filter(Boolean);
      a.colunas = a.colunas.map((/** @type {any} */ c) => acertarColuna(c, usados));
      colunas.splice(0, colunas.length, ...a.colunas);
    }
    if (a.op === 'coluna') { a.coluna = acertarColuna(a.coluna, []); colunas.push(a.coluna); }
    if (a.op === 'ordenar') {
      const { por, coluna, sentido, ...resto } = a;
      a = { ...resto, por: emLista(por === undefined && coluna !== undefined ? { coluna, sentido } : por)?.map((/** @type {any} */ x) => { const o = typeof x === 'string' ? comSentido(x) : x; return ehObjeto(o) ? { ...o, coluna: daColuna(o.coluna), sentido: peloMapa(SENTIDO, o.sentido ?? sentido) ?? 'cresce' } : o; }) };
      if (a.por === undefined) delete a.por;
    }
    if (a.op === 'escolher_indicadores' && ehObjeto(a.metas)) a.metas = Object.fromEntries(Object.entries(a.metas).map(([id, m]) => [id, m === null ? null : acertarMeta(m)]));
    if (a.op === 'definir_indicador' && a.indicador !== undefined) a.indicador = acertarIndicador(a.indicador);
    if (a.op === 'definir_grafico' && typeof a.grafico === 'string') a.grafico = { tipo: a.grafico, ...(colunas.length === 1 ? { colunas: [colunas[0].id] } : {}) };
    if (a.op === 'destacar' && a.destaques !== undefined && a.destaques !== null) a.destaques = emLista(a.destaques)?.map((/** @type {any} */ d) => { const o = acertarDestaque(d); return ehObjeto(o) ? { ...o, coluna: daColuna(o.coluna) } : o; });
    if (a.op === 'definir_grafico' && ehObjeto(a.grafico)) a.grafico = { ...a.grafico, tipo: peloMapa(DESENHO, a.grafico.tipo), ...(a.grafico.colunas === undefined ? {} : { colunas: emLista(a.grafico.colunas)?.map(daColuna) }) };
    return a;
  });
};

// ─── o painel ────────────────────────────────────────────────────────────────

const MOSTRA = Object.freeze({ grafico: 'grafico', desenho: 'grafico', tabela: 'tabela', lista: 'tabela', numeros: 'tabela' });
const LARGURA = Object.freeze({ meia: 'meia', metade: 'meia', 'meia largura': 'meia', inteira: 'inteira', inteiro: 'inteira', toda: 'inteira', cheia: 'inteira', 'largura toda': 'inteira' });
/** A parte nova sem o tipo diz qual é pelo que cita; ao mudar, ela já tem o dela. @param {any} parte @param {boolean} nova */
const acertarParte = (parte, nova) => {
  if (!ehObjeto(parte)) return parte;
  const tipo = parte.tipo ?? (!nova ? undefined : parte.relatorio !== undefined ? 'relatorio' : parte.indicador !== undefined ? 'indicador' : parte.texto !== undefined ? 'titulo' : undefined);
  return { ...parte, ...(tipo === undefined ? {} : { tipo: typeof tipo === 'string' ? semAcento(tipo) : tipo }), ...(typeof parte.mostra === 'string' ? { mostra: peloMapa(MOSTRA, semAcento(parte.mostra)) } : {}), ...(typeof parte.largura === 'string' ? { largura: peloMapa(LARGURA, semAcento(parte.largura)) } : {}) };
};
/** @param {any[]} alteracoes */
export const normalizarPainel = (alteracoes) => alteracoes.map((/** @type {any} */ bruta) => {
  if (!ehObjeto(bruta)) return bruta;
  const a = acertarPeriodo(naCaixa(comNome({ ...bruta }), { definir_dados: 'dados', definir_periodo: 'periodo', incluir_parte: 'parte', mudar_parte: 'parte' }, ['id']));
  return a.parte === undefined ? a : { ...a, parte: acertarParte(a.parte, a.op === 'incluir_parte') };
});

// ─── a automação ─────────────────────────────────────────────────────────────

const DIAS = Object.freeze({ segunda: 1, terca: 2, quarta: 3, quinta: 4, sexta: 5, sabado: 6, domingo: 7 });
const CONJUNTOS = Object.freeze({ 'dias uteis': [1, 2, 3, 4, 5], 'dia util': [1, 2, 3, 4, 5], 'fim de semana': [6, 7], 'fins de semana': [6, 7], 'todos os dias': [1, 2, 3, 4, 5, 6, 7], 'todo dia': [1, 2, 3, 4, 5, 6, 7] });
const HORA = Object.freeze({ 'meio-dia': 12, 'meio dia': 12, 'meia-noite': 0, 'meia noite': 0 });
/** "07:00", "7h" e "7" são 7; hora quebrada fica como veio, e volta com o motivo. @param {any} v */
const horaCheia = (v) => {
  const falada = peloMapa(HORA, v);
  if (typeof falada === 'number') return falada;
  const parte = typeof v === 'string' ? /^\s*(?:às |as )?(\d{1,2})\s*(?:h|horas?|:00|h00)?\s+da\s+(manhã|manha|tarde|noite|madrugada)\s*$/i.exec(v) : null;
  // "7 da noite" é 19; "19 da noite" também. "12 da tarde" é meio-dia, "12 da noite" é meia-noite.
  if (parte) { const h = Number(parte[1]); const tarde = /tarde|noite/i.test(parte[2]); return h === 12 ? (/tarde/i.test(parte[2]) ? 12 : 0) : tarde && h < 12 ? h + 12 : h; }
  const m = typeof v === 'string' ? /^\s*(\d{1,2})\s*(?:h(?:oras?)?|:00|h00)?\s*$/i.exec(v) : null;
  return m ? Number(m[1]) : v;
};
const diaDaSemana = (/** @type {any} */ v) => (typeof v === 'string' ? peloMapa(DIAS, v.trim().replace(/s$/i, '').replace(/[- ]feira$/i, '').replace(/s$/i, '')) : v);
/** "segunda a sexta", "sábado e domingo", "dias úteis". O que não se entende fica como veio. @param {any} v @returns {any} */
const diasDitos = (v) => {
  if (Array.isArray(v)) { const todos = v.flatMap((x) => { const d = diasDitos(x); return Array.isArray(d) ? d : [d]; }); return todos; }
  if (typeof v !== 'string') return emLista(v);
  const conjunto = peloMapa(CONJUNTOS, v);
  if (Array.isArray(conjunto)) return [...conjunto];
  const faixa = /^(?:de )?(\S+) (?:a|ate) (\S+)$/.exec(semAcento(v));
  const [de, ate] = faixa ? [diaDaSemana(faixa[1]), diaDaSemana(faixa[2])] : [];
  if (typeof de === 'number' && typeof ate === 'number') return Array.from({ length: ((ate - de + 7) % 7) + 1 }, (_, i) => ((de - 1 + i) % 7) + 1);
  return v.split(/\s*,\s*|\s+e\s+/).filter(Boolean).map(diaDaSemana);
};
/** "dia 5", "5 e 20". @param {any} v */
const diasDoMes = (v) => emLista(v)?.flatMap((/** @type {any} */ x) => (typeof x === 'string' && /^\s*(dias?\s+)?\d{1,2}(\s*(,|e)\s*\d{1,2})*\s*$/i.test(x) ? (x.match(/\d{1,2}/g) ?? []).map(Number) : [x]));
const PARA = Object.freeze({ todos: 'quem_ve', 'todo mundo': 'quem_ve', 'quem ve': 'quem_ve', 'quem ve os dados': 'quem_ve', mim: 'eu', 'so eu': 'eu', 'para mim': 'eu' });
/** @param {any[]} alteracoes */
export const normalizarAutomacao = (alteracoes) => alteracoes.map((bruta) => {
  if (!ehObjeto(bruta)) return bruta;
  let a = acertarPeriodo(comCondicao(naCaixa(comNome({ ...bruta }), { definir_dados: 'dados', avisar: 'aviso', propor: 'proposta' })));
  if (a.op === 'quando_acontecer') { const { fato, ...resto } = a; a = { ...resto, ...((a.fatos ?? fato) === undefined ? {} : { fatos: emLista(a.fatos ?? fato) }) }; }
  // A conta do grupo sem id: ele nasce do nome, ou do que ela soma.
  if (a.op === 'agrupar') {
    if (a.campos !== undefined) a.campos = emLista(a.campos);
    if (a.contas !== undefined) { const usados = [a.contas].flat().map((/** @type {any} */ c) => c?.id).filter(Boolean); a.contas = emLista(a.contas)?.map((/** @type {any} */ c) => (ehObjeto(c) ? { nome: String(c.nome ?? c.campo ?? 'Quantos'), ...acertarColuna(c, usados) } : c)); }
  }
  if (a.op === 'no_horario') {
    // Vários horários na mesma chave: o primeiro é a hora, e o resto, as outras.
    if (Array.isArray(a.hora) && a.hora.length) { const [primeira, ...outras] = a.hora; a = { ...a, hora: primeira, ...(outras.length ? { mais_horas: [...outras, ...(emLista(a.mais_horas) ?? [])] } : {}) }; }
    a.hora = horaCheia(a.hora);
    if (a.mais_horas !== undefined) {
      a.mais_horas = emLista(a.mais_horas)?.map(horaCheia);
      const horas = [a.hora, ...(a.mais_horas ?? [])];
      if (horas.length > 1 && horas.every((/** @type {any} */ h) => Number.isInteger(h))) [a.hora, ...a.mais_horas] = horas.sort((x, y) => x - y);
    }
    if (a.dias !== undefined) a.dias = diasDitos(a.dias);
    // A semana inteira é todo dia, que se escreve sem os dias.
    if (Array.isArray(a.dias) && a.dias.length === 7 && new Set(a.dias).size === 7) delete a.dias;
    if (a.dias_do_mes !== undefined) a.dias_do_mes = diasDoMes(a.dias_do_mes);
  }
  if (a.op === 'avisar' && ehObjeto(a.aviso)) {
    const { para, categoria, prioridade } = a.aviso;
    const quem = typeof para === 'string' ? { quem: para } : para;
    a.aviso = {
      ...a.aviso, ...(quem === undefined ? {} : { para: ehObjeto(quem) ? { ...quem, quem: peloMapa(PARA, quem.quem) } : quem }),
      ...(typeof categoria === 'string' ? { categoria: semAcento(categoria) } : {}), ...(typeof prioridade === 'string' ? { prioridade: semAcento(prioridade) } : {}),
    };
  }
  // Título que cita um campo é de um registro só: um aviso para cada, a não ser que a IA diga o contrário.
  if (a.op === 'avisar' && ehObjeto(a.aviso) && a.aviso.juntar === undefined && /\{[^{}]+\}/.test(String(a.aviso.titulo ?? ''))) a.aviso = { ...a.aviso, juntar: false };
  return a;
});
