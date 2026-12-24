/**
 * Automação — a conta: das linhas lidas às situações encontradas, aos textos dos avisos e às propostas. Pura, para a
 * simulação, o servidor e os testes darem a mesma resposta.
 */
import { ErroPlataforma, compilarCondicao, compilarFormula, somarDias } from '../index.js';
import { camposDaRegra, camposDoMotor, doMapa, formulaDaConta, marcasDoTexto } from './definicao.js';

/** @typedef {{ chave: string, valores: Record<string, any>, registro_id: string|null, abre?: { tipo: string, id: string, numero?: string|null, titulo?: string|null }|null }} Situacao `abre`: o que a tela abre por ela */
/** @typedef {import('./definicao.js').CampoVisto} CampoVisto @typedef {import('./definicao.js').OQueExiste} OQueExiste */
/** @typedef {(campo: CampoVisto, valor: any, linha: Record<string, any>) => string} Formatar  escreve um valor para a pessoa ler */

/** Linhas de um aviso juntado; o resto vira "e mais N". */
export const LINHAS_POR_AVISO = 10;
/** Letras de um aviso: o texto para numa linha inteira, nunca no meio dela. */
export const LETRAS_POR_AVISO = 1900;
/** Avisos ou propostas separados numa rodada; o que passar vira um aviso só. */
export const SEPARADOS_POR_RODADA = 20;

/** Quem mistura unidades não tem resposta: calar aqui seria deixar de avisar sem ninguém saber. */
const MISTURADAS = new Set(['UNIDADES_MISTURADAS', 'MOEDAS_MISTURADAS']);

/**
 * As situações em que a condição vale.
 * @param {any} doc  definição conferida @param {Array<Record<string, any>>} linhas  `_id` = a linha; `_registro` = o registro dela, quando ele tem várias @param {{ existe: OQueExiste, hoje: string, codigos?: Record<string, string> }} o  `codigos`: do campo com o nome de alguém, o que tem o código dele
 * @returns {Situacao[]}
 */
export const encontrar = (doc, linhas, { existe, hoje, codigos = {} }) => {
  const campos = camposDaRegra(doc, existe);
  const serve = doc.se ? compilarCondicao(doc.se, { campos: camposDoMotor(campos) }, { hoje }) : () => true;
  const { olhar } = doc;
  if (olhar?.agrupar) {
    const fonte = /** @type {import('./definicao.js').FonteVista} */ (doMapa(existe.fontes, olhar.fonte));
    const contexto = { campos: { linhas: { tipo: 'tabela', campos: camposDoMotor(fonte.campos) } } };
    const contas = olhar.agrupar.contas.map((/** @type {any} */ c) => ({ id: c.id, calcular: compilarFormula(formulaDaConta(c), contexto, { casas: campos.find((x) => x.id === c.id)?.casas ?? 0 }) }));
    /** "Sal" e "SAL" são o mesmo grupo, como nos relatórios. A chave é a escrita que vem primeiro no alfabeto: não muda com a ordem das linhas. @type {Map<string, { chave: string, de: any[] }>} */
    const grupos = new Map();
    if (!olhar.agrupar.campos.length) grupos.set('[]', { chave: '[]', de: [] });
    for (const l of linhas) {
      const chave = JSON.stringify(olhar.agrupar.campos.map((/** @type {string} */ c) => l[c] ?? null));
      const g = grupos.get(chave.toLocaleLowerCase('pt-BR'));
      if (!g) grupos.set(chave.toLocaleLowerCase('pt-BR'), { chave, de: [l] });
      else { g.de.push(l); if (chave < g.chave) g.chave = chave; }
    }
    return [...grupos.values()].flatMap(({ chave, de: doGrupo }) => {
      const valores = Object.fromEntries(olhar.agrupar.campos.map((/** @type {string} */ c) => [c, doGrupo[0]?.[c] ?? null]));
      for (const c of contas) {
        const r = c.calcular({ linhas: doGrupo });
        if (MISTURADAS.has(r.motivo)) throw new ErroPlataforma(r.motivo, 'um grupo junta unidades ou moedas diferentes: agrupe também pela unidade');
        valores[c.id] = r.valor;
      }
      if (!serve(valores)) return [];
      const nomes = JSON.parse(chave);
      // Dois com o mesmo nome são um grupo só: vale o código do primeiro.
      const quem = olhar.agrupar.campos.map((/** @type {string} */ c, /** @type {number} */ i) => (codigos[c] && doGrupo.map((l) => l[codigos[c]]).filter(Boolean).sort()[0]) || nomes[i]);
      return [{ chave: JSON.stringify(quem), valores, registro_id: null }];
    });
  }
  const daChave = olhar?.fonte ? doMapa(existe.fontes, olhar.fonte)?.chave : null;
  return linhas.filter((l) => serve(l)).map((l) => ({
    chave: l._id ?? JSON.stringify((daChave ?? []).map((c) => l[c] ?? null)), registro_id: l._registro ?? l._id ?? null, ...(l._abre === undefined ? {} : { abre: l._abre }),
    valores: Object.fromEntries(campos.map((c) => [c.id, l[c.id] ?? null])),
  }));
};

/** Valor vazio num texto. */
const SEM_VALOR = '(vazio)';
/** Troca `{campo}` pelo valor escrito para a pessoa. @param {string} texto @param {Record<string, any>} valores @param {readonly CampoVisto[]} campos @param {Formatar} formatar */
export const escrever = (texto, valores, campos, formatar) => String(texto ?? '').replace(/\{([a-z][a-z0-9_]*)\}/g, (tudo, id) => {
  const c = campos.find((x) => x.id === id);
  if (!c) return tudo;
  return valores[id] === null || valores[id] === undefined || valores[id] === '' ? SEM_VALOR : formatar(c, valores[id], valores);
});

