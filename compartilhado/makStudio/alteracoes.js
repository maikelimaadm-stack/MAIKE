/**
 * MAK Studio — alterações declarativas.
 *
 * Lista fechada de operações sobre o rascunho. É o ÚNICO caminho de mudança para o construtor da tela e para a IA:
 * quem propõe escreve operações, a pessoa vê o resultado e aceita. Nada daqui publica, liga acesso ou toca em registro.
 */

import { LIMITES, ehObjeto, idValido, novoIdDe } from './constantes.js';

/**
 * @typedef {Record<string, any> & { op: string }} Alteracao
 * @typedef {{ indice: number, codigo: string, mensagem: string, caminho?: string }} ProblemaDaAlteracao
 */

const copia = (/** @type {any} */ v) => JSON.parse(JSON.stringify(v));
const LIMITE_DE_OPERACOES = 200;

class Recusada extends Error {
  /** @param {string} codigo @param {string} mensagem */
  constructor(codigo, mensagem) { super(mensagem); this.codigo = codigo; }
}
/** @param {string} codigo @param {string} mensagem @returns {never} */
export const recusar = (codigo, mensagem) => { throw new Recusada(codigo, mensagem); };

/** @param {any[]} lista @param {unknown} id @param {string} oque */
const achar = (lista, id, oque) => {
  const i = lista.findIndex((x) => x?.id === id);
  return i < 0 ? recusar('nao_encontrado', `${oque} não existe: ${String(id)}`) : i;
};
/** Troca só as chaves enviadas; `null` tira a chave. @param {Record<string, any>} alvo @param {any} dados @param {readonly string[]} fixas */
const mesclar = (alvo, dados, fixas = ['id']) => {
  if (!ehObjeto(dados)) recusar('formato', 'faltam os dados da alteração');
  const novo = { ...alvo };
  for (const [k, v] of Object.entries(dados)) {
    if (fixas.includes(k)) { if (v !== alvo[k]) recusar('fixo', `"${k}" não muda depois de criado`); continue; }
    if (v === null) delete novo[k]; else novo[k] = v;
  }
  return novo;
};
/** @param {any[]} lista @param {any} item @param {unknown} antesDe */
const inserir = (lista, item, antesDe) => {
  const i = antesDe === undefined || antesDe === null ? lista.length : achar(lista, antesDe, 'o campo');
  return [...lista.slice(0, i), item, ...lista.slice(i)];
};

/**
 * Tira o campo de título, telas e regras de tela (as contas e regras que o citam continuam e aparecem na conferência).
 * @param {Record<string, any>} def @param {string} id @param {boolean} [volta] aposentado, pode voltar: o lugar no formulário e na lista fica guardado
 */
const soltarDasTelas = (def, id, volta = false) => {
  if (Array.isArray(def.titulo)) def.titulo = def.titulo.filter((/** @type {any} */ x) => x !== id);
  const lista = def.telas?.listagem;
  if (lista?.agrupar === id) delete lista.agrupar;
  if (lista?.ordem?.campo === id) delete lista.ordem;
  for (const [k, modo] of [['quadro_por', 'quadro'], ['calendario_por', 'calendario']]) if (lista?.[k] === id) { delete lista[k]; if (lista.modo === modo) delete lista.modo; }
  if (volta) return;
  for (const s of def.telas?.formulario?.secoes ?? []) s.grupos = s.grupos.map((/** @type {any[]} */ g) => g.filter((x) => x !== id)).filter((/** @type {any[]} */ g) => g.length);
  if (!lista) return;
  if (Array.isArray(lista.colunas)) lista.colunas = lista.colunas.filter((/** @type {any} */ c) => c.campo !== id);
  for (const k of ['filtros_rapidos', 'totais']) if (Array.isArray(lista[k])) lista[k] = lista[k].filter((/** @type {any} */ x) => x !== id);
};

