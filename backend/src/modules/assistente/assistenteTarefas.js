/**
 * MAK IA — tarefas longas no servidor (D-PROD-629, P6 do pacote MAK IA).
 *
 * "Me dê um relatório do ano" vira uma tarefa durável: dono, empresa, parâmetros, prazo, chave contra repetição,
 * cursor de retomada e reserva com prazo (lease). O chat responde na hora ("comecei, aviso quando terminar") e fica
 * livre; o agendador que já roda as automações (`/automacoes/rodar`, a cada 5 minutos) processa algumas páginas por
 * passada e grava o ponto onde parou.
 *
 * Regras:
 *   - Pegar tarefas: `UPDATE … WHERE id IN (SELECT … FOR UPDATE SKIP LOCKED)`, só pendentes ou com reserva vencida.
 *     Dois agendadores ao mesmo tempo nunca pegam a mesma tarefa.
 *   - Toda gravação de progresso confere a reserva (`lease_ate` igual ao da pegada e estado executando): quem perdeu a
 *     reserva (cancelada, retomada por outro) não grava nada. O resultado e o "concluída" vão juntos, uma vez só.
 *   - Cada página lê com a permissão de AGORA do dono (central de eventos): perdeu a permissão de um módulo, os
 *     eventos dele saem; usuário inativo ou fora do tenant, a tarefa falha sem resultado.
 *   - Nada aqui chama a IA: com o provedor desligado ou fora do ar, a tarefa termina igual.
 *   - Sem a tabela (migration não aplicada) ou sem `MAK_IA_JOBS_ENABLED=true`, nada roda e pedir tarefa é recusado.
 */

import { createHash } from 'node:crypto';

import { Prisma } from '@prisma/client';

import { getPrismaClient } from '../../database/prismaClient.js';
import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { AppError } from '../../shared/errors/AppError.js';
import { exigirEmpresaDoTenant } from '../gestao/gestaoComum.js';
import { FONTES, codificarCursor, lerEventos } from '../../centralEventos/centralEventos.js';

export const TIPOS_TAREFA = Object.freeze(['resumo_eventos']);
export const ESTADOS_TAREFA = Object.freeze(['pendente', 'executando', 'concluida', 'cancelada', 'falhou', 'expirada']);
/** Quanto tempo uma passada segura a tarefa (a função da Vercel tem até 60 s). */
export const LEASE_MS = 120_000;
/** Páginas por tarefa em cada passada, e eventos por página. */
export const PAGINAS_POR_PASSADA = 5;
export const EVENTOS_POR_PAGINA = 200;
/** Tarefas pegas por passada. */
export const TAREFAS_POR_PASSADA = 3;
/** Prazo para terminar: depois disso, a tarefa expira. */
export const PRAZO_TAREFA_MS = 24 * 60 * 60 * 1000;
/** Tentativas (pegadas) antes de desistir. */
export const MAX_TENTATIVAS = 20;
/** Período máximo de um relatório. */
export const MAX_DIAS_PERIODO = 366;

const invalido = (campo, mensagem) => new AppError('REQUEST_VALIDATION_FAILED', mensagem, { details: { field: campo } });

/** As tarefas longas estão ligadas neste servidor? */
export const tarefasLigadas = (env = process.env) => String(env.MAK_IA_JOBS_ENABLED ?? '').trim() === 'true';

let tabela = /** @type {{ sim: boolean, ate: number } | null} */ (null);
/** O banco já tem a tabela? (o "sim" fica; o "não" vale 30 s) @param {any} db */
export const bancoTemTarefas = async (db) => {
  if (tabela && (tabela.sim || tabela.ate > Date.now())) return tabela.sim;
  const [l] = /** @type {Array<{ t: string | null }>} */ (await db.$queryRaw`SELECT to_regclass('public."TarefaAssistente"')::text AS t`);
  tabela = { sim: Boolean(l?.t), ate: Date.now() + 30_000 };
  return tabela.sim;
};
/** Só para testes. */
export const esquecerTabelaDeTarefas = () => {
  tabela = null;
};

const DIA = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Confere e normaliza o pedido. Pura.
 * @param {any} corpo
 * @returns {{ tipo: 'resumo_eventos', parametros: { desde: string, ate: string, tipos: string[] } }}
 */
