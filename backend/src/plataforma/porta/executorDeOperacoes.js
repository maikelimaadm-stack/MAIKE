/**
 * Módulo único — a porta para FAZER algo no MAIKE (D-PROD-750, desenho do módulo único, passo 3).
 *
 * Tirado do lançamento pelo chat (D-PROD-596/597/600/607), sem mudar regra: uma operação do catálogo do sistema só se
 * executa pela ROTA REAL dela, com a sessão de quem confirma (autenticação, guarda, schema, recibo, auditoria e
 * eventos da própria rota). O chat usa hoje; os efeitos do MAK Studio e as propostas das automações usam o mesmo.
 *
 * O que esta peça faz: monta o pedido (empresa da sessão, recibo novo, campos fixos do catálogo), ensaia sem gravar,
 * roda a prévia real e executa. O que ela NÃO faz: decidir. Quem propõe mostra o pedido a uma pessoa, e só a confirmação
 * dela chama `executarPedido`. Permissão: `operacaoPermitida` antes de montar e outra vez antes de executar, por quem
 * chama; a guarda da rota confere de novo de qualquer jeito.
 */

import { randomUUID } from 'node:crypto';

import { AppError } from '../../shared/errors/AppError.js';
import { CATALOGO, operacaoGrava } from '../../catalogoSistema/catalogoSistema.js';
import { CAMPO_ID_DO_APARELHO, CAMPO_RECIBO, ESCOPO_TENANT } from '../../catalogoSistema/contratoCatalogo.js';

/** Métodos aceitos para gravar por aqui (D-PROD-599: PATCH e DELETE entram com as automações). */
export const METODOS_EXECUTAVEIS = Object.freeze(['POST', 'PATCH', 'DELETE']);
/** As operações do catálogo que gravam, por um desses métodos. */
export const EXECUTAVEIS = Object.freeze(CATALOGO.operacoes.filter((op) => operacaoGrava(op) && METODOS_EXECUTAVEIS.includes(op.rota.metodo)));
const ID_SEGURO = /^[A-Za-z0-9_-]{1,64}$/;

/**
 * @typedef {{ de: number, restam: number, renova_s: number|null }} Cota o limite de taxa da sessão: quantos pedidos por janela, quantos restam e quando ela recomeça
 * @typedef {(metodo: 'POST'|'PATCH'|'DELETE', url: string, corpo: Record<string, unknown>, opcoes?: { ensaio?: boolean }) => Promise<{ statusCode: number, body: string, cota?: Cota|null }>} EscreverRota
 */
/**
 * D-PROD-607: roda os passos na rota real, em ordem, numa transação que volta atrás (nada fica gravado). Cada passo
 * acerta o seu corpo DENTRO da transação. Para no primeiro que falha: `recusa` = a conferência recusou (texto),
 * `statusCode` ≥ 400 = a rota recusou. Lança se o próprio ensaio falhar (banco, prazo).
 * @typedef {(passos: Array<{ metodo: string, url: string, corpo: () => Promise<any> }>) => Promise<Array<{ statusCode?: number, body?: string, corpo?: any, recusa?: string }>>} EnsaiarRotas
 */
/** @typedef {{ metodo: string, url: string, opId: string, pedido: any, titulo: string, ajustar: () => Promise<any>, aoPassar?: (resposta: any) => void }} Passo `aoPassar`: recebe o que a rota respondeu no ensaio, quando é o último e passa */

const erro = (/** @type {string} */ mensagem) => new AppError('REQUEST_VALIDATION_FAILED', mensagem);

/** @param {unknown} id */
export const buscarExecutavel = (id) => EXECUTAVEIS.find((op) => op.id === id) ?? null;

/** Onde a operação leva o recibo: `operation_id`, ou o id do cadastro novo (gerado aqui, D-PROD-600). @param {any} op */
export const campoDoRecibo = (op) => (op?.recibo?.campo === CAMPO_ID_DO_APARELHO ? CAMPO_ID_DO_APARELHO : CAMPO_RECIBO);

/** @param {any} op @param {string} origem quem pede (aparece no recibo) */
const novoRecibo = (op, origem) => (campoDoRecibo(op) === CAMPO_ID_DO_APARELHO ? { [CAMPO_ID_DO_APARELHO]: randomUUID() } : { [CAMPO_RECIBO]: `${origem}-${randomUUID()}` });

