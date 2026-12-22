/**
 * D-PROD-770 — a janela Vínculos: o que prende um registro (ou onde ele é usado).
 *
 * `GET /vinculos/:entidade/:id` devolve os grupos com o total e a primeira página de cada um; com `grupo`, só aquele, a
 * partir do `cursor`. Vê quem pode ver a tela do próprio registro; o grupo de outro módulo que a pessoa não pode ver traz só a
 * quantidade (`detalhes: false`). Só leitura: nada é gravado.
 */

import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { acaoNaoPermitida, carregarAutorizacao } from '../../shared/auth/autorizacaoTela.js';
import { AppError } from '../../shared/errors/AppError.js';
import { clausulaKeysetDesc, codificarCursor, decodificarCursor } from '../../shared/pagination/keysetCursor.js';
import { vinculosDaEmpresa } from '../empresas/empresaVinculos.js';
import { DOCUMENTOS } from './vinculosDocumentos.js';
import { LANCAMENTOS_COM_VINCULOS, citadosNosMotivos } from './vinculosLancamentos.js';
import { contarFontes, filtroDaFonte, prende } from './vinculosRegra.js';
import { podeVerVinculos, tipoComVinculos } from './vinculosTipos.js';

/** @typedef {{ chave: string, rotulo: string, doc: string, where: Record<string, any>, total: number, prende: boolean }} Grupo */

export const ITENS_POR_GRUPO = 5;

const naoEncontrado = () => new AppError('VINCULOS_REGISTRO_NOT_FOUND', 'registro não encontrado');
/** O final das recusas ("nada foi alterado") fala da exclusão; aqui ninguém excluiu nada. @param {string} m */
const semOFinalDaRecusa = (m) => m.replace(/\s*[;(.]?\s*nada foi (alterado|gravado|apagado|excluído)\)?\.?$/i, '').trim();

/** @param {any} db @param {string} modelo @param {string} clienteId @param {string} id */
const lerRegistro = async (db, modelo, clienteId, id) => {
  const r = await db[modelo].findFirst({ where: { cliente_id: clienteId, id } });
  if (!r) throw naoEncontrado();
  return r;
};

/** @param {any} db @param {string} clienteId @param {string} entidade @param {any} registro @returns {Promise<Grupo[]>} */
const gruposDoCadastro = async (db, clienteId, entidade, registro) =>
  (await contarFontes(db, clienteId, entidade, registro)).map(({ fonte, total }) => ({
    chave: fonte.chave, rotulo: fonte.rotulo ?? DOCUMENTOS[fonte.doc].rotulo, doc: fonte.doc, total, prende: prende(fonte),
    where: /** @type {Record<string, any>} */ (filtroDaFonte(clienteId, entidade, fonte, registro)),
  }));

/** Cada tipo de registro da fazenda, pelo mesmo levantamento que recusa a exclusão dela. @param {any} db @param {string} clienteId @param {string} id */
const gruposDaEmpresa = async (db, clienteId, id) => {
  const porModelo = new Map((await vinculosDaEmpresa(db, clienteId, id)).map((v) => [v.entidade, v.total]));
  const grupos = Object.entries(DOCUMENTOS).flatMap(([doc, d]) => {
    const total = porModelo.get(doc);
    return total ? [{ chave: d.chave, rotulo: d.rotulo, doc, total, prende: true, where: { AND: [{ cliente_id: clienteId }, { empresa_id: id }] } }] : [];
  });
  return { grupos, preso: porModelo.size > 0 };
};

/** @param {any} db @param {string} clienteId @param {any} lancamento @param {any} registro @param {any[]} motivos @returns {Promise<Grupo[]>} */
const gruposDoLancamento = async (db, clienteId, lancamento, registro, motivos) => {
  const grupos = [];
  for (const { doc, onde } of citadosNosMotivos(lancamento, registro, motivos)) {
    const where = { AND: [{ cliente_id: clienteId }, onde] };
    const total = await db[DOCUMENTOS[doc].modelo].count({ where });
    if (total) grupos.push({ chave: DOCUMENTOS[doc].chave, rotulo: DOCUMENTOS[doc].rotulo, doc, total, prende: true, where });
  }
  return grupos;
};

