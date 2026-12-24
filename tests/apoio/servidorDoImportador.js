/**
 * O servidor do importador de planilhas para os testes da tela (D-PROD-739): ler, sugerir, conferir e gravar são os REAIS; as
 * tabelas ficam em memória e o cadastro de produtos é inventado. O caminho contra o banco está em `plataformaImportador.test.mjs`.
 */
import { criarDesfazer } from '../../backend/src/plataforma/importador/desfazer.js';
import { criarGravacao } from '../../backend/src/plataforma/importador/gravar.js';
import { comRecusa, criarImportador } from '../../backend/src/plataforma/importador/importador.js';
import { chaveDoTexto, listaDeNomes } from '../../compartilhado/plataforma/importador/index.js';

const HTTP = Object.freeze({ invalido: [400, 'REQUEST_VALIDATION_FAILED'], proibido: [403, 'ACAO_NAO_PERMITIDA'], nao_encontrado: [404, 'PLATAFORMA_NAO_ENCONTRADO'], conflito: [409, 'PLATAFORMA_CONFLITO'] });
class Recusa extends Error { /** @param {string} motivo @param {string} mensagem @param {string} especie */ constructor(motivo, mensagem, especie) { super(mensagem); this.motivo = motivo; this.especie = especie; } }
const nomes = (/** @type {string[]} */ l) => listaDeNomes(l.map((x) => ({ valor: x, nomes: [x] })));
const mesmo = (/** @type {any} */ p) => [
  { chave: `nome=${p.nome_produto.toUpperCase()}`, nome: 'mesmo nome', forca: 'igual' }, ...(p.codigo_barras ? [{ chave: `barras=${p.codigo_barras}`, nome: 'mesmo código de barras', forca: 'igual' }] : []),
  { chave: `nome~${chaveDoTexto(p.nome_produto)}`, nome: 'nome parecido com o', forca: 'parecida' },
];

/**
 * @param {{ unidades?: string[], categorias?: string[], marcas?: string[], cadastrados?: any[], porChamada?: number, comModulos?: boolean, comEstoque?: boolean }} [o]
 *   `porChamada`: quantas linhas cada chamada grava, para ver a gravação em pedaços
 */
