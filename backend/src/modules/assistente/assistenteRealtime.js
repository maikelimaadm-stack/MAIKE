/**
 * MAK IA P8 (D-PROD-631) — conversa ao vivo (Realtime por WebRTC) em piloto restrito, desligada por padrão.
 *
 * Fluxo (04_Voz_e_Tarefas, "Sessão WebRTC proposta", família Realtime Calls):
 *   1. O app cria a oferta SDP e manda a `POST /assistente/realtime/sessao` (autenticado).
 *   2. O servidor confere tudo (ligado, não bloqueado, pessoa no piloto, empresa do tenant, cota, concorrência, SDP),
 *      reserva a sessão e negocia com a OpenAI em `POST /v1/realtime/calls` (multipart: `sdp` + `session`). A chave
 *      fica só no servidor; o app recebe só a resposta SDP e um id local opaco.
 *   3. Primeiro piloto: só conversa. A sessão vai SEM ferramentas: não lê nem grava nada do sistema pela voz ao vivo
 *      (a leitura entra depois de provada a autorização e o limite). O que o app mandar pelo canal de dados não muda
 *      permissão nenhuma no servidor.
 *   4. Corte: cada sessão tem prazo (`MAK_IA_REALTIME_MAX_MIN`, padrão 5). O agendador das automações encerra as
 *      vencidas e, com `MAK_IA_REALTIME_BLOQUEADO=true` ou o Realtime desligado, encerra TODAS (hangup remoto).
 *      A pessoa encerra pela rota `/assistente/realtime/sessao/:id/encerrar`. Reconectar ou trocar de empresa encerra
 *      a sessão anterior da mesma pessoa.
 *   5. Custo: na abertura entra no teto de 30 dias o custo do prazo inteiro (estimativa conservadora). Não conta como
 *      pergunta. SDP, ICE, áudio e texto nunca vão para log nem banco.
 *
 * Registro: append-only no AuditLog (entidade `AssistenteRealtime`, id = sessão). Sem migração.
 */

import { randomUUID } from 'node:crypto';

import { getPrismaClient } from '../../database/prismaClient.js';
import { AppError } from '../../shared/errors/AppError.js';
import { ORIGENS } from '../../shared/request/origemDaRequisicao.js';
import { exigirEmpresaDoTenant, travarEscopo } from '../gestao/gestaoComum.js';
import { conferirLimites, registrarUso, usoVazio } from './assistenteCusto.js';
import { HOST_OPENAI } from './provedores/openaiResponses.js';

export const ENTIDADE_REALTIME = 'AssistenteRealtime';
export const ACOES_REALTIME = Object.freeze({ aberta: 'realtime.aberta', conectada: 'realtime.conectada', encerrada: 'realtime.encerrada' });
export const MODELOS_REALTIME = Object.freeze(['gpt-realtime-mini', 'gpt-realtime']);
export const MAX_SDP = 16 * 1024;
export const PRAZO_NEGOCIACAO_MS = 10_000;
/** US$ por minuto, estimativa conservadora (áudio de entrada e saída). */
export const CUSTO_MINUTO_USD = Object.freeze({ 'gpt-realtime-mini': 0.06, 'gpt-realtime': 0.3 });
export const INSTRUCOES_REALTIME =
  'Você é o MAK IA, assistente de uma fazenda, numa conversa por voz em português do Brasil. Fale com calma e frases curtas. ' +
  'Nesta conversa ao vivo você NÃO consulta nem grava dados do sistema: se pedirem números, saldos ou lançamentos, diga que isso ' +
  'é feito no chat escrito ou por voz em turnos, e que lá a pessoa confere antes de gravar. Nunca diga que lançou ou gravou algo. ' +
  'Não leia em voz alta dados bancários, códigos, ids ou JSON. Se a pessoa disser "para" ou interromper, pare e ouça.';

