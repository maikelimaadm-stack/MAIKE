/**
 * Rotas do Assistente (D-PROD-230; lançamento com confirmação desde o D-PROD-596).
 *
 * Corpo fechado (`additionalProperties: false`): `cliente_id` ou qualquer chave fora
 * do schema vira 400. O tenant vem só da sessão; a fazenda é a aberta no mapa e o
 * serviço confere que ela é deste tenant. É POST porque leva a pergunta e o histórico,
 * mas não grava nada.
 */

import { exigirAuthContext } from '../../shared/auth/authContext.js';
import { AppError } from '../../shared/errors/AppError.js';
import { TELAS, porTela } from '../../shared/auth/autorizacaoTela.js';
import { ORIGENS, comOrigem } from '../../shared/request/origemDaRequisicao.js';
import { CABECALHO_APARELHO } from '../../shared/request/requestContext.js';
import { perguntar } from './assistenteService.js';
import { CONTEXTO_SCHEMA } from '../../conhecimentoProduto/contextoDaTela.js';
import { confirmarLancamento, lerVale, METODOS_DE_LANCAMENTO, TAMANHO_MAXIMO_VALE } from './assistenteLancamentos.js';
import { apagarConversa, cancelarCartao, carregarConversa, falasParaMostrar, marcarCartaoLancadoNaConversa } from './assistenteConversa.js';
import { exigirEmpresaDoTenant } from '../gestao/gestaoComum.js';
import { cancelarTarefa, listarTarefas, pedirTarefa } from './assistenteTarefas.js';
import { getPrismaClient } from '../../database/prismaClient.js';
import { CABECALHO_ENSAIO, segredoDoEnsaio } from './assistenteEnsaio.js';
import { MAX_TEXTO_VOZ, sintetizarFala, vozNaoConfigurada } from './assistenteVozNatural.js';
import { autorizarConector, importarExtrato, MAX_CONTEUDO } from './conectorExtrato.js';
import { aprovarCotacao, criarCotacao, registrarConsentimento, registrarResposta, trocarCanal, verCotacao, CANAIS, MAX_FORNECEDORES, MAX_ITENS } from './assistenteCotacoes.js';
import { abrirSessao, encerrarSessao, estadoRealtime, MAX_SDP } from './assistenteRealtime.js';
import { MAX_AUDIO_BYTES, provedorDeVoz, sintetizarFalaOpenAI, transcreverAudio } from './assistenteVozOpenAI.js';
import { MAX_ARQUIVOS_POR_LEITURA, estadoDocumentos, lerDocumentos, receberDocumento, removerDocumento, verDocumento } from './documentos/documentosService.js';
import { TAMANHO_MAXIMO } from './documentos/formatoDoArquivo.js';
import { emEnsaioDesfeito } from '../../database/prismaClient.js';

const ID = { type: 'string', minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9_-]+$' };

export const MAX_HISTORICO = 10;

const PERGUNTAR_SCHEMA = {
  body: {
    type: 'object',
    required: ['empresa_id', 'pergunta'],
    additionalProperties: false,
    properties: {
      empresa_id: ID,
      pergunta: { type: 'string', minLength: 1, maxLength: 1000, pattern: '\\S' },
      // Só uma dica de contexto (a tela aberta). Nunca escolhe tenant nem fazenda.
      tela: { type: 'string', minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9_-]+$' },
      // D-PROD-598: a pergunta veio falada (transcrição) e a resposta vai ser ouvida.
      por_voz: { type: 'boolean' },
      // D-PROD-604: o que a tela mostrava (pista para a pergunta, nunca gravada nem tratada como fato).
      contexto: structuredClone(CONTEXTO_SCHEMA),
      // D-PROD-755: documentos já lidos que entram na pergunta, como dado.
      documentos: { type: 'array', maxItems: MAX_ARQUIVOS_POR_LEITURA, items: ID },
      historico: {
        type: 'array',
        maxItems: MAX_HISTORICO,
        items: {
          type: 'object',
          required: ['papel', 'texto'],
          additionalProperties: false,
          properties: {
            papel: { type: 'string', enum: ['usuario', 'assistente'] },
            texto: { type: 'string', minLength: 1, maxLength: 4000 },
          },
        },
      },
    },
  },
};

