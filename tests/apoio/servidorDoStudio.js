/**
 * O servidor do MAK Studio para os testes da tela (D-PROD-743 e D-PROD-744): as rotas de quem cria e de quem usa, com o serviço REAL por baixo e o
 * armazém em memória no lugar do banco. Serve ao smoke (jsdom) e às fotos (Playwright). Dados inventados.
 */
import { CATALOGO_DO_MAIKE } from '../../compartilhado/makStudio/hospedeiro/maike.js';
import { MODELOS_DO_MAIKE } from '../../compartilhado/makStudio/hospedeiro/modelos/index.js';
import { guardarPecas, pecasDoModelo } from '../../compartilhado/makStudio/modelos.js';
import { RecusaDoStudio, criarArmazemEmMemoria, criarServicoDeDefinicoes, criarServicoDeRegistros } from '../../compartilhado/makStudio/servico/index.js';

const SITUACAO_HTTP = { invalido: [400, 'REQUEST_VALIDATION_FAILED'], proibido: [403, 'ACAO_NAO_PERMITIDA'], nao_encontrado: [404, 'PLATAFORMA_NAO_ENCONTRADO'], conflito: [409, 'PLATAFORMA_CONFLITO'] };
const TODAS = ['visualizar', 'novo', 'editar', 'excluir', 'confirmar', 'cancelar', 'aprovar'];
const EU = { clienteId: 'cli-1', usuario: { id: 'u1', rotulo: 'Dono' }, construtor: ['visualizar', 'configurar', 'publicar'], podeNaEmpresa: () => true, acoesDoModulo: () => TODAS, gruposDoModulo: () => null, hoje: (/** @type {string} */ _e, /** @type {string} */ i) => i.slice(0, 10) };