export const criarServidorDoImportador = ({ unidades = ['KG', 'L', 'UN'], categorias = ['Nutrição', 'Combustível', 'Veterinário', 'Cercas'], marcas = ['Boa Safra', 'Rio Verde', 'Campo Bom', 'Forte'], cadastrados = [{ id: 'p12', nome_produto: 'SAL BRANCO', numero: 12 }], porChamada = 100, comModulos = false, comEstoque = false } = {}) => {
  const listas = /** @type {Record<string, any>} */ ({ unidade_medida: nomes(unidades), categoria: nomes(categorias), marca: nomes(marcas) });
  const cadastro = [...cadastrados];
  const DESTINO = /** @type {any} */ ({
    id: 'produtos', nome: 'Produtos', operacao: 'cadastros.produto.criar',
    campos: [
      { id: 'nome_produto', nome: 'Nome do produto', tipo: 'texto', obrigatorio: true, maximo_de_letras: 255, sinonimos: ['Produto', 'Descrição', 'Nome'] },
      { id: 'unidade_medida', nome: 'Unidade de medida', tipo: 'opcao', obrigatorio: true, sinonimos: ['Unidade', 'Und', 'Un'] },
      { id: 'categoria', nome: 'Categoria', tipo: 'opcao', sinonimos: ['Grupo'] }, { id: 'marca', nome: 'Marca', tipo: 'opcao', sinonimos: ['Fabricante'] },
      { id: 'codigo_barras', nome: 'Código de barras', tipo: 'codigo', maximo_de_letras: 64, sinonimos: ['EAN'] },
      { id: 'estoque_minimo', nome: 'Estoque mínimo', tipo: 'decimal', casas: 4, minimo: '0', maximo: '9999999999', sinonimos: ['Mínimo'] },
      { id: 'controla_lote', nome: 'Controla lote', tipo: 'booleano', sinonimos: ['Lote'] },
    ],
    fora: [{ sinonimos: ['Preço', 'Valor'], motivo: 'o preço vem das entradas de estoque, não do cadastro' }],
    chaves: mesmo, montar: (/** @type {any} */ v) => ({ corpo: { ...v } }),
    desfazer: { jeito: 'exclui', op: {} },
    mudar: { identifica: ['nome_produto', 'codigo_barras'], op: {}, montar: (/** @type {any} */ v) => ({ corpo: { ...v } }) },
  });
  /** Um módulo criado no MAK Studio, com os tipos de campo que só ele traz, e um que não aceita planilha. */
  const MODULO = /** @type {any} */ ({
    id: 'm_d1', nome: 'Visitas técnicas', operacao: 'studio.registro.criar', criado: true, depois: 'os registros entram abertos, para alguém confirmar', fora: [{ sinonimos: ['Foto'], motivo: 'foto se põe na tela, depois de importar' }],
    campos: [
      { id: 'c_quando', nome: 'Quando', tipo: 'data_hora', obrigatorio: true, criado: true }, { id: 'c_saida', nome: 'Saída', tipo: 'hora', criado: true },
      { id: 'c_lugar', nome: 'Talhão', tipo: 'texto', obrigatorio: true, maximo_de_letras: 255, criado: true }, { id: 'c_nota', nome: 'Nota (0 a 10)', tipo: 'inteiro', minimo: '0', maximo: '10', criado: true },
    ],
    chaves: () => [], montar: (/** @type {any} */ v) => ({ corpo: { valores: { ...v } } }),
  });
  const IMPEDIDO = /** @type {any} */ ({ ...MODULO, id: 'm_d2', nome: 'Checklists', depois: undefined, impede: '"Fotos" é obrigatório e só se preenche na tela; deixe de ser obrigatório para importar' });
  /** O estoque inicial, em que as linhas do mesmo produto entram juntas. */
  const ESTOQUE = /** @type {any} */ ({
    id: 'estoque_inicial', nome: 'Estoque inicial', operacao: 'estoque.entrada.confirmar', fora: [], um_destes: [{ campos: ['custo_unitario'], mensagem: 'falta dizer qual coluna é o "Custo unitário"' }],
    campos: [
      { id: 'produto', nome: 'Produto', tipo: 'opcao', por_extenso: true, obrigatorio: true, sinonimos: ['Material'] }, { id: 'deposito', nome: 'Depósito', tipo: 'opcao', por_extenso: true, obrigatorio: true, sinonimos: ['Local'] },
      { id: 'quantidade', nome: 'Quantidade', tipo: 'decimal', obrigatorio: true, casas: 4, minimo: '0', sinonimos: ['Saldo'] }, { id: 'unidade', nome: 'Unidade', tipo: 'opcao', sinonimos: ['Un'] },
      { id: 'custo_unitario', nome: 'Custo unitário', tipo: 'dinheiro', casas: 8, minimo: '0', sinonimos: ['Custo médio'] },
    ],
    chaves: () => [], junta: { campo: 'produto', quem: 'do mesmo produto', maximo: 50, chave: (/** @type {any} */ c) => c.produto, corpo: (/** @type {any[]} */ l) => ({ itens: l }) },
    montar: (/** @type {any} */ v) => (Number(v.quantidade) ? { corpo: { ...v, produto: v.produto.id, deposito: v.deposito.id } } : { corpo: {}, pular: 'a quantidade é zero: não há saldo para lançar' }),
  });
  const comId = (/** @type {string[]} */ l) => listaDeNomes(l.map((x) => ({ valor: { id: x, rotulo: x }, nomes: [x] })));
  const DO_ESTOQUE = { produto: comId(['Sal mineral', 'Ureia', 'Diesel S10', 'Arame farpado']), deposito: comId(['Galpão central', 'Sala de sal', 'Tanque']), unidade: nomes(['KG', 'L', 'UN']) };
  const DESTINOS = new Map([DESTINO, ...(comEstoque ? [ESTOQUE] : []), ...(comModulos ? [MODULO, IMPEDIDO] : [])].map((d) => [d.id, d]));
  let n = 0;
  const novoId = (/** @type {string} */ p) => `${p}_${(n += 1)}`;
  /** @type {Map<string, any>} */ const importacoes = new Map();
  /** @type {Map<string, any[]>} */ const linhas = new Map();
  /** @type {any[]} */ const modelos = [];
  /** @type {Map<string, string>} */ const recibos = new Map();
  const da = (/** @type {any} */ i) => linhas.get(i.id) ?? [];
  const daAba = (/** @type {any} */ i) => (i.aba === null ? [] : da(i).filter((l) => l.aba === i.aba && l.numero > i.cabecalho));
  const contar = (/** @type {any} */ i) => daAba(i).reduce((c, l) => ({ ...c, [l.situacao]: (c[l.situacao] ?? 0) + 1 }), /** @type {Record<string, number>} */ ({}));
  const comAviso = (/** @type {any} */ l, /** @type {string} */ codigo) => l.avisos.some((/** @type {any} */ a) => a.codigo === codigo);
  const banco = {
    criar: async (/** @type {any} */ _c, /** @type {any} */ { operationId, dados, linhas: lidas }) => {
      const ja = recibos.get(operationId);
      if (ja) return ja;
      const id = novoId('imp');
      recibos.set(operationId, id);
      importacoes.set(id, { id, situacao: 'LIDA', aba: null, cabecalho: null, correspondencia: null, simulacao: null, simulacao_digest: null, simulacoes: 0, simulada_em: null, confirmado_em: null, concluida_em: null, criado_por: 'u1', confirmado_por: null, createdAt: new Date(), ...structuredClone(dados) });
      linhas.set(id, lidas.map((/** @type {any} */ l) => ({ ...structuredClone(l), id: novoId('l'), recibo: novoId('r'), situacao: 'LIDA', corpo: null, motivos: [], avisos: [], tentativas: 0, registro_id: null })));
      return id;
    },
    abrir: async (/** @type {any} */ _p, /** @type {string} */ id) => { const i = importacoes.get(id); return i ? { ...i } : null; },
    listar: async (/** @type {any} */ _p, /** @type {string} */ empresa, /** @type {any} */ { limite }) => [...importacoes.values()].filter((i) => i.empresa_id === empresa).reverse().slice(0, limite),
    jaImportado: async (/** @type {any} */ _p, /** @type {any} */ p) => [...importacoes.values()].filter((i) => i.arquivo_digest === p.arquivo_digest && ['GRAVANDO', 'CONCLUIDA'].includes(i.situacao)),
    celulas: async (/** @type {any} */ i, /** @type {number} */ aba) => da(i).filter((l) => l.aba === aba),
    linhas: async (/** @type {any} */ i, /** @type {any} */ { situacoes = null, com_aviso = null, depois = 0, limite }) => daAba(i).filter((l) => l.numero > depois && (!com_aviso || comAviso(l, com_aviso)) && (!situacoes || situacoes.includes(l.situacao))).slice(0, limite),
    contar: async (/** @type {any} */ i) => ({ por_situacao: contar(i), motivos: [], atualizadas: daAba(i).filter((l) => l.situacao === 'GRAVADA' && l.alvo).length, iguais: daAba(i).filter((l) => l.avisos.some((/** @type {any} */ a) => a.codigo === 'JA_IGUAL')).length, desfeitas: daAba(i).filter((l) => comAviso(l, 'DESFEITA')).length, ficaram: daAba(i).filter((l) => comAviso(l, 'FICOU')).length }),
    desfeitas: async (/** @type {any} */ _p, /** @type {string[]} */ ids) => new Map(ids.map((id) => [id, daAba(importacoes.get(id)).filter((l) => comAviso(l, 'DESFEITA')).length])),
    anotarDesfazer: async () => {}, alguemGravando: async () => false,
    contarVarias: async (/** @type {any} */ _p, /** @type {string[]} */ ids) => new Map(ids.map((id) => { const { LIDA: _l, ...c } = contar(importacoes.get(id)); return [id, c]; })),
    mapear: async (/** @type {any} */ _c, /** @type {any} */ i, /** @type {any} */ p) => { Object.assign(importacoes.get(i.id), p, { situacao: 'MAPEADA', simulacao: null, simulacao_digest: null }); for (const l of da(i)) Object.assign(l, { situacao: 'LIDA', corpo: null, motivos: [], avisos: [] }); return true; },
    guardarSimulacao: async (/** @type {any} */ _c, /** @type {any} */ i, /** @type {any} */ { digest, simulacao, linhas: conferidas }) => {
      Object.assign(importacoes.get(i.id), { situacao: 'SIMULADA', simulacao, simulacao_digest: digest, simulacoes: i.simulacoes + 1, simulada_em: new Date() });
      for (const { id, ...x } of conferidas) Object.assign(da(i).find((l) => l.id === id), x);
      return true;
    },
    pegarVez: async (/** @type {any} */ _c, /** @type {any} */ i, /** @type {string} */ digest) => { const x = importacoes.get(i.id); if (x.simulacao_digest !== digest) return { motivo: 'mudou' }; x.situacao = 'GRAVANDO'; x.confirmado_em ??= new Date(); return { vez: { ...x } }; },
    soltarVez: async (/** @type {any} */ _c, /** @type {any} */ i) => { if (!daAba(i).some((l) => l.situacao === 'PRONTA')) Object.assign(importacoes.get(i.id), { situacao: 'CONCLUIDA', concluida_em: new Date() }); },
    recibos: async () => new Set(),
    marcarLinhas: async (/** @type {any} */ i, /** @type {string[]} */ ids, /** @type {any} */ x) => { for (const l of da(i)) if (ids.includes(l.id)) Object.assign(l, x); },
    cancelar: async (/** @type {any} */ _c, /** @type {any} */ i) => { if (i.situacao === 'CONCLUIDA') return false; Object.assign(importacoes.get(i.id), { situacao: 'CANCELADA', simulacao: null }); linhas.set(i.id, da(i).filter((l) => l.situacao === 'GRAVADA')); return true; },
    modelos: {
      listar: async () => modelos,
      salvar: async (/** @type {any} */ _c, /** @type {any} */ p) => { const m = { id: novoId('mod'), criado_por: 'u1', updatedAt: new Date(), ...structuredClone(p) }; modelos.push(m); return m; },
      excluir: async (/** @type {any} */ _c, /** @type {string} */ id) => { const n = modelos.findIndex((m) => m.id === id); if (n >= 0) modelos.splice(n, 1); return n >= 0; },
    },
  };
  const impressao = (/** @type {any} */ v) => { let h = 5381; for (const c of JSON.stringify(v)) h = (h * 33 + /** @type {number} */ (c.codePointAt(0))) >>> 0; return h.toString(16).padStart(64, '0'); };
  /** O que cada linha responde ao gravar; o teste troca para ver a falha. */
  const rota = { gravar: async (/** @type {any} */ corpo) => { const id = novoId('p'); cadastro.push({ ...corpo, id, numero: 100 + cadastro.length }); return /** @type {any} */ ({ lancado: true, status: 201, registro: { id }, cota: null }); },
    /** Tirar do cadastro o que a linha criou. @param {any} linha */
    desfazer: async (linha) => { const n = cadastro.findIndex((p) => p.id === linha.id); if (n >= 0) cadastro.splice(n, 1); return /** @type {any} */ ({ status: 200, ja: n < 0, cota: null }); } };
  const porta = {
    recusa: (/** @type {string} */ motivo, /** @type {string} */ m, /** @type {any} */ _campo = null, { especie = 'invalido' } = {}) => new Recusa(motivo, m, especie),
    importador: {
      destinos: () => new Map([['produtos', DESTINO]]), destinosDe: async (/** @type {any} */ _c, /** @type {any} */ _p, /** @type {any} */ _e, /** @type {string|null} */ id = null) => [...DESTINOS.values()].filter((d) => !id || d.id === id), operacao: () => ({}), banco, documentos: [], abrirZip: () => { throw new Error('os testes da tela usam CSV'); },
      bytes: (/** @type {string} */ b) => Uint8Array.from(atob(b), (c) => c.charCodeAt(0)), digestDoArquivo: (/** @type {Uint8Array} */ b) => impressao([...b]), digest: impressao,
      contexto: async (/** @type {any} */ _c, /** @type {any} */ _p, /** @type {any} */ _e, /** @type {any} */ d) => ({ listas: d === ESTOQUE ? DO_ESTOQUE : listas, documentos: [], moeda: 'BRL', hoje: new Date().toISOString().slice(0, 10), ultimo_dia: new Date().toISOString().slice(0, 10) }),
      diaNaFazenda: async (/** @type {any} */ _p, /** @type {any} */ _e, /** @type {Date} */ i) => i.toISOString().slice(0, 10),
      existentes: async () => { const m = new Map(); for (const p of cadastro.filter((x) => x.nome_produto)) for (const k of mesmo(p)) m.set(k.chave, [...(m.get(k.chave) ?? []), { id: p.id, rotulo: `nº ${p.numero}` }]); return m; },
      gravados: async () => [], desfazerLinha: async (/** @type {any} */ _d, /** @type {any} */ linha) => rota.desfazer(linha), registros: async () => new Map(), ensaiar: async () => ({ status: 201, mensagem: null, campo: null }), gravarLinha: async (/** @type {any} */ _d, /** @type {any} */ { corpo, alvo }) => { if (!alvo) return rota.gravar(corpo); const p = cadastro.find((x) => x.id === alvo); const igual = Object.entries(corpo).every(([k, v]) => p[k] === v); Object.assign(p, corpo); return { lancado: true, igual, status: 200, registro: { id: alvo }, cota: null }; },
    },
  };
  const importador = criarImportador(porta);
  const gravar = criarGravacao(porta, importador);
  const desfazer = criarDesfazer(porta, importador);
  const EU = { podeFazer: () => true, clienteId: 'cli-1' };
  /** @type {string[]} */ const gravacoes = [];
  /** A data que a tela mostra nas semeadas: o prazo de sete dias conta do relógio de verdade. @type {Map<string, string>} */ const enviadas = new Map();
  const comAData = (/** @type {any} */ r) => { for (const i of [r.importacao, ...(r.importacoes ?? [])]) if (i && enviadas.has(i.id)) i.criado_em = enviadas.get(i.id); return r; };
  const numero = (/** @type {string|null} */ v) => (v === null ? undefined : Number(v));

  /** @type {Array<[string, RegExp, (id: string, corpo: any, q: URLSearchParams) => Promise<any>]>} */
  const rotas = [
    ['GET', /^\/plataforma\/importacoes\/destinos$/, async () => importador.destinos({}, EU, 'emp-1')],
    ['GET', /^\/plataforma\/importacoes\/modelos$/, async () => importador.modelos.listar({}, EU, 'emp-1')],
    ['POST', /^\/plataforma\/importacoes\/modelos$/, async (_id, { empresa_id: e, ...p }) => importador.modelos.salvar({}, EU, e, p)],
    ['DELETE', /^\/plataforma\/importacoes\/modelos\/([^/]+)$/, async (id) => importador.modelos.excluir({}, EU, 'emp-1', id)],
    ['GET', /^\/plataforma\/importacoes$/, async (_id, _c, q) => importador.historico({}, EU, String(q.get('empresa_id')), { limite: numero(q.get('limite')) })],
    ['POST', /^\/plataforma\/importacoes$/, async (_id, { empresa_id: e, ...p }) => comRecusa(porta, () => importador.ler({}, EU, e, p))],
    ['GET', /^\/plataforma\/importacoes\/([^/]+)$/, async (id, _c, q) => { const { i, d } = await importador.abrir({}, EU, String(q.get('empresa_id')), id); return { importacao: await importador.publica(i, d) }; }],
    ['GET', /^\/plataforma\/importacoes\/([^/]+)\/sugestao$/, async (id, _c, q) => importador.sugestao({}, EU, String(q.get('empresa_id')), id, { aba: numero(q.get('aba')), cabecalho: numero(q.get('cabecalho')) })],
    ['PUT', /^\/plataforma\/importacoes\/([^/]+)\/correspondencia$/, async (id, { empresa_id: e, ...p }) => importador.corresponder({}, EU, e, id, p)],
    ['POST', /^\/plataforma\/importacoes\/([^/]+)\/simular$/, async (id, c) => importador.simular({}, EU, c.empresa_id, id, { validar: () => [], escreverRota: null })],
    ['POST', /^\/plataforma\/importacoes\/([^/]+)\/gravar$/, async (id, c) => gravar({}, EU, c.empresa_id, id, { simulacao: c.simulacao, limite: porChamada, escreverRota: null })],
    ['POST', /^\/plataforma\/importacoes\/([^/]+)\/desfazer$/, async (id, c) => desfazer({}, EU, c.empresa_id, id, { depois: c.depois, limite: porChamada, escreverRota: null })],
    ['POST', /^\/plataforma\/importacoes\/([^/]+)\/cancelar$/, async (id, c) => importador.cancelar({}, EU, c.empresa_id, id)],
    ['GET', /^\/plataforma\/importacoes\/([^/]+)\/linhas$/, async (id, _c, q) => importador.linhas({}, EU, String(q.get('empresa_id')), id, { situacao: q.get('situacao') ?? undefined, depois: numero(q.get('depois')), limite: numero(q.get('limite')) })],
  ];
  /** @param {{ method: string, path: string, body?: any, query?: any }} req `path` sem `/api/native` @returns {Promise<{ status: number, body: any }|null>} */
  const responder = async ({ method, path, body, query }) => {
    for (const [metodo, caminho, fazer] of rotas) {
      const m = metodo === method ? caminho.exec(path) : null;
      if (!m) continue;
      if (method !== 'GET') gravacoes.push(`${method} ${path.split('/').pop()}`);
      try { return { status: 200, body: comAData(JSON.parse(JSON.stringify(await fazer(m[1], body, new URLSearchParams(query ?? {}))))) }; } catch (e) {
        if (!(e instanceof Recusa)) throw e;
        const [status, code] = HTTP[/** @type {keyof typeof HTTP} */ (e.especie)];
        return { status: Number(status), body: { code, message: e.message, details: { motivo: e.motivo }, request_id: 'req_teste' } };
      }
    }
    return null;
  };
  const chamar = async (/** @type {string} */ method, /** @type {string} */ caminho, /** @type {any} */ body, /** @type {any} */ query) => {
    const r = /** @type {any} */ (await responder({ method, path: `/plataforma/importacoes${caminho}`, body, query }));
    if (r.status !== 200) throw new Error(r.body.message);
    return r.body;
  };
  /**
   * Uma planilha já enviada, até a situação pedida. @param {string} nome @param {string} csv @param {'enviada'|'conferida'|'gravada'|'cancelada'} [ate] @param {string} [em] a data que a tela mostra @param {string} [destino] @returns {Promise<string>} o id
   */
  const semear = async (nome, csv, ate = 'enviada', em = undefined, destino = 'produtos') => {
    const e = { empresa_id: 'emp-1' };
    const { importacao: { id }, sugestao: s } = await chamar('POST', '', { ...e, operation_id: novoId('semente'), destino, nome, conteudo: btoa(String.fromCharCode(...new TextEncoder().encode(csv))) });
    if (em) enviadas.set(id, em);
    if (ate === 'cancelada') await chamar('POST', `/${id}/cancelar`, e);
    if (ate !== 'conferida' && ate !== 'gravada') return id;
    const { ok, problemas } = await chamar('PUT', `/${id}/correspondencia`, { ...e, aba: s.aba, cabecalho: s.cabecalho, colunas: s.colunas.filter((/** @type {any} */ c) => c.sugestao.campo).map((/** @type {any} */ c) => ({ coluna: c.coluna, campo: c.sugestao.campo })) });
    if (!ok) throw new Error(problemas[0].mensagem);
    const { importacao } = await chamar('POST', `/${id}/simular`, e);
    if (ate === 'gravada') while (!(await chamar('POST', `/${id}/gravar`, { ...e, simulacao: importacao.simulacao.digest })).terminou);
    return id;
  };
  /** Como se outra tela tivesse cadastrado agora. @param {string} sigla */
  const cadastrarUnidade = (sigla) => { unidades.push(sigla); listas.unidade_medida = nomes(unidades); };
  return { responder, semear, gravacoes, cadastro, importacoes, linhas, modelos, rota, campos: DESTINO.campos, cadastrarUnidade, semMudar: () => { delete DESTINO.mudar; }, semDesfazer: () => { delete DESTINO.desfazer; } };
};