/**
 * Cabeçalhos da chamada interna: o token de quem está no chat e o id da requisição do chat (D-PROD-703). Com o mesmo
 * id, a linha do lançamento e a do cartão (`AssistenteCartao`) ficam ligadas na trilha: é assim que se sabe que foi pela IA.
 * @param {import('fastify').FastifyRequest} request
 * @returns {Record<string, string>}
 */
const cabecalhosDe = (request) => ({ authorization: String(request.headers.authorization ?? ''), 'x-request-id': /** @type {any} */ (request).contexto.requestId });

/**
 * D-PROD-589: a consulta do catálogo (consultar_sistema) roda a rota GET real dentro do próprio servidor, com
 * o MESMO token de quem perguntou: passa pela autenticação, pela guarda e pelo schema da rota.
 * @param {import('fastify').FastifyRequest} request
 */
const chamarRotaDe = (request) => async (/** @type {'GET'} */ metodo, /** @type {string} */ url, /** @type {Record<string, string>} */ query) => {
  if (metodo !== 'GET') throw new AppError('REQUEST_VALIDATION_FAILED', 'o assistente só consulta');
  const r = await request.server.inject({ method: 'GET', url, query, headers: cabecalhosDe(request) });
  return { statusCode: r.statusCode, body: r.body };
};

/**
 * D-PROD-596: o lançamento roda a rota real (POST; D-PROD-599: também PATCH e DELETE) dentro do próprio servidor, com o MESMO token de quem está no
 * chat (autenticação, guarda, schema, recibo e auditoria da rota). Com `ensaio`, a rota para depois da
 * autenticação e do schema, sem guarda nem handler: nada é gravado (assistenteEnsaio.js).
 * @param {import('fastify').FastifyRequest} request
 * @returns {import('./assistenteLancamentos.js').EscreverRota}
 */
const escreverRotaDe = (request) => async (metodo, url, corpo, opcoes = {}) => {
  if (!METODOS_DE_LANCAMENTO.includes(metodo)) throw new AppError('REQUEST_VALIDATION_FAILED', 'método de lançamento não permitido');
  const headers = cabecalhosDe(request);
  if (opcoes.ensaio) headers[CABECALHO_ENSAIO] = segredoDoEnsaio();
  // D-PROD-703: a trilha do lançamento diz que foi pelo MAK IA, e de qual aparelho.
  if (request.contexto.aparelhoId) headers[CABECALHO_APARELHO] = request.contexto.aparelhoId;
  const origem = request.contexto.origem === ORIGENS.WHATSAPP ? ORIGENS.WHATSAPP : ORIGENS.IA;
  const r = await comOrigem(origem, () => request.server.inject({ method: metodo, url, payload: corpo, headers }));
  return { statusCode: r.statusCode, body: r.body };
};

/**
 * D-PROD-607: o ensaio completo. Roda os passos na rota real, com o token de quem está no chat, dentro de uma
 * transação que SEMPRE volta atrás (`emEnsaioDesfeito`): passa pela guarda, pelo validador e pela gravação de verdade,
 * e nada fica. Cada passo acerta o corpo dentro da transação (vê o que os anteriores fariam). Para no primeiro
 * que falha.
 * @param {import('fastify').FastifyRequest} request
 * @returns {import('./assistenteLancamentos.js').EnsaiarRotas}
 */
const ensaiarRotasDe = (request) => async (passos) => emEnsaioDesfeito(async () => {
  /** @type {Array<{ statusCode?: number, body?: string, corpo?: any, recusa?: string }>} */
  const resultados = [];
  for (const passo of passos) {
    if (!METODOS_DE_LANCAMENTO.includes(/** @type {any} */ (passo.metodo))) throw new AppError('REQUEST_VALIDATION_FAILED', 'método de lançamento não permitido');
    let corpo;
    try {
      corpo = await passo.corpo();
    } catch (e) {
      if (!(e instanceof AppError)) throw e;
      resultados.push({ recusa: e.message });
      break;
    }
    const r = await request.server.inject({ method: /** @type {any} */ (passo.metodo), url: passo.url, payload: corpo, headers: cabecalhosDe(request) });
    resultados.push({ statusCode: r.statusCode, body: r.body, corpo });
    if (r.statusCode >= 400) break;
  }
  return resultados;
});

