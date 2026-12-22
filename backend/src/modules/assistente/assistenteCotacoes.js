/**
 * MAK IA P9 (D-PROD-632) — cotações por canal, com consentimento, aprovação, outbox, deduplicação e correlação de
 * resposta. Desligado por padrão e, nesta etapa, SÓ o canal `sandbox` entrega (recibo simulado). WhatsApp e e-mail
 * existem como canais, mas respondem "indisponível" até ganharem integração e autorização próprias.
 *
 * Regras (05_Operacao, "Cotações"; 04_Voz_e_Tarefas, "Áudio avulso e WhatsApp"):
 * - Pedido com itens, unidade e validade; uma minuta por fornecedor, sem citar concorrentes.
 * - Nada sai sem aprovação da pessoa que criou (um `operation_id` por aprovação; repetir não envia de novo).
 * - Só envia para fornecedor ativo, da empresa, com consentimento vigente no canal e canal armado (`MAK_IA_CANAIS`).
 * - Outbox append-only: um envio por fornecedor e cotação; `enviando` é gravado antes de chamar o canal; falha depois
 *   disso vira `incerto` e NUNCA é reenviado sozinho (revisão). Canal indisponível deixa o envio pendente e mostra as
 *   alternativas com consentimento.
 * - Resposta casada pela referência (no texto ou na mensagem citada) e pelo fornecedor do envio; resposta repetida não
 *   duplica; preço, prazo, frete e impostos extraídos; o ambíguo vai para revisão; instruções dentro da resposta são
 *   ignoradas. Nenhuma resposta vira compra.
 * - Registro no AuditLog (entidades `AssistenteCotacao` e `CotacaoConsentimento`). Sem migração.
 */

import { createHash, randomUUID } from 'node:crypto';

import { getPrismaClient } from '../../database/prismaClient.js';
import { AppError } from '../../shared/errors/AppError.js';
import { ORIGENS } from '../../shared/request/origemDaRequisicao.js';
import { exigirEmpresaDoTenant, travarEscopo } from '../gestao/gestaoComum.js';

export const ENTIDADE_COTACAO = 'AssistenteCotacao';
export const ENTIDADE_CONSENTIMENTO = 'CotacaoConsentimento';
export const ACOES_COTACAO = Object.freeze({
  criada: 'cotacao.criada',
  aprovada: 'cotacao.aprovada',
  envio: 'cotacao.envio',
  resposta: 'cotacao.resposta',
});
export const ACOES_CONSENTIMENTO = Object.freeze({ aceito: 'consentimento.aceito', revogado: 'consentimento.revogado' });
export const CANAIS = Object.freeze(['sandbox', 'whatsapp', 'email']);
export const MAX_FORNECEDORES = 10;
export const MAX_ITENS = 20;

const ligado = () => String(process.env.MAK_IA_COTACOES_ENABLED ?? '').trim() === 'true';
/** Canais armados (entregam). Padrão: nenhum. */
export const canaisArmados = () =>
  new Set(
    String(process.env.MAK_IA_CANAIS ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter((c) => CANAIS.includes(c)),
  );

const desligado = () => new AppError('ASSISTENTE_COTACOES_DESLIGADAS', 'as cotações pelo assistente não estão ligadas neste servidor');
const naoEncontrada = () => new AppError('ASSISTENTE_COTACAO_NOT_FOUND', 'cotação não encontrada');
const invalido = (campo, msg) => new AppError('REQUEST_VALIDATION_FAILED', msg, { details: { field: campo } });

export class CanalIndisponivel extends Error {}

/** Adaptadores. Só o sandbox entrega nesta etapa. @type {Record<string, (envio: any, minuta: string) => Promise<{ recibo: string }>>} */
const ADAPTADORES_PADRAO = {
  sandbox: async (envio) => ({ recibo: `sbx_${createHash('sha256').update(envio.envio_id).digest('hex').slice(0, 16)}` }),
  whatsapp: async () => {
    throw new CanalIndisponivel('whatsapp sem integração');
  },
  email: async () => {
    throw new CanalIndisponivel('email sem integração');
  },
};
/** @type {Record<string, any>} */
let adaptadores = { ...ADAPTADORES_PADRAO };
/** Só testes: troca o adaptador de um canal (`null` volta ao padrão). */
export const definirAdaptadorCanal = (canal, fn) => {
  adaptadores = { ...adaptadores, [canal]: fn ?? ADAPTADORES_PADRAO[/** @type {keyof typeof ADAPTADORES_PADRAO} */ (canal)] };
};

/** @param {string} clienteId @param {string|null} usuarioId @param {string} entidade @param {string} id @param {string} acao @param {any} dados */
const linha = (clienteId, usuarioId, entidade, id, acao, dados) => ({
  cliente_id: clienteId,
  usuario_id: usuarioId,
  acao,
  entidade,
  entidade_id: id,
  dados_anteriores: null,
  dados_novos: dados,
  request_id: 'assistente-cotacao',
  origem: ORIGENS.IA,
});

const SELECIONA = { acao: true, usuario_id: true, dados_novos: true, createdAt: true, id: true };

/** @param {any} db @param {string} clienteId @param {string} cotacaoId */
const linhasDa = (db, clienteId, cotacaoId) =>
  db.auditLog.findMany({ where: { cliente_id: clienteId, entidade: ENTIDADE_COTACAO, entidade_id: cotacaoId }, select: SELECIONA, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] });

