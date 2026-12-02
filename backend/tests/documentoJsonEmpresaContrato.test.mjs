/**
 * Contrato de leitura dos documentos JSON tenant-scoped (MAIKE-MAPA-HISTORICO-
 * MOVIMENTACOES-R1, D-PROD-94) — PostgreSQL real.
 *
 * Causa raiz do histórico vazio: `montarDocumento` tira `empresa_id` do corpo e
 * grava só na COLUNA; `documentoComoPublico` devolvia apenas `dados`, então
 * nenhum documento lido trazia `empresa_id`. Todo consumidor que filtra
 * `item.empresa_id === empresaSelecionada` (histórico do lote, cache do mapa)
 * descartava 100% dos registros.
 *
 * O contrato fixado aqui: `empresa_id` público = coluna autoritativa, nunca o
 * que estiver dentro de `dados`; `cliente_id` nunca sai.
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { documentoComoPublico } from '../src/shared/jsonDocument/jsonDocumentPublic.js';

/** @type {import('fastify').FastifyInstance} */
let app;

before(async () => {
  app = await criarApp();
  await app.ready();
});

after(async () => {
  await app.close();
  await encerrar();
});

beforeEach(async () => {
  await limparBanco();
});

const auth = (token) => ({ authorization: `Bearer ${token}` });

/** Todas as rotas que servem documentos pela função compartilhada. */
const ROTAS_JSON = Object.freeze([
  '/movimentacoes-mapa',
  '/movimentacoes-pecuaria',
  '/suplementacao-eventos',
  '/suplementacao-lotes',
  '/aplicacoes-medicamento',
  '/eventos-sanitarios',
  '/manejos-tecnico-rebanho',
  '/bebedouros-historico',
  '/bebedouros-alertas',
  '/bebedouros-sanidade',
]);

const cenario = async () => {
  const prisma = getPrismaClient();
  const { cliente, credenciais } = await criarTenant({ papelTenant: 'administrador' }); // R2: documento sem tipo é só do administrador real
  const { corpo } = await autenticarNoApp(app, credenciais);
  // Sobras 3C/5 (D-PROD-415): fazenda com a ativação, como toda fazenda real. O POST genérico do rebanho recusa o
  // fato material; nas duas rotas do rebanho o documento vem do banco (formato real) e o contrato da LEITURA é o mesmo.
  const empresa = await criarEmpresaNoLedger(prisma, { data: { cliente_id: cliente.id, numero_empresa: 1, fuso_horario: 'America/Sao_Paulo', apelido: 'FAZ', nome: 'Fazenda' } });
  return { token: corpo.token, cliente, empresa };
};

describe('documentoComoPublico — unidade', () => {
  test('empresa_id vem da coluna; dados.empresa_id conflitante e cliente_id não vazam', () => {
    const publico = documentoComoPublico({
      id: 'm1',
      cliente_id: 'cli-A',
      empresa_id: 'emp-coluna',
      dados: { tipo: 'Pesagem', empresa_id: 'emp-forjada', cliente_id: 'cli-B', id: 'outro', created_date: 'x' },
      createdAt: new Date('2026-10-31T12:00:00.000Z'),
      updatedAt: new Date('2026-10-31T12:00:01.000Z'),
    });
    assert.equal(publico.empresa_id, 'emp-coluna');
    assert.equal(publico.id, 'm1');
    assert.equal(publico.tipo, 'Pesagem');
    assert.equal(publico.created_date, '2026-10-31T12:00:00.000Z');
    assert.equal(Object.prototype.hasOwnProperty.call(publico, 'cliente_id'), false);
  });
});

/**
 * Campos que a rota exige além do documento genérico. D-PROD-137 (BEB-03): o
 * histórico de bebedouro passou a exigir `bebedouro_id` de um Bebedouro do
 * tenant e da empresa (antes aceitava documento órfão). O contrato verificado
 * aqui — `empresa_id` da coluna, sem `cliente_id` — não muda.
 */
/** Rotas do rebanho: o POST genérico recusa fato material (409); o documento antigo vem do banco. */
const MODELO_DA_ROTA_DO_REBANHO = Object.freeze({ '/movimentacoes-mapa': 'movimentacaoMapa', '/movimentacoes-pecuaria': 'movimentacaoPecuaria' });

const extrasDaRota = async (rota, cliente, empresa) => {
  if (rota !== '/bebedouros-historico') return {};
  const bebedouro = await getPrismaClient().bebedouro.create({ data: { cliente_id: cliente.id, empresa_id: empresa.id, nome: 'B1', tipo: 'Cocho' } });
  return { bebedouro_id: bebedouro.id };
};