const CONFIRMAR_SCHEMA = {
  body: {
    type: 'object',
    required: ['vale'],
    additionalProperties: false,
    properties: { vale: { type: 'string', minLength: 10, maxLength: TAMANHO_MAXIMO_VALE, pattern: '^[A-Za-z0-9_.-]+$' } },
  },
};

/** D-PROD-629: pedido de tarefa longa (o serviço confere tipo, período e tipos de evento). */
const TAREFA_SCHEMA = {
  body: {
    type: 'object',
    required: ['empresa_id', 'tipo', 'parametros'],
    additionalProperties: false,
    properties: {
      empresa_id: { type: 'string', minLength: 1, maxLength: 64 },
      tipo: { type: 'string', minLength: 1, maxLength: 40 },
      parametros: {
        type: 'object',
        additionalProperties: false,
        required: ['desde', 'ate'],
        properties: {
          desde: { type: 'string', minLength: 10, maxLength: 10 },
          ate: { type: 'string', minLength: 10, maxLength: 10 },
          tipos: { type: 'array', maxItems: 50, items: { type: 'string', minLength: 1, maxLength: 80 } },
        },
      },
    },
  },
};
const TAREFA_ID_SCHEMA = {
  params: { type: 'object', required: ['id'], additionalProperties: false, properties: { id: { type: 'string', pattern: '^[A-Za-z0-9_-]{1,64}$' } } },
};

/** D-PROD-623: a conversa guardada é de UMA fazenda (a aberta no topo); nada mais na consulta. */
const CONVERSA_SCHEMA = {
  querystring: {
    type: 'object',
    required: ['empresa_id'],
    additionalProperties: false,
    properties: { empresa_id: ID },
  },
};

/** D-PROD-605: só o texto a falar (o cliente já tirou o markdown). */
const VOZ_SCHEMA = {
  body: {
    type: 'object',
    required: ['texto'],
    additionalProperties: false,
    properties: {
      texto: { type: 'string', minLength: 1, maxLength: MAX_TEXTO_VOZ, pattern: '\\S' },
      empresa_id: { type: 'string', minLength: 1, maxLength: 64 },
    },
  },
};

/** D-PROD-633: conector de extrato (só leitura). */
const AUTORIZAR_CONECTOR_SCHEMA = {
  body: {
    type: 'object',
    required: ['empresa_id', 'autorizar'],
    additionalProperties: false,
    properties: { empresa_id: { type: 'string', minLength: 1, maxLength: 64 }, autorizar: { type: 'boolean' }, dias: { type: 'integer', minimum: 1, maximum: 90 } },
  },
};
const IMPORTAR_EXTRATO_SCHEMA = {
  body: {
    type: 'object',
    required: ['empresa_id', 'conta', 'formato', 'conteudo'],
    additionalProperties: false,
    properties: {
      empresa_id: { type: 'string', minLength: 1, maxLength: 64 },
      conta: { type: 'string', minLength: 1, maxLength: 40 },
      formato: { type: 'string', enum: ['ofx', 'csv'] },
      conteudo: { type: 'string', minLength: 1, maxLength: MAX_CONTEUDO },
    },
  },
};

