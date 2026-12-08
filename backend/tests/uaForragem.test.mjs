/**
 * MAIKE-UA-FORRAGEM — UA pela regra da fazenda, UA por cabeça na categoria, densidade e crescimento na cultura —
 * PostgreSQL real.
 *
 *  - a cópia do servidor (`backend/src/shared/pecuaria/unidadeAnimal.js`) é igual à da tela, linha por linha e caso a caso;
 *  - PUT /empresas/:id/unidade-animal: PESO | CATEGORIA | PERCENTUAL_PV (0,5 a 5%), auditado, idempotente, com a tela de
 *    Categorias de Manejo (editar); outro tenant não enxerga;
 *  - categoria: `ua_cabeca` de 0,01 a 5 (pt-BR, 3 casas), vazio apaga;
 *  - cultura: `kg_ms_por_cm` (> 0 até 1000) e `crescimento_kg_ms_ha_dia` (12 meses, 0 a 500), null apaga;
 *  - ocupação do pasto: a UA sai pela regra da fazenda (por peso continua igual).
 * Relógio de teste: MAIKE_TESTE_AGORA = 2027-06-15T15:00:00Z.
 */

import { test, describe, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { criarApp, criarTenant, limparBanco, encerrar, autenticarNoApp, criarEmpresaNoLedger, criarCurvaGanhoDeTeste } from './helpers.mjs';
import { getPrismaClient } from '../src/database/prismaClient.js';
import { chaveDoGrupo } from '../src/modules/rebanhoLedger/rebanhoLedgerGrupo.js';
import * as servidor from '../src/shared/pecuaria/unidadeAnimal.js';
import * as tela from '../../src/domain/pastagem/unidadeAnimal.js';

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
  await limparBanco();
});

const req = (metodo, url, token, payload) =>
  app.inject({ method: metodo, url, headers: token ? { authorization: `Bearer ${token}` } : {}, ...(payload !== undefined ? { payload } : {}) });

const acoes = (v) => ({ visualizar: v, novo: v, salvar: v, editar: v, excluir: v, importar: v, exportar: v });
const TELA_CATEGORIAS = 'pec-categorias-manejo';

/** Tenant administrador com uma fazenda, um setor e a curva padrão das categorias. */
const cenario = async () => {
  const adm = await criarTenant({ papelTenant: 'administrador' });
  const c = adm.cliente.id;
  const e1 = await criarEmpresaNoLedger(prisma(), { data: { cliente_id: c, numero_empresa: 1, apelido: 'E1', nome: `Fazenda 1 ${c}`, fuso_horario: 'America/Sao_Paulo' } });
  const s1 = await prisma().setor.create({ data: { cliente_id: c, empresa_id: e1.id, numero_setor: '1', nome: 'SETOR 1' } });
  const curva = await criarCurvaGanhoDeTeste(prisma(), { clienteId: c, empresaId: e1.id });
  const { corpo } = await autenticarNoApp(app, adm.credenciais);
  assert.ok(corpo.token, 'login');
  return { token: corpo.token, clienteId: c, e1, s1, curva, adm };
};

/** Conta comum do mesmo tenant só com a tela de Categorias de Manejo (ações dadas). */
const contaCategorias = async (cen, a) => {
  const senha = cen.adm.credenciais.senha;
  const hash = (await prisma().usuario.findUnique({ where: { id: cen.adm.usuario.id } })).senha_hash;
  const login = `op-${randomUUID().slice(0, 8)}`;
  await prisma().usuario.create({ data: { cliente_id: cen.clienteId, nome: 'Op', login, senha_hash: hash, papel_tenant: 'usuario' } });
  await prisma().permissao.create({
    data: {
      cliente_id: cen.clienteId,
      user_email: login,
      user_nome: 'Op',
      modulos_permitidos: ['manejo'],
      permissoes_telas: [{ modulo_id: 'manejo', tela_id: TELA_CATEGORIAS, ...acoes(false), ...a }],
    },
  });
  const { corpo } = await autenticarNoApp(app, { login, senha });
  assert.ok(corpo.token, 'login da conta comum');
  return corpo.token;
};

const regraUa = (cen, token, corpo) => req('PUT', `/empresas/${cen.e1.id}/unidade-animal`, token ?? cen.token, corpo);
const auditsDaEmpresa = (cen) => prisma().auditLog.count({ where: { cliente_id: cen.clienteId, entidade: 'Empresa' } });

