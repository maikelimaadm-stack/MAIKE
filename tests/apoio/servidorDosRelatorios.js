/**
 * O servidor dos relatórios para os testes da tela (D-PROD-738): as definições pelo serviço REAL, a conferência e a conta do
 * relatório REAIS; os guardados, as linhas da fazenda e os indicadores são inventados. O caminho contra o banco está em
 * `plataformaRelatorios.test.mjs`.
 */
import { CATALOGO_DO_MAIKE } from '../../compartilhado/makStudio/hospedeiro/maike.js';
import { TIPOS_DO_STUDIO, criarCicloDeDefinicoes } from '../../compartilhado/makStudio/definicoes.js';
import { RecusaDoStudio, criarArmazemEmMemoria, criarServicoDeDefinicoes } from '../../compartilhado/makStudio/servico/index.js';
import { ErroPlataforma } from '../../compartilhado/plataforma/index.js';
import { TIPO_DE_DEFINICAO_PAINEL } from '../../compartilhado/plataforma/paineis/index.js';
import { TIPO_DE_DEFINICAO_RELATORIO, agrupado, conferirRelatorio, documentoDoDetalhe, linhasDaLinha, montarGrafico, montarRelatorio, planoDoGrafico, paraQuemAbre, semColunasVazias, soDeUm } from '../../compartilhado/plataforma/relatorios/index.js';
import { FONTE_DO_MODULO, ID_DO_MODULO, linhasDoModulo } from './moduloComoFonte.js';
import EXISTE from './montadorDasAutomacoes.js';

const HTTP = { invalido: [400, 'REQUEST_VALIDATION_FAILED'], proibido: [403, 'ACAO_NAO_PERMITIDA'], nao_encontrado: [404, 'PLATAFORMA_NAO_ENCONTRADO'], conflito: [409, 'PLATAFORMA_CONFLITO'] };
const EU = /** @type {any} */ ({ clienteId: 'cli-1', usuario: { id: 'u1', rotulo: 'Dono' }, construtor: ['visualizar', 'configurar', 'publicar'], podeNaEmpresa: () => true, acoesDoModulo: () => [], gruposDoModulo: () => null });

