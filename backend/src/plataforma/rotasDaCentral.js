/**
 * Rotas das automações por regra, das propostas e da central de avisos (D-PROD-731).
 *
 *  GET   /plataforma/avisos                       os avisos que são para a pessoa e que ela pode ver
 *  POST  /plataforma/avisos/marcar                ler, arquivar, adiar…
 *  GET|PUT /plataforma/avisos/preferencias        categorias desligadas e horário de silêncio
 *  GET   /plataforma/propostas                    lançamentos prontos que ela pode confirmar, e os que já foram decididos
 *  POST  /plataforma/propostas/:id/confirmar      grava pela rota real, com a sessão dela; `corrigir` muda antes a quantidade, o valor, a data ou o texto
 *  POST  /plataforma/propostas/:id/recusar
 *  GET   /plataforma/automacoes                   o que foi montado e o andamento na fazenda (administrador)
 *  GET   /plataforma/automacoes/arquivadas       as que saíram da lista, para voltar
 *  GET   /plataforma/automacoes/montador          tudo o que a pessoa pode citar, para a tela montar e conferir na hora
 *  GET   /plataforma/automacoes/vocabulario       o que dá para citar numa regra
 *  POST  /plataforma/automacoes/simular           o que ela encontraria e quantas vezes teria avisado; não grava
 *  POST  /plataforma/automacoes/ligar             ligar ou desligar pela definição, sem esperar a próxima passada
 *  PATCH /plataforma/automacoes/:id               ligar ou desligar
 *  GET   /plataforma/automacoes/:id/historico
 *
 * Criar, mudar e publicar uma regra não está aqui: é uma definição como as outras. Aviso, qualquer pessoa com sessão; o
 * resto, só com o módulo ligado para ela.
 */
import { ErroPlataforma } from '../../../compartilhado/plataforma/index.js';
import { CATEGORIAS, PRIORIDADES, conferirAutomacao, resumirAutomacao, vocabularioDaAutomacao } from '../../../compartilhado/plataforma/automacoes/index.js';
import { simularAutomacao } from './automacoes/simular.js';
import { ACOES_NO_AVISO, LIMITE_MAXIMO, MOSTRAR, criarCentralDeAvisos } from './avisos/centralDeAvisos.js';

const ID = { type: 'string', minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9_-]+$' };
const RECIBO = { type: 'string', minLength: 8, maxLength: 128, pattern: '^[A-Za-z0-9_.:-]+$' };
const HORA = { type: ['integer', 'null'], minimum: 0, maximum: 23 };
const objeto = (/** @type {Record<string, any>} */ properties, /** @type {string[]} */ required = Object.keys(properties)) => ({ type: 'object', additionalProperties: false, properties, required });
const COM_ID = objeto({ id: ID });
const FAZENDA = objeto({ empresa_id: ID });
/** Documento maior que isto não é uma automação. */
const CORPO_DA_REGRA = 64 * 1024;

