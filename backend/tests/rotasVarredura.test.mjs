/**
 * D-PROD-704 — varredura de TODAS as rotas do servidor real, contra PostgreSQL de verdade. A lista vem do próprio
 * registro de rotas (`aoRegistrarRota`), então a rota nova já nasce conferida:
 *
 * 1. sem sessão, toda rota que não é pública responde 401 e não grava nada;
 * 2. o administrador de um cliente chama cada rota com parâmetro no endereço usando os ids de OUTRO cliente, um de cada
 *    tabela: nenhuma resposta traz dado do outro cliente, nenhuma falha com 5xx, e nenhuma linha dele muda.
 *
 * Rota sem sessão tem de entrar em `SEM_SESSAO`, com o motivo. A lista é fechada nos dois sentidos: rota que saiu dela
 * ou que passou a exigir sessão também reprova.
 */
import { test, describe, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { construirApp } from '../src/app.js';
import { Prisma } from '@prisma/client';
import { limparBanco, encerrar, criarCurvaGanhoDeTeste } from './helpers.mjs';
import { acoes, docCom, docSem, montarTenant, opId, prisma } from './gestaoP3Cenario.mjs';

/** Rota sem sessão de cliente → por quê. */
const SEM_SESSAO = Object.freeze({
  'GET /health': 'saúde do serviço, sem dado',
  'POST /auth/login': 'é por onde a sessão nasce',
  'POST /conta/organizacao/restaurar': 'o dono da organização excluída não tem sessão: confere login e senha, como o login',
  'GET /automacoes/rodar': 'agendador: exige a chave própria; sem ela responde 404',
  'POST /automacoes/rodar': 'agendador: exige a chave própria; sem ela responde 404',
  'GET /canais/whatsapp/aviso': 'aperto de mão da Meta: exige a senha própria; desligado responde 404',
  'POST /canais/whatsapp/aviso': 'aviso da Meta: exige a assinatura do corpo; desligado responde 404',
  'GET /admin-maike/primeiro-acesso': 'administração do produto: diz só se o primeiro acesso está aberto',
  'POST /admin-maike/primeiro-acesso': 'administração do produto: fechado depois do primeiro administrador',
  'POST /admin-maike/auth/login': 'administração do produto: é por onde a sessão nasce',
  'POST /admin-maike/clientes/:id/usuarios/:usuarioId/reemitir-senha': 'sem o segredo próprio configurado responde 503 antes da sessão (é o caso do teste)',
});

/** @type {import('fastify').FastifyInstance} */
let app;
/** @type {Array<{ metodo: string, url: string, corpo: any, consulta: any }>} */
const rotas = [];
/** @type {ReturnType<typeof acoes>} */
let A;
before(async () => {
  process.env.MAK_STUDIO_LIGADO_PARA = '*'; // D-PROD-740: desligado, o Studio recusaria antes de olhar o id
  app = await construirApp({
    logger: false,
    aoRegistrarRota: (rota) => {
      for (const metodo of [rota.method].flat()) if (!['HEAD', 'OPTIONS'].includes(metodo)) rotas.push({ metodo, url: rota.url, corpo: rota.schema?.body ?? null, consulta: rota.schema?.querystring ?? null });
    },
  });
  await app.ready();
  await limparBanco();
  A = acoes(app);
});
after(async () => {
  delete process.env.MAK_STUDIO_LIGADO_PARA;
  await app.close();
  await encerrar();
});

/** Chamadas simultâneas: cabe no pool do Prisma e deixa a varredura curta. */
const AO_MESMO_TEMPO = 12;

const nomeDa = (r) => `${r.metodo} ${r.url}`;
/** Parâmetro que não é id: valor fixo, para o pedido chegar a quem confere o dono. */
const NAO_SAO_ID = Object.freeze({ ambiente: 'real', visao: 'v1' });
/** O tipo do registro no endereço (`/vinculos/:entidade/:id`) é o da tabela de onde veio o id. */
const comId = (url, id, modelo = id) => url.replace(/:entidade\b/, () => encodeURIComponent(modelo)).replace(/:([A-Za-z_]+)(\([^)]*\))?/g, (_t, nome) => NAO_SAO_ID[nome] ?? encodeURIComponent(id));
const DA_SESSAO = (r) => !r.url.startsWith('/admin-maike') && !r.url.startsWith('/catalogo-global/admin');

