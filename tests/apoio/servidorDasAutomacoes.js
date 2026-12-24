/**
 * O servidor das automações para os testes da tela (D-PROD-737): as definições pelo serviço REAL (rascunho, versões, publicação)
 * e a conferência real; o andamento na fazenda, a simulação e os lançamentos prontos são de mentira. O que a pessoa pode citar
 * é uma cópia do que o servidor manda (`montadorDasAutomacoes.js`), conferida em `plataformaAutomacoes.test.mjs`. O caminho
 * inteiro contra o banco está lá. Dados inventados.
 */
import { CATALOGO_DO_MAIKE } from '../../compartilhado/makStudio/hospedeiro/maike.js';
import { TIPOS_DO_STUDIO, criarCicloDeDefinicoes } from '../../compartilhado/makStudio/definicoes.js';
import { RecusaDoStudio, criarArmazemEmMemoria, criarServicoDeDefinicoes } from '../../compartilhado/makStudio/servico/index.js';
import { FONTE_DO_MODULO, OPERACAO_NO_MODULO } from './moduloComoFonte.js';
import EXISTE from './montadorDasAutomacoes.js';
import { CATEGORIAS, TIPO_DE_DEFINICAO_AUTOMACAO, conferirAutomacao, resumirAutomacao } from '../../compartilhado/plataforma/automacoes/index.js';

export const PESSOAS = [{ id: 'u1', nome: 'DONO' }, { id: 'u2', nome: 'JOÃO DO CAMPO' }];
const SITUACAO_HTTP = { invalido: [400, 'REQUEST_VALIDATION_FAILED'], proibido: [403, 'ACAO_NAO_PERMITIDA'], nao_encontrado: [404, 'PLATAFORMA_NAO_ENCONTRADO'], conflito: [409, 'PLATAFORMA_CONFLITO'] };
const EU = /** @type {any} */ ({ clienteId: 'cli-1', usuario: { id: 'u1', rotulo: 'Dono' }, construtor: ['visualizar', 'configurar', 'publicar'], podeNaEmpresa: () => true, acoesDoModulo: () => [], gruposDoModulo: () => null });
const NADA = { agora: { total: 0, exemplos: [], aviso: null }, historico: null, avisos: [] };

