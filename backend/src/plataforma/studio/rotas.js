/**
 * Rotas do MAK Studio (D-PROD-740 e 741) — as definições (rascunho, versões e publicação) e os registros dos módulos.
 *
 *  GET   /studio/definicoes                 tudo o que existe, sem os documentos
 *  GET   /studio/definicoes/:id             a definição, o que mudaria ao publicar e as versões
 *  GET   /studio/definicoes/:id/comparar    o que mudou: `de` (sem ele, a última publicada) até `ate` (sem ele, o rascunho)
 *  POST  /studio/definicoes/simular         confere um documento ou alterações, sem guardar
 *  POST  /studio/definicoes                 cria (documento, ou tipo e nome, com alterações por cima)
 *  PATCH /studio/definicoes/:id             altera o rascunho pela lista fechada de alterações
 *  PUT   /studio/definicoes/:id/rascunho    troca o rascunho inteiro, ou volta a uma versão
 *  POST  /studio/definicoes/:id/publicar    para teste (versão nova) ou para todos (a versão testada)
 *  PUT   /studio/definicoes/:id/situacao    publicado, desativado ou arquivado; rascunho, só para o arquivado que nunca teve versão
 *  PUT   /studio/definicoes/:id/acesso      empresas que recebem e quem testa
 *  POST  /studio/definicoes/:id/indice      refaz os filtros dos registros antigos depois de publicar, um lote por vez
 *  GET   /studio/disponiveis                o que a pessoa usa numa empresa: é o que o aparelho baixa
 *
 *  POST  /studio/registros                  o comando único: criar, alterar, confirmar, aprovar, recusar, cancelar, excluir, passar de etapa
 *  GET   /studio/registros                  a lista: busca, situação, filtros, ordem, totais e página
 *  GET   /studio/registros/:id              o registro e os pedidos de integração (simulados)
 *  GET   /studio/registros/:id/historico    o que aconteceu com o registro, só com os campos que a pessoa vê
 *  GET   /studio/registros/:id/arquivos/:arquivo_id   uma foto, em texto, para a tela mostrar
 *  GET   /studio/registros/:id/arquivos/:arquivo_id/baixar   uma foto ou um documento, sempre como arquivo a guardar
 *  GET|POST /studio/registros/:id/comentarios             os comentários do registro, e escrever um (D-PROD-817)
 *  DELETE /studio/comentarios/:id           apaga o próprio comentário
 *  GET   /studio/pessoas                    quem usa o módulo, para marcar
 *  GET|POST /studio/visoes                  a lista como cada um a deixou, com um nome: as minhas e as de todos (D-PROD-817)
 *  PATCH|DELETE /studio/visoes/:id          renomear, atualizar ou apagar
 *  GET   /studio/opcoes                     o que se pode escolher num campo de cadastro
 *  GET   /studio/fontes                     os módulos como fonte de dados para relatório e automação, por pessoa
 *  GET   /studio/aparelho/…/registros[/mudancas]      a lista que o celular guarda, pelo que mudou; e `…/mudancas/conferir`
 *
 * O módulo vai no corpo ou na consulta, porque o assistente só entende `:id` no caminho. A exceção são as rotas do
 * aparelho: a cópia guardada no celular é achada pelo caminho, e o assistente não as usa.
 * Quem pode o quê num registro é a linha do próprio módulo na permissão da pessoa, conferida no serviço.
 *
 * Toda gravação leva `operation_id` (repetir não faz de novo) e a `versao` que a pessoa viu (conflito em vez de
 * atropelo). Nasce desligado: quem não está na lista do servidor recebe a recusa antes de qualquer leitura.
 */
import { AMBIENTES, LIMITES, ORDENS_DO_REGISTRO, PERMISSAO_DA_ACAO, SITUACOES_DO_REGISTRO, semAcento } from '../../../../compartilhado/makStudio/index.js';
import { RecusaDoStudio, criarServicoDeComentarios, criarServicoDeDefinicoes, criarServicoDeRegistros, criarServicoDeVisoes } from '../../../../compartilhado/makStudio/servico/index.js';

