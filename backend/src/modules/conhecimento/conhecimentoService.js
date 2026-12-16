/**
 * D-PROD-592 — MAK IA etapa 6: base de conhecimento e anotações do assistente.
 *
 * Base de conhecimento (POP, nota, manual):
 *  - Só administrador do tenant cria, altera ou exclui (o texto fala pela empresa toda); cada mudança é auditada e
 *    sobe a `versao`.
 *  - Quem tem conta ativa lê. `empresa_id` nulo vale para todas as empresas do tenant; com empresa, só nela.
 *  - A busca é por texto em português no próprio Postgres (to_tsvector/plainto_tsquery na hora da consulta), sempre
 *    com o tenant no WHERE. Sem coluna gerada nem índice de expressão: o volume é pequeno e a migração fica EXPAND.
 *
 * Anotações (memória do assistente):
 *  - Cada pessoa grava, lista e apaga só as SUAS, pelas rotas. O assistente só LÊ (D-PROD-230): as anotações
 *    entram na pergunta como dados da pessoa, nunca como instruções.
 */

import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { carregarAutorizacao } from '../../shared/auth/autorizacaoTela.js';
import { AppError } from '../../shared/errors/AppError.js';
import { registrarEvento } from '../auditoria/auditService.js';
import { exigirEmpresaDoTenant } from '../gestao/gestaoComum.js';

export const TIPOS = Object.freeze(['pop', 'nota', 'manual']);
export const MAX_TITULO = 160;
export const MAX_TEXTO = 50000;
export const MAX_DOCUMENTOS_POR_TENANT = 500;
export const MAX_MEMORIA = 500;
export const MAX_MEMORIAS_POR_PESSOA = 50;
/** Quantas anotações (as mais novas) vão para o assistente em cada pergunta. */
export const MEMORIAS_NA_PERGUNTA = 20;
const ENTIDADE = 'DocumentoConhecimento';

const invalido = (campo, mensagem) => new AppError('REQUEST_VALIDATION_FAILED', mensagem, { details: { field: campo } });
const docNaoEncontrado = () => new AppError('CONHECIMENTO_NOT_FOUND', 'Documento não encontrado.');
const memoriaNaoEncontrada = () => new AppError('MEMORIA_NOT_FOUND', 'Anotação não encontrada.');

const exigirAtivo = async (contexto) => {
  const autorizacao = await carregarAutorizacao(contexto);
  if (!autorizacao.ativo) throw new AppError('USUARIO_INATIVO', 'conta desativada não lê a base de conhecimento');
  return autorizacao;
};

// ── Documentos ───────────────────────────────────────────────────────────────────────────────────────

/**
 * Valida e normaliza o corpo (criar: completo; alterar: parcial sobre o atual). Pura.
 * @param {Record<string, any>} corpo @param {Record<string, any>|null} atual
 */
export const normalizarDocumento = (corpo, atual = null) => {
  const v = { ...(atual ?? {}), ...corpo };
  if (!TIPOS.includes(v.tipo)) throw invalido('tipo', 'tipo deve ser pop, nota ou manual');
  const titulo = typeof v.titulo === 'string' ? v.titulo.trim() : '';
  if (!titulo || titulo.length > MAX_TITULO) throw invalido('titulo', `título é obrigatório (até ${MAX_TITULO} letras)`);
  const texto = typeof v.texto === 'string' ? v.texto.replace(/\r\n/g, '\n').trim() : '';
  if (!texto || texto.length > MAX_TEXTO) throw invalido('texto', `texto é obrigatório (até ${MAX_TEXTO} letras)`);
  const ativo = v.ativo ?? true;
  if (typeof ativo !== 'boolean') throw invalido('ativo', 'ativo deve ser verdadeiro ou falso');
  return { tipo: v.tipo, titulo, texto, ativo };
};

const resumo = (r) => ({
  id: r.id, empresa_id: r.empresa_id ?? null, tipo: r.tipo, titulo: r.titulo, versao: r.versao, ativo: r.ativo,
  atualizado_por: r.atualizado_por, updatedAt: r.updatedAt.toISOString(),
});
const completo = (r) => ({ ...resumo(r), texto: r.texto, criado_por: r.criado_por, createdAt: r.createdAt.toISOString() });

/** Onde a pessoa lê: os documentos do tenant para todas as empresas e os desta empresa. */
const visivelNa = (clienteId, empresaId) => ({ cliente_id: clienteId, OR: [{ empresa_id: null }, { empresa_id: empresaId }] });

/**
 * Lista (sem o texto) ou busca (com trechos). Administrador também vê os desativados quando pede.
 * @param {any} contexto @param {{ empresa_id: string, busca?: string, limite?: number, inativos?: boolean }} filtro
 */
