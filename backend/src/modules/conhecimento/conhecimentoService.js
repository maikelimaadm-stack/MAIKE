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
 * Vigência (D-PROD-627, MAK IA P4):
 *  - Cada documento tem situação (rascunho, publicado, revogado) e validade opcional (de, até). Quem lê, a busca e o
 *    chat só veem o publicado, ativo e dentro da validade; o administrador vê tudo na lista com `inativos`.
 *  - Publicar grava quem aprovou e quando. Publicar um documento que substitui outro revoga o outro na mesma transação.
 *    Revogado some da busca e da leitura, inclusive por id; o texto continua guardado e auditado.
 *  - O chat não guarda resumo dos documentos: cada pergunta busca de novo. Não há memória derivada a limpar.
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
import { guardarNaLixeira } from '../lixeira/lixeiraGuardar.js';

export const TIPOS = Object.freeze(['pop', 'nota', 'manual']);
/** D-PROD-627 (P4): situação do documento. Só o publicado e dentro da validade aparece para quem lê e para o chat. */
export const SITUACOES = Object.freeze(['rascunho', 'publicado', 'revogado']);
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
  const situacao = v.situacao ?? 'publicado';
  if (!SITUACOES.includes(situacao)) throw invalido('situacao', 'situação deve ser rascunho, publicado ou revogado');
  const data = (campo) => {
    const bruto = v[campo];
    if (bruto == null || bruto === '') return null;
    const d = bruto instanceof Date ? bruto : new Date(bruto);
    if (Number.isNaN(d.getTime())) throw invalido(campo, `${campo} deve ser uma data`);
    return d;
  };
  const vigente_de = data('vigente_de');
  const vigente_ate = data('vigente_ate');
  if (vigente_de && vigente_ate && vigente_ate <= vigente_de) throw invalido('vigente_ate', 'o fim da validade deve ser depois do começo');
  const substitui_id = v.substitui_id == null || v.substitui_id === '' ? null : String(v.substitui_id);
  if (substitui_id && (substitui_id.length > 64 || substitui_id === v.id)) throw invalido('substitui_id', 'documento substituído inválido');
  return { tipo: v.tipo, titulo, texto, ativo, situacao, vigente_de, vigente_ate, substitui_id };
};

/**
 * O documento vale agora para quem lê: ativo, publicado e dentro da validade. Pura.
 * @param {{ ativo: boolean, situacao?: string, vigente_de?: Date|null, vigente_ate?: Date|null }} d @param {Date} agora
 */
export const vigenteAgora = (d, agora) =>
  d.ativo && (d.situacao ?? 'publicado') === 'publicado' && (!d.vigente_de || d.vigente_de <= agora) && (!d.vigente_ate || d.vigente_ate > agora);

/** O mesmo filtro em Prisma. @param {Date} agora */
const vigenteNoBanco = (agora) => ({
  ativo: true,
  AND: [
    { OR: [{ situacao: null }, { situacao: 'publicado' }] },
    { OR: [{ vigente_de: null }, { vigente_de: { lte: agora } }] },
    { OR: [{ vigente_ate: null }, { vigente_ate: { gt: agora } }] },
  ],
});

/** A hora de agora (os testes fixam com MAIKE_TESTE_AGORA, como o resto do sistema). */
const agoraDoSistema = () => (process.env.NODE_ENV === 'test' && process.env.MAIKE_TESTE_AGORA ? new Date(process.env.MAIKE_TESTE_AGORA) : new Date());

const iso = (d) => (d ? new Date(d).toISOString() : null);
const resumo = (r) => ({
  id: r.id, empresa_id: r.empresa_id ?? null, tipo: r.tipo, titulo: r.titulo, versao: r.versao, ativo: r.ativo,
  situacao: r.situacao ?? 'publicado', vigente_de: iso(r.vigente_de), vigente_ate: iso(r.vigente_ate), substitui_id: r.substitui_id ?? null,
  aprovado_por: r.aprovado_por ?? null, aprovado_em: iso(r.aprovado_em), revogado_em: iso(r.revogado_em),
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
    where: { ...visivelNa(auth.clienteId, empresaId), ...(comInativos ? {} : vigenteNoBanco(agoraDoSistema())) },
    orderBy: [{ titulo: 'asc' }, { id: 'asc' }],
    take: limite,
    select: { id: true, empresa_id: true, tipo: true, titulo: true, versao: true, ativo: true, situacao: true, vigente_de: true, vigente_ate: true, substitui_id: true, aprovado_por: true, aprovado_em: true, revogado_em: true, atualizado_por: true, updatedAt: true },
  });
  return { items: linhas.map(resumo) };
};