/** @param {{ agora?: string, simulacao?: any, propostas?: any[], decididas?: any[], avisos?: any[] }} [o] `simulacao`: o que Simular responde a um documento que confere */
export const criarServidorDasAutomacoes = ({ agora = '2026-11-16T13:00:00.000Z', simulacao = NADA, propostas = [], decididas = [], avisos = [] } = {}) => {
  const armazem = criarArmazemEmMemoria();
  const existe = { ...EXISTE, fontes: { ...EXISTE.fontes, ...FONTE_DO_MODULO }, operacoes: { ...EXISTE.operacoes, ...OPERACAO_NO_MODULO }, pessoas: PESSOAS.map((p) => p.id) };
  let n = 0;
  let recibo = 0;
  const defs = criarServicoDeDefinicoes(/** @type {any} */ ({
    catalogo: CATALOGO_DO_MAIKE, ciclo: criarCicloDeDefinicoes([...TIPOS_DO_STUDIO, TIPO_DE_DEFINICAO_AUTOMACAO]), agora: () => agora, novoId: () => `aut_${(n += 1)}`,
    transacao: (/** @type {any} */ _q, /** @type {any} */ fazer) => armazem.transacao(EU, (/** @type {any} */ a, /** @type {any} */ acesso) => fazer({ ...a, contexto: async () => ({ existe }) }, acesso)),
  }));
  /** O andamento por definição, como a linha da fazenda. @type {Map<string, any>} */
  const andamento = new Map();
  /** @type {any[]} */ const rodadas = [];
  /** @type {string[]} */ const gravacoes = [];
  const pendentes = [...propostas];
  /** O que a pessoa corrigiu em cada confirmação. @type {any[]} */ const correcoes = [];
  const doLado = (/** @type {any} */ doc) => ({ quando: doc.quando, faz: [...new Set((doc.entao ?? []).map((/** @type {any} */ a) => a.tipo))], resumo: resumirAutomacao(doc, existe) });

  const listar = async () => {
    const definicoes = [];
    const automacoes = [];
    for (const d of await defs.listar(EU)) {
      if (d.situacao === 'arquivado') continue;
      const { definicao } = await defs.abrir(EU, d.id);
      definicoes.push({ id: d.id, nome: d.nome, situacao: d.situacao, versao: d.versao, versao_teste: d.versao_teste, versao_real: d.versao_real, alterado_em: agora, ...doLado(definicao.rascunho) });
      if (d.versao_real !== null) automacoes.push({ id: `andamento-${d.id}`, definicao_id: d.id, versao: d.versao_real, nome: d.nome, ativo: false, ultima_em: null, proxima_em: null, falhas: 0, ultimo_erro: null, valendo_agora: 0, ...andamento.get(d.id), ...(d.situacao === 'publicado' ? {} : { ativo: false }), ...doLado(definicao.rascunho) });
    }
    return { automacoes, definicoes };
  };
  const ligar = async (/** @type {any} */ c) => {
    const { definicao } = await defs.abrir(EU, c.definicao_id);
    if (definicao.situacao !== 'publicado' || definicao.versao_real === null) throw new RecusaDoStudio('automacao_nao_publicada', 'publique a automação para todos antes de ligar', {}, 'conflito');
    andamento.set(c.definicao_id, { ...andamento.get(c.definicao_id), ativo: c.ativo, falhas: 0, ultimo_erro: null, proxima_em: c.ativo ? agora : null });
    return { id: `andamento-${c.definicao_id}`, ativo: c.ativo };
  };
  const historico = [...decididas];
  const decidir = (/** @type {string} */ id) => { const i = pendentes.findIndex((p) => p.id === id); return i < 0 ? null : pendentes.splice(i, 1)[0]; };
  const PROPOSTAS_POR_PAGINA = 50;
  const listarPropostas = async (/** @type {URLSearchParams} */ q) => {
    const situacao = q.get('situacao') ?? 'PENDENTE';
    if (situacao === 'PENDENTE') return { propostas: pendentes, proximo: null };
    const achadas = historico.filter((p) => (situacao === 'LANCADA') === (p.situacao === 'CONFIRMADA' || Boolean(p.desfeita)));
    const de = Number(q.get('depois') ?? 0);
    return { propostas: achadas.slice(de, de + PROPOSTAS_POR_PAGINA), proximo: achadas.length > de + PROPOSTAS_POR_PAGINA ? String(de + PROPOSTAS_POR_PAGINA) : null };
  };
  const arquivadas = async () => ({ arquivadas: (await defs.listar(EU)).filter((/** @type {any} */ d) => d.situacao === 'arquivado').map((/** @type {any} */ d) => ({ id: d.id, nome: d.nome, versao: d.versao, versao_teste: d.versao_teste, alterado_em: agora })) });

  // A central de avisos: a situação de cada um para a pessoa e o que ela escolheu; a consulta de verdade está em `plataformaAutomacoes.test.mjs`.
  let preferencias = { desligadas: /** @type {string[]} */ ([]), silencio_de: null, silencio_ate: null };
  const caixa = avisos.map((a) => ({ categoria: 'estoque', prioridade: 'normal', texto: '', automacao_id: null, registro_tipo: null, registro_id: null, resolvido_em: null, criado_em: agora, lido_em: null, arquivado_em: null, adiado_ate: null, ...a }));
  const estaNovo = (/** @type {any} */ a) => !a.lido_em && !a.resolvido_em;
  const VISTAS = /** @type {Record<string, (a: any) => boolean>} */ ({ novos: (a) => !a.arquivado_em && !a.adiado_ate && estaNovo(a), todos: (a) => !a.arquivado_em && !a.adiado_ate, adiados: (a) => !a.arquivado_em && Boolean(a.adiado_ate), arquivados: (a) => Boolean(a.arquivado_em) });
  const listarAvisos = async (/** @type {URLSearchParams} */ q) => {
    const limite = Number(q.get('limite') ?? 50);
    const de = Number(q.get('depois') ?? 0);
    const achados = caixa.filter(VISTAS[q.get('mostrar') ?? 'todos']).filter((/** @type {any} */ a) => !q.get('categoria') || a.categoria === q.get('categoria'));
    const novos = caixa.filter(VISTAS.novos);
    return { itens: achados.slice(de, de + limite).map((a) => ({ ...a, novo: estaNovo(a) })), proximo: achados.length > de + limite ? String(de + limite) : null, novos: novos.length, criticos: novos.filter((a) => a.prioridade === 'critica').length, em_silencio: false };
  };
  const marcarAvisos = async (/** @type {any} */ c) => {
    const muda = /** @type {any} */ ({ ler: { lido_em: agora }, nao_ler: { lido_em: null }, arquivar: { arquivado_em: agora }, restaurar: { arquivado_em: null, adiado_ate: null }, adiar: { adiado_ate: c.ate, lido_em: agora } })[c.acao];
    const dela = caixa.filter((a) => c.ids.includes(a.id));
    dela.forEach((a) => Object.assign(a, muda));
    return { marcados: dela.length };
  };

  /** @type {Array<[string, RegExp, (id: string, corpo: any, query: URLSearchParams) => Promise<any>]>} */
  const rotas = [
    ['GET', /^\/plataforma\/automacoes$/, listar],
    ['GET', /^\/plataforma\/automacoes\/arquivadas$/, arquivadas],
    ['GET', /^\/plataforma\/automacoes\/montador$/, async () => ({ existe, pessoas: PESSOAS })],
    ['POST', /^\/plataforma\/automacoes\/simular$/, async (_id, c) => { const { ok, problemas } = conferirAutomacao(c.documento, { existe }); return { ok, problemas, simulacao: ok ? simulacao : null }; }],
    ['POST', /^\/plataforma\/automacoes\/ligar$/, (_id, c) => ligar(c)],
    ['GET', /^\/plataforma\/automacoes\/([^/]+)\/historico$/, async (id) => ({ rodadas: rodadas.filter((r) => r.automacao === id) })],
    ['GET', /^\/plataforma\/propostas$/, (_id, _c, q) => listarPropostas(q)],
    ['POST', /^\/plataforma\/propostas\/([^/]+)\/confirmar$/, async (id, c) => { correcoes.push(c.corrigir ?? []); const p = pendentes.find((x) => x.id === id); return p?.recusa ? { confirmada: false, motivo: p.recusa } : { confirmada: Boolean(decidir(id)) }; }],
    ['POST', /^\/plataforma\/propostas\/([^/]+)\/recusar$/, async (id) => ({ recusada: Boolean(decidir(id)) })],
    ['GET', /^\/plataforma\/avisos$/, (_id, _c, q) => listarAvisos(q)],
    ['POST', /^\/plataforma\/avisos\/marcar$/, (_id, c) => marcarAvisos(c)],
    ['GET', /^\/plataforma\/avisos\/preferencias$/, async () => ({ categorias: CATEGORIAS, ...preferencias })],
    ['PUT', /^\/plataforma\/avisos\/preferencias$/, async (_id, c) => { preferencias = c; return { ok: true }; }],
    ['GET', /^\/studio\/definicoes\/(aut_[^/]+)$/, (id) => defs.abrir(EU, id)],
    ['GET', /^\/studio\/definicoes\/(aut_[^/]+)\/comparar$/, (id, _c, q) => defs.comparar(EU, { id, de: Number(q.get('de')) })],
    ['POST', /^\/studio\/definicoes$/, (_id, c) => defs.criar(EU, c)],
    ['PUT', /^\/studio\/definicoes\/(aut_[^/]+)\/rascunho$/, (id, c) => defs.trocarRascunho(EU, { ...c, id })],
    ['POST', /^\/studio\/definicoes\/(aut_[^/]+)\/publicar$/, (id, c) => defs.publicar(EU, { ...c, id })],
    ['PUT', /^\/studio\/definicoes\/(aut_[^/]+)\/situacao$/, (id, c) => defs.mudarSituacao(EU, { ...c, id })],
  ];
  /**
   * @param {{ method: string, path: string, body?: any, query?: URLSearchParams }} req `path` sem `/api/native`
   * @returns {Promise<{ status: number, body: any }|null>} nulo quando a rota não é das automações
   */
  const responder = async ({ method, path, body, query = new URLSearchParams() }) => {
    if (method === 'POST' && path === '/studio/definicoes' && body?.documento?.tipo !== 'automacao') return null;
    for (const [metodo, caminho, fazer] of rotas) {
      const m = metodo === method ? caminho.exec(path) : null;
      if (!m) continue;
      if (method !== 'GET' && !path.endsWith('/simular')) gravacoes.push(`${method} ${path}`);
      try { return { status: 200, body: JSON.parse(JSON.stringify(await fazer(m[1], body, query))) }; } catch (e) {
        if (!(e instanceof RecusaDoStudio)) throw e;
        const [status, code] = SITUACAO_HTTP[e.especie];
        return { status: Number(status), body: { code, message: e.message, details: { ...e.detalhes, motivo: e.codigo }, request_id: 'req_teste' } };
      }
    }
    return null;
  };
  /** Põe uma automação pronta na lista. @param {any} documento @param {{ publicada?: boolean, linha?: any, rodadas?: any[] }} [s] `linha`: o andamento dela nesta fazenda */
  const semear = async (documento, { publicada = false, linha = {}, rodadas: feitas = [] } = {}) => {
    const passo = () => `semente-${(recibo += 1)}`;
    const { definicao: { id } } = /** @type {any} */ (await defs.criar(EU, { operation_id: passo(), documento }));
    for (const para of publicada ? ['teste', 'todos'] : []) await defs.publicar(EU, /** @type {any} */ ({ operation_id: passo(), id, versao: (await defs.abrir(EU, id)).definicao.versao, para }));
    if (publicada) andamento.set(id, linha);
    rodadas.push(...feitas.map((r, i) => ({ id: `${id}-r${i}`, automacao: `andamento-${id}`, versao: 1, resultado: 'AGIU', fatos: 0, encontradas: 0, avisos: 0, propostas: 0, duracao_ms: 40, erro: null, ...r })));
    return String(id);
  };
  return { responder, semear, gravacoes, correcoes, pendentes, defs, EU, existe };
};
