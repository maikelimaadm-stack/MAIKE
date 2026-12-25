/**
 * O servidor do MAK Studio para os testes da tela (D-PROD-743 e D-PROD-744): as rotas de quem cria e de quem usa, com o serviço REAL por baixo e o
 * armazém em memória no lugar do banco. Serve ao smoke (jsdom) e às fotos (Playwright). Dados inventados.
 */
import { CATALOGO_DO_MAIKE } from '../../compartilhado/makStudio/hospedeiro/maike.js';
import { MODELOS_DO_MAIKE } from '../../compartilhado/makStudio/hospedeiro/modelos/index.js';
import { guardarPecas, pecasDoModelo } from '../../compartilhado/makStudio/modelos.js';
import { RecusaDoStudio, abrirExtensao, criarArmazemEmMemoria, criarServicoDeComentarios, criarServicoDeDefinicoes, criarServicoDeRegistros, criarServicoDeVisoes, lerExtras, prepararExtras } from '../../compartilhado/makStudio/servico/index.js';

const SITUACAO_HTTP = { invalido: [400, 'REQUEST_VALIDATION_FAILED'], proibido: [403, 'ACAO_NAO_PERMITIDA'], nao_encontrado: [404, 'PLATAFORMA_NAO_ENCONTRADO'], conflito: [409, 'PLATAFORMA_CONFLITO'] };
const TODAS = ['visualizar', 'novo', 'editar', 'excluir', 'confirmar', 'cancelar', 'aprovar'];
const EU = { clienteId: 'cli-1', usuario: { id: 'u1', rotulo: 'Dono' }, construtor: ['visualizar', 'configurar', 'publicar'], podeNaEmpresa: () => true, acoesDoModulo: () => TODAS, acoesDoCadastro: () => ['visualizar', 'novo', 'editar'], fazendaPadrao: () => 'emp-1', gruposDoModulo: () => null, hoje: (/** @type {string} */ _e, /** @type {string} */ i) => i.slice(0, 10) };

