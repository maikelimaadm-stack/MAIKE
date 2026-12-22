/**
 * Rotas do MAIKE Admin (D-PROD-70) — `/admin-maike/*`.
 *
 * Nenhuma rota aqui aceita JWT de tenant nem instala `auth_context`. O token
 * de sessão só trafega no cookie `HttpOnly`; o corpo das respostas nunca o
 * carrega (só o CSRF, que sozinho não autentica).
 */

import {
  alterarLoginAdmin,
  alterarSenhaAdmin,
  comoAdminPublico,
  confirmarInscricaoMfa,
  encerrarSessaoAdmin,
  etapaDaSessao,
  iniciarInscricaoMfa,
  listarSessoesAdmin,
  loginAdmin,
  primeiroAcessoDisponivel,
  primeiroAcessoProprietario,
  regenerarCodigosAdmin,
  revogarOutrasSessoesAdmin,
  verificarMfaAdmin,
} from './adminService.js';
import {
  consumirTentativa,
  definirCookieAdmin,
  exigirOrigemAdmin,
  exigirSessaoAdmin,
  limparCookieAdmin,
} from './adminSessao.js';
import { csrfDaSessao, exigirChaveAdminConfigurada } from './adminCrypto.js';
import { obterVisaoAdminCatalogo, validarCatalogoAdmin } from '../catalogoGlobal/catalogoAdminVisao.js';
import {
  LIMITE_MAXIMO_ADMIN,
  PADRAO_ID,
  listarClientes,
  listarEmpresasDoCliente,
  listarUsuariosDoCliente,
  obterCliente,
} from './adminClientesService.js';
import { JUSTIFICATIVA_MIN, PADRAO_REVISAO, alterarSituacaoCliente, criarCliente, editarCliente, revisaoCliente, revisaoRequerida } from './adminClientesGestaoService.js';
import { obterManifesto } from '../catalogoGlobal/catalogoGlobalService.js';
import { PADRAO_REVISAO_USUARIO, exigirReemissaoHabilitada, reemitirSenhaUsuario } from './adminUsuarioSenhaService.js';
import { ORIGENS } from '../../shared/request/origemDaRequisicao.js';

const PREFIX = '/admin-maike';
const corpo = (properties, required = []) => ({
  body: { type: 'object', additionalProperties: false, required, properties },
});
const TEXTO = (max) => ({ type: 'string', minLength: 1, maxLength: max });
const CODIGO_MFA = { type: 'string', minLength: 6, maxLength: 12 };

/** Limites por IP (por processo); o bloqueio por conta é persistido no banco. */
const LIMITE_LOGIN = { limite: 10, janelaMs: 15 * 60_000 };
const LIMITE_MFA = { limite: 20, janelaMs: 15 * 60_000 };
const LIMITE_CONTA = { limite: 10, janelaMs: 15 * 60_000 };
const LIMITE_PRIMEIRO_ACESSO = { limite: 5, janelaMs: 15 * 60_000 };
const LIMITE_GESTAO_CLIENTES = { limite: 60, janelaMs: 15 * 60_000 };
/** S04-P3: reemissão de senha é operação de alto risco (reautenticação a cada uso). */
const LIMITE_REEMITIR_SENHA = { limite: 10, janelaMs: 15 * 60_000 };

const ctx = (request) => ({
  ip: request.ip,
  userAgent: request.headers['user-agent'],
  requestId: request.contexto.requestId,
  origem: ORIGENS.ADMINISTRACAO,
  admin: request.contexto.adminPrincipal,
  sessao: request.contexto.sessaoAdmin,
});

const respostaSessao = (reply, { token, sessao, csrf }, admin, extra = {}) => {
  definirCookieAdmin(reply, token, sessao.expira_em);
  return {
    etapa: etapaDaSessao(sessao, admin),
    admin: comoAdminPublico(admin),
    csrf_token: csrf,
    expira_em: sessao.expira_em.toISOString(),
    ...extra,
  };
};