/** Abastecimentos: [máquina, litros, custo, custo no período anterior]. */
const MAQUINAS = [['TRATOR TP-02', '1240', '7564', '6750'], ['CAMINHÃO 01', '980', '5978', '6405'], ['PÁ CARREGADEIRA', '760', '4636', '4270'], ['TRATOR TP-05', '540', '3294', '3660'], ['CAMINHONETE', '310', '1891', '1830']];
const abastecimentos = (/** @type {number} */ custo) => MAQUINAS.map((m, i) => ({ data: `2026-11-${String(i + 2).padStart(2, '0')}`, bem: m[0], tipo_bem: 'MAQUINA', combustivel: 'DIESEL S10', quantidade: m[1], unidade: 'L', custo: m[custo] }));
const titulos = () => [['CASA AGROPECUÁRIA', '12400.5'], ['POSTO SANTA RITA', '7850'], ['ENERGIA RURAL', '2310.4'], ['OFICINA CENTRAL', '1980']].map(([parceiro, saldo], i) => ({ vencimento: `2026-11-${17 + i}`, parceiro, descricao: `PARCELA ${i + 1}`, direcao: 'PAGAR', situacao: 'ABERTO', saldo, valor: saldo }));
/** [natureza, grupo, centro de custo, valor]. */
const NATUREZAS = [['Combustíveis', 'Custeio', 'Máquinas', 23363], ['Nutrição animal', 'Custeio', 'Pecuária', 61840], ['Adubos e corretivos', 'Custeio', 'Pastagem', 38720], ['Peças e oficina', 'Manutenção', 'Máquinas', 14215], ['Salários', 'Pessoal', 'Sede', 42300], ['Sanidade', 'Custeio', 'Pecuária', 9870]];
const porNatureza = (/** @type {number} */ vezes) => NATUREZAS.map(([natureza, grupo, centro_custo, valor], i) => ({ emissao: `2026-11-${String(i + 3).padStart(2, '0')}`, direcao: 'GASTO', natureza, grupo, subgrupo: natureza, centro_custo, centro_resultado: null, parceiro: 'FORNECEDOR', item: null, lancamento: `LF-${100 + i}`, descricao: null, moeda: 'BRL', valor: String(Math.round(Number(valor) * (vezes + (i % 3) * 0.06))), parte_id: `p${i}` }));
const LINHAS = /** @type {Record<string, { agora: () => any[], antes?: () => any[] }>} */ ({ 'financeiro.por_natureza': { agora: () => porNatureza(1), antes: () => porNatureza(0.93) }, 'patrimonio.abastecimentos': { agora: () => abastecimentos(2), antes: () => abastecimentos(3) }, 'financeiro.titulos': { agora: titulos }, [ID_DO_MODULO]: { agora: linhasDoModulo } });
/** O ano: cada máquina em seis meses, e um mês em que a caminhonete ficou parada. */
const MESES = ['06', '07', '08', '09', '10', '11'];
const doAno = () => MAQUINAS.flatMap((m, i) => MESES.flatMap((mes, n) => (i === 4 && mes === '08' ? [] : [{ ...abastecimentos(2)[i], data: `2026-${mes}-10`, custo: String(Number(m[2]) - (5 - n) * 137 + i * n * 11) }])));
const PERIODO = { de: '2026-11-01', ate: '2026-11-16' };
const O_ANO = { de: '2026-01-01', ate: '2026-11-16' };
const ANTERIOR = { de: '2026-10-01', ate: '2026-10-16' };
/** [id, valor, antes, variação, moeda, unidade, casas]. */
const VALORES = /** @type {Record<string, any[]>} */ ({
  'patrimonio.custo_combustivel': ['23363', '22915', '2', 'BRL', null, 2], 'patrimonio.litros_por_hora': ['9.4', '9.8', '-4.1', null, 'L/h', 2], 'patrimonio.km_por_litro': ['3.6', '3.5', '2.9', null, 'km/L', 2], 'patrimonio.disponibilidade': ['93.5', '91', '2.7', null, '%', 1],
  'financeiro.pago': ['148200', '156000', '-5', 'BRL', null, 2], 'financeiro.recebido': ['212500', '200000', '6.3', 'BRL', null, 2], 'rebanho.mortalidade': ['0.4', '0.5', '-20', null, '%', 1], 'rebanho.nascimentos': ['38', '31', '22.6', null, 'cab', 0],
  'rebanho.ua': ['1096.4', null, null, null, 'UA', 2], 'rebanho.peso_medio': ['384.2', null, null, null, 'kg', 1], 'pastos.ua_por_hectare': ['1.9', null, null, null, 'UA/ha', 2], 'pastos.ua_por_hectare_total': ['1.4', null, null, null, 'UA/ha', 2],
  'rebanho.mortes': ['5', '6', '-16.7', null, 'cab', 0], 'rebanho.media': ['1271', '1240', '2.5', null, 'cab', 1], 'rebanho.matrizes_media': ['412', '405', '1.7', null, 'cab', 1], 'rebanho.natalidade': ['9.2', '7.7', '19.5', null, null, 2],
  'estoque.vencidos': ['2', null, null, null, null, 0], 'cadastros.abaixo_do_minimo': ['4', null, null, null, null, 0], 'tarefas.vencidas': ['3', null, null, null, null, 0], 'atividades.area_trabalhada': ['186.5', '142', '31.3', null, 'ha', 2],
  'financeiro.a_pagar': ['48120.9', null, null, 'BRL', null, 2], 'financeiro.a_pagar_vencido': ['3040', null, null, 'BRL', null, 2], 'financeiro.a_pagar_no_periodo': ['24540.9', '31200', '-21.3', 'BRL', null, 2],
  'financeiro.a_receber': ['96300', null, null, 'BRL', null, 2], 'financeiro.a_receber_vencido': ['0', null, null, 'BRL', null, 2], 'financeiro.a_receber_no_periodo': ['58000', '61500', '-5.7', 'BRL', null, 2], 'patrimonio.horas_paradas': ['14.5', '22', '-34.1', null, 'h', 1],
  'rebanho.cabecas': ['1284', null, null, null, 'cab', 0], 'estoque.valor': ['386910', null, null, 'BRL', null, 2],
});

