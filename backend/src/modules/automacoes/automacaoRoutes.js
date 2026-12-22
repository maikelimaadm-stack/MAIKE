/**
 * D-PROD-591 — Automações do MAK IA e avisos internos.
 *
 *  GET    /automacoes?empresa_id=        lista as automações da empresa (só administrador)
 *  POST   /automacoes                    cria (só administrador; auditado)
 *  PATCH  /automacoes/:id                altera (só administrador; auditado)
 *  DELETE /automacoes/:id                exclui (só administrador; auditado)
 *  GET    /avisos?empresa_id=&limite=    avisos dos módulos que a pessoa lê
 *  GET|POST /automacoes/rodar            o agendador (sem sessão; exige `Authorization: Bearer <segredo>`)
 *
 * D-PROD-599: a guarda é a nomeada `GUARDAS.automacoes.admin` (o chat roda a mesma no ensaio do cartão); criar,
 * alterar e excluir exigem `empresa_id` e `operation_id` (recibo) no corpo, como todo lançamento do catálogo. A ação
 * e os tipos de evento vêm como lista fechada no formato (a IA lê o formato exato da rota).
 *
 * O segredo do agendador vem de AUTOMACOES_SEGREDO (ou CRON_SECRET, o nome que o cron da Vercel usa). Sem segredo
 * configurado, ou com o segredo errado, a rota responde 404: não existe para quem não tem a chave.
 */
import { createHash, timingSafeEqual } from 'node:crypto';

import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { GUARDAS } from '../../shared/auth/guardasRotas.js';
import { FONTES } from '../../centralEventos/centralEventos.js';
import { rodarTarefas } from '../assistente/assistenteTarefas.js';
import { encerrarSessoesVencidas } from '../assistente/assistenteRealtime.js';
import { entregarTodasPendentes } from '../assistente/assistenteCotacoes.js';
import { listarAvisos, rodarRegrasDaPlataforma } from '../../plataforma/porta/index.js';
import { ACOES, alterarAutomacao, criarAutomacao, excluirAutomacao, listarAutomacoes, rodarAutomacoes } from './automacaoService.js';
import { concluirOrganizacoesVencidas } from '../conta/contaService.js';
import { removerDocumentosVencidos } from '../assistente/documentos/documentosService.js';
import { prepararAvisos } from '../canais/avisosDoCanal.js';
import { limparCanais, tratarFila } from '../canais/canalFila.js';
import { removerVencidos } from '../lixeira/lixeiraService.js';

const ID = { type: 'string', minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9_-]+$' };
const CAMPOS = {
  nome: { type: 'string', minLength: 1, maxLength: 120 },
  ativo: { type: 'boolean' },
  gatilho: { type: 'string', enum: ['evento', 'agenda'] },
  eventos: { type: 'array', maxItems: 20, items: { type: 'string', enum: FONTES.map((f) => f.tipo) } },
  agenda_hora: { type: ['integer', 'null'], minimum: 0, maximum: 23 },
  acao: { type: 'string', enum: Object.keys(ACOES) },
};
const RECIBO = { type: 'string', minLength: 8, maxLength: 128, pattern: '^[A-Za-z0-9_.:-]+$' };
const SO_EMPRESA = { type: 'object', required: ['empresa_id'], additionalProperties: false, properties: { empresa_id: ID } };
const COM_ID = { type: 'object', required: ['id'], additionalProperties: false, properties: { id: ID } };

const GRAVA = { empresa_id: ID, operation_id: RECIBO };

/** Segredo do agendador; vazio = rota desligada. */
const segredoDoAgendador = (env = process.env) => String(env.AUTOMACOES_SEGREDO || env.CRON_SECRET || '').trim();

/** Compara o `Authorization: Bearer ...` com o segredo sem vazar tempo. Pura. */
export const agendadorAutorizado = (cabecalho, segredo) => {
  if (!segredo || segredo.length < 16 || typeof cabecalho !== 'string') return false;
  const m = /^Bearer\s+(.+)$/.exec(cabecalho.trim());
  if (!m) return false;
  const h = (t) => createHash('sha256').update(t, 'utf8').digest();
  return timingSafeEqual(h(m[1].trim()), h(segredo));
};

