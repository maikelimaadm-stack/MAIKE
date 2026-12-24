/**
 * Rotas do importador de planilhas (D-PROD-733). Só com o módulo ligado para a pessoa, e sempre com a permissão da operação
 * que vai gravar.
 *
 *  GET    /plataforma/importacoes/destinos               o que ela pode importar, com os campos e os limites
 *  POST   /plataforma/importacoes                        envia o arquivo (base64): lê, acha abas e cabeçalho e sugere
 *  GET    /plataforma/importacoes                        histórico da fazenda
 *  GET    /plataforma/importacoes/:id                    situação e relatório
 *  GET    /plataforma/importacoes/:id/sugestao           colunas, sugestão e prévia de outra aba ou outro cabeçalho
 *  PUT    /plataforma/importacoes/:id/correspondencia    a pessoa confirma qual coluna é qual campo
 *  POST   /plataforma/importacoes/:id/simular            confere tudo e ensaia; não grava no cadastro
 *  POST   /plataforma/importacoes/:id/gravar             grava um pedaço; repetir até `terminou`
 *  POST   /plataforma/importacoes/:id/cancelar
 *  POST   /plataforma/importacoes/:id/desfazer           tira do cadastro um pedaço do que ela criou; repetir até `terminou`
 *  GET    /plataforma/importacoes/:id/linhas             linha por linha, com o motivo; `FORA` junta o que não entra
 *  GET|POST /plataforma/importacoes/modelos              correspondências guardadas com nome
 *  DELETE /plataforma/importacoes/modelos/:id
 */
import { FORMATOS_DE_DATA, FORMATOS_DE_NUMERO, LIMITES, SEPARADORES } from '../../../compartilhado/plataforma/importador/index.js';
import { criarDesfazer } from './importador/desfazer.js';
import { LINHAS_POR_CHAMADA, criarGravacao } from './importador/gravar.js';
import { comRecusa, criarImportador } from './importador/importador.js';

const ID = { type: 'string', minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9_-]+$' };
const RECIBO = { type: 'string', minLength: 8, maxLength: 128, pattern: '^[A-Za-z0-9_.:-]+$' };
const DESTINO = { type: 'string', maxLength: 40, pattern: '^[a-z][a-z0-9_-]+$' };
/** O código de um campo criado no MAK Studio é maior do que o dos campos do sistema. */
const CAMPO = { ...DESTINO, maxLength: 60 };
const IMPRESSAO = { type: 'string', minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9]+$' };
const ABA = { type: 'integer', minimum: 0, maximum: LIMITES.abas - 1 };
const LINHA = { type: 'integer', minimum: 1, maximum: 1_048_576 };
const objeto = (/** @type {Record<string, any>} */ properties, /** @type {string[]} */ required = Object.keys(properties)) => ({ type: 'object', additionalProperties: false, properties, required });
const COM_ID = objeto({ id: ID });
const FAZENDA = objeto({ empresa_id: ID });
/** O arquivo em base64 cresce um terço; o resto do corpo é pequeno. */
const EM_BASE64 = Math.ceil(LIMITES.bytes / 3) * 4;
const CORPO_DO_ARQUIVO = EM_BASE64 + 4096;

