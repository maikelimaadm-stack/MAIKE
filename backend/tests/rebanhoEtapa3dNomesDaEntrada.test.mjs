/**
 * D-PROD-415 — rebanho, etapa 3D: as colunas da entrada de animais com os nomes do plano (`numero_entrada`, `tipo`,
 * `area_destino_*`) e a JANELA DE COMPATIBILIDADE da API (`/lotes`). PostgreSQL real descartável, HTTP autenticado.
 *
 *  N3D-1. Corpo NOVO aceito: `tipo` e `area_destino_id` gravam a entrada; a resposta traz os nomes novos.
 *  N3D-2. Corpo ANTIGO aceito (app antigo e item que já estava na fila do aparelho): `motivo_entrada` e
 *         `area_entrada_id` gravam a MESMA entrada; nada é gravado com nome antigo no banco.
 *  N3D-3. A resposta traz os nomes novos E os antigos (espelho, mesmo valor): criação, leitura por id, lista,
 *         sincronização incremental (`/lotes/mudancas`), edição e correção da entrada.
 *  N3D-4. Os dois nomes juntos: iguais → aceito; diferentes → 400 e nada gravado.
 *  N3D-5. PATCH e correção da entrada aceitam os dois nomes; a correção repetida com o outro nome é a MESMA operação.
 *  N3D-6. A unique [cliente_id, numero_entrada] continua valendo (o número é da conta, não da fazenda).
 *  N3D-7. Documento antigo da auditoria (só com `area_entrada_id`) continua legível pela exclusão da entrada.
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger, ativacaoJaFeita } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { comNomesNovos, comEspelhoDosNomesAntigos, comChavesAntigas } from '../src/modules/lotes/nomesDaEntrada.js';
import { noEstadoDeEntrada } from '../src/modules/lotes/loteExclusaoService.js';

/** @type {import('fastify').FastifyInstance} */
let app;
const prisma = () => getPrismaClient();
before(async () => {
  app = await criarApp();
  await app.ready();
});
after(async () => {
  await app.close();
  await encerrar();
});
beforeEach(async () => {
  const p = prisma();
  await p.pesoRebanho.deleteMany({});
  await p.lancamentoTarefa.updateMany({ where: { posicao_id: { not: null } }, data: { posicao_id: null } });
  await p.partidaRebanho.deleteMany({});
  await p.eventoRebanho.deleteMany({});
  await p.posicaoRebanho.deleteMany({});
  await p.rebanhoLedgerAtivacao.deleteMany({});
  await p.entradaAnimaisLinha.deleteMany({});
  await limparBanco();
});

const req = (metodo, url, token, payload) =>
  app.inject({ method: metodo, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload !== undefined ? { payload } : {}) });
const opId = () => `op-${randomUUID()}`;

const cenario = async () => {
  const p = prisma();
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const tok = (await autenticarNoApp(app, adm.credenciais)).corpo.token;
  const empresa = await criarEmpresaNoLedger(p, { data: { cliente_id: adm.cliente.id, numero_empresa: 1, fuso_horario: 'America/Sao_Paulo', apelido: 'FAZ', nome: 'Fazenda' } });
  const setor = await p.setor.create({ data: { cliente_id: adm.cliente.id, empresa_id: empresa.id, numero_setor: '1', nome: 'Setor 1' } });
  const A = await p.areaPastagem.create({ data: { cliente_id: adm.cliente.id, empresa_id: empresa.id, setor_id: setor.id, setor_nome: setor.nome, numero_area: '4', nome: 'PASTO 4', tamanho_hectares: 10 } });
  const B = await p.areaPastagem.create({ data: { cliente_id: adm.cliente.id, empresa_id: empresa.id, setor_id: setor.id, setor_nome: setor.nome, numero_area: '5', nome: 'PASTO 5', tamanho_hectares: 10 } });
  const r = await ativacaoJaFeita({ operation_id: opId(), empresa_id: empresa.id });
  assert.equal(r.statusCode, 201, r.body);
  return { cliente: adm.cliente, tok, empresa, setor, A, B };
};