/** @param {{ agora?: string, cadastros?: Record<string, Record<string, any>> }} [o] `cadastros`: alvo → id → cadastro da fazenda de mentira */
export const criarServidorDoStudio = ({ agora = '2026-11-16T13:00:00.000Z', cadastros = {} } = {}) => {
  const armazem = criarArmazemEmMemoria({ cadastros });
  let n = 0;
  let operacao = 0;
  /** O que o armazém em memória não guarda: quando mudou e quantos registros há. @type {Map<string, { alterado_em: string, registros: number }>} */
  const detalhes = new Map();
  const sistema = /** @type {any} */ ({ catalogo: CATALOGO_DO_MAIKE, agora: () => agora, novoId: () => `mod_${(n += 1)}`, transacao: (/** @type {any} */ _q, /** @type {any} */ fazer) => armazem.transacao(/** @type {any} */ (EU), fazer) });
  const defs = criarServicoDeDefinicoes(sistema);
  const registros = criarServicoDeRegistros(sistema);
  /** @type {string[]} */ const gravacoes = [];
  const comigo = { criar: (/** @type {any} */ p) => defs.criar(EU, p), alterar: (/** @type {any} */ p) => defs.alterar(EU, p) };

  /**
   * Põe um módulo pronto na lista. @param {{ pecas: any[], ate?: 'rascunho'|'teste'|'todos', versoes?: number, alterado_em: string, registros?: number }} s
   */
  const semear = async ({ pecas, ate = 'rascunho', versoes = 1, alterado_em, registros = 0 }) => {
    const feitas = await guardarPecas(comigo, { operation_id: `semente-${(operacao += 1)}`, pecas });
    for (const { definicao: { id } } of feitas) {
      detalhes.set(id, { alterado_em, registros });
      const versao = async () => (await defs.abrir(EU, id)).definicao.versao;
      if (ate === 'rascunho') continue;
      for (let v = 1; v <= versoes; v += 1) {
        if (v > 1) await defs.alterar(EU, { operation_id: `semente-${(operacao += 1)}`, id, versao: await versao(), alteracoes: [{ op: 'definir_dados', dados: { descricao: `Ajuste ${v}` } }] });
        // Publicar para todos pede as integrações simuladas desligadas.
        const { definicao } = await defs.abrir(EU, id);
        const ligadas = ate === 'todos' ? (definicao.rascunho.integracoes ?? []).filter((/** @type {any} */ i) => i.ativa !== false) : [];
        if (ligadas.length) await defs.alterar(EU, { operation_id: `semente-${(operacao += 1)}`, id, versao: await versao(), alteracoes: ligadas.map((/** @type {any} */ i) => ({ op: 'definir_integracao', item: { ...i, ativa: false } })) });
        await defs.publicar(EU, { operation_id: `semente-${(operacao += 1)}`, id, versao: await versao(), para: 'teste' });
      }
      if (ate === 'todos') await defs.publicar(EU, { operation_id: `semente-${(operacao += 1)}`, id, versao: await versao(), para: 'todos' });
    }
    return feitas.map((f) => String(f.definicao.id));
  };
  /** @param {string} id @param {any} [o] */
  const doModelo = (id, o) => pecasDoModelo(/** @type {any} */ (MODELOS_DO_MAIKE.find((m) => m.id === id)), o);

  const onde = (/** @type {URLSearchParams} */ q) => /** @type {any} */ (Object.fromEntries(q));
  /** @type {Array<[string, RegExp, (id: string, corpo: any, q: URLSearchParams, ...resto: string[]) => Promise<any>]>} */
  const rotas = [
    ['GET', /^\/studio\/definicoes$/, async () => ({ definicoes: (await defs.listar(EU)).map((/** @type {any} */ d) => ({ ...d, alterado_em: agora, ...detalhes.get(d.id) })) })],
    ['GET', /^\/studio\/definicoes\/([^/]+)$/, (id) => defs.abrir(EU, id)],
    ['GET', /^\/studio\/definicoes\/([^/]+)\/comparar$/, (id, _c, q) => defs.comparar(EU, { id, de: Number(q.get('de')), ...(q.has('ate') ? { ate: Number(q.get('ate')) } : {}) })],
    ['POST', /^\/studio\/definicoes$/, (_id, c) => defs.criar(EU, c)],
    ['PATCH', /^\/studio\/definicoes\/([^/]+)$/, (id, c) => defs.alterar(EU, { ...c, id })],
    ['PUT', /^\/studio\/definicoes\/([^/]+)\/rascunho$/, (id, c) => defs.trocarRascunho(EU, { ...c, id })],
    ['POST', /^\/studio\/definicoes\/([^/]+)\/publicar$/, (id, c) => defs.publicar(EU, { ...c, id })],
    ['PUT', /^\/studio\/definicoes\/([^/]+)\/situacao$/, (id, c) => defs.mudarSituacao(EU, { ...c, id })],
    ['GET', /^\/studio\/disponiveis$/, async (_id, _c, q) => ({ definicoes: await defs.disponiveis(EU, { ambiente: 'real', ...onde(q) }) })],
    ['GET', /^\/studio\/opcoes$/, (_id, _c, q) => registros.opcoes(EU, onde(q))],
    ['POST', /^\/studio\/registros$/, (_id, c) => registros.executar(EU, c)],
    ['GET', /^\/studio\/registros$/, (_id, _c, q) => { const { situacao, filtros, ordem, direcao, limite, com_totais: _t, ...o } = onde(q); return registros.listar(EU, { ...o, limite: Number(limite ?? 50), situacoes: situacao ? situacao.split(',') : [], filtros: filtros ? JSON.parse(filtros) : [], ordem: ordem ? { campo: ordem, direcao: direcao ?? 'desc' } : null }); }],
    ['GET', /^\/studio\/registros\/([^/]+)$/, (id, _c, q) => registros.ler(EU, { ...onde(q), registro_id: id })],
    ['GET', /^\/studio\/registros\/([^/]+)\/arquivos\/([^/]+)$/, (id, _c, q, arquivo) => registros.arquivo(EU, { ...onde(q), registro_id: id, arquivo_id: arquivo })],
    ['GET', /^\/studio\/aparelho\/([^/]+)\/([^/]+)\/([^/]+)\/[^/]+\/registros$/, async (empresa_id, _c, _q, ambiente, modulo_id) => (await registros.mudancas(EU, /** @type {any} */ ({ empresa_id, ambiente, modulo_id, tudo: true }))).itens],
  ];
  /**
   * @param {{ method: string, path: string, query: URLSearchParams, body?: any }} req `path` sem `/api/native`
   * @returns {Promise<{ status: number, body: any }|null>} nulo quando a rota não é do Studio
   */
  const responder = async ({ method, path, query, body }) => {
    for (const [metodo, caminho, fazer] of rotas) {
      const m = metodo === method ? caminho.exec(path) : null;
      if (!m) continue;
      if (method !== 'GET') {
        gravacoes.push(`${method} ${path}`);
        if (m[1] && path.startsWith('/studio/definicoes')) detalhes.set(m[1], { registros: 0, ...detalhes.get(m[1]), alterado_em: agora });
      }
      try { return { status: method === 'POST' ? 201 : 200, body: JSON.parse(JSON.stringify(await fazer(m[1], body, query, ...m.slice(2)))) }; } catch (e) {
        if (!(e instanceof RecusaDoStudio)) throw e;
        const [status, code] = SITUACAO_HTTP[e.especie];
        return { status, body: { code, message: e.message, details: { ...e.detalhes, motivo: e.codigo }, request_id: 'req_teste' } };
      }
    }
    return null;
  };
  return { responder, semear, doModelo, gravacoes, defs, registros, EU };
};
