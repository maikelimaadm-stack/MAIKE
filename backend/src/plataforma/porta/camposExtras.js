/**
 * Os campos a mais dos cadastros do MAIKE (D-PROD-746), criados no MAK Studio. É o ÚNICO arquivo que lê ou grava a coluna
 * `extras`: as outras consultas nem a trazem (`prismaClient.js`), porque um campo pode ser restrito a algumas pessoas.
 *
 *  - ler: a rota chama `comExtras` com o que o cadastro já devolveu, e cada linha ganha `extras`, só com o que a pessoa vê;
 *  - gravar: o cadastro chama `extrasParaGravar` DENTRO da transação dele e junta `dados` ao que ia gravar. Assim a versão,
 *    a data de alteração e o histórico são os do próprio cadastro, e uma recusa desfaz tudo.
 *
 * Quem não usa o Studio, cadastro sem campo criado e pedido sem `extras` seguem exatamente como antes.
 */
import { Prisma } from '@prisma/client';

import { TIPO_EXTENSAO, chaveDaExtensao } from '../../../../compartilhado/makStudio/index.js';
import { RecusaDoStudio, abrirExtensao, lerExtras, prepararExtras, valeEm } from '../../../../compartilhado/makStudio/servico/index.js';
import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { AppError } from '../../shared/errors/AppError.js';
import { criarArmazemDoBanco } from '../studio/armazem.js';
import { lerAcesso } from './acesso.js';
import { acessoDoStudio, temTabelasDoStudio } from './acessoStudio.js';
import { lerCadastro } from './leituraCadastros.js';
import { PECAS } from './pecasStudio.js';
import { studioLigadoPara } from './studioLigado.js';

/** `so_nomes`: o histórico deste cadastro nunca anota texto livre (documento, contato); aqui também só o nome do campo. */
const ALVOS = Object.freeze({
  produto: { modelo: 'produto', tabela: 'Produto', empresa: true, so_nomes: false },
  bem_patrimonial: { modelo: 'bemPatrimonial', tabela: 'BemPatrimonial', empresa: true, so_nomes: true },
  parceiro: { modelo: 'fornecedor', tabela: 'Fornecedor', empresa: true, so_nomes: true },
  setor: { modelo: 'setor', tabela: 'Setor', empresa: true, so_nomes: false },
  local_estoque: { modelo: 'localEstoque', tabela: 'LocalEstoque', empresa: false, so_nomes: false },
});
/** @typedef {keyof typeof ALVOS} CadastroComExtras */

/** O que cada corpo de criar e editar ganha; o conteúdo quem confere é a definição. */
export const CORPO_DOS_EXTRAS = Object.freeze({
  extras: { type: 'object', maxProperties: 60 },
  extras_versao: { type: 'integer', minimum: 1, maximum: 2147483647 },
});

/** @param {RecusaDoStudio} e */
const recusar = (e) => new AppError(e.especie === 'proibido' ? 'ACAO_NAO_PERMITIDA' : 'REQUEST_VALIDATION_FAILED', `${e.message}; nada foi gravado`, { details: { field: 'extras', reason: e.codigo, ...e.detalhes } });

/** A coluna já existe? O "sim" vale para sempre; o "não" é perguntado de novo. */
let temColuna = false;
/** @param {any} db */
const pronto = async (db) => {
  if (!temColuna) {
    const tabelas = Object.values(ALVOS).map((a) => a.tabela);
    const [linha] = await db.$queryRaw`SELECT count(*)::int AS n FROM information_schema.columns WHERE table_schema = current_schema() AND column_name = 'extras' AND table_name IN (${Prisma.join(tabelas)})`;
    temColuna = linha?.n === tabelas.length && (await temTabelasDoStudio(db));
  }
  return temColuna;
};

/** A extensão que vale para esta pessoa, com o armazém preso a ela; `null` = nada muda no cadastro. @param {any} contexto @param {CadastroComExtras} alvo @param {any} db */
const abrir = async (contexto, alvo, db) => {
  const { clienteId, usuarioId } = exigirAuthContext(contexto?.auth);
  if (!studioLigadoPara(usuarioId) || !(await pronto(db))) return null;
  // Quase todo cadastro não tem campo criado: uma pergunta só, antes de reler a pessoa.
  const id = criarArmazemDoBanco(/** @type {any} */ ({ tx: db, acesso: { clienteId } }), PECAS).idDaChave(/** @type {string} */ (chaveDaExtensao({ alvo })));
  if (!(await db.definicao.findUnique({ where: { cliente_id_id: { cliente_id: clienteId, id }, tipo: TIPO_EXTENSAO, versao_real: { not: null } }, select: { id: true } }))) return null;
  const acesso = await lerAcesso(contexto, db);
  const armazem = criarArmazemDoBanco(/** @type {any} */ ({ tx: db, acesso, lerCadastro: (/** @type {string} */ c, /** @type {string} */ i, /** @type {string} */ e, /** @type {any} */ o) => lerCadastro(db, acesso, c, i, e, o) }), PECAS);
  const daPessoa = acessoDoStudio(acesso);
  // Fazenda sem fuso não impede de editar o cadastro: o dia, aqui, só preenche e confere data de campo criado.
  const hoje = (/** @type {string} */ empresaId, /** @type {string} */ agora) => { try { return daPessoa.hoje(empresaId, agora); } catch { return agora.slice(0, 10); } };
  const x = await abrirExtensao(armazem, { ...daPessoa, hoje }, alvo);
  return x && { x, armazem, clienteId };
};