const LINHAS = [{ categoria: 'Garrote', sexo: 'Macho', cabecas: 10, peso_medio_kg: 300 }];
const corpoNovo = (c, extra = {}) => ({
  empresa_id: c.empresa.id, setor_id: c.setor.id, area_destino_id: c.A.id, data_entrada: '2026-10-10', tipo: 'Compra', fornecedor_nome: 'Faz. Boa Vista', linhas: LINHAS, ...extra,
});
const corpoAntigo = (c, extra = {}) => ({
  empresa_id: c.empresa.id, setor_id: c.setor.id, area_entrada_id: c.A.id, data_entrada: '2026-10-10', motivo_entrada: 'Compra', fornecedor_nome: 'Faz. Boa Vista', linhas: LINHAS, ...extra,
});

/** Os nomes novos e o espelho dos antigos, com o mesmo valor. */
const exigirOsDoisNomes = (e, { numero, tipo, areaId, areaNome }) => {
  assert.deepEqual(
    [e.numero_entrada, e.tipo, e.area_destino_id, e.area_destino_nome],
    [numero ?? e.numero_entrada, tipo, areaId, areaNome],
    'nomes novos',
  );
  assert.deepEqual(
    [e.numero_lote, e.motivo_entrada, e.area_entrada_id, e.area_entrada_nome],
    [e.numero_entrada, e.tipo, e.area_destino_id, e.area_destino_nome],
    'espelho dos nomes antigos, mesmo valor',
  );
  assert.match(String(e.numero_entrada), /^\d+$/);
};

/** O cabeçalho gravado no banco (só os nomes novos existem). */
const doBanco = async (c, id) => prisma().entradaAnimais.findUnique({ where: { cliente_id_id: { cliente_id: c.cliente.id, id } } });

describe('N3D-1/N3D-2/N3D-3 — corpo novo e corpo antigo aceitos; resposta com os dois nomes', () => {
  test('corpo NOVO: grava com tipo e área de destino; a resposta traz os nomes novos e o espelho', async () => {
    const c = await cenario();
    const r = await req('POST', '/lotes', c.tok, corpoNovo(c));
    assert.equal(r.statusCode, 201, r.body);
    const e = r.json();
    exigirOsDoisNomes(e, { tipo: 'Compra', areaId: c.A.id, areaNome: 'PASTO 4' });
    assert.equal(e.rotulo, 'Compra · Faz. Boa Vista · 10/10/2026');
    const b = await doBanco(c, e.id);
    assert.deepEqual([b.numero_entrada, b.tipo, b.area_destino_id, b.area_destino_nome], [e.numero_entrada, 'Compra', c.A.id, 'PASTO 4']);
    assert.equal('numero_lote' in b || 'motivo_entrada' in b || 'area_entrada_id' in b, false, 'o banco só tem os nomes novos');
    // a entrada entra no grupo do pasto de destino
    const grupos = await prisma().posicaoRebanho.findMany({ where: { cliente_id: c.cliente.id, area_id: c.A.id } });
    assert.equal(grupos.reduce((t, g) => t + g.quantidade_cabecas, 0), 10);
  });

  test('corpo ANTIGO (app antigo, fila do aparelho): motivo_entrada e area_entrada_id gravam a MESMA entrada', async () => {
    const c = await cenario();
    const r = await req('POST', '/lotes', c.tok, corpoAntigo(c));
    assert.equal(r.statusCode, 201, r.body);
    const e = r.json();
    exigirOsDoisNomes(e, { tipo: 'Compra', areaId: c.A.id, areaNome: 'PASTO 4' });
    const b = await doBanco(c, e.id);
    assert.deepEqual([b.tipo, b.area_destino_id, b.area_destino_nome], ['Compra', c.A.id, 'PASTO 4']);
    const grupos = await prisma().posicaoRebanho.findMany({ where: { cliente_id: c.cliente.id, area_id: c.A.id } });
    assert.equal(grupos.reduce((t, g) => t + g.quantidade_cabecas, 0), 10);
  });

  test('corpo ANTIGO no formato de antes das linhas (fila antiga: quantidade e categoria no cabeçalho) continua aceito', async () => {
    const c = await cenario();
    const r = await req('POST', '/lotes', c.tok, {
      empresa_id: c.empresa.id, nome: 'LOTE VELHO', quantidade_cabecas: 7, categoria: 'Vaca', sexo: 'Fêmea', setor_id: c.setor.id,
      area_entrada_id: c.A.id, area_atual_id: c.A.id, data_entrada: '2026-10-11', motivo_entrada: 'Saldo inicial', status: 'Ativo',
    });
    assert.equal(r.statusCode, 201, r.body);
    exigirOsDoisNomes(r.json(), { tipo: 'Saldo inicial', areaId: c.A.id, areaNome: 'PASTO 4' });
    assert.equal(r.json().quantidade_entrada, 7);
  });

  test('a leitura por id, a lista e a sincronização incremental trazem os dois nomes', async () => {
    const c = await cenario();
    const e = (await req('POST', '/lotes', c.tok, corpoNovo(c))).json();
    const porId = (await req('GET', `/lotes/${e.id}`, c.tok)).json();
    exigirOsDoisNomes(porId, { numero: e.numero_entrada, tipo: 'Compra', areaId: c.A.id, areaNome: 'PASTO 4' });
    const lista = (await req('GET', '/lotes', c.tok)).json();
    exigirOsDoisNomes(lista.find((x) => x.id === e.id), { numero: e.numero_entrada, tipo: 'Compra', areaId: c.A.id, areaNome: 'PASTO 4' });
    const mud = (await req('GET', '/lotes/mudancas', c.tok)).json();
    exigirOsDoisNomes(mud.itens.find((x) => x.id === e.id), { numero: e.numero_entrada, tipo: 'Compra', areaId: c.A.id, areaNome: 'PASTO 4' });
  });
});