/** @param {import('fastify').FastifyInstance} app @param {any} porta */
export const registrarRotasDoImportador = async (app, porta) => {
  const comSessao = { onRequest: [app.autenticar] };
  const importador = criarImportador(porta);
  const gravar = criarGravacao(porta, importador);
  const desfazer = criarDesfazer(porta, importador);

  /** Quem é, com a permissão relida do banco, e a fazenda conferida. @param {any} request @param {string} empresaPedida */
  const entrar = async (request, empresaPedida) => {
    const pessoa = await porta.pessoa(request.contexto);
    if (!porta.ligado(pessoa.usuarioId)) throw porta.recusa('MODULO_DESLIGADO', 'o importador de planilhas ainda não está ligado para você', null, { especie: 'proibido' });
    return { pessoa, empresaId: await porta.empresa(pessoa, empresaPedida) };
  };

  app.get('/plataforma/importacoes/destinos', { ...comSessao, schema: { querystring: FAZENDA } }, async (request) => {
    const { pessoa, empresaId } = await entrar(request, /** @type {any} */ (request.query).empresa_id);
    return importador.destinos(request.contexto, pessoa, empresaId);
  });

  app.post('/plataforma/importacoes', {
    ...comSessao, bodyLimit: CORPO_DO_ARQUIVO,
    schema: { body: objeto({ empresa_id: ID, operation_id: RECIBO, destino: DESTINO, nome: { type: 'string', minLength: 1, maxLength: 255 }, conteudo: { type: 'string', minLength: 4, maxLength: EM_BASE64 }, separador: { type: 'string', enum: [...SEPARADORES] } }, ['empresa_id', 'operation_id', 'destino', 'nome', 'conteudo']) },
  }, async (request, reply) => {
    const { empresa_id: empresa, ...p } = /** @type {any} */ (request.body);
    const { pessoa, empresaId } = await entrar(request, empresa);
    return reply.status(201).send(await comRecusa(porta, () => importador.ler(request.contexto, pessoa, empresaId, p)));
  });

  app.get('/plataforma/importacoes', { ...comSessao, schema: { querystring: objeto({ empresa_id: ID, destino: DESTINO, limite: { type: 'integer', minimum: 1, maximum: 100 }, antes: ID }, ['empresa_id']) } }, async (request) => {
    const { empresa_id: empresa, ...o } = /** @type {any} */ (request.query);
    const { pessoa, empresaId } = await entrar(request, empresa);
    return importador.historico(request.contexto, pessoa, empresaId, o);
  });

  app.get('/plataforma/importacoes/modelos', { ...comSessao, schema: { querystring: objeto({ empresa_id: ID, destino: DESTINO }, ['empresa_id']) } }, async (request) => {
    const q = /** @type {any} */ (request.query);
    const { pessoa, empresaId } = await entrar(request, q.empresa_id);
    return importador.modelos.listar(request.contexto, pessoa, empresaId, q.destino);
  });
  app.post('/plataforma/importacoes/modelos', { ...comSessao, schema: { body: objeto({ empresa_id: ID, importacao_id: ID, nome: { type: 'string', minLength: 1, maxLength: 80, pattern: '\\S' } }) } }, async (request) => {
    const { empresa_id: empresa, ...p } = /** @type {any} */ (request.body);
    const { pessoa, empresaId } = await entrar(request, empresa);
    return importador.modelos.salvar(request.contexto, pessoa, empresaId, p);
  });
  app.delete('/plataforma/importacoes/modelos/:id', { ...comSessao, schema: { params: COM_ID, querystring: FAZENDA } }, async (request) => {
    const { pessoa, empresaId } = await entrar(request, /** @type {any} */ (request.query).empresa_id);
    return importador.modelos.excluir(request.contexto, pessoa, empresaId, /** @type {any} */ (request.params).id);
  });

  app.get('/plataforma/importacoes/:id', { ...comSessao, schema: { params: COM_ID, querystring: FAZENDA } }, async (request) => {
    const { pessoa, empresaId } = await entrar(request, /** @type {any} */ (request.query).empresa_id);
    const { i, d } = await importador.abrir(request.contexto, pessoa, empresaId, /** @type {any} */ (request.params).id);
    return { importacao: await importador.publica(i, d) };
  });
  app.get('/plataforma/importacoes/:id/sugestao', { ...comSessao, schema: { params: COM_ID, querystring: objeto({ empresa_id: ID, aba: ABA, cabecalho: LINHA }, ['empresa_id']) } }, async (request) => {
    const { empresa_id: empresa, ...o } = /** @type {any} */ (request.query);
    const { pessoa, empresaId } = await entrar(request, empresa);
    return importador.sugestao(request.contexto, pessoa, empresaId, /** @type {any} */ (request.params).id, o);
  });
  app.put('/plataforma/importacoes/:id/correspondencia', {
    ...comSessao,
    schema: {
      params: COM_ID,
      body: objeto({
        empresa_id: ID, aba: ABA, cabecalho: LINHA,
        colunas: { type: 'array', minItems: 1, maxItems: LIMITES.colunas, items: objeto({ coluna: { type: 'integer', minimum: 0, maximum: LIMITES.colunas - 1 }, campo: CAMPO, formato: { type: ['string', 'null'], enum: [...FORMATOS_DE_DATA, ...FORMATOS_DE_NUMERO, null] } }, ['coluna', 'campo']) },
        padroes: { type: 'object', maxProperties: LIMITES.colunas, propertyNames: CAMPO, additionalProperties: { type: 'string', maxLength: 255 } },
        gravar_parecidas: { type: 'boolean' },
        atualizar: { type: 'boolean' },
      }, ['empresa_id', 'aba', 'cabecalho', 'colunas']),
    },
  }, async (request) => {
    const { empresa_id: empresa, ...p } = /** @type {any} */ (request.body);
    const { pessoa, empresaId } = await entrar(request, empresa);
    return importador.corresponder(request.contexto, pessoa, empresaId, /** @type {any} */ (request.params).id, p);
  });
  app.post('/plataforma/importacoes/:id/simular', { ...comSessao, schema: { params: COM_ID, body: FAZENDA } }, async (request) => {
    const { pessoa, empresaId } = await entrar(request, /** @type {any} */ (request.body).empresa_id);
    const id = /** @type {any} */ (request.params).id;
    const { d } = await importador.abrir(request.contexto, pessoa, empresaId, id);
    const nova = porta.importador.validadorDaRota(request, porta.importador.operacao(d), empresaId);
    const mudanca = d.mudar ? porta.importador.validadorDaRota(request, d.mudar.op, empresaId, { mudar: true }) : nova;
    const validar = (/** @type {any} */ corpo, mudar = false) => (mudar ? mudanca : nova)(corpo);
    return importador.simular(request.contexto, pessoa, empresaId, id, { validar, escreverRota: porta.escreverRotaDe(request) });
  });
  app.post('/plataforma/importacoes/:id/gravar', {
    ...comSessao, schema: { params: COM_ID, body: objeto({ empresa_id: ID, simulacao: IMPRESSAO, confirmo: { type: 'boolean', const: true }, limite: { type: 'integer', minimum: 1, maximum: LINHAS_POR_CHAMADA } }, ['empresa_id', 'simulacao', 'confirmo']) },
  }, async (request) => {
    const { empresa_id: empresa, simulacao, limite } = /** @type {any} */ (request.body);
    const { pessoa, empresaId } = await entrar(request, empresa);
    return gravar(request.contexto, pessoa, empresaId, /** @type {any} */ (request.params).id, { simulacao, limite, escreverRota: porta.escreverRotaDe(request) });
  });
  app.post('/plataforma/importacoes/:id/cancelar', { ...comSessao, schema: { params: COM_ID, body: FAZENDA } }, async (request) => {
    const { pessoa, empresaId } = await entrar(request, /** @type {any} */ (request.body).empresa_id);
    return importador.cancelar(request.contexto, pessoa, empresaId, /** @type {any} */ (request.params).id);
  });
  app.post('/plataforma/importacoes/:id/desfazer', {
    ...comSessao, schema: { params: COM_ID, body: objeto({ empresa_id: ID, confirmo: { type: 'boolean', const: true }, depois: { type: 'integer', minimum: 0, maximum: 1_048_576 }, limite: { type: 'integer', minimum: 1, maximum: LINHAS_POR_CHAMADA } }, ['empresa_id', 'confirmo']) },
  }, async (request) => {
    const { empresa_id: empresa, depois, limite } = /** @type {any} */ (request.body);
    const { pessoa, empresaId } = await entrar(request, empresa);
    return desfazer(request.contexto, pessoa, empresaId, /** @type {any} */ (request.params).id, { depois, limite, escreverRota: porta.escreverRotaDe(request) });
  });
  app.get('/plataforma/importacoes/:id/linhas', { ...comSessao, schema: { params: COM_ID, querystring: objeto({ empresa_id: ID, situacao: { type: 'string', enum: ['PRONTA', 'DUPLICADA', 'ERRO', 'PULADA', 'GRAVADA', 'RECUSADA', 'FORA', 'FICOU'] }, depois: { type: 'integer', minimum: 0, maximum: 1_048_576 }, limite: { type: 'integer', minimum: 1, maximum: 200 } }, ['empresa_id']) } }, async (request) => {
    const { empresa_id: empresa, ...o } = /** @type {any} */ (request.query);
    const { pessoa, empresaId } = await entrar(request, empresa);
    return importador.linhas(request.contexto, pessoa, empresaId, /** @type {any} */ (request.params).id, o);
  });
};