/**
 * D-PROD-627: 'ou' (padrão) tenta QUALQUER palavra quando TODAS não acham nada; 'e' volta ao comportamento anterior
 * (só todas as palavras). Chave MAK_IA_BUSCA_LEXICA, para medir e reverter sem deploy de código.
 * @returns {'ou' | 'e'}
 */
export const modoDaBusca = (env = process.env) => (String(env.MAK_IA_BUSCA_LEXICA ?? '').trim().toLowerCase() === 'e' ? 'e' : 'ou');

/**
 * Busca por texto em português. Sem resultado pelo texto, cai no título com ILIKE (pergunta curta, sigla).
 * @param {any} db @param {string} clienteId @param {string} empresaId @param {string} busca @param {number} limite
 */
export const buscarDocumentos = async (db, clienteId, empresaId, busca, limite) => {
  const termo = busca.slice(0, 200);
  const agora = agoraDoSistema();
  /** @type {Array<{ id: string, empresa_id: string|null, tipo: string, titulo: string, versao: number, trecho: string }>} */
  let linhas = await db.$queryRaw`
    SELECT d."id", d."empresa_id", d."tipo", d."titulo", d."versao",
           ts_headline('portuguese', d."texto", q.consulta, 'MaxWords=45, MinWords=15, MaxFragments=2, StartSel=«, StopSel=»') AS "trecho"
      FROM "DocumentoConhecimento" d, plainto_tsquery('portuguese', ${termo}) AS q(consulta)
     WHERE d."cliente_id" = ${clienteId} AND d."ativo" = true AND coalesce(d."situacao", 'publicado') = 'publicado'
       AND (d."vigente_de" IS NULL OR d."vigente_de" <= ${agora}) AND (d."vigente_ate" IS NULL OR d."vigente_ate" > ${agora})
       AND (d."empresa_id" IS NULL OR d."empresa_id" = ${empresaId})
       AND to_tsvector('portuguese', d."titulo" || ' ' || d."texto") @@ q.consulta
     ORDER BY ts_rank(to_tsvector('portuguese', d."titulo" || ' ' || d."texto"), q.consulta) DESC, d."titulo" ASC, d."id" ASC
     LIMIT ${limite}`;
  if (!linhas.length && modoDaBusca() === 'ou') {
    // D-PROD-627: pergunta natural tem palavras que o documento não usa ("como eu faço…"): sem resultado com TODAS as
    // palavras, tenta com QUALQUER uma delas e ordena pela relevância (só léxico, sem IA).
    linhas = await db.$queryRaw`
      SELECT d."id", d."empresa_id", d."tipo", d."titulo", d."versao",
             ts_headline('portuguese', d."texto", q.consulta, 'MaxWords=45, MinWords=15, MaxFragments=2, StartSel=«, StopSel=»') AS "trecho"
        FROM "DocumentoConhecimento" d,
             (SELECT NULLIF(replace(plainto_tsquery('portuguese', ${termo})::text, ' & ', ' | '), '')::tsquery AS consulta) AS q
       WHERE q.consulta IS NOT NULL AND d."cliente_id" = ${clienteId} AND d."ativo" = true AND coalesce(d."situacao", 'publicado') = 'publicado'
         AND (d."vigente_de" IS NULL OR d."vigente_de" <= ${agora}) AND (d."vigente_ate" IS NULL OR d."vigente_ate" > ${agora})
         AND (d."empresa_id" IS NULL OR d."empresa_id" = ${empresaId})
         AND to_tsvector('portuguese', d."titulo" || ' ' || d."texto") @@ q.consulta
       ORDER BY ts_rank_cd(setweight(to_tsvector('portuguese', d."titulo"), 'A') || to_tsvector('portuguese', d."texto"), q.consulta) DESC, d."titulo" ASC, d."id" ASC
       LIMIT ${limite}`;
  }
  if (!linhas.length) {
    const padrao = `%${termo.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
    linhas = await db.$queryRaw`
      SELECT d."id", d."empresa_id", d."tipo", d."titulo", d."versao", left(d."texto", 300) AS "trecho"
        FROM "DocumentoConhecimento" d
       WHERE d."cliente_id" = ${clienteId} AND d."ativo" = true AND coalesce(d."situacao", 'publicado') = 'publicado'
         AND (d."vigente_de" IS NULL OR d."vigente_de" <= ${agora}) AND (d."vigente_ate" IS NULL OR d."vigente_ate" > ${agora})
         AND (d."empresa_id" IS NULL OR d."empresa_id" = ${empresaId})
         AND d."titulo" ILIKE ${padrao}
       ORDER BY d."titulo" ASC, d."id" ASC
       LIMIT ${limite}`;
  }
  return linhas.map((l) => ({ id: l.id, empresa_id: l.empresa_id ?? null, tipo: l.tipo, titulo: l.titulo, versao: Number(l.versao), trecho: String(l.trecho ?? '').trim() }));
};

/**
 * Um documento inteiro, se a pessoa pode lê-lo nesta empresa. Quem não é administrador, e o chat sempre
 * (`somenteVigente`), só lê o publicado e válido; o administrador lê qualquer um pela tela de gestão.
 * @param {any} contexto @param {string} id @param {{ empresa_id: string, somenteVigente?: boolean }} filtro
 */
export const lerDocumento = async (contexto, id, filtro) => {
  const auth = exigirAuthContext(contexto?.auth);
  const autorizacao = await exigirAtivo(contexto);
  const prisma = getPrismaClient();
  const empresaId = await exigirEmpresaDoTenant(prisma, auth.clienteId, filtro?.empresa_id);
  const r = await prisma.documentoConhecimento.findFirst({ where: { id, ...visivelNa(auth.clienteId, empresaId), ...(autorizacao.adminReal && filtro?.somenteVigente !== true ? {} : vigenteNoBanco(agoraDoSistema())) } });
  if (!r) throw docNaoEncontrado();
  return completo(r);
};

/**
 * D-PROD-627: o que muda junto com a situação. Publicar grava quem aprovou e, se o documento substitui outro, revoga o
 * outro (só do mesmo tenant, auditado). Revogar grava quando. Voltar a rascunho limpa a aprovação.
 * @param {any} tx @param {any} contexto @param {{ clienteId: string, usuarioId: string }} auth
 * @param {Record<string, any>|null} atual @param {ReturnType<typeof normalizarDocumento>} d
 */
const efeitosDaSituacao = async (tx, contexto, auth, atual, d) => {
  const agora = agoraDoSistema();
  const extra = {};
  if (d.substitui_id) {
    const outro = await tx.documentoConhecimento.findUnique({ where: { cliente_id_id: { cliente_id: auth.clienteId, id: d.substitui_id } } });
    if (!outro || outro.id === atual?.id) throw invalido('substitui_id', 'documento substituído não encontrado');
  }
  const mudouSituacao = (atual?.situacao ?? null) !== d.situacao;
  if (d.situacao === 'publicado' && mudouSituacao) Object.assign(extra, { aprovado_por: auth.usuarioId, aprovado_em: agora, revogado_em: null });
  if (d.situacao === 'rascunho' && mudouSituacao) Object.assign(extra, { aprovado_por: null, aprovado_em: null, revogado_em: null });
  if (d.situacao === 'revogado' && mudouSituacao) Object.assign(extra, { revogado_em: agora });
  if (d.situacao === 'publicado' && d.substitui_id) {
    const outro = await tx.documentoConhecimento.findUnique({ where: { cliente_id_id: { cliente_id: auth.clienteId, id: d.substitui_id } } });
    if (outro && outro.situacao !== 'revogado') {
      const revogado = await tx.documentoConhecimento.update({
        where: { cliente_id_id: { cliente_id: auth.clienteId, id: outro.id } },
        data: { situacao: 'revogado', revogado_em: agora, versao: { increment: 1 }, atualizado_por: auth.usuarioId },
      });
      await registrarEvento(contexto, { acao: 'conhecimento.revogar', entidade: ENTIDADE, entidadeId: outro.id, dadosAnteriores: resumo(outro), dadosNovos: resumo(revogado) }, tx);
    }
  }
  return extra;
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
      data: { cliente_id: auth.clienteId, empresa_id: empresaId, ...d, ...(await efeitosDaSituacao(tx, contexto, auth, null, d)), versao: 1, criado_por: auth.usuarioId, atualizado_por: auth.usuarioId },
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
      data: { ...d, ...(await efeitosDaSituacao(tx, contexto, auth, atual, d)), empresa_id: empresaId, versao: { increment: 1 }, atualizado_por: auth.usuarioId },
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
    await guardarNaLixeira(contexto, tx, { entidade: ENTIDADE, id });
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

