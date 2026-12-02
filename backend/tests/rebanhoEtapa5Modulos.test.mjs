/**
 * Rebanho por pasto × categoria, etapa 5 (D-PROD-412) — os outros módulos leem e gravam no rebanho novo.
 *
 *  - E5-01..04: sanidade, manejo técnico e suplementação gravam `posicao_id` e `origens[]` (o retrato do saldo por
 *    entrada de animais na data do documento), calculados no servidor.
 *  - E5-05: documento antigo (grupo que já não existe, `lote_id` de entrada) continua gravável e legível.
 *  - E5-06..07: `GET /rebanho/periodo` — cabeças × dias de cada grupo (o fechamento do consumo do cocho).
 *  - E5-08..11: tarefa só no grupo do pasto (`posicao_id`); `lote_id`/`lote_nome` não são gravados.
 *  - E5-12: GARANTIA — nenhum desses registros muda o rebanho (partidas e total de cabeças iguais).
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, ativarEmpresaDeTeste } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';

/** @type {import('fastify').FastifyInstance} */
let app;
const prisma = () => getPrismaClient();
const NODE_ENV_ORIGINAL = process.env.NODE_ENV;
before(async () => {
  process.env.NODE_ENV = 'test';
  app = await criarApp();
  await app.ready();
});
after(async () => {
  process.env.NODE_ENV = NODE_ENV_ORIGINAL;
  await limparBanco();
  await app.close();
  await encerrar();
});
beforeEach(async () => {
  await limparBanco();
});

const req = (metodo, url, token, payload) =>
  app.inject({ method: metodo, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload !== undefined ? { payload } : {}) });
const opId = () => `op-${randomUUID()}`;
const ok = async (r, status = 201) => {
  const x = await r;
  assert.equal(x.statusCode, status, x.body);
  return x.statusCode === 204 ? null : x.json();
};
const recusado = async (r, status, codigo) => {
  const x = await r;
  assert.equal(x.statusCode, status, x.body);
  assert.equal(x.json().code, codigo, x.body);
  return x.json();
};
const BOI = 'Boi 25 a 36 meses';

/** Fazenda no rebanho novo, com o pasto A e duas entradas no mesmo grupo: L1 = 6 (01/10), L2 = 4 (02/10). */
const cenario = async () => {
  const p = prisma();
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const tok = (await autenticarNoApp(app, adm.credenciais)).corpo.token;
  const empresa = await p.empresa.create({ data: { cliente_id: adm.cliente.id, numero_empresa: 1, fuso_horario: 'America/Sao_Paulo', apelido: 'FAZ', nome: 'Fazenda' } });
  const setor = await p.setor.create({ data: { cliente_id: adm.cliente.id, empresa_id: empresa.id, numero_setor: '1', nome: 'Setor 1' } });
  const A = await p.areaPastagem.create({ data: { cliente_id: adm.cliente.id, empresa_id: empresa.id, setor_id: setor.id, setor_nome: setor.nome, numero_area: '1', nome: 'PASTO A', tamanho_hectares: 10 } });
  // Etapa 3C (D-PROD-413): a rota de ativação saiu; toda fazenda nasce no ledger (aqui, criada direto no banco).
  await ativarEmpresaDeTeste(adm.cliente.id, empresa.id);
  const c = { cliente: adm.cliente, tok, empresa, setor, A };
  const entrada = (qtd, data, peso) => ok(req('POST', '/lotes', tok, {
    empresa_id: empresa.id, quantidade_cabecas: qtd, categoria: BOI, sexo: 'Macho', setor_id: setor.id, area_entrada_id: A.id, area_atual_id: A.id,
    data_entrada: data, motivo_entrada: 'Compra', status: 'Ativo', peso_medio_kg: peso,
  }));
  const L1 = await entrada(6, '2026-10-01', 300);
  const L2 = await entrada(4, '2026-10-02', 360);
  const g = (await p.posicaoRebanho.findMany({ where: { cliente_id: adm.cliente.id, area_id: A.id } })).find((x) => x.chave_identidade.startsWith('["pc",'));
  assert.ok(g, 'o grupo do pasto A existe');
  assert.equal(g.quantidade_cabecas, 10);
  return { ...c, L1, L2, g };
};