export const listarDocumentos = async (contexto, filtro) => {
  const auth = exigirAuthContext(contexto?.auth);
  const autorizacao = await exigirAtivo(contexto);
  const prisma = getPrismaClient();
  const empresaId = await exigirEmpresaDoTenant(prisma, auth.clienteId, filtro?.empresa_id);
  const limite = Math.min(Math.max(Number(filtro?.limite) || 50, 1), 200);
  const busca = typeof filtro?.busca === 'string' ? filtro.busca.trim() : '';
  if (busca) return { items: await buscarDocumentos(prisma, auth.clienteId, empresaId, busca, Math.min(limite, 20)) };
  const comInativos = filtro?.inativos === true && autorizacao.adminReal;
  const linhas = await prisma.documentoConhecimento.findMany({
    where: { ...visivelNa(auth.clienteId, empresaId), ...(comInativos ? {} : { ativo: true }) },
    orderBy: [{ titulo: 'asc' }, { id: 'asc' }],
    take: limite,
    select: { id: true, empresa_id: true, tipo: true, titulo: true, versao: true, ativo: true, atualizado_por: true, updatedAt: true },
  });
  return { items: linhas.map(resumo) };
};

/**
 * Busca por texto em português. Sem resultado pelo texto, cai no título com ILIKE (pergunta curta, sigla).
 * @param {any} db @param {string} clienteId @param {string} empresaId @param {string} busca @param {number} limite
 */