describe('N3D-4 — os dois nomes no mesmo corpo', () => {
  test('iguais → aceito; diferentes → 400 e nada gravado', async () => {
    const c = await cenario();
    const ok = await req('POST', '/lotes', c.tok, corpoNovo(c, { motivo_entrada: 'Compra', area_entrada_id: c.A.id }));
    assert.equal(ok.statusCode, 201, ok.body);
    const antes = await prisma().entradaAnimais.count({ where: { cliente_id: c.cliente.id } });
    for (const extra of [{ motivo_entrada: 'Ajuste' }, { area_entrada_id: c.B.id }]) {
      const r = await req('POST', '/lotes', c.tok, corpoNovo(c, extra));
      assert.equal(r.statusCode, 400, r.body);
      assert.match(r.body, /nome_antigo_e_novo_divergentes|vieram com valores diferentes/, r.body);
    }
    assert.equal(await prisma().entradaAnimais.count({ where: { cliente_id: c.cliente.id } }), antes, 'nada gravado');
  });
});

describe('N3D-5 — edição e correção da entrada com os dois nomes', () => {
  test('PATCH com motivo_entrada (antigo) e com tipo (novo) mudam o mesmo campo', async () => {
    const c = await cenario();
    const e = (await req('POST', '/lotes', c.tok, corpoNovo(c))).json();
    const r1 = await req('PATCH', `/lotes/${e.id}`, c.tok, { motivo_entrada: 'Ajuste', motivo_ajuste: 'conferência' });
    assert.equal(r1.statusCode, 200, r1.body);
    assert.deepEqual([r1.json().tipo, r1.json().motivo_entrada], ['Ajuste', 'Ajuste']);
    const r2 = await req('PATCH', `/lotes/${e.id}`, c.tok, { tipo: 'Compra' });
    assert.equal(r2.statusCode, 200, r2.body);
    assert.equal((await doBanco(c, e.id)).tipo, 'Compra');
    // o pasto de destino continua só pela correção da entrada (antigo ou novo nome: a recusa é a mesma)
    for (const campo of ['area_entrada_id', 'area_destino_id']) {
      const r = await req('PATCH', `/lotes/${e.id}`, c.tok, { [campo]: c.B.id });
      assert.equal(r.statusCode, 400, `${campo}: ${r.body}`);
    }
  });

  test('correção com campos.area_entrada_id (antigo) troca o pasto de destino; repetir com o nome novo é a MESMA operação', async () => {
    const c = await cenario();
    const e = (await req('POST', '/lotes', c.tok, corpoNovo(c))).json();
    const operacao = opId();
    const corpo = (campos) => ({ operation_id: operacao, motivo: 'pasto errado', estado_esperado: { updated_date: e.updated_date }, campos });
    const r1 = await req('POST', `/lotes/${e.id}/correcao-entrada`, c.tok, corpo({ area_entrada_id: c.B.id }));
    assert.equal(r1.statusCode, 200, r1.body);
    exigirOsDoisNomes(r1.json().lote, { numero: e.numero_entrada, tipo: 'Compra', areaId: c.B.id, areaNome: 'PASTO 5' });
    assert.equal((await doBanco(c, e.id)).area_destino_id, c.B.id);
    const grupos = await prisma().posicaoRebanho.findMany({ where: { cliente_id: c.cliente.id, area_id: c.B.id } });
    assert.equal(grupos.reduce((t, g) => t + g.quantidade_cabecas, 0), 10, 'os animais foram para o pasto corrigido');
    // a repetição (resposta perdida) com o nome novo devolve a mesma resposta, sem segundo efeito
    const r2 = await req('POST', `/lotes/${e.id}/correcao-entrada`, c.tok, corpo({ area_destino_id: c.B.id }));
    assert.equal(r2.statusCode, 200, r2.body);
    assert.equal(r2.json().replay, true);
    // a elegibilidade lista os campos com os dois nomes
    const eleg = (await req('GET', `/lotes/${e.id}/elegibilidade-correcao-entrada`, c.tok)).json();
    if (eleg.elegivel) for (const k of ['tipo', 'motivo_entrada', 'area_destino_id', 'area_entrada_id']) assert.ok(eleg.campos.includes(k), k);
  });
});