const numero = (nome, padrao, min, max) => {
  const n = Number(String(process.env[nome] ?? '').trim());
  return Number.isFinite(n) && n >= min && n <= max && String(process.env[nome] ?? '').trim() !== '' ? n : padrao;
};

/** Configuração lida a cada pedido. */
export const configRealtime = () => {
  const modelo = String(process.env.MAK_IA_REALTIME_MODELO ?? '').trim();
  return {
    ligado: String(process.env.MAK_IA_REALTIME_ENABLED ?? '').trim() === 'true' && String(process.env.MAK_IA_OPENAI_ENABLED ?? '').trim() === 'true',
    bloqueado: String(process.env.MAK_IA_REALTIME_BLOQUEADO ?? '').trim() === 'true',
    piloto: new Set(
      String(process.env.MAK_IA_REALTIME_PILOTO ?? '')
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    ),
    modelo: MODELOS_REALTIME.includes(modelo) ? modelo : MODELOS_REALTIME[0],
    maxMin: numero('MAK_IA_REALTIME_MAX_MIN', 5, 1, 30),
    maxCliente: numero('MAK_IA_REALTIME_MAX_CLIENTE', 2, 1, 20),
  };
};

/** @type {typeof fetch | null} */
let buscaDeTeste = null;
/** Só testes: troca o fetch da OpenAI por um falso. `null` volta ao real. */
export const definirBuscaRealtime = (f) => {
  buscaDeTeste = f;
};
const buscar = () => buscaDeTeste ?? globalThis.fetch;

const desligado = () => new AppError('ASSISTENTE_REALTIME_DESLIGADO', 'a conversa ao vivo não está ligada; use o chat ou a voz em turnos');

/**
 * SDP de oferta só com áudio (e canal de dados). Sem vídeo.
 * @param {unknown} sdp
 */
export const conferirSdp = (sdp) => {
  if (typeof sdp !== 'string' || sdp.length > MAX_SDP || !sdp.startsWith('v=0')) throw new AppError('REQUEST_VALIDATION_FAILED', 'oferta de áudio inválida');
  if (!/\nm=audio /.test(sdp)) throw new AppError('REQUEST_VALIDATION_FAILED', 'oferta sem áudio');
  if (/\nm=video /.test(sdp)) throw new AppError('REQUEST_VALIDATION_FAILED', 'a conversa ao vivo não usa câmera');
  return sdp;
};

/**
 * Estado das sessões (pura): a partir das linhas do AuditLog, quais estão abertas.
 * @param {Array<{ acao: string, entidade_id: string|null, usuario_id: string|null, dados_novos: any, createdAt: Date }>} linhas
 * @param {Date} agora
 */
export const sessoesAbertas = (linhas, agora) => {
  /** @type {Map<string, { id: string, usuario_id: string|null, empresa_id: string|null, call_id: string|null, expira_em: Date }>} */
  const abertas = new Map();
  const fechadas = new Set();
  for (const l of [...linhas].sort((a, b) => +a.createdAt - +b.createdAt)) {
    const id = String(l.entidade_id ?? '');
    if (!id) continue;
    if (l.acao === ACOES_REALTIME.encerrada) fechadas.add(id);
    else if (l.acao === ACOES_REALTIME.aberta) {
      abertas.set(id, { id, usuario_id: l.usuario_id, empresa_id: l.dados_novos?.empresa_id ?? null, call_id: null, expira_em: new Date(l.dados_novos?.expira_em ?? 0) });
    } else if (l.acao === ACOES_REALTIME.conectada && abertas.has(id)) {
      /** @type {any} */ (abertas.get(id)).call_id = typeof l.dados_novos?.call_id === 'string' ? l.dados_novos.call_id : null;
    }
  }
  return [...abertas.values()].filter((s) => !fechadas.has(s.id)).map((s) => ({ ...s, vencida: s.expira_em <= agora }));
};