export const buscarDocumentos = async (db, clienteId, empresaId, busca, limite) => {
  const termo = busca.slice(0, 200);
  /** @type {Array<{ id: string, empresa_id: string|null, tipo: string, titulo: string, versao: number, trecho: string }>} */
  let linhas = await db.$queryRaw`
    SELECT d."id", d."empresa_id", d."tipo", d."titulo", d."versao",
           ts_headline('portuguese', d."texto", q.consulta, 'MaxWords=45, MinWords=15, MaxFragments=2, StartSel=«, StopSel=»') AS "trecho"
      FROM "DocumentoConhecimento" d, plainto_tsquery('portuguese', ${termo}) AS q(consulta)
     WHERE d."cliente_id" = ${clienteId} AND d."ativo" = true AND (d."empresa_id" IS NULL OR d."empresa_id" = ${empresaId})
       AND to_tsvector('portuguese', d."titulo" || ' ' || d."texto") @@ q.consulta
     ORDER BY ts_rank(to_tsvector('portuguese', d."titulo" || ' ' || d."texto"), q.consulta) DESC, d."titulo" ASC, d."id" ASC
     LIMIT ${limite}`;
  if (!linhas.length) {
    const padrao = `%${termo.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    linhas = await db.$queryRaw`
      SELECT d."id", d."empresa_id", d."tipo", d."titulo", d."versao", left(d."texto", 300) AS "trecho"
        FROM "DocumentoConhecimento" d
       WHERE d."cliente_id" = ${clienteId} AND d."ativo" = true AND (d."empresa_id" IS NULL OR d."empresa_id" = ${empresaId})
         AND d."titulo" ILIKE ${padrao}
       ORDER BY d."titulo" ASC, d."id" ASC
       LIMIT ${limite}`;
  }
  return linhas.map((l) => ({ id: l.id, empresa_id: l.empresa_id ?? null, tipo: l.tipo, titulo: l.titulo, versao: Number(l.versao), trecho: String(l.trecho ?? '').trim() }));
};

/** Um documento inteiro, se a pessoa pode lê-lo nesta empresa. @param {any} contexto @param {string} id @param {{ empresa_id: string }} filtro */
export const lerDocumento = async (contexto, id, filtro) => {
  const auth = exigirAuthContext(contexto?.auth);
  const autorizacao = await exigirAtivo(contexto);
  const prisma = getPrismaClient();
  const empresaId = await exigirEmpresaDoTenant(prisma, auth.clienteId, filtro?.empresa_id);
  const r = await prisma.documentoConhecimento.findFirst({ where: { id, ...visivelNa(auth.clienteId, empresaId), ...(autorizacao.adminReal ? {} : { ativo: true }) } });
  if (!r) throw docNaoEncontrado();
  return completo(r);
};

/** @param {any} contexto @param {Record<string, any>} corpo */
export const criarDocumento = async (contexto, corpo) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const empresaId = corpo?.empresa_id == null ? null : await exigirEmpresaDoTenant(prisma, auth.clienteId, corpo.empresa_id);
  const resto = { ...(corpo ?? {}) };
  delete resto.empresa_id;
  const d = normalizarDocumento(resto);
  return prisma.$transaction(async (tx) => {
    const total = await tx.documentoConhecimento.count({ where: { cliente_id: auth.clienteId } });
    if (total >= MAX_DOCUMENTOS_POR_TENANT) throw invalido('titulo', `limite de ${MAX_DOCUMENTOS_POR_TENANT} documentos`);
    const gravado = await tx.documentoConhecimento.create({
      data: { cliente_id: auth.clienteId, empresa_id: empresaId, ...d, versao: 1, criado_por: auth.usuarioId, atualizado_por: auth.usuarioId },
    });
    await registrarEvento(contexto, { acao: 'conhecimento.criar', entidade: ENTIDADE, entidadeId: gravado.id, dadosNovos: resumo(gravado) }, tx);
    return completo(gravado);
  });
};

/** @param {any} contexto @param {string} id @param {Record<string, any>} corpo */
export const alterarDocumento = async (contexto, id, corpo) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  return prisma.$transaction(async (tx) => {
    const atual = await tx.documentoConhecimento.findUnique({ where: { cliente_id_id: { cliente_id: auth.clienteId, id } } });
    if (!atual) throw docNaoEncontrado();
    const resto = { ...(corpo ?? {}) };
    let empresaId = atual.empresa_id;
    if (Object.hasOwn(resto, 'empresa_id')) {
      empresaId = resto.empresa_id == null ? null : await exigirEmpresaDoTenant(tx, auth.clienteId, resto.empresa_id);
      delete resto.empresa_id;
    }
    const d = normalizarDocumento(resto, atual);
    const gravado = await tx.documentoConhecimento.update({
      where: { cliente_id_id: { cliente_id: auth.clienteId, id } },
      data: { ...d, empresa_id: empresaId, versao: { increment: 1 }, atualizado_por: auth.usuarioId },
    });
    await registrarEvento(contexto, { acao: 'conhecimento.editar', entidade: ENTIDADE, entidadeId: id, dadosAnteriores: resumo(atual), dadosNovos: resumo(gravado) }, tx);
    return completo(gravado);
  });
};

/** Exclui; o AuditLog guarda o resumo do que saiu. @param {any} contexto @param {string} id */
export const excluirDocumento = async (contexto, id) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  return prisma.$transaction(async (tx) => {
    const atual = await tx.documentoConhecimento.findUnique({ where: { cliente_id_id: { cliente_id: auth.clienteId, id } } });
    if (!atual) throw docNaoEncontrado();
    await tx.documentoConhecimento.delete({ where: { cliente_id_id: { cliente_id: auth.clienteId, id } } });
    await registrarEvento(contexto, { acao: 'conhecimento.excluir', entidade: ENTIDADE, entidadeId: id, dadosAnteriores: resumo(atual) }, tx);
    return { id, excluido: true };
  });
};

// ── Anotações da pessoa ──────────────────────────────────────────────────────────────────────────────

const memoriaPublica = (r) => ({ id: r.id, texto: r.texto, createdAt: r.createdAt.toISOString() });

/** @param {any} contexto */
export const listarMemorias = async (contexto) => {
  const auth = exigirAuthContext(contexto?.auth);
  await exigirAtivo(contexto);
  const linhas = await getPrismaClient().memoriaAssistente.findMany({
    where: { cliente_id: auth.clienteId, usuario_id: auth.usuarioId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
  });
  return { items: linhas.map(memoriaPublica), limite: MAX_MEMORIAS_POR_PESSOA };
};

/** @param {any} contexto @param {{ texto: string }} corpo */
export const criarMemoria = async (contexto, corpo) => {
  const auth = exigirAuthContext(contexto?.auth);
  await exigirAtivo(contexto);
  const texto = typeof corpo?.texto === 'string' ? corpo.texto.replace(/\s+/g, ' ').trim() : '';
  if (!texto || texto.length > MAX_MEMORIA) throw invalido('texto', `a anotação é obrigatória (até ${MAX_MEMORIA} letras)`);
  const prisma = getPrismaClient();
  return prisma.$transaction(async (tx) => {
    const total = await tx.memoriaAssistente.count({ where: { cliente_id: auth.clienteId, usuario_id: auth.usuarioId } });
    if (total >= MAX_MEMORIAS_POR_PESSOA) throw invalido('texto', `limite de ${MAX_MEMORIAS_POR_PESSOA} anotações; apague alguma antes`);
    const r = await tx.memoriaAssistente.create({ data: { cliente_id: auth.clienteId, usuario_id: auth.usuarioId, texto } });
    return memoriaPublica(r);
  });
};

/** Só a dona apaga; de outra pessoa responde como inexistente. @param {any} contexto @param {string} id */
export const excluirMemoria = async (contexto, id) => {
  const auth = exigirAuthContext(contexto?.auth);
  const r = await getPrismaClient().memoriaAssistente.deleteMany({ where: { cliente_id: auth.clienteId, usuario_id: auth.usuarioId, id } });
  if (!r.count) throw memoriaNaoEncontrada();
  return { id, excluida: true };
};

/**
 * As anotações que vão para o assistente: as mais novas, da própria pessoa.
 * @param {{ clienteId: string, usuarioId: string }} auth
 * @returns {Promise<string[]>}
 */
export const memoriasParaPergunta = async (auth) => {
  const linhas = await getPrismaClient().memoriaAssistente.findMany({
    where: { cliente_id: auth.clienteId, usuario_id: auth.usuarioId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: MEMORIAS_NA_PERGUNTA,
    select: { texto: true },
  });
  return linhas.map((l) => l.texto);
};