/** @param {import('fastify').FastifyInstance} app */
export const registrarAutomacaoRoutes = async (app) => {
  const admin = { onRequest: [app.autenticar], preHandler: [GUARDAS.automacoes.admin] };

  app.get('/automacoes', { ...admin, schema: { querystring: SO_EMPRESA } }, async (request) =>
    listarAutomacoes(request.contexto, /** @type {any} */ (request.query)));

  app.post('/automacoes', {
    ...admin,
    schema: { body: { type: 'object', required: ['empresa_id', 'operation_id', 'nome', 'gatilho', 'acao'], additionalProperties: false, properties: { ...GRAVA, ...CAMPOS } } },
  }, async (request, reply) => {
    const r = await criarAutomacao(request.contexto, /** @type {any} */ (request.body));
    return reply.code(201).send(r);
  });

  app.patch('/automacoes/:id', {
    ...admin,
    schema: { params: COM_ID, body: { type: 'object', required: ['empresa_id', 'operation_id'], minProperties: 3, additionalProperties: false, properties: { ...GRAVA, ...CAMPOS } } },
  }, async (request) => alterarAutomacao(request.contexto, /** @type {any} */ (request.params).id, /** @type {any} */ (request.body)));

  app.delete('/automacoes/:id', {
    ...admin,
    schema: { params: COM_ID, body: { type: 'object', required: ['empresa_id', 'operation_id'], additionalProperties: false, properties: GRAVA } },
  }, async (request) => excluirAutomacao(request.contexto, /** @type {any} */ (request.params).id, /** @type {any} */ (request.body)));

  app.get('/avisos', {
    onRequest: [app.autenticar],
    schema: { querystring: { type: 'object', required: ['empresa_id'], additionalProperties: false, properties: { empresa_id: ID, limite: { type: 'integer', minimum: 1, maximum: 100 } } } },
  }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return listarAvisos(request.contexto, /** @type {any} */ (request.query));
  });

  const rodar = async (/** @type {any} */ request, /** @type {any} */ reply) => {
    // Sem a chave, a resposta é a mesma de uma rota que não existe.
    if (!agendadorAutorizado(request.headers.authorization, segredoDoAgendador())) return reply.callNotFound();
    const inicio = Date.now();
    const automacoes = await rodarAutomacoes();
    // D-PROD-731: as regras com condição, na mesma passada. Falhar aqui não derruba as outras.
    let regras = null;
    try {
      const sobra = 45_000 - (Date.now() - inicio);
      if (sobra > 0) regras = await rodarRegrasDaPlataforma({ tempo_ms: Math.min(sobra, 20_000), registrar: (err, regra) => request.log.warn({ err, automacao_id: regra.id }, 'uma automação por regra falhou') });
    } catch (erro) {
      request.log.warn({ err: erro }, 'automações por regra não rodaram');
    }
    // D-PROD-629 (P6): na mesma passada, as tarefas longas do MAK IA (só com MAK_IA_JOBS_ENABLED e a tabela).
    // Falhar aqui não derruba as automações.
    // A função tem 60 s: se as automações já gastaram 45 s, as tarefas ficam para a próxima passada.
    let tarefas = { ligadas: false, pegas: 0, desfechos: {} };
    try {
      if (Date.now() - inicio < 45_000) tarefas = await rodarTarefas();
    } catch (erro) {
      request.log.warn({ err: erro }, 'tarefas do assistente não rodaram');
      tarefas = { ligadas: true, pegas: 0, desfechos: { erro: 1 } };
    }
    // D-PROD-631: corte das conversas ao vivo vencidas (ou de todas, com o Realtime desligado ou bloqueado).
    let realtime = { encerradas: 0 };
    try {
      realtime = await encerrarSessoesVencidas({ requestId: request.contexto.requestId });
    } catch (erro) {
      request.log.warn({ err: erro }, 'corte das conversas ao vivo não rodou');
    }
    // D-PROD-632: envios de cotação pendentes (canal voltou ou foi armado). Incertos ficam para revisão.
    let cotacoes = { tentados: 0 };
    try {
      if (Date.now() - inicio < 50_000) cotacoes = await entregarTodasPendentes({ requestId: request.contexto.requestId });
    } catch (erro) {
      request.log.warn({ err: erro }, 'envios de cotação não rodaram');
    }
    // D-PROD-730: a conta do dono da organização excluída há 30 dias.
    try {
      if (Date.now() - inicio < 50_000) {
        const { falhas } = await concluirOrganizacoesVencidas({ requestId: request.contexto.requestId });
        for (const f of falhas) request.log.warn({ err: f.erro, cliente_id: f.cliente_id }, 'fim do prazo de uma organização excluída falhou; tenta de novo na próxima rodada');
      }
    } catch (erro) {
      request.log.warn({ err: erro }, 'fim do prazo das organizações excluídas não rodou');
    }
    // D-PROD-730: a remoção definitiva do que venceu na lixeira (só com LIXEIRA_REMOCAO_LIGADA).
    let lixeira = { ligada: false, removidos: 0 };
    try {
      if (Date.now() - inicio < 50_000) lixeira = await removerVencidos({ requestId: request.contexto.requestId });
    } catch (erro) {
      request.log.warn({ err: erro }, 'remoção dos vencidos da lixeira não rodou');
    }
    // D-PROD-756: o que ficou na fila do WhatsApp quando a função dele não terminou a tempo (só com o canal ligado).
    try {
      // D-PROD-758: os avisos que as automações acabaram de criar, para quem pediu por este canal. Saem com a fila.
      if (Date.now() - inicio < 30_000) await prepararAvisos({ log: request.log });
      const sobra = 55_000 - (Date.now() - inicio);
      if (sobra > 25_000) await tratarFila(app, { prazoMs: sobra });
      await limparCanais();
    } catch (erro) {
      request.log.warn({ err: erro }, 'fila do WhatsApp não rodou');
    }
    // D-PROD-755: os documentos da conversa que passaram do prazo (só com MAK_IA_DOCUMENTOS_ENABLED).
    try {
      if (Date.now() - inicio < 50_000) await removerDocumentosVencidos();
    } catch (erro) {
      request.log.warn({ err: erro }, 'remoção dos documentos vencidos da conversa não rodou');
    }
    let base = realtime.encerradas ? { ...automacoes, realtime } : automacoes;
    if (regras && Object.values(regras).some(Boolean)) base = { ...base, regras };
    if (cotacoes.tentados) base = { ...base, cotacoes };
    if (lixeira.ligada) base = { ...base, lixeira };
    return tarefas.ligadas ? { ...base, tarefas } : base;
  };
  app.get('/automacoes/rodar', rodar);
  app.post('/automacoes/rodar', rodar);
};