/** @param {{ agora?: string, cadastros?: Record<string, Record<string, any>>, efeitosLigados?: string[], outros?: any[], semTabelas?: boolean }} [o] `cadastros`: alvo → id → cadastro da fazenda de mentira; `efeitosLigados`: os destinos que recebem o lançamento pronto (D-PROD-775); `outros`: o que muda, de `EU`, no acesso de cada outra pessoa da conta, e `semTabelas`: banco sem os comentários e as visões (D-PROD-817) */
export const criarServidorDoStudio = ({ agora = '2026-11-16T13:00:00.000Z', cadastros = {}, efeitosLigados = [], outros = [], semTabelas = false } = {}) => {
  const armazem = criarArmazemEmMemoria({ cadastros, acessos: [EU, ...outros.map((x) => ({ ...EU, ...x }))], semTabelas });
  let n = 0;
  let operacao = 0;
  /** O que o armazém em memória não guarda: quando mudou e quantos registros há. @type {Map<string, { alterado_em: string, registros: number }>} */
  const detalhes = new Map();
  /** Os lançamentos prontos: no servidor de verdade, linhas da mesma lista das automações. @type {any[]} */
  const propostas = [];
  const comPropostas = (/** @type {any} */ a) => ({
    efeitosDoRegistro: async (/** @type {string} */ id) => [...await a.efeitosDoRegistro(id), ...propostas.filter((p) => p.registro_id === id).map(({ titulo: _t, linhas: _l, fonte: _f, ...e }) => (e.estado === 'lancado' && e.tipo.startsWith('financeiro.') ? { ...e, rascunho: true } : e))],
    proporEfeito: async (/** @type {any} */ e) => {
      const campos = CATALOGO_DO_MAIKE.integracoes[e.tipo].parametros;
      const nome = (/** @type {any} */ v, /** @type {string} */ k) => (v?.rotulo ?? (campos[k].alvo ? cadastros[campos[k].alvo]?.[v?.id ?? v]?.rotulo : undefined) ?? (campos[k].base === 'data' ? String(v).split('-').reverse().join('/') : `${String(v).replace('.', ',')}${e.unidades?.[k] ? ` ${e.unidades[k]}` : ''}`));
      propostas.push({
        chave: e.chave, registro_id: e.registro.id, integracao_id: e.chave.split(':')[1], tipo: e.tipo, modo: 'proposta', estado: 'proposto', pedido: e.pedido, criado_em: agora,
        fonte: `studio.${e.modulo.id}`, titulo: `${e.modulo.nome} nº ${e.registro.numero}`, linhas: [e.pedido, ...(e.pedido.itens ?? [])].flatMap((de) => Object.keys(campos).filter((k) => de[k]).map((k) => ({ rotulo: campos[k].nome, valor: nome(de[k], k) }))),
      });
    },
    desfazerProposta: async (/** @type {any} */ e) => { const p = propostas.find((x) => x.chave === e.chave); if (p.estado === 'lancado') return { impede: 'exclua antes a saída no Estoque' }; p.estado = 'desfeito'; return { impede: null }; },
  });
  const decidir = (/** @type {string} */ id, /** @type {string} */ estado) => { const p = propostas.find((x) => x.chave === decodeURIComponent(id) && x.estado === 'proposto'); if (p) p.estado = estado; return Boolean(p); };
  const sistema = /** @type {any} */ ({ catalogo: CATALOGO_DO_MAIKE, agora: () => agora, novoId: () => `mod_${(n += 1)}`, efeitoLigado: (/** @type {string} */ tipo) => efeitosLigados.includes(tipo), transacao: (/** @type {any} */ quem, /** @type {any} */ fazer) => armazem.transacao(quem, (/** @type {any} */ a, /** @type {any} */ acesso) => fazer({ ...a, ...comPropostas(a) }, acesso)) });
  const defs = criarServicoDeDefinicoes(sistema);
  const registros = criarServicoDeRegistros(sistema);
  const comentarios = criarServicoDeComentarios(sistema);
  const visoes = criarServicoDeVisoes(sistema);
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
        const ligadas = ate === 'todos' ? (definicao.rascunho.integracoes ?? []).filter((/** @type {any} */ i) => i.ativa !== false && !efeitosLigados.includes(i.tipo)) : [];
        if (ligadas.length) await defs.alterar(EU, { operation_id: `semente-${(operacao += 1)}`, id, versao: await versao(), alteracoes: ligadas.map((/** @type {any} */ i) => ({ op: 'definir_integracao', item: { ...i, ativa: false } })) });
        await defs.publicar(EU, { operation_id: `semente-${(operacao += 1)}`, id, versao: await versao(), para: 'teste' });
      }
      if (ate === 'todos') await defs.publicar(EU, { operation_id: `semente-${(operacao += 1)}`, id, versao: await versao(), para: 'todos' });
    }
    return feitas.map((f) => String(f.definicao.id));
  };
  /** Publica campos a mais num cadastro (D-PROD-749). @param {string} alvo @param {string} nome @param {any[]} campos */
  const semearExtensao = async (alvo, nome, campos) => {
    const op = () => `semente-${(operacao += 1)}`;
    let { definicao: d } = await defs.criar(EU, { operation_id: op(), documento: { formato: 1, tipo: 'extensao', alvo, nome, campos } });
    for (const para of /** @type {const} */ (['teste', 'todos'])) d = (await defs.publicar(EU, { operation_id: op(), id: d.id, versao: d.versao, para })).definicao;
    return String(d.id);
  };
  /**
   * O que o servidor de verdade faz com `extras` num cadastro, sobre linhas em memória: junta na leitura, confere na gravação.
   * @param {string} alvo @param {string} caminho @param {any[]} linhas cada uma pode trazer `extras`; `emPaginas`: a lista vem em página
   */
  const cadastroComExtras = (alvo, caminho, linhas, { emPaginas = false } = {}) => {
    const comTudo = (/** @type {any} */ x, /** @type {any} */ l) => { const { extras, ...o } = l; return x ? { ...o, extras: lerExtras(x, extras), extras_versao: x.atual.numero } : o; };
    return async (/** @type {{ method: string, path: string, body?: any }} */ req) => {
      const m = new RegExp(`^${caminho}(?:/([^/]+))?$`).exec(req.path);
      if (!m) return null;
      const pagina = m[1] === 'page' || (emPaginas && req.method === 'GET' && !m[1]);
      const id = pagina ? null : m[1] ?? req.body?.id ?? null;
      try {
        return await armazem.transacao(/** @type {any} */ (EU), async (a, acesso) => {
          const x = await abrirExtensao(a, acesso, alvo);
          const pronta = (/** @type {any} */ l) => JSON.parse(JSON.stringify(comTudo(x, l)));
          if (req.method === 'GET') return { status: 200, body: pagina ? { items: linhas.map(pronta), next_cursor: null, has_more: false, total: linhas.length, limit: 100 } : id ? pronta(linhas.find((l) => l.id === id)) : linhas.map(pronta) };
          const i = linhas.findIndex((l) => l.id === id);
          const antes = linhas[i] ?? null;
          const { extras, extras_versao: versao, ...dados } = req.body ?? {};
          const feito = extras ? await prepararExtras(a, x, { versao, valores: extras, antes: antes?.extras ?? {}, novo: !antes, empresaId: antes?.empresa_id ?? dados.empresa_id, agora }) : null;
          const nova = { ...antes, ...dados, id, ...(feito ? { extras: feito.guardar ?? {} } : {}) };
          if (antes) linhas[i] = nova; else linhas.push(nova);
          return { status: antes ? 200 : 201, body: pronta(nova) };
        });
      } catch (e) {
        if (!(e instanceof RecusaDoStudio)) throw e;
        return { status: 400, body: { code: 'REQUEST_VALIDATION_FAILED', message: e.message, details: { field: 'extras', reason: e.codigo, ...e.detalhes }, request_id: 'req_teste' } };
      }
    };
  };
  /**
   * D-PROD-875 — o mesmo num lançamento, que tem o próprio servidor de mentira: `rotear` faz o que é dele, sem ver os campos
   * criados, e aqui eles entram na resposta e são conferidos antes de gravar.
   * @param {string} alvo @param {string} caminho @param {(req: any) => Promise<any>} rotear @param {Record<string, any>} [extras] o que cada registro já tem
   */
  const lancamentoComExtras = (alvo, caminho, rotear, extras = {}) => async (/** @type {{ method: string, path: string, body?: any }} */ req) => {
    const m = new RegExp(`^${caminho}(?:/([^/]+))?(?:/cancelar)?$`).exec(req.path);
    if (!m) return rotear(req);
    try {
      return await armazem.transacao(/** @type {any} */ (EU), async (a, acesso) => {
        const x = await abrirExtensao(a, acesso, alvo);
        const pronta = (/** @type {any} */ l) => (x && l?.id ? JSON.parse(JSON.stringify({ ...l, extras: lerExtras(x, extras[l.id] ?? {}), extras_versao: x.atual.numero })) : l);
        const { extras: valores, extras_versao: versao, ...dele } = req.body ?? {};
        const feito = valores ? await prepararExtras(a, x, { versao, valores, antes: extras[m[1]] ?? {}, novo: !m[1], empresaId: dele.empresa_id, agora }) : null;
        const r = await rotear({ ...req, ...(req.body ? { body: dele } : {}) });
        if (!r || r.status >= 300) return r;
        if (feito) extras[r.body.id] = feito.guardar ?? {};
        if (Array.isArray(r.body)) return { ...r, body: r.body.map(pronta) };
        return { ...r, body: Array.isArray(r.body?.items) ? { ...r.body, items: r.body.items.map(pronta) } : pronta(r.body) };
      });
    } catch (e) {
      if (!(e instanceof RecusaDoStudio)) throw e;
      return { status: 400, body: { code: 'REQUEST_VALIDATION_FAILED', message: e.message, details: { field: 'extras', reason: e.codigo, ...e.detalhes }, request_id: 'req_teste' } };
    }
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
    ['GET', /^\/studio\/registros$/, (_id, _c, q) => { const { situacao, filtros, ordem, direcao, limite, com_totais, ...o } = onde(q); return registros.listar(EU, { ...o, com_totais: com_totais === 'true', limite: Number(limite ?? 50), situacoes: situacao ? situacao.split(',') : [], filtros: filtros ? JSON.parse(filtros) : [], ordem: ordem ? { campo: ordem, direcao: direcao ?? 'desc' } : null }); }],
    ['GET', /^\/studio\/registros\/([^/]+)$/, (id, _c, q) => registros.ler(EU, { ...onde(q), registro_id: id })],
    ['GET', /^\/studio\/registros\/([^/]+)\/historico$/, (id, _c, q) => registros.historico(EU, { ...onde(q), registro_id: id })],
    ['GET', /^\/studio\/registros\/([^/]+)\/arquivos\/([^/]+)$/, (id, _c, q, arquivo) => registros.arquivo(EU, { ...onde(q), registro_id: id, arquivo_id: arquivo })],
    ['GET', /^\/studio\/registros\/([^/]+)\/comentarios$/, (id, _c, q) => comentarios.listar(EU, { ...onde(q), registro_id: id })],
    ['POST', /^\/studio\/registros\/([^/]+)\/comentarios$/, (id, c) => comentarios.comentar(EU, { ...c, registro_id: id })],
    ['DELETE', /^\/studio\/comentarios\/([^/]+)$/, (id, c) => comentarios.apagar(EU, { ...c, comentario_id: id })],
    ['GET', /^\/studio\/pessoas$/, async (_id, _c, q) => ({ pessoas: await comentarios.pessoas(EU, onde(q)) })],
    ['GET', /^\/studio\/visoes$/, (_id, _c, q) => visoes.listar(EU, onde(q))],
    ['POST', /^\/studio\/visoes$/, (_id, c) => visoes.criar(EU, c)],
    ['PATCH', /^\/studio\/visoes\/([^/]+)$/, (id, c) => visoes.alterar(EU, { ...c, visao_id: id })],
    ['DELETE', /^\/studio\/visoes\/([^/]+)$/, (id, c) => visoes.apagar(EU, { ...c, visao_id: id })],
    ['GET', /^\/studio\/aparelho\/([^/]+)\/([^/]+)\/([^/]+)\/[^/]+\/registros$/, async (empresa_id, _c, _q, ambiente, modulo_id) => (await registros.mudancas(EU, /** @type {any} */ ({ empresa_id, ambiente, modulo_id, tudo: true }))).itens],
  ];
  // Sem destino ligado, a lista de lançamentos prontos é só das automações, que têm servidor próprio.
  if (efeitosLigados.length) rotas.push(
    ['GET', /^\/plataforma\/propostas$/, async (_id, _c, q) => ({ propostas: propostas.filter((p) => p.estado === 'proposto' && (!q.has('modulo_id') || p.fonte === `studio.${q.get('modulo_id')}`) && (!q.has('registro_id') || p.registro_id === q.get('registro_id'))).map((p) => ({ id: p.chave, titulo: p.titulo, operacao_nome: 'Saída de estoque', vence_em: '2027-02-14T13:00:00.000Z', linhas: p.linhas })) })],
    ['POST', /^\/plataforma\/propostas\/([^/]+)\/confirmar$/, async (id) => ({ confirmada: decidir(id, 'lancado') })],
    ['POST', /^\/plataforma\/propostas\/([^/]+)\/recusar$/, async (id) => ({ recusada: decidir(id, 'recusado') })],
  );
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
  return { responder, semear, semearExtensao, cadastroComExtras, lancamentoComExtras, doModelo, gravacoes, propostas, defs, registros, comentarios, visoes, armazem, EU };
};