export const normalizarPedidoDeTarefa = (corpo) => {
  if (!corpo || typeof corpo !== 'object') throw invalido('tipo', 'pedido inválido');
  if (!TIPOS_TAREFA.includes(corpo.tipo)) throw invalido('tipo', `tipo de tarefa desconhecido; use ${TIPOS_TAREFA.join(', ')}`);
  const p = corpo.parametros ?? {};
  if (typeof p.desde !== 'string' || !DIA.test(p.desde)) throw invalido('desde', 'desde deve ser AAAA-MM-DD');
  if (typeof p.ate !== 'string' || !DIA.test(p.ate)) throw invalido('ate', 'ate deve ser AAAA-MM-DD');
  const desde = new Date(`${p.desde}T00:00:00.000Z`);
  const ate = new Date(`${p.ate}T00:00:00.000Z`);
  if (Number.isNaN(desde.getTime()) || Number.isNaN(ate.getTime()) || ate < desde) throw invalido('ate', 'o fim tem de ser depois do começo');
  if ((ate.getTime() - desde.getTime()) / 86_400_000 > MAX_DIAS_PERIODO) throw invalido('ate', `período de no máximo ${MAX_DIAS_PERIODO} dias`);
  const tipos = p.tipos == null ? [] : p.tipos;
  if (!Array.isArray(tipos) || tipos.length > 50 || tipos.some((t) => typeof t !== 'string' || !FONTES.some((f) => f.tipo === t))) throw invalido('tipos', 'tipo de evento desconhecido');
  return { tipo: 'resumo_eventos', parametros: { desde: p.desde, ate: p.ate, tipos: [...new Set(tipos)].sort() } };
};

/** A chave contra repetição: mesma pessoa, empresa, tipo e parâmetros. Pura. */
export const chaveDaTarefa = (usuarioId, empresaId, tipo, parametros) =>
  `${tipo}:${createHash('sha256').update(JSON.stringify([usuarioId, empresaId, parametros])).digest('hex').slice(0, 40)}`;

/** O que a pessoa vê da tarefa (sem cursor nem reserva). */
const publica = (/** @type {any} */ t) => ({
  id: t.id,
  tipo: t.tipo,
  estado: t.estado,
  parametros: t.parametros,
  resultado: t.estado === 'concluida' ? t.resultado : null,
  progresso: t.estado === 'concluida' ? null : t.resultado?.lidos ?? 0,
  erro: t.erro ?? null,
  prazo_em: t.prazo_em.toISOString(),
  concluida_em: t.concluida_em?.toISOString() ?? null,
  createdAt: t.createdAt.toISOString(),
});

const exigirLigadas = async (prisma) => {
  if (!tarefasLigadas() || !(await bancoTemTarefas(prisma))) throw new AppError('ASSISTENTE_TAREFAS_DESLIGADAS', 'tarefas longas ainda não estão disponíveis neste servidor');
};

/**
 * Pede uma tarefa. Pedido repetido (mesma chave) devolve a mesma tarefa, sem criar outra; a cancelada, falhada ou
 * expirada volta a pendente do começo.
 * @param {{ auth: any }} contexto
 * @param {{ empresa_id: string, tipo: string, parametros: any }} corpo
 * @param {number} [agora]
 */
export const pedirTarefa = async (contexto, corpo, agora = Date.now()) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  await exigirLigadas(prisma);
  const empresaId = await exigirEmpresaDoTenant(prisma, auth.clienteId, corpo?.empresa_id);
  const { tipo, parametros } = normalizarPedidoDeTarefa(corpo);
  const chave = chaveDaTarefa(auth.usuarioId, empresaId, tipo, parametros);
  const prazo = new Date(agora + PRAZO_TAREFA_MS);
  const existente = await prisma.tarefaAssistente.findUnique({ where: { cliente_id_chave: { cliente_id: auth.clienteId, chave } } });
  if (existente && ['pendente', 'executando', 'concluida'].includes(existente.estado)) return { tarefa: publica(existente), repetida: true };
  if (existente) {
    const t = await prisma.tarefaAssistente.update({
      where: { cliente_id_id: { cliente_id: auth.clienteId, id: existente.id } },
      data: { estado: 'pendente', cursor: Prisma.DbNull, resultado: Prisma.DbNull, tentativas: 0, erro: null, lease_ate: null, prazo_em: prazo, concluida_em: null },
    });
    return { tarefa: publica(t), repetida: false };
  }
  try {
    const t = await prisma.tarefaAssistente.create({ data: { cliente_id: auth.clienteId, empresa_id: empresaId, usuario_id: auth.usuarioId, tipo, chave, parametros, prazo_em: prazo } });
    return { tarefa: publica(t), repetida: false };
  } catch (erro) {
    // Dois pedidos iguais ao mesmo tempo: o segundo devolve a do primeiro.
    if (/** @type {any} */ (erro)?.code !== 'P2002') throw erro;
    const t = await prisma.tarefaAssistente.findUnique({ where: { cliente_id_chave: { cliente_id: auth.clienteId, chave } } });
    return { tarefa: publica(t), repetida: true };
  }
};

