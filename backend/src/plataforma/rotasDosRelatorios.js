/**
 * Rotas dos relatórios (D-PROD-732). Só com o módulo ligado para a pessoa, e sempre com a permissão de quem abre.
 *
 *  GET    /plataforma/relatorios               os publicados que ela pode abrir, os que ela guardou e, para quem monta, os rascunhos
 *  GET    /plataforma/relatorios/montador      o que ela pode citar e fazer, para a tela conferir na hora
 *  GET    /plataforma/relatorios/vocabulario   o que dá para usar num relatório
 *  POST   /plataforma/relatorios/gerar         as linhas, por página, com subtotais, total e indicadores
 *  POST   /plataforma/relatorios/simular       o que ele mostraria, em poucas linhas, para a conversa
 *  POST   /plataforma/relatorios/exportar      o arquivo CSV ou XLSX, com todas as linhas
 *  POST   /plataforma/relatorios/meus          guarda um só para ela
 *  GET|PUT|DELETE /plataforma/relatorios/meus/:id
 *
 * O relatório vem de um de três lugares: `id` (publicado), `salvo` (guardado por ela) ou `documento` (o que está montando).
 * Dividir com outras pessoas é publicar como definição, com as rotas das definições.
 */
import { ErroPlataforma, TIPOS_COMPARACAO, TIPOS_PERIODO } from '../../../compartilhado/plataforma/index.js';
import { ALTERACOES_DO_RELATORIO, conferirRelatorio, relatorioVazio, resumirRelatorio, soDeUm, vocabularioDoRelatorio } from '../../../compartilhado/plataforma/relatorios/index.js';
import { FORMATOS, exportarRelatorio } from './relatorios/exportar.js';
import { gerarRelatorio, prepararRelatorio } from './relatorios/gerar.js';
import { simularRelatorio } from './relatorios/simular.js';

const ID = { type: 'string', minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9_-]+$' };
const DIA = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$' };
const objeto = (/** @type {Record<string, any>} */ properties, /** @type {string[]} */ required = Object.keys(properties)) => ({ type: 'object', additionalProperties: false, properties, required });
const FAZENDA = objeto({ empresa_id: ID });
const LINHAS_POR_PAGINA = 100;
const LINHAS_MAXIMAS = 500;
/** Documento maior que isto não é um relatório. */
const CORPO = 64 * 1024;
const DOCUMENTO = { type: 'object', additionalProperties: true, examples: [relatorioVazio('Exemplo')] };
const QUAL = {
  empresa_id: ID, id: ID, ambiente: { type: 'string', enum: ['real', 'teste'] }, salvo: ID, documento: DOCUMENTO,
  ajustes: objeto({
    periodo: { ...objeto({ tipo: { type: 'string', enum: [...TIPOS_PERIODO] }, dias: { type: 'integer', minimum: 1, maximum: 3660 }, de: DIA, ate: DIA, campo: ID }, ['tipo']), type: ['object', 'null'] },
    comparar: { type: ['string', 'null'], enum: [...TIPOS_COMPARACAO, null] },
    recorte: { type: 'object', maxProperties: 5, additionalProperties: ID },
  }, []),
  // De uma linha do relatório agrupado, os registros que a formam: o valor de cada grupo dela.
  dentro: { type: 'object', maxProperties: 5, additionalProperties: { type: ['string', 'number', 'boolean', 'null'], maxLength: 500 } },
};
/** O que o painel precisa saber antes de pedir as linhas: por que campo ele separa, e se é uma linha do tempo, que tem o período dela. @param {any} doc @param {any} existe */
const porTempo = (doc, existe) => (Array.isArray(doc.grupos) ? doc.grupos : []).some((/** @type {any} */ g) => existe.fontes[doc.fonte]?.campos.find((/** @type {any} */ c) => c.id === g?.campo)?.tipo === 'data');
/** @param {any} doc @param {any} existe */
const noPainel = (doc, existe) => (doc.painel !== true ? null : { grupo: (Array.isArray(doc.grupos) ? doc.grupos : [])[0]?.campo ?? null, por_tempo: porTempo(doc, existe) });
/** Texto que o banco não guarda em JSON (caractere nulo, meio emoji). */
const IMPOSSIVEL = /\\u(0000|d[89a-f][0-9a-f]{2})/i;