describe('rotas JSON — empresa_id na leitura (todas as consumidoras do serializador)', () => {
  for (const rota of ROTAS_JSON) {
    test(`${rota}: POST e GET devolvem empresa_id da coluna, sem cliente_id`, async () => {
      const { token, cliente, empresa } = await cenario();
      const criado = await app.inject({
        method: 'POST',
        url: rota,
        headers: auth(token),
        payload: { empresa_id: empresa.id, observacoes: 'sintético', ...(await extrasDaRota(rota, cliente, empresa)) },
      });
      const modeloDoRebanho = MODELO_DA_ROTA_DO_REBANHO[rota];
      if (modeloDoRebanho) {
        assert.equal(criado.statusCode, 409, criado.body);
        assert.equal(criado.json().code, 'REBANHO_LEDGER_SOMENTE_POR_COMANDO');
        assert.equal(await getPrismaClient()[modeloDoRebanho].count({ where: { cliente_id: cliente.id } }), 0, 'nada gravado');
        await getPrismaClient()[modeloDoRebanho].create({ data: { cliente_id: cliente.id, empresa_id: empresa.id, dados: { observacoes: 'sintético' } } });
      } else {
        assert.equal(criado.statusCode, 201, criado.body);
        assert.equal(criado.json().empresa_id, empresa.id, 'resposta do POST');
        assert.equal(criado.json().cliente_id, undefined);
      }

      const lista = await app.inject({ method: 'GET', url: rota, headers: auth(token) });
      assert.equal(lista.statusCode, 200);
      assert.equal(lista.json().length, 1);
      assert.equal(lista.json()[0].empresa_id, empresa.id, 'resposta do GET');
      assert.equal(lista.json()[0].cliente_id, undefined);
      assert.equal(lista.json()[0].observacoes, 'sintético');
    });
  }
});

describe('MovimentacaoMapa — registros reais sem empresa_id em dados', () => {
  test('linha gravada só com a coluna (formato real de produção) é lida com empresa_id', async () => {
    const { token, cliente, empresa } = await cenario();
    await getPrismaClient().movimentacaoMapa.create({
      data: {
        cliente_id: cliente.id,
        empresa_id: empresa.id,
        dados: { tipo: 'Transferência de Área', lote: 'L1', lote_id: 'lote-1', quantidade_animais: 50, area_origem_id: 'a1', area_destino_id: 'a2' },
      },
    });
    const r = await app.inject({ method: 'GET', url: '/movimentacoes-mapa', headers: auth(token) });
    assert.equal(r.statusCode, 200);
    assert.equal(r.json()[0].empresa_id, empresa.id);
  });

  test('dados.empresa_id forjado de outra empresa não sobrescreve a coluna', async () => {
    const { token, cliente, empresa } = await cenario();
    await getPrismaClient().movimentacaoMapa.create({
      data: { cliente_id: cliente.id, empresa_id: empresa.id, dados: { tipo: 'Pesagem', empresa_id: 'empresa-de-outro', cliente_id: 'outro-tenant' } },
    });
    const r = await app.inject({ method: 'GET', url: '/movimentacoes-mapa', headers: auth(token) });
    assert.equal(r.json()[0].empresa_id, empresa.id);
    assert.equal(r.json()[0].cliente_id, undefined);
  });

  // R2A (D-PROD-99): MovimentacaoMapa não aceita mais PATCH (cancelamento). O
  // contrato do serializador no update segue provado numa rota JSON sem saldo.
  test('PATCH sem empresa_id no corpo preserva a coluna (antes: 400 empresa_id é obrigatório)', async () => {
    const { token, empresa } = await cenario();
    const criado = await app.inject({
      method: 'POST',
      url: '/eventos-sanitarios',
      headers: auth(token),
      payload: { empresa_id: empresa.id, tipo_evento: 'Vacinação', lote: 'L1', observacoes: 'antes' },
    });
    const id = criado.json().id;
    const r = await app.inject({ method: 'PATCH', url: `/eventos-sanitarios/${id}`, headers: auth(token), payload: { observacoes: 'depois' } });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.json().empresa_id, empresa.id);
    assert.equal(r.json().observacoes, 'depois');
    const linha = await getPrismaClient().eventoSanitario.findFirst({ where: { id } });
    assert.equal(linha.empresa_id, empresa.id);
    assert.equal(/** @type {any} */ (linha.dados).empresa_id, undefined, 'empresa_id continua só na coluna');
  });

  test('outro tenant não lê os documentos', async () => {
    const a = await cenario();
    const b = await cenario();
    // Sobras 3C/5 (D-PROD-415): o documento do tenant A vem do banco (o POST genérico recusa o fato material).
    await getPrismaClient().movimentacaoMapa.create({ data: { cliente_id: a.cliente.id, empresa_id: a.empresa.id, dados: { tipo: 'Pesagem' } } });
    assert.equal((await app.inject({ method: 'GET', url: '/movimentacoes-mapa', headers: auth(a.token) })).json().length, 1, 'o dono lê');
    const r = await app.inject({ method: 'GET', url: '/movimentacoes-mapa', headers: auth(b.token) });
    assert.equal(r.statusCode, 200);
    assert.deepEqual(r.json(), []);
  });
});
