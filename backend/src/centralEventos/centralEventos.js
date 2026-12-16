/**
 * Central de eventos do sistema — MAK IA etapa 3 (D-PROD-588).
 *
 * Um evento é um fato que um módulo declarou no catálogo (`eventos`) e que a operação de origem já grava
 * na `AuditLog`, NA MESMA TRANSAÇÃO do lançamento (`registrarEvento(contexto, …, tx)`; falha de auditoria
 * derruba o lançamento). Por isso a central não grava nada nem precisa de tabela nova: ela LÊ a auditoria
 * pelo mapa do catálogo (tipo do evento ↔ entidade + ação de auditoria da operação de origem). É a "caixa de
 * saída" transacional que o chat (etapa 4) e as automações (etapa 5) vão consumir.
 *
 * Regras:
 *  - Sessão (R11): cliente vem do token; a empresa é conferida no tenant; a permissão é relida do banco.
 *  - Um tipo de evento só aparece para quem pode LER o módulo dele (alguma operação de leitura do módulo).
 *  - Empresa: a `AuditLog` não tem `empresa_id`, então o evento herda a empresa do registro de origem
 *    (`<entidade>.empresa_id`), buscado em lote. Registro sem empresa ou que sumiu não sai.
 *  - Cursor estável `(createdAt, id)` e ATRASO DE SEGURANÇA: `createdAt` é o início da transação; uma transação
 *    longa pode confirmar depois de outra mais nova. Só sai evento com `createdAt <= agora(banco) - atraso`
 *    (padrão 90 s, acima do limite de 60 s da função), para quem lê pelo cursor não pular nenhum.
 *  - Sem dados do lançamento: o evento leva tipo, entidade, id, empresa, quem e quando. Quem precisa de mais
 *    lê pela operação de leitura do catálogo, com a guarda dela.
 */

import { Prisma } from '@prisma/client';

import { getPrismaClient } from '../database/prismaClient.js';
import { exigirAuthContext } from '../shared/auth/authContext.js';
import { carregarAutorizacao } from '../shared/auth/autorizacaoTela.js';
import { AppError } from '../shared/errors/AppError.js';
import { exigirEmpresaDoTenant } from '../modules/gestao/gestaoComum.js';
import { CATALOGO, buscarOperacao, operacaoPermitida } from '../catalogoSistema/catalogoSistema.js';

export const ATRASO_PADRAO_SEGUNDOS = 90;
export const LIMITE_PADRAO = 50;
export const LIMITE_MAXIMO = 200;

const MODELOS = new Map(Prisma.dmmf.datamodel.models.map((m) => [m.name, m]));
const delegadoDe = (entidade) => entidade.charAt(0).toLowerCase() + entidade.slice(1);

/**
 * Mapa fechado dos tipos de evento a partir do catálogo. Fail-closed: evento cuja operação de origem não
 * existe, não o emite, não tem exatamente UMA ação de auditoria, ou cuja entidade não é um modelo com
 * `cliente_id`, `id` e `empresa_id` reprova a central inteira.
 * @param {any} catalogo
 */
export const montarFontes = (catalogo = CATALOGO) => {
  const problemas = [];
  const fontes = [];
  const chaves = new Map();
  for (const m of catalogo.modulos) {
    const leituras = m.operacoes.filter((op) => op.tipo === 'leitura');
    if ((m.eventos ?? []).length && !leituras.length) problemas.push(`${m.id}: módulo com eventos e sem operação de leitura`);
    for (const ev of m.eventos ?? []) {
      const origem = buscarOperacao(ev.origem, catalogo);
      if (!origem) {
        problemas.push(`${ev.id}: operação de origem inexistente ${ev.origem}`);
        continue;
      }
      if (!(origem.emite ?? []).includes(ev.id)) problemas.push(`${ev.id}: a operação ${origem.id} não declara que emite este evento`);
      const acoes = origem.auditoria ?? [];
      if (acoes.length !== 1) problemas.push(`${ev.id}: a origem ${origem.id} precisa de exatamente uma ação de auditoria (tem ${acoes.length})`);
      const modelo = MODELOS.get(ev.entidade);
      const campos = new Set((modelo?.fields ?? []).map((f) => f.name));
      if (!modelo || !['cliente_id', 'id', 'empresa_id'].every((c) => campos.has(c))) problemas.push(`${ev.id}: entidade ${ev.entidade} sem cliente_id, id e empresa_id`);
      const chave = `${ev.entidade}|${acoes[0]}`;
      if (chaves.has(chave)) problemas.push(`${ev.id}: mesma entidade e ação de ${chaves.get(chave)}`);
      chaves.set(chave, ev.id);
      fontes.push(Object.freeze({ tipo: ev.id, modulo: m.id, descricao: ev.descricao, entidade: ev.entidade, acao: acoes[0], origem: origem.id, leituras: Object.freeze(leituras) }));
    }
  }
  if (problemas.length) throw new Error(`Central de eventos inválida:\n - ${problemas.join('\n - ')}`);
  return Object.freeze(fontes);
};

export const FONTES = montarFontes();

/** Tipos de evento que a autorização deixa ver (pode ler o módulo). */
export const tiposPermitidos = (autorizacao, fontes = FONTES) =>
  fontes.filter((f) => f.leituras.some((op) => operacaoPermitida(autorizacao, op)));

/** Lista pública dos tipos (sem as leituras internas). */
export const descreverTipos = (fontes = FONTES) => fontes.map(({ tipo, modulo, descricao, entidade, origem }) => ({ tipo, modulo, descricao, entidade, origem }));