/**
 * Um valor que o schema aceita, para o pedido passar da porta e chegar a quem confere o dono. É aproximado de propósito:
 * o que não couber vira 400, que também é recusa.
 * @param {any} schema @returns {any}
 */
const exemplo = (schema) => {
  if (!schema || typeof schema !== 'object') return 'VARREDURA';
  if (schema.const !== undefined) return schema.const;
  if (schema.examples) return schema.examples[0];
  if (schema.enum) return schema.enum.find((v) => v !== null);
  const opcoes = schema.anyOf ?? schema.oneOf;
  if (opcoes) return exemplo(opcoes.find((o) => o.type !== 'null') ?? opcoes[0]);
  const tipo = [schema.type].flat().find((t) => t !== 'null');
  if (tipo === 'boolean') return true;
  if (tipo === 'integer' || tipo === 'number') return schema.minimum ?? 1;
  if (tipo === 'array') return [exemplo(schema.items)];
  if (tipo === 'object' || schema.properties) {
    const props = schema.properties ?? {};
    const obrigatorias = schema.required ?? [];
    const nomes = obrigatorias.length ? obrigatorias : Object.keys(props).filter((n) => !['id', 'operation_id', 'versao_esperada'].includes(n)).slice(0, 1);
    return Object.fromEntries(nomes.map((n) => [n, exemplo(props[n])]));
  }
  if (schema.format === 'date' || /4\}-/.test(schema.pattern ?? '')) return '2027-06-10';
  const candidatos = ['VARREDURA', '1', '1.5', 'varredura-0001', '#112233', '12:00', '00000000-0000-4000-8000-000000000000'];
  return candidatos.find((c) => !schema.pattern || new RegExp(schema.pattern, 'u').test(c)) ?? 'VARREDURA';
};

/** As tabelas que têm `cliente_id`, com o nome real no banco. */
const TABELAS = Prisma.dmmf.datamodel.models
  .filter((m) => m.fields.some((f) => f.name === 'cliente_id'))
  .map((m) => ({ modelo: m.name, tabela: m.dbName ?? m.name, id: m.fields.some((f) => f.name === 'id' && f.type === 'String') }));

/** Impressão de cada tabela do cliente: muda se qualquer coluna de qualquer linha mudar. @param {string} clienteId */
const impressao = async (clienteId) => {
  const partes = {};
  for (const { tabela } of TABELAS) {
    const [linha] = await prisma().$queryRawUnsafe(`SELECT count(*)::int AS n, coalesce(md5(string_agg(t::text, '|' ORDER BY t::text)), '') AS h FROM "${tabela}" t WHERE t.cliente_id = $1`, clienteId);
    if (linha.n) partes[tabela] = `${linha.n}:${linha.h}`;
  }
  return partes;
};