/** As tarefas desta pessoa nesta empresa (as 20 mais novas). @param {{ auth: any }} contexto @param {string} empresa */
export const listarTarefas = async (contexto, empresa) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  if (!(await bancoTemTarefas(prisma))) return { items: [] };
  const empresaId = await exigirEmpresaDoTenant(prisma, auth.clienteId, empresa);
  const linhas = await prisma.tarefaAssistente.findMany({
    where: { cliente_id: auth.clienteId, usuario_id: auth.usuarioId, empresa_id: empresaId },
    orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    take: 20,
  });
  return { items: linhas.map(publica) };
};

/** Cancela a tarefa da própria pessoa (pendente ou em andamento). Já terminada: nada muda. */
export const cancelarTarefa = async (/** @type {{ auth: any }} */ contexto, /** @type {string} */ id) => {
  const auth = exigirAuthContext(contexto?.auth);
  const prisma = getPrismaClient();
  if (!(await bancoTemTarefas(prisma))) throw new AppError('ASSISTENTE_TAREFA_NOT_FOUND', 'tarefa não encontrada');
  const r = await prisma.tarefaAssistente.updateMany({
    where: { cliente_id: auth.clienteId, usuario_id: auth.usuarioId, id: String(id), estado: { in: ['pendente', 'executando'] } },
    data: { estado: 'cancelada', lease_ate: null },
  });
  const t = await prisma.tarefaAssistente.findFirst({ where: { cliente_id: auth.clienteId, usuario_id: auth.usuarioId, id: String(id) } });
  if (!t) throw new AppError('ASSISTENTE_TAREFA_NOT_FOUND', 'tarefa não encontrada');
  return { cancelada: r.count > 0, tarefa: publica(t) };
};

// ── Execução (agendador) ─────────────────────────────────────────────────────────────────────────────

/**
 * Pega até `limite` tarefas: pendentes ou com reserva vencida, ainda no prazo e com tentativas. Cada uma sai com a
 * reserva nova (o token que as gravações seguintes conferem).
 * @param {any} prisma @param {Date} agora @param {number} limite
 */
const pegarTarefas = async (prisma, agora, limite) => {
  const lease = new Date(agora.getTime() + LEASE_MS);
  return /** @type {any[]} */ (
    await prisma.$queryRaw(Prisma.sql`
      UPDATE "TarefaAssistente" SET estado = 'executando', lease_ate = ${lease}, tentativas = tentativas + 1, "updatedAt" = ${agora}
      WHERE id IN (
        SELECT id FROM "TarefaAssistente"
        WHERE (estado = 'pendente' OR (estado = 'executando' AND lease_ate < ${agora}))
          AND EXISTS (SELECT 1 FROM "Cliente" c WHERE c.id = "TarefaAssistente".cliente_id AND c.ativo)
        ORDER BY "createdAt", id
        LIMIT ${limite}
        FOR UPDATE SKIP LOCKED
      )
      RETURNING id, cliente_id, empresa_id, usuario_id, tipo, parametros, cursor, resultado, tentativas, lease_ate, prazo_em`)
  );
};

/** Grava só se a reserva ainda é desta passada. @returns {Promise<boolean>} */
const gravarComReserva = async (/** @type {any} */ prisma, /** @type {any} */ t, /** @type {any} */ dados) => {
  const r = await prisma.tarefaAssistente.updateMany({ where: { cliente_id: t.cliente_id, id: t.id, estado: 'executando', lease_ate: t.lease_ate }, data: dados });
  return r.count === 1;
};

/** O dono, como contexto (permissão de agora). Inativo ou fora do tenant: `null`. */
const contextoDoDono = async (/** @type {any} */ prisma, /** @type {any} */ t) => {
  const u = await prisma.usuario.findFirst({ where: { cliente_id: t.cliente_id, id: t.usuario_id }, select: { id: true, login: true, ativo: true } });
  if (!u || u.ativo === false) return null;
  return { auth: Object.freeze({ clienteId: t.cliente_id, usuarioId: u.id, login: u.login }), requestId: `tarefa-${t.id}`.slice(0, 64) };
};

/**
 * Soma uma página de eventos ao resultado parcial. Pura.
 * @param {{ lidos?: number, por_tipo?: Record<string, number>, por_modulo?: Record<string, number> } | null} parcial
 * @param {Array<{ tipo: string, modulo: string, ocorrido_em: string }>} eventos
 * @param {string} limiteIso eventos depois disso ficam de fora
 */
export const somarPagina = (parcial, eventos, limiteIso) => {
  const r = { lidos: parcial?.lidos ?? 0, por_tipo: { ...(parcial?.por_tipo ?? {}) }, por_modulo: { ...(parcial?.por_modulo ?? {}) } };
  let passou = false;
  for (const e of eventos) {
    if (e.ocorrido_em >= limiteIso) {
      passou = true;
      continue;
    }
    r.lidos += 1;
    r.por_tipo[e.tipo] = (r.por_tipo[e.tipo] ?? 0) + 1;
    r.por_modulo[e.modulo] = (r.por_modulo[e.modulo] ?? 0) + 1;
  }
  return { parcial: r, passou };
};