const guardar = (/** @type {readonly CampoVisto[]} */ campos, /** @type {string[]} */ citados) => {
  const ids = new Set(citados.flatMap((id) => { const c = campos.find((x) => x.id === id); return c ? [id, ...(c.unidade_de ? [c.unidade_de] : [])] : []; }));
  return campos.filter((c) => ids.has(c.id));
};

/**
 * Os avisos de uma ação, para as situações novas. `dados` leva os valores crus dos campos citados, para o aparelho
 * escrever no formato de quem lê; `texto` é o mesmo aviso já escrito.
 * @param {any} acao @param {Situacao[]} situacoes @param {{ campos: readonly CampoVisto[], formatar: Formatar }} o
 */
export const montarAvisos = (acao, situacoes, { campos, formatar }) => {
  if (!situacoes.length) return [];
  const usados = guardar(campos, [...marcasDoTexto(acao.titulo), ...marcasDoTexto(acao.texto)]);
  const descricao = Object.fromEntries(usados.map((c) => [c.id, camposDoMotor([c])[c.id]]));
  const crus = (/** @type {Situacao} */ s) => Object.fromEntries(usados.map((c) => [c.id, s.valores[c.id] ?? null]));
  const um = (/** @type {Situacao[]} */ lista, /** @type {boolean} */ junto) => {
    /** @type {Situacao[]} */
    const vistas = [];
    /** @type {Set<string>} */
    const linhas = new Set();
    let letras = 0;
    for (const s of lista.slice(0, LINHAS_POR_AVISO)) {
      const inteira = escrever(acao.texto, s.valores, campos, formatar);
      const linha = inteira.length > LETRAS_POR_AVISO ? `${inteira.slice(0, LETRAS_POR_AVISO - 1)}…` : inteira;
      const nova = linha && !linhas.has(linha) ? linha.length + 1 : 0;
      if (vistas.length && letras + nova > LETRAS_POR_AVISO) break;
      vistas.push(s);
      letras += nova;
      if (linha) linhas.add(linha);
    }
    const sobra = lista.length - vistas.length;
    // As linhas de um lançamento só falam dele: o aviso o abre, e sai com ele (D-PROD-866).
    const deUm = lista.every((s) => s.registro_id !== null && s.registro_id === lista[0].registro_id);
    return {
      titulo: junto ? acao.titulo.replace(/\{[a-z0-9_]+\}/g, '…') : escrever(acao.titulo, lista[0].valores, campos, formatar),
      texto: [...linhas, ...(sobra > 0 ? [`e mais ${sobra}`] : [])].join('\n'),
      categoria: acao.categoria, prioridade: acao.prioridade, situacoes: lista.map((s) => s.chave), 
      // `abre` nulo: o registro existe, mas a tela dele não o mostra (inativo).
      registro_id: deUm && lista[0].abre !== null ? lista[0].registro_id : null, abre: (deUm && lista[0].abre) || null,
      dados: { titulo: acao.titulo, texto: acao.texto ?? '', campos: descricao, linhas: vistas.map(crus), total: lista.length },
    };
  };
  if (acao.juntar) return [um(situacoes, true)];
  const separados = situacoes.slice(0, SEPARADOS_POR_RODADA).map((s) => um([s], false));
  const resto = situacoes.slice(SEPARADOS_POR_RODADA);
  return resto.length ? [...separados, um(resto, true)] : separados;
};

/** Os campos da proposta com os valores da situação. @param {any} v @param {Situacao} s @param {{ campos: readonly CampoVisto[], formatar: Formatar, hoje: string }} o @returns {any} */
export const preencher = (v, s, o) => {
  if (Array.isArray(v)) return v.map((x) => preencher(x, s, o));
  if (!v || typeof v !== 'object') return v;
  if (typeof v.campo === 'string' && Object.keys(v).length === 1) return s.valores[v.campo] ?? null;
  if (typeof v.texto === 'string' && Object.keys(v).length === 1) return escrever(v.texto, s.valores, o.campos, o.formatar);
  if (v.hoje === true) return somarDias(o.hoje, v.dias ?? 0);
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, preencher(x, s, o)]));
};

/** O corpo inteiro, campo a campo: um campo que se chame "texto" ou "campo" não é uma marca. @param {any} corpo @param {Situacao} s @param {{ campos: readonly CampoVisto[], formatar: Formatar, hoje: string }} o */
export const preencherCorpo = (corpo, s, o) => Object.fromEntries(Object.entries(corpo).map(([k, v]) => [k, preencher(v, s, o)]));

/** O que cada ação já fez por uma situação que ainda vale. @typedef {Record<string, Record<string, string>>} Andamento  `{ situação: { ação: dia } }` */
/**
 * O que falta uma ação fazer. Aviso com `todo_dia` lembra uma vez por dia; proposta sai uma vez só enquanto a situação durar.
 * @template {{ marca: string }} S @param {any} acao @param {'quando_comecar'|'todo_dia'} repetir @param {S[]} achadas @param {Andamento} antes @param {string} dia @returns {S[]}
 */
export const oQueFalta = (acao, repetir, achadas, antes, dia) => achadas.filter((s) => {
  const feita = antes[s.marca]?.[acao.id];
  return !feita || (repetir === 'todo_dia' && acao.tipo === 'avisar' && feita !== dia);
});
