/**
 * Rotas da plataforma (D-PROD-734) — SOMENTE LEITURA.
 *
 *  GET /plataforma/fontes                 o que a pessoa pode ler: fontes, campos, operadores e agregações
 *  GET /plataforma/indicadores            os indicadores que ela pode ver, com a definição por extenso
 *  GET /plataforma/indicadores/valores    calcula até 20 (`ids=a,b`), no período pedido ou no padrão de cada um
 *
 * Qualquer pessoa com sessão entra; cada fonte e cada campo confere a permissão da tela de onde o dado vem. O que a
 * plataforma sabe do MAIKE chega pela `porta`.
 */
import { ErroPlataforma, TIPOS_COMPARACAO, TIPOS_PERIODO } from '../../../compartilhado/plataforma/index.js';
import { catalogoVisivel } from './catalogoDados/catalogoDados.js';
import { calcularIndicadores, listarIndicadores } from './indicadores/calcularIndicadores.js';
import { DA_PESSOA } from './indicadores/indicadorDaPessoa.js';

const ID = { type: 'string', minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9_-]+$' };
const DIA = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' };
const NADA = { querystring: { type: 'object', additionalProperties: false, properties: {} } };
const VALORES = {
  querystring: {
    type: 'object', required: ['empresa_id', 'ids'], additionalProperties: false,
    properties: {
      empresa_id: ID,
      ids: { type: 'string', maxLength: 1200, pattern: '^[a-z][a-z0-9_]*\\.[a-z0-9_]+(,[a-z][a-z0-9_]*\\.[a-z0-9_]+)*$' },
      periodo: { type: 'string', enum: [...TIPOS_PERIODO] },
      dias: { type: 'integer', minimum: 1, maximum: 3660 },
      de: DIA, ate: DIA,
      comparar: { type: 'string', enum: [...TIPOS_COMPARACAO] },
      bem_id: ID, produto_id: ID, local_id: ID,
      horas_por_dia: { type: 'string', pattern: '^\\d{1,2}(\\.\\d)?$' },
    },
  },
};
/** Campos de recorte e de parâmetro que a consulta aceita; quem confere se servem é o cálculo. */
const RECORTES = Object.freeze(['bem_id', 'produto_id', 'local_id']);
const PARAMETROS = Object.freeze(['horas_por_dia']);
const so = (q, nomes) => Object.fromEntries(nomes.filter((k) => q[k] !== undefined).map((k) => [k, q[k]]));

/** @param {any} porta @param {() => Promise<any>} fn */
const comRecusa = async (porta, fn) => {
  try { return await fn(); } catch (e) {
    if (e instanceof ErroPlataforma) throw porta.recusa(e.codigo, e.message, e.caminho || null);
    throw e;
  }
};

/** @param {import('fastify').FastifyInstance} app @param {any} porta */
export const registrarRotas = async (app, porta) => {
  const comSessao = { onRequest: [app.autenticar] };

  app.get('/plataforma/fontes', { ...comSessao, schema: NADA }, async (request) => {
    const pessoa = await porta.pessoaComModulos(request.contexto, null);
    return { fontes: catalogoVisivel(porta.oQueExiste(pessoa).catalogo, pessoa.permite) };
  });

  // Com a fazenda, vêm também os que a pessoa criou, de relatórios.
  app.get('/plataforma/indicadores', { ...comSessao, schema: { querystring: { type: 'object', additionalProperties: false, properties: { empresa_id: ID } } } }, async (request) => {
    const { empresa_id: empresa } = /** @type {any} */ (request.query);
    const pessoa = empresa ? await porta.pessoaComOsMeus(request.contexto, empresa) : await porta.pessoa(request.contexto);
    if (empresa) await porta.empresa(pessoa, empresa);
    return { indicadores: listarIndicadores({ ...porta.oQueExiste(pessoa), permite: pessoa.permite }) };
  });

  app.get('/plataforma/indicadores/valores', { ...comSessao, schema: VALORES }, async (request) => {
    const q = /** @type {any} */ (request.query);
    const pessoa = q.ids.includes(`${DA_PESSOA}.`) ? await porta.pessoaComOsMeus(request.contexto, q.empresa_id) : await porta.pessoa(request.contexto);
    const periodo = q.periodo ? { tipo: q.periodo, ...so(q, ['dias', 'de', 'ate']) } : null;
    if (!periodo && (q.dias || q.de || q.ate)) throw porta.recusa('PERIODO_INVALIDO', 'diga o tipo do período', 'periodo');
    return comRecusa(porta, () => porta.emLeitura(pessoa, q.empresa_id, (f) => calcularIndicadores({
      ...f, ...porta.oQueExiste(pessoa), clienteId: pessoa.clienteId, permite: pessoa.permite, casasDaMoeda: porta.casasDaMoeda,
      ids: [...new Set(q.ids.split(','))], periodo, comparar: q.comparar ?? null, recorte: so(q, RECORTES), parametros: so(q, PARAMETROS),
    })));
  });
};