/**
 * Estado da cotação a partir do registro (pura).
 * @param {Array<{ acao: string, usuario_id: string|null, dados_novos: any, createdAt: Date }>} linhas
 */
export const estadoDaCotacao = (linhas) => {
  const criada = linhas.find((l) => l.acao === ACOES_COTACAO.criada);
  if (!criada) return null;
  /** @type {Map<string, any>} */
  const envios = new Map();
  /** @type {any[]} */
  const respostas = [];
  let aprovada = null;
  for (const l of linhas) {
    const d = l.dados_novos ?? {};
    if (l.acao === ACOES_COTACAO.aprovada && !aprovada) aprovada = { operation_id: d.operation_id, em: l.createdAt };
    if (l.acao === ACOES_COTACAO.envio) envios.set(d.envio_id, { ...(envios.get(d.envio_id) ?? {}), ...d, atualizado: l.createdAt });
    if (l.acao === ACOES_COTACAO.resposta) respostas.push({ ...d, em: l.createdAt });
  }
  return { dono: criada.usuario_id, ...criada.dados_novos, aprovada, envios: [...envios.values()], respostas };
};

/** Minuta de um fornecedor: só os dados dele (nunca nomes de concorrentes). @param {any} c @param {{ nome: string }} f @param {string} referencia */
export const minutaPara = (c, f, referencia) =>
  [
    `Olá, ${f.nome}.`,
    `Pedimos cotação (ref. ${referencia}), válida até ${c.validade}:`,
    ...c.itens.map((/** @type {any} */ i) => `- ${i.quantidade} ${i.unidade} de ${i.descricao}`),
    'Por favor informe preço, prazo de entrega, frete e impostos, respondendo esta mensagem com a referência.',
  ].join('\n');

/** @param {any} contexto */
const quem = (contexto) => ({ clienteId: contexto.auth.clienteId, usuarioId: contexto.auth.usuarioId });

/** Consentimento vigente (o último registro vale). @param {any} db @param {string} clienteId @param {string} fornecedorId @param {string} canal */
const consentimentoVigente = async (db, clienteId, fornecedorId, canal) => {
  const ultimo = await db.auditLog.findFirst({
    where: { cliente_id: clienteId, entidade: ENTIDADE_CONSENTIMENTO, entidade_id: `${fornecedorId}|${canal}` },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    select: { acao: true },
  });
  return ultimo?.acao === ACOES_CONSENTIMENTO.aceito;
};

/**
 * Registra (ou revoga) o consentimento de um fornecedor para receber por um canal.
 * @param {any} contexto @param {{ empresa_id: string, fornecedor_id: string, canal: string, aceito: boolean }} e
 */
export const registrarConsentimento = async (contexto, e) => {
  if (!ligado()) throw desligado();
  const { clienteId, usuarioId } = quem(contexto);
  if (!CANAIS.includes(e.canal)) throw invalido('canal', 'canal desconhecido');
  const prisma = getPrismaClient();
  const empresaId = await exigirEmpresaDoTenant(prisma, clienteId, e.empresa_id);
  const f = await prisma.fornecedor.findFirst({ where: { cliente_id: clienteId, empresa_id: empresaId, id: e.fornecedor_id }, select: { id: true } });
  if (!f) throw invalido('fornecedor_id', 'fornecedor não encontrado nesta empresa');
  await prisma.auditLog.create({
    data: linha(clienteId, usuarioId, ENTIDADE_CONSENTIMENTO, `${f.id}|${e.canal}`, e.aceito ? ACOES_CONSENTIMENTO.aceito : ACOES_CONSENTIMENTO.revogado, { empresa_id: empresaId, canal: e.canal }),
  });
  return { fornecedor_id: f.id, canal: e.canal, aceito: !!e.aceito };
};