const ID = { type: 'string', minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9_-]+$' };
const NUMERO = { type: 'integer', minimum: 1, maximum: 2147483647 };
const DOCUMENTO = { type: 'object' };
const ALTERACOES = { type: 'array', minItems: 1, maxItems: 200, items: { type: 'object', required: ['op'], properties: { op: { type: 'string', maxLength: 40 } } } };
const NASCER = { documento: DOCUMENTO, tipo: { type: 'string', minLength: 1, maxLength: 24 }, nome: { type: 'string', minLength: 1, maxLength: 80 }, alteracoes: ALTERACOES };
/** De que empresa a pessoa pede: a definição vale para o cliente, e o serviço confere que a empresa é dela (D-PROD-762). */
const DE_ONDE = { empresa_id: ID };
const GRAVA = { operation_id: { type: 'string', minLength: 8, maxLength: 128, pattern: '^[A-Za-z0-9_.:-]+$' }, ...DE_ONDE };
/** @param {string[]} required @param {Record<string, any>} properties */
const objeto = (required, properties) => ({ type: 'object', required, additionalProperties: false, properties });
const COM_ID = objeto(['id'], { id: ID });
/** Corpo de quem muda uma definição que já existe. @param {string[]} required @param {Record<string, any>} properties */
const mudanca = (required, properties) => ({ params: COM_ID, body: objeto(['operation_id', 'versao', ...required], { ...GRAVA, versao: NUMERO, ...properties }) });

/** Id gerado no aparelho. */
const UUID = { type: 'string', pattern: '^[0-9a-f]{8}-[0-9a-f]{4}-[1-9a-f][0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}$' };
const INSTANTE = { type: 'string', minLength: 10, maxLength: 40, pattern: '^\\d{4}-\\d{2}-\\d{2}T[0-9:.]+(Z|[+-]\\d{2}:\\d{2})$' };
const AMBIENTE = { type: 'string', enum: [...AMBIENTES] };
const ONDE = { modulo_id: ID, empresa_id: ID, ambiente: { ...AMBIENTE, default: 'real' } };
/** Quem grava num módulo sem mexer no registro: comentário e visão guardada. */
const GRAVA_NO_MODULO = ['operation_id', 'modulo_id', 'empresa_id', 'ambiente'];
const NO_MODULO = { ...GRAVA, modulo_id: ID, ambiente: AMBIENTE };
const NOME_DA_VISAO = { type: 'string', minLength: 1, maxLength: 200 };
const PAGINA = { limite: { type: 'integer', minimum: 1, maximum: LIMITES.registrosPorPagina, default: 50 }, cursor: { type: 'string', minLength: 1, maxLength: 600, pattern: '^[A-Za-z0-9_-]+$' } };
const COMANDO = objeto(['operation_id', 'acao', 'modulo_id', 'versao_definicao', 'empresa_id', 'ambiente', 'registro_id'], {
  ...GRAVA, modulo_id: ID, ambiente: AMBIENTE, acao: { type: 'string', enum: Object.keys(PERMISSAO_DA_ACAO) }, versao_definicao: NUMERO, registro_id: UUID, versao_registro: NUMERO,
  valores: { type: 'object', maxProperties: LIMITES.campos * 2 }, motivo: { type: 'string', maxLength: 300 }, etapa: ID, criado_no_aparelho: INSTANTE, aparelho: { type: 'string', maxLength: 64, pattern: '^[^\\u0000-\\u001f]*$' },
  aplicativo_id: ID, usuario_no_aparelho: ID,
  arquivos_depois: { type: 'array', maxItems: 40, items: UUID },
  arquivos: { type: 'array', maxItems: 40, items: objeto(['arquivo_id', 'mime', 'conteudo'], { arquivo_id: UUID, mime: { type: 'string', maxLength: 100 }, conteudo: { type: 'string', maxLength: Math.ceil(LIMITES.bytesPorDocumento / 3) * 4 } }) },
});
/** O teto de um pedido no servidor é 4,5 MB (os arquivos vão junto, somados até `bytesPorEnvio`). */
const CORPO_DO_COMANDO = 4 * 1024 * 1024;