/** Um cliente com registro no maior número de tabelas, lançado pelas rotas de sempre. */
const montarClienteCheio = async () => {
  const s = await montarTenant(app);
  const e = s.e1;
  const criar = (url, corpo) => A.ok(A.req('POST', url, s.token, { empresa_id: e.id, ...corpo }), 201);
  const setor = await criar('/setores', { nome: 'SETOR ALHEIO', tipo: 'Próprio' });
  const pasto = await criar('/areas-pastagem', { nome: 'PASTO ALHEIO', setor_id: setor.id, tamanho_hectares: 25 });
  await criar('/marcas', { nome: 'MARCA ALHEIA' });
  await criar('/bebedouros', { nome: 'BEBEDOURO ALHEIO', tipo: 'Concreto' });
  const cocho = await criar('/pontos-suplementacao', { nome_ponto: 'COCHO ALHEIO', categoria_ponto: 'COCHO', area_vinculada_ids: [pasto.id] });
  await criar('/pontos-referencia', { nome: 'PONTO ALHEIO', tipo: 'Porteira' });
  await criar('/linhas-geograficas', { nome: 'LINHA ALHEIA', tipo: 'Cerca' });
  await criar('/configuracao-icones', { categoria: 'ICONE ALHEIO', tipo_entidade: 'Ponto' });
  await criar('/lancamentos-tarefa', { titulo: 'TAREFA ALHEIA', area_id: pasto.id });
  for (const rota of ['/aplicacoes-medicamento', '/eventos-sanitarios', '/manejos-tecnico-rebanho']) {
    await criar(rota, rota.startsWith('/aplicacoes') ? { data_aplicacao: '2027-06-10' } : { data_evento: '2027-06-10' });
  }
  await criar('/suplementacao-lotes', { ponto_suplementacao_id: cocho.id, quantidade: 1 });
  const curva = await criarCurvaGanhoDeTeste(prisma(), { clienteId: s.c, empresaId: e.id, nome: 'CURVA ALHEIA' });
  await criar('/categorias-manejo', { nome: 'CATEGORIA ALHEIA', sexo: 'Macho', idade_minima_meses: 13, idade_maxima_meses: 24, curva_ganho_id: curva.id });
  await A.criarConfirmar(s.token, docCom(e, s.local, [{ produto: e.sal, quantidade: '100', valor_unitario: '10' }], { documento_referencia: 'NF-ALHEIA' }));
  const conta = await A.criarConfirmar(s.token, docSem(e, { documento_referencia: 'CONTA-ALHEIA' }));
  await A.ok(A.liquidarReq(s.token, conta.titulos[0].id, e.id, { valor: '100.00' }), 201);
  const motivos = (await A.ok(A.req('GET', '/estoque/motivos-saida', s.token))).items;
  await criar('/estoque/saidas', { operation_id: opId(), motivo_id: motivos[0].id, data_saida: '2027-06-10', itens: [{ produto_id: e.sal.id, local_estoque_id: s.local.id, unidade: 'KG', quantidade: '3' }] });
  await criar('/estoque/ajustes', { operation_id: opId(), itens: [{ produto_id: e.sal.id, local_estoque_id: s.local.id, unidade: 'KG', quantidade_contada: '90' }] });
  const { definicao } = await criar('/studio/definicoes', { operation_id: opId(), tipo: 'modulo', nome: 'MODULO ALHEIO', alteracoes: [{ op: 'adicionar_campo', campo: { tipo: 'texto_curto', rotulo: 'CAMPO ALHEIO' } }] });
  for (const [versao, para] of [[1, 'teste'], [2, 'todos']]) await A.ok(A.req('POST', `/studio/definicoes/${definicao.id}/publicar`, s.token, { operation_id: opId(), versao, para }));
  const [registro_id, noModulo] = [randomUUID(), { modulo_id: definicao.id, ambiente: 'real' }];
  await criar('/studio/registros', { operation_id: opId(), acao: 'criar', ...noModulo, versao_definicao: 1, registro_id, valores: { c_campo_alheio: 'VALOR ALHEIO' } });
  await criar(`/studio/registros/${registro_id}/comentarios`, { operation_id: opId(), ...noModulo, texto: 'COMENTARIO ALHEIO' });
  await criar('/studio/visoes', { operation_id: opId(), ...noModulo, nome: 'VISAO ALHEIA', de_todos: true, dados: {} });
  return s;
};

describe('D-PROD-704 — toda rota exige sessão', () => {
  test('sem sessão → 401 em toda rota que não está na lista das públicas', async () => {
    assert.ok(rotas.length > 400, `só ${rotas.length} rotas registradas`);
    const abertas = [];
    for (const r of rotas) {
      const x = await app.inject({ method: r.metodo, url: comId(r.url, 'qualquer'), ...(r.metodo === 'GET' ? {} : { payload: {} }) });
      if (x.statusCode !== 401) abertas.push([nomeDa(r), x.statusCode]);
    }
    assert.deepEqual(abertas.map(([n]) => n).sort(), Object.keys(SEM_SESSAO).sort(), `rotas que não responderam 401 sem sessão: ${JSON.stringify(abertas)}`);
  });
});