/** Processa até PAGINAS_POR_PASSADA páginas de uma tarefa pega. @returns {Promise<string>} como terminou a passada */
const processar = async (/** @type {any} */ prisma, /** @type {any} */ t, /** @type {Date} */ agora, /** @type {{ lerPagina?: Function }} */ op) => {
  if (t.prazo_em < agora) {
    await gravarComReserva(prisma, t, { estado: 'expirada', lease_ate: null, erro: 'passou do prazo sem terminar' });
    return 'expirada';
  }
  if (t.tentativas > MAX_TENTATIVAS) {
    await gravarComReserva(prisma, t, { estado: 'falhou', lease_ate: null, erro: 'tentativas demais' });
    return 'falhou';
  }
  const contexto = await contextoDoDono(prisma, t);
  if (!contexto) {
    await gravarComReserva(prisma, t, { estado: 'falhou', lease_ate: null, erro: 'quem pediu não tem mais acesso' });
    return 'falhou';
  }
  const p = t.parametros;
  const limiteIso = new Date(new Date(`${p.ate}T00:00:00.000Z`).getTime() + 86_400_000).toISOString();
  let depois = t.cursor?.depois ?? codificarCursor({ t: new Date(new Date(`${p.desde}T00:00:00.000Z`).getTime() - 1).toISOString(), i: '0' });
  let parcial = t.resultado ?? null;
  const ler = op.lerPagina ?? lerEventos;
  for (let pagina = 0; pagina < PAGINAS_POR_PASSADA; pagina += 1) {
    let lido;
    try {
      lido = await ler(contexto, { empresa_id: t.empresa_id, depois, tipos: p.tipos?.length ? p.tipos : null, limite: EVENTOS_POR_PAGINA, atraso_segundos: 0 });
    } catch (erro) {
      // Erro de regra (empresa saiu do tenant, filtro inválido) não melhora tentando de novo; o resto, sim.
      if (erro instanceof AppError && erro.status && erro.status < 500) {
        await gravarComReserva(prisma, t, { estado: 'falhou', lease_ate: null, erro: String(erro.message).slice(0, 500) });
        return 'falhou';
      }
      await gravarComReserva(prisma, t, { lease_ate: new Date(0), erro: 'falha ao ler; tenta de novo na próxima passada' });
      return 'tentar_de_novo';
    }
    const soma = somarPagina(parcial, lido.eventos ?? [], limiteIso);
    parcial = soma.parcial;
    depois = lido.proximo ?? depois;
    const fim = soma.passou || lido.completo === true;
    if (fim) {
      const ok = await gravarComReserva(prisma, t, {
        estado: 'concluida',
        lease_ate: null,
        cursor: { depois },
        resultado: { ...parcial, periodo: { desde: p.desde, ate: p.ate }, gerado_em: new Date().toISOString() },
        concluida_em: new Date(),
        erro: null,
      });
      return ok ? 'concluida' : 'perdeu_reserva';
    }
    // Ponto de retomada a cada página: cair aqui não repete o que já foi somado.
    if (!(await gravarComReserva(prisma, t, { cursor: { depois }, resultado: parcial }))) return 'perdeu_reserva';
  }
  // Ainda falta: solta a reserva para a próxima passada continuar do cursor.
  await gravarComReserva(prisma, t, { estado: 'pendente', lease_ate: null });
  return 'continua';
};

/**
 * Uma passada do agendador. Sem a chave ou sem a tabela, não faz nada.
 * @param {{ agora?: Date, limite?: number, lerPagina?: Function }} [op]
 * @returns {Promise<{ ligadas: boolean, pegas: number, desfechos: Record<string, number> }>}
 */
export const rodarTarefas = async (op = {}) => {
  const prisma = getPrismaClient();
  if (!tarefasLigadas() || !(await bancoTemTarefas(prisma))) return { ligadas: false, pegas: 0, desfechos: {} };
  const agora = op.agora ?? new Date();
  const pegas = await pegarTarefas(prisma, agora, op.limite ?? TAREFAS_POR_PASSADA);
  /** @type {Record<string, number>} */
  const desfechos = {};
  for (const t of pegas) {
    let d;
    try {
      d = await processar(prisma, t, agora, op);
    } catch {
      d = 'erro';
      await gravarComReserva(prisma, t, { lease_ate: new Date(0), erro: 'falha inesperada; tenta de novo na próxima passada' }).catch(() => {});
    }
    desfechos[d] = (desfechos[d] ?? 0) + 1;
  }
  return { ligadas: true, pegas: pegas.length, desfechos };
};