/** D-PROD-632: cotações por canal. */
const ID_COT = { type: 'string', minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9-]+$' };
const CANAL = { type: 'string', enum: [...CANAIS] };
const COTACAO_SCHEMA = {
  body: {
    type: 'object',
    required: ['empresa_id', 'titulo', 'validade', 'canal', 'itens', 'fornecedores'],
    additionalProperties: false,
    properties: {
      empresa_id: ID_COT,
      titulo: { type: 'string', minLength: 1, maxLength: 200 },
      validade: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' },
      canal: CANAL,
      itens: {
        type: 'array',
        minItems: 1,
        maxItems: MAX_ITENS,
        items: {
          type: 'object',
          required: ['descricao', 'quantidade', 'unidade'],
          additionalProperties: false,
          properties: { descricao: { type: 'string', minLength: 1, maxLength: 200 }, quantidade: { type: 'number', exclusiveMinimum: 0 }, unidade: { type: 'string', minLength: 1, maxLength: 20 } },
        },
      },
      fornecedores: { type: 'array', minItems: 1, maxItems: MAX_FORNECEDORES, items: ID_COT },
    },
  },
};
const COT_PARAMS = { type: 'object', required: ['id'], additionalProperties: false, properties: { id: ID_COT } };
const APROVAR_COT_SCHEMA = {
  params: COT_PARAMS,
  body: { type: 'object', required: ['operation_id'], additionalProperties: false, properties: { operation_id: { type: 'string', minLength: 8, maxLength: 128 } } },
};
const CANAL_ENVIO_SCHEMA = {
  params: { type: 'object', required: ['id', 'envio'], additionalProperties: false, properties: { id: ID_COT, envio: ID_COT } },
  body: { type: 'object', required: ['canal'], additionalProperties: false, properties: { canal: CANAL } },
};
const CONSENTIMENTO_SCHEMA = {
  body: {
    type: 'object',
    required: ['empresa_id', 'fornecedor_id', 'canal', 'aceito'],
    additionalProperties: false,
    properties: { empresa_id: ID_COT, fornecedor_id: ID_COT, canal: CANAL, aceito: { type: 'boolean' } },
  },
};
const RESPOSTA_COT_SCHEMA = {
  body: {
    type: 'object',
    required: ['empresa_id', 'texto'],
    additionalProperties: false,
    properties: { empresa_id: ID_COT, texto: { type: 'string', minLength: 1, maxLength: 4000 }, citada: { type: 'string', maxLength: 4000 }, fornecedor_id: ID_COT },
  },
};