/**
 * Cria o pedido e as minutas. Nada é enviado.
 * @param {any} contexto
 * @param {{ empresa_id: string, titulo: string, validade: string, canal: string, itens: Array<{ descricao: string, quantidade: number, unidade: string }>, fornecedores: string[] }} e
 */
export const criarCotacao = async (contexto, e) => {
  if (!ligado()) throw desligado();
  const { clienteId, usuarioId } = quem(contexto);
  if (!CANAIS.includes(e.canal)) throw invalido('canal', 'canal desconhecido');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(e.validade))) throw invalido('validade', 'validade no formato AAAA-MM-DD');
  if (!Array.isArray(e.itens) || !e.itens.length || e.itens.length > MAX_ITENS) throw invalido('itens', `de 1 a ${MAX_ITENS} itens`);
  const ids = [...new Set((e.fornecedores ?? []).map(String))];
  if (!ids.length || ids.length > MAX_FORNECEDORES) throw invalido('fornecedores', `de 1 a ${MAX_FORNECEDORES} fornecedores`);
  const prisma = getPrismaClient();
  const empresaId = await exigirEmpresaDoTenant(prisma, clienteId, e.empresa_id);
  const lista = await prisma.fornecedor.findMany({ where: { cliente_id: clienteId, empresa_id: empresaId, id: { in: ids }, ativo: true }, select: { id: true, nome: true } });
  if (lista.length !== ids.length) throw invalido('fornecedores', 'fornecedor não encontrado ou inativo nesta empresa');
  const id = randomUUID();
  const dados = {
    empresa_id: empresaId,
    titulo: String(e.titulo).slice(0, 200),
    validade: e.validade,
    canal: e.canal,
    itens: e.itens.map((i) => ({ descricao: String(i.descricao).slice(0, 200), quantidade: Number(i.quantidade), unidade: String(i.unidade).slice(0, 20) })),
    fornecedores: ids.map((fid) => ({ id: fid, nome: /** @type {any} */ (lista.find((f) => f.id === fid)).nome })),
  };
  await prisma.auditLog.create({ data: linha(clienteId, usuarioId, ENTIDADE_COTACAO, id, ACOES_COTACAO.criada, dados) });
  return {
    id,
    minutas: dados.fornecedores.map((f, n) => ({ fornecedor_id: f.id, referencia: referenciaDe(id, n + 1), texto: minutaPara(dados, f, referenciaDe(id, n + 1)) })),
  };
};

/** @param {string} id @param {number} n */
export const referenciaDe = (id, n) => `COT-${id.replace(/-/g, '').slice(0, 8)}-${n}`;

/**
 * Aprova: põe um envio por fornecedor na outbox e tenta entregar. Repetir com o mesmo operation_id não envia de novo;
 * outro operation_id numa cotação já aprovada é recusado.
 * @param {any} contexto @param {string} cotacaoId @param {{ operation_id: string }} e
 */
export const aprovarCotacao = async (contexto, cotacaoId, e) => {
  if (!ligado()) throw desligado();
  const { clienteId, usuarioId } = quem(contexto);
  const prisma = getPrismaClient();
  await prisma.$transaction(async (tx) => {
    await travarEscopo(tx, `assistente-cotacao|${clienteId}|${cotacaoId}`);
    const c = estadoDaCotacao(await linhasDa(tx, clienteId, cotacaoId));
    if (!c || c.dono !== usuarioId) throw naoEncontrada();
    if (c.aprovada) {
      if (c.aprovada.operation_id === e.operation_id) return;
      throw new AppError('ASSISTENTE_COTACAO_JA_APROVADA', 'esta cotação já foi aprovada');
    }
    await tx.auditLog.create({ data: linha(clienteId, usuarioId, ENTIDADE_COTACAO, cotacaoId, ACOES_COTACAO.aprovada, { operation_id: e.operation_id }) });
    for (const [n, f] of c.fornecedores.entries()) {
      await tx.auditLog.create({
        data: linha(clienteId, usuarioId, ENTIDADE_COTACAO, cotacaoId, ACOES_COTACAO.envio, {
          envio_id: randomUUID(),
          fornecedor_id: f.id,
          canal: c.canal,
          referencia: referenciaDe(cotacaoId, n + 1),
          estado: 'pendente',
        }),
      });
    }
  });
  await entregarPendentes(clienteId, cotacaoId);
  return verCotacao(contexto, cotacaoId);
};