/** `linhas` e `doIndicador`: o que muda nos dados inventados, por lista e por indicador. @param {{ agora?: string, pode?: any, linhas?: Record<string, any[]>, doIndicador?: Record<string, any>, exportavel?: (id: string) => boolean, bens?: Record<string, string>, descricoes?: Record<string, string> }} [o] */
export const criarServidorDosRelatorios = ({ agora = '2026-11-16T13:00:00.000Z', pode = { ver: true, montar: true, publicar: true }, linhas: outras = {}, doIndicador = {}, exportavel = () => true, bens = {} } = {}) => {
  const armazem = criarArmazemEmMemoria();
  const existe = /** @type {any} */ ({ ...EXISTE, fontes: { ...EXISTE.fontes, ...FONTE_DO_MODULO } });
  let n = 0;
  const defs = criarServicoDeDefinicoes(/** @type {any} */ ({
    catalogo: CATALOGO_DO_MAIKE, ciclo: criarCicloDeDefinicoes([...TIPOS_DO_STUDIO, TIPO_DE_DEFINICAO_RELATORIO, TIPO_DE_DEFINICAO_PAINEL]), agora: () => agora, novoId: () => `rel_${(n += 1)}`,
    transacao: (/** @type {any} */ _q, /** @type {any} */ fazer) => armazem.transacao(EU, (/** @type {any} */ a, /** @type {any} */ acesso) => fazer({ ...a, contexto: async () => ({ existe: { ...existe, relatorios: Object.fromEntries([...valendo].filter(([, d]) => d.tipo === 'relatorio').map(([id, d]) => [id, { nome: d.nome }])) } }) }, acesso)),
  }));
  /** @type {Map<string, any>} */ const meus = new Map();
  /** @type {string[]} */ const gravacoes = [];
  /** @type {any[]} */ const pedidos = [];
  const porTempo = (/** @type {any} */ d) => (d.grupos ?? []).some((/** @type {any} */ g) => existe.fontes[d.fonte]?.campos.find((/** @type {any} */ c) => c.id === g.campo)?.tipo === 'data');
  const cartao = (/** @type {any} */ d) => { if (d.tipo === 'painel') return { nome: d.nome, descricao: d.descricao, documento: d }; const r = conferirRelatorio(d, { existe }); return { por_tempo: porTempo(d), grafico: Boolean(d.grafico), so_de: soDeUm(d, existe), nome: d.nome, descricao: d.descricao, fonte: d.fonte, periodo: d.periodo, comparar: d.comparar, painel: d.painel ? { grupo: d.grupos[0]?.campo ?? null, por_tempo: d.grupos.some((/** @type {any} */ g) => existe.fontes[d.fonte]?.campos.find((/** @type {any} */ c) => c.id === g.campo)?.tipo === 'data') } : null, abre: r.ok, motivo: r.ok ? null : r.problemas[0].mensagem, escondidas: 0 }; };
  const recusar = (/** @type {string} */ m) => { throw new RecusaDoStudio('relatorio_invalido', m, {}, 'invalido'); };
  const indicador = (/** @type {string} */ id, /** @type {string|null} */ comparar) => {
    const [valor = null, antes = null, variacao = null, moeda = null, unidade = null, casas = 0] = VALORES[id] ?? [];
    const comPeriodo = existe.indicadores[id]?.com_periodo !== false;
    return { id, nome: existe.indicadores[id]?.nome ?? id, situacao: valor === null ? 'SEM_VALOR' : 'OK', valor, casas, unidade, moeda, periodo: comPeriodo ? PERIODO : null, comparacao: comparar && comPeriodo ? { periodo: ANTERIOR, valor: antes, variacao_percentual: variacao } : null, avisos: [], ...doIndicador[id] };
  };
  /** O custo de combustível de uma máquina só, o mesmo que o gráfico dela mostra. @param {string} id @param {string|undefined} nome */
  const soDaMaquina = (id, nome) => {
    const m = id === 'patrimonio.custo_combustivel' ? MAQUINAS.find(([x]) => x === nome) : null;
    return m ? { valor: m[2], comparacao: { periodo: ANTERIOR, valor: m[3], variacao_percentual: String(Math.round((Number(m[2]) / Number(m[3]) - 1) * 1000) / 10) } } : {};
  };
  const metaNoAlto = (/** @type {any} */ meta, /** @type {any} */ valor) => (meta && valor ? { meta: { ...meta, percentual: String(Math.round((Number(valor) / Number(meta.valor)) * 1000) / 10), bateu: meta.quando === 'ate' ? Number(valor) <= Number(meta.valor) : Number(valor) >= Number(meta.valor) } } : {});
  /** O que vale para todos, por definição. @type {Map<string, any>} */ const valendo = new Map();
  const publicar = async (/** @type {string} */ id, /** @type {any} */ c) => { if (c.para === 'todos') valendo.set(id, structuredClone((await defs.abrir(EU, id)).definicao.rascunho)); return defs.publicar(EU, { ...c, id }); };
  const gerar = (/** @type {any} */ { id = null, salvo = null, documento = salvo ? meus.get(salvo)?.documento : valendo.get(id), ajustes = {}, dentro, pagina = 1, por_pagina = 100 }) => {
    pedidos.push({ id, documento, ajustes, ...(dentro ? { dentro } : {}), pagina, por_pagina });
    const inteiro = { ...documento, ...('periodo' in ajustes ? { periodo: ajustes.periodo } : {}), ...('comparar' in ajustes ? { comparar: ajustes.comparar } : {}) };
    const primeira = conferirRelatorio(inteiro, { existe });
    const { doc: aberto, escondidas } = primeira.ok || !primeira.guardavel ? { doc: inteiro, escondidas: 0 } : paraQuemAbre(inteiro, existe);
    const r = conferirRelatorio(aberto, { existe });
    if (!r.ok) recusar(r.problemas[0].mensagem);
    const doc = dentro ? documentoDoDetalhe(aberto, existe, dentro) : aberto;
    const de = LINHAS[doc.fonte];
    const noAno = doc.periodo?.tipo === 'ano_ate_hoje';
    const bem = bens[ajustes.recorte?.bem_id ?? doc.recorte?.bem_id];
    const todas = bem && doc.fonte === 'patrimonio.bens' ? [{ nome: bem }] : outras[doc.fonte] ?? (noAno && doc.fonte === 'patrimonio.abastecimentos' ? doAno() : de?.agora()) ?? [];
    const soDela = (/** @type {any[]} */ l) => (bem ? l.filter((x) => x.bem === undefined || x.bem === bem) : l);
    const lidas = soDela(todas);
    const linhas = dentro ? linhasDaLinha(aberto, dentro, lidas, existe) : lidas;
    const montado = montarRelatorio(doc, { linhas, anteriores: doc.comparar ? soDela(de?.antes?.() ?? []) : null }, { existe, hoje: agora.slice(0, 10) });
    const pronto = dentro ? semColunasVazias(montado) : montado;
    const plano = planoDoGrafico(doc, { linhas, anteriores: null }, { existe, hoje: agora.slice(0, 10) }, pronto);
    const desenho = doc.grafico ? { grafico: montarGrafico(doc, plano) } : {};
    return {
      ...desenho, ...(doc.destaques?.length ? { destaques: doc.destaques } : {}),
      ...(agrupado(doc) ? {} : { registro_tipo: existe.fontes[doc.fonte].registro ?? null }), id: null, versao: null, nome: doc.nome, descricao: doc.descricao, dados: existe.fontes[doc.fonte].nome, registros: linhas.length, escondidas, hoje: agora.slice(0, 10), moeda: 'BRL', periodo: doc.periodo ? (noAno ? O_ANO : PERIODO) : null, comparacao: doc.comparar ? ANTERIOR : null,
      indicadores: doc.indicadores.map((/** @type {string} */ id) => ({ ...indicador(id, doc.comparar), ...metaNoAlto(doc.metas?.[id], VALORES[id]?.[0]) })), ...pronto, linhas: pronto.linhas.slice((pagina - 1) * por_pagina, pagina * por_pagina), pagina, por_pagina, linhas_no_total: pronto.linhas.length, paginas: Math.max(1, Math.ceil(pronto.linhas.length / por_pagina)),
    };
  };
  const listar = async (/** @type {any} */ _id, /** @type {any} */ _c, /** @type {any} */ _q, tipo = 'relatorio') => {
    const montados = [];
    for (const d of await defs.listar(EU)) if (d.situacao !== 'arquivado' && d.tipo === tipo) montados.push({ id: d.id, situacao: d.situacao, versao: d.versao, versao_teste: d.versao_teste, versao_real: d.versao_real, alterado_em: agora, ...cartao((await defs.abrir(EU, d.id)).definicao.rascunho) });
    return { publicados: montados.filter((d) => d.situacao === 'publicado' && d.versao_real !== null).map((d) => ({ ...d, ...cartao(valendo.get(d.id)), ambiente: 'real', versao: d.versao_real })), meus: [...meus.values()].filter((m) => m.documento.tipo === tipo).map((m) => ({ id: m.id, alterado_em: agora, ...cartao(m.documento) })), montados };
  };
  const guardar = async (/** @type {string|null} */ id, /** @type {any} */ documento) => {
    if ([...meus.values()].some((m) => m.id !== id && m.documento.nome === documento.nome)) throw new RecusaDoStudio('nome_repetido', `você já tem um relatório chamado "${documento.nome}"`, {}, 'conflito');
    const qual = id ?? `meu_${(n += 1)}`;
    meus.set(qual, { id: qual, documento });
    return { id: qual, nome: documento.nome, documento };
  };
  /** Os que a pessoa criou: o total da coluna escolhida, como o relatório mostra. */
  const proprios = () => [...[...meus.values()].map((m) => ({ de: 'salvo', id: m.id, doc: m.documento })), ...[...valendo].map(([id, doc]) => ({ de: 'publicado', id, doc }))].filter((x) => x.doc.indicador?.coluna).map((x) => ({
    ...x, codigo: `proprio.${x.de === 'salvo' ? 's' : 'd'}_${x.id}`, modulo: existe.fontes[x.doc.fonte].modulo,
  }));
  const valorProprio = (/** @type {any} */ { codigo, doc }, /** @type {any} */ q) => {
    const { indicador: { coluna, meta }, ...resto } = doc;
    const r = gerar({ documento: { ...resto, totais: true, indicadores: [] } });
    const valor = r.total?.valores[coluna] ?? null;
    const c = r.colunas.find((/** @type {any} */ x) => x.id === coluna);
    return {
      id: codigo, nome: doc.nome, situacao: valor === null ? 'SEM_VALOR' : 'OK', valor, casas: c?.casas ?? 0, unidade: null, moeda: c?.grandeza === 'dinheiro' || c?.grandeza?.dinheiro ? 'BRL' : null, periodo: doc.periodo ? PERIODO : null, comparacao: null, avisos: [], proprio: true,
      meta: meta && !q.get('periodo') && valor !== null ? { ...meta, percentual: ((Number(valor) / Number(meta.valor)) * 100).toFixed(1), bateu: meta.quando === 'ate' ? Number(valor) <= Number(meta.valor) : Number(valor) >= Number(meta.valor) } : null,
    };
  };
  const definicaoDe = (/** @type {string} */ id) => ({ nome: existe.indicadores[id].nome, modulo: id.split('.')[0], descricao: `Conta de teste de ${existe.indicadores[id].nome}.`, exportavel: exportavel(id), periodo_padrao: existe.indicadores[id]?.com_periodo === false ? null : { tipo: 'ultimos_dias', dias: 90 }, recortes: id.startsWith('patrimonio.') ? [{ campo: 'bem_id', cadastro: 'bem_patrimonial' }] : [] });

  /** @type {Array<[string, RegExp, (id: string, corpo: any, q: URLSearchParams) => Promise<any>]>} */
  const rotas = [
    ['GET', /^\/plataforma\/relatorios$/, listar],
    ['GET', /^\/plataforma\/relatorios\/arquivados$/, async () => ({ arquivados: await Promise.all((await defs.listar(EU)).filter((/** @type {any} */ d) => d.situacao === 'arquivado' && d.tipo === 'relatorio').map(async (/** @type {any} */ d) => ({ id: d.id, nome: d.nome, painel: (await defs.abrir(EU, d.id)).definicao.rascunho.painel === true, versao: d.versao, versao_teste: d.versao_teste, alterado_em: agora }))) })],
    ['GET', /^\/plataforma\/paineis$/, async () => ({ ...(await listar(null, null, null, 'painel')), pode })],
    ['GET', /^\/plataforma\/paineis\/arquivados$/, async () => ({ arquivados: (await defs.listar(EU)).filter((/** @type {any} */ d) => d.situacao === 'arquivado' && d.tipo === 'painel').map((/** @type {any} */ d) => ({ id: d.id, nome: d.nome, versao: d.versao, versao_teste: d.versao_teste, alterado_em: agora })) })],
    ['GET', /^\/plataforma\/relatorios\/montador$/, async () => ({ existe: { fontes: existe.fontes, indicadores: existe.indicadores }, pode })],
    ['POST', /^\/plataforma\/relatorios\/gerar$/, async (_id, c) => gerar(c)],
    ['GET', /^\/plataforma\/(?:relatorios|paineis)\/meus\/([^/]+)$/, async (id) => meus.get(id)],
    ['POST', /^\/plataforma\/(?:relatorios|paineis)\/meus$/, (_id, c) => guardar(null, c.documento)],
    ['PUT', /^\/plataforma\/(?:relatorios|paineis)\/meus\/([^/]+)$/, (id, c) => guardar(id, c.documento)],
    ['DELETE', /^\/plataforma\/(?:relatorios|paineis)\/meus\/([^/]+)$/, async (id) => { meus.delete(id); return null; }],
    ['GET', /^\/plataforma\/indicadores$/, async () => ({ indicadores: [
      ...Object.keys(existe.indicadores).map((id) => ({ id, ...definicaoDe(id) })),
      ...proprios().map((x) => ({ id: x.codigo, nome: x.doc.nome, modulo: x.modulo, descricao: x.doc.descricao || `Do relatório "${x.doc.nome}".`, exportavel: true, periodo_padrao: x.doc.periodo, recortes: [], proprio: true, meta: x.doc.indicador.meta ?? null, relatorio: { de: x.de, id: x.id } })),
    ] })],
    ['GET', /^\/plataforma\/indicadores\/valores$/, async (_id, _c, q) => ({ indicadores: String(q.get('ids')).split(',').map((id) => { const meu = proprios().find((x) => x.codigo === id); return meu ? valorProprio(meu, q) : { ...indicador(id, q.get('comparar')), ...soDaMaquina(id, bens[String(q.get('bem_id'))]) }; }) })],
    ['GET', /^\/studio\/definicoes\/(rel_[^/]+)$/, (id) => defs.abrir(EU, id)],
    ['GET', /^\/studio\/definicoes\/(rel_[^/]+)\/comparar$/, (id, _c, q) => defs.comparar(EU, { id, de: Number(q.get('de')) })],
    ['POST', /^\/studio\/definicoes$/, (_id, c) => defs.criar(EU, c)],
    ['PUT', /^\/studio\/definicoes\/(rel_[^/]+)\/rascunho$/, (id, c) => defs.trocarRascunho(EU, { ...c, id })],
    ['POST', /^\/studio\/definicoes\/(rel_[^/]+)\/publicar$/, publicar],
    ['PUT', /^\/studio\/definicoes\/(rel_[^/]+)\/situacao$/, (id, c) => defs.mudarSituacao(EU, { ...c, id })],
  ];
  /** @param {{ method: string, path: string, body?: any, query?: any, url?: string }} req `path` sem `/api/native` @returns {Promise<{ status: number, body: any }|null>} */
  const responder = async ({ method, path, body, query }) => {
    if (method === 'POST' && path === '/studio/definicoes' && !['relatorio', 'painel'].includes(body?.documento?.tipo)) return null;
    for (const [metodo, caminho, fazer] of rotas) {
      const m = metodo === method ? caminho.exec(path) : null;
      if (!m) continue;
      if (method !== 'GET' && !path.endsWith('/gerar')) gravacoes.push(`${method} ${path}`);
      try { const r = await fazer(m[1], body, new URLSearchParams(query ?? {})); return r === null ? { status: 204, body: null } : { status: 200, body: JSON.parse(JSON.stringify(r)) }; } catch (e) {
        const recusa = e instanceof RecusaDoStudio ? e : e instanceof ErroPlataforma ? { especie: 'invalido', message: e.message, codigo: e.codigo, detalhes: {} } : null;
        if (!recusa) throw e;
        const [status, code] = HTTP[/** @type {keyof typeof HTTP} */ (recusa.especie)];
        return { status: Number(status), body: { code, message: recusa.message, details: { ...recusa.detalhes, motivo: recusa.codigo }, request_id: 'req_teste' } };
      }
    }
    return null;
  };
  /** @param {any} documento @param {'rascunho'|'todos'|'so_eu'} [onde] @returns {Promise<string>} a chave na tela */
  const semear = async (documento, onde = 'rascunho') => {
    if (onde === 'so_eu') return `g:${(await guardar(null, documento)).id}`;
    const { definicao: { id } } = /** @type {any} */ (await defs.criar(EU, { operation_id: `semente-${(n += 1)}`, documento }));
    for (const para of onde === 'todos' ? ['teste', 'todos'] : []) await publicar(id, { operation_id: `semente-${(n += 1)}`, versao: (await defs.abrir(EU, id)).definicao.versao, para });
    return `d:${id}`;
  };
  return { responder, semear, gravacoes, pedidos, meus, defs, EU, existe };
};