describe('D-PROD-704 — o id de outro cliente não abre nada', () => {
  test('cada rota com parâmetro × um id de cada tabela do outro cliente: sem dado dele, sem 5xx, nada dele muda', async () => {
    const eu = await montarTenant(app);
    const outro = await montarClienteCheio();

    /** Todos os ids do outro cliente, e um de cada tabela para usar no endereço. */
    const alheios = new Set([outro.c]);
    const amostra = [];
    for (const t of TABELAS.filter((x) => x.id)) {
      const linhas = await prisma().$queryRawUnsafe(`SELECT id::text AS id FROM "${t.tabela}" WHERE cliente_id = $1`, outro.c);
      linhas.forEach((l) => alheios.add(l.id));
      if (linhas.length) amostra.push({ tabela: t.tabela, modelo: t.modelo, id: linhas[0].id });
    }
    assert.ok(amostra.length >= 40, `o outro cliente só tem ${amostra.length} tabelas preenchidas`);
    const antes = await impressao(outro.c);

    const comParametro = rotas.filter((r) => r.url.includes(':') && DA_SESSAO(r));
    assert.ok(comParametro.length > 150, `só ${comParametro.length} rotas com parâmetro`);
    const vazamentos = [];
    const quebras = [];
    const alcancadas = new Set();
    /** Uma chamada como o meu administrador, com o id alheio. */
    const chamar = async (r, tabela, id, t) => {
      const x = await app.inject({ method: r.metodo, ...t, headers: { authorization: `Bearer ${eu.token}` } });
      const linha = () => `${nomeDa(r)} com id de ${tabela}: ${x.statusCode} ${x.body.slice(0, 160)}`;
      // 503 é a função desligada neste servidor (assistente sem chave), decidida antes de olhar o id.
      if (x.statusCode >= 500 && x.statusCode !== 503) quebras.push(linha());
      if (x.statusCode !== 400) alcancadas.add(nomeDa(r));
      // O id pedido pode voltar na resposta (a recusa o repete); qualquer OUTRO id do cliente é vazamento.
      const achado = (x.body.match(/[A-Za-z0-9_-]{20,}/g) ?? []).find((pedaco) => pedaco !== id && alheios.has(pedaco));
      if (achado || /ALHEI[AO]/.test(x.body)) vazamentos.push(linha());
    };
    for (const r of comParametro) {
      const chamadas = amostra.flatMap(({ tabela, modelo, id }) => {
        const url = comId(r.url, id, modelo);
        return (r.metodo === 'GET' || r.metodo === 'DELETE'
          ? [{ url }, { url: `${url}?empresa_id=${eu.e1.id}` }, ...(r.consulta?.required?.includes('modulo_id') ? [{ url: `${url}?${new URLSearchParams({ ...exemplo(r.consulta), empresa_id: eu.e1.id, modulo_id: id })}` }] : []), ...(r.metodo === 'DELETE' && r.corpo?.required ? [{ url, payload: { ...exemplo(r.corpo), empresa_id: eu.e1.id } }] : [])]
          : [{ url, payload: { empresa_id: eu.e1.id, versao: 1, operation_id: `op-${randomUUID()}`, motivo: 'varredura' } }, { url, payload: { ...exemplo(r.corpo), ...(r.corpo?.properties?.empresa_id ? { empresa_id: eu.e1.id } : {}) } }]
        ).map((t) => () => chamar(r, tabela, id, t));
      });
      for (let i = 0; i < chamadas.length; i += AO_MESMO_TEMPO) await Promise.all(chamadas.slice(i, i + AO_MESMO_TEMPO).map((f) => f()));
    }
    assert.deepEqual(vazamentos, [], 'resposta com dado do outro cliente');
    assert.deepEqual(quebras, [], 'o id alheio é recusa, nunca falha do servidor');
    assert.deepEqual(await impressao(outro.c), antes, 'nenhuma linha do outro cliente mudou');
    // A rota cujo corpo o sorteio não acerta só prova a recusa de forma. Hoje são 22 de 189; a conta não pode crescer.
    const soForma = comParametro.map(nomeDa).filter((n) => !alcancadas.has(n));
    assert.ok(soForma.length <= 22, `${soForma.length} rotas só responderam 400 (confira o \`exemplo\` do corpo): ${soForma.join(', ')}`);
  });
});