/** @param {string} url @param {unknown} id */
export const urlComId = (url, id) => {
  if (!url.includes(':id')) return url;
  if (typeof id !== 'string' || !ID_SEGURO.test(id)) throw erro('esta operação precisa do id do registro (de uma consulta)');
  return url.replace(':id', id);
};

/** @param {{ body: string }} r */
export const corpoDaResposta = (r) => {
  try {
    return JSON.parse(r.body);
  } catch {
    return null;
  }
};

/**
 * O pedido como a rota vai receber: a empresa é sempre a de quem chama, o recibo é sempre novo e os campos fixos da
 * operação (o `tipo` do manejo) são os do catálogo. O que vier nesses campos é trocado.
 * @param {any} op @param {{ id?: unknown, corpo: Record<string, unknown>, empresaId: string, origem?: string, foraDoPedido?: readonly string[] }} p
 * @returns {{ url: string, pedido: Record<string, any> }}
 */
export const montarPedido = (op, { id, corpo, empresaId, origem = 'mak-ia', foraDoPedido = [] }) => {
  const url = urlComId(op.rota.url, id);
  /** @type {Record<string, any>} */
  const pedido = { ...corpo, ...(op.corpo_fixo ?? {}), ...(op.escopo === ESCOPO_TENANT ? {} : { empresa_id: empresaId }), ...novoRecibo(op, origem) };
  if (op.escopo === ESCOPO_TENANT) delete pedido.empresa_id;
  if (campoDoRecibo(op) !== CAMPO_RECIBO) delete pedido[CAMPO_RECIBO];
  for (const c of foraDoPedido) delete pedido[c];
  return { url, pedido };
};

/**
 * Um pedido guardado (cartão, proposta) ainda é desta operação e desta empresa? Confere a URL, a empresa, o recibo e os
 * campos fixos. Pura.
 * @param {any} op @param {{ url: string, corpo: any, empresaId: string }} p
 */
export const pedidoConfere = (op, { url, corpo, empresaId }) => {
  // A URL tem de ser a da operação (com um id seguro no lugar de :id).
  const molde = new RegExp(`^${op.rota.url.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(':id', '[A-Za-z0-9_-]{1,64}')}$`);
  const empresaCerta = op.escopo === ESCOPO_TENANT ? corpo?.empresa_id === undefined : corpo?.empresa_id === empresaId;
  if (!molde.test(url) || !empresaCerta || typeof corpo?.[campoDoRecibo(op)] !== 'string') return false;
  return Object.entries(op.corpo_fixo ?? {}).every(([campo, valor]) => corpo?.[campo] === valor);
};

/**
 * D-PROD-607: confere o último passo rodando a cadeia na rota REAL, desfeita no fim (o seguinte é conferido como se os
 * anteriores já estivessem gravados). Se o próprio ensaio falhar (banco, prazo), cai na conferência leve: autenticação,
 * schema e guarda da rota, sem o handler. Recusa vira erro com o motivo; passou, devolve o corpo já acertado.
 * @param {Passo[]} cadeia @param {{ escreverRota: EscreverRota, ensaiarRotas?: EnsaiarRotas | null }} portas
 */
export const ensaiarPedido = async (cadeia, { escreverRota, ensaiarRotas = null }) => {
  if (ensaiarRotas) {
    /** @type {any[] | null} */
    let res = null;
    try {
      res = await ensaiarRotas(cadeia.map((p) => ({ metodo: p.metodo, url: p.url, corpo: p.ajustar })));
    } catch {
      res = null; // falha do próprio ensaio (banco, prazo): segue pela conferência leve
    }
    const ultimo = res?.length ? res[res.length - 1] : null;
    const i = res ? res.length - 1 : -1;
    const anterior = i < cadeia.length - 1 && i >= 0 ? `o passo ${i + 1} (${cadeia[i].titulo}) não passa mais; refaça-o: ` : '';
    if (ultimo?.recusa) throw erro(`${anterior}${ultimo.recusa}`);
    if (ultimo && ultimo.statusCode >= 400 && ultimo.statusCode < 500) {
      const c = corpoDaResposta(ultimo);
      throw erro(`${anterior}o lançamento não passou na conferência: ${c?.message ?? `recusado (${ultimo.statusCode}); veja o formato_lancamento`}`);
    }
    if (ultimo && i === cadeia.length - 1 && ultimo.statusCode < 400 && ultimo.corpo) {
      cadeia[i].aoPassar?.(corpoDaResposta(ultimo));
      return ultimo.corpo;
    }
  }
  const passo = cadeia[cadeia.length - 1];
  const corpo = await passo.ajustar();
  const ensaio = await escreverRota(/** @type {any} */ (passo.metodo), passo.url, corpo, { ensaio: true });
  if (ensaio.statusCode !== 200) {
    const c = corpoDaResposta(ensaio);
    throw erro(c?.message ? `o lançamento não passou na conferência: ${c.message}` : `o lançamento não passou na conferência (${ensaio.statusCode}); veja o formato_lancamento`);
  }
  return corpo;
};

