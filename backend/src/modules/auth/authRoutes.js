/**
 * Rotas de autenticação.
 *
 * A rota é fina de propósito: contrato HTTP, validação de forma, chamada do
 * service, conversão do resultado. Nenhuma query Prisma, nenhuma regra.
 *
 * O schema aceita só `login`, `senha` e o opt-in `lembrar` — e `additionalProperties: false`.
 * Rejeita na porta `cliente`, `cliente_id` e qualquer outro campo: o tenant vem
 * do usuário autenticado, não do formulário (D-PROD-33).
 */

import { exigirAuthContext, lerEpocasDaSessao } from '../../shared/auth/authContext.js';
import { tenantContextRequired } from '../../shared/errors/AppError.js';
import {
  TTL_TROCA_SENHA_SEGUNDOS,
  chaveTrocaSenhaInicial,
  lerSessaoTrocaSenha,
  montarPayloadTrocaSenha,
} from '../../shared/auth/trocaSenhaInicial.js';
import { autenticar, dadosDaContaNoContexto, montarPayloadDeSessao, ttlDaSessao } from './authService.js';
import { concluirTrocaSenhaInicial } from './trocaSenhaInicialService.js';
import { SENHA_MAXIMA, SENHA_MINIMA, alterarPropriaSenha, sairDosOutrosAparelhos } from './senhaContaService.js';

const LOGIN_SCHEMA = {
  body: {
    type: 'object',
    required: ['login', 'senha'],
    additionalProperties: false,
    properties: {
      login: { type: 'string', minLength: 1, maxLength: 120, pattern: '\\S' },
      senha: { type: 'string', minLength: 1, maxLength: 512 },
      // "Manter conectado" (D-PROD-136): só muda a validade do token.
      lembrar: { type: 'boolean' },
    },
  },
};

/** D-PROD-294: só o opt-in de validade longa. Nada de identidade no corpo. */
const RENOVAR_SCHEMA = {
  body: {
    type: ['object', 'null'],
    additionalProperties: false,
    properties: {
      lembrar: { type: 'boolean' },
    },
  },
};

/**
 * S04-P2: só a senha temporária e a nova. Nada de identidade no corpo: ela vem
 * do token restrito. `nova_senha` segue o mínimo da troca comum (8).
 */
const TROCA_SENHA_INICIAL_SCHEMA = {
  body: {
    type: 'object',
    required: ['senha_atual', 'nova_senha'],
    additionalProperties: false,
    properties: {
      senha_atual: { type: 'string', minLength: 1, maxLength: 512 },
      nova_senha: { type: 'string', minLength: 8, maxLength: 512 },
    },
  },
};

/**
 * D-PROD-534 (Minha conta): a senha atual, a nova e a confirmação. `lembrar`
 * só diz a validade do token novo deste aparelho, como no login e na renovação.
 */
const ALTERAR_SENHA_SCHEMA = {
  body: {
    type: 'object',
    required: ['senha_atual', 'nova_senha', 'confirmacao_senha'],
    additionalProperties: false,
    properties: {
      senha_atual: { type: 'string', minLength: 1, maxLength: SENHA_MAXIMA },
      nova_senha: { type: 'string', minLength: SENHA_MINIMA, maxLength: SENHA_MAXIMA },
      confirmacao_senha: { type: 'string', minLength: 1, maxLength: SENHA_MAXIMA },
      lembrar: { type: 'boolean' },
    },
  },
};

/** D-PROD-534: nada de identidade no corpo; só a validade do token novo. */
const SAIR_OUTROS_SCHEMA = RENOVAR_SCHEMA;