/**
 * Entrega os envios pendentes de uma cotação (também roda pelo agendador). `enviando` é gravado sob trava antes de chamar
 * o canal; quem chega depois não envia de novo.
 * @param {string} clienteId @param {string} cotacaoId
 */
export const entregarPendentes = async (clienteId, cotacaoId) => {
  const prisma = getPrismaClient();
  const armados = canaisArmados();
  /** @type {Array<{ envio: any, minuta: string }>} */
  const aEnviar = [];
  await prisma.$transaction(async (tx) => {
    await travarEscopo(tx, `assistente-cotacao|${clienteId}|${cotacaoId}`);
    const c = estadoDaCotacao(await linhasDa(tx, clienteId, cotacaoId));
    if (!c?.aprovada) return;
    for (const envio of c.envios.filter((x) => x.estado === 'pendente')) {
      const f = c.fornecedores.find((/** @type {any} */ x) => x.id === envio.fornecedor_id);
      const ativo = await tx.fornecedor.findFirst({ where: { cliente_id: clienteId, id: envio.fornecedor_id, ativo: true }, select: { id: true } });
      const consentido = await consentimentoVigente(tx, clienteId, envio.fornecedor_id, envio.canal);
      /** @type {string|null} */
      let motivo = null;
      if (!ativo) motivo = 'fornecedor_inativo';
      else if (!consentido) motivo = 'sem_consentimento';
      else if (!armados.has(envio.canal)) motivo = 'canal_desarmado';
      if (motivo) {
        if (envio.motivo !== motivo) {
          await tx.auditLog.create({ data: linha(clienteId, null, ENTIDADE_COTACAO, cotacaoId, ACOES_COTACAO.envio, { envio_id: envio.envio_id, estado: 'pendente', motivo }) });
        }
        continue;
      }
      await tx.auditLog.create({ data: linha(clienteId, null, ENTIDADE_COTACAO, cotacaoId, ACOES_COTACAO.envio, { envio_id: envio.envio_id, estado: 'enviando', motivo: null }) });
      aEnviar.push({ envio, minuta: minutaPara(c, f, envio.referencia) });
    }
  });
  for (const { envio, minuta } of aEnviar) {
    /** @type {any} */
    let fim;
    try {
      const r = await adaptadores[envio.canal](envio, minuta);
      fim = { estado: 'enviado', recibo: String(r?.recibo ?? '').slice(0, 128) || null };
    } catch (erro) {
      // Indisponível antes de sair: volta a pendente (pode ir por outro canal). Qualquer outra falha: incerto (revisão).
      fim = erro instanceof CanalIndisponivel ? { estado: 'pendente', motivo: 'canal_indisponivel' } : { estado: 'incerto', motivo: 'falha_no_envio' };
    }
    await prisma.auditLog.create({ data: linha(clienteId, null, ENTIDADE_COTACAO, cotacaoId, ACOES_COTACAO.envio, { envio_id: envio.envio_id, ...fim }) });
  }
  return { tentados: aEnviar.length };
};

/**
 * Troca o canal de um envio que não saiu (pendente). Enviado, enviando ou incerto não troca (risco de duplicar).
 * @param {any} contexto @param {string} cotacaoId @param {string} envioId @param {{ canal: string }} e
 */