/**
 * A prévia real da operação (quando ela declara uma): devolve o que a rota respondeu. Recusa vira erro com o motivo.
 * @param {any} op @param {{ id?: unknown, corpo: Record<string, any>, aceitos?: Record<string, any> | null }} p `aceitos`: os campos do schema da prévia
 * @param {EscreverRota} escreverRota
 */
export const rodarPrevia = async (op, { id, corpo, aceitos }, escreverRota) => {
  const opPrevia = operacaoDePrevia(op);
  if (!opPrevia) return null;
  // A prévia recebe só os campos que o schema dela aceita (a do financeiro só quer a empresa).
  const semRecibo = Object.fromEntries(Object.entries(corpo).filter(([c]) => c !== campoDoRecibo(op) && (!aceitos || Object.hasOwn(aceitos, c))));
  const r = await escreverRota(opPrevia.rota.metodo, urlComId(opPrevia.rota.url, id), semRecibo);
  const previa = corpoDaResposta(r);
  if (r.statusCode >= 400) throw erro(previa?.message ? `a prévia recusou: ${previa.message}` : `a prévia recusou (${r.statusCode})`);
  return previa;
};
/** @param {any} op @returns {any} */
export const operacaoDePrevia = (op) => (op.previa ? CATALOGO.operacoes.find((o) => o.id === op.previa) ?? null : null);

/** O que a rota gravou, pelo corpo da resposta. @param {any} corpo @returns {{ id: string|null, numero: any }|null} */
export const registroDaResposta = (corpo) => {
  const registro = corpo && typeof corpo === 'object'
    // O que tem código próprio é o registro: o abastecimento traz junto o movimento do estoque, que é outro.
    ? (typeof corpo.id === 'string' ? corpo : corpo.item ?? corpo.entrada ?? corpo.saida ?? corpo.ajuste ?? corpo.abastecimento ?? corpo.operacao ?? corpo.liquidacao ?? corpo.movimentacao ?? corpo.definicao ?? corpo.registro ?? corpo)
    : null;
  return registro && typeof registro === 'object' ? { id: registro.id ?? null, numero: registro.numero ?? null } : null;
};

/**
 * Executa um pedido que uma pessoa confirmou. Repetir com o mesmo recibo não grava duas vezes (a rota devolve o que já
 * gravou). Recusa da rota volta com o motivo; queda no meio do caminho lança (quem chama marca como incerto).
 * @param {any} op @param {{ url: string, corpo: any, complemento?: string }} p @param {EscreverRota} escreverRota
 */
export const executarPedido = async (op, { url, corpo: pedido, complemento = '' }, escreverRota) => {
  const r = await escreverRota(op.rota.metodo, url, pedido);
  const corpo = corpoDaResposta(r);
  if (r.statusCode >= 400) {
    return { lancado: false, status: r.statusCode, mensagem: `${corpo?.message ?? 'o sistema recusou o lançamento; nada foi gravado'}${complemento}`, code: corpo?.code ?? null, ...(Number.isInteger(corpo?.details?.indice) ? { indice: corpo.details.indice } : {}) };
  }
  return {
    lancado: true,
    status: r.statusCode,
    operacao: op.id,
    operation_id: /** @type {string} */ (pedido[campoDoRecibo(op)]),
    registro: registroDaResposta(corpo),
  };
};