/** @param {import('fastify').FastifyInstance} app */
export const registrarAuthRoutes = async (app) => {
  app.post('/auth/login', { schema: LOGIN_SCHEMA }, async (request, reply) => {
    const { lembrar = false, ...credenciais } = /** @type {{ login: string, senha: string, lembrar?: boolean }} */ (request.body);
    const identidade = await autenticar(credenciais);

    // S04-P2: senha temporária do primeiro acesso. A senha conferiu, mas a
    // sessão normal NÃO nasce aqui: só um token restrito, de chave e escopo
    // próprios, que serve exclusivamente para trocar a senha.
    if (identidade.trocaSenhaPendente) {
      const tokenTroca = await reply.jwtSign(montarPayloadTrocaSenha(identidade), {
        key: chaveTrocaSenhaInicial(),
        expiresIn: TTL_TROCA_SENHA_SEGUNDOS,
      });
      return reply
        .header('Cache-Control', 'no-store')
        .status(200)
        .send({ troca_senha_obrigatoria: true, token_troca_senha: tokenTroca, expira_em_segundos: TTL_TROCA_SENHA_SEGUNDOS });
    }

    const token = await reply.jwtSign(montarPayloadDeSessao(identidade), {
      expiresIn: ttlDaSessao({ lembrar: lembrar === true }),
    });

    return reply.status(200).send({
      token,
      usuario: {
        id: identidade.usuarioId,
        login: identidade.login,
        nome: identidade.nome,
      },
      cliente_id: identidade.clienteId,
    });
  });

  // Sandbox de preview (Base44): abre o aplicativo sem pedir a senha,
  // autenticando com a conta de bootstrap que já existe no banco. A rota só é
  // registrada com BASE44_PREVIEW_MODE=1 — em qualquer outro valor ela nem
  // existe. A senha fica no servidor: o navegador recebe só o JWT, como no
  // login normal.
  if (process.env.BASE44_PREVIEW_MODE === '1') {
    app.post('/auth/preview', async (_request, reply) => {
      const login = process.env.BOOTSTRAP_USUARIO_LOGIN ?? '';
      const senha = process.env.BOOTSTRAP_USUARIO_SENHA ?? '';
      if (!login || !senha) {
        return reply.status(503).send({ code: 'AUTH_PREVIEW_INDISPONIVEL', message: 'conta de preview não configurada' });
      }

      const identidade = await autenticar({ login, senha });
      if (identidade.trocaSenhaPendente) {
        return reply.status(503).send({ code: 'AUTH_PREVIEW_INDISPONIVEL', message: 'conta de preview exige troca de senha' });
      }

      const token = await reply.jwtSign(montarPayloadDeSessao(identidade), {
        expiresIn: ttlDaSessao({ lembrar: false }),
      });

      return reply.header('Cache-Control', 'no-store').status(200).send({
        token,
        usuario: {
          id: identidade.usuarioId,
          login: identidade.login,
          nome: identidade.nome,
        },
        cliente_id: identidade.clienteId,
      });
    });
  }

  // S04-P2: conclusão da troca obrigatória. Aceita SÓ o token restrito
  // (chave própria + escopo); a conta é relida no service. Nunca emite sessão.
  app.post(
    '/auth/troca-senha-inicial',
    {
      schema: TROCA_SENHA_INICIAL_SCHEMA,
      onRequest: [
        async (request) => {
          try {
            await request.jwtVerify({ key: chaveTrocaSenhaInicial(), algorithms: ['HS256'] });
          } catch (erro) {
            throw tenantContextRequired('etapa de troca de senha expirada ou inválida', { cause: erro });
          }
          request.contexto.trocaSenha = lerSessaoTrocaSenha(/** @type {any} */ (request.user));
        },
      ],
    },
    async (request, reply) => {
      const resultado = await concluirTrocaSenhaInicial(request.contexto.trocaSenha, request.body, {
        requestId: request.contexto.requestId,
      });
      return reply.header('Cache-Control', 'no-store').status(200).send(resultado);
    }
  );

  // D-PROD-294 — renovação da sessão (o app fica conectado até a pessoa sair).
  // Só com uma sessão válida AGORA: `app.autenticar` já conferiu assinatura,
  // validade, conta e cliente ativos e as épocas atuais. O token novo leva as
  // MESMAS épocas, então suspender, trocar senha ou papel continua derrubando a
  // sessão renovada. Tenant e conta vêm do token, nunca do corpo.
  app.post('/auth/renovar', { schema: RENOVAR_SCHEMA, onRequest: [app.autenticar] }, async (request, reply) => {
    const auth = exigirAuthContext(request.contexto.auth);
    const epocas = lerEpocasDaSessao(request.user);
    const { lembrar = false } = /** @type {{ lembrar?: boolean }} */ (request.body ?? {});
    const token = await reply.jwtSign(
      montarPayloadDeSessao({
        clienteId: auth.clienteId,
        usuarioId: auth.usuarioId,
        login: auth.login,
        clienteSessaoEpoca: epocas.cliente,
        usuarioSessaoEpoca: epocas.usuario,
      }),
      { expiresIn: ttlDaSessao({ lembrar: lembrar === true }) }
    );
    return reply.header('Cache-Control', 'no-store').status(200).send({ token });
  });

  // D-PROD-534 — Minha conta. As outras sessões da conta caem (época +1); a
  // deste aparelho continua com um token novo, assinado com a época nova e a
  // MESMA época do cliente. Tenant e conta vêm do token, nunca do corpo.
  /**
   * @param {import('fastify').FastifyRequest} request
   * @param {import('fastify').FastifyReply} reply
   * @param {number} usuarioSessaoEpoca
   */
  const tokenDesteAparelho = async (request, reply, usuarioSessaoEpoca) => {
    const auth = exigirAuthContext(request.contexto.auth);
    const epocas = lerEpocasDaSessao(request.user);
    const { lembrar = false } = /** @type {{ lembrar?: boolean }} */ (request.body ?? {});
    return reply.jwtSign(
      montarPayloadDeSessao({
        clienteId: auth.clienteId,
        usuarioId: auth.usuarioId,
        login: auth.login,
        clienteSessaoEpoca: epocas.cliente,
        usuarioSessaoEpoca,
      }),
      { expiresIn: ttlDaSessao({ lembrar: lembrar === true }) }
    );
  };

  app.post('/auth/alterar-senha', { schema: ALTERAR_SENHA_SCHEMA, onRequest: [app.autenticar] }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const { usuarioSessaoEpoca } = await alterarPropriaSenha(
      request.contexto,
      lerEpocasDaSessao(request.user),
      /** @type {Record<string, unknown>} */ (request.body)
    );
    const token = await tokenDesteAparelho(request, reply, usuarioSessaoEpoca);
    return reply.header('Cache-Control', 'no-store').status(200).send({ senha_alterada: true, outras_sessoes_encerradas: true, token });
  });

  app.post('/auth/sair-outros-aparelhos', { schema: SAIR_OUTROS_SCHEMA, onRequest: [app.autenticar] }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const { usuarioSessaoEpoca } = await sairDosOutrosAparelhos(request.contexto, lerEpocasDaSessao(request.user));
    const token = await tokenDesteAparelho(request, reply, usuarioSessaoEpoca);
    return reply.header('Cache-Control', 'no-store').status(200).send({ outras_sessoes_encerradas: true, token });
  });

  // Devolve o contexto derivado do token. Serve de prova viva de que o tenant
  // vem da sessão: nada no corpo ou na query influencia esta resposta.
  app.get('/auth/contexto', { onRequest: [app.autenticar] }, async (request) => {
    const auth = exigirAuthContext(request.contexto.auth);
    // Papel (só para o menu) e nome de exibição: relidos do banco a cada chamada, nunca do token.
    const conta = await dadosDaContaNoContexto(auth);
    return {
      cliente_id: auth.clienteId,
      usuario_id: auth.usuarioId,
      login: auth.login,
      nome: conta.nome,
      administrador_fazenda: conta.administrador_fazenda,
      request_id: request.contexto.requestId,
    };
  });
};
