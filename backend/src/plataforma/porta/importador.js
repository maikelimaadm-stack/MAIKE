/**
 * O que o importador precisa do MAIKE: as operações de cadastro, as listas e o que já existe, a conferência e o ensaio na
 * rota real, a gravação de uma linha e as tabelas da importação.
 */
import { createHash } from 'node:crypto';

import { emEnsaioDesfeito, getPrismaClient } from '../../database/prismaClient.js';
import { formatoDaRota } from '../../modules/assistente/assistenteEnsaio.js';
import { cnpjValido, cpfValido } from '../../modules/fornecedores/fornecedorDominio.js';
import { montarDestinos } from '../importador/contratoDestino.js';
import { agoraDoServidor, diaNoFuso, normalizarFusoIana } from '../../modules/rebanhoLedger/rebanhoLedgerTempo.js';
import { temTabelasDoStudio } from './acessoStudio.js';
import { diaDaEmpresa } from './acesso.js';
import { agoraIso, destinosCriados, moduloDoDestino } from './destinos/criados.js';
import { MUDOU_DEPOIS } from './destinos/comum.js';
import { DESTINOS } from './destinos/index.js';
import { campoDoRecibo, corpoDaResposta, executarPedido, montarPedido, urlComId } from './executorDeOperacoes.js';
import { emOrdem } from './gravacao.js';
import { importacoesNoBanco } from './importacoesNoBanco.js';
import { PROPONIVEIS } from './propostas.js';
import { studioLigadoPara } from './studioLigado.js';
import { abrirZip } from './zipSeguro.js';

const DOCUMENTOS = Object.freeze([{ id: 'cpf', digitos: 11, valido: cpfValido }, { id: 'cnpj', digitos: 14, valido: cnpjValido }]);
const OPERACOES = new Map(PROPONIVEIS.map((op) => [op.id, op]));
/** Um ensaio segura a numeração do cadastro enquanto roda: curto, e um de cada vez. */
const ENSAIO = Object.freeze({ maxWait: 2000, timeout: 6000 });

/** O que a rota diria deste campo, em palavras. @param {any} e */
const emPalavras = (e) => {
  const campo = e.keyword === 'required' ? e.params?.missingProperty : e.keyword === 'additionalProperties' ? e.params?.additionalProperty : String(e.instancePath ?? '').split('/').filter((/** @type {string} */ p) => p && !/^\d+$/.test(p)).join('.');
  const frases = { required: 'é obrigatório', maxLength: `passa de ${e.params?.limit} caracteres`, minLength: 'está vazio', pattern: 'o valor não está no formato aceito', enum: 'o valor não é um dos aceitos', type: 'o valor não é do tipo aceito', additionalProperties: 'este dado não é aceito', maximum: `o maior valor é ${e.params?.limit}`, minimum: `o menor valor é ${e.params?.limit}` };
  return { campo: campo || null, mensagem: Object.hasOwn(frases, e.keyword) ? frases[/** @type {keyof typeof frases} */ (e.keyword)] : 'o valor não é aceito' };
};

/** O corpo como a rota recebe, com o recibo que a linha guarda desde que foi lida. @param {any} op @param {{ corpo: any, recibo: string, empresaId: string }} p */
const pedidoDaLinha = (op, { corpo, recibo, empresaId }) => {
  const { url, pedido } = montarPedido(op, { corpo, empresaId, origem: 'importacao' });
  return { url, pedido: { ...pedido, [campoDoRecibo(op)]: recibo, ...(op.recibo_no_registro ? { [op.recibo_no_registro]: recibo } : {}) } };
};

/** @typedef {{ corpo: any, recibo: string, empresaId: string, clienteId: string, alvo?: string|null, desde?: Date|null }} Linha `alvo`: o cadastro que ela muda, quando não é novo; `desde`: quando a pessoa o conferiu */
/** O cadastro saiu entre a conferência e a gravação. */
const SUMIU = Object.freeze({ lancado: false, status: 404, mensagem: 'o cadastro que esta linha mudaria não existe mais', code: null });
/** Alguém mexeu no cadastro depois da conferência: o que a pessoa aprovou era sobre outro conteúdo. */
const CORRIGIDO = Object.freeze({ lancado: false, status: 409, mensagem: 'alguém mudou este cadastro depois da conferência; importe esta linha de novo', code: null });
const SEM_EDITAR = Object.freeze({ lancado: false, status: 403, mensagem: 'você não pode editar este cadastro', code: null });
/** Cada formato de rota sem o que ela exige: na mudança, a versão e a fazenda entram na hora de gravar. @type {WeakMap<object, any>} */
const semExigir = new WeakMap();
/**
 * O pedido da linha: criar, ou mudar o que já existe só com o que a planilha traz. `pedido` nulo: o cadastro saiu; vazio: já está igual.
 * `null`: a linha muda um cadastro, e esta pessoa não pode editar. Nunca vira cadastro novo.
 * @param {import('../importador/contratoDestino.js').Destino} d @param {Linha} linha
 */