/** @param {string} clienteId @param {string|null} usuarioId @param {string} id @param {string} acao @param {any} dados @param {string} [requestId] */
const linha = (clienteId, usuarioId, id, acao, dados, requestId) => ({
  cliente_id: clienteId,
  usuario_id: usuarioId,
  acao,
  entidade: ENTIDADE_REALTIME,
  entidade_id: id,
  dados_anteriores: null,
  dados_novos: dados,
  request_id: String(requestId ?? 'assistente-realtime').slice(0, 64),
  origem: ORIGENS.IA,
});

/** @param {any} db @param {string} clienteId */
const linhasDoCliente = (db, clienteId) =>
  db.auditLog.findMany({
    where: { cliente_id: clienteId, entidade: ENTIDADE_REALTIME, createdAt: { gte: new Date(Date.now() - 24 * 3600_000) } },
    select: { acao: true, entidade_id: true, usuario_id: true, dados_novos: true, createdAt: true },
  });

/** Encerra a chamada remota (melhor esforço; a falha não impede o registro local). @param {string|null} callId */
const desligarChamada = async (callId) => {
  if (!callId) return false;
  const chave = String(process.env.OPENAI_API_KEY ?? '').trim();
  if (!chave && !buscaDeTeste) return false;
  try {
    const r = await buscar()(`${HOST_OPENAI}/realtime/calls/${encodeURIComponent(callId)}/hangup`, {
      method: 'POST',
      headers: { authorization: `Bearer ${chave}` },
      signal: AbortSignal.timeout(5_000),
    });
    return r.ok || r.status === 404;
  } catch {
    return false;
  }
};

/**
 * Encerra sessões (hangup remoto + registro). Devolve quantas.
 * @param {string} clienteId @param {Array<{ id: string, usuario_id: string|null, call_id: string|null }>} sessoes @param {string} motivo
 */
const encerrar = async (clienteId, sessoes, motivo) => {
  const prisma = getPrismaClient();
  for (const s of sessoes) {
    const remoto = await desligarChamada(s.call_id);
    await prisma.auditLog.create({ data: linha(clienteId, s.usuario_id, s.id, ACOES_REALTIME.encerrada, { motivo, remoto }) });
  }
  return sessoes.length;
};

/** @param {{ clienteId: string, usuarioId: string }} auth @param {Set<string>} piloto */
const estaNoPiloto = async (auth, piloto) => {
  if (piloto.has(String(auth.usuarioId).toLowerCase())) return true;
  const u = await getPrismaClient().usuario.findFirst({ where: { cliente_id: auth.clienteId, id: auth.usuarioId }, select: { login: true, ativo: true } });
  return !!u && u.ativo !== false && piloto.has(String(u.login ?? '').toLowerCase());
};

/**
 * D-PROD-639 — o app pergunta se mostra a conversa ao vivo para esta pessoa (sem custo, sem chamar a OpenAI).
 * @param {{ auth: { clienteId: string, usuarioId: string } }} contexto
 * @returns {Promise<{ disponivel: boolean, limite_min: number, parada_seg: number }>}
 */
export const estadoRealtime = async (contexto) => {
  const cfg = configRealtime();
  const chave = String(process.env.OPENAI_API_KEY ?? '').trim() !== '' || !!buscaDeTeste;
  const disponivel = cfg.ligado && !cfg.bloqueado && chave && (await estaNoPiloto(contexto.auth, cfg.piloto));
  return { disponivel, limite_min: cfg.maxMin, parada_seg: numero('MAK_IA_REALTIME_PARADA_SEG', 30, 10, 300) };
};

/**
 * Abre a conversa ao vivo.
 * @param {{ auth: { clienteId: string, usuarioId: string }, requestId?: string }} contexto
 * @param {{ empresa_id: string, sdp: string }} entrada
 * @returns {Promise<{ sessao_id: string, sdp: string, expira_em: string, modelo: string, limite_min: number }>}
 */
