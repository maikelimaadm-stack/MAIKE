/**
 * Os campos a mais dos cadastros do MAIKE (D-PROD-748), criados no MAK Studio. É o ÚNICO arquivo que lê ou grava a coluna
 * `extras`: as outras consultas nem a trazem (`prismaClient.js`), porque um campo pode ser restrito a algumas pessoas.
 *
 *  - ler: a rota chama `comExtras` com o que o cadastro já devolveu, e cada linha ganha `extras`, só com o que a pessoa vê;
 *  - gravar: o cadastro chama `extrasParaGravar` DENTRO da transação dele e junta `dados` ao que ia gravar. Assim a versão,
 *    a data de alteração e o histórico são os do próprio cadastro, e uma recusa desfaz tudo.
 *  - refazer (D-PROD-875): um lançamento que guarda a versão de antes ou volta da lixeira leva o valor como está no banco
 *    (`extrasCrus` e `porExtrasCrus`), também o restrito e o do campo retirado, que ninguém da tela vê;
 *  - relatório: `colunasDosExtras` dá as colunas e quem as preenche; o catálogo de dados só traz a coluna para elas.
 *
 * Quem não usa o Studio, cadastro sem campo criado e pedido sem `extras` seguem exatamente como antes.
 */
import { Prisma } from '@prisma/client';

import { TIPO_EXTENSAO, chaveDaExtensao, colunasDosCampos, valoresDasColunas } from '../../../../compartilhado/makStudio/index.js';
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
  abastecimento: { modelo: 'abastecimentoBem', tabela: 'AbastecimentoBem', empresa: true, so_nomes: true },
  atividade: { modelo: 'apontamentoAtividade', tabela: 'ApontamentoAtividade', empresa: true, so_nomes: false },
  entrada_animais: { modelo: 'entradaAnimais', tabela: 'CADANIMAIS', empresa: true, so_nomes: false },
});
/** @typedef {keyof typeof ALVOS} CadastroComExtras */

/** O que cada corpo de criar e editar ganha; o conteúdo quem confere é a definição. */
export const CORPO_DOS_EXTRAS = Object.freeze({
  extras: { type: 'object', maxProperties: 60 },
  extras_versao: { type: 'integer', minimum: 1, maximum: 2147483647 },
});

/** @param {RecusaDoStudio} e */
const recusar = (e) => new AppError(e.especie === 'proibido' ? 'ACAO_NAO_PERMITIDA' : 'REQUEST_VALIDATION_FAILED', `${e.message}; nada foi gravado`, { details: { field: 'extras', reason: e.codigo, ...e.detalhes } });

/** As tabelas que já têm a coluna: cada uma se pergunta à parte, e a falta de uma não desliga as outras. O "sim" vale para sempre; o "não" é perguntado de novo. @type {Set<string>} */
const comColuna = new Set();
/** @param {any} db @param {CadastroComExtras} alvo */
const temColuna = async (db, alvo) => {
  const { tabela } = ALVOS[alvo];
  if (!comColuna.has(tabela)) {
    const tabelas = Object.values(ALVOS).map((a) => a.tabela);
    for (const l of await db.$queryRaw`SELECT table_name::text AS nome FROM information_schema.columns WHERE table_schema = current_schema() AND column_name = 'extras' AND table_name IN (${Prisma.join(tabelas)})`) comColuna.add(l.nome);
  }
  return comColuna.has(tabela);
};
/** @param {any} db @param {CadastroComExtras} alvo */
const pronto = async (db, alvo) => (await temColuna(db, alvo)) && temTabelasDoStudio(db);