/** D-PROD-631: oferta SDP do app (só áudio). */
const REALTIME_SCHEMA = {
  body: {
    type: 'object',
    required: ['empresa_id', 'sdp'],
    additionalProperties: false,
    properties: { empresa_id: { type: 'string', minLength: 1, maxLength: 64 }, sdp: { type: 'string', minLength: 10, maxLength: MAX_SDP } },
  },
};
const REALTIME_ID_SCHEMA = {
  params: { type: 'object', required: ['id'], additionalProperties: false, properties: { id: { type: 'string', minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9-]+$' } } },
};

/** D-PROD-630: áudio curto em base64 (até ~1 MB de áudio). */
const TRANSCREVER_SCHEMA = {
  body: {
    type: 'object',
    required: ['audio', 'tipo'],
    additionalProperties: false,
    properties: {
      audio: { type: 'string', minLength: 1, maxLength: Math.ceil((MAX_AUDIO_BYTES * 4) / 3) + 4 },
      tipo: { type: 'string', minLength: 1, maxLength: 64 },
      empresa_id: { type: 'string', minLength: 1, maxLength: 64 },
    },
  },
};

/** D-PROD-755: o arquivo em base64 (3 MB viram 4 MB de texto, abaixo do teto da Vercel). */
const DOCUMENTO_ENVIAR = { body: { type: 'object', required: ['empresa_id', 'nome', 'conteudo'], additionalProperties: false, properties: { empresa_id: ID, nome: { type: 'string', minLength: 1, maxLength: 200 }, conteudo: { type: 'string', minLength: 4, maxLength: Math.ceil(TAMANHO_MAXIMO / 3) * 4 + 4 } } } };
const DOCUMENTO_LER = { body: { type: 'object', required: ['empresa_id', 'documentos'], additionalProperties: false, properties: { empresa_id: ID, documentos: { type: 'array', minItems: 1, maxItems: MAX_ARQUIVOS_POR_LEITURA, items: ID }, operacao: { type: 'string', maxLength: 80, pattern: '^[a-z][a-z0-9_.]*$' }, de_novo: { type: 'boolean' } } } };
const DOCUMENTO_UM = { params: { type: 'object', required: ['id'], additionalProperties: false, properties: { id: ID } }, querystring: { type: 'object', required: ['empresa_id'], additionalProperties: false, properties: { empresa_id: ID } } };

/** @param {import('fastify').FastifyInstance} app */
export const registrarAssistenteRoutes = async (app) => {
  // D-PROD-595: o chat é uma permissão (`mak-ia-chat`); sem ela, 403 antes de qualquer chamada à IA.
  const usarChat = porTela(TELAS.MAK_IA_CHAT, 'visualizar');
  app.post('/assistente/perguntar', { onRequest: [app.autenticar], preHandler: [usarChat], schema: PERGUNTAR_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return perguntar(request.contexto, /** @type {any} */ (request.body), { chamarRota: chamarRotaDe(request), escreverRota: escreverRotaDe(request), ensaiarRotas: ensaiarRotasDe(request), log: request.log });
  });

  /**
   * D-PROD-623: a conversa guardada desta pessoa na fazenda (as últimas falas, com os cartões que ainda valem; cartão
   * com o vale vencido não volta). Sem a migration aplicada, `{ mensagens: [] }`. Mesma permissão do chat.
   */
  app.get('/assistente/conversa', { onRequest: [app.autenticar], preHandler: [usarChat], schema: CONVERSA_SCHEMA }, async (request, reply) => {
    const auth = exigirAuthContext(request.contexto.auth);
    const empresa = await exigirEmpresaDoTenant(getPrismaClient(), auth.clienteId, /** @type {any} */ (request.query).empresa_id);
    const falas = await carregarConversa(auth, empresa);
    const valeValido = (/** @type {string} */ vale) => {
      try {
        return lerVale(vale, auth).e === empresa;
      } catch {
        return false;
      }
    };
    reply.header('cache-control', 'no-store');
    return { mensagens: falasParaMostrar(falas, valeValido) };
  });

  /** D-PROD-623: começar uma conversa nova (apaga a guardada desta pessoa nesta fazenda). Sem a migration, só `ok`. */
  app.delete('/assistente/conversa', { onRequest: [app.autenticar], preHandler: [usarChat], schema: CONVERSA_SCHEMA }, async (request) => {
    const auth = exigirAuthContext(request.contexto.auth);
    const empresa = await exigirEmpresaDoTenant(getPrismaClient(), auth.clienteId, /** @type {any} */ (request.query).empresa_id);
    await apagarConversa(auth, empresa, /** @type {any} */ (request.contexto).requestId);
    return { ok: true };
  });

  /**
   * D-PROD-596: a pessoa tocou em Confirmar no cartão do chat. Só o vale assinado (o servidor guardou nele o que
   * a pessoa viu); a gravação é da rota real do módulo, com a guarda dela. Precisa do chat (mesma permissão).
   */
  app.post('/assistente/lancamentos/confirmar', { onRequest: [app.autenticar], preHandler: [usarChat], schema: CONFIRMAR_SCHEMA }, async (request) => {
    const auth = exigirAuthContext(request.contexto.auth);
    const vale = /** @type {any} */ (request.body).vale;
    const resultado = await confirmarLancamento(request.contexto, vale, escreverRotaDe(request));
    // D-PROD-623: na conversa guardada, o cartão confirmado vira lançado (sem o vale); falhar aqui não muda a resposta.
    if (resultado?.lancado) {
      try {
        const numero = resultado.registro?.numero;
        const mensagem = numero !== undefined && numero !== null && numero !== '' ? `nº ${numero}` : '';
        await marcarCartaoLancadoNaConversa(auth, lerVale(vale, auth).e, vale, mensagem, /** @type {any} */ (resultado).no_studio);
      } catch (erro) {
        request.log.warn({ err: erro }, 'assistente: cartão lançado não marcado na conversa');
      }
    }
    return resultado;
  });

  /**
   * D-PROD-628: a pessoa tocou em Cancelar no cartão. O vale deixa de valer no servidor (outra aba ou aparelho não
   * confirma mais). Vale vencido, mexido ou de outra pessoa: `{ cancelado: false }`, sem erro. Nada é gravado no módulo.
   */
  app.post('/assistente/lancamentos/cancelar', { onRequest: [app.autenticar], preHandler: [usarChat], schema: CONFIRMAR_SCHEMA }, async (request) => {
    const auth = exigirAuthContext(request.contexto.auth);
    return cancelarCartao(auth, /** @type {any} */ (request.body).vale, /** @type {any} */ (request.contexto).requestId);
  });

  /**
   * D-PROD-629 (P6): tarefas longas (relatório por páginas). Pedir devolve na hora (a mesma tarefa se o pedido se
   * repetir); o agendador processa; listar mostra o progresso e o resultado; cancelar para. Só da própria pessoa.
   */
  app.post('/assistente/tarefas', { onRequest: [app.autenticar], preHandler: [usarChat], schema: TAREFA_SCHEMA }, async (request, reply) => {
    const r = await pedirTarefa(request.contexto, /** @type {any} */ (request.body));
    reply.code(r.repetida ? 200 : 201);
    return r;
  });
  app.get('/assistente/tarefas', { onRequest: [app.autenticar], preHandler: [usarChat], schema: CONVERSA_SCHEMA }, async (request, reply) => {
    reply.header('cache-control', 'no-store');
    return listarTarefas(request.contexto, /** @type {any} */ (request.query).empresa_id);
  });
  app.post('/assistente/tarefas/:id/cancelar', { onRequest: [app.autenticar], preHandler: [usarChat], schema: TAREFA_ID_SCHEMA }, async (request) =>
    cancelarTarefa(request.contexto, /** @type {any} */ (request.params).id));

  /**
   * D-PROD-605: a resposta do chat em voz natural. Devolve `{ audio, tipo: 'audio/mpeg', voz }` (MP3 em base64, que a
   * WebView e o navegador tocam). Sem `GOOGLE_TTS_API_KEY`: 503 ASSISTENTE_VOZ_NAO_CONFIGURADA e o cliente fala com
   * a voz do aparelho. Mesma permissão do chat; nada é gravado.
   */
  app.post('/assistente/voz', { onRequest: [app.autenticar], preHandler: [usarChat], schema: VOZ_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const corpo = /** @type {any} */ (request.body);
    // D-PROD-630: um provedor por vez — Google (padrão), OpenAI (sem GOOGLE_TTS_API_KEY) ou só a voz do aparelho.
    const provedor = provedorDeVoz(request.contexto.auth?.usuarioId);
    if (provedor === 'aparelho') throw vozNaoConfigurada();
    const resultado =
      provedor === 'openai'
        ? await sintetizarFalaOpenAI(corpo.texto, { contexto: request.contexto, empresaId: corpo.empresa_id ?? null })
        : await sintetizarFala(corpo.texto);
    reply.header('cache-control', 'no-store');
    return resultado;
  });

  /**
   * D-PROD-633 (P10): conector de extrato bancário (OFX/CSV enviado pela pessoa). Só leitura e sugestão de conciliação;
   * nunca baixa título nem move dinheiro. Desligado sem MAK_IA_CONECTORES_ENABLED.
   */
  app.post('/assistente/conectores/extrato/autorizacao', { onRequest: [app.autenticar], preHandler: [usarChat], schema: AUTORIZAR_CONECTOR_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return autorizarConector(request.contexto, /** @type {any} */ (request.body));
  });
  app.post(
    '/assistente/conectores/extrato/importar',
    { onRequest: [app.autenticar], preHandler: [usarChat], schema: IMPORTAR_EXTRATO_SCHEMA, bodyLimit: 2 * 1024 * 1024 },
    async (request, reply) => {
      exigirAuthContext(request.contexto.auth);
      reply.header('cache-control', 'no-store');
      return importarExtrato(request.contexto, /** @type {any} */ (request.body));
    },
  );

  /**
   * D-PROD-632 (P9): cotações por canal. Desligadas sem MAK_IA_COTACOES_ENABLED; só o canal sandbox entrega. Nada vira
   * compra; nada sai sem a aprovação de quem criou.
   */
  app.post('/assistente/cotacoes', { onRequest: [app.autenticar], preHandler: [usarChat], schema: COTACAO_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return criarCotacao(request.contexto, /** @type {any} */ (request.body));
  });
  app.get('/assistente/cotacoes/:id', { onRequest: [app.autenticar], preHandler: [usarChat], schema: { params: COT_PARAMS } }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return verCotacao(request.contexto, /** @type {any} */ (request.params).id);
  });
  app.post('/assistente/cotacoes/:id/aprovar', { onRequest: [app.autenticar], preHandler: [usarChat], schema: APROVAR_COT_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return aprovarCotacao(request.contexto, /** @type {any} */ (request.params).id, /** @type {any} */ (request.body));
  });
  app.post('/assistente/cotacoes/:id/envios/:envio/canal', { onRequest: [app.autenticar], preHandler: [usarChat], schema: CANAL_ENVIO_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    const p = /** @type {any} */ (request.params);
    return trocarCanal(request.contexto, p.id, p.envio, /** @type {any} */ (request.body));
  });
  app.post('/assistente/cotacoes/consentimento', { onRequest: [app.autenticar], preHandler: [usarChat], schema: CONSENTIMENTO_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return registrarConsentimento(request.contexto, /** @type {any} */ (request.body));
  });
  app.post('/assistente/cotacoes/respostas', { onRequest: [app.autenticar], preHandler: [usarChat], schema: RESPOSTA_COT_SCHEMA }, async (request) => {
    exigirAuthContext(request.contexto.auth);
    return registrarResposta(request.contexto, /** @type {any} */ (request.body));
  });

  /**
   * D-PROD-631 (P8): conversa ao vivo em piloto restrito. Recebe a oferta SDP e devolve a resposta SDP e um id local.
   * Desligada por padrão (503); só para quem está em MAK_IA_REALTIME_PILOTO. A sessão não tem ferramentas.
   */
  app.post('/assistente/realtime/sessao', { onRequest: [app.autenticar], preHandler: [usarChat], schema: REALTIME_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const corpo = /** @type {any} */ (request.body);
    const resultado = await abrirSessao(/** @type {any} */ (request.contexto), { empresa_id: corpo.empresa_id, sdp: corpo.sdp });
    reply.header('cache-control', 'no-store');
    return resultado;
  });
  // D-PROD-639: o app mostra o botão da conversa ao vivo só para quem pode abrir (piloto, ligado, com chave).
  app.get('/assistente/realtime/estado', { onRequest: [app.autenticar], preHandler: [usarChat] }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    reply.header('cache-control', 'no-store');
    return estadoRealtime(/** @type {any} */ (request.contexto));
  });
  app.post('/assistente/realtime/sessao/:id/encerrar', { onRequest: [app.autenticar], preHandler: [usarChat], schema: REALTIME_ID_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    reply.header('cache-control', 'no-store');
    return encerrarSessao(/** @type {any} */ (request.contexto), /** @type {any} */ (request.params).id, /** @type {any} */ (request.body)?.motivo ?? null);
  });

  // D-PROD-755: documentos da conversa. Desligado sem a chave e o piloto (503); nunca grava lançamento.
  const documento = (/** @type {any} */ schema, extra = {}) => ({ onRequest: [app.autenticar], preHandler: [usarChat], schema, ...extra });
  app.post('/assistente/documentos', documento(DOCUMENTO_ENVIAR, { bodyLimit: 4_400_000 }), async (request) => receberDocumento(request.contexto, { .../** @type {any} */ (request.body), canal: request.contexto.origem === ORIGENS.WHATSAPP ? 'whatsapp' : 'chat' }));
  app.post('/assistente/documentos/ler', documento(DOCUMENTO_LER), async (request) => lerDocumentos(request.contexto, /** @type {any} */ (request.body)));
  app.get('/assistente/documentos/estado', documento({}), async (request, reply) => { reply.header('cache-control', 'no-store'); return estadoDocumentos(request.contexto); });
  app.get('/assistente/documentos/:id', documento(DOCUMENTO_UM), async (request) => verDocumento(request.contexto, { id: /** @type {any} */ (request.params).id, empresa_id: /** @type {any} */ (request.query).empresa_id }));
  app.delete('/assistente/documentos/:id', documento(DOCUMENTO_UM), async (request) => removerDocumento(request.contexto, { id: /** @type {any} */ (request.params).id, empresa_id: /** @type {any} */ (request.query).empresa_id }));

  /**
   * D-PROD-630 (P7): transcrição avulsa de um áudio curto. Desligada sem `MAK_IA_TRANSCRICAO=openai` (503
   * ASSISTENTE_TRANSCRICAO_DESLIGADA: o cliente segue com o reconhecimento do aparelho ou o texto). Devolve só `{ texto }`;
   * o áudio não é gravado nem vai para o log.
   */
  app.post(
    '/assistente/transcrever',
    { onRequest: [app.autenticar], preHandler: [usarChat], schema: TRANSCREVER_SCHEMA, bodyLimit: 2 * 1024 * 1024 },
    async (request, reply) => {
      exigirAuthContext(request.contexto.auth);
      const corpo = /** @type {any} */ (request.body);
      const resultado = await transcreverAudio({ audio: corpo.audio, tipo: corpo.tipo }, { contexto: request.contexto, empresaId: corpo.empresa_id ?? null });
      reply.header('cache-control', 'no-store');
      return resultado;
    },
  );

  /**
   * Mesma pergunta, com a resposta chegando aos pedaços (Server-Sent Events).
   * Eventos: `ferramenta` {nome} enquanto consulta, `delta` {texto} a cada pedaço,
   * `acao` {tipo: 'filtro_tela', …} quando a IA monta um filtro de tela ou {tipo: 'lancamento', titulo, linhas, vale…}
   * quando prepara um lançamento (D-PROD-596),
   * `fim` {resposta, ferramentas, recusada, acoes} com o texto final (o cliente troca o que
   * juntou por ele) e `erro` {code, message} com os mesmos códigos da rota acima.
   * Auth e corpo são conferidos ANTES de abrir o fluxo: 401/400 continuam JSON normal.
   */
  app.post('/assistente/perguntar/stream', { onRequest: [app.autenticar], preHandler: [usarChat], schema: PERGUNTAR_SCHEMA }, async (request, reply) => {
    exigirAuthContext(request.contexto.auth);
    const cancelar = new AbortController();
    let aberto = true;
    reply.raw.on('close', () => {
      aberto = false;
      cancelar.abort();
    });
    reply.hijack();
    const origem = request.headers.origin;
    // Cabeçalhos que os hooks já puseram (CORS, segurança): o fluxo vai direto no `raw`.
    /** @type {Record<string, string | string[]>} */
    const cors = {};
    for (const [nome, valor] of Object.entries(reply.getHeaders())) {
      if (valor !== undefined) cors[nome] = Array.isArray(valor) ? valor.map(String) : String(valor);
    }
    reply.raw.writeHead(200, {
      ...cors,
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-store, no-transform',
      'x-accel-buffering': 'no',
      connection: 'keep-alive',
      ...(origem && cors['access-control-allow-origin'] ? { vary: 'Origin' } : {}),
    });
    const enviar = (evento, dados) => {
      if (!aberto) return;
      reply.raw.write(`event: ${evento}\ndata: ${JSON.stringify(dados)}\n\n`);
    };
    try {
      const resultado = await perguntar(request.contexto, /** @type {any} */ (request.body), {
        aoTexto: (texto) => enviar('delta', { texto }),
        aoFerramenta: (nome) => enviar('ferramenta', { nome }),
        aoAcao: (acao) => enviar('acao', acao),
        sinal: cancelar.signal,
        chamarRota: chamarRotaDe(request),
        escreverRota: escreverRotaDe(request),
        ensaiarRotas: ensaiarRotasDe(request),
        log: request.log,
      });
      enviar('fim', resultado);
    } catch (erro) {
      const conhecido = erro instanceof AppError;
      if (!conhecido) request.log.error({ err: erro }, 'assistente: falha no fluxo');
      else request.log.warn({ code: erro.code, err: erro.cause ?? erro }, 'assistente: erro no fluxo');
      enviar('erro', conhecido ? { code: erro.code, message: erro.message } : { code: 'ASSISTENTE_INDISPONIVEL', message: 'o assistente não respondeu agora' });
    } finally {
      if (aberto) reply.raw.end();
    }
  });
};
