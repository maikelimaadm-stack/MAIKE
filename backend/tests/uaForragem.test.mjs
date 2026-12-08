/**
 * MAIKE-UA-FORRAGEM / D-PROD-462 — UA de uma regra só (1 UA = 450 kg de peso vivo), densidade e crescimento na
 * cultura — PostgreSQL real.
 *
 *  - a cópia do servidor (`backend/src/shared/pecuaria/unidadeAnimal.js`) é igual à da tela, linha por linha e caso a caso;
 *  - D-PROD-462: a rota da "regra de UA da fazenda" saiu; `ua_modelo` e `ua_percentual_pv` ficaram no banco sem uso e não
 *    saem na lista de empresas; a `ua_cabeca` da categoria também (o cliente antigo que a envia não leva 400);
 *  - cultura: `kg_ms_por_cm` (> 0 até 1000) e `crescimento_kg_ms_ha_dia` (12 meses, 0 a 500), null apaga;
 *  - ocupação do pasto: a UA é o peso ÷ 450, qualquer que seja o valor velho gravado nas colunas sem uso.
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

/** Grava valores velhos nas colunas sem uso (como ficou em produção quem testou a regra antiga). */
const regraVelhaNoBanco = (cen) =>
  prisma().empresa.updateMany({ where: { cliente_id: cen.clienteId, id: cen.e1.id }, data: { ua_modelo: 'PERCENTUAL_PV', ua_percentual_pv: 4 } });

describe('MAIKE-UA-FORRAGEM — a mesma conta de UA na tela e no servidor', () => {
  test('UAF-00 as duas cópias têm o mesmo código e dão o mesmo número em cada caso (só peso ÷ 450)', () => {
    const corpo = (rel) => {
      const texto = readFileSync(fileURLToPath(new URL(rel, import.meta.url)), 'utf8');
      return texto.slice(texto.indexOf('export const KG_POR_UA'));
    };
    assert.equal(corpo('../src/shared/pecuaria/unidadeAnimal.js'), corpo('../../src/domain/pastagem/unidadeAnimal.js'));
    assert.equal(servidor.KG_POR_UA, 450);
    for (const nome of ['regraDeUa', 'descreverRegraUa', 'uaDaCategoria', 'REGRA_UA_PESO']) assert.equal(servidor[nome], undefined, nome);
    for (const peso_kg of [null, 0, 180, 450, '520', 'x']) {
      assert.equal(servidor.uaPorCabeca({ peso_kg }), tela.uaPorCabeca({ peso_kg }), String(peso_kg));
    }
    assert.equal(servidor.uaPorCabeca({ peso_kg: 450 }), 1);
    const grupos = [0, 1, 2, 3].map((i) => ({ quantidade_cabecas: i * 3, peso_medio_kg: i === 2 ? null : 300 + i * 50, categoria_manejo_id: `c${i}` }));
    assert.deepEqual(servidor.somarUa(grupos), tela.somarUa(grupos));
  });
});

describe('D-PROD-462 — a regra de UA da fazenda e a UA por cabeça saíram da API', () => {
  test('UAF-01 a rota da regra não existe mais; a lista de empresas não traz ua_modelo nem ua_percentual_pv', async () => {
    const cen = await cenario();
    await regraVelhaNoBanco(cen);
    const r = await req('PUT', `/empresas/${cen.e1.id}/unidade-animal`, cen.token, { ua_modelo: 'CATEGORIA' });
    assert.equal(r.statusCode, 404, r.body);
    const lista = (await req('GET', '/empresas', cen.token)).json();
    const daLista = (Array.isArray(lista) ? lista : lista.items ?? lista.data ?? []).find((e) => e.id === cen.e1.id);
    assert.ok(daLista, 'a fazenda está na lista');
    assert.ok(!('ua_modelo' in daLista) && !('ua_percentual_pv' in daLista), `sem os campos da regra: ${Object.keys(daLista)}`);
    const gravada = await prisma().empresa.findFirst({ where: { cliente_id: cen.clienteId, id: cen.e1.id } });
    assert.equal(gravada.ua_modelo, 'PERCENTUAL_PV', 'a coluna fica no banco, sem uso');
  });

  test('UAF-10 categoria: ua_cabeca enviada por cliente antigo é descartada (sem 400); não grava nem volta na resposta', async () => {
    const cen = await cenario();
    const corpo = {
      empresa_id: cen.e1.id,
      nome: 'VACAS PARIDAS',
      sigla: 'VP',
      especie: 'Bovinos',
      sexo: 'Fêmea',
      idade_minima_meses: 37,
      idade_maxima_meses: null,
      curva_ganho_id: cen.curva.id,
    };
    const r = await req('POST', '/categorias-manejo', cen.token, { ...corpo, ua_cabeca: '1,26' });
    assert.equal(r.statusCode, 201, r.body);
    assert.ok(!('ua_cabeca' in r.json()), 'a resposta não traz ua_cabeca');
    const id = r.json().id;
    const p = await req('PATCH', `/categorias-manejo/${id}`, cen.token, { ua_cabeca: 'abc' });
    assert.equal(p.statusCode, 200, p.body);
    assert.ok(!('ua_cabeca' in p.json()));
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

describe('D-PROD-462 — ocupação do pasto: a UA é o peso ÷ 450', () => {
  test('UAF-30 pasto de 10 UA: 10 vacas de 300 kg = 6,7 UA, "Médio" (a regra velha no banco e a UA da categoria não mudam nada); de 500 kg, "Sobrepastoreado"', async () => {
    const cen = await cenario();
    await regraVelhaNoBanco(cen);
    const categoria = await prisma().categoriaManejo.create({
      data: { cliente_id: cen.clienteId, empresa_id: cen.e1.id, nome: 'VACAS', sexo: 'Fêmea', idade_minima_meses: 37, curva_ganho_id: cen.curva.id, ua_cabeca: 2 },
    });
    const area = await prisma().areaPastagem.create({
      data: { cliente_id: cen.clienteId, empresa_id: cen.e1.id, setor_id: cen.s1.id, setor_nome: cen.s1.nome, numero_area: `UA-${randomUUID().slice(0, 6)}`, nome: 'PIQUETE 2', tamanho_hectares: 10, capacidade_maxima: 10 },
    });
    const posicao = await prisma().posicaoRebanho.create({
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
    assert.equal(await status(), 'Médio', '3.000 kg ÷ 450 = 6,7 UA (67%)');
    await prisma().posicaoRebanho.updateMany({ where: { cliente_id: cen.clienteId, id: posicao.id }, data: { peso_medio_kg: 500 } });
    assert.equal(await status(), 'Sobrepastoreado', '5.000 kg ÷ 450 = 11,1 UA (111%)');
  });
});