describe('N3D-6 — a unique [cliente_id, numero_entrada] continua valendo', () => {
  test('cada entrada ganha um número novo; o mesmo número na mesma conta é recusado pelo banco; em outra conta, não', async () => {
    const c = await cenario();
    const a = (await req('POST', '/lotes', c.tok, corpoNovo(c))).json();
    const b = (await req('POST', '/lotes', c.tok, corpoAntigo(c))).json();
    assert.notEqual(a.numero_entrada, b.numero_entrada);
    await assert.rejects(
      prisma().entradaAnimais.create({ data: { cliente_id: c.cliente.id, empresa_id: c.empresa.id, numero_entrada: a.numero_entrada, tipo: 'Compra' } }),
      (e) => e?.code === 'P2002',
    );
    const outro = await criarTenant({ papelTenant: 'administrador' });
    const outraFazenda = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: outro.cliente.id, numero_empresa: 1, apelido: 'OUT', nome: 'Outra' } });
    const x = await prisma().entradaAnimais.create({ data: { cliente_id: outro.cliente.id, empresa_id: outraFazenda.id, numero_entrada: a.numero_entrada, tipo: 'Compra' } });
    assert.equal(x.numero_entrada, a.numero_entrada);
  });
});

describe('N3D-7 — nomes guardados antes continuam legíveis; as funções da ponte', () => {
  test('retrato antigo da auditoria (só area_entrada_id) continua sendo lido pela exclusão', () => {
    const antigo = { quantidade_cabecas: 10, quantidade_entrada: 10, status: 'Ativo', area_atual_id: 'A', area_entrada_id: 'A' };
    assert.equal(noEstadoDeEntrada(antigo), true);
    assert.equal(noEstadoDeEntrada({ ...antigo, area_atual_id: 'B' }), false);
  });

  test('comNomesNovos / comEspelhoDosNomesAntigos / comChavesAntigas', () => {
    const corpo = { empresa_id: 'e', motivo_entrada: 'Compra', area_entrada_id: 'a', x: 1 };
    assert.deepEqual(comNomesNovos(corpo), { empresa_id: 'e', tipo: 'Compra', area_destino_id: 'a', x: 1 });
    assert.deepEqual(Object.keys(comNomesNovos(corpo)), ['empresa_id', 'tipo', 'area_destino_id', 'x'], 'mesma posição');
    const novo = { tipo: 'Compra' };
    assert.equal(comNomesNovos(novo), novo, 'sem nome antigo: o mesmo objeto');
    assert.throws(() => comNomesNovos({ tipo: 'Compra', motivo_entrada: 'Ajuste' }, 'campos.'), (e) => e?.details?.field === 'campos.tipo');
    assert.deepEqual(comEspelhoDosNomesAntigos({ id: '1', numero_entrada: '7', tipo: 'Compra', area_destino_id: 'a', area_destino_nome: 'P' }),
      { id: '1', numero_entrada: '7', numero_lote: '7', tipo: 'Compra', motivo_entrada: 'Compra', area_destino_id: 'a', area_entrada_id: 'a', area_destino_nome: 'P', area_entrada_nome: 'P' });
    assert.deepEqual(Object.keys(comChavesAntigas({ categoria: 'x', area_destino_id: 'a', tipo: 'Compra' })), ['categoria', 'area_entrada_id', 'motivo_entrada']);
  });
});
