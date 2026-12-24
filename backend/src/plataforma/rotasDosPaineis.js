/**
 * Rotas dos painéis montados pela pessoa (D-PROD-857). Um painel não tem conta: a tela pede cada parte pelas rotas dos relatórios
 * e dos indicadores, com a permissão de quem abre.
 *
 *  GET    /plataforma/paineis              os de todos nesta fazenda, os que ela guardou e, para quem monta, os rascunhos
 *  GET    /plataforma/paineis/arquivados
 *  POST   /plataforma/paineis/meus         guarda um só para ela
 *  GET|PUT|DELETE /plataforma/paineis/meus/:id
 *
 * Dividir com outras pessoas é publicar como definição, com as rotas das definições.
 */
import { conferirPainel, painelVazio } from '../../../compartilhado/plataforma/paineis/index.js';
import { prepararRelatorio } from './relatorios/gerar.js';

const ID = { type: 'string', minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9_-]+$' };
const objeto = (/** @type {Record<string, any>} */ properties) => ({ type: 'object', additionalProperties: false, properties, required: Object.keys(properties) });
const FAZENDA = objeto({ empresa_id: ID });
const CORPO = 32 * 1024;
const DOCUMENTO = objeto({ documento: { type: 'object', additionalProperties: true, examples: [painelVazio('Exemplo')] } });
/** Texto que o banco não guarda em JSON (caractere nulo, meio emoji). */
const IMPOSSIVEL = /\\u(0000|d[89a-f][0-9a-f]{2})/i;