const invalido = (campo, mensagem) => new AppError('REQUEST_VALIDATION_FAILED', mensagem, { details: { field: campo } });

/** @param {{ t: string, i: string }} c */
export const codificarCursor = (c) => Buffer.from(JSON.stringify({ t: c.t, i: c.i }), 'utf8').toString('base64url');

/** @param {unknown} texto */
export const decodificarCursor = (texto) => {
  if (texto == null || texto === '') return null;
  if (typeof texto !== 'string' || texto.length > 300) throw invalido('depois', 'cursor inválido');
  try {
    const c = JSON.parse(Buffer.from(texto, 'base64url').toString('utf8'));
    const t = new Date(c?.t);
    if (typeof c?.i !== 'string' || !c.i || c.i.length > 64 || Number.isNaN(t.getTime())) throw new Error('formato');
    return { t, i: c.i };
  } catch {
    throw invalido('depois', 'cursor inválido');
  }
};

const inteiroEntre = (v, padrao, min, max, campo) => {
  if (v == null || v === '') return padrao;
  const n = Number(v);
  if (!Number.isInteger(n) || n < min || n > max) throw invalido(campo, `${campo} deve ser inteiro entre ${min} e ${max}`);
  return n;
};

/**
 * Eventos da empresa, em ordem, depois do cursor.
 * @param {any} contexto
 * @param {{ empresa_id: string, depois?: string|null, tipos?: string[]|null, limite?: number, atraso_segundos?: number }} filtro
 * @param {{ fontes?: readonly any[] }} [opcoes]
 */
export const lerEventos = async (contexto, filtro, opcoes = {}) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  const fontes = opcoes.fontes ?? FONTES;
  const empresaId = await exigirEmpresaDoTenant(prisma, auth.clienteId, filtro?.empresa_id);
  const limite = inteiroEntre(filtro?.limite, LIMITE_PADRAO, 1, LIMITE_MAXIMO, 'limite');
  const atraso = inteiroEntre(filtro?.atraso_segundos, ATRASO_PADRAO_SEGUNDOS, 0, 3600, 'atraso_segundos');
  const cursor = decodificarCursor(filtro?.depois);
  if (filtro?.tipos != null && (!Array.isArray(filtro.tipos) || filtro.tipos.some((t) => typeof t !== 'string'))) throw invalido('tipos', 'tipos deve ser uma lista');
  const desconhecidos = (filtro?.tipos ?? []).filter((t) => !fontes.some((f) => f.tipo === t));
  if (desconhecidos.length) throw invalido('tipos', `tipo de evento desconhecido: ${desconhecidos.join(', ')}`);

  const permitidas = tiposPermitidos(await carregarAutorizacao(contexto), fontes).filter((f) => !filtro?.tipos?.length || filtro.tipos.includes(f.tipo));
  if (!permitidas.length) return { eventos: [], proximo: filtro?.depois ?? null };

  const [{ agora }] = /** @type {Array<{ agora: Date }>} */ (await prisma.$queryRaw`SELECT now() AS agora`);
  const ate = new Date(agora.getTime() - atraso * 1000);
  const linhas = await prisma.auditLog.findMany({
    where: {
      cliente_id: auth.clienteId,
      OR: permitidas.map((f) => ({ entidade: f.entidade, acao: f.acao })),
      createdAt: { lte: ate },
      ...(cursor ? { AND: [{ OR: [{ createdAt: { gt: cursor.t } }, { createdAt: cursor.t, id: { gt: cursor.i } }] }] } : {}),
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    take: limite,
    select: { id: true, acao: true, entidade: true, entidade_id: true, usuario_id: true, createdAt: true },
  });

  const empresaDe = new Map();
  const porEntidade = new Map();
  for (const l of linhas) if (l.entidade_id) porEntidade.set(l.entidade, [...(porEntidade.get(l.entidade) ?? []), l.entidade_id]);
  for (const [entidade, ids] of porEntidade) {
    const regs = await /** @type {any} */ (prisma)[delegadoDe(entidade)].findMany({
      where: { cliente_id: auth.clienteId, id: { in: [...new Set(ids)] } },
      select: { id: true, empresa_id: true },
    });
    for (const r of regs) empresaDe.set(`${entidade}|${r.id}`, r.empresa_id);
  }

  const fonteDe = new Map(permitidas.map((f) => [`${f.entidade}|${f.acao}`, f]));
  const eventos = [];
  for (const l of linhas) {
    const f = fonteDe.get(`${l.entidade}|${l.acao}`);
    if (!f || !l.entidade_id || empresaDe.get(`${l.entidade}|${l.entidade_id}`) !== empresaId) continue;
    eventos.push({
      id: l.id, tipo: f.tipo, modulo: f.modulo, entidade: f.entidade, entidade_id: l.entidade_id,
      empresa_id: empresaId, usuario_id: l.usuario_id ?? null, ocorrido_em: l.createdAt.toISOString(), operacao: f.origem,
    });
  }
  const ultima = linhas.at(-1);
  // O cursor avança pelo que foi LIDO (também o que ficou de fora por ser de outra empresa), nunca para trás.
  const proximo = ultima ? codificarCursor({ t: ultima.createdAt.toISOString(), i: ultima.id }) : (filtro?.depois ?? null);
  return { eventos, proximo, ate: ate.toISOString(), completo: linhas.length < limite };
};