export const trocarCanal = async (contexto, cotacaoId, envioId, e) => {
  if (!ligado()) throw desligado();
  const { clienteId, usuarioId } = quem(contexto);
  if (!CANAIS.includes(e.canal)) throw invalido('canal', 'canal desconhecido');
  const prisma = getPrismaClient();
  await prisma.$transaction(async (tx) => {
    await travarEscopo(tx, `assistente-cotacao|${clienteId}|${cotacaoId}`);
    const c = estadoDaCotacao(await linhasDa(tx, clienteId, cotacaoId));
    if (!c || c.dono !== usuarioId) throw naoEncontrada();
    const envio = c.envios.find((x) => x.envio_id === envioId);
    if (!envio) throw naoEncontrada();
    if (envio.estado !== 'pendente') {
      throw new AppError('ASSISTENTE_COTACAO_ENVIO_NAO_PENDENTE', 'este envio já saiu ou está em revisão; trocar o canal poderia duplicar a mensagem', { details: { estado: envio.estado } });
    }
    if (!(await consentimentoVigente(tx, clienteId, envio.fornecedor_id, e.canal))) throw new AppError('ASSISTENTE_COTACAO_SEM_CONSENTIMENTO', 'o fornecedor não consentiu receber por este canal');
    await tx.auditLog.create({ data: linha(clienteId, usuarioId, ENTIDADE_COTACAO, cotacaoId, ACOES_COTACAO.envio, { envio_id: envioId, canal: e.canal, motivo: null }) });
  });
  await entregarPendentes(clienteId, cotacaoId);
  return verCotacao(contexto, cotacaoId);
};

const REF = /COT-[0-9a-f]{8}-\d{1,2}/i;
const INSTRUCAO = /\b(ignore|desconsidere|aprove|aprovar|feche a compra|fechar a compra|confirme o pedido|pague|pagar|transfira|deposite|mude a conta|nova conta)\b/i;

/**
 * Extrai os campos de uma resposta (pura). Ambíguo vai para `revisar`.
 * @param {string} texto
 */