/** @param {import('fastify').FastifyInstance} app @param {any} porta a porta do Studio (`porta/studio.js`) */
export const registrarRotasDoStudio = async (app, porta) => {
  const definicoes = criarServicoDeDefinicoes(porta.sistema);
  const registros = criarServicoDeRegistros(porta.sistema);
  const comentarios = criarServicoDeComentarios(porta.sistema);
  const visoes = criarServicoDeVisoes(porta.sistema);
  /** @param {any} [guarda] */
  const de = (guarda) => ({ onRequest: [app.autenticar], preHandler: [porta.exigirLigado, ...(guarda ? [guarda] : [])] });
  const [ver, configurar, publicar] = [porta.guardas.ver, porta.guardas.configurar, porta.guardas.publicar].map(de);
  /** @param {(request: any, reply: any) => Promise<any>} fn */
  const responder = (fn) => async (/** @type {any} */ request, /** @type {any} */ reply) => {
    try { return await fn(request, reply); } catch (e) {
      if (e instanceof RecusaDoStudio) throw porta.recusa(e.codigo, e.message, null, { especie: e.especie, detalhes: e.detalhes });
      throw e;
    }
  };

  app.get('/studio/definicoes', { ...ver, schema: { querystring: objeto([], DE_ONDE) } }, responder(async (r) => ({ definicoes: await definicoes.listar(r.contexto, r.query) })));
  app.get('/studio/definicoes/:id', { ...ver, schema: { params: COM_ID, querystring: objeto([], DE_ONDE) } }, responder((r) => definicoes.abrir(r.contexto, r.params.id, r.query)));
  app.get('/studio/definicoes/:id/comparar', { ...ver, schema: { params: COM_ID, querystring: objeto([], { ...DE_ONDE, de: NUMERO, ate: NUMERO }) } }, responder((r) => definicoes.comparar(r.contexto, { ...r.query, id: r.params.id })));
  app.post('/studio/definicoes/simular', { ...configurar, schema: { body: objeto([], { id: ID, ...NASCER }) } }, responder((r) => definicoes.simular(r.contexto, r.body)));

  app.post('/studio/definicoes', { ...configurar, schema: { body: objeto(['operation_id'], { ...GRAVA, ...NASCER }) } }, responder(async (r, reply) => {
    const feito = await definicoes.criar(r.contexto, r.body);
    return reply.code(feito.repetido ? 200 : 201).send(feito);
  }));
  app.patch('/studio/definicoes/:id', { ...configurar, schema: mudanca(['alteracoes'], { alteracoes: ALTERACOES }) }, responder((r) => definicoes.alterar(r.contexto, { ...r.body, id: r.params.id })));
  app.put('/studio/definicoes/:id/rascunho', { ...configurar, schema: mudanca([], { documento: DOCUMENTO, da_versao: NUMERO }) }, responder((r) => definicoes.trocarRascunho(r.contexto, { ...r.body, id: r.params.id })));
  app.post('/studio/definicoes/:id/publicar', { ...publicar, schema: mudanca(['para'], { para: { type: 'string', enum: ['teste', 'todos'] } }) }, responder(async (r) => {
    const feito = await definicoes.publicar(r.contexto, { ...r.body, id: r.params.id });
    if (feito.definicao.tipo !== 'modulo') return feito;
    // O primeiro lote dos registros antigos já sai com os filtros da versão nova; `indice.faltam` acima de zero (ou nulo, se
    // este lote falhou) pede mais chamadas à rota do índice. A publicação já valeu.
    const indice = await registros.refazerIndice(r.contexto, { id: r.params.id, limite: 200 }).catch((e) => { r.log.error({ err: e }, 'studio: o índice não foi refeito ao publicar'); return { feitos: 0, faltam: null }; });
    return { ...feito, indice };
  }));
  app.put('/studio/definicoes/:id/situacao', { ...publicar, schema: mudanca(['situacao'], { situacao: { type: 'string', enum: ['publicado', 'desativado', 'arquivado', 'rascunho'] } }) }, responder((r) => definicoes.mudarSituacao(r.contexto, { ...r.body, id: r.params.id })));
  app.put('/studio/definicoes/:id/acesso', {
    ...publicar, schema: mudanca(['empresas', 'testadores'], { empresas: { type: ['array', 'null'], maxItems: 200, items: ID }, testadores: { type: 'array', maxItems: 200, items: ID } }),
  }, responder((r) => definicoes.definirAcesso(r.contexto, { ...r.body, id: r.params.id })));

  app.get('/studio/disponiveis', {
    ...de(), schema: { querystring: objeto(['empresa_id'], { empresa_id: ID, ambiente: { type: 'string', enum: [...AMBIENTES], default: 'real' } }) },
  }, responder(async (r) => ({ definicoes: await definicoes.disponiveis(r.contexto, r.query) })));
  app.post('/studio/definicoes/:id/indice', { ...publicar, schema: { params: COM_ID, body: objeto([], { limite: { type: 'integer', minimum: 1, maximum: 500 } }) } }, responder((r) => registros.refazerIndice(r.contexto, { ...r.body, id: r.params.id })));

  // Registros: a permissão é a da linha do módulo, então a guarda da rota é só a sessão e a chave do servidor.
  app.post('/studio/registros', { ...de(), bodyLimit: CORPO_DO_COMANDO, schema: { body: COMANDO } }, responder(async (r, reply) => {
    const feito = await registros.executar(r.contexto, r.body);
    return reply.code(r.body.acao === 'criar' && !feito.repetido ? 201 : 200).send(feito);
  }));
  app.get('/studio/registros', {
    ...de(), schema: {
      querystring: objeto(['modulo_id', 'empresa_id'], {
        ...ONDE, ...PAGINA, busca: { type: 'string', maxLength: 100 }, situacao: { type: 'string', maxLength: 200, pattern: `^(${SITUACOES_DO_REGISTRO.join('|')})(,(${SITUACOES_DO_REGISTRO.join('|')}))*$`, description: 'uma ou mais, separadas por vírgula' }, filtros: { type: 'string', maxLength: 4000 },
        ordem: { type: 'string', maxLength: 64, pattern: '^[a-z][a-z0-9_]*$', description: `campo da definição ou ${ORDENS_DO_REGISTRO.join(', ')}` }, direcao: { type: 'string', enum: ['asc', 'desc'], default: 'desc' }, com_totais: { type: 'boolean' },
      }),
    },
  }, responder((r) => {
    const { situacao, filtros, ordem, direcao, ...q } = r.query;
    return registros.listar(r.contexto, { ...q, situacoes: situacao ? [...new Set(situacao.split(','))] : [], filtros: lerFiltros(filtros), ordem: ordem ? { campo: ordem, direcao } : null });
  }));
  app.get('/studio/registros/:id', { ...de(), schema: { params: COM_ID, querystring: objeto(['modulo_id', 'empresa_id'], ONDE) } }, responder((r) => registros.ler(r.contexto, { ...r.query, registro_id: r.params.id })));
  app.get('/studio/registros/:id/historico', { ...de(), schema: { params: COM_ID, querystring: objeto(['modulo_id', 'empresa_id'], { ...ONDE, ...PAGINA, limite: { type: 'integer', minimum: 1, maximum: 100, default: 30 } }) } }, responder((r) => registros.historico(r.contexto, { ...r.query, registro_id: r.params.id })));
  app.get('/studio/registros/:id/comentarios', { ...de(), schema: { params: COM_ID, querystring: objeto(['modulo_id', 'empresa_id'], { ...ONDE, ...PAGINA, limite: { type: 'integer', minimum: 1, maximum: 100, default: 30 } }) } }, responder((r) => comentarios.listar(r.contexto, { ...r.query, registro_id: r.params.id })));
  app.post('/studio/registros/:id/comentarios', { ...de(), schema: { params: COM_ID, body: objeto([...GRAVA_NO_MODULO, 'texto'], { ...NO_MODULO, texto: { type: 'string', maxLength: LIMITES.letrasDoComentario * 2 }, marcados: { type: 'array', maxItems: 100, items: ID } }) } }, responder(async (r, reply) => {
    const feito = await comentarios.comentar(r.contexto, { ...r.body, registro_id: r.params.id });
    return reply.code(feito.repetido ? 200 : 201).send(feito);
  }));
  app.delete('/studio/comentarios/:id', { ...de(), schema: { params: COM_ID, body: objeto([...GRAVA_NO_MODULO, 'registro_id'], { ...NO_MODULO, registro_id: UUID }) } }, responder((r) => comentarios.apagar(r.contexto, { ...r.body, comentario_id: r.params.id })));
  app.get('/studio/pessoas', { ...de(), schema: { querystring: objeto(['modulo_id', 'empresa_id'], ONDE) } }, responder(async (r) => ({ pessoas: await comentarios.pessoas(r.contexto, r.query) })));

  app.get('/studio/visoes', { ...de(), schema: { querystring: objeto(['modulo_id', 'empresa_id'], ONDE) } }, responder((r) => visoes.listar(r.contexto, r.query)));
  app.post('/studio/visoes', { ...de(), schema: { body: objeto([...GRAVA_NO_MODULO, 'nome', 'dados'], { ...NO_MODULO, nome: NOME_DA_VISAO, de_todos: { type: 'boolean' }, dados: DOCUMENTO }) } }, responder(async (r, reply) => {
    const feito = await visoes.criar(r.contexto, r.body);
    return reply.code(feito.repetido ? 200 : 201).send(feito);
  }));
  app.patch('/studio/visoes/:id', { ...de(), schema: { params: COM_ID, body: objeto([...GRAVA_NO_MODULO, 'versao'], { ...NO_MODULO, versao: NUMERO, nome: NOME_DA_VISAO, dados: DOCUMENTO }) } }, responder((r) => visoes.alterar(r.contexto, { ...r.body, visao_id: r.params.id })));
  app.delete('/studio/visoes/:id', { ...de(), schema: { params: COM_ID, body: objeto([...GRAVA_NO_MODULO, 'versao'], { ...NO_MODULO, versao: NUMERO }) } }, responder((r) => visoes.apagar(r.contexto, { ...r.body, visao_id: r.params.id })));

  app.get('/studio/registros/:id/arquivos/:arquivo_id', { ...de(), schema: { params: objeto(['id', 'arquivo_id'], { id: ID, arquivo_id: ID }), querystring: objeto(['modulo_id', 'empresa_id'], ONDE) } }, responder((r) => registros.arquivo(r.contexto, { ...r.query, registro_id: r.params.id, arquivo_id: r.params.arquivo_id })));
  // Nunca aberto dentro do site: o navegador só o guarda, com o tipo que os bytes disseram ao entrar, e não tenta adivinhar outro.
  app.get('/studio/registros/:id/arquivos/:arquivo_id/baixar', { ...de(), schema: { params: objeto(['id', 'arquivo_id'], { id: ID, arquivo_id: ID }), querystring: objeto(['modulo_id', 'empresa_id'], ONDE) } }, responder(async (r, reply) => {
    const f = await registros.arquivo(r.contexto, { ...r.query, registro_id: r.params.id, arquivo_id: r.params.arquivo_id });
    return reply.header('content-type', f.mime).header('x-content-type-options', 'nosniff').header('cache-control', 'no-store')
      .header('content-disposition', `attachment; filename="${semAcento(f.nome).replace(/[^a-z0-9. _()-]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(f.nome).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`)
      .send(Buffer.from(f.conteudo, 'base64'));
  }));
  app.get('/studio/opcoes', {
    ...de(), schema: { querystring: objeto(['modulo_id', 'empresa_id', 'campo_id'], { ...ONDE, campo_id: { type: 'string', maxLength: 100, pattern: '^[a-z][a-z0-9_]*(\\.[a-z][a-z0-9_]*)?$' }, busca: { type: 'string', maxLength: 100 } }) },
  }, responder((r) => registros.opcoes(r.contexto, r.query)));

  app.get('/studio/fontes', { ...de(), schema: { querystring: objeto(['empresa_id'], { empresa_id: ID }) } }, async (/** @type {any} */ r) => ({ fontes: await porta.fontes(r.contexto, r.query.empresa_id) }));

  // O aparelho. `visao` é só o nome da cópia: muda quando mudam a versão ou os campos que a pessoa vê, e a cópia velha sai.
  const doAparelho = objeto(['empresa_id', 'ambiente', 'modulo_id', 'visao'], { empresa_id: ID, ambiente: AMBIENTE, modulo_id: ID, visao: { type: 'string', pattern: '^[a-z0-9]{1,40}$' } });
  const lista = '/studio/aparelho/:empresa_id/:ambiente/:modulo_id/:visao/registros';
  const onde = (/** @type {any} */ { modulo_id, empresa_id, ambiente }) => ({ modulo_id, empresa_id, ambiente });
  app.get(lista, { ...de(), schema: { params: doAparelho, querystring: objeto([], {}) } }, responder(async (r) => (await registros.mudancas(r.contexto, { ...onde(r.params), tudo: true })).itens));
  app.get(`${lista}/mudancas`, {
    ...de(), schema: { params: doAparelho, querystring: objeto([], { desde: INSTANTE, cursor: PAGINA.cursor, limite: { type: 'integer', minimum: 1, maximum: 2000 } }) },
  }, responder((r) => registros.mudancas(r.contexto, { ...r.query, ...onde(r.params) })));
  app.post(`${lista}/mudancas/conferir`, { ...de(), schema: { params: doAparelho, body: objeto(['ids'], { ids: { type: 'array', maxItems: 2000, items: ID } }) } }, responder((r) => registros.conferir(r.contexto, { ...onde(r.params), ids: r.body.ids })));
};

/** Os filtros vêm num campo só da consulta, em JSON; quem os confere é a definição. @param {string|undefined} texto */
const lerFiltros = (texto) => {
  if (!texto) return [];
  try {
    const f = JSON.parse(texto);
    if (Array.isArray(f) && f.every((x) => x && typeof x === 'object' && !Array.isArray(x))) return f;
  } catch { /* cai na recusa */ }
  throw new RecusaDoStudio('filtro_invalido', 'os filtros devem ser uma lista');
};