describe('MAIKE-UA-FORRAGEM — a mesma regra de UA na tela e no servidor', () => {
  test('UAF-00 as duas cópias têm o mesmo código e dão o mesmo número em cada caso', () => {
    const corpo = (rel) => {
      const texto = readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
      return texto.slice(texto.indexOf('export const KG_POR_UA'));
    };
    assert.equal(corpo('../src/shared/pecuaria/unidadeAnimal.js'), corpo('../../src/domain/pastagem/unidadeAnimal.js'));
    const categorias = [
      { id: 'c1', nome: 'VACAS', ua_cabeca: 1.1 },
      { id: 'c2', nome: 'BEZERROS' },
      { id: 'c3', nome: 'X', sexo: 'Fêmea', idade_minima_meses: 37 },
      { id: 'c4', nome: 'BOI', especie: 'Bovinos' },
      { id: 'c5', nome: 'OVELHAS', especie: 'Ovinos' },
    ];
    const empresas = [null, { ua_modelo: 'CATEGORIA' }, { ua_modelo: 'PERCENTUAL_PV', ua_percentual_pv: 3 }, { ua_modelo: 'PESO' }];
    for (const empresa of empresas) {
      const [rs, rt] = [servidor.regraDeUa(empresa, categorias), tela.regraDeUa(empresa, categorias)];
      assert.equal(servidor.descreverRegraUa(rs), tela.descreverRegraUa(rt));
      for (const categoria of [null, ...categorias]) {
        for (const peso_kg of [null, 180, 450, '520']) {
          assert.equal(servidor.uaPorCabeca({ peso_kg, categoria }, rs), tela.uaPorCabeca({ peso_kg, categoria }, rt));
        }
      }
      const grupos = categorias.map((c, i) => ({ quantidade_cabecas: i * 3, peso_medio_kg: 300 + i * 50, categoria_manejo_id: c.id }));
      assert.deepEqual(servidor.somarUa(grupos, rs), tela.somarUa(grupos, rt));
    }
  });
});

describe('MAIKE-UA-FORRAGEM — regra de UA da fazenda (PUT /empresas/:id/unidade-animal)', () => {
  test('UAF-01 o administrador escolhe; aparece na lista de empresas; mesma escolha não gera auditoria nova', async () => {
    const cen = await cenario();
    const lista0 = (await req('GET', '/empresas', cen.token)).json();
    const daLista = (l) => (Array.isArray(l) ? l : l.items ?? l.data ?? []).find((e) => e.id === cen.e1.id);
    assert.deepEqual({ ua_modelo: daLista(lista0).ua_modelo, ua_percentual_pv: daLista(lista0).ua_percentual_pv }, { ua_modelo: null, ua_percentual_pv: null });

    const audits0 = await auditsDaEmpresa(cen);
    const r = await regraUa(cen, null, { ua_modelo: 'CATEGORIA' });
    assert.equal(r.statusCode, 200, r.body);
    assert.equal(r.json().ua_modelo, 'CATEGORIA');
    assert.equal(r.json().ua_percentual_pv, null);
    assert.equal(await auditsDaEmpresa(cen), audits0 + 1);
    assert.equal((await regraUa(cen, null, { ua_modelo: 'CATEGORIA' })).statusCode, 200);
    assert.equal(await auditsDaEmpresa(cen), audits0 + 1, 'a mesma escolha não muda nada');

    const pv = await regraUa(cen, null, { ua_modelo: 'PERCENTUAL_PV', ua_percentual_pv: 2.75 });
    assert.equal(pv.statusCode, 200, pv.body);
    assert.deepEqual({ ua_modelo: pv.json().ua_modelo, ua_percentual_pv: pv.json().ua_percentual_pv }, { ua_modelo: 'PERCENTUAL_PV', ua_percentual_pv: 2.75 });
    const gravada = await prisma().empresa.findFirst({ where: { cliente_id: cen.clienteId, id: cen.e1.id } });
    assert.equal(gravada.ua_modelo, 'PERCENTUAL_PV');
    assert.equal(Number(gravada.ua_percentual_pv), 2.75);
    // Sem o campo, o % fica; null apaga.
    assert.equal((await regraUa(cen, null, { ua_modelo: 'PESO' })).json().ua_percentual_pv, 2.75);
    assert.equal((await regraUa(cen, null, { ua_modelo: 'PESO', ua_percentual_pv: null })).json().ua_percentual_pv, null);
    const lista1 = (await req('GET', '/empresas', cen.token)).json();
    assert.equal(daLista(lista1).ua_modelo, 'PESO');
  });

  test('UAF-02 modelo fora da lista, % fora de 0,5 a 5 ou campo a mais → 400; nada gravado', async () => {
    const cen = await cenario();
    const audits0 = await auditsDaEmpresa(cen);
    for (const corpo of [
      {},
      { ua_modelo: 'CABECA' },
      { ua_modelo: 'PERCENTUAL_PV', ua_percentual_pv: 0.4 },
      { ua_modelo: 'PERCENTUAL_PV', ua_percentual_pv: 5.1 },
      { ua_modelo: 'PESO', cliente_id: 'outro' },
    ]) {
      const r = await regraUa(cen, null, corpo);
      assert.equal(r.statusCode, 400, `${JSON.stringify(corpo)} → ${r.body}`);
    }
    assert.equal(await auditsDaEmpresa(cen), audits0);
    const gravada = await prisma().empresa.findFirst({ where: { cliente_id: cen.clienteId, id: cen.e1.id } });
    assert.equal(gravada.ua_modelo, null);
  });

  test('UAF-03 conta comum precisa de editar Categorias de Manejo; outro tenant recebe 404', async () => {
    const cen = await cenario();
    const soVer = await contaCategorias(cen, { visualizar: true });
    assert.equal((await regraUa(cen, soVer, { ua_modelo: 'CATEGORIA' })).statusCode, 403);
    const editor = await contaCategorias(cen, { visualizar: true, editar: true });
    assert.equal((await regraUa(cen, editor, { ua_modelo: 'CATEGORIA' })).statusCode, 200);
    const outro = await cenario();
    assert.equal((await regraUa(cen, outro.token, { ua_modelo: 'PESO' })).statusCode, 404);
    const gravada = await prisma().empresa.findFirst({ where: { cliente_id: cen.clienteId, id: cen.e1.id } });
    assert.equal(gravada.ua_modelo, 'CATEGORIA');
  });
});