/** Uma página do grupo, do mais novo para o mais antigo. @param {any} db @param {Grupo} grupo @param {number} limite @param {{ createdAt: Date, id: string }|null} cursor */
const pagina = async (db, grupo, limite, cursor) => {
  const d = DOCUMENTOS[grupo.doc];
  const linhas = await db[d.modelo].findMany({
    where: cursor ? { AND: [grupo.where, clausulaKeysetDesc(cursor)] } : grupo.where,
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: limite + 1,
    select: { ...d.campos, id: true, createdAt: true, ...(grupo.doc in SEM_FAZENDA ? {} : { empresa_id: true }) },
  });
  const itens = linhas.slice(0, limite);
  return {
    itens: itens.map((/** @type {any} */ r) => ({ id: r.id, tipo_registro: grupo.doc, empresa_id: r.empresa_id ?? null, ...d.item(r) })),
    proximo_cursor: linhas.length > limite ? codificarCursor(itens[itens.length - 1]) : null,
  };
};
/** Cadastros da organização inteira, sem fazenda. */
const SEM_FAZENDA = Object.freeze({ Categoria: 1, TipoTarefa: 1, TipoAtividade: 1, ModeloProcesso: 1 });

/** O que trava, conforme o tipo do registro. @param {any} contexto @param {any} db @param {string} clienteId @param {string} entidade @param {string} id */
const conferir = async (contexto, db, clienteId, entidade, id) => {
  if (entidade === 'Empresa') {
    const r = await lerRegistro(db, 'empresa', clienteId, id);
    const { grupos, preso } = await gruposDaEmpresa(db, clienteId, id);
    return { nome: r.nome, rotulo: 'Fazenda', grupos, motivos: [], podeExcluir: !preso, soInativa: false };
  }
  const tipo = tipoComVinculos(entidade);
  if (tipo) {
    const r = await lerRegistro(db, tipo.modelo, clienteId, id);
    const grupos = await gruposDoCadastro(db, clienteId, entidade, r);
    return { nome: r[tipo.nome], rotulo: tipo.rotulo, grupos, motivos: [], podeExcluir: !tipo.soInativa && !grupos.some((g) => g.prende), soInativa: Boolean(tipo.soInativa) };
  }
  const lancamento = LANCAMENTOS_COM_VINCULOS[entidade];
  const r = await lerRegistro(db, lancamento.modelo, clienteId, id);
  const motivos = await lancamento.avaliar(contexto, r);
  return { nome: lancamento.nome(r) ?? null, rotulo: lancamento.rotulo, grupos: await gruposDoLancamento(db, clienteId, lancamento, r, motivos), motivos, podeExcluir: motivos.length === 0, soInativa: false };
};

/**
 * @param {any} contexto @param {{ entidade: string, id: string }} alvo
 * @param {{ grupo?: string, cursor?: string, limite?: number }} [filtro]
 */
export const listarVinculos = async (contexto, { entidade, id }, filtro = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const cursor = filtro.cursor ? decodificarCursor(filtro.cursor) : null;
  if (filtro.cursor && (!cursor || !filtro.grupo)) throw new AppError('REQUEST_VALIDATION_FAILED', 'cursor inválido', { details: { field: 'cursor', reason: 'cursor_invalido' } });
  const db = getPrismaClient();
  const aut = await carregarAutorizacao(contexto);
  if (!podeVerVinculos(aut, entidade)) throw acaoNaoPermitida({ tela: entidade, acao: 'visualizar' });
  const { nome, rotulo, grupos, motivos, podeExcluir, soInativa } = await conferir(contexto, db, auth.clienteId, entidade, id);

  const limite = Math.min(Math.max(Number(filtro.limite) || (filtro.grupo ? 50 : ITENS_POR_GRUPO), 1), 100);
  const pedidos = filtro.grupo ? grupos.filter((g) => g.chave === filtro.grupo) : grupos;
  const visiveis = [];
  for (const g of pedidos) {
    const detalhes = DOCUMENTOS[g.doc].ver(aut);
    const { itens, proximo_cursor } = detalhes ? await pagina(db, g, limite, cursor) : { itens: [], proximo_cursor: null };
    visiveis.push({ chave: g.chave, rotulo: g.rotulo, tipo_registro: g.doc, total: g.total, prende: g.prende, detalhes, itens, proximo_cursor });
  }
  // A frase da recusa cita número e nome do registro que prende: sem acesso ao módulo dele, fica só o código.
  const esconder = grupos.some((g) => !DOCUMENTOS[g.doc].ver(aut));
  return {
    entidade, id, nome: typeof nome === 'string' ? nome : null, rotulo,
    pode_excluir: podeExcluir,
    so_inativa: soInativa,
    total: grupos.reduce((n, g) => n + g.total, 0),
    total_que_prende: grupos.reduce((n, g) => n + (g.prende ? g.total : 0), 0),
    motivos: motivos.map((m) => ({ codigo: m.codigo, mensagem: esconder ? null : semOFinalDaRecusa(m.mensagem) })),
    grupos: visiveis,
  };
};