/**
 * O lugar do campo no formulário: ao lado do vizinho, se ele está na seção pedida; senão, no fim dela. Sem seção nem
 * vizinho, fica fora das seções, e a tela o mostra no fim. @param {Record<string, any>} def @param {string} id @param {Record<string, any>} o  `secao` e `antes_de`
 */
const porNaSecao = (def, id, { secao, antes_de }) => {
  const secoes = def.telas?.formulario?.secoes;
  if (secao !== undefined) achar(Array.isArray(secoes) ? secoes : [], secao, 'a seção');
  const onde = (/** @type {unknown} */ campo) => (secoes ?? []).find((/** @type {any} */ s) => s.grupos.some((/** @type {any[]} */ g) => g.includes(campo)));
  const doVizinho = antes_de ? onde(antes_de) : undefined;
  const vizinho = doVizinho && (secao === undefined || doVizinho.id === secao) ? antes_de : null;
  const s = vizinho ? doVizinho : (secoes ?? []).find((/** @type {any} */ x) => x.id === secao);
  if (!s) return;
  for (const x of secoes) x.grupos = x.grupos.map((/** @type {any[]} */ g) => g.filter((y) => y !== id)).filter((/** @type {any[]} */ g) => g.length);
  const i = vizinho ? s.grupos.findIndex((/** @type {any[]} */ g) => g.includes(vizinho)) : s.grupos.length - 1;
  const grupo = s.grupos[i] ?? [];
  if (!vizinho) { if (grupo.length === 1) grupo.push(id); else s.grupos.push([id]); return; }
  // No meio de um grupo, ele se divide: quem vinha antes continua antes.
  const k = grupo.indexOf(vizinho);
  const daqui = grupo.length - k === 1 ? [[id, vizinho]] : [[id], grupo.slice(k)];
  s.grupos.splice(i, 1, ...(k ? [grupo.slice(0, k)] : []), ...daqui);
};

/** @param {string} chave @param {string} oque @returns {{ por: (d: any, a: any) => void, tirar: (d: any, a: any) => void }} */
export const naLista = (chave, oque) => ({
  por: (d, a) => {
    if (!ehObjeto(a.item) || !idValido(a.item.id)) recusar('id_invalido', `${oque} com id inválido`);
    const lista = Array.isArray(d[chave]) ? d[chave] : [];
    const i = lista.findIndex((/** @type {any} */ x) => x.id === a.item.id);
    d[chave] = i < 0 ? [...lista, a.item] : lista.map((/** @type {any} */ x, /** @type {number} */ n) => (n === i ? a.item : x));
  },
  tirar: (d, a) => { const lista = Array.isArray(d[chave]) ? d[chave] : []; achar(lista, a.id, oque); d[chave] = lista.filter((/** @type {any} */ x) => x.id !== a.id); },
});
const regras = naLista('regras', 'a regra');
const integracoes = naLista('integracoes', 'a integração');
const grupos = naLista('grupos_acesso', 'o grupo');
const itens = naLista('itens', 'o item');
const acoesRapidas = naLista('acoes_rapidas', 'a ação rápida');