/** Retrato do rebanho: partidas e total de cabeças (para a GARANTIA). */
const retratoDoRebanho = async (c) => {
  const partidas = await prisma().partidaRebanho.findMany({ where: { cliente_id: c.cliente.id }, orderBy: { id: 'asc' } });
  const posicoes = await prisma().posicaoRebanho.findMany({ where: { cliente_id: c.cliente.id }, orderBy: { id: 'asc' } });
  return {
    partidas: partidas.map((x) => `${x.id}|${x.posicao_id}|${x.origem_id}|${x.delta}|${x.ativa}`),
    cabecas: posicoes.reduce((t, x) => t + x.quantidade_cabecas, 0),
  };
};

describe('Etapa 5 — sanidade, manejo técnico e suplementação gravam o grupo e as origens', () => {
  test('E5-01: aplicação de medicamento com o id do grupo → posicao_id, lote_id nulo e origens na data do documento', async () => {
    const c = await cenario();
    const r1 = await ok(req('POST', '/aplicacoes-medicamento', c.tok, { empresa_id: c.empresa.id, lote_id: c.g.id, data_aplicacao: '2026-10-01', produto: 'VERMIFUGO' }));
    assert.equal(r1.posicao_id, c.g.id);
    assert.equal(r1.lote_id, null);
    assert.deepEqual(r1.origens, [{ origem_id: c.L1.id, cabecas: 6 }], 'no dia 01/10 só a primeira entrada estava no grupo');
    const r2 = await ok(req('POST', '/aplicacoes-medicamento', c.tok, { empresa_id: c.empresa.id, lote_id: c.g.id, data_aplicacao: '2026-10-05T10:00:00Z' }));
    assert.deepEqual(r2.origens, [{ origem_id: c.L1.id, cabecas: 6 }, { origem_id: c.L2.id, cabecas: 4 }], 'a entrada mais antiga primeiro');
    // Gravado no banco, não só na resposta.
    const doc = await prisma().aplicacaoMedicamento.findFirst({ where: { cliente_id: c.cliente.id, id: r2.id } });
    assert.deepEqual(/** @type {any} */ (doc?.dados).origens, r2.origens);
  });

  test('E5-02: o que o app manda em origens é trocado pelo cálculo do servidor; a edição recalcula pela data nova', async () => {
    const c = await cenario();
    const falso = [{ origem_id: 'inventada', cabecas: 999 }];
    const r = await ok(req('POST', '/eventos-sanitarios', c.tok, { empresa_id: c.empresa.id, posicao_id: c.g.id, data_evento: '2026-10-05', origens: falso }));
    assert.equal(r.origens.length, 2);
    assert.ok(!r.origens.some((o) => o.origem_id === 'inventada'));
    const editado = await ok(req('PATCH', `/eventos-sanitarios/${r.id}`, c.tok, { data_evento: '2026-10-01', origens: falso }), 200);
    assert.deepEqual(editado.origens, [{ origem_id: c.L1.id, cabecas: 6 }]);
  });

  test('E5-03: manejo técnico sem data → retrato de hoje (todas as partidas ativas)', async () => {
    const c = await cenario();
    const r = await ok(req('POST', '/manejos-tecnico-rebanho', c.tok, { empresa_id: c.empresa.id, lote_id: c.g.id }));
    assert.equal(r.posicao_id, c.g.id);
    assert.deepEqual(r.origens.map((o) => o.cabecas), [6, 4]);
  });

  test('E5-04: linha de suplementação (POST e lote) com o id do grupo → posicao_id e origens', async () => {
    const c = await cenario();
    const r = await ok(req('POST', '/suplementacao-lotes', c.tok, { empresa_id: c.empresa.id, lote_id: c.g.id, lote_nome: 'PASTO A · Boi', data_lancamento: '2026-10-02', cabecas_na_area: 10 }));
    assert.equal(r.posicao_id, c.g.id);
    assert.equal(r.lote_id, null);
    assert.deepEqual(r.origens, [{ origem_id: c.L1.id, cabecas: 6 }, { origem_id: c.L2.id, cabecas: 4 }]);
    const bulk = await ok(req('POST', '/suplementacao-lotes/bulk', c.tok, { registros: [{ empresa_id: c.empresa.id, lote_id: c.g.id, data_lancamento: '2026-10-01' }] }));
    const linha = Array.isArray(bulk) ? bulk[0] : bulk.registros?.[0] ?? bulk[0];
    assert.deepEqual(linha.origens, [{ origem_id: c.L1.id, cabecas: 6 }]);
  });

  test('E5-05: documento antigo (grupo que não existe mais, ou entrada no lote_id) continua gravável e legível', async () => {
    const c = await cenario();
    const antigo = await ok(req('POST', '/aplicacoes-medicamento', c.tok, { empresa_id: c.empresa.id, posicao_id: 'posicao-antiga-que-saiu', lote_nome: 'LOTE 7', data_aplicacao: '2026-09-01' }));
    assert.equal(antigo.posicao_id, 'posicao-antiga-que-saiu');
    assert.equal(antigo.origens, undefined, 'sem grupo vivo, sem retrato: o documento fica como histórico');
    const daEntrada = await ok(req('POST', '/aplicacoes-medicamento', c.tok, { empresa_id: c.empresa.id, lote_id: c.L1.id, data_aplicacao: '2026-10-03' }));
    assert.equal(daEntrada.lote_id, c.L1.id, 'id de entrada fica em lote_id, como sempre');
    const lista = await ok(req('GET', '/aplicacoes-medicamento', c.tok), 200);
    assert.ok(lista.some((d) => d.id === antigo.id && d.lote_nome === 'LOTE 7'));
  });
});