/** A extensão que vale para esta pessoa, com o armazém preso a ela; `null` = nada muda no cadastro. @param {any} contexto @param {CadastroComExtras} alvo @param {any} db */
const abrir = async (contexto, alvo, db) => {
  const { clienteId, usuarioId } = exigirAuthContext(contexto?.auth);
  if (!studioLigadoPara(usuarioId) || !(await pronto(db, alvo))) return null;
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
 * A extensão deste cadastro em uso nesta fazenda, para quem monta uma tela ou lê uma planilha; `null` se não há.
 * @param {any} contexto @param {string} alvo @param {any} db @param {string} empresaId
 */
export const extensaoEmUso = async (contexto, alvo, db, empresaId) => {
  const { empresa } = ALVOS[/** @type {CadastroComExtras} */ (alvo)];
  const aberta = await abrir(contexto, /** @type {CadastroComExtras} */ (alvo), db);
  return aberta && valeEm(aberta.x, empresa ? empresaId : null) ? aberta.x : null;
};

/** O começo do id de um campo criado, nas colunas de um relatório e nas de uma planilha: o do sistema nunca se confunde com ele. */
export const PREFIXO_DOS_EXTRAS = 'x_';
/**
 * Os campos criados de cada cadastro como colunas do catálogo de dados: só o que a pessoa vê, e o valor sai já no formato do
 * motor. Sem fazenda (montar ou publicar, que valem para todas), basta estar publicado.
 * @param {any} contexto @param {any} db @param {string|null} empresaId @param {(instante: string) => string} [diaDe] @returns {Promise<Map<string, any[]>>}
 */
export const colunasDosExtras = async (contexto, db, empresaId, diaDe) => {
  const { clienteId, usuarioId } = exigirAuthContext(contexto?.auth);
  const achados = new Map();
  if (!studioLigadoPara(usuarioId) || !(await temTabelasDoStudio(db))) return achados;
  if (!(await db.definicao.findFirst({ where: { cliente_id: clienteId, tipo: TIPO_EXTENSAO, versao_real: { not: null }, situacao: 'publicado' }, select: { id: true } }))) return achados;
  for (const alvo of /** @type {CadastroComExtras[]} */ (Object.keys(ALVOS))) {
    const x = (await abrir(contexto, alvo, db))?.x;
    if (!x || !valeEm(x, ALVOS[alvo].empresa ? empresaId : null) || !x.acesso.acoesDoCadastro(alvo).includes('visualizar')) continue;
    const { documento } = x.atual;
    // Uma conta só por linha, mesmo com dez colunas: o banco entrega o mesmo objeto a todas elas.
    const prontos = new WeakMap();
    const doRegistro = (/** @type {any} */ extras) => { if (!prontos.has(extras)) prontos.set(extras, valoresDasColunas(documento, extras, x.grupos, diaDe)); return prontos.get(extras); };
    const colunas = colunasDosCampos(documento, x.grupos).map((c) => ({ ...c, id: `${PREFIXO_DOS_EXTRAS}${c.id}`, caminho: 'extras', ler: (/** @type {any} */ extras) => (extras && typeof extras === 'object' ? doRegistro(extras)[c.id] ?? null : null) }));
    if (colunas.length) achados.set(alvo, colunas);
  }
  return achados;
};

/**
 * Junta os campos a mais ao que o cadastro devolveu: uma linha, uma lista ou uma página (`items` ou `itens`).
 * @template T @param {any} contexto @param {CadastroComExtras} alvo @param {T} resposta @returns {Promise<T>}
 */
export const comExtras = async (contexto, alvo, resposta) => {
  const r = /** @type {any} */ (resposta);
  const lista = r?.id ? null : Array.isArray(r?.items) ? 'items' : Array.isArray(r?.itens) ? 'itens' : null;
  /** @type {any[]} */
  const linhas = Array.isArray(r) ? r : lista ? r[lista] : r?.id ? [r] : [];
  if (!linhas.length) return resposta;
  const db = /** @type {any} */ (getPrismaClient());
  const aberta = await abrir(contexto, alvo, db);
  if (!aberta) return resposta;
  const { x, clienteId } = aberta;
  const { modelo, empresa } = ALVOS[alvo];
  const lidas = await db[modelo].findMany({ where: { cliente_id: clienteId, id: { in: linhas.map((l) => l.id) } }, select: { id: true, extras: true, ...(empresa ? { empresa_id: true } : {}) } });
  const guardados = new Map(lidas.filter((/** @type {any} */ l) => valeEm(x, empresa ? l.empresa_id : null)).map((/** @type {any} */ l) => [l.id, l.extras]));
  const juntar = (/** @type {any} */ l) => (guardados.has(l.id) ? { ...l, extras: lerExtras(x, guardados.get(l.id)), extras_versao: x.atual.numero } : l);
  return /** @type {any} */ (Array.isArray(r) ? r.map(juntar) : lista ? { ...r, [lista]: linhas.map(juntar) } : juntar(r));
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

/** O que cada cadastro da fazenda já guarda nos campos a mais, por id. Quem usa decide o que a pessoa pode ver. @param {any} db @param {CadastroComExtras} alvo @param {{ clienteId: string, empresaId: string }} onde @returns {Promise<Map<string, Record<string, any>>>} */
export const extrasGuardados = async (db, alvo, { clienteId, empresaId }) => {
  const { modelo, empresa } = ALVOS[alvo];
  const linhas = await db[modelo].findMany({ where: { cliente_id: clienteId, ...(empresa ? { empresa_id: empresaId } : {}), extras: { not: Prisma.DbNull } }, select: { id: true, extras: true } });
  return new Map(linhas.map((/** @type {any} */ l) => [l.id, l.extras]));
};

/**
 * O valor como está no banco, em texto JSON, para a lixeira e para a versão anterior de um lançamento; `null` = nada preenchido.
 * Não passa por permissão: só vai de um registro para a cópia dele, nunca para a resposta. @param {any} tx @param {CadastroComExtras} alvo @param {{ clienteId: string, id: string }} onde @returns {Promise<string|null>}
 */
export const extrasCrus = async (tx, alvo, { clienteId, id }) => {
  if (!(await temColuna(tx, alvo))) return null;
  const [linha] = await tx.$queryRaw`SELECT "extras"::text AS cru FROM ${Prisma.raw(`"${ALVOS[alvo].tabela}"`)} WHERE "cliente_id" = ${clienteId} AND "id" = ${id}`;
  return linha?.cru ?? null;
};
/** Põe no registro o que `extrasCrus` leu de outro; sem valor, não faz nada. @param {any} tx @param {CadastroComExtras} alvo @param {{ clienteId: string, id: string }} onde @param {string|null|undefined} cru */
export const porExtrasCrus = async (tx, alvo, { clienteId, id }, cru) => {
  if (cru && (await temColuna(tx, alvo))) await tx.$executeRaw`UPDATE ${Prisma.raw(`"${ALVOS[alvo].tabela}"`)} SET "extras" = ${cru}::jsonb WHERE "cliente_id" = ${clienteId} AND "id" = ${id}`;
};