/** @param {import('fastify').FastifyInstance} app @param {any} porta */
export const registrarRotasDaCentral = async (app, porta) => {
  const comSessao = { onRequest: [app.autenticar] };
  const central = criarCentralDeAvisos(porta);

  app.get('/plataforma/avisos', {
    ...comSessao,
    schema: { querystring: objeto({ empresa_id: ID, mostrar: { type: 'string', enum: [...MOSTRAR] }, categoria: { type: 'string', enum: [...CATEGORIAS] }, prioridade: { type: 'string', enum: [...PRIORIDADES] }, limite: { type: 'integer', minimum: 1, maximum: LIMITE_MAXIMO }, depois: { type: 'string', maxLength: 200 } }, ['empresa_id']) },
  }, async (request) => { const { empresa_id: empresa, ...o } = /** @type {any} */ (request.query); return central.listar(request.contexto, empresa, o); });

  app.post('/plataforma/avisos/marcar', {
    ...comSessao,
    schema: { body: objeto({ empresa_id: ID, ids: { type: 'array', minItems: 1, maxItems: LIMITE_MAXIMO, items: ID }, acao: { type: 'string', enum: [...ACOES_NO_AVISO] }, ate: { type: 'string', maxLength: 40, format: 'date-time' } }, ['empresa_id', 'ids', 'acao']) },
  }, async (request) => central.marcar(request.contexto, /** @type {any} */ (request.body)));

  app.get('/plataforma/avisos/preferencias', { ...comSessao, schema: { querystring: objeto({}) } }, async (request) => central.preferencias(request.contexto));
  app.put('/plataforma/avisos/preferencias', {
    ...comSessao, schema: { body: objeto({ desligadas: { type: 'array', maxItems: CATEGORIAS.length, items: { type: 'string', enum: [...CATEGORIAS] } }, silencio_de: HORA, silencio_ate: HORA }) },
  }, async (request) => central.guardarPreferencias(request.contexto, /** @type {any} */ (request.body)));

  // ── Só com o módulo ligado ──
  const entrar = async (/** @type {any} */ request, /** @type {string} */ empresaPedida) => {
    const pessoa = await porta.pessoaComModulos(request.contexto, empresaPedida || null);
    if (!porta.ligado(pessoa.usuarioId)) throw porta.recusa('MODULO_DESLIGADO', 'as automações por regra ainda não estão ligadas para você', null, { especie: 'proibido' });
    return { pessoa, empresaId: empresaPedida ? await porta.empresa(pessoa, empresaPedida) : '' };
  };
  /** Regra fala pela fazenda toda: só o administrador monta, liga e vê o andamento. */
  const entrarComoMontador = async (/** @type {any} */ request, /** @type {string} */ empresaPedida = '') => {
    const r = await entrar(request, empresaPedida);
    if (!r.pessoa.administrador) throw porta.recusa('SO_ADMINISTRADOR', 'só o administrador cuida das automações', null, { especie: 'proibido' });
    return r;
  };

  app.get('/plataforma/propostas', { ...comSessao, schema: { querystring: objeto({ empresa_id: ID, situacao: { type: 'string', enum: ['PENDENTE', 'CONFIRMADA', 'RECUSADA', 'VENCIDA', 'ENCERRADA', 'LANCADA', 'NAO_LANCADA'] }, depois: { type: 'string', maxLength: 300 }, modulo_id: ID, registro_id: ID }, ['empresa_id']) } }, async (request) => {
    const q = /** @type {any} */ (request.query);
    const { pessoa, empresaId } = await entrar(request, q.empresa_id);
    return porta.propostas.pagina(pessoa, empresaId, { situacao: q.situacao, depois: q.depois, modulo_id: q.modulo_id, registro_id: q.registro_id });
  });
  app.post('/plataforma/propostas/:id/confirmar', { ...comSessao, schema: { params: COM_ID, body: objeto({ empresa_id: ID, visto: { type: 'string', maxLength: 40 }, corrigir: { type: 'array', maxItems: 100, items: objeto({ id: { type: 'string', minLength: 1, maxLength: 80 }, valor: { type: ['string', 'boolean', 'null'], maxLength: 4000 } }, ['id', 'valor']) } }, ['empresa_id']) } }, async (request) => {
    const { empresa_id, corrigir, visto } = /** @type {any} */ (request.body);
    const { pessoa, empresaId } = await entrar(request, empresa_id);
    return porta.propostas.confirmar(request.contexto, pessoa, empresaId, /** @type {any} */ (request.params).id, porta.escreverRotaDe(request), { corrigir, visto });
  });
  app.post('/plataforma/propostas/:id/recusar', { ...comSessao, schema: { params: COM_ID, body: FAZENDA } }, async (request) => {
    const { pessoa, empresaId } = await entrar(request, /** @type {any} */ (request.body).empresa_id);
    return porta.propostas.recusar(request.contexto, pessoa, empresaId, /** @type {any} */ (request.params).id);
  });

  app.get('/plataforma/automacoes', { ...comSessao, schema: { querystring: FAZENDA } }, async (request) => {
    const { pessoa, empresaId } = await entrarComoMontador(request, /** @type {any} */ (request.query).empresa_id);
    const nomes = porta.nomesPara(pessoa);
    const emResumo = (/** @type {any} */ doc) => ({ quando: doc?.quando ?? null, faz: [...new Set((doc?.entao ?? []).map((/** @type {any} */ a) => a.tipo))], resumo: doc ? resumirAutomacao(doc, nomes) : [] });
    const [linhas, definicoes] = await Promise.all([porta.regras.listar(pessoa, empresaId), porta.regras.definicoes(pessoa, empresaId)]);
    return {
      automacoes: linhas.map((/** @type {any} */ { documento, ...a }) => ({ ...a, ...emResumo(documento) })),
      definicoes: definicoes.map((/** @type {any} */ { rascunho, ...d }) => ({ ...d, ...emResumo(rascunho) })),
    };
  });
  /** As que saíram da lista, para poder voltar: `rascunho` sem nenhuma versão, `desativado` com ela. */
  app.get('/plataforma/automacoes/arquivadas', { ...comSessao, schema: { querystring: FAZENDA } }, async (request) => {
    const { pessoa, empresaId } = await entrarComoMontador(request, /** @type {any} */ (request.query).empresa_id);
    return { arquivadas: (await porta.regras.definicoes(pessoa, empresaId, { arquivadas: true })).map(({ id, nome, versao, versao_teste, alterado_em }) => ({ id, nome, versao, versao_teste, alterado_em })) };
  });
  app.get('/plataforma/automacoes/montador', { ...comSessao, schema: { querystring: objeto({}) } }, async (request) => {
    const { pessoa } = await entrarComoMontador(request);
    const pessoas = await porta.pessoasDaConta(pessoa);
    return { existe: { ...porta.existePara(pessoa), pessoas: pessoas.map((/** @type {any} */ p) => p.id) }, pessoas };
  });
  app.get('/plataforma/automacoes/vocabulario', { ...comSessao, schema: { querystring: objeto({}) } }, async (request) => {
    const { pessoa } = await entrarComoMontador(request);
    return vocabularioDaAutomacao({ existe: porta.existePara(pessoa) });
  });
  app.post('/plataforma/automacoes/simular', { ...comSessao, bodyLimit: CORPO_DA_REGRA, schema: { body: objeto({ empresa_id: ID, documento: { type: 'object' } }) } }, async (request) => {
    const { empresa_id: empresa, documento: doc } = /** @type {any} */ (request.body);
    const { pessoa, empresaId } = await entrarComoMontador(request, empresa);
    const { ok, problemas } = conferirAutomacao(doc, { existe: await porta.existeParaPublicar(pessoa) });
    if (!ok) return { ok: false, problemas, simulacao: null };
    try {
      return { ok: true, problemas: [], simulacao: await simularAutomacao({ doc, porta, pessoa, contexto: request.contexto, empresaId }) };
    } catch (e) {
      if (e instanceof ErroPlataforma) throw porta.recusa(e.codigo, e.message, e.caminho || null);
      throw e;
    }
  });
  app.post('/plataforma/automacoes/ligar', { ...comSessao, schema: { body: objeto({ empresa_id: ID, operation_id: RECIBO, definicao_id: ID, ativo: { type: 'boolean' } }) } }, async (request) => {
    const b = /** @type {any} */ (request.body);
    const { pessoa, empresaId } = await entrarComoMontador(request, b.empresa_id);
    return porta.regras.ligarPelaDefinicao(request.contexto, { clienteId: pessoa.clienteId, definicaoId: b.definicao_id, empresaId, ativo: b.ativo, operationId: b.operation_id });
  });
  app.patch('/plataforma/automacoes/:id', { ...comSessao, schema: { params: COM_ID, body: objeto({ empresa_id: ID, operation_id: RECIBO, ativo: { type: 'boolean' } }) } }, async (request) => {
    const b = /** @type {any} */ (request.body);
    const { empresaId } = await entrarComoMontador(request, b.empresa_id);
    return porta.regras.ligar(request.contexto, { id: /** @type {any} */ (request.params).id, empresaId, ativo: b.ativo, operationId: b.operation_id });
  });
  app.get('/plataforma/automacoes/:id/historico', { ...comSessao, schema: { params: COM_ID, querystring: FAZENDA } }, async (request) => {
    const { pessoa, empresaId } = await entrarComoMontador(request, /** @type {any} */ (request.query).empresa_id);
    return { rodadas: await porta.regras.historico(pessoa, empresaId, /** @type {any} */ (request.params).id) };
  });
};