describe('Etapa 5 — GET /rebanho/periodo (cabeças × dias)', () => {
  test('E5-06: cabeças-dia, dias com cabeças, cabeças no início e peso do grupo', async () => {
    const c = await cenario();
    // 01/10: 6 · 02/10: 10 · 03/10: 10 → 26 cabeças-dia em [01/10, 04/10).
    const r = await ok(req('GET', `/rebanho/periodo?empresa_id=${c.empresa.id}&de=2026-10-01&ate=2026-10-04&posicao_ids=${c.g.id},nao-existe`, c.tok), 200);
    assert.equal(r.posicoes.length, 1, 'grupo que não existe não aparece');
    const [p] = r.posicoes;
    assert.equal(p.posicao_id, c.g.id);
    assert.equal(p.cabecas_dia, 26);
    assert.equal(p.dias_ativos, 3);
    assert.equal(p.cabecas_inicio, 6);
    assert.ok(p.peso_medio_kg === null || p.peso_medio_kg > 0);
    // Antes de qualquer entrada: zero.
    const antes = await ok(req('GET', `/rebanho/periodo?empresa_id=${c.empresa.id}&de=2026-09-01&ate=2026-09-03&posicao_ids=${c.g.id}`, c.tok), 200);
    assert.equal(antes.posicoes[0].cabecas_dia, 0);
    assert.equal(antes.posicoes[0].dias_ativos, 0);
  });

  test('E5-07: período inválido, longo demais ou outra fazenda → 400 / vazio', async () => {
    const c = await cenario();
    await recusado(req('GET', `/rebanho/periodo?empresa_id=${c.empresa.id}&de=2026-10-04&ate=2026-10-04&posicao_ids=${c.g.id}`, c.tok), 400, 'REQUEST_VALIDATION_FAILED');
    await recusado(req('GET', `/rebanho/periodo?empresa_id=${c.empresa.id}&de=2026-02-30&ate=2026-03-04&posicao_ids=${c.g.id}`, c.tok), 400, 'REQUEST_VALIDATION_FAILED');
    await recusado(req('GET', `/rebanho/periodo?empresa_id=${c.empresa.id}&de=2025-01-01&ate=2026-10-04&posicao_ids=${c.g.id}`, c.tok), 400, 'REQUEST_VALIDATION_FAILED');
    const outra = await ok(req('GET', `/rebanho/periodo?empresa_id=outra-fazenda&de=2026-10-01&ate=2026-10-04&posicao_ids=${c.g.id}`, c.tok), 200);
    assert.deepEqual(outra.posicoes, []);
    // Outro tenant não vê o grupo.
    const intruso = await criarTenant({ papelTenant: 'administrador' });
    const tok2 = (await autenticarNoApp(app, intruso.credenciais)).corpo.token;
    const r = await ok(req('GET', `/rebanho/periodo?empresa_id=${c.empresa.id}&de=2026-10-01&ate=2026-10-04&posicao_ids=${c.g.id}`, tok2), 200);
    assert.deepEqual(r.posicoes, []);
  });
});