/** @param {import('fastify').FastifyInstance} app @param {any} porta */
export const registrarRotasDosPaineis = async (app, porta) => {
  const comSessao = { onRequest: [app.autenticar] };
  const naoAchei = () => porta.recusa('PAINEL_NAO_ENCONTRADO', 'painel não encontrado', null, { especie: 'nao_encontrado' });
  /** @param {any} request @param {string} [empresaPedida] */
  const entrar = async (request, empresaPedida) => {
    const pessoa = await porta.pessoaComModulos(request.contexto, empresaPedida ?? null);
    if (!porta.ligado(pessoa.usuarioId)) throw porta.recusa('MODULO_DESLIGADO', 'os painéis ainda não estão ligados para você', null, { especie: 'proibido' });
    return { pessoa, empresaId: empresaPedida ? await porta.empresa(pessoa, empresaPedida) : '' };
  };
  const cartao = (/** @type {any} */ doc) => ({ nome: String(doc?.nome ?? ''), descricao: doc?.descricao ?? '', documento: doc });
  /** Quem não vê nenhuma parte de um painel de todos também não vê o nome dele nem os títulos. @param {any} pessoa @param {string} empresaId */
  const oQueAbre = async (pessoa, empresaId) => {
    const { indicadores } = porta.existePara(pessoa);
    const relatorios = new Set((await porta.relatorios.publicados(pessoa, empresaId, 'real')).filter((/** @type {any} */ r) => prepararRelatorio(porta, pessoa, r.documento).ok).map((/** @type {any} */ r) => r.id));
    return (/** @type {any} */ doc) => doc.partes.some((/** @type {any} */ p) => (p.tipo === 'indicador' ? Object.hasOwn(indicadores, p.indicador) : p.tipo === 'relatorio' && relatorios.has(p.relatorio)));
  };
  const guardado = (/** @type {any} */ r) => ({ id: r.id, alterado_em: r.updatedAt.toISOString(), ...cartao(r.documento) });

  app.get('/plataforma/paineis', { ...comSessao, schema: { querystring: FAZENDA } }, async (request) => {
    const { pessoa, empresaId } = await entrar(request, /** @type {any} */ (request.query).empresa_id);
    const doAmbiente = async (/** @type {'real'|'teste'} */ ambiente) => (await porta.paineis.publicados(pessoa, empresaId, ambiente)).map((/** @type {any} */ r) => ({ id: r.id, versao: r.versao, ambiente, ...cartao(r.documento) }));
    const [reais, testes, meus, montados] = [await doAmbiente('real'), await doAmbiente('teste'), await porta.paineis.salvos.listar(pessoa), await porta.paineis.montados(pessoa, empresaId)];
    const deTodos = [...reais, ...testes.filter((/** @type {any} */ t) => !reais.some((/** @type {any} */ r) => r.id === t.id && r.versao === t.versao))];
    const abre = deTodos.length ? await oQueAbre(pessoa, empresaId) : () => false;
    return {
      publicados: deTodos.filter((r) => abre(r.documento)),
      meus: meus.map(guardado),
      montados: montados.map((/** @type {any} */ d) => ({ id: d.id, situacao: d.situacao, versao: d.versao, versao_teste: d.versao_teste, versao_real: d.versao_real, alterado_em: d.updatedAt.toISOString(), ...cartao(d.rascunho) })),
      pode: porta.paineis.poderes(pessoa),
    };
  });
  /** Os que saíram da lista, para poder voltar. */
  app.get('/plataforma/paineis/arquivados', { ...comSessao, schema: { querystring: FAZENDA } }, async (request) => {
    const { pessoa, empresaId } = await entrar(request, /** @type {any} */ (request.query).empresa_id);
    return { arquivados: (await porta.paineis.montados(pessoa, empresaId, { arquivados: true })).map((/** @type {any} */ d) => ({ id: d.id, nome: String(d.rascunho?.nome ?? ''), versao: d.versao, versao_teste: d.versao_teste, alterado_em: d.updatedAt.toISOString() })) };
  });

  /** @param {any} documento */
  const conferirParaGuardar = (documento) => {
    const { problemas } = conferirPainel(documento);
    const grave = problemas.find((p) => p.impede === 'rascunho') ?? problemas.find((p) => p.caminho === 'nome');
    if (grave) throw porta.recusa('PAINEL_INVALIDO', grave.mensagem, grave.caminho || null);
    if (IMPOSSIVEL.test(JSON.stringify(documento))) throw porta.recusa('TEXTO_INVALIDO', 'há um caractere que não dá para guardar; apague e escreva de novo');
    const nome = documento.nome.trim();
    return { nome, documento: { ...documento, nome } };
  };
  app.post('/plataforma/paineis/meus', { ...comSessao, bodyLimit: CORPO, schema: { body: DOCUMENTO } }, async (request, reply) => {
    await entrar(request);
    return reply.status(201).send(guardado(await porta.paineis.salvos.guardar(request.contexto, conferirParaGuardar(/** @type {any} */ (request.body).documento))));
  });
  app.get('/plataforma/paineis/meus/:id', { ...comSessao, schema: { params: objeto({ id: ID }) } }, async (request) => {
    const { pessoa } = await entrar(request);
    const r = await porta.paineis.salvos.abrir(pessoa, /** @type {any} */ (request.params).id);
    if (!r) throw naoAchei();
    return guardado(r);
  });
  app.put('/plataforma/paineis/meus/:id', { ...comSessao, bodyLimit: CORPO, schema: { params: objeto({ id: ID }), body: DOCUMENTO } }, async (request) => {
    await entrar(request);
    const r = await porta.paineis.salvos.guardar(request.contexto, { ...conferirParaGuardar(/** @type {any} */ (request.body).documento), id: /** @type {any} */ (request.params).id });
    if (!r) throw naoAchei();
    return guardado(r);
  });
  app.delete('/plataforma/paineis/meus/:id', { ...comSessao, schema: { params: objeto({ id: ID }) } }, async (request, reply) => {
    await entrar(request);
    if (!await porta.paineis.salvos.excluir(request.contexto, /** @type {any} */ (request.params).id)) throw naoAchei();
    return reply.status(204).send();
  });
};