describe('MAIKE-UA-FORRAGEM — UA por cabeça na categoria', () => {
  const corpoCategoria = (cen, extra = {}) => ({
    empresa_id: cen.e1.id,
    nome: 'VACAS PARIDAS',
    sigla: 'VP',
    especie: 'Bovinos',
    sexo: 'Fêmea',
    idade_minima_meses: 37,
    idade_maxima_meses: null,
    curva_ganho_id: cen.curva.id,
    ...extra,
  });

  test('UAF-10 ua_cabeca pt-BR, arredondada a 3 casas; vazio apaga; fora de 0,01 a 5 → 400', async () => {
    const cen = await cenario();
    const r = await req('POST', '/categorias-manejo', cen.token, corpoCategoria(cen, { ua_cabeca: '1,26' }));
    assert.equal(r.statusCode, 201, r.body);
    assert.equal(r.json().ua_cabeca, 1.26);
    const id = r.json().id;
    for (const ruim of ['0', '5,01', 'abc', '-1']) {
      const p = await req('PATCH', `/categorias-manejo/${id}`, cen.token, { ua_cabeca: ruim });
      assert.equal(p.statusCode, 400, `${ruim} → ${p.body}`);
    }
    const arredonda = await req('PATCH', `/categorias-manejo/${id}`, cen.token, { ua_cabeca: '1,2345' });
    assert.equal(arredonda.json().ua_cabeca, 1.235);
    const ok = await req('PATCH', `/categorias-manejo/${id}`, cen.token, { ua_cabeca: 0.9 });
    assert.equal(ok.statusCode, 200, ok.body);
    assert.equal(ok.json().ua_cabeca, 0.9);
    const limpa = await req('PATCH', `/categorias-manejo/${id}`, cen.token, { ua_cabeca: '' });
    assert.equal(limpa.statusCode, 200, limpa.body);
    assert.equal(limpa.json().ua_cabeca, null);
    const gravada = await prisma().categoriaManejo.findFirst({ where: { cliente_id: cen.clienteId, id } });
    assert.equal(gravada.ua_cabeca, null);
  });
});