/**
 * Junta os campos a mais ao que o cadastro devolveu: uma linha, uma lista ou uma página (`items`).
 * @template T @param {any} contexto @param {CadastroComExtras} alvo @param {T} resposta @returns {Promise<T>}
 */
export const comExtras = async (contexto, alvo, resposta) => {
  const r = /** @type {any} */ (resposta);
  /** @type {any[]} */
  const linhas = Array.isArray(r) ? r : Array.isArray(r?.items) ? r.items : r?.id ? [r] : [];
  if (!linhas.length) return resposta;
  const db = /** @type {any} */ (getPrismaClient());
  const aberta = await abrir(contexto, alvo, db);
  if (!aberta) return resposta;
  const { x, clienteId } = aberta;
  const { modelo, empresa } = ALVOS[alvo];
  const lidas = await db[modelo].findMany({ where: { cliente_id: clienteId, id: { in: linhas.map((l) => l.id) } }, select: { id: true, extras: true, ...(empresa ? { empresa_id: true } : {}) } });
  const guardados = new Map(lidas.filter((/** @type {any} */ l) => valeEm(x, empresa ? l.empresa_id : null)).map((/** @type {any} */ l) => [l.id, l.extras]));
  const juntar = (/** @type {any} */ l) => (guardados.has(l.id) ? { ...l, extras: lerExtras(x, guardados.get(l.id)), extras_versao: x.atual.numero } : l);
  return /** @type {any} */ (Array.isArray(r) ? r.map(juntar) : Array.isArray(r?.items) ? { ...r, items: r.items.map(juntar) } : juntar(r));
};

/** Nada a gravar. */
const NADA = Object.freeze({ dados: {}, antes: {}, depois: {} });

/**
 * O que juntar à gravação do cadastro. Trava a linha antes de ler, para duas pessoas que mexem em campos diferentes não
 * apagarem uma à outra. A permissão de criar ou editar já foi conferida na rota.
 * @param {any} tx @param {any} contexto @param {CadastroComExtras} alvo @param {Record<string, any>} entrada o corpo da rota
 * @param {{ id?: string|null, empresa_id?: string|null }} onde `id` ausente = criação
 * @returns {Promise<{ dados: Record<string, any>, antes: Record<string, any>, depois: Record<string, any> }>} `antes` e `depois`: para o histórico
 */
export const extrasParaGravar = async (tx, contexto, alvo, entrada, { id = null, empresa_id = null }) => {
  if (entrada?.extras === undefined) return NADA;
  const { tabela, empresa, so_nomes } = ALVOS[alvo];
  try {
    const aberta = await abrir(contexto, alvo, tx);
    if (aberta && !Number.isInteger(entrada.extras_versao)) throw new RecusaDoStudio('extras_sem_versao', 'faltou dizer em que versão os campos a mais foram preenchidos');
    const linha = aberta && id ? (await tx.$queryRaw`SELECT "extras" FROM ${Prisma.raw(`"${tabela}"`)} WHERE "cliente_id" = ${aberta.clienteId} AND "id" = ${id} FOR NO KEY UPDATE`)[0] : null;
    const { guardar, mudou, mudanca } = await prepararExtras(/** @type {any} */ (aberta?.armazem), aberta?.x ?? null, {
      versao: entrada.extras_versao, valores: entrada.extras, antes: linha?.extras ?? {}, novo: !id, empresaId: empresa ? empresa_id : null, agora: new Date().toISOString(), so_nomes,
    });
    if (!mudou) return NADA;
    return { dados: { extras: guardar ?? Prisma.DbNull }, antes: mudanca?.antes ? { campos_extras: mudanca.antes } : {}, depois: mudanca ? { campos_extras: mudanca.depois } : {} };
  } catch (e) {
    throw e instanceof RecusaDoStudio ? recusar(e) : e;
  }
};