const pedidoDe = async (d, linha) => {
  if (linha.alvo && !d.mudar) return null;
  if (!linha.alvo) { const op = portaDoImportador.operacao(d); return { op, ...pedidoDaLinha(op, linha) }; }
  const pedido = await d.mudar.pedido(getPrismaClient(), linha, { alvo: linha.alvo, corpo: linha.corpo, recibo: linha.recibo, desde: linha.desde ?? null });
  return { op: d.mudar.op, url: urlComId(d.mudar.op.rota.url, linha.alvo), pedido };
};

/** @type {ReadonlyMap<string, import('../importador/contratoDestino.js').Destino>|null} */
let destinos = null;

export const portaDoImportador = Object.freeze({
  /** Os destinos do sistema, conferidos no primeiro uso. */
  destinos: () => { destinos ??= montarDestinos(/** @type {any} */ (DESTINOS), OPERACOES); return destinos; },
  /**
   * Os que ESTA pessoa pode importar nesta fazenda, já com os campos criados no MAK Studio e com os módulos criados. `id`: só este.
   * @param {any} contexto @param {{ usuarioId: string, podeFazer: (op: any) => boolean }} pessoa @param {string} empresaId @param {string|null} [id]
   * @returns {Promise<import('../importador/contratoDestino.js').Destino[]>}
   */
  destinosDe: async (contexto, pessoa, empresaId, id = null) => {
    const doSistema = [...portaDoImportador.destinos().values()].filter((d) => (!id || d.id === id) && pessoa.podeFazer(OPERACOES.get(d.operacao))).map((d) => ({ ...d, ...(d.mudar && !pessoa.podeFazer(d.mudar.op) ? { mudar: undefined } : {}), ...(d.desfazer && !pessoa.podeFazer(d.desfazer.op) ? { desfazer: undefined } : {}) }));
    const db = getPrismaClient();
    if (!studioLigadoPara(pessoa.usuarioId) || !(await temTabelasDoStudio(db))) return doSistema;
    return doSistema.length || !id || moduloDoDestino(id) ? destinosCriados(db, contexto, empresaId, { id, doSistema }) : [];
  },
  /** @param {import('../importador/contratoDestino.js').Destino} d */
  operacao: (d) => d.op ?? OPERACOES.get(d.operacao),
  abrirZip,
  /** Do base64 aos bytes; `null` se não for base64. @param {string} base64 @returns {Uint8Array|null} */
  bytes: (base64) => { const b = Buffer.from(base64, 'base64'); return b.toString('base64').replace(/=+$/, '') === base64.replace(/=+$/, '') ? b : null; },
  /** @param {Uint8Array} b */
  digestDoArquivo: (b) => createHash('sha256').update(b).digest('hex'),
  /** Conteúdo igual, impressão igual, em qualquer ordem de chave. @param {any} v */
  digest: (v) => createHash('sha256').update(JSON.stringify(emOrdem(v))).digest('hex'),
  documentos: DOCUMENTOS,

  /**
   * O que a conferência usa: as listas do cadastro, a moeda e o dia da fazenda.
   * @param {any} contexto @param {{ clienteId: string }} pessoa @param {string} empresaId @param {import('../importador/contratoDestino.js').Destino} d
   */
  contexto: async (contexto, { clienteId }, empresaId, d) => {
    const db = getPrismaClient();
    await d.preparar?.(contexto);
    const empresa = await db.empresa.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id: empresaId } }, select: { id: true, fuso_horario: true, perfilFinanceiro: { select: { moeda: true } } } });
    const fuso = normalizarFusoIana(empresa?.fuso_horario);
    return {
      listas: await d.listas(db, { clienteId, empresaId }), documentos: DOCUMENTOS, moeda: empresa?.perfilFinanceiro?.moeda ?? 'BRL',
      // Para os campos criados: o instante, o fuso e o dia, que sem fuso é o do servidor, como na gravação deles.
      agora: agoraIso(), fuso: fuso ?? 'UTC', dia: diaNoFuso(agoraDoServidor(), fuso ?? 'UTC'),
      // Só quem confere data precisa do fuso da fazenda; sem ele, os outros cadastros seguem.
      get hoje() { return diaDaEmpresa(/** @type {any} */ (empresa)); },
      // O limite de nascimento e compra. Sem fuso, o dia mais adiantado do mundo: serve para achar o ano errado.
      get ultimo_dia() { return fuso ? diaDaEmpresa(/** @type {any} */ (empresa)) : new Date(agoraDoServidor().getTime() + 14 * 3_600_000).toISOString().slice(0, 10); },
    };
  },
  /** O dia da fazenda num instante; sem fuso configurado, o do servidor. @param {{ clienteId: string }} pessoa @param {string} empresaId @param {Date} instante @returns {Promise<string>} */
  diaNaFazenda: async ({ clienteId }, empresaId, instante) => {
    const empresa = await getPrismaClient().empresa.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id: empresaId } }, select: { fuso_horario: true } });
    return diaNoFuso(instante, normalizarFusoIana(empresa?.fuso_horario) ?? 'UTC');
  },
  /**
   * O que já existe na fazenda, por chave, sem contar o que esta mesma importação gravou.
   * @param {{ clienteId: string }} pessoa @param {string} empresaId @param {import('../importador/contratoDestino.js').Destino} d @param {ReadonlySet<string>} [desta]
   */
  existentes: async ({ clienteId }, empresaId, d, desta = new Set()) => {
    const m = await d.existentes(getPrismaClient(), { clienteId, empresaId }, desta);
    if (desta.size) for (const [k, l] of m) { const fora = l.filter((x) => !desta.has(x.id)); if (fora.length) m.set(k, fora); else m.delete(k); }
    return m;
  },

  /**
   * Destes recibos, os que já viraram registro no cadastro. `db`: a transação de quem pergunta, se houver.
   * @param {{ clienteId: string }} pessoa @param {string} empresaId @param {import('../importador/contratoDestino.js').Destino} d @param {string[]} recibos @param {any} [db] @returns {Promise<string[]>}
   */
  gravados: async ({ clienteId }, empresaId, d, recibos, db = getPrismaClient()) => (recibos.length ? d.gravados(db, { clienteId, empresaId }, recibos) : []),

  /** O mesmo, com o id do registro, nos destinos em que ele não é o recibo. @param {{ clienteId: string }} pessoa @param {string} empresaId @param {import('../importador/contratoDestino.js').Destino} d @param {string[]} recibos @param {any} [db] @returns {Promise<Map<string, string>>} */
  registros: async ({ clienteId }, empresaId, d, recibos, db = getPrismaClient()) => (recibos.length && d.registros ? d.registros(db, { clienteId, empresaId }, recibos) : new Map()),

  /**
   * A conferência de campos da própria rota (tamanhos, formatos e campos aceitos), sem chamá-la: serve para todas as linhas.
   * @param {import('fastify').FastifyRequest} request @param {any} op @param {string} empresaId
   * @returns {(corpo: Record<string, any>) => Array<{ campo: string|null, mensagem: string }>}
   * Na mudança, o que falta não é erro: o que a rota pede a mais (a versão, a fazenda) entra na hora de gravar.
   */
  validadorDaRota: (request, op, empresaId, { mudar = false } = {}) => {
    const daRota = /** @type {any} */ (formatoDaRota(op.rota.metodo, op.rota.url)?.body);
    if (!daRota) return () => [];
    if (mudar && !semExigir.has(daRota)) semExigir.set(daRota, Object.fromEntries(Object.entries(daRota).filter(([k]) => !['$id', 'required', 'minProperties'].includes(k))));
    const schema = mudar ? semExigir.get(daRota) : daRota;
    const validar = /** @type {any} */ (request.compileValidationSchema(schema));
    return (corpo) => {
      const pedido = mudar ? corpo : pedidoDaLinha(op, { corpo, recibo: '00000000-0000-4000-8000-000000000000', empresaId }).pedido;
      return validar(structuredClone(pedido)) ? [] : (validar.errors ?? []).slice(0, 5).map(emPalavras);
    };
  },

  /**
   * Roda a gravação de verdade desta linha, com a sessão da pessoa, e desfaz. `null`: o ensaio em si não rodou.
   * @param {import('../importador/contratoDestino.js').Destino} d @param {Linha} linha @param {import('./executorDeOperacoes.js').EscreverRota} escreverRota
   * @returns {Promise<{ status: number, mensagem: string|null, campo: string|null }|null>}
   */
  ensaiar: async (d, linha, escreverRota) => {
    try {
      const p = await pedidoDe(d, linha);
      if (!p) return { status: SEM_EDITAR.status, mensagem: SEM_EDITAR.mensagem, campo: null };
      const { op, url, pedido } = p;
      if (!pedido || typeof pedido === 'symbol') return { status: SUMIU.status, mensagem: SUMIU.mensagem, campo: null };
      if (!Object.keys(pedido).length) return { status: 200, mensagem: null, campo: null };
      const r = await emEnsaioDesfeito(() => escreverRota(op.rota.metodo, url, pedido), ENSAIO);
      if (r.statusCode >= 500) return null;
      const c = r.statusCode >= 400 ? corpoDaResposta(r) : null;
      // Campo criado: a recusa diz qual em `erros`, e não no campo do cadastro.
      const criado = c?.details?.erros?.[0]?.campo;
      return { status: r.statusCode, mensagem: c ? String(c.message ?? 'o cadastro recusou esta linha').replace(/; nada foi gravado$/, '') : null, campo: criado ? d.campoDaRota?.(criado) ?? criado : c?.details?.field ? d.campoDoPedido?.[c.details.field] ?? c.details.field : null };
    } catch {
      return null;
    }
  },

  /**
   * Grava uma linha pela rota real, nova ou mudando a que existe. Queda no meio volta como 500: não dá para saber se gravou, e repetir resolve (o recibo na
   * criação; na mudança, os mesmos valores). `cota`: o que resta do limite da sessão.
   * @param {import('../importador/contratoDestino.js').Destino} d @param {Linha} linha @param {import('./executorDeOperacoes.js').EscreverRota} escreverRota @returns {Promise<any>}
   */
  gravarLinha: async (d, linha, escreverRota) => {
    /** @type {import('./executorDeOperacoes.js').Cota|null} */
    let cota = null;
    try {
      const p = await pedidoDe(d, linha);
      if (!p) return { ...SEM_EDITAR, cota };
      const { op, url, pedido } = p;
      if (!pedido) return { ...SUMIU, cota };
      if (pedido === MUDOU_DEPOIS) return { ...CORRIGIDO, cota };
      if (!Object.keys(pedido).length) return { lancado: true, igual: true, status: 200, registro: { id: linha.alvo }, cota };
      const r = await executarPedido(op, { url, corpo: pedido }, async (...p) => { const x = await escreverRota(...p); cota = x.cota ?? null; return x; });
      return { ...r, ...(linha.alvo && r.lancado ? { registro: { id: linha.alvo } } : {}), cota };
    } catch {
      return { lancado: false, status: 500, mensagem: 'o sistema não respondeu', code: null, cota };
    }
  },
  /**
   * Tira do cadastro o que uma linha criou. `ja`: já não estava lá; `fica`: por que não se mexe nele. Queda no meio volta como 500, e repetir resolve.
   * @param {import('../importador/contratoDestino.js').Destino} d @param {{ id: string, recibo: string, empresaId: string, clienteId: string }} linha @param {import('./executorDeOperacoes.js').EscreverRota} escreverRota
   * @returns {Promise<{ status: number, ja?: boolean, fica?: string, mensagem?: string, cota: import('./executorDeOperacoes.js').Cota|null }>}
   */
  desfazerLinha: async (d, linha, escreverRota) => {
    try {
      const p = await d.desfazer.pedido(linha, linha);
      if (!p) return { status: 200, ja: true, cota: null };
      if ('fica' in p) return { status: 409, fica: p.fica, cota: null };
      const r = await escreverRota(d.desfazer.op.rota.metodo, p.url, /** @type {any} */ (p.corpo));
      // Alguém passou a usar no meio do caminho: a chave do banco segura, e a rota responde como se fosse de outro cliente.
      if (r.statusCode === 403 && corpoDaResposta(r)?.code === 'TENANT_SCOPE_VIOLATION') return { status: 409, fica: 'já foi usado em outro lugar', cota: r.cota ?? null };
      return { status: r.statusCode, ...(r.statusCode === 404 ? { ja: true } : {}), ...(r.statusCode >= 400 ? { mensagem: String(corpoDaResposta(r)?.message ?? 'o cadastro não deixou excluir').replace(/; nada foi gravado$/, '') } : {}), cota: r.cota ?? null };
    } catch {
      return { status: 500, mensagem: 'o sistema não respondeu', cota: null };
    }
  },
  banco: importacoesNoBanco,
});