export const extrairCampos = (texto) => {
  const t = String(texto ?? '');
  /** @type {string[]} */
  const revisar = [];
  const precos = [...t.matchAll(/R\$\s*([\d.]+,\d{2}|\d+(?:[.,]\d{1,2})?)/g)].map((m) => Number(m[1].replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.')));
  const unicos = [...new Set(precos.filter((p) => Number.isFinite(p)))];
  if (unicos.length !== 1) revisar.push('preco');
  const prazos = [...t.matchAll(/(\d{1,3})\s*dias?/gi)].map((m) => Number(m[1]));
  if ([...new Set(prazos)].length !== 1) revisar.push('prazo');
  let frete = null;
  if (/\bCIF\b|frete (?:incluso|gr[aá]tis|por nossa conta)/i.test(t)) frete = 'incluso';
  else if (/\bFOB\b|frete (?:por sua conta|à parte|a parte|cobrado)/i.test(t)) frete = 'a_parte';
  else revisar.push('frete');
  let impostos = null;
  if (/com impostos|impostos inclusos|já com icms/i.test(t)) impostos = 'inclusos';
  else if (/sem impostos|\+\s*impostos|impostos à parte/i.test(t)) impostos = 'a_parte';
  else revisar.push('impostos');
  return {
    campos: { preco: unicos.length === 1 ? unicos[0] : null, prazo_dias: [...new Set(prazos)].length === 1 ? prazos[0] : null, frete, impostos },
    revisar,
    instrucao_ignorada: INSTRUCAO.test(t),
  };
};

/**
 * Resposta recebida (sandbox: registrada por quem está logado; o webhook real virá com assinatura). Casada pela
 * referência no texto ou na mensagem citada, e pelo fornecedor do envio.
 * @param {any} contexto @param {{ empresa_id: string, texto: string, citada?: string, fornecedor_id?: string }} e
 */
export const registrarResposta = async (contexto, e) => {
  if (!ligado()) throw desligado();
  const { clienteId, usuarioId } = quem(contexto);
  const prisma = getPrismaClient();
  await exigirEmpresaDoTenant(prisma, clienteId, e.empresa_id);
  const ref = (REF.exec(String(e.texto)) ?? REF.exec(String(e.citada ?? '')))?.[0]?.toUpperCase();
  if (!ref) throw new AppError('ASSISTENTE_COTACAO_SEM_REFERENCIA', 'não achei a referência da cotação na resposta nem na mensagem citada; associe manualmente');
  const prefixo = ref.slice(4, 12).toLowerCase();
  const candidatas = await prisma.auditLog.findMany({
    where: { cliente_id: clienteId, entidade: ENTIDADE_COTACAO, acao: ACOES_COTACAO.criada, entidade_id: { startsWith: `${prefixo.slice(0, 8)}` } },
    select: { entidade_id: true },
  });
  const cotacaoId = candidatas.map((x) => x.entidade_id).find((id) => id && referenciaDe(id, 1).slice(0, 12).toUpperCase() === ref.slice(0, 12));
  if (!cotacaoId) throw naoEncontrada();
  const hash = createHash('sha256').update(String(e.texto)).digest('hex');
  return prisma.$transaction(async (tx) => {
    await travarEscopo(tx, `assistente-cotacao|${clienteId}|${cotacaoId}`);
    const c = estadoDaCotacao(await linhasDa(tx, clienteId, cotacaoId));
    if (!c || c.empresa_id !== e.empresa_id) throw naoEncontrada();
    const envio = c.envios.find((x) => x.referencia.toUpperCase() === ref);
    if (!envio || envio.estado !== 'enviado') throw new AppError('ASSISTENTE_COTACAO_SEM_REFERENCIA', 'a referência não corresponde a um envio feito');
    if (e.fornecedor_id && e.fornecedor_id !== envio.fornecedor_id) {
      throw new AppError('ASSISTENTE_COTACAO_FORNECEDOR_DIVERGENTE', 'a resposta veio de outro fornecedor que não o desta referência; revise antes de associar');
    }
    const repetida = c.respostas.find((r) => r.envio_id === envio.envio_id && r.hash === hash);
    if (repetida) return { cotacao_id: cotacaoId, envio_id: envio.envio_id, repetida: true, ...repetida };
    const extraido = extrairCampos(e.texto);
    const dados = { envio_id: envio.envio_id, fornecedor_id: envio.fornecedor_id, hash, ...extraido };
    await tx.auditLog.create({ data: linha(clienteId, usuarioId, ENTIDADE_COTACAO, cotacaoId, ACOES_COTACAO.resposta, dados) });
    return { cotacao_id: cotacaoId, repetida: false, ...dados };
  });
};

/**
 * Situação da cotação para a dona: envios (com alternativas de canal quando pendente) e respostas lado a lado.
 * Nunca há compra: `compra_automatica` é sempre falso.
 * @param {any} contexto @param {string} cotacaoId
 */
export const verCotacao = async (contexto, cotacaoId) => {
  if (!ligado()) throw desligado();
  const { clienteId, usuarioId } = quem(contexto);
  const prisma = getPrismaClient();
  const c = estadoDaCotacao(await linhasDa(prisma, clienteId, cotacaoId));
  if (!c || c.dono !== usuarioId) throw naoEncontrada();
  const armados = canaisArmados();
  const envios = [];
  for (const x of c.envios) {
    const alternativas = [];
    if (x.estado === 'pendente') {
      for (const canal of CANAIS) if (canal !== x.canal && armados.has(canal) && (await consentimentoVigente(prisma, clienteId, x.fornecedor_id, canal))) alternativas.push(canal);
    }
    envios.push({ envio_id: x.envio_id, fornecedor_id: x.fornecedor_id, canal: x.canal, referencia: x.referencia, estado: x.estado, motivo: x.motivo ?? null, recibo: x.recibo ?? null, alternativas });
  }
  return {
    id: cotacaoId,
    titulo: c.titulo,
    validade: c.validade,
    aprovada: !!c.aprovada,
    envios,
    respostas: c.respostas.map((r) => ({ envio_id: r.envio_id, fornecedor_id: r.fornecedor_id, campos: r.campos, revisar: r.revisar, instrucao_ignorada: r.instrucao_ignorada })),
    compra_automatica: false,
  };
};

/**
 * Agendador: tenta de novo os envios pendentes das cotações aprovadas nas últimas 72 h. Incertos ficam para revisão.
 */
export const entregarTodasPendentes = async () => {
  if (!ligado()) return { tentados: 0 };
  const prisma = getPrismaClient();
  const aprovadas = await prisma.auditLog.findMany({
    where: { entidade: ENTIDADE_COTACAO, acao: ACOES_COTACAO.aprovada, createdAt: { gte: new Date(Date.now() - 72 * 3600_000) } },
    select: { cliente_id: true, entidade_id: true },
  });
  let tentados = 0;
  for (const a of aprovadas) if (a.entidade_id) tentados += (await entregarPendentes(a.cliente_id, a.entidade_id)).tentados;
  return { tentados };
};