/** @typedef {(def: Record<string, any>, a: Alteracao, publicados: ReadonlySet<string>) => void} Operacao */
/** @type {Readonly<Record<string, Operacao>>} */
const DOS_CAMPOS = {
  adicionar_campo: (d, a) => {
    if (!ehObjeto(a.campo)) recusar('formato', 'falta o campo');
    const usados = d.campos.map((/** @type {any} */ c) => c.id);
    const campo = { ...copia(a.campo), id: a.campo.id ?? novoIdDe(String(a.campo.rotulo ?? 'campo'), usados) };
    if (!idValido(campo.id)) recusar('id_invalido', 'campo com id inválido');
    if (usados.includes(campo.id)) recusar('id_repetido', `o campo ${campo.id} já existe`);
    d.campos = inserir(d.campos, campo, a.antes_de);
    porNaSecao(d, campo.id, a);
    a.criado = campo.id;
  },
  alterar_campo: (d, a) => { const i = achar(d.campos, a.campo, 'o campo'); d.campos[i] = mesclar(d.campos[i], a.dados, ['id', 'aposentado', 'substitui']); },
  mover_campo: (d, a) => {
    const i = achar(d.campos, a.campo, 'o campo');
    const [campo] = d.campos.splice(i, 1);
    d.campos = inserir(d.campos, campo, a.antes_de);
    porNaSecao(d, campo.id, a);
  },
  remover_campo: (d, a, publicados) => {
    const i = achar(d.campos, a.campo, 'o campo');
    soltarDasTelas(d, a.campo, publicados.has(a.campo));
    if (publicados.has(a.campo)) d.campos[i] = { ...d.campos[i], aposentado: true };
    else d.campos.splice(i, 1);
  },
  reativar_campo: (d, a) => {
    const i = achar(d.campos, a.campo, 'o campo');
    d.campos[i] = { ...d.campos[i] };
    delete d.campos[i].aposentado;
  },
  /** Mudança de tipo que não serve para o que já foi gravado: aposenta o antigo e cria outro no mesmo lugar. */
  substituir_campo: (d, a) => {
    const i = achar(d.campos, a.campo, 'o campo');
    if (!ehObjeto(a.por)) recusar('formato', 'falta o campo novo');
    const usados = d.campos.map((/** @type {any} */ c) => c.id);
    const novo = { ...copia(a.por), rotulo: a.por.rotulo ?? d.campos[i].rotulo };
    novo.id = a.por.id ?? novoIdDe(String(novo.rotulo), usados);
    if (!idValido(novo.id) || usados.includes(novo.id)) recusar('id_repetido', 'o campo novo precisa de um id próprio');
    novo.substitui = a.campo;
    soltarDasTelas(d, a.campo);
    d.campos.splice(i, 1, novo, { ...d.campos[i], aposentado: true });
    a.criado = novo.id;
  },
  adicionar_opcao: (d, a) => {
    const c = d.campos[achar(d.campos, a.campo, 'o campo')];
    if (!ehObjeto(a.opcao)) recusar('formato', 'falta a opção');
    const opcoes = Array.isArray(c.opcoes) ? c.opcoes : [];
    const id = a.opcao.id ?? novoIdDe(String(a.opcao.rotulo ?? ''), opcoes.map((/** @type {any} */ o) => o.id), 'o');
    if (!idValido(id) || opcoes.some((/** @type {any} */ o) => o.id === id)) recusar('id_repetido', 'a opção precisa de um id próprio');
    c.opcoes = [...opcoes, { ...copia(a.opcao), id }];
    a.criado = id;
  },
  alterar_opcao: (d, a) => {
    const c = d.campos[achar(d.campos, a.campo, 'o campo')];
    const i = achar(c.opcoes ?? [], a.opcao, 'a opção');
    c.opcoes[i] = mesclar(c.opcoes[i], a.dados);
  },
  /** `ordem`: todas as opções, uma vez cada, também as inativas. Assim a ordem nunca tira nem repete opção. */
  ordenar_opcoes: (d, a) => {
    const c = d.campos[achar(d.campos, a.campo, 'o campo')];
    const opcoes = Array.isArray(c.opcoes) ? c.opcoes : [];
    const ordem = Array.isArray(a.ordem) ? a.ordem : recusar('formato', 'falta a ordem das opções');
    if (ordem.length !== opcoes.length || new Set(ordem).size !== ordem.length) recusar('ordem_incompleta', 'a ordem precisa ter todas as opções, uma vez cada');
    c.opcoes = ordem.map((/** @type {any} */ id) => opcoes[achar(opcoes, id, 'a opção')]);
  },
};
/** A mesma operação, nos campos de dentro da lista de itens `lista`. @param {Operacao} operacao @returns {Operacao} */
const noItem = (operacao) => (d, a, publicados) => {
  const lista = d.campos[achar(d.campos, a.lista, 'a lista de itens')];
  if (lista.tipo !== 'subtabela') recusar('nao_e_lista', `${lista.rotulo ?? lista.id} não é uma lista de itens`);
  const dentro = { campos: Array.isArray(lista.campos) ? lista.campos : [] };
  operacao(dentro, a, new Set([...publicados].filter((id) => id.startsWith(`${lista.id}.`)).map((id) => id.slice(lista.id.length + 1))));
  lista.campos = dentro.campos;
};
/** Os campos publicados de um documento, na forma que as alterações esperam: o de dentro de uma lista de itens vem como `lista.campo`. @param {any} documento @returns {string[]} */
export const camposPublicados = (documento) => (documento?.campos ?? []).flatMap((/** @type {any} */ c) => [c.id, ...(c.tipo === 'subtabela' ? c.campos ?? [] : []).map((/** @type {any} */ f) => `${c.id}.${f.id}`)]);
/** @type {Readonly<Record<string, Operacao>>} */
export const OPERACOES_DO_MODULO = {
  ...DOS_CAMPOS,
  ...Object.fromEntries(['adicionar_campo', 'alterar_campo', 'mover_campo', 'remover_campo', 'reativar_campo', 'adicionar_opcao', 'alterar_opcao', 'ordenar_opcoes'].map((op) => [`${op}_do_item`, noItem(DOS_CAMPOS[op])])),
  definir_titulo: (d, a) => { d.titulo = copia(a.campos ?? []); },
  definir_telas: (d, a) => { d.telas = { ...(d.telas ?? {}), ...copia(a.telas ?? {}) }; },
  /** `null` tira a confirmação e a aprovação. As etapas do processo não são delas: só saem por `definir_etapas`. */
  definir_fluxo: (d, a) => {
    const etapas = d.fluxo?.etapas;
    d.fluxo = a.fluxo === null ? { ...(etapas === undefined ? {} : { etapas }) } : { ...(d.fluxo ?? {}), ...copia(a.fluxo ?? {}) };
    if (a.fluxo === null && etapas === undefined) delete d.fluxo;
  },
  /** Troca só as partes enviadas (`campo`, `inicial`, `fim`, `passagens`); nulo numa parte a tira, e nulo no lugar de tudo tira as etapas. */
  definir_etapas: (d, a) => {
    const { etapas, ...resto } = d.fluxo ?? {};
    const novas = a.etapas === null ? undefined : mesclar(etapas ?? {}, copia(a.etapas ?? null), []);
    if (novas === undefined && !Object.keys(resto).length) delete d.fluxo; else d.fluxo = { ...resto, ...(novas ? { etapas: novas } : {}) };
  },
  definir_regra: regras.por, remover_regra: regras.tirar,
  definir_integracao: integracoes.por, remover_integracao: integracoes.tirar,
  definir_grupo: grupos.por, remover_grupo: grupos.tirar,
};
/** Campos a mais num cadastro do sistema: as mesmas de campo, opção e grupo, sem o que é só de módulo. @type {Readonly<Record<string, Operacao>>} */
export const OPERACOES_DA_EXTENSAO = {
  definir_cadastro: (d, a) => {
    if (typeof a.cadastro !== 'string' || !a.cadastro) recusar('formato', 'falta o cadastro');
    if (d.alvo !== undefined && d.alvo !== a.cadastro) recusar('fixo', 'o cadastro não muda depois de escolhido');
    d.alvo = a.cadastro;
  },
  ...Object.fromEntries(['adicionar_campo', 'alterar_campo', 'mover_campo', 'remover_campo', 'reativar_campo', 'substituir_campo', 'adicionar_opcao', 'alterar_opcao', 'ordenar_opcoes', 'definir_grupo', 'remover_grupo'].map((op) => [op, OPERACOES_DO_MODULO[op]])),
};
/** @type {Readonly<Record<string, Operacao>>} */
export const OPERACOES_DO_APLICATIVO = {
  definir_item: itens.por,
  remover_item: (d, a) => {
    itens.tirar(d, a);
    if (d.tela_inicial === a.id) delete d.tela_inicial;
    if (Array.isArray(d.acoes_rapidas)) d.acoes_rapidas = d.acoes_rapidas.filter((/** @type {any} */ x) => x.item !== a.id);
  },
  /** `ordem`: todos os itens, uma vez cada. Assim a ordem nunca tira nem repete item. */
  ordenar_itens: (d, a) => {
    const lista = Array.isArray(d.itens) ? d.itens : [];
    const ordem = Array.isArray(a.ordem) ? a.ordem : recusar('formato', 'falta a ordem dos itens');
    if (ordem.length !== lista.length || new Set(ordem).size !== ordem.length) recusar('ordem_incompleta', 'a ordem precisa ter todos os itens, uma vez cada');
    d.itens = ordem.map((/** @type {any} */ id) => lista[achar(lista, id, 'o item')]);
  },
  definir_acao_rapida: acoesRapidas.por, remover_acao_rapida: acoesRapidas.tirar,
};
/** Valem para qualquer tipo de definição. @type {Readonly<Record<string, Operacao>>} */
export const OPERACOES_COMUNS = {
  definir_dados: (d, a) => { Object.assign(d, mesclar(d, a.dados, ['formato', 'tipo', 'alvo', 'campos', 'itens', 'offline', 'telas', 'fluxo', 'regras', 'integracoes', 'grupos_acesso'])); for (const [k, v] of Object.entries(a.dados)) if (v === null) delete d[k]; },
  definir_offline: (d, a) => { d.offline = { ...(d.offline ?? {}), ...copia(a.offline ?? {}) }; },
};