export const abrirSessao = async (contexto, entrada) => {
  const cfg = configRealtime();
  if (!cfg.ligado || cfg.bloqueado) throw desligado();
  const { auth } = contexto;
  if (!(await estaNoPiloto(auth, cfg.piloto))) throw new AppError('ASSISTENTE_REALTIME_FORA_DO_PILOTO', 'a conversa ao vivo está em teste com poucas pessoas; use a voz em turnos');
  const sdp = conferirSdp(entrada.sdp);
  const prisma = getPrismaClient();
  const empresaId = await exigirEmpresaDoTenant(prisma, auth.clienteId, entrada.empresa_id);
  await conferirLimites(contexto);
  const chave = String(process.env.OPENAI_API_KEY ?? '').trim();
  if (!chave && !buscaDeTeste) throw desligado();

  const id = randomUUID();
  const agora = new Date();
  const expira = new Date(agora.getTime() + cfg.maxMin * 60_000);
  /** @type {Array<any>} */
  let anteriores = [];
  /** @type {Array<any>} */
  let vencidas = [];
  await prisma.$transaction(async (tx) => {
    await travarEscopo(tx, `assistente-realtime|${auth.clienteId}`);
    const abertas = sessoesAbertas(await linhasDoCliente(tx, auth.clienteId), agora);
    vencidas = abertas.filter((s) => s.vencida);
    // Reconexão ou troca de empresa: a sessão anterior da mesma pessoa é encerrada.
    anteriores = abertas.filter((s) => !s.vencida && s.usuario_id === auth.usuarioId);
    const outras = abertas.filter((s) => !s.vencida && s.usuario_id !== auth.usuarioId);
    if (outras.length >= cfg.maxCliente) {
      throw new AppError('ASSISTENTE_REALTIME_LOTADO', 'já há conversas ao vivo demais nesta conta agora; tente daqui a pouco ou use a voz em turnos', {
        details: { limite: cfg.maxCliente },
      });
    }
    for (const s of [...vencidas, ...anteriores]) {
      await tx.auditLog.create({ data: linha(auth.clienteId, s.usuario_id, s.id, ACOES_REALTIME.encerrada, { motivo: s.vencida ? 'prazo' : 'substituida', remoto: false }) });
    }
    await tx.auditLog.create({
      data: linha(auth.clienteId, auth.usuarioId, id, ACOES_REALTIME.aberta, { empresa_id: empresaId, modelo: cfg.modelo, expira_em: expira.toISOString() }, contexto.requestId),
    });
  });
  // Fora da transação: desligar as chamadas remotas das sessões fechadas acima.
  for (const s of [...vencidas, ...anteriores]) await desligarChamada(s.call_id);

  const sessao = {
    type: 'realtime',
    model: cfg.modelo,
    instructions: INSTRUCOES_REALTIME,
    tools: [],
    tool_choice: 'none',
    audio: { input: { turn_detection: { type: 'server_vad', interrupt_response: true, create_response: true } } },
  };
  const corpo = new FormData();
  corpo.set('sdp', sdp);
  corpo.set('session', JSON.stringify(sessao));
  let resposta;
  let sdpResposta = '';
  try {
    resposta = await buscar()(`${HOST_OPENAI}/realtime/calls`, {
      method: 'POST',
      headers: { authorization: `Bearer ${chave}` },
      body: corpo,
      signal: AbortSignal.timeout(PRAZO_NEGOCIACAO_MS),
    });
    if (resposta.ok) sdpResposta = await resposta.text();
  } catch {
    resposta = null;
  }
  const local = resposta?.headers?.get?.('location') ?? '';
  const callId = /\/calls\/([A-Za-z0-9_-]{1,128})/.exec(local)?.[1] ?? null;
  if (!resposta || !resposta.ok || !sdpResposta.startsWith('v=0') || !callId) {
    await prisma.auditLog.create({ data: linha(auth.clienteId, auth.usuarioId, id, ACOES_REALTIME.encerrada, { motivo: 'falha', status: resposta?.status ?? null, remoto: false }) });
    if (callId) await desligarChamada(callId);
    if (resposta && (resposta.status === 401 || resposta.status === 403)) throw desligado();
    throw new AppError('ASSISTENTE_INDISPONIVEL', 'a conversa ao vivo não conectou agora; use a voz em turnos');
  }
  await prisma.auditLog.create({ data: linha(auth.clienteId, auth.usuarioId, id, ACOES_REALTIME.conectada, { call_id: callId }) });
  const custo = cfg.maxMin * (CUSTO_MINUTO_USD[/** @type {keyof typeof CUSTO_MINUTO_USD} */ (cfg.modelo)] ?? 0.3);
  try {
    await registrarUso(/** @type {any} */ (contexto), { ...usoVazio(), chamadas: 1, custo_usd: custo, modelos: [cfg.modelo], incerta: true }, { empresa_id: empresaId, desfecho: 'realtime', provedor: 'openai' });
  } catch {
    // a conta de uso não derruba a conversa
  }
  return { sessao_id: id, sdp: sdpResposta, expira_em: expira.toISOString(), modelo: cfg.modelo, limite_min: cfg.maxMin };
};