/** @param {import('fastify').FastifyInstance} app */
export const registrarAdminMaikeRoutes = async (app) => {
  const preMfa = [exigirSessaoAdmin({ permitirSemMfa: true })];
  const verificada = [exigirSessaoAdmin()];

  // S03: nenhuma resposta do MAIKE Admin vai para cache de navegador ou proxy
  // (sessão, CSRF, dados de clientes e a senha temporária do cadastro). O
  // plugin é encapsulado: o hook vale só para as rotas `/admin-maike/*`.
  app.addHook('onSend', async (_request, reply, payload) => {
    reply.header('cache-control', 'no-store');
    return payload;
  });

  // Primeiro acesso pela web (D-PROD-78): só enquanto não há proprietário, e só
  // com a prova de posse da ADMIN_MAIKE_CHAVE. Depois, 409 para sempre.
  app.get(`${PREFIX}/primeiro-acesso`, async () => {
    exigirChaveAdminConfigurada();
    return { disponivel: await primeiroAcessoDisponivel() };
  });

  app.post(
    `${PREFIX}/primeiro-acesso`,
    { schema: corpo({ chave: TEXTO(512), login: TEXTO(120), senha: TEXTO(256) }, ['chave', 'login', 'senha']) },
    async (request, reply) => {
      exigirOrigemAdmin(request);
      consumirTentativa(`primeiro:${request.ip}`, LIMITE_PRIMEIRO_ACESSO);
      exigirChaveAdminConfigurada();
      const body = /** @type {{chave: string, login: string, senha: string}} */ (request.body);
      const admin = await primeiroAcessoProprietario({
        chave: body.chave,
        login: body.login,
        senha: body.senha,
        ip: request.ip,
        requestId: request.contexto.requestId,
      });
      reply.code(201);
      return { criado: true, admin };
    }
  );

  app.post(
    `${PREFIX}/auth/login`,
    { schema: corpo({ login: TEXTO(120), senha: TEXTO(256) }, ['login', 'senha']) },
    async (request, reply) => {
      exigirOrigemAdmin(request);
      consumirTentativa(`login:${request.ip}`, LIMITE_LOGIN);
      const body = /** @type {{login: string, senha: string}} */ (request.body);
      const r = await loginAdmin({ ...ctx(request), login: body.login, senha: body.senha });
      return respostaSessao(reply, r, r.admin);
    }
  );

  app.post(
    `${PREFIX}/auth/mfa`,
    {
      onRequest: preMfa,
      schema: corpo({ codigo: CODIGO_MFA, codigo_recuperacao: { type: 'string', minLength: 10, maxLength: 16 } }),
    },
    async (request, reply) => {
      consumirTentativa(`mfa:${request.ip}`, LIMITE_MFA);
      const body = /** @type {{codigo?: string, codigo_recuperacao?: string}} */ (request.body ?? {});
      const c = ctx(request);
      const r = await verificarMfaAdmin({ ...c, codigo: body.codigo, codigoRecuperacao: body.codigo_recuperacao });
      return respostaSessao(reply, r, { ...c.admin }, 'restantes' in r ? { codigos_restantes: r.restantes } : {});
    }
  );

  app.post(`${PREFIX}/mfa/inscricao`, { onRequest: preMfa, schema: corpo({}) }, async (request) => {
    consumirTentativa(`mfa:${request.ip}`, LIMITE_MFA);
    return iniciarInscricaoMfa(ctx(request));
  });

  app.post(
    `${PREFIX}/mfa/confirmar`,
    { onRequest: preMfa, schema: corpo({ codigo: CODIGO_MFA }, ['codigo']) },
    async (request, reply) => {
      consumirTentativa(`mfa:${request.ip}`, LIMITE_MFA);
      const c = ctx(request);
      const r = await confirmarInscricaoMfa({ ...c, codigo: /** @type {any} */ (request.body).codigo });
      return respostaSessao(reply, r, { ...c.admin, mfa_ativo: true }, { codigos_recuperacao: r.codigos_recuperacao });
    }
  );

  app.get(`${PREFIX}/sessao`, { onRequest: preMfa }, async (request) => {
    const { admin, sessao } = ctx(request);
    return {
      etapa: etapaDaSessao(sessao, admin),
      admin: comoAdminPublico(admin),
      csrf_token: csrfDaSessao(sessao.id),
      expira_em: sessao.expira_em.toISOString(),
    };
  });

  app.post(`${PREFIX}/auth/logout`, { onRequest: preMfa, schema: corpo({}) }, async (request, reply) => {
    await encerrarSessaoAdmin(ctx(request));
    limparCookieAdmin(reply);
    return reply.status(204).send();
  });

  // ─── Conta e segurança ───────────────────────────────────────────────────

  const reauth = { senha_atual: TEXTO(256), codigo_mfa: CODIGO_MFA };

  app.post(
    `${PREFIX}/conta/senha`,
    { onRequest: verificada, schema: corpo({ ...reauth, nova_senha: TEXTO(256) }, ['senha_atual', 'codigo_mfa', 'nova_senha']) },
    async (request, reply) => {
      consumirTentativa(`conta:${request.ip}`, LIMITE_CONTA);
      const b = /** @type {any} */ (request.body);
      await alterarSenhaAdmin({ ...ctx(request), senhaAtual: b.senha_atual, codigoMfa: b.codigo_mfa, novaSenha: b.nova_senha });
      limparCookieAdmin(reply);
      return { sessoes_revogadas: true };
    }
  );

  app.post(
    `${PREFIX}/conta/login`,
    { onRequest: verificada, schema: corpo({ ...reauth, novo_login: TEXTO(120) }, ['senha_atual', 'codigo_mfa', 'novo_login']) },
    async (request, reply) => {
      consumirTentativa(`conta:${request.ip}`, LIMITE_CONTA);
      const b = /** @type {any} */ (request.body);
      await alterarLoginAdmin({ ...ctx(request), senhaAtual: b.senha_atual, codigoMfa: b.codigo_mfa, novoLogin: b.novo_login });
      limparCookieAdmin(reply);
      return { sessoes_revogadas: true };
    }
  );

  app.post(
    `${PREFIX}/conta/codigos-recuperacao`,
    { onRequest: verificada, schema: corpo(reauth, ['senha_atual', 'codigo_mfa']) },
    async (request) => {
      consumirTentativa(`conta:${request.ip}`, LIMITE_CONTA);
      const b = /** @type {any} */ (request.body);
      return { codigos_recuperacao: await regenerarCodigosAdmin({ ...ctx(request), senhaAtual: b.senha_atual, codigoMfa: b.codigo_mfa }) };
    }
  );

  app.get(`${PREFIX}/conta/sessoes`, { onRequest: verificada }, async (request) => listarSessoesAdmin(ctx(request)));

  app.post(`${PREFIX}/conta/sessoes/revogar-outras`, { onRequest: verificada, schema: corpo({}) }, async (request) => ({
    revogadas: await revogarOutrasSessoesAdmin(ctx(request)),
  }));

  // ─── Catálogo (leitura administrativa completa) ──────────────────────────

  app.get(`${PREFIX}/catalogo`, { onRequest: verificada }, async () => obterVisaoAdminCatalogo());
  // Revisão atual (CAS entre passos de um fluxo com várias escritas).
  app.get(`${PREFIX}/catalogo/revisao`, { onRequest: verificada }, async () => obterManifesto());
  app.get(`${PREFIX}/catalogo/validacao`, { onRequest: verificada }, async () => validarCatalogoAdmin());

  // ─── Clientes da plataforma (MAIKE-SAAS-ADMIN-S01) — somente leitura ─────
  // Só GET, só com sessão verificada (MFA). `:id` é o alvo da consulta, nunca
  // uma sessão de fazenda; não existe rota de escrita, troca de tenant ou
  // "entrar como cliente".

  const PAGINA = {
    limit: { type: 'integer', minimum: 1, maximum: LIMITE_MAXIMO_ADMIN },
    cursor: { type: 'string', minLength: 1, maxLength: 512 },
  };
  const querystring = (properties) => ({ type: 'object', additionalProperties: false, properties });
  const PARAMS_ID = {
    type: 'object',
    additionalProperties: false,
    required: ['id'],
    properties: { id: { type: 'string', pattern: PADRAO_ID } },
  };
  const idDe = (request) => /** @type {{ id: string }} */ (request.params).id;

  app.get(
    `${PREFIX}/clientes`,
    {
      onRequest: verificada,
      schema: {
        querystring: querystring({
          ...PAGINA,
          q: { type: 'string', maxLength: 120 },
          ativo: { type: 'string', enum: ['true', 'false'] },
        }),
      },
    },
    async (request) => listarClientes(/** @type {any} */ (request.query))
  );

  app.get(
    `${PREFIX}/clientes/:id`,
    { onRequest: verificada, schema: { params: PARAMS_ID, querystring: querystring({}) } },
    async (request, reply) => {
      const r = await obterCliente(idDe(request));
      // S03-R2: revisão da ficha em cabeçalho (a projeção JSON da S01 não muda).
      reply.header('etag', revisaoCliente(r.cliente));
      return r;
    }
  );

  app.get(
    `${PREFIX}/clientes/:id/usuarios`,
    { onRequest: verificada, schema: { params: PARAMS_ID, querystring: querystring(PAGINA) } },
    async (request) => listarUsuariosDoCliente(idDe(request), /** @type {any} */ (request.query))
  );

  app.get(
    `${PREFIX}/clientes/:id/empresas`,
    { onRequest: verificada, schema: { params: PARAMS_ID, querystring: querystring(PAGINA) } },
    async (request) => listarEmpresasDoCliente(idDe(request), /** @type {any} */ (request.query))
  );

  // ─── Gestão de clientes (MAIKE-SAAS-ADMIN-S03) ───────────────────────────
  // Escritas só com sessão verificada; a guarda exige Origin permitida e CSRF
  // em todo método que não é leitura. Contratos fechados: nada de id,
  // cliente_id, papel, senha, admin_id ou contadores no corpo.

  const NOME = { type: 'string', minLength: 1, maxLength: 255, pattern: '\\S' };
  const CODIGO = { type: 'string', pattern: '^[A-Za-z0-9][A-Za-z0-9-]{1,62}[A-Za-z0-9]$' };
  const LOGIN = { type: 'string', minLength: 3, maxLength: 120, pattern: '^\\S+$' };
  const semConsulta = querystring({});
  /** If-Match obrigatório e bem formado; ausente/malformado = 428, sem caminho desprotegido. */
  const revisaoDe = (request) => {
    const v = request.headers['if-match'];
    if (typeof v !== 'string' || !PADRAO_REVISAO.test(v)) throw revisaoRequerida();
    return v;
  };
  /** Resposta da escrita devolve a revisão nova, para a próxima alteração. */
  const comRevisao = (reply, r) => {
    reply.header('etag', revisaoCliente(r.cliente));
    return r;
  };

  app.post(
    `${PREFIX}/clientes`,
    {
      onRequest: verificada,
      schema: {
        querystring: semConsulta,
        ...corpo(
          {
            nome: NOME,
            codigo: CODIGO,
            administrador: {
              type: 'object',
              additionalProperties: false,
              required: ['nome', 'login'],
              properties: { nome: NOME, login: LOGIN },
            },
          },
          ['nome', 'codigo', 'administrador']
        ),
      },
    },
    async (request, reply) => {
      consumirTentativa(`clientes:${request.ip}`, LIMITE_GESTAO_CLIENTES);
      const r = await criarCliente(/** @type {any} */ (request.body), ctx(request));
      reply.code(201);
      return r;
    }
  );

  app.patch(
    `${PREFIX}/clientes/:id`,
    {
      onRequest: verificada,
      schema: { params: PARAMS_ID, querystring: semConsulta, body: { ...corpo({ nome: NOME, codigo: CODIGO }).body, minProperties: 1 } },
    },
    async (request, reply) => {
      consumirTentativa(`clientes:${request.ip}`, LIMITE_GESTAO_CLIENTES);
      const revisao = revisaoDe(request);
      return comRevisao(reply, await editarCliente(idDe(request), /** @type {any} */ (request.body), { ...ctx(request), revisao }));
    }
  );

  app.post(
    `${PREFIX}/clientes/:id/situacao`,
    {
      onRequest: verificada,
      schema: {
        params: PARAMS_ID,
        querystring: semConsulta,
        ...corpo({ ativo: { type: 'boolean' }, justificativa: { type: 'string', minLength: JUSTIFICATIVA_MIN, maxLength: 500 } }, ['ativo', 'justificativa']),
      },
    },
    async (request, reply) => {
      consumirTentativa(`clientes:${request.ip}`, LIMITE_GESTAO_CLIENTES);
      const revisao = revisaoDe(request);
      return comRevisao(reply, await alterarSituacaoCliente(idDe(request), /** @type {any} */ (request.body), { ...ctx(request), revisao }));
    }
  );

  // ─── Reemissão de senha temporária (MAIKE-SAAS-ADMIN-S04-P3 PR01) ────────
  // Sessão verificada (MFA) + Origin/CSRF (guarda) + reautenticação (senha
  // atual + TOTP novo, no service) + revisão DA CONTA em If-Match. O corpo não
  // aceita senha escolhida, ids, papel, época nem pendência: só justificativa e
  // as credenciais da reautenticação, que nunca são auditadas nem ecoadas.
  // R1: o gate de ativação roda PRIMEIRO (antes da sessão, do corpo, do limite,
  // do TOTP e de qualquer consulta): desligado = 503 sem tocar no banco.
  app.post(
    `${PREFIX}/clientes/:id/usuarios/:usuarioId/reemitir-senha`,
    {
      onRequest: [exigirReemissaoHabilitada, ...verificada],
      schema: {
        params: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'usuarioId'],
          properties: { id: { type: 'string', pattern: PADRAO_ID }, usuarioId: { type: 'string', pattern: PADRAO_ID } },
        },
        querystring: semConsulta,
        ...corpo(
          {
            justificativa: { type: 'string', minLength: JUSTIFICATIVA_MIN, maxLength: 500 },
            senha_admin_atual: TEXTO(256),
            codigo_mfa: CODIGO_MFA,
          },
          ['justificativa', 'senha_admin_atual', 'codigo_mfa']
        ),
      },
    },
    async (request) => {
      consumirTentativa(`reemitir:${request.ip}`, LIMITE_REEMITIR_SENHA);
      const v = request.headers['if-match'];
      if (typeof v !== 'string' || !PADRAO_REVISAO_USUARIO.test(v)) throw revisaoRequerida();
      const { id, usuarioId } = /** @type {{ id: string, usuarioId: string }} */ (request.params);
      return reemitirSenhaUsuario(id, usuarioId, /** @type {any} */ (request.body), { ...ctx(request), revisao: v });
    }
  );
};