describe('MAIKE-UA-FORRAGEM — densidade da régua e crescimento na cultura', () => {
  const corpoCultura = (cen, extra = {}) => ({ empresa_id: cen.e1.id, nome: 'MARANDU', tipo: 'PASTAGEM', especie: 'Urochloa brizantha', ...extra });
  const DOZE = [80, 80, 72, 48, 28, 12, 8, 8, 16, 40, 64, 76];

  test('UAF-20 kg MS/ha por cm e 12 meses de crescimento gravam; null apaga; a área devolve tudo com a cultura', async () => {
    const cen = await cenario();
    const r = await req('POST', '/culturas', cen.token, corpoCultura(cen, { kg_ms_por_cm: '120,5', crescimento_kg_ms_ha_dia: DOZE.map((v, i) => (i === 1 ? null : v)) }));
    assert.equal(r.statusCode, 201, r.body);
    const cultura = r.json();
    assert.equal(cultura.kg_ms_por_cm, 120.5);
    assert.deepEqual(cultura.crescimento_kg_ms_ha_dia, DOZE.map((v, i) => (i === 1 ? null : v)));

    const area = await prisma().areaPastagem.create({
      data: { cliente_id: cen.clienteId, empresa_id: cen.e1.id, setor_id: cen.s1.id, setor_nome: cen.s1.nome, numero_area: `UA-${randomUUID().slice(0, 6)}`, nome: 'PIQUETE 1', tamanho_hectares: 4, cultura_id: cultura.id },
    });
    const areas = (await req('GET', '/areas-pastagem', cen.token)).json();
    const daLista = (Array.isArray(areas) ? areas : areas.items ?? []).find((a) => a.id === area.id);
    assert.equal(daLista.cultura.kg_ms_por_cm, 120.5);
    assert.equal(daLista.cultura.especie, 'Urochloa brizantha');
    assert.equal(daLista.cultura.crescimento_kg_ms_ha_dia[0], 80);

    const limpa = await req('PATCH', `/culturas/${cultura.id}`, cen.token, { empresa_id: cen.e1.id, kg_ms_por_cm: null, crescimento_kg_ms_ha_dia: null });
    assert.equal(limpa.statusCode, 200, limpa.body);
    assert.equal(limpa.json().kg_ms_por_cm, null);
    assert.deepEqual(limpa.json().crescimento_kg_ms_ha_dia, Array(12).fill(null));
  });

  test('UAF-21 densidade 0 ou acima de 1000, lista sem 12 meses e mês acima de 500 → 400', async () => {
    const cen = await cenario();
    for (const extra of [
      { kg_ms_por_cm: 0 },
      { kg_ms_por_cm: '1000,1' },
      { kg_ms_por_cm: 'muito' },
      { crescimento_kg_ms_ha_dia: DOZE.slice(0, 11) },
      { crescimento_kg_ms_ha_dia: DOZE.map((v, i) => (i === 0 ? 501 : v)) },
      { crescimento_kg_ms_ha_dia: DOZE.map((v, i) => (i === 0 ? -1 : v)) },
    ]) {
      const r = await req('POST', '/culturas', cen.token, corpoCultura(cen, extra));
      assert.equal(r.statusCode, 400, `${JSON.stringify(extra)} → ${r.body}`);
    }
    assert.equal(await prisma().cultura.count({ where: { cliente_id: cen.clienteId } }), 0);
  });
});

describe('MAIKE-UA-FORRAGEM — ocupação do pasto pela regra de UA da fazenda', () => {
  test('UAF-30 10 vacas de 300 kg num pasto de 10 UA: por peso Médio; por categoria (1,26) Sobrepastoreado; com 0,5 UA/cab Médio', async () => {
    const cen = await cenario();
    const categoria = await prisma().categoriaManejo.create({
      data: { cliente_id: cen.clienteId, empresa_id: cen.e1.id, nome: 'VACAS', sexo: 'Fêmea', idade_minima_meses: 37, curva_ganho_id: cen.curva.id },
    });
    const area = await prisma().areaPastagem.create({
      data: { cliente_id: cen.clienteId, empresa_id: cen.e1.id, setor_id: cen.s1.id, setor_nome: cen.s1.nome, numero_area: `UA-${randomUUID().slice(0, 6)}`, nome: 'PIQUETE 2', tamanho_hectares: 10, capacidade_maxima: 10 },
    });
    await prisma().posicaoRebanho.create({
      data: {
        cliente_id: cen.clienteId,
        empresa_id: cen.e1.id,
        area_id: area.id,
        chave_identidade: chaveDoGrupo({ categoria: 'Vaca', sexo: 'Fêmea' }),
        nome: 'VACAS',
        categoria: 'Vaca',
        sexo: 'Fêmea',
        categoria_manejo_id: categoria.id,
        peso_medio_kg: 300,
        quantidade_cabecas: 10,
      },
    });
    const status = async () => {
      const areas = (await req('GET', '/areas-pastagem', cen.token)).json();
      return (Array.isArray(areas) ? areas : areas.items ?? []).find((a) => a.id === area.id).status_ocupacao;
    };
    assert.equal(await status(), 'Médio', 'por peso: 3.000 kg ÷ 450 = 6,7 UA (67%)');
    assert.equal((await regraUa(cen, null, { ua_modelo: 'CATEGORIA' })).statusCode, 200);
    assert.equal(await status(), 'Sobrepastoreado', 'por categoria: 10 × 1,26 = 12,6 UA (126%)');
    await prisma().categoriaManejo.update({ where: { cliente_id_id: { cliente_id: cen.clienteId, id: categoria.id } }, data: { ua_cabeca: 0.5 } });
    assert.equal(await status(), 'Médio', 'UA digitada: 10 × 0,5 = 5 UA (50%)');
    assert.equal((await regraUa(cen, null, { ua_modelo: 'PERCENTUAL_PV', ua_percentual_pv: 4 })).statusCode, 200);
    // 300 kg × 4% = 12 kg MS = 1,2 UA por cabeça → 12 UA (120%).
    assert.equal(await status(), 'Sobrepastoreado');
  });
});