/**
 * A pessoa encerra a própria sessão (ou o app ao sair, trocar de empresa, perder permissão). Repetir é seguro.
 * @param {{ auth: { clienteId: string, usuarioId: string } }} contexto @param {string} id
 */
/** D-PROD-640: por que o app fechou (só para diagnóstico; nada de áudio ou texto). */
export const MOTIVOS_DO_APP = Object.freeze(['x', 'parada', 'prazo', 'caiu', 'painel', 'erro']);

export const encerrarSessao = async (contexto, id, motivoDoApp = null) => {
  const { auth } = contexto;
  const linhas = await getPrismaClient().auditLog.findMany({
    where: { cliente_id: auth.clienteId, entidade: ENTIDADE_REALTIME, entidade_id: String(id) },
    select: { acao: true, entidade_id: true, usuario_id: true, dados_novos: true, createdAt: true },
  });
  if (!linhas.some((l) => l.acao === ACOES_REALTIME.aberta && l.usuario_id === auth.usuarioId)) {
    throw new AppError('ASSISTENTE_REALTIME_NOT_FOUND', 'conversa ao vivo não encontrada');
  }
  const abertas = sessoesAbertas(linhas, new Date());
  await encerrar(auth.clienteId, abertas, MOTIVOS_DO_APP.includes(String(motivoDoApp)) ? `app:${motivoDoApp}` : 'usuario');
  return { encerrada: true };
};

/**
 * Corte pelo servidor (agendador das automações): encerra as vencidas; com o Realtime desligado ou bloqueado,
 * encerra todas as abertas. Não depende do app.
 * @param {{ agora?: Date }} [opcoes]
 */
export const encerrarSessoesVencidas = async (opcoes = {}) => {
  const cfg = configRealtime();
  const todas = !cfg.ligado || cfg.bloqueado;
  const prisma = getPrismaClient();
  const linhas = await prisma.auditLog.findMany({
    where: { entidade: ENTIDADE_REALTIME, createdAt: { gte: new Date(Date.now() - 24 * 3600_000) } },
    select: { cliente_id: true, acao: true, entidade_id: true, usuario_id: true, dados_novos: true, createdAt: true },
  });
  if (!linhas.length) return { encerradas: 0 };
  const agora = opcoes.agora ?? new Date();
  /** @type {Map<string, any[]>} */
  const porCliente = new Map();
  for (const l of linhas) porCliente.set(l.cliente_id, [...(porCliente.get(l.cliente_id) ?? []), l]);
  let encerradas = 0;
  for (const [clienteId, ls] of porCliente) {
    const alvo = sessoesAbertas(ls, agora).filter((s) => todas || s.vencida);
    encerradas += await encerrar(clienteId, alvo, todas ? 'bloqueio' : 'prazo');
  }
  return { encerradas };
};