describe('Etapa 5 — tarefa só no grupo do pasto', () => {
  const tarefa = (c, extra) => req('POST', '/lancamentos-tarefa', c.tok, { empresa_id: c.empresa.id, titulo: 'OLHAR O GADO', ...extra });

  test('E5-08: criar com lote_id (app antigo) ou posicao_id → grava só posicao_id (lote_id e lote_nome da tarefa saíram do banco na etapa 3C)', async () => {
    const c = await cenario();
    const t1 = await ok(tarefa(c, { lote_id: c.g.id }));
    const t2 = await ok(tarefa(c, { posicao_id: c.g.id }));
    for (const t of [t1, t2]) {
      assert.equal(t.posicao_id, c.g.id);
      assert.equal(t.lote_id, null);
      assert.equal(t.posicao_nome, c.g.nome);
      assert.equal(t.lote_nome, c.g.nome, 'o app antigo mostra o nome do grupo');
      const linha = await prisma().lancamentoTarefa.findFirst({ where: { cliente_id: c.cliente.id, id: t.id } });
      assert.equal(linha?.posicao_id, c.g.id);
      // Etapa 3C (D-PROD-413): as colunas lote_id/lote_nome da tarefa saíram do banco.
      assert.ok(linha && !('lote_id' in linha) && !('lote_nome' in linha));
    }
  });

  test('E5-09: id de entrada (não é grupo) ou grupo de outro cliente → 404 LOTE_NOT_FOUND, nada gravado', async () => {
    const c = await cenario();
    await recusado(tarefa(c, { lote_id: c.L1.id }), 404, 'LOTE_NOT_FOUND');
    await recusado(tarefa(c, { posicao_id: 'grupo-inexistente' }), 404, 'LOTE_NOT_FOUND');
    assert.equal(await prisma().lancamentoTarefa.count({ where: { cliente_id: c.cliente.id } }), 0);
  });

  test('E5-10: a edição do app antigo (lote_id nulo) não tira a tarefa do grupo; posicao_id nulo tira', async () => {
    const c = await cenario();
    const t = await ok(tarefa(c, { posicao_id: c.g.id }));
    const e1 = await ok(req('PATCH', `/lancamentos-tarefa/${t.id}`, c.tok, { lote_id: null, titulo: 'OLHAR O GADO 2', versao_esperada: t.updated_date }), 200);
    assert.equal(e1.posicao_id, c.g.id);
    assert.equal(e1.titulo, 'OLHAR O GADO 2');
    const e2 = await ok(req('PATCH', `/lancamentos-tarefa/${t.id}`, c.tok, { posicao_id: null, versao_esperada: e1.updated_date }), 200);
    assert.equal(e2.posicao_id, null);
    assert.equal(e2.posicao_nome, null);
  });

  test('E5-11: excluir a tarefa do grupo → 204; de novo → 404 (a tarefa não existe mais)', async () => {
    const c = await cenario();
    const t = await ok(tarefa(c, { posicao_id: c.g.id }));
    await ok(req('DELETE', `/lancamentos-tarefa/${t.id}`, c.tok), 204);
    await recusado(req('DELETE', `/lancamentos-tarefa/${t.id}`, c.tok), 404, 'ATTACHMENT_OWNER_INVALID');
  });
});

describe('Etapa 5 — GARANTIA', () => {
  test('E5-12: registrar sanidade, manejo técnico, suplementação e tarefa no grupo não muda partidas nem cabeças', async () => {
    const c = await cenario();
    const antes = await retratoDoRebanho(c);
    assert.equal(antes.cabecas, 10);
    await ok(req('POST', '/aplicacoes-medicamento', c.tok, { empresa_id: c.empresa.id, lote_id: c.g.id, data_aplicacao: '2026-10-05' }));
    await ok(req('POST', '/eventos-sanitarios', c.tok, { empresa_id: c.empresa.id, lote_id: c.g.id, data_evento: '2026-10-05' }));
    await ok(req('POST', '/manejos-tecnico-rebanho', c.tok, { empresa_id: c.empresa.id, lote_id: c.g.id, data_evento: '2026-10-05' }));
    await ok(req('POST', '/suplementacao-lotes', c.tok, { empresa_id: c.empresa.id, lote_id: c.g.id, data_lancamento: '2026-10-05' }));
    await ok(req('POST', '/lancamentos-tarefa', c.tok, { empresa_id: c.empresa.id, titulo: 'T', posicao_id: c.g.id }));
    await ok(req('GET', `/rebanho/periodo?empresa_id=${c.empresa.id}&de=2026-10-01&ate=2026-10-10&posicao_ids=${c.g.id}`, c.tok), 200);
    assert.deepEqual(await retratoDoRebanho(c), antes);
    const v = await ok(req('GET', `/rebanho/verificacao?empresa_id=${c.empresa.id}`, c.tok), 200);
    assert.equal(v.integro, true, JSON.stringify(v));
  });
});