/** @param {import('fastify').FastifyInstance} app @param {any} porta */
export const registrarRotasDosRelatorios = async (app, porta) => {
  const comSessao = { onRequest: [app.autenticar] };
  const naoAchei = () => porta.recusa('RELATORIO_NAO_ENCONTRADO', 'relatório não encontrado', null, { especie: 'nao_encontrado' });
  /** @param {any} request @param {string} [empresaPedida] */
  const entrar = async (request, empresaPedida) => {
    const pessoa = await porta.pessoaComModulos(request.contexto, empresaPedida ?? null);
    if (!porta.ligado(pessoa.usuarioId)) throw porta.recusa('MODULO_DESLIGADO', 'os relatórios ainda não estão ligados para você', null, { especie: 'proibido' });
    return { pessoa, empresaId: empresaPedida ? await porta.empresa(pessoa, empresaPedida) : '' };
  };
  const comRecusa = async (/** @type {() => Promise<any>} */ fn) => {
    try { return await fn(); } catch (e) {
      if (e instanceof ErroPlataforma) throw porta.recusa(e.codigo, e.message, e.caminho || null);
      throw e;
    }
  };
  /** @param {any} pessoa @param {string} empresaId @param {any} p @returns {Promise<{ id: string|null, versao: number|null, documento: any }>} */
  const achar = async (pessoa, empresaId, { id, ambiente = 'real', salvo, documento }) => {
    if ([id, salvo, documento].filter((x) => x !== undefined).length !== 1) throw porta.recusa('RELATORIO_QUAL', 'diga um só: id, salvo ou documento');
    if (documento) return { id: null, versao: null, documento };
    if (salvo) { const r = await porta.relatorios.salvos.abrir(pessoa, salvo); if (!r) throw naoAchei(); return { id: r.id, versao: null, documento: r.documento }; }
    const [r] = await porta.relatorios.publicados(pessoa, empresaId, ambiente, id);
    if (!r) throw naoAchei();
    return r;
  };
  /** O que a lista mostra de cada um. @param {any} pessoa @param {any} documento */
  const cartao = (pessoa, documento) => {
    const { existe, doc, ok, problemas, escondidas } = prepararRelatorio(porta, pessoa, documento);
    return { nome: String(doc.nome ?? ''), descricao: doc.descricao ?? '', fonte: doc.fonte ?? null, periodo: doc.periodo ?? null, comparar: doc.comparar ?? null, painel: noPainel(doc, existe), por_tempo: porTempo(doc, existe), grafico: Boolean(doc.grafico), so_de: soDeUm(doc, existe), abre: ok, motivo: ok ? null : problemas[0].mensagem, escondidas };
  };

  app.get('/plataforma/relatorios', { ...comSessao, schema: { querystring: FAZENDA } }, async (request) => {
    const { pessoa, empresaId } = await entrar(request, /** @type {any} */ (request.query).empresa_id);
    const doAmbiente = async (/** @type {'real'|'teste'} */ ambiente) => (await porta.relatorios.publicados(pessoa, empresaId, ambiente)).map((/** @type {any} */ r) => ({ id: r.id, versao: r.versao, ambiente, ...cartao(pessoa, r.documento) }));
    const [reais, testes] = [await doAmbiente('real'), await doAmbiente('teste')];
    // A versão em teste só interessa enquanto não é a que já vale para todos. Quem não vê os dados não vê o relatório.
    const novas = testes.filter((/** @type {any} */ t) => !reais.some((/** @type {any} */ r) => r.id === t.id && r.versao === t.versao));
    return {
      publicados: [...reais, ...novas].filter((r) => r.abre),
      meus: (await porta.relatorios.salvos.listar(pessoa)).map((/** @type {any} */ r) => ({ id: r.id, alterado_em: r.updatedAt.toISOString(), ...cartao(pessoa, r.documento) })),
      montados: (await porta.relatorios.montados(pessoa, empresaId)).map((/** @type {any} */ d) => ({ id: d.id, situacao: d.situacao, versao: d.versao, versao_teste: d.versao_teste, versao_real: d.versao_real, alterado_em: d.updatedAt.toISOString(), ...cartao(pessoa, d.rascunho) })),
    };
  });
  /** Os que saíram da lista, para poder voltar. */
  app.get('/plataforma/relatorios/arquivados', { ...comSessao, schema: { querystring: FAZENDA } }, async (request) => {
    const { pessoa, empresaId } = await entrar(request, /** @type {any} */ (request.query).empresa_id);
    const linhas = await porta.relatorios.montados(pessoa, empresaId, { arquivados: true });
    return { arquivados: linhas.map((/** @type {any} */ d) => ({ id: d.id, nome: String(d.rascunho?.nome ?? ''), painel: d.rascunho?.painel === true, versao: d.versao, versao_teste: d.versao_teste, alterado_em: d.updatedAt.toISOString() })) };
  });
  app.get('/plataforma/relatorios/montador', { ...comSessao, schema: { querystring: objeto({}) } }, async (request) => {
    const { pessoa } = await entrar(request);
    const { fontes, indicadores } = porta.existePara(pessoa);
    return { existe: { fontes, indicadores }, pode: porta.relatorios.poderes(pessoa) };
  });
  app.get('/plataforma/relatorios/vocabulario', { ...comSessao, schema: { querystring: objeto({}) } }, async (request) => {
    const { pessoa } = await entrar(request);
    return { ...vocabularioDoRelatorio({ existe: porta.existePara(pessoa) }), alteracoes: ALTERACOES_DO_RELATORIO };
  });

  app.post('/plataforma/relatorios/gerar', {
    ...comSessao, bodyLimit: CORPO, schema: { body: objeto({ ...QUAL, pagina: { type: 'integer', minimum: 1, maximum: 100_000 }, por_pagina: { type: 'integer', minimum: 1, maximum: LINHAS_MAXIMAS } }, ['empresa_id']) },
  }, async (request) => {
    const { empresa_id: empresa, ajustes, dentro, pagina = 1, por_pagina = LINHAS_POR_PAGINA, ...qual } = /** @type {any} */ (request.body);
    const { pessoa, empresaId } = await entrar(request, empresa);
    const { id, versao, documento } = await achar(pessoa, empresaId, qual);
    const { linhas, ...r } = await comRecusa(() => gerarRelatorio({ porta, pessoa, empresaId, documento, ajustes, dentro }));
    // `marca`: cada página refaz as contas; com ela, quem lê sabe se algo mudou de uma para a outra (D-PROD-851).
    return { id, versao, ...r, marca: porta.resumo(JSON.stringify([linhas, r.total])), linhas: linhas.slice((pagina - 1) * por_pagina, pagina * por_pagina), pagina, por_pagina, linhas_no_total: linhas.length, so_linhas: linhas.filter((/** @type {any} */ l) => l.tipo === 'linha').length, paginas: Math.max(1, Math.ceil(linhas.length / por_pagina)) };
  });

  app.post('/plataforma/relatorios/simular', { ...comSessao, bodyLimit: CORPO, schema: { body: objeto({ empresa_id: ID, documento: DOCUMENTO }) } }, async (request) => {
    const { empresa_id: empresa, documento } = /** @type {any} */ (request.body);
    const { pessoa, empresaId } = await entrar(request, empresa);
    return comRecusa(() => simularRelatorio({ porta, pessoa, empresaId, documento }));
  });

  app.post('/plataforma/relatorios/exportar', {
    ...comSessao, bodyLimit: CORPO, schema: { body: objeto({ ...QUAL, formato: { type: 'string', enum: [...FORMATOS] } }, ['empresa_id', 'formato']) },
  }, async (request, reply) => {
    const { empresa_id: empresa, ajustes, dentro, formato, ...qual } = /** @type {any} */ (request.body);
    const { pessoa, empresaId } = await entrar(request, empresa);
    const { id, documento } = await achar(pessoa, empresaId, qual);
    const r = await comRecusa(() => gerarRelatorio({ porta, pessoa, empresaId, documento, ajustes, dentro, para_exportar: true }));
    const { arquivo, tipo, conteudo } = exportarRelatorio({ porta, r, existe: porta.existePara(pessoa), formato });
    await porta.relatorios.anotarExportacao(request.contexto, { id, nome: r.nome, formato, fonte: documento.fonte, linhas: r.linhas.length });
    return reply.header('content-type', tipo).header('content-disposition', `attachment; filename="${arquivo}"`).header('cache-control', 'no-store').send(conteudo);
  });

  // ── Os guardados só para a pessoa ──
  /** @param {any} pessoa @param {any} documento */
  const conferirParaGuardar = (pessoa, documento) => {
    const existe = porta.existePara(pessoa);
    const { guardavel, problemas } = conferirRelatorio(documento, { existe });
    const grave = problemas.find((p) => p.impede === 'rascunho') ?? problemas.find((p) => p.caminho === 'nome');
    if (!guardavel || grave) throw porta.recusa('RELATORIO_INVALIDO', grave?.mensagem ?? 'relatório inválido', grave?.caminho || null);
    if (IMPOSSIVEL.test(JSON.stringify(documento))) throw porta.recusa('TEXTO_INVALIDO', 'há um caractere que não dá para guardar; apague e escreva de novo');
    return { nome: documento.nome.trim(), documento: { ...documento, nome: documento.nome.trim() }, sobre: { problemas, resumo: resumirRelatorio(documento, existe) } };
  };
  const guardado = (/** @type {any} */ r, /** @type {{ problemas: any[], resumo: any[] }} */ { problemas, resumo }) => ({ id: r.id, nome: r.nome, documento: r.documento, alterado_em: r.updatedAt.toISOString(), pronto: !problemas.length, problemas, resumo });

  app.post('/plataforma/relatorios/meus', { ...comSessao, bodyLimit: CORPO, schema: { body: objeto({ documento: DOCUMENTO }) } }, async (request, reply) => {
    const { pessoa } = await entrar(request);
    const { sobre, ...p } = conferirParaGuardar(pessoa, /** @type {any} */ (request.body).documento);
    return reply.status(201).send(guardado(await porta.relatorios.salvos.guardar(request.contexto, p), sobre));
  });
  app.get('/plataforma/relatorios/meus/:id', { ...comSessao, schema: { params: objeto({ id: ID }) } }, async (request) => {
    const { pessoa } = await entrar(request);
    const r = await porta.relatorios.salvos.abrir(pessoa, /** @type {any} */ (request.params).id);
    if (!r) throw naoAchei();
    const existe = porta.existePara(pessoa);
    const { guardavel, problemas } = conferirRelatorio(r.documento, { existe });
    return guardado(r, { problemas, resumo: guardavel ? resumirRelatorio(r.documento, existe) : [] });
  });
  app.put('/plataforma/relatorios/meus/:id', { ...comSessao, bodyLimit: CORPO, schema: { params: objeto({ id: ID }), body: objeto({ documento: DOCUMENTO }) } }, async (request) => {
    const { pessoa } = await entrar(request);
    const { sobre, ...p } = conferirParaGuardar(pessoa, /** @type {any} */ (request.body).documento);
    const r = await porta.relatorios.salvos.guardar(request.contexto, { ...p, id: /** @type {any} */ (request.params).id });
    if (!r) throw naoAchei();
    return guardado(r, sobre);
  });
  app.delete('/plataforma/relatorios/meus/:id', { ...comSessao, schema: { params: objeto({ id: ID }) } }, async (request, reply) => {
    await entrar(request);
    if (!await porta.relatorios.salvos.excluir(request.contexto, /** @type {any} */ (request.params).id)) throw naoAchei();
    return reply.status(204).send();
  });
};