/**
 * Aplica as alterações numa cópia: ou todas entram, ou nenhuma. Desfazer é voltar ao documento anterior.
 * @param {Record<string, any>} definicao @param {Alteracao[]} alteracoes
 * @param {{ operacoes: Readonly<Record<string, Operacao>>, publicados?: Iterable<string> }} o `operacoes`: as do tipo da definição; `publicados`: ids de campo de qualquer versão já publicada (`camposPublicados`)
 * @returns {{ ok: true, definicao: Record<string, any>, anterior: Record<string, any>, criados: string[] } | { ok: false, problemas: ProblemaDaAlteracao[] }}
 */
export const aplicarNaDefinicao = (definicao, alteracoes, o) => {
  if (!Array.isArray(alteracoes) || !alteracoes.length || alteracoes.length > LIMITE_DE_OPERACOES) return { ok: false, problemas: [{ indice: 0, codigo: 'formato', mensagem: `envie de 1 a ${LIMITE_DE_OPERACOES} alterações` }] };
  const nova = copia(definicao);
  const publicados = new Set(o.publicados ?? []);
  const aceitas = o.operacoes;
  /** @type {string[]} */
  const criados = [];
  for (const [indice, original] of alteracoes.entries()) {
    if (!ehObjeto(original) || !Object.hasOwn(aceitas, String(original.op))) return { ok: false, problemas: [{ indice, codigo: 'operacao_desconhecida', mensagem: 'a alteração não é da lista' }] };
    const a = /** @type {Alteracao} */ (copia(original));
    try {
      if (nova.tipo === 'modulo' && !Array.isArray(nova.campos)) nova.campos = [];
      aceitas[a.op](nova, a, publicados);
      if (typeof a.criado === 'string') criados.push(a.criado);
    } catch (e) {
      // O tipo de outra frente recusa com o erro dela: basta ter `codigo`. Erro sem código é falha de programa e sobe.
      const { codigo, message, caminho } = /** @type {any} */ (e ?? {});
      if (typeof codigo !== 'string') throw e;
      return { ok: false, problemas: [{ indice, codigo: codigo.toLowerCase(), mensagem: message, ...(caminho ? { caminho } : {}) }] };
    }
  }
  if (nova.tipo === 'modulo' && nova.campos.length > LIMITES.campos * 2) return { ok: false, problemas: [{ indice: 0, codigo: 'limite', mensagem: 'campos demais' }] };
  return { ok: true, definicao: nova, anterior: copia(definicao), criados };
};
